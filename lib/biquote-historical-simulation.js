const {
  getBiquoteLowerTimeframeCandles
} = require("./biquote-intrabar-data");
const {
  simulateSweepStructureTrades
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

  const intrabarData = await getBiquoteLowerTimeframeCandles(
    symbol,
    candles,
    indices,
    { fetchImpl: options.fetchImpl, parentInterval: options.parentInterval }
  );

  const simulationOptions = { ...options };
  delete simulationOptions.fetchImpl;
  simulationOptions.lowerTimeframeCandlesByIndex = {
    ...(options.lowerTimeframeCandlesByIndex || {}),
    ...(intrabarData.success ? intrabarData.lowerTimeframeCandlesByIndex : {})
  };

  const simulation = simulateSweepStructureTrades(
    candles,
    backtestResult,
    simulationOptions
  );

  if (!simulation.success) return simulation;

  simulation.intrabarData = {
    source: "Biquote",
    status: intrabarData.status || "UNAVAILABLE",
    success: intrabarData.success === true,
    candlesFetched: intrabarData.candlesFetched || 0,
    requestedIndices: intrabarData.requestedIndices || [],
    coveredIndices: intrabarData.coveredIndices || [],
    unresolvedIndices: intrabarData.unresolvedIndices || indices,
    error: intrabarData.error || null,
    note: "Tick-history integration is not enabled in this adapter. The simulator uses supplied tick data first, then these fetched M1 candles, then stop-first fallback."
  };

  return simulation;
}

module.exports = { simulateSweepStructureTradesWithBiquoteData };
