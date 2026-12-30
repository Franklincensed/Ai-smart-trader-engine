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


function controlledAnalyzer(confirmedAt = 17) {
  return prefix => {
    const asOfIndex = prefix.length - 1;
    const breakerConfirmed = asOfIndex >= confirmedAt;
    return {
      success: true,
      status: breakerConfirmed ? "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK" : "AWAITING_BREAKER_CONFIRMATION",
      confirmed: true,
      breakerConfirmed,
      direction: "BEARISH",
      sweepIndex: 15,
      structureIndex: 16,
      breakerConfirmationIndex: breakerConfirmed ? confirmedAt : null
    };
  };
}

// TEST 11: A signal is emitted only after both base confluence and breaker rejection are confirmed.
{
  const result = backtestSweepStructureConfluence(flatCandles(20), {
    analyzer: controlledAnalyzer(17)
  });
  assert.strictEqual(result.signals.length, 1);
  assert.strictEqual(result.signals[0].asOfIndex, 17);
  assert.strictEqual(result.signals[0].sequenceStage, "FULL_SEQUENCE_CONFIRMED");
  assert.strictEqual(result.signals[0].breakerConfirmationIndex, 17);
  console.log("Test 11 passed");
}

// TEST 12: The walk-forward analyzer never receives candles beyond its as-of index.
{
  const observedLengths = [];
  const analyzer = prefix => {
    observedLengths.push(prefix.length);
    return {
      success: true, status: "NO_SWEEP", confirmed: false, breakerConfirmed: false
    };
  };
  backtestSweepStructureConfluence(flatCandles(19), { analyzer });
  assert.deepStrictEqual(observedLengths, [15, 16, 17, 18, 19]);
  console.log("Test 12 passed");
}

// TEST 13: Breaker confirmation without base confluence cannot create a complete-sequence signal.
{
  const analyzer = prefix => ({
    success: true,
    status: "INVALID_BASE",
    confirmed: false,
    breakerConfirmed: true,
    direction: "BEARISH",
    sweepIndex: 15,
    structureIndex: 16,
    breakerConfirmationIndex: prefix.length - 1
  });
  const result = backtestSweepStructureConfluence(flatCandles(19), { analyzer });
  assert.strictEqual(result.signals.length, 0);
  assert.strictEqual(result.snapshots.every(item => !item.fullSequenceConfirmed), true);
  console.log("Test 13 passed");
}

// TEST 14: Repeated full-confirmation snapshots for one setup are emitted as one signal.
{
  const result = backtestSweepStructureConfluence(flatCandles(21), {
    analyzer: controlledAnalyzer(17)
  });
  assert.strictEqual(result.snapshots.filter(item => item.fullSequenceConfirmed).length, 4);
  assert.strictEqual(result.signals.length, 1);
  console.log("Test 14 passed");
}

// TEST 15: Invalid injected analyzer fails safely instead of throwing.
{
  const result = backtestSweepStructureConfluence(flatCandles(20), { analyzer: true });
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INVALID_OPTIONS");
  console.log("Test 15 passed");
}
