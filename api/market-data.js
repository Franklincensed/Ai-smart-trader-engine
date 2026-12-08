module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const apiKey = process.env.TWELVE_DATA_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      success: false,
      error: "Market data API key is not configured"
    });
  }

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

  try {
    const url = new URL(
      "https://api.twelvedata.com/time_series"
    );

    url.searchParams.set("symbol", symbol);
    url.searchParams.set("interval", interval);
    url.searchParams.set("outputsize", "30");
    url.searchParams.set("timezone", "UTC");

    const response = await fetch(url, {
      headers: {
        Authorization: `apikey ${apiKey}`
      }
    });

    const data = await response.json();

    if (!response.ok || data.status !== "ok") {
      return res.status(502).json({
        success: false,
        error: data.message || "Market data provider error"
      });
    }

    const now = new Date();

    const candles = [...data.values].sort(
      (a, b) =>
        new Date(a.datetime + "Z") -
        new Date(b.datetime + "Z")
    );

    const intervalMinutes = {
      "1min": 1,
      "5min": 5,
      "15min": 15,
      "1h": 60,
      "4h": 240
    }[interval];

    const latestCandle = candles[candles.length - 1];

    const latestTime = new Date(
      latestCandle.datetime + "Z"
    );

    const candleAgeSeconds = Math.floor(
      (now - latestTime) / 1000
    );

    const candleCloseTime = new Date(
      latestTime.getTime() +
      intervalMinutes * 60 * 1000
    );

    const isLiveCandle = now < candleCloseTime;

    return res.status(200).json({
      success: true,
      source: "Twelve Data",
      symbol: data.meta.symbol,
      interval: data.meta.interval,

      serverTime: {
        utc: now.toISOString(),
        nigeria: now.toLocaleString("en-GB", {
          timeZone: "Africa/Lagos"
        })
      },

      marketData: {
        latestCandle: latestCandle.datetime,
        candleAgeSeconds,
        candleCloseTime: candleCloseTime.toISOString(),
        isLiveCandle,
        isCompletedCandle: !isLiveCandle,
        freshness:
          candleAgeSeconds <= intervalMinutes * 60 + 60
            ? "FRESH"
            : "CHECK_DELAY"
      },

      values: candles

    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: "Unable to retrieve market data"
    });
  }
};
