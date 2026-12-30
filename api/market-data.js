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

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const symbol = req.query.symbol || "XAU/USD";
  const interval = req.query.interval || "1min";
  const mode = req.query.mode || "market-data";

  if (!allowedSymbols.includes(symbol)) {
    return res.status(400).json({
      success: false,
      error: "Unsupported market symbol"
    });
  }

  if (!allowedIntervals.includes(interval)) {
    return res.status(400).json({
      success: false,
      error: "Unsupported timeframe"
    });
  }

  if (mode !== "market-data" && mode !== "historical-simulation") {
    return res.status(400).json({
      success: false,
      error: "Unsupported market-data mode"
    });
  }

  if (mode === "historical-simulation" && interval !== "5min") {
    return res.status(400).json({
      success: false,
      error: "Historical simulation currently requires interval=5min because intrabar resolution uses one-minute candles"
    });
  }

  const result = await getBiquoteMarketData(
    symbol,
    interval,
    mode === "historical-simulation" ? { limit: 288 } : {}
  );

  if (mode === "market-data") {
    return res.status(result.status).json(result.body);
  }

  const market = result.body || {};
  if (result.status !== 200 || market.success !== true) {
    return res.status(200).json({
      success: true,
      status: "HISTORICAL_DATA_UNAVAILABLE",
      mode,
      signal: "NO TRADE",
      symbol,
      interval,
      reason: market.error || "Biquote historical candles are unavailable",
      source: "Biquote"
    });
  }

  const dataQuality = market.dataQuality || {};
  const completedCandles = (Array.isArray(market.values) ? market.values : [])
    .filter(candle => candle && candle.isOpen !== true);

  if (
    dataQuality.hasMissingCandles !== false ||
    !validCompletedCandles(completedCandles)
  ) {
    return res.status(200).json({
      success: true,
      status: "HISTORICAL_DATA_FAILED_INTEGRITY",
      mode,
      signal: "NO TRADE",
      symbol,
      interval,
      reason: "At least 15 valid completed five-minute candles with no reported gaps are required",
      dataIntegrity: {
        passed: false,
        completedCandles: completedCandles.length,
        hasMissingCandles: dataQuality.hasMissingCandles,
        allCandlesValid: validCompletedCandles(completedCandles)
      }
    });
  }

  // Historical simulation is allowed to use completed bars even when the
  // latest bar is stale because the market is closed. Freshness is reported,
  // not silently represented as live data.
  const backtest = backtestSweepStructureConfluence(completedCandles);
  if (!backtest.success) {
    return res.status(200).json({
      success: true,
      status: "BACKTEST_UNAVAILABLE",
      mode,
      signal: "NO TRADE",
      symbol,
      interval,
      reason: backtest.error || "Walk-forward backtest could not run",
      marketData: market.marketData || {}
    });
  }

  const simulation = await simulateSweepStructureTradesWithBiquoteData(
    symbol,
    completedCandles,
    backtest,
    { parentInterval: "5min" }
  );

  if (!simulation.success) {
    return res.status(200).json({
      success: true,
      status: "SIMULATION_UNAVAILABLE",
      mode,
      signal: "NO TRADE",
      symbol,
      interval,
      reason: simulation.error || "Historical trade simulation could not run",
      backtest: backtest.statistics
    });
  }

  return res.status(200).json({
    success: true,
    status: "HISTORICAL_SIMULATION_COMPLETE",
    system: "AI SMART TRADER",
    mode,
    source: "Biquote",
    symbol,
    interval,
    marketData: {
      freshness: market.marketData?.freshness || "UNKNOWN",
      dataDelaySeconds: market.marketData?.dataDelaySeconds ?? null,
      latestCandle: market.marketData?.latestCandle || null,
      historicalSimulation: true
    },
    dataIntegrity: {
      passed: true,
      completedCandles: completedCandles.length,
      missingCandles: false,
      liveCandlesExcluded: true
    },
    backtest: {
      method: backtest.method,
      lookAheadProtected: backtest.lookAheadProtected,
      statistics: backtest.statistics
    },
    simulation
  });
};
