const assert = require("assert");
const {
  normalizeDukascopyCandles,
  summarizeCandleGaps,
  mapLowerTimeframeCandles,
  buildUtcMonthRanges,
  HOUR_MS,
  M15_MS
} = require("../lib/dukascopy-historical-data");

const base = Date.UTC(2026, 0, 5, 0, 0, 0);
const row = (timestamp, open = 100, high = 102, low = 99, close = 101) =>
  ({ timestamp, open, high, low, close, volume: 12 });

function test(name, fn) {
  fn();
  console.log("PASS " + name);
}

test("normalizes completed H1 candles into UTC records", () => {
  const result = normalizeDukascopyCandles([row(base)], "h1", base + HOUR_MS * 2);
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].datetime, "2026-01-05 00:00:00");
  assert.strictEqual(result[0].isOpen, false);
});

test("excludes the currently forming H1 candle", () => {
  const result = normalizeDukascopyCandles(
    [row(base), row(base + HOUR_MS)], "h1", base + HOUR_MS + 1000
  );
  assert.strictEqual(result.length, 1);
});

test("rejects duplicate timestamps", () => {
  assert.throws(() => normalizeDukascopyCandles(
    [row(base), row(base)], "h1", base + HOUR_MS * 2
  ), /Duplicate/);
});

test("rejects invalid OHLC geometry", () => {
  assert.throws(() => normalizeDukascopyCandles(
    [row(base, 100, 98, 99, 101)], "h1", base + HOUR_MS * 2
  ), /OHLC/);
});

test("rejects unsupported intervals", () => {
  assert.throws(() => normalizeDukascopyCandles([], "m5"), /Only h1 and m15/);
});

test("reports missing intervals without fabricating candles", () => {
  const candles = normalizeDukascopyCandles(
    [row(base), row(base + HOUR_MS * 3)], "h1", base + HOUR_MS * 4
  );
  const audit = summarizeCandleGaps(candles);
  assert.strictEqual(audit.missingBars, 2);
  assert.strictEqual(audit.gaps.length, 1);
});

test("maps M15 candles to the correct H1 parent index", () => {
  const parents = normalizeDukascopyCandles(
    [row(base), row(base + HOUR_MS)], "h1", base + HOUR_MS * 3
  );
  const lowerRows = [];
  for (let i = 0; i < 8; i++) lowerRows.push(row(base + i * M15_MS));
  const lower = normalizeDukascopyCandles(lowerRows, "m15", base + HOUR_MS * 3);
  const mapped = mapLowerTimeframeCandles(parents, lower);
  assert.strictEqual(mapped[0].length, 4);
  assert.strictEqual(mapped[1].length, 4);
  assert.strictEqual(mapped[0][0].datetime, "2026-01-05 00:00:00");
  assert.strictEqual(mapped[1][0].datetime, "2026-01-05 01:00:00");
});


test("does not use partial M15 coverage to resolve an H1 candle", () => {
  const parents = normalizeDukascopyCandles(
    [row(base)], "h1", base + HOUR_MS * 2
  );
  const lowerRows = [0, 1, 3].map(i => row(base + i * M15_MS));
  const lower = normalizeDukascopyCandles(lowerRows, "m15", base + HOUR_MS * 2);
  const mapped = mapLowerTimeframeCandles(parents, lower);
  assert.strictEqual(mapped[0], undefined);
});

test("splits a date range across UTC month boundaries without overlap", () => {
  assert.deepStrictEqual(buildUtcMonthRanges("2026-01-20", "2026-03-10"), [
    { from: "2026-01-20", to: "2026-02-01" },
    { from: "2026-02-01", to: "2026-03-01" },
    { from: "2026-03-01", to: "2026-03-10" }
  ]);
});

test("does not create an empty range when the end is exactly a month boundary", () => {
  assert.deepStrictEqual(buildUtcMonthRanges("2026-01-01", "2026-02-01"), [
    { from: "2026-01-01", to: "2026-02-01" }
  ]);
});

test("handles February in a leap year", () => {
  assert.deepStrictEqual(buildUtcMonthRanges("2024-02-28", "2024-03-02"), [
    { from: "2024-02-28", to: "2024-03-01" },
    { from: "2024-03-01", to: "2024-03-02" }
  ]);
});

test("rejects invalid or reversed UTC month ranges", () => {
  assert.throws(() => buildUtcMonthRanges("2026-02-30", "2026-03-01"), /valid UTC dates/);
  assert.throws(() => buildUtcMonthRanges("2026-13-01", "2027-01-01"), /valid UTC dates/);
  assert.throws(() => buildUtcMonthRanges("2026-03-01", "2026-02-01"), /valid UTC dates/);
});

console.log("All 12 Dukascopy historical-data tests passed.");
