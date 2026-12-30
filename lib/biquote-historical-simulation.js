const {
  getBiquoteLowerTimeframeCandles
} = require("./biquote-intrabar-data");
const {
  compareSweepStructureRiskRewards
} = require("./historical-trade-simulator");

async function simulateSweepStructureTradesWithBiquoteData(
  symbol,
  candles,
  backtestResult,
  options = {}
) {
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    return { success: false, status: "INVALID_OPTIONS", error: "Options must be an object" };
  }

  const indices = [];
  if (Array.isArray(candles)) {
    for (let index = 0; index < candles.length; index++) indices.push(index);
  }

  const parentInterval = options.parentInterval || "5min";
  const intrabarData = await getBiquoteLowerTimeframeCandles(
    symbol, candles, indices,
    { fetchImpl: options.fetchImpl, parentInterval }
  );

  const simulationOptions = { ...options };
  delete simulationOptions.fetchImpl;
  simulationOptions.lowerTimeframeCandlesByIndex = {
    ...(options.lowerTimeframeCandlesByIndex || {}),
    ...(intrabarData.success ? intrabarData.lowerTimeframeCandlesByIndex : {})
  };

  const comparison = compareSweepStructureRiskRewards(
    candles, backtestResult,
    { ...simulationOptions, riskRewardMultiples: options.riskRewardMultiples || [2, 3, 4, 5] }
  );
  if (!comparison.success) return comparison;
  const primary = comparison.simulations[0];
  const simulation = {
    success: true, status: "SIMULATION_COMPLETE",
    statistics: primary.statistics, trades: primary.trades,
    riskRewardComparison: {
      method: comparison.method,
      riskRewardMultiples: comparison.riskRewardMultiples,
      results: comparison.comparisons
    }
  };

  simulation.intrabarData = {
    source: "Biquote",
    parentInterval,
    lowerInterval: intrabarData.lowerInterval || null,
    status: intrabarData.status || "UNAVAILABLE",
    success: intrabarData.success === true,
    candlesFetched: intrabarData.candlesFetched || 0,
    requestedIndices: intrabarData.requestedIndices || indices,
    coveredIndices: intrabarData.coveredIndices || [],
    unresolvedIndices: intrabarData.unresolvedIndices || [],
    tickDataRequiredIndices: intrabarData.tickDataRequiredIndices || [],
    error: intrabarData.error || null,
    note: parentInterval === "1min"
      ? "M1 is analysed directly. Ambiguous M1 exits require ordered tickDataByIndex supplied to the simulator; this adapter does not fabricate tick order."
      : "The simulator uses supplied tick data first, fetched Biquote lower-timeframe candles second, then conservative stop-first fallback."
  };

  return simulation;
}

module.exports = { simulateSweepStructureTradesWithBiquoteData };
