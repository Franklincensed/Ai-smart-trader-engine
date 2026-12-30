const assert = require("assert");
const { auditEntryQuality } = require("../lib/entry-quality-audit");

function candles(rows) {
  return rows.map((row, index) => ({
    open: row[0], high: row[1], low: row[2], close: row[3],
    datetime: `2026-01-01T00:${String(index).padStart(2, "0")}:00Z`
  }));
}
function signal(direction = "BULLISH", asOfIndex = 1, zone = { high: 105, low: 95 }) {
  return { direction, asOfIndex, breakerBlock: { zone } };
}
function backtest(signals) { return { success: true, signals }; }

// TEST 1: Reject malformed candles and unsuccessful walk-forward results.
{
  assert.strictEqual(auditEntryQuality([{ open: 1, high: 2, low: 0, close: 1 }], backtest([])).status, "INVALID_CANDLES");
  assert.strictEqual(auditEntryQuality(candles([[100, 101, 99, 100], [100, 101, 99, 100]]), { success: false, signals: [] }).status, "INVALID_BACKTEST");
  console.log("Test 1 passed");
}

// TEST 2: Compare next-candle-open entry against the first valid midpoint retest.
{
  const data = candles([
    [100, 101, 99, 100], [100, 101, 99, 100],
    [104, 106, 103, 105], [101, 104, 99, 102],
    [100, 103, 96, 98], [98, 100, 94, 96]
  ]);
  const result = auditEntryQuality(data, backtest([signal()]));
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.comparisons.nextCandleOpen.trades.length, 1);
  assert.strictEqual(result.comparisons.nextCandleOpen.trades[0].entryPrice, 104);
  assert.strictEqual(result.comparisons.breakerMidpointRetest.trades.length, 1);
  assert.strictEqual(result.comparisons.breakerMidpointRetest.trades[0].entryPrice, 100);
  assert.strictEqual(result.comparisons.breakerMidpointRetest.trades[0].entryIndex, 3);
  console.log("Test 2 passed");
}

// TEST 3: A missing retest is reported as pending rather than inventing a fill.
{
  const data = candles([
    [100, 101, 99, 100], [100, 101, 99, 100],
    [110, 112, 108, 111], [112, 114, 111, 113]
  ]);
  const result = auditEntryQuality(data, backtest([signal()]));
  assert.strictEqual(result.comparisons.breakerMidpointRetest.statistics.tradesExecuted, 0);
  assert.strictEqual(result.comparisons.breakerMidpointRetest.statistics.retestsNotFound, 1);
  console.log("Test 3 passed");
}

// TEST 4: Bearish retests use the same midpoint logic and place stops above the zone.
{
  const data = candles([
    [100, 101, 99, 100], [100, 101, 99, 100],
    [96, 98, 94, 95], [100, 103, 99, 102],
    [103, 106, 101, 104]
  ]);
  const result = auditEntryQuality(data, backtest([signal("BEARISH")]));
  const trade = result.comparisons.breakerMidpointRetest.trades[0];
  assert.strictEqual(trade.entryPrice, 100);
  assert.strictEqual(trade.stopPrice, 105);
  console.log("Test 4 passed");
}

// TEST 5: Same-candle stop and target touches resolve conservatively as stop-first.
{
  const data = candles([
    [100, 101, 99, 100], [100, 101, 99, 100],
    [100, 111, 89, 100], [100, 101, 99, 100]
  ]);
  const result = auditEntryQuality(data, backtest([signal()]));
  assert.strictEqual(result.comparisons.nextCandleOpen.trades[0].exitReason, "STOP_FIRST_SAME_CANDLE");
  console.log("Test 5 passed");
}

// TEST 6: Invalid options are rejected.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100]]);
  for (const options of [{ riskReward: 0 }, { riskReward: 21 }, { stopBuffer: -1 }]) {
    assert.strictEqual(auditEntryQuality(data, backtest([]), options).status, "INVALID_OPTIONS");
  }
  console.log("Test 6 passed");
}
