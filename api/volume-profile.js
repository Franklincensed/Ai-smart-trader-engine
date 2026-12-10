const {
  getBiquoteMarketData
} = require("../lib/biquote-market-data");

const {
  analyzeVolumeProfile
} = require("../lib/volume-profile");

const BINANCE_INTERVALS = {
  "1m": "1m",
  "1min": "1m",
  "5m": "5m",
  "5min": "5m",
  "15m": "15m",
  "15min": "15m",
  "1h": "1h",
  "1hr": "1h",
  "1hour": "1h",
  "4h": "4h",
  "4hr": "4h",
  "4hour": "4h"
};

function getBinanceSymbol(symbol) {
  const normalized = String(symbol)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

  const supportedQuotes = [
    "USDT",
    "USDC",
    "BTC",
    "ETH",
    "BNB"
  ];

  for (const quote of supportedQuotes) {
    if (
      normalized.endsWith(quote) &&
      normalized.length > quote.length
    ) {
      return normalized;
    }
  }

  return null;
}

async function getBinanceCandles(symbol, interval) {
  const binanceSymbol = getBinanceSymbol(symbol);
  const binanceInterval = BINANCE_INTERVALS[
    String(interval).toLowerCase()
  ];

  if (!binanceSymbol || !binanceInterval) {
    return {
      success: false,
      error: "Unsupported Binance symbol or timeframe"
    };
  }

  const url =
    "https://data-api.binance.vision/api/v3/klines" +
    `?symbol=${encodeURIComponent(binanceSymbol)}` +
    `&interval=${encodeURIComponent(binanceInterval)}` +
    "&limit=30";

  const response = await fetch(url);

  if (!response.ok) {
    return {
      success: false,
      error: "Binance market data unavailable",
      httpStatus: response.status
    };
  }

  const data = await response.json();

  if (!Array.isArray(data)) {
    return {
      success: false,
      error: "Invalid Binance response"
    };
  }

  const now = Date.now();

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

    isOpen: Number(candle[6]) >= now
  }));

  const completedCandles = candles.filter(
    candle => candle.isOpen === false
  );

  if (completedCandles.length < 20) {
    return {
      success: false,
      error: "Insufficient completed Binance candles",
      completedCandles: completedCandles.length
    };
  }

  for (const candle of completedCandles) {
    if (
      !Number.isFinite(candle.volume) ||
      candle.volume <= 0
    ) {
      return {
        success: false,
        error: "Genuine Binance volume unavailable"
      };
    }
  }

  return {
    success: true,
    symbol: binanceSymbol,
    interval: binanceInterval,
    candles: completedCandles,
    source: "Binance Spot",
    volumeType: "Genuine traded base-asset volume"
  };
}

module.exports = async (req, res) => {

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const symbol = req.query.symbol || "XAU/USD";
  const interval = req.query.interval || "5min";

  // TEMPORARY BINANCE DIAGNOSTIC

  if (req.query.diagnostic === "binance") {
    try {
      const test = await getBinanceCandles(
        "BTCUSDT",
        "5m"
      );

      return res.status(
        test.success ? 200 : 502
      ).json({
        success: test.success,
        system: "AI SMART TRADER",
        diagnostic: "BINANCE VOLUME TEST",
        ...test,
        signal: "NO TRADE"
      });

    } catch (error) {
      return res.status(502).json({
        success: false,
        status: "BINANCE_CONNECTION_FAILED",
        error: error.message
      });
    }
  }

  try {

    // CRYPTOCURRENCY: BINANCE

    const binanceSymbol = getBinanceSymbol(symbol);

    if (binanceSymbol) {

      const market = await getBinanceCandles(
        binanceSymbol,
        interval
      );

      if (!market.success) {
        return res.status(200).json({
          success: false,
          status: "CRYPTO_DATA_UNAVAILABLE",
          signal: "NO TRADE",
          symbol,
          interval,
          error: market.error
        });
      }

      const analysis = analyzeVolumeProfile(
        market.candles
      );

      if (!analysis.success) {
        return res.status(200).json({
          success: false,
          status: "VOLUME_DATA_UNAVAILABLE",
          signal: "NO TRADE",
          error: analysis.error
        });
      }

      return res.status(200).json({
        success: true,
        system: "AI SMART TRADER",
        module: "VOLUME PROFILE ENGINE",
        source: market.source,
        volumeType: market.volumeType,
        symbol: market.symbol,
        interval: market.interval,
        signal: "NO TRADE",
        analysis,
        dataIntegrity: {
          passed: true,
          candlesReceived: market.candles.length,
          completedCandlesAnalyzed:
            market.candles.length,
          liveCandleExcluded: true,
          genuineVolumeUsed: true,
          tickVolumeUsed: false
        }
      });
    }

    // GOLD AND FOREX: EXISTING BIQUOTE PATH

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
