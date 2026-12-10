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

  // CHECK 1: VALIDATE CANDLE STRUCTURE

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
      candle.high < candle.low ||
      candle.open > candle.high ||
      candle.open < candle.low ||
      candle.close > candle.high ||
      candle.close < candle.low ||
      candle.volume <= 0
    ) {
      return {
        success: false,
        error: "Invalid OHLC or genuine volume data"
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

    // CHECK 2: REJECT UNEXPECTED FUTURE TIMESTAMPS

    if (candle.openTime > now + 60000) {
      return {
        success: false,
        error: "Future candle timestamp detected"
      };
    }

    // CHECK 3: CHECK ORDER, DUPLICATES AND GAPS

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

  // CHECK 4: IDENTIFY THE OPEN CANDLE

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

  // CHECK 5: REJECT STALE MARKET DATA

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
