module.exports = async (req, res) => {
  if (req.method !== "GET") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  const symbol = req.query.symbol || "XAU/USD";
  const interval = req.query.interval || "5min";

  const allowedSymbols = [
    "XAU/USD", "EUR/USD", "GBP/USD", "USD/JPY",
    "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD",
    "EUR/JPY", "GBP/JPY", "BTC/USD", "ETH/USD"
  ];

  const intervals = {
    "1min": 60,
    "5min": 300,
    "15min": 900,
    "1h": 3600,
    "4h": 14400
  };

  if (!allowedSymbols.includes(symbol)) {
    return res.status(400).json({
      success: false,
      error: "Unsupported symbol"
    });
  }

  if (!intervals[interval]) {
    return res.status(400).json({
      success: false,
      error: "Unsupported timeframe"
    });
  }

  try {
    const host = req.headers.host || process.env.VERCEL_URL;

    if (!host) {
      throw new Error("Server host unavailable");
    }

    const forwardedProtocol = req.headers["x-forwarded-proto"];

    const protocol = forwardedProtocol
      ? forwardedProtocol.split(",")[0].trim()
      : "https";

    const marketURL = new URL(
      "/api/market-data",
      `${protocol}://${host}`
    );

    marketURL.searchParams.set("symbol", symbol);
    marketURL.searchParams.set("interval", interval);

    const controller = new AbortController();

    const timeout = setTimeout(
      () => controller.abort(),
      15000
    );

    let response;

    try {
      response = await fetch(marketURL, {
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeout);
    }

    const responseText = await response.text();

let market;

try {
  market = JSON.parse(responseText);
} catch (error) {
  throw new Error(
    "Market data response was not JSON. " +
    "HTTP: " + response.status +
    ". Content-Type: " +
    response.headers.get("content-type") +
    ". Response: " + responseText.slice(0, 300)
  );
}

    if (!response.ok || !market.success) {
      return res.status(502).json({
        success: false,
        signal: "NO TRADE",
        reason: "Unable to retrieve market data",
        marketError: market.error || "Market data unavailable"
      });
    }

    const candles = market.values;

    if (!Array.isArray(candles) || candles.length < 2) {
      return res.status(200).json({
        success: true,
        symbol,
        interval,
        signal: "NO TRADE",
        reason: "Insufficient market candles"
      });
    }

    const intervalMs = intervals[interval] * 1000;
    const recentCandles = candles.slice(-20);
    const missingGaps = [];

    const parseCandleTime = (datetime) => {
      if (typeof datetime !== "string") return NaN;

      const normalized =
        /(?:Z|[+-]\d{2}:\d{2})$/i.test(datetime)
          ? datetime
          : datetime.replace(" ", "T") + "Z";

      return Date.parse(normalized);
    };

    let invalidTimestamp = false;

    for (let i = 1; i < recentCandles.length; i++) {
      const previous = parseCandleTime(
        recentCandles[i - 1].datetime
      );

      const current = parseCandleTime(
        recentCandles[i].datetime
      );

      if (
        !Number.isFinite(previous) ||
        !Number.isFinite(current)
      ) {
        invalidTimestamp = true;
        break;
      }

      const difference = current - previous;

      if (difference <= 0) {
        invalidTimestamp = true;
        break;
      }

      if (
        difference > intervalMs * 1.5 &&
        difference <= intervalMs * 3.5
      ) {
        missingGaps.push({
          after: recentCandles[i - 1].datetime,
          before: recentCandles[i].datetime,
          missingCandles:
            Math.round(difference / intervalMs) - 1
        });
      }
    }

    const dataIsFresh =
      market.marketData &&
      market.marketData.isValid === true &&
      market.marketData.freshness === "FRESH";

    if (
      !dataIsFresh ||
      invalidTimestamp ||
      missingGaps.length > 0
    ) {
      return res.status(200).json({
        success: true,
        system: "AI SMART TRADER",
        symbol,
        interval,
        signal: "NO TRADE",
        reason: invalidTimestamp
          ? "Invalid or incorrectly ordered candle timestamps"
          : missingGaps.length > 0
            ? "Missing candles detected"
            : "Market data failed reliability checks",
        dataIntegrity: {
          passed: false,
          candlesAnalyzed: recentCandles.length,
          missingGaps
        }
      });
    }

    return res.status(200).json({
      success: true,
      system: "AI SMART TRADER",
      symbol,
      interval,
      signal: "NO TRADE",
      reason: "Strategy detection modules are not implemented yet",
      dataIntegrity: {
        passed: true,
        candlesAnalyzed: recentCandles.length,
        missingGaps: 0
      },
      strategies: {
        msnr: "PENDING",
        crt: "PENDING",
        volumeProfile: "PENDING",
        ict: "PENDING",
        marketStructure: "PENDING"
      }
    });

  } catch (error) {
    return res.status(500).json({
      success: false,
      signal: "NO TRADE",
      error: "Signal analyzer failed",
      details: error.message,
      errorName: error.name
    });
  }
};
