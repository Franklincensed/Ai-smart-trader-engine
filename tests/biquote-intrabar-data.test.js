const assert = require("assert");
const {
  getBiquoteLowerTimeframeCandles
} = require("../lib/biquote-intrabar-data");
const {
  simulateSweepStructureTradesWithBiquoteData
} = require("../lib/biquote-historical-simulation");

function parentCandles() {
  return [
    { datetime: "2026-01-01 00:00:00", open: 100, high: 101, low: 99, close: 100 },
    { datetime: "2026-01-01 00:05:00", open: 100, high: 101, low: 99, close: 100 },
    { datetime: "2026-01-01 00:10:00", open: 100, high: 111, low: 94, close: 100 }
  ];
}
function childBars(start = "2026-01-01T00:10:00Z") {
  const base = Date.parse(start);
  return Array.from({ length: 5 }, (_, i) => ({
    openTime: new Date(base + i * 60000).toISOString(),
    open: 100, high: 104, low: 96, close: 102,
    volume: 0, tickVolume: 12, isOpen: false
  }));
}
function fetchMock(bars, status = 200) {
  return async url => {
    fetchMock.lastUrl = url;
    return { ok: status >= 200 && status < 300, status, json: async () => ({ bars }) };
  };
}
function signal() {
  return {
    direction: "BULLISH", asOfIndex: 1, sweepIndex: 0, structureIndex: 1,
    breakerConfirmationIndex: 1,
    breakerBlock: { direction: "BULLISH", zone: { high: 100, low: 95, midpoint: 97.5 } }
  };
}
function backtest() { return { success: true, signals: [signal()] }; }

// TEST 1: Requests Biquote M1 candles once with the documented 300-bar rolling window.
(async () => {
  const result = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [2], { fetchImpl: fetchMock(childBars()) }
  );
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.candlesFetched, 5);
  assert.strictEqual(result.coveredIndices[0], 2);
  const url = new URL(fetchMock.lastUrl);
  assert.strictEqual(url.pathname, "/api/XAUUSD/ohlc");
  assert.strictEqual(url.searchParams.get("interval"), "1m");
  assert.strictEqual(url.searchParams.get("limit"), "300");
  console.log("Test 1 passed");

  // TEST 2: Returned one-minute candles are mapped in chronological order.
  assert.strictEqual(result.lowerTimeframeCandlesByIndex[2].length, 5);
  assert.strictEqual(result.lowerTimeframeCandlesByIndex[2][0].high, 104);
  console.log("Test 2 passed");

  // TEST 3: Missing one minute makes the parent candle unresolved, never partially trusted.
  const missing = childBars().filter((_, i) => i !== 2);
  const partial = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [2], { fetchImpl: fetchMock(missing) }
  );
  assert.strictEqual(partial.coveredIndices.length, 0);
  assert.deepStrictEqual(partial.unresolvedIndices, [2]);
  assert.strictEqual(partial.lowerTimeframeCandlesByIndex[2], undefined);
  console.log("Test 3 passed");

  // TEST 4: An unfinished M1 candle is excluded.
  const open = childBars();
  open[4].isOpen = true;
  const openResult = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [2], { fetchImpl: fetchMock(open) }
  );
  assert.deepStrictEqual(openResult.unresolvedIndices, [2]);
  console.log("Test 4 passed");

  // TEST 5: Backfilled bars are excluded because their price basis may differ.
  const backfilled = childBars();
  backfilled[2].backfilled = true;
  const backfillResult = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [2], { fetchImpl: fetchMock(backfilled) }
  );
  assert.deepStrictEqual(backfillResult.unresolvedIndices, [2]);
  console.log("Test 5 passed");

  // TEST 6: Bars arriving newest-first are sorted before mapping.
  const reverse = childBars().reverse();
  const reverseResult = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [2], { fetchImpl: fetchMock(reverse) }
  );
  assert.strictEqual(reverseResult.coveredIndices[0], 2);
  console.log("Test 6 passed");

  // TEST 7: Unsupported symbols are rejected without calling the provider.
  let called = false;
  const unsupported = await getBiquoteLowerTimeframeCandles(
    "INVALID/USD", parentCandles(), [2],
    { fetchImpl: async () => { called = true; } }
  );
  assert.strictEqual(unsupported.status, "UNSUPPORTED_SYMBOL");
  assert.strictEqual(called, false);
  console.log("Test 7 passed");

  // TEST 8: Invalid parent indices are rejected.
  const badIndex = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [99], { fetchImpl: fetchMock(childBars()) }
  );
  assert.strictEqual(badIndex.status, "INVALID_PARENT_INDICES");
  console.log("Test 8 passed");

  // TEST 9: Provider HTTP errors fail closed.
  const httpError = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [2], { fetchImpl: fetchMock([], 503) }
  );
  assert.strictEqual(httpError.status, "PROVIDER_REQUEST_FAILED");
  console.log("Test 9 passed");

  // TEST 10: Invalid JSON and missing bars are rejected.
  const invalidJson = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [2],
    { fetchImpl: async () => ({ ok: true, json: async () => { throw new Error("bad json"); } }) }
  );
  assert.strictEqual(invalidJson.status, "INVALID_PROVIDER_RESPONSE");
  console.log("Test 10 passed");

  // TEST 11: The orchestration layer injects fetched M1 data into the simulator.
  const parent = parentCandles();
  const ambiguousBars = [
    { openTime: "2026-01-01T00:10:00Z", open: 100, high: 111, low: 99, close: 108, isOpen: false },
    { openTime: "2026-01-01T00:11:00Z", open: 108, high: 109, low: 94, close: 96, isOpen: false },
    ...childBars().slice(2).map((bar, i) => ({
      ...bar,
      openTime: new Date(Date.parse("2026-01-01T00:12:00Z") + i * 60000).toISOString()
    }))
  ];
  const simulation = await simulateSweepStructureTradesWithBiquoteData(
    "XAU/USD", parent, backtest(), { fetchImpl: fetchMock(ambiguousBars) }
  );
  assert.strictEqual(simulation.success, true);
  assert.strictEqual(simulation.trades[0].exitReason, "TAKE_PROFIT_LOWER_TIMEFRAME");
  assert.strictEqual(simulation.intrabarData.status, "PARTIAL_INTRABAR_COVERAGE");
  assert.deepStrictEqual(simulation.intrabarData.coveredIndices, [2]);
  assert.deepStrictEqual(simulation.intrabarData.unresolvedIndices, [0, 1]);
  console.log("Test 11 passed");

  // TEST 12: Unavailable M1 data preserves stop-first fallback and reports the gap.
  const fallback = await simulateSweepStructureTradesWithBiquoteData(
    "XAU/USD", parent, backtest(), { fetchImpl: fetchMock([]) }
  );
  assert.strictEqual(fallback.success, true);
  assert.strictEqual(fallback.trades[0].exitReason, "STOP_LOSS_SAME_CANDLE_AS_TARGET");
  assert.deepStrictEqual(fallback.intrabarData.unresolvedIndices, [0, 1, 2]);
  console.log("Test 12 passed");


  // TEST 13: The adapter refuses a parent timeframe it cannot map safely.
  const unsupportedInterval = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [2],
    { parentInterval: "15min", fetchImpl: fetchMock(childBars()) }
  );
  assert.strictEqual(unsupportedInterval.status, "UNSUPPORTED_PARENT_INTERVAL");
  console.log("Test 13 passed");

  // TEST 14: Parent candles not aligned to a five-minute boundary are not mapped.
  const misalignedParents = parentCandles();
  misalignedParents[2].datetime = "2026-01-01 00:11:00";
  const misaligned = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", misalignedParents, [2], { fetchImpl: fetchMock(childBars()) }
  );
  assert.deepStrictEqual(misaligned.unresolvedIndices, [2]);
  console.log("Test 14 passed");

  // TEST 15: Duplicate parent indices are rejected rather than double-counted.
  const duplicateIndices = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [2, 2], { fetchImpl: fetchMock(childBars()) }
  );
  assert.strictEqual(duplicateIndices.status, "INVALID_PARENT_INDICES");
  console.log("Test 15 passed");

  // TEST 16: Empty requests do not call Biquote.
  let emptyRequestCalled = false;
  const emptyRequest = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [],
    { fetchImpl: async () => { emptyRequestCalled = true; } }
  );
  assert.strictEqual(emptyRequest.status, "NO_PARENT_CANDLES_REQUESTED");
  assert.strictEqual(emptyRequestCalled, false);
  console.log("Test 16 passed");

  // TEST 17: Invalid fetch implementations are rejected.
  const invalidFetch = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [2], { fetchImpl: "not-a-function" }
  );
  assert.strictEqual(invalidFetch.status, "INVALID_FETCH_IMPLEMENTATION");
  console.log("Test 17 passed");

  // TEST 18: Malformed OHLC bars are excluded and cannot create false coverage.
  const malformedBars = childBars();
  malformedBars[1].high = malformedBars[1].low - 1;
  const malformed = await getBiquoteLowerTimeframeCandles(
    "XAU/USD", parentCandles(), [2], { fetchImpl: fetchMock(malformedBars) }
  );
  assert.deepStrictEqual(malformed.unresolvedIndices, [2]);
  console.log("Test 18 passed");

})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
