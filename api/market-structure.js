const {
  getBiquoteMarketData,
  allowedSymbols,
  allowedIntervals
} = require("../lib/biquote-market-data");

const {
  analyzeMarketStructure
} = require("../lib/market-structure");

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const query = req.query && typeof req.query === "object"
    ? req.query
    : {};

  const symbol = query.symbol || "XAU/USD";
  const interval = query.interval || "5min";

  // Reject malformed or unsupported requests before calling the data provider.
  if (
    typeof symbol !== "string" ||
    typeof interval !== "string" ||
    !allowedSymbols.includes(symbol) ||
    !allowedIntervals.includes(interval)
  ) {
    return res.status(400).json({
      success: false,
      status: "INVALID_REQUEST",
      signal: "NO TRADE",
      error: "Unsupported or invalid market symbol or timeframe"
    });
  }

  try {
    // Retrieve market data directly from Biquote.
    const result = await getBiquoteMarketData(
      symbol,
      interval
    );

    // Validate the provider response envelope before reading its fields.
    if (
      result == null ||
      typeof result !== "object" ||
      result.body == null ||
      typeof result.body !== "object" ||
      Array.isArray(result.body)
    ) {
      return res.status(200).json({
        success: false,
        status: "DATA_UNAVAILABLE",
        signal: "NO TRADE",
        symbol,
        interval,
        error: "Market data provider returned an invalid response"
      });
    }

    const market = result.body;

    if (result.status !== 200 || market.success !== true) {
      return res.status(200).json({
        success: false,
        status: "DATA_UNAVAILABLE",
        signal: "NO TRADE",
        symbol,
        interval,
        error: market.error || "Market data unavailable"
      });
    }

    const marketData = market.marketData || {};
    const dataQuality = market.dataQuality || {};

    // Reject stale or unreliable data.
    if (
      marketData.isValid !== true ||
      marketData.freshness !== "FRESH" ||
      dataQuality.hasMissingCandles !== false ||
      dataQuality.allCandlesValid !== true
    ) {
      return res.status(200).json({
        success: false,
        status: "DATA_UNRELIABLE",
        signal: "NO TRADE",
        symbol,
        interval,
        reason: "Market data is stale or unreliable",
        marketData,
        dataQuality
      });
    }

    // A missing collection is empty; a non-array collection is malformed.
    const receivedCandles = market.values == null ? [] : market.values;

    if (!Array.isArray(receivedCandles)) {
      return res.status(200).json({
        success: false,
        status: "DATA_UNRELIABLE",
        signal: "NO TRADE",
        symbol,
        interval,
        reason: "Market data values must be an array of candles"
      });
    }

    // Use completed candles only.
    const liveCandleExcluded = receivedCandles.some(
      candle => candle != null && candle.isOpen === true
    );
    const completedCandles = receivedCandles.filter(
      candle => candle == null || candle.isOpen !== true
    );

    if (completedCandles.length < 12) {
      return res.status(200).json({
        success: false,
        status: "INSUFFICIENT_DATA",
        signal: "NO TRADE",
        reason: "At least 12 completed candles are required",
        completedCandles: completedCandles.length
      });
    }

    // Run the Market Structure Engine.
    const analysis = analyzeMarketStructure(
      completedCandles
    );

    return res.status(200).json({
      success: analysis.success,
      system: "AI SMART TRADER",
      module: "MARKET STRUCTURE ENGINE",
      source: "Biquote",
      symbol,
      interval,
      signal: "NO TRADE",
      analysis,
      dataIntegrity: {
        passed: analysis.success === true,
        candlesReceived: receivedCandles.length,
        completedCandlesAnalyzed: completedCandles.length,
        liveCandleExcluded,
        missingCandles: false
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      system: "AI SMART TRADER",
      module: "MARKET STRUCTURE ENGINE",
      signal: "NO TRADE",
      symbol,
      interval,
      error: "Market structure analysis failed",
      details: error.message
    });
  }
};
