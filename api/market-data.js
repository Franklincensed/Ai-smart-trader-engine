const {
  getBiquoteMarketData,
  allowedSymbols,
  allowedIntervals
} = require("../lib/biquote-market-data");
const {
  backtestSweepStructureConfluence
} = require("../lib/sweep-structure-backtest");
const {
  simulateSweepStructureTradesWithBiquoteData
} = require("../lib/biquote-historical-simulation");
const {
  analyzeMultiTimeframeConfluence,
  synchronizeCandles
} = require("../lib/multi-timeframe-confluence");
const { analyzeM1PrecisionEntry, replayM1PrecisionEntries, replayM1PrecisionEntriesWithH1Bias } = require("../lib/m1-precision-entry");
const { auditEntryQuality } = require("../lib/entry-quality-audit");
const { buildOrderBlockBreakerAudit } = require("../lib/order-block-breaker-audit");
const crypto = require("crypto");
const { sendTelegramAlert, sendTelegramTestMessage } = require("../lib/telegram-alerts");

const HISTORICAL_LIMITS = {
  "1min": 300, "5min": 288, "15min": 192, "1h": 168, "4h": 180
};

function validCompletedCandles(candles) {
  return Array.isArray(candles) && candles.length >= 15 && candles.every(candle => {
    if (!candle || typeof candle !== "object" || candle.isOpen === true) return false;
    const values = [candle.open, candle.high, candle.low, candle.close];
    return values.every(Number.isFinite) &&
      values.every(value => value > 0) &&
      candle.high >= candle.low &&
      candle.high >= candle.open &&
      candle.high >= candle.close &&
      candle.low <= candle.open &&
      candle.low <= candle.close;
  });
}



function parseOptionalBooleanQuery(value, label) {
  if (value === undefined) return { success: true, value: false };
  if (value === "true") return { success: true, value: true };
  if (value === "false") return { success: true, value: false };
  return { success: false, error: label + " must be either true or false" };
}

function extractBreakerChronologyDetails(backtest, candles) {
  const snapshots = Array.isArray(backtest?.snapshots) ? backtest.snapshots : [];
  const sourceSweeps = new Map();

  // Track a source Breaker across distinct sweep indices, not repeated
  // walk-forward snapshots of the same sweep/structure event.
  for (const snapshot of snapshots) {
    const diagnostics = snapshot?.breakerChronologyDiagnostics;
    if (!diagnostics || !Array.isArray(diagnostics.candidates)) continue;
    for (const candidate of diagnostics.candidates) {
      const sourceIndices = [
        candidate.originIndex,
        candidate.displacementIndex,
        candidate.invalidationIndex
      ];
      if (!sourceIndices.every(Number.isInteger) || !Number.isInteger(diagnostics.sweepIndex)) continue;
      const sourceKey = JSON.stringify([
        candidate.direction || null,
        candidate.originalOrderBlockDirection || null,
        ...sourceIndices
      ]);
      if (!sourceSweeps.has(sourceKey)) sourceSweeps.set(sourceKey, new Set());
      sourceSweeps.get(sourceKey).add(diagnostics.sweepIndex);
    }
  }

  return snapshots.flatMap(snapshot => {
    const diagnostics = snapshot?.breakerChronologyDiagnostics;
    if (!diagnostics || !Array.isArray(diagnostics.candidates) || diagnostics.candidates.length === 0) return [];
    const candidates = diagnostics.candidates.map(candidate => {
      const sourceIndices = [
        candidate.originIndex,
        candidate.displacementIndex,
        candidate.invalidationIndex
      ];
      const hasSourceIdentity = sourceIndices.every(Number.isInteger);
      const sourceKey = JSON.stringify([
        candidate.direction || null,
        candidate.originalOrderBlockDirection || null,
        ...sourceIndices
      ]);
      const distinctSweepIndices = hasSourceIdentity && sourceSweeps.has(sourceKey)
        ? [...sourceSweeps.get(sourceKey)].sort((a, b) => a - b)
        : [];
      const rejectionIndex = Number.isInteger(candidate.rejectionIndex)
        ? candidate.rejectionIndex
        : null;
      const sweepIndex = Number.isInteger(diagnostics.sweepIndex)
        ? diagnostics.sweepIndex
        : null;
      const structureIndex = Number.isInteger(diagnostics.structureIndex)
        ? diagnostics.structureIndex
        : null;
      const asOfIndex = Number.isInteger(snapshot.asOfIndex)
        ? snapshot.asOfIndex
        : null;
      const relativeTo = (index, reference, before, at, after) => {
        if (!Number.isInteger(index) || !Number.isInteger(reference)) return "UNAVAILABLE";
        if (index < reference) return before;
        if (index === reference) return at;
        return after;
      };
      let rejectionConfirmationTiming = "NOT_CONFIRMED_AS_OF_CANDLE";
      if (rejectionIndex !== null && asOfIndex !== null) {
        rejectionConfirmationTiming = rejectionIndex > asOfIndex
          ? "AFTER_AS_OF_CANDLE"
          : rejectionIndex === asOfIndex
            ? "CONFIRMED_ON_AS_OF_CANDLE"
            : "CONFIRMED_BEFORE_AS_OF_CANDLE";
      } else if (rejectionIndex !== null) {
        rejectionConfirmationTiming = "AS_OF_INDEX_UNAVAILABLE";
      }
      let rejectionEventTiming = "NOT_CONFIRMED";
      if (rejectionIndex !== null && sweepIndex !== null && structureIndex !== null) {
        rejectionEventTiming = rejectionIndex <= sweepIndex
          ? "PRE_EXISTING_AT_OR_BEFORE_SWEEP"
          : rejectionIndex <= structureIndex
            ? "FORMED_AFTER_SWEEP_BY_STRUCTURE"
            : "POST_STRUCTURE_CONFIRMATION";
      }
      return {
        direction: candidate.direction || null,
        originalOrderBlockDirection: candidate.originalOrderBlockDirection || null,
        originIndex: candidate.originIndex ?? null,
        displacementIndex: candidate.displacementIndex ?? null,
        invalidationIndex: candidate.invalidationIndex ?? null,
        retestIndex: candidate.retestIndex ?? null,
        retestDatetime: candidate.retestDatetime || null,
        rejectionIndex,
        rejectionDatetime: candidate.rejectionDatetime || null,
        rejectionClose: candidate.rejectionClose ?? null,
        rejectionRelativeToSweep: relativeTo(
          rejectionIndex, sweepIndex, "BEFORE_SWEEP", "AT_SWEEP", "AFTER_SWEEP"
        ),
        rejectionRelativeToStructure: relativeTo(
          rejectionIndex, structureIndex, "BEFORE_STRUCTURE", "AT_STRUCTURE", "AFTER_STRUCTURE"
        ),
        rejectionEventTiming,
        rejectionConfirmationTiming,
        sourceReuse: {
          distinctSweepIndices,
          distinctSweepCount: distinctSweepIndices.length,
          reusedAcrossIndependentSweeps: distinctSweepIndices.length > 1
        },
        status: candidate.status || null,
        chronologyStatus: candidate.chronologyStatus || null
      };
    });
    const candleIndices = new Set([
      diagnostics.sweepIndex,
      diagnostics.structureIndex,
      ...candidates.flatMap(candidate => [
        candidate.originIndex,
        candidate.displacementIndex,
        candidate.invalidationIndex,
        candidate.retestIndex,
        candidate.rejectionIndex
      ])
    ]);
    const candleEvidence = [...candleIndices]
      .filter(index => Number.isInteger(index) && index >= 0 && index < candles.length)
      .sort((a, b) => a - b)
      .map(index => {
        const candle = candles[index];
        return {
          index,
          datetime: typeof candle.datetime === "string" ? candle.datetime : null,
          open: candle.open,
          high: candle.high,
          low: candle.low,
          close: candle.close
        };
      });
    return [{
      asOfIndex: snapshot.asOfIndex,
      datetime: snapshot.datetime || null,
      snapshotStatus: snapshot.status || null,
      sweepIndex: diagnostics.sweepIndex ?? null,
      structureIndex: diagnostics.structureIndex ?? null,
      sameDirectionBreakerCount: diagnostics.sameDirectionBreakerCount ?? diagnostics.candidates.length,
      chronologyCounts: diagnostics.chronologyCounts || {},
      candidates,
      candleEvidence
    }];
  });
}

const REPORT_DEFAULT_LIMIT = 5;
const REPORT_MAX_LIMIT = 5;
const REPORT_DEFAULT_RR = [2, 3, 4, 5];

function parseReportList(value, fallback, label) {
  if (value === undefined) return { success: true, values: fallback.slice() };
  if (typeof value !== "string" || value.trim() === "") {
    return { success: false, error: label + " must be a non-empty comma-separated list" };
  }
  const values = value.split(",").map(item => item.trim());
  if (values.some(item => item === "")) {
    return { success: false, error: label + " contains an empty item" };
  }
  if (new Set(values).size !== values.length) {
    return { success: false, error: label + " must not contain duplicates" };
  }
  return { success: true, values };
}

function parseReportRiskRewards(value) {
  if (value === undefined) return { success: true, values: REPORT_DEFAULT_RR.slice() };
  if (typeof value !== "string" || value.trim() === "") {
    return { success: false, error: "riskRewardMultiples must be a non-empty comma-separated list" };
  }
  const raw = value.split(",").map(item => item.trim());
  const values = raw.map(item => item === "" ? NaN : Number(item));
  if (values.length < 1 || values.length > 8 ||
      values.some(item => !Number.isFinite(item) || item <= 0 || item > 20) ||
      new Set(values).size !== values.length) {
    return { success: false, error: "riskRewardMultiples must contain 1 to 8 unique numbers greater than 0 and no more than 20" };
  }
  return { success: true, values };
}

function aggregateReportResults(results, riskRewardMultiples) {
  return riskRewardMultiples.map(riskReward => {
    const aggregate = {
      riskReward,
      combinationsIncluded: 0,
      tradesExecuted: 0,
      wins: 0,
      losses: 0,
      breakeven: 0,
      winRatePercent: 0,
      totalPnl: 0,
      averagePnl: 0,
      averageRealizedR: 0
    };
    let realizedRSum = 0;
    for (const pair of results) {
      if (pair.success !== true) continue;
      const variant = pair.riskRewardComparison?.results?.find(item => item.riskReward === riskReward);
      const stats = variant?.statistics;
      if (!stats || !Number.isFinite(stats.tradesExecuted)) continue;
      aggregate.combinationsIncluded++;
      aggregate.tradesExecuted += stats.tradesExecuted;
      aggregate.wins += Number.isFinite(stats.wins) ? stats.wins : 0;
      aggregate.losses += Number.isFinite(stats.losses) ? stats.losses : 0;
      aggregate.breakeven += Number.isFinite(stats.breakeven) ? stats.breakeven : 0;
      aggregate.totalPnl += Number.isFinite(stats.totalPnl) ? stats.totalPnl : 0;
      if (Number.isFinite(stats.averageRealizedR)) {
        realizedRSum += stats.averageRealizedR * stats.tradesExecuted;
      }
    }
    aggregate.winRatePercent = aggregate.tradesExecuted
      ? aggregate.wins / aggregate.tradesExecuted * 100 : 0;
    aggregate.averagePnl = aggregate.tradesExecuted
      ? aggregate.totalPnl / aggregate.tradesExecuted : 0;
    aggregate.averageRealizedR = aggregate.tradesExecuted
      ? realizedRSum / aggregate.tradesExecuted : 0;
    return aggregate;
  });
}

async function runHistoricalSimulationPair(symbol, interval, riskRewardMultiples, includeBreakerChronologyDetails = false, includeOrderBlockBreakerAudit = false) {
  const result = await getBiquoteMarketData(symbol, interval, { limit: HISTORICAL_LIMITS[interval] });
  const market = result?.body || {};
  if (result?.status !== 200 || market.success !== true) {
    return {
      success: false, symbol, interval, status: "HISTORICAL_DATA_UNAVAILABLE",
      reason: market.error || "Biquote historical candles are unavailable"
    };
  }
  const dataQuality = market.dataQuality || {};
  const completedCandles = (Array.isArray(market.values) ? market.values : [])
    .filter(candle => candle && candle.isOpen !== true);
  const valid = validCompletedCandles(completedCandles);
  if (dataQuality.hasMissingCandles !== false || !valid) {
    return {
      success: false, symbol, interval, status: "HISTORICAL_DATA_FAILED_INTEGRITY",
      reason: "At least 15 valid completed candles with no reported gaps are required",
      dataIntegrity: {
        passed: false, completedCandles: completedCandles.length,
        hasMissingCandles: dataQuality.hasMissingCandles ?? null,
        allCandlesValid: valid
      }
    };
  }
  const backtest = backtestSweepStructureConfluence(completedCandles);
  if (!backtest?.success) {
    return {
      success: false, symbol, interval, status: "BACKTEST_UNAVAILABLE",
      reason: backtest?.error || "Walk-forward backtest could not run"
    };
  }
  const simulation = await simulateSweepStructureTradesWithBiquoteData(
    symbol, completedCandles, backtest,
    { parentInterval: interval, riskRewardMultiples }
  );
  if (!simulation?.success) {
    return {
      success: false, symbol, interval, status: "SIMULATION_UNAVAILABLE",
      reason: simulation?.error || "Historical trade simulation could not run"
    };
  }
  const entryQualityAudit = auditEntryQuality(completedCandles, backtest, {
    riskReward: riskRewardMultiples[0]
  });
  return {
    success: true, symbol, interval, status: "HISTORICAL_SIMULATION_COMPLETE",
    marketData: {
      freshness: market.marketData?.freshness || "UNKNOWN",
      dataDelaySeconds: market.marketData?.dataDelaySeconds ?? null,
      latestCandle: market.marketData?.latestCandle || null
    },
    dataIntegrity: {
      passed: true, completedCandles: completedCandles.length,
      missingCandles: false, liveCandlesExcluded: true
    },
    backtest: {
      method: backtest.method,
      lookAheadProtected: backtest.lookAheadProtected,
      statistics: backtest.statistics
    },
    ...(includeBreakerChronologyDetails ? {
      breakerChronologyDetails: extractBreakerChronologyDetails(backtest, completedCandles)
    } : {}),
    ...(includeOrderBlockBreakerAudit ? {
      orderBlockBreakerAudit: buildOrderBlockBreakerAudit(completedCandles, backtest)
    } : {}),
    riskRewardComparison: simulation.riskRewardComparison,
    entryQualityAudit: entryQualityAudit.success ? entryQualityAudit : null,
    intrabarData: simulation.intrabarData || null
  };
}


async function runM1HistoricalReplay(symbol, direction, minimumRiskReward, res) {
  const result = await getBiquoteMarketData(symbol, "1min", {
    limit: HISTORICAL_LIMITS["1min"]
  });
  const market = result?.body || {};
  if (result?.status !== 200 || market.success !== true) {
    return res.status(200).json({
      success: true, status: "M1_REPLAY_DATA_UNAVAILABLE",
      mode: "m1-historical-replay", source: "Biquote", symbol,
      direction, signal: "NO TRADE",
      reason: market.error || "Biquote M1 historical candles are unavailable"
    });
  }

  const completedCandles = (Array.isArray(market.values) ? market.values : [])
    .filter(candle => candle && candle.isOpen !== true);
  const candlesValid = validCompletedCandles(completedCandles);
  if (market.dataQuality?.hasMissingCandles !== false || !candlesValid) {
    return res.status(200).json({
      success: true, status: "M1_REPLAY_DATA_FAILED_INTEGRITY",
      mode: "m1-historical-replay", source: "Biquote", symbol,
      direction, signal: "NO TRADE",
      reason: "At least 15 valid completed M1 candles with no reported gaps are required",
      dataIntegrity: {
        passed: false, completedCandles: completedCandles.length,
        hasMissingCandles: market.dataQuality?.hasMissingCandles ?? null,
        allCandlesValid: candlesValid
      }
    });
  }

  let higherTimeframeMarket = null;
  let higherTimeframeCandles = null;
  if (direction === "H1") {
    const h1Result = await getBiquoteMarketData(symbol, "1h", {
      limit: HISTORICAL_LIMITS["1h"]
    });
    higherTimeframeMarket = h1Result?.body || {};
    higherTimeframeCandles = (Array.isArray(higherTimeframeMarket.values)
      ? higherTimeframeMarket.values : [])
      .filter(candle => candle && candle.isOpen !== true);
    if (h1Result?.status !== 200 || higherTimeframeMarket.success !== true) {
      return res.status(200).json({
        success: true, status: "M1_REPLAY_H1_DATA_UNAVAILABLE",
        mode: "m1-historical-replay", source: "Biquote", symbol,
        directionSource: "HISTORICAL_COMPLETED_H1_STRUCTURE",
        signal: "NO TRADE",
        reason: higherTimeframeMarket.error || "Biquote H1 historical candles are unavailable"
      });
    }
    if (higherTimeframeMarket.dataQuality?.hasMissingCandles !== false ||
        !validCompletedCandles(higherTimeframeCandles)) {
      return res.status(200).json({
        success: true, status: "M1_REPLAY_H1_DATA_FAILED_INTEGRITY",
        mode: "m1-historical-replay", source: "Biquote", symbol,
        directionSource: "HISTORICAL_COMPLETED_H1_STRUCTURE",
        signal: "NO TRADE",
        reason: "At least 15 valid completed H1 candles with no reported gaps are required",
        higherTimeframeDataIntegrity: {
          passed: false, completedCandles: higherTimeframeCandles.length,
          hasMissingCandles: higherTimeframeMarket.dataQuality?.hasMissingCandles ?? null,
          allCandlesValid: validCompletedCandles(higherTimeframeCandles)
        }
      });
    }
  }

  const replay = direction === "H1"
    ? replayM1PrecisionEntriesWithH1Bias(completedCandles, higherTimeframeCandles, {
        minimumRiskReward
      })
    : replayM1PrecisionEntries(completedCandles, { direction, minimumRiskReward });
  if (replay?.success !== true) {
    return res.status(200).json({
      success: true, status: "M1_REPLAY_UNAVAILABLE",
      mode: "m1-historical-replay", source: "Biquote", symbol,
      direction, signal: "NO TRADE",
      reason: replay?.error || "M1 historical replay could not run"
    });
  }

  const noTradeStatusCounts = {};
  for (const snapshot of replay.snapshots || []) {
    if (snapshot?.result?.signal === "NO TRADE") {
      const status = snapshot.result.status || "UNKNOWN";
      noTradeStatusCounts[status] = (noTradeStatusCounts[status] || 0) + 1;
    }
  }
  const entries = Array.isArray(replay.entries) ? replay.entries : [];
  return res.status(200).json({
    success: true,
    status: "M1_HISTORICAL_REPLAY_COMPLETE",
    mode: "m1-historical-replay",
    source: "Biquote",
    symbol,
    interval: "1min",
    direction: direction === "H1" ? null : direction,
    directionSource: direction === "H1"
      ? "HISTORICAL_COMPLETED_H1_STRUCTURE"
      : "EXPLICITLY_SUPPLIED_HIGHER_TIMEFRAME_DIRECTION",
    higherTimeframeData: direction === "H1" ? {
      timeframe: "1h",
      completedCandles: higherTimeframeCandles.length,
      freshness: higherTimeframeMarket.marketData?.freshness || "UNKNOWN",
      latestCandle: higherTimeframeMarket.marketData?.latestCandle || null,
      missingCandles: false
    } : null,
    minimumRiskReward,
    signal: entries.length ? "HISTORICAL_ENTRIES_FOUND" : "NO HISTORICAL ENTRIES",
    method: replay.method,
    lookAheadProtected: replay.lookAheadProtected === true,
    marketData: {
      freshness: market.marketData?.freshness || "UNKNOWN",
      dataDelaySeconds: market.marketData?.dataDelaySeconds ?? null,
      latestCandle: market.marketData?.latestCandle || null
    },
    dataIntegrity: {
      passed: true, completedCandles: completedCandles.length,
      missingCandles: false, liveCandlesExcluded: true
    },
    summary: {
      snapshotsEvaluated: replay.snapshots?.length || 0,
      entriesFound: entries.length,
      noTradeStatusCounts
    },
    entries,
    limitations: [
      ...(direction === "H1" ? [] : [
        "The higher-timeframe direction is supplied explicitly and held fixed for this replay; it is not recalculated historically."
      ]),
      "Entries are completed-candle close reference decisions, not guaranteed executable fills.",
      "This report does not simulate exits, overlapping positions, spread, slippage, commissions, latency, broker execution, or position sizing.",
      "Historical replay results are not proof of profitability and are not sufficient by themselves to justify live trading."
    ]
  });
}

async function historicalSimulationReport(req, res) {
  const symbolList = parseReportList(req.query.symbols, allowedSymbols, "symbols");
  const intervalList = parseReportList(req.query.intervals, allowedIntervals, "intervals");
  const rrList = parseReportRiskRewards(req.query.riskRewardMultiples);
  const chronologyDetails = parseOptionalBooleanQuery(req.query.includeBreakerChronologyDetails, "includeBreakerChronologyDetails");
  const orderBlockBreakerAudit = parseOptionalBooleanQuery(req.query.includeOrderBlockBreakerAudit, "includeOrderBlockBreakerAudit");
  if (!symbolList.success || !intervalList.success || !rrList.success || !chronologyDetails.success || !orderBlockBreakerAudit.success) {
    return res.status(400).json({
      success: false,
      error: !symbolList.success ? symbolList.error : !intervalList.success ? intervalList.error : !rrList.success ? rrList.error : !chronologyDetails.success ? chronologyDetails.error : orderBlockBreakerAudit.error
    });
  }
  if (symbolList.values.some(value => !allowedSymbols.includes(value))) {
    return res.status(400).json({ success: false, error: "symbols contains an unsupported market symbol" });
  }
  if (intervalList.values.some(value => !allowedIntervals.includes(value))) {
    return res.status(400).json({ success: false, error: "intervals contains an unsupported timeframe" });
  }
  const offsetRaw = req.query.offset === undefined ? 0 : Number(req.query.offset);
  const limitRaw = req.query.limit === undefined ? REPORT_DEFAULT_LIMIT : Number(req.query.limit);
  if (!Number.isInteger(offsetRaw) || offsetRaw < 0 ||
      !Number.isInteger(limitRaw) || limitRaw < 1 || limitRaw > REPORT_MAX_LIMIT) {
    return res.status(400).json({ success: false, error: "offset must be a non-negative integer and limit must be an integer from 1 to 5" });
  }
  const combinations = symbolList.values.flatMap(symbol =>
    intervalList.values.map(interval => ({ symbol, interval }))
  );
  const page = combinations.slice(offsetRaw, offsetRaw + limitRaw);
  const results = [];
  for (const pair of page) {
    try {
      results.push(await runHistoricalSimulationPair(pair.symbol, pair.interval, rrList.values, chronologyDetails.value, orderBlockBreakerAudit.value));
    } catch (error) {
      results.push({
        success: false, symbol: pair.symbol, interval: pair.interval,
        status: "HISTORICAL_SIMULATION_ERROR",
        reason: error?.message || "Unexpected historical simulation error"
      });
    }
  }
  const nextOffset = offsetRaw + page.length < combinations.length
    ? offsetRaw + page.length : null;
  return res.status(200).json({
    success: true,
    status: "HISTORICAL_SIMULATION_REPORT_COMPLETE",
    mode: "historical-simulation-report",
    source: "Biquote",
    pagination: {
      totalCombinations: combinations.length,
      offset: offsetRaw,
      limit: limitRaw,
      returned: results.length,
      nextOffset,
      isComplete: nextOffset === null
    },
    riskRewardMultiples: rrList.values,
    results,
    aggregates: aggregateReportResults(results, rrList.values),
    limitations: [
      "Aggregates cover only the combinations returned on this page; combine trade counts and P&L across pages for a full-universe view.",
      "Historical windows differ by timeframe and provider caps; cross-timeframe totals are descriptive, not a synchronized portfolio backtest.",
      "P&L is expressed in price units per one unit of position, not account currency.",
      "Spread, slippage, commissions, swaps, funding, latency, partial fills, gaps and position sizing are not fully modeled.",
      "Ambiguous exits use ordered tick data, then lower-timeframe candles, then a conservative stop-first fallback.",
      "Historical simulation results are not proof of profitability and are not sufficient by themselves to justify live trading."
    ]
  });
}


function isAuthorizedTelegramWebhook(req) {
  const expected = process.env.TELEGRAM_ALERT_WEBHOOK_SECRET;
  const authorization = req.headers?.authorization;
  if (typeof expected !== "string" || !expected ||
      typeof authorization !== "string" ||
      !authorization.startsWith("Bearer ")) return false;
  const provided = authorization.slice(7);
  const expectedBuffer = Buffer.from(expected);
  const providedBuffer = Buffer.from(provided);
  return expectedBuffer.length === providedBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, providedBuffer);
}

async function handleTelegramAlertWebhook(req, res) {
  if (!isAuthorizedTelegramWebhook(req)) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }
  const alert = req.body?.alert;
  const result = await sendTelegramAlert(alert);
  if (result.success) return res.status(200).json(result);
  const statusCode = result.status === "TELEGRAM_NOT_CONFIGURED" ? 503 : 502;
  return res.status(statusCode).json({
    success: false,
    status: result.status,
    error: result.error
  });
}


async function handleTelegramTestWebhook(req, res) {
  if (!isAuthorizedTelegramWebhook(req)) {
    return res.status(401).json({ success: false, error: "Unauthorized" });
  }
  const result = await sendTelegramTestMessage();
  if (result.success) return res.status(200).json(result);
  const statusCode = result.status === "TELEGRAM_NOT_CONFIGURED" ? 503 : 502;
  return res.status(statusCode).json({
    success: false,
    status: result.status,
    error: result.error
  });
}

module.exports = async (req, res) => {
  if (req.method === "POST") {
    if (req.body?.mode === "telegram-alert") {
      return handleTelegramAlertWebhook(req, res);
    }
    if (req.body?.mode === "telegram-test") {
      return handleTelegramTestWebhook(req, res);
    }
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }
  if (req.method !== "GET") {
    return res.status(405).json({ success: false, error: "Method not allowed" });
  }

  const symbol = req.query.symbol || "XAU/USD";
  const interval = req.query.interval || "1min";
  const mode = req.query.mode || "market-data";

  if (!allowedSymbols.includes(symbol)) {
    return res.status(400).json({ success: false, error: "Unsupported market symbol" });
  }
  if (!allowedIntervals.includes(interval)) {
    return res.status(400).json({ success: false, error: "Unsupported timeframe" });
  }
  if (!["market-data", "historical-simulation", "multi-timeframe-confluence", "historical-simulation-report", "m1-historical-replay"].includes(mode)) {
    return res.status(400).json({ success: false, error: "Unsupported market-data mode" });
  }

  if (mode === "historical-simulation-report") return historicalSimulationReport(req, res);
  if (mode === "m1-historical-replay") {
    const direction = req.query.direction;
    const rawMinimumRiskReward = req.query.minimumRiskReward;
    const minimumRiskReward = rawMinimumRiskReward === undefined ? 2 : Number(rawMinimumRiskReward);
    if (!["BULLISH", "BEARISH", "H1"].includes(direction)) {
      return res.status(400).json({ success: false, error: "direction must be BULLISH, BEARISH, or H1" });
    }
    if (!Number.isFinite(minimumRiskReward) || minimumRiskReward <= 0 || minimumRiskReward > 20) {
      return res.status(400).json({ success: false, error: "minimumRiskReward must be greater than 0 and no more than 20" });
    }
    return runM1HistoricalReplay(symbol, direction, minimumRiskReward, res);
  }

  if (mode === "multi-timeframe-confluence") {
    const rawMinimumRiskReward = req.query.minimumRiskReward;
    const minimumRiskReward = rawMinimumRiskReward === undefined ? 2 : Number(rawMinimumRiskReward);
    if (!Number.isFinite(minimumRiskReward) || minimumRiskReward <= 0 || minimumRiskReward > 20) {
      return res.status(400).json({ success: false, error: "minimumRiskReward must be greater than 0 and no more than 20" });
    }
    const timeframes = ["4h", "1h", "15min", "5min", "1min"];
    const results = await Promise.all(timeframes.map(timeframe =>
      getBiquoteMarketData(symbol, timeframe, { limit: HISTORICAL_LIMITS[timeframe] })
    ));
    const candlesByTimeframe = {};
    const quality = {};

    for (let index = 0; index < timeframes.length; index++) {
      const timeframe = timeframes[index];
      const result = results[index];
      const body = result && result.body ? result.body : {};
      const completed = (Array.isArray(body.values) ? body.values : [])
        .filter(candle => candle && candle.isOpen !== true);
      quality[timeframe] = {
        providerStatus: result?.status || null,
        freshness: body.marketData?.freshness || "UNKNOWN",
        dataDelaySeconds: body.marketData?.dataDelaySeconds ?? null,
        completedCandles: completed.length,
        hasMissingCandles: body.dataQuality?.hasMissingCandles ?? null
      };
      if (result?.status !== 200 || body.success !== true ||
          body.dataQuality?.hasMissingCandles !== false ||
          !validCompletedCandles(completed)) {
        return res.status(200).json({
          success: true,
          status: "MULTI_TIMEFRAME_DATA_UNAVAILABLE",
          mode, signal: "NO TRADE", symbol,
          reason: `Valid completed ${timeframe} candles with no reported gaps are required`,
          dataQuality: quality,
          unavailableTimeframe: timeframe
        });
      }
      candlesByTimeframe[timeframe] = completed;
    }

    const confluence = analyzeMultiTimeframeConfluence(candlesByTimeframe);
    if (!confluence.success) {
      return res.status(200).json({
        success: true, status: "MULTI_TIMEFRAME_ANALYSIS_UNAVAILABLE",
        mode, signal: "NO TRADE", symbol,
        reason: confluence.error || "Multi-timeframe analysis could not run",
        dataQuality: quality
      });
    }
    if (confluence.signal !== "BUY" && confluence.signal !== "SELL") {
      return res.status(200).json({
        success: true, status: confluence.status, system: "AI SMART TRADER",
        mode, source: "Biquote", symbol, signal: "NO TRADE",
        direction: null, confluence, precisionEntry: null,
        reason: confluence.reason, dataQuality: quality,
        limitations: confluence.limitations
      });
    }
    const synchronized = synchronizeCandles(candlesByTimeframe);
    if (!synchronized.success) {
      return res.status(200).json({
        success: true, status: "M1_ENTRY_DATA_UNAVAILABLE", system: "AI SMART TRADER",
        mode, source: "Biquote", symbol, signal: "NO TRADE",
        direction: null, confluence, precisionEntry: null,
        reason: synchronized.error || "Synchronized M1 candles are unavailable",
        dataQuality: quality
      });
    }
    const precisionEntry = analyzeM1PrecisionEntry(
      synchronized.candlesByTimeframe["1min"],
      { direction: confluence.direction, minimumRiskReward }
    );
    const entryConfirmed = precisionEntry.success === true &&
      ["BUY", "SELL"].includes(precisionEntry.signal);
    return res.status(200).json({
      success: true,
      status: entryConfirmed ? "MULTI_TIMEFRAME_ENTRY_CONFIRMED" : precisionEntry.status,
      system: "AI SMART TRADER", mode, source: "Biquote", symbol,
      signal: entryConfirmed ? precisionEntry.signal : "NO TRADE",
      direction: entryConfirmed ? precisionEntry.direction : null,
      analysisTimeframes: confluence.analysisTimeframes,
      asOfTimestamp: synchronized.asOfTimestamp,
      timeframeResults: confluence.timeframeResults,
      confluence, precisionEntry, minimumRiskReward,
      reason: entryConfirmed
        ? "All five timeframes align and the M1 sweep, structure shift, POI retest, and rejection are confirmed."
        : precisionEntry.reason || "M1 precision entry conditions are not confirmed.",
      dataQuality: quality,
      limitations: [...(confluence.limitations || []), ...(precisionEntry.limitations || [])]
    });
  }

  const chronologyDetails = mode === "historical-simulation"
    ? parseOptionalBooleanQuery(req.query.includeBreakerChronologyDetails, "includeBreakerChronologyDetails")
    : { success: true, value: false };
  const orderBlockBreakerAudit = mode === "historical-simulation"
    ? parseOptionalBooleanQuery(req.query.includeOrderBlockBreakerAudit, "includeOrderBlockBreakerAudit")
    : { success: true, value: false };
  if (!chronologyDetails.success || !orderBlockBreakerAudit.success) {
    return res.status(400).json({ success: false, error: chronologyDetails.error || orderBlockBreakerAudit.error });
  }

  let riskRewardMultiples = [2, 3, 4, 5];
  if (mode === "historical-simulation" && req.query.riskRewardMultiples !== undefined) {
    const rawMultiples = String(req.query.riskRewardMultiples).split(",");
    riskRewardMultiples = rawMultiples.map(value => value.trim() === "" ? NaN : Number(value.trim()));
    if (riskRewardMultiples.length === 0 || riskRewardMultiples.length > 8 ||
        riskRewardMultiples.some(value => !Number.isFinite(value) || value <= 0 || value > 20) ||
        new Set(riskRewardMultiples).size !== riskRewardMultiples.length) {
      return res.status(400).json({ success: false, error: "riskRewardMultiples must be 1 to 8 unique comma-separated numbers greater than 0 and no more than 20" });
    }
  }

  const result = await getBiquoteMarketData(
    symbol, interval,
    mode === "historical-simulation" ? { limit: HISTORICAL_LIMITS[interval] } : {}
  );
  if (mode === "market-data") {
    return res.status(result.status).json(result.body);
  }

  const market = result.body || {};
  if (result.status !== 200 || market.success !== true) {
    return res.status(200).json({
      success: true, status: "HISTORICAL_DATA_UNAVAILABLE", mode,
      signal: "NO TRADE", symbol, interval,
      reason: market.error || "Biquote historical candles are unavailable",
      source: "Biquote"
    });
  }

  const dataQuality = market.dataQuality || {};
  const completedCandles = (Array.isArray(market.values) ? market.values : [])
    .filter(candle => candle && candle.isOpen !== true);

  if (dataQuality.hasMissingCandles !== false || !validCompletedCandles(completedCandles)) {
    return res.status(200).json({
      success: true, status: "HISTORICAL_DATA_FAILED_INTEGRITY",
      mode, signal: "NO TRADE", symbol, interval,
      reason: `At least 15 valid completed ${interval} candles with no reported gaps are required`,
      dataIntegrity: {
        passed: false, completedCandles: completedCandles.length,
        hasMissingCandles: dataQuality.hasMissingCandles,
        allCandlesValid: validCompletedCandles(completedCandles)
      }
    });
  }

  // Historical analysis always uses the requested timeframe's own candles.
  // Lower-timeframe candles are used only to resolve ambiguous exits.
  const backtest = backtestSweepStructureConfluence(completedCandles);
  if (!backtest.success) {
    return res.status(200).json({
      success: true, status: "BACKTEST_UNAVAILABLE", mode,
      signal: "NO TRADE", symbol, interval,
      reason: backtest.error || "Walk-forward backtest could not run",
      marketData: market.marketData || {}
    });
  }

  const simulation = await simulateSweepStructureTradesWithBiquoteData(
    symbol, completedCandles, backtest,
    { parentInterval: interval, riskRewardMultiples }
  );
  if (!simulation.success) {
    return res.status(200).json({
      success: true, status: "SIMULATION_UNAVAILABLE", mode,
      signal: "NO TRADE", symbol, interval,
      reason: simulation.error || "Historical trade simulation could not run",
      backtest: backtest.statistics
    });
  }

  return res.status(200).json({
    success: true, status: "HISTORICAL_SIMULATION_COMPLETE",
    system: "AI SMART TRADER", mode, source: "Biquote",
    symbol, interval,
    marketData: {
      freshness: market.marketData?.freshness || "UNKNOWN",
      dataDelaySeconds: market.marketData?.dataDelaySeconds ?? null,
      latestCandle: market.marketData?.latestCandle || null,
      historicalSimulation: true
    },
    dataIntegrity: {
      passed: true, completedCandles: completedCandles.length,
      missingCandles: false, liveCandlesExcluded: true
    },
    analysisTimeframe: interval,
    backtest: {
      method: backtest.method,
      lookAheadProtected: backtest.lookAheadProtected,
      statistics: backtest.statistics
    },
    ...(chronologyDetails.value ? {
      breakerChronologyDetails: extractBreakerChronologyDetails(backtest, completedCandles)
    } : {}),
    ...(orderBlockBreakerAudit.value ? {
      orderBlockBreakerAudit: buildOrderBlockBreakerAudit(completedCandles, backtest)
    } : {}),
    riskRewardComparison: simulation.riskRewardComparison,
    entryQualityAudit: auditEntryQuality(completedCandles, backtest, { riskReward: riskRewardMultiples[0] }),
    primaryRiskReward: riskRewardMultiples[0],
    simulation
  });
};
