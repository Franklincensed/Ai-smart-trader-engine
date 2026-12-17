const assert = require(
  String.fromCharCode(97,115,115,101,114,116)
);

const {
  analyzeVolumeProfile
} = require(
  String.fromCharCode(46,46,47,108,105,98,47,118,111,108,117,109,101,45,112,114,111,102,105,108,101)
);

function createCandles() {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    candles.push({
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 100
    });
  }

  return candles;
}

function runTest(number, test) {
  try {
    test();
    console.log(number);
  } catch (error) {
    console.error(number, error);
    process.exitCode = 1;
  }
}

// Test 1: Valid candles are accepted
runTest(1, () => {
  const result = analyzeVolumeProfile(createCandles());
  assert.strictEqual(result.success, true);
});

// Test 2: Allocated volume is conserved
runTest(2, () => {
  const candles = createCandles();

  const original = candles.reduce(
    (sum, candle) => sum + candle.volume,
    0
  );

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const allocated = result.volumeProfile.bins.reduce(
    (sum, bin) => sum + bin.volume,
    0
  );

  assert.ok(Math.abs(original - allocated) < 0.000001);
});

// Test 3: POC is valid
runTest(3, () => {
  const result = analyzeVolumeProfile(createCandles());

  assert.ok(result.volumeProfile.poc.price > 0);
  assert.ok(result.volumeProfile.poc.volume > 0);
});

// Test 4: Value Area is valid
runTest(4, () => {
  const result = analyzeVolumeProfile(createCandles());

  assert.ok(
    result.volumeProfile.valueArea.volumePercentage >= 70
  );

  assert.ok(
    result.volumeProfile.valueArea.vah >=
    result.volumeProfile.valueArea.val
  );
});

// Test 5: HVN and LVN arrays exist
runTest(5, () => {
  const result = analyzeVolumeProfile(createCandles());

  assert.ok(Array.isArray(result.volumeProfile.highVolumeNodes));
  assert.ok(Array.isArray(result.volumeProfile.lowVolumeNodes));
});

// Test 6: Insufficient candles are rejected
runTest(6, () => {
  const result = analyzeVolumeProfile(
    createCandles().slice(0, 10)
  );

  assert.strictEqual(result.success, false);
});

// Test 7: Zero volume is rejected
runTest(7, () => {
  const candles = createCandles();
  candles[0].volume = 0;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 8: Invalid OHLC is rejected
runTest(8, () => {
  const candles = createCandles();
  candles[0].high = 80;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 9: Negative volume is rejected
runTest(9, () => {
  const candles = createCandles();
  candles[0].volume = -100;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 10: Zero price range is rejected
runTest(10, () => {
  const candles = createCandles();

  for (const candle of candles) {
    candle.open = 100;
    candle.high = 100;
    candle.low = 100;
    candle.close = 100;
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 11: Missing volume is rejected
runTest(11, () => {
  const candles = createCandles();
  delete candles[0].volume;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 12: Missing closing price is rejected
runTest(12, () => {
  const candles = createCandles();
  delete candles[0].close;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 13: Missing opening price is rejected
runTest(13, () => {
  const candles = createCandles();
  delete candles[0].open;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 14: Missing high price is rejected
runTest(14, () => {
  const candles = createCandles();
  delete candles[0].high;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 15: Missing low price is rejected
runTest(15, () => {
  const candles = createCandles();
  delete candles[0].low;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 16: Non-numeric volume is rejected
runTest(16, () => {
  const candles = createCandles();
  candles[0].volume = "invalid";

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 17: Infinite price is rejected
runTest(17, () => {
  const candles = createCandles();
  candles[0].open = Infinity;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 18: NaN price is rejected
runTest(18, () => {
  const candles = createCandles();
  candles[0].close = NaN;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 19: Closing price below candle low is rejected
runTest(19, () => {
  const candles = createCandles();
  candles[0].close = 85;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 20: Opening price above candle high is rejected
runTest(20, () => {
  const candles = createCandles();
  candles[0].open = 115;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
});

// Test 21: Varied market candles are accepted
runTest(21, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    const base = 100 + i * 0.5;

    candles.push({
      open: base,
      high: base + 3,
      low: base - 2,
      close: base + 1,
      volume: 50 + i * 10
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.volumeProfile.bins.length, 24);
});

// Test 22: Volume is conserved with varied candles
runTest(22, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    const base = 100 + i * 0.5;

    candles.push({
      open: base,
      high: base + 3,
      low: base - 2,
      close: base + 1,
      volume: 50 + i * 10
    });
  }

  const originalVolume = candles.reduce(
    (sum, candle) => sum + candle.volume,
    0
  );

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const allocatedVolume = result.volumeProfile.bins.reduce(
    (sum, bin) => sum + bin.volume,
    0
  );

  assert.ok(
    Math.abs(originalVolume - allocatedVolume) < 0.000001
  );
});

// Test 23: All volume bins contain valid values
runTest(23, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    const base = 100 + i * 0.5;

    candles.push({
      open: base,
      high: base + 3,
      low: base - 2,
      close: base + 1,
      volume: 50 + i * 10
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const bins = result.volumeProfile.bins;

  assert.strictEqual(bins.length, 24);

  assert.ok(
    bins.every(
      bin => Number.isFinite(bin.volume) && bin.volume >= 0
    )
  );
});

// Test 24: Price bins have valid boundaries
runTest(24, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    const base = 100 + i * 0.5;

    candles.push({
      open: base,
      high: base + 3,
      low: base - 2,
      close: base + 1,
      volume: 50 + i * 10
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const bins = result.volumeProfile.bins;

  assert.ok(
    bins.every(bin =>
      Number.isFinite(bin.low) &&
      Number.isFinite(bin.high) &&
      Number.isFinite(bin.midpoint) &&
      bin.high > bin.low &&
      bin.midpoint >= bin.low &&
      bin.midpoint <= bin.high
    )
  );
});

// Test 25: Price bins are continuous
runTest(25, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    const base = 100 + i * 0.5;

    candles.push({
      open: base,
      high: base + 3,
      low: base - 2,
      close: base + 1,
      volume: 50 + i * 10
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const bins = result.volumeProfile.bins;

  for (let i = 0; i < bins.length - 1; i++) {
    assert.ok(
      Math.abs(bins[i].high - bins[i + 1].low) < 0.0000001
    );
  }
});

// Test 26: POC identifies the highest-volume bin
runTest(26, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    const base = 100 + i * 0.5;

    candles.push({
      open: base,
      high: base + 3,
      low: base - 2,
      close: base + 1,
      volume: 50 + i * 10
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const bins = result.volumeProfile.bins;

  const maximumVolume = Math.max(
    ...bins.map(bin => bin.volume)
  );

  assert.ok(
    Math.abs(
      result.volumeProfile.poc.volume - maximumVolume
    ) < 0.000001
  );
});

// Test 27: POC price matches a highest-volume bin
runTest(27, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    const base = 100 + i * 0.5;

    candles.push({
      open: base,
      high: base + 3,
      low: base - 2,
      close: base + 1,
      volume: 50 + i * 10
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const bins = result.volumeProfile.bins;

  const maximumVolume = Math.max(
    ...bins.map(bin => bin.volume)
  );

  const pocMatchesMaximumBin = bins.some(bin =>
    Math.abs(bin.volume - maximumVolume) < 0.000001 &&
    Math.abs(bin.midpoint - result.volumeProfile.poc.price) < 0.000001
  );

  assert.strictEqual(pocMatchesMaximumBin, true);
});

// Test 28: Value Area boundaries contain the POC
runTest(28, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    const base = 100 + i * 0.5;

    candles.push({
      open: base,
      high: base + 3,
      low: base - 2,
      close: base + 1,
      volume: 50 + i * 10
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const poc = result.volumeProfile.poc.price;
  const vah = result.volumeProfile.valueArea.vah;
  const val = result.volumeProfile.valueArea.val;

  assert.ok(vah >= poc);
  assert.ok(val <= poc);
  assert.ok(vah >= val);
});

// Test 29: Total profile volume matches input candle volume
runTest(29, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    const base = 100 + i * 0.5;

    candles.push({
      open: base,
      high: base + 3,
      low: base - 2,
      close: base + 1,
      volume: 50 + i * 10
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const expectedTotalVolume = candles.reduce(
    (sum, candle) => sum + candle.volume,
    0
  );

  assert.ok(
    Math.abs(
      result.statistics.totalVolume - expectedTotalVolume
    ) < 0.000001
  );
});

// Test 30: Validate output metadata and profile size
runTest(30, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    const base = 100 + i * 0.5;

    candles.push({
      open: base,
      high: base + 3,
      low: base - 2,
      close: base + 1,
      volume: 50 + i * 10
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ANALYZED");
  assert.strictEqual(result.statistics.candlesAnalyzed, 20);
  assert.strictEqual(result.statistics.profileBins, 24);
  assert.strictEqual(result.volumeProfile.bins.length, 24);
  assert.strictEqual(result.methodology.exactVolumeAtPrice, false);
  assert.strictEqual(result.methodology.tickVolumeUsed, false);
});

// Test 31: Value Area captures at least 70% of total volume
runTest(31, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    const base = 100 + i * 0.5;

    candles.push({
      open: base,
      high: base + 3,
      low: base - 2,
      close: base + 1,
      volume: i < 5 ? 1000 : 10
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.ok(
    result.volumeProfile.valueArea.volumePercentage >= 70
  );

  assert.ok(
    result.volumeProfile.valueArea.volumePercentage <= 100
  );
});

// Test 32: POC consistently selects the first bin when volumes tie
runTest(32, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const bins = result.volumeProfile.bins;

  assert.ok(
    bins.every(bin =>
      Math.abs(bin.volume - bins[0].volume) < 0.000001
    )
  );

  assert.strictEqual(result.statistics.pocIndex, 0);

  assert.strictEqual(
    result.volumeProfile.poc.price,
    bins[0].midpoint
  );
});

// Test 33: Uniform volume produces no HVN or LVN nodes
runTest(33, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    0
  );

  assert.strictEqual(
    result.volumeProfile.lowVolumeNodes.length,
    0
  );
});

// Test 34: Zero-range candle volume is allocated correctly
runTest(34, () => {
  const candles = [];

  for (let i = 0; i < 19; i++) {
    candles.push({
      open: 105,
      high: 110,
      low: 100,
      close: 105,
      volume: 10
    });
  }

  candles.push({
    open: 105,
    high: 105,
    low: 105,
    close: 105,
    volume: 500
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const bins = result.volumeProfile.bins;

  const expectedTotalVolume = 690;

  assert.ok(
    Math.abs(
      result.statistics.totalVolume - expectedTotalVolume
    ) < 0.000001
  );

  assert.ok(bins[12].volume >= 500);
});

// Test 35: Zero-range candles at profile boundaries
runTest(35, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 105,
      high: 110,
      low: 100,
      close: 105,
      volume: 10
    });
  }

  candles.push({
    open: 100,
    high: 100,
    low: 100,
    close: 100,
    volume: 300
  });

  candles.push({
    open: 110,
    high: 110,
    low: 110,
    close: 110,
    volume: 400
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const bins = result.volumeProfile.bins;

  assert.ok(bins[0].volume >= 300);
  assert.ok(bins[23].volume >= 400);

  assert.ok(
    Math.abs(result.statistics.totalVolume - 880) < 0.000001
  );
});

// Test 36: Market location is detected above Value Area
runTest(36, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    candles.push({
      open: 109,
      high: 110,
      low: 90,
      close: 109.9,
      volume: 100
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.marketLocation,
    "ABOVE_VALUE_AREA"
  );

  assert.ok(
    result.volumeProfile.latestClose >
    result.volumeProfile.valueArea.vah
  );
});

// Test 37: Market location is detected below Value Area
runTest(37, () => {
  const candles = [];

  for (let i = 0; i < 19; i++) {
    candles.push({
      open: 105,
      high: 110,
      low: 100,
      close: 105,
      volume: 100
    });
  }

  candles.push({
    open: 105,
    high: 110,
    low: 90,
    close: 90.1,
    volume: 10
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.marketLocation,
    "BELOW_VALUE_AREA"
  );

  assert.ok(
    result.volumeProfile.latestClose <
    result.volumeProfile.valueArea.val
  );
});

// Test 38: Market location is detected inside Value Area
runTest(38, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    candles.push({
      open: 105,
      high: 110,
      low: 90,
      close: 100,
      volume: 100
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.marketLocation,
    "INSIDE_VALUE_AREA"
  );

  assert.ok(
    result.volumeProfile.latestClose >=
    result.volumeProfile.valueArea.val
  );

  assert.ok(
    result.volumeProfile.latestClose <=
    result.volumeProfile.valueArea.vah
  );
});

// Test 39: Prices exactly at Value Area boundaries are inside
runTest(39, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    candles.push({
      open: 105,
      high: 110,
      low: 90,
      close: 100,
      volume: 100
    });
  }

  const initialResult = analyzeVolumeProfile(candles);

  assert.strictEqual(initialResult.success, true);

  const vah = initialResult.volumeProfile.valueArea.vah;
  const val = initialResult.volumeProfile.valueArea.val;

  candles[19].close = vah;

  const upperResult = analyzeVolumeProfile(candles);

  assert.strictEqual(
    upperResult.volumeProfile.marketLocation,
    "INSIDE_VALUE_AREA"
  );

  candles[19].close = val;

  const lowerResult = analyzeVolumeProfile(candles);

  assert.strictEqual(
    lowerResult.volumeProfile.marketLocation,
    "INSIDE_VALUE_AREA"
  );
});

// Test 40: Null candle data is rejected safely
runTest(40, () => {
  const candles = createCandles();

  candles[0] = null;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
  assert.ok(result.error);
});

// Test 41: String candle entries are rejected safely
runTest(41, () => {
  const candles = createCandles();

  candles[0] = "invalid candle";

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
  assert.ok(result.error);
});

// Test 42: Array candle entries are rejected safely
runTest(42, () => {
  const candles = createCandles();

  candles[0] = [100, 110, 90, 105, 100];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
  assert.ok(result.error);
});

// Test 43: Valid numeric strings are accepted
runTest(43, () => {
  const candles = createCandles();

  const stringCandles = candles.map(candle => ({
    open: String(candle.open),
    high: String(candle.high),
    low: String(candle.low),
    close: String(candle.close),
    volume: String(candle.volume)
  }));

  const result = analyzeVolumeProfile(stringCandles);

  assert.strictEqual(result.success, true);
});

// Test 44: Invalid numeric strings are rejected
runTest(44, () => {
  const candles = createCandles();

  candles[0].close = "not-a-number";

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
  assert.ok(result.error);
});

// Test 45: Infinite price values are rejected
runTest(45, () => {
  const candles = createCandles();

  candles[0].high = Infinity;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
  assert.ok(result.error);
});

// Test 46: Infinite volume is rejected
runTest(46, () => {
  const candles = createCandles();

  candles[0].volume = Infinity;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
  assert.ok(result.error);
});

// Test 47: NaN volume is rejected
runTest(47, () => {
  const candles = createCandles();

  candles[0].volume = NaN;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
  assert.ok(result.error);
});

// Test 48: NaN price values are rejected
runTest(48, () => {
  const candles = createCandles();

  candles[0].close = NaN;

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, false);
  assert.ok(result.error);
});

// Test 49: Equal-volume neighbouring peaks are not separate HVNs
runTest(49, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 111.5,
    high: 111.5,
    low: 111.5,
    close: 111.5,
    volume: 1000
  });

  candles.push({
    open: 112.5,
    high: 112.5,
    low: 112.5,
    close: 112.5,
    volume: 1000
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    0
  );
});

// Test 50: An isolated high-volume bin is detected as an HVN
runTest(50, () => {
  const candles = [];

  for (let i = 0; i < 19; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 112,
    high: 112,
    low: 112,
    close: 112,
    volume: 1000
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    1
  );
});

// Test 51: An isolated low-volume bin is detected as an LVN
runTest(51, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 111.5,
    high: 111.5,
    low: 111.5,
    close: 111.5,
    volume: 1000
  });

  candles.push({
    open: 113.5,
    high: 113.5,
    low: 113.5,
    close: 113.5,
    volume: 1000
  });

  const result = analyzeVolumeProfile(candles);

    assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.volumeProfile.lowVolumeNodes.length,
    1
  );
});

// Test 52: Equal-volume neighbouring low-volume bins are not separate LVNs
runTest(52, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 110.5,
    high: 110.5,
    low: 110.5,
    close: 110.5,
    volume: 1000
  });

  candles.push({
    open: 114.5,
    high: 114.5,
    low: 114.5,
    close: 114.5,
    volume: 1000
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.lowVolumeNodes.length,
    0
  );
});

// Test 53: An LVN at the lower profile boundary is detected
runTest(53, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 101.5,
    high: 101.5,
    low: 101.5,
    close: 101.5,
    volume: 1000
  });
  candles.push({
    open: 101.5,
    high: 101.5,
    low: 101.5,
    close: 101.5,
    volume: 1000
  });
  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.lowVolumeNodes.length,
    1
  );

  assert.strictEqual(
    result.volumeProfile.lowVolumeNodes[0].price,
    100.5
  );
});

// Test 54: An LVN at the upper profile boundary is detected
runTest(54, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 122.5,
    high: 122.5,
    low: 122.5,
    close: 122.5,
    volume: 1000
  });

  candles.push({
    open: 122.5,
    high: 122.5,
    low: 122.5,
    close: 122.5,
    volume: 1000
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.lowVolumeNodes.length,
    1
  );

  assert.strictEqual(
    result.volumeProfile.lowVolumeNodes[0].price,
    123.5
  );
});

// Test 55: An HVN at the lower profile boundary is detected
runTest(55, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 100.5,
    high: 100.5,
    low: 100.5,
    close: 100.5,
    volume: 1000
  });

  candles.push({
    open: 100.5,
    high: 100.5,
    low: 100.5,
    close: 100.5,
    volume: 1000
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    1
  );

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes[0].price,
    100.5
  );
});

// Test 56: An HVN at the upper profile boundary is detected
runTest(56, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 123.5,
    high: 123.5,
    low: 123.5,
    close: 123.5,
    volume: 1000
  });

  candles.push({
    open: 123.5,
    high: 123.5,
    low: 123.5,
    close: 123.5,
    volume: 1000
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    1
  );

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes[0].price,
    123.5
  );
});

// Test 57: Equal-volume neighbouring HVN bins are not separate nodes
runTest(57, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 110.5,
    high: 110.5,
    low: 110.5,
    close: 110.5,
    volume: 1000
  });

  candles.push({
    open: 111.5,
    high: 111.5,
    low: 111.5,
    close: 111.5,
    volume: 1000
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    0
  );
});

// Test 58: An isolated high-volume bin is detected as an HVN
runTest(58, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 110.5,
    high: 110.5,
    low: 110.5,
    close: 110.5,
    volume: 1000
  });

  candles.push({
    open: 110.5,
    high: 110.5,
    low: 110.5,
    close: 110.5,
    volume: 1000
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    1
  );

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes[0].price,
    110.5
  );
});

// Test 59: Two isolated HVNs are detected independently
runTest(59, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 110.5,
    high: 110.5,
    low: 110.5,
    close: 110.5,
    volume: 1000
  });

  candles.push({
    open: 114.5,
    high: 114.5,
    low: 114.5,
    close: 114.5,
    volume: 1000
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    2
  );

  assert.deepStrictEqual(
    result.volumeProfile.highVolumeNodes.map(node => node.price),
    [110.5, 114.5]
  );
});

// Test 60: The taller of two neighbouring HVN bins is detected
runTest(60, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 110.5,
    high: 110.5,
    low: 110.5,
    close: 110.5,
    volume: 1000
  });

  candles.push({
    open: 111.5,
    high: 111.5,
    low: 111.5,
    close: 111.5,
    volume: 2000
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    1
  );

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes[0].price,
    111.5
  );
});

// Test 61: A high-volume bin below the HVN threshold is not detected
runTest(61, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 110.5,
    high: 110.5,
    low: 110.5,
    close: 110.5,
    volume: 10
  });

  candles.push({
    open: 110.5,
    high: 110.5,
    low: 110.5,
    close: 110.5,
    volume: 10
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    0
  );
});

// Test 62: A local low-volume bin above the LVN threshold is not detected
runTest(62, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  candles.push({
    open: 110.5,
    high: 110.5,
    low: 110.5,
    close: 110.5,
    volume: 25
  });

  candles.push({
    open: 112.5,
    high: 112.5,
    low: 112.5,
    close: 112.5,
    volume: 25
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.lowVolumeNodes.length,
    0
  );
});

// Test 63: Three equal neighbouring HVN bins are not separate nodes
runTest(63, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  for (const price of [110.5, 111.5, 112.5]) {
    candles.push({
      open: price,
      high: price,
      low: price,
      close: price,
      volume: 1000
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    0
  );
});

// Test 64: An HVN exactly at the detection threshold is accepted
runTest(64, () => {
  const candles = [];

  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

    candles.push({
    open: 110.5,
    high: 110.5,
    low: 110.5,
    close: 110.5,
    volume: 20
  });

  candles.push({
    open: 110.5,
    high: 110.5,
    low: 110.5,
    close: 110.5,
    volume: 20
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes.length,
    1
  );

  assert.strictEqual(
    result.volumeProfile.highVolumeNodes[0].price,
    110.5
  );
});

// Test 65: Market is correctly identified above the Value Area
runTest(65, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 123.5,
      volume: 100
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.marketLocation,
    "ABOVE_VALUE_AREA"
  );

  assert.ok(
    result.volumeProfile.latestClose >
    result.volumeProfile.valueArea.vah
  );
});

// Test 66: Market is correctly identified below the Value Area
runTest(66, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 100.5,
      volume: 100
    });
  }

  candles.push({
    open: 120.5,
    high: 120.5,
    low: 120.5,
    close: 120.5,
    volume: 1000
  });

  candles.push({
    open: 120.5,
    high: 120.5,
    low: 120.5,
    close: 120.5,
    volume: 1000
  });

  candles.push({
    open: 100.5,
    high: 124,
    low: 100,
    close: 100.5,
    volume: 100
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.marketLocation,
    "BELOW_VALUE_AREA"
  );

  assert.ok(
    result.volumeProfile.latestClose <
    result.volumeProfile.valueArea.val
  );
});

// Test 67: Market is correctly identified inside the Value Area
runTest(67, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 115,
      volume: 100
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.marketLocation,
    "INSIDE_VALUE_AREA"
  );

  assert.ok(
    result.volumeProfile.latestClose >=
    result.volumeProfile.valueArea.val
  );

  assert.ok(
    result.volumeProfile.latestClose <=
    result.volumeProfile.valueArea.vah
  );
});

// Test 68: A market price exactly at VAH remains inside the Value Area
runTest(68, () => {
  const candles = [];

  for (let i = 0; i < 20; i++) {
    candles.push({
      open: 112,
      high: 124,
      low: 100,
      close: 117,
      volume: 100
    });
  }

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.volumeProfile.latestClose,
    result.volumeProfile.valueArea.vah
  );

  assert.strictEqual(
    result.volumeProfile.marketLocation,
    "INSIDE_VALUE_AREA"
  );
});

// Test 69: Equal-volume Value Area tie-breaking
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 0.000024
    },

    {
      open: 12.5,
      high: 12.5,
      low: 12.5,
      close: 12.5,
      volume: 100
    },

    {
      open: 11.5,
      high: 11.5,
      low: 11.5,
      close: 11.5,
      volume: 30
    },

    {
      open: 13.5,
      high: 13.5,
      low: 13.5,
      close: 13.5,
      volume: 30
    },

    ...Array.from({ length: 16 }, () => ({
      open: 0.5,
      high: 0.5,
      low: 0.5,
      close: 0.5,
      volume: 0.000001
    }))
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.pocIndex,
    12
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.val,
    result.volumeProfile.bins[11].low
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.vah,
    result.volumeProfile.bins[12].high
  );
}

// Test 70: Value Area expands toward the higher-volume neighbour first
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 0.000024
    },

    {
      open: 12.5,
      high: 12.5,
      low: 12.5,
      close: 12.5,
      volume: 100
    },

    {
      open: 11.5,
      high: 11.5,
      low: 11.5,
      close: 11.5,
      volume: 20
    },

    {
      open: 13.5,
      high: 13.5,
      low: 13.5,
      close: 13.5,
      volume: 40
    },

    ...Array.from({ length: 16 }, () => ({
      open: 0.5,
      high: 0.5,
      low: 0.5,
      close: 0.5,
      volume: 0.000001
    }))
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(result.statistics.pocIndex, 12);

  assert.strictEqual(
    result.volumeProfile.valueArea.vah,
    result.volumeProfile.bins[13].high
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.val,
    result.volumeProfile.bins[12].low
  );
}

// Test 71: Value Area expands correctly from the lower profile boundary
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 0.000024
    },

    {
      open: 0.5,
      high: 0.5,
      low: 0.5,
      close: 0.5,
      volume: 40
    },

    {
      open: 1.5,
      high: 1.5,
      low: 1.5,
      close: 1.5,
      volume: 40
    },

    ...Array.from({ length: 17 }, () => ({
      open: 2.5,
      high: 2.5,
      low: 2.5,
      close: 2.5,
      volume: 0.000001
    }))
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.pocIndex,
    0
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.val,
    result.volumeProfile.bins[0].low
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.vah,
    result.volumeProfile.bins[1].high
  );

  assert.ok(
    result.volumeProfile.valueArea.volumePercentage >= 70
  );
}

// Test 72: Value Area expands correctly from the upper profile boundary
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 0.000024
    },

    {
      open: 23.5,
      high: 23.5,
      low: 23.5,
      close: 23.5,
      volume: 50
    },

    {
      open: 22.5,
      high: 22.5,
      low: 22.5,
      close: 22.5,
      volume: 40
    },

    ...Array.from({ length: 17 }, () => ({
      open: 21.5,
      high: 21.5,
      low: 21.5,
      close: 21.5,
      volume: 0.000001
    }))
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.pocIndex,
    23
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.vah,
    result.volumeProfile.bins[23].high
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.val,
    result.volumeProfile.bins[22].low
  );

  assert.ok(
    result.volumeProfile.valueArea.volumePercentage >= 70
  );
}

// Test 73: Value Area stops when it reaches exactly 70%
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 24
    },

    {
      open: 12.5,
      high: 12.5,
      low: 12.5,
      close: 12.5,
      volume: 69
    },

    ...Array.from({ length: 17 }, () => ({
      open: 0.5,
      high: 0.5,
      low: 0.5,
      close: 0.5,
      volume: 0.25
    })),

    {
      open: 0.5,
      high: 0.5,
      low: 0.5,
      close: 0.5,
      volume: 2.75
    }
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.candlesAnalyzed,
    20
  );

  assert.strictEqual(
    result.statistics.pocIndex,
    12
  );

  assert.strictEqual(
    result.statistics.totalVolume,
    100
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.volumePercentage,
    70
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.val,
    result.volumeProfile.bins[12].low
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.vah,
    result.volumeProfile.bins[12].high
  );
}

// Test 74: Value Area exceeds 70% only when necessary
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 24
    },

    {
      open: 12.5,
      high: 12.5,
      low: 12.5,
      close: 12.5,
      volume: 50
    },

    {
      open: 11.5,
      high: 11.5,
      low: 11.5,
      close: 11.5,
      volume: 25
    },

    ...Array.from({ length: 17 }, () => ({
      open: 0.5,
      high: 0.5,
      low: 0.5,
      close: 0.5,
      volume: 0.01
    }))
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.candlesAnalyzed,
    20
  );

  assert.strictEqual(
    result.statistics.pocIndex,
    12
  );

  assert.ok(
    result.volumeProfile.valueArea.volumePercentage > 70
  );

  assert.ok(
    result.volumeProfile.valueArea.volumePercentage < 80
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.val,
    result.volumeProfile.bins[11].low
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.vah,
    result.volumeProfile.bins[12].high
  );
}

// Test 75: LVN exactly at the threshold is accepted
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 24
    },

    ...Array.from({ length: 10 }, () => ({
      open: 11.5,
      high: 11.5,
      low: 11.5,
      close: 11.5,
      volume: 1.2
    })),

    ...Array.from({ length: 9 }, () => ({
      open: 13.5,
      high: 13.5,
      low: 13.5,
      close: 13.5,
      volume: 4 / 3
    }))
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.candlesAnalyzed,
    20
  );

  assert.ok(
    Math.abs(
      result.statistics.averageVolumePerBin - 2
    ) < 1e-9
  );

  const targetBin = result.volumeProfile.bins[12];

  assert.ok(
    Math.abs(targetBin.volume - 1) < 1e-9
  );

  assert.ok(
    Math.abs(
      targetBin.volume -
      result.statistics.averageVolumePerBin * 0.5
    ) < 1e-9
  );

  assert.ok(
    result.volumeProfile.lowVolumeNodes.some(
      node => Math.abs(node.price - targetBin.midpoint) < 1e-9
    )
  );
}

// Test 76: LVN slightly above the threshold is rejected
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 24
    },

    ...Array.from({ length: 9 }, () => ({
      open: 11.5,
      high: 11.5,
      low: 11.5,
      close: 11.5,
      volume: 1.2
    })),

    ...Array.from({ length: 9 }, () => ({
      open: 13.5,
      high: 13.5,
      low: 13.5,
      close: 13.5,
      volume: 1.2
    })),

    {
      open: 12.5,
      high: 12.5,
      low: 12.5,
      close: 12.5,
      volume: 0.0002
    }
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.candlesAnalyzed,
    20
  );

  const targetBin = result.volumeProfile.bins[12];

  const threshold =
    result.statistics.averageVolumePerBin * 0.5;

  assert.ok(targetBin.volume > threshold);

  assert.ok(
    !result.volumeProfile.lowVolumeNodes.some(
      node => Math.abs(node.price - targetBin.midpoint) < 1e-9
    )
  );
}

// Test 77: LVN slightly below the threshold is accepted
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 24
    },

    ...Array.from({ length: 9 }, () => ({
      open: 11.5,
      high: 11.5,
      low: 11.5,
      close: 11.5,
      volume: 2
    })),

    ...Array.from({ length: 9 }, () => ({
      open: 13.5,
      high: 13.5,
      low: 13.5,
      close: 13.5,
      volume: 2
    })),

    {
      open: 12.5,
      high: 12.5,
      low: 12.5,
      close: 12.5,
      volume: 0.24
    }
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.candlesAnalyzed,
    20
  );

  const targetBin = result.volumeProfile.bins[12];

  const threshold =
    result.statistics.averageVolumePerBin * 0.5;

  assert.ok(targetBin.volume < threshold);

  assert.ok(
    result.volumeProfile.lowVolumeNodes.some(
      node =>
        Math.abs(node.price - targetBin.midpoint) < 1e-9
    )
  );
}

// Test 78: Multiple independent LVNs are detected
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 24
    },

    ...Array.from({ length: 19 }, (_, index) => {
      const targetBins = [5, 7, 16, 18];
      const binIndex = targetBins[index % 4];
      const price = binIndex + 0.5;

      return {
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 10
      };
    })
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.candlesAnalyzed,
    20
  );

  const bins = result.volumeProfile.bins;

  const firstTarget = bins[6];
  const secondTarget = bins[17];

  assert.strictEqual(firstTarget.volume, 1);
  assert.strictEqual(secondTarget.volume, 1);

  assert.ok(
    result.volumeProfile.lowVolumeNodes.some(
      node => node.price === firstTarget.midpoint
    )
  );

  assert.ok(
    result.volumeProfile.lowVolumeNodes.some(
      node => node.price === secondTarget.midpoint
    )
  );

  assert.strictEqual(
    result.volumeProfile.lowVolumeNodes.length,
    2
  );
}

// Test 79: Only the lower of two adjacent unequal low-volume bins is detected as an LVN
{
  const candles = [
    ...Array.from({ length: 16 }, () => ({
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 1
    })),

    {
      open: 10.5,
      high: 10.5,
      low: 10.5,
      close: 10.5,
      volume: 1000
    },

    {
      open: 13.5,
      high: 13.5,
      low: 13.5,
      close: 13.5,
      volume: 1000
    },

    {
      open: 11.5,
      high: 11.5,
      low: 11.5,
      close: 11.5,
      volume: 0.1
    },

    {
      open: 12.5,
      high: 12.5,
      low: 12.5,
      close: 12.5,
      volume: 0.2
    }
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.candlesAnalyzed,
    20
  );

  const bins = result.volumeProfile.bins;

  assert.ok(bins[11].volume < bins[12].volume);

  assert.strictEqual(
    result.volumeProfile.lowVolumeNodes.length,
    1
  );

  assert.strictEqual(
    result.volumeProfile.lowVolumeNodes[0].price,
    bins[11].midpoint
  );
}

// Test 80: Malformed top-level inputs are rejected safely
{
  const invalidInputs = [
    null,
    "not an array",
    {},
    123,
    []
  ];

  for (const input of invalidInputs) {
    assert.doesNotThrow(() => {
      const result = analyzeVolumeProfile(input);

      assert.strictEqual(result.success, false);
    });
  }
}

// Test 81: Narrow candles allocate volume proportionally across partial bin overlaps
{
  const candles = Array.from(
    { length: 19 },
    () => ({
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 100
    })
  );

  candles.push({
    open: 10.25,
    high: 10.75,
    low: 10.25,
    close: 10.75,
    volume: 40
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const bins = result.volumeProfile.bins;

  assert.strictEqual(bins.length, 24);

  const expectedVolume =
    (19 * 100 / 24) + 40;

  assert.ok(
    Math.abs(bins[10].volume - expectedVolume) < 1e-9
  );

  assert.ok(
    Math.abs(bins[9].volume - (19 * 100 / 24)) < 1e-9
  );

  assert.ok(
    Math.abs(
      result.statistics.totalVolume - 1940
    ) < 1e-9
  );
}

// Test 82: Narrow candle crossing a bin boundary splits volume proportionally
{
  const candles = Array.from(
    { length: 19 },
    () => ({
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 100
    })
  );

  candles.push({
    open: 10.75,
    high: 11.25,
    low: 10.75,
    close: 11.25,
    volume: 40
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const bins = result.volumeProfile.bins;

  const backgroundVolume = 19 * 100 / 24;

  assert.ok(
    Math.abs(
      bins[10].volume - (backgroundVolume + 20)
    ) < 1e-9
  );

  assert.ok(
    Math.abs(
      bins[11].volume - (backgroundVolume + 20)
    ) < 1e-9
  );

  assert.ok(
    Math.abs(
      result.statistics.totalVolume - 1940
    ) < 1e-9
  );
}

// Test 83: Unequal bin overlaps receive proportional volume
{
  const candles = Array.from(
    { length: 19 },
    () => ({
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 100
    })
  );

  candles.push({
    open: 10.9,
    high: 11.3,
    low: 10.9,
    close: 11.3,
    volume: 40
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  const bins = result.volumeProfile.bins;
  const backgroundVolume = 19 * 100 / 24;

  assert.ok(
    Math.abs(
      bins[10].volume - (backgroundVolume + 10)
    ) < 1e-9
  );

  assert.ok(
    Math.abs(
      bins[11].volume - (backgroundVolume + 30)
    ) < 1e-9
  );

  assert.ok(
    Math.abs(result.statistics.totalVolume - 1940) < 1e-9
  );
}

// Test 84: Boolean values are rejected as candle data
{
  const fields = [
    "open",
    "high",
    "low",
    "close",
    "volume"
  ];

  for (const field of fields) {
    const candles = Array.from(
      { length: 20 },
      () => ({
        open: 1,
        high: 2,
        low: 0,
        close: 1,
        volume: 2
      })
    );

    candles[0][field] = true;

    const result = analyzeVolumeProfile(candles);

    assert.strictEqual(
      result.success,
      false,
      `Boolean ${field} should be rejected`
    );
  }
}

// Test 85: Symbol values are rejected safely
{
  const candles = Array.from(
    { length: 20 },
    () => ({
      open: 100,
      high: 110,
      low: 90,
      close: 105,
      volume: 100
    })
  );

  candles[0].open = Symbol("invalid");

  let result;

  assert.doesNotThrow(() => {
    result = analyzeVolumeProfile(candles);
  });

  assert.strictEqual(result.success, false);
}

// Test 86: Null OHLCV values are rejected
{
  const fields = [
    "open",
    "high",
    "low",
    "close",
    "volume"
  ];

  for (const field of fields) {
    const candles = Array.from(
      { length: 20 },
      () => ({
        open: 100,
        high: 110,
        low: 90,
        close: 105,
        volume: 100
      })
    );

    candles[0][field] = null;

    const result = analyzeVolumeProfile(candles);

    assert.strictEqual(
      result.success,
      false,
      `Null ${field} should be rejected`
    );
  }
}

// Test 87: Arrays and objects are rejected as candle values
{
  const invalidValues = [
    [],
    [100],
    {},
    { value: 100 }
  ];

  const fields = [
    "open",
    "high",
    "low",
    "close",
    "volume"
  ];

  for (const field of fields) {
    for (const invalidValue of invalidValues) {
      const candles = Array.from(
        { length: 20 },
        () => ({
          open: 100,
          high: 110,
          low: 90,
          close: 105,
          volume: 100
        })
      );

      candles[0][field] = invalidValue;

      const result = analyzeVolumeProfile(candles);

      assert.strictEqual(
        result.success,
        false,
        `Invalid array/object ${field} should be rejected`
      );
    }
  }
}

// Test 88: Empty and whitespace-only price values are rejected
{
  const invalidValues = ["", " ", "   ", "\t"];

  for (const invalidValue of invalidValues) {
    const candles = Array.from(
      { length: 20 },
      () => ({
        open: 1,
        high: 2,
        low: -1,
        close: 1,
        volume: 100
      })
    );

    candles[0].low = invalidValue;

    const result = analyzeVolumeProfile(candles);

    assert.strictEqual(
      result.success,
      false,
      `Empty or whitespace low should be rejected`
    );
  }
}

// Test 89: Aggregate volume overflow is rejected
{
  const candles = Array.from(
    { length: 20 },
    () => ({
      open: 1,
      high: 2,
      low: 0,
      close: 1,
      volume: Number.MAX_VALUE
    })
  );

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    false,
    "Aggregate volume overflow should be rejected"
  );
}

// Test 90: Extreme price range overflow is rejected
{
  const candles = Array.from(
    { length: 20 },
    () => ({
      open: 0,
      high: Number.MAX_VALUE,
      low: -Number.MAX_VALUE,
      close: 0,
      volume: 100
    })
  );

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    false,
    "Extreme price range overflow should be rejected"
  );
}

// Test 91: Large volume allocation remains finite and conserved
{
  const candles = Array.from(
    { length: 20 },
    () => ({
      open: 0,
      high: 1e308,
      low: 0,
      close: 0,
      volume: 1e306
    })
  );

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    true,
    "Valid large-volume candles should be accepted"
  );

  const bins = result.volumeProfile.bins;

  assert.ok(
    bins.every(bin => Number.isFinite(bin.volume)),
    "Every allocated bin volume must remain finite"
  );

  const allocatedVolume = bins.reduce(
    (sum, bin) => sum + bin.volume,
    0
  );

  const expectedVolume = candles.reduce(
    (sum, candle) => sum + candle.volume,
    0
  );

  assert.ok(
    Math.abs(
      (allocatedVolume - expectedVolume) / expectedVolume
    ) < 1e-10,
    "Allocated volume must be conserved"
  );
}

// Test 92: Volume conservation after many fractional allocations
{
  const candles = [];

  for (let i = 0; i < 1000; i++) {
    const low = (i * 7 % 120) / 10;
    const range = 0.25 + (i * 13 % 100) / 20;
    const high = low + range;
    const midpoint = (low + high) / 2;

    candles.push({
      open: midpoint,
      high,
      low,
      close: midpoint,
      volume: 0.1 + ((i * 17) % 997) / 37
    });
  }

  // Ensure the complete profile covers prices 0 to 24.
  candles.push({
    open: 23.75,
    high: 24,
    low: 23.5,
    close: 23.75,
    volume: 0.01
  });

  const result = analyzeVolumeProfile(candles);

  if (!result.success) {
    throw new Error(
      "Test 92 failed: " + result.error
    );
  }

  const inputVolume = candles.reduce(
    (sum, candle) => sum + candle.volume,
    0
  );

  const profileVolume = result.volumeProfile.bins.reduce(
    (sum, bin) => sum + bin.volume,
    0
  );

  const relativeError =
    Math.abs(inputVolume - profileVolume) / inputVolume;

  if (relativeError >= 1e-10) {
    throw new Error(
      "Test 92 failed: Volume conservation drift detected"
    );
  }

  if (
    result.volumeProfile.bins.some(
      bin =>
        !Number.isFinite(bin.volume) ||
        bin.volume < 0
    )
  ) {
    throw new Error(
      "Test 92 failed: Invalid bin volume detected"
    );
  }
  console.log("Test 92 passed");
}
  // Test 93: Full-range candle distributes volume across all 24 bins
{
  const candles = [];

  // One candle spans the entire profile.
  candles.push({
    open: 12,
    high: 24,
    low: 0,
    close: 12,
    volume: 2400
  });

  // Add 19 zero-range candles at price 12.
  for (let i = 0; i < 19; i++) {
    candles.push({
      open: 12,
      high: 12,
      low: 12,
      close: 12,
      volume: 1
    });
  }

  const result = analyzeVolumeProfile(candles);

  if (!result.success) {
    throw new Error(
      "Test 93 failed: " + result.error
    );
  }

  const bins = result.volumeProfile.bins;

  if (bins.length !== 24) {
    throw new Error(
      "Test 93 failed: Expected exactly 24 bins"
    );
  }

  for (let i = 0; i < bins.length; i++) {
    const expectedVolume = i === 12 ? 119 : 100;

    if (Math.abs(bins[i].volume - expectedVolume) > 1e-9) {
      throw new Error(
        `Test 93 failed: Bin ${i} expected ${expectedVolume}, received ${bins[i].volume}`
      );
    }
  }

  console.log("Test 93 passed");
}
// Test 94: Exact internal boundaries do not cause volume leakage
{
  const candles = [];

  // Establish the complete profile range: 0 to 24.
  candles.push({
    open: 0,
    high: 0,
    low: 0,
    close: 0,
    volume: 1
  });

  candles.push({
    open: 24,
    high: 24,
    low: 24,
    close: 24,
    volume: 1
  });

  // Candle spans exactly from boundary 5 to boundary 17.
  candles.push({
    open: 11,
    high: 17,
    low: 5,
    close: 11,
    volume: 120
  });

  // Add volume at the starting boundary.
  for (let i = 0; i < 18; i++) {
    candles.push({
      open: 5,
      high: 5,
      low: 5,
      close: 5,
      volume: 1
    });
  }

  const result = analyzeVolumeProfile(candles);

  if (!result.success) {
    throw new Error(
      "Test 94 failed: " + result.error
    );
  }

  const bins = result.volumeProfile.bins;

  for (let i = 0; i < bins.length; i++) {
    let expectedVolume = 0;

    if (i === 0 || i === 23) {
      expectedVolume = 1;
    } else if (i === 5) {
      expectedVolume = 28;
    } else if (i >= 6 && i <= 16) {
      expectedVolume = 10;
    }

    if (
      Math.abs(bins[i].volume - expectedVolume) > 1e-9
    ) {
      throw new Error(
        `Test 94 failed: Bin ${i} expected ${expectedVolume}, received ${bins[i].volume}`
      );
    }
  }

  console.log("Test 94 passed");
}
// Test 95: Zero-range candles at fractional internal boundaries
{
  const candles = [];

  const lowestPrice = 0.1;
  const highestPrice = 10.3;
  const binSize = (highestPrice - lowestPrice) / 24;

  const boundaryPrice = lowestPrice + 7 * binSize;

  // One candle spans the complete profile.
  candles.push({
    open: 5.2,
    high: highestPrice,
    low: lowestPrice,
    close: 5.2,
    volume: 2400
  });

  // Establish the profile boundaries.
  candles.push({
    open: lowestPrice,
    high: lowestPrice,
    low: lowestPrice,
    close: lowestPrice,
    volume: 1
  });

  candles.push({
    open: highestPrice,
    high: highestPrice,
    low: highestPrice,
    close: highestPrice,
    volume: 1
  });

  // Add 17 zero-range candles at fractional boundary 7.
  for (let i = 0; i < 17; i++) {
    candles.push({
      open: boundaryPrice,
      high: boundaryPrice,
      low: boundaryPrice,
      close: boundaryPrice,
      volume: 1
    });
  }

  const result = analyzeVolumeProfile(candles);

  if (!result.success) {
    throw new Error(
      "Test 95 failed: " + result.error
    );
  }

  const bins = result.volumeProfile.bins;

  if (bins.length !== 24) {
    throw new Error(
      "Test 95 failed: Expected 24 bins"
    );
  }

  for (let i = 0; i < bins.length; i++) {
    let expectedVolume = 100;

    if (i === 0 || i === 23) {
      expectedVolume = 101;
    }

    if (i === 7) {
      expectedVolume = 117;
    }

    if (
      Math.abs(bins[i].volume - expectedVolume) > 1e-9
    ) {
      throw new Error(
        `Test 95 failed: Bin ${i} expected ${expectedVolume}, received ${bins[i].volume}`
      );
    }
  }

  console.log("Test 95 passed");
}
// Test 96: Value Area expands through consecutive zero-volume bins
{
  const candles = [];

  // Five candles at the lowest profile price.
  for (let i = 0; i < 5; i++) {
    candles.push({
      open: 0,
      high: 0,
      low: 0,
      close: 0,
      volume: 1
    });
  }

  // Ten candles concentrated in the POC bin.
  for (let i = 0; i < 10; i++) {
    candles.push({
      open: 12,
      high: 12,
      low: 12,
      close: 12,
      volume: 1
    });
  }

  // Five candles at the highest profile price.
  for (let i = 0; i < 5; i++) {
    candles.push({
      open: 24,
      high: 24,
      low: 24,
      close: 24,
      volume: 1
    });
  }

  const result = analyzeVolumeProfile(candles);

  if (!result.success) {
    throw new Error(
      "Test 96 failed: " + result.error
    );
  }

  const profile = result.volumeProfile;

  if (result.statistics.pocIndex !== 12) {
    throw new Error(
      "Test 96 failed: Incorrect POC index"
    );
  }

  if (
    Math.abs(profile.valueArea.val - 0) > 1e-9 ||
    Math.abs(profile.valueArea.vah - 13) > 1e-9
  ) {
    throw new Error(
      "Test 96 failed: Incorrect Value Area boundaries"
    );
  }

  if (
    Math.abs(profile.valueArea.volumePercentage - 75) > 1e-9
  ) {
    throw new Error(
      "Test 96 failed: Expected 75% Value Area volume"
    );
  }

  console.log("Test 96 passed");
}
// Test 97: Floating-point precision must not cause unnecessary Value Area expansion
{
  const residualVolume = 2.270000000000006;
  const smallVolume = residualVolume / 18;

  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 0.24
    },
    {
      open: 12.5,
      high: 12.5,
      low: 12.5,
      close: 12.5,
      volume: 5.79
    },
    ...Array.from({ length: 18 }, () => ({
      open: 0.5,
      high: 0.5,
      low: 0.5,
      close: 0.5,
      volume: smallVolume
    }))
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.candlesAnalyzed, 20);
  assert.strictEqual(result.statistics.pocIndex, 12);

  assert.ok(
  Math.abs(result.statistics.totalVolume - 8.3) < 1e-10,
  "Total profile volume should be approximately 8.3"
);

  assert.strictEqual(
    result.volumeProfile.valueArea.val,
    result.volumeProfile.bins[11].low
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.vah,
    result.volumeProfile.bins[12].high
  );

  assert.ok(
    Math.abs(
      result.volumeProfile.valueArea.volumePercentage - 70
    ) < 1e-10
  );
}

console.log("Test 97 passed");
// Test 98: Genuine small volume shortfall must not be ignored
{
  const backgroundVolume = 2.4e-9;
  const pocVolume = 69.9999999998;

  const residualVolume =
    100 - backgroundVolume - pocVolume;

  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: backgroundVolume
    },
    {
      open: 12.5,
      high: 12.5,
      low: 12.5,
      close: 12.5,
      volume: pocVolume
    },
    ...Array.from({ length: 18 }, () => ({
      open: 0.5,
      high: 0.5,
      low: 0.5,
      close: 0.5,
      volume: residualVolume / 18
    }))
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.statistics.candlesAnalyzed, 20);
  assert.strictEqual(result.statistics.pocIndex, 12);

  assert.ok(
    Math.abs(result.statistics.totalVolume - 100) < 1e-9,
    "Total volume should be approximately 100"
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.val,
    result.volumeProfile.bins[11].low,
    "The lower neighbouring bin must be included"
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.vah,
    result.volumeProfile.bins[12].high,
    "The upper boundary should remain at the POC bin"
  );

  assert.ok(
    result.volumeProfile.valueArea.volumePercentage >= 70,
    "Value Area must reach at least 70%"
  );
}

console.log("Test 98 passed");
// Test 99: Value Area continues expanding when one side is exhausted
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 24
    },
    {
      open: 12.5,
      high: 12.5,
      low: 12.5,
      close: 12.5,
      volume: 9
    },
    ...Array.from({ length: 18 }, () => ({
      open: 23.5,
      high: 23.5,
      low: 23.5,
      close: 23.5,
      volume: 0.01
    }))
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.candlesAnalyzed,
    20
  );

  assert.strictEqual(
    result.statistics.pocIndex,
    12
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.val,
    result.volumeProfile.bins[0].low,
    "Value Area should reach the lower profile boundary"
  );

  assert.strictEqual(
    result.volumeProfile.valueArea.vah,
    result.volumeProfile.bins[14].high,
    "Value Area should continue expanding upwards after the lower side is exhausted"
  );

  assert.ok(
    result.volumeProfile.valueArea.volumePercentage >= 70,
    "Value Area must contain at least 70% of total volume"
  );
}

console.log("Test 99 passed");
// Test 100: POC tie-breaking between separated equal-volume peaks
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 24
    },
    {
      open: 2.5,
      high: 2.5,
      low: 2.5,
      close: 2.5,
      volume: 9
    },
    {
      open: 20.5,
      high: 20.5,
      low: 20.5,
      close: 20.5,
      volume: 9
    },
    ...Array.from({ length: 17 }, () => ({
      open: 23.5,
      high: 23.5,
      low: 23.5,
      close: 23.5,
      volume: 0.01
    }))
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.candlesAnalyzed,
    20
  );

  assert.strictEqual(
    result.statistics.pocIndex,
    2,
    "POC should select the first bin when separated peaks share the highest volume"
  );

  assert.strictEqual(
    result.volumeProfile.bins[2].volume,
    result.volumeProfile.bins[20].volume,
    "The two separated peak bins should have equal volume"
  );

  assert.ok(
    result.volumeProfile.bins[2].volume >
    result.volumeProfile.bins[3].volume,
    "The separated peaks should be higher than the bins between them"
  );
}

console.log("Test 100 passed");
// Test 101: POC selects the genuinely higher of two nearly equal peaks
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 24
    },
    {
      open: 2.5,
      high: 2.5,
      low: 2.5,
      close: 2.5,
      volume: 9
    },
    {
      open: 20.5,
      high: 20.5,
      low: 20.5,
      close: 20.5,
      volume: 9.000000001
    },
    ...Array.from({ length: 17 }, () => ({
      open: 23.5,
      high: 23.5,
      low: 23.5,
      close: 23.5,
      volume: 0.01
    }))
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(result.success, true);

  assert.strictEqual(
    result.statistics.candlesAnalyzed,
    20
  );

  assert.ok(
    result.volumeProfile.bins[20].volume >
    result.volumeProfile.bins[2].volume,
    "The later peak must have slightly more volume"
  );

  assert.strictEqual(
    result.statistics.pocIndex,
    20,
    "POC must select the genuinely higher-volume bin, not the first peak"
  );
}

console.log("Test 101 passed");
// Test 102: POC remains consistent when candle order changes
{
  const candles = [
    {
      open: 0,
      high: 24,
      low: 0,
      close: 24,
      volume: 24
    },
    {
      open: 3.5,
      high: 3.5,
      low: 3.5,
      close: 3.5,
      volume: 5
    },
    {
      open: 12.5,
      high: 12.5,
      low: 12.5,
      close: 12.5,
      volume: 9
    },
    {
      open: 20.5,
      high: 20.5,
      low: 20.5,
      close: 20.5,
      volume: 7
    },
    ...Array.from({ length: 16 }, () => ({
      open: 23.5,
      high: 23.5,
      low: 23.5,
      close: 23.5,
      volume: 0.01
    }))
  ];

  const originalResult = analyzeVolumeProfile(candles);

  const reversedResult = analyzeVolumeProfile(
    [...candles].reverse()
  );

  assert.strictEqual(originalResult.success, true);
  assert.strictEqual(reversedResult.success, true);

  assert.strictEqual(
    originalResult.statistics.candlesAnalyzed,
    20
  );

  assert.strictEqual(
    reversedResult.statistics.candlesAnalyzed,
    20
  );

  assert.strictEqual(
    originalResult.statistics.pocIndex,
    12
  );

  assert.strictEqual(
    reversedResult.statistics.pocIndex,
    12,
    "Reversing candle order must not change the POC"
  );
}

console.log("Test 102 passed");
// Test 103: Value Area remains valid with very small positive volumes
{
  const candles = Array.from(
    { length: 20 },
    () => ({
      open: 12,
      high: 24,
      low: 0,
      close: 12,
      volume: 1e-20
    })
  );

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    true,
    "Very small positive volumes should be accepted"
  );

  assert.ok(
    result.volumeProfile.valueArea.volumePercentage >= 70,
    "Value Area must still capture at least 70% of total volume"
  );

  console.log("Test 103 passed");
}
// Test 104: Unrepresentable tiny volume allocations must be rejected
{
  const candles = Array.from(
    { length: 20 },
    () => ({
      open: 12,
      high: 24,
      low: 0,
      close: 12,
      volume: Number.MIN_VALUE
    })
  );

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    false,
    "Volume that cannot be reliably distributed across profile bins must be rejected"
  );

  console.log("Test 104 passed");
}
// Test 105: Tiny volume must not disappear during bin accumulation
{
  const candles = [
    {
      open: 12,
      high: 24,
      low: 0,
      close: 12,
      volume: 1e16
    },
    ...Array.from(
      { length: 19 },
      () => ({
        open: 12,
        high: 12,
        low: 12,
        close: 12,
        volume: 0.01
      })
    )
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    false,
    "Volume that disappears during bin accumulation must be rejected"
  );

  console.log("Test 105 passed");
}
// Test 106: Tiny distributed volume must not disappear during bin accumulation
{
  const candles = [
    {
      open: 12,
      high: 24,
      low: 0,
      close: 12,
      volume: 1e16
    },
    ...Array.from(
      { length: 19 },
      () => ({
        open: 12,
        high: 13,
        low: 11,
        close: 12,
        volume: 0.01
      })
    )
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    false,
    "Distributed volume that disappears during bin accumulation must be rejected"
  );

  assert.strictEqual(
    result.error,
    "Volume allocation lost to floating-point precision",
    "The engine must identify floating-point volume loss"
  );

  console.log("Test 106 passed");
}
// Test 107: Previously accumulated minimum volume must not disappear
{
  const candles = [
    ...Array.from(
      { length: 19 },
      () => ({
        open: 12,
        high: 12,
        low: 12,
        close: 12,
        volume: Number.MIN_VALUE
      })
    ),
    {
      open: 12,
      high: 24,
      low: 0,
      close: 12,
      volume: 1e16
    }
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    false,
    "Previously accumulated minimum volume must not disappear when large volume is added"
  );

  console.log("Test 107 passed");
}
// Test 108: Tiny positive-volume LVN must be detected
{
  const candles = [
    ...Array.from(
      { length: 9 },
      () => ({
        open: 11,
        high: 11,
        low: 11,
        close: 11,
        volume: 1e-18
      })
    ),
    ...Array.from(
      { length: 9 },
      () => ({
        open: 13,
        high: 13,
        low: 13,
        close: 13,
        volume: 1e-18
      })
    ),
    {
      open: 12,
      high: 12,
      low: 12,
      close: 12,
      volume: 1e-20
    },
    {
      open: 0,
      high: 0,
      low: 0,
      close: 0,
      volume: 1e-30
    },
    {
      open: 24,
      high: 24,
      low: 24,
      close: 24,
      volume: 1e-30
    }
  ];

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    true,
    "Valid tiny positive volumes should be analyzed"
  );

  assert.ok(
    result.volumeProfile.lowVolumeNodes.some(
      node => node.price === 12.5
    ),
    "The tiny-volume valley must be detected as an LVN"
  );

  console.log("Test 108 passed");
}
// Test 109: Zero-width price bins must be rejected
{
  const basePrice = 1e16;

  const candles = Array.from(
    { length: 20 },
    (_, index) => {
      const price =
        index === 19
          ? basePrice + 2
          : basePrice;

      return {
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 1
      };
    }
  );

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    false,
    "A profile containing zero-width price bins must be rejected"
  );

  console.log("Test 109 passed");
}
// Test 110: Reject price bins whose midpoint loses floating-point precision
{
  const base = 1e16;

  const candles = Array.from({ length: 20 }, () => ({
    open: base + 24,
    high: base + 48,
    low: base,
    close: base + 24,
    volume: 100
  }));

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    false,
    "A profile with bin midpoints rounded to bin boundaries must be rejected"
  );

  assert.strictEqual(
    result.error,
    "Invalid price bin boundaries"
  );

  console.log("Test 110 passed");
}

// Test 111: Previously allocated volume must not disappear
// from the allocation accumulator due to floating-point precision.
{
  const candles = Array.from({ length: 18 }, () => ({
    open: 5.25,
    high: 5.25,
    low: 5.25,
    close: 5.25,
    volume: 1
  }));

  // Establish the profile range without adding volume
  // to the two bins used by the precision test.
  candles.push({
    open: -0.75,
    high: -0.75,
    low: -0.75,
    close: -0.75,
    volume: 1e-300
  });

  candles.push({
    open: 11.25,
    high: 11.25,
    low: 11.25,
    close: 11.25,
    volume: 1e-300
  });

  // Start just below an internal bin boundary.
  // The first allocation is small enough to disappear
  // when the next, much larger allocation is added.
  const candleLow = 0.25 - Number.EPSILON / 8;

  candles.push({
    open: candleLow,
    high: 11.25,
    low: candleLow,
    close: 11.25,
    volume: 1e16
  });

  const result = analyzeVolumeProfile(candles);

  assert.strictEqual(
    result.success,
    false,
    "The engine must reject previously allocated volume lost from the accumulator"
  );

  assert.strictEqual(
    result.error,
    "Previously allocated volume lost to floating-point precision"
  );

  console.log("Test 111 passed");
}
