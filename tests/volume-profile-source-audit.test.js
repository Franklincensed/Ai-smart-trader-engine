const assert = require("assert");
const handler = require("../api/volume-profile");

function makeBars({ volume = 3, tickVolume = 500, includeLive = false } = {}) {
  const intervalMs = 5 * 60 * 1000;
  const latestClose = Date.now() - 30000;
  const latestOpen = latestClose - intervalMs;
  const bars = [];

  for (let i = 0; i < 20; i++) {
    const openTime = latestOpen - (19 - i) * intervalMs;
    const base = 3000 + (i % 4);

    bars.push({
      openTime: new Date(openTime).toISOString(),
      open: base,
      high: base + 2,
      low: base - 2,
      close: base + 1,
      volume,
      tickVolume,
      isOpen: false
    });
  }

  if (includeLive) {
    const openTime = latestOpen + intervalMs;
    bars.push({
      openTime: new Date(openTime).toISOString(),
      open: 3004,
      high: 3006,
      low: 3002,
      close: 3005,
      volume,
      tickVolume,
      isOpen: true
    });
  }

  return bars;
}

async function callProfile(bars) {
  const originalFetch = global.fetch;
  let statusCode;
  let body;

  global.fetch = async () => ({
    ok: true,
    json: async () => ({ bars })
  });

  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(value) {
      body = value;
      return this;
    }
  };

  try {
    await handler(
      { method: "GET", query: { symbol: "XAU/USD", interval: "5min" } },
      res
    );
  } finally {
    global.fetch = originalFetch;
  }

  return { statusCode, body };
}

// Test 1: Biquote tickVolume must never be substituted for zero real volume.
(async () => {
  {
    const result = await callProfile(
      makeBars({ volume: 0, tickVolume: 500 })
    );

    assert.strictEqual(result.statusCode, 200);
    assert.strictEqual(result.body.success, false);
    assert.strictEqual(result.body.status, "VOLUME_DATA_UNAVAILABLE");
    assert.match(result.body.error, /positive volume/i);
    console.log("Test 1 passed: Biquote tickVolume is not substituted for zero volume");
  }

  // Test 2: The profile uses the provider's volume field, not tick count.
  {
    const result = await callProfile(
      makeBars({ volume: 3, tickVolume: 500 })
    );

    assert.strictEqual(result.statusCode, 200);
    assert.strictEqual(result.body.success, true);
    assert.strictEqual(result.body.analysis.statistics.totalVolume, 60);
    assert.strictEqual(result.body.dataIntegrity.tickVolumeUsed, false);
    assert.strictEqual(result.body.dataIntegrity.providerReportedVolumeUsed, true);
    assert.strictEqual(result.body.dataIntegrity.marketWideConsolidatedVolume, false);
    assert.strictEqual(
      Object.prototype.hasOwnProperty.call(
        result.body.dataIntegrity,
        "genuineVolumeUsed"
      ),
      false
    );
    console.log("Test 2 passed: provider volume is distinguished from consolidated market-wide volume");
  }

  // Test 3: An unfinished latest candle is excluded from the profile.
  {
    const result = await callProfile(
      makeBars({ volume: 3, tickVolume: 500, includeLive: true })
    );

    assert.strictEqual(result.body.success, true);
    assert.strictEqual(result.body.dataIntegrity.candlesReceived, 21);
    assert.strictEqual(result.body.dataIntegrity.completedCandlesAnalyzed, 20);
    assert.strictEqual(result.body.dataIntegrity.liveCandleExcluded, true);
    assert.strictEqual(result.body.analysis.statistics.candlesAnalyzed, 20);
    console.log("Test 3 passed: live candle is excluded from volume-profile calculations");
  }

  // Test 4: Missing provider volume is treated as unavailable, not as tick volume.
  {
    const bars = makeBars({ volume: 3, tickVolume: 700 });
    for (const bar of bars) delete bar.volume;

    const result = await callProfile(bars);

    assert.strictEqual(result.body.success, false);
    assert.strictEqual(result.body.status, "VOLUME_DATA_UNAVAILABLE");
    console.log("Test 4 passed: missing provider volume fails closed");
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
