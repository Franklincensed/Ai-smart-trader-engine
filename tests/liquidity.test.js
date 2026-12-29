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


// TEST 21: ATR uses true range, including a gap from the previous candle's close.
{
  const candles = validCandles();
  candles[14] = {
    open: 15,
    high: 16,
    low: 14,
    close: 15
  };

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - (4 + 2 / 14)) < 1e-12);
  console.log("Test 21 passed");
}

// TEST 22: ATR averages only the most recent 14 true-range values.
{
  const candles = Array.from({ length: 16 }, (_, index) => ({
    open: 10,
    high: 12,
    low: 8,
    close: 10,
    datetime: `2026-12-29T01:${String(index).padStart(2, "0")}:00Z`
  }));
  candles[1].high = 100;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 4);
  console.log("Test 22 passed");
}

// TEST 23: Equal-height neighboring candles do not create a strict swing high.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[5].high = 15;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.buySideLiquidity.some(level => level.price === 15),
    false
  );
  console.log("Test 23 passed");
}

// TEST 24: Equal-low neighboring candles do not create a strict swing low.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[7].low = 5;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sellSideLiquidity.some(level => level.price === 5),
    false
  );
  console.log("Test 24 passed");
}

// TEST 25: The final candle cannot be confirmed as a swing without candles to its right.
{
  const candles = validCandles();
  candles[14].high = 20;
  candles[14].low = 2;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.buySideLiquidity.some(level => level.index === 14),
    false
  );
  assert.strictEqual(
    result.liquidity.sellSideLiquidity.some(level => level.index === 14),
    false
  );
  console.log("Test 25 passed");
}

// TEST 26: Three confirmed highs at the same price form one pool with three touches.
{
  const candles = validCandles();
  candles[3].high = 15;
  candles[7].high = 15;
  candles[11].high = 15;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].price, 15);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 3);
  assert.strictEqual(result.liquidity.equalHighs[0].firstIndex, 3);
  assert.strictEqual(result.liquidity.equalHighs[0].lastIndex, 11);
  console.log("Test 26 passed");
}

// TEST 27: Clearly separated swing highs are not merged into an equal-high pool.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 18;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.equalHighs.some(pool =>
      pool.firstIndex === 4 && pool.lastIndex === 10
    ),
    false
  );
  console.log("Test 27 passed");
}

// TEST 28: A single confirmed swing high remains an individual BSL level, not an equal-high pool.
{
  const candles = validCandles();
  candles[6].high = 15;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.buySideLiquidity.some(level =>
      level.type === "BSL" && level.price === 15 && level.index === 6
    ),
    true
  );
  assert.strictEqual(result.liquidity.equalHighs.length, 0);
  console.log("Test 28 passed");
}

// TEST 29: One completed candle can sweep both buy-side and sell-side liquidity.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[8].low = 5;
  candles[14].high = 17;
  candles[14].low = 3;
  candles[14].close = 10;

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 15
    ),
    true
  );
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
    ),
    true
  );
  assert.strictEqual(result.statistics.sweepsDetected, 2);
  console.log("Test 29 passed");
}

// TEST 30: Closing exactly on a liquidity level is not treated as a confirmed reclaim.
{
  const buyCandles = validCandles();
  buyCandles[6].high = 15;
  buyCandles[14].high = 17;
  buyCandles[14].close = 15;

  const sellCandles = validCandles();
  sellCandles[6].low = 5;
  sellCandles[14].low = 3;
  sellCandles[14].close = 5;

  const buyResult = analyzeLiquidity(buyCandles);
  const sellResult = analyzeLiquidity(sellCandles);

  assert.strictEqual(buyResult.success, true);
  assert.strictEqual(sellResult.success, true);
  assert.strictEqual(
    buyResult.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 15
    ),
    false
  );
  assert.strictEqual(
    sellResult.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
    ),
    false
  );
  console.log("Test 30 passed");
}

console.log("Liquidity tests 21-30 completed.");


// TEST 31: Swing highs within the ATR-based clustering tolerance form one equal-high pool.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15.3;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 2);
  assert.ok(Math.abs(result.liquidity.equalHighs[0].price - 15.15) < 1e-12);
  console.log("Test 31 passed");
}

// TEST 32: Swing highs beyond the ATR-based clustering tolerance remain separate.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15.6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 0);
  assert.strictEqual(result.liquidity.buySideLiquidity.filter(level => level.type === "BSL").length, 2);
  console.log("Test 32 passed");
}

// TEST 33: Swing lows within the ATR-based clustering tolerance form one equal-low pool.
{
  const candles = validCandles();
  candles[4].low = 5;
  candles[10].low = 4.7;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 2);
  assert.ok(Math.abs(result.liquidity.equalLows[0].price - 4.85) < 1e-12);
  console.log("Test 33 passed");
}

// TEST 34: Swing lows beyond the ATR-based clustering tolerance remain separate.
{
  const candles = validCandles();
  candles[4].low = 5;
  candles[10].low = 4.3;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 0);
  assert.strictEqual(result.liquidity.sellSideLiquidity.filter(level => level.type === "SSL").length, 2);
  console.log("Test 34 passed");
}

// TEST 35: Two distinct pairs of swing highs produce two separate equal-high pools.
{
  const candles = Array.from({ length: 19 }, (_, index) => ({
    open: 10, high: 12, low: 8, close: 10,
    datetime: `2026-12-29T02:${String(index).padStart(2, "0")}:00Z`
  }));
  candles[3].high = 19;
  candles[7].high = 19.1;
  candles[11].high = 15;
  candles[15].high = 15.1;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 2);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 2);
  assert.strictEqual(result.liquidity.equalHighs[1].touches, 2);
  assert.ok(result.liquidity.equalHighs[0].price > result.liquidity.equalHighs[1].price);
  console.log("Test 35 passed");
}

// TEST 36: Equal-high pool metadata uses the arithmetic mean of its grouped touches.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15.2;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 2);
  assert.ok(Math.abs(result.liquidity.equalHighs[0].price - 15.1) < 1e-12);
  console.log("Test 36 passed");
}

// TEST 37: Equal-low pool metadata uses the arithmetic mean of its grouped touches.
{
  const candles = validCandles();
  candles[4].low = 5;
  candles[10].low = 4.8;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 2);
  assert.ok(Math.abs(result.liquidity.equalLows[0].price - 4.9) < 1e-12);
  console.log("Test 37 passed");
}

// TEST 38: Equal-high pool touch indices remain chronological for three grouped touches.
{
  const candles = validCandles();
  candles[3].high = 15;
  candles[7].high = 15.1;
  candles[11].high = 15.2;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].firstIndex, 3);
  assert.strictEqual(result.liquidity.equalHighs[0].lastIndex, 11);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 3);
  console.log("Test 38 passed");
}

// TEST 39: A lone swing high outside an equal-high cluster is not counted as a pool touch.
{
  const candles = validCandles();
  candles[3].high = 15;
  candles[7].high = 15.1;
  candles[11].high = 19;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 2);
  assert.strictEqual(result.liquidity.equalHighs[0].firstIndex, 3);
  assert.strictEqual(result.liquidity.equalHighs[0].lastIndex, 7);
  console.log("Test 39 passed");
}

// TEST 40: Reported equal-level tolerance is exactly the configured ATR fraction.
{
  const candles = validCandles();
  candles[14].high = 16;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.equalLevelTolerance - result.statistics.atr * 0.10) < 1e-12);
  console.log("Test 40 passed");
}

console.log("Liquidity tests 31-40 completed.");


// TEST 41: A previous close exactly at a buy-side level still permits a confirmed sweep.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[13].high = 15;
  candles[13].close = 15;
  candles[14].high = 17;
  candles[14].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 15
  ), true);
  console.log("Test 41 passed");
}

// TEST 42: A previous close exactly at a sell-side level still permits a confirmed sweep.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[13].low = 5;
  candles[13].close = 5;
  candles[14].low = 3;
  candles[14].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), true);
  console.log("Test 42 passed");
}

// TEST 43: A sell-side sweep is rejected when the previous candle already closed below the level.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[13].low = 3.5;
  candles[13].close = 4;
  candles[14].low = 3;
  candles[14].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), false);
  console.log("Test 43 passed");
}

// TEST 44: A small buy-side wick that stays within the sweep threshold is rejected even if price closes below.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[14].high = 15.2;
  candles[14].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 15
  ), false);
  console.log("Test 44 passed");
}

// TEST 45: A small sell-side wick that stays within the sweep threshold is rejected even if price closes above.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[14].low = 4.8;
  candles[14].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), false);
  console.log("Test 45 passed");
}

// TEST 46: A historical buy-side sweep is not reported as a new sweep when the latest candle does not sweep.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[12].high = 17;
  candles[12].close = 14;
  candles[14].high = 13;
  candles[14].close = 12;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 15
  ), false);
  console.log("Test 46 passed");
}

// TEST 47: A historical sell-side sweep is not reported as a new sweep when the latest candle does not sweep.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[12].low = 3;
  candles[12].close = 6;
  candles[14].low = 7;
  candles[14].close = 9;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), false);
  console.log("Test 47 passed");
}

// TEST 48: A confirmed buy-side sweep exposes the documented fields and no unrelated fields.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[14].high = 17;
  candles[14].close = 14;
  const result = analyzeLiquidity(candles);
  const sweep = result.liquidity.sweeps.find(item =>
    item.type === "BEARISH_BSL_SWEEP" && item.liquidityLevel === 15
  );
  assert.ok(sweep);
  assert.deepStrictEqual(Object.keys(sweep).sort(), [
    "bodySizeATR", "close", "closeLocation", "confirmedByClose",
    "liquidityLevel", "reclaimDistance", "reclaimDistanceATR",
    "rejectionStrength", "sweepHigh", "type"
  ]);
  assert.strictEqual(sweep.confirmedByClose, true);
  console.log("Test 48 passed");
}

// TEST 49: A confirmed sell-side sweep exposes the documented fields and no unrelated fields.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[14].low = 3;
  candles[14].close = 6;
  const result = analyzeLiquidity(candles);
  const sweep = result.liquidity.sweeps.find(item =>
    item.type === "BULLISH_SSL_SWEEP" && item.liquidityLevel === 5
  );
  assert.ok(sweep);
  assert.deepStrictEqual(Object.keys(sweep).sort(), [
    "bodySizeATR", "close", "closeLocation", "confirmedByClose",
    "liquidityLevel", "reclaimDistance", "reclaimDistanceATR",
    "rejectionStrength", "sweepLow", "type"
  ]);
  assert.strictEqual(sweep.confirmedByClose, true);
  console.log("Test 49 passed");
}

// TEST 50: Sweep statistics always equal the number of returned sweep records.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[8].low = 5;
  candles[14].high = 17;
  candles[14].low = 3;
  candles[14].close = 10;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.sweepsDetected, result.liquidity.sweeps.length);
  console.log("Test 50 passed");
}

console.log("Liquidity tests 41-50 completed.");


// TEST 51: Analysis does not mutate the caller's candle array or candle records.
{
  const candles = validCandles();
  candles[6].high = 15;
  const before = JSON.stringify(candles);
  analyzeLiquidity(candles);
  assert.strictEqual(JSON.stringify(candles), before);
  console.log("Test 51 passed");
}

// TEST 52: Repeated analysis of identical input produces identical results.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[14].high = 17;
  candles[14].close = 14;
  const first = analyzeLiquidity(candles);
  const second = analyzeLiquidity(candles);
  assert.deepStrictEqual(second, first);
  console.log("Test 52 passed");
}

// TEST 53: A successful analysis reports the exact number of supplied candles.
{
  const candles = Array.from({ length: 20 }, (_, index) => ({
    open: 10, high: 12, low: 8, close: 10,
    datetime: `2026-12-29T03:${String(index).padStart(2, "0")}:00Z`
  }));
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.candlesAnalyzed, 20);
  console.log("Test 53 passed");
}

// TEST 54: Successful analysis always returns the documented top-level sections.
{
  const result = analyzeLiquidity(validCandles());
  assert.deepStrictEqual(Object.keys(result).sort(), [
    "liquidity", "statistics", "status", "success"
  ]);
  assert.deepStrictEqual(Object.keys(result.liquidity).sort(), [
    "buySideLiquidity", "equalHighs", "equalLows",
    "latestCompletedCandle", "sellSideLiquidity", "sweeps"
  ]);
  console.log("Test 54 passed");
}

// TEST 55: Every reported buy-side level has a finite positive price and valid candle index.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15.2;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  for (const level of result.liquidity.buySideLiquidity) {
    assert.ok(Number.isFinite(level.price) && level.price > 0);
    assert.ok(Number.isInteger(level.index));
    assert.ok(level.index >= 0 && level.index < candles.length - 2);
  }
  console.log("Test 55 passed");
}

// TEST 56: Every reported sell-side level has a finite positive price and valid candle index.
{
  const candles = validCandles();
  candles[4].low = 5;
  candles[10].low = 4.8;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  for (const level of result.liquidity.sellSideLiquidity) {
    assert.ok(Number.isFinite(level.price) && level.price > 0);
    assert.ok(Number.isInteger(level.index));
    assert.ok(level.index >= 0 && level.index < candles.length - 2);
  }
  console.log("Test 56 passed");
}

// TEST 57: Equal-high pools are reported in chronological first-touch order.
{
  const candles = Array.from({ length: 19 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[3].high = 19;
  candles[7].high = 19.1;
  candles[11].high = 15;
  candles[15].high = 15.1;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(
    result.liquidity.equalHighs.map(pool => pool.firstIndex),
    [3, 11]
  );
  console.log("Test 57 passed");
}

// TEST 58: Equal-low pools are reported in chronological first-touch order.
{
  const candles = Array.from({ length: 19 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[3].low = 2;
  candles[7].low = 2.1;
  candles[11].low = 5;
  candles[15].low = 5.1;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(
    result.liquidity.equalLows.map(pool => pool.firstIndex),
    [3, 11]
  );
  console.log("Test 58 passed");
}

// TEST 59: ATR and reported equal-level tolerance remain finite and positive for valid volatile data.
{
  const candles = validCandles();
  candles[14] = { open: 11, high: 16, low: 7, close: 12 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Number.isFinite(result.statistics.atr));
  assert.ok(result.statistics.atr > 0);
  assert.ok(Number.isFinite(result.statistics.equalLevelTolerance));
  assert.ok(result.statistics.equalLevelTolerance > 0);
  console.log("Test 59 passed");
}

// TEST 60: A valid input with no confirmed swings returns empty level and sweep arrays.
{
  const candles = validCandles();
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(result.liquidity.buySideLiquidity, []);
  assert.deepStrictEqual(result.liquidity.sellSideLiquidity, []);
  assert.deepStrictEqual(result.liquidity.sweeps, []);
  assert.strictEqual(result.statistics.sweepsDetected, 0);
  console.log("Test 60 passed");
}

console.log("Liquidity tests 51-60 completed.");


// TEST 61: One equal-high pool produces one sweep event, not duplicate events for its member swings.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15;
  candles[14].high = 17;
  candles[14].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const matching = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" &&
    Math.abs(sweep.liquidityLevel - 15) <= result.statistics.equalLevelTolerance
  );
  assert.strictEqual(matching.length, 1);
  console.log("Test 61 passed");
}

// TEST 62: One equal-low pool produces one sweep event, not duplicate events for its member swings.
{
  const candles = validCandles();
  candles[4].low = 5;
  candles[10].low = 5;
  candles[14].low = 3;
  candles[14].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const matching = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" &&
    Math.abs(sweep.liquidityLevel - 5) <= result.statistics.equalLevelTolerance
  );
  assert.strictEqual(matching.length, 1);
  console.log("Test 62 passed");
}

// TEST 63: A sweep of an equal-high pool reports the pool's aggregate price exactly once.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15.2;
  candles[14].high = 17;
  candles[14].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const pool = result.liquidity.equalHighs[0];
  assert.ok(pool);
  const matching = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" &&
    sweep.liquidityLevel === pool.price
  );
  assert.strictEqual(matching.length, 1);
  console.log("Test 63 passed");
}

// TEST 64: A sweep of an equal-low pool reports the pool's aggregate price exactly once.
{
  const candles = validCandles();
  candles[4].low = 5;
  candles[10].low = 4.8;
  candles[14].low = 3;
  candles[14].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const pool = result.liquidity.equalLows[0];
  assert.ok(pool);
  const matching = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" &&
    sweep.liquidityLevel === pool.price
  );
  assert.strictEqual(matching.length, 1);
  console.log("Test 64 passed");
}

// TEST 65: ATR remains finite when large true-range values overflow a naive total sum.
{
  const candles = Array.from({ length: 15 }, () => ({
    open: 1,
    high: 1.7e308,
    low: 1e-100,
    close: 1
  }));
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 1.7e308);
  assert.strictEqual(Number.isFinite(result.statistics.equalLevelTolerance), true);
  console.log("Test 65 passed");
}

console.log("Liquidity tests 61-65 completed.");

// TEST 66: A three-touch equal-high pool generates exactly one sweep at its aggregate price.
{
  const candles = validCandles();
  candles[3].high = 15;
  candles[7].high = 15.1;
  candles[11].high = 15.2;
  candles[14].high = 17;
  candles[14].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const pool = result.liquidity.equalHighs[0];
  assert.ok(pool);
  const matching = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP"
  );
  assert.strictEqual(pool.touches, 3);
  assert.strictEqual(matching.length, 1);
  assert.ok(Math.abs(matching[0].liquidityLevel - pool.price) < 1e-12);
  console.log("Test 66 passed");
}

// TEST 67: A three-touch equal-low pool generates exactly one sweep at its aggregate price.
{
  const candles = validCandles();
  candles[3].low = 5;
  candles[7].low = 4.9;
  candles[11].low = 4.8;
  candles[14].low = 3;
  candles[14].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const pool = result.liquidity.equalLows[0];
  assert.ok(pool);
  const matching = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP"
  );
  assert.strictEqual(pool.touches, 3);
  assert.strictEqual(matching.length, 1);
  assert.ok(Math.abs(matching[0].liquidityLevel - pool.price) < 1e-12);
  console.log("Test 67 passed");
}

// TEST 68: Two distinct equal-high pools can both be swept independently by the latest candle.
{
  const candles = Array.from({ length: 19 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[3].high = 19;
  candles[7].high = 19.1;
  candles[11].high = 15;
  candles[15].high = 15.1;
  candles[18].high = 22;
  candles[18].close = 10;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 2);
  const sweptPrices = result.liquidity.sweeps
    .filter(sweep => sweep.type === "BEARISH_BSL_SWEEP")
    .map(sweep => sweep.liquidityLevel);
  assert.strictEqual(sweptPrices.length, 2);
  for (const pool of result.liquidity.equalHighs) {
    assert.strictEqual(
      sweptPrices.filter(price => Math.abs(price - pool.price) < 1e-12).length,
      1
    );
  }
  console.log("Test 68 passed");
}

// TEST 69: Two distinct equal-low pools can both be swept independently by the latest candle.
{
  const candles = Array.from({ length: 19 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[3].low = 2;
  candles[7].low = 2.1;
  candles[11].low = 5;
  candles[15].low = 4.9;
  candles[18].low = 1;
  candles[18].close = 10;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 2);
  const sweptPrices = result.liquidity.sweeps
    .filter(sweep => sweep.type === "BULLISH_SSL_SWEEP")
    .map(sweep => sweep.liquidityLevel);
  assert.strictEqual(sweptPrices.length, 2);
  for (const pool of result.liquidity.equalLows) {
    assert.strictEqual(
      sweptPrices.filter(price => Math.abs(price - pool.price) < 1e-12).length,
      1
    );
  }
  console.log("Test 69 passed");
}

// TEST 70: A separate single swing high remains independently sweepable beside an equal-high pool.
{
  const candles = Array.from({ length: 19 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[2].high = 19;
  candles[6].high = 15;
  candles[12].high = 15.1;
  candles[18].high = 22;
  candles[18].close = 10;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  const sweeps = result.liquidity.sweeps.filter(
    sweep => sweep.type === "BEARISH_BSL_SWEEP"
  );
  assert.strictEqual(sweeps.length, 2);
  assert.strictEqual(
    sweeps.some(sweep => Math.abs(sweep.liquidityLevel - 19) < 1e-12),
    true
  );
  assert.strictEqual(
    sweeps.some(sweep => Math.abs(sweep.liquidityLevel - result.liquidity.equalHighs[0].price) < 1e-12),
    true
  );
  console.log("Test 70 passed");
}

// TEST 71: A separate single swing low remains independently sweepable beside an equal-low pool.
{
  const candles = Array.from({ length: 19 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[2].low = 2;
  candles[6].low = 5;
  candles[12].low = 4.9;
  candles[18].low = 1;
  candles[18].close = 10;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  const sweeps = result.liquidity.sweeps.filter(
    sweep => sweep.type === "BULLISH_SSL_SWEEP"
  );
  assert.strictEqual(sweeps.length, 2);
  assert.strictEqual(
    sweeps.some(sweep => Math.abs(sweep.liquidityLevel - 2) < 1e-12),
    true
  );
  assert.strictEqual(
    sweeps.some(sweep => Math.abs(sweep.liquidityLevel - result.liquidity.equalLows[0].price) < 1e-12),
    true
  );
  console.log("Test 71 passed");
}

console.log("Liquidity tests 66-71 completed.");

// TEST 72: An equal-high pool's public buy-side level preserves its aggregate metadata.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15.2;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const pool = result.liquidity.equalHighs[0];
  const publicLevel = result.liquidity.buySideLiquidity.find(
    level => level.type === "EQUAL_HIGHS_BSL"
  );
  assert.ok(pool);
  assert.ok(publicLevel);
  assert.strictEqual(publicLevel.price, pool.price);
  assert.strictEqual(publicLevel.touches, pool.touches);
  assert.strictEqual(publicLevel.index, pool.lastIndex);
  console.log("Test 72 passed");
}

// TEST 73: An equal-low pool's public sell-side level preserves its aggregate metadata.
{
  const candles = validCandles();
  candles[4].low = 5;
  candles[10].low = 4.8;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const pool = result.liquidity.equalLows[0];
  const publicLevel = result.liquidity.sellSideLiquidity.find(
    level => level.type === "EQUAL_LOWS_SSL"
  );
  assert.ok(pool);
  assert.ok(publicLevel);
  assert.strictEqual(publicLevel.price, pool.price);
  assert.strictEqual(publicLevel.touches, pool.touches);
  assert.strictEqual(publicLevel.index, pool.lastIndex);
  console.log("Test 73 passed");
}

// TEST 74: An equal-high pool is not swept if the previous candle already closed above its aggregate level.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15.2;
  candles[13].high = 17;
  candles[13].close = 16;
  candles[14].high = 18;
  candles[14].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const pool = result.liquidity.equalHighs[0];
  assert.ok(pool);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - pool.price) < 1e-12
    ),
    false
  );
  console.log("Test 74 passed");
}

// TEST 75: An equal-low pool is not swept if the previous candle already closed below its aggregate level.
{
  const candles = validCandles();
  candles[4].low = 5;
  candles[10].low = 4.8;
  candles[13].low = 3;
  candles[13].close = 4;
  candles[14].low = 2;
  candles[14].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const pool = result.liquidity.equalLows[0];
  assert.ok(pool);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - pool.price) < 1e-12
    ),
    false
  );
  console.log("Test 75 passed");
}

// TEST 76: An equal-high pool is not swept when the latest candle closes above the aggregate level.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15.2;
  candles[14].high = 18;
  candles[14].close = 16;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const pool = result.liquidity.equalHighs[0];
  assert.ok(pool);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - pool.price) < 1e-12
    ),
    false
  );
  console.log("Test 76 passed");
}

// TEST 77: An equal-low pool is not swept when the latest candle closes below the aggregate level.
{
  const candles = validCandles();
  candles[4].low = 5;
  candles[10].low = 4.8;
  candles[14].low = 2;
  candles[14].close = 4;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const pool = result.liquidity.equalLows[0];
  assert.ok(pool);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - pool.price) < 1e-12
    ),
    false
  );
  console.log("Test 77 passed");
}

console.log("Liquidity tests 72-77 completed.");


// TEST 78: A buy-side level breached and closed above earlier is not reported as a fresh sweep later.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[10].high = 17;
  candles[10].close = 16;
  candles[13].high = 16;
  candles[13].close = 14;
  candles[14].high = 18;
  candles[14].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - 15) < 1e-12
    ),
    false
  );
  console.log("Test 78 passed");
}

// TEST 79: A sell-side level breached and closed below earlier is not reported as a fresh sweep later.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[10].low = 3;
  candles[10].close = 4;
  candles[13].low = 5;
  candles[13].close = 6;
  candles[14].low = 2;
  candles[14].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - 5) < 1e-12
    ),
    false
  );
  console.log("Test 79 passed");
}

console.log("Liquidity tests 78-79 completed.");


// TEST 80: A historical buy-side wick through a swing level consumes it even when price closes back below.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[10].high = 17;
  candles[10].close = 14;
  candles[14].high = 18;
  candles[14].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - 15) < 1e-12
    ),
    false
  );
  console.log("Test 80 passed");
}

// TEST 81: A historical sell-side wick through a swing level consumes it even when price closes back above.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[10].low = 3;
  candles[10].close = 6;
  candles[14].low = 2;
  candles[14].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - 5) < 1e-12
    ),
    false
  );
  console.log("Test 81 passed");
}

console.log("Liquidity tests 80-81 completed.");


// TEST 82: A historical wick consumes an equal-high pool after its final touch, even if price closes back below.
{
  const candles = Array.from({ length: 19 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[3].high = 15;
  candles[7].high = 15.1;
  candles[11].high = 17;
  candles[18].high = 18;
  candles[18].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  const pool = result.liquidity.equalHighs[0];
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - pool.price) < 1e-12
    ),
    false
  );
  console.log("Test 82 passed");
}

// TEST 83: A historical wick consumes an equal-low pool after its final touch, even if price closes back above.
{
  const candles = Array.from({ length: 19 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[3].low = 5;
  candles[7].low = 4.9;
  candles[11].low = 3;
  candles[18].low = 2;
  candles[18].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  const pool = result.liquidity.equalLows[0];
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - pool.price) < 1e-12
    ),
    false
  );
  console.log("Test 83 passed");
}

console.log("Liquidity tests 82-83 completed.");


// TEST 84: A wick between equal-high touches does not consume the pool before its final touch forms.
{
  const candles = Array.from({ length: 19 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[3].high = 15;
  candles[6].high = 17;
  candles[9].high = 15.1;
  candles[18].high = 18;
  candles[18].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  const pool = result.liquidity.equalHighs[0];
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - pool.price) < 1e-12
    ),
    true
  );
  console.log("Test 84 passed");
}

// TEST 85: A wick between equal-low touches does not consume the pool before its final touch forms.
{
  const candles = Array.from({ length: 19 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[3].low = 5;
  candles[6].low = 3;
  candles[9].low = 4.9;
  candles[18].low = 2;
  candles[18].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  const pool = result.liquidity.equalLows[0];
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - pool.price) < 1e-12
    ),
    true
  );
  console.log("Test 85 passed");
}

console.log("Liquidity tests 84-85 completed.");


// TEST 86: A buy-side wick exactly at the ATR sweep threshold is not enough to confirm a sweep.
{
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[20] = { open: 16, high: 21, low: 11, close: 16 };
  candles[21] = { open: 20, high: 26, low: 16, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 10);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - 25) < 1e-12
    ),
    false
  );
  console.log("Test 86 passed");
}

// TEST 87: A sell-side wick exactly at the ATR sweep threshold is not enough to confirm a sweep.
{
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[20] = { open: 14, high: 19, low: 9, close: 14 };
  candles[21] = { open: 9, high: 14, low: 4, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 10);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" &&
      Math.abs(sweep.liquidityLevel - 5) < 1e-12
    ),
    false
  );
  console.log("Test 87 passed");
}

// TEST 88: A historical buy-side wick exactly at the threshold does not consume a swing level.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10] = { open: 21, high: 26, low: 16, close: 21 };
  candles[11] = { open: 21, high: 26, low: 16, close: 21 };
  candles[28] = { open: 16.1, high: 21.1, low: 11.1, close: 16.1 };
  candles[28] = { open: 16.1, high: 21.1, low: 11.1, close: 16.1 };
  candles[29] = { open: 20, high: 26.1, low: 16.1, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 10);
  assert.strictEqual(
    result.liquidity.buySideLiquidity.some(level =>
      level.type === "BSL" && level.price === 25
    ),
    true
  );
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
    ),
    true
  );
  console.log("Test 88 passed");
}

// TEST 89: A historical sell-side wick exactly at the threshold does not consume a swing level.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[10] = { open: 9, high: 14, low: 4, close: 9 };
  candles[11] = { open: 9, high: 14, low: 4, close: 9 };
  candles[28] = { open: 13.9, high: 18.9, low: 8.9, close: 13.9 };
  candles[29] = { open: 9, high: 14, low: 3.9, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sellSideLiquidity.some(level =>
      level.type === "SSL" && level.price === 5
    ),
    true
  );
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
    ),
    true
  );
  console.log("Test 89 passed");
}

// TEST 90: A historical buy-side wick just beyond the ATR threshold consumes the swing level.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10] = { open: 21.1, high: 26.1, low: 16.1, close: 21.1 };
  candles[11] = { open: 22, high: 27, low: 17, close: 22 };
  candles[12] = { open: 23, high: 28, low: 18, close: 23 };
  candles[13] = { open: 24, high: 29, low: 19, close: 24 };
  candles[28] = { open: 17, high: 22, low: 12, close: 17 };
  candles[29] = { open: 20, high: 27, low: 17, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 10);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
    ),
    false
  );
  console.log("Test 90 passed");
}

// TEST 91: A historical sell-side wick just beyond the ATR threshold consumes the swing level.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[10] = { open: 8.9, high: 18.9, low: 3.9, close: 8.9 };
  candles[11] = { open: 8, high: 18, low: 3, close: 8 };
  candles[12] = { open: 7, high: 17, low: 2, close: 7 };
  candles[13] = { open: 6, high: 16, low: 1, close: 6 };
  candles[28] = { open: 13, high: 18, low: 8, close: 13 };
  candles[29] = { open: 9, high: 14, low: 3, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
    ),
    false
  );
  console.log("Test 91 passed");
}

// TEST 92: A buy-side excursion before a later swing high forms does not consume that future level.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[4].high = 27;
  candles[9].high = 25;
  candles[29] = { open: 20, high: 26.1, low: 16.1, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.buySideLiquidity.some(level =>
      level.type === "BSL" && level.price === 25 && level.index === 9
    ),
    true
  );
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
    ),
    true
  );
  console.log("Test 92 passed");
}

// TEST 93: A sell-side excursion before a later swing low forms does not consume that future level.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[4].low = 3;
  candles[9].low = 5;
  candles[29] = { open: 9, high: 14, low: 3.9, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sellSideLiquidity.some(level =>
      level.type === "SSL" && level.price === 5 && level.index === 9
    ),
    true
  );
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
    ),
    true
  );
  console.log("Test 93 passed");
}

// TEST 94: Historical buy-side consumption does not suppress an independent sell-side sweep.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10].low = 5;
  candles[20] = { open: 22, high: 27, low: 17, close: 22 };
  candles[28] = { open: 14, high: 19, low: 9, close: 14 };
  candles[29] = { open: 9, high: 14, low: 3.5, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
    ),
    false
  );
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
    ),
    true
  );
  console.log("Test 94 passed");
}

// TEST 95: Historical sell-side consumption does not suppress an independent buy-side sweep.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10].low = 5;
  candles[20] = { open: 8, high: 18, low: 3, close: 8 };
  candles[28] = { open: 16, high: 21, low: 11, close: 16 };
  candles[29] = { open: 20, high: 26.5, low: 16, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
    ),
    false
  );
  assert.strictEqual(
    result.liquidity.sweeps.some(sweep =>
      sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
    ),
    true
  );
  console.log("Test 95 passed");
}

console.log("Liquidity tests 86-95 completed.");


// TEST 96: Consuming one buy-side swing level does not suppress a separate higher buy-side level.
{
  const candles = Array.from({ length: 30 }, () => ({ open: 15, high: 20, low: 10, close: 15 }));
  candles[6].high = 25;
  candles[16].high = 30;
  candles[20] = { open: 22, high: 27, low: 17, close: 22 };
  candles[29] = { open: 29, high: 33, low: 24, close: 29 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep => sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25), false);
  assert.strictEqual(result.liquidity.sweeps.some(sweep => sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 30), true);
  console.log("Test 96 passed");
}

// TEST 97: Consuming one sell-side swing level does not suppress a separate lower sell-side level.
{
  const candles = Array.from({ length: 30 }, () => ({ open: 15, high: 20, low: 10, close: 15 }));
  candles[6].low = 5;
  candles[16].low = 2.5;
  candles[20] = { open: 8, high: 18, low: 3.5, close: 8 };
  candles[21].low = 3.5;
  candles[29] = { open: 3, high: 9, low: 0.4, close: 3 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep => sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5), false);
  assert.strictEqual(result.liquidity.sweeps.some(sweep => sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 2.5), true);
  console.log("Test 97 passed");
}

// TEST 98: Consuming an equal-high pool does not suppress a separate higher buy-side swing level.
{
  const candles = Array.from({ length: 30 }, () => ({ open: 15, high: 20, low: 10, close: 15 }));
  candles[6].high = 25;
  candles[10].high = 25;
  candles[16].high = 30;
  candles[20] = { open: 22, high: 27, low: 17, close: 22 };
  candles[29] = { open: 29, high: 33, low: 24, close: 29 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  const poolPrice = result.liquidity.equalHighs[0].price;
  assert.strictEqual(result.liquidity.sweeps.some(sweep => sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === poolPrice), false);
  assert.strictEqual(result.liquidity.sweeps.some(sweep => sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 30), true);
  console.log("Test 98 passed");
}

// TEST 99: Consuming an equal-low pool does not suppress a separate lower sell-side swing level.
{
  const candles = Array.from({ length: 30 }, () => ({ open: 15, high: 20, low: 10, close: 15 }));
  candles[6].low = 5;
  candles[10].low = 5;
  candles[16].low = 2.5;
  candles[20] = { open: 8, high: 18, low: 3.5, close: 8 };
  candles[21].low = 3.5;
  candles[29] = { open: 3, high: 9, low: 0.4, close: 3 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  const poolPrice = result.liquidity.equalLows[0].price;
  assert.strictEqual(result.liquidity.sweeps.some(sweep => sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === poolPrice), false);
  assert.strictEqual(result.liquidity.sweeps.some(sweep => sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 2.5), true);
  console.log("Test 99 passed");
}

// TEST 100: Equal-high grouping compares a new touch with the updated group average.
{
  const candles = Array.from({ length: 40 }, () => ({ open: 10, high: 12, low: 8, close: 10 }));
  candles[4].high = 15;
  candles[8].high = 15.35;
  candles[12].high = 15.55;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 3);
  assert.ok(Math.abs(result.liquidity.equalHighs[0].price - 15.3) < 1e-12);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.4);
  console.log("Test 100 passed");
}

// TEST 101: Equal-low grouping compares a new touch with the updated group average.
{
  const candles = Array.from({ length: 40 }, () => ({ open: 10, high: 12, low: 8, close: 10 }));
  candles[4].low = 5;
  candles[8].low = 4.65;
  candles[12].low = 4.45;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 3);
  assert.ok(Math.abs(result.liquidity.equalLows[0].price - 4.7) < 1e-12);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.4);
  console.log("Test 101 passed");
}

// TEST 102: A high outside the updated equal-high average tolerance remains an independent swing level.
{
  const candles = Array.from({ length: 40 }, () => ({ open: 10, high: 12, low: 8, close: 10 }));
  candles[4].high = 15;
  candles[8].high = 15.35;
  candles[12].high = 15.6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 2);
  assert.ok(Math.abs(result.liquidity.equalHighs[0].price - 15.175) < 1e-12);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level => level.type === "BSL" && level.price === 15.6 && level.index === 12), true);
  console.log("Test 102 passed");
}

// TEST 103: A low outside the updated equal-low average tolerance remains an independent swing level.
{
  const candles = Array.from({ length: 40 }, () => ({ open: 10, high: 12, low: 8, close: 10 }));
  candles[4].low = 5;
  candles[8].low = 4.65;
  candles[12].low = 4.4;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 2);
  assert.ok(Math.abs(result.liquidity.equalLows[0].price - 4.825) < 1e-12);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level => level.type === "SSL" && level.price === 4.4 && level.index === 12), true);
  console.log("Test 103 passed");
}

// TEST 104: Buy-side level and pool statistics reconcile with the returned public levels.
{
  const candles = Array.from({ length: 30 }, () => ({ open: 10, high: 12, low: 8, close: 10 }));
  candles[4].high = 15;
  candles[8].high = 15.1;
  candles[14].high = 19;
  candles[20].high = 22;
  candles[24].high = 22.1;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.length, result.statistics.swingHighsFound + result.statistics.equalHighPools);
  assert.strictEqual(result.statistics.equalHighPools, result.liquidity.equalHighs.length);
  console.log("Test 104 passed");
}

// TEST 105: Sell-side level and pool statistics reconcile with the returned public levels.
{
  const candles = Array.from({ length: 30 }, () => ({ open: 10, high: 12, low: 8, close: 10 }));
  candles[4].low = 5;
  candles[8].low = 4.9;
  candles[14].low = 2;
  candles[20].low = 1.5;
  candles[24].low = 1.4;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.length, result.statistics.swingLowsFound + result.statistics.equalLowPools);
  assert.strictEqual(result.statistics.equalLowPools, result.liquidity.equalLows.length);
  console.log("Test 105 passed");
}

console.log("Liquidity tests 96-105 completed.");


// TEST 106: An equal-high pool and a separate swing high can both be swept by the same completed candle.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10].high = 25;
  candles[16].high = 22;
  candles[29] = { open: 27, high: 29, low: 17, close: 21 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  const poolPrice = result.liquidity.equalHighs[0].price;
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === poolPrice
  ), true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 22
  ), true);
  assert.strictEqual(result.statistics.sweepsDetected, 2);
  console.log("Test 106 passed");
}

// TEST 107: An equal-low pool and a separate swing low can both be swept by the same completed candle.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[10].low = 5;
  candles[16].low = 7;
  candles[29] = { open: 8, high: 12, low: 1, close: 8 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  const poolPrice = result.liquidity.equalLows[0].price;
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === poolPrice
  ), true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 7
  ), true);
  assert.strictEqual(result.statistics.sweepsDetected, 2);
  console.log("Test 107 passed");
}

// TEST 108: The earliest eligible candle index can form a confirmed swing high.
{
  const candles = validCandles();
  candles[2].high = 15;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 2 && level.price === 15
  ), true);
  console.log("Test 108 passed");
}

// TEST 109: The latest eligible candle index can form a confirmed swing high.
{
  const candles = validCandles();
  candles[candles.length - 3].high = 16;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === candles.length - 3 && level.price === 16
  ), true);
  console.log("Test 109 passed");
}

// TEST 110: The earliest eligible candle index can form a confirmed swing low.
{
  const candles = validCandles();
  candles[2].low = 5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 2 && level.price === 5
  ), true);
  console.log("Test 110 passed");
}

// TEST 111: The latest eligible candle index can form a confirmed swing low.
{
  const candles = validCandles();
  candles[candles.length - 3].low = 4;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === candles.length - 3 && level.price === 4
  ), true);
  console.log("Test 111 passed");
}

// TEST 112: A candidate high equal to its outer-left comparison candle is not a swing high.
{
  const candles = validCandles();
  candles[7].high = 15;
  candles[5].high = 15;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 7
  ), false);
  console.log("Test 112 passed");
}

// TEST 113: A candidate high equal to its outer-right comparison candle is not a swing high.
{
  const candles = validCandles();
  candles[7].high = 15;
  candles[9].high = 15;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 7
  ), false);
  console.log("Test 113 passed");
}

// TEST 114: A candidate low equal to its outer-left comparison candle is not a swing low.
{
  const candles = validCandles();
  candles[7].low = 5;
  candles[5].low = 5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 7
  ), false);
  console.log("Test 114 passed");
}

// TEST 115: A candidate low equal to its outer-right comparison candle is not a swing low.
{
  const candles = validCandles();
  candles[7].low = 5;
  candles[9].low = 5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 7
  ), false);
  console.log("Test 115 passed");
}

console.log("Liquidity tests 106-115 completed.");


// TEST 116: ATR includes a gap down from the previous candle's close.
{
  const candles = validCandles();
  candles[14] = { open: 5, high: 6, low: 4, close: 5 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - (4 + 2 / 14)) < 1e-12);
  console.log("Test 116 passed");
}

// TEST 117: Equal highs exactly one ATR tolerance apart are grouped inclusively.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12, low: 7, close: 10
  }));
  candles[4].high = 15;
  candles[10].high = 15.5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 5);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.5);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 2);
  assert.strictEqual(result.liquidity.equalHighs[0].price, 15.25);
  console.log("Test 117 passed");
}

// TEST 118: Equal lows exactly one ATR tolerance apart are grouped inclusively.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12, low: 7, close: 10
  }));
  candles[4].low = 5;
  candles[10].low = 4.5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 5);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.5);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 2);
  assert.strictEqual(result.liquidity.equalLows[0].price, 4.75);
  console.log("Test 118 passed");
}

// TEST 119: Equal highs just beyond the ATR tolerance remain separate levels.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12, low: 7, close: 10
  }));
  candles[4].high = 15;
  candles[10].high = 15.5001;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.5);
  assert.strictEqual(result.liquidity.equalHighs.length, 0);
  assert.strictEqual(result.liquidity.buySideLiquidity.filter(level =>
    level.type === "BSL"
  ).length, 2);
  console.log("Test 119 passed");
}

// TEST 120: Equal lows just beyond the ATR tolerance remain separate levels.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12, low: 7, close: 10
  }));
  candles[4].low = 5;
  candles[10].low = 4.4999;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.5);
  assert.strictEqual(result.liquidity.equalLows.length, 0);
  assert.strictEqual(result.liquidity.sellSideLiquidity.filter(level =>
    level.type === "SSL"
  ).length, 2);
  console.log("Test 120 passed");
}

// TEST 121: One outside-bar candle can qualify as both a confirmed swing high and swing low.
{
  const candles = validCandles();
  candles[7].high = 20;
  candles[7].low = 2;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 7 && level.price === 20
  ), true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 7 && level.price === 2
  ), true);
  console.log("Test 121 passed");
}

// TEST 122: Equality with an outer comparison candle prevents outside-bar swing confirmation.
{
  const candles = validCandles();
  candles[7].high = 20;
  candles[7].low = 2;
  candles[5].high = 20;
  candles[9].low = 2;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 7
  ), false);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 7
  ), false);
  console.log("Test 122 passed");
}

// TEST 123: Candles without optional datetime fields remain valid and can form swing levels.
{
  const candles = validCandles().map(({ open, high, low, close }) => ({
    open, high, low, close
  }));
  candles[7].high = 18;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 7 && level.price === 18
  ), true);
  console.log("Test 123 passed");
}

// TEST 124: Explicit null datetime metadata does not invalidate otherwise valid candles.
{
  const candles = validCandles().map(candle => ({
    ...candle,
    datetime: null
  }));
  candles[7].low = 3;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 7 && level.price === 3
  ), true);
  console.log("Test 124 passed");
}

// TEST 125: Unrelated provider metadata does not change the liquidity analysis.
{
  const candles = validCandles();
  candles[7].high = 18;
  const decoratedCandles = candles.map((candle, index) => ({
    ...candle,
    volume: index * 100,
    provider: "test-provider",
    metadata: { sourceIndex: index }
  }));
  const baseline = analyzeLiquidity(candles);
  const decorated = analyzeLiquidity(decoratedCandles);
  assert.strictEqual(baseline.success, true);
  assert.deepStrictEqual(decorated, baseline);
  console.log("Test 125 passed");
}

console.log("Liquidity tests 116-125 completed.");


// TEST 126: The newest true-range gap-up is included in the 14-period ATR.
{
  const candles = Array.from({ length: 16 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[15] = { open: 20, high: 21, low: 19, close: 20 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - ((13 * 4 + 11) / 14)) < 1e-12);
  console.log("Test 126 passed");
}

// TEST 127: The newest true-range gap-down is included in the 14-period ATR.
{
  const candles = Array.from({ length: 16 }, () => ({
    open: 20, high: 22, low: 18, close: 20
  }));
  candles[15] = { open: 10, high: 11, low: 9, close: 10 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - ((13 * 4 + 11) / 14)) < 1e-12);
  console.log("Test 127 passed");
}

// TEST 128: Multiple independent buy-side levels are returned in chronological swing order.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].high = 18;
  candles[12].high = 16;
  candles[20].high = 19;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const levels = result.liquidity.buySideLiquidity.filter(level => level.type === "BSL");
  assert.deepStrictEqual(levels.map(level => level.index), [5, 12, 20]);
  console.log("Test 128 passed");
}

// TEST 129: Multiple independent sell-side levels are returned in chronological swing order.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].low = 3;
  candles[12].low = 4;
  candles[20].low = 2;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const levels = result.liquidity.sellSideLiquidity.filter(level => level.type === "SSL");
  assert.deepStrictEqual(levels.map(level => level.index), [5, 12, 20]);
  console.log("Test 129 passed");
}

// TEST 130: Every independent buy-side level price matches the high of its source candle.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].high = 17;
  candles[11].high = 15;
  candles[19].high = 20;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const levels = result.liquidity.buySideLiquidity.filter(level => level.type === "BSL");
  assert.strictEqual(levels.length, 3);
  for (const level of levels) {
    assert.strictEqual(level.price, candles[level.index].high);
  }
  console.log("Test 130 passed");
}

// TEST 131: Every independent sell-side level price matches the low of its source candle.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].low = 3;
  candles[11].low = 5;
  candles[19].low = 2;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const levels = result.liquidity.sellSideLiquidity.filter(level => level.type === "SSL");
  assert.strictEqual(levels.length, 3);
  for (const level of levels) {
    assert.strictEqual(level.price, candles[level.index].low);
  }
  console.log("Test 131 passed");
}

// TEST 132: An equal-high pool's first and last indices point to its actual source swing highs.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].high = 16;
  candles[12].high = 16.2;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  const pool = result.liquidity.equalHighs[0];
  assert.strictEqual(pool.firstIndex, 4);
  assert.strictEqual(pool.lastIndex, 12);
  assert.strictEqual(candles[pool.firstIndex].high, 16);
  assert.strictEqual(candles[pool.lastIndex].high, 16.2);
  console.log("Test 132 passed");
}

// TEST 133: An equal-low pool's first and last indices point to its actual source swing lows.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].low = 4;
  candles[12].low = 3.8;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  const pool = result.liquidity.equalLows[0];
  assert.strictEqual(pool.firstIndex, 4);
  assert.strictEqual(pool.lastIndex, 12);
  assert.strictEqual(candles[pool.firstIndex].low, 4);
  assert.strictEqual(candles[pool.lastIndex].low, 3.8);
  console.log("Test 133 passed");
}

// TEST 134: Equal-high pool price equals the arithmetic mean of all confirmed source swing highs.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].high = 16;
  candles[12].high = 16.2;
  candles[20].high = 15.9;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 3);
  assert.ok(Math.abs(result.liquidity.equalHighs[0].price - ((16 + 16.2 + 15.9) / 3)) < 1e-12);
  console.log("Test 134 passed");
}

// TEST 135: Equal-low pool price equals the arithmetic mean of all confirmed source swing lows.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].low = 4;
  candles[12].low = 3.8;
  candles[20].low = 4.1;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 3);
  assert.ok(Math.abs(result.liquidity.equalLows[0].price - ((4 + 3.8 + 4.1) / 3)) < 1e-12);
  console.log("Test 135 passed");
}

console.log("Liquidity tests 126-135 completed.");


// TEST 136: Multiplying all OHLC prices by ten preserves confirmed buy-side swing indices.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].high = 18;
  candles[12].high = 16;
  const scaled = candles.map(candle => Object.fromEntries(
    Object.entries(candle).map(([key, value]) => [key, value * 10])
  ));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  assert.deepStrictEqual(
    transformed.liquidity.buySideLiquidity.map(level => level.index),
    baseline.liquidity.buySideLiquidity.map(level => level.index)
  );
  assert.ok(Math.abs(transformed.statistics.atr - baseline.statistics.atr * 10) < 1e-10);
  assert.ok(Math.abs(transformed.statistics.equalLevelTolerance - baseline.statistics.equalLevelTolerance * 10) < 1e-10);
  console.log("Test 136 passed");
}

// TEST 137: Multiplying all OHLC prices by ten preserves confirmed sell-side swing indices.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].low = 3;
  candles[12].low = 4;
  const scaled = candles.map(candle => Object.fromEntries(
    Object.entries(candle).map(([key, value]) => [key, value * 10])
  ));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  assert.deepStrictEqual(
    transformed.liquidity.sellSideLiquidity.map(level => level.index),
    baseline.liquidity.sellSideLiquidity.map(level => level.index)
  );
  assert.ok(Math.abs(transformed.statistics.atr - baseline.statistics.atr * 10) < 1e-10);
  assert.ok(Math.abs(transformed.statistics.equalLevelTolerance - baseline.statistics.equalLevelTolerance * 10) < 1e-10);
  console.log("Test 137 passed");
}

// TEST 138: Adding a constant price offset preserves buy-side swing indices and ATR.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].high = 18;
  candles[12].high = 16;
  const shifted = candles.map(candle => ({
    open: candle.open + 100,
    high: candle.high + 100,
    low: candle.low + 100,
    close: candle.close + 100
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(shifted);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  assert.deepStrictEqual(
    transformed.liquidity.buySideLiquidity.map(level => level.index),
    baseline.liquidity.buySideLiquidity.map(level => level.index)
  );
  assert.strictEqual(transformed.statistics.atr, baseline.statistics.atr);
  assert.strictEqual(transformed.statistics.equalLevelTolerance, baseline.statistics.equalLevelTolerance);
  console.log("Test 138 passed");
}

// TEST 139: Adding a constant price offset preserves sell-side swing indices and ATR.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].low = 3;
  candles[12].low = 4;
  const shifted = candles.map(candle => ({
    open: candle.open + 100,
    high: candle.high + 100,
    low: candle.low + 100,
    close: candle.close + 100
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(shifted);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  assert.deepStrictEqual(
    transformed.liquidity.sellSideLiquidity.map(level => level.index),
    baseline.liquidity.sellSideLiquidity.map(level => level.index)
  );
  assert.strictEqual(transformed.statistics.atr, baseline.statistics.atr);
  assert.strictEqual(transformed.statistics.equalLevelTolerance, baseline.statistics.equalLevelTolerance);
  console.log("Test 139 passed");
}

// TEST 140: Scaling all prices preserves a confirmed bearish sweep and scales its liquidity price.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[14].high = 17;
  candles[14].close = 14;
  const scaled = candles.map(candle => ({
    ...candle,
    open: candle.open * 10,
    high: candle.high * 10,
    low: candle.low * 10,
    close: candle.close * 10
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  const originalSweep = baseline.liquidity.sweeps.find(sweep => sweep.type === "BEARISH_BSL_SWEEP");
  const scaledSweep = transformed.liquidity.sweeps.find(sweep => sweep.type === "BEARISH_BSL_SWEEP");
  assert.ok(originalSweep);
  assert.ok(scaledSweep);
  assert.strictEqual(scaledSweep.liquidityLevel, originalSweep.liquidityLevel * 10);
  assert.strictEqual(scaledSweep.sweepHigh, originalSweep.sweepHigh * 10);
  assert.strictEqual(scaledSweep.close, originalSweep.close * 10);
  console.log("Test 140 passed");
}

// TEST 141: Scaling all prices preserves a confirmed bullish sweep and scales its liquidity price.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[14].low = 3;
  candles[14].close = 6;
  const scaled = candles.map(candle => ({
    ...candle,
    open: candle.open * 10,
    high: candle.high * 10,
    low: candle.low * 10,
    close: candle.close * 10
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  const originalSweep = baseline.liquidity.sweeps.find(sweep => sweep.type === "BULLISH_SSL_SWEEP");
  const scaledSweep = transformed.liquidity.sweeps.find(sweep => sweep.type === "BULLISH_SSL_SWEEP");
  assert.ok(originalSweep);
  assert.ok(scaledSweep);
  assert.strictEqual(scaledSweep.liquidityLevel, originalSweep.liquidityLevel * 10);
  assert.strictEqual(scaledSweep.sweepLow, originalSweep.sweepLow * 10);
  assert.strictEqual(scaledSweep.close, originalSweep.close * 10);
  console.log("Test 141 passed");
}

// TEST 142: Adding a constant offset preserves a confirmed bearish sweep and shifts its price fields.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[14].high = 17;
  candles[14].close = 14;
  const shifted = candles.map(candle => ({
    ...candle,
    open: candle.open + 100,
    high: candle.high + 100,
    low: candle.low + 100,
    close: candle.close + 100
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(shifted);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  const originalSweep = baseline.liquidity.sweeps.find(sweep => sweep.type === "BEARISH_BSL_SWEEP");
  const shiftedSweep = transformed.liquidity.sweeps.find(sweep => sweep.type === "BEARISH_BSL_SWEEP");
  assert.ok(originalSweep);
  assert.ok(shiftedSweep);
  assert.strictEqual(shiftedSweep.liquidityLevel, originalSweep.liquidityLevel + 100);
  assert.strictEqual(shiftedSweep.sweepHigh, originalSweep.sweepHigh + 100);
  assert.strictEqual(shiftedSweep.close, originalSweep.close + 100);
  console.log("Test 142 passed");
}

// TEST 143: Adding a constant offset preserves a confirmed bullish sweep and shifts its price fields.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[14].low = 3;
  candles[14].close = 6;
  const shifted = candles.map(candle => ({
    ...candle,
    open: candle.open + 100,
    high: candle.high + 100,
    low: candle.low + 100,
    close: candle.close + 100
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(shifted);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  const originalSweep = baseline.liquidity.sweeps.find(sweep => sweep.type === "BULLISH_SSL_SWEEP");
  const shiftedSweep = transformed.liquidity.sweeps.find(sweep => sweep.type === "BULLISH_SSL_SWEEP");
  assert.ok(originalSweep);
  assert.ok(shiftedSweep);
  assert.strictEqual(shiftedSweep.liquidityLevel, originalSweep.liquidityLevel + 100);
  assert.strictEqual(shiftedSweep.sweepLow, originalSweep.sweepLow + 100);
  assert.strictEqual(shiftedSweep.close, originalSweep.close + 100);
  console.log("Test 143 passed");
}

// TEST 144: A long valid candle history is analyzed without truncating the reported candle count.
{
  const candles = Array.from({ length: 500 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.candlesAnalyzed, 500);
  assert.strictEqual(result.statistics.atr, 4);
  assert.deepStrictEqual(result.liquidity.buySideLiquidity, []);
  assert.deepStrictEqual(result.liquidity.sellSideLiquidity, []);
  console.log("Test 144 passed");
}

// TEST 145: A long candle history still confirms a swing near the beginning and one near the end.
{
  const candles = Array.from({ length: 500 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[3].high = 18;
  candles[496].low = 3;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.candlesAnalyzed, 500);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 3 && level.price === 18
  ), true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 496 && level.price === 3
  ), true);
  console.log("Test 145 passed");
}

console.log("Liquidity tests 136-145 completed.");


// TEST 146: One completed candle can sweep two independent buy-side levels without duplicate events.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].high = 18;
  candles[12].high = 15;
  candles[29].high = 21;
  candles[29].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const sweeps = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP"
  );
  assert.deepStrictEqual(
    sweeps.map(sweep => sweep.liquidityLevel).sort((a, b) => a - b),
    [15, 18]
  );
  console.log("Test 146 passed");
}

// TEST 147: One completed candle can sweep two independent sell-side levels without duplicate events.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].low = 3;
  candles[12].low = 5;
  candles[29].low = 1;
  candles[29].close = 10;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const sweeps = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP"
  );
  assert.deepStrictEqual(
    sweeps.map(sweep => sweep.liquidityLevel).sort((a, b) => a - b),
    [3, 5]
  );
  console.log("Test 147 passed");
}

// TEST 148: A latest wick that reaches only the lower of two independent BSL levels sweeps only that level.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].high = 18;
  candles[12].high = 15;
  candles[29].high = 16;
  candles[29].close = 14;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const sweeps = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP"
  );
  assert.deepStrictEqual(sweeps.map(sweep => sweep.liquidityLevel), [15]);
  console.log("Test 148 passed");
}

// TEST 149: A latest wick that reaches only the higher of two independent SSL levels sweeps only that level.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].low = 3;
  candles[12].low = 5;
  candles[29].low = 4;
  candles[29].close = 6;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const sweeps = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP"
  );
  assert.deepStrictEqual(sweeps.map(sweep => sweep.liquidityLevel), [5]);
  console.log("Test 149 passed");
}

// TEST 150: A bearish reclaim below the higher BSL does not falsely sweep a lower BSL it closes above.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].high = 18;
  candles[12].high = 15;
  candles[29].high = 21;
  candles[29].close = 16;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const sweeps = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP"
  );
  assert.deepStrictEqual(sweeps.map(sweep => sweep.liquidityLevel), [18]);
  console.log("Test 150 passed");
}

// TEST 151: A bullish reclaim above the lower SSL does not falsely sweep a higher SSL it closes below.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].low = 3;
  candles[12].low = 5;
  candles[29].low = 1;
  candles[29].close = 4;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const sweeps = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP"
  );
  assert.deepStrictEqual(sweeps.map(sweep => sweep.liquidityLevel), [3]);
  console.log("Test 151 passed");
}

// TEST 152: A single latest candle can sweep multiple independent BSL and SSL levels together.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].high = 18;
  candles[12].high = 15;
  candles[7].low = 3;
  candles[19].low = 5;
  candles[29].high = 21;
  candles[29].low = 1;
  candles[29].close = 10;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const bearish = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP"
  );
  const bullish = result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP"
  );
  assert.deepStrictEqual(
    bearish.map(sweep => sweep.liquidityLevel).sort((a, b) => a - b),
    [15, 18]
  );
  assert.deepStrictEqual(
    bullish.map(sweep => sweep.liquidityLevel).sort((a, b) => a - b),
    [3, 5]
  );
  console.log("Test 152 passed");
}

// TEST 153: Sweep statistics exactly reconcile when one candle sweeps four independent liquidity levels.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].high = 18;
  candles[12].high = 15;
  candles[7].low = 3;
  candles[19].low = 5;
  candles[29].high = 21;
  candles[29].low = 1;
  candles[29].close = 10;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.length, 4);
  assert.strictEqual(result.statistics.sweepsDetected, 4);
  assert.strictEqual(
    new Set(result.liquidity.sweeps.map(sweep =>
      `${sweep.type}:${sweep.liquidityLevel}`
    )).size,
    4
  );
  console.log("Test 153 passed");
}

console.log("Liquidity tests 146-153 completed.");


// TEST 154: A buy-side swing level remains consumed by a qualifying historical wick older than the ATR lookback window.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10].high = 27;
  candles[10].close = 22;
  candles[38].close = 18;
  candles[39] = { open: 20, high: 28, low: 18, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 10);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), false);
  console.log("Test 154 passed");
}

// TEST 155: A sell-side swing level remains consumed by a qualifying historical wick older than the ATR lookback window.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[10].low = 3;
  candles[10].close = 8;
  candles[38].close = 12;
  candles[39] = { open: 10, high: 12, low: 2, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 10);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), false);
  console.log("Test 155 passed");
}

// TEST 156: An equal-high pool remains consumed by a qualifying wick long after its final touch and beyond the ATR lookback window.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[4].high = 25;
  candles[8].high = 25;
  candles[14].high = 27;
  candles[14].close = 22;
  candles[38].close = 18;
  candles[39] = { open: 20, high: 28, low: 18, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 10);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  const poolPrice = result.liquidity.equalHighs[0].price;
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === poolPrice
  ), false);
  console.log("Test 156 passed");
}

// TEST 157: An equal-low pool remains consumed by a qualifying wick long after its final touch and beyond the ATR lookback window.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[4].low = 5;
  candles[8].low = 5;
  candles[14].low = 3;
  candles[14].close = 8;
  candles[38].close = 12;
  candles[39] = { open: 10, high: 12, low: 2, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 10);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  const poolPrice = result.liquidity.equalLows[0].price;
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === poolPrice
  ), false);
  console.log("Test 157 passed");
}

console.log("Liquidity tests 154-157 completed.");


// TEST 158: Scaling all prices by 0.001 preserves confirmed buy-side swing indices and scales ATR.
{
  const candles = validCandles();
  candles[6].high = 15;
  const scaled = candles.map(candle => ({
    ...candle,
    open: candle.open * 0.001,
    high: candle.high * 0.001,
    low: candle.low * 0.001,
    close: candle.close * 0.001
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  assert.deepStrictEqual(
    transformed.liquidity.buySideLiquidity.map(level => level.index),
    baseline.liquidity.buySideLiquidity.map(level => level.index)
  );
  assert.ok(Math.abs(transformed.statistics.atr - baseline.statistics.atr * 0.001) < 1e-12);
  console.log("Test 158 passed");
}

// TEST 159: Scaling all prices by 0.001 preserves confirmed sell-side swing indices and scales ATR.
{
  const candles = validCandles();
  candles[6].low = 5;
  const scaled = candles.map(candle => ({
    ...candle,
    open: candle.open * 0.001,
    high: candle.high * 0.001,
    low: candle.low * 0.001,
    close: candle.close * 0.001
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  assert.deepStrictEqual(
    transformed.liquidity.sellSideLiquidity.map(level => level.index),
    baseline.liquidity.sellSideLiquidity.map(level => level.index)
  );
  assert.ok(Math.abs(transformed.statistics.atr - baseline.statistics.atr * 0.001) < 1e-12);
  console.log("Test 159 passed");
}

// TEST 160: Scaling all prices by 1000 preserves confirmed buy-side swing indices and scales ATR.
{
  const candles = validCandles();
  candles[6].high = 15;
  const scaled = candles.map(candle => ({
    ...candle,
    open: candle.open * 1000,
    high: candle.high * 1000,
    low: candle.low * 1000,
    close: candle.close * 1000
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  assert.deepStrictEqual(
    transformed.liquidity.buySideLiquidity.map(level => level.index),
    baseline.liquidity.buySideLiquidity.map(level => level.index)
  );
  assert.ok(Math.abs(transformed.statistics.atr - baseline.statistics.atr * 1000) < 1e-9);
  console.log("Test 160 passed");
}

// TEST 161: Scaling all prices by 1000 preserves confirmed sell-side swing indices and scales ATR.
{
  const candles = validCandles();
  candles[6].low = 5;
  const scaled = candles.map(candle => ({
    ...candle,
    open: candle.open * 1000,
    high: candle.high * 1000,
    low: candle.low * 1000,
    close: candle.close * 1000
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(transformed.success, true);
  assert.deepStrictEqual(
    transformed.liquidity.sellSideLiquidity.map(level => level.index),
    baseline.liquidity.sellSideLiquidity.map(level => level.index)
  );
  assert.ok(Math.abs(transformed.statistics.atr - baseline.statistics.atr * 1000) < 1e-9);
  console.log("Test 161 passed");
}

// TEST 162: A confirmed bearish sweep remains valid after prices are scaled by 0.001.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[14].high = 17;
  candles[14].close = 14;
  const scaled = candles.map(candle => ({
    ...candle,
    open: candle.open * 0.001,
    high: candle.high * 0.001,
    low: candle.low * 0.001,
    close: candle.close * 0.001
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  const originalSweep = baseline.liquidity.sweeps.find(sweep => sweep.type === "BEARISH_BSL_SWEEP");
  const scaledSweep = transformed.liquidity.sweeps.find(sweep => sweep.type === "BEARISH_BSL_SWEEP");
  assert.ok(originalSweep);
  assert.ok(scaledSweep);
  assert.ok(Math.abs(scaledSweep.liquidityLevel - originalSweep.liquidityLevel * 0.001) < 1e-12);
  assert.ok(Math.abs(scaledSweep.sweepHigh - originalSweep.sweepHigh * 0.001) < 1e-12);
  assert.ok(Math.abs(scaledSweep.close - originalSweep.close * 0.001) < 1e-12);
  console.log("Test 162 passed");
}

// TEST 163: A confirmed bullish sweep remains valid after prices are scaled by 0.001.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[14].low = 3;
  candles[14].close = 6;
  const scaled = candles.map(candle => ({
    ...candle,
    open: candle.open * 0.001,
    high: candle.high * 0.001,
    low: candle.low * 0.001,
    close: candle.close * 0.001
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  const originalSweep = baseline.liquidity.sweeps.find(sweep => sweep.type === "BULLISH_SSL_SWEEP");
  const scaledSweep = transformed.liquidity.sweeps.find(sweep => sweep.type === "BULLISH_SSL_SWEEP");
  assert.ok(originalSweep);
  assert.ok(scaledSweep);
  assert.ok(Math.abs(scaledSweep.liquidityLevel - originalSweep.liquidityLevel * 0.001) < 1e-12);
  assert.ok(Math.abs(scaledSweep.sweepLow - originalSweep.sweepLow * 0.001) < 1e-12);
  assert.ok(Math.abs(scaledSweep.close - originalSweep.close * 0.001) < 1e-12);
  console.log("Test 163 passed");
}

// TEST 164: A confirmed bearish sweep remains valid after prices are scaled by 1000.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[14].high = 17;
  candles[14].close = 14;
  const scaled = candles.map(candle => ({
    ...candle,
    open: candle.open * 1000,
    high: candle.high * 1000,
    low: candle.low * 1000,
    close: candle.close * 1000
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  const originalSweep = baseline.liquidity.sweeps.find(sweep => sweep.type === "BEARISH_BSL_SWEEP");
  const scaledSweep = transformed.liquidity.sweeps.find(sweep => sweep.type === "BEARISH_BSL_SWEEP");
  assert.ok(originalSweep);
  assert.ok(scaledSweep);
  assert.ok(Math.abs(scaledSweep.liquidityLevel - originalSweep.liquidityLevel * 1000) < 1e-9);
  assert.ok(Math.abs(scaledSweep.sweepHigh - originalSweep.sweepHigh * 1000) < 1e-9);
  assert.ok(Math.abs(scaledSweep.close - originalSweep.close * 1000) < 1e-9);
  console.log("Test 164 passed");
}

// TEST 165: A confirmed bullish sweep remains valid after prices are scaled by 1000.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[14].low = 3;
  candles[14].close = 6;
  const scaled = candles.map(candle => ({
    ...candle,
    open: candle.open * 1000,
    high: candle.high * 1000,
    low: candle.low * 1000,
    close: candle.close * 1000
  }));
  const baseline = analyzeLiquidity(candles);
  const transformed = analyzeLiquidity(scaled);
  const originalSweep = baseline.liquidity.sweeps.find(sweep => sweep.type === "BULLISH_SSL_SWEEP");
  const scaledSweep = transformed.liquidity.sweeps.find(sweep => sweep.type === "BULLISH_SSL_SWEEP");
  assert.ok(originalSweep);
  assert.ok(scaledSweep);
  assert.ok(Math.abs(scaledSweep.liquidityLevel - originalSweep.liquidityLevel * 1000) < 1e-9);
  assert.ok(Math.abs(scaledSweep.sweepLow - originalSweep.sweepLow * 1000) < 1e-9);
  assert.ok(Math.abs(scaledSweep.close - originalSweep.close * 1000) < 1e-9);
  console.log("Test 165 passed");
}

// TEST 166: Extremely small but finite positive prices still produce finite ATR and liquidity levels.
{
  const factor = 1e-100;
  const candles = validCandles().map(candle => ({
    ...candle,
    open: candle.open * factor,
    high: candle.high * factor,
    low: candle.low * factor,
    close: candle.close * factor
  }));
  candles[6].high = 15 * factor;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Number.isFinite(result.statistics.atr));
  assert.ok(result.statistics.atr > 0);
  assert.ok(Number.isFinite(result.statistics.equalLevelTolerance));
  assert.ok(result.liquidity.buySideLiquidity.some(level =>
    level.index === 6 && level.price === 15 * factor
  ));
  console.log("Test 166 passed");
}

// TEST 167: Very large but finite positive prices still produce finite ATR and liquidity levels.
{
  const factor = 1e100;
  const candles = validCandles().map(candle => ({
    ...candle,
    open: candle.open * factor,
    high: candle.high * factor,
    low: candle.low * factor,
    close: candle.close * factor
  }));
  candles[6].high = 15 * factor;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Number.isFinite(result.statistics.atr));
  assert.ok(result.statistics.atr > 0);
  assert.ok(Number.isFinite(result.statistics.equalLevelTolerance));
  assert.ok(result.liquidity.buySideLiquidity.some(level =>
    level.index === 6 && level.price === 15 * factor
  ));
  console.log("Test 167 passed");
}

console.log("Liquidity tests 158-167 completed.");


// TEST 168: Liquidity analysis does not mutate any input candle fields.
{
  const candles = validCandles();
  candles[6].high = 15;
  const before = JSON.stringify(candles);
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(JSON.stringify(candles), before);
  console.log("Test 168 passed");
}

// TEST 169: Frozen candle arrays and frozen candle records remain valid inputs.
{
  const candles = validCandles().map(candle => Object.freeze({ ...candle }));
  Object.freeze(candles);
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  assert.strictEqual(result.statistics.candlesAnalyzed, 15);
  console.log("Test 169 passed");
}

// TEST 170: Repeating analysis on unchanged input produces identical results.
{
  const candles = validCandles();
  candles[4].high = 15;
  candles[10].high = 15.2;
  candles[6].low = 5;
  const first = analyzeLiquidity(candles);
  const second = analyzeLiquidity(candles);
  assert.deepStrictEqual(second, first);
  console.log("Test 170 passed");
}

// TEST 171: Separate analysis calls return independent result objects and arrays.
{
  const candles = validCandles();
  candles[6].high = 15;
  const first = analyzeLiquidity(candles);
  const second = analyzeLiquidity(candles);
  assert.notStrictEqual(first, second);
  assert.notStrictEqual(first.liquidity, second.liquidity);
  assert.notStrictEqual(first.liquidity.buySideLiquidity, second.liquidity.buySideLiquidity);
  assert.notStrictEqual(first.statistics, second.statistics);
  console.log("Test 171 passed");
}

// TEST 172: Mutating a prior result cannot alter the next analysis of the same candles.
{
  const candles = validCandles();
  candles[6].high = 15;
  const first = analyzeLiquidity(candles);
  first.liquidity.buySideLiquidity[0].price = -999;
  first.liquidity.sweeps.push({ type: "FAKE_SWEEP" });
  first.statistics.atr = -1;
  const expectedAtr = analyzeLiquidity(candles).statistics.atr;
  const second = analyzeLiquidity(candles);
  assert.strictEqual(second.liquidity.buySideLiquidity[0].price, 15);
  assert.strictEqual(second.liquidity.sweeps.some(sweep => sweep.type === "FAKE_SWEEP"), false);
  assert.strictEqual(second.statistics.atr, expectedAtr);
  console.log("Test 172 passed");
}

// TEST 173: Duplicate datetime strings do not merge distinct price-based swing levels.
{
  const candles = validCandles().map(candle => ({
    ...candle,
    datetime: "2026-12-29T00:00:00Z"
  }));
  candles[4].high = 15;
  candles[10].high = 18;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.filter(level => level.type === "BSL").length, 2);
  assert.strictEqual(result.liquidity.equalHighs.length, 0);
  console.log("Test 173 passed");
}

// TEST 174: Missing datetime fields throughout the series do not change price-based ATR.
{
  const withDates = validCandles();
  const withoutDates = withDates.map(({ open, high, low, close }) => ({ open, high, low, close }));
  const datedResult = analyzeLiquidity(withDates);
  const undatedResult = analyzeLiquidity(withoutDates);
  assert.strictEqual(undatedResult.success, true);
  assert.strictEqual(undatedResult.statistics.atr, datedResult.statistics.atr);
  assert.deepStrictEqual(undatedResult.liquidity.buySideLiquidity, datedResult.liquidity.buySideLiquidity);
  assert.deepStrictEqual(undatedResult.liquidity.sellSideLiquidity, datedResult.liquidity.sellSideLiquidity);
  console.log("Test 174 passed");
}

// TEST 175: Additional provider metadata cannot change calculated ATR or sweep results.
{
  const base = validCandles();
  base[6].high = 15;
  base[14].high = 17;
  base[14].close = 14;
  const enriched = base.map((candle, index) => ({
    ...candle,
    symbol: "XAU/USD",
    provider: "fixture-provider",
    sourceIndex: index,
    volume: 12345
  }));
  const plainResult = analyzeLiquidity(base);
  const enrichedResult = analyzeLiquidity(enriched);
  assert.strictEqual(enrichedResult.success, true);
  assert.strictEqual(enrichedResult.statistics.atr, plainResult.statistics.atr);
  assert.deepStrictEqual(enrichedResult.liquidity.sweeps, plainResult.liquidity.sweeps);
  console.log("Test 175 passed");
}

// TEST 176: The latest completed candle snapshot is isolated from later input-object changes.
{
  const candles = validCandles();
  candles[14] = { open: 10, high: 14, low: 7, close: 9 };
  const result = analyzeLiquidity(candles);
  candles[14].high = 99;
  candles[14].low = 1;
  candles[14].close = 50;
  assert.deepStrictEqual(result.liquidity.latestCompletedCandle, {
    high: 14,
    low: 7,
    close: 9
  });
  console.log("Test 176 passed");
}

// TEST 177: Public swing and pool statistics reconcile with the returned liquidity collections.
{
  const candles = validCandles();
  candles[3].high = 15;
  candles[7].high = 15;
  candles[11].high = 15;
  candles[4].low = 5;
  candles[8].low = 5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.swingHighsFound, result.liquidity.buySideLiquidity.filter(level => level.type === "BSL").length);
  assert.strictEqual(result.statistics.swingLowsFound, result.liquidity.sellSideLiquidity.filter(level => level.type === "SSL").length);
  assert.strictEqual(result.statistics.equalHighPools, result.liquidity.equalHighs.length);
  assert.strictEqual(result.statistics.equalLowPools, result.liquidity.equalLows.length);
  assert.strictEqual(result.statistics.sweepsDetected, result.liquidity.sweeps.length);
  console.log("Test 177 passed");
}

console.log("Liquidity tests 168-177 completed.");


// TEST 178: A candle whose open equals its high is accepted as valid OHLC data.
{
  const candles = validCandles();
  candles[7].open = candles[7].high;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  assert.strictEqual(result.statistics.candlesAnalyzed, 15);
  assert.ok(Number.isFinite(result.statistics.atr));
  console.log("Test 178 passed");
}

// TEST 179: A candle whose open equals its low is accepted as valid OHLC data.
{
  const candles = validCandles();
  candles[7].open = candles[7].low;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  assert.strictEqual(result.statistics.candlesAnalyzed, 15);
  assert.ok(Number.isFinite(result.statistics.atr));
  console.log("Test 179 passed");
}

// TEST 180: A candle whose close equals its high is accepted as valid OHLC data.
{
  const candles = validCandles();
  candles[7].close = candles[7].high;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  assert.strictEqual(result.statistics.candlesAnalyzed, 15);
  assert.ok(Number.isFinite(result.statistics.atr));
  console.log("Test 180 passed");
}

// TEST 181: A candle whose close equals its low is accepted as valid OHLC data.
{
  const candles = validCandles();
  candles[7].close = candles[7].low;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  assert.strictEqual(result.statistics.candlesAnalyzed, 15);
  assert.ok(Number.isFinite(result.statistics.atr));
  console.log("Test 181 passed");
}

// TEST 182: A valid bearish candle may open at its high and close at its low.
{
  const candles = validCandles();
  candles[7].open = candles[7].high;
  candles[7].close = candles[7].low;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  assert.ok(Number.isFinite(result.statistics.atr));
  console.log("Test 182 passed");
}

// TEST 183: A valid bullish candle may open at its low and close at its high.
{
  const candles = validCandles();
  candles[7].open = candles[7].low;
  candles[7].close = candles[7].high;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  assert.ok(Number.isFinite(result.statistics.atr));
  console.log("Test 183 passed");
}

console.log("Liquidity tests 178-183 completed.");


// TEST 184: The first candle's high-low range is excluded because it has no previous close for true range.
{
  const candles = Array.from({ length: 15 }, () => ({
    open: 10,
    high: 12,
    low: 8,
    close: 10
  }));
  candles[0].high = 100;
  candles[0].low = 1;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 4);
  console.log("Test 184 passed");
}

// TEST 185: A zero true-range observation remains part of the 14-period ATR average.
{
  const candles = Array.from({ length: 15 }, () => ({
    open: 10,
    high: 12,
    low: 8,
    close: 10
  }));
  candles[1] = {
    open: 10,
    high: 10,
    low: 10,
    close: 10
  };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - (13 * 4 / 14)) < 1e-12);
  console.log("Test 185 passed");
}

console.log("Liquidity tests 184-185 completed.");


// TEST 186: Equal-high averaging remains finite when two valid swing prices are individually finite but their sum overflows.
{
  const candles = Array.from({ length: 15 }, () => ({
    open: 1.1e308,
    high: 1.11e308,
    low: 1.09e308,
    close: 1.1e308
  }));
  candles[4].high = 1.12e308;
  candles[10].high = 1.12e308;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(Number.isFinite(result.liquidity.equalHighs[0].price), true);
  assert.strictEqual(result.liquidity.equalHighs[0].price, 1.12e308);
  console.log("Test 186 passed");
}

// TEST 187: Equal-low averaging remains finite when two valid swing prices are individually finite but their sum overflows.
{
  const candles = Array.from({ length: 15 }, () => ({
    open: 1.1e308,
    high: 1.11e308,
    low: 1.09e308,
    close: 1.1e308
  }));
  candles[4].low = 1.08e308;
  candles[10].low = 1.08e308;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(Number.isFinite(result.liquidity.equalLows[0].price), true);
  assert.strictEqual(result.liquidity.equalLows[0].price, 1.08e308);
  console.log("Test 187 passed");
}

console.log("Liquidity tests 186-187 completed.");

// TEST 188: The earliest eligible candle can be confirmed as a swing high when two candles exist on each side.
{
  const candles = validCandles();
  candles[2].high = 15;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 2 && level.price === 15
  ), true);
  console.log("Test 188 passed");
}

// TEST 189: The latest eligible candle can be confirmed as a swing high with exactly two candles to its right.
{
  const candles = validCandles();
  candles[12].high = 15;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 12 && level.price === 15
  ), true);
  console.log("Test 189 passed");
}

// TEST 190: The earliest eligible candle can be confirmed as a swing low.
{
  const candles = validCandles();
  candles[2].low = 5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 2 && level.price === 5
  ), true);
  console.log("Test 190 passed");
}

// TEST 191: The latest eligible candle can be confirmed as a swing low with exactly two candles to its right.
{
  const candles = validCandles();
  candles[12].low = 5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 12 && level.price === 5
  ), true);
  console.log("Test 191 passed");
}

// TEST 192: Four nearby confirmed swing highs form one pool whose price is the arithmetic mean of all four touches.
{
  const candles = validCandles();
  [15, 15.1, 15.2, 15.3].forEach((price, index) => {
    candles[[3, 6, 9, 12][index]].high = price;
  });
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 4);
  assert.ok(Math.abs(result.liquidity.equalHighs[0].price - 15.15) < 1e-10);
  assert.strictEqual(result.liquidity.equalHighs[0].firstIndex, 3);
  assert.strictEqual(result.liquidity.equalHighs[0].lastIndex, 12);
  console.log("Test 192 passed");
}

// TEST 193: Four nearby confirmed swing lows form one pool whose price is the arithmetic mean of all four touches.
{
  const candles = validCandles();
  [5, 4.9, 4.8, 4.7].forEach((price, index) => {
    candles[[3, 6, 9, 12][index]].low = price;
  });
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 4);
  assert.ok(Math.abs(result.liquidity.equalLows[0].price - 4.85) < 1e-10);
  assert.strictEqual(result.liquidity.equalLows[0].firstIndex, 3);
  assert.strictEqual(result.liquidity.equalLows[0].lastIndex, 12);
  console.log("Test 193 passed");
}

// TEST 194: A single outside-bar candle can independently confirm both a swing high and a swing low.
{
  const candles = validCandles();
  candles[7].high = 15;
  candles[7].low = 5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 7 && level.price === 15
  ), true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 7 && level.price === 5
  ), true);
  console.log("Test 194 passed");
}

// TEST 195: A downward price gap contributes the distance from the previous close to ATR.
{
  const candles = validCandles();
  candles[14] = { open: 5, high: 6, low: 4, close: 5 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - (4 + 2 / 14)) < 1e-12);
  console.log("Test 195 passed");
}

// TEST 196: ATR remains finite when summing individually finite true ranges would overflow.
{
  const candles = Array.from({ length: 15 }, () => ({
    open: 1e307,
    high: 1.7e308,
    low: 1e307,
    close: 1e307
  }));
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 1.6e308);
  assert.strictEqual(Number.isFinite(result.statistics.equalLevelTolerance), true);
  console.log("Test 196 passed");
}

// TEST 197: Confirmed swing-high levels are returned in chronological candle-index order.
{
  const candles = validCandles();
  [3, 7, 11].forEach(index => {
    candles[index].high = 15;
  });
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  const indices = result.liquidity.buySideLiquidity
    .filter(level => level.type === "BSL")
    .map(level => level.index);
  assert.deepStrictEqual(indices, [3, 7, 11]);
  console.log("Test 197 passed");
}

console.log("Liquidity tests 188-197 completed.");

// TEST 198: ATR uses the candle's high-low range when it exceeds both gap distances.
{
  const candles = validCandles();
  candles[14] = { open: 10, high: 16, low: 8, close: 10 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - (4 + 4 / 14)) < 1e-12);
  console.log("Test 198 passed");
}

// TEST 199: ATR uses the upward gap distance when it exceeds the current candle's range.
{
  const candles = validCandles();
  candles[14] = { open: 20, high: 22, low: 19, close: 20 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - (4 + 8 / 14)) < 1e-12);
  console.log("Test 199 passed");
}

// TEST 200: ATR uses the downward gap distance when it exceeds the current candle's range.
{
  const candles = validCandles();
  candles[14] = { open: 1, high: 2, low: 1, close: 1 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - (4 + 5 / 14)) < 1e-12);
  console.log("Test 200 passed");
}

// TEST 201: ATR equals the arithmetic mean of fourteen deliberately varied true ranges.
{
  const candles = Array.from({ length: 15 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  for (let index = 1; index < candles.length; index++) {
    const range = index;
    candles[index] = {
      open: 10,
      high: 10 + range / 2,
      low: 10 - range / 2,
      close: 10
    };
  }
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 7.5);
  console.log("Test 201 passed");
}

// TEST 202: A volatility spike outside the latest fourteen true ranges does not affect ATR in a longer history.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  for (let index = 1; index <= 15; index++) {
    candles[index] = { open: 10, high: 60, low: 1, close: 10 };
  }
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 4);
  console.log("Test 202 passed");
}

// TEST 203: A final upward gap is included in ATR even when the input contains more than the minimum history.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[29] = { open: 20, high: 22, low: 19, close: 20 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - (4 + 8 / 14)) < 1e-12);
  console.log("Test 203 passed");
}

// TEST 204: A final downward gap is included in ATR even when the input contains more than the minimum history.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[29] = { open: 1, high: 2, low: 1, close: 1 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - (4 + 5 / 14)) < 1e-12);
  console.log("Test 204 passed");
}

// TEST 205: The reported equal-level tolerance remains exactly ten percent of a non-integer ATR.
{
  const candles = validCandles();
  candles[14] = { open: 15, high: 16, low: 14, close: 15 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - (4 + 2 / 14)) < 1e-12);
  assert.ok(Math.abs(
    result.statistics.equalLevelTolerance -
    result.statistics.atr * 0.10
  ) < 1e-12);
  console.log("Test 205 passed");
}

// TEST 206: All fourteen true ranges contribute to ATR when each range is positive and different.
{
  const candles = Array.from({ length: 15 }, () => ({
    open: 20, high: 22, low: 18, close: 20
  }));
  const ranges = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
  ranges.forEach((range, offset) => {
    candles[offset + 1] = {
      open: 20,
      high: 20 + range / 2,
      low: 20 - range / 2,
      close: 20
    };
  });
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 8.5);
  console.log("Test 206 passed");
}

// TEST 207: Adding datetime metadata to varied candles does not change ATR or equal-level tolerance.
{
  const plain = Array.from({ length: 15 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  for (let index = 1; index < plain.length; index++) {
    const range = index + 1;
    plain[index] = {
      open: 10,
      high: 10 + range / 2,
      low: 10 - range / 2,
      close: 10
    };
  }
  const dated = plain.map((candle, index) => ({
    ...candle,
    datetime: `2026-12-29T03:${String(index).padStart(2, "0")}:00Z`
  }));
  const plainResult = analyzeLiquidity(plain);
  const datedResult = analyzeLiquidity(dated);
  assert.strictEqual(plainResult.success, true);
  assert.strictEqual(datedResult.success, true);
  assert.strictEqual(datedResult.statistics.atr, plainResult.statistics.atr);
  assert.strictEqual(
    datedResult.statistics.equalLevelTolerance,
    plainResult.statistics.equalLevelTolerance
  );
  console.log("Test 207 passed");
}

console.log("Liquidity tests 198-207 completed.");


// TEST 208: A candidate high equal to its inner-right comparison candle is not a strict swing high.
{
  const candles = validCandles();
  candles[7].high = 15;
  candles[8].high = 15;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 7
  ), false);
  console.log("Test 208 passed");
}

// TEST 209: A candidate low equal to its inner-left comparison candle is not a strict swing low.
{
  const candles = validCandles();
  candles[7].low = 5;
  candles[6].low = 5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 7
  ), false);
  console.log("Test 209 passed");
}

// TEST 210: A latest buy-side wick just below the ATR sweep threshold is not a sweep.
{
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[20] = { open: 16, high: 21, low: 11, close: 16 };
  candles[21] = { open: 20, high: 25.9999, low: 16, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - 10) < 1e-5);
  assert.ok(Math.abs(result.statistics.equalLevelTolerance - 1) < 1e-5);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), false);
  console.log("Test 210 passed");
}

// TEST 211: A latest sell-side wick just above the ATR sweep threshold is not a sweep.
{
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[20] = { open: 14, high: 19, low: 9, close: 14 };
  candles[21] = { open: 9, high: 14, low: 4.0001, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - 10) < 1e-5);
  assert.ok(Math.abs(result.statistics.equalLevelTolerance - 1) < 1e-5);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), false);
  console.log("Test 211 passed");
}

// TEST 212: A latest buy-side wick just beyond the ATR sweep threshold confirms a sweep.
{
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[20] = { open: 16, high: 21, low: 11, close: 16 };
  candles[21] = { open: 20, high: 26.0001, low: 16, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - 10) < 1e-5);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), true);
  console.log("Test 212 passed");
}

// TEST 213: A latest sell-side wick just beyond the ATR sweep threshold confirms a sweep.
{
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[20] = { open: 14, high: 19, low: 9, close: 14 };
  candles[21] = { open: 9, high: 14, low: 3.9999, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.atr - 10) < 1e-5);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), true);
  console.log("Test 213 passed");
}

// TEST 214: An equal-high pool is not swept when the latest wick reaches exactly its ATR threshold.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10].high = 25;
  candles[20] = { open: 16, high: 21, low: 11, close: 16 };
  candles[28] = { open: 20, high: 25, low: 15, close: 20 };
  candles[29] = { open: 20, high: 26, low: 16, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), false);
  console.log("Test 214 passed");
}

// TEST 215: An equal-low pool is not swept when the latest wick reaches exactly its ATR threshold.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[10].low = 5;
  candles[20] = { open: 14, high: 19, low: 9, close: 14 };
  candles[28] = { open: 14, high: 19, low: 9, close: 14 };
  candles[29] = { open: 9, high: 14, low: 4, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), false);
  console.log("Test 215 passed");
}

// TEST 216: An equal-high pool is swept when the latest wick exceeds its ATR threshold by a small amount.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10].high = 25;
  candles[20] = { open: 16, high: 21, low: 11, close: 16 };
  candles[28] = { open: 20, high: 25, low: 15, close: 20 };
  candles[29] = { open: 20, high: 26.0001, low: 16.0001, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ).length, 1);
  console.log("Test 216 passed");
}

// TEST 217: An equal-low pool is swept when the latest wick exceeds its ATR threshold by a small amount.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[10].low = 5;
  candles[20] = { open: 14, high: 19, low: 9, close: 14 };
  candles[28] = { open: 13.9999, high: 18.9999, low: 8.9999, close: 13.9999 };
  candles[29] = { open: 9, high: 13.9999, low: 3.9999, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ).length, 1);
  console.log("Test 217 passed");
}


// TEST 218: A drifting equal-high pool does not produce a duplicate sweep for an early member swing.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].high = 15;
  candles[8].high = 15.39;
  candles[12].high = 15.58;
  candles[16].high = 15.70;
  for (let index = 26; index <= 38; index++) {
    candles[index] = { open: 14, high: 14, low: 10, close: 14 };
  }
  candles[39] = { open: 14, high: 16, low: 12, close: 14 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.4);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 4);
  assert.ok(Math.abs(result.liquidity.equalHighs[0].price - 15.4175) < 1e-12);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP"
  ).length, 1);
  console.log("Test 218 passed");
}

// TEST 219: A drifting equal-low pool does not produce a duplicate sweep for an early member swing.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].low = 5;
  candles[8].low = 4.61;
  candles[12].low = 4.42;
  candles[16].low = 4.30;
  for (let index = 26; index <= 38; index++) {
    candles[index] = { open: 8, high: 10, low: 6, close: 8 };
  }
  candles[39] = { open: 8, high: 8, low: 4, close: 5.1 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.4);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 4);
  assert.ok(Math.abs(result.liquidity.equalLows[0].price - 4.5825) < 1e-12);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP"
  ).length, 1);
  console.log("Test 219 passed");
}



console.log("Liquidity tests 218-219 completed.");


// TEST 220: An equal-high pool is not historically consumed when an earlier wick reaches exactly the ATR threshold.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10].high = 25;
  candles[19].close = 16;
  candles[20] = { open: 20, high: 26, low: 16, close: 20 };
  candles[21] = { open: 20, high: 26, low: 16, close: 20 };
  candles[28] = { open: 20, high: 25, low: 15, close: 17 };
  candles[29] = { open: 20, high: 27, low: 17, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" &&
    Math.abs(sweep.liquidityLevel - 25) < 1e-12
  ), true);
  console.log("Test 220 passed");
}

// TEST 221: An equal-low pool is not historically consumed when an earlier wick reaches exactly the ATR threshold.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[10].low = 5;
  candles[19].close = 14;
  candles[20] = { open: 9, high: 14, low: 4, close: 9 };
  candles[21] = { open: 9, high: 14, low: 4, close: 10 };
  candles[28] = { open: 10, high: 20, low: 10, close: 13 };
  candles[29] = { open: 10, high: 13, low: 3, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" &&
    Math.abs(sweep.liquidityLevel - 5) < 1e-12
  ), true);
  console.log("Test 221 passed");
}

// TEST 222: An equal-high pool can be swept when the previous completed candle closes exactly at the aggregate pool price.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10].high = 25;
  candles[28] = { open: 25, high: 25, low: 15, close: 25 };
  candles[29] = { open: 25, high: 27, low: 17, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" &&
    Math.abs(sweep.liquidityLevel - 25) < 1e-12
  ).length, 1);
  console.log("Test 222 passed");
}

// TEST 223: An equal-low pool can be swept when the previous completed candle closes exactly at the aggregate pool price.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[10].low = 5;
  candles[28] = { open: 5, high: 15, low: 5, close: 5 };
  candles[29] = { open: 5, high: 13.999, low: 3.999, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" &&
    Math.abs(sweep.liquidityLevel - 5) < 1e-12
  ).length, 1);
  console.log("Test 223 passed");
}

// TEST 224: A candidate high equal to its inner-left comparison candle is not a strict swing high.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[5].high = 15;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.price === 15
  ), false);
  console.log("Test 224 passed");
}

// TEST 225: A candidate low equal to its inner-right comparison candle is not a strict swing low.
{
  const candles = validCandles();
  candles[7].low = 5;
  candles[8].low = 5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.price === 5
  ), false);
  console.log("Test 225 passed");
}

// TEST 226: An equal-high touch exactly one tolerance from the updated pool average joins the pool.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[4].high = 25;
  candles[8].high = 25.5;
  candles[12].high = 26.25;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 3);
  assert.strictEqual(result.liquidity.equalHighs[0].price, 25.583333333333332);
  console.log("Test 226 passed");
}

// TEST 227: An equal-low touch exactly one tolerance from the updated pool average joins the pool.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[4].low = 5;
  candles[8].low = 4.5;
  candles[12].low = 3.75;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 3);
  assert.strictEqual(result.liquidity.equalLows[0].price, 4.416666666666667);
  console.log("Test 227 passed");
}

// TEST 228: An equal-high pool is not swept when the latest wick falls just short of the ATR extension threshold.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10].high = 25;
  candles[28] = { open: 20, high: 25, low: 15, close: 20 };
  candles[29] = { open: 20, high: 25.9999, low: 15.9999, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 1);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), false);
  console.log("Test 228 passed");
}

// TEST 229: An equal-low pool is not swept when the latest wick falls just short of the ATR extension threshold.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[10].low = 5;
  candles[28] = { open: 10, high: 15, low: 5, close: 10 };
  candles[29] = { open: 9, high: 14.0001, low: 4.0001, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.equalLevelTolerance - 1) < 1e-12);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), false);
  console.log("Test 229 passed");
}

// TEST 230: An equal-high pool is not swept when the latest candle closes exactly at the pool price.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10].high = 25;
  candles[28] = { open: 25, high: 25, low: 15, close: 25 };
  candles[29] = { open: 20, high: 27, low: 17, close: 25 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), false);
  console.log("Test 230 passed");
}

// TEST 231: An equal-low pool is not swept when the latest candle closes exactly at the pool price.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[10].low = 5;
  candles[28] = { open: 5, high: 15, low: 5, close: 5 };
  candles[29] = { open: 5, high: 13, low: 3, close: 5 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), false);
  console.log("Test 231 passed");
}

// TEST 232: An equal-high pool is not swept when the previous candle closed just above its aggregate price.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[10].high = 25;
  candles[28] = { open: 25.0001, high: 25.0001, low: 15.0001, close: 25.0001 };
  candles[29] = { open: 20, high: 27, low: 17, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), false);
  console.log("Test 232 passed");
}

// TEST 233: An equal-low pool is not swept when the previous candle closed just below its aggregate price.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[10].low = 5;
  candles[28] = { open: 4.9999, high: 14.9999, low: 4.9999, close: 4.9999 };
  candles[29] = { open: 9, high: 13, low: 3, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), false);
  console.log("Test 233 passed");
}

console.log("Liquidity tests 224-233 completed.");


// TEST 234: One completed candle can sweep an equal-high pool and an equal-low pool together.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[6] = { open: 10, high: 15, low: 5, close: 10 };
  candles[10] = { open: 10, high: 15, low: 5, close: 10 };
  candles[29] = { open: 10, high: 18, low: 2, close: 10 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" &&
    sweep.liquidityLevel === 15
  ).length, 1);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" &&
    sweep.liquidityLevel === 5
  ).length, 1);
  assert.strictEqual(result.statistics.sweepsDetected, 2);
  console.log("Test 234 passed");
}

// TEST 235: A completed candle can sweep an equal-high pool without sweeping the equal-low pool.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[6] = { open: 10, high: 15, low: 5, close: 10 };
  candles[10] = { open: 10, high: 15, low: 5, close: 10 };
  candles[29] = { open: 10, high: 18, low: 8, close: 14 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" &&
    sweep.liquidityLevel === 15
  ).length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" &&
    sweep.liquidityLevel === 5
  ), false);
  assert.strictEqual(result.statistics.sweepsDetected, 1);
  console.log("Test 235 passed");
}

// TEST 236: A completed candle can sweep an equal-low pool without sweeping the equal-high pool.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[6] = { open: 10, high: 15, low: 5, close: 10 };
  candles[10] = { open: 10, high: 15, low: 5, close: 10 };
  candles[29] = { open: 10, high: 12, low: 2, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" &&
    sweep.liquidityLevel === 5
  ).length, 1);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" &&
    sweep.liquidityLevel === 15
  ), false);
  assert.strictEqual(result.statistics.sweepsDetected, 1);
  console.log("Test 236 passed");
}

console.log("Liquidity tests 234-236 completed.");


// TEST 237: One completed candle can sweep two separate equal-high pools independently.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[5].high = 30;
  candles[9].high = 30;
  candles[17].high = 25;
  candles[21].high = 25;
  candles[39] = { open: 20, high: 33, low: 20, close: 20 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 2);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP"
  ).length, 2);
  assert.ok(result.liquidity.sweeps.some(sweep => sweep.liquidityLevel === 25));
  assert.ok(result.liquidity.sweeps.some(sweep => sweep.liquidityLevel === 30));
  assert.strictEqual(result.statistics.sweepsDetected, 2);
  console.log("Test 237 passed");
}

// TEST 238: Sweeping the lower of two equal-high pools does not sweep the higher pool.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[5].high = 30;
  candles[9].high = 30;
  candles[17].high = 25;
  candles[21].high = 25;
  candles[39] = { open: 20, high: 27, low: 15, close: 20 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 2);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP"
  ).length, 1);
  assert.ok(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ));
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 30
  ), false);
  assert.strictEqual(result.statistics.sweepsDetected, 1);
  console.log("Test 238 passed");
}

// TEST 239: One completed candle can sweep two separate equal-low pools independently.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[5].low = 2;
  candles[9].low = 2;
  candles[17].low = 5;
  candles[21].low = 5;
  candles[39] = { open: 10, high: 12, low: 0.5, close: 10 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 2);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP"
  ).length, 2);
  assert.ok(result.liquidity.sweeps.some(sweep => sweep.liquidityLevel === 5));
  assert.ok(result.liquidity.sweeps.some(sweep => sweep.liquidityLevel === 2));
  assert.strictEqual(result.statistics.sweepsDetected, 2);
  console.log("Test 239 passed");
}

// TEST 240: Sweeping the higher of two equal-low pools does not sweep the lower pool.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[5].low = 2;
  candles[9].low = 2;
  candles[17].low = 5;
  candles[21].low = 5;
  candles[39] = { open: 10, high: 15, low: 3, close: 10 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 2);
  assert.strictEqual(result.liquidity.sweeps.filter(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP"
  ).length, 1);
  assert.ok(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ));
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 2
  ), false);
  assert.strictEqual(result.statistics.sweepsDetected, 1);
  console.log("Test 240 passed");
}

console.log("Liquidity tests 237-240 completed.");


// TEST 241: An equal-high pool reports its exact first touch, final touch, and touch count.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[5].high = 25;
  candles[9].high = 25;
  candles[13].high = 25;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.deepStrictEqual(result.liquidity.equalHighs[0], {
    price: 25,
    touches: 3,
    firstIndex: 5,
    lastIndex: 13
  });
  console.log("Test 241 passed");
}

// TEST 242: An equal-low pool reports its exact first touch, final touch, and touch count.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[5].low = 5;
  candles[9].low = 5;
  candles[13].low = 5;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.deepStrictEqual(result.liquidity.equalLows[0], {
    price: 5,
    touches: 3,
    firstIndex: 5,
    lastIndex: 13
  });
  console.log("Test 242 passed");
}

// TEST 243: A wick before the final equal-high touch does not consume the subsequently completed pool.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[12] = { open: 20, high: 27, low: 15, close: 20 };
  candles[18].high = 25;
  candles[39] = { open: 20, high: 27, low: 15, close: 24 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].lastIndex, 18);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" &&
    sweep.liquidityLevel === 25
  ), true);
  console.log("Test 243 passed");
}

// TEST 244: A wick before the final equal-low touch does not consume the subsequently completed pool.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[12] = { open: 10, high: 15, low: 3, close: 10 };
  candles[18].low = 5;
  candles[39] = { open: 10, high: 15, low: 3, close: 6 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].lastIndex, 18);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" &&
    sweep.liquidityLevel === 5
  ), true);
  console.log("Test 244 passed");
}

// TEST 245: Historical consumption of a lower equal-high pool does not block a later-formed higher pool.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[5].high = 25;
  candles[9].high = 25;
  candles[12] = { open: 20, high: 27, low: 15, close: 20 };
  candles[17].high = 30;
  candles[21].high = 30;
  candles[39] = { open: 20, high: 32, low: 15, close: 20 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 2);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), false);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 30
  ), true);
  console.log("Test 245 passed");
}

// TEST 246: Historical consumption of a higher equal-high pool does not block a later-formed lower pool.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[5].high = 30;
  candles[9].high = 30;
  candles[12] = { open: 20, high: 32, low: 15, close: 20 };
  candles[17].high = 25;
  candles[21].high = 25;
  candles[39] = { open: 20, high: 27, low: 15, close: 20 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 2);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 30
  ), false);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), true);
  console.log("Test 246 passed");
}

// TEST 247: Historical consumption of a higher equal-low pool does not block a later-formed lower pool.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[5].low = 5;
  candles[9].low = 5;
  candles[12] = { open: 10, high: 15, low: 3.9, close: 10 };
  candles[17].low = 2;
  candles[21].low = 2;
  candles[39] = { open: 10, high: 15, low: 0.9, close: 10 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 2);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), false);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 2
  ), true);
  console.log("Test 247 passed");
}

// TEST 248: Historical consumption of a lower equal-low pool does not block a later-formed higher pool.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[5].low = 2;
  candles[9].low = 2;
  candles[12] = { open: 10, high: 15, low: 0.5, close: 10 };
  candles[17].low = 5;
  candles[21].low = 5;
  candles[39] = { open: 10, high: 15, low: 3, close: 10 };
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 2);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 2
  ), false);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 5
  ), true);
  console.log("Test 248 passed");
}

console.log("Liquidity tests 241-248 completed.");

// TEST 249: An equidistant bridge swing joins the earliest-created equal-high group, not both groups.
{
  const candles = Array.from({ length: 25 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].high = 15;
  candles[10].high = 15.7;
  candles[16].high = 15.35;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.deepStrictEqual(result.liquidity.equalHighs[0], {
    price: 15.175,
    touches: 2,
    firstIndex: 4,
    lastIndex: 16
  });
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.price === 15.7 && level.index === 10
  ), true);
  console.log("Test 249 passed");
}

// TEST 250: Reversing the initial equal-high group order deterministically changes which group receives the bridge swing.
{
  const candles = Array.from({ length: 25 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].high = 15.7;
  candles[10].high = 15;
  candles[16].high = 15.35;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.ok(Math.abs(result.liquidity.equalHighs[0].price - 15.525) < 1e-12);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 2);
  assert.strictEqual(result.liquidity.equalHighs[0].firstIndex, 4);
  assert.strictEqual(result.liquidity.equalHighs[0].lastIndex, 16);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.price === 15 && level.index === 10
  ), true);
  console.log("Test 250 passed");
}

// TEST 251: An equidistant bridge swing joins the earliest-created equal-low group, not both groups.
{
  const candles = Array.from({ length: 25 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].low = 5;
  candles[10].low = 4.3;
  candles[16].low = 4.65;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.deepStrictEqual(result.liquidity.equalLows[0], {
    price: 4.825,
    touches: 2,
    firstIndex: 4,
    lastIndex: 16
  });
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.price === 4.3 && level.index === 10
  ), true);
  console.log("Test 251 passed");
}

// TEST 252: Reversing the initial equal-low group order deterministically changes which group receives the bridge swing.
{
  const candles = Array.from({ length: 25 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[4].low = 4.3;
  candles[10].low = 5;
  candles[16].low = 4.65;
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.ok(Math.abs(result.liquidity.equalLows[0].price - 4.475) < 1e-12);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 2);
  assert.strictEqual(result.liquidity.equalLows[0].firstIndex, 4);
  assert.strictEqual(result.liquidity.equalLows[0].lastIndex, 16);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.price === 5 && level.index === 10
  ), true);
  console.log("Test 252 passed");
}

console.log("Liquidity tests 249-252 completed.");


// TEST 253: A nearby independent buy-side swing is not hidden by an equal-high pool it never joined.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].high = 15;
  candles[11].high = 15.55;
  candles[17].high = 15.3;
  candles[39] = { open: 10, high: 16, low: 8, close: 14 };

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.ok(Math.abs(result.liquidity.equalHighs[0].price - 15.15) < 1e-12);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" &&
    Math.abs(sweep.liquidityLevel - 15.15) < 1e-12
  ), true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" &&
    sweep.liquidityLevel === 15.55
  ), true);
  assert.strictEqual(result.statistics.sweepsDetected, 2);
  console.log("Test 253 passed");
}

// TEST 254: A nearby independent sell-side swing is not hidden by an equal-low pool it never joined.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12, low: 8, close: 10
  }));
  candles[5].low = 5;
  candles[11].low = 4.45;
  candles[17].low = 4.7;
  candles[39] = { open: 10, high: 12, low: 4, close: 6 };

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.ok(Math.abs(result.liquidity.equalLows[0].price - 4.85) < 1e-12);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" &&
    Math.abs(sweep.liquidityLevel - 4.85) < 1e-12
  ), true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" &&
    sweep.liquidityLevel === 4.45
  ), true);
  assert.strictEqual(result.statistics.sweepsDetected, 2);
  console.log("Test 254 passed");
}

console.log("Liquidity tests 253-254 completed.");

// TEST 255: A throwing required OHLC accessor is rejected safely instead of crashing analysis.
{
  const candles = validCandles();
  Object.defineProperty(candles[7], "high", {
    get() { throw new Error("unreadable high"); }
  });

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 255 passed");
}

// TEST 256: A throwing optional datetime accessor cannot crash a valid swing-high analysis.
{
  const candles = validCandles();
  candles[6].high = 15;
  Object.defineProperty(candles[6], "datetime", {
    get() { throw new Error("unreadable datetime"); }
  });

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 6 && level.price === 15
  ), true);
  console.log("Test 256 passed");
}

// TEST 257: A throwing optional datetime accessor cannot crash a valid swing-low analysis.
{
  const candles = validCandles();
  candles[6].low = 5;
  Object.defineProperty(candles[6], "datetime", {
    get() { throw new Error("unreadable datetime"); }
  });

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 6 && level.price === 5
  ), true);
  console.log("Test 257 passed");
}

// TEST 258: A swing candle with throwing optional metadata still supports both independent swing sides.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[6].low = 5;
  Object.defineProperty(candles[6], "datetime", {
    get() { throw new Error("unreadable datetime"); }
  });

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 6 && level.price === 15
  ), true);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.index === 6 && level.price === 5
  ), true);
  console.log("Test 258 passed");
}

console.log("Liquidity tests 255-258 completed.");


// TEST 259: ATR uses a stable running mean for varied huge true ranges whose total sum overflows.
{
  const candles = Array.from({ length: 15 }, (_, index) => ({
    open: 1e307,
    high: index % 2 === 0 ? 1.7e308 : 1.5e308,
    low: 1e307,
    close: 1e307
  }));
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.atr, 1.5e308);
  assert.strictEqual(Number.isFinite(result.statistics.atr), true);
  assert.strictEqual(Number.isFinite(result.statistics.equalLevelTolerance), true);
  console.log("Test 259 passed");
}

console.log("Liquidity test 259 completed.");


// TEST 260: A revoked array proxy is rejected safely instead of throwing from Array.isArray.
{
  const { proxy, revoke } = Proxy.revocable(validCandles(), {});
  revoke();
  const result = analyzeLiquidity(proxy);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 260 passed");
}

// TEST 261: An array proxy with a throwing length getter is rejected safely.
{
  const candles = new Proxy(validCandles(), {
    get(target, property, receiver) {
      if (property === "length") throw new Error("unreadable array length");
      return Reflect.get(target, property, receiver);
    }
  });
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 261 passed");
}

// TEST 262: An array proxy with a throwing candle-index getter is rejected safely.
{
  const candles = new Proxy(validCandles(), {
    get(target, property, receiver) {
      if (property === "7") throw new Error("unreadable candle index");
      return Reflect.get(target, property, receiver);
    }
  });
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 262 passed");
}

// TEST 263: An array proxy with a throwing sparse-index membership check is rejected safely.
{
  const candles = new Proxy(validCandles(), {
    has(target, property) {
      if (property === "7") throw new Error("unreadable candle membership");
      return Reflect.has(target, property);
    }
  });
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 263 passed");
}

console.log("Liquidity tests 260-263 completed.");


// TEST 264: A required OHLC getter that throws on a second read cannot crash post-validation analysis.
{
  const candles = validCandles();
  let reads = 0;
  Object.defineProperty(candles[14], "high", {
    configurable: true,
    get() {
      reads++;
      if (reads > 1) throw new Error("high read more than once");
      return 12;
    }
  });
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.latestCompletedCandle.high, 12);
  assert.strictEqual(reads, 1);
  console.log("Test 264 passed");
}

// TEST 265: A changing low accessor cannot alter the validated latest-candle snapshot.
{
  const candles = validCandles();
  let reads = 0;
  Object.defineProperty(candles[14], "low", {
    configurable: true,
    get() {
      reads++;
      return reads === 1 ? 8 : 1;
    }
  });
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.latestCompletedCandle.low, 8);
  assert.strictEqual(reads, 1);
  console.log("Test 265 passed");
}

// TEST 266: A changing close accessor cannot alter ATR inputs or the returned latest-candle snapshot.
{
  const candles = validCandles();
  let reads = 0;
  Object.defineProperty(candles[14], "close", {
    configurable: true,
    get() {
      reads++;
      return reads === 1 ? 10 : 100;
    }
  });
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.latestCompletedCandle.close, 10);
  assert.strictEqual(result.statistics.atr, 4);
  assert.strictEqual(reads, 1);
  console.log("Test 266 passed");
}

// TEST 267: A historical swing price is taken from the same validated snapshot used by later calculations.
{
  const candles = validCandles();
  let reads = 0;
  Object.defineProperty(candles[6], "high", {
    configurable: true,
    get() {
      reads++;
      return reads === 1 ? 15 : 100;
    }
  });
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.index === 6 && level.price === 15
  ), true);
  assert.strictEqual(reads, 1);
  console.log("Test 267 passed");
}

// TEST 268: Each required OHLC accessor is read exactly once during a complete analysis.
{
  const candles = validCandles();
  const counts = { open: 0, high: 0, low: 0, close: 0 };
  const values = { open: 10, high: 12, low: 8, close: 10 };
  for (const key of Object.keys(values)) {
    Object.defineProperty(candles[14], key, {
      configurable: true,
      get() {
        counts[key]++;
        return values[key];
      }
    });
  }
  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(counts, { open: 1, high: 1, low: 1, close: 1 });
  console.log("Test 268 passed");
}

console.log("Liquidity tests 264-268 completed.");


// TEST 269: A buy-side liquidity level cannot be misclassified as a bullish sell-side sweep.
{
  const candles = validCandles();
  candles[6].high = 15;
  candles[13] = { open: 14.9, high: 15.2, low: 14.8, close: 15.1 };
  candles[14] = { open: 15.1, high: 17, low: 14, close: 16.5 };

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 15
  ), false);
  assert.strictEqual(result.statistics.sweepsDetected, 0);
  console.log("Test 269 passed");
}

// TEST 270: A sell-side liquidity level cannot be misclassified as a bearish buy-side sweep.
{
  const candles = validCandles();
  candles[6].low = 5;
  candles[13] = { open: 5.1, high: 5.2, low: 4.8, close: 4.9 };
  candles[14] = { open: 4.9, high: 6, low: 3, close: 4 };

  const result = analyzeLiquidity(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 5
  ), false);
  assert.strictEqual(result.statistics.sweepsDetected, 0);
  console.log("Test 270 passed");
}

console.log("Liquidity tests 269-270 completed.");


// TEST 271: Rising volatility cannot hide an earlier buy-side consumption measured against pre-candle ATR.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 20, high: 20.2, low: 19.8, close: 20
  }));
  candles[13].high = 25;
  candles[20].high = 25.5;
  for (let i = 26; i <= 38; i++) candles[i].low = 10;
  candles[39] = { open: 24, high: 27, low: 19.8, close: 24 };

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), false);
  console.log("Test 271 passed");
}

// TEST 272: Rising volatility cannot hide an earlier sell-side consumption measured against pre-candle ATR.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 20, high: 20.2, low: 19.8, close: 20
  }));
  candles[13].low = 15;
  candles[20].low = 14.5;
  for (let i = 26; i <= 38; i++) candles[i].high = 30;
  candles[39] = { open: 16, high: 20.2, low: 12.5, close: 16 };

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 15
  ), false);
  console.log("Test 272 passed");
}

// TEST 273: Falling volatility does not falsely consume a buy-side level using today's smaller ATR.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 20, high: 20.2, low: 19.8, close: 20
  }));
  candles[13].high = 25;
  for (let i = 7; i <= 19; i++) candles[i].low = 10;
  candles[20].high = 25.5;
  candles[20].low = 19.8;
  candles[39] = { open: 24, high: 27, low: 19.8, close: 24 };

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance < 0.1, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), true);
  console.log("Test 273 passed");
}

// TEST 274: Falling volatility does not falsely consume a sell-side level using today's smaller ATR.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 20, high: 20.2, low: 19.8, close: 20
  }));
  candles[13].low = 15;
  for (let i = 7; i <= 19; i++) candles[i].high = 30;
  candles[20].low = 14.5;
  candles[20].high = 20.2;
  candles[39] = { open: 16, high: 20.2, low: 13, close: 16 };

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance < 0.1, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 15
  ), true);
  console.log("Test 274 passed");
}

// TEST 275: A historical buy-side wick exactly at its pre-candle ATR threshold is not consumption.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 20, high: 22, low: 18, close: 20
  }));
  candles[13].high = 25;
  for (let i = 7; i <= 19; i++) candles[i].low = 10;

  const priorRanges = [];
  for (let i = 1; i <= 19; i++) {
    const current = candles[i];
    const previous = candles[i - 1];
    priorRanges.push(Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close)
    ));
  }
  const recentRanges = priorRanges.slice(-14);
  let priorATR = 0;
  for (let i = 0; i < recentRanges.length; i++) {
    priorATR += (recentRanges[i] - priorATR) / (i + 1);
  }

  candles[20].high = 25 + priorATR * 0.10;
  candles[20].low = 19.8;
  candles[39] = { open: 24, high: 25.5, low: 19.8, close: 24 };

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance < priorATR * 0.10, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BEARISH_BSL_SWEEP" && sweep.liquidityLevel === 25
  ), true);
  console.log("Test 275 passed");
}

// TEST 276: A historical sell-side wick exactly at its pre-candle ATR threshold is not consumption.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 20, high: 22, low: 18, close: 20
  }));
  candles[13].low = 15;
  for (let i = 7; i <= 19; i++) candles[i].high = 30;

  const priorRanges = [];
  for (let i = 1; i <= 19; i++) {
    const current = candles[i];
    const previous = candles[i - 1];
    priorRanges.push(Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close)
    ));
  }
  const recentRanges = priorRanges.slice(-14);
  let priorATR = 0;
  for (let i = 0; i < recentRanges.length; i++) {
    priorATR += (recentRanges[i] - priorATR) / (i + 1);
  }

  candles[20].low = 15 - priorATR * 0.10;
  candles[20].high = 20.2;
  candles[39] = { open: 16, high: 20.2, low: 14.5, close: 16 };

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance < priorATR * 0.10, true);
  assert.strictEqual(result.liquidity.sweeps.some(sweep =>
    sweep.type === "BULLISH_SSL_SWEEP" && sweep.liquidityLevel === 15
  ), true);
  console.log("Test 276 passed");
}

console.log("Liquidity tests 271-276 completed.");


// TEST 277: Gradual buy-side drift cannot create a pool wider than twice the ATR tolerance.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12.5, low: 7.5, close: 10
  }));
  const highs = [15, 15.5, 15.75, 15.875, 16, 16.01];
  const indices = [4, 8, 12, 16, 20, 24];
  indices.forEach((index, i) => { candles[index].high = highs[i]; });

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.5);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 5);
  assert.strictEqual(result.liquidity.equalHighs[0].firstIndex, 4);
  assert.strictEqual(result.liquidity.equalHighs[0].lastIndex, 20);
  assert.strictEqual(result.liquidity.buySideLiquidity.some(level =>
    level.type === "BSL" && level.price === 16.01 && level.index === 24
  ), true);
  console.log("Test 277 passed");
}

// TEST 278: Gradual sell-side drift cannot create a pool wider than twice the ATR tolerance.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12.5, low: 7.5, close: 10
  }));
  const lows = [5, 4.5, 4.25, 4.125, 4, 3.99];
  const indices = [4, 8, 12, 16, 20, 24];
  indices.forEach((index, i) => { candles[index].low = lows[i]; });

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.5);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 5);
  assert.strictEqual(result.liquidity.equalLows[0].firstIndex, 4);
  assert.strictEqual(result.liquidity.equalLows[0].lastIndex, 20);
  assert.strictEqual(result.liquidity.sellSideLiquidity.some(level =>
    level.type === "SSL" && level.price === 3.99 && level.index === 24
  ), true);
  console.log("Test 278 passed");
}

// TEST 279: An equal-high pool may span exactly twice the ATR tolerance.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12.5, low: 7.5, close: 10
  }));
  const highs = [15, 15.5, 15.75, 15.875, 16];
  const indices = [4, 8, 12, 16, 20];
  indices.forEach((index, i) => { candles[index].high = highs[i]; });

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.5);
  assert.strictEqual(result.liquidity.equalHighs.length, 1);
  assert.strictEqual(result.liquidity.equalHighs[0].touches, 5);
  assert.strictEqual(result.liquidity.equalHighs[0].price, 15.625);
  console.log("Test 279 passed");
}

// TEST 280: An equal-low pool may span exactly twice the ATR tolerance.
{
  const candles = Array.from({ length: 40 }, () => ({
    open: 10, high: 12.5, low: 7.5, close: 10
  }));
  const lows = [5, 4.5, 4.25, 4.125, 4];
  const indices = [4, 8, 12, 16, 20];
  indices.forEach((index, i) => { candles[index].low = lows[i]; });

  const result = analyzeLiquidity(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.equalLevelTolerance, 0.5);
  assert.strictEqual(result.liquidity.equalLows.length, 1);
  assert.strictEqual(result.liquidity.equalLows[0].touches, 5);
  assert.strictEqual(result.liquidity.equalLows[0].price, 4.375);
  console.log("Test 280 passed");
}

console.log("Liquidity tests 277-280 completed.");

// TEST 281: A bearish buy-side sweep with a deep reclaim and close near the candle low is STRONG.
{
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[20] = { open: 16, high: 21, low: 11, close: 16 };
  candles[21] = { open: 26, high: 27, low: 18, close: 19 };

  const result = analyzeLiquidity(candles);
  const sweep = result.liquidity.sweeps.find(item =>
    item.type === "BEARISH_BSL_SWEEP" && item.liquidityLevel === 25
  );

  assert.strictEqual(result.success, true);
  assert.ok(sweep);
  assert.strictEqual(sweep.rejectionStrength, "STRONG");
  assert.ok(sweep.reclaimDistanceATR >= 0.10);
  assert.ok(sweep.closeLocation <= 0.25);
  assert.ok(Number.isFinite(sweep.bodySizeATR));
  console.log("Test 281 passed");
}

// TEST 282: A bearish sweep with a partial reclaim and middle-of-range close is MODERATE.
{
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[20] = { open: 16, high: 21, low: 11, close: 16 };
  candles[21] = { open: 22, high: 27, low: 17, close: 21 };

  const result = analyzeLiquidity(candles);
  const sweep = result.liquidity.sweeps.find(item =>
    item.type === "BEARISH_BSL_SWEEP" && item.liquidityLevel === 25
  );

  assert.strictEqual(result.success, true);
  assert.ok(sweep);
  assert.strictEqual(sweep.rejectionStrength, "MODERATE");
  assert.ok(sweep.closeLocation > 0.25 && sweep.closeLocation <= 0.50);
  assert.ok(sweep.reclaimDistanceATR >= 0.05);
  console.log("Test 282 passed");
}

// TEST 283: A bearish sweep that barely reclaims the level and closes near the candle high is WEAK.
{
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].high = 25;
  candles[20] = { open: 16, high: 21, low: 11, close: 16 };
  candles[21] = { open: 24, high: 27, low: 10, close: 24 };

  const result = analyzeLiquidity(candles);
  const sweep = result.liquidity.sweeps.find(item =>
    item.type === "BEARISH_BSL_SWEEP" && item.liquidityLevel === 25
  );

  assert.strictEqual(result.success, true);
  assert.ok(sweep);
  assert.strictEqual(sweep.rejectionStrength, "WEAK");
  assert.ok(sweep.closeLocation > 0.50);
  assert.ok(sweep.reclaimDistanceATR < 0.10);
  console.log("Test 283 passed");
}

// TEST 284: A bullish sell-side sweep with a deep reclaim and close near the candle high is STRONG.
{
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[20] = { open: 14, high: 19, low: 9, close: 14 };
  candles[21] = { open: 4, high: 12, low: 3, close: 11 };

  const result = analyzeLiquidity(candles);
  const sweep = result.liquidity.sweeps.find(item =>
    item.type === "BULLISH_SSL_SWEEP" && item.liquidityLevel === 5
  );

  assert.strictEqual(result.success, true);
  assert.ok(sweep);
  assert.strictEqual(sweep.rejectionStrength, "STRONG");
  assert.ok(sweep.reclaimDistanceATR >= 0.10);
  assert.ok(sweep.closeLocation >= 0.75);
  assert.ok(Number.isFinite(sweep.bodySizeATR));
  console.log("Test 284 passed");
}

// TEST 285: A bullish sweep that barely reclaims the level and closes near the candle low is WEAK.
{
  const candles = Array.from({ length: 22 }, () => ({
    open: 15, high: 20, low: 10, close: 15
  }));
  candles[6].low = 5;
  candles[20] = { open: 14, high: 19, low: 9, close: 14 };
  candles[21] = { open: 6, high: 20, low: 3, close: 6 };

  const result = analyzeLiquidity(candles);
  const sweep = result.liquidity.sweeps.find(item =>
    item.type === "BULLISH_SSL_SWEEP" && item.liquidityLevel === 5
  );

  assert.strictEqual(result.success, true);
  assert.ok(sweep);
  assert.strictEqual(sweep.rejectionStrength, "WEAK");
  assert.ok(sweep.closeLocation < 0.50);
  assert.ok(sweep.reclaimDistanceATR < 0.10);
  console.log("Test 285 passed");
}

console.log("Liquidity tests 281-285 completed.");

