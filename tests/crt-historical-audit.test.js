const assert = require("assert");
const { analyzeCRT } = require("../lib/crt");

function baseCandles(close = 100, open = close) {
  return Array.from({ length: 20 }, () => ({
    open,
    high: 102,
    low: 98,
    close,
  }));
}

// Test 1: malformed OHLC geometry must be rejected.
{
  const candles = baseCandles();
  candles[8] = { open: 103, high: 102, low: 98, close: 100 };
  const result = analyzeCRT(candles);
  assert.strictEqual(result.success, false);
  console.log("Test 1 passed: open outside candle range is rejected");
}

// Test 2: blank numeric fields must not be coerced to zero.
{
  const candles = baseCandles();
  candles[8] = { open: "", high: 102, low: 98, close: 100 };
  const result = analyzeCRT(candles);
  assert.strictEqual(result.success, false);
  console.log("Test 2 passed: blank OHLC fields are rejected");
}

// Test 3: a normal candle inside the prior range is not a sweep.
{
  const result = analyzeCRT(baseCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.crt.liquiditySweep.sweptHigh, false);
  assert.strictEqual(result.crt.liquiditySweep.sweptLow, false);
  assert.strictEqual(result.crt.reversal.event, "NONE");
  console.log("Test 3 passed: no sweep is reported inside the reference range");
}

// Test 4: the reference range uses only the previous ten candles.
{
  const candles = baseCandles();
  candles[0] = { open: 100, high: 110, low: 98, close: 100 };
  candles[19] = { open: 100, high: 102.5, low: 98, close: 101.5 };

  const result = analyzeCRT(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.crt.referenceRange.high, 102);
  assert.strictEqual(result.crt.liquiditySweep.sweptHigh, true);
  assert.strictEqual(result.crt.reversal.event, "BEARISH_LIQUIDITY_SWEEP");
  console.log("Test 4 passed: older candles outside the ten-candle window do not set the range");
}

// Test 5: bullish sweep and reclaim are identified as a bullish reversal.
{
  const candles = baseCandles(99, 99);
  candles[19] = {
    open: 98.5,
    high: 100,
    low: 97.5,
    close: 99.5,
  };

  const result = analyzeCRT(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.crt.liquiditySweep.bullishSweep, true);
  assert.strictEqual(result.crt.reversal.bullish, true);
  assert.strictEqual(result.crt.reversal.event, "BULLISH_CRT_REVERSAL");
  console.log("Test 5 passed: bullish sweep and reclaim are recognized");
}

// Test 6: bearish sweep and rejection are identified as a bearish reversal.
{
  const candles = baseCandles(101, 101);
  candles[19] = {
    open: 101.5,
    high: 102.5,
    low: 100,
    close: 100.5,
  };

  const result = analyzeCRT(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.crt.liquiditySweep.bearishSweep, true);
  assert.strictEqual(result.crt.reversal.bearish, true);
  assert.strictEqual(result.crt.reversal.event, "BEARISH_CRT_REVERSAL");
  console.log("Test 6 passed: bearish sweep and rejection are recognized");
}

// Test 7: the latest candle is tested against the reference range, not included in it.
{
  const candles = baseCandles();
  candles[19] = { open: 100, high: 103, low: 98, close: 101 };

  const result = analyzeCRT(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.crt.referenceRange.high, 102);
  assert.strictEqual(result.crt.latestCandle.high, 103);
  assert.strictEqual(result.crt.liquiditySweep.sweptHigh, true);
  console.log("Test 7 passed: the tested candle is excluded from its own reference range");
}

// Test 8: input must be a proper candle object with valid OHLC geometry.
{
  const candles = baseCandles();
  candles[8] = [100, 102, 98, 100];
  assert.strictEqual(analyzeCRT(candles).success, false);

  candles[8] = null;
  assert.strictEqual(analyzeCRT(candles).success, false);
  console.log("Test 8 passed: array-shaped and null candles are rejected");
}

console.log("All CRT historical-audit tests passed");
