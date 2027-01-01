const assert = require("assert");
const { buildSweepStructureAblationVariants } = require("../lib/sweep-structure-ablation");
const { simulateSweepStructureTrades } = require("../lib/historical-trade-simulator");

const zone = { high: 100, low: 98, midpoint: 99 };
const setup = (overrides = {}) => ({
  asOfIndex: 10,
  datetime: "2026-01-01 10:00:00",
  direction: "BULLISH",
  sweepIndex: 5,
  structureIndex: 8,
  baseConfirmed: true,
  breakerConfirmed: false,
  breakerStatus: "AWAITING_BREAKER_CONFIRMATION",
  breakerBlock: null,
  setupEvidence: { orderBlock: { zone } },
  ...overrides
});

const mandatorySignal = {
  ...setup({ asOfIndex: 15, breakerConfirmed: true, breakerBlock: { zone: { high: 101, low: 99, midpoint: 100 } } }),
  breakerConfirmationIndex: 14
};

const backtest = {
  success: true,
  snapshots: [
    setup(),
    setup({ asOfIndex: 11, breakerConfirmed: true, breakerStatus: "CONFIRMED_BREAKER_BLOCK" }),
    setup({ asOfIndex: 20, direction: "BEARISH", sweepIndex: 16, structureIndex: 18 })
  ],
  signals: [
    mandatorySignal,
    { ...mandatorySignal, asOfIndex: 16, breakerConfirmationIndex: 15 }
  ]
};

const result = buildSweepStructureAblationVariants(backtest);
assert.strictEqual(result.success, true);
assert.strictEqual(result.variants.mandatory.signals.length, 1);
assert.strictEqual(result.variants.optional.signals.length, 2);
assert.strictEqual(result.variants.noBreaker.signals.length, 2);
assert.strictEqual(result.variants.optional.signals[0].breakerObservedAtEntry, false);
assert.strictEqual(result.variants.noBreaker.signals[0].breakerEvidenceUsed, false);
for (const variant of Object.values(result.variants)) {
  for (const signal of variant.signals) {
    assert.deepStrictEqual(signal.riskStopZone, zone);
  }
}
assert.strictEqual(result.controls.sameStopZone, "Selected confirmed Order Block zone for all three variants");
console.log("Test 1 passed: mandatory, optional and disabled variants use causal snapshots and the same Order Block stop.");

const candles = [
  { open: 100, high: 101, low: 99, close: 100 },
  { open: 100, high: 106, low: 99, close: 105 },
  { open: 105, high: 106, low: 104, close: 105 }
];
const noBreakerSimulation = simulateSweepStructureTrades(candles, {
  success: true,
  signals: [{
    asOfIndex: 0,
    direction: "BULLISH",
    sweepIndex: 0,
    structureIndex: 0,
    riskStopZone: { high: 100, low: 95, midpoint: 97.5 },
    setupEvidence: {}
  }]
}, { riskReward: 1, spread: 0, slippage: 0 });
assert.strictEqual(noBreakerSimulation.success, true);
assert.strictEqual(noBreakerSimulation.statistics.tradesExecuted, 1);
assert.strictEqual(noBreakerSimulation.trades[0].exitReason, "TAKE_PROFIT");
assert.strictEqual(noBreakerSimulation.statistics.expectancy, 5);
assert.strictEqual(noBreakerSimulation.statistics.expectancyR, 1);
assert.strictEqual(noBreakerSimulation.statistics.profitFactor, null);
assert.strictEqual(noBreakerSimulation.statistics.profitFactorStatus, "NO_LOSSES_IN_SAMPLE");
assert.strictEqual(noBreakerSimulation.statistics.maxDrawdown, 0);
assert.strictEqual(noBreakerSimulation.statistics.maxDrawdownR, 0);
console.log("Test 2 passed: simulator accepts the shared structural stop and reports expectancy, profit factor and drawdown.");
