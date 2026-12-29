const assert = require("assert");

const { analyzeLiquidity } = require("../lib/liquidity");

function validCandles() {
  return Array.from({ length: 15 }, (_, index) => ({
    open: 10,
    high: 12,
    low: 8,
    close: 10,
    datetime: `2026-12-29T00:${String(index).padStart(2, "0")}:00Z`
  }));
}

// TEST 1: Exactly 15 valid candles are accepted, while invalid containers and short arrays are rejected.
{
  const valid = analyzeLiquidity(validCandles());
  const nonArray = analyzeLiquidity(null);
  const tooShort = analyzeLiquidity(validCandles().slice(0, 14));

  assert.strictEqual(valid.success, true);
  assert.strictEqual(valid.status, "ANALYZED");
  assert.strictEqual(valid.statistics.candlesAnalyzed, 15);
  assert.strictEqual(nonArray.success, false);
  assert.strictEqual(nonArray.status, "INSUFFICIENT_DATA");
  assert.strictEqual(tooShort.success, false);
  assert.strictEqual(tooShort.status, "INSUFFICIENT_DATA");
  console.log("Test 1 passed");
}

// TEST 2: A null candle is rejected safely instead of throwing.
{
  const candles = validCandles();
  candles[7] = null;

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 2 passed");
}

// TEST 3: Undefined and sparse candle entries are rejected safely.
{
  const undefinedCandles = validCandles();
  undefinedCandles[7] = undefined;

  const sparseCandles = validCandles();
  delete sparseCandles[7];

  const undefinedResult = analyzeLiquidity(undefinedCandles);
  const sparseResult = analyzeLiquidity(sparseCandles);

  assert.strictEqual(undefinedResult.success, false);
  assert.strictEqual(undefinedResult.status, "INSUFFICIENT_DATA");
  assert.strictEqual(sparseResult.success, false);
  assert.strictEqual(sparseResult.status, "INSUFFICIENT_DATA");
  console.log("Test 3 passed");
}

// TEST 4: Primitive, array, and incomplete candle records are rejected.
{
  const invalidRecords = [
    "candle",
    12,
    true,
    [],
    {},
    { open: 10, high: 12, low: 8 }
  ];

  for (const invalidRecord of invalidRecords) {
    const candles = validCandles();
    candles[7] = invalidRecord;

    const result = analyzeLiquidity(candles);
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  }
  console.log("Test 4 passed");
}

// TEST 5: Non-numeric, non-finite, non-positive, and inconsistent OHLC values are rejected.
{
  const mutations = [
    candle => { candle.open = "10"; },
    candle => { candle.high = NaN; },
    candle => { candle.low = Infinity; },
    candle => { candle.close = -Infinity; },
    candle => { candle.open = 0; },
    candle => { candle.low = -1; },
    candle => { candle.high = 7; },
    candle => { candle.low = 11; }
  ];

  for (const mutate of mutations) {
    const candles = validCandles();
    mutate(candles[7]);

    const result = analyzeLiquidity(candles);
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  }
  console.log("Test 5 passed");
}

console.log("Liquidity tests 1-5 completed.");
