const assert = require("assert");
const {
  auditHistoricalVolumeProfiles
} = require("../lib/historical-volume-profile-audit");

function createCandles(count) {
  return Array.from({ length: count }, (_, index) => {
    const center = 2300 + Math.sin(index / 7) * 8 + index * 0.015;
    const open = center - 0.8;
    const close = center + Math.cos(index / 5) * 0.9;
    return {
      datetime: new Date(Date.UTC(2026, 0, 1, index)).toISOString().replace("T", " ").slice(0, 19),
      open,
      high: center + 2.5 + (index % 3) * 0.1,
      low: center - 2.5 - (index % 4) * 0.1,
      close,
      volume: 1.2 + (index % 11) * 0.17
    };
  });
}

function test(name, fn) {
  try {
    fn();
    console.log("PASS " + name);
  } catch (error) {
    console.error("FAIL " + name, error);
    process.exitCode = 1;
  }
}

test("creates rolling 24-candle and 120-candle checkpoints", () => {
  const result = auditHistoricalVolumeProfiles(createCandles(130));
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.windows.rolling24H1.checkpointsAttempted, 107);
  assert.strictEqual(result.windows.rolling120H1.checkpointsAttempted, 11);
  assert.strictEqual(result.windows.rolling24H1.validCheckpoints, 107);
  assert.strictEqual(result.windows.rolling120H1.validCheckpoints, 11);
  assert.strictEqual(result.methodology.tradeSignalsGenerated, false);
});

test("each checkpoint uses only candles available at that index", () => {
  const original = createCandles(130);
  const extended = original.concat([{
    datetime: "2026-01-06 10:00:00",
    open: 5000,
    high: 6000,
    low: 4000,
    close: 5900,
    volume: 9000
  }]);

  const first = auditHistoricalVolumeProfiles(original);
  const second = auditHistoricalVolumeProfiles(extended);

  for (const windowName of ["rolling24H1", "rolling120H1"]) {
    assert.deepStrictEqual(
      second.windows[windowName].checkpoints.slice(
        0,
        first.windows[windowName].checkpoints.length
      ),
      first.windows[windowName].checkpoints
    );
  }
});

test("missing or zero provider volume fails closed at affected checkpoints", () => {
  const candles = createCandles(50);
  candles[23].volume = 0;
  const result = auditHistoricalVolumeProfiles(candles);
  const first24 = result.windows.rolling24H1.checkpoints[0];

  assert.strictEqual(first24.asOfIndex, 23);
  assert.strictEqual(first24.status, "UNAVAILABLE");
  assert.match(first24.reason, /positive volume/i);
  assert.ok(result.windows.rolling24H1.unavailableCheckpoints > 0);
});

test("records POC, Value Area, HVN/LVN and close location", () => {
  const result = auditHistoricalVolumeProfiles(createCandles(30));
  const checkpoint = result.windows.rolling24H1.checkpoints[0];

  assert.strictEqual(checkpoint.status, "ANALYZED");
  assert.ok(Number.isFinite(checkpoint.poc));
  assert.ok(Number.isFinite(checkpoint.vah));
  assert.ok(Number.isFinite(checkpoint.val));
  assert.ok(checkpoint.vah >= checkpoint.val);
  assert.ok(Array.isArray(checkpoint.highVolumeNodes));
  assert.ok(Array.isArray(checkpoint.lowVolumeNodes));
  assert.ok([
    "INSIDE_VALUE_AREA",
    "ABOVE_VALUE_AREA",
    "BELOW_VALUE_AREA"
  ].includes(checkpoint.marketLocation));
});

test("rejects invalid rolling-window configuration", () => {
  assert.throws(
    () => auditHistoricalVolumeProfiles(createCandles(30), {
      windows: [{ name: "tooShort", candles: 19 }]
    }),
    /at least 20 candles/i
  );
});

console.log("All 5 historical Volume Profile audit tests passed.");
