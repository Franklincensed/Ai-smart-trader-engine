const {
  assessH1SessionGaps
} = require("../lib/xau-h1-session-integrity");
const {
  backtestSweepStructureConfluence
} = require("../lib/sweep-structure-backtest");
const {
  simulateSweepStructureTradesWithBiquoteData
} = require("../lib/biquote-historical-simulation");

const SYMBOL = "XAU/USD";
const INTERVAL = "1h";
const HISTORY_DAYS = 45;
const HISTORY_LIMIT = 1000;
const HOUR_MS = 60 * 60 * 1000;
const RISK_REWARD_MULTIPLES = [2, 3, 4, 5];

function validCompletedCandles(candles) {
  return Array.isArray(candles) && candles.length >= 15 && candles.every(candle => {
    if (!candle || typeof candle !== "object" || candle.isOpen === true) return false;
    const values = [candle.open, candle.high, candle.low, candle.close];
    return values.every(Number.isFinite) && values.every(value => value > 0) &&
      candle.high >= candle.low && candle.high >= candle.open &&
      candle.high >= candle.close && candle.low <= candle.open &&
      candle.low <= candle.close;
  });
}

function summarizeTrades(trades) {
  const ordered = trades.slice().sort((a, b) =>
    a.exitIndex - b.exitIndex || a.entryIndex - b.entryIndex
  );
  let cumulativeR = 0;
  let peakR = 0;
  let maxDrawdownR = 0;
  for (const trade of ordered) {
    cumulativeR += trade.realizedR;
    peakR = Math.max(peakR, cumulativeR);
    maxDrawdownR = Math.max(maxDrawdownR, peakR - cumulativeR);
  }
  const grossWins = trades.filter(trade => trade.pnl > 0)
    .reduce((sum, trade) => sum + trade.pnl, 0);
  const grossLosses = Math.abs(trades.filter(trade => trade.pnl < 0)
    .reduce((sum, trade) => sum + trade.pnl, 0));
  return {
    trades: trades.length,
    wins: trades.filter(trade => trade.result === "WIN").length,
    losses: trades.filter(trade => trade.result === "LOSS").length,
    breakeven: trades.filter(trade => trade.result === "BREAKEVEN").length,
    winRatePercent: trades.length
      ? trades.filter(trade => trade.result === "WIN").length / trades.length * 100 : 0,
    totalPnlPriceUnits: trades.reduce((sum, trade) => sum + trade.pnl, 0),
    averageRealizedR: trades.length
      ? trades.reduce((sum, trade) => sum + trade.realizedR, 0) / trades.length : 0,
    profitFactor: grossLosses > 0 ? grossWins / grossLosses : grossWins > 0 ? null : 0,
    maxDrawdownR
  };
}

async function main() {
  const endTime = new Date();
  const startTime = new Date(endTime.getTime() - HISTORY_DAYS * 24 * HOUR_MS);
  const url = new URL(`https://biquote.io/api/${SYMBOL.replace("/", "")}/ohlc`);
  url.searchParams.set("interval", INTERVAL);
  url.searchParams.set("limit", String(HISTORY_LIMIT));
  url.searchParams.set("from", startTime.toISOString());
  url.searchParams.set("to", endTime.toISOString());

  const response = await fetch(url.toString(), {
    headers: { accept: "application/json" },
    signal: AbortSignal.timeout(20000)
  });
  if (!response.ok) throw new Error(`Biquote H1 history request failed: HTTP ${response.status}`);
  const payload = await response.json();
  if (!Array.isArray(payload?.bars)) throw new Error("Biquote H1 response did not contain a bars array");

  const backfilledBars = payload.bars.filter(bar => bar?.backfilled === true);
  const candles = payload.bars
    .filter(bar => bar && bar.isOpen !== true && bar.backfilled !== true)
    .map(bar => ({
      datetime: typeof bar.openTime === "string"
        ? new Date(bar.openTime).toISOString().replace("T", " ").slice(0, 19)
        : null,
      open: Number(bar.open),
      high: Number(bar.high),
      low: Number(bar.low),
      close: Number(bar.close),
      volume: Number(bar.volume ?? 0),
      tickVolume: Number(bar.tickVolume ?? 0),
      isOpen: false
    }))
    .filter(candle => candle.datetime !== null)
    .sort((a, b) => Date.parse(a.datetime.replace(" ", "T") + "Z") -
      Date.parse(b.datetime.replace(" ", "T") + "Z"));

  if (!validCompletedCandles(candles)) {
    throw new Error("Completed H1 candles failed OHLC validation or are insufficient");
  }
  if (backfilledBars.length > 0) {
    throw new Error(`Backfilled candles detected (${backfilledBars.length}); refusing to mix historical price bases`);
  }

  const gapAudit = assessH1SessionGaps(candles, SYMBOL);
  const providerMissingCount = gapAudit.expectedSessionGaps
    .concat(gapAudit.unexpectedShortGaps)
    .reduce((sum, gap) => sum + gap.missingCandles, 0);
  const auditedMissingCount = providerMissingCount;

  if (!gapAudit.success || providerMissingCount !== auditedMissingCount) {
    const failure = {
      status: "H1_DATA_INTEGRITY_BLOCKED",
      providerMissingCount,
      auditedMissingCount,
      gapAudit
    };
    console.log(JSON.stringify(failure, null, 2));
    process.exitCode = 2;
    return;
  }

  const backtest = backtestSweepStructureConfluence(candles);
  if (!backtest.success || backtest.lookAheadProtected !== true) {
    throw new Error(backtest.error || "Walk-forward H1 backtest did not confirm look-ahead protection");
  }

  const simulation = await simulateSweepStructureTradesWithBiquoteData(
    SYMBOL,
    candles,
    backtest,
    {
      parentInterval: INTERVAL,
      riskRewardMultiples: RISK_REWARD_MULTIPLES
    }
  );
  if (!simulation.success) {
    throw new Error(simulation.error || "H1 historical trade simulation failed");
  }

  const primaryTrades = simulation.trades || [];
  const report = {
    status: "H1_BACKTEST_COMPLETE",
    system: "AI SMART TRADER",
    symbol: SYMBOL,
    interval: INTERVAL,
    source: "Biquote",
    sample: {
      completedCandles: candles.length,
      firstCompletedCandle: candles[0].datetime,
      latestCompletedCandle: candles[candles.length - 1].datetime,
      requestedLookbackDays: HISTORY_DAYS,
      providerRequestedLimit: HISTORY_LIMIT,
      providerReturnedCandles: payload.bars.length,
      backfilledBarsExcluded: backfilledBars.length,
      latestProviderCandle: payload.bars.find(bar => bar?.isOpen === true)?.openTime || null
    },
    dataIntegrity: {
      passed: true,
      detectedShortGapMissingCandles: providerMissingCount,
      expectedXauRolloverGaps: gapAudit.expectedSessionGaps,
      unexpectedShortGaps: gapAudit.unexpectedShortGaps,
      extendedGapsRequiringManualSessionReview: gapAudit.extendedGaps,
      extendedGapReviewRequired: gapAudit.extendedGapReviewRequired,
      note: gapAudit.note
    },
    walkForwardBacktest: {
      method: backtest.method,
      lookAheadProtected: backtest.lookAheadProtected,
      statistics: backtest.statistics,
      statusCounts: backtest.statistics.statusCounts,
      reasonCounts: backtest.statistics.reasonCounts,
      signals: backtest.signals.map(signal => ({
        asOfIndex: signal.asOfIndex,
        datetime: signal.datetime,
        direction: signal.direction,
        sweepIndex: signal.sweepIndex,
        structureIndex: signal.structureIndex,
        breakerConfirmationIndex: signal.breakerConfirmationIndex,
        breakerZone: signal.breakerBlock?.zone || null
      }))
    },
    tradeSimulation: {
      method: simulation.method || "NEXT_CANDLE_OPEN_ENTRY_FIXED_RR_STRUCTURAL_STOP",
      primaryRiskReward: RISK_REWARD_MULTIPLES[0],
      primaryStatistics: simulation.statistics,
      derivedPrimaryMetrics: summarizeTrades(primaryTrades),
      riskRewardComparison: simulation.riskRewardComparison?.results || [],
      intrabarData: simulation.intrabarData,
      trades: primaryTrades
    },
    executionAssumptions: {
      spreadPriceUnits: 0,
      slippagePriceUnits: 0,
      commissionsAndSwaps: "NOT_MODELED",
      positionSizing: "NOT_MODELED",
      pnlUnits: "PRICE_UNITS_PER_ONE_UNIT_OF_POSITION",
      note: "This is a zero-cost diagnostic baseline, not net broker performance. The Biquote 15-minute intrabar feed is rolling and may not resolve older H1 exit ambiguities; unresolved same-candle stop/target events use conservative stop-first fallback."
    },
    limitations: [
      ...(backtest.limitations || []),
      ...(simulation.limitations || []),
      "Biquote historical candles are indicative and may differ from Exness MT5 prices.",
      "Extended session gaps are listed for manual holiday/weekend review; they are not interpreted as ordinary missing H1 bars.",
      "No commissions, swaps, variable spread, variable slippage, latency, broker execution, or position sizing are included."
    ]
  };

  const reportJson = JSON.stringify(report, null, 2);
  console.log(reportJson);
  if (process.env.H1_BACKTEST_REPORT_PATH) {
    require("fs").writeFileSync(process.env.H1_BACKTEST_REPORT_PATH, reportJson + "\\n");
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    const summary = [
      "# XAU/USD H1 Historical Backtest",
      "",
      `- Status: **${report.status}**`,
      `- Sample: ${candles.length} completed H1 candles (${candles[0].datetime} → ${candles[candles.length - 1].datetime})`,
      `- Walk-forward snapshots: ${backtest.statistics.snapshotsEvaluated}`,
      `- Confirmed setups: ${backtest.signals.length}`,
      `- RR 2 primary trades: ${primaryTrades.length}`,
      `- RR 2 win rate: ${report.tradeSimulation.derivedPrimaryMetrics.winRatePercent.toFixed(2)}%`,
      `- RR 2 average realized R: ${report.tradeSimulation.derivedPrimaryMetrics.averageRealizedR.toFixed(3)}`,
      `- RR 2 total P&L: ${report.tradeSimulation.derivedPrimaryMetrics.totalPnlPriceUnits.toFixed(3)} price units`,
      `- Expected rollover gaps: ${gapAudit.expectedSessionGaps.length}`,
      `- Extended gaps requiring manual review: ${gapAudit.extendedGaps.length}`,
      "",
      "> Zero-cost diagnostic baseline only. No commissions, swaps, variable spread/slippage, or position sizing. Not evidence of profitability."
    ].join("\\n");
    require("fs").appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\\n");
  }
}

main().catch(error => {
  console.error("H1 backtest failed:", error && error.message ? error.message : error);
  process.exitCode = 1;
});
