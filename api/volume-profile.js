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

  // TEMPORARY BINANCE VOLUME DIAGNOSTIC
  // Activated only with diagnostic=binance

  if (req.query.diagnostic === "binance") {

    try {

      const url =
        "https://data-api.binance.vision/api/v3/klines" +
        "?symbol=BTCUSDT&interval=5m&limit=6";

      const response = await fetch(url);

      if (!response.ok) {
        return res.status(502).json({
          success: false,
          status: "BINANCE_DATA_UNAVAILABLE",
          httpStatus: response.status
        });
      }

      const data = await response.json();

      if (!Array.isArray(data)) {
        return res.status(502).json({
          success: false,
          status: "INVALID_BINANCE_RESPONSE",
          response: data
        });
      }

      const candles = data.map(candle => ({
        openTime: new Date(
          Number(candle[0])
        ).toISOString(),

        open: Number(candle[1]),
        high: Number(candle[2]),
        low: Number(candle[3]),
        close: Number(candle[4]),

        volume: Number(candle[5]),

        closeTime: new Date(
          Number(candle[6])
        ).toISOString(),

        quoteAssetVolume: Number(candle[7]),
        numberOfTrades: Number(candle[8]),

        takerBuyBaseVolume: Number(candle[9]),
        takerBuyQuoteVolume: Number(candle[10]),

        isOpen: Number(candle[6]) >= Date.now()
      }));

      const positiveVolumeCandles =
        candles.filter(
          candle =>
            Number.isFinite(candle.volume) &&
            candle.volume > 0
        );

      return res.status(200).json({

        success: true,

        system: "AI SMART TRADER",

        diagnostic: "BINANCE VOLUME TEST",

        source: "Binance Spot",

        symbol: "BTCUSDT",

        interval: "5m",

        totalCandles: candles.length,

        positiveVolumeCandles:
          positiveVolumeCandles.length,

        genuineVolumeAvailable:
          positiveVolumeCandles.length > 0,

        volumeType:
          "Binance Spot traded base-asset volume",

        signal: "NO TRADE",

        candles

      });

    } catch (error) {

      return res.status(502).json({
        success: false,
        status: "BINANCE_CONNECTION_FAILED",
        error: error.message
      });

    }

  }


  // EXISTING BIQUOTE VOLUME PROFILE ENGINE
  // Preserved for normal requests.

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
