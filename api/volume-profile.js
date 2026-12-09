const {
  getBiquoteMarketData
} = require("../lib/biquote-market-data");

const {
  analyzeVolumeProfile
} = require("../lib/volume-profile");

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

    if (completedCandles.length < 20) {
      return res.status(200).json({
        success: false,
        status: "INSUFFICIENT_DATA",
        signal: "NO TRADE",
        completedCandles: completedCandles.length
      });
    }

    const analysis = analyzeVolumeProfile(
      completedCandles
    );

    if (!analysis.success) {
      return res.status(200).json({
        success: false,
        status: "VOLUME_DATA_UNAVAILABLE",
        signal: "NO TRADE",
        symbol,
        interval,
        error: analysis.error,
        volumeField: "volume",
        tickVolumeUsed: false
      });
    }

    return res.status(200).json({
      success: true,
      system: "AI SMART TRADER",
      module: "VOLUME PROFILE ENGINE",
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
        missingCandles: false,
        tickVolumeUsed: false
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      system: "AI SMART TRADER",
      module: "VOLUME PROFILE ENGINE",
      error: "Volume Profile analysis failed",
      details: error.message
    });
  }
};
