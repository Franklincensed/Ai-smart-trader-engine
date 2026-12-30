const assert = require("assert");
const { getBiquoteMarketData } = require("../lib/biquote-market-data");

function responseBars(intervalMinutes = 5) {
  const now = Date.now();
  const latest = Math.floor(now / (intervalMinutes * 60000)) * intervalMinutes * 60000 -
    intervalMinutes * 60000;
  return [1, 0].map(offset => {
    const open = 3000 + offset;
    return {
      openTime: new Date(latest - offset * intervalMinutes * 60000).toISOString(),
      open, high: open + 2, low: open - 2, close: open + 1,
      volume: 0, tickVolume: 20, isOpen: false
    };
  });
}

(async () => {
  const originalFetch = global.fetch;
  try {
    // TEST 1: Existing callers retain the 30-candle default.
    let requestedUrl;
    global.fetch = async url => {
      requestedUrl = new URL(url);
      return { ok: true, json: async () => ({ bars: responseBars(5) }) };
    };
    const defaultResult = await getBiquoteMarketData("XAU/USD", "5min");
    assert.strictEqual(defaultResult.status, 200);
    assert.strictEqual(requestedUrl.searchParams.get("limit"), "30");
    console.log("Test 1 passed");

    // TEST 2: Historical simulation can request the documented 288 M5 bars.
    const fullHistory = await getBiquoteMarketData("XAU/USD", "5min", { limit: 288 });
    assert.strictEqual(fullHistory.status, 200);
    assert.strictEqual(requestedUrl.searchParams.get("limit"), "288");
    console.log("Test 2 passed");

    // TEST 3: The documented M1 rolling maximum is accepted.
    global.fetch = async url => {
      requestedUrl = new URL(url);
      return { ok: true, json: async () => ({ bars: responseBars(1) }) };
    };
    const oneMinute = await getBiquoteMarketData("XAU/USD", "1min", { limit: 300 });
    assert.strictEqual(oneMinute.status, 200);
    assert.strictEqual(requestedUrl.searchParams.get("limit"), "300");
    console.log("Test 3 passed");

    // TEST 4: A request beyond the documented M5 rolling window is rejected before fetch.
    let called = false;
    global.fetch = async () => { called = true; throw new Error("must not fetch"); };
    const tooMany = await getBiquoteMarketData("XAU/USD", "5min", { limit: 289 });
    assert.strictEqual(tooMany.status, 400);
    assert.strictEqual(called, false);
    console.log("Test 4 passed");

    // TEST 5: Invalid limits and invalid options are rejected safely.
    const badLimit = await getBiquoteMarketData("XAU/USD", "5min", { limit: 1 });
    assert.strictEqual(badLimit.status, 400);
    const badOptions = await getBiquoteMarketData("XAU/USD", "5min", null);
    assert.strictEqual(badOptions.status, 400);
    console.log("Test 5 passed");

    // TEST 6: A candle in the current M5 interval is marked open even when the provider says isOpen=false.
    {
      const intervalMs = 5 * 60000;
      const currentOpen = Math.floor(Date.now() / intervalMs) * intervalMs;
      global.fetch = async () => ({
        ok: true,
        json: async () => ({ bars: [
          { openTime: new Date(currentOpen).toISOString(), open: 3000, high: 3002, low: 2998, close: 3001, isOpen: false },
          { openTime: new Date(currentOpen - intervalMs).toISOString(), open: 2999, high: 3001, low: 2997, close: 3000, isOpen: false }
        ] })
      });
      const result = await getBiquoteMarketData("XAU/USD", "5min");
      assert.strictEqual(result.status, 200);
      assert.strictEqual(result.body.values[result.body.values.length - 1].isOpen, true);
      assert.strictEqual(result.body.marketData.isLiveCandle, true);
      assert.strictEqual(result.body.marketData.isCompletedCandle, false);
      console.log("Test 6 passed");
    }

    // TEST 7: A provider-declared open candle stays open even when its timestamp is old enough to have closed.
    {
      const intervalMs = 5 * 60000;
      const previousOpen = Math.floor(Date.now() / intervalMs) * intervalMs - intervalMs;
      global.fetch = async () => ({
        ok: true,
        json: async () => ({ bars: [
          { openTime: new Date(previousOpen).toISOString(), open: 3000, high: 3002, low: 2998, close: 3001, isOpen: true },
          { openTime: new Date(previousOpen - intervalMs).toISOString(), open: 2999, high: 3001, low: 2997, close: 3000, isOpen: false }
        ] })
      });
      const result = await getBiquoteMarketData("XAU/USD", "5min");
      assert.strictEqual(result.body.values[result.body.values.length - 1].isOpen, true);
      assert.strictEqual(result.body.marketData.isLiveCandle, true);
      console.log("Test 7 passed");
    }

    // TEST 8: A provider-declared closed candle from the previous interval remains completed.
    {
      const intervalMs = 5 * 60000;
      const previousOpen = Math.floor(Date.now() / intervalMs) * intervalMs - intervalMs;
      global.fetch = async () => ({
        ok: true,
        json: async () => ({ bars: [
          { openTime: new Date(previousOpen).toISOString(), open: 3000, high: 3002, low: 2998, close: 3001, isOpen: false },
          { openTime: new Date(previousOpen - intervalMs).toISOString(), open: 2999, high: 3001, low: 2997, close: 3000, isOpen: false }
        ] })
      });
      const result = await getBiquoteMarketData("XAU/USD", "5min");
      assert.strictEqual(result.body.values[result.body.values.length - 1].isOpen, false);
      assert.strictEqual(result.body.marketData.isCompletedCandle, true);
      console.log("Test 8 passed");
    }

    // TEST 9: A timestamp materially in the future is not silently accepted as completed market data.
    {
      const intervalMs = 5 * 60000;
      const futureOpen = Date.now() + 10000;
      global.fetch = async () => ({
        ok: true,
        json: async () => ({ bars: [
          { openTime: new Date(futureOpen).toISOString(), open: 3000, high: 3002, low: 2998, close: 3001, isOpen: false },
          { openTime: new Date(futureOpen - intervalMs).toISOString(), open: 2999, high: 3001, low: 2997, close: 3000, isOpen: false }
        ] })
      });
      const result = await getBiquoteMarketData("XAU/USD", "5min");
      assert.strictEqual(result.status, 200);
      assert.strictEqual(result.body.marketData.freshness, "INVALID_FUTURE_TIMESTAMP");
      assert.strictEqual(result.body.marketData.isValid, false);
      console.log("Test 9 passed");
    }

    // TEST 10: Current H4 candles are excluded from completed-candle consumers even if the provider flag is false.
    {
      const intervalMs = 4 * 60 * 60 * 1000;
      const currentOpen = Math.floor(Date.now() / intervalMs) * intervalMs;
      global.fetch = async () => ({
        ok: true,
        json: async () => ({ bars: [
          { openTime: new Date(currentOpen).toISOString(), open: 3000, high: 3002, low: 2998, close: 3001, isOpen: false },
          { openTime: new Date(currentOpen - intervalMs).toISOString(), open: 2999, high: 3001, low: 2997, close: 3000, isOpen: false }
        ] })
      });
      const result = await getBiquoteMarketData("XAU/USD", "4h");
      assert.strictEqual(result.body.values[result.body.values.length - 1].isOpen, true);
      assert.strictEqual(result.body.marketData.isCompletedCandle, false);
      console.log("Test 10 passed");
    }

  } finally {
    global.fetch = originalFetch;
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
