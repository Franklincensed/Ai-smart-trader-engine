const assert = require("assert");

const {
  analyzeMarketStructure
} = require("../lib/market-structure");

function buildCandles(highs, lows) {
  return highs.map((high, index) => {
    const low = lows[index];
    const midpoint = low + (high - low) / 2;

    return {
      open: midpoint,
      high,
      low,
      close: midpoint,
      datetime: `2026-12-28T00:${String(index).padStart(2, "0")}:00Z`
    };
  });
}

function bullishCandles() {
  return buildCandles(
    [10, 11, 12, 20, 12, 11, 13, 14, 22, 14, 13, 15, 16, 17],
    [8, 9, 10, 11, 9, 7, 9, 10, 11, 8, 10, 11, 12, 13]
  );
}


function bullishConsumedLevelCandles() {
  const candles = bullishCandles();
  // The confirmed swing high remains 22 at index 8.
  // Price closes above it at index 11, returns below, then crosses again.
  candles[11].high = 24;
  candles[11].open = 22;
  candles[11].close = 23;
  candles[12].high = 21;
  candles[12].low = 13;
  candles[12].open = 18;
  candles[12].close = 20;
  candles[13].high = 24;
  candles[13].low = 13;
  candles[13].open = 20;
  candles[13].close = 23;
  return candles;
}

function bearishConsumedLevelCandles() {
  const candles = bearishCandles();
  // The confirmed swing low remains 6 at index 9.
  // Price closes below it at index 12, retests above, then crosses again.
  candles[12].high = 10;
  candles[12].low = 4;
  candles[12].open = 8;
  candles[12].close = 5;
  candles[13].high = 10;
  candles[13].low = 7;
  candles[13].open = 8;
  candles[13].close = 8;
  candles.push(
    { open: 8, high: 10, low: 3, close: 8 },
    { open: 8, high: 9, low: 5, close: 5.5 }
  );
  return candles;
}

function bearishCandles() {
  return buildCandles(
    [10, 11, 12, 22, 12, 11, 13, 14, 20, 14, 13, 12, 11, 10],
    [8, 9, 10, 11, 9, 7, 9, 10, 11, 6, 10, 9, 8, 7]
  );
}

// TEST 1: Non-array input must be rejected.
{
  const result = analyzeMarketStructure(null);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 1 passed");
}

// TEST 2: Fewer than 12 candles must be rejected.
{
  const result = analyzeMarketStructure(bullishCandles().slice(0, 11));
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 2 passed");
}

// TEST 3: Invalid OHLC relationships must be rejected.
{
  const candles = bullishCandles();
  candles[4].high = candles[4].low - 1;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 3 passed");
}

// TEST 4: Confirmed swing highs require two candles on both sides.
{
  const result = analyzeMarketStructure(bullishCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.swingHighsFound, 2);
  assert.strictEqual(result.marketStructure.swingPoints.previousHigh, 20);
  assert.strictEqual(result.marketStructure.swingPoints.latestHigh, 22);
  console.log("Test 4 passed");
}

// TEST 5: Confirmed swing lows require two candles on both sides.
{
  const result = analyzeMarketStructure(bullishCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.swingLowsFound, 2);
  assert.strictEqual(result.marketStructure.swingPoints.previousLow, 7);
  assert.strictEqual(result.marketStructure.swingPoints.latestLow, 8);
  console.log("Test 5 passed");
}

// TEST 6: Higher highs and higher lows must identify a bullish trend.
{
  const result = analyzeMarketStructure(bullishCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.patterns.higherHigh, true);
  assert.strictEqual(result.marketStructure.patterns.higherLow, true);
  console.log("Test 6 passed");
}

// TEST 7: Lower highs and lower lows must identify a bearish trend.
{
  const result = analyzeMarketStructure(bearishCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BEARISH");
  assert.strictEqual(result.marketStructure.patterns.lowerHigh, true);
  assert.strictEqual(result.marketStructure.patterns.lowerLow, true);
  console.log("Test 7 passed");
}

// TEST 8: Conflicting higher-high and lower-low structure must remain ranging.
{
  const candles = buildCandles(
    [10, 11, 12, 20, 12, 11, 13, 14, 22, 14, 13, 15, 16, 17],
    [8, 9, 10, 11, 9, 7, 9, 10, 11, 6, 10, 9, 8, 7]
  );

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "RANGING");
  assert.strictEqual(result.marketStructure.patterns.higherHigh, true);
  assert.strictEqual(result.marketStructure.patterns.lowerLow, true);
  console.log("Test 8 passed");
}

// TEST 9: A close crossing above the latest confirmed swing high must be reported.
{
  const candles = bullishCandles();
  candles[12].high = 22;
  candles[12].close = 21;
  candles[12].open = 15;
  candles[13].high = 24;
  candles[13].low = 13;
  candles[13].open = 18;
  candles[13].close = 23;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 22);
  console.log("Test 9 passed");
}

// TEST 10: A close crossing below the latest confirmed swing low must be reported.
{
  const candles = bearishCandles();
  candles[12].close = 9;
  candles[13].high = 10;
  candles[13].low = 5;
  candles[13].open = 7;
  candles[13].close = 5.5;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BEARISH");
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 6);
  console.log("Test 10 passed");
}



// TEST 11: No confirmed close crossing must leave the structure event as NONE.
{
  const result = analyzeMarketStructure(bullishCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 11 passed");
}

// TEST 12: A wick above resistance without a closing break must not count as BOS.
{
  const candles = bullishCandles();
  candles[13].high = 25;
  candles[13].open = 18;
  candles[13].close = 21;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 12 passed");
}

// TEST 13: Closing exactly at a swing high is not a confirmed bullish break.
{
  const candles = bullishCandles();
  candles[13].high = 23;
  candles[13].open = 18;
  candles[13].close = 22;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  console.log("Test 13 passed");
}

// TEST 14: Remaining above a level already crossed on the previous candle is not a new break.
{
  const candles = bullishCandles();
  candles[12].high = 25;
  candles[12].open = 20;
  candles[12].close = 23;
  candles[13].high = 26;
  candles[13].low = 13;
  candles[13].open = 23;
  candles[13].close = 24;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 14 passed");
}

// TEST 15: A bullish break against bearish structure must be classified as CHOCH.
{
  const candles = bearishCandles();
  candles[12].high = 19;
  candles[12].low = 8;
  candles[12].open = 15;
  candles[12].close = 19;
  candles[13].high = 22;
  candles[13].low = 7;
  candles[13].open = 19;
  candles[13].close = 21;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BEARISH");
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 20);
  console.log("Test 15 passed");
}

// TEST 16: A bearish break against bullish structure must be classified as CHOCH.
{
  const candles = bullishCandles();
  candles[12].high = 16;
  candles[12].low = 8;
  candles[12].open = 12;
  candles[12].close = 8;
  candles[13].high = 17;
  candles[13].low = 5;
  candles[13].open = 12;
  candles[13].close = 6;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 8);
  console.log("Test 16 passed");
}

// TEST 17: A market without enough confirmed swing points must be rejected safely.
{
  const candles = buildCandles(
    Array(14).fill(12),
    Array(14).fill(8)
  );

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_SWINGS");
  assert.strictEqual(result.swingHighsFound, 0);
  assert.strictEqual(result.swingLowsFound, 0);
  console.log("Test 17 passed");
}

// TEST 18: Equal adjacent highs must not be treated as a confirmed swing high.
{
  const candles = bullishCandles();
  candles[4].high = 20;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_SWINGS");
  assert.strictEqual(result.swingHighsFound, 1);
  console.log("Test 18 passed");
}

// TEST 19: Analysis statistics must report the exact number of candles processed.
{
  const candles = bullishCandles();
  const result = analyzeMarketStructure(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.candlesAnalyzed, candles.length);
  assert.strictEqual(result.statistics.swingHighsFound, 2);
  assert.strictEqual(result.statistics.swingLowsFound, 2);
  console.log("Test 19 passed");
}

// TEST 20: Latest confirmed swing records must preserve their source indices and timestamps.
{
  const candles = bullishCandles();
  const result = analyzeMarketStructure(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.index, 8);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.datetime, candles[8].datetime);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.index, 9);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.datetime, candles[9].datetime);
  console.log("Test 20 passed");
}

// TEST 21: A new extreme high in the final candle must not be treated as a confirmed swing.
{
  const candles = bullishCandles();
  candles[13].high = 40;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.index, 8);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.price, 22);
  console.log("Test 21 passed");
}

// TEST 22: A new extreme low in the final candle must not be treated as a confirmed swing.
{
  const candles = bullishCandles();
  candles[13].low = 1;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.index, 9);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.price, 8);
  console.log("Test 22 passed");
}

// TEST 23: Equality with the second candle to the right invalidates a swing high.
{
  const candles = bullishCandles();
  candles[10].high = 22;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_SWINGS");
  assert.strictEqual(result.swingHighsFound, 1);
  console.log("Test 23 passed");
}

// TEST 24: Equality with the second candle to the right invalidates a swing low.
{
  const candles = bullishCandles();
  candles[11].low = 8;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_SWINGS");
  assert.strictEqual(result.swingLowsFound, 1);
  console.log("Test 24 passed");
}

// TEST 25: A confirmed swing high without a datetime must expose null metadata.
{
  const candles = bullishCandles();
  delete candles[8].datetime;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.index, 8);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.datetime, null);
  console.log("Test 25 passed");
}

// TEST 26: A confirmed swing low without a datetime must expose null metadata.
{
  const candles = bullishCandles();
  delete candles[9].datetime;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.index, 9);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.datetime, null);
  console.log("Test 26 passed");
}

// TEST 27: A bullish close break in ranging structure must be classified as BULLISH_BREAK.
{
  const candles = buildCandles(
    [10, 11, 12, 20, 12, 11, 13, 14, 22, 14, 13, 15, 16, 17],
    [8, 9, 10, 11, 9, 7, 9, 10, 11, 6, 10, 9, 8, 7]
  );
  candles[12].high = 22;
  candles[12].open = 15;
  candles[12].close = 21;
  candles[13].high = 24;
  candles[13].low = 7;
  candles[13].open = 18;
  candles[13].close = 23;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "RANGING");
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BREAK");
  assert.strictEqual(result.marketStructure.brokenLevel, 22);
  console.log("Test 27 passed");
}

// TEST 28: A bearish close break in ranging structure must be classified as BEARISH_BREAK.
{
  const candles = buildCandles(
    [10, 11, 12, 20, 12, 11, 13, 14, 22, 14, 13, 15, 16, 17],
    [8, 9, 10, 11, 9, 7, 9, 10, 11, 6, 10, 9, 8, 7]
  );
  candles[12].high = 16;
  candles[12].low = 7;
  candles[12].open = 9;
  candles[12].close = 8;
  candles[13].high = 17;
  candles[13].low = 4;
  candles[13].open = 7;
  candles[13].close = 5;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "RANGING");
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_BREAK");
  assert.strictEqual(result.marketStructure.brokenLevel, 6);
  console.log("Test 28 passed");
}

// TEST 29: Zero or negative OHLC prices must be rejected as invalid market data.
{
  const zeroPriceCandles = bullishCandles();
  zeroPriceCandles[0].open = 0;

  const negativePriceCandles = bullishCandles();
  negativePriceCandles[0].low = -1;

  const zeroResult = analyzeMarketStructure(zeroPriceCandles);
  const negativeResult = analyzeMarketStructure(negativePriceCandles);

  assert.strictEqual(zeroResult.success, false);
  assert.strictEqual(zeroResult.status, "INSUFFICIENT_DATA");
  assert.strictEqual(negativeResult.success, false);
  assert.strictEqual(negativeResult.status, "INSUFFICIENT_DATA");
  console.log("Test 29 passed");
}

// TEST 30: Reported completed-candle closes must match the actual input candles.
{
  const candles = bullishCandles();
  const result = analyzeMarketStructure(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.marketStructure.previousCompletedClose,
    candles[candles.length - 2].close
  );
  assert.strictEqual(
    result.marketStructure.latestCompletedClose,
    candles[candles.length - 1].close
  );
  console.log("Test 30 passed");
}

// TEST 31: Exactly 12 valid candles are sufficient when they contain enough confirmed swings.
{
  const candles = bullishCandles().slice(0, 12);
  const result = analyzeMarketStructure(candles);

  assert.strictEqual(candles.length, 12);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  assert.strictEqual(result.statistics.candlesAnalyzed, 12);
  console.log("Test 31 passed");
}

// TEST 32: NaN in an OHLC field must be rejected.
{
  const candles = bullishCandles();
  candles[0].open = NaN;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 32 passed");
}

// TEST 33: Positive Infinity in an OHLC field must be rejected.
{
  const candles = bullishCandles();
  candles[0].high = Infinity;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 33 passed");
}

// TEST 34: Negative Infinity in an OHLC field must be rejected.
{
  const candles = bullishCandles();
  candles[0].low = -Infinity;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 34 passed");
}

// TEST 35: A candle closing above its reported high must be rejected.
{
  const candles = bullishCandles();
  candles[1].close = candles[1].high + 0.1;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 35 passed");
}

// TEST 36: A candle with its low above its close must be rejected.
{
  const candles = bullishCandles();
  candles[1].low = candles[1].close + 0.1;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 36 passed");
}

// TEST 37: An open exactly equal to the candle high is valid OHLC data.
{
  const candles = bullishCandles();
  candles[0].open = candles[0].high;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  console.log("Test 37 passed");
}

// TEST 38: A close exactly equal to the candle low is valid OHLC data.
{
  const candles = bullishCandles();
  candles[0].close = candles[0].low;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  console.log("Test 38 passed");
}

// TEST 39: A bullish break is detected when the previous close equals the swing-high level.
{
  const candles = bullishCandles();
  candles[12].high = 22;
  candles[12].open = 15;
  candles[12].close = 22;
  candles[13].high = 24;
  candles[13].low = 13;
  candles[13].open = 18;
  candles[13].close = 23;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 22);
  console.log("Test 39 passed");
}

// TEST 40: A bearish break is detected when the previous close equals the swing-low level.
{
  const candles = bearishCandles();
  candles[12].high = 11;
  candles[12].low = 6;
  candles[12].open = 7;
  candles[12].close = 6;
  candles[13].high = 10;
  candles[13].low = 5;
  candles[13].open = 7;
  candles[13].close = 5.5;

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 6);
  console.log("Test 40 passed");
}

// TEST 41: Bullish structure must report the expected higher-high and higher-low flags only.
{
  const result = analyzeMarketStructure(bullishCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.patterns.higherHigh, true);
  assert.strictEqual(result.marketStructure.patterns.higherLow, true);
  assert.strictEqual(result.marketStructure.patterns.lowerHigh, false);
  assert.strictEqual(result.marketStructure.patterns.lowerLow, false);
  console.log("Test 41 passed");
}

// TEST 42: Bearish structure must report the expected lower-high and lower-low flags only.
{
  const result = analyzeMarketStructure(bearishCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.patterns.lowerHigh, true);
  assert.strictEqual(result.marketStructure.patterns.lowerLow, true);
  assert.strictEqual(result.marketStructure.patterns.higherHigh, false);
  assert.strictEqual(result.marketStructure.patterns.higherLow, false);
  console.log("Test 42 passed");
}

// TEST 43: A mixed structure must not incorrectly set all four directional pattern flags.
{
  const candles = buildCandles(
    [10, 11, 12, 20, 12, 11, 13, 14, 22, 14, 13, 15, 16, 17],
    [8, 9, 10, 11, 9, 7, 9, 10, 11, 6, 10, 9, 8, 7]
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "RANGING");
  assert.strictEqual(result.marketStructure.patterns.higherHigh, true);
  assert.strictEqual(result.marketStructure.patterns.lowerLow, true);
  assert.strictEqual(result.marketStructure.patterns.higherLow, false);
  assert.strictEqual(result.marketStructure.patterns.lowerHigh, false);
  console.log("Test 43 passed");
}

// TEST 44: The latest confirmed swing-high record must match its source candle.
{
  const candles = bullishCandles();
  const result = analyzeMarketStructure(candles);
  const swing = result.marketStructure.lastConfirmedSwingHigh;
  assert.strictEqual(result.success, true);
  assert.strictEqual(swing.index, 8);
  assert.strictEqual(swing.price, candles[swing.index].high);
  assert.strictEqual(swing.datetime, candles[swing.index].datetime);
  console.log("Test 44 passed");
}

// TEST 45: The latest confirmed swing-low record must match its source candle.
{
  const candles = bullishCandles();
  const result = analyzeMarketStructure(candles);
  const swing = result.marketStructure.lastConfirmedSwingLow;
  assert.strictEqual(result.success, true);
  assert.strictEqual(swing.index, 9);
  assert.strictEqual(swing.price, candles[swing.index].low);
  assert.strictEqual(swing.datetime, candles[swing.index].datetime);
  console.log("Test 45 passed");
}

// TEST 46: The confirmed swing-high index must have the required two candles on each side.
{
  const candles = bullishCandles();
  const result = analyzeMarketStructure(candles);
  const index = result.marketStructure.lastConfirmedSwingHigh.index;
  assert.strictEqual(result.success, true);
  assert.ok(index >= 2);
  assert.ok(index + 2 < candles.length);
  console.log("Test 46 passed");
}

// TEST 47: The confirmed swing-low index must have the required two candles on each side.
{
  const candles = bullishCandles();
  const result = analyzeMarketStructure(candles);
  const index = result.marketStructure.lastConfirmedSwingLow.index;
  assert.strictEqual(result.success, true);
  assert.ok(index >= 2);
  assert.ok(index + 2 < candles.length);
  console.log("Test 47 passed");
}

// TEST 48: Market-structure analysis must not mutate the supplied candle data.
{
  const candles = bullishCandles();
  const original = JSON.stringify(candles);
  analyzeMarketStructure(candles);
  assert.strictEqual(JSON.stringify(candles), original);
  console.log("Test 48 passed");
}

// TEST 49: Statistics must count every supplied candle, including the latest completed candle.
{
  const candles = bearishCandles();
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.candlesAnalyzed, candles.length);
  assert.strictEqual(result.marketStructure.latestCompletedClose, candles[candles.length - 1].close);
  console.log("Test 49 passed");
}

// TEST 50: The reported previous and latest swing levels must agree with the corresponding swing records.
{
  const candles = bearishCandles();
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.marketStructure.swingPoints.latestHigh,
    result.marketStructure.lastConfirmedSwingHigh.price
  );
  assert.strictEqual(
    result.marketStructure.swingPoints.latestLow,
    result.marketStructure.lastConfirmedSwingLow.price
  );
  console.log("Test 50 passed");
}

// TEST 51: Numeric strings must be rejected rather than silently coerced.
{
  const candles = bullishCandles();
  candles[0].open = String(candles[0].open);
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 51 passed");
}

// TEST 52: A missing OHLC field must be rejected.
{
  const candles = bullishCandles();
  delete candles[0].close;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 52 passed");
}

// TEST 53: A swing high without a datetime must expose null, not an invented timestamp.
{
  const candles = bullishCandles();
  delete candles[8].datetime;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.index, 8);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.datetime, null);
  console.log("Test 53 passed");
}

// TEST 54: A swing low with an empty datetime must expose null.
{
  const candles = bullishCandles();
  candles[9].datetime = "";
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.index, 9);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.datetime, null);
  console.log("Test 54 passed");
}

// TEST 55: The latest confirmed swing high must be at least two candles behind the latest candle.
{
  const candles = bullishCandles();
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.ok(result.marketStructure.lastConfirmedSwingHigh.index <= candles.length - 3);
  console.log("Test 55 passed");
}

// TEST 56: The latest confirmed swing low must be at least two candles behind the latest candle.
{
  const candles = bearishCandles();
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.ok(result.marketStructure.lastConfirmedSwingLow.index <= candles.length - 3);
  console.log("Test 56 passed");
}

// TEST 57: When no structural break occurs, brokenLevel must remain null.
{
  const result = analyzeMarketStructure(bullishCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 57 passed");
}

// TEST 58: A bullish BOS must identify the exact latest confirmed swing-high price as its broken level.
{
  const candles = bullishCandles();
  // Keep the wick-only candle from becoming a confirmed swing high.
  candles[12].high = 26;
  candles[12].open = 15;
  candles[12].close = 21;
  candles[13].high = 27;
  candles[13].low = 13;
  candles[13].open = 18;
  candles[13].close = 23;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(
    result.marketStructure.brokenLevel,
    result.marketStructure.lastConfirmedSwingHigh.price
  );
  console.log("Test 58 passed");
}

// TEST 59: A bearish BOS must identify the exact latest confirmed swing-low price as its broken level.
{
  const candles = bearishCandles();
  candles[12].close = 9;
  candles[13].high = 10;
  candles[13].low = 5;
  candles[13].open = 10;
  candles[13].close = 5.5;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_BOS");
  assert.strictEqual(
    result.marketStructure.brokenLevel,
    result.marketStructure.lastConfirmedSwingLow.price
  );
  console.log("Test 59 passed");
}

// TEST 60: Swing statistics must match the number of confirmed swing records exposed by the engine.
{
  const result = analyzeMarketStructure(bullishCandles());
  assert.strictEqual(result.success, true);
  assert.ok(result.statistics.swingHighsFound >= 2);
  assert.ok(result.statistics.swingLowsFound >= 2);
  assert.strictEqual(result.statistics.swingHighsFound, 2);
  assert.strictEqual(result.statistics.swingLowsFound, 2);
  console.log("Test 60 passed");
}

// TEST 61: Equal consecutive confirmed swing highs must not create a higher-high or lower-high trend.
{
  const candles = bullishCandles();
  candles[8].high = 20;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.patterns.higherHigh, false);
  assert.strictEqual(result.marketStructure.patterns.lowerHigh, false);
  assert.strictEqual(result.marketStructure.trend, "RANGING");
  console.log("Test 61 passed");
}

// TEST 62: Equal consecutive confirmed swing lows must not create a higher-low or lower-low trend.
{
  const candles = bearishCandles();
  candles[9].low = 7;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.patterns.higherLow, false);
  assert.strictEqual(result.marketStructure.patterns.lowerLow, false);
  assert.strictEqual(result.marketStructure.trend, "RANGING");
  console.log("Test 62 passed");
}

// TEST 63: A lower high combined with a higher low must remain classified as ranging.
{
  const candles = buildCandles(
    [10, 11, 12, 22, 12, 11, 13, 14, 20, 14, 13, 15, 16, 17],
    [8, 9, 10, 11, 9, 7, 9, 10, 11, 8, 10, 11, 12, 13]
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.patterns.lowerHigh, true);
  assert.strictEqual(result.marketStructure.patterns.higherLow, true);
  assert.strictEqual(result.marketStructure.trend, "RANGING");
  console.log("Test 63 passed");
}

// TEST 64: A higher high combined with a lower low must remain classified as ranging.
{
  const candles = buildCandles(
    [10, 11, 12, 20, 12, 11, 13, 14, 22, 14, 13, 15, 16, 17],
    [8, 9, 10, 11, 9, 7, 9, 10, 11, 6, 10, 9, 8, 7]
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.patterns.higherHigh, true);
  assert.strictEqual(result.marketStructure.patterns.lowerLow, true);
  assert.strictEqual(result.marketStructure.trend, "RANGING");
  console.log("Test 64 passed");
}

// TEST 65: Confirmed swing-high records must be ordered from earlier to later candle indices.
{
  const result = analyzeMarketStructure(bullishCandles());
  assert.strictEqual(result.success, true);
  assert.ok(
    result.marketStructure.lastConfirmedSwingHigh.index >= 0
  );
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.index, 8);
  console.log("Test 65 passed");
}

// TEST 66: Confirmed swing-low records must identify a candle before the latest completed candle.
{
  const candles = bearishCandles();
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.ok(
    result.marketStructure.lastConfirmedSwingLow.index <
      candles.length - 1
  );
  console.log("Test 66 passed");
}

// TEST 67: Changing timestamps alone must not change the detected trend or structure event.
{
  const original = bullishCandles();
  const changed = bullishCandles().map((candle, index) => ({
    ...candle,
    datetime: `2030-01-01T00:${String(index).padStart(2, "0")}:00Z`
  }));
  const originalResult = analyzeMarketStructure(original);
  const changedResult = analyzeMarketStructure(changed);
  assert.strictEqual(originalResult.success, true);
  assert.strictEqual(changedResult.success, true);
  assert.strictEqual(changedResult.marketStructure.trend, originalResult.marketStructure.trend);
  assert.strictEqual(changedResult.marketStructure.structureEvent, originalResult.marketStructure.structureEvent);
  console.log("Test 67 passed");
}

// TEST 68: Uniformly scaling all OHLC prices must preserve the detected trend and BOS direction.
{
  const original = bullishCandles();
  original[12].high = 22;
  original[12].open = 15;
  original[12].close = 21;
  original[13].high = 24;
  original[13].low = 13;
  original[13].open = 18;
  original[13].close = 23;
  const scaled = original.map(candle => ({
    ...candle,
    open: candle.open * 10,
    high: candle.high * 10,
    low: candle.low * 10,
    close: candle.close * 10
  }));
  const originalResult = analyzeMarketStructure(original);
  const scaledResult = analyzeMarketStructure(scaled);
  assert.strictEqual(originalResult.success, true);
  assert.strictEqual(scaledResult.success, true);
  assert.strictEqual(originalResult.marketStructure.trend, scaledResult.marketStructure.trend);
  assert.strictEqual(originalResult.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(scaledResult.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(scaledResult.marketStructure.brokenLevel, originalResult.marketStructure.brokenLevel * 10);
  console.log("Test 68 passed");
}

// TEST 69: Adding a constant price offset must preserve trend and BOS classification.
{
  const original = bullishCandles();
  original[12].high = 22;
  original[12].open = 15;
  original[12].close = 21;
  original[13].high = 24;
  original[13].low = 13;
  original[13].open = 18;
  original[13].close = 23;
  const offset = 100;
  const shifted = original.map(candle => ({
    ...candle,
    open: candle.open + offset,
    high: candle.high + offset,
    low: candle.low + offset,
    close: candle.close + offset
  }));
  const originalResult = analyzeMarketStructure(original);
  const shiftedResult = analyzeMarketStructure(shifted);
  assert.strictEqual(originalResult.success, true);
  assert.strictEqual(shiftedResult.success, true);
  assert.strictEqual(shiftedResult.marketStructure.trend, originalResult.marketStructure.trend);
  assert.strictEqual(shiftedResult.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(shiftedResult.marketStructure.structureEvent, originalResult.marketStructure.structureEvent);
  assert.strictEqual(shiftedResult.marketStructure.brokenLevel, originalResult.marketStructure.brokenLevel + offset);
  console.log("Test 69 passed");
}

// TEST 70: Price scaling must preserve the number of confirmed swing highs and lows.
{
  const original = bearishCandles();
  const scaled = original.map(candle => ({
    ...candle,
    open: candle.open * 100,
    high: candle.high * 100,
    low: candle.low * 100,
    close: candle.close * 100
  }));
  const originalResult = analyzeMarketStructure(original);
  const scaledResult = analyzeMarketStructure(scaled);
  assert.strictEqual(originalResult.success, true);
  assert.strictEqual(scaledResult.success, true);
  assert.strictEqual(scaledResult.statistics.swingHighsFound, originalResult.statistics.swingHighsFound);
  assert.strictEqual(scaledResult.statistics.swingLowsFound, originalResult.statistics.swingLowsFound);
  console.log("Test 70 passed");
}



// TEST 71: A null candle entry must be rejected safely instead of throwing.
{
  const candles = bullishCandles();
  candles[5] = null;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 71 passed");
}

// TEST 72: An undefined candle entry must be rejected safely.
{
  const candles = bullishCandles();
  candles[5] = undefined;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 72 passed");
}

// TEST 73: A sparse candle array must be rejected rather than skipping its missing slot.
{
  const candles = bullishCandles();
  delete candles[5];
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 73 passed");
}

// TEST 74: An array used as a candle record must be rejected.
{
  const candles = bullishCandles();
  candles[5] = [15, 16, 14, 15];
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 74 passed");
}

// TEST 75: A string used as a candle record must be rejected.
{
  const candles = bullishCandles();
  candles[5] = "not-a-candle";
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 75 passed");
}

// TEST 76: A numeric primitive used as a candle record must be rejected.
{
  const candles = bullishCandles();
  candles[5] = 123;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 76 passed");
}

// TEST 77: A boolean used as a candle record must be rejected.
{
  const candles = bullishCandles();
  candles[5] = false;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 77 passed");
}

// TEST 78: A Date object without OHLC fields must be rejected as a candle.
{
  const candles = bullishCandles();
  candles[5] = new Date("2026-12-28T00:00:00Z");
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 78 passed");
}

// TEST 79: An object with missing OHLC fields must be rejected.
{
  const candles = bullishCandles();
  candles[5] = { open: 10, high: 12, low: 9 };
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 79 passed");
}

// TEST 80: A candle entry with a non-finite OHLC value must be rejected.
{
  const candles = bullishCandles();
  candles[5] = { ...candles[5], close: NaN };
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 80 passed");
}

// TEST 81: A previously broken swing high must not generate a second break after a retest.
{
  const result = analyzeMarketStructure(bullishConsumedLevelCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.price, 22);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 81 passed");
}

// TEST 82: A prior wick above a swing high does not consume the level when its candle closes below.
{
  const candles = bullishCandles();
  candles[11].high = 25;
  candles[11].open = 15;
  candles[11].close = 21;
  // Keep the wick-only candle from becoming a confirmed swing high.
  candles[12].high = 26;
  candles[12].open = 15;
  candles[12].close = 21;
  candles[13].high = 27;
  candles[13].low = 13;
  candles[13].open = 18;
  candles[13].close = 23;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 22);
  console.log("Test 82 passed");
}

// TEST 83: A prior gap-close above the swing high consumes that level.
{
  const candles = bullishConsumedLevelCandles();
  candles[11].open = 23;
  candles[11].high = 25;
  candles[11].close = 24;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  console.log("Test 83 passed");
}

// TEST 84: A fresh confirmed swing high can produce a new break after an older level was consumed.
{
  const candles = bullishConsumedLevelCandles();
  // Confirm the new high at index 11 with two lower candles, then break it later.
  candles[12].high = 21;
  candles[13].high = 23;
  candles[13].low = 13;
  candles[13].open = 20;
  candles[13].close = 22;
  candles.push(
    { open: 20, high: 22, low: 13, close: 20 },
    { open: 23, high: 26, low: 19, close: 25 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.index, 11);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.price, 24);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 24);
  console.log("Test 84 passed");
}

// TEST 85: A close exactly at the swing-high level does not count as a prior break.
{
  const candles = bullishCandles();
  candles[11].high = 24;
  candles[11].open = 20;
  candles[11].close = 22;
  candles[12].high = 21;
  candles[12].low = 13;
  candles[12].open = 18;
  candles[12].close = 20;
  candles[13].high = 24;
  candles[13].low = 13;
  candles[13].open = 20;
  candles[13].close = 23;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 22);
  console.log("Test 85 passed");
}

// TEST 86: A prior wick below a swing low does not consume the level when its candle closes above.
{
  const candles = bearishCandles();
  candles[12].high = 10;
  candles[12].low = 5;
  candles[12].open = 8;
  candles[12].close = 8;
  candles[13].high = 9;
  candles[13].low = 5;
  candles[13].open = 8;
  candles[13].close = 5.5;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.price, 6);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 6);
  console.log("Test 86 passed");
}

// TEST 87: A close exactly at the swing-low level does not count as a prior bearish break.
{
  const candles = bearishCandles();
  candles[12].high = 10;
  candles[12].low = 5;
  candles[12].open = 8;
  candles[12].close = 6;
  candles[13].high = 9;
  candles[13].low = 5;
  candles[13].open = 8;
  candles[13].close = 5.5;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.price, 6);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 6);
  console.log("Test 87 passed");
}

// TEST 88: A previously broken swing low must not generate a second break after a retest.
{
  const result = analyzeMarketStructure(bearishConsumedLevelCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.price, 6);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 88 passed");
}

// TEST 89: A prior gap-down close below the swing low also consumes that level.
{
  const candles = bearishConsumedLevelCandles();
  candles[12].open = 5;
  candles[12].high = 9;
  candles[12].low = 4;
  candles[12].close = 5;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.price, 6);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 89 passed");
}

// TEST 90: Equality with the first candle to the left invalidates a swing high.
{
  const candles = bullishCandles();
  candles[7].high = 22;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_SWINGS");
  assert.strictEqual(result.swingHighsFound, 1);
  console.log("Test 90 passed");
}

// TEST 91: Equality with the second candle to the left invalidates a swing high.
{
  const candles = bullishCandles();
  candles[6].high = 22;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_SWINGS");
  assert.strictEqual(result.swingHighsFound, 1);
  console.log("Test 91 passed");
}

// TEST 92: Equality with the first candle to the left invalidates a swing low.
{
  const candles = bullishCandles();
  candles[8].low = 8;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_SWINGS");
  assert.strictEqual(result.swingLowsFound, 1);
  console.log("Test 92 passed");
}

// TEST 93: Equality with the second candle to the left invalidates a swing low.
{
  const candles = bullishCandles();
  candles[7].low = 8;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_SWINGS");
  assert.strictEqual(result.swingLowsFound, 1);
  console.log("Test 93 passed");
}



// TEST 94: Equality with the first candle to the right invalidates a swing high.
{
  const candles = bullishCandles();
  candles[9].high = 22;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_SWINGS");
  assert.strictEqual(result.swingHighsFound, 1);
  console.log("Test 94 passed");
}

// TEST 95: Equality with the first candle to the right invalidates a swing low.
{
  const candles = bullishCandles();
  candles[10].low = 8;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_SWINGS");
  assert.strictEqual(result.swingLowsFound, 1);
  console.log("Test 95 passed");
}



// TEST 96: A bearish break already completed on the previous candle must not be reported again.
{
  const candles = bearishCandles();
  candles[12].high = 10;
  candles[12].low = 5;
  candles[12].open = 8;
  candles[12].close = 5.5;
  candles[13].high = 9;
  candles[13].low = 4;
  candles[13].open = 5.5;
  candles[13].close = 5;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 96 passed");
}

// TEST 97: A bullish gap-open above resistance followed by a close above it must count as a bullish BOS.
{
  const candles = bullishCandles();
  candles[13].high = 25;
  candles[13].low = 13;
  candles[13].open = 23;
  candles[13].close = 24;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 22);
  console.log("Test 97 passed");
}

// TEST 98: A bearish gap-open below support followed by a close below it must count as a bearish BOS.
{
  const candles = bearishCandles();
  candles[13].high = 9;
  candles[13].low = 4;
  candles[13].open = 5;
  candles[13].close = 5;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 6);
  console.log("Test 98 passed");
}

// TEST 99: A bearish candle wick below support that closes above support must not count as a bearish break.
{
  const candles = bearishCandles();
  candles[13].high = 9;
  candles[13].low = 4;
  candles[13].open = 8;
  candles[13].close = 7;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 99 passed");
}

// TEST 100: A bullish candle wick below support that closes back above support must not count as a bearish break.
{
  const candles = bullishCandles();
  candles[13].high = 17;
  candles[13].low = 5;
  candles[13].open = 12;
  candles[13].close = 9;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 100 passed");
}

// TEST 101: A higher low formed after bullish BOS must not replace the protected low.
{
  const candles = bullishCandles();
  candles.push(
    { open: 18, high: 25, low: 15, close: 24 },
    { open: 24, high: 24, low: 13, close: 14 },
    { open: 14, high: 16, low: 12, close: 13 },
    { open: 14, high: 17, low: 14, close: 15 },
    { open: 15, high: 18, low: 15, close: 16 },
    { open: 16, high: 17, low: 11, close: 11 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true, JSON.stringify(result));
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 101 passed");
}

// TEST 102: A bearish close through the protected bullish swing low must be CHOCH.
{
  const candles = bullishCandles();
  candles.push(
    { open: 18, high: 25, low: 15, close: 24 },
    { open: 24, high: 24, low: 13, close: 14 },
    { open: 14, high: 16, low: 12, close: 13 },
    { open: 14, high: 17, low: 14, close: 15 },
    { open: 15, high: 18, low: 15, close: 16 },
    { open: 16, high: 17, low: 7, close: 7 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 8);
  console.log("Test 102 passed");
}

// TEST 103: A lower high formed after bearish BOS must not replace the protected high.
{
  const candles = bearishCandles();
  candles.push(
    // Confirm a bearish BOS below the original swing low of 6.
    { open: 8, high: 9, low: 4, close: 5 },
    { open: 5, high: 15, low: 4, close: 14 },
    { open: 14, high: 16, low: 10, close: 13 },
    { open: 13, high: 14, low: 9, close: 10 },
    { open: 10, high: 13, low: 8, close: 9 },
    { open: 9, high: 18, low: 9, close: 17 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 103 passed");
}

// TEST 104: A bullish close through the protected bearish swing high must be CHOCH.
{
  const candles = bearishCandles();
  candles.push(
    // Confirm a bearish BOS below the original swing low of 6.
    { open: 8, high: 9, low: 4, close: 5 },
    { open: 5, high: 15, low: 4, close: 14 },
    { open: 14, high: 16, low: 10, close: 13 },
    { open: 13, high: 14, low: 9, close: 10 },
    { open: 10, high: 13, low: 8, close: 9 },
    { open: 9, high: 22, low: 9, close: 21 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 20);
  console.log("Test 104 passed");
}



// TEST 105: A wick below the protected bullish swing low that closes back above it is not CHOCH.
{
  const candles = bullishCandles();
  candles.push(
    { open: 18, high: 25, low: 15, close: 24 },
    { open: 24, high: 24, low: 13, close: 14 },
    { open: 14, high: 16, low: 12, close: 13 },
    { open: 14, high: 17, low: 14, close: 15 },
    { open: 15, high: 18, low: 15, close: 16 },
    { open: 16, high: 17, low: 7, close: 9 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 105 passed");
}

// TEST 106: A close exactly at the protected bullish swing low is not a bearish CHOCH.
{
  const candles = bullishCandles();
  candles.push(
    { open: 18, high: 25, low: 15, close: 24 },
    { open: 24, high: 24, low: 13, close: 14 },
    { open: 14, high: 16, low: 12, close: 13 },
    { open: 14, high: 17, low: 14, close: 15 },
    { open: 15, high: 18, low: 15, close: 16 },
    { open: 16, high: 17, low: 7, close: 8 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 106 passed");
}

// TEST 107: A wick above the protected bearish swing high that closes back below it is not CHOCH.
{
  const candles = bearishCandles();
  candles.push(
    { open: 8, high: 9, low: 4, close: 5 },
    { open: 5, high: 15, low: 4, close: 14 },
    { open: 14, high: 16, low: 10, close: 13 },
    { open: 13, high: 14, low: 9, close: 10 },
    { open: 10, high: 13, low: 8, close: 9 },
    { open: 9, high: 22, low: 9, close: 19 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 107 passed");
}

// TEST 108: A close exactly at the protected bearish swing high is not a bullish CHOCH.
{
  const candles = bearishCandles();
  candles.push(
    { open: 8, high: 9, low: 4, close: 5 },
    { open: 5, high: 15, low: 4, close: 14 },
    { open: 14, high: 16, low: 10, close: 13 },
    { open: 13, high: 14, low: 9, close: 10 },
    { open: 10, high: 13, low: 8, close: 9 },
    { open: 9, high: 22, low: 9, close: 20 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 108 passed");
}



// TEST 109: A close below the protected bullish low after the prior close equals that low must trigger CHOCH.
{
  const candles = bullishCandles();
  candles.push(
    { open: 18, high: 25, low: 15, close: 24 },
    { open: 9, high: 10, low: 8, close: 8 },
    { open: 8, high: 9, low: 6, close: 7 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 8);
  console.log("Test 109 passed");
}

// TEST 110: A gap-down candle opening below the protected bullish low and closing below it must trigger CHOCH.
{
  const candles = bullishCandles();
  candles.push(
    { open: 18, high: 25, low: 15, close: 24 },
    { open: 7, high: 9, low: 6, close: 7 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 8);
  console.log("Test 110 passed");
}

// TEST 111: A close above the protected bearish high after the prior close equals that high must trigger CHOCH.
{
  const candles = bearishCandles();
  candles.push(
    { open: 8, high: 9, low: 4, close: 5 },
    { open: 19, high: 20, low: 18, close: 20 },
    { open: 20, high: 22, low: 19, close: 21 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 20);
  console.log("Test 111 passed");
}

// TEST 112: A gap-up candle opening above the protected bearish high and closing above it must trigger CHOCH.
{
  const candles = bearishCandles();
  candles.push(
    { open: 8, high: 9, low: 4, close: 5 },
    { open: 22, high: 23, low: 21, close: 22 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 20);
  console.log("Test 112 passed");
}

// TEST 113: A gap below the protected bullish low that closes back above it is only a sweep, not CHOCH.
{
  const candles = bullishCandles();
  candles.push(
    { open: 18, high: 25, low: 15, close: 24 },
    { open: 7, high: 10, low: 6, close: 9 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 113 passed");
}

// TEST 114: A gap above the protected bearish high that closes back below it is only a sweep, not CHOCH.
{
  const candles = bearishCandles();
  candles.push(
    { open: 8, high: 9, low: 4, close: 5 },
    { open: 22, high: 23, low: 19, close: 19 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 114 passed");
}

// TEST 115: A later close below the protected bullish low must trigger CHOCH after an earlier sweep recovered.
{
  const candles = bullishCandles();
  candles.push(
    { open: 18, high: 25, low: 15, close: 24 },
    { open: 9, high: 10, low: 7, close: 9 },
    { open: 9, high: 10, low: 6, close: 7 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 8);
  console.log("Test 115 passed");
}

// TEST 116: A later close above the protected bearish high must trigger CHOCH after an earlier sweep rejected.
{
  const candles = bearishCandles();
  candles.push(
    { open: 8, high: 9, low: 4, close: 5 },
    { open: 19, high: 22, low: 18, close: 19 },
    { open: 21, high: 22, low: 20, close: 21 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 20);
  console.log("Test 116 passed");
}

// TEST 117: A gap below the protected bullish low that closes exactly at the level is not CHOCH.
{
  const candles = bullishCandles();
  candles.push(
    { open: 18, high: 25, low: 15, close: 24 },
    { open: 7, high: 9, low: 6, close: 8 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 117 passed");
}

// TEST 118: A swing low confirmed by the historical bullish-break candle cannot become its protected low.
{
  const candles = bullishCandles();
  // Index 5 is a candidate swing low at 7, but index 7 is its second
  // right-hand confirmation candle. The bullish break occurs at index 6,
  // before that swing low is confirmed.
  candles[6].high = 21;
  candles[6].open = 15;
  candles[6].close = 21;
  candles.push({ open: 7, high: 9, low: 5, close: 6 });

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true, JSON.stringify(result));
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 8);
  console.log("Test 118 passed");
}

// TEST 119: A swing high confirmed by the historical bearish-break candle cannot become its protected high.
{
  const candles = bearishCandles();
  // Index 5 is a candidate swing high at 23, but index 7 is its second
  // right-hand confirmation candle. The bearish break occurs at index 6.
  candles[5].high = 23;
  candles[6].low = 5;
  candles[6].open = 8;
  candles[6].close = 6.5;
  candles[13].open = 8.5;
  candles[13].close = 10;
  candles.push({ open: 15, high: 21, low: 14, close: 20 });

  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true, JSON.stringify(result));
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.strictEqual(result.marketStructure.brokenLevel, null);
  console.log("Test 119 passed");
}
// TEST 120: Frozen candle arrays and records must be analyzable without attempted mutation.
{
  const candles = bullishCandles().map(candle => Object.freeze({ ...candle }));
  Object.freeze(candles);
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  console.log("Test 120 passed");
}

// TEST 121: Unrelated provider metadata must not alter OHLC market-structure analysis.
{
  const baseline = analyzeMarketStructure(bullishCandles());
  const candles = bullishCandles().map((candle, index) => ({
    ...candle,
    volume: index % 2 === 0 ? 0 : 12345,
    spread: 0.7,
    provider: "fixture",
    metadata: { sourceIndex: index }
  }));
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, baseline.marketStructure.trend);
  assert.strictEqual(result.marketStructure.structureEvent, baseline.marketStructure.structureEvent);
  assert.deepStrictEqual(result.marketStructure.swingPoints, baseline.marketStructure.swingPoints);
  console.log("Test 121 passed");
}

// TEST 122: Zero-volume metadata must not invalidate otherwise valid OHLC candles.
{
  const candles = bullishCandles().map(candle => ({ ...candle, volume: 0 }));
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  console.log("Test 122 passed");
}

// TEST 123: Non-finite volume metadata must not contaminate OHLC-only structure calculations.
{
  const candles = bullishCandles().map(candle => ({ ...candle, volume: NaN }));
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  console.log("Test 123 passed");
}

// TEST 124: Duplicate timestamps must not collapse distinct swing points or their candle indices.
{
  const candles = bullishCandles().map(candle => ({ ...candle, datetime: "2026-12-28T00:00:00Z" }));
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.index, 8);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.index, 9);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.datetime, "2026-12-28T00:00:00Z");
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.datetime, "2026-12-28T00:00:00Z");
  console.log("Test 124 passed");
}

// TEST 125: Null timestamps must be represented as null in confirmed swing metadata.
{
  const candles = bullishCandles();
  candles[8].datetime = null;
  candles[9].datetime = null;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingHigh.datetime, null);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.datetime, null);
  console.log("Test 125 passed");
}

// TEST 126: Valid candle records with null prototypes must be accepted.
{
  const candles = bullishCandles().map(candle => Object.assign(Object.create(null), candle));
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.swingPoints.latestHigh, 22);
  console.log("Test 126 passed");
}

// TEST 127: Repeated analysis of unchanged candles must return deterministic structure results.
{
  const candles = bullishCandles();
  const first = analyzeMarketStructure(candles);
  const second = analyzeMarketStructure(candles);
  assert.strictEqual(first.success, true);
  assert.strictEqual(second.success, true);
  assert.deepStrictEqual(second.marketStructure, first.marketStructure);
  assert.deepStrictEqual(second.statistics, first.statistics);
  console.log("Test 127 passed");
}

// TEST 128: Fractional price scaling must preserve bullish BOS classification and scale its broken level.
{
  const candles = bullishCandles().map(candle => ({
    ...candle,
    open: candle.open * 0.1,
    high: candle.high * 0.1,
    low: candle.low * 0.1,
    close: candle.close * 0.1
  }));
  candles[12].high = 2.2;
  candles[12].open = 1.5;
  candles[12].close = 2.1;
  candles[13].high = 2.4;
  candles[13].low = 1.3;
  candles[13].open = 1.8;
  candles[13].close = 2.3;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 2.2);
  console.log("Test 128 passed");
}

// TEST 129: A fractional positive price offset must preserve bullish BOS classification.
{
  const candles = bullishCandles().map(candle => ({
    ...candle,
    open: candle.open + 0.25,
    high: candle.high + 0.25,
    low: candle.low + 0.25,
    close: candle.close + 0.25
  }));
  candles[12].high = 22.25;
  candles[12].open = 15.25;
  candles[12].close = 22.25;
  candles[13].high = 24.25;
  candles[13].low = 13.25;
  candles[13].open = 18.25;
  candles[13].close = 23.25;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 22.25);
  console.log("Test 129 passed");
}
// TEST 130: Fractionally scaled bearish BOS must preserve its direction and broken level.
{
  const candles = bearishCandles().map(candle => ({
    ...candle,
    open: candle.open * 0.1,
    high: candle.high * 0.1,
    low: candle.low * 0.1,
    close: candle.close * 0.1
  }));
  candles[12].close = 0.9;
  candles[13].high = 1;
  candles[13].low = 0.5;
  candles[13].open = 0.7;
  candles[13].close = 0.55;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_BOS");
  assert.ok(Math.abs(result.marketStructure.brokenLevel - 0.6) < 1e-12);
  console.log("Test 130 passed");
}

// TEST 131: A positive fractional offset must preserve bearish BOS classification.
{
  const candles = bearishCandles().map(candle => ({
    ...candle,
    open: candle.open + 0.25,
    high: candle.high + 0.25,
    low: candle.low + 0.25,
    close: candle.close + 0.25
  }));
  candles[12].close = 9.25;
  candles[13].high = 10.25;
  candles[13].low = 5.25;
  candles[13].open = 7.25;
  candles[13].close = 5.75;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_BOS");
  assert.strictEqual(result.marketStructure.brokenLevel, 6.25);
  console.log("Test 131 passed");
}

// TEST 132: Fractional scaling must preserve bullish CHOCH and scale its protected level.
{
  const candles = bearishCandles().map(candle => ({
    ...candle,
    open: candle.open * 0.1,
    high: candle.high * 0.1,
    low: candle.low * 0.1,
    close: candle.close * 0.1
  }));
  candles[12].high = 1.9;
  candles[12].low = 0.8;
  candles[12].open = 1.5;
  candles[12].close = 1.9;
  candles[13].high = 2.2;
  candles[13].low = 0.7;
  candles[13].open = 1.9;
  candles[13].close = 2.1;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 2);
  console.log("Test 132 passed");
}

// TEST 133: Fractional scaling must preserve bearish CHOCH and scale its protected level.
{
  const candles = bullishCandles().map(candle => ({
    ...candle,
    open: candle.open * 0.1,
    high: candle.high * 0.1,
    low: candle.low * 0.1,
    close: candle.close * 0.1
  }));
  candles[12].high = 1.6;
  candles[12].low = 0.8;
  candles[12].open = 1.2;
  candles[12].close = 0.8;
  candles[13].high = 1.7;
  candles[13].low = 0.5;
  candles[13].open = 1.2;
  candles[13].close = 0.6;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 0.8);
  console.log("Test 133 passed");
}

// TEST 134: Very large but finite positive prices must remain analyzable.
{
  const candles = bullishCandles().map(candle => ({
    ...candle,
    open: candle.open * 1e100,
    high: candle.high * 1e100,
    low: candle.low * 1e100,
    close: candle.close * 1e100
  }));
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  console.log("Test 134 passed");
}

// TEST 135: Very small but positive finite prices must remain analyzable.
{
  const candles = bullishCandles().map(candle => ({
    ...candle,
    open: candle.open * 1e-100,
    high: candle.high * 1e-100,
    low: candle.low * 1e-100,
    close: candle.close * 1e-100
  }));
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  console.log("Test 135 passed");
}

// TEST 136: Negative zero must be rejected as a non-positive OHLC price.
{
  const candles = bullishCandles();
  candles[0].open = -0;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 136 passed");
}

// TEST 137: BigInt OHLC values must be rejected without throwing.
{
  const candles = bullishCandles();
  candles[0].open = 8n;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 137 passed");
}

// TEST 138: Symbol OHLC values must be rejected without throwing.
{
  const candles = bullishCandles();
  candles[0].high = Symbol("price");
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 138 passed");
}

// TEST 139: Boxed Number OHLC values must be rejected rather than implicitly unboxed.
{
  const candles = bullishCandles();
  candles[0].close = new Number(8.5);
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INSUFFICIENT_DATA");
  console.log("Test 139 passed");
}

// TEST 140: A zero-range doji at an earlier local swing low is valid market data.
{
  const candles = bullishCandles();
  candles[5] = {
    open: 7,
    high: 7,
    low: 7,
    close: 7,
    datetime: candles[5].datetime
  };
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.ok(result.statistics.swingLowsFound >= 2);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.price, 8);
  assert.strictEqual(result.marketStructure.lastConfirmedSwingLow.index, 9);
  console.log("Test 140 passed");
}

// TEST 141: A bullish marubozu candle with open=low and close=high is valid.
{
  const candles = bullishCandles();
  candles[0] = {
    open: 8,
    high: 10,
    low: 8,
    close: 10,
    datetime: candles[0].datetime
  };
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  console.log("Test 141 passed");
}

// TEST 142: A bearish marubozu candle with open=high and close=low is valid.
{
  const candles = bullishCandles();
  candles[0] = {
    open: 10,
    high: 10,
    low: 8,
    close: 8,
    datetime: candles[0].datetime
  };
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  console.log("Test 142 passed");
}

// TEST 143: Valid prices close to Number.MAX_VALUE remain analyzable.
{
  const scale = Number.MAX_VALUE / 24;
  const candles = bullishCandles().map(candle => ({
    ...candle,
    open: candle.open * scale,
    high: candle.high * scale,
    low: candle.low * scale,
    close: candle.close * scale
  }));
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.ok(Number.isFinite(result.marketStructure.swingPoints.latestHigh));
  console.log("Test 143 passed");
}

// TEST 144: Distinct positive subnormal prices remain analyzable.
{
  const scale = Number.MIN_VALUE * 1000;
  const candles = bullishCandles().map(candle => ({
    ...candle,
    open: candle.open * scale,
    high: candle.high * scale,
    low: candle.low * scale,
    close: candle.close * scale
  }));
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.structureEvent, "NONE");
  assert.ok(result.marketStructure.swingPoints.latestHigh > 0);
  console.log("Test 144 passed");
}

// TEST 145: The latest historical bearish break must supersede an earlier bullish break.
{
  const candles = bullishCandles();
  candles.push(
    { open: 20, high: 25, low: 19, close: 24 },
    { open: 9, high: 10, low: 6, close: 7 },
    { open: 16, high: 20, low: 15, close: 18 },
    { open: 20, high: 24, low: 19, close: 23 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BREAK");
  assert.strictEqual(result.marketStructure.brokenLevel, 22);
  console.log("Test 145 passed");
}

// TEST 146: The latest historical bullish break must supersede an earlier bearish break.
{
  const candles = bearishCandles();
  candles.push(
    { open: 5, high: 7, low: 3, close: 4 },
    { open: 19, high: 22, low: 18, close: 21 },
    { open: 8, high: 10, low: 7, close: 8 },
    { open: 6, high: 7, low: 4, close: 5 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_BREAK");
  assert.strictEqual(result.marketStructure.brokenLevel, 6);
  console.log("Test 146 passed");
}

// TEST 147: A later bullish historical break must restore the prior confirmed low as protected structure.
{
  const candles = bullishCandles();
  candles.push(
    { open: 20, high: 25, low: 19, close: 24 },
    { open: 9, high: 10, low: 6, close: 7 },
    { open: 22, high: 27, low: 20, close: 24 },
    { open: 8, high: 9, low: 5, close: 7 }
  );
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.trend, "BULLISH");
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_CHOCH");
  assert.strictEqual(result.marketStructure.brokenLevel, 8);
  console.log("Test 147 passed");
}

console.log("Market Structure tests 1-147 completed.");

// TEST 148: No structural break must expose displacement as not applicable.
{
  const result = analyzeMarketStructure(bullishCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.marketStructure.displacement.status, "NOT_APPLICABLE");
  assert.strictEqual(result.marketStructure.displacement.strength, null);
  assert.strictEqual(result.marketStructure.displacement.referenceATR, null);
  console.log("Test 148 passed");
}

// TEST 149: A decisive bullish BOS candle must receive strong displacement metadata.
{
  const candles = bullishCandles();
  candles[12].high = 22;
  candles[12].close = 21;
  candles[12].open = 15;
  candles[13].high = 24;
  candles[13].low = 13;
  candles[13].open = 14;
  candles[13].close = 23;
  const result = analyzeMarketStructure(candles);
  const displacement = result.marketStructure.displacement;
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(displacement.status, "MEASURED");
  assert.strictEqual(displacement.direction, "BULLISH");
  assert.strictEqual(displacement.strength, "STRONG");
  assert.ok(displacement.bodySizeATR >= 1);
  assert.ok(displacement.breakDistanceATR >= 0.10);
  assert.ok(displacement.closeLocation >= 0.75);
  console.log("Test 149 passed");
}

// TEST 150: A decisive bearish BOS candle must receive strong displacement metadata.
{
  const candles = bearishCandles();
  candles[12].close = 9;
  candles[13].high = 10;
  candles[13].low = 5;
  candles[13].open = 10;
  candles[13].close = 5.5;
  const result = analyzeMarketStructure(candles);
  const displacement = result.marketStructure.displacement;
  assert.strictEqual(result.marketStructure.structureEvent, "BEARISH_BOS");
  assert.strictEqual(displacement.direction, "BEARISH");
  assert.strictEqual(displacement.strength, "MODERATE");
  assert.ok(displacement.bodySizeATR >= 0.50);
  assert.ok(displacement.bodySizeATR < 1);
  assert.ok(displacement.breakDistanceATR >= 0.10);
  assert.ok(displacement.closeLocation <= 0.25);
  console.log("Test 150 passed");
}

// TEST 151: A shallow bullish close beyond structure with a weak candle must remain weak displacement.
{
  const candles = bullishCandles();
  candles[12].high = 22;
  candles[12].open = 20;
  candles[12].close = 21;
  candles[13].high = 23;
  candles[13].low = 21.5;
  candles[13].open = 22.2;
  candles[13].close = 22.3;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(result.marketStructure.displacement.strength, "WEAK");
  console.log("Test 151 passed");
}

// TEST 152: A moderate bullish body and close beyond structure must be classified as moderate.
{
  const candles = bullishCandles();
  candles[12].high = 22;
  candles[12].open = 20;
  candles[12].close = 21;
  candles[13].high = 24;
  candles[13].low = 21;
  candles[13].open = 21;
  candles[13].close = 23.5;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(result.marketStructure.displacement.strength, "MODERATE");
  assert.ok(result.marketStructure.displacement.bodySizeATR >= 0.50);
  assert.ok(result.marketStructure.displacement.bodySizeATR < 1);
  console.log("Test 152 passed");
}

// TEST 153: A CHOCH event must measure displacement in the direction of the structural reversal.
{
  const candles = bearishCandles();
  candles[12].high = 19;
  candles[12].low = 8;
  candles[12].open = 15;
  candles[12].close = 19;
  candles[13].high = 22;
  candles[13].low = 7;
  candles[13].open = 19;
  candles[13].close = 21;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_CHOCH");
  assert.strictEqual(result.marketStructure.displacement.direction, "BULLISH");
  assert.strictEqual(result.marketStructure.displacement.status, "MEASURED");
  console.log("Test 153 passed");
}

// TEST 154: Uniform positive price scaling must preserve displacement classifications and ratios.
{
  const candles = bullishCandles();
  candles[12].high = 22;
  candles[12].close = 21;
  candles[12].open = 15;
  candles[13].high = 24;
  candles[13].low = 13;
  candles[13].open = 18;
  candles[13].close = 23;
  const baseline = analyzeMarketStructure(candles);
  const scaled = analyzeMarketStructure(candles.map(candle => ({
    ...candle,
    open: candle.open * 10,
    high: candle.high * 10,
    low: candle.low * 10,
    close: candle.close * 10
  })));
  assert.strictEqual(scaled.marketStructure.displacement.strength, baseline.marketStructure.displacement.strength);
  assert.ok(Math.abs(
    scaled.marketStructure.displacement.bodySizeATR -
    baseline.marketStructure.displacement.bodySizeATR
  ) < 1e-12);
  assert.ok(Math.abs(
    scaled.marketStructure.displacement.breakDistanceATR -
    baseline.marketStructure.displacement.breakDistanceATR
  ) < 1e-12);
  console.log("Test 154 passed");
}

// TEST 155: Displacement close location must remain within the normalized candle range.
{
  const candles = bullishCandles();
  candles[12].high = 22;
  candles[12].close = 21;
  candles[12].open = 15;
  candles[13].high = 24;
  candles[13].low = 13;
  candles[13].open = 18;
  candles[13].close = 23;
  const result = analyzeMarketStructure(candles);
  assert.ok(result.marketStructure.displacement.closeLocation >= 0);
  assert.ok(result.marketStructure.displacement.closeLocation <= 1);
  console.log("Test 155 passed");
}

// TEST 156: The reference ATR must use candles before the breakout, not the breakout candle itself.
{
  const candles = bullishCandles();
  candles[12].high = 22;
  candles[12].close = 21;
  candles[12].open = 15;
  candles[13].high = 24;
  candles[13].low = 13;
  candles[13].open = 18;
  candles[13].close = 23;
  const baseline = analyzeMarketStructure(candles);
  const alteredBreakoutRange = candles.map(candle => ({ ...candle }));
  alteredBreakoutRange[13].high = 100;
  alteredBreakoutRange[13].low = 1;
  const altered = analyzeMarketStructure(alteredBreakoutRange);
  assert.strictEqual(altered.marketStructure.displacement.referenceATR, baseline.marketStructure.displacement.referenceATR);
  console.log("Test 156 passed");
}

// TEST 157: A bullish structural break with a non-bullish breakout body must not be rated strong.
{
  const candles = bullishCandles();
  candles[12].high = 22;
  candles[12].open = 20;
  candles[12].close = 21;
  candles[13].high = 24;
  candles[13].low = 22;
  candles[13].open = 23.5;
  candles[13].close = 23;
  const result = analyzeMarketStructure(candles);
  assert.strictEqual(result.marketStructure.structureEvent, "BULLISH_BOS");
  assert.strictEqual(result.marketStructure.displacement.direction, "BULLISH");
  assert.strictEqual(result.marketStructure.displacement.strength, "WEAK");
  console.log("Test 157 passed");
}

console.log("Market Structure tests 1-157 completed.");
