const assert = require("assert");
const { backtestSweepStructureConfluence } = require("../lib/sweep-structure-backtest");

function flatCandles(length = 20) {
  return Array.from({ length }, (_, index) => ({
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    datetime: `2026-01-01T00:${String(index).padStart(2, "0")}:00Z`
  }));
}

// TEST 1: Fewer than 15 candles are rejected.
{
  const result = backtestSweepStructureConfluence(flatCandles(14));
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 1 passed");
}

// TEST 2: A valid flat dataset is walked forward without inventing a setup.
{
  const result = backtestSweepStructureConfluence(flatCandles(20));
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "WALK_FORWARD_COMPLETE");
  assert.strictEqual(result.method, "EXPANDING_WINDOW_COMPLETED_CANDLES");
  assert.strictEqual(result.lookAheadProtected, true);
  assert.strictEqual(result.signals.length, 0);
  console.log("Test 2 passed");
}

// TEST 3: The default walk-forward evaluates every available prefix from index 14.
{
  const result = backtestSweepStructureConfluence(flatCandles(20));
  assert.strictEqual(result.snapshots.length, 6);
  assert.strictEqual(result.snapshots[0].asOfIndex, 14);
  assert.strictEqual(result.snapshots[5].asOfIndex, 19);
  assert.strictEqual(result.statistics.snapshotsEvaluated, 6);
  console.log("Test 3 passed");
}

// TEST 4: Every snapshot records only its own as-of candle and timestamp.
{
  const candles = flatCandles(18);
  const result = backtestSweepStructureConfluence(candles);
  assert.strictEqual(result.snapshots[2].asOfIndex, 16);
  assert.strictEqual(result.snapshots[2].datetime, candles[16].datetime);
  console.log("Test 4 passed");
}

// TEST 5: An explicit endIndex limits the historical evaluation window.
{
  const result = backtestSweepStructureConfluence(flatCandles(25), {
    startIndex: 14,
    endIndex: 18
  });
  assert.strictEqual(result.snapshots.length, 5);
  assert.strictEqual(result.endIndex, 18);
  assert.strictEqual(result.snapshots[result.snapshots.length - 1].asOfIndex, 18);
  console.log("Test 5 passed");
}

// TEST 6: Extending the dataset cannot change snapshots before the selected cutoff.
{
  const original = flatCandles(20);
  const extended = original.concat([
    { open: 200, high: 250, low: 190, close: 240 },
    { open: 240, high: 260, low: 230, close: 255 }
  ]);
  const before = backtestSweepStructureConfluence(original, { endIndex: 19 });
  const after = backtestSweepStructureConfluence(extended, { endIndex: 19 });
  assert.deepStrictEqual(after.snapshots, before.snapshots);
  assert.deepStrictEqual(after.signals, before.signals);
  console.log("Test 6 passed");
}

// TEST 7: Invalid candles beyond endIndex cannot contaminate earlier walk-forward snapshots.
{
  const candles = flatCandles(18);
  candles[17] = null;
  const result = backtestSweepStructureConfluence(candles, { endIndex: 16 });
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.snapshots.length, 3);
  assert.strictEqual(result.snapshots[2].asOfIndex, 16);
  console.log("Test 7 passed");
}

// TEST 8: startIndex below the minimum history boundary is rejected.
{
  const result = backtestSweepStructureConfluence(flatCandles(20), { startIndex: 13 });
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INVALID_OPTIONS");
  console.log("Test 8 passed");
}

// TEST 9: An endIndex outside the supplied data is rejected.
{
  const result = backtestSweepStructureConfluence(flatCandles(20), { endIndex: 20 });
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INVALID_OPTIONS");
  console.log("Test 9 passed");
}

// TEST 10: Non-object options are rejected safely.
{
  const result = backtestSweepStructureConfluence(flatCandles(20), null);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INVALID_OPTIONS");
  console.log("Test 10 passed");
}
