const fs = require("fs");
const {
  normalizeDukascopyCandles,
  summarizeCandleGaps,
  mapLowerTimeframeCandles,
  buildUtcMonthRanges,
  HOUR_MS,
  INTERVAL_MS,
} = require("../lib/dukascopy-historical-data");
const {
  backtestSweepStructureConfluence
} = require("../lib/sweep-structure-backtest");
const { auditHistoricalVolumeProfiles } = require("../lib/historical-volume-profile-audit");
const {
  compareSweepStructureRiskRewards
} = require("../lib/historical-trade-simulator");
const {
  buildSweepStructureAblationVariants
} = require("../lib/sweep-structure-ablation");

const LOOKBACK_DAYS = Number(process.env.TF_LOOKBACK_DAYS || 730);
const EVALUATION_FROM = process.env.TF_EVAL_FROM || null;
const EVALUATION_TO = process.env.TF_EVAL_TO || null;
const INSTRUMENT = String(process.env.TF_INSTRUMENT || "xauusd").toLowerCase();
const SYMBOLS = { xauusd: "XAU/USD", eurusd: "EUR/USD", gbpusd: "GBP/USD", btcusd: "BTC/USD" };
if (!Object.hasOwn(SYMBOLS, INSTRUMENT)) {
  throw new Error("TF_INSTRUMENT must be one of: " + Object.keys(SYMBOLS).join(", "));
}
const SYMBOL = SYMBOLS[INSTRUMENT];
const TIMEFRAME = String(process.env.TF_TIMEFRAME || "m5").toLowerCase();
const TIMEFRAME_CONFIG = { m5: { lower: "m1" }, m15: { lower: "m5" }, h4: { lower: "h1" } };
if (!Object.hasOwn(TIMEFRAME_CONFIG, TIMEFRAME)) throw new Error("TF_TIMEFRAME must be m5, m15 or h4");
const INTERVAL = TIMEFRAME;
const LOWER_INTERVAL = TIMEFRAME_CONFIG[TIMEFRAME].lower;
const RR_MULTIPLES = [2, 3, 4, 5];

async function download(getHistoricalRates, interval, from, to, overrides = {}) {
  return getHistoricalRates({
    instrument: INSTRUMENT,
    dates: { from, to },
    timeframe: interval,
    priceType: "bid",
    format: "json",
    volumes: true,
    volumeUnits: "millions",
    ignoreFlats: true,
    batchSize: 5,
    pauseBetweenBatchesMs: 1000,
    rateLimitRetryCount: 4,
    retryCount: 3,
    pauseBetweenRetriesMs: 1000,
    retryOnEmpty: false,
    failAfterRetryCount: true,
    useCache: true,
    cacheFolderPath: ".dukascopy-cache",
    ...overrides
  });
}

async function downloadPrimaryByMonth(getHistoricalRates, interval, from, to) {
  const ranges = buildUtcMonthRanges(from, to);
  const rows = [];
  console.log(`${interval.toUpperCase()} download split into ${ranges.length} UTC month segments; completed segments are cached for safe reruns.`);

  for (let index = 0; index < ranges.length; index++) {
    const range = ranges[index];
    const startedAt = Date.now();
    console.log(`[${interval.toUpperCase()} ${index + 1}/${ranges.length}] Downloading ${range.from} to ${range.to} (end exclusive)`);
    const monthRows = await download(getHistoricalRates, interval, range.from, range.to);
    if (!Array.isArray(monthRows)) {
      throw new Error(`Dukascopy ${interval.toUpperCase()} response for ${range.from} to ${range.to} was not an array`);
    }
    rows.push(...monthRows);
    console.log(`[${interval.toUpperCase()} ${index + 1}/${ranges.length}] Received ${monthRows.length} rows in ${((Date.now() - startedAt) / 1000).toFixed(1)}s; cumulative rows: ${rows.length}`);
  }
  return rows;
}

async function main() {
  if (!Number.isInteger(LOOKBACK_DAYS) || LOOKBACK_DAYS < 90 || LOOKBACK_DAYS > 730) {
    throw new Error("TF_LOOKBACK_DAYS must be an integer between 90 and 730");
  }

  const now = Date.now();
  const end = new Date(now).toISOString().slice(0, 10);
  const start = new Date(now - LOOKBACK_DAYS * 24 * HOUR_MS).toISOString().slice(0, 10);

  console.log(`Downloading ${SYMBOL} ${INTERVAL.toUpperCase()} bid candles from Dukascopy: ${start} to ${end} (end exclusive)`);
  const { getHistoricalRates } = await import("dukascopy-node");
  const primaryRows = await downloadPrimaryByMonth(getHistoricalRates, INTERVAL, start, end);
  const primary = normalizeDukascopyCandles(primaryRows, INTERVAL, now);
  const barsPerDay = 24 * (HOUR_MS / INTERVAL_MS[INTERVAL]);
  const minimumPrimaryCandles = Math.min(4000, Math.floor(LOOKBACK_DAYS * barsPerDay * 0.5));
  console.log(`Validated primary timeframe history threshold: ${minimumPrimaryCandles} completed candles for a ${LOOKBACK_DAYS}-day lookback`);
  if (primary.length < minimumPrimaryCandles) {
    throw new Error(`Insufficient completed primary timeframe history: received ${primary.length}, expected at least ${minimumPrimaryCandles} for a ${LOOKBACK_DAYS}-day study`);
  }

  const primaryGaps = summarizeCandleGaps(primary, INTERVAL_MS[INTERVAL]);
  const candles = primary.map(({ timestamp, ...candle }) => candle);
  const evaluationFrom = EVALUATION_FROM || start;
  const evaluationTo = EVALUATION_TO || end;
  const evaluationFromMs = Date.parse(evaluationFrom + "T00:00:00Z");
  const evaluationToMs = Date.parse(evaluationTo + "T00:00:00Z");
  if (!Number.isFinite(evaluationFromMs) || !Number.isFinite(evaluationToMs) || evaluationFromMs >= evaluationToMs) {
    throw new Error("TF_EVAL_FROM and TF_EVAL_TO must be valid UTC dates with TF_EVAL_FROM before TF_EVAL_TO");
  }
  const firstEvaluationIndex = primary.findIndex(candle => candle.timestamp >= evaluationFromMs);
  const lastEvaluationIndex = primary.findLastIndex(candle => candle.timestamp < evaluationToMs);
  const evaluationStartIndex = Math.max(14, firstEvaluationIndex);
  const evaluationEndIndex = lastEvaluationIndex;
  if (firstEvaluationIndex < 0 || evaluationEndIndex < evaluationStartIndex) {
    throw new Error(`No completed ${INTERVAL.toUpperCase()} candles available in evaluation window ${evaluationFrom} to ${evaluationTo}`);
  }
  console.log(`[EVALUATION WINDOW] ${evaluationFrom} to ${evaluationTo} (end exclusive); ${INTERVAL.toUpperCase()} indices ${evaluationStartIndex}–${evaluationEndIndex}; ${evaluationEndIndex - evaluationStartIndex + 1} snapshots`);
  const volumeProfileAudit = auditHistoricalVolumeProfiles(primary);
  console.log("[VOLUME PROFILE] " + JSON.stringify(Object.fromEntries(
    Object.entries(volumeProfileAudit.windows).map(([name, item]) => [name, {
      checkpointsAttempted: item.checkpointsAttempted,
      validCheckpoints: item.validCheckpoints,
      unavailableCheckpoints: item.unavailableCheckpoints
    }])
  )));
  const backtest = backtestSweepStructureConfluence(candles, {
    startIndex: evaluationStartIndex,
    endIndex: evaluationEndIndex,
    onProgress: progress => {
      console.log("[WALK-FORWARD] " + progress.completed + "/" + progress.total + " snapshots; as-of index " + progress.asOfIndex + "; elapsed " + (progress.elapsedMs / 1000).toFixed(1) + "s");
    }
  });
  if (!backtest.success || backtest.lookAheadProtected !== true) {
    throw new Error(backtest.error || "primary timeframe walk-forward backtest did not confirm look-ahead protection");
  }

  const ablation = buildSweepStructureAblationVariants(backtest);
  if (!ablation.success) {
    throw new Error(ablation.error || "Breaker ablation variants could not be built");
  }
  const variants = ablation.variants;
  const preliminary = {};
  for (const [name, variant] of Object.entries(variants)) {
    const variantBacktest = { ...backtest, signals: variant.signals };
    preliminary[name] = compareSweepStructureRiskRewards(candles, variantBacktest, {
      riskRewardMultiples: RR_MULTIPLES,
      spread: 0,
      slippage: 0
    });
    if (!preliminary[name].success) {
      throw new Error(preliminary[name].error || "Initial " + name + " Breaker ablation simulation failed");
    }
  }
  // Resolve ambiguous bars across all three variants so each receives the
  // same lower-timeframe evidence without downloading unnecessary full lower timeframe history.
  const ambiguousIndices = [...new Set(Object.values(preliminary).flatMap(result =>
    result.simulations.flatMap(item => item.trades
      .filter(trade => trade.exitReason === "STOP_LOSS_SAME_CANDLE_AS_TARGET")
      .map(trade => trade.exitIndex))
  ))].filter(index => Number.isInteger(index) && index >= 0 && index < primary.length);

  const ambiguousDates = [...new Set(ambiguousIndices.map(index =>
    new Date(primary[index].timestamp).toISOString().slice(0, 10)
  ))];
  const lowerRows = [];
  for (let index = 0; index < ambiguousDates.length; index++) {
    const date = ambiguousDates[index];
    const nextDate = new Date(Date.parse(date + "T00:00:00Z") + 24 * HOUR_MS)
      .toISOString().slice(0, 10);
    const startedAt = Date.now();
    console.log(`[${LOWER_INTERVAL.toUpperCase()} ${index + 1}/${ambiguousDates.length}] Downloading ambiguity-resolution data for ${date}`);
    const dayRows = await download(getHistoricalRates, LOWER_INTERVAL, date, nextDate);
    if (!Array.isArray(dayRows)) {
      throw new Error(`Dukascopy ${LOWER_INTERVAL.toUpperCase()} response for ${date} was not an array`);
    }
    lowerRows.push(...dayRows);
    console.log(`[${LOWER_INTERVAL.toUpperCase()} ${index + 1}/${ambiguousDates.length}] Received ${dayRows.length} rows in ${((Date.now() - startedAt) / 1000).toFixed(1)}s; cumulative rows: ${lowerRows.length}`);
  }
  const lower = normalizeDukascopyCandles(lowerRows, LOWER_INTERVAL, now);
  const lowerTimeframeCandlesByIndex = mapLowerTimeframeCandles(primary, lower, INTERVAL, LOWER_INTERVAL);

  const comparisons = {};
  for (const [name, variant] of Object.entries(variants)) {
    const variantBacktest = { ...backtest, signals: variant.signals };
    comparisons[name] = compareSweepStructureRiskRewards(candles, variantBacktest, {
      riskRewardMultiples: RR_MULTIPLES,
      lowerTimeframeCandlesByIndex,
      spread: 0,
      slippage: 0
    });
    if (!comparisons[name].success) {
      throw new Error(comparisons[name].error || "Dukascopy primary timeframe " + name + " ablation simulation failed");
    }
  }
  const comparison = comparisons.mandatory;
  const primarySimulation = comparison.simulations[0];
  const breakerAblation = {
    method: ablation.method,
    controls: ablation.controls,
    variants: Object.fromEntries(Object.entries(variants).map(([name, variant]) => [
      name,
      {
        policy: variant.policy,
        description: variant.description,
        eligibleSignals: variant.signals.length,
        riskRewardComparison: comparisons[name].comparisons,
        primaryTrades: comparisons[name].simulations[0].trades
      }
    ]))
  };
  const breakerCandidateSnapshots = backtest.snapshots
    .filter(snapshot => snapshot.baseConfirmed === true)
    .map(snapshot => ({
      asOfIndex: snapshot.asOfIndex,
      datetime: snapshot.datetime,
      direction: snapshot.direction || null,
      sweepIndex: snapshot.sweepIndex,
      structureIndex: snapshot.structureIndex,
      breakerReason: snapshot.breakerReason,
      setupEvidence: snapshot.setupEvidence || null,
      diagnostics: snapshot.breakerChronologyDiagnostics ? {
        sameDirectionBreakerCount: snapshot.breakerChronologyDiagnostics.sameDirectionBreakerCount,
        chronologyCounts: snapshot.breakerChronologyDiagnostics.chronologyCounts,
        candidates: snapshot.breakerChronologyDiagnostics.candidates.map(candidate => ({
          direction: candidate.direction,
          originalOrderBlockDirection: candidate.originalOrderBlockDirection,
          originIndex: candidate.originIndex,
          displacementIndex: candidate.displacementIndex,
          invalidationIndex: candidate.invalidationIndex,
          retestIndex: candidate.retestIndex,
          rejectionIndex: candidate.rejectionIndex,
          status: candidate.status,
          chronologyStatus: candidate.chronologyStatus
        }))
      } : null
    }));

  const uniqueSetupKeys = new Set(
    breakerCandidateSnapshots.map(snapshot =>
      [snapshot.direction, snapshot.sweepIndex, snapshot.structureIndex].join(":")
    )
  );
  const uniqueBreakerLifecycleKeys = new Set();
  const uniqueSetupCandidateAssociations = new Map();

  for (const snapshot of breakerCandidateSnapshots) {
    const setupKey = [
      snapshot.direction, snapshot.sweepIndex, snapshot.structureIndex
    ].join(":");

    for (const candidate of snapshot.diagnostics?.candidates || []) {
      const lifecycleKey = [
        candidate.direction,
        candidate.originalOrderBlockDirection,
        candidate.originIndex,
        candidate.displacementIndex,
        candidate.invalidationIndex
      ].join(":");
      uniqueBreakerLifecycleKeys.add(lifecycleKey);
      uniqueSetupCandidateAssociations.set(
        setupKey + "|" + lifecycleKey,
        candidate.chronologyStatus
      );
    }
  }

  const uniqueSetupCandidateChronologyCounts = {};
  for (const chronologyStatus of uniqueSetupCandidateAssociations.values()) {
    uniqueSetupCandidateChronologyCounts[chronologyStatus] =
      (uniqueSetupCandidateChronologyCounts[chronologyStatus] || 0) + 1;
  }

  const report = {
    status: "DUKASCOPY_MULTI_MARKET_MULTI_TIMEFRAME_BACKTEST_COMPLETE",
    system: "AI SMART TRADER",
    symbol: SYMBOL,
    interval: INTERVAL,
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
      evaluationFrom,
      evaluationToExclusive: evaluationTo,
      evaluationStartIndex,
      evaluationEndIndex,
      evaluationCandles: evaluationEndIndex - evaluationStartIndex + 1,
      primaryCompletedCandles: primary.length,
      lowerCandlesFetchedForAmbiguities: lower.length,
      lowerTargetedUtcDates: ambiguousDates,
      ambiguousPrimaryExitIndices: ambiguousIndices,
      firstPrimaryCandle: primary[0].datetime,
      latestPrimaryCandle: primary[primary.length - 1].datetime,
      firstLowerCandle: lower[0]?.datetime || null,
      latestLowerCandle: lower[lower.length - 1]?.datetime || null
    },
    dataIntegrity: {
      primary: primaryGaps,
      primaryBarsWithLowerCoverage: Object.keys(lowerTimeframeCandlesByIndex).length,
      missingLowerCoverageBars: ambiguousIndices.filter(index => !lowerTimeframeCandlesByIndex[index]).length,
      note: "primary timeframe gaps are reported, never filled. lower timeframe history is downloaded only for UTC dates containing ambiguous primary timeframe exits; incomplete lower timeframe hours are not used to resolve trade order."
    },
    volumeProfileAudit,
    breakerAblation,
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
    // Preserve candidate-level evidence for every base-confluence snapshot.
    // This lets us distinguish a genuine chronology scarcity from a
    // candidate-selection or lifecycle issue without rerunning analysis.
    breakerCandidateAudit: {
      snapshotsAudited: breakerCandidateSnapshots.length,
      uniqueSetupCount: uniqueSetupKeys.size,
      candidateRecords: breakerCandidateSnapshots.reduce((total, snapshot) =>
        total + (Array.isArray(snapshot.diagnostics?.candidates)
          ? snapshot.diagnostics.candidates.length
          : 0), 0),
      uniqueBreakerSourceLifecycles: uniqueBreakerLifecycleKeys.size,
      uniqueSetupCandidateAssociations: uniqueSetupCandidateAssociations.size,
      uniqueSetupCandidateChronologyCounts,
      snapshots: breakerCandidateSnapshots
    },
    tradeSimulation: {
      method: primarySimulation.method || "NEXT_CANDLE_OPEN_ENTRY_FIXED_RR_STRUCTURAL_STOP",
      riskRewardComparison: comparison.comparisons,
      primaryTrades: primarySimulation.trades,
      ambiguityResolution: primarySimulation.ambiguityResolution || null,
      assumptions: {
        entry: `Next ${INTERVAL.toUpperCase()} candle open after completed confirmation`,
        stop: "Selected confirmed Order Block zone boundary, shared identically across all Breaker variants",
        spread: 0,
        slippage: 0,
        commissionsAndSwaps: "NOT_MODELED",
        positionSizing: "NOT_MODELED",
        intrabarResolution: `Dukascopy ${LOWER_INTERVAL.toUpperCase()} bid candles; unresolved same-lower timeframe candle ambiguity uses stop-first fallback`
      }
    },
    limitations: [
      "Dukascopy is an independent feed and is not the user's Exness MT5 price feed.",
      "Bid candles are used for both long and short structural analysis; spread, commissions, swaps, latency and broker execution are not modelled.",
      `${LOWER_INTERVAL.toUpperCase()} candles resolve ${INTERVAL.toUpperCase()} ambiguity only when they show an unambiguous first level touch; ambiguous lower timeframe bars use stop-first fallback.`,
      "The backtest uses the existing sweep-structure confluence strategy, not every AI SMART TRADER strategy.",
      "Historical results are not a guarantee of future performance.",
      "Volume Profile uses provider-reported feed volume, not consolidated market-wide volume; price-level volume is an OHLC-range allocation estimate, not exact traded volume at price.",
      `Rolling Volume Profile windows contain 24 or 120 completed ${INTERVAL.toUpperCase()} candles; they are descriptive context only and do not generate or validate trade signals.`
    ]
  };

  const output = process.env.TF_BACKTEST_REPORT_PATH || `${INSTRUMENT}-${INTERVAL}-dukascopy-report.json`;
  fs.writeFileSync(output, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    status: report.status,
    sample: report.sample,
    dataIntegrity: report.dataIntegrity,
    walkForwardStatistics: report.walkForward.statistics,
    riskRewardComparison: report.tradeSimulation.riskRewardComparison,
    breakerAblationSummary: Object.fromEntries(Object.entries(breakerAblation.variants).map(([name, item]) => [
      name, { eligibleSignals: item.eligibleSignals, riskRewardComparison: item.riskRewardComparison }
    ])),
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
