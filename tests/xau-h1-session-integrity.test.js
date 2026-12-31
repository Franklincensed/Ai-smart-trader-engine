const assert = require("assert");
const { assessH1SessionGaps } = require("../lib/xau-h1-session-integrity");

function candles(...timestamps) {
  return timestamps.map(datetime => ({
    datetime, open: 100, high: 101, low: 99, close: 100, isOpen: false
  }));
}

// TEST 1: The winter XAU/USD daily rollover gap is recognized, not treated as missing data.
{
  const result = assessH1SessionGaps(candles(
    "2026-12-30 20:00:00",
    "2026-12-30 21:00:00",
    "2026-12-30 23:00:00"
  ));
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.expectedSessionGaps.length, 1);
  assert.strictEqual(result.unexpectedShortGaps.length, 0);
  assert.strictEqual(result.expectedSessionGaps[0].reason, "XAU_DAILY_ROLLOVER");
  console.log("Test 1 passed");
}

// TEST 2: A two-hour gap away from the scheduled rollover remains a blocking integrity failure.
{
  const result = assessH1SessionGaps(candles(
    "2026-12-30 09:00:00",
    "2026-12-30 10:00:00",
    "2026-12-30 12:00:00"
  ));
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.unexpectedShortGaps.length, 1);
  console.log("Test 2 passed");
}

// TEST 3: The summer XAU/USD rollover is recognized at its daylight-saving UTC hour.
{
  const result = assessH1SessionGaps(candles(
    "2026-07-08 19:00:00",
    "2026-07-08 20:00:00",
    "2026-07-08 22:00:00"
  ));
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.expectedSessionGaps.length, 1);
  console.log("Test 3 passed");
}

// TEST 4: A weekend-sized gap is exposed for review rather than silently counted as an ordinary missing H1 candle.
{
  const result = assessH1SessionGaps(candles(
    "2026-12-25 20:00:00",
    "2026-12-25 21:00:00",
    "2026-12-27 23:00:00"
  ));
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.extendedGaps.length, 1);
  assert.strictEqual(result.extendedGapReviewRequired, true);
  console.log("Test 4 passed");
}

// TEST 5: Duplicate or out-of-order timestamps fail closed.
{
  const result = assessH1SessionGaps(candles(
    "2026-12-30 10:00:00",
    "2026-12-30 10:00:00"
  ));
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INVALID_CHRONOLOGY");
  console.log("Test 5 passed");
}

console.log("All 5 XAU H1 session-integrity tests passed.");
