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
const { analyzeM1PrecisionEntry } = require("../lib/m1-precision-entry");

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

module.exports = async (req, res) => {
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
  if (!["market-data", "historical-simulation", "multi-timeframe-confluence"].includes(mode)) {
    return res.status(400).json({ success: false, error: "Unsupported market-data mode" });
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
    riskRewardComparison: simulation.riskRewardComparison,
    primaryRiskReward: riskRewardMultiples[0],
    simulation
  });
};
