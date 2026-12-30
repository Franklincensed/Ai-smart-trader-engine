const assert = require("assert");
const { simulateSweepStructureTrades } = require("../lib/historical-trade-simulator");

function candles(rows) {
  return rows.map((row, index) => ({
    open: row[0], high: row[1], low: row[2], close: row[3],
    datetime: `2026-01-01T00:${String(index).padStart(2, "0")}:00Z`
  }));
}
function signal(direction = "BULLISH", asOfIndex = 1, zone = { high: 100, low: 95, midpoint: 97.5 }) {
  return {
    direction, asOfIndex, sweepIndex: 0, structureIndex: 1,
    breakerConfirmationIndex: 1,
    breakerBlock: { direction, zone }
  };
}
function backtest(signals) { return { success: true, signals }; }

// TEST 1: Reject malformed candle input.
{
  const result = simulateSweepStructureTrades([{ open: 1, high: 2, low: 0, close: 1 }], backtest([]));
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INVALID_CANDLES");
  console.log("Test 1 passed");
}

// TEST 2: Reject an unsuccessful or malformed walk-forward result.
{
  const result = simulateSweepStructureTrades(candles([[100, 101, 99, 100], [100, 101, 99, 100]]), { success: false, signals: [] });
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INVALID_BACKTEST");
  console.log("Test 2 passed");
}

// TEST 3: Reject invalid risk/reward and execution-cost options.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 101, 99, 100]]);
  for (const options of [{ riskReward: 0 }, { spread: -1 }, { slippage: NaN }, { stopBuffer: Infinity }]) {
    const result = simulateSweepStructureTrades(data, backtest([signal()]), options);
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.status, "INVALID_OPTIONS");
  }
  console.log("Test 3 passed");
}

// TEST 4: Enter on the candle immediately after the completed confirmation candle.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 103, 99, 102], [102, 104, 101, 103]]);
  const result = simulateSweepStructureTrades(data, backtest([signal()]));
  assert.strictEqual(result.trades.length, 1);
  assert.strictEqual(result.trades[0].entryIndex, 2);
  assert.strictEqual(result.trades[0].entryPrice, 100);
  console.log("Test 4 passed");
}

// TEST 5: Bullish stop is placed below the Breaker Block zone and can close the trade.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 101, 94, 96]]);
  const result = simulateSweepStructureTrades(data, backtest([signal()]));
  assert.strictEqual(result.trades[0].stopPrice, 95);
  assert.strictEqual(result.trades[0].exitReason, "STOP_LOSS");
  assert.strictEqual(result.trades[0].result, "LOSS");
  console.log("Test 5 passed");
}

// TEST 6: A bullish target hit records a win at the configured reward multiple.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 99, 110]]);
  const result = simulateSweepStructureTrades(data, backtest([signal()]), { riskReward: 2 });
  assert.strictEqual(result.trades[0].targetPrice, 110);
  assert.strictEqual(result.trades[0].exitReason, "TAKE_PROFIT");
  assert.strictEqual(result.trades[0].result, "WIN");
  assert.strictEqual(result.trades[0].realizedR, 2);
  console.log("Test 6 passed");
}

// TEST 7: Bearish trades mirror bullish stop and target calculations.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 101, 89, 90]]);
  const result = simulateSweepStructureTrades(data, backtest([signal("BEARISH", 1, { high: 105, low: 100, midpoint: 102.5 })]));
  assert.strictEqual(result.trades[0].side, "SHORT");
  assert.strictEqual(result.trades[0].stopPrice, 105);
  assert.strictEqual(result.trades[0].targetPrice, 90);
  assert.strictEqual(result.trades[0].exitReason, "TAKE_PROFIT");
  console.log("Test 7 passed");
}

// TEST 8: Spread and slippage are charged adversely on both entry and exit.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 99, 110]]);
  const result = simulateSweepStructureTrades(data, backtest([signal()]), { spread: 2, slippage: 0.5 });
  const trade = result.trades[0];
  assert.strictEqual(trade.entryPrice, 101.5);
  assert.strictEqual(trade.exitPrice, 108.5);
  assert.strictEqual(trade.pnl, 7);
  assert.strictEqual(trade.realizedR, 7 / 6.5);
  console.log("Test 8 passed");
}

// TEST 9: If stop and target are both inside one OHLC candle, assume stop first.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 94, 100]]);
  const result = simulateSweepStructureTrades(data, backtest([signal()]));
  assert.strictEqual(result.trades[0].exitReason, "STOP_LOSS_SAME_CANDLE_AS_TARGET");
  assert.strictEqual(result.trades[0].result, "LOSS");
  console.log("Test 9 passed");
}

// TEST 10: A signal on the last candle is skipped because no next-candle entry exists.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100]]);
  const result = simulateSweepStructureTrades(data, backtest([signal("BULLISH", 1)]));
  assert.strictEqual(result.trades.length, 0);
  assert.strictEqual(result.skipped[0].reason, "NO_CANDLE_AFTER_CONFIRMATION");
  console.log("Test 10 passed");
}

// TEST 11: A structurally invalid stop and malformed signal are safely skipped.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 101, 99, 100]]);
  const result = simulateSweepStructureTrades(data, backtest([
    signal("BULLISH", 1, { high: 102, low: 101, midpoint: 101.5 }),
    { direction: "SIDEWAYS", asOfIndex: 1 }
  ]));
  assert.strictEqual(result.trades.length, 0);
  assert.strictEqual(result.skipped.length, 2);
  assert.strictEqual(result.skipped[0].reason, "STOP_NOT_BEYOND_ENTRY");
  assert.strictEqual(result.skipped[1].reason, "MISSING_OR_INVALID_SIGNAL_METADATA");
  console.log("Test 11 passed");
}

// TEST 12: An open trade is marked to the final close when no stop or target is hit.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 104, 99, 103], [103, 105, 102, 104]]);
  const result = simulateSweepStructureTrades(data, backtest([signal()]));
  assert.strictEqual(result.trades[0].exitReason, "END_OF_DATA");
  assert.strictEqual(result.trades[0].exitIndex, 3);
  assert.strictEqual(result.trades[0].pnl, 4);
  console.log("Test 12 passed");
}

// TEST 13: Aggregate statistics match the executed trade outcomes.
{
  const data = candles([
    [100, 101, 99, 100], [100, 101, 99, 100],
    [100, 111, 99, 110], [100, 101, 94, 96],
    [100, 104, 99, 103]
  ]);
  const result = simulateSweepStructureTrades(data, backtest([
    signal("BULLISH", 1), { ...signal("BULLISH", 2), sweepIndex: 1, structureIndex: 2, breakerConfirmationIndex: 2 }
  ]));
  assert.strictEqual(result.statistics.tradesExecuted, 2);
  assert.strictEqual(result.statistics.wins, 1);
  assert.strictEqual(result.statistics.losses, 1);
  assert.strictEqual(result.statistics.winRatePercent, 50);
  console.log("Test 13 passed");
}

// TEST 14: A positive stop buffer widens the structural risk distance.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 101, 90, 96]]);
  const result = simulateSweepStructureTrades(data, backtest([signal()]), { stopBuffer: 1 });
  assert.strictEqual(result.trades[0].stopPrice, 94);
  console.log("Test 14 passed");
}

// TEST 15: Duplicate setup identities are not executed twice.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 99, 110]]);
  const repeated = signal();
  const result = simulateSweepStructureTrades(data, backtest([repeated, { ...repeated }]));
  assert.strictEqual(result.trades.length, 1);
  assert.strictEqual(result.skipped[0].reason, "DUPLICATE_SIGNAL");
  console.log("Test 15 passed");
}


// TEST 16: A lower-timeframe sequence resolves an ambiguous parent candle as stop-first.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 94, 100]]);
  const lower = [
    { open: 100, high: 104, low: 96, close: 102 },
    { open: 102, high: 105, low: 94, close: 96 }
  ];
  const result = simulateSweepStructureTrades(data, backtest([signal()]), {
    lowerTimeframeCandlesByIndex: { 2: lower }
  });
  assert.strictEqual(result.trades[0].exitReason, "STOP_LOSS_LOWER_TIMEFRAME");
  assert.strictEqual(result.executionAssumptions.ambiguityResolution.lowerTimeframe, 1);
  console.log("Test 16 passed");
}

// TEST 17: A lower-timeframe target touch before a later stop touch records take-profit.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 94, 100]]);
  const lower = [
    { open: 100, high: 111, low: 99, close: 108 },
    { open: 108, high: 109, low: 94, close: 96 }
  ];
  const result = simulateSweepStructureTrades(data, backtest([signal()]), {
    lowerTimeframeCandlesByIndex: { 2: lower }
  });
  assert.strictEqual(result.trades[0].exitReason, "TAKE_PROFIT_LOWER_TIMEFRAME");
  assert.strictEqual(result.trades[0].result, "WIN");
  assert.strictEqual(result.trades[0].pnl, 10);
  console.log("Test 17 passed");
}

// TEST 18: If a lower-timeframe candle also touches both levels, retain stop-first fallback.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 94, 100]]);
  const lower = [
    { open: 100, high: 111, low: 94, close: 100 }
  ];
  const result = simulateSweepStructureTrades(data, backtest([signal()]), {
    lowerTimeframeCandlesByIndex: { 2: lower }
  });
  assert.strictEqual(result.trades[0].exitReason, "STOP_LOSS_SAME_CANDLE_AS_TARGET");
  assert.strictEqual(result.executionAssumptions.ambiguityResolution.stopFirstFallback, 1);
  console.log("Test 18 passed");
}

// TEST 19: Ordered tick data takes priority and resolves target-before-stop.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 94, 100]]);
  const ticks = [
    { timestamp: 1000, price: 100 },
    { timestamp: 1001, price: 111 },
    { timestamp: 1002, price: 105 },
    { timestamp: 1003, price: 94 }
  ];
  const lower = [{ open: 100, high: 111, low: 94, close: 100 }];
  const result = simulateSweepStructureTrades(data, backtest([signal()]), {
    tickDataByIndex: { 2: ticks },
    lowerTimeframeCandlesByIndex: { 2: lower }
  });
  assert.strictEqual(result.trades[0].exitReason, "TAKE_PROFIT_TICK_DATA");
  assert.strictEqual(result.executionAssumptions.ambiguityResolution.tickData, 1);
  assert.strictEqual(result.executionAssumptions.ambiguityResolution.lowerTimeframe, 0);
  console.log("Test 19 passed");
}

// TEST 20: Invalid tick chronology is ignored and valid lower-timeframe data is used.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 94, 100]]);
  const ticks = [
    { timestamp: 1002, price: 111 },
    { timestamp: 1001, price: 94 }
  ];
  const lower = [
    { open: 100, high: 111, low: 99, close: 108 },
    { open: 108, high: 109, low: 94, close: 96 }
  ];
  const result = simulateSweepStructureTrades(data, backtest([signal()]), {
    tickDataByIndex: { 2: ticks },
    lowerTimeframeCandlesByIndex: { 2: lower }
  });
  assert.strictEqual(result.trades[0].exitReason, "TAKE_PROFIT_LOWER_TIMEFRAME");
  assert.strictEqual(result.executionAssumptions.ambiguityResolution.tickData, 0);
  assert.strictEqual(result.executionAssumptions.ambiguityResolution.lowerTimeframe, 1);
  console.log("Test 20 passed");
}


// TEST 21: Compare 2:1, 3:1, 4:1 and 5:1 using the same historical setup.
{
  const { compareSweepStructureRiskRewards } = require("../lib/historical-trade-simulator");
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 99, 110], [110, 112, 108, 111]]);
  const result = compareSweepStructureRiskRewards(data, backtest([signal()]));
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(result.riskRewardMultiples, [2, 3, 4, 5]);
  assert(result.comparisons.every(item => item.statistics.tradesExecuted === 1));
  console.log("Test 21 passed");
}

// TEST 22: RR variants retain identical entry and structural stop on the same setup.
{
  const { compareSweepStructureRiskRewards } = require("../lib/historical-trade-simulator");
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 99, 110]]);
  const result = compareSweepStructureRiskRewards(data, backtest([signal()]));
  const trades = result.simulations.map(item => item.trades[0]);
  assert(trades.every(t => t.entryIndex === trades[0].entryIndex && t.entryPrice === trades[0].entryPrice && t.stopPrice === trades[0].stopPrice));
  console.log("Test 22 passed");
}

// TEST 23: The 3:1 target is calculated from the same initial structural risk.
{
  const { compareSweepStructureRiskRewards } = require("../lib/historical-trade-simulator");
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 99, 110]]);
  const result = compareSweepStructureRiskRewards(data, backtest([signal()]));
  const trade = result.simulations.find(item => item.riskReward === 3).trades[0];
  assert.strictEqual(trade.targetPrice, trade.entryPrice + trade.initialRisk * 3);
  assert.strictEqual(trade.riskRewardTarget, 3);
  console.log("Test 23 passed");
}

// TEST 24: Invalid, duplicate, empty and excessive RR comparison lists are rejected.
{
  const { compareSweepStructureRiskRewards } = require("../lib/historical-trade-simulator");
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 101, 99, 100]]);
  for (const riskRewardMultiples of [[], [2, 2], [0, 3], [NaN], [21], Array(9).fill(2)]) {
    const result = compareSweepStructureRiskRewards(data, backtest([signal()]), { riskRewardMultiples });
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.status, "INVALID_OPTIONS");
  }
  console.log("Test 24 passed");
}

// TEST 25: Invalid underlying simulation cannot be reported as a comparison.
{
  const { compareSweepStructureRiskRewards } = require("../lib/historical-trade-simulator");
  const result = compareSweepStructureRiskRewards([{ open: 1, high: 2, low: 0, close: 1 }], backtest([]));
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.status, "INVALID_CANDLES");
  console.log("Test 25 passed");
}


// TEST 26: Executed historical trades retain the signal's setup evidence without changing execution.
{
  const data = candles([[100, 101, 99, 100], [100, 101, 99, 100], [100, 111, 99, 110]]);
  const setupEvidence = {
    asOfIndex: 1,
    sweep: { type: "BULLISH_SSL_SWEEP", index: 0 },
    structure: { event: "BULLISH_BOS", brokenLevel: 100, index: 1 },
    fvg: { formedAtIndex: 1 },
    orderBlock: { originIndex: 0, displacementIndex: 1 },
    breakerBlock: { invalidationIndex: 1, retestIndex: 1, rejectionIndex: 1 }
  };
  const result = simulateSweepStructureTrades(data, backtest([{ ...signal(), setupEvidence }]));
  assert.strictEqual(result.trades.length, 1);
  assert.deepStrictEqual(result.trades[0].setupEvidence, setupEvidence);
  assert.strictEqual(result.trades[0].entryIndex, 2);
  assert.strictEqual(result.trades[0].exitReason, "TAKE_PROFIT");
  console.log("Test 26 passed");
}
