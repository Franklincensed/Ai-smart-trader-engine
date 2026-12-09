module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const apiKey = process.env.ITICK_API_KEY;

  if (!apiKey) {
    return res.status(500).json({
      success: false,
      error: "ITICK_API_KEY is not configured"
    });
  }

  const intervals = {
    "1min": "1",
    "5min": "2",
    "15min": "3",
    "1h": "5"
  };

  const interval = req.query.interval || "1min";
  const kType = intervals[interval];

  if (!kType) {
    return res.status(400).json({
      success: false,
      error: "Unsupported timeframe"
    });
  }

  try {
    const url = new URL(
      const url = new URL(
  "https://api-free.itick.org/forex/kline"

    );

    url.searchParams.set("region", "GB");
    url.searchParams.set("code", "XAUUSD");
    url.searchParams.set("kType", kType);
    url.searchParams.set("limit", "10");

    const response = await fetch(url, {
      headers: {
        accept: "application/json",
        token: apiKey
      }
    });

    const data = await response.json();

    if (!response.ok || data.code !== 0) {
      return res.status(502).json({
        success: false,
        source: "iTick",
        error: data.msg || "iTick request failed",
        providerResponse: data
      });
    }

    const candles = (data.data || [])
      .map(candle => ({
        time: new Date(candle.t).toISOString(),
        timestamp: candle.t,
        open: candle.o,
        high: candle.h,
        low: candle.l,
        close: candle.c,
        volume: candle.v
      }))
      .sort((a, b) => a.timestamp - b.timestamp);

    const latest = candles[candles.length - 1];

    const now = Date.now();

    const candleAgeSeconds = latest
      ? Math.floor((now - latest.timestamp) / 1000)
      : null;

    return res.status(200).json({
      success: true,
      source: "iTick",
      symbol: "XAUUSD",
      interval,
      serverTime: new Date(now).toISOString(),
      candleAgeSeconds,
      candlesReturned: candles.length,
      latestCandle: latest || null,
      values: candles
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      source: "iTick",
      error: "Unable to retrieve iTick market data"
    });
  }
};
