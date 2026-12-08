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

  const allowedIntervals = [
    "1min",
    "5min",
    "15min",
    "1h",
    "4h"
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

    return res.status(200).json({
      success: true,
      source: "Twelve Data",
      symbol: data.meta.symbol,
      interval: data.meta.interval,
      values: data.values
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      error: "Unable to retrieve market data"
    });
  }
};
