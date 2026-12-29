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


// TEST 6: A zero-range market is rejected because ATR cannot provide usable volatility.
{
  const candles = validCandles().map(candle => ({
    ...candle,
    open: 10,
    high: 10,
    low: 10,
    close: 10
  }));

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INVALID_ATR");
  console.log("Test 6 passed");
}

// TEST 7: A valid flat structure is analyzed without inventing swing levels.
{
  const result = analyzeLiquidity(validCandles());

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  assert.strictEqual(result.statistics.swingHighsFound, 0);
  assert.strictEqual(result.statistics.swingLowsFound, 0);
  assert.deepStrictEqual(result.liquidity.buySideLiquidity, []);
  assert.deepStrictEqual(result.liquidity.sellSideLiquidity, []);
  console.log("Test 7 passed");
}

// TEST 8: Confirmed swing highs and lows require two candles on both sides.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[8].low = 5;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.buySideLiquidity.some(level =>
      level.type === "BSL" && level.price === 15 && level.index === 6
    ),
    true
  );
  assert.strictEqual(
    result.liquidity.sellSideLiquidity.some(level =>
      level.type === "SSL" && level.price === 5 && level.index === 8
    ),
    true
  );
  console.log("Test 8 passed");
}

// TEST 9: Repeated confirmed highs and lows are grouped into equal-liquidity pools.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15;
  candles[6].low = 5;
  candles[12].low = 5;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].price, 15);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 2);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].price, 5);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 2);
  console.log("Test 9 passed");
}

// TEST 10: A buy-side sweep is reported only after price wicks above a level and closes back below it.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[14].high = 17;
  candles[14].close = 14;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" &&
      sweep.liquidityLevel === 15 &&
      sweep.sweepHigh === 17 &&
      sweep.close === 14 &&
      sweep.confirmedByClose === true
    ),
    true
  );
  console.log("Test 10 passed");
}


// TEST 11: A buy-side level is not classified as swept when price closes above it.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[14].high = 17;
  candles[14].close = 16;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" &&
      sweep.liquidityLevel === 15
    ),
    false
  );
  console.log("Test 11 passed");
}

// TEST 12: A wick that does not exceed the ATR-based sweep threshold is not a sweep.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[14].high = 15.3;
  candles[14].close = 14;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" &&
      sweep.liquidityLevel === 15
    ),
    false
  );
  console.log("Test 12 passed");
}

// TEST 13: A buy-side sweep is not reported if the previous candle already closed above the level.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[13].high = 16.5;
  candles[13].close = 16;
  candles[14].high = 17;
  candles[14].close = 14;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" &&
      sweep.liquidityLevel === 15
    ),
    false
  );
  console.log("Test 13 passed");
}

// TEST 14: A sell-side sweep is reported when price wicks below a swing low and closes back above it.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[14].low = 3;
  candles[14].close = 6;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" &&
      sweep.liquidityLevel === 5 &&
      sweep.sweepLow === 3 &&
      sweep.close === 6 &&
      sweep.confirmedByClose === true
    ),
    true
  );
  console.log("Test 14 passed");
}

// TEST 15: A sell-side level is not classified as swept when price closes below it.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[14].low = 3;
  candles[14].close = 4;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" &&
      sweep.liquidityLevel === 5
    ),
    false
  );
  console.log("Test 15 passed");
}

// TEST 16: A sell-side wick that does not exceed the ATR-based threshold is not a sweep.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[14].low = 4.7;
  candles[14].close = 6;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" &&
      sweep.liquidityLevel === 5
    ),
    false
  );
  console.log("Test 16 passed");
}

// TEST 17: ATR and equal-level tolerance are reported consistently for constant-range candles.
{
  const result = analyzeLiquidity(validCandles());

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 4);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.4);
  assert.strictEqual(result.statistics.candlesAnalyzed, 15);
  console.log("Test 17 passed");
}

// TEST 18: The latest completed candle snapshot matches the final input candle.
{
  const candles = validCandles();
  candles[14] = {
    open: 10,
    high: 14,
    low: 7,
    close: 9,
    datetime: "2026-12-29T00:14:00Z"
  };

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(result.liquidity.latestCompletedCandle, {
    high: 14,
    low: 7,
    close: 9
  });
  console.log("Test 18 passed");
}

// TEST 19: A potential swing at the end of the series is not confirmed without two candles to its right.
{
  const candles = validCandles();
  candles[13].high = 20;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.buySideLiquidity.some(level => level.index === 13),
    false
  );
  console.log("Test 19 passed");
}

// TEST 20: Equal-liquidity pools preserve their first and most recent confirmed touch indices.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15;
  candles[6].low = 5;
  candles[12].low = 5;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(
    {
      firstIndex: result.liquidity.equalHighs[0].firstIndex,
      lastIndex: result.liquidity.equalHighs[0].lastIndex
    },
    { firstIndex: 4, lastIndex: 10 }
  );
  assert.deepStrictEqual(
    {
      firstIndex: result.liquidity.equalLows[0].firstIndex,
      lastIndex: result.liquidity.equalLows[0].lastIndex
    },
    { firstIndex: 6, lastIndex: 12 }
  );
  console.log("Test 20 passed");
}

console.log("Liquidity tests 11-20 completed.");
