const {
  getBiquoteMarketData
} = require("../lib/biquote-market-data");

const {
  analyzeVolumeProfile
} = require("../lib/volume-profile");

const {
  analyzeTickActivityProfile
} = require("../lib/tick-activity-profile");

// SUPPORTED MARKETS

const SUPPORTED_BIQUOTE_SYMBOLS = [
  "XAU/USD",
  "EUR/USD",
  "GBP/USD",
  "USD/JPY",
  "AUD/USD",
  "USD/CAD",
  "USD/CHF",
  "NZD/USD",
  "EUR/JPY",
  "GBP/JPY",
  "BTC/USD",
  "ETH/USD"
];

// Common timeframes supported by both providers

const SUPPORTED_INTERVALS = [
  "1min",
  "5min",
  "15min",
  "1h",
  "4h"
];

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

// BINANCE SYMBOL VALIDATION

function getBinanceSymbol(symbol) {
  const normalized = String(symbol)
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");

  const supportedSymbols = {
    BTCUSD: "BTCUSDT",
    BTCUSDT: "BTCUSDT",
    ETHUSD: "ETHUSDT",
    ETHUSDT: "ETHUSDT"
  };

  return supportedSymbols[normalized] || null;
}

// BINANCE MARKET DATA

async function getBinanceCandles(symbol, interval) {
  const binanceSymbol = getBinanceSymbol(symbol);

  const binanceInterval = BINANCE_INTERVALS[
    String(interval).toLowerCase()
  ];

  const intervalDurations = {
    "1m": 60000,
    "5m": 300000,
    "15m": 900000,
    "1h": 3600000,
    "4h": 14400000
  };

  const intervalMs = intervalDurations[binanceInterval];

  if (!binanceSymbol || !intervalMs) {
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

  const response = await fetch(url, {
    cache: "no-store"
  });

  if (!response.ok) {
    return {
      success: false,
      error: "Binance market data unavailable",
      httpStatus: response.status
    };
  }

  const data = await response.json();

  if (!Array.isArray(data) || data.length < 21) {
    return {
      success: false,
      error: "Insufficient Binance candle history"
    };
  }

  // Validate the raw kline structure before reading array positions or
  // converting values. Malformed provider rows must fail closed as data
  // errors instead of throwing an unexpected runtime exception.
  const requiredKlineIndexes = [0, 1, 2, 3, 4, 5, 6];

  if (
    data.some(candle =>
      !Array.isArray(candle) ||
      candle.length < 7 ||
      requiredKlineIndexes.some(index =>
        candle[index] === null ||
        candle[index] === undefined ||
        (typeof candle[index] !== "number" &&
          typeof candle[index] !== "string") ||
        (typeof candle[index] === "string" &&
          candle[index].trim() === "")
      )
    )
  ) {
    return {
      success: false,
      error: "Invalid Binance candle values"
    };
  }

  const now = Date.now();

  const candles = data.map(candle => ({
    openTime: Number(candle[0]),
    open: Number(candle[1]),
    high: Number(candle[2]),
    low: Number(candle[3]),
    close: Number(candle[4]),
    volume: Number(candle[5]),
    closeTime: Number(candle[6]),
    quoteAssetVolume: Number(candle[7]),
    numberOfTrades: Number(candle[8]),
    takerBuyBaseVolume: Number(candle[9]),
    takerBuyQuoteVolume: Number(candle[10])
  }));

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];

    if (
      ![
        candle.openTime,
        candle.open,
        candle.high,
        candle.low,
        candle.close,
        candle.volume,
        candle.closeTime
      ].every(Number.isFinite)
    ) {
      return {
        success: false,
        error: "Invalid Binance candle values"
      };
    }

    if (
      candle.open <= 0 ||
      candle.high <= 0 ||
      candle.low <= 0 ||
      candle.close <= 0 ||
      candle.high < candle.low ||
      candle.open > candle.high ||
      candle.open < candle.low ||
      candle.close > candle.high ||
      candle.close < candle.low
    ) {
      return {
        success: false,
        error: "Invalid Binance OHLC data"
      };
    }

    if (
      !Number.isSafeInteger(candle.openTime) ||
      !Number.isSafeInteger(candle.closeTime) ||
      candle.openTime < 0 ||
      candle.closeTime < 0
    ) {
      return {
        success: false,
        error: "Invalid Binance candle timestamps"
      };
    }

    if (
      candle.closeTime !==
      candle.openTime + intervalMs - 1
    ) {
      return {
        success: false,
        error: "Invalid candle duration"
      };
    }

    if (candle.openTime > now + 60000) {
      return {
        success: false,
        error: "Future candle timestamp detected"
      };
    }

    if (i > 0) {
      const previous = candles[i - 1];

      const difference =
        candle.openTime - previous.openTime;

      if (difference <= 0) {
        return {
          success: false,
          error: "Duplicate or incorrectly ordered candles"
        };
      }

      if (difference !== intervalMs) {
        return {
          success: false,
          error: "Missing Binance candles detected"
        };
      }
    }
  }

  const completedCandles = candles.filter(
    candle => candle.closeTime < now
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

  const latestCompleted =
    completedCandles[completedCandles.length - 1];

  const candleAge =
    now - (latestCompleted.closeTime + 1);

  if (
    candleAge < 0 ||
    candleAge > intervalMs * 2
  ) {
    return {
      success: false,
      error: "Binance market data is stale"
    };
  }

  return {
    success: true,
    symbol: binanceSymbol,
    interval: binanceInterval,

    candles: completedCandles.map(candle => ({
      ...candle,
      openTime: new Date(
        candle.openTime
      ).toISOString(),
      closeTime: new Date(
        candle.closeTime
      ).toISOString(),
      isOpen: false
    })),

    source: "Binance Spot",
    volumeType: "Genuine traded base-asset volume",

    dataQuality: {
      passed: true,
      missingCandles: false,
      duplicateCandles: false,
      chronologicalOrder: true,
      staleData: false,
      futureTimestamps: false,
      invalidOHLC: false,
      genuineVolume: true,
      liveCandleExcluded: true
    }
  };
}

// MAIN API HANDLER

module.exports = async (req, res) => {

  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const query = req.query || {};

  // INPUT VALIDATION

  const symbolProvided =
    Object.prototype.hasOwnProperty.call(query, "symbol");

  const intervalProvided =
    Object.prototype.hasOwnProperty.call(query, "interval");

  if (
    symbolProvided &&
    (
      typeof query.symbol !== "string" ||
      query.symbol.trim() === ""
    )
  ) {
    return res.status(400).json({
      success: false,
      error: "Invalid market symbol"
    });
  }

  if (
    intervalProvided &&
    (
      typeof query.interval !== "string" ||
      query.interval.trim() === ""
    )
  ) {
    return res.status(400).json({
      success: false,
      error: "Invalid timeframe"
    });
  }

  if (
    query.profileType !== undefined &&
    typeof query.profileType !== "string"
  ) {
    return res.status(400).json({
      success: false,
      error: "Invalid profile type"
    });
  }

  const profileType =
    query.profileType === undefined
      ? "volume"
      : query.profileType.trim().toLowerCase();

  if (!profileType) {
    return res.status(400).json({
      success: false,
      error: "Unsupported profile type"
    });
  }

  // RESTORED SYMBOL AND INTERVAL DECLARATIONS

  const symbol = symbolProvided
    ? query.symbol.trim().toUpperCase()
    : "XAU/USD";

  const interval = intervalProvided
    ? query.interval.trim().toLowerCase()
    : "5min";

  // PROFILE VALIDATION

  if (
    profileType !== "volume" &&
    profileType !== "tick-activity"
  ) {
    return res.status(400).json({
      success: false,
      error: "Unsupported profile type",
      supportedProfiles: [
        "volume",
        "tick-activity"
      ]
    });
  }

  // TIMEFRAME VALIDATION

  if (!SUPPORTED_INTERVALS.includes(interval)) {
    return res.status(400).json({
      success: false,
      error: "Unsupported timeframe",
      supportedIntervals: SUPPORTED_INTERVALS
    });
  }

  // SYMBOL VALIDATION

  const binanceSymbol = getBinanceSymbol(symbol);

  if (
    !binanceSymbol &&
    !SUPPORTED_BIQUOTE_SYMBOLS.includes(symbol)
  ) {
    return res.status(400).json({
      success: false,
      error: "Unsupported market symbol",
      supportedSymbols: SUPPORTED_BIQUOTE_SYMBOLS
    });
  }

  try {

    // TEMPORARY BINANCE DIAGNOSTIC

    if (query.diagnostic === "binance") {
      const test = await getBinanceCandles(
        "BTCUSDT",
        "5min"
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
    }

    // CRYPTOCURRENCY: BINANCE

    if (binanceSymbol) {

      if (profileType === "tick-activity") {
        return res.status(400).json({
          success: false,
          status: "UNSUPPORTED_PROFILE",
          signal: "NO TRADE",
          error:
            "Tick Activity Profile is reserved for Biquote Gold and Forex data. Crypto uses genuine Binance volume."
        });
      }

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
        profileType: "volume",
        source: market.source,
        volumeType: market.volumeType,
        symbol: market.symbol,
        interval: market.interval,
        signal: "NO TRADE",
        analysis,
        dataIntegrity: {
          ...market.dataQuality,
          candlesReceived: market.candles.length,
          completedCandlesAnalyzed:
            market.candles.length,
          genuineVolumeUsed: true,
          tickVolumeUsed: false
        }
      });
    }

    // GOLD AND FOREX: BIQUOTE

    const result = await getBiquoteMarketData(
      symbol,
      interval
    );

    const market = result.body;

    if (
      result.status !== 200 ||
      !market ||
      market.success !== true
    ) {
      return res.status(200).json({
        success: false,
        status: "DATA_UNAVAILABLE",
        signal: "NO TRADE",
        error:
          market?.error || "Market data unavailable"
      });
    }

    const marketData = market.marketData || {};
    const dataQuality = market.dataQuality || {};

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

    if (!Array.isArray(market.values)) {
      return res.status(200).json({
        success: false,
        status: "DATA_UNRELIABLE",
        signal: "NO TRADE",
        symbol,
        interval,
        reason: "Provider candle values are malformed",
        dataQuality
      });
    }

    const completedCandles = market.values.filter(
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

    // TICK ACTIVITY PROFILE

    if (profileType === "tick-activity") {

      const analysis =
        analyzeTickActivityProfile(
          completedCandles
        );

      if (!analysis.success) {
        return res.status(200).json({
          success: false,
          status: "TICK_ACTIVITY_DATA_UNAVAILABLE",
          signal: "NO TRADE",
          symbol,
          interval,
          error: analysis.error,
          volumeType: "Tick activity",
          tickVolumeUsed: false,
          genuineVolumeUsed: false
        });
      }

      return res.status(200).json({
        success: true,
        system: "AI SMART TRADER",
        module: "TICK ACTIVITY PROFILE ENGINE",
        profileType: "tick-activity",
        source: "Biquote",
        volumeType:
          "Tick activity (tickVolume proxy; not genuine traded volume)",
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
          tickVolumeUsed: true,
          genuineVolumeUsed: false,
          genuineTradedVolumeAvailable: false
        }
      });
    }

    // ORIGINAL GENUINE VOLUME PROFILE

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
      profileType: "volume",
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
        tickVolumeUsed: false,
        providerReportedVolumeUsed: true,
        marketWideConsolidatedVolume: false,
        volumeScope:
          "Provider-reported instrument feed volume; not consolidated market-wide volume"
      }
    });

  } catch (error) {

    return res.status(500).json({
      success: false,
      system: "AI SMART TRADER",
      module: profileType === "tick-activity"
        ? "TICK ACTIVITY PROFILE ENGINE"
        : "VOLUME PROFILE ENGINE",
      error: "Profile analysis failed",
      details: error.message
    });

  }
};
