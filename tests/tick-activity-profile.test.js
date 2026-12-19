const assert = require("assert");

const {
  analyzeTickActivityProfile
} = require("../lib/tick-activity-profile");

// TEST DATA GENERATOR

function createCandles(count = 20) {
  return Array.from({ length: count }, (_, i) => ({
    open: 100,
    high: 110,
    low: 90,
    close: 101,
    volume: 0,
    tickVolume: 10 + i,
    isOpen: false
  }));
}

// TEST 1: VALID TICK ACTIVITY ANALYSIS

{
  const candles = createCandles();

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  console.log("Test 1 passed");
}

// TEST 2: UNFINISHED CANDLE EXCLUSION

{
  const candles = createCandles(20);

  candles.push({
    open: 100,
    high: 120,
    low: 90,
    close: 115,
    tickVolume: 500,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  console.log("Test 2 passed");
}

// TEST 3: MINIMUM COMPLETED CANDLES

{
  const candles = createCandles(19);

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.match(result.error, /20 completed candles/);

  console.log("Test 3 passed");
}

// TEST 4: MISSING TICK VOLUME

{
  const candles = createCandles();

  delete candles[5].tickVolume;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 4 passed");
}

// TEST 5: ZERO TICK VOLUME

{
  const candles = createCandles();

  candles[5].tickVolume = 0;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Positive tick activity data is unavailable"
  );

  console.log("Test 5 passed");
}

console.log("First 5 Tick Activity Profile tests completed.");
