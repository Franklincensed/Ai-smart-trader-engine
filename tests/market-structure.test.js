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

console.log("Market Structure tests 1-10 completed.");
