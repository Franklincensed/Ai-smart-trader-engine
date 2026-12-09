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
    // GET MARKET DATA
    const host = req.headers.host || process.env.VERCEL_URL;

    if (!host) {
      throw new Error("Server host unavailable");
    }

    const protocol =
      req.headers["x-forwarded-proto"] || "https";

    const marketURL = new URL(
      "/api/market-data",
      `${protocol}://${host}`
    );

    marketURL.searchParams.set("symbol", symbol);
    marketURL.searchParams.set("interval", interval);

    const response = await fetch(marketURL, {
      signal: AbortSignal.timeout(20000)
    });

    const market = await response.json();

    if (!response.ok || !market.success) {
      return res.status(502).json({
        success: false,
        signal: "NO TRADE",
        reason: "Unable to retrieve reliable market data",
        marketError: market.error || "Market data unavailable"
      });
    }

    const candles = market.values;

    if (!Array.isArray(candles) || candles.length < 2) {
      return res.status(200).json({
        success: true,
        signal: "NO TRADE",
        reason: "Insufficient candles"
      });
    }

    // CHECK RECENT CANDLE INTEGRITY
    const intervalMs = intervals[interval] * 1000;

    const lookback = 20;

    const recentCandles = candles.slice(-lookback);

    const missingGaps = [];

    for (let i = 1; i < recentCandles.length; i++) {
      const previous = Date.parse(
        recentCandles[i - 1].datetime.replace(" ", "T") + "Z"
      );

      const current = Date.parse(
        recentCandles[i].datetime.replace(" ", "T") + "Z"
      );

      const difference = current - previous;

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

    const hasRecentMissingCandles =
      missingGaps.length > 0;

    // CHECK DATA FRESHNESS
    const dataIsFresh =
      market.marketData &&
      market.marketData.isValid &&
      market.marketData.freshness === "FRESH";

    // SAFETY DECISION
    if (hasRecentMissingCandles || !dataIsFresh) {
      return res.status(200).json({
        success: true,
        symbol,
        interval,

        signal: "NO TRADE",

        reason: hasRecentMissingCandles
          ? "Missing candle affects recent analysis window"
          : "Market data failed reliability checks",

        dataIntegrity: {
          passed: false,
          missingGaps,
          candlesAnalyzed: recentCandles.length
        }
      });
    }

    // STRATEGY ENGINE NOT IMPLEMENTED YET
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
      details: error.name === "TimeoutError"
        ? "Market data request timed out"
        : "Internal analyzer error"
    });
  }
};
