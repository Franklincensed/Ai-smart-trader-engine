const assert = require("assert");
const {
  normalizeDukascopyCandles, summarizeCandleGaps, mapLowerTimeframeCandles,
  buildUtcMonthRanges, INTERVAL_MS, HOUR_MS, M15_MS
} = require("../lib/dukascopy-historical-data");

const base = Date.UTC(2026, 0, 5, 0, 0, 0);
const row = (timestamp, open = 100, high = 102, low = 99, close = 101) =>
  ({ timestamp, open, high, low, close, volume: 12 });
function test(name, fn) { fn(); console.log("PASS " + name); }

test("normalizes completed H1 candles into UTC records", () => {
  const result = normalizeDukascopyCandles([row(base)], "h1", base + HOUR_MS * 2);
  assert.strictEqual(result.length, 1);
  assert.strictEqual(result[0].datetime, "2026-01-05 00:00:00");
  assert.strictEqual(result[0].isOpen, false);
});
test("excludes the currently forming H1 candle", () => {
  const result = normalizeDukascopyCandles([row(base), row(base + HOUR_MS)], "h1", base + HOUR_MS + 1000);
  assert.strictEqual(result.length, 1);
});
test("rejects duplicate timestamps", () => {
  assert.throws(() => normalizeDukascopyCandles([row(base), row(base)], "h1", base + HOUR_MS * 2), /Duplicate/);
});
test("rejects invalid OHLC geometry", () => {
  assert.throws(() => normalizeDukascopyCandles([row(base, 100, 98, 99, 101)], "h1", base + HOUR_MS * 2), /OHLC/);
});
test("rejects unsupported intervals", () => {
  assert.throws(() => normalizeDukascopyCandles([], "m30"), /Unsupported interval/);
});
test("reports missing intervals without fabricating candles", () => {
  const candles = normalizeDukascopyCandles([row(base), row(base + HOUR_MS * 3)], "h1", base + HOUR_MS * 4);
  const audit = summarizeCandleGaps(candles);
  assert.strictEqual(audit.missingBars, 2);
  assert.strictEqual(audit.gaps.length, 1);
});
test("maps M15 candles to the correct H1 parent index", () => {
  const parents = normalizeDukascopyCandles([row(base), row(base + HOUR_MS)], "h1", base + HOUR_MS * 3);
  const lowerRows = Array.from({length: 8}, (_, i) => row(base + i * M15_MS));
  const lower = normalizeDukascopyCandles(lowerRows, "m15", base + HOUR_MS * 3);
  const mapped = mapLowerTimeframeCandles(parents, lower);
  assert.strictEqual(mapped[0].length, 4);
  assert.strictEqual(mapped[1].length, 4);
  assert.strictEqual(mapped[0][0].datetime, "2026-01-05 00:00:00");
  assert.strictEqual(mapped[1][0].datetime, "2026-01-05 01:00:00");
});
test("does not use partial M15 coverage to resolve an H1 candle", () => {
  const parents = normalizeDukascopyCandles([row(base)], "h1", base + HOUR_MS * 2);
  const lowerRows = [0, 1, 3].map(i => row(base + i * M15_MS));
  const lower = normalizeDukascopyCandles(lowerRows, "m15", base + HOUR_MS * 2);
  assert.strictEqual(mapLowerTimeframeCandles(parents, lower)[0], undefined);
});
test("splits a date range across UTC month boundaries without overlap", () => {
  assert.deepStrictEqual(buildUtcMonthRanges("2026-01-20", "2026-03-10"), [
    {from:"2026-01-20",to:"2026-02-01"},{from:"2026-02-01",to:"2026-03-01"},{from:"2026-03-01",to:"2026-03-10"}
  ]);
});
test("does not create an empty range at month boundary", () => {
  assert.deepStrictEqual(buildUtcMonthRanges("2026-01-01","2026-02-01"), [{from:"2026-01-01",to:"2026-02-01"}]);
});
test("handles February in a leap year", () => {
  assert.deepStrictEqual(buildUtcMonthRanges("2024-02-28","2024-03-02"), [
    {from:"2024-02-28",to:"2024-03-01"},{from:"2024-03-01",to:"2024-03-02"}
  ]);
});
test("rejects invalid or reversed UTC month ranges", () => {
  assert.throws(() => buildUtcMonthRanges("2026-02-30","2026-03-01"), /valid UTC dates/);
  assert.throws(() => buildUtcMonthRanges("2026-13-01","2027-01-01"), /valid UTC dates/);
  assert.throws(() => buildUtcMonthRanges("2026-03-01","2026-02-01"), /valid UTC dates/);
});
test("normalizes M1, M5, M15 and H4 candle intervals", () => {
  for (const interval of ["m1","m5","m15","h4"]) {
    const ms = INTERVAL_MS[interval];
    const candles = normalizeDukascopyCandles([row(base)], interval, base + ms * 2);
    assert.strictEqual(candles.length, 1);
    assert.strictEqual(candles[0].timestamp, base);
  }
});
test("maps five complete M1 candles to each M5 parent", () => {
  const parents = normalizeDukascopyCandles([row(base)], "m5", base + INTERVAL_MS.m5 * 2);
  const lowerRows = Array.from({length:5},(_,i)=>row(base+i*INTERVAL_MS.m1));
  const lower = normalizeDukascopyCandles(lowerRows,"m1",base+INTERVAL_MS.m5*2);
  assert.strictEqual(mapLowerTimeframeCandles(parents,lower,"m5","m1")[0].length,5);
});
test("maps three complete M5 candles to each M15 parent", () => {
  const parents = normalizeDukascopyCandles([row(base)],"m15",base+INTERVAL_MS.m15*2);
  const lowerRows = Array.from({length:3},(_,i)=>row(base+i*INTERVAL_MS.m5));
  const lower = normalizeDukascopyCandles(lowerRows,"m5",base+INTERVAL_MS.m15*2);
  assert.strictEqual(mapLowerTimeframeCandles(parents,lower,"m15","m5")[0].length,3);
});
test("maps four complete H1 candles to each H4 parent", () => {
  const parents = normalizeDukascopyCandles([row(base)],"h4",base+INTERVAL_MS.h4*2);
  const lowerRows = Array.from({length:4},(_,i)=>row(base+i*INTERVAL_MS.h1));
  const lower = normalizeDukascopyCandles(lowerRows,"h1",base+INTERVAL_MS.h4*2);
  assert.strictEqual(mapLowerTimeframeCandles(parents,lower,"h4","h1")[0].length,4);
});
test("rejects a lower timeframe that is larger than the parent", () => {
  const parents = normalizeDukascopyCandles([row(base)],"m1",base+INTERVAL_MS.m1*2);
  assert.throws(()=>mapLowerTimeframeCandles(parents,[], "m1","m5"),/divide the parent/);
});

console.log("All 17 Dukascopy historical-data tests passed.");
