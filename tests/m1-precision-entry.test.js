const assert = require("assert");
const { analyzeM1PrecisionEntry, replayM1PrecisionEntriesWithH1Bias } = require("../lib/m1-precision-entry");

function candles(count = 20) {
  return Array.from({ length: count }, (_, i) => ({
    datetime: new Date(Date.UTC(2026, 0, 1, 0, i)).toISOString(),
    open: 100, high: 101, low: 99, close: 100
  }));
}
function analyzers(direction = "BULLISH", options = {}) {
  return {
    liquidity: data => data.length === 16 ? { success: true, liquidity: { sweeps: [{
      type: direction === "BULLISH" ? "BULLISH_SSL_SWEEP" : "BEARISH_BSL_SWEEP",
      confirmedByClose: true, sweepLow: 98, sweepHigh: 102, liquidityLevel: 99
    }] } } : { success: true, liquidity: { sweeps: [] } },
    marketStructure: data => data.length === 18 ? { success: true, marketStructure: {
      structureEvent: direction === "BULLISH" ? "BULLISH_CHOCH" : "BEARISH_CHOCH"
    } } : { success: true, marketStructure: { structureEvent: "NONE" } },
    fvg: () => ({ success: true, fairValueGaps: { all: [{
      direction, formedAtIndex: 17, top: 100.5, bottom: 99.5, midpoint: 100,
      status: "UNFILLED"
    }] } }),
    ...options
  };
}

// TEST 1: A bullish sweep, later bullish CHOCH, and bullish POI rejection produce a BUY plan.
{
  const data = candles();
  data[19] = { ...data[19], open: 100, high: 101, low: 99.5, close: 100.4 };
  const result = analyzeM1PrecisionEntry(data, { direction: "BULLISH", analyzers: analyzers() });
  assert.strictEqual(result.signal, "BUY");
  assert.strictEqual(result.status, "M1_PRECISION_ENTRY_CONFIRMED");
  assert.strictEqual(result.entry, 100.4);
  assert.strictEqual(result.stopLoss, 98);
  assert.ok(Math.abs(result.takeProfit - 105.2) < 1e-10);
  assert.ok(Math.abs(result.riskReward - 2) < 1e-10);
  console.log("Test 1 passed");
}

// TEST 2: A bearish sweep, later bearish CHOCH, and bearish POI rejection produce a SELL plan.
{
  const data = candles();
  data[19] = { ...data[19], open: 100.2, high: 100.5, low: 99, close: 99.6 };
  const result = analyzeM1PrecisionEntry(data, { direction: "BEARISH", analyzers: analyzers("BEARISH") });
  assert.strictEqual(result.signal, "SELL");
  assert.strictEqual(result.stopLoss, 102);
  assert.ok(Math.abs(result.takeProfit - 94.8) < 1e-10);
  assert.ok(Math.abs(result.riskReward - 2) < 1e-10);
  console.log("Test 2 passed");
}

// TEST 3: A sweep without a later aligned structure shift cannot create an entry.
{
  const data = candles();
  const mocks = analyzers();
  mocks.marketStructure = () => ({ success: true, marketStructure: { structureEvent: "NONE" } });
  const result = analyzeM1PrecisionEntry(data, { direction: "BULLISH", analyzers: mocks });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.status, "M1_STRUCTURE_SHIFT_NOT_CONFIRMED");
  console.log("Test 3 passed");
}

// TEST 4: A missing POI retest/rejection cannot create an entry.
{
  const data = candles();
  data[19] = { ...data[19], open: 100.7, high: 101, low: 100.6, close: 100.8 };
  const result = analyzeM1PrecisionEntry(data, { direction: "BULLISH", analyzers: analyzers() });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.status, "M1_POI_REJECTION_NOT_CONFIRMED");
  console.log("Test 4 passed");
}

// TEST 5: A sweep opposite to the confirmed higher-timeframe direction is rejected.
{
  const data = candles();
  const result = analyzeM1PrecisionEntry(data, { direction: "BULLISH", analyzers: analyzers("BEARISH") });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.status, "M1_SWEEP_NOT_CONFIRMED");
  console.log("Test 5 passed");
}

 
// Batch 8: downstream FVG lifecycle integration.
function lifecycleFvg(status, lifecycle = {}) {
  return {
    direction: "BULLISH", formedAtIndex: 17, top: 100.5, bottom: 99.5, midpoint: 100,
    status, ...lifecycle
  };
}

function bullishRetestCandles() {
  const data = candles();
  data[19] = { ...data[19], open: 100, high: 101, low: 99.5, close: 100.4 };
  return data;
}

// TEST 6: A boundary-only TOUCHED FVG remains eligible for a completed rejection at its edge.
{
  const data = candles();
  data[19] = { ...data[19], open: 100.6, high: 100.8, low: 100.5, close: 100.7 };
  const mocks = analyzers();
  mocks.fvg = () => ({ success: true, fairValueGaps: { all: [lifecycleFvg("TOUCHED", {
    firstTouchIndex: 19, partialFillIndex: null, midpointReachedIndex: null, fullFillIndex: null
  })] } });
  const result = analyzeM1PrecisionEntry(data, { direction: "BULLISH", analyzers: mocks });
  assert.strictEqual(result.signal, "BUY");
  assert.strictEqual(result.poi.status, "TOUCHED");
  assert.strictEqual(result.poi.firstTouchIndex, 19);
  console.log("Test 6 passed");
}

// TEST 7: A partially filled FVG remains eligible only when the latest candle confirms rejection.
{
  const mocks = analyzers();
  mocks.fvg = () => ({ success: true, fairValueGaps: { all: [lifecycleFvg("PARTIALLY_FILLED", {
    firstTouchIndex: 18, partialFillIndex: 18, midpointReachedIndex: null, fullFillIndex: null
  })] } });
  const result = analyzeM1PrecisionEntry(bullishRetestCandles(), { direction: "BULLISH", analyzers: mocks });
  assert.strictEqual(result.signal, "BUY");
  assert.strictEqual(result.poi.partialFillIndex, 18);
  console.log("Test 7 passed");
}

// TEST 8: A midpoint-reached but not fully filled FVG remains eligible for a fresh rejection.
{
  const mocks = analyzers();
  mocks.fvg = () => ({ success: true, fairValueGaps: { all: [lifecycleFvg("MIDPOINT_REACHED", {
    firstTouchIndex: 18, partialFillIndex: 18, midpointReachedIndex: 19, fullFillIndex: null
  })] } });
  const result = analyzeM1PrecisionEntry(bullishRetestCandles(), { direction: "BULLISH", analyzers: mocks });
  assert.strictEqual(result.signal, "BUY");
  assert.strictEqual(result.poi.midpointReachedIndex, 19);
  console.log("Test 8 passed");
}

// TEST 9: A fully filled FVG is never accepted as a fresh M1 point of interest.
{
  const mocks = analyzers();
  mocks.fvg = () => ({ success: true, fairValueGaps: { all: [lifecycleFvg("FULLY_FILLED", {
    firstTouchIndex: 18, partialFillIndex: 18, midpointReachedIndex: 19, fullFillIndex: 19
  })] } });
  const result = analyzeM1PrecisionEntry(bullishRetestCandles(), { direction: "BULLISH", analyzers: mocks });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.status, "M1_POI_NOT_CONFIRMED");
  console.log("Test 9 passed");
}

// TEST 10: The selected POI preserves lifecycle event indices for downstream audit output.
{
  const mocks = analyzers();
  mocks.fvg = () => ({ success: true, fairValueGaps: { all: [lifecycleFvg("PARTIALLY_FILLED", {
    firstTouchIndex: 18, partialFillIndex: 18, midpointReachedIndex: null, fullFillIndex: null
  })] } });
  const result = analyzeM1PrecisionEntry(bullishRetestCandles(), { direction: "BULLISH", analyzers: mocks });
  assert.strictEqual(result.signal, "BUY");
  assert.strictEqual(result.poi.firstTouchIndex, 18);
  assert.strictEqual(result.poi.partialFillIndex, 18);
  assert.strictEqual(result.poi.midpointReachedIndex, null);
  assert.strictEqual(result.poi.fullFillIndex, null);
  console.log("Test 10 passed");
}


// Batch 9: M1 event chronology and historical prefix causality.

// TEST 11: A sweep that occurs after the supplied historical cutoff cannot create an entry.
{
  const data = candles(15);
  const mocks = analyzers();
  const result = analyzeM1PrecisionEntry(data, { direction: "BULLISH", analyzers: mocks });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.status, "M1_SWEEP_NOT_CONFIRMED");
  console.log("Test 11 passed");
}

// TEST 12: An FVG formed on the sweep candle is not considered a post-sweep POI.
{
  const data = bullishRetestCandles();
  const mocks = analyzers();
  mocks.fvg = () => ({ success: true, fairValueGaps: { all: [{
    ...lifecycleFvg("UNFILLED"), formedAtIndex: 15
  }] } });
  const result = analyzeM1PrecisionEntry(data, { direction: "BULLISH", analyzers: mocks });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.status, "M1_POI_NOT_CONFIRMED");
  console.log("Test 12 passed");
}

// TEST 13: A post-sweep FVG formed before the first structure shift can qualify.
{
  const data = bullishRetestCandles();
  const mocks = analyzers();
  mocks.marketStructure = prefix => prefix.length === 19
    ? { success: true, marketStructure: { structureEvent: "BULLISH_CHOCH" } }
    : { success: true, marketStructure: { structureEvent: "NONE" } };
  mocks.fvg = () => ({ success: true, fairValueGaps: { all: [{
    ...lifecycleFvg("UNFILLED"), formedAtIndex: 17
  }] } });
  const result = analyzeM1PrecisionEntry(data, { direction: "BULLISH", analyzers: mocks });
  assert.strictEqual(result.signal, "BUY");
  assert.strictEqual(result.sweepIndex, 15);
  assert.strictEqual(result.structureIndex, 18);
  assert.strictEqual(result.poi.formedAtIndex, 17);
  console.log("Test 13 passed");
}

// TEST 14: A later structure shift cannot retroactively validate an FVG formed after the first shift.
{
  const data = bullishRetestCandles();
  const mocks = analyzers();
  mocks.marketStructure = prefix => [18, 20].includes(prefix.length)
    ? { success: true, marketStructure: { structureEvent: "BULLISH_CHOCH" } }
    : { success: true, marketStructure: { structureEvent: "NONE" } };
  mocks.fvg = () => ({ success: true, fairValueGaps: { all: [{
    ...lifecycleFvg("UNFILLED"), formedAtIndex: 18
  }] } });
  const result = analyzeM1PrecisionEntry(data, { direction: "BULLISH", analyzers: mocks });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.structureIndex, 17);
  assert.strictEqual(result.status, "M1_POI_NOT_CONFIRMED");
  console.log("Test 14 passed");
}

// TEST 15: The structure-shift candle itself cannot also serve as the later POI rejection candle.
{
  const data = candles(18);
  data[17] = { ...data[17], open: 100, high: 101, low: 99.5, close: 100.4 };
  const mocks = analyzers();
  mocks.fvg = () => ({ success: true, fairValueGaps: { all: [{
    ...lifecycleFvg("UNFILLED"), formedAtIndex: 17
  }] } });
  const result = analyzeM1PrecisionEntry(data, { direction: "BULLISH", analyzers: mocks });
  assert.strictEqual(result.signal, "NO TRADE");
  assert.strictEqual(result.status, "M1_POI_RETEST_AWAITED");
  assert.strictEqual(result.structureIndex, 17);
  console.log("Test 15 passed");
}


// Batch 10: walk-forward historical replay uses only completed candle prefixes.
const { replayM1PrecisionEntries } = require("../lib/m1-precision-entry");

// TEST 16: Replay creates one as-of snapshot for every available 15+ candle prefix.
{
  const result = replayM1PrecisionEntries(candles(20), {
    direction: "BULLISH", analyzers: analyzers()
  });
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.method, "EXPANDING_COMPLETED_CANDLE_PREFIXES");
  assert.strictEqual(result.candlesProcessed, 6);
  assert.deepStrictEqual(result.snapshots.map(item => item.asOfIndex), [14, 15, 16, 17, 18, 19]);
  console.log("Test 16 passed");
}

// TEST 17: A replay entry is timestamped only at the completed rejection candle.
{
  const data = candles(20);
  data[19] = { ...data[19], open: 100, high: 101, low: 99.5, close: 100.4 };
  const result = replayM1PrecisionEntries(data, {
    direction: "BULLISH", analyzers: analyzers()
  });
  assert.strictEqual(result.entries.length, 1);
  assert.strictEqual(result.entries[0].asOfIndex, 19);
  assert.strictEqual(result.entries[0].entryCandleIndex, 19);
  assert.strictEqual(result.entries[0].sweepIndex, 15);
  assert.strictEqual(result.entries[0].structureIndex, 17);
  console.log("Test 17 passed");
}

// TEST 18: Appending future candles cannot alter an earlier replay snapshot.
{
  const base = candles(20);
  base[19] = { ...base[19], open: 100, high: 101, low: 99.5, close: 100.4 };
  const extended = base.concat(candles(3).map((c, i) => ({
    ...c, datetime: new Date(Date.UTC(2026, 0, 2, 0, i)).toISOString(),
    open: 110, high: 115, low: 109, close: 114
  })));
  const options = { direction: "BULLISH", analyzers: analyzers() };
  const first = replayM1PrecisionEntries(base, options);
  const second = replayM1PrecisionEntries(extended, options);
  assert.deepStrictEqual(second.snapshots[5], first.snapshots[5]);
  assert.deepStrictEqual(second.entries[0], first.entries[0]);
  console.log("Test 18 passed");
}

// TEST 19: A replay with no confirmed rejection records no historical entries.
{
  const data = candles(20);
  data[19] = { ...data[19], open: 100.7, high: 101, low: 100.6, close: 100.8 };
  const result = replayM1PrecisionEntries(data, {
    direction: "BULLISH", analyzers: analyzers()
  });
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.entries.length, 0);
  assert.strictEqual(result.snapshots[5].result.signal, "NO TRADE");
  console.log("Test 19 passed");
}

// TEST 20: Replay preserves the same candle-close entry, stop, target and R:R calculation.
{
  const data = candles(20);
  data[19] = { ...data[19], open: 100, high: 101, low: 99.5, close: 100.4 };
  const result = replayM1PrecisionEntries(data, {
    direction: "BULLISH", analyzers: analyzers(), minimumRiskReward: 3
  });
  assert.strictEqual(result.entries[0].entry, 100.4);
  assert.strictEqual(result.entries[0].stopLoss, 98);
  assert.ok(Math.abs(result.entries[0].takeProfit - 107.6) < 1e-10);
  assert.ok(Math.abs(result.entries[0].riskReward - 3) < 1e-10);
  console.log("Test 20 passed");
}


// Batch 12: historical H1 direction synchronization for M1 replay.
function datedCandles(count, start, intervalMinutes) {
  return Array.from({ length: count }, (_, index) => ({
    datetime: new Date(start + index * intervalMinutes * 60000).toISOString(),
    open: 100, high: 101, low: 99, close: 100
  }));
}
const h1Start = Date.UTC(2026, 0, 1, 0, 0);
const m1Start = Date.UTC(2026, 0, 2, 0, 0);
const h1History = datedCandles(15, h1Start, 60);
const m1History = datedCandles(15, m1Start, 1);
const h1Structure = trend => candles => ({
  success: true,
  marketStructure: { trend: typeof trend === "function" ? trend(candles) : trend }
});
const noSweepM1Analyzers = {
  liquidity: () => ({ success: true, liquidity: { sweeps: [] } }),
  marketStructure: () => ({ success: true, marketStructure: { structureEvent: "NONE" } }),
  fvg: () => ({ success: true, fairValueGaps: { all: [] } })
};

// TEST 21: Each M1 snapshot uses only H1 candles whose full 60-minute close is known.
{
  const futureH1 = datedCandles(1, m1Start, 60);
  const result = replayM1PrecisionEntriesWithH1Bias(m1History, h1History.concat(futureH1), {
    higherTimeframeStructureAnalyzer: h1Structure("BULLISH"),
    m1Analyzers: noSweepM1Analyzers
  });
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.snapshots.length, 1);
  assert.strictEqual(result.snapshots[0].higherTimeframe.direction, "BULLISH");
  assert.strictEqual(result.snapshots[0].higherTimeframe.completedCandles, 15);
  assert.strictEqual(result.snapshots[0].higherTimeframe.latestCompletedCandle, h1History[14].datetime);
  assert.strictEqual(result.snapshots[0].asOfTimestamp, new Date(m1Start + 15 * 60000).toISOString());
  console.log("Test 21 passed");
}

// TEST 22: Appending a future H1 candle cannot change an earlier M1 decision.
{
  const first = replayM1PrecisionEntriesWithH1Bias(m1History, h1History, {
    higherTimeframeStructureAnalyzer: h1Structure("BULLISH"),
    m1Analyzers: noSweepM1Analyzers
  });
  const extended = replayM1PrecisionEntriesWithH1Bias(m1History,
    h1History.concat(datedCandles(2, m1Start, 60)), {
      higherTimeframeStructureAnalyzer: h1Structure("BULLISH"),
      m1Analyzers: noSweepM1Analyzers
    });
  assert.deepStrictEqual(extended.snapshots[0], first.snapshots[0]);
  console.log("Test 22 passed");
}

// TEST 23: If 15 H1 candles have not closed by the M1 decision time, replay fails closed.
{
  const notYetClosed = datedCandles(15, m1Start, 60);
  const result = replayM1PrecisionEntriesWithH1Bias(m1History, notYetClosed, {
    higherTimeframeStructureAnalyzer: h1Structure("BULLISH"),
    m1Analyzers: noSweepM1Analyzers
  });
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.snapshots[0].higherTimeframe.completedCandles, 0);
  assert.strictEqual(result.snapshots[0].higherTimeframe.status, "INSUFFICIENT_COMPLETED_H1_HISTORY");
  assert.strictEqual(result.snapshots[0].result.status, "M1_HTF_BIAS_UNAVAILABLE");
  assert.strictEqual(result.entries.length, 0);
  console.log("Test 23 passed");
}

// TEST 24: Neutral or unavailable H1 structure cannot be replaced by a fixed bullish/bearish guess.
{
  const result = replayM1PrecisionEntriesWithH1Bias(m1History, h1History, {
    higherTimeframeStructureAnalyzer: h1Structure("NEUTRAL"),
    m1Analyzers: noSweepM1Analyzers
  });
  assert.strictEqual(result.snapshots[0].higherTimeframe.status, "H1_DIRECTION_NOT_CONFIRMED");
  assert.strictEqual(result.snapshots[0].higherTimeframe.direction, null);
  assert.strictEqual(result.snapshots[0].result.status, "M1_HTF_BIAS_UNAVAILABLE");
  console.log("Test 24 passed");
}

// TEST 25: Invalid or non-chronological H1 candles are rejected before replay.
{
  const invalid = h1History.slice();
  invalid[14] = { ...invalid[14], datetime: invalid[13].datetime };
  const result = replayM1PrecisionEntriesWithH1Bias(m1History, invalid, {
    higherTimeframeStructureAnalyzer: h1Structure("BULLISH")
  });
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INVALID_H1_DATA");
  console.log("Test 25 passed");
}
