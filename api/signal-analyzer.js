const {
  getBiquoteMarketData,
  allowedSymbols,
  allowedIntervals
} = require("../lib/biquote-market-data");

const {
  analyzeSweepStructureConfluence
} = require("../lib/sweep-structure-confluence");

module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const symbol = req.query.symbol || "XAU/USD";
  const interval = req.query.interval || "1min";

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

  try {
    // Get market data directly from the shared Biquote module.
    const result = await getBiquoteMarketData(
      symbol,
      interval
    );

    const market = result.body;

    if (result.status !== 200 || market.success !== true) {
      return res.status(200).json({
        success: true,
        signal: "NO TRADE",
        symbol,
        interval,
        reason: "Market data unavailable or invalid",
        details: market.error || "Market data request failed",
        source: "Biquote"
      });
    }

    const candles = market.values || [];
    const marketData = market.marketData || {};
    const dataQuality = market.dataQuality || {};

    // Validate candle structure.
    const validCandles = candles.every(candle => {
      const values = [
        candle.open,
        candle.high,
        candle.low,
        candle.close
      ];

      return (
        values.every(Number.isFinite) &&
        values.every(value => value > 0) &&
        candle.high >= candle.low &&
        candle.high >= candle.open &&
        candle.high >= candle.close &&
        candle.low <= candle.open &&
        candle.low <= candle.close
      );
    });

    if (
      candles.length < 2 ||
      !validCandles ||
      dataQuality.hasMissingCandles !== false
    ) {
      return res.status(200).json({
        success: true,
        signal: "NO TRADE",
        symbol,
        interval,
        reason: "Market data failed integrity checks",
        dataIntegrity: {
          passed: false,
          candlesAnalyzed: candles.length,
          allCandlesValid: validCandles,
          missingCandles: dataQuality.hasMissingCandles
        }
      });
    }

    // Never use stale or invalid market data.
    if (
      marketData.isValid !== true ||
      marketData.freshness !== "FRESH"
    ) {
      return res.status(200).json({
        success: true,
        signal: "NO TRADE",
        symbol,
        interval,
        reason: "Market data is stale or invalid",
        marketData,
        dataIntegrity: {
          passed: false,
          candlesAnalyzed: candles.length,
          freshness: marketData.freshness
        }
      });
    }

    // Separate completed candles from the live candle.
    const completedCandles = candles.filter(
      candle => candle.isOpen !== true
    );

    if (
      marketData.isLiveCandle === true ||
      completedCandles.length < 2
    ) {
      return res.status(200).json({
        success: true,
        signal: "NO TRADE",
        symbol,
        interval,
        reason: "Latest candle is still forming",
        marketData,
        dataIntegrity: {
          passed: true,
          candlesReceived: candles.length,
          completedCandles: completedCandles.length,
          liveCandleExcluded: true
        }
      });
    }

    // Strategy modules are not implemented yet.
    const strategies = {
      msnr: "PENDING",
      crt: "PENDING",
      volumeProfile: "PENDING",
      ict: "PENDING",
      marketStructure: "PENDING",
      liquidityStructureConfluence: analyzeSweepStructureConfluence(completedCandles)
    };

    return res.status(200).json({
      success: true,
      system: "AI SMART TRADER",
      source: "Biquote",
      symbol,
      interval,
      signal: "NO TRADE",
      reason: "Strategy modules are not implemented yet",

      marketData: {
        latestCandle: marketData.latestCandle,
        freshness: marketData.freshness,
        isValid: marketData.isValid
      },

      dataIntegrity: {
        passed: true,
        candlesReceived: candles.length,
        completedCandlesAnalyzed: completedCandles.length,
        missingCandles: false,
        liveCandleExcluded: true
      },

      strategies
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      system: "AI SMART TRADER",
      signal: "NO TRADE",
      error: "Signal analyzer failed",
      details: error.message
    });
  }
};
