const { analyzeLiquidity } = require("./liquidity");
const { analyzeMarketStructure } = require("./market-structure");
const { analyzeFVG } = require("./fvg");

function validCandles(candles) {
  return Array.isArray(candles) && candles.length >= 15 && candles.every(candle => {
    if (!candle || typeof candle !== "object" || Array.isArray(candle)) return false;
    const values = [candle.open, candle.high, candle.low, candle.close];
    return values.every(Number.isFinite) && values.every(value => value > 0) &&
      candle.high >= candle.low && candle.high >= candle.open &&
      candle.high >= candle.close && candle.low <= candle.open &&
      candle.low <= candle.close;
  });
}

function noTrade(status, reason, details = {}) {
  return { success: true, status, signal: "NO TRADE", direction: null, entry: null,
    stopLoss: null, takeProfit: null, riskReward: null, reason, ...details };
}

function analyzeM1PrecisionEntry(candles, options = {}) {
  if (!validCandles(candles)) {
    return { success: false, status: "INVALID_M1_DATA", signal: "NO TRADE",
      error: "At least 15 valid completed M1 candles are required" };
  }
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    return { success: false, status: "INVALID_OPTIONS", signal: "NO TRADE",
      error: "Options must be an object" };
  }
  const direction = options.direction;
  if (!["BULLISH", "BEARISH"].includes(direction)) {
    return noTrade("DIRECTION_REQUIRED", "A confirmed higher-timeframe direction is required.");
  }
  const minimumRiskReward = options.minimumRiskReward === undefined ? 2 : options.minimumRiskReward;
  if (!Number.isFinite(minimumRiskReward) || minimumRiskReward <= 0) {
    return { success: false, status: "INVALID_OPTIONS", signal: "NO TRADE",
      error: "minimumRiskReward must be a finite positive number" };
  }

  const analyzers = options.analyzers || {};
  const liquidityAnalyzer = analyzers.liquidity || analyzeLiquidity;
  const structureAnalyzer = analyzers.marketStructure || analyzeMarketStructure;
  const fvgAnalyzer = analyzers.fvg || analyzeFVG;
  if (![liquidityAnalyzer, structureAnalyzer, fvgAnalyzer].every(fn => typeof fn === "function")) {
    return { success: false, status: "INVALID_OPTIONS", signal: "NO TRADE",
      error: "Injected analyzers must be functions" };
  }

  // Find the latest sweep on its actual completed candle using expanding prefixes.
  let sweep = null;
  let sweepIndex = -1;
  for (let end = 14; end < candles.length; end++) {
    const result = liquidityAnalyzer(candles.slice(0, end + 1));
    const sweeps = result?.success === true ? result.liquidity?.sweeps : null;
    if (!Array.isArray(sweeps) || sweeps.length !== 1) continue;
    const candidate = sweeps[0];
    const expected = candidate?.type === "BULLISH_SSL_SWEEP" ? "BULLISH" :
      candidate?.type === "BEARISH_BSL_SWEEP" ? "BEARISH" : null;
    if (expected === direction && candidate.confirmedByClose === true) {
      sweep = candidate;
      sweepIndex = end;
    }
  }
  if (!sweep) return noTrade("M1_SWEEP_NOT_CONFIRMED",
    "No unique completed M1 liquidity sweep aligned with the higher-timeframe direction was found.");

  // Structure must shift after the sweep; the prefix prevents future-candle leakage.
  let structure = null;
  let structureIndex = -1;
  for (let end = sweepIndex + 1; end < candles.length; end++) {
    const result = structureAnalyzer(candles.slice(0, end + 1));
    const event = result?.marketStructure?.structureEvent;
    const eventDirection = typeof event === "string" && event.startsWith("BULLISH") ? "BULLISH" :
      typeof event === "string" && event.startsWith("BEARISH") ? "BEARISH" : null;
    if (result?.success === true && ["BULLISH_BOS", "BULLISH_CHOCH", "BEARISH_BOS", "BEARISH_CHOCH"].includes(event) &&
        eventDirection === direction) {
      // The first aligned structure shift after the selected sweep is the
      // confirmation event. Later shifts must not move this causal boundary.
      structure = result;
      structureIndex = end;
      break;
    }
  }
  if (!structure) return noTrade("M1_STRUCTURE_SHIFT_NOT_CONFIRMED",
    "No later M1 BOS/CHOCH in the higher-timeframe direction was confirmed.", { sweep, sweepIndex });

  const prefix = candles.slice(0, candles.length);
  const fvg = fvgAnalyzer(prefix);
  if (fvg?.success !== true || !Array.isArray(fvg.fairValueGaps?.all)) {
    return noTrade("M1_POI_UNAVAILABLE", "M1 Fair Value Gap analysis is unavailable.", { sweep, sweepIndex, structureIndex });
  }
  const poi = fvg.fairValueGaps.all
    .filter(gap => gap && gap.direction === direction &&
      Number.isInteger(gap.formedAtIndex) && gap.formedAtIndex > sweepIndex &&
      gap.formedAtIndex <= structureIndex &&
      Number.isFinite(gap.top) && Number.isFinite(gap.bottom) &&
      Number.isFinite(gap.midpoint) && gap.top > gap.bottom &&
      gap.midpoint >= gap.bottom && gap.midpoint <= gap.top &&
      ["UNFILLED", "TOUCHED", "PARTIALLY_FILLED", "MIDPOINT_REACHED"].includes(gap.status))
    .sort((a, b) => b.formedAtIndex - a.formedAtIndex)[0];
  if (!poi) return noTrade("M1_POI_NOT_CONFIRMED",
    "No active same-direction M1 FVG formed after the sweep and by the structure shift.", { sweep, sweepIndex, structureIndex });

  const latestIndex = candles.length - 1;
  if (latestIndex <= structureIndex) return noTrade("M1_POI_RETEST_AWAITED",
    "A completed candle after the structure shift must retest and reject the POI.", { sweep, sweepIndex, structureIndex, poi });
  const latest = candles[latestIndex];
  const intersects = latest.low <= poi.top && latest.high >= poi.bottom;
  const rejected = direction === "BULLISH"
    ? latest.close > poi.midpoint && latest.close > latest.open
    : latest.close < poi.midpoint && latest.close < latest.open;
  if (!intersects || !rejected) return noTrade("M1_POI_REJECTION_NOT_CONFIRMED",
    "The latest completed M1 candle has not retested and directionally rejected the active POI.",
    { sweep, sweepIndex, structureIndex, poi });

  const entry = latest.close;
  const stopLoss = direction === "BULLISH" ? sweep.sweepLow : sweep.sweepHigh;
  const risk = direction === "BULLISH" ? entry - stopLoss : stopLoss - entry;
  if (!Number.isFinite(entry) || !Number.isFinite(stopLoss) || !Number.isFinite(risk) || risk <= 0) {
    return noTrade("INVALID_STOP_DISTANCE", "The sweep extreme does not produce a valid protective stop.",
      { sweep, sweepIndex, structureIndex, poi });
  }
  const takeProfit = direction === "BULLISH"
    ? entry + risk * minimumRiskReward
    : entry - risk * minimumRiskReward;
  const reward = Math.abs(takeProfit - entry);
  const riskReward = reward / risk;
  if (!Number.isFinite(takeProfit) || takeProfit <= 0 || riskReward < minimumRiskReward) {
    return noTrade("RISK_REWARD_REJECTED", "The calculated target does not meet the minimum risk-to-reward requirement.");
  }

  return {
    success: true, status: "M1_PRECISION_ENTRY_CONFIRMED",
    signal: direction === "BULLISH" ? "BUY" : "SELL", direction,
    entry, stopLoss, takeProfit, riskReward, minimumRiskReward,
    sweep, sweepIndex, structureEvent: structure.marketStructure.structureEvent,
    structureIndex, poi, entryCandleIndex: latestIndex,
    entryBasis: "Latest completed M1 candle close after POI retest and directional rejection",
    limitations: [
      "This is a candle-close reference, not a guaranteed executable fill.",
      "Spread, slippage, commissions, latency, and broker-specific pricing are not included.",
      "The target is fixed at the configured minimum risk-to-reward multiple; opposing liquidity is not yet used."
    ]
  };
}


/**
 * Replays M1 precision analysis one completed candle at a time.
 * Every snapshot is computed from a prefix ending at that snapshot's
 * as-of candle, so later candles are never visible to earlier decisions.
 * This records candle-close signals; it does not simulate broker fills,
 * position management, spread, slippage, or overlapping-trade rules.
 */
function replayM1PrecisionEntries(candles, options = {}) {
  if (!validCandles(candles)) {
    return { success: false, status: "INVALID_M1_DATA",
      error: "At least 15 valid completed M1 candles are required" };
  }
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    return { success: false, status: "INVALID_OPTIONS",
      error: "Options must be an object" };
  }

  const snapshots = [];
  const entries = [];
  for (let asOfIndex = 14; asOfIndex < candles.length; asOfIndex++) {
    const prefix = candles.slice(0, asOfIndex + 1);
    const result = analyzeM1PrecisionEntry(prefix, options);
    const snapshot = {
      asOfIndex,
      asOfDatetime: typeof candles[asOfIndex].datetime === "string"
        ? candles[asOfIndex].datetime : null,
      result
    };
    snapshots.push(snapshot);
    if (result?.success === true && ["BUY", "SELL"].includes(result.signal)) {
      entries.push({
        asOfIndex,
        asOfDatetime: snapshot.asOfDatetime,
        direction: result.direction,
        signal: result.signal,
        entry: result.entry,
        stopLoss: result.stopLoss,
        takeProfit: result.takeProfit,
        riskReward: result.riskReward,
        sweepIndex: result.sweepIndex,
        structureIndex: result.structureIndex,
        poiFormedAtIndex: result.poi?.formedAtIndex ?? null,
        entryCandleIndex: result.entryCandleIndex
      });
    }
  }

  return {
    success: true,
    status: "M1_HISTORICAL_REPLAY_COMPLETE",
    method: "EXPANDING_COMPLETED_CANDLE_PREFIXES",
    lookAheadProtected: true,
    candlesProcessed: candles.length - 14,
    snapshots,
    entries,
    limitations: [
      "Replay signals are candle-close reference decisions, not guaranteed executable fills.",
      "This replay does not model spread, slippage, commissions, latency, broker execution, or position sizing.",
      "Trade overlap, open-position management, and exit outcomes require a separate execution simulator.",
      "The supplied higher-timeframe direction is treated as known and fixed for this replay."
    ]
  };
}



function parseCandleTime(value) {
  if (typeof value !== "string" || !value.trim()) return NaN;
  const text = value.trim();
  const zoned = /(?:Z|[+-]\\d{2}:?\\d{2})$/i.test(text);
  return Date.parse(zoned ? text : text.replace(" ", "T") + "Z");
}

function validTimedCandles(candles, minimumCount) {
  if (!Array.isArray(candles) || candles.length < minimumCount) return false;
  let previous = -Infinity;
  return candles.every(candle => {
    if (!candle || typeof candle !== "object" || Array.isArray(candle) || candle.isOpen === true) return false;
    const values = [candle.open, candle.high, candle.low, candle.close];
    const timestamp = parseCandleTime(candle.datetime);
    if (!values.every(Number.isFinite) || !values.every(value => value > 0) ||
        candle.high < candle.low || candle.high < candle.open ||
        candle.high < candle.close || candle.low > candle.open ||
        candle.low > candle.close || !Number.isFinite(timestamp) ||
        timestamp <= previous) return false;
    previous = timestamp;
    return true;
  });
}

/**
 * Replays M1 entries using the H1 market-structure direction that was
 * actually knowable at each M1 candle close. An H1 candle is visible only
 * after its full 60-minute interval has ended. No fixed/current H1 bias is
 * reused for earlier M1 decisions.
 */
function replayM1PrecisionEntriesWithH1Bias(m1Candles, h1Candles, options = {}) {
  if (!validTimedCandles(m1Candles, 15)) {
    return { success: false, status: "INVALID_M1_DATA",
      error: "At least 15 valid chronological completed M1 candles with timestamps are required" };
  }
  if (!validTimedCandles(h1Candles, 15)) {
    return { success: false, status: "INVALID_H1_DATA",
      error: "At least 15 valid chronological completed H1 candles with timestamps are required" };
  }
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    return { success: false, status: "INVALID_OPTIONS", error: "Options must be an object" };
  }
  const minimumRiskReward = options.minimumRiskReward === undefined ? 2 : options.minimumRiskReward;
  if (!Number.isFinite(minimumRiskReward) || minimumRiskReward <= 0) {
    return { success: false, status: "INVALID_OPTIONS",
      error: "minimumRiskReward must be a finite positive number" };
  }
  const structureAnalyzer = options.higherTimeframeStructureAnalyzer || analyzeMarketStructure;
  if (typeof structureAnalyzer !== "function") {
    return { success: false, status: "INVALID_OPTIONS",
      error: "higherTimeframeStructureAnalyzer must be a function" };
  }

  const snapshots = [];
  const entries = [];
  for (let asOfIndex = 14; asOfIndex < m1Candles.length; asOfIndex++) {
    const m1CloseTime = parseCandleTime(m1Candles[asOfIndex].datetime) + 60000;
    const completedH1 = h1Candles.filter(candle =>
      parseCandleTime(candle.datetime) + 60 * 60000 <= m1CloseTime
    );
    let direction = null;
    let h1Result = null;
    let h1Status = "INSUFFICIENT_COMPLETED_H1_HISTORY";
    if (completedH1.length >= 15) {
      h1Result = structureAnalyzer(completedH1);
      const trend = h1Result?.marketStructure?.trend;
      if (h1Result?.success === true && ["BULLISH", "BEARISH"].includes(trend)) {
        direction = trend;
        h1Status = "H1_DIRECTION_CONFIRMED";
      } else {
        h1Status = "H1_DIRECTION_NOT_CONFIRMED";
      }
    }

    const m1Prefix = m1Candles.slice(0, asOfIndex + 1);
    const result = direction
      ? analyzeM1PrecisionEntry(m1Prefix, {
          direction,
          minimumRiskReward,
          analyzers: options.m1Analyzers || {}
        })
      : noTrade("M1_HTF_BIAS_UNAVAILABLE",
          "At this M1 candle close, 15 completed H1 candles with a confirmed directional trend were not available.",
          { higherTimeframe: "1h" });

    const snapshot = {
      asOfIndex,
      asOfDatetime: m1Candles[asOfIndex].datetime,
      asOfTimestamp: new Date(m1CloseTime).toISOString(),
      higherTimeframe: {
        timeframe: "1h",
        status: h1Status,
        direction,
        completedCandles: completedH1.length,
        latestCompletedCandle: completedH1.length
          ? completedH1[completedH1.length - 1].datetime : null
      },
      result
    };
    snapshots.push(snapshot);
    if (result?.success === true && ["BUY", "SELL"].includes(result.signal)) {
      entries.push({
        asOfIndex,
        asOfDatetime: snapshot.asOfDatetime,
        asOfTimestamp: snapshot.asOfTimestamp,
        direction: result.direction,
        signal: result.signal,
        entry: result.entry,
        stopLoss: result.stopLoss,
        takeProfit: result.takeProfit,
        riskReward: result.riskReward,
        sweepIndex: result.sweepIndex,
        structureIndex: result.structureIndex,
        poiFormedAtIndex: result.poi?.formedAtIndex ?? null,
        entryCandleIndex: result.entryCandleIndex,
        h1Direction: direction,
        h1CandlesAvailable: completedH1.length
      });
    }
  }

  return {
    success: true,
    status: "M1_HISTORICAL_REPLAY_COMPLETE",
    method: "EXPANDING_M1_PREFIXES_WITH_AS_OF_H1_BIAS",
    lookAheadProtected: true,
    directionSource: "HISTORICAL_COMPLETED_H1_STRUCTURE",
    candlesProcessed: snapshots.length,
    snapshots,
    entries,
    limitations: [
      "H1 direction is recalculated from completed H1 candles available at each M1 candle close; an H1 candle is unavailable until its full hour has closed.",
      "This is a candle-close reference replay, not guaranteed executable fills.",
      "Spread, slippage, commissions, latency, broker execution, position sizing, open-position management and realised exit outcomes are not simulated.",
      "At least 15 completed H1 candles are required before a directional bias can be evaluated."
    ]
  };
}

module.exports = {
  analyzeM1PrecisionEntry,
  replayM1PrecisionEntries,
  replayM1PrecisionEntriesWithH1Bias,
  validCandles
};
