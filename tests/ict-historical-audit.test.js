const assert = require("assert");
const { analyzeICT } = require("../lib/ict");

function baseCandles(close = 100, open = close) {
  return Array.from({ length: 20 }, () => ({
    open,
    high: 105,
    low: 95,
    close,
  }));
}

function rangeFixture(latestOpen, latestHigh, latestLow, latestClose) {
  const candles = baseCandles();
  candles[10] = { open: 100, high: 120, low: 95, close: 100 };
  candles[15] = { open: 100, high: 105, low: 80, close: 100 };
  candles[19] = {
    open: latestOpen,
    high: latestHigh,
    low: latestLow,
    close: latestClose,
  };
  return candles;
}

// Test 1: reject malformed OHLC geometry, including an invalid open.
{
  const candles = baseCandles();
  candles[8] = { open: 106, high: 105, low: 95, close: 100 };
  assert.strictEqual(analyzeICT(candles).success, false);
  console.log("Test 1 passed: open outside candle range is rejected");
}

// Test 2: blank numeric fields must not be coerced to zero.
{
  const candles = baseCandles();
  candles[8] = { open: "", high: 105, low: 95, close: 100 };
  assert.strictEqual(analyzeICT(candles).success, false);
  console.log("Test 2 passed: blank OHLC fields are rejected");
}

// Test 3: null and array-shaped candles are rejected.
{
  const candles = baseCandles();
  candles[8] = null;
  assert.strictEqual(analyzeICT(candles).success, false);

  candles[8] = [100, 105, 95, 100];
  assert.strictEqual(analyzeICT(candles).success, false);
  console.log("Test 3 passed: null and array-shaped candles are rejected");
}

// Test 4: latest confirmed swing high and low define the dealing range.
{
  const result = analyzeICT(rangeFixture(91, 95, 90, 92));
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.ict.dealingRange.high, 120);
  assert.strictEqual(result.ict.dealingRange.low, 80);
  assert.strictEqual(result.ict.marketLocation.zone, "DISCOUNT");
  console.log("Test 4 passed: confirmed swing points define the dealing range");
}

// Test 5: bullish OTE uses the 62%-79% retracement below the swing high.
{
  const result = analyzeICT(rangeFixture(91, 95, 90, 92));
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.ict.ote.bullishZone.lower - 88.4) < 1e-9);
  assert.ok(Math.abs(result.ict.ote.bullishZone.upper - 95.2) < 1e-9);
  assert.strictEqual(result.ict.ote.inBullishOTE, true);
  assert.strictEqual(result.ict.ote.inBearishOTE, false);
  console.log("Test 5 passed: bullish OTE boundaries and membership are correct");
}

// Test 6: bearish OTE uses the 62%-79% retracement above the swing low.
{
  const result = analyzeICT(rangeFixture(107, 110, 105, 108));
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.ict.ote.bearishZone.lower - 104.8) < 1e-9);
  assert.ok(Math.abs(result.ict.ote.bearishZone.upper - 111.6) < 1e-9);
  assert.strictEqual(result.ict.ote.inBearishOTE, true);
  assert.strictEqual(result.ict.ote.inBullishOTE, false);
  console.log("Test 6 passed: bearish OTE boundaries and membership are correct");
}

// Test 7: bullish BOS requires a close crossing the latest confirmed swing high.
{
  const candles = baseCandles(100, 100);
  candles[10] = { open: 100, high: 105, low: 80, close: 100 };
  candles[15] = { open: 100, high: 120, low: 95, close: 100 };
  candles[18] = { open: 119, high: 120, low: 118, close: 119.5 };
  candles[19] = { open: 120, high: 122, low: 119, close: 121 };

  const result = analyzeICT(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.ict.marketStructure.latestSwingHigh.index, 15);
  assert.strictEqual(result.ict.marketStructure.direction, "BULLISH_BOS");
  console.log("Test 7 passed: bullish BOS crosses the latest confirmed swing high");
}

// Test 8: bearish BOS requires a close crossing the latest confirmed swing low.
{
  const candles = baseCandles(100, 100);
  candles[10] = { open: 100, high: 120, low: 95, close: 100 };
  candles[15] = { open: 100, high: 105, low: 80, close: 100 };
  candles[18] = { open: 81, high: 82, low: 80, close: 80.5 };
  candles[19] = { open: 80, high: 81, low: 78, close: 79 };

  const result = analyzeICT(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.ict.marketStructure.latestSwingLow.index, 15);
  assert.strictEqual(result.ict.marketStructure.direction, "BEARISH_BOS");
  console.log("Test 8 passed: bearish BOS crosses the latest confirmed swing low");
}

console.log("All ICT historical-audit tests passed");
