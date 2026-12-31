const assert = require("assert");
const { backtestSweepStructureConfluence } = require("../lib/sweep-structure-backtest");
const { analyzeSweepStructureConfluence } = require("../lib/sweep-structure-confluence");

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

// TEST 16: A flat market exposes its repeated NO_SWEEP state instead of only reporting zero signals.
{
  const result = backtestSweepStructureConfluence(flatCandles(20));
  assert.deepStrictEqual(result.statistics.statusCounts, { NO_SWEEP: 6 });
  console.log("Test 16 passed");
}

// TEST 17: Different setup stages are counted independently across walk-forward snapshots.
{
  const statuses = [
    "NO_SWEEP",
    "AWAITING_STRUCTURE_CONFIRMATION",
    "AWAITING_FVG_CONFIRMATION",
    "AWAITING_ORDER_BLOCK_CONFIRMATION",
    "AWAITING_BREAKER_CONFIRMATION",
    "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK"
  ];
  const result = backtestSweepStructureConfluence(flatCandles(20), {
    analyzer: prefix => ({
      success: true,
      status: statuses[prefix.length - 15],
      confirmed: prefix.length === 20,
      breakerConfirmed: prefix.length === 20,
      direction: "BULLISH",
      sweepIndex: 15,
      structureIndex: 16,
      breakerConfirmationIndex: prefix.length === 20 ? 19 : null
    })
  });
  assert.deepStrictEqual(result.statistics.statusCounts, {
    NO_SWEEP: 1,
    AWAITING_STRUCTURE_CONFIRMATION: 1,
    AWAITING_FVG_CONFIRMATION: 1,
    AWAITING_ORDER_BLOCK_CONFIRMATION: 1,
    AWAITING_BREAKER_CONFIRMATION: 1,
    CONFIRMED_WITH_FVG_AND_ORDER_BLOCK: 1
  });
  assert.strictEqual(result.statistics.snapshotsEvaluated, 6);
  console.log("Test 17 passed");
}

// TEST 18: Analyzer failures retain their reported status in the diagnostic breakdown.
{
  const result = backtestSweepStructureConfluence(flatCandles(17), {
    analyzer: () => ({ success: false, status: "ANALYSIS_DATA_INVALID" })
  });
  assert.deepStrictEqual(result.statistics.statusCounts, {
    ANALYSIS_DATA_INVALID: 3
  });
  assert.strictEqual(result.statistics.fullSequenceConfirmations, 0);
  console.log("Test 18 passed");
}

// TEST 19: Missing analyzer status is grouped under the explicit ANALYSIS_UNAVAILABLE fallback.
{
  const result = backtestSweepStructureConfluence(flatCandles(16), {
    analyzer: () => ({ success: false })
  });
  assert.deepStrictEqual(result.statistics.statusCounts, {
    ANALYSIS_UNAVAILABLE: 2
  });
  console.log("Test 19 passed");
}

// TEST 20: Status counts cover every evaluated snapshot without changing signal de-duplication.
{
  const result = backtestSweepStructureConfluence(flatCandles(21), {
    analyzer: controlledAnalyzer(17)
  });
  const countedSnapshots = Object.values(result.statistics.statusCounts)
    .reduce((total, count) => total + count, 0);
  assert.strictEqual(countedSnapshots, result.statistics.snapshotsEvaluated);
  assert.strictEqual(result.signals.length, 1);
  assert.strictEqual(result.statistics.fullSequenceConfirmations, 1);
  console.log("Test 20 passed");
}

 
// TEST 21: Reason counts distinguish different explanations hidden under one status.
{
  const result = backtestSweepStructureConfluence(flatCandles(20), {
    analyzer: prefix => ({
      success: true,
      status: "AWAITING_STRUCTURE_CONFIRMATION",
      confirmed: false,
      reason: prefix.length <= 17 ? "No structure event yet" : "First structure break is not BOS or CHOCH"
    })
  });
  assert.deepStrictEqual(result.statistics.reasonCounts, {
    "No structure event yet": 3,
    "First structure break is not BOS or CHOCH": 3
  });
  console.log("Test 21 passed");
}

// TEST 22: Structure event type and broken price level are retained in each diagnostic snapshot.
{
  const result = backtestSweepStructureConfluence(flatCandles(16), {
    analyzer: () => ({
      success: true,
      status: "AWAITING_STRUCTURE_CONFIRMATION",
      confirmed: false,
      reason: "Initial directional break observed",
      structure: { event: "BULLISH_BREAK", brokenLevel: 101.25 }
    })
  });
  assert.strictEqual(result.snapshots[0].structureEvent, "BULLISH_BREAK");
  assert.strictEqual(result.snapshots[0].brokenLevel, 101.25);
  assert.strictEqual(result.snapshots[0].reason, "Initial directional break observed");
  console.log("Test 22 passed");
}

// TEST 23: Missing diagnostic reasons are grouped under NO_REASON.
{
  const result = backtestSweepStructureConfluence(flatCandles(16), {
    analyzer: () => ({ success: true, status: "NO_SWEEP", confirmed: false })
  });
  assert.deepStrictEqual(result.statistics.reasonCounts, { NO_REASON: 2 });
  console.log("Test 23 passed");
}

// TEST 24: Failure snapshots preserve their analyzer reason for data-quality diagnosis.
{
  const result = backtestSweepStructureConfluence(flatCandles(16), {
    analyzer: () => ({
      success: false,
      status: "ANALYSIS_DATA_INVALID",
      reason: "Invalid completed candle sequence"
    })
  });
  assert.strictEqual(result.snapshots[0].reason, "Invalid completed candle sequence");
  assert.deepStrictEqual(result.statistics.reasonCounts, {
    "Invalid completed candle sequence": 2
  });
  console.log("Test 24 passed");
}

// TEST 25: Diagnostic fields do not alter signal de-duplication or status totals.
{
  const result = backtestSweepStructureConfluence(flatCandles(21), {
    analyzer: prefix => ({
      success: true,
      status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
      confirmed: true,
      breakerConfirmed: prefix.length >= 18,
      direction: "BEARISH",
      sweepIndex: 15,
      structureIndex: 16,
      breakerConfirmationIndex: prefix.length >= 18 ? 17 : null,
      reason: "Complete sequence confirmed",
      structure: { event: "BEARISH_CHOCH", brokenLevel: 99.5 }
    })
  });
  assert.strictEqual(result.signals.length, 1);
  assert.strictEqual(
    Object.values(result.statistics.statusCounts).reduce((sum, count) => sum + count, 0),
    result.statistics.snapshotsEvaluated
  );
  assert.strictEqual(result.statistics.reasonCounts["Complete sequence confirmed"], 7);
  console.log("Test 25 passed");
}


// TEST 26: Confirmed signals retain compact sweep, structure, FVG, Order Block and Breaker evidence.
{
  const evidence = {
    type: "BEARISH_BSL_SWEEP", price: 105, level: 104.5
  };
  const result = backtestSweepStructureConfluence(flatCandles(16), {
    analyzer: prefix => ({
      success: true, status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
      confirmed: prefix.length >= 16, breakerConfirmed: prefix.length >= 16, direction: "BEARISH",
      sweepIndex: 14, structureIndex: 15, breakerConfirmationIndex: prefix.length >= 16 ? 15 : null,
      sweep: evidence,
      structure: { event: "BEARISH_CHOCH", brokenLevel: 102, displacement: { direction: "BEARISH", strength: "STRONG" } },
      fvg: { direction: "BEARISH", type: "BEARISH_FVG", top: 103, bottom: 101, midpoint: 102, gapSize: 2, formedAtIndex: 15, status: "UNFILLED" },
      orderBlock: { direction: "BEARISH", zone: { high: 104, low: 102, midpoint: 103 }, originIndex: 14, displacementIndex: 15, status: "UNMITIGATED", displacement: { strengthRating: "STRONG" } },
      breakerBlock: { direction: "BEARISH", zone: { high: 104, low: 102, midpoint: 103 }, originIndex: 14, displacementIndex: 15, invalidation: { index: 15 }, retest: { index: 15 }, rejection: { index: 15 }, status: "REJECTION_CONFIRMED" }
    })
  });
  const signal = result.signals[0];
  assert.strictEqual(signal.setupEvidence.sweep.type, evidence.type);
  assert.strictEqual(signal.setupEvidence.structure.event, "BEARISH_CHOCH");
  assert.strictEqual(signal.setupEvidence.fvg.formedAtIndex, 15);
  assert.strictEqual(signal.setupEvidence.orderBlock.originIndex, 14);
  assert.strictEqual(signal.setupEvidence.breakerBlock.rejectionIndex, 15);
  console.log("Test 26 passed");
}

// TEST 27: Evidence from unavailable or future indices is excluded from a historical snapshot.
{
  const result = backtestSweepStructureConfluence(flatCandles(17), {
    analyzer: prefix => ({
      success: true, status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
      confirmed: true, breakerConfirmed: true, direction: "BULLISH",
      sweepIndex: 14, structureIndex: 15, breakerConfirmationIndex: 16,
      sweep: { type: "BULLISH_SSL_SWEEP", price: 95 },
      structure: { event: "BULLISH_BOS", brokenLevel: 100 },
      fvg: { direction: "BULLISH", top: 101, bottom: 100, midpoint: 100.5, gapSize: 1, formedAtIndex: 16, status: "UNFILLED" },
      orderBlock: { direction: "BULLISH", zone: { high: 101, low: 100, midpoint: 100.5 }, originIndex: 15, displacementIndex: 16 },
      breakerBlock: { direction: "BULLISH", zone: { high: 101, low: 100, midpoint: 100.5 }, originIndex: 15, displacementIndex: 16, invalidation: { index: 16 }, retest: { index: 16 }, rejection: { index: 16 } }
    })
  });
  const first = result.snapshots[0].setupEvidence;
  assert.strictEqual(first.asOfIndex, 14);
  assert.strictEqual(first.structure.index, null);
  assert.strictEqual(first.fvg, null);
  assert.strictEqual(first.orderBlock, null);
  assert.strictEqual(first.breakerBlock, null);
  console.log("Test 27 passed");
}

// TEST 28: Evidence indices on later snapshots are bounded by that snapshot's as-of candle.
{
  const result = backtestSweepStructureConfluence(flatCandles(18), {
    analyzer: prefix => ({
      success: true, status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
      confirmed: true, breakerConfirmed: true, direction: "BULLISH",
      sweepIndex: 14, structureIndex: 15, breakerConfirmationIndex: 16,
      sweep: { type: "BULLISH_SSL_SWEEP", price: 95 },
      structure: { event: "BULLISH_BOS", brokenLevel: 100 },
      fvg: { direction: "BULLISH", top: 101, bottom: 100, midpoint: 100.5, gapSize: 1, formedAtIndex: 15, status: "UNFILLED" },
      orderBlock: { direction: "BULLISH", zone: { high: 101, low: 100, midpoint: 100.5 }, originIndex: 14, displacementIndex: 15 },
      breakerBlock: { direction: "BULLISH", zone: { high: 101, low: 100, midpoint: 100.5 }, originIndex: 14, displacementIndex: 15, invalidation: { index: 15 }, retest: { index: 15 }, rejection: { index: 16 } }
    })
  });
  for (const snapshot of result.snapshots) {
    const evidence = snapshot.setupEvidence;
    for (const index of [evidence.sweep.index, evidence.structure.index, evidence.fvg?.formedAtIndex,
      evidence.orderBlock?.originIndex, evidence.orderBlock?.displacementIndex,
      evidence.breakerBlock?.originIndex, evidence.breakerBlock?.displacementIndex,
      evidence.breakerBlock?.invalidationIndex, evidence.breakerBlock?.retestIndex,
      evidence.breakerBlock?.rejectionIndex]) {
      if (index !== null && index !== undefined) assert(index <= evidence.asOfIndex);
    }
  }
  console.log("Test 28 passed");
}


// TEST 29: Preserve the actual liquidity engine sweep fields in audit evidence.
{
  const result = backtestSweepStructureConfluence(flatCandles(17), {
    analyzer: prefix => ({
      success: true, status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
      confirmed: prefix.length >= 16, breakerConfirmed: prefix.length >= 16,
      direction: "BEARISH", sweepIndex: 14, structureIndex: 15,
      breakerConfirmationIndex: prefix.length >= 16 ? 15 : null,
      sweep: {
        type: "BEARISH_BSL_SWEEP", liquidityLevel: 105.25,
        sweepHigh: 106.1, close: 104.8, rejectionStrength: "STRONG",
        reclaimDistance: 0.45, reclaimDistanceATR: 0.2,
        closeLocation: 0.15, bodySizeATR: 0.8
      },
      structure: { event: "BEARISH_CHOCH", brokenLevel: 102 },
      fvg: { direction: "BEARISH", top: 103, bottom: 101, midpoint: 102, gapSize: 2, formedAtIndex: 15, status: "UNFILLED" },
      orderBlock: { direction: "BEARISH", zone: { high: 104, low: 102, midpoint: 103 }, originIndex: 14, displacementIndex: 15 },
      breakerBlock: { direction: "BEARISH", zone: { high: 104, low: 102, midpoint: 103 }, originIndex: 14, displacementIndex: 15, invalidation: { index: 15 }, retest: { index: 15 }, rejection: { index: 15 } }
    })
  });
  const sweep = result.signals[0].setupEvidence.sweep;
  assert.strictEqual(sweep.price, 105.25);
  assert.strictEqual(sweep.level, 105.25);
  assert.strictEqual(sweep.liquidityLevel, 105.25);
  assert.strictEqual(sweep.sweepHigh, 106.1);
  assert.strictEqual(sweep.rejectionStrength, "STRONG");
  assert.strictEqual(sweep.reclaimDistanceATR, 0.2);
  console.log("Test 29 passed");
}


// TEST 30: Base-confirmed snapshots retain the separate Breaker status and rejection reason.
{
  const result = backtestSweepStructureConfluence(flatCandles(16), {
    analyzer: () => ({
      success: true,
      status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
      confirmed: true,
      breakerConfirmed: false,
      breakerStatus: "AWAITING_BREAKER_CONFIRMATION",
      breakerReason: "No same-direction Breaker Block completed invalidation, retest and rejection after the structure confirmation"
    })
  });
  assert.strictEqual(result.snapshots[0].status, "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK");
  assert.strictEqual(result.snapshots[0].breakerStatus, "AWAITING_BREAKER_CONFIRMATION");
  assert.match(result.snapshots[0].breakerReason, /invalidation, retest and rejection/);
  console.log("Test 30 passed");
}

// TEST 31: Breaker status and reason counts account for every evaluated snapshot.
{
  const result = backtestSweepStructureConfluence(flatCandles(17), {
    analyzer: prefix => ({
      success: true,
      status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
      confirmed: true,
      breakerConfirmed: false,
      breakerStatus: prefix.length === 15 ? "BREAKER_UNAVAILABLE" : "AWAITING_BREAKER_CONFIRMATION",
      breakerReason: prefix.length === 15 ? "Breaker Block analysis is unavailable" : "No eligible rejection yet"
    })
  });
  assert.deepStrictEqual(result.statistics.breakerStatusCounts, {
    BREAKER_UNAVAILABLE: 1,
    AWAITING_BREAKER_CONFIRMATION: 2
  });
  assert.deepStrictEqual(result.statistics.breakerReasonCounts, {
    "Breaker Block analysis is unavailable": 1,
    "No eligible rejection yet": 2
  });
  assert.strictEqual(Object.values(result.statistics.breakerStatusCounts).reduce((a, b) => a + b, 0), 3);
  assert.strictEqual(Object.values(result.statistics.breakerReasonCounts).reduce((a, b) => a + b, 0), 3);
  console.log("Test 31 passed");
}

// TEST 32: Missing Breaker diagnostics use explicit fallback buckets.
{
  const result = backtestSweepStructureConfluence(flatCandles(16), {
    analyzer: () => ({ success: true, status: "NO_SWEEP", confirmed: false })
  });
  assert.deepStrictEqual(result.statistics.breakerStatusCounts, { NO_BREAKER_STATUS: 2 });
  assert.deepStrictEqual(result.statistics.breakerReasonCounts, { NO_BREAKER_REASON: 2 });
  console.log("Test 32 passed");
}

// TEST 33: Breaker diagnostics do not change full-sequence signal emission or de-duplication.
{
  const result = backtestSweepStructureConfluence(flatCandles(21), {
    analyzer: prefix => ({
      success: true,
      status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
      confirmed: true,
      breakerConfirmed: prefix.length >= 18,
      breakerStatus: prefix.length >= 18 ? "CONFIRMED_BREAKER_BLOCK" : "AWAITING_BREAKER_CONFIRMATION",
      breakerReason: prefix.length >= 18 ? "Later rejection confirmed" : "Waiting for later rejection",
      direction: "BEARISH",
      sweepIndex: 15,
      structureIndex: 16,
      breakerConfirmationIndex: prefix.length >= 18 ? 17 : null
    })
  });
  assert.strictEqual(result.signals.length, 1);
  assert.strictEqual(result.statistics.fullSequenceConfirmations, 1);
  assert.strictEqual(result.statistics.breakerStatusCounts.CONFIRMED_BREAKER_BLOCK, 4);
  console.log("Test 33 passed");
}


// TEST 34: Walk-forward snapshots retain source chronology candidates for each as-of decision.
{
  const diagnostics = {
    sweepIndex: 14,
    structureIndex: 16,
    sameDirectionBreakerCount: 2,
    chronologyCounts: {
      DISPLACEMENT_AT_OR_BEFORE_SWEEP: 1,
      CHRONOLOGY_QUALIFIED: 1
    },
    candidates: [
      { originIndex: 8, displacementIndex: 12, chronologyStatus: "DISPLACEMENT_AT_OR_BEFORE_SWEEP" },
      { originIndex: 15, displacementIndex: 16, chronologyStatus: "CHRONOLOGY_QUALIFIED" }
    ]
  };
  const result = backtestSweepStructureConfluence(flatCandles(16), {
    analyzer: () => ({
      success: true,
      status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
      confirmed: true,
      breakerConfirmed: false,
      breakerStatus: "AWAITING_BREAKER_CONFIRMATION",
      breakerReason: "Source chronology needs inspection",
      breakerChronologyDiagnostics: diagnostics
    })
  });
  assert.deepStrictEqual(result.snapshots[0].breakerChronologyDiagnostics, diagnostics);
  console.log("Test 34 passed");
}

// TEST 35: Chronology status totals aggregate candidate classifications without creating signals.
{
  const result = backtestSweepStructureConfluence(flatCandles(17), {
    analyzer: prefix => ({
      success: true,
      status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
      confirmed: true,
      breakerConfirmed: false,
      breakerStatus: "AWAITING_BREAKER_CONFIRMATION",
      breakerReason: "Source chronology needs inspection",
      breakerChronologyDiagnostics: {
        chronologyCounts: prefix.length === 15
          ? { DISPLACEMENT_AT_OR_BEFORE_SWEEP: 1 }
          : { DISPLACEMENT_AT_OR_BEFORE_SWEEP: 1, CHRONOLOGY_QUALIFIED: 1 }
      }
    })
  });
  assert.deepStrictEqual(result.statistics.breakerChronologyStatusCounts, {
    DISPLACEMENT_AT_OR_BEFORE_SWEEP: 3,
    CHRONOLOGY_QUALIFIED: 2
  });
  assert.strictEqual(result.signals.length, 0);
  console.log("Test 35 passed");
}


// TEST 36: Cached walk-forward liquidity summaries preserve exact uncached analyzer outputs.
{
  let close = 100;
  const candles = Array.from({ length: 55 }, (_, index) => {
    const open = close;
    const movement = Math.sin(index * 0.71) * 1.2 + Math.cos(index * 0.19) * 0.4;
    close = Math.max(1, close + movement);
    return {
      open,
      high: Math.max(open, close) + 0.5 + (index % 4) * 0.1,
      low: Math.min(open, close) - 0.4 - (index % 3) * 0.1,
      close,
      datetime: new Date(Date.UTC(2026, 0, 1, index)).toISOString()
    };
  });

  const uncached = backtestSweepStructureConfluence(candles, {
    analyzer: prefix => analyzeSweepStructureConfluence(prefix)
  });
  const cached = backtestSweepStructureConfluence(candles);

  assert.strictEqual(uncached.success, true);
  assert.strictEqual(cached.success, true);
  assert.deepStrictEqual(cached.snapshots, uncached.snapshots);
  assert.deepStrictEqual(cached.signals, uncached.signals);
  assert.deepStrictEqual(cached.statistics, uncached.statistics);
  console.log("Test 36 passed");
}

// TEST 37: Cached analysis cannot request liquidity data beyond its current as-of candle.
{
  const candles = flatCandles(18);
  const observed = [];
  const result = backtestSweepStructureConfluence(candles, {
    analyzer: (prefix, context) => {
      const asOfIndex = prefix.length - 1;
      observed.push(context.getLiquidity(asOfIndex + 1));
      return { success: true, status: "NO_SWEEP", confirmed: false, breakerConfirmed: false };
    }
  });

  assert.strictEqual(result.success, true);
  assert.strictEqual(observed.length, 4);
  assert.strictEqual(observed.every(item => item.success === false), true);
  assert.strictEqual(observed.every(item => item.liquidity.sweeps.length === 0), true);
  console.log("Test 37 passed");
}

// TEST 38: Progress callbacks report ordered milestones and the final snapshot.
{
  const progress = [];
  const result = backtestSweepStructureConfluence(flatCandles(520), {
    analyzer: () => ({ success: true, status: "NO_SWEEP", confirmed: false }),
    onProgress: item => progress.push(item)
  });

  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(progress.map(item => item.completed), [250, 500, 506]);
  assert.strictEqual(progress[2].total, 506);
  assert.strictEqual(progress[2].asOfIndex, 519);
  console.log("Test 38 passed");
}
