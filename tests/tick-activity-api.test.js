const assert = require("assert");
const Module = require("module");
const path = require("path");

const originalLoad = Module._load;
const originalFetch = global.fetch;

function createBinanceKlines(intervalMs = 5 * 60 * 1000) {
  const now = Date.now();

  const currentInterval =
    Math.floor(now / intervalMs) * intervalMs;

  const startTime =
    currentInterval - (30 * intervalMs);

  const klines = [];

  for (let i = 0; i < 30; i++) {
    const openTime = startTime + (i * intervalMs);

    const open = 100 + (i * 0.1);
    const high = open + 1;
    const low = open - 1;
    const close = open + 0.5;

    klines.push([
      openTime,
      String(open),
      String(high),
      String(low),
      String(close),
      String(10 + i),
      openTime + intervalMs - 1,
      String(1000 + i),
      100 + i,
      String(5 + i),
      String(500 + i),
      "0"
    ]);
  }

  return klines;
}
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
      hasMissingCandles: false,
      allCandlesValid: true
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

      assert.strictEqual(res.body.success, false);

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

    // TEST 8
  await runTest(
    "BTC/USD rejects Tick Activity Profile",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "BTC/USD",
            interval: "5min",
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 400);

      assert.strictEqual(
        res.body.status,
        "UNSUPPORTED_PROFILE"
      );
    }
  );

  // TEST 9
  await runTest(
    "ETH/USD rejects Tick Activity Profile",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "ETH/USD",
            interval: "5min",
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 400);

      assert.strictEqual(
        res.body.status,
        "UNSUPPORTED_PROFILE"
      );
    }
  );

  // TEST 10
  await runTest(
    "BTC/USD accepts genuine Binance volume",
    async () => {
      global.fetch = async url => {
        assert.ok(
          url.includes("symbol=BTCUSDT")
        );

        return {
          ok: true,
          status: 200,
          json: async () => createBinanceKlines()
        };
      };

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, true);

        assert.strictEqual(
          res.body.source,
          "Binance Spot"
        );

        assert.strictEqual(
          res.body.dataIntegrity.genuineVolumeUsed,
          true
        );

        assert.strictEqual(
          res.body.dataIntegrity.tickVolumeUsed,
          false
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 11
  await runTest(
    "ETH/USD accepts genuine Binance volume",
    async () => {
      global.fetch = async url => {
        assert.ok(
          url.includes("symbol=ETHUSDT")
        );

        return {
          ok: true,
          status: 200,
          json: async () => createBinanceKlines()
        };
      };

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "ETH/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, true);

        assert.strictEqual(
          res.body.source,
          "Binance Spot"
        );

        assert.strictEqual(
          res.body.dataIntegrity.genuineVolumeUsed,
          true
        );

        assert.strictEqual(
          res.body.dataIntegrity.tickVolumeUsed,
          false
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );
      // TEST 12
  await runTest(
    "BTC rejects zero genuine volume",
    async () => {
      const mockCandles = createBinanceKlines();

      mockCandles[10][5] = "0";

      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => mockCandles
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.status,
          "CRYPTO_DATA_UNAVAILABLE"
        );

        assert.strictEqual(
          res.body.error,
          "Genuine Binance volume unavailable"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 13
  await runTest(
    "BTC rejects missing candles",
    async () => {
      const mockCandles = createBinanceKlines();

      mockCandles.splice(10, 1);

      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => mockCandles
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Missing Binance candles detected"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 14
  await runTest(
    "BTC rejects duplicate candle timestamps",
    async () => {
      const mockCandles = createBinanceKlines();

      mockCandles[10] = [
        ...mockCandles[9]
      ];

      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => mockCandles
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Duplicate or incorrectly ordered candles"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 15
  await runTest(
    "BTC rejects invalid OHLC data",
    async () => {
      const mockCandles = createBinanceKlines();

      mockCandles[10][2] = "90";

      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => mockCandles
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Invalid Binance OHLC data"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 16
  await runTest(
    "BTC rejects stale Binance data",
    async () => {
      const mockCandles = createBinanceKlines();

      const intervalMs = 5 * 60 * 1000;

      for (const candle of mockCandles) {
        candle[0] -= intervalMs * 3;
        candle[6] -= intervalMs * 3;
      }

      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => mockCandles
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Binance market data is stale"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );
    // TEST 17
  await runTest(
    "BTC rejects future candle timestamps",
    async () => {
      const mockCandles = createBinanceKlines();
      const futureOffset =
  Date.now() +
  (2 * 60 * 1000) -
  mockCandles[mockCandles.length - 1][0];

      for (const candle of mockCandles) {
        candle[0] += futureOffset;
        candle[6] += futureOffset;
      }

      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => mockCandles
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Future candle timestamp detected"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 18
  await runTest(
    "BTC rejects incorrect candle duration",
    async () => {
      const mockCandles = createBinanceKlines();

      mockCandles[10][6] += 1000;

      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => mockCandles
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Invalid candle duration"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 19
  await runTest(
    "BTC rejects non-numeric volume",
    async () => {
      const mockCandles = createBinanceKlines();

      mockCandles[10][5] = "invalid";

      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => mockCandles
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Invalid Binance candle values"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 20
  await runTest(
    "BTC rejects insufficient candle history",
    async () => {
      const mockCandles = createBinanceKlines().slice(0, 20);

      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => mockCandles
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Insufficient Binance candle history"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 21
  await runTest(
    "BTC handles Binance HTTP failure",
    async () => {
      global.fetch = async () => ({
        ok: false,
        status: 503,
        json: async () => ({})
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Binance market data unavailable"
        );

        assert.strictEqual(
          res.body.status,
          "CRYPTO_DATA_UNAVAILABLE"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );
    // TEST 22
  await runTest(
    "BTC rejects negative genuine Binance volume",
    async () => {
      const mockCandles = createBinanceKlines();

      mockCandles[10][5] = "-5";

      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => mockCandles
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Genuine Binance volume unavailable"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 23
  await runTest(
    "BTC rejects malformed Binance candle structure",
    async () => {
      const mockCandles = createBinanceKlines();

      mockCandles[10] = [
        mockCandles[10][0],
        mockCandles[10][1]
      ];

      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => mockCandles
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Invalid Binance candle values"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 24
  await runTest(
    "BTC rejects non-array Binance response",
    async () => {
      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          code: -1000,
          msg: "Invalid response"
        })
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Insufficient Binance candle history"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 25
  await runTest(
    "BTC handles Binance JSON parsing failure",
    async () => {
      global.fetch = async () => ({
        ok: true,
        status: 200,
        json: async () => {
          throw new Error("Mock JSON parsing failure");
        }
      });

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.statusCode, 500);

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Profile analysis failed"
        );

        assert.strictEqual(
          res.body.details,
          "Mock JSON parsing failure"
        );
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 26
  await runTest(
    "BTC handles Binance network failure",
    async () => {
      global.fetch = async () => {
        throw new Error("Mock Binance network failure");
      };

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTC/USD",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.statusCode, 500);

        assert.strictEqual(res.body.success, false);

        assert.strictEqual(
          res.body.error,
          "Profile analysis failed"
        );

        assert.strictEqual(
          res.body.details,
          "Mock Binance network failure"
        );
      } finally {
        global.fetch = originalFetch;
            }
    }
  );

  // TEST 27
  await runTest(
    "BTCUSDT is accepted by Binance",
    async () => {
      global.fetch = async url => {
        assert.ok(url.includes("symbol=BTCUSDT"));

        return {
          ok: true,
          status: 200,
          json: async () => createBinanceKlines()
        };
      };

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "BTCUSDT",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, true);
        assert.strictEqual(res.body.symbol, "BTCUSDT");
        assert.strictEqual(res.body.source, "Binance Spot");
      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 28
  await runTest(
    "ETHUSDT is accepted by Binance",
    async () => {
      global.fetch = async url => {
        assert.ok(url.includes("symbol=ETHUSDT"));

        return {
          ok: true,
          status: 200,
          json: async () => createBinanceKlines()
        };
      };

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "ETHUSDT",
              interval: "5min",
              profileType: "volume"
            }
          },
          res
        );

        assert.strictEqual(res.body.success, true);
        assert.strictEqual(res.body.symbol, "ETHUSDT");
        assert.strictEqual(res.body.source, "Binance Spot");
      } finally {
        global.fetch = originalFetch;
      }
    }
  );
    // TEST 29
  await runTest(
    "SCAMUSDT is rejected as an unsupported symbol",
    async () => {
      let binanceCalled = false;

      global.fetch = async () => {
        binanceCalled = true;
        throw new Error("Binance should not be called");
      };

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "SCAMUSDT",
              interval: "5min",
              profileType: "tick-activity"
            }
          },
          res
        );

        assert.strictEqual(res.statusCode, 400);
        assert.strictEqual(res.body.success, false);
        assert.strictEqual(
          res.body.error,
          "Unsupported market symbol"
        );
        assert.strictEqual(binanceCalled, false);

      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 30
  await runTest(
    "ABCUSDC is rejected as an unsupported symbol",
    async () => {
      let binanceCalled = false;

      global.fetch = async () => {
        binanceCalled = true;
        throw new Error("Binance should not be called");
      };

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "ABCUSDC",
              interval: "5min",
              profileType: "tick-activity"
            }
          },
          res
        );

        assert.strictEqual(res.statusCode, 400);
        assert.strictEqual(res.body.success, false);
        assert.strictEqual(
          res.body.error,
          "Unsupported market symbol"
        );
        assert.strictEqual(binanceCalled, false);

      } finally {
        global.fetch = originalFetch;
      }
    }
  );

  // TEST 31
  await runTest(
    "XYZBNB is rejected as an unsupported symbol",
    async () => {
      let binanceCalled = false;

      global.fetch = async () => {
        binanceCalled = true;
        throw new Error("Binance should not be called");
      };

      try {
        const res = createResponse();

        await handler(
          {
            method: "GET",
            query: {
              symbol: "XYZBNB",
              interval: "5min",
              profileType: "tick-activity"
            }
          },
          res
        );

        assert.strictEqual(res.statusCode, 400);
        assert.strictEqual(res.body.success, false);
        assert.strictEqual(
          res.body.error,
          "Unsupported market symbol"
        );
        assert.strictEqual(binanceCalled, false);

      } finally {
        global.fetch = originalFetch;
      }
    }
  );
    // TEST 32: Empty symbol is rejected
  await runTest("Empty symbol is rejected", async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "",
        interval: "5min",
        profileType: "tick-activity"
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
  });

  // TEST 33: Empty interval is rejected
  await runTest("Empty interval is rejected", async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: "",
        profileType: "tick-activity"
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
  });

  // TEST 34: Array symbol is rejected
  await runTest("Array symbol is rejected", async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: ["XAU/USD"],
        interval: "5min",
        profileType: "tick-activity"
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
  });

  // TEST 35: Object symbol is rejected
  await runTest("Object symbol is rejected", async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: { value: "XAU/USD" },
        interval: "5min",
        profileType: "tick-activity"
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
  });
    // TEST 36: Array timeframe is rejected
  await runTest(
    "Array timeframe is rejected",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: ["5min"],
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(
        res.body.error,
        "Invalid timeframe"
      );
    }
  );

  // TEST 37: Object timeframe is rejected
  await runTest(
    "Object timeframe is rejected",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: { value: "5min" },
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(
        res.body.error,
        "Invalid timeframe"
      );
    }
  );

  // TEST 38: Unsupported timeframe is rejected
  await runTest(
    "Unsupported timeframe is rejected",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: "2min",
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(
        res.body.error,
        "Unsupported timeframe"
      );
    }
  );
  
  // TEST 39: Missing symbol defaults to XAU/USD
  await runTest(
    "Missing symbol defaults to XAU/USD",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            interval: "5min",
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "XAU/USD");
    }
  );
  // TEST 40: Missing timeframe defaults to 5min
  await runTest(
    "Missing timeframe defaults to 5min",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.interval, "5min");
    }
  );
    // TEST 41: Lowercase symbol is normalized
  await runTest(
    "Lowercase symbol is normalized",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "xau/usd",
            interval: "5min",
            profileType: "tick-activity"
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "XAU/USD");
    }
  );
      // TEST 42: Empty profile type is rejected
  await runTest(
    "Empty profile type is rejected",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: "5min",
            profileType: ""
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(
        res.body.error,
        "Unsupported profile type"
      );
    }
  );
    // TEST 43: Array profile type is rejected
  await runTest(
    "Array profile type is rejected",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: "5min",
            profileType: ["tick-activity"]
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(
        res.body.error,
        "Invalid profile type"
      );
    }
  );
    // TEST 44: Object profile type is rejected
  await runTest(
    "Object profile type is rejected",
    async () => {
      const res = createResponse();

      await handler(
        {
          method: "GET",
          query: {
            symbol: "XAU/USD",
            interval: "5min",
            profileType: {
              value: "tick-activity"
            }
          }
        },
        res
      );

      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(
        res.body.error,
        "Invalid profile type"
      );
    }
  );
    await runTest(
  "Uppercase profile type is normalized",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: "5min",
        profileType: "TICK-ACTIVITY"
      }
    }, res);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(
      res.body.profileType,
      "tick-activity"
    );
  }
);
  await runTest(
  "Whitespace around profile type is normalized",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: "5min",
        profileType: " tick-activity "
      }
    }, res);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(
      res.body.profileType,
      "tick-activity"
    );
  }
);
  await runTest(
  "Whitespace-only profile type is rejected",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: "5min",
        profileType: "   "
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.error,
      "Unsupported profile type"
    );
  }
);
await runTest(
  "Whitespace around market symbol is normalized",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: " XAU/USD ",
        interval: "5min",
        profileType: "tick-activity"
      }
    }, res);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.symbol, "XAU/USD");
  }
);
  await runTest(
  "Whitespace around timeframe is normalized",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: " 5min ",
        profileType: "tick-activity"
      }
    }, res);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.interval, "5min");
  }
);
    await runTest(
  "Uppercase timeframe is normalized",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: "5MIN",
        profileType: "tick-activity"
      }
    }, res);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.interval, "5min");
  }
);
  await runTest(
  "Uppercase VOLUME profile type is accepted",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: "5min",
        profileType: "VOLUME"
      }
    }, res);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.status,
      "VOLUME_DATA_UNAVAILABLE"
    );
  }
);
  await runTest(
  "Missing profile type defaults to genuine Volume Profile",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: "5min"
      }
    }, res);

    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.status,
      "VOLUME_DATA_UNAVAILABLE"
    );
  }
);
  await runTest(
  "Null profile type is rejected",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: "5min",
        profileType: null
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.error,
      "Invalid profile type"
    );
  }
);
  await runTest(
  "Boolean profile type is rejected",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: "5min",
        profileType: true
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.error,
      "Invalid profile type"
    );
  }
);
    await runTest(
  "Null market symbol is rejected",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: null,
        interval: "5min"
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.error,
      "Invalid market symbol"
    );
  }
);
  await runTest(
  "Boolean market symbol is rejected",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: true,
        interval: "5min"
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.error,
      "Invalid market symbol"
    );
  }
);
  await runTest(
  "Null timeframe is rejected",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: null
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.error,
      "Invalid timeframe"
    );
  }
);
  await runTest(
  "Boolean timeframe is rejected",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: true
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.error,
      "Invalid timeframe"
    );
  }
);
  await runTest(
  "Numeric profile type is rejected",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "XAU/USD",
        interval: "5min",
        profileType: 123
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.error,
      "Invalid profile type"
    );
  }
);
await runTest(
  "Binance diagnostic rejects unsupported symbols",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "SCAMUSDT",
        interval: "5min",
        diagnostic: "binance"
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.error,
      "Unsupported market symbol"
    );
  }
);
  await runTest(
  "Binance diagnostic rejects unsupported timeframes",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "BTC/USD",
        interval: "2h",
        diagnostic: "binance"
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.error,
      "Unsupported timeframe"
    );
  }
);
  await runTest(
  "Binance diagnostic rejects empty symbols",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "",
        interval: "5min",
        diagnostic: "binance"
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(
      res.body.error,
      "Invalid market symbol"
    );
  }
);
  await runTest(
  "Binance diagnostic rejects array timeframes",
  async () => {
    const res = createResponse();

    await handler({
      method: "GET",
      query: {
        symbol: "BTC/USD",
        interval: ["5min"],
        diagnostic: "binance"
      }
    }, res);

    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(
      res.body.error,
      "Invalid timeframe"
    );
  }
);
  await runTest(
  "Binance diagnostic rejects POST requests",
  async () => {
    const res = createResponse();

    await handler({
      method: "POST",
      query: {
        symbol: "BTC/USD",
        interval: "5min",
        diagnostic: "binance"
      }
    }, res);

    assert.strictEqual(res.statusCode, 405);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(
      res.body.error,
      "Method not allowed"
    );
  }
);
     // TEST 65: Correct Tick Activity data source
  await runTest(
    "Test 65: Tick Activity identifies Biquote tickVolume as its source",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(
        res.body.analysis.methodology.source,
        "Biquote tickVolume"
      );
    }
  );

  // TEST 66: Correct data type
  await runTest(
    "Test 66: Tick Activity identifies its data type correctly",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.analysis.methodology.dataType,
        "Tick activity"
      );
    }
  );

  // TEST 67: Must not claim genuine traded volume
  await runTest(
    "Test 67: Tick Activity does not claim genuine traded volume",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.analysis.methodology.genuineTradedVolume,
        false
      );
    }
  );

  // TEST 68: Tick volume must be identified as used
  await runTest(
    "Test 68: Tick Activity confirms tick volume was used",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.analysis.statistics.tickVolumeUsed,
        true
      );
    }
  );

  // TEST 69: Genuine traded volume must be identified as unused
  await runTest(
    "Test 69: Tick Activity confirms genuine traded volume was not used",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.analysis.statistics.genuineTradedVolumeUsed,
        false
      );
    }
  );

  
  // TEST 70: API identifies Biquote as the data provider
  await runTest(
    "Test 70: Tick Activity identifies Biquote as its data provider",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Biquote");
    }
  );

  // TEST 71: API clearly identifies tick activity as a proxy
  await runTest(
    "Test 71: Tick Activity identifies tickVolume as a proxy",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.ok(
        res.body.volumeType.includes("tickVolume proxy")
      );
      assert.ok(
        res.body.volumeType.includes("not genuine traded volume")
      );
    }
  );

  // TEST 72: Data integrity validation must pass
  await runTest(
    "Test 72: Tick Activity confirms data integrity passed",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.dataIntegrity.passed,
        true
      );
    }
  );

  // TEST 73: Genuine volume must not be reported as used
  await runTest(
    "Test 73: Data integrity confirms genuine volume was not used",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.dataIntegrity.genuineVolumeUsed,
        false
      );
    }
  );

  // TEST 74: Genuine traded volume availability must be false
  await runTest(
    "Test 74: Data integrity confirms genuine traded volume is unavailable",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.dataIntegrity.genuineTradedVolumeAvailable,
        false
      );
    }
  );

    // TEST 75: API reports the correct number of candles received
  await runTest(
    "Test 75: Tick Activity reports 21 candles received",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.dataIntegrity.candlesReceived,
        21
      );
    }
  );

  // TEST 76: API reports only 20 completed candles analysed
  await runTest(
    "Test 76: Tick Activity reports 20 completed candles analysed",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.dataIntegrity.completedCandlesAnalyzed,
        20
      );
    }
  );

  // TEST 77: Unfinished candle exclusion is confirmed
  await runTest(
    "Test 77: Tick Activity confirms the live candle was excluded",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.dataIntegrity.liveCandleExcluded,
        true
      );
    }
  );

  // TEST 78: Profile uses 24 bins
  await runTest(
    "Test 78: Tick Activity confirms the profile uses 24 bins",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.analysis.methodology.profileBins,
        24
      );
    }
  );

  // TEST 79: Value Area percentage is 70%
  await runTest(
    "Test 79: Tick Activity confirms a 70 percent Value Area",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        res.body.analysis.methodology.valueAreaPercentage,
        0.7
      );
    }
  );

    // TEST 80: POC must be returned
  await runTest(
    "Test 80: Tick Activity returns a valid Point of Control",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const poc = res.body.analysis.tickActivityProfile.poc;

      assert.strictEqual(res.statusCode, 200);
      assert.ok(poc);
      assert.ok(Number.isFinite(poc.index));
      assert.ok(Number.isFinite(poc.price));
      assert.ok(Number.isFinite(poc.tickActivity));
    }
  );

  // TEST 81: Value Area must be returned with valid boundaries
  await runTest(
    "Test 81: Tick Activity returns valid Value Area boundaries",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const valueArea =
        res.body.analysis.tickActivityProfile.valueArea;

      assert.strictEqual(res.statusCode, 200);
      assert.ok(valueArea);
      assert.ok(Number.isFinite(valueArea.low));
      assert.ok(Number.isFinite(valueArea.high));
      assert.ok(valueArea.low < valueArea.high);
      assert.ok(Number.isFinite(valueArea.tickActivity));
      assert.ok(
        valueArea.tickActivity > 0
      );
    }
  );

  // TEST 82: Profile must contain exactly 24 bins
  await runTest(
    "Test 82: Tick Activity returns exactly 24 profile bins",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const bins =
        res.body.analysis.tickActivityProfile.bins;

      assert.strictEqual(res.statusCode, 200);
      assert.ok(Array.isArray(bins));
      assert.strictEqual(bins.length, 24);
    }
  );

  // TEST 83: Every profile bin must contain valid tick activity
  await runTest(
    "Test 83: Every profile bin contains valid tick activity",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const bins =
        res.body.analysis.tickActivityProfile.bins;

      assert.strictEqual(res.statusCode, 200);

      for (const bin of bins) {
        assert.ok(Number.isFinite(bin.index));
        assert.ok(Number.isFinite(bin.low));
        assert.ok(Number.isFinite(bin.high));
        assert.ok(Number.isFinite(bin.tickActivity));
        assert.ok(bin.tickActivity >= 0);
        assert.ok(bin.low < bin.high);
      }
    }
  );

  // TEST 84: Market location must be correctly identified
  await runTest(
    "Test 84: Tick Activity identifies the market location",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const marketLocation =
        res.body.analysis.tickActivityProfile.marketLocation;

      assert.strictEqual(res.statusCode, 200);
      assert.ok(
        [
          "ABOVE_VALUE_AREA",
          "BELOW_VALUE_AREA",
          "INSIDE_VALUE_AREA"
        ].includes(marketLocation)
      );
    }
  );

    // TEST 85: High Activity Nodes must be returned as an array
  await runTest(
    "Test 85: Tick Activity returns High Activity Nodes",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const nodes =
        res.body.analysis.tickActivityProfile.highActivityNodes;

      assert.strictEqual(res.statusCode, 200);
      assert.ok(Array.isArray(nodes));
    }
  );

  // TEST 86: Low Activity Nodes must be returned as an array
  await runTest(
    "Test 86: Tick Activity returns Low Activity Nodes",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const nodes =
        res.body.analysis.tickActivityProfile.lowActivityNodes;

      assert.strictEqual(res.statusCode, 200);
      assert.ok(Array.isArray(nodes));
    }
  );

  // TEST 87: Latest closing price must be valid
  await runTest(
    "Test 87: Tick Activity returns a valid latest closing price",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const latestClose =
        res.body.analysis.tickActivityProfile.latestClose;

      assert.strictEqual(res.statusCode, 200);
      assert.ok(Number.isFinite(latestClose));
      assert.ok(latestClose > 0);
    }
  );

  // TEST 88: Total tick activity must be positive
  await runTest(
    "Test 88: Tick Activity reports positive total tick activity",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const total =
        res.body.analysis.statistics.totalTickActivity;

      assert.strictEqual(res.statusCode, 200);
      assert.ok(Number.isFinite(total));
      assert.ok(total > 0);
    }
  );

  // TEST 89: Average tick activity must be positive
  await runTest(
    "Test 89: Tick Activity reports positive average tick activity",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const average =
        res.body.analysis.statistics.averageTickActivity;

      assert.strictEqual(res.statusCode, 200);
      assert.ok(Number.isFinite(average));
      assert.ok(average > 0);
    }
  );

    // TEST 90: POC index must be within profile boundaries
  await runTest(
    "Test 90: POC index stays within the 24-bin profile",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const profile = res.body.analysis.tickActivityProfile;

      assert.strictEqual(res.statusCode, 200);
      assert.ok(Number.isInteger(profile.poc.index));
      assert.ok(profile.poc.index >= 0);
      assert.ok(profile.poc.index < profile.bins.length);
    }
  );

  // TEST 91: POC price must belong to its corresponding bin
  await runTest(
    "Test 91: POC price belongs to its corresponding profile bin",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const profile = res.body.analysis.tickActivityProfile;
      const pocBin = profile.bins[profile.poc.index];

      assert.strictEqual(res.statusCode, 200);
      assert.ok(pocBin);
      assert.ok(profile.poc.price >= pocBin.low);
      assert.ok(profile.poc.price <= pocBin.high);
    }
  );

  // TEST 92: POC must correspond to the highest-activity bin
  await runTest(
    "Test 92: POC corresponds to the highest-activity profile bin",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const profile = res.body.analysis.tickActivityProfile;

      const maximumActivity = Math.max(
        ...profile.bins.map(bin => bin.tickActivity)
      );

      const pocBin = profile.bins[profile.poc.index];

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        pocBin.tickActivity,
        maximumActivity
      );
    }
  );

  // TEST 93: POC price must fall inside the Value Area
  await runTest(
    "Test 93: POC price falls inside the Value Area",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const profile = res.body.analysis.tickActivityProfile;

      assert.strictEqual(res.statusCode, 200);
      assert.ok(
        profile.poc.price >= profile.valueArea.low
      );
      assert.ok(
        profile.poc.price <= profile.valueArea.high
      );
    }
  );

  // TEST 94: Market location must agree with price and Value Area
  await runTest(
    "Test 94: Market location agrees with latest close and Value Area",
    async () => {
      const req = {
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      };

      const res = createResponse();

      await handler(req, res);

      const profile = res.body.analysis.tickActivityProfile;

      const expectedLocation =
        profile.latestClose > profile.valueArea.high
          ? "ABOVE_VALUE_AREA"
          : profile.latestClose < profile.valueArea.low
            ? "BELOW_VALUE_AREA"
            : "INSIDE_VALUE_AREA";

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(
        profile.marketLocation,
        expectedLocation
      );
    }
  );

  // TEST 95: Profile bin indexes are sequential

await runTest("Profile bin indexes are sequential", async () => {
  const res = createResponse();

  await handler({
    method: "GET",
    query: {
      symbol: "XAU/USD",
      interval: "5min",
      profileType: "tick-activity"
    }
  }, res);

  const bins = res.body.analysis.tickActivityProfile.bins;

  bins.forEach((bin, index) => {
    assert.strictEqual(bin.index, index);
  });
});


// TEST 96: Profile bins have continuous price boundaries

await runTest("Profile bins have continuous price boundaries", async () => {
  const res = createResponse();

  await handler({
    method: "GET",
    query: {
      symbol: "XAU/USD",
      interval: "5min",
      profileType: "tick-activity"
    }
  }, res);

  const bins = res.body.analysis.tickActivityProfile.bins;

  for (let i = 0; i < bins.length - 1; i++) {
    assert.ok(
      Math.abs(bins[i].high - bins[i + 1].low) < 1e-8
    );
  }
});


// TEST 97: Total tick activity equals the sum of all profile bins

await runTest("Total tick activity equals the sum of profile bins", async () => {
  const res = createResponse();

  await handler({
    method: "GET",
    query: {
      symbol: "XAU/USD",
      interval: "5min",
      profileType: "tick-activity"
    }
  }, res);

  const profile = res.body.analysis.tickActivityProfile;

  const binTotal = profile.bins.reduce(
    (sum, bin) => sum + bin.tickActivity,
    0
  );

  const reportedTotal =
    res.body.analysis.statistics.totalTickActivity;

  assert.ok(
    Math.abs(binTotal - reportedTotal) < 1e-8
  );
});


// TEST 98: Value Area boundaries match their indexed bins

await runTest("Value Area boundaries match their indexed bins", async () => {
  const res = createResponse();

  await handler({
    method: "GET",
    query: {
      symbol: "XAU/USD",
      interval: "5min",
      profileType: "tick-activity"
    }
  }, res);

  const profile = res.body.analysis.tickActivityProfile;
  const bins = profile.bins;
  const valueArea = profile.valueArea;

  assert.strictEqual(
    valueArea.low,
    bins[valueArea.lowerIndex].low
  );

  assert.strictEqual(
    valueArea.high,
    bins[valueArea.upperIndex].high
  );
});


// TEST 99: Value Area tick activity equals the sum of included bins

await runTest("Value Area tick activity equals included bin activity", async () => {
  const res = createResponse();

  await handler({
    method: "GET",
    query: {
      symbol: "XAU/USD",
      interval: "5min",
      profileType: "tick-activity"
    }
  }, res);

  const profile = res.body.analysis.tickActivityProfile;
  const bins = profile.bins;
  const valueArea = profile.valueArea;

  const valueAreaTotal = bins
    .filter(bin =>
      bin.index >= valueArea.lowerIndex &&
      bin.index <= valueArea.upperIndex
    )
    .reduce((sum, bin) => sum + bin.tickActivity, 0);

  assert.ok(
    Math.abs(valueAreaTotal - valueArea.tickActivity) < 1e-8
  );
});
// TEST 100: Every HVN meets the minimum activity threshold

await runTest("Every HVN meets the minimum activity threshold", async () => {
  const res = createResponse();

  await handler({
    method: "GET",
    query: {
      symbol: "XAU/USD",
      interval: "5min",
      profileType: "tick-activity"
    }
  }, res);

  const profile = res.body.analysis.tickActivityProfile;
  const average = res.body.analysis.statistics.averageTickActivity;

  for (const node of profile.highActivityNodes) {
    assert.ok(
      node.tickActivity >= average * 1.5
    );
  }
});


// TEST 101: Every LVN meets the maximum activity threshold

await runTest("Every LVN meets the maximum activity threshold", async () => {
  const res = createResponse();

  await handler({
    method: "GET",
    query: {
      symbol: "XAU/USD",
      interval: "5min",
      profileType: "tick-activity"
    }
  }, res);

  const profile = res.body.analysis.tickActivityProfile;
  const average = res.body.analysis.statistics.averageTickActivity;

  for (const node of profile.lowActivityNodes) {
    assert.ok(
      node.tickActivity <= average * 0.5
    );
  }
});


// TEST 102: Every HVN is a local maximum

await runTest("Every HVN is a local maximum", async () => {
  const res = createResponse();

  await handler({
    method: "GET",
    query: {
      symbol: "XAU/USD",
      interval: "5min",
      profileType: "tick-activity"
    }
  }, res);

  const profile = res.body.analysis.tickActivityProfile;
  const bins = profile.bins;

  for (const node of profile.highActivityNodes) {
    const i = node.index;

    const previous = i > 0
      ? bins[i - 1].tickActivity
      : -Infinity;

    const next = i < bins.length - 1
      ? bins[i + 1].tickActivity
      : -Infinity;

    assert.ok(node.tickActivity >= previous);
    assert.ok(node.tickActivity >= next);

    assert.ok(
      node.tickActivity > previous ||
      node.tickActivity > next
    );
  }
});


// TEST 103: Every LVN is a local minimum

await runTest("Every LVN is a local minimum", async () => {
  const res = createResponse();

  await handler({
    method: "GET",
    query: {
      symbol: "XAU/USD",
      interval: "5min",
      profileType: "tick-activity"
    }
  }, res);

  const profile = res.body.analysis.tickActivityProfile;
  const bins = profile.bins;

  for (const node of profile.lowActivityNodes) {
    const i = node.index;

    const previous = i > 0
      ? bins[i - 1].tickActivity
      : Infinity;

    const next = i < bins.length - 1
      ? bins[i + 1].tickActivity
      : Infinity;

    assert.ok(node.tickActivity <= previous);
    assert.ok(node.tickActivity <= next);

    assert.ok(
      node.tickActivity < previous ||
      node.tickActivity < next
    );
  }
});


// TEST 104: Activity node values match their profile bins

await runTest("Activity node values match their profile bins", async () => {
  const res = createResponse();

  await handler({
    method: "GET",
    query: {
      symbol: "XAU/USD",
      interval: "5min",
      profileType: "tick-activity"
    }
  }, res);

  const profile = res.body.analysis.tickActivityProfile;
  const bins = profile.bins;

  const allNodes = [
    ...profile.highActivityNodes,
    ...profile.lowActivityNodes
  ];

  for (const node of allNodes) {
    const bin = bins[node.index];

    assert.ok(bin);

    assert.strictEqual(node.low, bin.low);
    assert.strictEqual(node.high, bin.high);
    assert.strictEqual(node.tickActivity, bin.tickActivity);
  }
});

  // TEST 105: Biquote provider HTTP failure is handled

  await runTest("Biquote provider HTTP failure is handled", async () => {
    const previousMarketData = mockMarketData;

    mockMarketData = {
      status: 503,
      body: previousMarketData.body
    };

    try {
      const res = createResponse();

      await handler({
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      }, res);

      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 106: Biquote unsuccessful payload is rejected

  await runTest("Biquote unsuccessful payload is rejected", async () => {
    const previousMarketData = mockMarketData;

    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        success: false,
        error: "Mock provider failure"
      }
    };

    try {
      const res = createResponse();

      await handler({
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      }, res);

      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Mock provider failure");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 107: Invalid Biquote market data is rejected

  await runTest("Invalid Biquote market data is rejected", async () => {
    const previousMarketData = mockMarketData;

    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        marketData: {
          ...previousMarketData.body.marketData,
          isValid: false
        }
      }
    };

    try {
      const res = createResponse();

      await handler({
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      }, res);

      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 108: Missing Biquote candles are rejected

  await runTest("Missing Biquote candles are rejected", async () => {
    const previousMarketData = mockMarketData;

    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        dataQuality: {
          ...previousMarketData.body.dataQuality,
          hasMissingCandles: true
        }
      }
    };

    try {
      const res = createResponse();

      await handler({
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      }, res);

      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 109: Fewer than 20 completed Biquote candles are rejected

  await runTest("Fewer than 20 completed Biquote candles are rejected", async () => {
    const previousMarketData = mockMarketData;

    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        values: previousMarketData.body.values.slice(0, 19)
      }
    };

    try {
      const res = createResponse();

      await handler({
        method: "GET",
        query: {
          symbol: "XAU/USD",
          interval: "5min",
          profileType: "tick-activity"
        }
      }, res);

      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "INSUFFICIENT_DATA");
      assert.strictEqual(res.body.completedCandles, 19);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 110: Invalid tick activity input is rejected by the profile engine
  await runTest("Invalid tick activity input is rejected by the profile engine", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[5].tickVolume = 0;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 111: An all-live Biquote candle set is rejected
  await runTest("An all-live Biquote candle set is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, values: previousMarketData.body.values.map(candle => ({ ...candle, isOpen: true })) }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "INSUFFICIENT_DATA");
      assert.strictEqual(res.body.completedCandles, 0);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 112: Missing Biquote candle values are rejected as malformed
  await runTest("Missing Biquote candle values are rejected as malformed provider data", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: undefined } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.reason, "Provider candle values are malformed");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 113: Missing Biquote market metadata is rejected
  await runTest("Missing Biquote market metadata is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, marketData: undefined } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.reason, "Market data is stale or unreliable");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 114: Biquote provider exceptions are handled safely
  await runTest("Biquote provider exceptions are handled safely", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = Promise.reject(new Error("Mock provider exception"));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.statusCode, 500);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Profile analysis failed");
      assert.strictEqual(res.body.details, "Mock provider exception");
    } finally {
      mockMarketData = previousMarketData;
    }
  });



  // TEST 115: Missing tickVolume on a completed candle is rejected
  await runTest("Missing tickVolume on a completed candle is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    delete invalidCandles[4].tickVolume;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 116: Blank tickVolume on a completed candle is rejected
  await runTest("Blank tickVolume on a completed candle is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[6].tickVolume = "   ";
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 117: Candle high below low is rejected by the tick activity engine
  await runTest("Candle high below low is rejected by the tick activity engine", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[8].high = invalidCandles[8].low - 1;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 118: Non-numeric candle close is rejected by the tick activity engine
  await runTest("Non-numeric candle close is rejected by the tick activity engine", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[10].close = "not-a-price";
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 119: Candle open outside its high-low range is rejected
  await runTest("Candle open outside its high-low range is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[12].open = invalidCandles[12].high + 1;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });



  // TEST 120: A zero candle price is rejected
  await runTest("A zero candle price is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[3].low = 0;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 121: Candle close above its high is rejected
  await runTest("Candle close above its high is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[7].close = invalidCandles[7].high + 1;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 122: Non-finite tickVolume is rejected
  await runTest("Non-finite tickVolume is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[9].tickVolume = Infinity;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 123: Non-finite candle open is rejected
  await runTest("Non-finite candle open is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[11].open = NaN;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 124: A zero-width market price range is rejected
  await runTest("A zero-width market price range is rejected", async () => {
    const previousMarketData = mockMarketData;
    const flatCandles = previousMarketData.body.values.map(candle => ({
      ...candle,
      open: 2000,
      high: 2000,
      low: 2000,
      close: 2000
    }));
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: flatCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 125: Negative tickVolume is rejected
  await runTest("Negative tickVolume is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[5].tickVolume = -1;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 126: Zero tickVolume is rejected
  await runTest("Zero tickVolume is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[6].tickVolume = 0;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 127: Candle close below its low is rejected
  await runTest("Candle close below its low is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[8].close = invalidCandles[8].low - 1;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 128: Candle open below its low is rejected
  await runTest("Candle open below its low is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[9].open = invalidCandles[9].low - 1;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 129: Aggregate tick activity overflow is rejected
  await runTest("Aggregate tick activity overflow is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({
      ...candle,
      tickVolume: Number.MAX_VALUE
    }));
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 130: Missing candle open is rejected
  await runTest("Missing candle open is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    delete invalidCandles[4].open;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 131: Missing candle high is rejected
  await runTest("Missing candle high is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    delete invalidCandles[5].high;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 132: Missing candle low is rejected
  await runTest("Missing candle low is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    delete invalidCandles[6].low;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 133: Blank candle open is rejected
  await runTest("Blank candle open is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[7].open = "   ";
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 134: Blank candle close is rejected
  await runTest("Blank candle close is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[8].close = "";
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 135: Missing candle close is rejected
  await runTest("Missing candle close is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    delete invalidCandles[9].close;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 136: Blank candle high is rejected
  await runTest("Blank candle high is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[10].high = "   ";
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 137: Blank candle low is rejected
  await runTest("Blank candle low is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[11].low = "";
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 138: Non-finite candle high is rejected
  await runTest("Non-finite candle high is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[12].high = Infinity;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 139: Non-finite candle low is rejected
  await runTest("Non-finite candle low is rejected", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[13].low = NaN;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 140: Live candle with missing open is excluded
  await runTest("Live candle with missing open is excluded", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    delete invalidCandles[20].open;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 141: Live candle with missing tickVolume is excluded
  await runTest("Live candle with missing tickVolume is excluded", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    delete invalidCandles[20].tickVolume;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 142: Live candle with non-finite high is excluded
  await runTest("Live candle with non-finite high is excluded", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[20].high = Infinity;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 143: Live candle with blank close is excluded
  await runTest("Live candle with blank close is excluded", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[20].close = "   ";
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 144: Live candle with negative tickVolume is excluded
  await runTest("Live candle with negative tickVolume is excluded", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[20].tickVolume = -1;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 145: Live candle with high below low is excluded
  await runTest("Live candle with high below low is excluded", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[20].high = invalidCandles[20].low - 1;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally { mockMarketData = previousMarketData; }
  });

  // TEST 146: Live candle with open above high is excluded
  await runTest("Live candle with open above high is excluded", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[20].open = invalidCandles[20].high + 1;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally { mockMarketData = previousMarketData; }
  });

  // TEST 147: Live candle with close below low is excluded
  await runTest("Live candle with close below low is excluded", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[20].close = invalidCandles[20].low - 1;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally { mockMarketData = previousMarketData; }
  });

  // TEST 148: Live candle with zero tick volume is excluded
  await runTest("Live candle with zero tick volume is excluded", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[20].tickVolume = 0;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally { mockMarketData = previousMarketData; }
  });

  // TEST 149: Live candle with non-numeric tick volume is excluded
  await runTest("Live candle with non-numeric tick volume is excluded", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[20].tickVolume = "not-a-number";
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally { mockMarketData = previousMarketData; }
  });

  // TEST 150: Multiple unfinished candles are excluded from analysis
  await runTest("Multiple unfinished candles are excluded from analysis", async () => {
    const previousMarketData = mockMarketData;
    const extraLiveCandles = [
      { ...previousMarketData.body.values[20] },
      { ...previousMarketData.body.values[20], tickVolume: 900 }
    ];
    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        values: [...previousMarketData.body.values, ...extraLiveCandles]
      }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, 23);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally { mockMarketData = previousMarketData; }
  });

  // TEST 151: Extreme live-candle prices do not change the completed-candle profile
  await runTest("Extreme live-candle prices do not change the completed-candle profile", async () => {
    const previousMarketData = mockMarketData;
    try {
      const baseline = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, baseline);
      const expectedProfile = baseline.body.analysis.tickActivityProfile;
      const alteredCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
      alteredCandles[20].low = 0.01;
      alteredCandles[20].high = 1000000;
      alteredCandles[20].open = 500000;
      alteredCandles[20].close = 750000;
      mockMarketData = { status: 200, body: { ...previousMarketData.body, values: alteredCandles } };
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.deepStrictEqual(res.body.analysis.tickActivityProfile, expectedProfile);
    } finally { mockMarketData = previousMarketData; }
  });

  // TEST 152: Maximum live-candle tick volume does not affect analyzed activity
  await runTest("Maximum live-candle tick volume does not affect analyzed activity", async () => {
    const previousMarketData = mockMarketData;
    try {
      const baseline = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, baseline);
      const expectedTotal = baseline.body.analysis.statistics.totalTickActivity;
      const alteredCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
      alteredCandles[20].tickVolume = Number.MAX_VALUE;
      mockMarketData = { status: 200, body: { ...previousMarketData.body, values: alteredCandles } };
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.analysis.statistics.totalTickActivity, expectedTotal);
    } finally { mockMarketData = previousMarketData; }
  });

  // TEST 153: Live candle with multiple malformed OHLC fields is excluded
  await runTest("Live candle with multiple malformed OHLC fields is excluded", async () => {
    const previousMarketData = mockMarketData;
    const alteredCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    alteredCandles[20].open = undefined;
    alteredCandles[20].high = Infinity;
    alteredCandles[20].low = " ";
    alteredCandles[20].close = "not-a-price";
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: alteredCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally { mockMarketData = previousMarketData; }
  });

  // TEST 154: Malformed additional live candles do not change profile results
  await runTest("Malformed additional live candles do not change profile results", async () => {
    const previousMarketData = mockMarketData;
    try {
      const baseline = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, baseline);
      const expectedProfile = baseline.body.analysis.tickActivityProfile;
      const extraLiveCandles = [
        { open: -1, high: -2, low: 0, close: -3, tickVolume: -10, isOpen: true },
        { open: "bad", high: Infinity, low: " ", close: NaN, tickVolume: Number.MAX_VALUE, isOpen: true }
      ];
      mockMarketData = {
        status: 200,
        body: {
          ...previousMarketData.body,
          values: [...previousMarketData.body.values, ...extraLiveCandles]
        }
      };
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.deepStrictEqual(res.body.analysis.tickActivityProfile, expectedProfile);
    } finally { mockMarketData = previousMarketData; }
  });



  // TEST 155: Numeric-string OHLC prices are accepted
  await runTest("Numeric-string OHLC prices are accepted", async () => {
    const previousMarketData = mockMarketData;
    const convertedCandles = previousMarketData.body.values.map(candle => ({
      ...candle,
      open: String(candle.open),
      high: String(candle.high),
      low: String(candle.low),
      close: String(candle.close)
    }));
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: convertedCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 156: Numeric-string tick activity values are accepted
  await runTest("Numeric-string tick activity values are accepted", async () => {
    const previousMarketData = mockMarketData;
    const convertedCandles = previousMarketData.body.values.map(candle => ({
      ...candle,
      tickVolume: String(candle.tickVolume)
    }));
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: convertedCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.analysis.statistics.tickVolumeUsed, true);
      assert.strictEqual(res.body.analysis.statistics.totalTickActivity, 2190);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 157: All additional completed candles are included in analysis
  await runTest("All additional completed candles are included in analysis", async () => {
    const previousMarketData = mockMarketData;
    const extraCandles = [
      { ...previousMarketData.body.values[0] },
      { ...previousMarketData.body.values[1] }
    ];
    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        values: [...previousMarketData.body.values.slice(0, 20), ...extraCandles, previousMarketData.body.values[20]]
      }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, 23);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 22);
      assert.strictEqual(res.body.analysis.statistics.completedCandlesAnalyzed, 22);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 158: Successful response returns the canonical market symbol and interval
  await runTest("Successful response returns the canonical market symbol and interval", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "  xau/usd  ", interval: "  5MIN  ", profileType: "tick-activity" } }, res);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.symbol, "XAU/USD");
    assert.strictEqual(res.body.interval, "5min");
  });

  // TEST 159: Tick Activity Profile response does not issue a trade signal
  await runTest("Tick Activity Profile response does not issue a trade signal", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(res.body.signal, "NO TRADE");
  });



  // TEST 160: Completed candles without an isOpen flag are analyzed
  await runTest("Completed candles without an isOpen flag are analyzed", async () => {
    const previousMarketData = mockMarketData;
    const candlesWithoutOpenFlag = previousMarketData.body.values.slice(0, 20).map(candle => {
      const copy = { ...candle };
      delete copy.isOpen;
      return copy;
    });
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: candlesWithoutOpenFlag } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, 20);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.analysis.statistics.completedCandlesAnalyzed, 20);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 161: Missing genuine volume fields do not block tick activity analysis
  await runTest("Missing genuine volume fields do not block tick activity analysis", async () => {
    const previousMarketData = mockMarketData;
    const candlesWithoutVolume = previousMarketData.body.values.map(candle => {
      const copy = { ...candle };
      delete copy.volume;
      return copy;
    });
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: candlesWithoutVolume } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.analysis.statistics.tickVolumeUsed, true);
      assert.strictEqual(res.body.analysis.statistics.genuineTradedVolumeUsed, false);
      assert.strictEqual(res.body.dataIntegrity.genuineVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 162: Fractional tick activity values are included accurately
  await runTest("Fractional tick activity values are included accurately", async () => {
    const previousMarketData = mockMarketData;
    const fractionalCandles = previousMarketData.body.values.map(candle => ({
      ...candle,
      tickVolume: candle.isOpen === true ? candle.tickVolume : candle.tickVolume + 0.25
    }));
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: fractionalCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.analysis.statistics.totalTickActivity, 2195);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 163: A completed candle's tick activity contributes to the profile total
  await runTest("A completed candle's tick activity contributes to the profile total", async () => {
    const previousMarketData = mockMarketData;
    const changedCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    changedCandles[0].tickVolume = 250;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: changedCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.analysis.statistics.totalTickActivity, 2340);
      assert.strictEqual(res.body.analysis.statistics.completedCandlesAnalyzed, 20);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 164: Null genuine volume fields do not affect tick activity analysis
  await runTest("Null genuine volume fields do not affect tick activity analysis", async () => {
    const previousMarketData = mockMarketData;
    const candlesWithNullVolume = previousMarketData.body.values.map(candle => ({
      ...candle,
      volume: null
    }));
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: candlesWithNullVolume } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.analysis.statistics.totalTickActivity, 2190);
      assert.strictEqual(res.body.dataIntegrity.genuineVolumeUsed, false);
    } finally {
      mockMarketData = previousMarketData;
    }
  });



  // TEST 165: Latest close matches the last completed candle
  await runTest("Latest close matches the last completed candle", async () => {
    const previousMarketData = mockMarketData;
    try {
      const expectedClose = previousMarketData.body.values
        .filter(candle => candle.isOpen !== true)
        .slice(-1)[0].close;
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.analysis.tickActivityProfile.latestClose, expectedClose);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 166: Total tick activity matches the completed candles' source values
  await runTest("Total tick activity matches the completed candles' source values", async () => {
    const previousMarketData = mockMarketData;
    try {
      const expectedTotal = previousMarketData.body.values
        .filter(candle => candle.isOpen !== true)
        .reduce((total, candle) => total + Number(candle.tickVolume), 0);
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.analysis.statistics.totalTickActivity, expectedTotal);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 167: Average tick activity equals total activity divided by profile bins
  await runTest("Average tick activity equals total activity divided by profile bins", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
    assert.strictEqual(res.body.success, true);
    const stats = res.body.analysis.statistics;
    assert.strictEqual(stats.averageTickActivity, stats.totalTickActivity / stats.profileBins);
  });

  // TEST 168: Maximum tick activity matches the highest profile bin
  await runTest("Maximum tick activity matches the highest profile bin", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
    assert.strictEqual(res.body.success, true);
    const bins = res.body.analysis.tickActivityProfile.bins;
    const expectedMaximum = Math.max(...bins.map(bin => bin.tickActivity));
    assert.strictEqual(res.body.analysis.statistics.maximumTickActivity, expectedMaximum);
  });

  // TEST 169: Minimum tick activity matches the lowest profile bin
  await runTest("Minimum tick activity matches the lowest profile bin", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
    assert.strictEqual(res.body.success, true);
    const bins = res.body.analysis.tickActivityProfile.bins;
    const expectedMinimum = Math.min(...bins.map(bin => bin.tickActivity));
    assert.strictEqual(res.body.analysis.statistics.minimumTickActivity, expectedMinimum);
  });



  // TEST 170: A null Biquote response body is handled as unavailable data
  await runTest("A null Biquote response body is handled as unavailable data", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = { status: 200, body: null };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Market data unavailable");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 171: Null Biquote candle values are rejected as malformed provider data
  await runTest("Null Biquote candle values are rejected as malformed provider data", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: null } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.reason, "Provider candle values are malformed");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 172: Non-array Biquote candle values are rejected safely
  await runTest("Non-array Biquote candle values are rejected as malformed provider data", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: { malformed: true } } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.reason, "Provider candle values are malformed");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 173: Lowercase provider freshness labels are rejected
  await runTest("Lowercase provider freshness labels are rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        marketData: { ...previousMarketData.body.marketData, freshness: "fresh" }
      }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.reason, "Market data is stale or unreliable");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 174: A non-boolean market validity flag is rejected
  await runTest("A non-boolean market validity flag is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        marketData: { ...previousMarketData.body.marketData, isValid: "true" }
      }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.reason, "Market data is stale or unreliable");
    } finally {
      mockMarketData = previousMarketData;
    }
  });



  // TEST 175: Missing provider freshness metadata is rejected
  await runTest("Missing provider freshness metadata is rejected", async () => {
    const previousMarketData = mockMarketData;
    const marketData = { ...previousMarketData.body.marketData };
    delete marketData.freshness;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, marketData } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 176: Null provider freshness metadata is rejected
  await runTest("Null provider freshness metadata is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        marketData: { ...previousMarketData.body.marketData, freshness: null }
      }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 177: Missing Biquote data-quality metadata is rejected
  await runTest("Missing Biquote data-quality metadata is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, dataQuality: undefined }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 178: A string missing-candles flag is rejected
  await runTest("A string missing-candles flag is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        dataQuality: { ...previousMarketData.body.dataQuality, hasMissingCandles: "false" }
      }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 179: A null missing-candles flag is rejected
  await runTest("A null missing-candles flag is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        dataQuality: { ...previousMarketData.body.dataQuality, hasMissingCandles: null }
      }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });



  // TEST 180: Unsuccessful provider responses always return NO TRADE
  await runTest("Unsuccessful provider responses always return NO TRADE", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, success: false, error: "Provider unavailable" }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
      assert.strictEqual(res.body.status, "DATA_UNAVAILABLE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 181: Stale market data always returns NO TRADE
  await runTest("Stale market data always returns NO TRADE", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        marketData: { ...previousMarketData.body.marketData, freshness: "STALE" }
      }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 182: Insufficient completed candles always returns NO TRADE
  await runTest("Insufficient completed candles always returns NO TRADE", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, values: previousMarketData.body.values.slice(0, 19) }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
      assert.strictEqual(res.body.status, "INSUFFICIENT_DATA");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 183: Invalid tick activity values never produce a partial analysis
  await runTest("Invalid tick activity values never produce a partial analysis", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[0].tickVolume = 0;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.analysis, undefined);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 184: Invalid candle prices never produce a trading signal
  await runTest("Invalid candle prices never produce a trading signal", async () => {
    const previousMarketData = mockMarketData;
    const invalidCandles = previousMarketData.body.values.map(candle => ({ ...candle }));
    invalidCandles[0].close = invalidCandles[0].high + 1;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, values: invalidCandles } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
      assert.strictEqual(res.body.status, "TICK_ACTIVITY_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.analysis, undefined);
    } finally {
      mockMarketData = previousMarketData;
    }
  });


  // TEST 185: Every supported Biquote Gold and Forex market accepts Tick Activity
  await runTest("Every supported Biquote Gold and Forex market accepts Tick Activity", async () => {
    const symbols = ["XAU/USD", "EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD", "EUR/JPY", "GBP/JPY"];
    for (const symbol of symbols) {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol, interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true, symbol);
      assert.strictEqual(res.body.symbol, symbol);
      assert.strictEqual(res.body.profileType, "tick-activity");
      assert.strictEqual(res.body.source, "Biquote");
    }
  });

  // TEST 186: Every supported Biquote timeframe accepts Tick Activity
  await runTest("Every supported Biquote timeframe accepts Tick Activity", async () => {
    for (const interval of ["1min", "5min", "15min", "1h", "4h"]) {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval, profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true, interval);
      assert.strictEqual(res.body.interval, interval);
      assert.strictEqual(res.body.analysis.tickActivityProfile.bins.length, 24);
    }
  });

  // TEST 187: Genuine volume fields do not change Tick Activity results
  await runTest("Genuine volume fields do not change Tick Activity results", async () => {
    const previousMarketData = mockMarketData;
    try {
      const firstResponse = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, firstResponse);
      assert.strictEqual(firstResponse.body.success, true);
      const alteredValues = previousMarketData.body.values.map((candle, index) => ({
        ...candle,
        volume: index % 2 === 0 ? -999999 : 999999999
      }));
      mockMarketData = { status: 200, body: { ...previousMarketData.body, values: alteredValues } };
      const secondResponse = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, secondResponse);
      assert.strictEqual(secondResponse.body.success, true);
      assert.deepStrictEqual(secondResponse.body.analysis.tickActivityProfile, firstResponse.body.analysis.tickActivityProfile);
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 188: Tick Activity analysis does not mutate provider candle data
  await runTest("Tick Activity analysis does not mutate provider candle data", async () => {
    const originalValues = JSON.stringify(mockMarketData.body.values);
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
    assert.strictEqual(res.body.success, true);
    assert.strictEqual(JSON.stringify(mockMarketData.body.values), originalValues);
  });

  // TEST 189: Biquote Tick Activity requests do not call Binance
  await runTest("Biquote Tick Activity requests do not call Binance", async () => {
    const previousFetch = global.fetch;
    let fetchCalled = false;
    global.fetch = async () => {
      fetchCalled = true;
      throw new Error("Binance fetch must not be used for Biquote markets");
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(fetchCalled, false);
    } finally {
      global.fetch = previousFetch;
    }
  });


  // TEST 190: Binance rejects negative low prices before profile analysis
  await runTest("Binance rejects negative low prices before profile analysis", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][3] = "-1";
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });
    try {
      const res = createResponse();
      await handler({
        method: "GET",
        query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" }
      }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 191: Binance rejects zero low prices before profile analysis
  await runTest("Binance rejects zero low prices before profile analysis", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][3] = "0";
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });
    try {
      const res = createResponse();
      await handler({
        method: "GET",
        query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" }
      }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 192: Binance rejects a null kline row safely
  await runTest("Binance rejects a null kline row safely", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10] = null;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
      assert.strictEqual(res.statusCode, 200);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 193: Binance rejects a non-array kline row safely
  await runTest("Binance rejects a non-array kline row safely", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10] = { open: "100", high: "101" };
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
      assert.strictEqual(res.statusCode, 200);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 194: Binance rejects a kline row with missing required positions
  await runTest("Binance rejects a kline row with missing required positions", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10] = mockCandles[10].slice(0, 6);
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
      assert.strictEqual(res.statusCode, 200);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 195: Binance rejects null required kline values
  await runTest("Binance rejects null required kline values", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = null;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
      assert.strictEqual(res.statusCode, 200);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 196: Binance rejects blank required numeric strings
  await runTest("Binance rejects blank required numeric strings", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][2] = "   ";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
      assert.strictEqual(res.statusCode, 200);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 197: Binance rejects fractional candle opening timestamps
  await runTest("Binance rejects fractional candle opening timestamps", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] += 0.5;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle timestamps");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 198: Binance rejects fractional candle closing timestamps
  await runTest("Binance rejects fractional candle closing timestamps", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] += 0.5;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle timestamps");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 199: Binance rejects negative candle opening timestamps
  await runTest("Binance rejects negative candle opening timestamps", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = -300000;
    mockCandles[10][6] = mockCandles[10][0] + 300000 - 1;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle timestamps");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 200: Binance rejects unsafe-integer opening timestamps
  await runTest("Binance rejects unsafe-integer opening timestamps", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = Number.MAX_SAFE_INTEGER + 1;
    mockCandles[10][6] = mockCandles[10][0] + 300000 - 1;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle timestamps");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 201: Binance rejects unsafe-integer closing timestamps
  await runTest("Binance rejects unsafe-integer closing timestamps", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] = Number.MAX_SAFE_INTEGER + 1;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle timestamps");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 202: Binance rejects non-numeric opening timestamps
  await runTest("Binance rejects non-numeric opening timestamps", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = "not-a-timestamp";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 203: Binance rejects non-numeric closing timestamps
  await runTest("Binance rejects non-numeric closing timestamps", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] = "not-a-timestamp";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 204: Binance rejects NaN opening timestamps
  await runTest("Binance rejects NaN opening timestamps", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = NaN;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 205: Binance rejects infinite closing timestamps
  await runTest("Binance rejects infinite closing timestamps", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] = Infinity;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 206: Binance rejects a null closing timestamp
  await runTest("Binance rejects a null closing timestamp", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] = null;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });



  // TEST 207: Binance rejects non-numeric opening prices
  await runTest("Binance rejects non-numeric opening prices", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = "not-a-price";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 208: Binance rejects NaN high prices
  await runTest("Binance rejects NaN high prices", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][2] = NaN;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 209: Binance rejects infinite low prices
  await runTest("Binance rejects infinite low prices", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][3] = Infinity;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 210: Binance rejects null closing prices
  await runTest("Binance rejects null closing prices", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][4] = null;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 211: Binance rejects non-numeric traded volume
  await runTest("Binance rejects non-numeric traded volume", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][5] = "not-a-volume";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });



  // TEST 212: Binance rejects an opening price above the candle high
  await runTest("Binance rejects an opening price above the candle high", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = String(Number(mockCandles[10][2]) + 1);
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 213: Binance rejects a closing price below the candle low
  await runTest("Binance rejects a closing price below the candle low", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][4] = String(Number(mockCandles[10][3]) - 1);
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 214: Binance rejects a high price below the candle low
  await runTest("Binance rejects a high price below the candle low", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][2] = String(Number(mockCandles[10][3]) - 1);
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 215: Binance rejects an incorrect candle duration
  await runTest("Binance rejects an incorrect candle duration", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] += 1;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid candle duration");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 216: Binance rejects duplicate candle timestamps
  await runTest("Binance rejects duplicate candle timestamps", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = mockCandles[9][0];
    mockCandles[10][6] = mockCandles[10][0] + (5 * 60 * 1000) - 1;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Duplicate or incorrectly ordered candles");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 217: Binance rejects candles that are out of chronological order
  await runTest("Binance rejects candles that are out of chronological order", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = mockCandles[9][0] - (5 * 60 * 1000);
    mockCandles[10][6] = mockCandles[10][0] + (5 * 60 * 1000) - 1;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Duplicate or incorrectly ordered candles");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 218: Binance rejects a non-array response payload
  await runTest("Binance rejects a non-array response payload", async () => {
    global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: createBinanceKlines() }) });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Insufficient Binance candle history");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 219: Binance rejects zero volume in the latest completed candle
  await runTest("Binance rejects zero volume in the latest completed candle", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[mockCandles.length - 1][5] = "0";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Genuine Binance volume unavailable");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 220: Binance rejects infinite traded volume
  await runTest("Binance rejects infinite traded volume", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][5] = Infinity;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 221: Binance rejects NaN traded volume
  await runTest("Binance rejects NaN traded volume", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][5] = NaN;
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });



  // TEST 222: Binance network request failures are handled safely
  await runTest("Binance network request failures are handled safely", async () => {
    global.fetch = async () => {
      throw new Error("Binance network unavailable");
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Profile analysis failed");
      assert.strictEqual(res.body.details, "Binance network unavailable");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 223: Binance JSON parsing failures are handled safely
  await runTest("Binance JSON parsing failures are handled safely", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error("Invalid Binance JSON payload");
      }
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Profile analysis failed");
      assert.strictEqual(res.body.details, "Invalid Binance JSON payload");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 224: A null Binance HTTP response is handled safely
  await runTest("A null Binance HTTP response is handled safely", async () => {
    global.fetch = async () => null;
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Profile analysis failed");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 225: A Binance response without a JSON parser is handled safely
  await runTest("A Binance response without a JSON parser is handled safely", async () => {
    global.fetch = async () => ({ ok: true, status: 200 });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Profile analysis failed");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 226: A null Binance JSON payload is rejected as insufficient history
  await runTest("A null Binance JSON payload is rejected as insufficient history", async () => {
    global.fetch = async () => ({ ok: true, status: 200, json: async () => null });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Insufficient Binance candle history");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 227: Binance rejects a zero opening price
  await runTest("Binance rejects a zero opening price", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = "0";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 228: Binance rejects a zero high price
  await runTest("Binance rejects a zero high price", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][2] = "0";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 229: Binance rejects a zero closing price
  await runTest("Binance rejects a zero closing price", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][4] = "0";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 230: Binance rejects a negative opening price
  await runTest("Binance rejects a negative opening price", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = "-1";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 231: Binance rejects a negative high price
  await runTest("Binance rejects a negative high price", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][2] = "-1";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });



  // TEST 232: Binance rejects a negative closing price
  await runTest("Binance rejects a negative closing price", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][4] = "-1";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 233: Binance accepts an opening price equal to the candle low
  await runTest("Binance accepts an opening price equal to the candle low", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = mockCandles[10][3];
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 234: Binance accepts a closing price equal to the candle high
  await runTest("Binance accepts a closing price equal to the candle high", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][4] = mockCandles[10][2];
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 235: Binance accepts a candle opening at its high and closing at its low
  await runTest("Binance accepts a candle opening at its high and closing at its low", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = mockCandles[10][2];
    mockCandles[10][4] = mockCandles[10][3];
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 236: Binance accepts a candle opening at its low and closing at its high
  await runTest("Binance accepts a candle opening at its low and closing at its high", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = mockCandles[10][3];
    mockCandles[10][4] = mockCandles[10][2];
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
    } finally {
      global.fetch = originalFetch;
    }
  });



  // TEST 237: Binance rejects an opening price below the candle low
  await runTest("Binance rejects an opening price below the candle low", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = String(Number(mockCandles[10][3]) - 1);
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 238: Binance rejects a closing price above the candle high
  await runTest("Binance rejects a closing price above the candle high", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][4] = String(Number(mockCandles[10][2]) + 1);
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance OHLC data");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 239: Binance accepts a flat candle with identical positive OHLC prices
  await runTest("Binance accepts a flat candle with identical positive OHLC prices", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = "100";
    mockCandles[10][2] = "100";
    mockCandles[10][3] = "100";
    mockCandles[10][4] = "100";
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 240: Binance accepts numeric OHLC values without string conversion
  await runTest("Binance accepts numeric OHLC values", async () => {
    const mockCandles = createBinanceKlines();
    for (const index of [1, 2, 3, 4]) {
      mockCandles[10][index] = Number(mockCandles[10][index]);
    }
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 241: Binance accepts whitespace-padded numeric OHLC strings
  await runTest("Binance accepts whitespace-padded numeric OHLC strings", async () => {
    const mockCandles = createBinanceKlines();
    for (const index of [1, 2, 3, 4]) {
      mockCandles[10][index] = " " + mockCandles[10][index] + " ";
    }
    global.fetch = async () => ({ ok: true, status: 200, json: async () => mockCandles });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 242: Binance supports the one-minute public timeframe
  await runTest("Binance accepts the one-minute timeframe", async () => {
    const intervalMs = 60 * 1000;
    const now = Date.now();
    const currentInterval = Math.floor(now / intervalMs) * intervalMs;
    const startTime = currentInterval - (30 * intervalMs);
    const mockCandles = Array.from({ length: 30 }, (_, i) => {
      const openTime = startTime + (i * intervalMs);
      const open = 100 + (i * 0.1);
      return [openTime, String(open), String(open + 1), String(open - 1), String(open + 0.5), String(10 + i), openTime + intervalMs - 1];
    });
    global.fetch = async url => {
      assert.ok(url.includes("interval=1m"));
      return { ok: true, status: 200, json: async () => mockCandles };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "1min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.interval, "1m");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 243: Binance supports the fifteen-minute public timeframe
  await runTest("Binance accepts the fifteen-minute timeframe", async () => {
    const intervalMs = 15 * 60 * 1000;
    const now = Date.now();
    const currentInterval = Math.floor(now / intervalMs) * intervalMs;
    const startTime = currentInterval - (30 * intervalMs);
    const mockCandles = Array.from({ length: 30 }, (_, i) => {
      const openTime = startTime + (i * intervalMs);
      const open = 100 + (i * 0.1);
      return [openTime, String(open), String(open + 1), String(open - 1), String(open + 0.5), String(10 + i), openTime + intervalMs - 1];
    });
    global.fetch = async url => {
      assert.ok(url.includes("interval=15m"));
      return { ok: true, status: 200, json: async () => mockCandles };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "15min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.interval, "15m");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 244: Binance supports the one-hour public timeframe
  await runTest("Binance accepts the one-hour timeframe", async () => {
    const intervalMs = 60 * 60 * 1000;
    const now = Date.now();
    const currentInterval = Math.floor(now / intervalMs) * intervalMs;
    const startTime = currentInterval - (30 * intervalMs);
    const mockCandles = Array.from({ length: 30 }, (_, i) => {
      const openTime = startTime + (i * intervalMs);
      const open = 100 + (i * 0.1);
      return [openTime, String(open), String(open + 1), String(open - 1), String(open + 0.5), String(10 + i), openTime + intervalMs - 1];
    });
    global.fetch = async url => {
      assert.ok(url.includes("interval=1h"));
      return { ok: true, status: 200, json: async () => mockCandles };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "1h", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.interval, "1h");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 245: Binance supports the four-hour public timeframe
  await runTest("Binance accepts the four-hour timeframe", async () => {
    const intervalMs = 4 * 60 * 60 * 1000;
    const now = Date.now();
    const currentInterval = Math.floor(now / intervalMs) * intervalMs;
    const startTime = currentInterval - (30 * intervalMs);
    const mockCandles = Array.from({ length: 30 }, (_, i) => {
      const openTime = startTime + (i * intervalMs);
      const open = 100 + (i * 0.1);
      return [openTime, String(open), String(open + 1), String(open - 1), String(open + 0.5), String(10 + i), openTime + intervalMs - 1];
    });
    global.fetch = async url => {
      assert.ok(url.includes("interval=4h"));
      return { ok: true, status: 200, json: async () => mockCandles };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "4h", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.interval, "4h");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 246: Non-canonical Binance timeframe aliases are rejected by the public API
  await runTest("Binance rejects the non-canonical one-minute alias", async () => {
    let fetchCalled = false;
    global.fetch = async () => {
      fetchCalled = true;
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "1m", profileType: "volume" } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Unsupported timeframe");
      assert.strictEqual(fetchCalled, false);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 247: Binance accepts the direct BTCUSDT symbol alias
  await runTest("Binance accepts the direct BTCUSDT symbol alias", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=BTCUSDT"));
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTCUSDT", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "BTCUSDT");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 248: Binance accepts the direct ETHUSDT symbol alias
  await runTest("Binance accepts the direct ETHUSDT symbol alias", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=ETHUSDT"));
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "ETHUSDT", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "ETHUSDT");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 249: Binance symbol normalization ignores separators
  await runTest("Binance normalizes a hyphenated BTC-USDT symbol", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=BTCUSDT"));
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC-USDT", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "BTCUSDT");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 250: Binance symbol input is trimmed before normalization
  await runTest("Binance trims whitespace around the market symbol", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=BTCUSDT"));
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "  BTC/USD  ", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "BTCUSDT");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 251: Binance timeframe input is trimmed and case-normalized
  await runTest("Binance normalizes uppercase whitespace-padded timeframe input", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("interval=5m"));
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: " 5MIN ", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.interval, "5m");
    } finally {
      global.fetch = originalFetch;
    }
  });



  // TEST 252: Binance rejects the non-canonical five-minute alias
  await runTest("Binance rejects the non-canonical five-minute alias", async () => {
    let fetchCalled = false;
    global.fetch = async () => {
      fetchCalled = true;
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5m", profileType: "volume" } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Unsupported timeframe");
      assert.strictEqual(fetchCalled, false);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 253: Binance rejects the non-canonical fifteen-minute alias
  await runTest("Binance rejects the non-canonical fifteen-minute alias", async () => {
    let fetchCalled = false;
    global.fetch = async () => {
      fetchCalled = true;
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "15m", profileType: "volume" } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Unsupported timeframe");
      assert.strictEqual(fetchCalled, false);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 254: Binance rejects the non-canonical one-hour alias
  await runTest("Binance rejects the non-canonical one-hour alias", async () => {
    let fetchCalled = false;
    global.fetch = async () => {
      fetchCalled = true;
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "1hr", profileType: "volume" } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Unsupported timeframe");
      assert.strictEqual(fetchCalled, false);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 255: Binance rejects the non-canonical four-hour abbreviation
  await runTest("Binance rejects the non-canonical four-hour abbreviation", async () => {
    let fetchCalled = false;
    global.fetch = async () => {
      fetchCalled = true;
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "4hr", profileType: "volume" } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Unsupported timeframe");
      assert.strictEqual(fetchCalled, false);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 256: Binance rejects the non-canonical four-hour word alias
  await runTest("Binance rejects the non-canonical four-hour word alias", async () => {
    let fetchCalled = false;
    global.fetch = async () => {
      fetchCalled = true;
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "4hour", profileType: "volume" } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Unsupported timeframe");
      assert.strictEqual(fetchCalled, false);
    } finally {
      global.fetch = originalFetch;
    }
  });



  // TEST 257: Binance normalizes a lowercase BTCUSDT symbol
  await runTest("Binance normalizes a lowercase BTCUSDT symbol", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=BTCUSDT"));
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "btcusdt", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "BTCUSDT");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 258: Binance normalizes a lowercase ETHUSD symbol
  await runTest("Binance normalizes a lowercase ETHUSD symbol", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=ETHUSDT"));
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "ethusd", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "ETHUSDT");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 259: Binance normalizes a mixed-case BTC-USDT symbol
  await runTest("Binance normalizes a mixed-case BTC-USDT symbol", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=BTCUSDT"));
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BtC-uSdT", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "BTCUSDT");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 260: Binance public API rejects the non-canonical one-hour word alias
  await runTest("Binance rejects the non-canonical one-hour word alias", async () => {
    let fetchCalled = false;
    global.fetch = async () => {
      fetchCalled = true;
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "1hour", profileType: "volume" } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Unsupported timeframe");
      assert.strictEqual(fetchCalled, false);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 261: Binance normalizes uppercase one-hour timeframe input
  await runTest("Binance normalizes uppercase one-hour timeframe input", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("interval=1h"));
      return { ok: true, status: 200, json: async () => createBinanceKlines(60 * 60 * 1000) };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "1H", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.interval, "1h");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 262: Numeric market symbols are rejected before provider access
  await runTest("Numeric market symbols are rejected", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: 12345, interval: "5min", profileType: "volume" } }, res);
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error, "Invalid market symbol");
  });

  // TEST 263: Numeric timeframes are rejected before provider access
  await runTest("Numeric timeframes are rejected", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "XAU/USD", interval: 5, profileType: "tick-activity" } }, res);
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error, "Invalid timeframe");
  });

  // TEST 264: Whitespace-only market symbols are rejected
  await runTest("Whitespace-only market symbols are rejected", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "   ", interval: "5min", profileType: "volume" } }, res);
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error, "Invalid market symbol");
  });

  // TEST 265: Whitespace-only timeframes are rejected
  await runTest("Whitespace-only timeframes are rejected", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "   ", profileType: "volume" } }, res);
    assert.strictEqual(res.statusCode, 400);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.error, "Invalid timeframe");
  });

  // TEST 266: Padded uppercase Volume profile type is normalized
  await runTest("Padded uppercase Volume profile type is normalized", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "  VOLUME  " } }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
    assert.strictEqual(res.body.volumeField, "volume");
    assert.strictEqual(res.body.tickVolumeUsed, false);
  });

  // TEST 267: A zero-volume unfinished Binance candle does not invalidate completed history
  await runTest("A zero-volume unfinished Binance candle is excluded from volume validation", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = 1766920313000;
    Date.now = () => fixedNow;
    const mockCandles = createBinanceKlines(intervalMs);
    const currentInterval = Math.floor(fixedNow / intervalMs) * intervalMs;

    // Move the entire fixture forward by one interval so all 30
    // candles remain continuous and the final candle is the live one.
    for (const candle of mockCandles) {
      candle[0] += intervalMs;
      candle[6] += intervalMs;
    }

    const liveCandle = mockCandles[mockCandles.length - 1];
    assert.strictEqual(liveCandle[0], currentInterval);
    assert.strictEqual(
      liveCandle[6],
      currentInterval + intervalMs - 1
    );
    liveCandle[5] = "0";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 29);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 268: Binance profile analysis excludes the unfinished current candle
  await runTest("Binance excludes the unfinished current candle from profile analysis", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = 1766920313000;
    Date.now = () => fixedNow;
    const mockCandles = createBinanceKlines(intervalMs);
    const currentInterval = Math.floor(fixedNow / intervalMs) * intervalMs;

    // Move the entire fixture forward by one interval so all 30
    // candles remain continuous and the final candle is the live one.
    for (const candle of mockCandles) {
      candle[0] += intervalMs;
      candle[6] += intervalMs;
    }

    const liveCandle = mockCandles[mockCandles.length - 1];
    assert.strictEqual(liveCandle[0], currentInterval);
    assert.strictEqual(
      liveCandle[6],
      currentInterval + intervalMs - 1
    );

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, 29);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 29);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 269: The API applies both default query parameters when query is absent
  await runTest("Absent query parameters use the default market and timeframe", async () => {
    const res = createResponse();
    await handler({ method: "GET" }, res);
    assert.strictEqual(res.body.symbol, "XAU/USD");
    assert.strictEqual(res.body.interval, "5min");
    assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
  });

  // TEST 270: An explicitly undefined query object safely uses defaults
  await runTest("An undefined query object safely uses API defaults", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: undefined }, res);
    assert.strictEqual(res.body.symbol, "XAU/USD");
    assert.strictEqual(res.body.interval, "5min");
    assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
  });

  // TEST 271: A null query object safely uses defaults
  await runTest("A null query object safely uses API defaults", async () => {
    const res = createResponse();
    await handler({ method: "GET", query: null }, res);
    assert.strictEqual(res.body.symbol, "XAU/USD");
    assert.strictEqual(res.body.interval, "5min");
    assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
  });



  // TEST 272: Exactly 20 completed Binance candles plus one live candle are sufficient
  await runTest("Exactly 20 completed Binance candles are sufficient when one live candle is present", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = 1766920313000;
    Date.now = () => fixedNow;
    const allCandles = createBinanceKlines(intervalMs);
    const currentInterval = Math.floor(fixedNow / intervalMs) * intervalMs;

    for (const candle of allCandles) {
      candle[0] += intervalMs;
      candle[6] += intervalMs;
    }

    const mockCandles = allCandles.slice(-21);
    assert.strictEqual(mockCandles.length, 21);
    assert.strictEqual(mockCandles[19][0], currentInterval - intervalMs);
    assert.strictEqual(mockCandles[20][0], currentInterval);

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, 20);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 273: Binance rejects raw history below its 21-candle minimum
  await runTest("Binance rejects fewer than 21 raw candles before profile analysis", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = 1766920313000;
    Date.now = () => fixedNow;
    const allCandles = createBinanceKlines(intervalMs);
    const currentInterval = Math.floor(fixedNow / intervalMs) * intervalMs;

    for (const candle of allCandles) {
      candle[0] += intervalMs;
      candle[6] += intervalMs;
    }

    const mockCandles = allCandles.slice(-20);
    assert.strictEqual(mockCandles.length, 20);
    assert.strictEqual(mockCandles[mockCandles.length - 1][0], currentInterval);

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Insufficient Binance candle history");
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 274: Zero volume in any completed Binance candle invalidates genuine volume history
  await runTest("Binance rejects zero volume in an earlier completed candle", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = 1766920313000;
    Date.now = () => fixedNow;
    const mockCandles = createBinanceKlines(intervalMs);
    const currentInterval = Math.floor(fixedNow / intervalMs) * intervalMs;

    for (const candle of mockCandles) {
      candle[0] += intervalMs;
      candle[6] += intervalMs;
    }

    assert.strictEqual(mockCandles[mockCandles.length - 1][0], currentInterval);
    mockCandles[2][5] = "0";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Genuine Binance volume unavailable");
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 275: Negative volume in a completed Binance candle is rejected
  await runTest("Binance rejects negative volume in a completed candle", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = 1766920313000;
    Date.now = () => fixedNow;
    const mockCandles = createBinanceKlines(intervalMs);

    for (const candle of mockCandles) {
      candle[0] += intervalMs;
      candle[6] += intervalMs;
    }

    mockCandles[5][5] = "-1";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Genuine Binance volume unavailable");
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 276: A very small positive volume remains valid genuine Binance volume
  await runTest("Binance accepts a very small positive volume in completed history", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = 1766920313000;
    Date.now = () => fixedNow;
    const mockCandles = createBinanceKlines(intervalMs);

    for (const candle of mockCandles) {
      candle[0] += intervalMs;
      candle[6] += intervalMs;
    }

    mockCandles[0][5] = "0.00000001";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 29);
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });


  // TEST 277: A candle whose close time equals now is still unfinished
  await runTest("Binance excludes a candle whose close timestamp equals the current time", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const currentInterval = Math.floor(1766920313000 / intervalMs) * intervalMs;
    const fixedNow = currentInterval - 1;

    // Build the candle series at the interval boundary so its final close
    // naturally equals fixedNow, then move the API clock back to that close.
    Date.now = () => currentInterval;
    const mockCandles = createBinanceKlines(intervalMs);
    Date.now = () => fixedNow;

    assert.strictEqual(mockCandles[mockCandles.length - 1][6], fixedNow);

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, 29);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 278: Binance accepts data exactly at its two-interval staleness limit
  await runTest("Binance accepts completed market data exactly at the two-interval age limit", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = Math.floor(1766920313000 / intervalMs) * intervalMs;
    Date.now = () => fixedNow;
    const mockCandles = createBinanceKlines(intervalMs);

    for (const candle of mockCandles) {
      candle[0] -= intervalMs * 2;
      candle[6] -= intervalMs * 2;
    }

    assert.strictEqual(
      fixedNow - (mockCandles[mockCandles.length - 1][6] + 1),
      intervalMs * 2
    );

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 30);
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 279: Binance rejects data one millisecond beyond its staleness limit
  await runTest("Binance rejects completed market data one millisecond beyond the two-interval age limit", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = Math.floor(1766920313000 / intervalMs) * intervalMs;
    Date.now = () => fixedNow;
    const mockCandles = createBinanceKlines(intervalMs);

    for (const candle of mockCandles) {
      candle[0] -= (intervalMs * 2) + 1;
      candle[6] -= (intervalMs * 2) + 1;
    }

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Binance market data is stale");
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 280: Binance accepts a candle opening exactly 60 seconds ahead
  await runTest("Binance accepts a candle opening exactly 60 seconds ahead of the local clock", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = Math.floor(1766920313000 / intervalMs) * intervalMs;
    Date.now = () => fixedNow;
    const mockCandles = createBinanceKlines(intervalMs);

    for (const candle of mockCandles) {
      candle[0] += intervalMs + 60000;
      candle[6] += intervalMs + 60000;
    }

    assert.strictEqual(
      mockCandles[mockCandles.length - 1][0],
      fixedNow + 60000
    );

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 28);
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 281: Binance rejects a candle opening 60,001 milliseconds ahead
  await runTest("Binance rejects a candle opening 60,001 milliseconds ahead of the local clock", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = Math.floor(1766920313000 / intervalMs) * intervalMs;
    Date.now = () => fixedNow;
    const mockCandles = createBinanceKlines(intervalMs);

    for (const candle of mockCandles) {
      candle[0] += intervalMs + 60001;
      candle[6] += intervalMs + 60001;
    }

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Future candle timestamp detected");
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 282: A candle closing one millisecond before now is completed
  await runTest("Binance includes a candle whose close timestamp is one millisecond before the current time", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = Math.floor(1766920313000 / intervalMs) * intervalMs;
    Date.now = () => fixedNow;
    const mockCandles = createBinanceKlines(intervalMs);

    assert.strictEqual(
      mockCandles[mockCandles.length - 1][6],
      fixedNow - 1
    );

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 30);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });

  // TEST 283: A gap in Binance candle history is rejected
  await runTest("Binance rejects a missing interval in otherwise valid candle history", async () => {
    const originalDateNow = Date.now;
    const intervalMs = 5 * 60 * 1000;
    const fixedNow = 1766920313000;
    Date.now = () => fixedNow;
    const mockCandles = createBinanceKlines(intervalMs);

    // Skip one interval at candle 10 while preserving its valid duration.
    mockCandles[10][0] += intervalMs;
    mockCandles[10][6] += intervalMs;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Missing Binance candles detected");
    } finally {
      global.fetch = originalFetch;
      Date.now = originalDateNow;
    }
  });


  // TEST 284: A non-array row in Binance candle history is rejected
  await runTest("Binance rejects a non-array candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10] = null;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 285: A Binance candle row missing a required field is rejected
  await runTest("Binance rejects a candle row shorter than the required kline structure", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10] = mockCandles[10].slice(0, 6);

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 286: A blank required Binance kline value is rejected
  await runTest("Binance rejects a blank required value inside a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][5] = "   ";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 287: An undefined required Binance kline value is rejected
  await runTest("Binance rejects an undefined required timestamp inside a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] = undefined;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 288: A non-successful Binance HTTP response is rejected cleanly
  await runTest("Binance reports unavailable market data when its HTTP response is not successful", async () => {
    global.fetch = async () => ({
      ok: false,
      status: 503,
      json: async () => ({ message: "Service unavailable" })
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Binance market data unavailable");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 289: A null opening timestamp in Binance history is rejected
  await runTest("Binance rejects a null opening timestamp inside a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = null;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 290: A null opening price in Binance history is rejected
  await runTest("Binance rejects a null opening price inside a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = null;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 291: A null high price in Binance history is rejected
  await runTest("Binance rejects a null high price inside a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][2] = null;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 292: A null low price in Binance history is rejected
  await runTest("Binance rejects a null low price inside a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][3] = null;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 293: A null traded volume in Binance history is rejected
  await runTest("Binance rejects a null traded volume inside a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][5] = null;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 294: Boolean required Binance values are rejected
  await runTest("Binance rejects a boolean required candle value", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][5] = true;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 295: Object required Binance values are rejected
  await runTest("Binance rejects an object in a required candle field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = { price: "100" };

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 296: Array required Binance values are rejected
  await runTest("Binance rejects an array in a required candle field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = [mockCandles[10][0]];

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 297: Symbol required Binance values are rejected
  await runTest("Binance rejects a symbol in a required candle field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] = Symbol("close-time");

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 298: Empty required Binance values are rejected
  await runTest("Binance rejects an empty string in a required candle field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][4] = "";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 299: A non-finite NaN opening price is rejected
  await runTest("Binance rejects a NaN opening price in a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = NaN;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 300: A non-finite infinite high price is rejected
  await runTest("Binance rejects a infinite high price in a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][2] = Infinity;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 301: A non-finite NaN low price is rejected
  await runTest("Binance rejects a NaN low price in a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][3] = NaN;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 302: A non-finite infinite closing price is rejected
  await runTest("Binance rejects a infinite closing price in a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][4] = Infinity;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 303: A non-finite infinite opening timestamp is rejected
  await runTest("Binance rejects a infinite opening timestamp in a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = Infinity;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 304: A NaN traded volume is rejected during Binance candle validation
  await runTest("Binance rejects a NaN traded volume in a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][5] = NaN;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 305: An infinite traded volume is rejected during Binance candle validation
  await runTest("Binance rejects an infinite traded volume in a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][5] = Infinity;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 306: A NaN closing timestamp is rejected during Binance candle validation
  await runTest("Binance rejects a NaN closing timestamp in a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] = NaN;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 307: An infinite closing timestamp is rejected during Binance candle validation
  await runTest("Binance rejects an infinite closing timestamp in a candle row", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] = Infinity;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 308: A numeric string that converts to infinite volume is rejected
  await runTest("Binance rejects an infinite numeric-string traded volume", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][5] = "Infinity";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 309: A NaN numeric string in the Binance opening price field is rejected
  await runTest("Binance rejects a NaN numeric string in the opening price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = "NaN";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 310: A NaN numeric string in the Binance high price field is rejected
  await runTest("Binance rejects a NaN numeric string in the high price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][2] = "NaN";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 311: A NaN numeric string in the Binance low price field is rejected
  await runTest("Binance rejects a NaN numeric string in the low price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][3] = "NaN";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 312: A NaN numeric string in the Binance closing price field is rejected
  await runTest("Binance rejects a NaN numeric string in the closing price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][4] = "NaN";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 313: A NaN numeric string in the Binance opening timestamp field is rejected
  await runTest("Binance rejects a NaN numeric string in the opening timestamp field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = "NaN";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 314: An infinite numeric string in the Binance opening price field is rejected
  await runTest("Binance rejects an infinite numeric string in the opening price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = "Infinity";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 315: An infinite numeric string in the Binance high price field is rejected
  await runTest("Binance rejects an infinite numeric string in the high price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][2] = "Infinity";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 316: An infinite numeric string in the Binance low price field is rejected
  await runTest("Binance rejects an infinite numeric string in the low price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][3] = "Infinity";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 317: An infinite numeric string in the Binance closing price field is rejected
  await runTest("Binance rejects an infinite numeric string in the closing price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][4] = "Infinity";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 318: An infinite numeric string in the Binance closing timestamp field is rejected
  await runTest("Binance rejects an infinite numeric string in the closing timestamp field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] = "Infinity";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 319: A numeric string that overflows to Infinity is rejected in the Binance opening price field
  await runTest("Binance rejects an overflowing exponent numeric string in the opening price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][1] = "1e309";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 320: A numeric string that overflows to Infinity is rejected in the Binance high price field
  await runTest("Binance rejects an overflowing exponent numeric string in the high price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][2] = "1e309";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 321: A numeric string that overflows to Infinity is rejected in the Binance low price field
  await runTest("Binance rejects an overflowing exponent numeric string in the low price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][3] = "1e309";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 322: A numeric string that overflows to Infinity is rejected in the Binance closing price field
  await runTest("Binance rejects an overflowing exponent numeric string in the closing price field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][4] = "1e309";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 323: A numeric string that overflows to Infinity is rejected in the Binance opening timestamp field
  await runTest("Binance rejects an overflowing exponent numeric string in the opening timestamp field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = "1e309";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 324: Binance rejects an overflowing exponent numeric string in the traded volume field
  await runTest("Binance rejects an overflowing exponent numeric string in the traded volume field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][5] = "1e309";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 325: Binance rejects an overflowing exponent numeric string in the closing timestamp field
  await runTest("Binance rejects an overflowing exponent numeric string in the closing timestamp field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] = "1e309";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle values");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 326: Binance rejects an unsafe-integer numeric string in the opening timestamp field
  await runTest("Binance rejects an unsafe-integer numeric string in the opening timestamp field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][0] = "9007199254740992";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle timestamps");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 327: Binance rejects an unsafe-integer numeric string in the closing timestamp field
  await runTest("Binance rejects an unsafe-integer numeric string in the closing timestamp field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][6] = "9007199254740992";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Invalid Binance candle timestamps");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 328: Binance rejects an underflowing exponent numeric string in the traded volume field
  await runTest("Binance rejects an underflowing exponent numeric string in the traded volume field", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][5] = "1e-9999";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Genuine Binance volume unavailable");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 329: Optional Binance metadata does not invalidate required candle data
  await runTest("Binance accepts valid required candle data with missing optional Binance metadata fields", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles.forEach(candle => { candle.length = 7; });

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Binance Spot");
      assert.strictEqual(res.body.dataIntegrity.genuineVolumeUsed, true);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 330: Optional Binance metadata does not invalidate required candle data
  await runTest("Binance accepts valid required candle data with null optional quote-asset volume metadata", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][7] = null;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Binance Spot");
      assert.strictEqual(res.body.dataIntegrity.genuineVolumeUsed, true);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 331: Optional Binance metadata does not invalidate required candle data
  await runTest("Binance accepts valid required candle data with non-numeric optional trade-count metadata", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][8] = "not-a-trade-count";

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Binance Spot");
      assert.strictEqual(res.body.dataIntegrity.genuineVolumeUsed, true);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 332: Optional Binance metadata does not invalidate required candle data
  await runTest("Binance accepts valid required candle data with negative optional taker-buy base-volume metadata", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][9] = -1;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Binance Spot");
      assert.strictEqual(res.body.dataIntegrity.genuineVolumeUsed, true);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 333: Optional Binance metadata does not invalidate required candle data
  await runTest("Binance accepts valid required candle data with infinite optional taker-buy quote-volume metadata", async () => {
    const mockCandles = createBinanceKlines();
    mockCandles[10][10] = Infinity;

    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });

    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Binance Spot");
      assert.strictEqual(res.body.dataIntegrity.genuineVolumeUsed, true);
    } finally {
      global.fetch = originalFetch;
    }
  });



  // TEST 334: Binance requests market data without using a cached response
  await runTest("Binance market-data requests explicitly disable caching", async () => {
    global.fetch = async (url, options) => {
      assert.ok(url.includes("/api/v3/klines"));
      assert.strictEqual(options.cache, "no-store");
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 335: Binance requests a bounded set of 30 klines
  await runTest("Binance requests exactly 30 candles for profile analysis", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("limit=30"));
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, 30);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 30);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 336: Binance volume profile exposes valid POC and Value Area results
  await runTest("Binance volume profile exposes finite POC and Value Area prices", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      assert.ok(Number.isFinite(profile.poc.price));
      assert.ok(Number.isFinite(profile.valueArea.vah));
      assert.ok(Number.isFinite(profile.valueArea.val));
      assert.ok(profile.valueArea.vah >= profile.valueArea.val);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 337: An unfinished latest Binance candle is excluded from analysis
  await runTest("Binance excludes the currently forming candle from profile analysis", async () => {
    const intervalMs = 5 * 60 * 1000;
    const mockCandles = createBinanceKlines(intervalMs).map(candle => {
      const shifted = [...candle];
      shifted[0] += intervalMs;
      shifted[6] += intervalMs;
      return shifted;
    });
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => mockCandles
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, 29);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 29);
      assert.strictEqual(res.body.analysis.statistics.candlesAnalyzed, 29);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 338: Binance volume profile response identifies its volume methodology
  await runTest("Binance volume profile response identifies genuine base-asset volume", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.volumeType, "Genuine traded base-asset volume");
      assert.strictEqual(res.body.dataIntegrity.genuineVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
    } finally {
      global.fetch = originalFetch;
    }
  });




  // TEST 339: Binance rejects a top-level object instead of a kline array
  await runTest("Binance rejects a non-array top-level market-data response", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({ data: createBinanceKlines() })
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "CRYPTO_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Insufficient Binance candle history");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 340: Binance rejects a null top-level market-data response
  await runTest("Binance rejects a null top-level market-data response", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => null
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "CRYPTO_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Insufficient Binance candle history");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 341: Binance rate limiting is reported as unavailable market data
  await runTest("Binance HTTP 429 rate limiting is handled as unavailable market data", async () => {
    global.fetch = async () => ({
      ok: false,
      status: 429,
      json: async () => ({})
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "CRYPTO_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Binance market data unavailable");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 342: A rejected Binance network request is contained by the API handler
  await runTest("Binance network request failures are returned as a controlled API error", async () => {
    global.fetch = async () => {
      throw new Error("Simulated Binance network failure");
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.statusCode, 500);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Profile analysis failed");
      assert.strictEqual(res.body.details, "Simulated Binance network failure");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 343: Binance JSON parsing failures are contained by the API handler
  await runTest("Binance JSON parsing failures are returned as a controlled API error", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new Error("Simulated invalid Binance JSON");
      }
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.statusCode, 500);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.error, "Profile analysis failed");
      assert.strictEqual(res.body.details, "Simulated invalid Binance JSON");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 344: Biquote Volume Profile succeeds when provider-reported volume is positive
  await runTest("Biquote Volume Profile succeeds with positive provider-reported volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.status, undefined);
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 345: Successful Biquote Volume Profile identifies its source and module
  await runTest("Successful Biquote Volume Profile identifies its source and module", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.module, "VOLUME PROFILE ENGINE");
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.source, "Biquote");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 346: Biquote Volume Profile reports provider volume rather than tick activity
  await runTest("Biquote Volume Profile identifies provider volume and excludes tick volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.analysis.methodology.tickVolumeUsed, false);
      assert.strictEqual(res.body.analysis.methodology.source, "Candle OHLCV volume");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 347: Biquote Volume Profile excludes the live candle from analysis
  await runTest("Biquote Volume Profile excludes the unfinished live candle from analysis", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, 21);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 348: Biquote Volume Profile does not issue a directional trading signal
  await runTest("Biquote Volume Profile success remains informational and returns NO TRADE", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 349: Biquote Volume Profile rejects a missing genuine-volume field
  await runTest("Biquote Volume Profile rejects candles with a missing genuine-volume field", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => {
      const copy = { ...candle, volume: 10 + index };
      if (index === 0) delete copy.volume;
      return copy;
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid OHLC or volume data");
      assert.strictEqual(res.body.tickVolumeUsed, false);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 350: Biquote Volume Profile rejects blank genuine-volume values
  await runTest("Biquote Volume Profile rejects blank genuine-volume values", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: index === 0 ? "   " : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid OHLC or volume data");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 351: Biquote Volume Profile rejects non-numeric genuine-volume values
  await runTest("Biquote Volume Profile rejects non-numeric genuine-volume values", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: index === 0 ? "not-a-number" : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid OHLC or volume data");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 352: Biquote Volume Profile rejects negative genuine volume
  await runTest("Biquote Volume Profile rejects negative genuine volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: index === 0 ? -1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid OHLC or volume data");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 353: Biquote Volume Profile rejects aggregate volume overflow
  await runTest("Biquote Volume Profile rejects aggregate genuine-volume overflow", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map(candle => ({
      ...candle,
      volume: Number.MAX_VALUE
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Aggregate volume exceeds the supported numeric range");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 354: Biquote Volume Profile rejects zero genuine volume
  await runTest("Biquote Volume Profile rejects zero genuine volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: index === 0 ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Genuine positive volume data is unavailable");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 355: Biquote Volume Profile rejects NaN genuine volume
  await runTest("Biquote Volume Profile rejects NaN genuine volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: index === 0 ? NaN : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid OHLC or volume data");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 356: Biquote Volume Profile rejects infinite genuine volume
  await runTest("Biquote Volume Profile rejects infinite genuine volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: index === 0 ? Infinity : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid OHLC or volume data");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 357: Biquote Volume Profile rejects null genuine volume
  await runTest("Biquote Volume Profile rejects null genuine volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: index === 0 ? null : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid OHLC or volume data");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 358: Biquote Volume Profile rejects boolean genuine volume
  await runTest("Biquote Volume Profile rejects boolean genuine volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: index === 0 ? true : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid OHLC or volume data");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 359: Numeric-string genuine volume is accepted by Biquote Volume Profile
  await runTest("Biquote Volume Profile accepts positive numeric-string genuine volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: String(10 + index)
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 360: Whitespace-padded numeric genuine volume is normalized safely
  await runTest("Biquote Volume Profile accepts whitespace-padded numeric genuine volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: `  ${10 + index}  `
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 361: Fractional positive genuine volume is accepted
  await runTest("Biquote Volume Profile accepts fractional positive genuine volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: 0.25 + (index / 10)
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.ok(Number.isFinite(res.body.analysis.statistics.totalVolume));
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 362: Volume Profile statistics count only completed Biquote candles
  await runTest("Biquote Volume Profile statistics count only completed candles", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.analysis.statistics.candlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, 20);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, 21);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 363: Profile total volume matches the sum of completed-candle volumes
  await runTest("Biquote Volume Profile total volume matches completed-candle genuine volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const expectedTotal = mockMarketData.body.values
        .filter(candle => candle.isOpen !== true)
        .reduce((sum, candle) => sum + Number(candle.volume), 0);
      const actualTotal = res.body.analysis.statistics.totalVolume;
      assert.ok(Number.isFinite(actualTotal));
      assert.ok(Math.abs(actualTotal - expectedTotal) <= 1e-9);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 364: Volume Profile exposes exactly 24 valid price bins
  await runTest("Biquote Volume Profile returns 24 finite ordered price bins", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const bins = res.body.analysis.volumeProfile.bins;
      assert.strictEqual(bins.length, 24);
      bins.forEach((bin, index) => {
        assert.strictEqual(bin.index, index);
        assert.ok(Number.isFinite(bin.low) && Number.isFinite(bin.high) && Number.isFinite(bin.midpoint));
        assert.ok(bin.high > bin.low);
        assert.ok(bin.midpoint > bin.low && bin.midpoint < bin.high);
        if (index > 0) assert.ok(Math.abs(bin.low - bins[index - 1].high) <= 1e-9);
      });
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 365: Every profile bin has finite non-negative volume
  await runTest("Biquote Volume Profile bins contain only finite non-negative volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      for (const bin of res.body.analysis.volumeProfile.bins) {
        assert.ok(Number.isFinite(bin.volume));
        assert.ok(bin.volume >= 0);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 366: POC index identifies a maximum-volume bin and matching POC data
  await runTest("Biquote Volume Profile POC matches a maximum-volume profile bin", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const analysis = res.body.analysis;
      const bins = analysis.volumeProfile.bins;
      const pocIndex = analysis.statistics.pocIndex;
      assert.ok(Number.isInteger(pocIndex) && pocIndex >= 0 && pocIndex < bins.length);
      const pocBin = bins[pocIndex];
      assert.strictEqual(analysis.volumeProfile.poc.price, pocBin.midpoint);
      assert.strictEqual(analysis.volumeProfile.poc.volume, pocBin.volume);
      assert.ok(pocBin.volume >= Math.max(...bins.map(bin => bin.volume)));
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 367: Value Area boundaries are ordered and include the POC
  await runTest("Biquote Volume Profile Value Area is ordered and contains the POC", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      assert.ok(Number.isFinite(profile.valueArea.val));
      assert.ok(Number.isFinite(profile.valueArea.vah));
      assert.ok(profile.valueArea.val < profile.valueArea.vah);
      assert.ok(profile.poc.price >= profile.valueArea.val);
      assert.ok(profile.poc.price <= profile.valueArea.vah);
      assert.ok(profile.valueArea.volumePercentage >= 70);
      assert.ok(profile.valueArea.volumePercentage <= 100);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 368: Profile-bin allocation conserves the completed-candle total
  await runTest("Biquote Volume Profile bin volumes sum to reported total volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const binsTotal = res.body.analysis.volumeProfile.bins.reduce((sum, bin) => sum + bin.volume, 0);
      const reportedTotal = res.body.analysis.statistics.totalVolume;
      assert.ok(Number.isFinite(binsTotal));
      assert.ok(Math.abs(binsTotal - reportedTotal) <= 1e-9);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 369: Volume Profile methodology accurately describes candle-volume allocation
  await runTest("Biquote Volume Profile discloses its candle-volume methodology and limitations", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const methodology = res.body.analysis.methodology;
      assert.strictEqual(methodology.source, "Candle OHLCV volume");
      assert.strictEqual(methodology.exactVolumeAtPrice, false);
      assert.strictEqual(methodology.tickVolumeUsed, false);
      assert.strictEqual(methodology.valueAreaPercentage, 70);
      assert.ok(/proportionally/i.test(methodology.distribution));
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 370: Latest close is taken from the final completed candle
  await runTest("Biquote Volume Profile latest close matches the last completed candle", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      close: candle.isOpen === true ? 999999 : 100 + index,
      volume: 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const lastCompleted = mockMarketData.body.values.filter(candle => candle.isOpen !== true).slice(-1)[0];
      assert.strictEqual(res.body.analysis.volumeProfile.latestClose, Number(lastCompleted.close));
      assert.notStrictEqual(res.body.analysis.volumeProfile.latestClose, 999999);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 371: Market location is consistent with latest close and Value Area
  await runTest("Biquote Volume Profile market location agrees with latest close and Value Area", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      if (profile.latestClose > profile.valueArea.vah) {
        assert.strictEqual(profile.marketLocation, "ABOVE_VALUE_AREA");
      } else if (profile.latestClose < profile.valueArea.val) {
        assert.strictEqual(profile.marketLocation, "BELOW_VALUE_AREA");
      } else {
        assert.strictEqual(profile.marketLocation, "INSIDE_VALUE_AREA");
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 372: Average volume per bin equals total volume divided by 24
  await runTest("Biquote Volume Profile average volume per bin is mathematically correct", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const stats = res.body.analysis.statistics;
      assert.strictEqual(stats.profileBins, 24);
      assert.ok(Math.abs(stats.averageVolumePerBin - stats.totalVolume / 24) <= 1e-12);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 373: High and low volume nodes expose valid finite price and volume values
  await runTest("Biquote Volume Profile high and low volume nodes contain valid finite values", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      for (const node of [...profile.highVolumeNodes, ...profile.lowVolumeNodes]) {
        assert.ok(Number.isFinite(node.price));
        assert.ok(Number.isFinite(node.volume));
        assert.ok(node.price > 0);
        assert.ok(node.volume > 0);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 374: Every HVN satisfies the configured threshold and local-maximum rule
  await runTest("Biquote Volume Profile high volume nodes satisfy HVN criteria", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const bins = res.body.analysis.volumeProfile.bins;
      const average = res.body.analysis.statistics.averageVolumePerBin;
      for (const node of res.body.analysis.volumeProfile.highVolumeNodes) {
        const index = bins.findIndex(bin => bin.midpoint === node.price);
        assert.ok(index >= 0);
        assert.ok(node.volume >= average * 1.5);
        const left = index > 0 ? bins[index - 1].volume : -Infinity;
        const right = index < bins.length - 1 ? bins[index + 1].volume : -Infinity;
        assert.ok(node.volume > left);
        assert.ok(node.volume > right);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 375: Every LVN satisfies the configured threshold and local-minimum rule
  await runTest("Biquote Volume Profile low volume nodes satisfy LVN criteria", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const bins = res.body.analysis.volumeProfile.bins;
      const average = res.body.analysis.statistics.averageVolumePerBin;
      for (const node of res.body.analysis.volumeProfile.lowVolumeNodes) {
        const index = bins.findIndex(bin => bin.midpoint === node.price);
        assert.ok(index >= 0);
        assert.ok(node.volume > 0);
        assert.ok(node.volume <= average * 0.5);
        if (index > 0) assert.ok(node.volume < bins[index - 1].volume);
        if (index < bins.length - 1) assert.ok(node.volume < bins[index + 1].volume);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 376: HVN and LVN node values correspond exactly to their source bins
  await runTest("Biquote Volume Profile HVN and LVN nodes map to their source bins", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const bins = res.body.analysis.volumeProfile.bins;
      for (const node of [...res.body.analysis.volumeProfile.highVolumeNodes, ...res.body.analysis.volumeProfile.lowVolumeNodes]) {
        const sourceBin = bins.find(bin => bin.midpoint === node.price);
        assert.ok(sourceBin);
        assert.strictEqual(node.volume, sourceBin.volume);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 377: Profile bins span the full low-to-high price range of completed candles
  await runTest("Biquote Volume Profile bins cover the full completed-candle price range", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const completed = mockMarketData.body.values.filter(candle => candle.isOpen !== true);
      const bins = res.body.analysis.volumeProfile.bins;
      const expectedLow = Math.min(...completed.map(candle => Number(candle.low)));
      const expectedHigh = Math.max(...completed.map(candle => Number(candle.high)));
      assert.strictEqual(bins[0].low, expectedLow);
      assert.strictEqual(bins[bins.length - 1].high, expectedHigh);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 378: Value Area percentage reconciles with the volume inside its reported boundaries
  await runTest("Biquote Volume Profile Value Area percentage matches included bin volume", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      const total = res.body.analysis.statistics.totalVolume;
      const includedVolume = profile.bins
        .filter(bin => bin.low >= profile.valueArea.val - 1e-9 && bin.high <= profile.valueArea.vah + 1e-9)
        .reduce((sum, bin) => sum + bin.volume, 0);
      const expectedPercentage = (includedVolume / total) * 100;
      assert.ok(Math.abs(profile.valueArea.volumePercentage - expectedPercentage) <= 1e-9);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 379: A zero-width overall price range is rejected safely
  await runTest("Biquote Volume Profile rejects a zero overall price range", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map(candle => ({
      ...candle, open: 100, high: 100, low: 100, close: 100, volume: 10
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid price range");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 380: Invalid open price outside the candle range is rejected
  await runTest("Biquote Volume Profile rejects an open price outside its candle range", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      open: index === 0 ? Number(candle.high) + 1 : candle.open,
      volume: 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid OHLC or volume data");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 381: A candle whose high is below its low is rejected
  await runTest("Biquote Volume Profile rejects an inverted candle price range", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      high: index === 0 ? Number(candle.low) - 1 : candle.high,
      volume: 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid OHLC or volume data");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 382: The live candle cannot make up for a missing completed candle
  await runTest("Biquote Volume Profile requires 20 completed candles even when a live candle exists", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues
      .filter((candle, index) => index !== 0)
      .map((candle, index) => ({ ...candle, volume: 10 + index }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "INSUFFICIENT_DATA");
      assert.strictEqual(res.body.completedCandles, 19);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 383: An overflowing finite price range is rejected without producing invalid bins
  await runTest("Biquote Volume Profile rejects a price range that overflows numeric limits", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map(candle => ({
      ...candle,
      open: 0,
      high: 1e308,
      low: -1e308,
      close: 0,
      volume: 10
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "VOLUME_DATA_UNAVAILABLE");
      assert.strictEqual(res.body.error, "Invalid price range");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });



  // TEST 384: Volume Profile analysis does not mutate provider candle objects
  await runTest("Biquote Volume Profile does not mutate provider candle objects", async () => {
    const originalValues = mockMarketData.body.values;
    const suppliedValues = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    const before = JSON.stringify(suppliedValues);
    mockMarketData.body.values = suppliedValues;
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(JSON.stringify(suppliedValues), before);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 385: Volume Profile analysis preserves the provider candle sequence
  await runTest("Biquote Volume Profile preserves provider candle order", async () => {
    const originalValues = mockMarketData.body.values;
    const suppliedValues = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    const before = suppliedValues.map(candle => candle.openTime);
    mockMarketData.body.values = suppliedValues;
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.deepStrictEqual(suppliedValues.map(candle => candle.openTime), before);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 386: Reported total volume equals genuine volume from completed candles
  await runTest("Biquote Volume Profile total volume equals completed-candle genuine volume", async () => {
    const originalValues = mockMarketData.body.values;
    const suppliedValues = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 999999 : 10 + index
    }));
    mockMarketData.body.values = suppliedValues;
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const expectedTotal = suppliedValues
        .filter(candle => candle.isOpen !== true)
        .reduce((sum, candle) => sum + Number(candle.volume), 0);
      assert.ok(Math.abs(res.body.analysis.statistics.totalVolume - expectedTotal) <= 1e-9);
      assert.ok(res.body.analysis.statistics.totalVolume < expectedTotal + 999999);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 387: POC index, midpoint, and volume identify the same profile bin
  await runTest("Biquote Volume Profile POC index and values identify the same bin", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      const pocIndex = res.body.analysis.statistics.pocIndex;
      assert.ok(Number.isInteger(pocIndex));
      const pocBin = profile.bins[pocIndex];
      assert.ok(pocBin);
      assert.strictEqual(profile.poc.price, pocBin.midpoint);
      assert.strictEqual(profile.poc.volume, pocBin.volume);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 388: Value Area boundaries correspond to complete contiguous profile-bin edges
  await runTest("Biquote Volume Profile Value Area boundaries align with profile bin edges", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      const lowEdgeExists = profile.bins.some(bin => Math.abs(bin.low - profile.valueArea.val) <= 1e-9);
      const highEdgeExists = profile.bins.some(bin => Math.abs(bin.high - profile.valueArea.vah) <= 1e-9);
      assert.ok(lowEdgeExists);
      assert.ok(highEdgeExists);
      assert.ok(profile.valueArea.val <= profile.poc.price);
      assert.ok(profile.poc.price <= profile.valueArea.vah);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 389: Equal-volume profile bins use the first maximum as the POC
  await runTest("Biquote Volume Profile resolves equal-volume POC ties to the first bin", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map(candle => ({
      ...candle,
      open: 112,
      high: 124,
      low: 100,
      close: 112,
      volume: 10
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const analysis = res.body.analysis;
      const bins = analysis.volumeProfile.bins;
      assert.ok(bins.every(bin => Math.abs(bin.volume - bins[0].volume) <= 1e-9));
      assert.strictEqual(analysis.statistics.pocIndex, 0);
      assert.strictEqual(analysis.volumeProfile.poc.price, bins[0].midpoint);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 390: Profile bins are contiguous without gaps or overlaps
  await runTest("Biquote Volume Profile bins form one contiguous price range", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const bins = res.body.analysis.volumeProfile.bins;
      assert.strictEqual(bins.length, 24);
      for (let i = 1; i < bins.length; i++) {
        assert.ok(Math.abs(bins[i - 1].high - bins[i].low) <= 1e-9);
        assert.ok(bins[i].high > bins[i].low);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 391: A zero-range candle contributes all its volume to one price bin
  await runTest("Biquote Volume Profile allocates zero-range candle volume to one bin", async () => {
    const originalValues = mockMarketData.body.values;
    const completed = originalValues.filter(candle => candle.isOpen !== true);
    const suppliedValues = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    mockMarketData.body.values = suppliedValues;
    try {
      const baselineResponse = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, baselineResponse);
      assert.strictEqual(baselineResponse.body.success, true);
      const baselineBins = baselineResponse.body.analysis.volumeProfile.bins;
      const pointPrice = baselineBins[12].midpoint;
      const pointVolume = 123.45;
      const pointCandle = {
        ...completed[0],
        open: pointPrice,
        high: pointPrice,
        low: pointPrice,
        close: pointPrice,
        volume: pointVolume,
        isOpen: false
      };
      mockMarketData.body.values = [...suppliedValues, pointCandle];
      const updatedResponse = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, updatedResponse);
      assert.strictEqual(updatedResponse.body.success, true);
      const updatedBins = updatedResponse.body.analysis.volumeProfile.bins;
      const changedBins = updatedBins
        .map((bin, index) => ({ index, difference: bin.volume - baselineBins[index].volume }))
        .filter(item => Math.abs(item.difference) > 1e-9);
      assert.strictEqual(changedBins.length, 1);
      assert.ok(Math.abs(changedBins[0].difference - pointVolume) <= 1e-9);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 392: Value Area includes every bin between its boundary bins
  await runTest("Biquote Volume Profile Value Area contains a contiguous sequence of bins", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      const first = profile.bins.findIndex(bin => Math.abs(bin.low - profile.valueArea.val) <= 1e-9);
      const last = profile.bins.findIndex(bin => Math.abs(bin.high - profile.valueArea.vah) <= 1e-9);
      assert.ok(first >= 0);
      assert.ok(last >= first);
      const included = profile.bins.slice(first, last + 1);
      assert.strictEqual(included.length, last - first + 1);
      assert.ok(included.every((bin, index) => index === 0 || Math.abs(included[index - 1].high - bin.low) <= 1e-9));
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 393: A close exactly at either Value Area boundary remains inside the Value Area
  await runTest("Biquote Volume Profile treats exact Value Area boundary closes as inside", async () => {
    const originalValues = mockMarketData.body.values;
    const stableValues = originalValues.map(candle => ({
      ...candle,
      open: 100,
      high: 110,
      low: 90,
      close: 100,
      volume: candle.isOpen === true ? 0 : 10
    }));
    mockMarketData.body.values = stableValues;
    try {
      const initialResponse = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, initialResponse);
      assert.strictEqual(initialResponse.body.success, true);
      const boundaries = initialResponse.body.analysis.volumeProfile.valueArea;
      const lastCompletedIndex = stableValues.reduce((last, candle, index) => candle.isOpen === true ? last : index, -1);
      for (const boundary of [boundaries.val, boundaries.vah]) {
        mockMarketData.body.values = stableValues.map((candle, index) => index === lastCompletedIndex
          ? { ...candle, close: boundary }
          : candle);
        const res = createResponse();
        await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
        assert.strictEqual(res.body.success, true);
        assert.strictEqual(res.body.analysis.volumeProfile.latestClose, boundary);
        assert.strictEqual(res.body.analysis.volumeProfile.marketLocation, "INSIDE_VALUE_AREA");
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 394: Every profile bin carries its correct sequential index
  await runTest("Biquote Volume Profile bin indices match their array positions", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const bins = res.body.analysis.volumeProfile.bins;
      assert.strictEqual(bins.length, 24);
      bins.forEach((bin, index) => assert.strictEqual(bin.index, index));
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 395: Every profile-bin midpoint lies strictly inside its own boundaries
  await runTest("Biquote Volume Profile bin midpoints lie inside their price boundaries", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      for (const bin of res.body.analysis.volumeProfile.bins) {
        assert.ok(Number.isFinite(bin.midpoint));
        assert.ok(bin.midpoint > bin.low);
        assert.ok(bin.midpoint < bin.high);
        assert.ok(Math.abs(bin.midpoint - (bin.low + (bin.high - bin.low) / 2)) <= 1e-9);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 396: High Volume Nodes are returned in ascending price order
  await runTest("Biquote Volume Profile high volume nodes are ordered by ascending price", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const nodes = res.body.analysis.volumeProfile.highVolumeNodes;
      for (let i = 1; i < nodes.length; i++) {
        assert.ok(nodes[i - 1].price < nodes[i].price);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 397: Low Volume Nodes are returned in ascending price order
  await runTest("Biquote Volume Profile low volume nodes are ordered by ascending price", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const nodes = res.body.analysis.volumeProfile.lowVolumeNodes;
      for (let i = 1; i < nodes.length; i++) {
        assert.ok(nodes[i - 1].price < nodes[i].price);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 398: A price bin cannot appear more than once in either node list
  await runTest("Biquote Volume Profile node lists contain no duplicate price bins", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      for (const nodes of [profile.highVolumeNodes, profile.lowVolumeNodes]) {
        const prices = nodes.map(node => node.price);
        assert.strictEqual(new Set(prices).size, prices.length);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 399: A profile bin cannot be classified as both an HVN and an LVN
  await runTest("Biquote Volume Profile keeps high and low volume node categories disjoint", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      const highPrices = new Set(profile.highVolumeNodes.map(node => node.price));
      for (const node of profile.lowVolumeNodes) {
        assert.ok(!highPrices.has(node.price), "A node cannot be both high-volume and low-volume");
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 400: Uniformly distributed volume does not create false HVNs
  await runTest("Biquote Volume Profile reports no HVNs for a uniform volume distribution", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map(candle => ({
      ...candle,
      open: 100,
      high: 110,
      low: 90,
      close: 100,
      volume: candle.isOpen === true ? 0 : 10
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.ok(res.body.analysis.volumeProfile.bins.every(bin => Math.abs(bin.volume - res.body.analysis.volumeProfile.bins[0].volume) <= 1e-9));
      assert.deepStrictEqual(res.body.analysis.volumeProfile.highVolumeNodes, []);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 401: Uniformly distributed volume does not create false LVNs
  await runTest("Biquote Volume Profile reports no LVNs for a uniform volume distribution", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map(candle => ({
      ...candle,
      open: 100,
      high: 110,
      low: 90,
      close: 100,
      volume: candle.isOpen === true ? 0 : 10
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.ok(res.body.analysis.volumeProfile.bins.every(bin => Math.abs(bin.volume - res.body.analysis.volumeProfile.bins[0].volume) <= 1e-9));
      assert.deepStrictEqual(res.body.analysis.volumeProfile.lowVolumeNodes, []);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 402: Every HVN entry exposes exactly the documented price and volume fields
  await runTest("Biquote Volume Profile high volume node entries expose the expected fields", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      for (const node of res.body.analysis.volumeProfile.highVolumeNodes) {
        assert.deepStrictEqual(Object.keys(node).sort(), ["price", "volume"]);
        assert.ok(Number.isFinite(node.price));
        assert.ok(Number.isFinite(node.volume));
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 403: Every LVN entry exposes exactly the documented price and volume fields
  await runTest("Biquote Volume Profile low volume node entries expose the expected fields", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      for (const node of res.body.analysis.volumeProfile.lowVolumeNodes) {
        assert.deepStrictEqual(Object.keys(node).sort(), ["price", "volume"]);
        assert.ok(Number.isFinite(node.price));
        assert.ok(Number.isFinite(node.volume));
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 404: Every bin exposes finite numeric lower and upper price boundaries
  await runTest("Biquote Volume Profile bin price boundaries are finite numbers", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      for (const bin of res.body.analysis.volumeProfile.bins) {
        assert.strictEqual(typeof bin.low, "number");
        assert.strictEqual(typeof bin.high, "number");
        assert.ok(Number.isFinite(bin.low));
        assert.ok(Number.isFinite(bin.high));
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 405: All profile bins use a consistent price width
  await runTest("Biquote Volume Profile uses equal-width price bins", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const bins = res.body.analysis.volumeProfile.bins;
      const expectedWidth = bins[0].high - bins[0].low;
      for (const bin of bins) {
        assert.ok(Math.abs((bin.high - bin.low) - expectedWidth) <= 1e-9);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 406: Profile bins are ordered by strictly increasing lower boundaries
  await runTest("Biquote Volume Profile bin lower boundaries increase strictly by price", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const bins = res.body.analysis.volumeProfile.bins;
      for (let i = 1; i < bins.length; i++) {
        assert.ok(bins[i].low > bins[i - 1].low);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 407: The first and last bins exactly cover the completed-candle price extremes
  await runTest("Biquote Volume Profile outer bin boundaries match completed-candle price extremes", async () => {
    const originalValues = mockMarketData.body.values;
    const completed = originalValues
      .filter(candle => candle.isOpen !== true)
      .map((candle, index) => ({ ...candle, volume: 10 + index }));
    mockMarketData.body.values = [...completed, ...originalValues.filter(candle => candle.isOpen === true)];
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const bins = res.body.analysis.volumeProfile.bins;
      const expectedLow = Math.min(...completed.map(candle => candle.low));
      const expectedHigh = Math.max(...completed.map(candle => candle.high));
      assert.ok(Math.abs(bins[0].low - expectedLow) <= 1e-9);
      assert.ok(Math.abs(bins[bins.length - 1].high - expectedHigh) <= 1e-9);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 408: Each profile bin exposes exactly the documented geometry and volume fields
  await runTest("Biquote Volume Profile bins expose the expected field structure", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 0 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      for (const bin of res.body.analysis.volumeProfile.bins) {
        assert.deepStrictEqual(Object.keys(bin).sort(), ["high", "index", "low", "midpoint", "volume"]);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 409: Point candles at separated prices populate only their corresponding bins
  await runTest("Biquote Volume Profile allocates separated point-candle activity to only two bins", async () => {
    const originalValues = mockMarketData.body.values;
    const completed = originalValues.filter(candle => candle.isOpen !== true);
    const sparseValues = completed.map((candle, index) => {
      const price = index < Math.ceil(completed.length / 2) ? 95 : 105;
      return {
        ...candle,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 10,
        isOpen: false
      };
    });
    mockMarketData.body.values = [
      ...sparseValues,
      ...originalValues.filter(candle => candle.isOpen === true)
    ];
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const bins = res.body.analysis.volumeProfile.bins;
      assert.strictEqual(bins.filter(bin => bin.volume > 0).length, 2);
      assert.strictEqual(bins[0].volume, 10 * Math.ceil(completed.length / 2));
      assert.strictEqual(bins[bins.length - 1].volume, 10 * Math.floor(completed.length / 2));
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 410: Empty bins remain excluded from Low Volume Nodes
  await runTest("Biquote Volume Profile excludes zero-volume bins from low volume nodes", async () => {
    const originalValues = mockMarketData.body.values;
    const completed = originalValues.filter(candle => candle.isOpen !== true);
    const sparseValues = completed.map((candle, index) => {
      const price = index < Math.ceil(completed.length / 2) ? 95 : 105;
      return {
        ...candle,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 10,
        isOpen: false
      };
    });
    mockMarketData.body.values = [
      ...sparseValues,
      ...originalValues.filter(candle => candle.isOpen === true)
    ];
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      const zeroVolumeMidpoints = new Set(profile.bins.filter(bin => bin.volume === 0).map(bin => bin.midpoint));
      assert.ok(zeroVolumeMidpoints.size > 0);
      for (const node of profile.lowVolumeNodes) {
        assert.ok(!zeroVolumeMidpoints.has(node.price));
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 411: Empty bins remain excluded from High Volume Nodes
  await runTest("Biquote Volume Profile excludes zero-volume bins from high volume nodes", async () => {
    const originalValues = mockMarketData.body.values;
    const completed = originalValues.filter(candle => candle.isOpen !== true);
    const sparseValues = completed.map((candle, index) => {
      const price = index < Math.ceil(completed.length / 2) ? 95 : 105;
      return {
        ...candle,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 10,
        isOpen: false
      };
    });
    mockMarketData.body.values = [
      ...sparseValues,
      ...originalValues.filter(candle => candle.isOpen === true)
    ];
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      const zeroVolumeMidpoints = new Set(profile.bins.filter(bin => bin.volume === 0).map(bin => bin.midpoint));
      assert.ok(zeroVolumeMidpoints.size > 0);
      for (const node of profile.highVolumeNodes) {
        assert.ok(!zeroVolumeMidpoints.has(node.price));
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 412: Sparse profile volume totals equal the sum of all completed candle volumes
  await runTest("Biquote Volume Profile conserves volume in a sparse two-price distribution", async () => {
    const originalValues = mockMarketData.body.values;
    const completed = originalValues.filter(candle => candle.isOpen !== true);
    const sparseValues = completed.map((candle, index) => {
      const price = index < Math.ceil(completed.length / 2) ? 95 : 105;
      return {
        ...candle,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 10,
        isOpen: false
      };
    });
    mockMarketData.body.values = [
      ...sparseValues,
      ...originalValues.filter(candle => candle.isOpen === true)
    ];
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const expectedTotal = sparseValues.reduce((sum, candle) => sum + candle.volume, 0);
      assert.ok(Math.abs(res.body.analysis.statistics.totalVolume - expectedTotal) <= 1e-9);
      const binTotal = res.body.analysis.volumeProfile.bins.reduce((sum, bin) => sum + bin.volume, 0);
      assert.ok(Math.abs(binTotal - expectedTotal) <= 1e-9);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 413: The POC must be one of the bins that actually received volume
  await runTest("Biquote Volume Profile places POC inside an occupied bin for sparse activity", async () => {
    const originalValues = mockMarketData.body.values;
    const completed = originalValues.filter(candle => candle.isOpen !== true);
    const sparseValues = completed.map((candle, index) => {
      const price = index < Math.ceil(completed.length / 2) ? 95 : 105;
      return {
        ...candle,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: 10,
        isOpen: false
      };
    });
    mockMarketData.body.values = [
      ...sparseValues,
      ...originalValues.filter(candle => candle.isOpen === true)
    ];
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      const pocBin = profile.bins[res.body.analysis.statistics.pocIndex];
      assert.ok(pocBin.volume > 0);
      assert.strictEqual(profile.poc.price, pocBin.midpoint);
      assert.strictEqual(profile.poc.volume, pocBin.volume);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 414: Explicitly classify a latest close above the Value Area
  await runTest("Biquote Volume Profile identifies price closing above the Value Area", async () => {
    const originalValues = mockMarketData.body.values;
    const completed = originalValues.filter(candle => candle.isOpen !== true);
    const synthetic = [
      ...Array.from({ length: completed.length - 2 }, () => ({ price: 100, volume: 100 })),
      { price: 90, volume: 1 },
      { price: 110, volume: 1 }
    ].map((item, index) => ({
      ...completed[index],
      open: item.price,
      high: item.price,
      low: item.price,
      close: item.price,
      volume: item.volume,
      isOpen: false
    }));
    mockMarketData.body.values = [...synthetic, ...originalValues.filter(candle => candle.isOpen === true)];
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      assert.ok(profile.latestClose > profile.valueArea.vah);
      assert.strictEqual(profile.marketLocation, "ABOVE_VALUE_AREA");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 415: Explicitly classify a latest close below the Value Area
  await runTest("Biquote Volume Profile identifies price closing below the Value Area", async () => {
    const originalValues = mockMarketData.body.values;
    const completed = originalValues.filter(candle => candle.isOpen !== true);
    const synthetic = [
      ...Array.from({ length: completed.length - 2 }, () => ({ price: 100, volume: 100 })),
      { price: 110, volume: 1 },
      { price: 90, volume: 1 }
    ].map((item, index) => ({
      ...completed[index],
      open: item.price,
      high: item.price,
      low: item.price,
      close: item.price,
      volume: item.volume,
      isOpen: false
    }));
    mockMarketData.body.values = [...synthetic, ...originalValues.filter(candle => candle.isOpen === true)];
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      assert.ok(profile.latestClose < profile.valueArea.val);
      assert.strictEqual(profile.marketLocation, "BELOW_VALUE_AREA");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 416: Explicitly classify a latest close inside the Value Area
  await runTest("Biquote Volume Profile identifies price closing inside the Value Area", async () => {
    const originalValues = mockMarketData.body.values;
    const completed = originalValues.filter(candle => candle.isOpen !== true);
    const synthetic = [
      ...Array.from({ length: completed.length - 2 }, () => ({ price: 100, volume: 100 })),
      { price: 90, volume: 1 },
      { price: 100, volume: 1 }
    ].map((item, index) => ({
      ...completed[index],
      open: item.price,
      high: item.price,
      low: item.price,
      close: item.price,
      volume: item.volume,
      isOpen: false
    }));
    mockMarketData.body.values = [...synthetic, ...originalValues.filter(candle => candle.isOpen === true)];
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      const profile = res.body.analysis.volumeProfile;
      assert.ok(profile.latestClose >= profile.valueArea.val);
      assert.ok(profile.latestClose <= profile.valueArea.vah);
      assert.strictEqual(profile.marketLocation, "INSIDE_VALUE_AREA");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 417: Extreme live-candle prices and volume cannot alter the completed-candle profile
  await runTest("Biquote Volume Profile remains unchanged when live-candle prices and volume change", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: candle.isOpen === true ? 1 : 10 + index }));
    try {
      const baseline = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, baseline);
      assert.strictEqual(baseline.body.success, true);
      const liveIndex = mockMarketData.body.values.findIndex(candle => candle.isOpen === true);
      assert.ok(liveIndex >= 0);
      mockMarketData.body.values = mockMarketData.body.values.map((candle, index) => index === liveIndex
        ? { ...candle, open: 500000, high: 900000, low: 100000, close: 800000, volume: 1e100 }
        : candle);
      const changed = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, changed);
      assert.strictEqual(changed.body.success, true);
      assert.deepStrictEqual(changed.body.analysis, baseline.body.analysis);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 418: Tick-volume changes cannot contaminate a genuine-volume profile
  await runTest("Biquote genuine Volume Profile is invariant to tickVolume-only changes", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: candle.isOpen === true ? 1 : 10 + index, tickVolume: 5 + index }));
    try {
      const baseline = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, baseline);
      assert.strictEqual(baseline.body.success, true);
      mockMarketData.body.values = mockMarketData.body.values.map((candle, index) => ({
        ...candle,
        tickVolume: candle.isOpen === true ? 999999999 : 1000000 + index
      }));
      const changed = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, changed);
      assert.strictEqual(changed.body.success, true);
      assert.deepStrictEqual(changed.body.analysis, baseline.body.analysis);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 419: Uniformly scaling genuine volume preserves price-based profile structure
  await runTest("Biquote Volume Profile preserves POC, Value Area, and node prices when volume is scaled", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: candle.isOpen === true ? 1 : 10 + index }));
    try {
      const baseline = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, baseline);
      assert.strictEqual(baseline.body.success, true);
      mockMarketData.body.values = mockMarketData.body.values.map(candle => ({
        ...candle,
        volume: candle.isOpen === true ? candle.volume : candle.volume * 7
      }));
      const scaled = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, scaled);
      assert.strictEqual(scaled.body.success, true);
      const before = baseline.body.analysis.volumeProfile;
      const after = scaled.body.analysis.volumeProfile;
      assert.strictEqual(after.poc.price, before.poc.price);
      assert.strictEqual(after.valueArea.val, before.valueArea.val);
      assert.strictEqual(after.valueArea.vah, before.valueArea.vah);
      assert.deepStrictEqual(after.highVolumeNodes.map(node => node.price), before.highVolumeNodes.map(node => node.price));
      assert.deepStrictEqual(after.lowVolumeNodes.map(node => node.price), before.lowVolumeNodes.map(node => node.price));
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 420: Uniformly scaling genuine volume scales reported totals and every bin
  await runTest("Biquote Volume Profile scales total and per-bin volume proportionally", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: candle.isOpen === true ? 1 : 10 + index }));
    try {
      const baseline = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, baseline);
      assert.strictEqual(baseline.body.success, true);
      const factor = 3.5;
      mockMarketData.body.values = mockMarketData.body.values.map(candle => ({
        ...candle,
        volume: candle.isOpen === true ? candle.volume : candle.volume * factor
      }));
      const scaled = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, scaled);
      assert.strictEqual(scaled.body.success, true);
      const before = baseline.body.analysis;
      const after = scaled.body.analysis;
      assert.ok(Math.abs(after.statistics.totalVolume - before.statistics.totalVolume * factor) <= 1e-8);
      for (let i = 0; i < before.volumeProfile.bins.length; i++) {
        assert.ok(Math.abs(after.volumeProfile.bins[i].volume - before.volumeProfile.bins[i].volume * factor) <= 1e-8);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 421: Candle body direction does not distort the documented full-range allocation
  await runTest("Biquote Volume Profile distribution depends on candle range rather than candle body direction", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({ ...candle, volume: candle.isOpen === true ? 1 : 10 + index }));
    try {
      const baseline = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, baseline);
      assert.strictEqual(baseline.body.success, true);
      mockMarketData.body.values = mockMarketData.body.values.map(candle => candle.isOpen === true
        ? candle
        : { ...candle, open: candle.low, close: candle.high });
      const reversedBodies = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, reversedBodies);
      assert.strictEqual(reversedBodies.body.success, true);
      assert.deepStrictEqual(
        reversedBodies.body.analysis.volumeProfile.bins,
        baseline.body.analysis.volumeProfile.bins
      );
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 422: Reordering older completed candles does not change the aggregated profile
  await runTest("Biquote Volume Profile aggregation is invariant to older candle ordering", async () => {
    const originalValues = mockMarketData.body.values;
    const completed = originalValues.filter(candle => candle.isOpen !== true).map((candle, index) => ({
      ...candle,
      volume: 10 + index
    }));
    const live = originalValues.filter(candle => candle.isOpen === true);
    mockMarketData.body.values = [...completed, ...live];
    try {
      const baseline = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, baseline);
      assert.strictEqual(baseline.body.success, true);
      const reordered = [...completed.slice(0, -1).reverse(), completed[completed.length - 1]];
      mockMarketData.body.values = [...reordered, ...live];
      const changed = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, changed);
      assert.strictEqual(changed.body.success, true);
      const before = baseline.body.analysis;
      const after = changed.body.analysis;
      assert.strictEqual(after.volumeProfile.poc.price, before.volumeProfile.poc.price);
      assert.strictEqual(after.volumeProfile.valueArea.val, before.volumeProfile.valueArea.val);
      assert.strictEqual(after.volumeProfile.valueArea.vah, before.volumeProfile.valueArea.vah);
      assert.ok(Math.abs(after.statistics.totalVolume - before.statistics.totalVolume) <= 1e-9);
      for (let i = 0; i < before.volumeProfile.bins.length; i++) {
        assert.ok(Math.abs(after.volumeProfile.bins[i].volume - before.volumeProfile.bins[i].volume) <= 1e-9);
      }
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 423: Changing only the latest candle close updates market location without changing volume distribution
  await runTest("Biquote Volume Profile separates latest-close location from volume allocation", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const baseline = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, baseline);
      assert.strictEqual(baseline.body.success, true);
      const lastCompletedIndex = mockMarketData.body.values.reduce((last, candle, index) => candle.isOpen === true ? last : index, -1);
      mockMarketData.body.values = mockMarketData.body.values.map((candle, index) => index === lastCompletedIndex
        ? { ...candle, close: candle.low }
        : candle);
      const changed = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, changed);
      assert.strictEqual(changed.body.success, true);
      assert.deepStrictEqual(changed.body.analysis.volumeProfile.bins, baseline.body.analysis.volumeProfile.bins);
      assert.strictEqual(changed.body.analysis.volumeProfile.latestClose, mockMarketData.body.values[lastCompletedIndex].close);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 424: Successful Biquote volume analysis explicitly marks integrity as passed
  await runTest("Biquote Volume Profile marks successful data integrity as passed", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.passed, true);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 425: API reports all provider candles separately from completed analysis candles
  await runTest("Biquote Volume Profile reports the full provider candle count", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, originalValues.length);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 426: API reports the exact number of completed candles used
  await runTest("Biquote Volume Profile reports the completed-candle analysis count", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(
        res.body.dataIntegrity.completedCandlesAnalyzed,
        originalValues.filter(candle => candle.isOpen !== true).length
      );
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 427: API explicitly confirms the unfinished candle was excluded
  await runTest("Biquote Volume Profile confirms live-candle exclusion in data integrity", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.liveCandleExcluded, true);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 428: Genuine-volume profile must explicitly report that tick volume was not used
  await runTest("Biquote Volume Profile data integrity denies tick-volume usage", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 429: Genuine-volume profile must explicitly report that genuine volume was used
  await runTest("Biquote Volume Profile data integrity confirms genuine-volume usage", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 430: Response metadata must identify the selected genuine Volume Profile mode
  await runTest("Biquote Volume Profile response identifies its selected profile type", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.profileType, "volume");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 431: API response preserves the normalized market symbol
  await runTest("Biquote Volume Profile response preserves the normalized market symbol", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "  xau/usd  ", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "XAU/USD");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 432: API response preserves the normalized timeframe
  await runTest("Biquote Volume Profile response preserves the normalized timeframe", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: " 5MIN ", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.interval, "5min");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });

  // TEST 433: Profile engine and API must agree on the completed-candle count
  await runTest("Biquote Volume Profile API and analysis report matching candle counts", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(
        res.body.analysis.statistics.candlesAnalyzed,
        res.body.dataIntegrity.completedCandlesAnalyzed
      );
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 434: XAU/USD Biquote market supports a successful genuine Volume Profile
  await runTest("XAU/USD returns a valid genuine-volume profile from Biquote", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Biquote");
      assert.strictEqual(res.body.symbol, "XAU/USD");
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 435: EUR/USD Biquote market supports a successful genuine Volume Profile
  await runTest("EUR/USD returns a valid genuine-volume profile from Biquote", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "EUR/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Biquote");
      assert.strictEqual(res.body.symbol, "EUR/USD");
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 436: GBP/USD Biquote market supports a successful genuine Volume Profile
  await runTest("GBP/USD returns a valid genuine-volume profile from Biquote", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "GBP/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Biquote");
      assert.strictEqual(res.body.symbol, "GBP/USD");
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 437: USD/JPY Biquote market supports a successful genuine Volume Profile
  await runTest("USD/JPY returns a valid genuine-volume profile from Biquote", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "USD/JPY", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Biquote");
      assert.strictEqual(res.body.symbol, "USD/JPY");
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 438: AUD/USD Biquote market supports a successful genuine Volume Profile
  await runTest("AUD/USD returns a valid genuine-volume profile from Biquote", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "AUD/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Biquote");
      assert.strictEqual(res.body.symbol, "AUD/USD");
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 439: USD/CAD Biquote market supports a successful genuine Volume Profile
  await runTest("USD/CAD returns a valid genuine-volume profile from Biquote", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "USD/CAD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Biquote");
      assert.strictEqual(res.body.symbol, "USD/CAD");
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 440: USD/CHF Biquote market supports a successful genuine Volume Profile
  await runTest("USD/CHF returns a valid genuine-volume profile from Biquote", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "USD/CHF", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Biquote");
      assert.strictEqual(res.body.symbol, "USD/CHF");
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 441: NZD/USD Biquote market supports a successful genuine Volume Profile
  await runTest("NZD/USD returns a valid genuine-volume profile from Biquote", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "NZD/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Biquote");
      assert.strictEqual(res.body.symbol, "NZD/USD");
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 442: EUR/JPY Biquote market supports a successful genuine Volume Profile
  await runTest("EUR/JPY returns a valid genuine-volume profile from Biquote", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "EUR/JPY", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Biquote");
      assert.strictEqual(res.body.symbol, "EUR/JPY");
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 443: GBP/JPY Biquote market supports a successful genuine Volume Profile
  await runTest("GBP/JPY returns a valid genuine-volume profile from Biquote", async () => {
    const originalValues = mockMarketData.body.values;
    mockMarketData.body.values = originalValues.map((candle, index) => ({
      ...candle,
      volume: candle.isOpen === true ? 1 : 10 + index
    }));
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "GBP/JPY", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Biquote");
      assert.strictEqual(res.body.symbol, "GBP/JPY");
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.providerReportedVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData.body.values = originalValues;
    }
  });


  // TEST 444: Binance success response exposes its Binance Spot source
  await runTest("Binance success response exposes Binance Spot source", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.source, "Binance Spot");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 445: Binance success response exposes its VOLUME PROFILE ENGINE module
  await runTest("Binance success response exposes VOLUME PROFILE ENGINE module", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.module, "VOLUME PROFILE ENGINE");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 446: Binance success response exposes its AI SMART TRADER system identity
  await runTest("Binance success response exposes AI SMART TRADER system identity", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.system, "AI SMART TRADER");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 447: Binance success response exposes its volume profile type
  await runTest("Binance success response exposes volume profile type", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.profileType, "volume");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 448: Binance success response exposes its NO TRADE safety signal
  await runTest("Binance success response exposes NO TRADE safety signal", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 449: Binance success response exposes its genuine base-asset volume methodology
  await runTest("Binance success response exposes genuine base-asset volume methodology", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.volumeType, "Genuine traded base-asset volume");
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 450: Binance success response exposes its chronological-order integrity flag
  await runTest("Binance success response exposes chronological-order integrity flag", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.chronologicalOrder, true);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 451: Binance success response exposes its missing-candle integrity flag
  await runTest("Binance success response exposes missing-candle integrity flag", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.missingCandles, false);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 452: Binance success response exposes its stale-data integrity flag
  await runTest("Binance success response exposes stale-data integrity flag", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.staleData, false);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 453: Binance success response exposes its future-timestamp integrity flag
  await runTest("Binance success response exposes future-timestamp integrity flag", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.futureTimestamps, false);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 454: Binance success response exposes its OHLC integrity flag
  await runTest("Binance success response exposes OHLC integrity flag", async () => {
    global.fetch = async () => ({
      ok: true,
      status: 200,
      json: async () => createBinanceKlines()
    });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.invalidOHLC, false);
    } finally {
      global.fetch = originalFetch;
    }
  });



  // TEST 455: Binance success response returns the normalized BTCUSDT market symbol
  await runTest("Binance success response returns normalized BTCUSDT market symbol", async () => {
    global.fetch = async () => ({ ok: true, status: 200, json: async () => createBinanceKlines() });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "BTCUSDT");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 456: Binance success response returns the normalized five-minute interval
  await runTest("Binance success response returns normalized five-minute interval", async () => {
    global.fetch = async () => ({ ok: true, status: 200, json: async () => createBinanceKlines() });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.interval, "5m");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 457: All 30 completed Binance klines are returned for analysis
  await runTest("Binance response returns all 30 completed candles from the 30-kline fixture", async () => {
    global.fetch = async () => ({ ok: true, status: 200, json: async () => createBinanceKlines() });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.analysis.statistics.candlesAnalyzed, 30);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 458: The API reports the exact number of returned Binance candles
  await runTest("Binance candlesReceived matches the completed candle count", async () => {
    global.fetch = async () => ({ ok: true, status: 200, json: async () => createBinanceKlines() });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.candlesReceived, 30);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 459: The API reports the exact number of candles analyzed
  await runTest("Binance completedCandlesAnalyzed matches the profile input count", async () => {
    global.fetch = async () => ({ ok: true, status: 200, json: async () => createBinanceKlines() });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.dataIntegrity.completedCandlesAnalyzed, res.body.analysis.statistics.candlesAnalyzed);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 460: The volume profile's candle count agrees with API integrity metadata
  await runTest("Binance profile candle count agrees with API integrity metadata", async () => {
    global.fetch = async () => ({ ok: true, status: 200, json: async () => createBinanceKlines() });
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.analysis.statistics.candlesAnalyzed, res.body.dataIntegrity.candlesReceived);
      assert.strictEqual(res.body.analysis.statistics.candlesAnalyzed, res.body.dataIntegrity.completedCandlesAnalyzed);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 461: BTC/USD cannot use the Biquote-only Tick Activity Profile
  await runTest("BTC/USD Tick Activity requests are rejected before Binance is called", async () => {
    let fetchCalls = 0;
    global.fetch = async () => {
      fetchCalls++;
      throw new Error("Binance must not be called for crypto Tick Activity");
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "UNSUPPORTED_PROFILE");
      assert.strictEqual(res.body.signal, "NO TRADE");
      assert.strictEqual(fetchCalls, 0);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 462: BTCUSDT alias cannot bypass the crypto Tick Activity restriction
  await runTest("BTCUSDT Tick Activity requests cannot bypass the crypto profile restriction", async () => {
    let fetchCalls = 0;
    global.fetch = async () => {
      fetchCalls++;
      throw new Error("Binance must not be called for crypto Tick Activity");
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTCUSDT", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.status, "UNSUPPORTED_PROFILE");
      assert.strictEqual(res.body.signal, "NO TRADE");
      assert.strictEqual(fetchCalls, 0);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 463: ETH/USD cannot use the Biquote-only Tick Activity Profile
  await runTest("ETH/USD Tick Activity requests are rejected before Binance is called", async () => {
    let fetchCalls = 0;
    global.fetch = async () => {
      fetchCalls++;
      throw new Error("Binance must not be called for crypto Tick Activity");
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "ETH/USD", interval: "15min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.status, "UNSUPPORTED_PROFILE");
      assert.strictEqual(res.body.signal, "NO TRADE");
      assert.strictEqual(fetchCalls, 0);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 464: ETHUSDT alias cannot bypass the crypto Tick Activity restriction
  await runTest("ETHUSDT Tick Activity requests cannot bypass the crypto profile restriction", async () => {
    let fetchCalls = 0;
    global.fetch = async () => {
      fetchCalls++;
      throw new Error("Binance must not be called for crypto Tick Activity");
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "ETHUSDT", interval: "1h", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.status, "UNSUPPORTED_PROFILE");
      assert.strictEqual(res.body.signal, "NO TRADE");
      assert.strictEqual(fetchCalls, 0);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 465: Tick Activity profile names are normalized before crypto restriction checks
  await runTest("Whitespace-padded uppercase Tick Activity profile is rejected for crypto", async () => {
    let fetchCalls = 0;
    global.fetch = async () => {
      fetchCalls++;
      throw new Error("Binance must not be called for crypto Tick Activity");
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min", profileType: " TICK-ACTIVITY " } }, res);
      assert.strictEqual(res.statusCode, 400);
      assert.strictEqual(res.body.status, "UNSUPPORTED_PROFILE");
      assert.strictEqual(res.body.signal, "NO TRADE");
      assert.strictEqual(fetchCalls, 0);
    } finally {
      global.fetch = originalFetch;
    }
  });


  // TEST 466: ETH/USD routes to Binance ETHUSDT and returns genuine volume
  await runTest("ETH/USD Volume Profile uses Binance ETHUSDT genuine traded volume", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=ETHUSDT"));
      assert.ok(url.includes("interval=5m"));
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "ETH/USD", interval: "5min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "ETHUSDT");
      assert.strictEqual(res.body.source, "Binance Spot");
      assert.strictEqual(res.body.volumeType, "Genuine traded base-asset volume");
      assert.strictEqual(res.body.dataIntegrity.genuineVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 467: ETHUSD is normalized to the Binance ETHUSDT market
  await runTest("ETHUSD alias is normalized and analysed as Binance ETHUSDT", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=ETHUSDT"));
      return { ok: true, status: 200, json: async () => createBinanceKlines(15 * 60 * 1000) };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "ETHUSD", interval: "15min", profileType: "volume" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.symbol, "ETHUSDT");
      assert.strictEqual(res.body.interval, "15m");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 468: Omitting profileType defaults BTC crypto requests to Volume Profile
  await runTest("BTC/USD requests default to genuine Volume Profile when profileType is omitted", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=BTCUSDT"));
      return { ok: true, status: 200, json: async () => createBinanceKlines() };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "BTC/USD", interval: "5min" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.genuineVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 469: Omitting profileType defaults ETH crypto requests to Volume Profile
  await runTest("ETH/USD requests default to genuine Volume Profile when profileType is omitted", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=ETHUSDT"));
      return { ok: true, status: 200, json: async () => createBinanceKlines(60 * 60 * 1000) };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "ETH/USD", interval: "1h" } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.source, "Binance Spot");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 470: Whitespace-padded Volume profile names remain valid for ETH
  await runTest("ETH/USD accepts whitespace-padded uppercase Volume profile names", async () => {
    global.fetch = async url => {
      assert.ok(url.includes("symbol=ETHUSDT"));
      return { ok: true, status: 200, json: async () => createBinanceKlines(4 * 60 * 60 * 1000) };
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "ETH/USD", interval: "4h", profileType: "  VOLUME  " } }, res);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.profileType, "volume");
      assert.strictEqual(res.body.dataIntegrity.genuineVolumeUsed, true);
      assert.strictEqual(res.body.dataIntegrity.tickVolumeUsed, false);
    } finally {
      global.fetch = originalFetch;
    }
  });

  // TEST 471: Provider-declared invalid candles are rejected
  await runTest("Provider-declared invalid candles are rejected before profile analysis", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        dataQuality: {
          ...previousMarketData.body.dataQuality,
          allCandlesValid: false
        }
      }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 472: Missing provider candle-integrity confirmation is rejected
  await runTest("Missing allCandlesValid confirmation is rejected", async () => {
    const previousMarketData = mockMarketData;
    const dataQuality = { ...previousMarketData.body.dataQuality };
    delete dataQuality.allCandlesValid;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, dataQuality }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 473: Candle-integrity confirmation must be a strict boolean
  await runTest("String allCandlesValid confirmation is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        dataQuality: {
          ...previousMarketData.body.dataQuality,
          allCandlesValid: "true"
        }
      }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 474: Non-array provider candle values are rejected safely
  await runTest("Non-array provider candle values return DATA_UNRELIABLE instead of throwing", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, values: { malformed: true } }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.reason, "Provider candle values are malformed");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 475: Null provider candle values are rejected safely
  await runTest("Null provider candle values return DATA_UNRELIABLE", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, values: null }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.statusCode, 200);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 476: Null marketData metadata container is rejected
  await runTest("Null marketData metadata container is rejected safely", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, marketData: null }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 477: Array marketData metadata container is rejected
  await runTest("Array marketData metadata container is rejected safely", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, marketData: [] }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 478: Null dataQuality metadata container is rejected
  await runTest("Null dataQuality metadata container is rejected safely", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, dataQuality: null }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 479: Array dataQuality metadata container is rejected
  await runTest("Array dataQuality metadata container is rejected safely", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, dataQuality: [] }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 480: Numeric allCandlesValid values are rejected
  await runTest("Numeric allCandlesValid confirmation is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: {
        ...previousMarketData.body,
        dataQuality: {
          ...previousMarketData.body.dataQuality,
          allCandlesValid: 1
        }
      }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 481: Missing market validity flag is rejected
  await runTest("Missing market validity flag is rejected", async () => {
    const previousMarketData = mockMarketData;
    const marketData = { ...previousMarketData.body.marketData };
    delete marketData.isValid;
    mockMarketData = { status: 200, body: { ...previousMarketData.body, marketData } };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 482: Null market validity flag is rejected
  await runTest("Null market validity flag is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, marketData: { ...previousMarketData.body.marketData, isValid: null } }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 483: Whitespace-padded freshness label is rejected
  await runTest("Whitespace-padded freshness label is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, marketData: { ...previousMarketData.body.marketData, freshness: " FRESH " } }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 484: Numeric missing-candles flag is rejected
  await runTest("Numeric missing-candles flag is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, dataQuality: { ...previousMarketData.body.dataQuality, hasMissingCandles: 0 } }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  // TEST 485: Null all-candles-valid confirmation is rejected
  await runTest("Null all-candles-valid confirmation is rejected", async () => {
    const previousMarketData = mockMarketData;
    mockMarketData = {
      status: 200,
      body: { ...previousMarketData.body, dataQuality: { ...previousMarketData.body.dataQuality, allCandlesValid: null } }
    };
    try {
      const res = createResponse();
      await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "5min", profileType: "tick-activity" } }, res);
      assert.strictEqual(res.body.success, false);
      assert.strictEqual(res.body.status, "DATA_UNRELIABLE");
      assert.strictEqual(res.body.signal, "NO TRADE");
    } finally {
      mockMarketData = previousMarketData;
    }
  });

  console.log("\nAll Tick Activity API tests passed.");
}

runTests().catch(error => {
  console.error("TEST FAILED:", error);
  process.exitCode = 1;
});
