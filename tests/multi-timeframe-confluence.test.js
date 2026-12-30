const assert = require("assert");
const { analyzeMultiTimeframeConfluence } = require("../lib/multi-timeframe-confluence");

const timeframeMinutes = { "1min": 1, "5min": 5, "15min": 15, "1h": 60, "4h": 240 };
function candles(interval, count = 20, start = Date.UTC(2026, 0, 1)) {
  return Array.from({ length: count }, (_, i) => ({
    datetime: new Date(start + i * interval * 60000).toISOString().replace("T", " ").slice(0, 19),
    open: 100, high: 103, low: 97, close: 102
  }));
}
function allTimeframes() {
  const commonEnd = Date.UTC(2026, 0, 2);
  return Object.fromEntries(Object.entries(timeframeMinutes).map(([tf, minutes]) => [
    tf, candles(minutes, 20, commonEnd - 20 * minutes * 60000)
  ]));
}
function mockAnalyzers(overrides = {}) {
  const structure = overrides.structure || "BULLISH";
  const setup = overrides.setup || "BULLISH";
  return {
    marketStructure: () => ({ success: true, marketStructure: { trend: structure } }),
    setup: () => ({ success: true, confirmed: true, breakerConfirmed: true, direction: setup, status: "CONFIRMED" })
  };
}

// TEST 1: BUY requires H4/H1 bias, M15/M5 confirmed setup and M1 structure to align.
{
  const result = analyzeMultiTimeframeConfluence(allTimeframes(), { analyzers: mockAnalyzers() });
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "MULTI_TIMEFRAME_CONFLUENCE_CONFIRMED");
  assert.strictEqual(result.signal, "BUY");
  assert.deepStrictEqual(result.analysisTimeframes, ["4h", "1h", "15min", "5min", "1min"]);
  console.log("Test 1 passed");
}

// TEST 2: A bearish H1 trend against bullish H4 bias blocks the signal.
{
  let structureCalls = 0;
  const result = analyzeMultiTimeframeConfluence(allTimeframes(), {
    analyzers: {
      marketStructure: () => ({ success: true, marketStructure: { trend: ++structureCalls === 2 ? "BEARISH" : "BULLISH" } }),
      setup: () => ({ success: true, confirmed: true, breakerConfirmed: true, direction: "BULLISH" })
    }
  });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.status, "MULTI_TIMEFRAME_CONFLUENCE_NOT_CONFIRMED");
  console.log("Test 2 passed");
}

// TEST 3: A confirmed M15 setup cannot pass when M5 confirms the opposite direction.
{
  let setupCalls = 0;
  const result = analyzeMultiTimeframeConfluence(allTimeframes(), {
    analyzers: {
      marketStructure: () => ({ success: true, marketStructure: { trend: "BULLISH" } }),
      setup: () => ({ success: true, confirmed: true, breakerConfirmed: true,
        direction: ++setupCalls === 1 ? "BULLISH" : "BEARISH" })
    }
  });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.timeframeResults["15min"].direction, "BULLISH");
  assert.strictEqual(result.timeframeResults["5min"].direction, "BEARISH");
  console.log("Test 3 passed");
}

// TEST 4: Base confirmation without a completed Breaker rejection is not a trade setup.
{
  const result = analyzeMultiTimeframeConfluence(allTimeframes(), {
    analyzers: {
      marketStructure: () => ({ success: true, marketStructure: { trend: "BULLISH" } }),
      setup: () => ({ success: true, confirmed: true, breakerConfirmed: false, direction: "BULLISH", status: "AWAITING_BREAKER_CONFIRMATION" })
    }
  });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.timeframeResults["15min"].confirmed, false);
  console.log("Test 4 passed");
}

// TEST 5: Missing or invalid timeframe candles fail closed before any analyzer runs.
{
  const data = allTimeframes();
  data["4h"] = data["4h"].slice(0, 14);
  let calls = 0;
  const result = analyzeMultiTimeframeConfluence(data, {
    analyzers: {
      marketStructure: () => { calls++; return { success: true, marketStructure: { trend: "BULLISH" } }; },
      setup: () => { calls++; return { success: true, confirmed: true, breakerConfirmed: true, direction: "BULLISH" }; }
    }
  });
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INVALID_TIMEFRAME_DATA");
  assert.strictEqual(calls, 0);
  console.log("Test 5 passed");
}

// TEST 6: M1 disagreement blocks an otherwise aligned higher-timeframe setup.
{
  let structureCalls = 0;
  const result = analyzeMultiTimeframeConfluence(allTimeframes(), {
    analyzers: {
      marketStructure: () => ({ success: true, marketStructure: { trend: ++structureCalls === 3 ? "BEARISH" : "BULLISH" } }),
      setup: () => ({ success: true, confirmed: true, breakerConfirmed: true, direction: "BULLISH" })
    }
  });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.timeframeResults["1min"].trend, "BEARISH");
  console.log("Test 6 passed");
}
