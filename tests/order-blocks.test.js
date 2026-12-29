const assert = require("assert");
const { analyzeOrderBlocks } = require("../lib/order-blocks");

function candlesWithBreak(direction = "BULLISH", length = 25) {
  const candles = Array.from({ length }, () => ({
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    isOpen: false
  }));

  if (direction === "BULLISH") {
    // Confirmed swing high: two lower highs on each side before displacement.
    candles[16] = { open: 100, high: 102, low: 99, close: 100 };
    // Last opposite candle before an upward displacement.
    candles[19] = { open: 100.5, high: 101, low: 99.5, close: 100 };
    candles[20] = { open: 100, high: 103.2, low: 99.8, close: 103 };
    for (let i = 21; i < length; i++) {
      candles[i] = { open: 103, high: 104, low: 102, close: 103 };
    }
  } else {
    // Confirmed swing low: two higher lows on each side before displacement.
    candles[16] = { open: 100, high: 101, low: 98, close: 100 };
    // Last opposite candle before a downward displacement.
    candles[19] = { open: 99.5, high: 100.5, low: 99, close: 100 };
    candles[20] = { open: 100, high: 100.2, low: 96.8, close: 97 };
    for (let i = 21; i < length; i++) {
      candles[i] = { open: 97, high: 98, low: 96, close: 97 };
    }
  }
  return candles;
}

function firstBlock(candles) {
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true, result.error);
  assert.ok(result.orderBlocks.all.length > 0, "Expected at least one Order Block");
  return result.orderBlocks.all[0];
}

// TEST 1: Reject fewer than 25 candles.
{
  const result = analyzeOrderBlocks(candlesWithBreak("BULLISH", 24));
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "At least 25 candles are required");
  console.log("Test 1 passed");
}

// TEST 2: Detect a bullish Order Block from an opposite candle before bullish displacement.
{
  const block = firstBlock(candlesWithBreak("BULLISH"));
  assert.strictEqual(block.direction, "BULLISH");
  assert.strictEqual(block.type, "BULLISH_ORDER_BLOCK");
  assert.strictEqual(block.originIndex, 19);
  assert.strictEqual(block.displacementIndex, 20);
  assert.strictEqual(block.structureBreak.confirmed, true);
  console.log("Test 2 passed");
}

// TEST 3: Detect a bearish Order Block from an opposite candle before bearish displacement.
{
  const block = firstBlock(candlesWithBreak("BEARISH"));
  assert.strictEqual(block.direction, "BEARISH");
  assert.strictEqual(block.type, "BEARISH_ORDER_BLOCK");
  assert.strictEqual(block.originIndex, 19);
  assert.strictEqual(block.displacementIndex, 20);
  assert.strictEqual(block.structureBreak.confirmed, true);
  console.log("Test 3 passed");
}

// TEST 4: The Order Block zone uses the full high/low of its origin candle and a correct midpoint.
{
  const block = firstBlock(candlesWithBreak("BULLISH"));
  assert.strictEqual(block.zone.high, 101);
  assert.strictEqual(block.zone.low, 99.5);
  assert.strictEqual(block.zone.midpoint, 100.25);
  assert.ok(block.zone.midpoint >= block.zone.low);
  assert.ok(block.zone.midpoint <= block.zone.high);
  console.log("Test 4 passed");
}

// TEST 5: A later bullish retest that only enters the outer part of the zone is TOUCHED, not MITIGATED.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 102, high: 102.5, low: 100.75, close: 101.5 };
  for (let i = 22; i < candles.length; i++) {
    candles[i] = { open: 103, high: 104, low: 102, close: 103 };
  }
  const block = firstBlock(candles);
  assert.strictEqual(block.touched, true);
  assert.strictEqual(block.mitigated, false);
  assert.strictEqual(block.invalidated, false);
  assert.strictEqual(block.status, "TOUCHED");
  console.log("Test 5 passed");
}

// TEST 6: A later bullish move to the midpoint marks the block MITIGATED.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 102, high: 102.5, low: 100, close: 101 };
  for (let i = 22; i < candles.length; i++) {
    candles[i] = { open: 103, high: 104, low: 102, close: 103 };
  }
  const block = firstBlock(candles);
  assert.strictEqual(block.touched, true);
  assert.strictEqual(block.mitigated, true);
  assert.strictEqual(block.invalidated, false);
  assert.strictEqual(block.status, "MITIGATED");
  console.log("Test 6 passed");
}

// TEST 7: A later close below a bullish block invalidates it.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 100, high: 100.5, low: 98.5, close: 99 };
  for (let i = 22; i < candles.length; i++) {
    candles[i] = { open: 103, high: 104, low: 102, close: 103 };
  }
  const block = firstBlock(candles);
  assert.strictEqual(block.invalidated, true);
  assert.strictEqual(block.status, "INVALIDATED");
  console.log("Test 7 passed");
}

// TEST 8: The bearish Order Block applies mirrored touch, mitigation, and invalidation rules.
{
  const touchedCandles = candlesWithBreak("BEARISH");
  touchedCandles[21] = { open: 96.5, high: 99.25, low: 96, close: 98.5 };
  for (let i = 22; i < touchedCandles.length; i++) {
    touchedCandles[i] = { open: 97, high: 98, low: 96, close: 97 };
  }
  const touched = firstBlock(touchedCandles);
  assert.strictEqual(touched.direction, "BEARISH");
  assert.strictEqual(touched.touched, true);
  assert.strictEqual(touched.mitigated, false);
  assert.strictEqual(touched.status, "TOUCHED");

  const invalidCandles = candlesWithBreak("BEARISH");
  invalidCandles[21] = { open: 100, high: 101, low: 99, close: 101 };
  for (let i = 22; i < invalidCandles.length; i++) {
    invalidCandles[i] = { open: 97, high: 98, low: 96, close: 97 };
  }
  const invalid = firstBlock(invalidCandles);
  assert.strictEqual(invalid.invalidated, true);
  assert.strictEqual(invalid.status, "INVALIDATED");
  console.log("Test 8 passed");
}

// TEST 9: A valid input with no qualifying displacement break produces an empty, successful analysis.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 100, high: 101, low: 99, close: 100
  }));
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(result.orderBlocks.all, []);
  assert.strictEqual(result.statistics.totalOrderBlocks, 0);
  console.log("Test 9 passed");
}

// TEST 10: Invalid OHLC geometry is rejected.
{
  const candles = candlesWithBreak("BULLISH");
  candles[5] = { open: 100, high: 99, low: 98, close: 99.5 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC candle data");
  console.log("Test 10 passed");
}

// TEST 11: Displacement ATR is calculated from the 14 true ranges immediately before that candle.
{
  const candles = candlesWithBreak("BULLISH");
  const block = firstBlock(candles);
  const expectedRanges = [];
  for (let i = 6; i <= 19; i++) {
    const current = candles[i];
    const previous = candles[i - 1];
    expectedRanges.push(Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close)
    ));
  }
  const expectedATR = expectedRanges.reduce((sum, value) => sum + value, 0) / 14;
  assert.ok(Math.abs(block.displacement.atr - expectedATR) < 1e-12);
  console.log("Test 11 passed");
}

// TEST 12: Large future volatility cannot change the ATR assigned to an earlier Order Block.
{
  const baseline = candlesWithBreak("BULLISH");
  const alteredFuture = candlesWithBreak("BULLISH");
  for (let i = 21; i < alteredFuture.length; i++) {
    alteredFuture[i] = { open: 150, high: 151, low: 149, close: 150 };
  }
  const originalBlock = firstBlock(baseline);
  const futureBlock = analyzeOrderBlocks(alteredFuture).orderBlocks.all
    .find(block => block.displacementIndex === 20);
  assert.ok(futureBlock);
  assert.strictEqual(futureBlock.displacement.atr, originalBlock.displacement.atr);
  assert.strictEqual(futureBlock.originIndex, originalBlock.originIndex);
  console.log("Test 12 passed");
}

// TEST 13: The displacement candle itself is excluded from its own ATR reference.
{
  const normal = candlesWithBreak("BULLISH");
  const alteredBreak = candlesWithBreak("BULLISH");
  alteredBreak[20] = { open: 100, high: 103.1, low: 99.9, close: 103 };
  const normalBlock = firstBlock(normal);
  const alteredBlock = analyzeOrderBlocks(alteredBreak).orderBlocks.all
    .find(block => block.displacementIndex === 20);
  assert.ok(alteredBlock);
  assert.strictEqual(alteredBlock.displacement.atr, normalBlock.displacement.atr);
  console.log("Test 13 passed");
}

// TEST 14: An early displacement without 14 preceding true ranges is not qualified using future ATR.
{
  const candles = Array.from({ length: 25 }, () => ({
    open: 100, high: 101, low: 99, close: 100
  }));
  candles[8] = { open: 100.5, high: 101, low: 99.5, close: 100 };
  candles[9] = { open: 100, high: 103.2, low: 99.8, close: 103 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 9),
    false
  );
  console.log("Test 14 passed");
}

// TEST 15: Historical ATR values are stable when later candles are appended.
{
  const original = candlesWithBreak("BEARISH");
  const extended = candlesWithBreak("BEARISH", 30);
  for (let i = 25; i < extended.length; i++) {
    extended[i] = { open: 180, high: 182, low: 178, close: 181 };
  }
  const originalBlock = firstBlock(original);
  const extendedBlock = analyzeOrderBlocks(extended).orderBlocks.all
    .find(block => block.displacementIndex === 20);
  assert.ok(extendedBlock);
  assert.strictEqual(extendedBlock.displacement.atr, originalBlock.displacement.atr);
  console.log("Test 15 passed");
}


 
// TEST 16: A bearish candle closing above prior highs cannot create a bullish Order Block.
{
  const candles = candlesWithBreak("BULLISH");
  candles[20] = { open: 104, high: 104.2, low: 101.8, close: 102 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 16 passed");
}

// TEST 17: A bullish candle closing below prior lows cannot create a bearish Order Block.
{
  const candles = candlesWithBreak("BEARISH");
  candles[20] = { open: 96, high: 98.2, low: 95.8, close: 98 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 17 passed");
}

// TEST 18: The origin is the most recent qualifying opposite-direction candle.
{
  const candles = candlesWithBreak("BULLISH");
  candles[18] = { open: 100.5, high: 101, low: 99.5, close: 100 };
  candles[19] = { open: 99.5, high: 101, low: 99, close: 100.5 };
  const block = firstBlock(candles);
  assert.strictEqual(block.originIndex, 18);
  assert.strictEqual(block.direction, "BULLISH");
  console.log("Test 18 passed");
}

// TEST 19: A doji or same-direction candle is not accepted as the Order Block origin.
{
  const candles = candlesWithBreak("BULLISH");
  candles[19] = { open: 99.5, high: 101, low: 99, close: 100.5 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 19 passed");
}

// TEST 20: A wick-dominated candle cannot qualify as displacement even if it closes beyond prior highs.
{
  const candles = candlesWithBreak("BULLISH");
  candles[20] = { open: 100, high: 110, low: 99, close: 102 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 20 passed");
}



// TEST 21: A five-candle range break without a confirmed swing point is rejected.
{
  const candles = candlesWithBreak("BULLISH");
  candles[16] = { open: 100, high: 101, low: 99, close: 100 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 21 passed");
}

// TEST 22: A wick that pierces a confirmed swing high but closes below it is not a structure break.
{
  const candles = candlesWithBreak("BULLISH");
  candles[20] = { open: 100, high: 103, low: 100.8, close: 101.8 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 22 passed");
}

// TEST 23: A swing already closed through before the displacement cannot be reused as a fresh break.
{
  const candles = candlesWithBreak("BULLISH");
  candles[18] = { open: 100.5, high: 101, low: 99.5, close: 100 };
  candles[19] = { open: 100, high: 103, low: 99.8, close: 102.5 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 23 passed");
}

// TEST 24: The reported broken level is the confirmed swing price, not an arbitrary local-range value.
{
  const candles = candlesWithBreak("BULLISH");
  const block = firstBlock(candles);
  assert.strictEqual(block.structureBreak.brokenLevel, 102);
  console.log("Test 24 passed");
}

// TEST 25: A swing with only one completed right-side candle before displacement is not confirmed in time.
{
  const candles = candlesWithBreak("BULLISH");
  candles[16] = { open: 100, high: 101, low: 99, close: 100 };
  candles[18] = { open: 100, high: 102, low: 99, close: 100 };
  candles[19] = { open: 100.5, high: 101, low: 99.5, close: 100 };
  candles[20] = { open: 100, high: 104, low: 99.8, close: 104 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 25 passed");
}

console.log("All 25 Order Block tests passed.");
