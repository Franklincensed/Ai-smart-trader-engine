const assert = require("assert");

const { evaluateLevel } = require("../lib/msnr");

function candle(low, high, close = 100.5) {
  return { open: 100, high, low, close };
}

function makeCandles() {
  const candles = Array.from(
    { length: 20 },
    () => candle(99.5, 100.5)
  );

  // The swing at index 10 is not confirmed until index 12.
  // These earlier visits must not strengthen the resulting level.
  candles[0] = candle(99.5, 100.5);
  candles[5] = candle(99.5, 100.5);
  candles[10] = candle(99.5, 100.5);

  // First eligible retest after confirmation.
  candles[13] = candle(99.5, 100.5);
  candles[14] = candle(99.5, 100.5);

  // Leave the zone, then revisit: this is a second separate touch.
  candles[15] = candle(102, 103, 102.5);
  candles[16] = candle(99.5, 100.5);

  return candles;
}

const level = {
  type: "SUPPORT",
  price: 100,
  swingCount: 2,
  firstIndex: 6,
  lastIndex: 10
};

{
  const result = evaluateLevel(level, makeCandles(), 1);
  assert.strictEqual(result.touches, 2);
  assert.strictEqual(result.rejections, 2);
  assert.strictEqual(result.lastTouchIndex, 16);
  console.log("Test 1 passed: pre-confirmation visits are excluded");
}

{
  const candles = makeCandles();
  candles[13] = candle(102, 103, 102.5);
  candles[14] = candle(102, 103, 102.5);
  candles[15] = candle(102, 103, 102.5);
  candles[16] = candle(102, 103, 102.5);
  candles[17] = candle(102, 103, 102.5);
  candles[18] = candle(102, 103, 102.5);
  candles[19] = candle(102, 103, 102.5);

  const result = evaluateLevel(level, candles, 1);
  assert.strictEqual(result.touches, 0);
  assert.strictEqual(result.rejections, 0);
  assert.strictEqual(result.lastTouchIndex, -1);
  console.log("Test 2 passed: old touches cannot qualify a newly confirmed level");
}

{
  const candles = makeCandles();
  const result = evaluateLevel(
    { ...level, lastIndex: 17 },
    candles,
    1
  );
  assert.strictEqual(result.touches, 0);
  console.log("Test 3 passed: evaluation begins after the latest contributing swing is confirmed");
}

console.log("All MSNR causal-touch tests passed");
