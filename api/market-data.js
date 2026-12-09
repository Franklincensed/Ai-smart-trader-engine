module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const itickKey = process.env.ITICK_API_KEY;
  const twelveKey = process.env.TWELVE_DATA_API_KEY;

  const allowedSymbols = [
    "XAU/USD", "EUR/USD", "GBP/USD", "USD/JPY",
    "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD",
    "EUR/JPY", "GBP/JPY", "BTC/USD", "ETH/USD"
  ];

  const allowedIntervals = [
    "1min", "5min", "15min", "1h", "4h"
  ];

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

  const intervalMinutes = {
    "1min": 1,
    "5min": 5,
    "15min": 15,
    "1h": 60,
    "4h": 240
  }[interval];

  const now = Date.now();
  const intervalMs = intervalMinutes * 60 * 1000;

  try {
    let candles = [];
    let source = "";

    // =================================
    // GOLD: USE ITICK
    // =================================

    if (symbol === "XAU/USD" && interval !== "4h") {

      if (!itickKey) {
        return res.status(500).json({
          success: false,
          error: "ITICK_API_KEY is not configured"
        });
      }

      const itickIntervals = {
        "1min": "1",
        "5min": "2",
        "15min": "3",
        "1h": "5"
      };

      const url = new URL(
        "https://api-free.itick.org/forex/kline"
      );

      url.searchParams.set("region", "GB");
      url.searchParams.set("code", "XAUUSD");
      url.searchParams.set(
        "kType",
        itickIntervals[interval]
      );
      url.searchParams.set("limit", "30");

      const response = await fetch(url, {
        headers: {
          accept: "application/json",
          token: itickKey
        },
        signal: AbortSignal.timeout(15000)
      });

      const data = await response.json();

      if (!response.ok || data.code !== 0) {
        return res.status(502).json({
          success: false,
          source: "iTick",
          error: data.msg || "iTick request failed"
        });
      }

      candles = (data.data || []).map(candle => ({
        datetime: new Date(candle.t).toISOString()
          .replace("T", " ")
          .slice(0, 19),
        open: String(candle.o),
        high: String(candle.h),
        low: String(candle.l),
        close: String(candle.c),
        volume: String(candle.v)
      }));

      source = "iTick";
    }

    // =================================
    // OTHER MARKETS: TWELVE DATA
    // =================================

    else {

      if (!twelveKey) {
        return res.status(500).json({
          success: false,
          error: "TWELVE_DATA_API_KEY is not configured"
        });
      }

      const url = new URL(
        "https://api.twelvedata.com/time_series"
      );

      url.searchParams.set("symbol", symbol);
      url.searchParams.set("interval", interval);
      url.searchParams.set("outputsize", "30");
      url.searchParams.set("timezone", "UTC");

      const response = await fetch(url, {
        headers: {
          Authorization: `apikey ${twelveKey}`
        },
        signal: AbortSignal.timeout(15000)
      });

      const data = await response.json();

      if (!response.ok || data.status !== "ok") {
        return res.status(502).json({
          success: false,
          source: "Twelve Data",
          error: data.message || "Market data provider error"
        });
      }

      candles = data.values || [];
      source = "Twelve Data";
    }

    // =================================
    // VALIDATE AND NORMALIZE CANDLES
    // =================================

    candles = candles
      .map(candle => ({
        datetime: candle.datetime,
        open: Number(candle.open),
        high: Number(candle.high),
        low: Number(candle.low),
        close: Number(candle.close),
        volume: Number(candle.volume)
      }))
      .filter(candle => {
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
          candle.high >= candle.low &&
          candle.high >= candle.open &&
          candle.high >= candle.close &&
          candle.low <= candle.open &&
          candle.low <= candle.close &&
          Number.isFinite(timestamp)
        );
      })
      .sort((a, b) =>
        Date.parse(a.datetime.replace(" ", "T") + "Z") -
        Date.parse(b.datetime.replace(" ", "T") + "Z")
      );

    if (candles.length < 2) {
      return res.status(502).json({
        success: false,
        source,
        error: "Insufficient valid market candles"
      });
    }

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

    const isLiveCandle =
      now >= latestTime &&
      now < candleCloseTime;

    // Allow a 90-second publication grace period.
    const staleThresholdSeconds = 90;

    const isStale =
      dataDelaySeconds > staleThresholdSeconds;

    const isValid =
      !isFutureCandle &&
      !isStale &&
      candles.length >= 2;

    // =================================
    // RETURN STANDARDIZED RESPONSE
    // =================================

    return res.status(200).json({
      success: true,

      source,
      symbol,
      interval,

      serverTime: {
        utc: new Date(now).toISOString(),
        nigeria: new Date(now).toLocaleString(
          "en-GB",
          { timeZone: "Africa/Lagos" }
        )
      },

      marketData: {
        latestCandle: latest.datetime,
        candleAgeSeconds,
        dataDelaySeconds,
        candleCloseTime:
          new Date(candleCloseTime).toISOString(),

        isLiveCandle,
        isCompletedCandle: !isLiveCandle,

        freshness: isFutureCandle
          ? "INVALID_FUTURE_TIMESTAMP"
          : isStale
            ? "STALE"
            : "FRESH",

        isValid
      },

      candlesReturned: candles.length,
      values: candles
    });

  } catch (error) {

    return res.status(500).json({
      success: false,
      error: "Unable to retrieve market data",
      details: error.name === "TimeoutError"
        ? "Market data request timed out"
        : "Market data request failed"
    });
  }
};
