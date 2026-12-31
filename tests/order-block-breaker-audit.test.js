const assert = require("assert");
const { buildOrderBlockBreakerAudit } = require("../lib/order-block-breaker-audit");

function makeCandles() {
  const candles = Array.from({ length: 25 }, (_, index) => ({
    datetime: new Date(Date.UTC(2026, 11, 1, index)).toISOString().replace("T", " ").slice(0, 19),
    open: 100, high: 101, low: 99, close: 100, isOpen: false
  }));
  candles[16] = { ...candles[16], open: 100, high: 102, low: 99, close: 100 };
  candles[19] = { ...candles[19], open: 100.5, high: 101, low: 99.5, close: 100 };
  candles[20] = { ...candles[20], open: 100, high: 103.2, low: 99.8, close: 103 };
  for (let i = 21; i < candles.length; i++) {
    candles[i] = { ...candles[i], open: 103, high: 104, low: 102, close: 103 };
  }
  return candles;
}

function setup(candles, structureIndex = 21) {
  return {
    snapshots: [{
      asOfIndex: candles.length - 1,
      datetime: candles[candles.length - 1].datetime,
      direction: "BEARISH",
      sweepIndex: 19,
      structureIndex,
      baseConfirmed: true
    }]
  };
}

function audit(candles, structureIndex) {
  const result = buildOrderBlockBreakerAudit(candles, setup(candles, structureIndex));
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.snapshotsAudited, 1);
  assert.ok(result.snapshots[0].orderBlocks.length > 0);
  return result.snapshots[0].orderBlocks.find(item => item.source.originIndex === 19);
}

// TEST 1: A source Order Block that remains active is visible but cannot become a Breaker.
{
  const candles = makeCandles();
  const item = audit(candles);
  assert.ok(item);
  assert.strictEqual(item.source.status, "UNMITIGATED");
  assert.strictEqual(item.breaker, null);
  assert.strictEqual(item.blockingReason, "SOURCE_ORDER_BLOCK_NOT_INVALIDATED");
  assert.ok(item.blockingReasons.includes("SOURCE_ORDER_BLOCK_NOT_INVALIDATED"));
  const expectedBreakerDirection = item.source.direction === "BULLISH" ? "BEARISH" : "BULLISH";
  assert.strictEqual(
    item.blockingReasons.includes("BREAKER_DIRECTION_DOES_NOT_MATCH_BASE_SETUP"),
    expectedBreakerDirection !== "BEARISH"
  );
  console.log("Test 1 passed");
}

// TEST 2: Closing-candle invalidation creates a Breaker record, but no retest leaves it waiting.
{
  const candles = makeCandles();
  candles[21] = { ...candles[21], open: 100, high: 100.5, low: 98.5, close: 99 };
  candles[22] = { ...candles[22], open: 98.8, high: 99.2, low: 98, close: 98.5 };
  candles[23] = { ...candles[23], open: 98.5, high: 99, low: 97.8, close: 98.2 };
  candles[24] = { ...candles[24], open: 98.2, high: 98.8, low: 97.5, close: 98 };
  const item = audit(candles);
  assert.strictEqual(item.source.status, "INVALIDATED");
  assert.strictEqual(item.breaker.status, "WAITING_FOR_RETEST");
  assert.strictEqual(item.blockingReason, "AWAITING_POST_INVALIDATION_RETEST");
  console.log("Test 2 passed");
}

// TEST 3: A post-invalidation zone touch without a midpoint rejection is reported as awaiting rejection.
{
  const candles = makeCandles();
  candles[21] = { ...candles[21], open: 100, high: 100.5, low: 98.5, close: 99 };
  candles[22] = { ...candles[22], open: 100.5, high: 101, low: 100, close: 100.8 };
  candles[23] = { ...candles[23], open: 101, high: 101.5, low: 100.5, close: 101.2 };
  candles[24] = { ...candles[24], open: 101.2, high: 101.5, low: 100.8, close: 101.3 };
  const item = audit(candles);
  assert.strictEqual(item.breaker.status, "RETESTED");
  assert.strictEqual(item.blockingReason, "AWAITING_REJECTION_AFTER_RETEST");
  console.log("Test 3 passed");
}

// TEST 4: A rejection at or before structure confirmation cannot qualify as a later Breaker rejection.
{
  const candles = makeCandles();
  candles[21] = { ...candles[21], open: 100, high: 100.5, low: 98.5, close: 99 };
  candles[22] = { ...candles[22], open: 100, high: 100.5, low: 99, close: 99.2 };
  const item = audit(candles, 22);
  assert.strictEqual(item.breaker.status, "REJECTION_CONFIRMED");
  assert.strictEqual(item.breaker.rejection.index, 22);
  assert.strictEqual(item.blockingReason, "REJECTION_NOT_AFTER_STRUCTURE_CONFIRMATION");
  console.log("Test 4 passed");
}

// TEST 5: A later rejection after qualified source displacement and structure is exposed as eligible.
{
  const candles = makeCandles();
  candles[21] = { ...candles[21], open: 100, high: 100.5, low: 98.5, close: 99 };
  candles[22] = { ...candles[22], open: 100, high: 100.5, low: 99, close: 99.2 };
  const item = audit(candles, 21);
  assert.strictEqual(item.breaker.status, "REJECTION_CONFIRMED");
  assert.strictEqual(item.breaker.rejection.index, 22);
  assert.strictEqual(item.blockingReason, "BREAKER_SEQUENCE_ELIGIBLE");
  assert.deepStrictEqual(item.candleEvidence.map(candle => candle.index), [19, 20, 21, 22]);
  assert.strictEqual(item.sourceReuse.reusedAcrossIndependentSweeps, false);
  console.log("Test 5 passed");
}

// TEST 6: Repeated walk-forward observations are separated from unique source records.
{
  const candles = makeCandles();
  const base = setup(candles);
  const repeatedSnapshots = Array.from({ length: 10 }, () => ({ ...base.snapshots[0] }));
  const result = buildOrderBlockBreakerAudit(candles, { snapshots: repeatedSnapshots });
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.snapshotsAudited, 10);
  assert.strictEqual(result.summary.snapshotObservationCounts.totalOrderBlocks,
    result.snapshots.reduce((sum, snapshot) => sum + snapshot.orderBlockCount, 0));
  assert.strictEqual(result.summary.totalOrderBlocks, result.summary.snapshotObservationCounts.totalOrderBlocks);
  assert.strictEqual(result.summary.uniqueSourceCounts.totalOrderBlocks,
    new Set(result.snapshots.flatMap(snapshot => snapshot.orderBlocks.map(item =>
      [item.source.direction, item.source.originIndex, item.source.displacementIndex].join(":")
    ))).size);
  assert.strictEqual(result.summary.uniqueSourceCounts.totalOrderBlocks * 10,
    result.summary.snapshotObservationCounts.totalOrderBlocks);
  assert.ok(result.summary.independentBlockingReasonCounts.SOURCE_ORDER_BLOCK_NOT_INVALIDATED >= 10);
  assert.ok(result.summary.uniqueSourceCounts.blockingReasonCounts.SOURCE_ORDER_BLOCK_NOT_INVALIDATED >= 1);
  console.log("Test 6 passed");
}


// TEST 7: A source that becomes invalidated in a later snapshot is counted once as invalidated.
{
  const candles = makeCandles();
  for (let index = 25; index < 30; index++) {
    candles.push({
      ...candles[24],
      datetime: new Date(Date.UTC(2026, 11, 2, index - 25)).toISOString().replace("T", " ").slice(0, 19)
    });
  }
  candles[25] = { ...candles[25], open: 100, high: 100.5, low: 98.5, close: 99 };
  candles[26] = { ...candles[26], open: 98.8, high: 99.2, low: 98, close: 98.5 };
  candles[27] = { ...candles[27], open: 98.5, high: 99, low: 97.8, close: 98.2 };

  const result = buildOrderBlockBreakerAudit(candles, {
    snapshots: [
      {
        asOfIndex: 24,
        datetime: candles[24].datetime,
        direction: "BEARISH",
        sweepIndex: 19,
        structureIndex: 21,
        baseConfirmed: true
      },
      {
        asOfIndex: 29,
        datetime: candles[29].datetime,
        direction: "BEARISH",
        sweepIndex: 19,
        structureIndex: 21,
        baseConfirmed: true
      }
    ]
  });

  assert.strictEqual(result.success, true);
  const earlier = result.snapshots[0].orderBlocks.find(item => item.source.originIndex === 19);
  const later = result.snapshots[1].orderBlocks.find(item => item.source.originIndex === 19);
  assert.ok(earlier, "Expected source Order Block in earlier snapshot");
  assert.ok(later, "Expected same source Order Block in later snapshot");
  assert.strictEqual(earlier.source.invalidated, false);
  assert.strictEqual(later.source.invalidated, true);
  assert.strictEqual(result.summary.uniqueSourceCounts.totalOrderBlocks,
    new Set(result.snapshots.flatMap(snapshot => snapshot.orderBlocks.map(item =>
      [item.source.direction, item.source.originIndex, item.source.displacementIndex].join(":")
    ))).size);
  assert.strictEqual(result.summary.uniqueSourceCounts.invalidatedOrderBlocks, 1);
  console.log("Test 7 passed");
}
