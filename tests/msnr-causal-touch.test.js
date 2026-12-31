const assert = require("assert");

const { analyzeMSNR, evaluateLevel } = require("../lib/msnr");

function candle(low, high, close = 100.5, open = 100) {
  return { open, high, low, close };
}

function makeCandles() {
  const candles = Array.from(
    { length: 20 },
    () => candle(102, 103, 102.5)
  );

  // Historical visits before the latest grouped swing confirmation.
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
  for (let i = 13; i < candles.length; i++) {
    candles[i] = candle(102, 103, 102.5);
  }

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

{
  const candles = makeCandles();
  // The zone was already occupied during the confirmation candle (index 12).
  // Continuing to occupy it at index 13 is not a new post-confirmation retest.
  candles[12] = candle(99.5, 100.5);
  candles[13] = candle(99.5, 100.5);
  candles[14] = candle(102, 103, 102.5);
  candles[15] = candle(99.5, 100.5);

  const result = evaluateLevel(level, candles, 1);
  assert.strictEqual(result.touches, 1);
  assert.strictEqual(result.lastTouchIndex, 15);
  console.log("Test 4 passed: an ongoing pre-confirmation visit is not counted as a new retest");
}

{
  const candles = Array.from(
    { length: 20 },
    (_, index) => ({
      open: 100,
      high: 101 + (index % 3),
      low: 99 - (index % 2),
      close: 100.25
    })
  );
  candles[8] = { open: 102, high: 101, low: 99, close: 100 };

  const result = analyzeMSNR(candles);
  assert.strictEqual(result.success, false);
  console.log("Test 5 passed: malformed OHLC geometry is rejected");
}

{
  const candles = Array.from(
    { length: 20 },
    (_, index) => ({
      open: 100,
      high: 101 + (index % 3),
      low: 99 - (index % 2),
      close: 100.25
    })
  );
  candles[8] = { open: "", high: 101, low: 99, close: 100 };

  const result = analyzeMSNR(candles);
  assert.strictEqual(result.success, false);
  console.log("Test 6 passed: blank numeric candle fields are rejected");
}

console.log("All MSNR historical-audit tests passed");


{
  const resistance = {
    type: "RESISTANCE",
    price: 100,
    swingCount: 2,
    firstIndex: 6,
    lastIndex: 10
  };
  const candles = Array.from(
    { length: 20 },
    () => ({ open: 98.5, high: 99.5, low: 98, close: 98.5 })
  );
  candles[12] = { open: 99.5, high: 100.5, low: 99, close: 99.5 };
  candles[13] = { open: 99.5, high: 100.5, low: 99, close: 99.5 };
  candles[14] = { open: 98.5, high: 98.5, low: 98, close: 98.5 };
  candles[15] = { open: 99.5, high: 100.5, low: 99, close: 99.5 };

  const result = evaluateLevel(resistance, candles, 1);
  assert.strictEqual(result.touches, 1);
  assert.strictEqual(result.rejections, 1);
  assert.strictEqual(result.lastTouchIndex, 15);
  console.log("Test 7 passed: resistance visits preserve causal boundary and rejection scoring");
}

{
  const resistance = {
    type: "RESISTANCE",
    price: 100,
    swingCount: 2,
    firstIndex: 6,
    lastIndex: 10
  };
  const candles = Array.from(
    { length: 20 },
    () => ({ open: 98.5, high: 99.5, low: 98, close: 98.5 })
  );
  candles[12] = { open: 99.5, high: 100.5, low: 99, close: 99.5 };
  candles[13] = { open: 99.5, high: 100.5, low: 99, close: 99.5 };
  candles[14] = { open: 98.5, high: 98.5, low: 98, close: 98.5 };
  candles[15] = { open: 99.5, high: 100.5, low: 99, close: 99.5 };

  const result = evaluateLevel(resistance, candles, 1);
  assert.strictEqual(result.touches, 1);
  assert.strictEqual(result.lastTouchIndex, 15);
  console.log("Test 8 passed: an ongoing pre-confirmation resistance visit is not recounted");
}

{
  const candles = Array.from(
    { length: 20 },
    () => ({ open: 100, high: 102, low: 99, close: 101 })
  );
  candles[8] = null;

  const result = analyzeMSNR(candles);
  assert.strictEqual(result.success, false);
  console.log("Test 9 passed: null candles are rejected");
}

{
  const candles = Array.from(
    { length: 20 },
    () => ({ open: 100, high: 102, low: 99, close: 101 })
  );
  candles[8] = [100, 102, 99, 101];

  const result = analyzeMSNR(candles);
  assert.strictEqual(result.success, false);
  console.log("Test 10 passed: array-shaped candles are rejected");
}

{
  const candles = Array.from(
    { length: 20 },
    () => ({ open: 100, high: 102, low: 98, close: 100 })
  );
  candles[17] = { open: 100, high: 110, low: 98, close: 100 };

  const confirmed = analyzeMSNR(candles);
  assert.strictEqual(confirmed.success, true);
  assert.strictEqual(confirmed.msnr.statistics.swingHighsFound, 1);

  candles[19] = { open: 100, high: 110, low: 98, close: 100 };
  const unconfirmed = analyzeMSNR(candles);
  assert.strictEqual(unconfirmed.success, true);
  assert.strictEqual(unconfirmed.msnr.statistics.swingHighsFound, 0);
  console.log("Test 11 passed: swing highs require both right-side confirmation candles");
}

{
  const candles = Array.from(
    { length: 20 },
    () => candle(102, 103, 102.5)
  );
  candles[13] = candle(99.5, 100.5);
  candles[15] = candle(99.5, 100.5);
  candles[17] = candle(99.5, 100.5);

  const oneTouch = evaluateLevel(level, candles.slice(0, 14), 1);
  const twoTouches = evaluateLevel(level, candles.slice(0, 16), 1);
  const threeTouches = evaluateLevel(level, candles.slice(0, 18), 1);

  assert.strictEqual(oneTouch.touches, 1);
  assert.strictEqual(twoTouches.touches, 2);
  assert.strictEqual(threeTouches.touches, 3);
  console.log("Test 12 passed: MSNR touch strength evolves only as eligible historical retests occur");
}

