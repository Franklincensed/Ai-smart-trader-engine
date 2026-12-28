const assert = require("assert");
const Module = require("module");
const path = require("path");

const originalLoad = Module._load;
const apiPath = path.resolve(__dirname, "../api/market-structure.js");

function buildCandles(highs, lows) {
  return highs.map((high, index) => {
    const low = lows[index];
    const price = low + (high - low) / 2;
    return {
      open: price,
      high,
      low,
      close: price,
      isOpen: false,
      datetime: `2026-12-28T00:${String(index).padStart(2, "0")}:00Z`
    };
  });
}

function validCandles() {
  return buildCandles(
    [10, 11, 12, 20, 12, 11, 13, 14, 22, 14, 13, 15, 16, 17],
    [8, 9, 10, 11, 9, 7, 9, 10, 11, 8, 10, 11, 12, 13]
  );
}

let mockResult = {
  status: 200,
  body: {
    success: true,
    values: validCandles(),
    marketData: { isValid: true, freshness: "FRESH" },
    dataQuality: { hasMissingCandles: false, allCandlesValid: true }
  }
};
let providerCalls = [];
let providerError = null;

Module._load = function(request, parent, isMain) {
  if (request === "../lib/biquote-market-data" && parent && parent.filename === apiPath) {
    return {
      getBiquoteMarketData: async (symbol, interval) => {
        providerCalls.push({ symbol, interval });
        if (providerError) throw providerError;
        return mockResult;
      },
      allowedSymbols: [
        "XAU/USD", "EUR/USD", "GBP/USD", "USD/JPY",
        "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD",
        "EUR/JPY", "GBP/JPY", "BTC/USD", "ETH/USD"
      ],
      allowedIntervals: ["1min", "5min", "15min", "1h", "4h"]
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

delete require.cache[apiPath];
const handler = require(apiPath);
Module._load = originalLoad;

function createResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

function resetProvider() {
  providerCalls = [];
  providerError = null;
  mockResult = {
    status: 200,
    body: {
      success: true,
      values: validCandles(),
      marketData: { isValid: true, freshness: "FRESH" },
      dataQuality: { hasMissingCandles: false, allCandlesValid: true }
    }
  };
}

async function runTest(name, test) {
  await test();
  console.log("PASS:", name);
}

async function runTests() {
  await runTest("GET request returns successful Market Structure analysis", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min" } }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.module, "MARKET STRUCTURE ENGINE");
    assert.strictEqual(res.body.source, "Biquote");
    assert.strictEqual(res.body.analysis.status, "ANALYZED");
  });

  await runTest("Non-GET request is rejected without requesting market data", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "POST", query: {} }, res);
    assert.strictEqual(res.statusCode, 405);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(providerCalls.length, 0);
  });

  await runTest("Default symbol and interval are passed to Biquote", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.deepStrictEqual(providerCalls, [{ symbol: "XAU/USD", interval: "5min" }]);
    assert.strictEqual(res.body.symbol, "XAU/USD");
    assert.strictEqual(res.body.interval, "5min");
  });

  await runTest("Requested symbol and interval are passed through unchanged", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "EUR/USD", interval: "15min" } }, res);
    assert.deepStrictEqual(providerCalls, [{ symbol: "EUR/USD", interval: "15min" }]);
    assert.strictEqual(res.body.symbol, "EUR/USD");
    assert.strictEqual(res.body.interval, "15min");
  });

  await runTest("Provider failure returns DATA_UNAVAILABLE", async () => {
    resetProvider();
    mockResult = { status: 503, body: { success: false, error: "Provider unavailable" } };
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    assert.strictEqual(res.body.error, "Provider unavailable");
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(res.body.symbol, "XAU/USD");
    assert.strictEqual(res.body.interval, "5min");
  });

  await runTest("Provider success false is rejected as DATA_UNAVAILABLE", async () => {
    resetProvider();
    mockResult.body.success = false;
    mockResult.body.error = "No market values";
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    assert.strictEqual(res.body.error, "No market values");
  });

  await runTest("Stale market data is rejected and signal remains NO TRADE", async () => {
    resetProvider();
    mockResult.body.marketData.freshness = "STALE";
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Invalid market data is rejected", async () => {
    resetProvider();
    mockResult.body.marketData.isValid = false;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Missing-candle data quality flag is rejected", async () => {
    resetProvider();
    mockResult.body.dataQuality.hasMissingCandles = true;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Fewer than 12 completed candles are rejected", async () => {
    resetProvider();
    mockResult.body.values = validCandles().slice(0, 11);
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.completedCandles, 11);
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Open candles are excluded before analysis", async () => {
    resetProvider();
    mockResult.body.values.push({
      open: 18, high: 30, low: 17, close: 29, isOpen: true
    });
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.dataIntegrity.candlesReceived, 15);
    assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 14);
    assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
  });

  await runTest("Successful response explicitly keeps trade signal at NO TRADE", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(res.body.dataIntegrity.passed, true);
    assert.strictEqual(res.body.dataIntegrity.missingCandles, false);
  });

  await runTest("A rejected Biquote request returns a controlled server error", async () => {
    resetProvider();
    providerError = new Error("Network connection failed");
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error, "Market structure analysis failed");
    assert.strictEqual(res.body.details, "Network connection failed");
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(res.body.symbol, "XAU/USD");
    assert.strictEqual(res.body.interval, "5min");
  });

  await runTest("An empty candle list is rejected before Market Structure analysis", async () => {
    resetProvider();
    mockResult.body.values = [];
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.completedCandles, 0);
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Exactly 12 completed candles pass the API candle-count gate", async () => {
    resetProvider();
    mockResult.body.values = validCandles().slice(0, 12);
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 12);
    assert.strictEqual(res.body.analysis.status, "ANALYZED");
    assert.strictEqual(res.body.analysis.statistics.candlesAnalyzed, 12);
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Malformed OHLC candles are rejected by the engine and never become a trade signal", async () => {
    resetProvider();
    mockResult.body.values[5].high = 1;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.analysis.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });


  await runTest("Missing marketData metadata is rejected as unreliable", async () => {
    resetProvider();
    delete mockResult.body.marketData;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Missing dataQuality metadata is rejected as unreliable", async () => {
    resetProvider();
    delete mockResult.body.dataQuality;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Null values collection is treated as insufficient market data", async () => {
    resetProvider();
    mockResult.body.values = null;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.completedCandles, 0);
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Object values collection is rejected as unreliable market data", async () => {
    resetProvider();
    mockResult.body.values = { candles: validCandles() };
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });


  await runTest("An open candle cannot satisfy the 12-completed-candle minimum", async () => {
    resetProvider();
    mockResult.body.values = validCandles().slice(0, 11);
    mockResult.body.values.push({
      open: 18, high: 30, low: 17, close: 29, isOpen: true
    });
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.completedCandles, 11);
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A market response containing only open candles is rejected", async () => {
    resetProvider();
    mockResult.body.values = validCandles().map(candle => ({
      ...candle,
      isOpen: true
    }));
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.completedCandles, 0);
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Missing freshness status is rejected instead of assumed fresh", async () => {
    resetProvider();
    delete mockResult.body.marketData.freshness;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A string value of true is not accepted as valid market data", async () => {
    resetProvider();
    mockResult.body.marketData.isValid = "true";
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A string value of false is not accepted as a clean missing-candle check", async () => {
    resetProvider();
    mockResult.body.dataQuality.hasMissingCandles = "false";
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });


  await runTest("Twelve valid candles without enough swing points return INSUFFICIENT_SWINGS", async () => {
    resetProvider();
    mockResult.body.values = Array.from({ length: 12 }, () => ({
      open: 1.5,
      high: 2,
      low: 1,
      close: 1.5,
      isOpen: false
    }));
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.analysis.status, "INSUFFICIENT_SWINGS");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A null candle inside an otherwise sufficient response is rejected by the engine", async () => {
    resetProvider();
    mockResult.body.values[5] = null;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.analysis.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A sparse candle array cannot pass the completed-candle minimum", async () => {
    resetProvider();
    mockResult.body.values = validCandles().slice(0, 12);
    delete mockResult.body.values[5];
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.completedCandles, 11);
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("An empty symbol query uses the documented default symbol", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "" } }, res);
    assert.deepStrictEqual(providerCalls, [{ symbol: "XAU/USD", interval: "5min" }]);
    assert.strictEqual(res.body.symbol, "XAU/USD");
  });

  await runTest("An empty interval query uses the documented default interval", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: { interval: "" } }, res);
    assert.deepStrictEqual(providerCalls, [{ symbol: "XAU/USD", interval: "5min" }]);
    assert.strictEqual(res.body.interval, "5min");
  });


  await runTest("An explicit undefined candle is passed to engine validation without an API crash", async () => {
    resetProvider();
    mockResult.body.values[5] = undefined;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.analysis.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A string candle is rejected by engine validation without an API crash", async () => {
    resetProvider();
    mockResult.body.values[5] = "invalid candle";
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.analysis.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("An array used as a candle is rejected by engine validation", async () => {
    resetProvider();
    mockResult.body.values[5] = [1, 2, 3, 4];
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.analysis.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A candle with a non-finite OHLC value is rejected by engine validation", async () => {
    resetProvider();
    mockResult.body.values[5].close = NaN;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.analysis.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A candle with a zero OHLC price is rejected by engine validation", async () => {
    resetProvider();
    mockResult.body.values[5].open = 0;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.analysis.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });


  await runTest("Data integrity is marked passed only when Market Structure analysis succeeds", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.analysis.success, true);
    assert.strictEqual(res.body.dataIntegrity.passed, true);
  });

  await runTest("Invalid candle analysis cannot be reported as passed data integrity", async () => {
    resetProvider();
    mockResult.body.values[5].close = NaN;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.analysis.success, false);
    assert.strictEqual(res.body.dataIntegrity.passed, false);
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Insufficient swing analysis cannot be reported as passed data integrity", async () => {
    resetProvider();
    mockResult.body.values = Array.from({ length: 12 }, () => ({
      open: 1.5, high: 2, low: 1, close: 1.5, isOpen: false
    }));
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.analysis.status, "INSUFFICIENT_SWINGS");
    assert.strictEqual(res.body.dataIntegrity.passed, false);
  });

  await runTest("No live candle is reported as excluded when every received candle is completed", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.body.dataIntegrity.candlesReceived, 14);
    assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 14);
    assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, false);
  });

  await runTest("String values collection is rejected as unreliable market data", async () => {
    resetProvider();
    mockResult.body.values = "not candle data";
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Numeric values collection is rejected as unreliable market data", async () => {
    resetProvider();
    mockResult.body.values = 123;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Boolean values collection is rejected as unreliable market data", async () => {
    resetProvider();
    mockResult.body.values = true;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Missing values collection is treated as insufficient data without crashing", async () => {
    resetProvider();
    delete mockResult.body.values;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "INSUFFICIENT_DATA");
    assert.strictEqual(res.body.completedCandles, 0);
    assert.strictEqual(res.body.signal, "NO TRADE");
  });


  await runTest("A null provider response is handled as DATA_UNAVAILABLE", async () => {
    resetProvider();
    mockResult = null;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A provider response without a body is handled as DATA_UNAVAILABLE", async () => {
    resetProvider();
    mockResult = { status: 200 };
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A provider response with a null body is handled as DATA_UNAVAILABLE", async () => {
    resetProvider();
    mockResult = { status: 200, body: null };
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("An array provider body is rejected as an invalid response envelope", async () => {
    resetProvider();
    mockResult = { status: 200, body: [] };
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A primitive provider body is rejected as an invalid response envelope", async () => {
    resetProvider();
    mockResult = { status: 200, body: "invalid response" };
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Provider failure fallback message includes a safe NO TRADE response", async () => {
    resetProvider();
    mockResult = { status: 502, body: { success: false } };
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "EUR/USD", interval: "15min" } }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    assert.strictEqual(res.body.error, "Market data unavailable");
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(res.body.symbol, "EUR/USD");
    assert.strictEqual(res.body.interval, "15min");
  });

  await runTest("Provider-declared failure includes symbol, interval, and NO TRADE", async () => {
    resetProvider();
    mockResult.body.success = false;
    mockResult.body.error = "Market closed";
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "1h" } }, res);
    assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    assert.strictEqual(res.body.error, "Market closed");
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(res.body.symbol, "XAU/USD");
    assert.strictEqual(res.body.interval, "1h");
  });

  await runTest("Malformed provider envelope includes symbol, interval, and NO TRADE", async () => {
    resetProvider();
    mockResult = null;
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min" } }, res);
    assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(res.body.symbol, "BTC/USD");
    assert.strictEqual(res.body.interval, "5min");
  });

  await runTest("Thrown provider error includes the requested symbol and interval", async () => {
    resetProvider();
    providerError = new Error("Temporary provider outage");
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "GBP/USD", interval: "4h" } }, res);
    assert.strictEqual(res.statusCode, 500);
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(res.body.symbol, "GBP/USD");
    assert.strictEqual(res.body.interval, "4h");
  });

  await runTest("Failure metadata uses defaults when query values are empty", async () => {
    resetProvider();
    mockResult = { status: 503, body: { success: false } };
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "", interval: "" } }, res);
    assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(res.body.symbol, "XAU/USD");
    assert.strictEqual(res.body.interval, "5min");
  });


  await runTest("Unsupported symbol is rejected before calling Biquote", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "FAKE/USD", interval: "5min" } }, res);
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.status, "INVALID_REQUEST");
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(providerCalls.length, 0);
  });

  await runTest("Unsupported timeframe is rejected before calling Biquote", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "30min" } }, res);
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.status, "INVALID_REQUEST");
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(providerCalls.length, 0);
  });

  await runTest("Array symbol query is rejected as malformed input", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: ["XAU/USD", "BTC/USD"] } }, res);
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.status, "INVALID_REQUEST");
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(providerCalls.length, 0);
  });

  await runTest("Array timeframe query is rejected as malformed input", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET", query: { interval: ["5min", "1h"] } }, res);
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.status, "INVALID_REQUEST");
    assert.strictEqual(res.body.signal, "NO TRADE");
    assert.strictEqual(providerCalls.length, 0);
  });

  await runTest("Missing query object safely uses default market parameters", async () => {
    resetProvider();
    const res = createResponse();
    await handler({ method: "GET" }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.deepStrictEqual(providerCalls, [{ symbol: "XAU/USD", interval: "5min" }]);
    assert.strictEqual(res.body.symbol, "XAU/USD");
    assert.strictEqual(res.body.interval, "5min");
  });


  await runTest("Provider-reported invalid candles are rejected before analysis", async () => {
    resetProvider();
    mockResult.body.dataQuality.allCandlesValid = false;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("Missing allCandlesValid confirmation is rejected as unreliable", async () => {
    resetProvider();
    delete mockResult.body.dataQuality.allCandlesValid;
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });

  await runTest("A string allCandlesValid value is not accepted as a true integrity confirmation", async () => {
    resetProvider();
    mockResult.body.dataQuality.allCandlesValid = "true";
    const res = createResponse();
    await handler({ method: "GET", query: {} }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    assert.strictEqual(res.body.signal, "NO TRADE");
  });
}

runTests().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
