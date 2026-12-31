const fs = require("fs");
const {
  normalizeDukascopyCandles,
  summarizeCandleGaps,
  mapLowerTimeframeCandles,
  HOUR_MS,
  M15_MS
} = require("../lib/dukascopy-historical-data");
const {
  backtestSweepStructureConfluence
} = require("../lib/sweep-structure-backtest");
const {
  compareSweepStructureRiskRewards
} = require("../lib/historical-trade-simulator");

const LOOKBACK_DAYS = Number(process.env.H1_LOOKBACK_DAYS || 365);
const RR_MULTIPLES = [2, 3, 4, 5];

async function download(getHistoricalRates, interval, from, to, overrides = {}) {
  return getHistoricalRates({
    instrument: "xauusd",
    dates: { from, to },
    timeframe: interval,
    priceType: "bid",
    format: "json",
    volumes: true,
    ignoreFlats: true,
    batchSize: 5,
    pauseBetweenBatchesMs: 1000,
    rateLimitRetryCount: 4,
    retryCount: 3,
    pauseBetweenRetriesMs: 1000,
    retryOnEmpty: false,
    failAfterRetryCount: false,
    useCache: true,
    cacheFolderPath: ".dukascopy-cache",
    ...overrides
  });
}

async function main() {
  if (!Number.isInteger(LOOKBACK_DAYS) || LOOKBACK_DAYS < 90 || LOOKBACK_DAYS > 730) {
    throw new Error("H1_LOOKBACK_DAYS must be an integer between 90 and 730");
  }

  const now = Date.now();
  const end = new Date(now).toISOString().slice(0, 10);
  const start = new Date(now - LOOKBACK_DAYS * 24 * HOUR_MS).toISOString().slice(0, 10);

  console.log(`Downloading XAUUSD H1 and M15 bid candles from Dukascopy: ${start} to ${end}`);
  const { getHistoricalRates } = await import("dukascopy-node");
  const h1Rows = await download(getHistoricalRates, "h1", start, end);
  const h1 = normalizeDukascopyCandles(h1Rows, "h1", now);
  if (h1.length < 4000) {
    throw new Error(`Insufficient completed H1 history: received ${h1.length}, expected at least 4000 for a one-year study`);
  }

  const h1Gaps = summarizeCandleGaps(h1, HOUR_MS);
  const candles = h1.map(({ timestamp, ...candle }) => candle);
  const backtest = backtestSweepStructureConfluence(candles);
  if (!backtest.success || backtest.lookAheadProtected !== true) {
    throw new Error(backtest.error || "H1 walk-forward backtest did not confirm look-ahead protection");
  }

  // First identify H1 bars where OHLC alone cannot establish stop/target order.
  // Download M15 only for those specific UTC dates instead of requesting 365 days
  // of unnecessary lower-timeframe history.
  const preliminary = compareSweepStructureRiskRewards(candles, backtest, {
    riskRewardMultiples: RR_MULTIPLES,
    spread: 0,
    slippage: 0
  });
  if (!preliminary.success) {
    throw new Error(preliminary.error || "Initial H1 trade simulation failed");
  }
  const ambiguousIndices = [...new Set(preliminary.simulations.flatMap(item =>
    item.trades
      .filter(trade => trade.exitReason === "STOP_LOSS_SAME_CANDLE_AS_TARGET")
      .map(trade => trade.exitIndex)
  ))].filter(index => Number.isInteger(index) && index >= 0 && index < h1.length);

  const ambiguousDates = [...new Set(ambiguousIndices.map(index =>
    new Date(h1[index].timestamp).toISOString().slice(0, 10)
  ))];
  const m15RowsByDate = await Promise.all(ambiguousDates.map(date => {
    const nextDate = new Date(Date.parse(date + "T00:00:00Z") + 24 * HOUR_MS)
      .toISOString().slice(0, 10);
    return download(getHistoricalRates, "m15", date, nextDate);
  }));
  const m15Rows = m15RowsByDate.flat();
  const m15 = normalizeDukascopyCandles(m15Rows, "m15", now);
  const lowerTimeframeCandlesByIndex = mapLowerTimeframeCandles(h1, m15);

  const comparison = compareSweepStructureRiskRewards(candles, backtest, {
    riskRewardMultiples: RR_MULTIPLES,
    lowerTimeframeCandlesByIndex,
    spread: 0,
    slippage: 0
  });
  if (!comparison.success) {
    throw new Error(comparison.error || "Dukascopy H1 trade simulation failed");
  }

  const primary = comparison.simulations[0];
  const report = {
    status: "DUKASCOPY_XAU_H1_BACKTEST_COMPLETE",
    system: "AI SMART TRADER",
    symbol: "XAU/USD",
    interval: "1h",
    source: {
      provider: "Dukascopy historical data via dukascopy-node",
      priceSide: "BID",
      sourceIsNotExness: true,
      note: "Independent historical feed; do not describe these prices as Exness MT5 candles."
    },
    sample: {
      requestedLookbackDays: LOOKBACK_DAYS,
      requestedFrom: start,
      requestedToExclusive: end,
      h1CompletedCandles: h1.length,
      m15CandlesFetchedForAmbiguities: m15.length,
      m15TargetedUtcDates: ambiguousDates,
      ambiguousH1ExitIndices: ambiguousIndices,
      firstH1Candle: h1[0].datetime,
      latestH1Candle: h1[h1.length - 1].datetime,
      firstM15Candle: m15[0].datetime,
      latestM15Candle: m15[m15.length - 1].datetime
    },
    dataIntegrity: {
      h1: h1Gaps,
      m15: m15Gaps,
      h1BarsWithM15Coverage: Object.keys(lowerTimeframeCandlesByIndex).length,
      missingM15CoverageBars: ambiguousIndices.filter(index => !lowerTimeframeCandlesByIndex[index]).length,
      note: "H1 gaps are reported, never filled. M15 history is downloaded only for UTC dates containing ambiguous H1 exits; incomplete M15 hours are not used to resolve trade order."
    },
    walkForward: {
      method: backtest.method,
      lookAheadProtected: backtest.lookAheadProtected,
      statistics: backtest.statistics,
      signals: backtest.signals.map(signal => ({
        asOfIndex: signal.asOfIndex,
        datetime: signal.datetime,
        direction: signal.direction,
        sweepIndex: signal.sweepIndex,
        structureIndex: signal.structureIndex,
        breakerConfirmationIndex: signal.breakerConfirmationIndex
      }))
    },
    tradeSimulation: {
      method: primary.method || "NEXT_CANDLE_OPEN_ENTRY_FIXED_RR_STRUCTURAL_STOP",
      riskRewardComparison: comparison.comparisons,
      primaryTrades: primary.trades,
      ambiguityResolution: primary.ambiguityResolution || null,
      assumptions: {
        entry: "Next H1 candle open after completed confirmation",
        stop: "Structural Breaker zone boundary",
        spread: 0,
        slippage: 0,
        commissionsAndSwaps: "NOT_MODELED",
        positionSizing: "NOT_MODELED",
        intrabarResolution: "Dukascopy M15 bid candles; unresolved same-M15 candle ambiguity uses stop-first fallback"
      }
    },
    limitations: [
      "Dukascopy is an independent feed and is not the user's Exness MT5 price feed.",
      "Bid candles are used for both long and short structural analysis; spread, commissions, swaps, latency and broker execution are not modelled.",
      "M15 candles resolve H1 ambiguity only when they show an unambiguous first level touch; ambiguous M15 bars use stop-first fallback.",
      "The backtest uses the existing sweep-structure confluence strategy, not every AI SMART TRADER strategy.",
      "Historical results are not a guarantee of future performance."
    ]
  };

  const output = process.env.H1_BACKTEST_REPORT_PATH || "xauusd-h1-dukascopy-report.json";
  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    status: report.status,
    sample: report.sample,
    dataIntegrity: report.dataIntegrity,
    walkForwardStatistics: report.walkForward.statistics,
    riskRewardComparison: report.tradeSimulation.riskRewardComparison,
    output
  }, null, 2));
}

if (require.main === module) {
  main().catch(error => {
    console.error(error.stack || error);
    process.exitCode = 1;
  });
}

module.exports = { main };
