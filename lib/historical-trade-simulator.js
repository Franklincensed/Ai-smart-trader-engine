function validateCandles(candles) {
  if (!Array.isArray(candles) || candles.length < 2) return false;
  return candles.every(candle =>
    candle && typeof candle === "object" && !Array.isArray(candle) &&
    [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) &&
    candle.open > 0 && candle.high > 0 && candle.low > 0 && candle.close > 0 &&
    candle.high >= candle.low &&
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
  const spread = options.spread === undefined ? 0 : options.spread;
  const slippage = options.slippage === undefined ? 0 : options.slippage;
  const stopBuffer = options.stopBuffer === undefined ? 0 : options.stopBuffer;
  if (!Number.isFinite(riskReward) || riskReward <= 0) {
    return { success: false, error: "riskReward must be a finite number greater than zero" };
  }
  for (const [name, value] of [["spread", spread], ["slippage", slippage], ["stopBuffer", stopBuffer]]) {
    if (!Number.isFinite(value) || value < 0) {
      return { success: false, error: name + " must be a finite non-negative number" };
    }
  }
  return { success: true, riskReward, spread, slippage, stopBuffer };
}

function simulateSweepStructureTrades(candles, backtestResult, options = {}) {
  if (!validateCandles(candles)) {
    return { success: false, status: "INVALID_CANDLES", error: "At least two valid OHLC candles are required" };
  }
  if (!backtestResult || typeof backtestResult !== "object" || backtestResult.success !== true ||
      !Array.isArray(backtestResult.signals)) {
    return { success: false, status: "INVALID_BACKTEST", error: "A successful walk-forward result with a signals array is required" };
  }
  const settings = validateOptions(options);
  if (!settings.success) {
    return { success: false, status: "INVALID_OPTIONS", error: settings.error };
  }

  const trades = [];
  const skipped = [];
  const seen = new Set();
  const executionCost = settings.spread / 2 + settings.slippage;

  for (const signal of backtestResult.signals) {
    if (!signal || typeof signal !== "object" ||
        !Number.isInteger(signal.asOfIndex) ||
        !["BULLISH", "BEARISH"].includes(signal.direction) ||
        !signal.breakerBlock || !signal.breakerBlock.zone) {
      skipped.push({ signal, reason: "MISSING_OR_INVALID_SIGNAL_METADATA" });
      continue;
    }
    const key = [signal.direction, signal.sweepIndex, signal.structureIndex,
      signal.breakerConfirmationIndex].join(":");
    if (seen.has(key)) {
      skipped.push({ signal, reason: "DUPLICATE_SIGNAL" });
      continue;
    }
    seen.add(key);

    const entryIndex = signal.asOfIndex + 1;
    if (entryIndex >= candles.length) {
      skipped.push({ signal, reason: "NO_CANDLE_AFTER_CONFIRMATION" });
      continue;
    }
    const zone = signal.breakerBlock.zone;
    if (!Number.isFinite(zone.high) || !Number.isFinite(zone.low) ||
        zone.high <= zone.low) {
      skipped.push({ signal, reason: "INVALID_BREAKER_ZONE" });
      continue;
    }

    const direction = signal.direction;
    const side = direction === "BULLISH" ? "LONG" : "SHORT";
    const entryCandle = candles[entryIndex];
    const entryMid = entryCandle.open;
    const entryPrice = direction === "BULLISH"
      ? entryMid + executionCost
      : entryMid - executionCost;
    const stopPrice = direction === "BULLISH"
      ? zone.low - settings.stopBuffer
      : zone.high + settings.stopBuffer;
    const initialRisk = direction === "BULLISH"
      ? entryPrice - stopPrice
      : stopPrice - entryPrice;

    if (!Number.isFinite(initialRisk) || initialRisk <= 0) {
      skipped.push({ signal, reason: "STOP_NOT_BEYOND_ENTRY" });
      continue;
    }
    const targetPrice = direction === "BULLISH"
      ? entryPrice + initialRisk * settings.riskReward
      : entryPrice - initialRisk * settings.riskReward;

    let exitIndex = null;
    let exitReason = null;
    let exitMid = null;
    for (let i = entryIndex; i < candles.length; i++) {
      const candle = candles[i];
      const stopHit = direction === "BULLISH"
        ? candle.low <= stopPrice
        : candle.high >= stopPrice;
      const targetHit = direction === "BULLISH"
        ? candle.high >= targetPrice
        : candle.low <= targetPrice;

      // Conservative same-candle ambiguity rule: assume the stop was hit first.
      if (stopHit) {
        exitIndex = i;
        exitReason = targetHit ? "STOP_LOSS_SAME_CANDLE_AS_TARGET" : "STOP_LOSS";
        exitMid = stopPrice;
        break;
      }
      if (targetHit) {
        exitIndex = i;
        exitReason = "TAKE_PROFIT";
        exitMid = targetPrice;
        break;
      }
    }

    if (exitIndex === null) {
      exitIndex = candles.length - 1;
      exitReason = "END_OF_DATA";
      exitMid = candles[exitIndex].close;
    }
    const exitPrice = direction === "BULLISH"
      ? exitMid - executionCost
      : exitMid + executionCost;
    const pnl = direction === "BULLISH"
      ? exitPrice - entryPrice
      : entryPrice - exitPrice;
    trades.push({
      direction,
      side,
      signalIndex: signal.asOfIndex,
      entryIndex,
      entryDatetime: entryCandle.datetime || null,
      entryPrice,
      stopPrice,
      targetPrice,
      initialRisk,
      exitIndex,
      exitDatetime: candles[exitIndex].datetime || null,
      exitPrice,
      exitReason,
      pnl,
      result: pnl > 0 ? "WIN" : pnl < 0 ? "LOSS" : "BREAKEVEN",
      realizedR: pnl / initialRisk,
      riskRewardTarget: settings.riskReward,
      costs: { spread: settings.spread, slippage: settings.slippage }
    });
  }

  const wins = trades.filter(trade => trade.result === "WIN").length;
  const losses = trades.filter(trade => trade.result === "LOSS").length;
  const breakeven = trades.filter(trade => trade.result === "BREAKEVEN").length;
  const totalPnl = trades.reduce((sum, trade) => sum + trade.pnl, 0);
  return {
    success: true,
    status: "SIMULATION_COMPLETE",
    method: "NEXT_CANDLE_OPEN_ENTRY_FIXED_RR_STRUCTURAL_STOP",
    executionAssumptions: {
      riskReward: settings.riskReward,
      spread: settings.spread,
      slippage: settings.slippage,
      stopBuffer: settings.stopBuffer,
      spreadAndSlippageAppliedOnEntryAndExit: true,
      ambiguousSameCandleStopAndTarget: "STOP_FIRST",
      positionSizing: "NOT_MODELED",
      pnlUnits: "PRICE_UNITS_PER_ONE_UNIT_OF_POSITION"
    },
    statistics: {
      signalsReceived: backtestResult.signals.length,
      tradesExecuted: trades.length,
      signalsSkipped: skipped.length,
      wins,
      losses,
      breakeven,
      winRatePercent: trades.length ? wins / trades.length * 100 : 0,
      totalPnl,
      averagePnl: trades.length ? totalPnl / trades.length : 0,
      averageRealizedR: trades.length
        ? trades.reduce((sum, trade) => sum + trade.realizedR, 0) / trades.length
        : 0
    },
    trades,
    skipped,
    limitations: [
      "Results depend on the quality and representativeness of the supplied historical candles.",
      "OHLC bars cannot reveal the intrabar order of stop and target touches; ambiguous bars are conservatively treated as stop-first.",
      "Spread and slippage are fixed price-unit assumptions, not historical variable costs.",
      "No commissions, swaps, funding, latency, partial fills, gaps, or position sizing are modeled.",
      "P&L is expressed in price units per one unit of position; it is not account-currency profit.",
      "This simulator is not evidence of profitability and must not be used alone to justify live trading."
    ]
  };
}

module.exports = { simulateSweepStructureTrades };
