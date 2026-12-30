const allowedSymbols = [
  "XAU/USD", "EUR/USD", "GBP/USD", "USD/JPY",
  "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD",
  "EUR/JPY", "GBP/JPY", "BTC/USD", "ETH/USD"
];

const allowedIntervals = [
  "1min", "5min", "15min", "1h", "4h"
];

async function getBiquoteMarketData(symbol, interval, options = {}) {
  if (!allowedSymbols.includes(symbol)) {
    return {
      status: 400,
      body: {
        success: false,
        error: "Unsupported market symbol"
      }
    };
  }

  if (!allowedIntervals.includes(interval)) {
    return {
      status: 400,
      body: {
        success: false,
        error: "Unsupported timeframe"
      }
    };
  }

  if (!options || typeof options !== "object" || Array.isArray(options)) {
    return {
      status: 400,
      body: { success: false, error: "Market data options must be an object" }
    };
  }

  const maximumBars = {
    "1min": 300,
    "5min": 288,
    "15min": 192,
    "1h": 168,
    "4h": 180
  }[interval];
  const limit = options.limit === undefined ? 30 : options.limit;
  if (!Number.isInteger(limit) || limit < 2 || limit > maximumBars) {
    return {
      status: 400,
      body: {
        success: false,
        error: `limit must be an integer between 2 and ${maximumBars} for this timeframe`
      }
    };
  }

  const intervalMinutes = {
    "1min": 1,
    "5min": 5,
    "15min": 15,
    "1h": 60,
    "4h": 240
  }[interval];

  const biquoteIntervals = {
    "1min": "1m",
    "5min": "5m",
    "15min": "15m",
    "1h": "1h",
    "4h": "4h"
  };

  const now = Date.now();
  const intervalMs = intervalMinutes * 60 * 1000;

  try {
    const biquoteSymbol = symbol.replace("/", "");

    const url = new URL(
      `https://biquote.io/api/${biquoteSymbol}/ohlc`
    );

    url.searchParams.set("interval", biquoteIntervals[interval]);
    url.searchParams.set("limit", String(limit));

    const response = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(15000)
    });

    let data;

    try {
      data = await response.json();
    } catch {
      return {
        status: 502,
        body: {
          success: false,
          source: "Biquote",
          error: "Invalid response from market data provider"
        }
      };
    }

    if (!response.ok || !Array.isArray(data.bars)) {
      return {
        status: 502,
        body: {
          success: false,
          source: "Biquote",
          error: "Biquote market data request failed"
        }
      };
    }

    let candles = data.bars.map(candle => {
      const timestamp = Date.parse(candle.openTime);

      return {
        datetime: Number.isFinite(timestamp)
          ? new Date(timestamp).toISOString().replace("T", " ").slice(0, 19)
          : null,
        open: Number(candle.open),
        high: Number(candle.high),
        low: Number(candle.low),
        close: Number(candle.close),
        volume: Number(candle.volume ?? 0),
        tickVolume: Number(candle.tickVolume ?? 0),
        // Never trust the provider's isOpen flag alone: derive completion
        // from the candle open time and interval as a second safety check.
        isOpen: candle.isOpen === true ||
          (Number.isFinite(timestamp) && timestamp + intervalMs > now)
      };
    });

    candles = candles
      .filter(candle => {
        if (!candle.datetime) return false;

        const values = [
          candle.open,
          candle.high,
          candle.low,
          candle.close
        ];

        const timestamp = Date.parse(
          candle.datetime.replace(" ", "T") + "Z"
        );

        return (
          values.every(Number.isFinite) &&
          values.every(value => value > 0) &&
          Number.isFinite(timestamp) &&
          candle.high >= candle.low &&
          candle.high >= candle.open &&
          candle.high >= candle.close &&
          candle.low <= candle.open &&
          candle.low <= candle.close
        );
      })
      .sort((a, b) =>
        Date.parse(a.datetime.replace(" ", "T") + "Z") -
        Date.parse(b.datetime.replace(" ", "T") + "Z")
      );

    if (candles.length < 2) {
      return {
        status: 502,
        body: {
          success: false,
          source: "Biquote",
          error: "Insufficient valid market candles"
        }
      };
    }

    let missingIntervals = 0;

    for (let i = 1; i < candles.length; i++) {
      const previousTime = Date.parse(
        candles[i - 1].datetime.replace(" ", "T") + "Z"
      );

      const currentTime = Date.parse(
        candles[i].datetime.replace(" ", "T") + "Z"
      );

      const difference = currentTime - previousTime;

      if (
        difference > intervalMs * 1.5 &&
        difference <= intervalMs * 3.5
      ) {
        missingIntervals +=
          Math.round(difference / intervalMs) - 1;
      }
    }

    const hasMissingCandles = missingIntervals > 0;

    const latest = candles[candles.length - 1];

    const latestTime = Date.parse(
      latest.datetime.replace(" ", "T") + "Z"
    );

    const candleCloseTime = latestTime + intervalMs;

    const candleAgeSeconds = Math.floor(
      (now - latestTime) / 1000
    );

    const dataDelaySeconds = Math.floor(
      (now - candleCloseTime) / 1000
    );

    const isFutureCandle = latestTime > now + 5000;
    const isLiveCandle = latest.isOpen;

    const staleThresholdSeconds = 90;

    const isStale =
      dataDelaySeconds > staleThresholdSeconds;

    const isValid =
      !isFutureCandle &&
      !isStale &&
      !hasMissingCandles &&
      candles.length >= 2;

    return {
      status: 200,
      body: {
        success: true,
        source: "Biquote",
        symbol,
        interval,

        serverTime: {
          utc: new Date(now).toISOString(),
          nigeria: new Date(now).toLocaleString("en-GB", {
            timeZone: "Africa/Lagos"
          })
        },

        marketData: {
          latestCandle: latest.datetime,
          candleAgeSeconds,
          dataDelaySeconds,
          candleCloseTime: new Date(
            candleCloseTime
          ).toISOString(),
          isLiveCandle,
          isCompletedCandle: !isLiveCandle,

          freshness: isFutureCandle
            ? "INVALID_FUTURE_TIMESTAMP"
            : isStale
              ? "STALE"
              : "FRESH",

          isValid
        },

        dataQuality: {
          candlesChecked: candles.length,
          hasMissingCandles,
          missingIntervals,
          allCandlesValid: true
        },

        candlesReturned: candles.length,
        values: candles
      }
    };

  } catch (error) {
    return {
      status: 500,
      body: {
        success: false,
        source: "Biquote",
        error: "Unable to retrieve market data",
        details: error.name === "TimeoutError"
          ? "Market data request timed out"
          : "Market data request failed"
      }
    };
  }
}

module.exports = {
  getBiquoteMarketData,
  allowedSymbols,
  allowedIntervals
};
