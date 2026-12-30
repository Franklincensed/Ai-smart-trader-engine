const assert = require("assert");
const {
  getBiquoteLowerTimeframeCandles
} = require("../lib/biquote-intrabar-data");

const parents = (intervalMinutes, count = 2) => Array.from({ length: count }, (_, i) => ({
  datetime: new Date(Date.UTC(2026, 0, 1, 0, 0) + i * intervalMinutes * 60000)
    .toISOString().replace("T", " ").slice(0, 19),
  open: 100, high: 103, low: 97, close: 101
}));

function fetchBars(intervalMinutes, start, count) {
  return Array.from({ length: count }, (_, i) => {
    const open = 100 + i;
    return {
      openTime: new Date(start + i * intervalMinutes * 60000).toISOString(),
      open, high: open + 2, low: open - 2, close: open + 1,
      isOpen: false, backfilled: false
    };
  });
}
function mockFetch(bars) {
  return async url => ({
    ok: true,
    status: 200,
    json: async () => ({ bars }),
    requestedUrl: url
  });
}

(async () => {
  // TEST 1: M15 parents resolve only from three contiguous completed M5 children.
  {
    const p = parents(15);
    const start = Date.parse(p[0].datetime.replace(" ", "T") + "Z");
    let requested;
    const result = await getBiquoteLowerTimeframeCandles("XAU/USD", p, [0], {
      parentInterval: "15min",
      fetchImpl: async url => { requested = new URL(url); return { ok: true, json: async () => ({ bars: fetchBars(5, start, 3) }) }; }
    });
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.coveredIndices, [0]);
    assert.strictEqual(result.lowerTimeframeCandlesByIndex[0].length, 3);
    assert.strictEqual(requested.searchParams.get("interval"), "5m");
    assert.strictEqual(requested.searchParams.get("limit"), "288");
    console.log("Test 1 passed");
  }

  // TEST 2: H1 parents resolve from four M15 children and use the documented M15 history cap.
  {
    const p = parents(60);
    const start = Date.parse(p[0].datetime.replace(" ", "T") + "Z");
    let requested;
    const result = await getBiquoteLowerTimeframeCandles("XAU/USD", p, [0], {
      parentInterval: "1h",
      fetchImpl: async url => { requested = new URL(url); return { ok: true, json: async () => ({ bars: fetchBars(15, start, 4) }) }; }
    });
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.coveredIndices, [0]);
    assert.strictEqual(result.lowerTimeframeCandlesByIndex[0].length, 4);
    assert.strictEqual(requested.searchParams.get("interval"), "15m");
    assert.strictEqual(requested.searchParams.get("limit"), "192");
    console.log("Test 2 passed");
  }

  // TEST 3: H4 parents resolve from four M1H children, not from M15 or M5 data.
  {
    const p = parents(240);
    const start = Date.parse(p[0].datetime.replace(" ", "T") + "Z");
    let requested;
    const result = await getBiquoteLowerTimeframeCandles("XAU/USD", p, [0], {
      parentInterval: "4h",
      fetchImpl: async url => { requested = new URL(url); return { ok: true, json: async () => ({ bars: fetchBars(60, start, 4) }) }; }
    });
    assert.strictEqual(result.success, true);
    assert.deepStrictEqual(result.coveredIndices, [0]);
    assert.strictEqual(result.lowerTimeframeCandlesByIndex[0].length, 4);
    assert.strictEqual(requested.searchParams.get("interval"), "1h");
    assert.strictEqual(requested.searchParams.get("limit"), "168");
    console.log("Test 3 passed");
  }

  // TEST 4: M1 analysis does not request a coarser OHLC feed as fake intrabar evidence.
  {
    const p = parents(1);
    let called = false;
    const result = await getBiquoteLowerTimeframeCandles("XAU/USD", p, [0], {
      parentInterval: "1min",
      fetchImpl: async () => { called = true; throw new Error("must not fetch"); }
    });
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.status, "TICK_DATA_REQUIRED");
    assert.deepStrictEqual(result.tickDataRequiredIndices, [0]);
    assert.strictEqual(called, false);
    console.log("Test 4 passed");
  }

  // TEST 5: A missing child in any supported timeframe leaves the parent unresolved.
  {
    const p = parents(15);
    const start = Date.parse(p[0].datetime.replace(" ", "T") + "Z");
    const bars = fetchBars(5, start, 3).filter((_, index) => index !== 1);
    const result = await getBiquoteLowerTimeframeCandles("XAU/USD", p, [0], {
      parentInterval: "15min", fetchImpl: mockFetch(bars)
    });
    assert.deepStrictEqual(result.coveredIndices, []);
    assert.deepStrictEqual(result.unresolvedIndices, [0]);
    console.log("Test 5 passed");
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
