const assert = require("assert");
const Module = require("module");
const path = require("path");

const {
  analyzeSweepStructureConfluence,
  evaluateSweepStructureConfluence
} = require("../lib/sweep-structure-confluence");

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
