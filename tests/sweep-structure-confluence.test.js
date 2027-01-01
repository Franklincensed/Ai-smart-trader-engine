const assert = require("assert");
const Module = require("module");
const path = require("path");

const {
  analyzeSweepStructureConfluence,
  evaluateSweepStructureConfluence,
  evaluateSweepStructureFVGConfluence,
  evaluateSweepStructureOrderBlockConfluence,
  evaluateSweepStructureBreakerBlockConfluence,
  evaluateSweepStructureBreakerBlockConfluenceAsOf
} = require("../lib/sweep-structure-confluence");
const { analyzeFVG } = require("../lib/fvg");
const { analyzeBreakerBlocks } = require("../lib/breaker-blocks");

function flatCandles(length = 20) {
  return Array.from({ length }, () => ({
    open: 15, high: 20, low: 10, close: 15, isOpen: false
  }));
}

function bearishSweepCandles() {
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15, isOpen: false
  }));
  candles[6].high = 25;
  candles[20] = { open: 16, high: 21, low: 11, close: 16, isOpen: false };
  candles[21] = { open: 26, high: 27, low: 18, close: 19, isOpen: false };
  return candles;
}

function structure(event, direction, strength, status = "MEASURED") {
  return {
    success: true,
    marketStructure: {
      structureEvent: event,
      brokenLevel: 20,
      displacement: {
        status,
        direction,
        strength,
        referenceATR: 2,
        bodySizeATR: 1.2,
        breakDistanceATR: 0.2,
        closeLocation: direction === "BEARISH" ? 0.1 : 0.9
      }
    }
  };
}

const bearishSweep = { type: "BEARISH_BSL_SWEEP", liquidityLevel: 25 };
const bullishSweep = { type: "BULLISH_SSL_SWEEP", liquidityLevel: 10 };

// TEST 1: Invalid and insufficient candle input is rejected safely.
{
  const result = analyzeSweepStructureConfluence(flatCandles(14));
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  assert.strictEqual(result.confirmed, false);
  console.log("Test 1 passed");
}

// TEST 2: Valid candles without a liquidity sweep return NO_SWEEP.
{
  const result = analyzeSweepStructureConfluence(flatCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "NO_SWEEP");
  assert.strictEqual(result.confirmed, false);
  assert.strictEqual(result.sweep, null);
  console.log("Test 2 passed");
}

// TEST 3: A sweep on the latest completed candle remains pending until a later candle exists.
{
  const result = analyzeSweepStructureConfluence(bearishSweepCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "AWAITING_STRUCTURE_CONFIRMATION");
  assert.strictEqual(result.confirmed, false);
  assert.strictEqual(result.direction, "BEARISH");
  assert.strictEqual(result.sweepIndex, 21);
  assert.strictEqual(result.structureIndex, null);
  console.log("Test 3 passed");
}

// TEST 4: A buy-side liquidity sweep expects bearish structure confirmation.
{
  const result = evaluateSweepStructureConfluence(bearishSweep, null, 10, null);
  assert.strictEqual(result.status, "AWAITING_STRUCTURE_CONFIRMATION");
  assert.strictEqual(result.direction, "BEARISH");
  console.log("Test 4 passed");
}

// TEST 5: A sell-side liquidity sweep expects bullish structure confirmation.
{
  const result = evaluateSweepStructureConfluence(bullishSweep, null, 10, null);
  assert.strictEqual(result.status, "AWAITING_STRUCTURE_CONFIRMATION");
  assert.strictEqual(result.direction, "BULLISH");
  console.log("Test 5 passed");
}

// TEST 6: A prior event or generic directional break cannot confirm a sweep; require a later BOS/CHOCH.
{
  const priorEvent = evaluateSweepStructureConfluence(
    bearishSweep,
    structure("BEARISH_CHOCH", "BEARISH", "STRONG"),
    10,
    10
  );
  const genericBreak = evaluateSweepStructureConfluence(
    bearishSweep,
    structure("BEARISH_BREAK", "BEARISH", "STRONG"),
    10,
    13
  );
  assert.strictEqual(priorEvent.status, "AWAITING_STRUCTURE_CONFIRMATION");
  assert.strictEqual(priorEvent.confirmed, false);
  assert.strictEqual(genericBreak.status, "AWAITING_STRUCTURE_CONFIRMATION");
  assert.strictEqual(genericBreak.confirmed, false);
  console.log("Test 6 passed");
}

// TEST 7: A later aligned BOS/CHOCH with measured moderate or strong displacement confirms the sweep.
{
  const result = evaluateSweepStructureConfluence(
    bearishSweep,
    structure("BEARISH_CHOCH", "BEARISH", "STRONG"),
    10,
    13
  );
  assert.strictEqual(result.status, "CONFIRMED");
  assert.strictEqual(result.confirmed, true);
  assert.strictEqual(result.direction, "BEARISH");
  assert.strictEqual(result.displacementStrength, "STRONG");
  assert.strictEqual(result.structureIndex, 13);
  console.log("Test 7 passed");
}

// TEST 8: A later structure break in the opposite direction invalidates the expected reversal.
{
  const result = evaluateSweepStructureConfluence(
    bearishSweep,
    structure("BULLISH_BOS", "BULLISH", "STRONG"),
    10,
    13
  );
  assert.strictEqual(result.status, "INVALIDATED_BY_OPPOSITE_STRUCTURE");
  assert.strictEqual(result.confirmed, false);
  console.log("Test 8 passed");
}

// TEST 9: Weak or unavailable displacement must never confirm an otherwise aligned structure break.
{
  const weak = evaluateSweepStructureConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "WEAK"),
    10,
    13
  );
  const unavailable = evaluateSweepStructureConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "UNAVAILABLE", "UNAVAILABLE"),
    10,
    13
  );
  assert.strictEqual(weak.status, "WEAK_DISPLACEMENT");
  assert.strictEqual(weak.confirmed, false);
  assert.strictEqual(unavailable.status, "DISPLACEMENT_UNAVAILABLE");
  assert.strictEqual(unavailable.confirmed, false);
  console.log("Test 9 passed");
}

// TEST 10: The Signal Analyzer exposes confluence while keeping the final signal NO TRADE.
{
  const apiPath = path.resolve(__dirname, "../api/signal-analyzer.js");
  const originalLoad = Module._load;
  let providerCalls = 0;

  Module._load = function(request, parent, isMain) {
    if (request === "../lib/biquote-market-data" && parent && parent.filename === apiPath) {
      return {
        getBiquoteMarketData: async () => {
          providerCalls++;
          return {
            status: 200,
            body: {
              success: true,
              values: flatCandles(20),
              marketData: {
                isValid: true,
                freshness: "FRESH",
                isLiveCandle: false
              },
              dataQuality: { hasMissingCandles: false, allCandlesValid: true }
            }
          };
        },
        allowedSymbols: ["XAU/USD"],
        allowedIntervals: ["1min", "5min"]
      };
    }
    return originalLoad.call(this, request, parent, isMain);
  };

  delete require.cache[apiPath];
  const handler = require(apiPath);
  Module._load = originalLoad;

  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };

  handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min" } }, response)
    .then(() => {
      assert.strictEqual(response.statusCode, 200);
      assert.strictEqual(providerCalls, 1);
      assert.strictEqual(response.body.signal, "NO TRADE");
      assert.strictEqual(
        response.body.strategies.liquidityStructureConfluence.status,
        "NO_SWEEP"
      );
      console.log("Test 10 passed");
    })
    .catch(error => {
      console.error(error);
      process.exitCode = 1;
    });
}


function fvgAnalysis(gaps) {
  return {
    success: true,
    fairValueGaps: { all: gaps }
  };
}

function bullishFVG(index = 12, status = "UNFILLED") {
  return {
    type: "BULLISH_FVG",
    direction: "BULLISH",
    top: 12,
    bottom: 11,
    midpoint: 11.5,
    gapSize: 1,
    formedAtIndex: index,
    status
  };
}

function bearishFVG(index = 12, status = "UNFILLED") {
  return {
    type: "BEARISH_FVG",
    direction: "BEARISH",
    top: 15,
    bottom: 14,
    midpoint: 14.5,
    gapSize: 1,
    formedAtIndex: index,
    status
  };
}

// TEST 11: A valid structure confirmation alone is not enough when FVG analysis is unavailable.
{
  const result = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_CHOCH", "BEARISH", "STRONG"),
    null,
    10,
    13
  );
  assert.strictEqual(result.status, "FVG_UNAVAILABLE");
  assert.strictEqual(result.structureConfirmed, true);
  assert.strictEqual(result.fvgConfirmed, false);
  assert.strictEqual(result.confirmed, false);
  console.log("Test 11 passed");
}

// TEST 12: A real bullish FVG formed after a sell-side sweep and by the structure-break candle confirms bullish confluence.
{
  const candles = [
    { open: 10, high: 11, low: 9, close: 10 },
    { open: 10, high: 11, low: 9, close: 10 },
    { open: 10, high: 11, low: 9, close: 10 },
    { open: 11, high: 16, low: 11, close: 15 },
    { open: 14, high: 16, low: 12, close: 15 }
  ];
  const analysis = analyzeFVG(candles);
  const result = evaluateSweepStructureFVGConfluence(
    bullishSweep,
    structure("BULLISH_CHOCH", "BULLISH", "STRONG"),
    fvgAnalysis(analysis.fairValueGaps.all.map(gap => ({
      ...gap,
      formedAtIndex: 12,
      status: "UNFILLED"
    }))),
    10,
    13
  );
  assert.strictEqual(analysis.success, true);
  assert.ok(analysis.fairValueGaps.all.some(gap => gap.direction === "BULLISH"));
  assert.strictEqual(result.status, "CONFIRMED_WITH_FVG");
  assert.strictEqual(result.confirmed, true);
  assert.strictEqual(result.fvgConfirmed, true);
  assert.strictEqual(result.fvg.direction, "BULLISH");
  console.log("Test 12 passed");
}

// TEST 13: A bearish FVG can confirm a buy-side sweep followed by bearish structure.
{
  const result = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "MODERATE"),
    fvgAnalysis([bearishFVG(12)]),
    10,
    13
  );
  assert.strictEqual(result.status, "CONFIRMED_WITH_FVG");
  assert.strictEqual(result.confirmed, true);
  assert.strictEqual(result.fvg.direction, "BEARISH");
  console.log("Test 13 passed");
}

// TEST 14: An FVG in the opposite direction cannot confirm the reversal.
{
  const result = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_CHOCH", "BEARISH", "STRONG"),
    fvgAnalysis([bullishFVG(12)]),
    10,
    13
  );
  assert.strictEqual(result.status, "AWAITING_FVG_CONFIRMATION");
  assert.strictEqual(result.confirmed, false);
  assert.strictEqual(result.fvg, null);
  console.log("Test 14 passed");
}

// TEST 15: An FVG formed before the liquidity sweep cannot be used as confirmation.
{
  const result = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(9)]),
    10,
    13
  );
  assert.strictEqual(result.status, "AWAITING_FVG_CONFIRMATION");
  assert.strictEqual(result.confirmed, false);
  console.log("Test 15 passed");
}

// TEST 16: An FVG formed after the structure break is excluded from that break's confirmation.
{
  const result = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(14)]),
    10,
    13
  );
  assert.strictEqual(result.status, "AWAITING_FVG_CONFIRMATION");
  assert.strictEqual(result.confirmed, false);
  console.log("Test 16 passed");
}

// TEST 17: Fully filled FVGs are not valid active confirmation zones.
{
  const result = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_CHOCH", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(12, "FULLY_FILLED")]),
    10,
    13
  );
  assert.strictEqual(result.status, "AWAITING_FVG_CONFIRMATION");
  assert.strictEqual(result.confirmed, false);
  console.log("Test 17 passed");
}

// TEST 18: Partially filled and midpoint-reached aligned FVGs remain identifiable as active zones.
{
  const partial = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(12, "PARTIALLY_FILLED")]),
    10,
    13
  );
  const midpoint = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(12, "MIDPOINT_REACHED")]),
    10,
    13
  );
  assert.strictEqual(partial.confirmed, true);
  assert.strictEqual(partial.fvg.status, "PARTIALLY_FILLED");
  assert.strictEqual(midpoint.confirmed, true);
  assert.strictEqual(midpoint.fvg.status, "MIDPOINT_REACHED");
  console.log("Test 18 passed");
}

// TEST 19: When no aligned active FVG exists, the engine waits instead of upgrading the setup.
{
  const result = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([]),
    10,
    13
  );
  assert.strictEqual(result.status, "AWAITING_FVG_CONFIRMATION");
  assert.strictEqual(result.structureConfirmed, true);
  assert.strictEqual(result.fvgConfirmed, false);
  assert.strictEqual(result.confirmed, false);
  console.log("Test 19 passed");
}

// TEST 20: FVGs outside the expected shape are handled safely without false confirmation.
{
  const malformed = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    { success: true, fairValueGaps: { all: null } },
    10,
    13
  );
  const invalidGap = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([null, { direction: "BEARISH", formedAtIndex: 12, status: "UNFILLED" }]),
    10,
    13
  );
  assert.strictEqual(malformed.status, "FVG_UNAVAILABLE");
  assert.strictEqual(malformed.confirmed, false);
  assert.strictEqual(invalidGap.status, "AWAITING_FVG_CONFIRMATION");
  assert.strictEqual(invalidGap.confirmed, false);
  console.log("Test 20 passed");
}

  
// TEST 21: A same-direction unmitigated Order Block formed after the sweep and by structure confirmation completes confluence.
{
  const fvgResult = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_CHOCH", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(12)]),
    10,
    13
  );
  const orderBlock = {
    direction: "BEARISH",
    originIndex: 11,
    displacementIndex: 12,
    zone: { high: 15, low: 14, midpoint: 14.5 },
    status: "UNMITIGATED",
    touched: false,
    mitigated: false,
    invalidated: false
  };
  const result = evaluateSweepStructureOrderBlockConfluence(
    fvgResult,
    { success: true, orderBlocks: { all: [orderBlock] } },
    10,
    13
  );
  assert.strictEqual(result.status, "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK");
  assert.strictEqual(result.confirmed, true);
  assert.strictEqual(result.orderBlockConfirmed, true);
  assert.strictEqual(result.orderBlock, orderBlock);
  console.log("Test 21 passed");
}

// TEST 22: Order Blocks formed before the sweep or after the structure event cannot confirm the setup.
{
  const fvgResult = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(12)]),
    10,
    13
  );
  const beforeSweep = {
    direction: "BEARISH", originIndex: 8, displacementIndex: 9,
    zone: { high: 15, low: 14, midpoint: 14.5 }, status: "UNMITIGATED"
  };
  const afterStructure = {
    direction: "BEARISH", originIndex: 13, displacementIndex: 14,
    zone: { high: 15, low: 14, midpoint: 14.5 }, status: "UNMITIGATED"
  };
  const result = evaluateSweepStructureOrderBlockConfluence(
    fvgResult,
    { success: true, orderBlocks: { all: [beforeSweep, afterStructure] } },
    10,
    13
  );
  assert.strictEqual(result.status, "AWAITING_ORDER_BLOCK_CONFIRMATION");
  assert.strictEqual(result.confirmed, false);
  assert.strictEqual(result.orderBlock, null);
  console.log("Test 22 passed");
}

// TEST 23: An opposite-direction Order Block cannot confirm the reversal.
{
  const fvgResult = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(12)]),
    10,
    13
  );
  const opposite = {
    direction: "BULLISH", originIndex: 11, displacementIndex: 12,
    zone: { high: 15, low: 14, midpoint: 14.5 }, status: "UNMITIGATED"
  };
  const result = evaluateSweepStructureOrderBlockConfluence(
    fvgResult,
    { success: true, orderBlocks: { all: [opposite] } },
    10,
    13
  );
  assert.strictEqual(result.status, "AWAITING_ORDER_BLOCK_CONFIRMATION");
  assert.strictEqual(result.confirmed, false);
  console.log("Test 23 passed");
}

// TEST 24: Mitigated or invalidated Order Blocks are rejected as confirmation.
{
  const fvgResult = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_CHOCH", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(12)]),
    10,
    13
  );
  const mitigated = {
    direction: "BEARISH", originIndex: 11, displacementIndex: 12,
    zone: { high: 15, low: 14, midpoint: 14.5 }, status: "MITIGATED",
    mitigated: true, invalidated: false
  };
  const invalidated = {
    direction: "BEARISH", originIndex: 11, displacementIndex: 12,
    zone: { high: 15, low: 14, midpoint: 14.5 }, status: "INVALIDATED",
    mitigated: false, invalidated: true
  };
  const result = evaluateSweepStructureOrderBlockConfluence(
    fvgResult,
    { success: true, orderBlocks: { all: [mitigated, invalidated] } },
    10,
    13
  );
  assert.strictEqual(result.status, "AWAITING_ORDER_BLOCK_CONFIRMATION");
  assert.strictEqual(result.confirmed, false);
  console.log("Test 24 passed");
}

// TEST 25: A touched-but-not-mitigated Order Block remains eligible.
{
  const fvgResult = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(12)]),
    10,
    13
  );
  const touched = {
    direction: "BEARISH", originIndex: 11, displacementIndex: 12,
    zone: { high: 15, low: 14, midpoint: 14.5 }, status: "TOUCHED",
    touched: true, mitigated: false, invalidated: false
  };
  const result = evaluateSweepStructureOrderBlockConfluence(
    fvgResult,
    { success: true, orderBlocks: { all: [touched] } },
    10,
    13
  );
  assert.strictEqual(result.confirmed, true);
  assert.strictEqual(result.orderBlockConfirmed, true);
  assert.strictEqual(result.orderBlock.status, "TOUCHED");
  console.log("Test 25 passed");
}

// TEST 26: Unavailable or malformed Order Block analysis never upgrades an FVG setup.
{
  const fvgResult = evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(12)]),
    10,
    13
  );
  const unavailable = evaluateSweepStructureOrderBlockConfluence(
    fvgResult, null, 10, 13
  );
  const malformed = evaluateSweepStructureOrderBlockConfluence(
    fvgResult, { success: true, orderBlocks: { all: null } }, 10, 13
  );
  assert.strictEqual(unavailable.status, "ORDER_BLOCK_UNAVAILABLE");
  assert.strictEqual(unavailable.confirmed, false);
  assert.strictEqual(malformed.status, "ORDER_BLOCK_UNAVAILABLE");
  assert.strictEqual(malformed.confirmed, false);
  console.log("Test 26 passed");
}


function readyBearishFvgResult() {
  return evaluateSweepStructureFVGConfluence(
    bearishSweep,
    structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(12)]),
    10,
    13
  );
}

function eligibleBearishBlock(overrides = {}) {
  return {
    direction: "BEARISH",
    originIndex: 11,
    displacementIndex: 12,
    zone: { high: 15, low: 14, midpoint: 14.5 },
    status: "UNMITIGATED",
    displacement: { strengthRating: "MODERATE" },
    relevance: { ageCandles: 1, distanceFromPriceATR: 0.5 },
    ...overrides
  };
}

// TEST 27: A stronger qualifying block outranks a newer but weak block.
{
  const strongOlder = eligibleBearishBlock({
    originIndex: 10, displacementIndex: 11,
    displacement: { strengthRating: "STRONG" },
    relevance: { ageCandles: 2, distanceFromPriceATR: 0.8 }
  });
  const weakNewer = eligibleBearishBlock({
    originIndex: 11, displacementIndex: 13,
    displacement: { strengthRating: "WEAK" },
    relevance: { ageCandles: 0, distanceFromPriceATR: 0.1 }
  });
  const result = evaluateSweepStructureOrderBlockConfluence(
    readyBearishFvgResult(),
    { success: true, orderBlocks: { all: [weakNewer, strongOlder] }, statistics: { atr: 1 } },
    10, 13
  );
  assert.strictEqual(result.confirmed, true);
  assert.strictEqual(result.orderBlock, strongOlder);
  console.log("Test 27 passed");
}

// TEST 28: When displacement quality ties, the closer block outranks a more distant block.
{
  const distant = eligibleBearishBlock({
    displacementIndex: 11,
    relevance: { ageCandles: 2, distanceFromPriceATR: 1.4 }
  });
  const nearby = eligibleBearishBlock({
    displacementIndex: 12,
    relevance: { ageCandles: 1, distanceFromPriceATR: 0.2 }
  });
  const result = evaluateSweepStructureOrderBlockConfluence(
    readyBearishFvgResult(),
    { success: true, orderBlocks: { all: [distant, nearby] }, statistics: { atr: 1 } },
    10, 13
  );
  assert.strictEqual(result.confirmed, true);
  assert.strictEqual(result.orderBlock, nearby);
  console.log("Test 28 passed");
}

// TEST 29: An active opposing block overlapping the selected zone prevents confirmation.
{
  const selected = eligibleBearishBlock();
  const opposing = {
    direction: "BULLISH", originIndex: 11, displacementIndex: 12,
    zone: { high: 14.8, low: 14.2, midpoint: 14.5 },
    status: "UNMITIGATED"
  };
  const result = evaluateSweepStructureOrderBlockConfluence(
    readyBearishFvgResult(),
    { success: true, orderBlocks: { all: [selected, opposing] }, statistics: { atr: 1 } },
    10, 13
  );
  assert.strictEqual(result.status, "CONFLICTING_ORDER_BLOCKS");
  assert.strictEqual(result.confirmed, false);
  assert.deepStrictEqual(result.conflictingOrderBlocks, [opposing]);
  console.log("Test 29 passed");
}

// TEST 30: A qualifying block more than two ATR from the confirmation price cannot confirm.
{
  const distant = eligibleBearishBlock({
    relevance: { ageCandles: 1, distanceFromPriceATR: 2.1 }
  });
  const result = evaluateSweepStructureOrderBlockConfluence(
    readyBearishFvgResult(),
    { success: true, orderBlocks: { all: [distant] }, statistics: { atr: 1 } },
    10, 13
  );
  assert.strictEqual(result.status, "ORDER_BLOCK_TOO_DISTANT");
  assert.strictEqual(result.confirmed, false);
  assert.strictEqual(result.orderBlock, distant);
  console.log("Test 30 passed");
}

// TEST 31: Mitigated or invalidated opposing blocks do not create a false conflict.
{
  const selected = eligibleBearishBlock();
  const staleOpposing = {
    direction: "BULLISH", originIndex: 11, displacementIndex: 12,
    zone: { high: 15, low: 14, midpoint: 14.5 },
    status: "INVALIDATED", invalidated: true
  };
  const result = evaluateSweepStructureOrderBlockConfluence(
    readyBearishFvgResult(),
    { success: true, orderBlocks: { all: [selected, staleOpposing] }, statistics: { atr: 1 } },
    10, 13
  );
  assert.strictEqual(result.status, "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK");
  assert.strictEqual(result.confirmed, true);
  assert.deepStrictEqual(result.conflictingOrderBlocks, []);
  console.log("Test 31 passed");
}

function readyBearishFvgResultForBreaker() {
  return evaluateSweepStructureFVGConfluence(
    bearishSweep, structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(12)]), 10, 13
  );
}
function eligibleBearishBreaker(overrides = {}) {
  return {
    direction: "BEARISH", status: "REJECTION_CONFIRMED",
    originIndex: 11, displacementIndex: 12,
    zone: { high: 15, low: 14, midpoint: 14.5 },
    invalidation: { index: 14 }, retest: { index: 15 },
    rejection: { index: 15, close: 14.2 }, ...overrides
  };
}

// TEST 32: Same-direction breaker rejection after structure is attached as later confirmation.
{
  const breaker = eligibleBearishBreaker();
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResult(), { success: true, breakerBlocks: { all: [breaker] } }, 10, 13
  );
  assert.strictEqual(result.confirmed, true);
  assert.strictEqual(result.breakerConfirmed, true);
  assert.strictEqual(result.breakerStatus, "CONFIRMED_BREAKER_BLOCK");
  assert.strictEqual(result.breakerBlock, breaker);
  console.log("Test 32 passed");
}

// TEST 33: A retested breaker without confirmed rejection is not accepted.
{
  const breaker = eligibleBearishBreaker({ status: "RETESTED", rejection: null });
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResult(), { success: true, breakerBlocks: { all: [breaker] } }, 10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.strictEqual(result.breakerStatus, "AWAITING_BREAKER_CONFIRMATION");
  console.log("Test 33 passed");
}

// TEST 34: Rejection before structure confirmation cannot be used as later confirmation.
{
  const breaker = eligibleBearishBreaker({ retest: { index: 12 }, rejection: { index: 12, close: 14.2 } });
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResult(), { success: true, breakerBlocks: { all: [breaker] } }, 10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  console.log("Test 34 passed");
}

// TEST 35: Opposite-direction breakers and source blocks invalidated before the sweep are rejected.
{
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResult(),
    { success: true, breakerBlocks: { all: [
      eligibleBearishBreaker({ direction: "BULLISH" }),
      eligibleBearishBreaker({
        originIndex: 8, displacementIndex: 9,
        invalidation: { index: 10 }, retest: { index: 15 },
        rejection: { index: 15, close: 14.2 }
      })
    ] } }, 10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  console.log("Test 35 passed");
}

// TEST 36: Breaker metadata never upgrades an unconfirmed base confluence result.
{
  const result = evaluateSweepStructureBreakerBlockConfluence(
    { status: "AWAITING_ORDER_BLOCK_CONFIRMATION", confirmed: false, direction: "BEARISH" },
    { success: true, breakerBlocks: { all: [eligibleBearishBreaker()] } }, 10, 13
  );
  assert.strictEqual(result.confirmed, false);
  assert.strictEqual(result.breakerConfirmed, false);
  console.log("Test 36 passed");
}


// Real Breaker Block engine fixture: bullish source OB invalidates, then price retests and rejects it.
function realBearishBreakerFixture() {
  const candles = Array.from({ length: 25 }, () => ({
    open: 100, high: 101, low: 99, close: 100
  }));
  candles[16] = { open: 100, high: 102, low: 99, close: 100 };
  candles[19] = { open: 100.5, high: 101, low: 99.5, close: 100 };
  candles[20] = { open: 100, high: 103.2, low: 99.8, close: 103 };
  candles[21] = { open: 100, high: 100.5, low: 98.5, close: 99 };
  candles[22] = { open: 100.8, high: 101, low: 99.6, close: 99.8 };
  candles[23] = { open: 99.8, high: 100.2, low: 99.5, close: 99.9 };
  candles[24] = { open: 99.8, high: 100.2, low: 99.5, close: 99.9 };
  return candles;
}

// TEST 37: The real Breaker Block engine output is accepted by the confluence evaluator.
{
  const candles = realBearishBreakerFixture();
  const breakerAnalysis = analyzeBreakerBlocks(candles);
  assert.strictEqual(breakerAnalysis.success, true);
  assert.strictEqual(breakerAnalysis.breakerBlocks.all.length, 1);
  const base = evaluateSweepStructureFVGConfluence(
    bearishSweep, structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(19)]), 18, 20
  );
  const result = evaluateSweepStructureBreakerBlockConfluence(
    base, breakerAnalysis, 18, 20
  );
  assert.strictEqual(result.breakerConfirmed, true);
  assert.strictEqual(result.breakerBlock, breakerAnalysis.breakerBlocks.all[0]);
  assert.strictEqual(result.breakerBlock.invalidation.index, 21);
  assert.strictEqual(result.breakerBlock.retest.index, 22);
  assert.strictEqual(result.breakerBlock.rejection.index, 22);
  console.log("Test 37 passed");
}

// TEST 38: Appending later candles cannot change the historical breaker lifecycle indices.
{
  const baseline = realBearishBreakerFixture();
  const extended = baseline.concat([
    { open: 99.8, high: 100.2, low: 99.5, close: 99.9 },
    { open: 99.7, high: 100.1, low: 99.4, close: 99.8 }
  ]);
  const before = analyzeBreakerBlocks(baseline).breakerBlocks.all[0];
  const after = analyzeBreakerBlocks(extended).breakerBlocks.all[0];
  assert.strictEqual(after.invalidation.index, before.invalidation.index);
  assert.strictEqual(after.retest.index, before.retest.index);
  assert.strictEqual(after.rejection.index, before.rejection.index);
  console.log("Test 38 passed");
}

// TEST 39: When several valid breakers qualify, the earliest rejection is selected deterministically.
{
  const later = eligibleBearishBreaker({
    originIndex: 10, displacementIndex: 11,
    invalidation: { index: 15 }, retest: { index: 17 },
    rejection: { index: 18, close: 14.1 }
  });
  const earlier = eligibleBearishBreaker({
    originIndex: 11, displacementIndex: 12,
    invalidation: { index: 14 }, retest: { index: 15 },
    rejection: { index: 16, close: 14.2 }
  });
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [later, earlier] } }, 10, 13
  );
  assert.strictEqual(result.breakerConfirmed, true);
  assert.strictEqual(result.breakerBlock, earlier);
  console.log("Test 39 passed");
}

// TEST 40: A malformed breaker zone cannot be used as confirmation.
{
  const malformed = eligibleBearishBreaker({
    zone: { high: 14, low: 15, midpoint: 14.5 }
  });
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [malformed] } }, 10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.strictEqual(result.breakerStatus, "AWAITING_BREAKER_CONFIRMATION");
  console.log("Test 40 passed");
}

// TEST 41: Missing or malformed breaker analysis fails closed without changing base confirmation.
{
  const base = readyBearishFvgResultForBreaker();
  const missing = evaluateSweepStructureBreakerBlockConfluence(base, null, 10, 13);
  const malformed = evaluateSweepStructureBreakerBlockConfluence(
    base, { success: true, breakerBlocks: { all: null } }, 10, 13
  );
  assert.strictEqual(missing.breakerStatus, "BREAKER_UNAVAILABLE");
  assert.strictEqual(malformed.breakerStatus, "BREAKER_UNAVAILABLE");
  assert.strictEqual(missing.confirmed, true);
  assert.strictEqual(malformed.confirmed, true);
  assert.strictEqual(missing.breakerConfirmed, false);
  assert.strictEqual(malformed.breakerConfirmed, false);
  console.log("Test 41 passed");
}


// TEST 42: Overlapping same-direction Order Blocks form one cluster, not multiple independent confirmations.
{
  const strongest = eligibleBearishBlock({
    originIndex: 11, displacementIndex: 12,
    zone: { high: 15, low: 14, midpoint: 14.5 },
    displacement: { strengthRating: "STRONG" }
  });
  const overlapping = eligibleBearishBlock({
    originIndex: 12, displacementIndex: 13,
    zone: { high: 14.8, low: 13.8, midpoint: 14.3 },
    displacement: { strengthRating: "MODERATE" }
  });
  const result = evaluateSweepStructureOrderBlockConfluence(
    readyBearishFvgResult(),
    { success: true, orderBlocks: { all: [strongest, overlapping] }, statistics: { atr: 1 } },
    10, 13
  );
  assert.strictEqual(result.confirmed, true);
  assert.strictEqual(result.orderBlock, strongest);
  assert.strictEqual(result.orderBlockClusterSize, 2);
  assert.deepStrictEqual(result.overlappingOrderBlocks, [overlapping]);
  console.log("Test 42 passed");
}

// TEST 43: A separate non-overlapping same-direction zone is not included in the selected zone's cluster.
{
  const selected = eligibleBearishBlock();
  const separate = eligibleBearishBlock({
    originIndex: 12, displacementIndex: 13,
    zone: { high: 12, low: 11, midpoint: 11.5 },
    displacement: { strengthRating: "MODERATE" },
    relevance: { ageCandles: 0, distanceFromPriceATR: 0.8 }
  });
  const result = evaluateSweepStructureOrderBlockConfluence(
    readyBearishFvgResult(),
    { success: true, orderBlocks: { all: [selected, separate] }, statistics: { atr: 1 } },
    10, 13
  );
  assert.strictEqual(result.confirmed, true);
  assert.strictEqual(result.orderBlock, selected);
  assert.strictEqual(result.orderBlockClusterSize, 1);
  assert.deepStrictEqual(result.overlappingOrderBlocks, []);
  console.log("Test 43 passed");
}

// TEST 44: Equal-strength overlapping zones use the existing ranking tie-breakers and remain one cluster.
{
  const older = eligibleBearishBlock({
    originIndex: 10, displacementIndex: 11,
    zone: { high: 15, low: 14, midpoint: 14.5 },
    relevance: { ageCandles: 2, distanceFromPriceATR: 0.8 }
  });
  const newer = eligibleBearishBlock({
    originIndex: 11, displacementIndex: 12,
    zone: { high: 14.9, low: 13.9, midpoint: 14.4 },
    relevance: { ageCandles: 1, distanceFromPriceATR: 0.2 }
  });
  const result = evaluateSweepStructureOrderBlockConfluence(
    readyBearishFvgResult(),
    { success: true, orderBlocks: { all: [older, newer] }, statistics: { atr: 1 } },
    10, 13
  );
  assert.strictEqual(result.orderBlock, newer);
  assert.strictEqual(result.orderBlockClusterSize, 2);
  assert.deepStrictEqual(result.overlappingOrderBlocks, [older]);
  console.log("Test 44 passed");
}

// TEST 45: Opposing-block conflict still prevents confirmation and preserves same-direction cluster context.
{
  const selected = eligibleBearishBlock({
    displacement: { strengthRating: "STRONG" }
  });
  const sameDirectionOverlap = eligibleBearishBlock({
    originIndex: 12, displacementIndex: 13,
    zone: { high: 14.8, low: 13.8, midpoint: 14.3 },
    displacement: { strengthRating: "MODERATE" }
  });
  const opposing = {
    direction: "BULLISH", originIndex: 11, displacementIndex: 12,
    zone: { high: 14.7, low: 14.1, midpoint: 14.4 }, status: "UNMITIGATED"
  };
  const result = evaluateSweepStructureOrderBlockConfluence(
    readyBearishFvgResult(),
    { success: true, orderBlocks: { all: [selected, sameDirectionOverlap, opposing] }, statistics: { atr: 1 } },
    10, 13
  );
  assert.strictEqual(result.status, "CONFLICTING_ORDER_BLOCKS");
  assert.strictEqual(result.confirmed, false);
  assert.strictEqual(result.orderBlockClusterSize, 2);
  assert.deepStrictEqual(result.overlappingOrderBlocks, [sameDirectionOverlap]);
  assert.deepStrictEqual(result.conflictingOrderBlocks, [opposing]);
  console.log("Test 45 passed");
}

// TEST 46: A malformed same-direction zone cannot inflate the overlapping cluster size.
{
  const selected = eligibleBearishBlock();
  const malformed = eligibleBearishBlock({
    originIndex: 12, displacementIndex: 13,
    zone: { high: 13, low: 14, midpoint: 13.5 }
  });
  const result = evaluateSweepStructureOrderBlockConfluence(
    readyBearishFvgResult(),
    { success: true, orderBlocks: { all: [selected, malformed] }, statistics: { atr: 1 } },
    10, 13
  );
  assert.strictEqual(result.confirmed, true);
  assert.strictEqual(result.orderBlockClusterSize, 1);
  assert.deepStrictEqual(result.overlappingOrderBlocks, []);
  console.log("Test 46 passed");
}


// Historical fixture: breaker retests first, then rejects at candle 25.
function realBreakerAsOfFixture() {
  const candles = realBearishBreakerFixture();
  candles[22] = { open: 100.8, high: 101, low: 99.6, close: 100.5 };
  candles[23] = { open: 100.4, high: 100.8, low: 100.2, close: 100.5 };
  candles[24] = { open: 100.4, high: 100.8, low: 100.2, close: 100.5 };
  candles.push(
    { open: 100.8, high: 101, low: 99.6, close: 99.8 },
    { open: 99.8, high: 100.2, low: 99.5, close: 99.9 }
  );
  return candles;
}
function realBreakerBase() {
  return evaluateSweepStructureFVGConfluence(
    bearishSweep, structure("BEARISH_BOS", "BEARISH", "STRONG"),
    fvgAnalysis([bearishFVG(19)]), 18, 20
  );
}

// TEST 47: At candle 24, a retested breaker without rejection is not confirmed.
{
  const candles = realBreakerAsOfFixture();
  const result = evaluateSweepStructureBreakerBlockConfluenceAsOf(
    realBreakerBase(), candles, 18, 20, 24
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.strictEqual(result.breakerStatus, "AWAITING_BREAKER_CONFIRMATION");
  assert.strictEqual(result.breakerAsOfIndex, 24);
  assert.strictEqual(result.breakerConfirmationIndex, null);
  console.log("Test 47 passed");
}

// TEST 48: The breaker becomes confirmed only when its later rejection candle is included.
{
  const candles = realBreakerAsOfFixture();
  const result = evaluateSweepStructureBreakerBlockConfluenceAsOf(
    realBreakerBase(), candles, 18, 20, 25
  );
  assert.strictEqual(result.breakerConfirmed, true);
  assert.strictEqual(result.breakerConfirmationIndex, 25);
  assert.strictEqual(result.breakerAsOfIndex, 25);
  assert.strictEqual(result.breakerBlock.rejection.index, 25);
  console.log("Test 48 passed");
}

// TEST 49: Future candles in the supplied array cannot leak into an earlier as-of decision.
{
  const candles = realBreakerAsOfFixture();
  candles.push(
    { open: 150, high: 180, low: 120, close: 170 },
    { open: 170, high: 190, low: 160, close: 185 }
  );
  const beforeRejection = evaluateSweepStructureBreakerBlockConfluenceAsOf(
    realBreakerBase(), candles, 18, 20, 24
  );
  const atRejection = evaluateSweepStructureBreakerBlockConfluenceAsOf(
    realBreakerBase(), candles, 18, 20, 25
  );
  assert.strictEqual(beforeRejection.breakerConfirmed, false);
  assert.strictEqual(beforeRejection.breakerConfirmationIndex, null);
  assert.strictEqual(atRejection.breakerConfirmed, true);
  assert.strictEqual(atRejection.breakerConfirmationIndex, 25);
  console.log("Test 49 passed");
}

// TEST 50: Appending extreme later candles does not rewrite the recorded historical confirmation index.
{
  const candles = realBreakerAsOfFixture();
  const baseline = evaluateSweepStructureBreakerBlockConfluenceAsOf(
    realBreakerBase(), candles, 18, 20, 25
  );
  const extended = candles.concat([
    { open: 40, high: 45, low: 35, close: 42 },
    { open: 42, high: 50, low: 38, close: 48 }
  ]);
  const after = evaluateSweepStructureBreakerBlockConfluenceAsOf(
    realBreakerBase(), extended, 18, 20, 25
  );
  assert.strictEqual(after.breakerConfirmed, true);
  assert.strictEqual(after.breakerConfirmationIndex, baseline.breakerConfirmationIndex);
  assert.strictEqual(after.breakerBlock.invalidation.index, baseline.breakerBlock.invalidation.index);
  assert.strictEqual(after.breakerBlock.retest.index, baseline.breakerBlock.retest.index);
  assert.strictEqual(after.breakerBlock.rejection.index, baseline.breakerBlock.rejection.index);
  console.log("Test 50 passed");
}

// TEST 51: An as-of index beyond available history fails closed.
{
  const candles = realBreakerAsOfFixture();
  const result = evaluateSweepStructureBreakerBlockConfluenceAsOf(
    realBreakerBase(), candles, 18, 20, candles.length
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.strictEqual(result.breakerStatus, "BREAKER_UNAVAILABLE");
  console.log("Test 51 passed");
}


// Regression helper: simulate the sequence of market-structure events after one sweep.
function analyzeWithStubbedStructureEvents(events) {
  const analyzerPath = path.resolve(__dirname, "../lib/sweep-structure-confluence.js");
  const candles = flatCandles(16 + events.length);
  const dependencyStubs = {
    "../lib/liquidity": {
      analyzeLiquidity: input => {
        return {
        success: true,
        liquidity: { sweeps: input.length === 16 ? [bearishSweep] : [] }
      };
      }
    },
    "../lib/market-structure": {
      analyzeMarketStructure: input => {
        const entry = events[input.length - 17] || "NONE";
        const event = typeof entry === "string" ? entry : entry.event;
        const direction = event.startsWith("BULLISH")
          ? "BULLISH"
          : event.startsWith("BEARISH")
            ? "BEARISH"
            : null;
        return {
          success: true,
          marketStructure: {
            structureEvent: event,
            brokenLevel: event === "NONE" ? null : 20,
            displacement: {
              status: event === "NONE" ? "NOT_APPLICABLE" : "MEASURED",
              direction,
              strength: typeof entry === "object" ? entry.strength : "STRONG"
            }
          }
        };
      }
    },
    "../lib/fvg": {
      analyzeFVG: () => {
        return {
        success: true,
        fairValueGaps: { all: [], unfilled: [], partiallyFilled: [] },
        statistics: { totalFVGs: 0 }
      };
      }
    },
    "../lib/order-blocks": {
      analyzeOrderBlocks: () => {
        return {
        success: true,
        orderBlocks: { all: [] },
        statistics: { atr: 1 }
      };
      }
    },
    "../lib/breaker-blocks": {
      analyzeBreakerBlocks: () => ({
        success: true,
        breakerBlocks: { all: [] }
      })
    }
  };
  const originalModules = new Map();

  for (const [request, exports] of Object.entries(dependencyStubs)) {
    const dependencyPath = require.resolve(path.resolve(__dirname, request));
    originalModules.set(dependencyPath, require.cache[dependencyPath]);
    require.cache[dependencyPath] = {
      id: dependencyPath,
      filename: dependencyPath,
      loaded: true,
      exports
    };
  }

  delete require.cache[analyzerPath];
  try {
    const { analyzeSweepStructureConfluence: analyze } = require(analyzerPath);
    return analyze(candles);
  } finally {
    delete require.cache[analyzerPath];
    for (const [dependencyPath, originalModule] of originalModules) {
      if (originalModule) require.cache[dependencyPath] = originalModule;
      else delete require.cache[dependencyPath];
    }
  }
}

// TEST 52: A neutral directional break is skipped so a later aligned BOS can confirm structure.
{
  const result = analyzeWithStubbedStructureEvents([
    "BEARISH_BREAK",
    "BEARISH_BOS"
  ]);
  assert.strictEqual(result.structureIndex, 17);
  assert.strictEqual(result.structure.event, "BEARISH_BOS");
  assert.strictEqual(result.status, "AWAITING_FVG_CONFIRMATION");
  assert.strictEqual(result.confirmed, false);
  console.log("Test 52 passed");
}

// TEST 53: Multiple neutral breaks are skipped until the first qualified aligned CHOCH.
{
  const result = analyzeWithStubbedStructureEvents([
    "BEARISH_BREAK",
    "BEARISH_BREAK",
    "BEARISH_CHOCH"
  ]);
  assert.strictEqual(result.structureIndex, 18);
  assert.strictEqual(result.structure.event, "BEARISH_CHOCH");
  assert.strictEqual(result.status, "AWAITING_FVG_CONFIRMATION");
  assert.strictEqual(result.confirmed, false);
  console.log("Test 53 passed");
}

// TEST 54: An opposite qualified BOS after a neutral break still invalidates the sweep reversal.
{
  const result = analyzeWithStubbedStructureEvents([
    "BEARISH_BREAK",
    "BULLISH_BOS"
  ]);
  assert.strictEqual(result.structureIndex, 17);
  assert.strictEqual(result.structure.event, "BULLISH_BOS");
  assert.strictEqual(result.status, "INVALIDATED_BY_OPPOSITE_STRUCTURE");
  assert.strictEqual(result.confirmed, false);
  console.log("Test 54 passed");
}

// TEST 55: Neutral breaks alone never confirm a sweep and leave the setup waiting.
{
  const result = analyzeWithStubbedStructureEvents([
    "BEARISH_BREAK",
    "NONE"
  ]);
  assert.strictEqual(result.status, "AWAITING_STRUCTURE_CONFIRMATION");
  assert.strictEqual(result.structureIndex, null);
  assert.strictEqual(result.confirmed, false);
  assert.match(result.reason, /waiting for a later completed candle/i);
  console.log("Test 55 passed");
}

// TEST 56: A later aligned BOS with weak displacement remains unconfirmed after a neutral break.
{
  const result = analyzeWithStubbedStructureEvents([
    "BEARISH_BREAK",
    { event: "BEARISH_BOS", strength: "WEAK" }
  ]);
  assert.strictEqual(result.structureIndex, 17);
  assert.strictEqual(result.structure.event, "BEARISH_BOS");
  assert.strictEqual(result.status, "WEAK_DISPLACEMENT");
  assert.strictEqual(result.confirmed, false);
  console.log("Test 56 passed");
}


// TEST 57: No same-direction invalidated source block is reported distinctly.
{
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [eligibleBearishBreaker({ direction: "BULLISH" })] } },
    10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.strictEqual(result.breakerStatus, "AWAITING_BREAKER_CONFIRMATION");
  assert.match(result.breakerReason, /No same-direction Breaker Block/);
  console.log("Test 57 passed");
}

// TEST 58: Same-direction Breakers with source invalidation at/before the sweep are diagnosed.
{
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [
      eligibleBearishBreaker({
        originIndex: 8, displacementIndex: 9,
        invalidation: { index: 10 }, retest: { index: 15 },
        rejection: { index: 15, close: 14.2 }
      }),
      eligibleBearishBreaker({
        originIndex: 13, displacementIndex: 14,
        invalidation: { index: 14 }, retest: { index: 15 },
        rejection: { index: 16, close: 14.2 }
      })
    ] } },
    10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.match(result.breakerReason, /none have a valid source Order Block invalidation after the sweep/);
  console.log("Test 58 passed");
}

// TEST 59: A qualifying source block awaiting a post-invalidation retest is identified.
{
  const breaker = eligibleBearishBreaker({
    status: "WAITING_FOR_RETEST", retest: null, rejection: null
  });
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [breaker] } },
    10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.match(result.breakerReason, /awaiting a zone retest after invalidation/);
  console.log("Test 59 passed");
}

// TEST 60: A retested qualifying source block without rejection is identified.
{
  const breaker = eligibleBearishBreaker({
    status: "RETESTED", rejection: null
  });
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [breaker] } },
    10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.match(result.breakerReason, /has been retested but has not confirmed rejection/);
  console.log("Test 60 passed");
}

// TEST 61: A rejection at or before structure confirmation is identified as too early.
{
  const breaker = eligibleBearishBreaker({
    originIndex: 10,
    displacementIndex: 11,
    invalidation: { index: 12 },
    retest: { index: 13 },
    rejection: { index: 13, close: 14.2 }
  });
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [breaker] } },
    10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.match(result.breakerReason, /occurred before or at structure confirmation/);
  console.log("Test 61 passed");
}


// TEST 62: Breaker chronology is based on post-sweep invalidation and post-structure rejection, not source displacement timing.
{
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [
      eligibleBearishBreaker({
        originIndex: 7, displacementIndex: 9,
        invalidation: { index: 12 }, retest: { index: 14 },
        rejection: { index: 15, close: 14.2 }
      }),
      eligibleBearishBreaker({
        originIndex: 14, displacementIndex: 15,
        invalidation: { index: 16 }, retest: { index: 17 },
        rejection: null
      }),
      eligibleBearishBreaker({
        originIndex: 11, displacementIndex: 12,
        invalidation: { index: 13 }, retest: { index: 14 },
        rejection: { index: 13, close: 14.2 }
      })
    ] } },
    10, 13
  );
  assert.deepStrictEqual(result.breakerChronologyDiagnostics.chronologyCounts, {
    CHRONOLOGY_QUALIFIED: 1,
    AWAITING_POST_STRUCTURE_REJECTION: 1,
    REJECTION_AT_OR_BEFORE_STRUCTURE: 1
  });
  assert.strictEqual(result.breakerConfirmed, true);
  assert.strictEqual(result.breakerBlock.displacementIndex, 9);
  console.log("Test 62 passed");
}

// TEST 63: Chronology diagnostics preserve each candidate's source indices and invalidation index.
{
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [
      eligibleBearishBreaker({
        originIndex: 8,
        displacementIndex: 12,
        invalidation: { index: 16 },
        retest: { index: 17, datetime: "2026-12-01 17:00:00" },
        rejection: { index: 18, datetime: "2026-12-01 18:00:00", close: 14.2 },
        originalOrderBlockDirection: "BULLISH"
      })
    ] } },
    10, 13
  );
  assert.deepStrictEqual(result.breakerChronologyDiagnostics.candidates[0], {
    direction: "BEARISH",
    originalOrderBlockDirection: "BULLISH",
    originIndex: 8,
    displacementIndex: 12,
    invalidationIndex: 16,
    retestIndex: 17,
    retestDatetime: "2026-12-01 17:00:00",
    rejectionIndex: 18,
    rejectionDatetime: "2026-12-01 18:00:00",
    rejectionClose: 14.2,
    status: "REJECTION_CONFIRMED",
    chronologyStatus: "CHRONOLOGY_QUALIFIED"
  });
  console.log("Test 63 passed");
}

// TEST 64: Invalid source indices are counted separately and cannot qualify a Breaker.
{
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [
      eligibleBearishBreaker({ originIndex: 12, displacementIndex: 12 }),
      eligibleBearishBreaker({ originIndex: null, displacementIndex: 12 })
    ] } },
    10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.deepStrictEqual(result.breakerChronologyDiagnostics.chronologyCounts, {
    INVALID_SOURCE_INDICES: 2
  });
  console.log("Test 64 passed");
}

// TEST 65: Chronology diagnostics preserve the exact Breaker retest and rejection lifecycle indices.
{
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [
      eligibleBearishBreaker({
        retest: { index: 15, datetime: "2026-12-01 15:00:00" },
        rejection: { index: 16, datetime: "2026-12-01 16:00:00", close: 14.2 }
      })
    ] } },
    10, 13
  );
  const candidate = result.breakerChronologyDiagnostics.candidates[0];
  assert.strictEqual(candidate.retestIndex, 15);
  assert.strictEqual(candidate.retestDatetime, "2026-12-01 15:00:00");
  assert.strictEqual(candidate.rejectionIndex, 16);
  assert.strictEqual(candidate.rejectionDatetime, "2026-12-01 16:00:00");
  assert.strictEqual(candidate.rejectionClose, 14.2);
  console.log("Test 65 passed");
}


// TEST 66: Real Order Block-to-Breaker lifecycle confirms only when source displacement is between sweep and structure.
{
  const candles = Array.from({ length: 35 }, () => ({
    open: 100, high: 101, low: 99, close: 100
  }));
  candles[22] = { open: 100, high: 102, low: 99, close: 100 };
  candles[25] = { open: 100.5, high: 101, low: 99.5, close: 100 };
  candles[26] = { open: 100, high: 103.2, low: 99.8, close: 103 };
  candles[27] = { open: 100, high: 100.5, low: 98.5, close: 99 };
  candles[28] = { open: 100.8, high: 101, low: 99.6, close: 99.8 };
  for (let i = 29; i < candles.length; i++) {
    candles[i] = { open: 98.8, high: 99.2, low: 98, close: 98.7 };
  }

  const beforeRejection = evaluateSweepStructureBreakerBlockConfluenceAsOf(
    readyBearishFvgResultForBreaker(), candles, 24, 26, 26
  );
  const afterRejection = evaluateSweepStructureBreakerBlockConfluenceAsOf(
    readyBearishFvgResultForBreaker(), candles, 24, 26, 28
  );

  assert.strictEqual(beforeRejection.breakerConfirmed, false);
  assert.strictEqual(beforeRejection.breakerStatus, "AWAITING_BREAKER_CONFIRMATION");
  assert.strictEqual(afterRejection.breakerConfirmed, true);
  assert.strictEqual(afterRejection.breakerStatus, "CONFIRMED_BREAKER_BLOCK");
  assert.strictEqual(afterRejection.breakerBlock.originalOrderBlockDirection, "BULLISH");
  assert.strictEqual(afterRejection.breakerBlock.direction, "BEARISH");
  assert.strictEqual(afterRejection.breakerBlock.displacementIndex, 26);
  assert.strictEqual(afterRejection.breakerBlock.invalidation.index, 27);
  assert.strictEqual(afterRejection.breakerBlock.retest.index, 28);
  assert.strictEqual(afterRejection.breakerBlock.rejection.index, 28);
  assert.strictEqual(afterRejection.breakerConfirmationIndex, 28);
  assert.deepStrictEqual(
    afterRejection.breakerChronologyDiagnostics.chronologyCounts,
    { CHRONOLOGY_QUALIFIED: 1 }
  );
  console.log("Test 66 passed");
}


// TEST 67: A source Order Block formed before the sweep can qualify when invalidation follows the sweep and rejection follows structure.
{
  const breaker = eligibleBearishBreaker({
    originIndex: 5,
    displacementIndex: 7,
    invalidation: { index: 12 },
    retest: { index: 14 },
    rejection: { index: 15, close: 14.2 }
  });
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [breaker] } },
    10, 13
  );
  assert.strictEqual(result.breakerConfirmed, true);
  assert.strictEqual(result.breakerBlock, breaker);
  assert.strictEqual(result.breakerChronologyDiagnostics.candidates[0].chronologyStatus, "CHRONOLOGY_QUALIFIED");
  console.log("Test 67 passed");
}

// TEST 68: A source Order Block invalidated at or before the sweep cannot qualify, even if its retest and rejection are later.
{
  const breaker = eligibleBearishBreaker({
    originIndex: 5,
    displacementIndex: 7,
    invalidation: { index: 10 },
    retest: { index: 14 },
    rejection: { index: 15, close: 14.2 }
  });
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [breaker] } },
    10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.strictEqual(result.breakerChronologyDiagnostics.candidates[0].chronologyStatus, "INVALIDATION_AT_OR_BEFORE_SWEEP");
  console.log("Test 68 passed");
}

// TEST 69: A post-sweep invalidation and retest cannot qualify when rejection occurred at or before structure confirmation.
{
  const breaker = eligibleBearishBreaker({
    originIndex: 5,
    displacementIndex: 7,
    invalidation: { index: 12 },
    retest: { index: 13 },
    rejection: { index: 13, close: 14.2 }
  });
  const result = evaluateSweepStructureBreakerBlockConfluence(
    readyBearishFvgResultForBreaker(),
    { success: true, breakerBlocks: { all: [breaker] } },
    10, 13
  );
  assert.strictEqual(result.breakerConfirmed, false);
  assert.strictEqual(result.breakerChronologyDiagnostics.candidates[0].chronologyStatus, "REJECTION_AT_OR_BEFORE_STRUCTURE");
  console.log("Test 69 passed");
}
