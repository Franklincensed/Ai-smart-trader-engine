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
// TEST 6: NEGATIVE TICK VOLUME

{
  const candles = createCandles();
  candles[5].tickVolume = -10;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 6 passed");
}

// TEST 7: INVALID OHLC RANGE

{
  const candles = createCandles();
  candles[5].high = 80;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 7 passed");
}

// TEST 8: ZERO PRICE

{
  const candles = createCandles();
  candles[5].open = 0;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 8 passed");
}

// TEST 9: NON-NUMERIC TICK VOLUME

{
  const candles = createCandles();
  candles[5].tickVolume = "invalid";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 9 passed");
}

// TEST 10: BLANK TICK VOLUME

{
  const candles = createCandles();
  candles[5].tickVolume = " ";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 10 passed");
}

// TEST 11: NUMERIC STRING TICK VOLUME

{
  const candles = createCandles();
  candles[5].tickVolume = "25";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);

  console.log("Test 11 passed");
}

// TEST 12: GENUINE VOLUME MUST NOT BE USED

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.volume = 999999999;
  });

  const result = analyzeTickActivityProfile(candles);

  const expected = candles.reduce(
    (sum, candle) => sum + candle.tickVolume,
    0
  );

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.totalTickActivity,
    expected
  );

  console.log("Test 12 passed");
}

// TEST 13: EXACTLY 24 PROFILE BINS

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.tickActivityProfile.bins.length,
    24
  );

  console.log("Test 13 passed");
}

// TEST 14: PROFILE BINS MUST CONTAIN VALID VALUES

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  assert.strictEqual(result.success, true);

  for (const bin of result.tickActivityProfile.bins) {
    assert.ok(Number.isFinite(bin.low));
    assert.ok(Number.isFinite(bin.high));
    assert.ok(Number.isFinite(bin.tickActivity));
    assert.ok(bin.tickActivity >= 0);
  }

  console.log("Test 14 passed");
}

// TEST 15: TOTAL TICK ACTIVITY CONSERVATION

{
  const candles = createCandles();

  const result = analyzeTickActivityProfile(candles);

  const expected = candles.reduce(
    (sum, candle) => sum + candle.tickVolume,
    0
  );

  assert.strictEqual(result.success, true);

  assert.ok(
    Math.abs(
      result.statistics.totalTickActivity - expected
    ) < 1e-8
  );

  console.log("Test 15 passed");
}

// TEST 16: UNFINISHED CANDLE MUST NOT AFFECT PROFILE

{
  const candles = createCandles();

  candles.push({
    open: 100,
    high: 1000,
    low: 50,
    close: 900,
    tickVolume: 1000000,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  assert.strictEqual(
    result.tickActivityProfile.latestClose,
    101
  );

  console.log("Test 16 passed");
}

// TEST 17: 20 COMPLETED + 1 OPEN CANDLE

{
  const candles = createCandles(20);

  candles.push({
    open: 100,
    high: 110,
    low: 90,
    close: 105,
    tickVolume: 500,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  console.log("Test 17 passed");
}

// TEST 18: 19 COMPLETED + 1 OPEN CANDLE

{
  const candles = createCandles(19);

  candles.push({
    open: 100,
    high: 110,
    low: 90,
    close: 105,
    tickVolume: 500,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 18 passed");
}

// TEST 19: ZERO-WIDTH PROFILE RANGE

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.open = 100;
    candle.high = 100;
    candle.low = 100;
    candle.close = 100;
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 19 passed");
}

// TEST 20: NULL CANDLE MUST BE REJECTED

{
  const candles = createCandles();

  candles.push(null);

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 20 passed");
}

// TEST 21: ARRAY CANDLE MUST BE REJECTED

{
  const candles = createCandles();

  candles.push([]);

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 21 passed");
}

// TEST 22: INPUT DATA MUST NOT BE MODIFIED

{
  const candles = createCandles();

  const original = JSON.parse(
    JSON.stringify(candles)
  );

  analyzeTickActivityProfile(candles);

  assert.deepStrictEqual(candles, original);

  console.log("Test 22 passed");
}

// TEST 23: CORRECT DATA SOURCE LABEL

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.methodology.source,
    "Biquote tickVolume"
  );

  console.log("Test 23 passed");
}

// TEST 24: TICK ACTIVITY LABEL

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  assert.strictEqual(
    result.methodology.dataType,
    "Tick activity"
  );

  console.log("Test 24 passed");
}

// TEST 25: GENUINE TRADED VOLUME MUST BE FALSE

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  assert.strictEqual(
    result.methodology.genuineTradedVolume,
    false
  );

  console.log("Test 25 passed");
}

// TEST 26: TICK VOLUME USAGE MUST BE TRUE

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  assert.strictEqual(
    result.statistics.tickVolumeUsed,
    true
  );

  console.log("Test 26 passed");
}

// TEST 27: GENUINE VOLUME USAGE MUST BE FALSE

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  assert.strictEqual(
    result.statistics.genuineTradedVolumeUsed,
    false
  );

  console.log("Test 27 passed");
}

// TEST 28: POC STRUCTURE

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const poc = result.tickActivityProfile.poc;

  assert.strictEqual(result.success, true);
  assert.ok(poc.index >= 0 && poc.index < 24);
  assert.ok(Number.isFinite(poc.price));
  assert.ok(Number.isFinite(poc.tickActivity));

  console.log("Test 28 passed");
}

// TEST 29: VALUE AREA STRUCTURE

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const valueArea = result.tickActivityProfile.valueArea;

  assert.ok(Number.isFinite(valueArea.low));
  assert.ok(Number.isFinite(valueArea.high));
  assert.ok(valueArea.high >= valueArea.low);
  assert.ok(valueArea.tickActivity > 0);

  console.log("Test 29 passed");
}

// TEST 30: MARKET LOCATION

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const allowedLocations = [
    "INSIDE_VALUE_AREA",
    "ABOVE_VALUE_AREA",
    "BELOW_VALUE_AREA"
  ];

  assert.ok(
    allowedLocations.includes(
      result.tickActivityProfile.marketLocation
    )
  );

  console.log("Test 30 passed");
}

// TEST 31: NODE COLLECTIONS

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  assert.ok(
    Array.isArray(
      result.tickActivityProfile.highActivityNodes
    )
  );

  assert.ok(
    Array.isArray(
      result.tickActivityProfile.lowActivityNodes
    )
  );

  console.log("Test 31 passed");
}

// TEST 32: AGGREGATE TICK ACTIVITY OVERFLOW

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.tickVolume = Number.MAX_VALUE;
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 32 passed");
}

// TEST 33: NON-ARRAY INPUT MUST BE REJECTED

{
  const result = analyzeTickActivityProfile(null);

  assert.strictEqual(result.success, false);

  console.log("Test 33 passed");
}

// TEST 34: EMPTY ARRAY MUST BE REJECTED

{
  const result = analyzeTickActivityProfile([]);

  assert.strictEqual(result.success, false);

  console.log("Test 34 passed");
}

// TEST 35: INVALID UNFINISHED CANDLE MUST BE EXCLUDED

{
  const candles = createCandles();

  candles.push({
    open: "invalid",
    high: null,
    low: 0,
    close: NaN,
    tickVolume: -10,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  console.log("Test 35 passed");
}

// TEST 36: UNFINISHED CANDLE WITH ZERO TICK VOLUME

{
  const candles = createCandles();

  candles.push({
    open: 100,
    high: 110,
    low: 90,
    close: 105,
    tickVolume: 0,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);

  console.log("Test 36 passed");
}

// TEST 37: NUMERIC STRING OHLC VALUES

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.open = "100";
    candle.high = "110";
    candle.low = "90";
    candle.close = "101";
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    typeof result.tickActivityProfile.latestClose,
    "number"
  );

  console.log("Test 37 passed");
}

// TEST 38: LATEST CLOSE MUST USE LAST COMPLETED CANDLE

{
  const candles = createCandles();

  candles[19].close = 105;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.tickActivityProfile.latestClose,
    105
  );

  console.log("Test 38 passed");
}

// TEST 39: PROFILE BIN TOTAL MUST MATCH STATISTICS

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const binTotal = result.tickActivityProfile.bins.reduce(
    (total, bin) => total + bin.tickActivity,
    0
  );

  assert.strictEqual(result.success, true);

  assert.ok(
    Math.abs(
      binTotal - result.statistics.totalTickActivity
    ) < 1e-8
  );

  console.log("Test 39 passed");
}

// TEST 40: POC MUST IDENTIFY THE HIGHEST ACTIVITY BIN

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const bins = result.tickActivityProfile.bins;
  const poc = result.tickActivityProfile.poc;

  const maximum = Math.max(
    ...bins.map(bin => bin.tickActivity)
  );

  assert.strictEqual(result.success, true);
  assert.strictEqual(poc.tickActivity, maximum);

  console.log("Test 40 passed");
}

// TEST 41: VALUE AREA MUST CONTAIN THE POC

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const poc = result.tickActivityProfile.poc;
  const valueArea = result.tickActivityProfile.valueArea;

  assert.strictEqual(result.success, true);

  assert.ok(poc.index >= valueArea.lowerIndex);
  assert.ok(poc.index <= valueArea.upperIndex);

  console.log("Test 41 passed");
}

// TEST 42: VALUE AREA MUST REACH ITS TARGET

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const valueArea = result.tickActivityProfile.valueArea;

  assert.strictEqual(result.success, true);

  assert.ok(
    valueArea.tickActivity +
      1e-10 * Math.max(
        1,
        result.statistics.totalTickActivity
      ) >= valueArea.targetTickActivity
  );

  console.log("Test 42 passed");
}

// TEST 43: VALUE AREA INDEXES MUST BE VALID

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const valueArea = result.tickActivityProfile.valueArea;

  assert.strictEqual(result.success, true);
  assert.ok(valueArea.lowerIndex >= 0);
  assert.ok(valueArea.upperIndex < 24);
  assert.ok(valueArea.lowerIndex <= valueArea.upperIndex);

  console.log("Test 43 passed");
}

// TEST 44: PROFILE BINS MUST BE CONTIGUOUS

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const bins = result.tickActivityProfile.bins;

  assert.strictEqual(result.success, true);

  for (let i = 1; i < bins.length; i++) {
    assert.ok(
      Math.abs(bins[i - 1].high - bins[i].low) < 1e-8
    );
  }

  console.log("Test 44 passed");
}

// TEST 45: PROFILE MUST COVER THE COMPLETE PRICE RANGE

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const bins = result.tickActivityProfile.bins;

  const lowest = Math.min(
    ...createCandles().map(candle => candle.low)
  );

  const highest = Math.max(
    ...createCandles().map(candle => candle.high)
  );

  assert.strictEqual(result.success, true);
  assert.strictEqual(bins[0].low, lowest);
  assert.strictEqual(bins[bins.length - 1].high, highest);

  console.log("Test 45 passed");
}

// TEST 46: AVERAGE TICK ACTIVITY MUST BE CORRECT

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const expected =
    result.statistics.totalTickActivity / 24;

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.averageTickActivity,
    expected
  );

  console.log("Test 46 passed");
}

// TEST 47: MAXIMUM AND MINIMUM BIN ACTIVITY

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const bins = result.tickActivityProfile.bins;

  const maximum = Math.max(
    ...bins.map(bin => bin.tickActivity)
  );

  const minimum = Math.min(
    ...bins.map(bin => bin.tickActivity)
  );

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.maximumTickActivity,
    maximum
  );
  assert.strictEqual(
    result.statistics.minimumTickActivity,
    minimum
  );

  console.log("Test 47 passed");
}

// TEST 48: POC PRICE MUST BE INSIDE ITS BIN

{
  const result = analyzeTickActivityProfile(
    createCandles()
  );

  const bins = result.tickActivityProfile.bins;
  const poc = result.tickActivityProfile.poc;
  const bin = bins[poc.index];

  assert.strictEqual(result.success, true);
  assert.ok(poc.price >= bin.low);
  assert.ok(poc.price <= bin.high);

  console.log("Test 48 passed");
}

// TEST 49: SUBNORMAL TICK ACTIVITY MUST BE REJECTED WHEN BIN ALLOCATION UNDERFLOWS

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.tickVolume = Number.MIN_VALUE;
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Tick activity allocation precision loss"
  );

  console.log("Test 49 passed");
}

// TEST 50: SUBNORMAL PRICE RANGE MUST BE REJECTED

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.low = Number.MIN_VALUE;
    candle.high = Number.MIN_VALUE * 2;
    candle.open = Number.MIN_VALUE;
    candle.close = Number.MIN_VALUE;
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);

  console.log("Test 50 passed");
}



// TEST 51: ZERO-RANGE CANDLE ACTIVITY IS ALLOCATED TO ITS CLOSE BIN

{
  const baselineCandles = createCandles();
  baselineCandles[0].open = 100;
  baselineCandles[0].high = 100;
  baselineCandles[0].low = 100;
  baselineCandles[0].close = 100;
  baselineCandles[0].tickVolume = 1;

  const increasedCandles = baselineCandles.map(candle => ({ ...candle }));
  increasedCandles[0].tickVolume = 10000;

  const baseline = analyzeTickActivityProfile(baselineCandles);
  const increased = analyzeTickActivityProfile(increasedCandles);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(increased.success, true);

  const targetIndex = Math.floor(
    (100 - increased.tickActivityProfile.bins[0].low) /
    (
      increased.tickActivityProfile.bins[0].high -
      increased.tickActivityProfile.bins[0].low
    )
  );

  for (let i = 0; i < 24; i++) {
    const difference =
      increased.tickActivityProfile.bins[i].tickActivity -
      baseline.tickActivityProfile.bins[i].tickActivity;

    if (i === targetIndex) {
      assert.ok(Math.abs(difference - 9999) < 1e-8);
    } else {
      assert.ok(Math.abs(difference) < 1e-8);
    }
  }

  console.log("Test 51 passed");
}

// TEST 52: POC TIES SELECT THE FIRST MAXIMUM-ACTIVITY BIN

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.open = 24;
    candle.high = 48;
    candle.low = 24;
    candle.close = 48;
    candle.tickVolume = 24;
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.poc.index, 0);

  const activities = result.tickActivityProfile.bins.map(
    bin => bin.tickActivity
  );

  assert.ok(activities.every(value => value === activities[0]));

  console.log("Test 52 passed");
}

// TEST 53: MARKET LOCATION INCLUDES THE VALUE AREA HIGH BOUNDARY

{
  const candles = createCandles();
  candles[19].low = 100;
  candles[19].high = 121;
  candles[19].open = 100;
  candles[19].close = 110;

  const baseline = analyzeTickActivityProfile(candles);
  assert.strictEqual(baseline.success, true);

  candles[19].close = baseline.tickActivityProfile.valueArea.high;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.tickActivityProfile.marketLocation,
    "INSIDE_VALUE_AREA"
  );

  console.log("Test 53 passed");
}

// TEST 54: MARKET LOCATION INCLUDES THE VALUE AREA LOW BOUNDARY

{
  const candles = createCandles();
  candles[19].low = 90;
  candles[19].high = 121;
  candles[19].open = 100;
  candles[19].close = 110;

  const baseline = analyzeTickActivityProfile(candles);
  assert.strictEqual(baseline.success, true);

  candles[19].close = baseline.tickActivityProfile.valueArea.low;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.tickActivityProfile.marketLocation,
    "INSIDE_VALUE_AREA"
  );

  console.log("Test 54 passed");
}

// TEST 55: FRACTIONAL TICK ACTIVITY IS CONSERVED

{
  const candles = createCandles();

  candles.forEach((candle, index) => {
    candle.tickVolume = 0.125 + index * 0.03125;
  });

  const expectedTotal = candles.reduce(
    (total, candle) => total + candle.tickVolume,
    0
  );

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.totalTickActivity,
    expectedTotal
  );

  const profileTotal = result.tickActivityProfile.bins.reduce(
    (total, bin) => total + bin.tickActivity,
    0
  );

  assert.ok(Math.abs(profileTotal - expectedTotal) < 1e-8);

  console.log("Test 55 passed");
}

// TEST 56: VALUE AREA EXPANDS BOTH SIDES WHEN ADJACENT ACTIVITY TIES

{
  const candles = [{
    open: 100,
    high: 124,
    low: 100,
    close: 112,
    tickVolume: 0.001,
    isOpen: false
  }];

  for (let i = 3; i <= 21; i++) {
    candles.push({
      open: 100.5 + i,
      high: 100.5 + i,
      low: 100.5 + i,
      close: 100.5 + i,
      tickVolume: i === 12 ? 100 : (i === 11 || i === 13 ? 20 : 1),
      isOpen: false
    });
  }

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.poc.index, 12);
  assert.strictEqual(result.tickActivityProfile.valueArea.lowerIndex, 11);
  assert.strictEqual(result.tickActivityProfile.valueArea.upperIndex, 13);

  console.log("Test 56 passed");
}

// TEST 57: HIGH ACTIVITY NODE CAN BE DETECTED IN THE FIRST BIN

{
  const candles = [{
    open: 100,
    high: 124,
    low: 100,
    close: 112,
    tickVolume: 0.001,
    isOpen: false
  }];

  for (let i = 0; i <= 18; i++) {
    const price = 100.5 + i;
    candles.push({
      open: price,
      high: price,
      low: price,
      close: price,
      tickVolume: i === 0 ? 100 : 1,
      isOpen: false
    });
  }

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.ok(
    result.tickActivityProfile.highActivityNodes.some(
      node => node.index === 0
    )
  );

  console.log("Test 57 passed");
}

// TEST 58: LOW ACTIVITY NODE CAN BE DETECTED IN THE FIRST BIN

{
  const candles = [{
    open: 100,
    high: 124,
    low: 100,
    close: 112,
    tickVolume: 0.001,
    isOpen: false
  }];

  for (let i = 1; i <= 19; i++) {
    const price = 100.5 + i;
    candles.push({
      open: price,
      high: price,
      low: price,
      close: price,
      tickVolume: 10,
      isOpen: false
    });
  }

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.ok(
    result.tickActivityProfile.lowActivityNodes.some(
      node => node.index === 0
    )
  );

  console.log("Test 58 passed");
}

// TEST 59: HIGH ACTIVITY NODE CAN BE DETECTED IN THE LAST BIN

{
  const candles = [{
    open: 100,
    high: 124,
    low: 100,
    close: 112,
    tickVolume: 0.001,
    isOpen: false
  }];

  for (let i = 5; i <= 23; i++) {
    const price = 100.5 + i;
    candles.push({
      open: price,
      high: price,
      low: price,
      close: price,
      tickVolume: i === 23 ? 100 : 1,
      isOpen: false
    });
  }

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.ok(
    result.tickActivityProfile.highActivityNodes.some(
      node => node.index === 23
    )
  );

  console.log("Test 59 passed");
}

// TEST 60: LOW ACTIVITY NODE CAN BE DETECTED IN THE LAST BIN

{
  const candles = [{
    open: 100,
    high: 124,
    low: 100,
    close: 112,
    tickVolume: 0.001,
    isOpen: false
  }];

  for (let i = 4; i <= 22; i++) {
    const price = 100.5 + i;
    candles.push({
      open: price,
      high: price,
      low: price,
      close: price,
      tickVolume: 10,
      isOpen: false
    });
  }

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.ok(
    result.tickActivityProfile.lowActivityNodes.some(
      node => node.index === 23
    )
  );

  console.log("Test 60 passed");
}

console.log("Tick Activity Profile tests 1-60 completed.");


// TEST 61: NAN TICK ACTIVITY MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = NaN;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  console.log("Test 61 passed");
}

// TEST 62: INFINITE TICK ACTIVITY MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = Infinity;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  console.log("Test 62 passed");
}

// TEST 63: NAN OHLC PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].high = NaN;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  console.log("Test 63 passed");
}

// TEST 64: INFINITE OHLC PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].close = Infinity;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  console.log("Test 64 passed");
}

// TEST 65: CLOSE BELOW CANDLE LOW MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].close = 89;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");
  console.log("Test 65 passed");
}

console.log("Tick Activity Profile tests 1-65 completed.");


// TEST 66: OPEN ABOVE CANDLE HIGH MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].open = 111;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");

  console.log("Test 66 passed");
}

// TEST 67: OPEN BELOW CANDLE LOW MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].open = 89;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");

  console.log("Test 67 passed");
}

// TEST 68: CLOSE ABOVE CANDLE HIGH MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].close = 111;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");

  console.log("Test 68 passed");
}

// TEST 69: NEGATIVE OHLC PRICES MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].open = -100;
  candles[5].high = -90;
  candles[5].low = -110;
  candles[5].close = -95;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");

  console.log("Test 69 passed");
}

// TEST 70: INFINITE TICK VOLUME STRING MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = "Infinity";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Invalid numeric string format"
  );

  console.log("Test 70 passed");
}

console.log("Tick Activity Profile tests 1-70 completed.");


// TEST 71: NULL OPEN PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].open = null;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");

  console.log("Test 71 passed");
}

// TEST 72: BOOLEAN HIGH PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].high = true;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");

  console.log("Test 72 passed");
}

// TEST 73: BLANK LOW PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].low = " ";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Empty OHLC or tick activity value");

  console.log("Test 73 passed");
}

// TEST 74: OBJECT CLOSE PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].close = {};

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");

  console.log("Test 74 passed");
}

// TEST 75: NULL TICK VOLUME MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = null;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");

  console.log("Test 75 passed");
}

console.log("Tick Activity Profile tests 1-75 completed.");


// TEST 76: NON-NUMERIC OPEN PRICE STRING MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].open = "not-a-number";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Invalid numeric string format"
  );

  console.log("Test 76 passed");
}

// TEST 77: NON-NUMERIC HIGH PRICE STRING MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].high = "not-a-number";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Invalid numeric string format"
  );

  console.log("Test 77 passed");
}

// TEST 78: NON-NUMERIC LOW PRICE STRING MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].low = "not-a-number";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Invalid numeric string format"
  );

  console.log("Test 78 passed");
}

// TEST 79: NON-NUMERIC CLOSE PRICE STRING MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].close = "not-a-number";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Invalid numeric string format"
  );

  console.log("Test 79 passed");
}

// TEST 80: NAN TICK VOLUME STRING MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = "NaN";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Invalid numeric string format"
  );

  console.log("Test 80 passed");
}

console.log("Tick Activity Profile tests 1-80 completed.");


// TEST 81: ARRAY OPEN PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].open = [100];

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");

  console.log("Test 81 passed");
}

// TEST 82: BOOLEAN CLOSE PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].close = false;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");

  console.log("Test 82 passed");
}

// TEST 83: ARRAY LOW PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].low = [99];

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");

  console.log("Test 83 passed");
}

// TEST 84: OBJECT HIGH PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].high = { price: 110 };

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");

  console.log("Test 84 passed");
}

// TEST 85: BOOLEAN TICK VOLUME MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = true;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");

  console.log("Test 85 passed");
}

console.log("Tick Activity Profile tests 1-85 completed.");


// TEST 86: DECIMAL NUMERIC STRING TICK VOLUME MUST BE ACCEPTED

{
  const candles = createCandles();
  candles[5].tickVolume = "12.75";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.ok(Number.isFinite(result.statistics.totalTickActivity));
  assert.strictEqual(
    result.statistics.totalTickActivity,
    candles.reduce((sum, candle) => sum + Number(candle.tickVolume), 0)
  );

  console.log("Test 86 passed");
}

// TEST 87: SCIENTIFIC NOTATION TICK VOLUME MUST BE ACCEPTED

{
  const candles = createCandles();
  candles[5].tickVolume = "1e2";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.totalTickActivity,
    candles.reduce((sum, candle) => sum + Number(candle.tickVolume), 0)
  );

  console.log("Test 87 passed");
}

// TEST 88: WHITESPACE-PADDED NUMERIC TICK VOLUME MUST BE ACCEPTED

{
  const candles = createCandles();
  candles[5].tickVolume = " 25 ";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.totalTickActivity,
    candles.reduce((sum, candle) => sum + Number(candle.tickVolume), 0)
  );

  console.log("Test 88 passed");
}

// TEST 89: WHITESPACE-PADDED NUMERIC OHLC VALUES MUST BE ACCEPTED

{
  const candles = createCandles();
  candles[5].open = " 100 ";
  candles[5].high = " 110 ";
  candles[5].low = " 90 ";
  candles[5].close = " 101 ";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.ok(Number.isFinite(result.tickActivityProfile.latestClose));
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);

  console.log("Test 89 passed");
}

// TEST 90: SCIENTIFIC NOTATION OHLC VALUES MUST BE ACCEPTED

{
  const candles = createCandles();
  candles[5].open = "1e2";
  candles[5].high = "1.1e2";
  candles[5].low = "9e1";
  candles[5].close = "1.01e2";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);

  console.log("Test 90 passed");
}

console.log("Tick Activity Profile tests 1-90 completed.");


// TEST 91: ZERO NUMERIC-STRING TICK VOLUME MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = "0";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Positive tick activity data is unavailable"
  );

  console.log("Test 91 passed");
}

// TEST 92: NEGATIVE NUMERIC-STRING TICK VOLUME MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = "-12.5";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Positive tick activity data is unavailable"
  );

  console.log("Test 92 passed");
}

// TEST 93: ZERO NUMERIC-STRING OHLC PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].open = "0";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");

  console.log("Test 93 passed");
}

// TEST 94: NEGATIVE NUMERIC-STRING OHLC PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].open = "-100";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");

  console.log("Test 94 passed");
}

// TEST 95: NUMERIC-STRING OHLC PRICE OUTSIDE CANDLE RANGE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].close = "111";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");

  console.log("Test 95 passed");
}

console.log("Tick Activity Profile tests 1-95 completed.");


// TEST 96: OVERFLOWING NUMERIC-STRING TICK VOLUME MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = "1e309";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Non-finite OHLC or tick activity data"
  );

  console.log("Test 96 passed");
}

// TEST 97: OVERFLOWING NUMERIC-STRING OHLC PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].high = "1e309";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Non-finite OHLC or tick activity data"
  );

  console.log("Test 97 passed");
}

// TEST 98: UNDERFLOWING NUMERIC-STRING TICK VOLUME MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = "1e-324";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Positive tick activity data is unavailable"
  );

  console.log("Test 98 passed");
}

// TEST 99: PLUS-PREFIXED NUMERIC TICK VOLUME STRING MUST BE ACCEPTED

{
  const candles = createCandles();
  candles[5].tickVolume = "+25";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.totalTickActivity,
    candles.reduce((sum, candle) => sum + Number(candle.tickVolume), 0)
  );

  console.log("Test 99 passed");
}

// TEST 100: LEADING-DECIMAL TICK VOLUME STRING MUST BE ACCEPTED

{
  const candles = createCandles();
  candles[5].tickVolume = ".125";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.totalTickActivity,
    candles.reduce((sum, candle) => sum + Number(candle.tickVolume), 0)
  );

  console.log("Test 100 passed");
}

console.log("Tick Activity Profile tests 1-100 completed.");


// TEST 101: MISSING ISOPEN FLAGS MUST DEFAULT TO COMPLETED CANDLES

{
  const candles = createCandles();

  candles.forEach(candle => {
    delete candle.isOpen;
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  console.log("Test 101 passed");
}

// TEST 102: MULTIPLE UNFINISHED CANDLES MUST ALL BE EXCLUDED

{
  const candles = createCandles(23);

  candles[2].isOpen = true;
  candles[7].isOpen = true;
  candles[15].isOpen = true;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  console.log("Test 102 passed");
}

// TEST 103: STRING ISOPEN FLAG MUST NOT BE TREATED AS BOOLEAN TRUE

{
  const candles = createCandles();
  candles[5].isOpen = "true";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  console.log("Test 103 passed");
}

// TEST 104: FRACTIONAL TICK ACTIVITY MUST BE CONSERVED

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.tickVolume = 0.1;
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.ok(
    Math.abs(result.statistics.totalTickActivity - 2) < 1e-10
  );

  const binTotal = result.tickActivityProfile.bins.reduce(
    (sum, bin) => sum + bin.tickActivity,
    0
  );

  assert.ok(Math.abs(binTotal - 2) < 1e-10);

  console.log("Test 104 passed");
}

// TEST 105: SIGNED SCIENTIFIC-NOTATION OHLC STRINGS MUST BE ACCEPTED

{
  const candles = createCandles();

  candles[5].open = "+1e2";
  candles[5].high = "+1.1e2";
  candles[5].low = "+9e1";
  candles[5].close = "+1.01e2";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);

  console.log("Test 105 passed");
}

console.log("Tick Activity Profile tests 1-105 completed.");


// TEST 106: INVALID DATA IN AN UNFINISHED CANDLE MUST BE IGNORED

{
  const candles = createCandles();
  candles.push({
    open: "invalid",
    high: null,
    low: [],
    close: {},
    tickVolume: "not-a-number",
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  console.log("Test 106 passed");
}

// TEST 107: UNFINISHED CANDLE MUST NOT EXPAND PROFILE PRICE RANGE

{
  const candles = createCandles();
  candles.push({
    open: 100,
    high: 1000,
    low: 1,
    close: 500,
    tickVolume: 999999,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.tickActivityProfile.bins[0].low,
    90
  );
  assert.strictEqual(
    result.tickActivityProfile.bins[23].high,
    110
  );

  console.log("Test 107 passed");
}

// TEST 108: TRAILING UNFINISHED CANDLE MUST NOT CHANGE LATEST CLOSE

{
  const candles = createCandles();
  candles.push({
    open: 500,
    high: 510,
    low: 490,
    close: 505,
    tickVolume: 1000,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.tickActivityProfile.latestClose,
    101
  );

  console.log("Test 108 passed");
}

// TEST 109: UNFINISHED CANDLE TICK ACTIVITY MUST NOT ENTER TOTAL

{
  const candles = createCandles();
  const expectedTotal = candles.reduce(
    (sum, candle) => sum + candle.tickVolume,
    0
  );

  candles.push({
    open: 100,
    high: 120,
    low: 80,
    close: 110,
    tickVolume: 1000000,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.totalTickActivity,
    expectedTotal
  );

  console.log("Test 109 passed");
}

// TEST 110: UNFINISHED CANDLE BETWEEN COMPLETED CANDLES MUST NOT REORDER DATA

{
  const candles = createCandles();
  candles[19].close = 102;
  candles.splice(10, 0, {
    open: 500,
    high: 510,
    low: 490,
    close: 505,
    tickVolume: 1000,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.tickActivityProfile.latestClose,
    102
  );
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  console.log("Test 110 passed");
}

console.log("Tick Activity Profile tests 1-110 completed.");


// TEST 111: NINETEEN COMPLETED CANDLES MUST FAIL EVEN WITH TWENTY TOTAL

{
  const candles = createCandles();
  candles[0].isOpen = true;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "At least 20 completed candles are required"
  );
  assert.strictEqual(result.completedCandles, 19);

  console.log("Test 111 passed");
}

// TEST 112: EXACTLY TWENTY COMPLETED CANDLES MUST PASS WITH ONE OPEN CANDLE

{
  const candles = createCandles(21);
  candles[20].isOpen = true;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  console.log("Test 112 passed");
}

// TEST 113: INTERLEAVED OPEN CANDLE MUST NOT CHANGE THE PROFILE RESULT

{
  const baselineCandles = createCandles();
  const baseline = analyzeTickActivityProfile(baselineCandles);

  const candlesWithOpen = createCandles();
  candlesWithOpen.splice(10, 0, {
    open: 500,
    high: 900,
    low: 100,
    close: 700,
    tickVolume: 500000,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candlesWithOpen);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(result, baseline);

  console.log("Test 113 passed");
}

// TEST 114: EXPLICIT FALSE ISOPEN FLAGS MUST COUNT AS COMPLETED

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.isOpen = false;
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    20
  );

  console.log("Test 114 passed");
}

// TEST 115: INVALID COMPLETED CANDLE MUST STILL BE REJECTED ALONGSIDE OPEN CANDLE

{
  const candles = createCandles();
  candles[5].tickVolume = 0;
  candles.push({
    open: "invalid",
    high: null,
    low: [],
    close: {},
    tickVolume: "invalid",
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Positive tick activity data is unavailable"
  );

  console.log("Test 115 passed");
}

console.log("Tick Activity Profile tests 1-115 completed.");


// TEST 116: UNDERFLOWING NUMERIC-STRING OHLC PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].open = "1e-324";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");

  console.log("Test 116 passed");
}

// TEST 117: PLUS-PREFIXED NUMERIC OHLC STRINGS MUST BE ACCEPTED

{
  const candles = createCandles();

  candles[5].open = "+100";
  candles[5].high = "+110";
  candles[5].low = "+90";
  candles[5].close = "+101";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);

  console.log("Test 117 passed");
}

// TEST 118: LEADING-DECIMAL OHLC STRINGS MUST BE ACCEPTED

{
  const candles = createCandles();

  const latestCandle = candles[candles.length - 1];
  latestCandle.open = ".1";
  latestCandle.high = ".11";
  latestCandle.low = ".09";
  latestCandle.close = ".101";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.latestClose, 0.101);

  console.log("Test 118 passed");
}

// TEST 119: TRAILING-DECIMAL TICK VOLUME STRING MUST BE ACCEPTED

{
  const candles = createCandles();
  candles[5].tickVolume = "25.";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.totalTickActivity,
    candles.reduce((sum, candle) => sum + Number(candle.tickVolume), 0)
  );

  console.log("Test 119 passed");
}

// TEST 120: SIGNED LEADING-DECIMAL TICK VOLUME STRING MUST BE ACCEPTED

{
  const candles = createCandles();
  candles[5].tickVolume = "+.125";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.totalTickActivity,
    candles.reduce((sum, candle) => sum + Number(candle.tickVolume), 0)
  );

  console.log("Test 120 passed");
}

// TEST 121: HEXADECIMAL OHLC STRINGS MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].open = "0x64";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");

  console.log("Test 121 passed");
}

// TEST 122: BINARY TICK ACTIVITY STRINGS MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = "0b1010";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");

  console.log("Test 122 passed");
}

// TEST 123: OCTAL OHLC STRINGS MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].close = "0o145";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");

  console.log("Test 123 passed");
}

// TEST 124: NUMERIC-SEPARATOR STRINGS MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = "1_000";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");

  console.log("Test 124 passed");
}

// TEST 125: INTERNAL-WHITESPACE NUMERIC STRINGS MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].close = "10 1";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");

  console.log("Test 125 passed");
}

console.log("Tick Activity Profile tests 1-125 completed.");


// TEST 126: ZERO-RANGE CANDLE AT THE HIGHEST PROFILE PRICE MUST USE THE LAST BIN

{
  const baselineCandles = createCandles();
  baselineCandles[0].open = 110;
  baselineCandles[0].high = 110;
  baselineCandles[0].low = 110;
  baselineCandles[0].close = 110;
  baselineCandles[0].tickVolume = 1;

  const increasedCandles = baselineCandles.map(candle => ({ ...candle }));
  increasedCandles[0].tickVolume = 10001;

  const baseline = analyzeTickActivityProfile(baselineCandles);
  const increased = analyzeTickActivityProfile(increasedCandles);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(increased.success, true);

  for (let i = 0; i < 24; i++) {
    const difference =
      increased.tickActivityProfile.bins[i].tickActivity -
      baseline.tickActivityProfile.bins[i].tickActivity;

    if (i === 23) {
      assert.ok(Math.abs(difference - 10000) < 1e-8);
    } else {
      assert.ok(Math.abs(difference) < 1e-8);
    }
  }

  console.log("Test 126 passed");
}

// TEST 127: ZERO-RANGE CANDLE AT THE LOWEST PROFILE PRICE MUST USE THE FIRST BIN

{
  const baselineCandles = createCandles();
  baselineCandles[0].open = 90;
  baselineCandles[0].high = 90;
  baselineCandles[0].low = 90;
  baselineCandles[0].close = 90;
  baselineCandles[0].tickVolume = 1;

  const increasedCandles = baselineCandles.map(candle => ({ ...candle }));
  increasedCandles[0].tickVolume = 10001;

  const baseline = analyzeTickActivityProfile(baselineCandles);
  const increased = analyzeTickActivityProfile(increasedCandles);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(increased.success, true);

  for (let i = 0; i < 24; i++) {
    const difference =
      increased.tickActivityProfile.bins[i].tickActivity -
      baseline.tickActivityProfile.bins[i].tickActivity;

    if (i === 0) {
      assert.ok(Math.abs(difference - 10000) < 1e-8);
    } else {
      assert.ok(Math.abs(difference) < 1e-8);
    }
  }

  console.log("Test 127 passed");
}

// TEST 128: A CANDLE SPANNING THE ENTIRE PROFILE MUST ALLOCATE ACTIVITY ACROSS ALL BINS

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.open = 99;
    candle.high = 101;
    candle.low = 99;
    candle.close = 100;
    candle.tickVolume = 1;
  });

  candles[0].open = 90;
  candles[0].high = 110;
  candles[0].low = 90;
  candles[0].close = 110;
  candles[0].tickVolume = 2400;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.bins.length, 24);

  for (const bin of result.tickActivityProfile.bins) {
    assert.ok(bin.tickActivity >= 100 - 1e-8);
  }

  assert.ok(
    Math.abs(
      result.statistics.totalTickActivity -
      result.tickActivityProfile.bins.reduce(
        (sum, bin) => sum + bin.tickActivity,
        0
      )
    ) < 1e-8
  );

  console.log("Test 128 passed");
}

// TEST 129: NUMERIC-STRING INPUT MUST NOT BE MUTATED

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.open = "100";
    candle.high = "110";
    candle.low = "90";
    candle.close = "101";
    candle.tickVolume = "12.5";
  });

  const original = JSON.parse(JSON.stringify(candles));
  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(candles, original);

  console.log("Test 129 passed");
}

// TEST 130: LARGE BUT FINITE PRICE VALUES MUST PRODUCE A VALID PROFILE

{
  const candles = createCandles();

  candles.forEach(candle => {
    candle.open = 1e150;
    candle.high = 1.000000000000001e150;
    candle.low = 1e150;
    candle.close = 1.0000000000000005e150;
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.ok(Number.isFinite(result.tickActivityProfile.poc.price));
  assert.ok(Number.isFinite(result.tickActivityProfile.valueArea.low));
  assert.ok(Number.isFinite(result.tickActivityProfile.valueArea.high));

  const binTotal = result.tickActivityProfile.bins.reduce(
    (sum, bin) => sum + bin.tickActivity,
    0
  );

  assert.ok(
    Math.abs(binTotal - result.statistics.totalTickActivity) < 1e-8
  );

  console.log("Test 130 passed");
}

console.log("Tick Activity Profile tests 1-130 completed.");

// TEST 131: REORDERING COMPLETED CANDLES MUST NOT CHANGE AGGREGATED PROFILE

{
  const candles = createCandles();
  const baseline = analyzeTickActivityProfile(candles);

  const reordered = [
    ...candles.slice(0, 19).reverse(),
    candles[19]
  ];
  const result = analyzeTickActivityProfile(reordered);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.tickActivityProfile.poc.index,
    baseline.tickActivityProfile.poc.index
  );
  assert.strictEqual(
    result.tickActivityProfile.valueArea.lowerIndex,
    baseline.tickActivityProfile.valueArea.lowerIndex
  );
  assert.strictEqual(
    result.tickActivityProfile.valueArea.upperIndex,
    baseline.tickActivityProfile.valueArea.upperIndex
  );

  for (let i = 0; i < 24; i++) {
    assert.ok(
      Math.abs(
        result.tickActivityProfile.bins[i].tickActivity -
        baseline.tickActivityProfile.bins[i].tickActivity
      ) < 1e-8
    );
  }

  assert.strictEqual(
    result.tickActivityProfile.latestClose,
    baseline.tickActivityProfile.latestClose
  );

  console.log("Test 131 passed");
}

// TEST 132: TRANSLATING ALL PRICES MUST PRESERVE ACTIVITY ALLOCATION

{
  const candles = createCandles();
  const baseline = analyzeTickActivityProfile(candles);

  const shiftedCandles = candles.map(candle => ({
    ...candle,
    open: candle.open + 500,
    high: candle.high + 500,
    low: candle.low + 500,
    close: candle.close + 500
  }));

  const shifted = analyzeTickActivityProfile(shiftedCandles);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(shifted.success, true);
  // Compare the actual activity distribution; floating-point price
  // translation can alter which equal-activity bin wins a tie.

  for (let i = 0; i < 24; i++) {
    assert.ok(
      Math.abs(
        shifted.tickActivityProfile.bins[i].tickActivity -
        baseline.tickActivityProfile.bins[i].tickActivity
      ) < 1e-8
    );
    assert.ok(
      Math.abs(
        shifted.tickActivityProfile.bins[i].low -
        baseline.tickActivityProfile.bins[i].low - 500
      ) < 1e-8
    );
    assert.ok(
      Math.abs(
        shifted.tickActivityProfile.bins[i].high -
        baseline.tickActivityProfile.bins[i].high - 500
      ) < 1e-8
    );
  }

  console.log("Test 132 passed");
}

// TEST 133: SCALING ALL PRICES MUST PRESERVE ACTIVITY ALLOCATION

{
  const candles = createCandles();
  const baseline = analyzeTickActivityProfile(candles);

  const scaledCandles = candles.map(candle => ({
    ...candle,
    open: candle.open * 10,
    high: candle.high * 10,
    low: candle.low * 10,
    close: candle.close * 10
  }));

  const scaled = analyzeTickActivityProfile(scaledCandles);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(scaled.success, true);
  // Compare the actual activity distribution; floating-point price
  // scaling can alter which equal-activity bin wins a tie.

  for (let i = 0; i < 24; i++) {
    assert.ok(
      Math.abs(
        scaled.tickActivityProfile.bins[i].tickActivity -
        baseline.tickActivityProfile.bins[i].tickActivity
      ) < 1e-8
    );
    assert.ok(
      Math.abs(
        scaled.tickActivityProfile.bins[i].low -
        baseline.tickActivityProfile.bins[i].low * 10
      ) < 1e-8
    );
    assert.ok(
      Math.abs(
        scaled.tickActivityProfile.bins[i].high -
        baseline.tickActivityProfile.bins[i].high * 10
      ) < 1e-8
    );
  }

  console.log("Test 133 passed");
}

// TEST 134: SPLITTING ONE CANDLE'S ACTIVITY MUST PRESERVE THE PROFILE

{
  const candles = createCandles();
  const baseline = analyzeTickActivityProfile(candles);

  const splitCandles = candles.map(candle => ({ ...candle }));
  const splitCandle = { ...splitCandles[5] };
  splitCandle.tickVolume /= 2;
  splitCandles[5].tickVolume /= 2;
  splitCandles.splice(6, 0, splitCandle);

  const result = analyzeTickActivityProfile(splitCandles);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    21
  );
  assert.ok(
    Math.abs(
      result.statistics.totalTickActivity -
      baseline.statistics.totalTickActivity
    ) < 1e-8
  );

  for (let i = 0; i < 24; i++) {
    assert.ok(
      Math.abs(
        result.tickActivityProfile.bins[i].tickActivity -
        baseline.tickActivityProfile.bins[i].tickActivity
      ) < 1e-8
    );
  }

  console.log("Test 134 passed");
}

// TEST 135: TRADED-VOLUME FIELD MUST NOT CHANGE TICK-ACTIVITY PROFILE

{
  const candles = createCandles();
  const baseline = analyzeTickActivityProfile(candles);

  const changedVolumeCandles = candles.map((candle, index) => ({
    ...candle,
    volume: (index + 1) * 1000000
  }));

  const changed = analyzeTickActivityProfile(changedVolumeCandles);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(changed.success, true);
  assert.strictEqual(
    changed.statistics.totalTickActivity,
    baseline.statistics.totalTickActivity
  );

  for (let i = 0; i < 24; i++) {
    assert.strictEqual(
      changed.tickActivityProfile.bins[i].tickActivity,
      baseline.tickActivityProfile.bins[i].tickActivity
    );
  }

  console.log("Test 135 passed");
}

// TEST 136: PROFILE METHODOLOGY MUST REPORT ITS CONFIGURATION
{
  const result = analyzeTickActivityProfile(createCandles());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.methodology.profileBins, 24);
  assert.strictEqual(result.methodology.valueAreaPercentage, 0.70);
  assert.strictEqual(result.methodology.highActivityFactor, 1.5);
  assert.strictEqual(result.methodology.lowActivityFactor, 0.5);
  assert.strictEqual(result.methodology.unfinishedCandlesExcluded, true);
  console.log("Test 136 passed");
}

// TEST 137: VALUE AREA ACTIVITY MUST MATCH ITS INCLUDED BINS
{
  const result = analyzeTickActivityProfile(createCandles());
  const profile = result.tickActivityProfile;
  const includedActivity = profile.bins.slice(
    profile.valueArea.lowerIndex,
    profile.valueArea.upperIndex + 1
  ).reduce((sum, bin) => sum + bin.tickActivity, 0);
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(includedActivity - profile.valueArea.tickActivity) < 1e-8);
  assert.ok(profile.valueArea.tickActivity + 1e-8 >= profile.valueArea.targetTickActivity);
  console.log("Test 137 passed");
}

// TEST 138: POC PRICE MUST BE THE MIDPOINT OF THE SELECTED BIN
{
  const result = analyzeTickActivityProfile(createCandles());
  const profile = result.tickActivityProfile;
  const pocBin = profile.bins[profile.poc.index];
  const expectedMidpoint = (pocBin.low + pocBin.high) / 2;
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(profile.poc.price - expectedMidpoint) < 1e-10);
  assert.strictEqual(profile.poc.tickActivity, pocBin.tickActivity);
  console.log("Test 138 passed");
}

// TEST 139: NODE DETAILS MUST MATCH THEIR SOURCE PROFILE BINS
{
  const result = analyzeTickActivityProfile(createCandles());
  const profile = result.tickActivityProfile;
  const nodes = [...profile.highActivityNodes, ...profile.lowActivityNodes];
  assert.strictEqual(result.success, true);
  for (const node of nodes) {
    const sourceBin = profile.bins[node.index];
    assert.ok(sourceBin);
    assert.strictEqual(node.low, sourceBin.low);
    assert.strictEqual(node.high, sourceBin.high);
    assert.strictEqual(node.tickActivity, sourceBin.tickActivity);
  }
  console.log("Test 139 passed");
}

// TEST 140: REPORTED PROFILE STATISTICS MUST MATCH THE BIN DATA
{
  const result = analyzeTickActivityProfile(createCandles());
  const bins = result.tickActivityProfile.bins;
  const total = bins.reduce((sum, bin) => sum + bin.tickActivity, 0);
  const maximum = Math.max(...bins.map(bin => bin.tickActivity));
  const minimum = Math.min(...bins.map(bin => bin.tickActivity));
  assert.strictEqual(result.success, true);
  assert.ok(Math.abs(result.statistics.totalTickActivity - total) < 1e-8);
  assert.strictEqual(result.statistics.maximumTickActivity, maximum);
  assert.strictEqual(result.statistics.minimumTickActivity, minimum);
  assert.strictEqual(result.statistics.profileBins, bins.length);
  console.log("Test 140 passed");
}

// TEST 141: HIGH-ACTIVITY NODES MUST MEET THE HVN THRESHOLD AND LOCAL-MAXIMUM RULE
{
  const candles = createCandles();
  for (let i = 2; i < candles.length; i++) {
    candles[i].low = 100;
    candles[i].high = 100;
    candles[i].open = 100;
    candles[i].close = 100;
  }
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  const profile = result.tickActivityProfile;
  const threshold = result.statistics.averageTickActivity * 1.5;
  assert.ok(profile.highActivityNodes.length > 0);

  for (const node of profile.highActivityNodes) {
    const previous = node.index > 0
      ? profile.bins[node.index - 1].tickActivity
      : -Infinity;
    const next = node.index < profile.bins.length - 1
      ? profile.bins[node.index + 1].tickActivity
      : -Infinity;

    assert.ok(node.tickActivity >= threshold);
    assert.ok(node.tickActivity >= previous);
    assert.ok(node.tickActivity >= next);
    assert.ok(node.tickActivity > previous || node.tickActivity > next);
  }
  console.log("Test 141 passed");
}

// TEST 142: LOW-ACTIVITY NODES MUST MEET THE LVN THRESHOLD AND LOCAL-MINIMUM RULE
{
  const candles = createCandles();
  for (let i = 2; i < candles.length; i++) {
    candles[i].low = 100;
    candles[i].high = 100;
    candles[i].open = 100;
    candles[i].close = 100;
  }
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  const profile = result.tickActivityProfile;
  const threshold = result.statistics.averageTickActivity * 0.5;
  assert.ok(profile.lowActivityNodes.length > 0);

  for (const node of profile.lowActivityNodes) {
    const previous = node.index > 0
      ? profile.bins[node.index - 1].tickActivity
      : Infinity;
    const next = node.index < profile.bins.length - 1
      ? profile.bins[node.index + 1].tickActivity
      : Infinity;

    assert.ok(node.tickActivity <= threshold);
    assert.ok(node.tickActivity <= previous);
    assert.ok(node.tickActivity <= next);
    assert.ok(node.tickActivity < previous || node.tickActivity < next);
  }
  console.log("Test 142 passed");
}

// TEST 143: VALUE AREA PRICE BOUNDARIES MUST MATCH ITS INDEXED BINS
{
  const result = analyzeTickActivityProfile(createCandles());
  assert.strictEqual(result.success, true);
  const profile = result.tickActivityProfile;
  const lowerBin = profile.bins[profile.valueArea.lowerIndex];
  const upperBin = profile.bins[profile.valueArea.upperIndex];

  assert.strictEqual(profile.valueArea.low, lowerBin.low);
  assert.strictEqual(profile.valueArea.high, upperBin.high);
  assert.ok(profile.valueArea.lowerIndex <= profile.poc.index);
  assert.ok(profile.valueArea.upperIndex >= profile.poc.index);
  console.log("Test 143 passed");
}

// TEST 144: MARKET LOCATION MUST AGREE WITH LATEST CLOSE AND VALUE AREA
{
  const result = analyzeTickActivityProfile(createCandles());
  assert.strictEqual(result.success, true);
  const profile = result.tickActivityProfile;
  const expectedLocation = profile.latestClose > profile.valueArea.high
    ? "ABOVE_VALUE_AREA"
    : profile.latestClose < profile.valueArea.low
      ? "BELOW_VALUE_AREA"
      : "INSIDE_VALUE_AREA";

  assert.strictEqual(profile.marketLocation, expectedLocation);
  console.log("Test 144 passed");
}

// TEST 145: REPEATED ANALYSIS OF UNCHANGED INPUT MUST BE DETERMINISTIC
{
  const candles = createCandles();
  const first = analyzeTickActivityProfile(candles);
  const second = analyzeTickActivityProfile(candles);

  assert.strictEqual(first.success, true);
  assert.strictEqual(second.success, true);
  assert.deepStrictEqual(second, first);
  console.log("Test 145 passed");
}

// TEST 146: ZERO-RANGE CANDLE ON AN INTERNAL BIN BOUNDARY MUST USE THE UPPER BIN
{
  const candles = createCandles();
  const baseline = analyzeTickActivityProfile(candles);
  const boundary = baseline.tickActivityProfile.bins[12].low;
  candles[0].open = boundary;
  candles[0].high = boundary;
  candles[0].low = boundary;
  candles[0].close = boundary;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.ok(
    result.tickActivityProfile.bins[12].tickActivity >
    baseline.tickActivityProfile.bins[12].tickActivity
  );
  assert.ok(
    result.tickActivityProfile.bins[11].tickActivity <
    baseline.tickActivityProfile.bins[11].tickActivity
  );
  console.log("Test 146 passed");
}

// TEST 147: PROFILE BIN ACTIVITY MUST ALWAYS BE FINITE AND NON-NEGATIVE
{
  const result = analyzeTickActivityProfile(createCandles());
  assert.strictEqual(result.success, true);
  for (const bin of result.tickActivityProfile.bins) {
    assert.ok(Number.isFinite(bin.tickActivity));
    assert.ok(bin.tickActivity >= 0);
  }
  console.log("Test 147 passed");
}

// TEST 148: HIGH- AND LOW-ACTIVITY NODE INDEXES MUST EACH BE UNIQUE
{
  const candles = createCandles();
  for (let i = 2; i < candles.length; i++) {
    candles[i].low = 100;
    candles[i].high = 100;
    candles[i].open = 100;
    candles[i].close = 100;
  }
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);

  for (const nodes of [
    result.tickActivityProfile.highActivityNodes,
    result.tickActivityProfile.lowActivityNodes
  ]) {
    const indexes = nodes.map(node => node.index);
    assert.strictEqual(new Set(indexes).size, indexes.length);
  }
  console.log("Test 148 passed");
}

// TEST 149: NO PROFILE NODE MAY BE CLASSIFIED AS BOTH HIGH AND LOW ACTIVITY
{
  const candles = createCandles();
  for (let i = 2; i < candles.length; i++) {
    candles[i].low = 100;
    candles[i].high = 100;
    candles[i].open = 100;
    candles[i].close = 100;
  }
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);

  const highIndexes = new Set(
    result.tickActivityProfile.highActivityNodes.map(node => node.index)
  );
  for (const node of result.tickActivityProfile.lowActivityNodes) {
    assert.ok(!highIndexes.has(node.index));
  }
  console.log("Test 149 passed");
}

// TEST 150: PROFILE BIN BOUNDARIES MUST BE STRICTLY INCREASING
{
  const result = analyzeTickActivityProfile(createCandles());
  assert.strictEqual(result.success, true);
  const bins = result.tickActivityProfile.bins;

  for (let i = 0; i < bins.length; i++) {
    assert.ok(bins[i].high > bins[i].low);
    if (i > 0) {
      assert.ok(bins[i].low > bins[i - 1].low);
      assert.ok(bins[i].high > bins[i - 1].high);
    }
  }
  console.log("Test 150 passed");
}



// TEST 151: IDENTICAL FULL-RANGE CANDLES MUST DISTRIBUTE ACTIVITY EVENLY

{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.tickVolume = 10;
  });

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);

  const expectedPerBin = result.statistics.totalTickActivity / 24;
  for (const bin of result.tickActivityProfile.bins) {
    assert.ok(Math.abs(bin.tickActivity - expectedPerBin) < 1e-8);
  }
  console.log("Test 151 passed");
}

// TEST 152: UNIFORM ACTIVITY PROFILE MUST NOT CREATE FALSE HVN OR LVN NODES

{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.tickVolume = 10;
  });

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(result.tickActivityProfile.highActivityNodes, []);
  assert.deepStrictEqual(result.tickActivityProfile.lowActivityNodes, []);
  console.log("Test 152 passed");
}

// TEST 153: PROFILE BIN INDEXES MUST MATCH THEIR ARRAY POSITIONS

{
  const result = analyzeTickActivityProfile(createCandles());
  assert.strictEqual(result.success, true);

  result.tickActivityProfile.bins.forEach((bin, index) => {
    assert.strictEqual(bin.index, index);
  });
  console.log("Test 153 passed");
}

// TEST 154: PARTIAL-RANGE CANDLE ACTIVITY MUST BE ALLOCATED ONLY TO OVERLAPPED BINS

{
  const baselineCandles = createCandles();
  baselineCandles[0].low = 95;
  baselineCandles[0].high = 105;
  baselineCandles[0].open = 100;
  baselineCandles[0].close = 101;
  baselineCandles[0].tickVolume = 1;

  const increasedCandles = baselineCandles.map(candle => ({ ...candle }));
  increasedCandles[0].tickVolume = 1201;

  const baseline = analyzeTickActivityProfile(baselineCandles);
  const increased = analyzeTickActivityProfile(increasedCandles);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(increased.success, true);

  for (let i = 0; i < 24; i++) {
    const difference =
      increased.tickActivityProfile.bins[i].tickActivity -
      baseline.tickActivityProfile.bins[i].tickActivity;

    if (i >= 6 && i < 18) {
      assert.ok(Math.abs(difference - 100) < 1e-8);
    } else {
      assert.ok(Math.abs(difference) < 1e-8);
    }
  }
  console.log("Test 154 passed");
}

// TEST 155: HIGH- AND LOW-ACTIVITY NODE LISTS MUST BE SORTED BY BIN INDEX

{
  const candles = createCandles();
  for (let i = 2; i < candles.length; i++) {
    candles[i].low = 100;
    candles[i].high = 100;
    candles[i].open = 100;
    candles[i].close = 100;
  }

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);

  for (const nodes of [
    result.tickActivityProfile.highActivityNodes,
    result.tickActivityProfile.lowActivityNodes
  ]) {
    for (let i = 1; i < nodes.length; i++) {
      assert.ok(nodes[i - 1].index < nodes[i].index);
    }
  }
  console.log("Test 155 passed");
}



// TEST 156: ZERO-RANGE CANDLE AT THE HIGHEST PRICE MUST USE THE LAST BIN

{
  const candles = createCandles();
  const baseline = analyzeTickActivityProfile(candles);
  const tickVolume = candles[0].tickVolume;
  candles[0].open = 110;
  candles[0].high = 110;
  candles[0].low = 110;
  candles[0].close = 110;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(result.success, true);

  for (let i = 0; i < 24; i++) {
    const difference =
      result.tickActivityProfile.bins[i].tickActivity -
      baseline.tickActivityProfile.bins[i].tickActivity;
    const expected = i === 23
      ? tickVolume * 23 / 24
      : -tickVolume / 24;

    assert.ok(Math.abs(difference - expected) < 1e-8);
  }
  console.log("Test 156 passed");
}

// TEST 157: ZERO-RANGE CANDLE AT THE LOWEST PRICE MUST USE THE FIRST BIN

{
  const candles = createCandles();
  const baseline = analyzeTickActivityProfile(candles);
  const tickVolume = candles[0].tickVolume;
  candles[0].open = 90;
  candles[0].high = 90;
  candles[0].low = 90;
  candles[0].close = 90;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(baseline.success, true);
  assert.strictEqual(result.success, true);

  for (let i = 0; i < 24; i++) {
    const difference =
      result.tickActivityProfile.bins[i].tickActivity -
      baseline.tickActivityProfile.bins[i].tickActivity;
    const expected = i === 0
      ? tickVolume * 23 / 24
      : -tickVolume / 24;

    assert.ok(Math.abs(difference - expected) < 1e-8);
  }
  console.log("Test 157 passed");
}

// TEST 158: MIXED ZERO-RANGE AND PARTIAL-RANGE CANDLES MUST CONSERVE ACTIVITY

{
  const candles = createCandles();
  candles[0].low = 95;
  candles[0].high = 105;
  candles[0].open = 98;
  candles[0].close = 103;
  candles[1].low = 100;
  candles[1].high = 100;
  candles[1].open = 100;
  candles[1].close = 100;
  candles[2].low = 92;
  candles[2].high = 108;
  candles[2].open = 94;
  candles[2].close = 106;

  const expectedTotal = candles.reduce(
    (sum, candle) => sum + candle.tickVolume,
    0
  );
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);

  const actualTotal = result.tickActivityProfile.bins.reduce(
    (sum, bin) => sum + bin.tickActivity,
    0
  );
  assert.ok(Math.abs(actualTotal - expectedTotal) < 1e-8);
  assert.ok(
    Math.abs(result.statistics.totalTickActivity - expectedTotal) < 1e-8
  );
  console.log("Test 158 passed");
}

// TEST 159: ZERO-RANGE CANDLE AT THE TOP EDGE MUST NOT CREATE AN INVALID BIN INDEX

{
  const candles = createCandles();
  candles[0].open = 110;
  candles[0].high = 110;
  candles[0].low = 110;
  candles[0].close = 110;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.bins.length, 24);
  assert.ok(
    result.tickActivityProfile.bins[23].tickActivity >= candles[0].tickVolume
  );
  assert.ok(
    result.tickActivityProfile.bins.every(bin => Number.isFinite(bin.tickActivity))
  );
  console.log("Test 159 passed");
}

// TEST 160: ZERO-RANGE CANDLE AT THE BOTTOM EDGE MUST NOT CREATE AN INVALID BIN INDEX

{
  const candles = createCandles();
  candles[0].open = 90;
  candles[0].high = 90;
  candles[0].low = 90;
  candles[0].close = 90;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.bins.length, 24);
  assert.ok(
    result.tickActivityProfile.bins[0].tickActivity >= candles[0].tickVolume
  );
  assert.ok(
    result.tickActivityProfile.bins.every(bin => Number.isFinite(bin.tickActivity))
  );
  console.log("Test 160 passed");
}



// TEST 161: REORDERING COMPLETED CANDLES MUST NOT CHANGE BIN ACTIVITY

{
  const candles = createCandles();
  candles[0].low = 94;
  candles[0].high = 106;
  candles[1].low = 97;
  candles[1].high = 103;

  const original = analyzeTickActivityProfile(candles);
  const reordered = analyzeTickActivityProfile([...candles].reverse());

  assert.strictEqual(original.success, true);
  assert.strictEqual(reordered.success, true);
  for (let i = 0; i < 24; i++) {
    const reorderedBin = reordered.tickActivityProfile.bins[i];
    const originalBin = original.tickActivityProfile.bins[i];

    assert.strictEqual(reorderedBin.index, originalBin.index);
    assert.strictEqual(reorderedBin.low, originalBin.low);
    assert.strictEqual(reorderedBin.high, originalBin.high);
    assert.ok(
      Math.abs(reorderedBin.tickActivity - originalBin.tickActivity) < 1e-8
    );
  }
  assert.ok(
    Math.abs(
      reordered.statistics.totalTickActivity -
      original.statistics.totalTickActivity
    ) < 1e-8
  );
  console.log("Test 161 passed");
}

// TEST 162: EXTREME UNFINISHED CANDLE MUST NOT EXPAND THE PROFILE PRICE RANGE

{
  const candles = createCandles();
  const baseline = analyzeTickActivityProfile(candles);

  const withOpenCandle = [...candles, {
    open: 500,
    high: 1000,
    low: 1,
    close: 900,
    tickVolume: 999999,
    isOpen: true
  }];
  const result = analyzeTickActivityProfile(withOpenCandle);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(
    result.tickActivityProfile.bins,
    baseline.tickActivityProfile.bins
  );
  assert.deepStrictEqual(
    result.tickActivityProfile.valueArea,
    baseline.tickActivityProfile.valueArea
  );
  assert.deepStrictEqual(
    result.tickActivityProfile.poc,
    baseline.tickActivityProfile.poc
  );
  console.log("Test 162 passed");
}

// TEST 163: NUMERIC-STRING OHLC VALUES MUST PRESERVE THE PROFILE

{
  const numericCandles = createCandles();
  const stringCandles = numericCandles.map(candle => ({
    ...candle,
    open: String(candle.open),
    high: String(candle.high),
    low: String(candle.low),
    close: String(candle.close)
  }));

  const numeric = analyzeTickActivityProfile(numericCandles);
  const strings = analyzeTickActivityProfile(stringCandles);

  assert.strictEqual(numeric.success, true);
  assert.strictEqual(strings.success, true);
  assert.deepStrictEqual(
    strings.tickActivityProfile.bins,
    numeric.tickActivityProfile.bins
  );
  assert.strictEqual(
    strings.statistics.totalTickActivity,
    numeric.statistics.totalTickActivity
  );
  console.log("Test 163 passed");
}

// TEST 164: NUMERIC-STRING TICK VOLUMES MUST PRESERVE THE PROFILE

{
  const numericCandles = createCandles();
  const stringCandles = numericCandles.map(candle => ({
    ...candle,
    tickVolume: String(candle.tickVolume)
  }));

  const numeric = analyzeTickActivityProfile(numericCandles);
  const strings = analyzeTickActivityProfile(stringCandles);

  assert.strictEqual(numeric.success, true);
  assert.strictEqual(strings.success, true);
  assert.deepStrictEqual(
    strings.tickActivityProfile.bins,
    numeric.tickActivityProfile.bins
  );
  assert.strictEqual(
    strings.statistics.totalTickActivity,
    numeric.statistics.totalTickActivity
  );
  console.log("Test 164 passed");
}

// TEST 165: FRACTIONAL TICK ACTIVITY MUST BE CONSERVED ACROSS PROFILE BINS

{
  const candles = createCandles();
  candles.forEach((candle, index) => {
    candle.tickVolume = 0.125 + index * 0.0375;
    candle.low = 91 + (index % 4);
    candle.high = 109 - (index % 3);
    candle.open = candle.low + (candle.high - candle.low) * 0.25;
    candle.close = candle.low + (candle.high - candle.low) * 0.75;
  });

  const expectedTotal = candles.reduce(
    (sum, candle) => sum + candle.tickVolume,
    0
  );
  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  const actualTotal = result.tickActivityProfile.bins.reduce(
    (sum, bin) => sum + bin.tickActivity,
    0
  );
  assert.ok(Math.abs(actualTotal - expectedTotal) < 1e-8);
  assert.ok(
    result.tickActivityProfile.bins.every(
      bin => Number.isFinite(bin.tickActivity) && bin.tickActivity >= 0
    )
  );
  console.log("Test 165 passed");
}



// TEST 166: NEGATIVE-ZERO NUMERIC TICK ACTIVITY MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = -0;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Positive tick activity data is unavailable"
  );
  console.log("Test 166 passed");
}

// TEST 167: NEGATIVE-ZERO NUMERIC-STRING TICK ACTIVITY MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = "-0";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Positive tick activity data is unavailable"
  );
  console.log("Test 167 passed");
}

// TEST 168: NEGATIVE-ZERO OHLC PRICE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].open = -0;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");
  console.log("Test 168 passed");
}

// TEST 169: NUMERIC ISOPEN FLAG MUST NOT EXCLUDE A CANDLE

{
  const candles = createCandles();
  candles[5].isOpen = 1;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.completedCandlesAnalyzed, 20);
  console.log("Test 169 passed");
}

// TEST 170: STRING FALSE ISOPEN FLAG MUST NOT EXCLUDE A CANDLE

{
  const candles = createCandles();
  candles[5].isOpen = "false";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.completedCandlesAnalyzed, 20);
  console.log("Test 170 passed");
}



// TEST 171: UNRELATED CANDLE METADATA MUST NOT CHANGE THE PROFILE

{
  const plainCandles = createCandles();
  const candlesWithMetadata = plainCandles.map((candle, index) => ({
    ...candle,
    volume: 999999,
    symbol: "XAUUSD",
    timeframe: "M5",
    providerNote: `source-${index}`
  }));

  const plain = analyzeTickActivityProfile(plainCandles);
  const withMetadata = analyzeTickActivityProfile(candlesWithMetadata);

  assert.strictEqual(plain.success, true);
  assert.strictEqual(withMetadata.success, true);
  assert.deepStrictEqual(
    withMetadata.tickActivityProfile,
    plain.tickActivityProfile
  );
  assert.deepStrictEqual(withMetadata.statistics, plain.statistics);
  console.log("Test 171 passed");
}

// TEST 172: TRAILING OPEN CANDLE MUST NOT REPLACE THE LATEST COMPLETED CLOSE

{
  const candles = createCandles();
  candles[19].close = 104;
  candles.push({
    open: 105,
    high: 500,
    low: 1,
    close: 450,
    tickVolume: 100000,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.completedCandlesAnalyzed, 20);
  assert.strictEqual(result.tickActivityProfile.latestClose, 104);
  console.log("Test 172 passed");
}

// TEST 173: OPEN CANDLE IN THE MIDDLE MUST BE EXCLUDED FROM ANALYSIS

{
  const candles = createCandles();
  candles.splice(7, 0, {
    open: 100,
    high: 900,
    low: 1,
    close: 800,
    tickVolume: 500000,
    isOpen: true
  });

  const baseline = analyzeTickActivityProfile(createCandles());
  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(baseline.success, true);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.completedCandlesAnalyzed, 20);
  assert.deepStrictEqual(
    result.tickActivityProfile.bins,
    baseline.tickActivityProfile.bins
  );
  assert.strictEqual(
    result.tickActivityProfile.latestClose,
    baseline.tickActivityProfile.latestClose
  );
  console.log("Test 173 passed");
}

// TEST 174: WHITESPACE-PADDED NUMERIC STRINGS MUST BE ACCEPTED

{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = " 100 ";
    candle.high = " 110 ";
    candle.low = " 90 ";
    candle.close = " 101 ";
    candle.tickVolume = " 10.5 ";
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 210);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);
  console.log("Test 174 passed");
}

// TEST 175: NEGATIVE NUMERIC-STRING TICK ACTIVITY MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = "-0.25";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Positive tick activity data is unavailable"
  );
  console.log("Test 175 passed");
}



// TEST 176: EXPONENT-FORM NUMERIC STRINGS MUST BE ACCEPTED

{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = "1e2";
    candle.high = "1.1e2";
    candle.low = "9e1";
    candle.close = "1.01e2";
    candle.tickVolume = "1e1";
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 200);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);
  console.log("Test 176 passed");
}

// TEST 177: SIGNED AND LEADING-DECIMAL NUMERIC STRINGS MUST BE ACCEPTED

{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = "+1e2";
    candle.high = "1.1e2";
    candle.low = "9e1";
    candle.close = "1.01e2";
    candle.tickVolume = ".5e1";
  });

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 100);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);
  console.log("Test 177 passed");
}

// TEST 178: INFINITY NUMERIC STRING MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = "Infinity";

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");
  console.log("Test 178 passed");
}

// TEST 179: BOOLEAN TICK ACTIVITY MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].tickVolume = true;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Invalid OHLC or tick activity data"
  );
  console.log("Test 179 passed");
}

// TEST 180: NULL OHLC VALUE MUST BE REJECTED

{
  const candles = createCandles();
  candles[5].close = null;

  const result = analyzeTickActivityProfile(candles);

  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Invalid OHLC or tick activity data"
  );
  console.log("Test 180 passed");
}

// TEST 181: NAN NUMERIC TICK ACTIVITY MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = NaN;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Non-finite OHLC or tick activity data");
  console.log("Test 181 passed");
}

// TEST 182: INFINITE NUMERIC TICK ACTIVITY MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = Infinity;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Non-finite OHLC or tick activity data");
  console.log("Test 182 passed");
}

// TEST 183: OVERFLOWING EXPONENT TICK ACTIVITY STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = "1e309";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Non-finite OHLC or tick activity data");
  console.log("Test 183 passed");
}

// TEST 184: NAN OHLC PRICE MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].high = NaN;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Non-finite OHLC or tick activity data");
  console.log("Test 184 passed");
}

// TEST 185: INFINITE OHLC PRICE MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].low = Infinity;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Non-finite OHLC or tick activity data");
  console.log("Test 185 passed");
}

// TEST 186: BOOLEAN OHLC PRICE MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].open = true;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");
  console.log("Test 186 passed");
}

// TEST 187: INFINITY NUMERIC-STRING OHLC PRICE MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].high = "Infinity";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");
  console.log("Test 187 passed");
}

// TEST 188: MALFORMED EXPONENT TICK ACTIVITY STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = "1e";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");
  console.log("Test 188 passed");
}

// TEST 189: NULL TICK ACTIVITY MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = null;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");
  console.log("Test 189 passed");
}

// TEST 190: MISSING CLOSE PRICE MUST BE REJECTED
{
  const candles = createCandles();
  delete candles[5].close;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC or tick activity data");
  console.log("Test 190 passed");
}

// TEST 191: HEXADECIMAL TICK ACTIVITY STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = "0x10";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");
  console.log("Test 191 passed");
}

// TEST 192: COMMA-FORMATTED TICK ACTIVITY STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = "1,000";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");
  console.log("Test 192 passed");
}

// TEST 193: WHITESPACE-ONLY OHLC PRICE MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].open = "   ";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Empty OHLC or tick activity value");
  console.log("Test 193 passed");
}

// TEST 194: ZERO NUMERIC-STRING TICK ACTIVITY MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = "0";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Positive tick activity data is unavailable");
  console.log("Test 194 passed");
}

// TEST 195: NEGATIVE-ZERO NUMERIC-STRING OHLC PRICE MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].open = "-0";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");
  console.log("Test 195 passed");
}



// TEST 196: MALFORMED EXPONENT OHLC PRICE STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].open = "1e";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");
  console.log("Test 196 passed");
}

// TEST 197: HEXADECIMAL OHLC PRICE STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].high = "0x6e";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");
  console.log("Test 197 passed");
}

// TEST 198: COMMA-FORMATTED OHLC PRICE STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].low = "90,0";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");
  console.log("Test 198 passed");
}

// TEST 199: UNDERFLOWING OHLC PRICE STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].open = "1e-9999";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");
  console.log("Test 199 passed");
}

// TEST 200: UNDERFLOWING TICK ACTIVITY STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = "1e-9999";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Positive tick activity data is unavailable");
  console.log("Test 200 passed");
}



// TEST 201: OVERFLOWING EXPONENT OHLC PRICE STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].high = "1e309";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Non-finite OHLC or tick activity data");
  console.log("Test 201 passed");
}

// TEST 202: NEGATIVE NUMERIC-STRING OHLC PRICE MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].open = "-0.01";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");
  console.log("Test 202 passed");
}

// TEST 203: TRAILING-DECIMAL-POINT OHLC STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = "100.";
    candle.high = "110.";
    candle.low = "90.";
    candle.close = "101.";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);
  console.log("Test 203 passed");
}

// TEST 204: SIGNED EXPONENT TICK ACTIVITY STRING MUST BE ACCEPTED
{
  const candles = createCandles();
  candles[5].tickVolume = "+1.5e1";
  const expectedTotal = candles.reduce(
    (sum, candle) => sum + Number(candle.tickVolume),
    0
  );
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, expectedTotal);
  console.log("Test 204 passed");
}

// TEST 205: LEADING-ZERO NUMERIC STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = "00100";
    candle.high = "00110";
    candle.low = "00090";
    candle.close = "00101";
    candle.tickVolume = "0010";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 200);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);
  console.log("Test 205 passed");
}



// TEST 206: POSITIVE-SIGNED ZERO OHLC PRICE STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].open = "+0";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");
  console.log("Test 206 passed");
}

// TEST 207: WHITESPACE-PADDED MALFORMED EXPONENT TICK ACTIVITY MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = " 1e ";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");
  console.log("Test 207 passed");
}

// TEST 208: UPPERCASE EXPONENT OHLC STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = "1E2";
    candle.high = "1.1E2";
    candle.low = "9E1";
    candle.close = "1.01E2";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);
  console.log("Test 208 passed");
}

// TEST 209: LEADING-DECIMAL OHLC AND TICK ACTIVITY STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = "1.0";
    candle.high = "1.1";
    candle.low = ".9";
    candle.close = "1.05";
    candle.tickVolume = ".5";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 10);
  assert.strictEqual(result.tickActivityProfile.latestClose, 1.05);
  console.log("Test 209 passed");
}

// TEST 210: TRAILING-DECIMAL TICK ACTIVITY STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.tickVolume = "10.";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 200);
  console.log("Test 210 passed");
}



// TEST 211: WHITESPACE-PADDED VALID EXPONENT OHLC STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = " 1e2 ";
    candle.high = " 1.1e2 ";
    candle.low = " 9e1 ";
    candle.close = " 1.01e2 ";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);
  console.log("Test 211 passed");
}

// TEST 212: SIGNED LEADING-DECIMAL TICK ACTIVITY STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.tickVolume = "+.5";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 10);
  console.log("Test 212 passed");
}

// TEST 213: NEGATIVE-ZERO DECIMAL TICK ACTIVITY STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = "-0.0";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Positive tick activity data is unavailable");
  console.log("Test 213 passed");
}

// TEST 214: UPPERCASE SIGNED EXPONENT TICK ACTIVITY STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.tickVolume = "+2E+1";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 400);
  console.log("Test 214 passed");
}

// TEST 215: OVERFLOWING AGGREGATE TICK ACTIVITY MUST BE REJECTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.tickVolume = "1e308";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid aggregate tick activity");
  console.log("Test 215 passed");
}



// TEST 216: SIGNED TRAILING-DECIMAL TICK ACTIVITY STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.tickVolume = "+1.";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 20);
  console.log("Test 216 passed");
}

// TEST 217: NEGATIVE LEADING-DECIMAL OHLC PRICE STRINGS MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].low = "-.9";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");
  console.log("Test 217 passed");
}

// TEST 218: UNDERFLOWING OHLC PRICE STRINGS THAT CONVERT TO ZERO MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].open = "1e-324";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC price data");
  console.log("Test 218 passed");
}

// TEST 219: TAB-PADDED NUMERIC OHLC AND TICK ACTIVITY STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = "\t100\t";
    candle.high = "\t110\t";
    candle.low = "\t90\t";
    candle.close = "\t101\t";
    candle.tickVolume = "\t10\t";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 200);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);
  console.log("Test 219 passed");
}

// TEST 220: SUBNORMAL TICK ACTIVITY MUST NOT CREATE A MISLEADING PROFILE
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.tickVolume = "5e-324";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Tick activity allocation precision loss");
  console.log("Test 220 passed");
}

// TEST 221: NAN OHLC NUMERIC STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].close = "NaN";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");
  console.log("Test 221 passed");
}

// TEST 222: NEGATIVE INFINITY TICK ACTIVITY STRING MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = "-Infinity";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid numeric string format");
  console.log("Test 222 passed");
}

// TEST 223: SMALLEST NORMAL POSITIVE TICK ACTIVITY STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.tickVolume = "2.2250738585072014e-308";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.totalTickActivity,
    20 * Number("2.2250738585072014e-308")
  );
  assert.ok(result.statistics.totalTickActivity > 0);
  console.log("Test 223 passed");
}

// TEST 224: TICK ACTIVITY STRINGS THAT UNDERFLOW TO ZERO MUST BE REJECTED
{
  const candles = createCandles();
  candles[5].tickVolume = "1e-324";
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Positive tick activity data is unavailable");
  console.log("Test 224 passed");
}

// TEST 225: NEWLINE-PADDED NUMERIC STRINGS MUST BE ACCEPTED
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = "\n100\n";
    candle.high = "\n110\n";
    candle.low = "\n90\n";
    candle.close = "\n101\n";
    candle.tickVolume = "\n10\n";
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 200);
  assert.strictEqual(result.tickActivityProfile.latestClose, 101);
  console.log("Test 225 passed");
}

// TEST 226: LARGE FINITE OHLC PRICES MUST PRODUCE A VALID PROFILE
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = 1.65e308;
    candle.high = 1.7e308;
    candle.low = 1.6e308;
    candle.close = 1.66e308;
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 390);
  assert.ok(result.tickActivityProfile.bins.every(
    bin => Number.isFinite(bin.low) && Number.isFinite(bin.high)
  ));
  console.log("Test 226 passed");
}

// TEST 227: VERY SMALL POSITIVE OHLC PRICES MUST PRODUCE A VALID PROFILE
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = 5e-300;
    candle.high = 1e-299;
    candle.low = 1e-300;
    candle.close = 6e-300;
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.totalTickActivity, 390);
  assert.ok(result.tickActivityProfile.bins.every(
    bin => Number.isFinite(bin.low) && Number.isFinite(bin.high)
  ));
  console.log("Test 227 passed");
}

// TEST 228: SCALING ALL PRICES MUST NOT CHANGE BIN ACTIVITY
{
  const baseCandles = createCandles();
  const scaledCandles = createCandles();
  scaledCandles.forEach(candle => {
    candle.open *= 1e6;
    candle.high *= 1e6;
    candle.low *= 1e6;
    candle.close *= 1e6;
  });
  const base = analyzeTickActivityProfile(baseCandles);
  const scaled = analyzeTickActivityProfile(scaledCandles);
  assert.strictEqual(base.success, true);
  assert.strictEqual(scaled.success, true);
  assert.strictEqual(
    scaled.tickActivityProfile.poc.index,
    base.tickActivityProfile.poc.index
  );
  base.tickActivityProfile.bins.forEach((bin, index) => {
    assert.ok(
      Math.abs(
        bin.tickActivity -
        scaled.tickActivityProfile.bins[index].tickActivity
      ) < 1e-8
    );
  });
  console.log("Test 228 passed");
}

// TEST 229: MULTIPLYING ALL TICK ACTIVITY MUST SCALE EVERY BIN
{
  const baseCandles = createCandles();
  const scaledCandles = createCandles();
  scaledCandles.forEach(candle => {
    candle.tickVolume *= 3;
  });
  const base = analyzeTickActivityProfile(baseCandles);
  const scaled = analyzeTickActivityProfile(scaledCandles);
  assert.strictEqual(base.success, true);
  assert.strictEqual(scaled.success, true);
  assert.strictEqual(
    scaled.statistics.totalTickActivity,
    base.statistics.totalTickActivity * 3
  );
  base.tickActivityProfile.bins.forEach((bin, index) => {
    assert.ok(
      Math.abs(
        scaled.tickActivityProfile.bins[index].tickActivity -
        bin.tickActivity * 3
      ) < 1e-8
    );
  });
  console.log("Test 229 passed");
}

// TEST 230: EXTREME-PRICE PROFILE MUST KEEP POC INSIDE ITS BIN
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.open = 1.65e308;
    candle.high = 1.7e308;
    candle.low = 1.6e308;
    candle.close = 1.66e308;
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  const poc = result.tickActivityProfile.poc;
  const bin = result.tickActivityProfile.bins[poc.index];
  assert.ok(poc.price >= bin.low);
  assert.ok(poc.price <= bin.high);
  assert.ok(Number.isFinite(poc.price));
  console.log("Test 230 passed");
}

console.log("Tick Activity Profile tests 1-230 completed.");


// TEST 231: SUBNORMAL ACTIVITY MUST BE REJECTED WHEN BIN ALLOCATION UNDERFLOWS
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.tickVolume = Number.MIN_VALUE;
  });
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Tick activity allocation precision loss");
  console.log("Test 231 passed");
}

console.log("Tick Activity Profile tests 1-231 completed.");


// TEST 232: MARKET LOCATION MUST BE ABOVE VALUE AREA WHEN LATEST CLOSE IS ABOVE IT
{
  const candles = createCandles();
  for (let i = 0; i < 19; i++) {
    candles[i].low = 90;
    candles[i].high = 91;
    candles[i].open = 90.5;
    candles[i].close = 90.75;
    candles[i].tickVolume = 100;
  }
  candles[19].low = 90;
  candles[19].high = 110;
  candles[19].open = 90;
  candles[19].close = 110;
  candles[19].tickVolume = 1;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.ok(result.tickActivityProfile.latestClose > result.tickActivityProfile.valueArea.high);
  assert.strictEqual(result.tickActivityProfile.marketLocation, "ABOVE_VALUE_AREA");
  console.log("Test 232 passed");
}

// TEST 233: MARKET LOCATION MUST BE BELOW VALUE AREA WHEN LATEST CLOSE IS BELOW IT
{
  const candles = createCandles();
  for (let i = 0; i < 19; i++) {
    candles[i].low = 109;
    candles[i].high = 110;
    candles[i].open = 109.25;
    candles[i].close = 109.5;
    candles[i].tickVolume = 100;
  }
  candles[19].low = 90;
  candles[19].high = 110;
  candles[19].open = 110;
  candles[19].close = 90;
  candles[19].tickVolume = 1;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.ok(result.tickActivityProfile.latestClose < result.tickActivityProfile.valueArea.low);
  assert.strictEqual(result.tickActivityProfile.marketLocation, "BELOW_VALUE_AREA");
  console.log("Test 233 passed");
}

// TEST 234: CLOSE EXACTLY AT VALUE AREA HIGH MUST COUNT AS INSIDE
{
  const candles = createCandles();
  for (let i = 0; i < 19; i++) {
    candles[i].low = 90;
    candles[i].high = 91;
    candles[i].open = 90.5;
    candles[i].close = 90.75;
    candles[i].tickVolume = 100;
  }
  candles[19].low = 90;
  candles[19].high = 110;
  candles[19].open = 90;
  candles[19].close = 110;
  candles[19].tickVolume = 1;
  const initial = analyzeTickActivityProfile(candles);
  assert.strictEqual(initial.success, true);
  candles[19].close = initial.tickActivityProfile.valueArea.high;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.latestClose, result.tickActivityProfile.valueArea.high);
  assert.strictEqual(result.tickActivityProfile.marketLocation, "INSIDE_VALUE_AREA");
  console.log("Test 234 passed");
}

// TEST 235: CLOSE EXACTLY AT VALUE AREA LOW MUST COUNT AS INSIDE
{
  const candles = createCandles();
  for (let i = 0; i < 19; i++) {
    candles[i].low = 109;
    candles[i].high = 110;
    candles[i].open = 109.25;
    candles[i].close = 109.5;
    candles[i].tickVolume = 100;
  }
  candles[19].low = 90;
  candles[19].high = 110;
  candles[19].open = 110;
  candles[19].close = 90;
  candles[19].tickVolume = 1;
  const initial = analyzeTickActivityProfile(candles);
  assert.strictEqual(initial.success, true);
  candles[19].close = initial.tickActivityProfile.valueArea.low;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.tickActivityProfile.latestClose, result.tickActivityProfile.valueArea.low);
  assert.strictEqual(result.tickActivityProfile.marketLocation, "INSIDE_VALUE_AREA");
  console.log("Test 235 passed");
}

// TEST 236: CLOSE STRICTLY BETWEEN VALUE AREA BOUNDARIES MUST COUNT AS INSIDE
{
  const candles = createCandles();
  for (let i = 0; i < 19; i++) {
    candles[i].low = 90;
    candles[i].high = 91;
    candles[i].open = 90.5;
    candles[i].close = 90.75;
    candles[i].tickVolume = 100;
  }
  candles[19].low = 90;
  candles[19].high = 110;
  candles[19].open = 90;
  candles[19].close = 110;
  candles[19].tickVolume = 1;
  const initial = analyzeTickActivityProfile(candles);
  assert.strictEqual(initial.success, true);
  candles[19].close =
    initial.tickActivityProfile.valueArea.low +
    (initial.tickActivityProfile.valueArea.high - initial.tickActivityProfile.valueArea.low) / 2;
  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.ok(result.tickActivityProfile.latestClose > result.tickActivityProfile.valueArea.low);
  assert.ok(result.tickActivityProfile.latestClose < result.tickActivityProfile.valueArea.high);
  assert.strictEqual(result.tickActivityProfile.marketLocation, "INSIDE_VALUE_AREA");
  console.log("Test 236 passed");
}

console.log("Tick Activity Profile tests 1-236 completed.");


// TEST 237: TRAILING UNFINISHED CANDLE MUST NOT CHANGE MARKET LOCATION
{
  const candles = createCandles();
  for (let i = 0; i < 19; i++) {
    candles[i].low = 90;
    candles[i].high = 91;
    candles[i].open = 90.5;
    candles[i].close = 90.75;
    candles[i].tickVolume = 100;
  }
  candles[19].low = 90;
  candles[19].high = 110;
  candles[19].open = 90;
  candles[19].close = 110;
  candles[19].tickVolume = 1;

  const baseline = analyzeTickActivityProfile(candles);
  assert.strictEqual(baseline.success, true);

  candles.push({
    open: 90,
    high: 120,
    low: 80,
    close: 85,
    tickVolume: 1000,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.tickActivityProfile.marketLocation,
    baseline.tickActivityProfile.marketLocation
  );
  assert.strictEqual(
    result.tickActivityProfile.latestClose,
    baseline.tickActivityProfile.latestClose
  );
  console.log("Test 237 passed");
}

// TEST 238: CLOSE AT THE POC PRICE MUST BE INSIDE THE VALUE AREA
{
  const candles = createCandles();
  for (let i = 0; i < 19; i++) {
    candles[i].low = 90;
    candles[i].high = 91;
    candles[i].open = 90.5;
    candles[i].close = 90.75;
    candles[i].tickVolume = 100;
  }
  candles[19].low = 90;
  candles[19].high = 110;
  candles[19].open = 90;
  candles[19].close = 110;
  candles[19].tickVolume = 1;

  const initial = analyzeTickActivityProfile(candles);
  assert.strictEqual(initial.success, true);
  candles[19].close = initial.tickActivityProfile.poc.price;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.tickActivityProfile.latestClose,
    result.tickActivityProfile.poc.price
  );
  assert.strictEqual(
    result.tickActivityProfile.marketLocation,
    "INSIDE_VALUE_AREA"
  );
  console.log("Test 238 passed");
}

// TEST 239: CLOSE NEAR THE UPPER VALUE AREA EDGE MUST REMAIN INSIDE
{
  const candles = createCandles();
  for (let i = 0; i < 19; i++) {
    candles[i].low = 90;
    candles[i].high = 91;
    candles[i].open = 90.5;
    candles[i].close = 90.75;
    candles[i].tickVolume = 100;
  }
  candles[19].low = 90;
  candles[19].high = 110;
  candles[19].open = 90;
  candles[19].close = 110;
  candles[19].tickVolume = 1;

  const initial = analyzeTickActivityProfile(candles);
  assert.strictEqual(initial.success, true);
  const valueArea = initial.tickActivityProfile.valueArea;
  assert.ok(valueArea.high > valueArea.low);
  candles[19].close = valueArea.high -
    (valueArea.high - valueArea.low) * 0.01;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.ok(
    result.tickActivityProfile.latestClose <
      result.tickActivityProfile.valueArea.high
  );
  assert.ok(
    result.tickActivityProfile.latestClose >
      result.tickActivityProfile.valueArea.low
  );
  assert.strictEqual(
    result.tickActivityProfile.marketLocation,
    "INSIDE_VALUE_AREA"
  );
  console.log("Test 239 passed");
}

// TEST 240: CLOSE NEAR THE LOWER VALUE AREA EDGE MUST REMAIN INSIDE
{
  const candles = createCandles();
  for (let i = 0; i < 19; i++) {
    candles[i].low = 90;
    candles[i].high = 91;
    candles[i].open = 90.5;
    candles[i].close = 90.75;
    candles[i].tickVolume = 100;
  }
  candles[19].low = 90;
  candles[19].high = 110;
  candles[19].open = 90;
  candles[19].close = 110;
  candles[19].tickVolume = 1;

  const initial = analyzeTickActivityProfile(candles);
  assert.strictEqual(initial.success, true);
  const valueArea = initial.tickActivityProfile.valueArea;
  assert.ok(valueArea.high > valueArea.low);
  candles[19].close = valueArea.low +
    (valueArea.high - valueArea.low) * 0.01;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.ok(
    result.tickActivityProfile.latestClose <
      result.tickActivityProfile.valueArea.high
  );
  assert.ok(
    result.tickActivityProfile.latestClose >
      result.tickActivityProfile.valueArea.low
  );
  assert.strictEqual(
    result.tickActivityProfile.marketLocation,
    "INSIDE_VALUE_AREA"
  );
  console.log("Test 240 passed");
}

// TEST 241: CLOSE AT THE VALUE AREA MIDPOINT MUST BE INSIDE
{
  const candles = createCandles();
  for (let i = 0; i < 19; i++) {
    candles[i].low = 90;
    candles[i].high = 91;
    candles[i].open = 90.5;
    candles[i].close = 90.75;
    candles[i].tickVolume = 100;
  }
  candles[19].low = 90;
  candles[19].high = 110;
  candles[19].open = 90;
  candles[19].close = 110;
  candles[19].tickVolume = 1;

  const initial = analyzeTickActivityProfile(candles);
  assert.strictEqual(initial.success, true);
  const valueArea = initial.tickActivityProfile.valueArea;
  candles[19].close = valueArea.low +
    (valueArea.high - valueArea.low) / 2;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.tickActivityProfile.marketLocation,
    "INSIDE_VALUE_AREA"
  );
  console.log("Test 241 passed");
}

console.log("Tick Activity Profile tests 1-241 completed.");


// Helper fixture for precise Value Area boundary tests.
function createPreciseValueAreaCandles() {
  const candles = createCandles();
  for (let i = 0; i < 19; i++) {
    candles[i].low = 90;
    candles[i].high = 91;
    candles[i].open = 90.5;
    candles[i].close = 90.75;
    candles[i].tickVolume = 100;
  }
  candles[19].low = 90;
  candles[19].high = 110;
  candles[19].open = 90;
  candles[19].close = 110;
  candles[19].tickVolume = 1;
  return candles;
}

// TEST 242: A CLOSE JUST ABOVE VALUE AREA HIGH MUST BE ABOVE
{
  const candles = createPreciseValueAreaCandles();
  const initial = analyzeTickActivityProfile(candles);
  assert.strictEqual(initial.success, true);
  const high = initial.tickActivityProfile.valueArea.high;
  const delta = Number.EPSILON * Math.max(1, Math.abs(high)) * 4;
  candles[19].close = high + delta;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.ok(result.tickActivityProfile.latestClose > result.tickActivityProfile.valueArea.high);
  assert.strictEqual(result.tickActivityProfile.marketLocation, "ABOVE_VALUE_AREA");
  console.log("Test 242 passed");
}

// TEST 243: A CLOSE JUST BELOW VALUE AREA HIGH MUST BE INSIDE
{
  const candles = createPreciseValueAreaCandles();
  const initial = analyzeTickActivityProfile(candles);
  assert.strictEqual(initial.success, true);
  const high = initial.tickActivityProfile.valueArea.high;
  const delta = Number.EPSILON * Math.max(1, Math.abs(high)) * 4;
  candles[19].close = high - delta;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.ok(result.tickActivityProfile.latestClose < result.tickActivityProfile.valueArea.high);
  assert.ok(result.tickActivityProfile.latestClose > result.tickActivityProfile.valueArea.low);
  assert.strictEqual(result.tickActivityProfile.marketLocation, "INSIDE_VALUE_AREA");
  console.log("Test 243 passed");
}

// TEST 244: A CLOSE JUST BELOW VALUE AREA LOW MUST BE BELOW
{
  const candles = createPreciseValueAreaCandles();

  // Give the low-volume latest candle room below the Value Area
  // without making its adjusted close fall outside its own range.
  candles[19].low = 80;
  candles[19].open = 80;

  const initial = analyzeTickActivityProfile(candles);
  assert.strictEqual(initial.success, true);
  const low = initial.tickActivityProfile.valueArea.low;
  const delta = Number.EPSILON * Math.max(1, Math.abs(low)) * 4;
  const adjustedClose = low - delta;
  assert.ok(adjustedClose >= candles[19].low);
  candles[19].close = adjustedClose;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.ok(result.tickActivityProfile.latestClose < result.tickActivityProfile.valueArea.low);
  assert.strictEqual(result.tickActivityProfile.marketLocation, "BELOW_VALUE_AREA");
  console.log("Test 244 passed");
}

// TEST 245: A CLOSE JUST ABOVE VALUE AREA LOW MUST BE INSIDE
{
  const candles = createPreciseValueAreaCandles();
  const initial = analyzeTickActivityProfile(candles);
  assert.strictEqual(initial.success, true);
  const low = initial.tickActivityProfile.valueArea.low;
  const delta = Number.EPSILON * Math.max(1, Math.abs(low)) * 4;
  candles[19].close = low + delta;

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.ok(result.tickActivityProfile.latestClose > result.tickActivityProfile.valueArea.low);
  assert.ok(result.tickActivityProfile.latestClose < result.tickActivityProfile.valueArea.high);
  assert.strictEqual(result.tickActivityProfile.marketLocation, "INSIDE_VALUE_AREA");
  console.log("Test 245 passed");
}

// TEST 246: CHANGING ONLY THE LATEST CLOSE MUST NOT CHANGE PROFILE BIN ACTIVITY
{
  const candles = createPreciseValueAreaCandles();
  const baseline = analyzeTickActivityProfile(candles);
  assert.strictEqual(baseline.success, true);
  const high = baseline.tickActivityProfile.valueArea.high;
  const delta = Number.EPSILON * Math.max(1, Math.abs(high)) * 4;
  candles[19].close = high + delta;

  const changed = analyzeTickActivityProfile(candles);
  assert.strictEqual(changed.success, true);
  assert.strictEqual(changed.tickActivityProfile.marketLocation, "ABOVE_VALUE_AREA");
  assert.deepStrictEqual(
    changed.tickActivityProfile.bins.map(bin => bin.tickActivity),
    baseline.tickActivityProfile.bins.map(bin => bin.tickActivity)
  );
  assert.strictEqual(
    changed.tickActivityProfile.valueArea.low,
    baseline.tickActivityProfile.valueArea.low
  );
  assert.strictEqual(
    changed.tickActivityProfile.valueArea.high,
    baseline.tickActivityProfile.valueArea.high
  );
  console.log("Test 246 passed");
}

console.log("Tick Activity Profile tests 1-246 completed.");


// TEST 247: TRANSLATING ALL PRICES MUST PRESERVE PROFILE ACTIVITY AND STRUCTURE
{
  const originalCandles = createPreciseValueAreaCandles();
  const baseline = analyzeTickActivityProfile(originalCandles);
  assert.strictEqual(baseline.success, true);

  const priceShift = 500;
  const shiftedCandles = originalCandles.map(candle => ({
    ...candle,
    open: candle.open + priceShift,
    high: candle.high + priceShift,
    low: candle.low + priceShift,
    close: candle.close + priceShift
  }));

  const shifted = analyzeTickActivityProfile(shiftedCandles);
  assert.strictEqual(shifted.success, true);
  assert.deepStrictEqual(
    shifted.tickActivityProfile.bins.map(bin => bin.index),
    baseline.tickActivityProfile.bins.map(bin => bin.index)
  );
  shifted.tickActivityProfile.bins.forEach((bin, index) => {
    assert.ok(
      Math.abs(
        bin.tickActivity -
        baseline.tickActivityProfile.bins[index].tickActivity
      ) < 1e-8
    );
    assert.ok(
      Math.abs(
        bin.low -
        (baseline.tickActivityProfile.bins[index].low + priceShift)
      ) < 1e-8
    );
    assert.ok(
      Math.abs(
        bin.high -
        (baseline.tickActivityProfile.bins[index].high + priceShift)
      ) < 1e-8
    );
  });
  assert.strictEqual(
    shifted.tickActivityProfile.poc.index,
    baseline.tickActivityProfile.poc.index
  );
  assert.strictEqual(
    shifted.tickActivityProfile.valueArea.lowerIndex,
    baseline.tickActivityProfile.valueArea.lowerIndex
  );
  assert.strictEqual(
    shifted.tickActivityProfile.valueArea.upperIndex,
    baseline.tickActivityProfile.valueArea.upperIndex
  );
  assert.strictEqual(
    shifted.tickActivityProfile.marketLocation,
    baseline.tickActivityProfile.marketLocation
  );
  console.log("Test 247 passed");
}

// TEST 248: SCALING TICK ACTIVITY MUST PRESERVE STRUCTURE AND SCALE TOTALS
{
  const candles = createPreciseValueAreaCandles();
  const baseline = analyzeTickActivityProfile(candles);
  assert.strictEqual(baseline.success, true);

  const multiplier = 7;
  const scaledCandles = candles.map(candle => ({
    ...candle,
    tickVolume: candle.tickVolume * multiplier
  }));
  const scaled = analyzeTickActivityProfile(scaledCandles);
  assert.strictEqual(scaled.success, true);

  assert.strictEqual(
    scaled.tickActivityProfile.poc.index,
    baseline.tickActivityProfile.poc.index
  );
  assert.strictEqual(
    scaled.tickActivityProfile.valueArea.lowerIndex,
    baseline.tickActivityProfile.valueArea.lowerIndex
  );
  assert.strictEqual(
    scaled.tickActivityProfile.valueArea.upperIndex,
    baseline.tickActivityProfile.valueArea.upperIndex
  );
  assert.deepStrictEqual(
    scaled.tickActivityProfile.highActivityNodes.map(node => node.index),
    baseline.tickActivityProfile.highActivityNodes.map(node => node.index)
  );
  assert.deepStrictEqual(
    scaled.tickActivityProfile.lowActivityNodes.map(node => node.index),
    baseline.tickActivityProfile.lowActivityNodes.map(node => node.index)
  );
  assert.strictEqual(
    scaled.tickActivityProfile.marketLocation,
    baseline.tickActivityProfile.marketLocation
  );
  assert.strictEqual(
    scaled.statistics.totalTickActivity,
    baseline.statistics.totalTickActivity * multiplier
  );
  const expectedScaledPocActivity =
    baseline.tickActivityProfile.poc.tickActivity * multiplier;
  assert.ok(
    Math.abs(
      scaled.tickActivityProfile.poc.tickActivity -
      expectedScaledPocActivity
    ) <= Number.EPSILON * Math.max(1, Math.abs(expectedScaledPocActivity)) * 8,
    "Scaled POC tick activity must remain equal within floating-point precision"
  );
  const expectedScaledValueAreaActivity =
    baseline.tickActivityProfile.valueArea.tickActivity * multiplier;
  assert.ok(
    Math.abs(
      scaled.tickActivityProfile.valueArea.tickActivity -
      expectedScaledValueAreaActivity
    ) <= Number.EPSILON * Math.max(1, Math.abs(expectedScaledValueAreaActivity)) * 8,
    "Scaled Value Area tick activity must remain equal within floating-point precision"
  );
  console.log("Test 248 passed");
}

// TEST 249: MALFORMED FIELDS IN AN UNFINISHED CANDLE MUST BE EXCLUDED
{
  const candles = createCandles();
  const baseline = analyzeTickActivityProfile(candles);
  assert.strictEqual(baseline.success, true);

  candles.push({
    open: "not-a-price",
    high: Infinity,
    low: null,
    close: [],
    tickVolume: -1,
    isOpen: true
  });

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.statistics.completedCandlesAnalyzed,
    baseline.statistics.completedCandlesAnalyzed
  );
  assert.strictEqual(
    result.statistics.totalTickActivity,
    baseline.statistics.totalTickActivity
  );
  assert.deepStrictEqual(
    result.tickActivityProfile.bins,
    baseline.tickActivityProfile.bins
  );
  assert.strictEqual(
    result.tickActivityProfile.latestClose,
    baseline.tickActivityProfile.latestClose
  );
  console.log("Test 249 passed");
}

// TEST 250: CHANGING ONLY OPEN PRICES MUST NOT CHANGE THE PROFILE
{
  const candles = createPreciseValueAreaCandles();
  const baseline = analyzeTickActivityProfile(candles);
  assert.strictEqual(baseline.success, true);

  const changedOpenCandles = candles.map((candle, index) => ({
    ...candle,
    open: index % 2 === 0
      ? candle.low
      : candle.high
  }));

  const changed = analyzeTickActivityProfile(changedOpenCandles);
  assert.strictEqual(changed.success, true);
  assert.deepStrictEqual(
    changed.tickActivityProfile.bins,
    baseline.tickActivityProfile.bins
  );
  assert.deepStrictEqual(
    changed.tickActivityProfile.poc,
    baseline.tickActivityProfile.poc
  );
  assert.deepStrictEqual(
    changed.tickActivityProfile.valueArea,
    baseline.tickActivityProfile.valueArea
  );
  assert.strictEqual(
    changed.tickActivityProfile.marketLocation,
    baseline.tickActivityProfile.marketLocation
  );
  console.log("Test 250 passed");
}

// TEST 251: POSITIVE TRADED VOLUME MUST NOT REPLACE ZERO TICK ACTIVITY
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.volume = 1000;
    candle.tickVolume = 0;
  });

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Positive tick activity data is unavailable"
  );
  console.log("Test 251 passed");
}

// TEST 252: PROFILE MUST REJECT PRICE RANGES TOO NARROW FOR 24 DISTINCT BINS
{
  const candles = createCandles();
  candles.forEach(candle => {
    candle.low = 1e16;
    candle.open = 1e16;
    candle.close = 1e16 + 2;
    candle.high = 1e16 + 2;
  });

  const result = analyzeTickActivityProfile(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(
    result.error,
    "Invalid tick activity bin boundaries"
  );
  console.log("Test 252 passed");
}

console.log("Tick Activity Profile tests 1-252 completed.");
