const assert = require("assert");
const Module = require("module");
const path = require("path");

const originalLoad = Module._load;

const apiPath = path.resolve(
  __dirname,
  "../api/volume-profile.js"
);

// Create 20 completed candles and 1 unfinished candle.
const candles = [];

for (let i = 0; i < 20; i++) {
  const base = 100 + i;

  candles.push({
    open: base + 0.5,
    high: base + 2,
    low: base,
    close: base + 1.5,
    volume: 0,
    tickVolume: 100 + i,
    isOpen: false
  });
}

candles.push({
  open: 120.5,
  high: 122,
  low: 120,
  close: 121.5,
  volume: 0,
  tickVolume: 500,
  isOpen: true
});

let mockMarketData = {
  status: 200,
  body: {
    success: true,
    values: candles,
    marketData: {
      isValid: true,
      freshness: "FRESH"
    },
    dataQuality: {
      hasMissingCandles: false
    }
  }
};

// Mock only the Biquote provider.
// The real Tick Activity Profile engine remains active.
Module._load = function (
  request,
  parent,
  isMain
) {
  if (
    request === "../lib/biquote-market-data" &&
    parent &&
    parent.filename === apiPath
  ) {
    return {
      getBiquoteMarketData: async () => mockMarketData
    };
  }

  return originalLoad.call(
    this,
    request,
    parent,
    isMain
  );
};

delete require.cache[apiPath];

const handler = require(apiPath);

Module._load = originalLoad;

function createResponse() {
  return {
    statusCode: 200,
    body: null,

    status(code) {
      this.statusCode = code;
      return this;
    },

    json(data) {
      this.body = data;
      return this;
    }
  };
}

async function runTest(name, test) {
  await test();
  console.log("PASS:", name);
}

async function runTests() {

  await runTest(
    "Tick Activity API returns successful analysis",
    async () => {
      mockMarketData.body.marketData.freshness = "FRESH";
      mockMarketData.body.marketData.isValid = true;

      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: "5min",
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(res.body.success, true);

      assert.strictEqual(
        res.body.module,
        "TICK ACTIVITY PROFILE ENGINE"
      );
    }
  );

  await runTest(
    "Only completed candles are analyzed",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: "5min",
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(
        res.body.dataIntegrity.completedCandlesAnalyzed,
        20
      );

      assert.strictEqual(
        res.body.dataIntegrity.liveCandleExcluded,
        true
      );
    }
  );

  await runTest(
    "Tick volume is used instead of genuine volume",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: "5min",
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(
        res.body.dataIntegrity.tickVolumeUsed,
        true
      );

      assert.strictEqual(
        res.body.dataIntegrity.genuineVolumeUsed,
        false
      );

      assert.strictEqual(
        res.body.analysis.methodology.genuineTradedVolume,
        false
      );
    }
  );

  await runTest(
    "Stale market data is rejected",
    async () => {
      mockMarketData.body.marketData.freshness = "STALE";

      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: "5min",
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(res.body.success, false);

      assert.strictEqual(
        res.body.status,
        "DATA_UNRELIABLE"
      );

      mockMarketData.body.marketData.freshness = "FRESH";
    }
  );

  await runTest(
    "Unsupported profile type is rejected",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: "5min",
            profileType: "invalid"
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 400);

      assert.strictEqual(res.body.success, false);
    }
  );

  await runTest(
    "Non-GET requests are rejected",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "POST",
          query: {}
        },
        res
      );

      assert.strictEqual(res.statusCode, 405);
    }
  );

  console.log("\nAll Tick Activity API tests passed.");
}

runTests().catch(error => {
  console.error("TEST FAILED:", error);
  process.exitCode = 1;
});
  await runTest(
    "Original Volume Profile rejects zero genuine volume",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: "5min",
            profileType: "volume"
          }
        },
        res
      );

      assert.strictEqual(
        res.body.success,
        false
      );

      assert.strictEqual(
        res.body.status,
        "VOLUME_DATA_UNAVAILABLE"
      );

      assert.strictEqual(
        res.body.tickVolumeUsed,
        false
      );

      assert.strictEqual(
        res.body.volumeField,
        "volume"
      );
    }
  );
