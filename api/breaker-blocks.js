const {
  getBiquoteMarketData
} = require("../lib/biquote-market-data");

const {
  analyzeBreakerBlocks
} = require("../lib/breaker-blocks");

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const symbol = req.query.symbol || "XAU/USD";
  const interval = req.query.interval || "5min";

  try {
    const result = await getBiquoteMarketData(
      symbol,
      interval
    );

    const market = result.body;

    if (
      result.status !== 200 ||
      market.success !== true
    ) {
      return res.status(200).json({
        success: false,
        status: "DATA_UNAVAILABLE",
        signal: "NO TRADE",
        error: market.error || "Market data unavailable"
      });
    }

    const marketData = market.marketData || {};
    const dataQuality = market.dataQuality || {};

    if (
      marketData.isValid !== true ||
      marketData.freshness !== "FRESH" ||
      dataQuality.hasMissingCandles !== false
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

    const completedCandles = (
      market.values || []
    ).filter(
      candle => candle.isOpen !== true
    );

    if (completedCandles.length < 25) {
      return res.status(200).json({
        success: false,
        status: "INSUFFICIENT_DATA",
        signal: "NO TRADE",
        completedCandles: completedCandles.length
      });
    }

    const analysis = analyzeBreakerBlocks(
      completedCandles
    );

    if (!analysis.success) {
      return res.status(200).json({
        success: false,
        status: "ANALYSIS_FAILED",
        signal: "NO TRADE",
        error: analysis.error
      });
    }

    return res.status(200).json({
      success: true,
      system: "AI SMART TRADER",
      module: "BREAKER BLOCK ENGINE",
      source: "Biquote",
      symbol,
      interval,
      signal: "NO TRADE",
      analysis,

      dataIntegrity: {
        passed: true,
        candlesReceived: market.values.length,
        completedCandlesAnalyzed:
          completedCandles.length,
        liveCandleExcluded: true,
        missingCandles: false
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      system: "AI SMART TRADER",
      module: "BREAKER BLOCK ENGINE",
      error: "Breaker Block analysis failed",
      details: error.message
    });
  }
};
