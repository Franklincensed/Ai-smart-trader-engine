function validCandles(candles) {
  return Array.isArray(candles) && candles.length >= 2 && candles.every(candle =>
    candle && typeof candle === "object" && !Array.isArray(candle) &&
    [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) &&
    candle.open > 0 && candle.high >= candle.low &&
    candle.high >= candle.open && candle.high >= candle.close &&
    candle.low <= candle.open && candle.low <= candle.close
  );
}

function validateOptions(options) {
  if (options === undefined) options = {};
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    return { success: false, error: "Options must be an object" };
  }
  const riskReward = options.riskReward === undefined ? 2 : options.riskReward;
  const stopBuffer = options.stopBuffer === undefined ? 0 : options.stopBuffer;
  if (!Number.isFinite(riskReward) || riskReward <= 0 || riskReward > 20) {
    return { success: false, error: "riskReward must be a finite number greater than 0 and no more than 20" };
  }
  if (!Number.isFinite(stopBuffer) || stopBuffer < 0) {
    return { success: false, error: "stopBuffer must be a finite non-negative number" };
  }
  return { success: true, riskReward, stopBuffer };
}

function summarize(trades, signalsReceived, retestsNotFound) {
  const wins = trades.filter(trade => trade.result === "WIN").length;
  const losses = trades.filter(trade => trade.result === "LOSS").length;
  const breakeven = trades.filter(trade => trade.result === "BREAKEVEN").length;
  const totalR = trades.reduce((sum, trade) => sum + trade.realizedR, 0);
  return {
    signalsReceived,
    tradesExecuted: trades.length,
    retestsNotFound,
    wins,
    losses,
    breakeven,
    winRatePercent: trades.length ? wins / trades.length * 100 : 0,
    averageRealizedR: trades.length ? totalR / trades.length : 0,
    totalRealizedR: totalR
  };
}

function resolveTrade(candles, signal, entryIndex, entryPrice, method, settings) {
  const bullish = signal.direction === "BULLISH";
  const zone = signal.breakerBlock.zone;
  const stopPrice = bullish ? zone.low - settings.stopBuffer : zone.high + settings.stopBuffer;
  const initialRisk = bullish ? entryPrice - stopPrice : stopPrice - entryPrice;
  if (!Number.isFinite(initialRisk) || initialRisk <= 0) return null;
  const targetPrice = bullish
    ? entryPrice + initialRisk * settings.riskReward
    : entryPrice - initialRisk * settings.riskReward;

  let exitIndex = candles.length - 1;
  let exitPrice = candles[exitIndex].close;
  let exitReason = "END_OF_DATA";
  for (let index = entryIndex; index < candles.length; index++) {
    const candle = candles[index];
    const stopHit = bullish ? candle.low <= stopPrice : candle.high >= stopPrice;
    const targetHit = bullish ? candle.high >= targetPrice : candle.low <= targetPrice;
    if (stopHit) {
      exitIndex = index;
      exitPrice = stopPrice;
      exitReason = stopHit && targetHit ? "STOP_FIRST_SAME_CANDLE" : "STOP_LOSS";
      break;
    }
    if (targetHit) {
      exitIndex = index;
      exitPrice = targetPrice;
      exitReason = "TAKE_PROFIT";
      break;
    }
  }
  const pnl = bullish ? exitPrice - entryPrice : entryPrice - exitPrice;
  return {
    method,
    direction: signal.direction,
    signalIndex: signal.asOfIndex,
    entryIndex,
    entryDatetime: candles[entryIndex].datetime || null,
    entryPrice,
    breakerZone: { high: zone.high, low: zone.low, midpoint: (zone.high + zone.low) / 2 },
    distanceToBreakerZone: entryPrice > zone.high
      ? entryPrice - zone.high
      : entryPrice < zone.low ? zone.low - entryPrice : 0,
    stopPrice,
    targetPrice,
    initialRisk,
    exitIndex,
    exitDatetime: candles[exitIndex].datetime || null,
    exitPrice,
    exitReason,
    pnl,
    result: pnl > 0 ? "WIN" : pnl < 0 ? "LOSS" : "BREAKEVEN",
    realizedR: pnl / initialRisk
  };
}

function auditEntryQuality(candles, backtestResult, options = {}) {
  if (!validCandles(candles)) {
    return { success: false, status: "INVALID_CANDLES", error: "At least two valid OHLC candles are required" };
  }
  if (!backtestResult || typeof backtestResult !== "object" ||
      backtestResult.success !== true || !Array.isArray(backtestResult.signals)) {
    return { success: false, status: "INVALID_BACKTEST", error: "A successful walk-forward result with a signals array is required" };
  }
  const settings = validateOptions(options);
  if (!settings.success) return { success: false, status: "INVALID_OPTIONS", error: settings.error };

  const marketEntries = [];
  const retestEntries = [];
  const skipped = [];
  let retestsNotFound = 0;
  for (const signal of backtestResult.signals) {
    if (!signal || !Number.isInteger(signal.asOfIndex) ||
        signal.asOfIndex < 0 || signal.asOfIndex >= candles.length - 1 ||
        !["BULLISH", "BEARISH"].includes(signal.direction) ||
        !signal.breakerBlock?.zone ||
        !Number.isFinite(signal.breakerBlock.zone.high) ||
        !Number.isFinite(signal.breakerBlock.zone.low) ||
        signal.breakerBlock.zone.high <= signal.breakerBlock.zone.low) {
      skipped.push({ signal, reason: "INVALID_SIGNAL_OR_BREAKER_ZONE" });
      continue;
    }
    const zone = signal.breakerBlock.zone;
    const nextIndex = signal.asOfIndex + 1;
    const marketTrade = resolveTrade(candles, signal, nextIndex, candles[nextIndex].open, "NEXT_CANDLE_OPEN", settings);
    if (marketTrade) marketEntries.push(marketTrade);
    else skipped.push({ signal, reason: "MARKET_ENTRY_STOP_NOT_BEYOND_ENTRY" });

    const midpoint = (zone.high + zone.low) / 2;
    let retestIndex = -1;
    for (let index = nextIndex; index < candles.length; index++) {
      const candle = candles[index];
      if (candle.low <= midpoint && candle.high >= midpoint) {
        retestIndex = index;
        break;
      }
    }
    if (retestIndex === -1) {
      retestsNotFound++;
      continue;
    }
    const retestTrade = resolveTrade(candles, signal, retestIndex, midpoint, "BREAKER_MIDPOINT_RETEST", settings);
    if (retestTrade) retestEntries.push(retestTrade);
    else skipped.push({ signal, reason: "RETEST_ENTRY_STOP_NOT_BEYOND_ENTRY" });
  }

  return {
    success: true,
    status: "ENTRY_QUALITY_AUDIT_COMPLETE",
    method: "NEXT_CANDLE_OPEN_VS_FIRST_POST_CONFIRMATION_BREAKER_MIDPOINT_RETEST",
    lookAheadProtected: true,
    executionRules: {
      marketEntry: "Next candle open after the completed full-sequence confirmation",
      retestEntry: "First later candle whose range crosses the Breaker zone midpoint; assumed midpoint fill",
      stop: "Beyond the opposite Breaker zone boundary plus optional stopBuffer",
      sameCandleStopAndTarget: "Conservative stop-first",
      costs: "Spread, slippage, commissions, swaps and latency are not modeled",
      endOfData: "Open trades are marked to the final available candle close"
    },
    riskReward: settings.riskReward,
    comparisons: {
      nextCandleOpen: {
        statistics: summarize(marketEntries, backtestResult.signals.length, 0),
        trades: marketEntries
      },
      breakerMidpointRetest: {
        statistics: summarize(retestEntries, backtestResult.signals.length, retestsNotFound),
        trades: retestEntries
      }
    },
    skipped,
    limitations: [
      "The midpoint retest is a hypothetical limit fill when a candle range crosses the midpoint; OHLC data cannot prove the exact intrabar fill sequence.",
      "Both entry methods use the same structural stop and risk/reward multiple, but their entry prices and risk sizes differ.",
      "Same-candle stop and target touches use conservative stop-first resolution.",
      "Spread, slippage, commissions, swaps, funding, latency, partial fills, gaps and position sizing are not modeled.",
      "Results are historical diagnostics, not proof of profitability or a live-trading recommendation."
    ]
  };
}

module.exports = { auditEntryQuality };
