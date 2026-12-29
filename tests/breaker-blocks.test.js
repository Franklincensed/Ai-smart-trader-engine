const assert = require("assert");
const { analyzeBreakerBlocks } = require("../lib/breaker-blocks");

function candlesWithInvalidatedOrderBlock(direction = "BULLISH", length = 25) {
  const candles = Array.from({ length }, () => ({
    open: 100, high: 101, low: 99, close: 100
  }));

  if (direction === "BULLISH") {
    candles[16] = { open: 100, high: 102, low: 99, close: 100 };
    candles[19] = { open: 100.5, high: 101, low: 99.5, close: 100 };
    candles[20] = { open: 100, high: 103.2, low: 99.8, close: 103 };
    candles[21] = { open: 100, high: 100.5, low: 98.5, close: 99 };
    for (let i = 22; i < length; i++) {
      candles[i] = { open: 98.8, high: 99.2, low: 98, close: 98.7 };
    }
  } else {
    candles[16] = { open: 100, high: 101, low: 98, close: 100 };
    candles[19] = { open: 99.5, high: 100.5, low: 99, close: 100 };
    candles[20] = { open: 100, high: 100.2, low: 96.8, close: 97 };
    candles[21] = { open: 100, high: 101, low: 99, close: 101 };
    for (let i = 22; i < length; i++) {
      candles[i] = { open: 101.2, high: 102, low: 100.8, close: 101.3 };
    }
  }
  return candles;
}

function allBreakers(candles) {
  const result = analyzeBreakerBlocks(candles);
  assert.strictEqual(result.success, true, result.error);
  return result.breakerBlocks.all;
}

// TEST 1: Reject fewer than the Order Block engine's minimum candle count.
{
  const result = analyzeBreakerBlocks(candlesWithInvalidatedOrderBlock("BULLISH", 24));
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "At least 25 candles are required");
  console.log("Test 1 passed");
}

// TEST 2: An invalidated bullish Order Block becomes a bearish Breaker Block.
{
  const blocks = allBreakers(candlesWithInvalidatedOrderBlock("BULLISH"));
  assert.strictEqual(blocks.length, 1);
  assert.strictEqual(blocks[0].direction, "BEARISH");
  assert.strictEqual(blocks[0].originalOrderBlockDirection, "BULLISH");
  assert.strictEqual(blocks[0].type, "BEARISH_BREAKER_BLOCK");
  console.log("Test 2 passed");
}

// TEST 3: An invalidated bearish Order Block becomes a bullish Breaker Block.
{
  const blocks = allBreakers(candlesWithInvalidatedOrderBlock("BEARISH"));
  assert.strictEqual(blocks.length, 1);
  assert.strictEqual(blocks[0].direction, "BULLISH");
  assert.strictEqual(blocks[0].originalOrderBlockDirection, "BEARISH");
  assert.strictEqual(blocks[0].type, "BULLISH_BREAKER_BLOCK");
  console.log("Test 3 passed");
}

// TEST 4: The breaker preserves the source Order Block's origin, displacement and zone identity.
{
  const block = allBreakers(candlesWithInvalidatedOrderBlock("BULLISH"))[0];
  assert.strictEqual(block.originIndex, 19);
  assert.strictEqual(block.displacementIndex, 20);
  assert.deepStrictEqual(block.zone, { high: 101, low: 99.5, midpoint: 100.25 });
  assert.strictEqual(block.invalidation.index, 21);
  console.log("Test 4 passed");
}

// TEST 5: A breaker without a post-invalidation zone revisit waits for a retest.
{
  const block = allBreakers(candlesWithInvalidatedOrderBlock("BULLISH"))[0];
  assert.strictEqual(block.retest, null);
  assert.strictEqual(block.rejection, null);
  assert.strictEqual(block.status, "WAITING_FOR_RETEST");
  console.log("Test 5 passed");
}

// TEST 6: A post-invalidation retest without a close confirming rejection remains RETESTED.
{
  const candles = candlesWithInvalidatedOrderBlock("BULLISH");
  candles[22] = { open: 99.8, high: 100.8, low: 99.6, close: 100.5 };
  candles[23] = { open: 100.4, high: 100.8, low: 100.2, close: 100.5 };
  candles[24] = { open: 100.4, high: 100.8, low: 100.2, close: 100.5 };
  const block = allBreakers(candles)[0];
  assert.strictEqual(block.retest.index, 22);
  assert.strictEqual(block.rejection, null);
  assert.strictEqual(block.status, "RETESTED");
  console.log("Test 6 passed");
}

// TEST 7: A post-invalidation retest closing beyond the midpoint confirms bearish rejection.
{
  const candles = candlesWithInvalidatedOrderBlock("BULLISH");
  candles[22] = { open: 100.8, high: 101, low: 99.6, close: 99.8 };
  const block = allBreakers(candles)[0];
  assert.strictEqual(block.retest.index, 22);
  assert.strictEqual(block.rejection.index, 22);
  assert.strictEqual(block.status, "REJECTION_CONFIRMED");
  console.log("Test 7 passed");
}

// TEST 8: The bullish breaker uses mirrored post-invalidation retest and rejection logic.
{
  const candles = candlesWithInvalidatedOrderBlock("BEARISH");
  candles[22] = { open: 100.2, high: 100.6, low: 99.8, close: 100.4 };
  const block = allBreakers(candles)[0];
  assert.strictEqual(block.direction, "BULLISH");
  assert.strictEqual(block.retest.index, 22);
  assert.strictEqual(block.rejection.index, 22);
  assert.strictEqual(block.status, "REJECTION_CONFIRMED");
  console.log("Test 8 passed");
}

// TEST 9: Displacement ATR metadata is inherited from the historical Order Block, not recalculated from future candles.
{
  const baseline = candlesWithInvalidatedOrderBlock("BULLISH");
  const extended = baseline.concat([
    { open: 150, high: 180, low: 120, close: 170 },
    { open: 170, high: 190, low: 160, close: 185 }
  ]);
  const before = allBreakers(baseline)[0];
  const after = allBreakers(extended)[0];
  assert.strictEqual(after.displacement.atr, before.displacement.atr);
  assert.strictEqual(after.displacement.strengthRating, before.displacement.strengthRating);
  console.log("Test 9 passed");
}

// TEST 10: No invalidated confirmed Order Block means no independently invented Breaker Block.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 100, high: 101, low: 99, close: 100
  }));
  assert.deepStrictEqual(allBreakers(candles), []);
  console.log("Test 10 passed");
}

console.log("All 10 Breaker Block tests passed.");
