const assert = require("assert");
const Module = require("module");

const state = {
  marketResult: null,
  marketResultSequence: null,
  backtestResult: null,
  simulationResult: null,
  marketCalls: [],
  backtestCalls: [],
  simulationCalls: [],
  multiTimeframeResult: null,
  multiTimeframeCalls: [],
  precisionEntryResult: null,
  precisionEntryCalls: [],
  replayResult: null,
  replayCalls: [],
  h1ReplayCalls: [],
  synchronizedCandles: null,
  auditResult: { success: true, method: "TEST_AUDIT", snapshots: [], summary: {} },
  auditCalls: []
};

const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === "../lib/biquote-market-data") {
    return {
      getBiquoteMarketData: async (symbol, interval, options) => {
        const index = state.marketCalls.length;
        state.marketCalls.push({ symbol, interval, options });
        return state.marketResultSequence
          ? state.marketResultSequence[index]
          : state.marketResult;
      },
      allowedSymbols: ["XAU/USD", "EUR/USD", "GBP/USD", "USD/JPY", "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD", "EUR/JPY", "GBP/JPY", "BTC/USD", "ETH/USD"],
      allowedIntervals: ["1min", "5min", "15min", "1h", "4h"]
    };
  }
  if (request === "../lib/sweep-structure-backtest") {
    return {
      backtestSweepStructureConfluence: candles => {
        state.backtestCalls.push(candles);
        return state.backtestResult;
      }
    };
  }
  if (request === "../lib/biquote-historical-simulation") {
    return {
      simulateSweepStructureTradesWithBiquoteData: async (...args) => {
        state.simulationCalls.push(args);
        return state.simulationResult;
      }
    };
  }
  if (request === "../lib/multi-timeframe-confluence") {
    return {
      analyzeMultiTimeframeConfluence: candles => {
        state.multiTimeframeCalls.push(candles);
        return state.multiTimeframeResult;
      },
      synchronizeCandles: candles => ({
        success: true, asOfTimestamp: Date.UTC(2026, 0, 1),
        candlesByTimeframe: state.synchronizedCandles || candles
      })
    };
  }
  if (request === "../lib/order-block-breaker-audit") {
    return {
      buildOrderBlockBreakerAudit: (...args) => {
        state.auditCalls.push(args);
        return state.auditResult;
      }
    };
  }
  if (request === "../lib/m1-precision-entry") {
    return {
      analyzeM1PrecisionEntry: (candles, options) => {
        state.precisionEntryCalls.push({ candles, options });
        return state.precisionEntryResult;
      },
      replayM1PrecisionEntries: (candles, options) => {
        state.replayCalls.push({ candles, options });
        return state.replayResult;
      },
      replayM1PrecisionEntriesWithH1Bias: (m1Candles, h1Candles, options) => {
        state.h1ReplayCalls.push({ m1Candles, h1Candles, options });
        return state.replayResult;
      }
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};

const apiPath = require.resolve("../api/market-data");
delete require.cache[apiPath];
const handler = require("../api/market-data");
Module._load = originalLoad;

function makeCandles(count = 15) {
  return Array.from({ length: count }, (_, index) => ({
    datetime: new Date(Date.UTC(2026, 0, 1, 0, index * 5)).toISOString().replace("T", " ").slice(0, 19),
    open: 100, high: 102, low: 98, close: 101,
    isOpen: false
  }));
}
function response() {
  return {
    statusCode: null,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}
function reset() {
  state.marketResultSequence = null;
  state.marketResult = {
    status: 200,
    body: {
      success: true,
      values: makeCandles(),
      dataQuality: { hasMissingCandles: false, allCandlesValid: true },
      marketData: { freshness: "STALE", dataDelaySeconds: 5000, latestCandle: "2026-01-01 01:10:00" }
    }
  };
  state.backtestResult = {
    success: true,
    method: "EXPANDING_WINDOW_COMPLETED_CANDLES",
    lookAheadProtected: true,
    statistics: { snapshotsEvaluated: 1, fullSequenceConfirmations: 1 },
    snapshots: [{
      asOfIndex: 15, datetime: "2026-01-01 01:15:00",
      status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
      breakerChronologyDiagnostics: {
        sweepIndex: 12, structureIndex: 14, sameDirectionBreakerCount: 1,
        chronologyCounts: { DISPLACEMENT_AT_OR_BEFORE_SWEEP: 1 },
        candidates: [{
          direction: "BEARISH", originalOrderBlockDirection: "BULLISH",
          originIndex: 8, displacementIndex: 10, invalidationIndex: 12,
          status: "INVALID_SOURCE", chronologyStatus: "DISPLACEMENT_AT_OR_BEFORE_SWEEP"
        }]
      }
    }]
  };
  state.simulationResult = {
    success: true,
    status: "SIMULATION_COMPLETE",
    trades: [{ exitReason: "TAKE_PROFIT_LOWER_TIMEFRAME" }],
    riskRewardComparison: {
      method: "SAME_WALK_FORWARD_SIGNALS_AND_EXECUTION_DATA_PER_RR_VARIANT",
      riskRewardMultiples: [2, 3, 4, 5],
      results: [2, 3, 4, 5].map(riskReward => ({ riskReward, statistics: { tradesExecuted: 1, wins: 1, losses: 0, breakeven: 0, winRatePercent: 100, totalPnl: 2, averagePnl: 2, averageRealizedR: 2 } }))
    },
    intrabarData: { status: "INTRABAR_COVERAGE_COMPLETE", coveredIndices: [2] }
  };
  state.marketCalls = [];
  state.backtestCalls = [];
  state.simulationCalls = [];
  state.multiTimeframeCalls = [];
  state.precisionEntryCalls = [];
  state.replayCalls = [];
  state.h1ReplayCalls = [];
  state.replayResult = {
    success: true, method: "EXPANDING_COMPLETED_CANDLE_PREFIXES", lookAheadProtected: true,
    snapshots: [
      { asOfIndex: 14, result: { signal: "NO TRADE", status: "M1_SWEEP_NOT_CONFIRMED" } },
      { asOfIndex: 15, result: { signal: "BUY", status: "M1_PRECISION_ENTRY_CONFIRMED" } }
    ],
    entries: [{ asOfIndex: 15, signal: "BUY", direction: "BULLISH", entry: 100, stopLoss: 98, takeProfit: 104, riskReward: 2, sweepIndex: 12, structureIndex: 14, poiFormedAtIndex: 13, entryCandleIndex: 15 }]
  };
  state.precisionEntryResult = {
    success: true, status: "M1_PRECISION_ENTRY_CONFIRMED", signal: "BUY",
    direction: "BULLISH", entry: 100, stopLoss: 98, takeProfit: 104,
    riskReward: 2, minimumRiskReward: 2
  };
  state.synchronizedCandles = null;
  state.auditCalls = [];
  state.auditResult = { success: true, method: "TEST_AUDIT", snapshots: [], summary: {} };
  state.multiTimeframeResult = {
    success: true,
    status: "MULTI_TIMEFRAME_CONFLUENCE_CONFIRMED",
    signal: "BUY",
    direction: "BULLISH",
    analysisTimeframes: ["4h", "1h", "15min", "5min", "1min"],
    asOfTimestamp: Date.UTC(2026, 0, 1),
    timeframeResults: {},
    reason: "All five timeframes align",
    limitations: []
  };
}

(async () => {
  // TEST 1: Historical mode fetches 5m candles, backtests, then invokes Biquote M1 simulation.
  reset();
  let res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", symbol: "XAU/USD", interval: "5min" } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.status, "HISTORICAL_SIMULATION_COMPLETE");
  assert.strictEqual(state.marketCalls[0].interval, "5min");
  assert.strictEqual(state.marketCalls[0].options.limit, 288);
  assert.strictEqual(state.backtestCalls[0].length, 15);
  assert.strictEqual(state.simulationCalls[0][0], "XAU/USD");
  assert.strictEqual(state.simulationCalls[0][3].parentInterval, "5min");
  console.log("Test 1 passed");

  // TEST 2: Historical mode analyses the requested M15 candles and selects its own history cap.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "15min" } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(state.marketCalls[0].interval, "15min");
  assert.strictEqual(state.marketCalls[0].options.limit, 192);
  assert.strictEqual(state.simulationCalls[0][3].parentInterval, "15min");
  assert.strictEqual(res.body.analysisTimeframe, "15min");
  console.log("Test 2 passed");

  // TEST 3: Historical simulation can use stale completed bars but labels their freshness.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "5min" } }, res);
  assert.strictEqual(res.body.marketData.freshness, "STALE");
  assert.strictEqual(res.body.marketData.historicalSimulation, true);
  assert.strictEqual(res.body.status, "HISTORICAL_SIMULATION_COMPLETE");
  console.log("Test 3 passed");

  // TEST 4: Missing parent candles fail closed before the backtest.
  reset();
  state.marketResult.body.dataQuality.hasMissingCandles = true;
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "5min" } }, res);
  assert.strictEqual(res.body.status, "HISTORICAL_DATA_FAILED_INTEGRITY");
  assert.strictEqual(state.backtestCalls.length, 0);
  console.log("Test 4 passed");

  // TEST 5: Fewer than 15 completed candles fail closed.
  reset();
  state.marketResult.body.values = makeCandles(14);
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "5min" } }, res);
  assert.strictEqual(res.body.status, "HISTORICAL_DATA_FAILED_INTEGRITY");
  console.log("Test 5 passed");

  // TEST 6: A forming candle is excluded before historical analysis.
  reset();
  state.marketResult.body.values = [...makeCandles(15), { ...makeCandles(1)[0], isOpen: true }];
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "5min" } }, res);
  assert.strictEqual(state.backtestCalls[0].length, 15);
  assert.strictEqual(res.body.dataIntegrity.liveCandlesExcluded, true);
  console.log("Test 6 passed");

  // TEST 7: Provider errors return a safe no-trade response.
  reset();
  state.marketResult = { status: 502, body: { success: false, error: "provider unavailable" } };
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "5min" } }, res);
  assert.strictEqual(res.body.status, "HISTORICAL_DATA_UNAVAILABLE");
  assert.strictEqual(state.backtestCalls.length, 0);
  console.log("Test 7 passed");

  // TEST 8: A failed walk-forward backtest does not invoke trade simulation.
  reset();
  state.backtestResult = { success: false, error: "not enough data" };
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "5min" } }, res);
  assert.strictEqual(res.body.status, "BACKTEST_UNAVAILABLE");
  assert.strictEqual(state.simulationCalls.length, 0);
  console.log("Test 8 passed");

  // TEST 9: A failed simulator is reported as unavailable, not as a completed result.
  reset();
  state.simulationResult = { success: false, error: "bad simulation input" };
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "5min" } }, res);
  assert.strictEqual(res.body.status, "SIMULATION_UNAVAILABLE");
  console.log("Test 9 passed");

  // TEST 10: The existing market-data mode remains backward-compatible.
  reset();
  res = response();
  await handler({ method: "GET", query: { symbol: "XAU/USD", interval: "1min" } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body, state.marketResult.body);
  assert.strictEqual(state.backtestCalls.length, 0);
  console.log("Test 10 passed");

  // TEST 11: Unsupported modes and symbols are rejected.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "unknown", symbol: "XAU/USD" } }, res);
  assert.strictEqual(res.statusCode, 400);
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", symbol: "FAKE/USD", interval: "5min" } }, res);
  assert.strictEqual(res.statusCode, 400);
  console.log("Test 11 passed");

  // TEST 12: Non-GET requests are rejected.
  reset();
  res = response();
  await handler({ method: "POST", query: {} }, res);
  assert.strictEqual(res.statusCode, 405);
  console.log("Test 12 passed");
  // TEST 13: M1 historical analysis uses the M1 history cap and preserves tick-resolution mode.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "1min" } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(state.marketCalls[0].options.limit, 300);
  assert.strictEqual(state.simulationCalls[0][3].parentInterval, "1min");
  assert.strictEqual(res.body.analysisTimeframe, "1min");
  console.log("Test 13 passed");

  // TEST 14: H1 historical analysis uses H1 candles and its documented history cap.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "1h" } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(state.marketCalls[0].interval, "1h");
  assert.strictEqual(state.marketCalls[0].options.limit, 168);
  assert.strictEqual(state.simulationCalls[0][3].parentInterval, "1h");
  assert.strictEqual(res.body.analysisTimeframe, "1h");
  console.log("Test 14 passed");

  // TEST 15: H4 historical analysis uses H4 candles and its documented history cap.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "4h" } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(state.marketCalls[0].interval, "4h");
  assert.strictEqual(state.marketCalls[0].options.limit, 180);
  assert.strictEqual(state.simulationCalls[0][3].parentInterval, "4h");
  assert.strictEqual(res.body.analysisTimeframe, "4h");
  console.log("Test 15 passed");

  // TEST 16: Multi-timeframe mode fetches all five candle sets with their individual history caps.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "multi-timeframe-confluence", symbol: "XAU/USD" } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(state.marketCalls.length, 5);
  assert.deepStrictEqual(state.marketCalls.map(call => call.interval), ["4h", "1h", "15min", "5min", "1min"]);
  assert.deepStrictEqual(state.marketCalls.map(call => call.options.limit), [180, 168, 192, 288, 300]);
  assert.strictEqual(state.multiTimeframeCalls.length, 1);
  assert.strictEqual(state.precisionEntryCalls.length, 1);
  assert.strictEqual(state.precisionEntryCalls[0].options.minimumRiskReward, 2);
  assert.strictEqual(res.body.signal, "BUY");
  assert.strictEqual(res.body.status, "MULTI_TIMEFRAME_ENTRY_CONFIRMED");
  console.log("Test 16 passed");

  // TEST 17: A reported gap on any timeframe blocks the confluence calculation.
  reset();
  state.marketResultSequence = Array.from({ length: 5 }, () => ({
    status: 200,
    body: {
      ...state.marketResult.body,
      values: makeCandles(),
      dataQuality: { hasMissingCandles: false, allCandlesValid: true }
    }
  }));
  state.marketResultSequence[3] = {
    status: 200,
    body: {
      ...state.marketResult.body,
      values: makeCandles(),
      dataQuality: { hasMissingCandles: true, allCandlesValid: false }
    }
  };
  res = response();
  await handler({ method: "GET", query: { mode: "multi-timeframe-confluence", symbol: "XAU/USD" } }, res);
  assert.strictEqual(res.body.status, "MULTI_TIMEFRAME_DATA_UNAVAILABLE");
  assert.strictEqual(res.body.unavailableTimeframe, "5min");
  assert.strictEqual(state.marketCalls.length, 5);
  assert.strictEqual(state.multiTimeframeCalls.length, 0);
  console.log("Test 17 passed");

  // TEST 18: Unsupported symbols cannot trigger five provider requests.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "multi-timeframe-confluence", symbol: "FAKE/USD" } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  console.log("Test 18 passed");

  // TEST 19: The API exposes a configurable 3:1 minimum risk-to-reward.
  reset();
  state.precisionEntryResult = { success: true, status: "M1_PRECISION_ENTRY_CONFIRMED", signal: "BUY", direction: "BULLISH", entry: 100, stopLoss: 98, takeProfit: 106, riskReward: 3, minimumRiskReward: 3 };
  res = response();
  await handler({ method: "GET", query: { mode: "multi-timeframe-confluence", minimumRiskReward: "3" } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(state.precisionEntryCalls[0].options.minimumRiskReward, 3);
  assert.strictEqual(res.body.minimumRiskReward, 3);
  assert.strictEqual(res.body.precisionEntry.riskReward, 3);
  console.log("Test 19 passed");

  // TEST 20: Higher-timeframe alignment alone cannot produce a trade without M1 entry confirmation.
  reset();
  state.precisionEntryResult = { success: true, status: "M1_SWEEP_NOT_CONFIRMED", signal: "NO TRADE", direction: null, reason: "No confirmed M1 sweep" };
  res = response();
  await handler({ method: "GET", query: { mode: "multi-timeframe-confluence" } }, res);
  assert.strictEqual(res.body.signal, "NO TRADE");
  assert.strictEqual(res.body.status, "M1_SWEEP_NOT_CONFIRMED");
  console.log("Test 20 passed");

  // TEST 21: A conflicting five-timeframe result prevents the M1 entry analyzer from running.
  reset();
  state.multiTimeframeResult = { ...state.multiTimeframeResult, signal: "NO TRADE", direction: null, status: "MULTI_TIMEFRAME_CONFLUENCE_NOT_CONFIRMED" };
  res = response();
  await handler({ method: "GET", query: { mode: "multi-timeframe-confluence" } }, res);
  assert.strictEqual(res.body.signal, "NO TRADE");
  assert.strictEqual(state.precisionEntryCalls.length, 0);
  console.log("Test 21 passed");

  // TEST 22: Invalid risk-to-reward configuration is rejected before provider requests.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "multi-timeframe-confluence", minimumRiskReward: "NaN" } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  console.log("Test 22 passed");

  // TEST 23: An M1 analyzer failure cannot leak the higher-timeframe BUY as an actionable signal.
  reset();
  state.precisionEntryResult = { success: false, status: "INVALID_M1_DATA", signal: "NO TRADE", error: "Invalid M1 candles" };
  res = response();
  await handler({ method: "GET", query: { mode: "multi-timeframe-confluence" } }, res);
  assert.strictEqual(res.body.signal, "NO TRADE");
  assert.strictEqual(res.body.direction, null);
  console.log("Test 23 passed");

  // TEST 24: Historical simulation defaults to a shared 2:1–5:1 comparison.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "5min" } }, res);
  assert.deepStrictEqual(state.simulationCalls[0][3].riskRewardMultiples, [2, 3, 4, 5]);
  assert.deepStrictEqual(res.body.riskRewardComparison.riskRewardMultiples, [2, 3, 4, 5]);
  assert.strictEqual(res.body.primaryRiskReward, 2);
  console.log("Test 24 passed");

  // TEST 25: A custom RR list is passed to the simulator unchanged.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "5min", riskRewardMultiples: "3,4,5" } }, res);
  assert.deepStrictEqual(state.simulationCalls[0][3].riskRewardMultiples, [3, 4, 5]);
  assert.strictEqual(res.body.primaryRiskReward, 3);
  console.log("Test 25 passed");

  // TEST 26: Invalid RR values are rejected before provider requests.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", riskRewardMultiples: "2,NaN,4" } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  console.log("Test 26 passed");

  // TEST 27: Duplicate RR values are rejected before provider requests.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", riskRewardMultiples: "2,3,2" } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  console.log("Test 27 passed");

  // TEST 28: RR values above the supported maximum are rejected before provider requests.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", riskRewardMultiples: "2,21" } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  console.log("Test 28 passed");


  // TEST 29: Default report universe is 60 pairs and each request is bounded to five sequential combinations.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation-report" } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.pagination.totalCombinations, 60);
  assert.strictEqual(res.body.pagination.returned, 5);
  assert.strictEqual(res.body.pagination.nextOffset, 5);
  assert.strictEqual(res.body.pagination.isComplete, false);
  assert.strictEqual(state.marketCalls.length, 5);
  assert.deepStrictEqual(state.marketCalls.map(call => call.interval), ["1min", "5min", "15min", "1h", "4h"]);
  console.log("Test 29 passed");

  // TEST 30: Custom symbols and intervals form the expected Cartesian product and complete on the final page.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation-report", symbols: "XAU/USD,EUR/USD", intervals: "5min,1h", limit: "4", offset: "0" } }, res);
  assert.strictEqual(res.body.pagination.totalCombinations, 4);
  assert.strictEqual(res.body.pagination.returned, 4);
  assert.strictEqual(res.body.pagination.nextOffset, null);
  assert.strictEqual(res.body.pagination.isComplete, true);
  assert.deepStrictEqual(state.marketCalls.map(call => call.symbol + ":" + call.interval), ["XAU/USD:5min", "XAU/USD:1h", "EUR/USD:5min", "EUR/USD:1h"]);
  console.log("Test 30 passed");

  // TEST 31: Unsupported symbols and intervals are rejected before any provider request.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation-report", symbols: "XAU/USD,FAKE/USD" } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation-report", intervals: "5min,2min" } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  console.log("Test 31 passed");

  // TEST 32: Invalid pagination is rejected before any provider request.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation-report", limit: "6" } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation-report", offset: "-1" } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  console.log("Test 32 passed");

  // TEST 33: Page aggregates combine per-pair trade counts and weighted statistics for every RR variant.
  reset();
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation-report", symbols: "XAU/USD,EUR/USD", intervals: "5min,1h", limit: "4", riskRewardMultiples: "2,3" } }, res);
  assert.strictEqual(res.body.aggregates.length, 2);
  assert.strictEqual(res.body.aggregates[0].combinationsIncluded, 4);
  assert.strictEqual(res.body.aggregates[0].tradesExecuted, 4);
  assert.strictEqual(res.body.aggregates[0].wins, 4);
  assert.strictEqual(res.body.aggregates[0].winRatePercent, 100);
  assert.strictEqual(res.body.aggregates[0].totalPnl, 8);
  assert.strictEqual(res.body.aggregates[0].averageRealizedR, 2);
  assert.strictEqual(res.body.aggregates[1].riskReward, 3);
  console.log("Test 33 passed");


  // TEST 34: Opt-in chronology details expose candidate source indices without changing backtest statistics.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "1h", includeBreakerChronologyDetails: "true" } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.breakerChronologyDetails.length, 1);
  assert.strictEqual(res.body.breakerChronologyDetails[0].sweepIndex, 12);
  assert.strictEqual(res.body.breakerChronologyDetails[0].structureIndex, 14);
  assert.strictEqual(res.body.breakerChronologyDetails[0].candidates[0].originIndex, 8);
  assert.strictEqual(res.body.breakerChronologyDetails[0].candidates[0].displacementIndex, 10);
  assert.strictEqual(res.body.breakerChronologyDetails[0].candidates[0].chronologyStatus, "DISPLACEMENT_AT_OR_BEFORE_SWEEP");
  assert.strictEqual(res.body.backtest.statistics.fullSequenceConfirmations, 1);
  console.log("Test 34 passed");

  // TEST 35: Chronology candidate details remain omitted by default.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "1h" } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(res.body, "breakerChronologyDetails"), false);
  console.log("Test 35 passed");

  // TEST 36: Invalid chronology-detail flags are rejected before provider requests.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", includeBreakerChronologyDetails: "yes" } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  console.log("Test 36 passed");

  // TEST 37: Historical report mode includes opt-in chronology candidate details.
  reset(); res = response();
  await handler({ method: "GET", query: {
    mode: "historical-simulation-report", symbols: "GBP/USD", intervals: "1h",
    limit: "1", includeBreakerChronologyDetails: "true"
  } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.results[0].breakerChronologyDetails.length, 1);
  assert.strictEqual(res.body.results[0].breakerChronologyDetails[0].candidates[0].displacementIndex, 10);
  console.log("Test 37 passed");

  // TEST 38: Invalid report chronology-detail flags are rejected before provider requests.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation-report", includeBreakerChronologyDetails: "1" } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  console.log("Test 38 passed");

  // TEST 39: Opt-in chronology details map source, sweep, invalidation and structure indices to historical candles.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", interval: "1h", includeBreakerChronologyDetails: "true" } }, res);
  const evidence39 = res.body.breakerChronologyDetails[0].candleEvidence;
  assert.deepStrictEqual(evidence39.map(candle => candle.index), [8, 10, 12, 14]);
  assert.strictEqual(evidence39.find(candle => candle.index === 8).datetime, makeCandles()[8].datetime);
  console.log("Test 39 passed");

  // TEST 40: Candle evidence exposes the original OHLC values without recalculation or rounding.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", includeBreakerChronologyDetails: "true" } }, res);
  const candle40 = res.body.breakerChronologyDetails[0].candleEvidence.find(item => item.index === 10);
  assert.deepStrictEqual(
    { open: candle40.open, high: candle40.high, low: candle40.low, close: candle40.close },
    { open: 100, high: 102, low: 98, close: 101 }
  );
  console.log("Test 40 passed");

  // TEST 41: Repeated candidate references produce one candle-evidence record per unique index.
  reset();
  state.backtestResult.snapshots[0].breakerChronologyDiagnostics.candidates.push({
    ...state.backtestResult.snapshots[0].breakerChronologyDiagnostics.candidates[0]
  });
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", includeBreakerChronologyDetails: "true" } }, res);
  const indices41 = res.body.breakerChronologyDetails[0].candleEvidence.map(item => item.index);
  assert.deepStrictEqual(indices41, [8, 10, 12, 14]);
  console.log("Test 41 passed");

  // TEST 42: Missing, negative and out-of-range diagnostic indices are safely omitted from candle evidence.
  reset();
  const diagnostics42 = state.backtestResult.snapshots[0].breakerChronologyDiagnostics;
  diagnostics42.sweepIndex = 1000;
  diagnostics42.structureIndex = -1;
  diagnostics42.candidates[0].originIndex = null;
  diagnostics42.candidates[0].displacementIndex = 1001;
  diagnostics42.candidates[0].invalidationIndex = -5;
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", includeBreakerChronologyDetails: "true" } }, res);
  assert.deepStrictEqual(res.body.breakerChronologyDetails[0].candleEvidence, []);
  console.log("Test 42 passed");

  // TEST 43: Historical report mode includes the same source candle evidence when explicitly requested.
  reset(); res = response();
  await handler({ method: "GET", query: {
    mode: "historical-simulation-report", symbols: "GBP/USD", intervals: "1h",
    limit: "1", includeBreakerChronologyDetails: "true"
  } }, res);
  assert.deepStrictEqual(
    res.body.results[0].breakerChronologyDetails[0].candleEvidence.map(item => item.index),
    [8, 10, 12, 14]
  );
  console.log("Test 43 passed");

  // TEST 44: Lifecycle diagnostics expose retest/rejection timing relative to the sweep, structure and as-of candle.
  reset();
  state.backtestResult.snapshots[0].asOfIndex = 14;
  state.backtestResult.snapshots[0].breakerChronologyDiagnostics.sweepIndex = 10;
  state.backtestResult.snapshots[0].breakerChronologyDiagnostics.structureIndex = 12;
  Object.assign(state.backtestResult.snapshots[0].breakerChronologyDiagnostics.candidates[0], {
    retestIndex: 13, retestDatetime: makeCandles()[13].datetime,
    rejectionIndex: 14, rejectionDatetime: makeCandles()[14].datetime, rejectionClose: 99.5
  });
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", includeBreakerChronologyDetails: "true" } }, res);
  const lifecycle44 = res.body.breakerChronologyDetails[0].candidates[0];
  assert.strictEqual(lifecycle44.retestIndex, 13);
  assert.strictEqual(lifecycle44.rejectionIndex, 14);
  assert.strictEqual(lifecycle44.rejectionRelativeToSweep, "AFTER_SWEEP");
  assert.strictEqual(lifecycle44.rejectionRelativeToStructure, "AFTER_STRUCTURE");
  assert.strictEqual(lifecycle44.rejectionEventTiming, "POST_STRUCTURE_CONFIRMATION");
  assert.strictEqual(lifecycle44.rejectionConfirmationTiming, "CONFIRMED_ON_AS_OF_CANDLE");
  console.log("Test 44 passed");

  // TEST 45: Candle evidence includes the actual retest and rejection candles exactly once.
  reset();
  state.backtestResult.snapshots[0].asOfIndex = 14;
  Object.assign(state.backtestResult.snapshots[0].breakerChronologyDiagnostics.candidates[0], {
    retestIndex: 13, rejectionIndex: 14
  });
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", includeBreakerChronologyDetails: "true" } }, res);
  const evidence45 = res.body.breakerChronologyDetails[0].candleEvidence;
  assert.deepStrictEqual(evidence45.map(candle => candle.index), [8, 10, 12, 13, 14]);
  assert.strictEqual(evidence45.find(candle => candle.index === 14).datetime, makeCandles()[14].datetime);
  console.log("Test 45 passed");

  // TEST 46: A rejection is marked newly confirmed on its candle, then historical on later as-of snapshots.
  reset();
  const baseDiagnostics46 = state.backtestResult.snapshots[0].breakerChronologyDiagnostics;
  baseDiagnostics46.sweepIndex = 10;
  baseDiagnostics46.structureIndex = 12;
  baseDiagnostics46.candidates[0].rejectionIndex = 13;
  state.backtestResult.snapshots = [
    { asOfIndex: 13, datetime: makeCandles()[13].datetime, status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK", breakerChronologyDiagnostics: baseDiagnostics46 },
    { asOfIndex: 14, datetime: makeCandles()[14].datetime, status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK", breakerChronologyDiagnostics: baseDiagnostics46 }
  ];
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", includeBreakerChronologyDetails: "true" } }, res);
  assert.strictEqual(res.body.breakerChronologyDetails[0].candidates[0].rejectionConfirmationTiming, "CONFIRMED_ON_AS_OF_CANDLE");
  assert.strictEqual(res.body.breakerChronologyDetails[1].candidates[0].rejectionConfirmationTiming, "CONFIRMED_BEFORE_AS_OF_CANDLE");
  console.log("Test 46 passed");

  // TEST 47: The same source Breaker reused by distinct sweep events is explicitly identified.
  reset();
  const sourceCandidate47 = state.backtestResult.snapshots[0].breakerChronologyDiagnostics.candidates[0];
  sourceCandidate47.retestIndex = 13;
  sourceCandidate47.rejectionIndex = 14;
  const diagnostics47 = state.backtestResult.snapshots[0].breakerChronologyDiagnostics;
  state.backtestResult.snapshots = [
    { asOfIndex: 14, datetime: makeCandles()[14].datetime, breakerChronologyDiagnostics: { ...diagnostics47, sweepIndex: 12, structureIndex: 13, candidates: [sourceCandidate47] } },
    { asOfIndex: 14, datetime: makeCandles()[14].datetime, breakerChronologyDiagnostics: { ...diagnostics47, sweepIndex: 13, structureIndex: 14, candidates: [sourceCandidate47] } }
  ];
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", includeBreakerChronologyDetails: "true" } }, res);
  const reuse47 = res.body.breakerChronologyDetails[0].candidates[0].sourceReuse;
  assert.deepStrictEqual(reuse47.distinctSweepIndices, [12, 13]);
  assert.strictEqual(reuse47.distinctSweepCount, 2);
  assert.strictEqual(reuse47.reusedAcrossIndependentSweeps, true);
  console.log("Test 47 passed");

  // TEST 48: Repeated walk-forward snapshots of one sweep are not misclassified as independent source reuse.
  reset();
  const diagnostics48 = state.backtestResult.snapshots[0].breakerChronologyDiagnostics;
  state.backtestResult.snapshots = [
    { asOfIndex: 14, breakerChronologyDiagnostics: { ...diagnostics48, sweepIndex: 12, candidates: diagnostics48.candidates } },
    { asOfIndex: 15, breakerChronologyDiagnostics: { ...diagnostics48, sweepIndex: 12, candidates: diagnostics48.candidates } }
  ];
  res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation", includeBreakerChronologyDetails: "true" } }, res);
  const reuse48 = res.body.breakerChronologyDetails[0].candidates[0].sourceReuse;
  assert.deepStrictEqual(reuse48.distinctSweepIndices, [12]);
  assert.strictEqual(reuse48.reusedAcrossIndependentSweeps, false);
  console.log("Test 48 passed");

  // TEST 49: Historical report mode exposes the same rejection lifecycle audit fields.
  reset();
  state.backtestResult.snapshots[0].asOfIndex = 14;
  Object.assign(state.backtestResult.snapshots[0].breakerChronologyDiagnostics.candidates[0], {
    retestIndex: 13, rejectionIndex: 14, rejectionClose: 99.5
  });
  res = response();
  await handler({ method: "GET", query: {
    mode: "historical-simulation-report", symbols: "GBP/USD", intervals: "1h",
    limit: "1", includeBreakerChronologyDetails: "true"
  } }, res);
  const lifecycle49 = res.body.results[0].breakerChronologyDetails[0].candidates[0];
  assert.strictEqual(lifecycle49.rejectionIndex, 14);
  assert.strictEqual(lifecycle49.rejectionConfirmationTiming, "CONFIRMED_ON_AS_OF_CANDLE");
  console.log("Test 49 passed");

  // TEST 50: The Order Block/Breaker audit is omitted by default and performs no extra analysis.
  reset(); res = response();
  await handler({ method: "GET", query: { mode: "historical-simulation" } }, res);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(res.body, "orderBlockBreakerAudit"), false);
  assert.strictEqual(state.auditCalls.length, 0);
  console.log("Test 50 passed");

  // TEST 51: The opt-in historical endpoint exposes the audit using the same completed candles and backtest.
  reset(); res = response();
  await handler({ method: "GET", query: {
    mode: "historical-simulation", includeOrderBlockBreakerAudit: "true"
  } }, res);
  assert.deepStrictEqual(res.body.orderBlockBreakerAudit, state.auditResult);
  assert.strictEqual(state.auditCalls.length, 1);
  assert.strictEqual(state.auditCalls[0][0].length, 15);
  assert.strictEqual(state.auditCalls[0][1], state.backtestResult);
  console.log("Test 51 passed");

  // TEST 52: Historical report mode passes the opt-in audit through to each requested market/timeframe.
  reset(); res = response();
  await handler({ method: "GET", query: {
    mode: "historical-simulation-report", symbols: "GBP/USD", intervals: "1h",
    limit: "1", includeOrderBlockBreakerAudit: "true"
  } }, res);
  assert.deepStrictEqual(res.body.results[0].orderBlockBreakerAudit, state.auditResult);
  assert.strictEqual(state.auditCalls.length, 1);
  assert.strictEqual(state.auditCalls[0][0].length, 15);
  console.log("Test 52 passed");

  // TEST 53: Invalid audit flags are rejected before any provider request.
  reset(); res = response();
  await handler({ method: "GET", query: {
    mode: "historical-simulation", includeOrderBlockBreakerAudit: "yes"
  } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  assert.strictEqual(state.auditCalls.length, 0);
  console.log("Test 53 passed");

  // TEST 54: An explicit false audit flag preserves the default response shape.
  reset(); res = response();
  await handler({ method: "GET", query: {
    mode: "historical-simulation-report", symbols: "GBP/USD", intervals: "1h",
    limit: "1", includeOrderBlockBreakerAudit: "false"
  } }, res);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(res.body.results[0], "orderBlockBreakerAudit"), false);
  assert.strictEqual(state.auditCalls.length, 0);
  console.log("Test 54 passed");


  // Batch 11: expose the causal M1 replay through the existing market-data API.

  // TEST 55: M1 replay fetches only completed 1min history and returns chronological entry summaries.
  reset(); res = response();
  await handler({ method: "GET", query: {
    mode: "m1-historical-replay", symbol: "XAU/USD", direction: "BULLISH"
  } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.status, "M1_HISTORICAL_REPLAY_COMPLETE");
  assert.strictEqual(state.marketCalls.length, 1);
  assert.strictEqual(state.marketCalls[0].interval, "1min");
  assert.strictEqual(state.marketCalls[0].options.limit, 300);
  assert.strictEqual(state.replayCalls.length, 1);
  assert.strictEqual(state.replayCalls[0].options.direction, "BULLISH");
  assert.strictEqual(res.body.summary.snapshotsEvaluated, 2);
  assert.strictEqual(res.body.summary.entriesFound, 1);
  assert.strictEqual(res.body.entries[0].entryCandleIndex, 15);
  assert.strictEqual(res.body.lookAheadProtected, true);
  console.log("Test 55 passed");

  // TEST 56: Invalid replay direction is rejected before requesting market data.
  reset(); res = response();
  await handler({ method: "GET", query: {
    mode: "m1-historical-replay", direction: "BUY"
  } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  assert.strictEqual(state.replayCalls.length, 0);
  console.log("Test 56 passed");

  // TEST 57: Invalid replay risk/reward is rejected before requesting market data.
  reset(); res = response();
  await handler({ method: "GET", query: {
    mode: "m1-historical-replay", direction: "BEARISH", minimumRiskReward: "21"
  } }, res);
  assert.strictEqual(res.statusCode, 400);
  assert.strictEqual(state.marketCalls.length, 0);
  console.log("Test 57 passed");

  // TEST 58: M1 historical gaps block replay and are reported as an integrity failure.
  reset();
  state.marketResult.body.dataQuality.hasMissingCandles = true;
  res = response();
  await handler({ method: "GET", query: {
    mode: "m1-historical-replay", direction: "BEARISH"
  } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.status, "M1_REPLAY_DATA_FAILED_INTEGRITY");
  assert.strictEqual(res.body.dataIntegrity.passed, false);
  assert.strictEqual(state.replayCalls.length, 0);
  console.log("Test 58 passed");

  // TEST 59: Provider failure returns a safe no-trade response without invoking replay.
  reset();
  state.marketResult = { status: 503, body: { success: false, error: "Provider unavailable" } };
  res = response();
  await handler({ method: "GET", query: {
    mode: "m1-historical-replay", direction: "BULLISH"
  } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(res.body.status, "M1_REPLAY_DATA_UNAVAILABLE");
  assert.strictEqual(res.body.signal, "NO TRADE");
  assert.strictEqual(state.replayCalls.length, 0);
  console.log("Test 59 passed");


  // Batch 12 API integration: H1 direction is reconstructed from historical completed H1 candles.

  // TEST 60: H1 mode fetches both timeframes and routes through synchronized historical-bias replay.
  reset();
  state.marketResultSequence = [state.marketResult, {
    status: 200,
    body: {
      success: true, values: makeCandles(20),
      dataQuality: { hasMissingCandles: false, allCandlesValid: true },
      marketData: { freshness: "FRESH", latestCandle: "2026-01-01 20:00:00" }
    }
  }];
  state.replayResult = {
    success: true, method: "EXPANDING_M1_PREFIXES_WITH_AS_OF_H1_BIAS",
    lookAheadProtected: true, snapshots: [{ result: { signal: "NO TRADE", status: "M1_SWEEP_NOT_CONFIRMED" } }],
    entries: []
  };
  res = response();
  await handler({ method: "GET", query: {
    mode: "m1-historical-replay", symbol: "XAU/USD", direction: "H1"
  } }, res);
  assert.strictEqual(res.statusCode, 200);
  assert.strictEqual(state.marketCalls.length, 2);
  assert.deepStrictEqual(state.marketCalls.map(call => call.interval), ["1min", "1h"]);
  assert.strictEqual(state.marketCalls[1].options.limit, 168);
  assert.strictEqual(state.h1ReplayCalls.length, 1);
  assert.strictEqual(state.replayCalls.length, 0);
  assert.strictEqual(res.body.directionSource, "HISTORICAL_COMPLETED_H1_STRUCTURE");
  assert.strictEqual(res.body.higherTimeframeData.timeframe, "1h");
  assert.strictEqual(res.body.lookAheadProtected, true);
  console.log("Test 60 passed");

  // TEST 61: Missing H1 candles block historical H1-bias replay before analysis.
  reset();
  state.marketResultSequence = [state.marketResult, {
    status: 200, body: { success: true, values: makeCandles(20),
      dataQuality: { hasMissingCandles: true, allCandlesValid: true } }
  }];
  res = response();
  await handler({ method: "GET", query: { mode: "m1-historical-replay", direction: "H1" } }, res);
  assert.strictEqual(res.body.status, "M1_REPLAY_H1_DATA_FAILED_INTEGRITY");
  assert.strictEqual(state.h1ReplayCalls.length, 0);
  console.log("Test 61 passed");

  // TEST 62: H1 provider failure returns NO TRADE and never falls back to a fixed direction.
  reset();
  state.marketResultSequence = [state.marketResult,
    { status: 503, body: { success: false, error: "H1 provider unavailable" } }
  ];
  res = response();
  await handler({ method: "GET", query: { mode: "m1-historical-replay", direction: "H1" } }, res);
  assert.strictEqual(res.body.status, "M1_REPLAY_H1_DATA_UNAVAILABLE");
  assert.strictEqual(res.body.signal, "NO TRADE");
  assert.strictEqual(state.h1ReplayCalls.length, 0);
  assert.strictEqual(state.replayCalls.length, 0);
  console.log("Test 62 passed");

})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
