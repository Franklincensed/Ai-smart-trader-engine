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
  for (const [name, value] of [
    ["lowerTimeframeCandlesByIndex", options.lowerTimeframeCandlesByIndex],
    ["tickDataByIndex", options.tickDataByIndex]
  ]) {
    if (value !== undefined && (!value || typeof value !== "object" || Array.isArray(value))) {
      return { success: false, error: name + " must be an object keyed by parent candle index" };
    }
  }
  return {
    success: true, riskReward, spread, slippage, stopBuffer,
    lowerTimeframeCandlesByIndex: options.lowerTimeframeCandlesByIndex || {},
    tickDataByIndex: options.tickDataByIndex || {}
  };
}

function validIntrabarCandles(items) {
  return Array.isArray(items) && items.length > 0 && items.every(candle =>
    candle && typeof candle === "object" && !Array.isArray(candle) &&
    [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite) &&
    candle.open > 0 && candle.high >= candle.low &&
    candle.high >= candle.open && candle.high >= candle.close &&
    candle.low <= candle.open && candle.low <= candle.close
  );
}

function resolveWithLowerTimeframe(items, direction, stopPrice, targetPrice) {
  if (!validIntrabarCandles(items)) return null;
  for (const candle of items) {
    const stopHit = direction === "BULLISH"
      ? candle.low <= stopPrice : candle.high >= stopPrice;
    const targetHit = direction === "BULLISH"
      ? candle.high >= targetPrice : candle.low <= targetPrice;
    if (stopHit && targetHit) return null;
    if (stopHit) return "STOP_LOSS_LOWER_TIMEFRAME";
    if (targetHit) return "TAKE_PROFIT_LOWER_TIMEFRAME";
  }
  return null;
}

function resolveWithTicks(items, direction, stopPrice, targetPrice) {
  if (!Array.isArray(items) || items.length === 0) return null;
  let previousTime = -Infinity;
  for (const tick of items) {
    if (!tick || typeof tick !== "object" || !Number.isFinite(tick.price) || tick.price <= 0) return null;
    const time = typeof tick.timestamp === "number"
      ? tick.timestamp : Date.parse(tick.timestamp);
    if (!Number.isFinite(time) || time <= previousTime) return null;
    previousTime = time;
  }

  // Validate the entire sequence before trusting its first level touch.
  // Otherwise an early target could be accepted even when later records
  // reveal that the supplied tick stream is out of chronological order.
  for (const tick of items) {
    const stopHit = direction === "BULLISH"
      ? tick.price <= stopPrice : tick.price >= stopPrice;
    const targetHit = direction === "BULLISH"
      ? tick.price >= targetPrice : tick.price <= targetPrice;
    if (stopHit) return "STOP_LOSS_TICK_DATA";
    if (targetHit) return "TAKE_PROFIT_TICK_DATA";
  }
  return null;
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
  const ambiguityResolution = { tickData: 0, lowerTimeframe: 0, stopFirstFallback: 0 };

  for (const signal of backtestResult.signals) {
    if (!signal || typeof signal !== "object" ||
        !Number.isInteger(signal.asOfIndex) ||
        !["BULLISH", "BEARISH"].includes(signal.direction) ||
        !(signal.riskStopZone || signal.breakerBlock?.zone)) {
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
    const zone = signal.riskStopZone || signal.breakerBlock?.zone;
    if (!zone || !Number.isFinite(zone.high) || !Number.isFinite(zone.low) ||
        zone.high <= zone.low) {
      skipped.push({ signal, reason: "INVALID_RISK_STOP_ZONE" });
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

      if (stopHit && targetHit) {
        const tickResolution = resolveWithTicks(
          settings.tickDataByIndex[i], direction, stopPrice, targetPrice
        );
        const lowerResolution = tickResolution || resolveWithLowerTimeframe(
          settings.lowerTimeframeCandlesByIndex[i], direction, stopPrice, targetPrice
        );
        if (tickResolution) ambiguityResolution.tickData++;
        else if (lowerResolution) ambiguityResolution.lowerTimeframe++;
        else ambiguityResolution.stopFirstFallback++;

        exitIndex = i;
        exitReason = lowerResolution || "STOP_LOSS_SAME_CANDLE_AS_TARGET";
        exitMid = exitReason.startsWith("TAKE_PROFIT") ? targetPrice : stopPrice;
        break;
      }
      if (stopHit) {
        exitIndex = i;
        exitReason = "STOP_LOSS";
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
      costs: { spread: settings.spread, slippage: settings.slippage },
      setupEvidence: signal.setupEvidence || null
    });
  }

  const wins = trades.filter(trade => trade.result === "WIN").length;
  const losses = trades.filter(trade => trade.result === "LOSS").length;
  const breakeven = trades.filter(trade => trade.result === "BREAKEVEN").length;
  const totalPnl = trades.reduce((sum, trade) => sum + trade.pnl, 0);
  const grossProfit = trades.reduce((sum, trade) => sum + Math.max(0, trade.pnl), 0);
  const grossLoss = trades.reduce((sum, trade) => sum + Math.max(0, -trade.pnl), 0);
  let runningPnl = 0;
  let peakPnl = 0;
  let runningR = 0;
  let peakR = 0;
  let maxDrawdown = 0;
  let maxDrawdownR = 0;
  for (const trade of trades) {
    runningPnl += trade.pnl;
    peakPnl = Math.max(peakPnl, runningPnl);
    maxDrawdown = Math.max(maxDrawdown, peakPnl - runningPnl);
    runningR += trade.realizedR;
    peakR = Math.max(peakR, runningR);
    maxDrawdownR = Math.max(maxDrawdownR, peakR - runningR);
  }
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
      ambiguousSameCandleStopAndTarget: "TICK_DATA_THEN_LOWER_TIMEFRAME_THEN_STOP_FIRST",
      intrabarDataContract: {
        tickDataByIndex: "Chronologically ordered [{ timestamp, price }] arrays keyed by parent candle index; timestamps must strictly increase.",
        lowerTimeframeCandlesByIndex: "Chronologically ordered OHLC candle arrays keyed by parent candle index; invalid or still-ambiguous data falls back to stop-first."
      },
      ambiguityResolution,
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
      grossProfit,
      grossLoss,
      profitFactor: grossLoss > 0 ? grossProfit / grossLoss : null,
      profitFactorStatus: grossLoss > 0 ? "CALCULATED" : grossProfit > 0 ? "NO_LOSSES_IN_SAMPLE" : "NO_GROSS_PROFIT_OR_LOSS",
      expectancy: trades.length ? totalPnl / trades.length : 0,
      expectancyR: trades.length
        ? trades.reduce((sum, trade) => sum + trade.realizedR, 0) / trades.length
        : 0,
      averagePnl: trades.length ? totalPnl / trades.length : 0,
      averageRealizedR: trades.length
        ? trades.reduce((sum, trade) => sum + trade.realizedR, 0) / trades.length
        : 0,
      maxDrawdown,
      maxDrawdownR
    },
    trades,
    skipped,
    limitations: [
      "Results depend on the quality and representativeness of the supplied historical candles.",
      "Ambiguous OHLC bars are resolved using supplied ordered tick data first, then supplied lower-timeframe OHLC candles; unresolved or invalid sequences use the conservative stop-first fallback.",
      "Intrabar tick and lower-timeframe data are optional caller-supplied inputs; this simulator does not fetch them from a market-data provider.",
      "Lower-timeframe candles that touch both levels remain ambiguous because their own intrabar sequence is unknown.",
      "Spread and slippage are fixed price-unit assumptions, not historical variable costs.",
      "No commissions, swaps, funding, latency, partial fills, gaps, or position sizing are modeled.",
      "P&L is expressed in price units per one unit of position; it is not account-currency profit.",
      "This simulator is not evidence of profitability and must not be used alone to justify live trading."
    ]
  };
}

function compareSweepStructureRiskRewards(candles, backtestResult, options = {}) {
  if (!options || typeof options !== "object" || Array.isArray(options)) return { success: false, status: "INVALID_OPTIONS", error: "Options must be an object" };
  const riskRewardMultiples = options.riskRewardMultiples === undefined ? [2, 3, 4, 5] : options.riskRewardMultiples;
  if (!Array.isArray(riskRewardMultiples) || riskRewardMultiples.length === 0 || riskRewardMultiples.length > 8 ||
      riskRewardMultiples.some(value => !Number.isFinite(value) || value <= 0 || value > 20) ||
      new Set(riskRewardMultiples).size !== riskRewardMultiples.length) {
    return { success: false, status: "INVALID_OPTIONS", error: "riskRewardMultiples must contain 1 to 8 unique finite numbers greater than 0 and no more than 20" };
  }
  const simulations = [];
  for (const riskReward of riskRewardMultiples) {
    const simulation = simulateSweepStructureTrades(candles, backtestResult, { ...options, riskReward });
    if (!simulation.success) return simulation;
    simulations.push({ riskReward, statistics: simulation.statistics, ambiguityResolution: simulation.executionAssumptions.ambiguityResolution, trades: simulation.trades });
  }
  return {
    success: true, status: "RISK_REWARD_COMPARISON_COMPLETE",
    method: "SAME_WALK_FORWARD_SIGNALS_AND_EXECUTION_DATA_PER_RR_VARIANT",
    riskRewardMultiples: [...riskRewardMultiples],
    comparisons: simulations.map(({ riskReward, statistics, ambiguityResolution }) => ({ riskReward, statistics, ambiguityResolution })),
    simulations
  };
}

module.exports = { simulateSweepStructureTrades, compareSweepStructureRiskRewards };
