const assert = require("assert");
const { analyzeM1PrecisionEntry } = require("../lib/m1-precision-entry");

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
