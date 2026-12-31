const { analyzeSweepStructureConfluence } = require("./sweep-structure-confluence");
const { analyzeLiquidity } = require("./liquidity");

function validateOptions(options, candleCount) {
  if (options === undefined) options = {};
  if (options === null || typeof options !== "object" || Array.isArray(options)) {
    return { success: false, error: "Options must be an object" };
  }

  const startIndex = options.startIndex === undefined ? 14 : options.startIndex;
  const endIndex = options.endIndex === undefined ? candleCount - 1 : options.endIndex;

  if (!Number.isInteger(startIndex) || startIndex < 14) {
    return { success: false, error: "startIndex must be an integer of at least 14" };
  }
  if (!Number.isInteger(endIndex) || endIndex < startIndex || endIndex >= candleCount) {
    return { success: false, error: "endIndex must identify an available candle at or after startIndex" };
  }

  return { success: true, startIndex, endIndex };
}

function finiteOrNull(value) { return Number.isFinite(value) ? value : null; }

function indexAtOrBefore(value, asOfIndex) {
  return Number.isInteger(value) && value >= 0 && value <= asOfIndex ? value : null;
}

function buildSetupEvidence(analysis, asOfIndex) {
  const sweep = analysis.sweep || {};
  const structure = analysis.structure || {};
  const fvg = analysis.fvg || analysis.fvgAnalysis?.selectedFVG || {};
  const orderBlock = analysis.orderBlock || {};
  const breaker = analysis.breakerBlock || {};
  const zone = item => item && item.zone ? {
    high: finiteOrNull(item.zone.high),
    low: finiteOrNull(item.zone.low),
    midpoint: finiteOrNull(item.zone.midpoint)
  } : null;

  const sweepIndex = indexAtOrBefore(analysis.sweepIndex, asOfIndex);
  const structureIndex = indexAtOrBefore(analysis.structureIndex, asOfIndex);
  const breakerInvalidationIndex = indexAtOrBefore(breaker.invalidation?.index, asOfIndex);
  const breakerRetestIndex = indexAtOrBefore(breaker.retest?.index, asOfIndex);
  const breakerRejectionIndex = indexAtOrBefore(breaker.rejection?.index, asOfIndex);
  const fvgIndex = indexAtOrBefore(fvg.formedAtIndex, asOfIndex);
  const obOriginIndex = indexAtOrBefore(orderBlock.originIndex, asOfIndex);
  const obDisplacementIndex = indexAtOrBefore(orderBlock.displacementIndex, asOfIndex);
  const breakerOriginIndex = indexAtOrBefore(breaker.originIndex, asOfIndex);
  const breakerDisplacementIndex = indexAtOrBefore(breaker.displacementIndex, asOfIndex);

  return {
    asOfIndex,
    sweep: {
      type: sweep.type || null,
      price: finiteOrNull(sweep.liquidityLevel ?? sweep.price ?? sweep.level),
      level: finiteOrNull(sweep.liquidityLevel ?? sweep.level),
      liquidityLevel: finiteOrNull(sweep.liquidityLevel),
      sweepHigh: finiteOrNull(sweep.sweepHigh),
      sweepLow: finiteOrNull(sweep.sweepLow),
      close: finiteOrNull(sweep.close),
      rejectionStrength: sweep.rejectionStrength || null,
      reclaimDistance: finiteOrNull(sweep.reclaimDistance),
      reclaimDistanceATR: finiteOrNull(sweep.reclaimDistanceATR),
      closeLocation: finiteOrNull(sweep.closeLocation),
      bodySizeATR: finiteOrNull(sweep.bodySizeATR),
      index: sweepIndex
    },
    structure: {
      event: structure.event || analysis.structureEvent || null,
      brokenLevel: finiteOrNull(structure.brokenLevel ?? analysis.brokenLevel),
      index: structureIndex,
      displacement: structure.displacement || analysis.displacement || null
    },
    fvg: fvgIndex === null ? null : {
      direction: fvg.direction || null,
      type: fvg.type || null,
      top: finiteOrNull(fvg.top),
      bottom: finiteOrNull(fvg.bottom),
      midpoint: finiteOrNull(fvg.midpoint),
      gapSize: finiteOrNull(fvg.gapSize),
      formedAtIndex: fvgIndex,
      status: fvg.status || null
    },
    orderBlock: obOriginIndex === null || obDisplacementIndex === null ? null : {
      direction: orderBlock.direction || null,
      zone: zone(orderBlock),
      originIndex: obOriginIndex,
      displacementIndex: obDisplacementIndex,
      status: orderBlock.status || null,
      strengthRating: orderBlock.displacement?.strengthRating || null
    },
    breakerBlock: breakerOriginIndex === null || breakerDisplacementIndex === null ? null : {
      direction: breaker.direction || null,
      zone: zone(breaker),
      originIndex: breakerOriginIndex,
      displacementIndex: breakerDisplacementIndex,
      invalidationIndex: breakerInvalidationIndex,
      retestIndex: breakerRetestIndex,
      rejectionIndex: breakerRejectionIndex,
      status: breaker.status || null
    }
  };
}

function backtestSweepStructureConfluence(candles, options = {}) {
  if (!Array.isArray(candles) || candles.length < 15) {
    return {
      success: false,
      status: "INSUFFICIENT_DATA",
      error: "At least 15 candles are required for walk-forward analysis"
    };
  }

  const settings = validateOptions(options, candles.length);
  if (!settings.success) {
    return {
      success: false,
      status: "INVALID_OPTIONS",
      error: settings.error
    };
  }
  if (options.onProgress !== undefined && typeof options.onProgress !== "function") {
    return { success: false, status: "INVALID_OPTIONS", error: "onProgress must be a function when supplied" };
  }
  if (options.analyzer !== undefined && typeof options.analyzer !== "function") {
    return {
      success: false,
      status: "INVALID_OPTIONS",
      error: "analyzer must be a function when supplied"
    };
  }

  const runAnalysis = options.analyzer || analyzeSweepStructureConfluence;
  const snapshots = [];
  const signals = [];
  const emittedSignalKeys = new Set();
  const liquiditySummaryCache = new Map();
  const startedAt = Date.now();
  const totalSnapshots = settings.endIndex - settings.startIndex + 1;

  function reportProgress(asOfIndex) {
    if (typeof options.onProgress !== "function") return;
    const completed = asOfIndex - settings.startIndex + 1;
    if (completed % 250 === 0 || completed === totalSnapshots) {
      options.onProgress({ completed, total: totalSnapshots, asOfIndex, elapsedMs: Date.now() - startedAt });
    }
  }

  // Walk forward one completed candle at a time. Every analyzer invocation
  // receives only the prefix that would have existed at that historical time.
  for (let asOfIndex = settings.startIndex; asOfIndex <= settings.endIndex; asOfIndex++) {
    const prefix = candles.slice(0, asOfIndex + 1);
    // Reuse identical historical liquidity prefixes across outer snapshots.
    // Cache only sweep summaries to avoid retaining large liquidity-level arrays.
    const analysisContext = {
      getLiquidity(endIndex) {
        if (!Number.isInteger(endIndex) || endIndex < 14 || endIndex > asOfIndex) {
          return { success: false, liquidity: { sweeps: [] } };
        }
        if (!liquiditySummaryCache.has(endIndex)) {
          const result = analyzeLiquidity(candles.slice(0, endIndex + 1));
          liquiditySummaryCache.set(endIndex, {
            success: result.success === true,
            sweeps: result.success === true && Array.isArray(result.liquidity?.sweeps)
              ? result.liquidity.sweeps.map(sweep => ({ ...sweep }))
              : []
          });
        }
        const cached = liquiditySummaryCache.get(endIndex);
        return { success: cached.success, liquidity: { sweeps: cached.sweeps.map(sweep => ({ ...sweep })) } };
      }
    };
    const analysis = runAnalysis(prefix, analysisContext);

    if (!analysis || analysis.success !== true) {
      snapshots.push({
        asOfIndex,
        datetime: prefix[asOfIndex]?.datetime || null,
        status: analysis?.status || "ANALYSIS_UNAVAILABLE",
        reason: typeof analysis?.reason === "string" && analysis.reason
          ? analysis.reason
          : null,
        breakerStatus: typeof analysis?.breakerStatus === "string" && analysis.breakerStatus
          ? analysis.breakerStatus
          : null,
        breakerReason: typeof analysis?.breakerReason === "string" && analysis.breakerReason
          ? analysis.breakerReason
          : null,
        structureEvent: analysis?.structure?.event || analysis?.structureEvent || null,
        brokenLevel: Number.isFinite(analysis?.structure?.brokenLevel)
          ? analysis.structure.brokenLevel
          : null,
        baseConfirmed: false,
        breakerConfirmed: false,
        fullSequenceConfirmed: false
      });
      reportProgress(asOfIndex);
      continue;
    }

    const baseConfirmed = analysis.confirmed === true;
    const breakerConfirmed = analysis.breakerConfirmed === true;
    const fullSequenceConfirmed = baseConfirmed && breakerConfirmed;
    const snapshot = {
      asOfIndex,
      datetime: prefix[asOfIndex]?.datetime || null,
      status: analysis.status || "UNKNOWN",
      reason: typeof analysis.reason === "string" && analysis.reason
        ? analysis.reason
        : null,
      breakerStatus: typeof analysis.breakerStatus === "string" && analysis.breakerStatus
        ? analysis.breakerStatus
        : null,
      breakerReason: typeof analysis.breakerReason === "string" && analysis.breakerReason
        ? analysis.breakerReason
        : null,
      breakerChronologyDiagnostics: analysis.breakerChronologyDiagnostics &&
        typeof analysis.breakerChronologyDiagnostics === "object"
        ? analysis.breakerChronologyDiagnostics
        : null,
      structureEvent: analysis.structure?.event || analysis.structureEvent || null,
      brokenLevel: Number.isFinite(analysis.structure?.brokenLevel)
        ? analysis.structure.brokenLevel
        : null,
      sequenceStage: fullSequenceConfirmed
        ? "FULL_SEQUENCE_CONFIRMED"
        : baseConfirmed
          ? "AWAITING_BREAKER_CONFIRMATION"
          : analysis.status || "PENDING",
      baseConfirmed,
      breakerConfirmed,
      fullSequenceConfirmed,
      direction: analysis.direction || analysis.breakerBlock?.direction || null,
      sweepIndex: Number.isInteger(analysis.sweepIndex) ? analysis.sweepIndex : null,
      structureIndex: Number.isInteger(analysis.structureIndex) ? analysis.structureIndex : null,
      breakerConfirmationIndex: Number.isInteger(analysis.breakerConfirmationIndex)
        ? analysis.breakerConfirmationIndex
        : null,
      breakerBlock: analysis.breakerBlock && analysis.breakerBlock.zone
        ? {
            direction: analysis.breakerBlock.direction || null,
            zone: {
              high: analysis.breakerBlock.zone.high,
              low: analysis.breakerBlock.zone.low,
              midpoint: analysis.breakerBlock.zone.midpoint
            },
            rejectionIndex: Number.isInteger(analysis.breakerBlock.rejection?.index)
              ? analysis.breakerBlock.rejection.index
              : null,
            rejectionClose: Number.isFinite(analysis.breakerBlock.rejection?.close)
              ? analysis.breakerBlock.rejection.close
              : null
          }
        : null,
      setupEvidence: buildSetupEvidence(analysis, asOfIndex)
    };
    snapshots.push(snapshot);

    if (fullSequenceConfirmed) {
      const signalKey = [
        snapshot.direction,
        snapshot.sweepIndex,
        snapshot.structureIndex,
        snapshot.breakerConfirmationIndex
      ].join(":");

      if (!emittedSignalKeys.has(signalKey)) {
        emittedSignalKeys.add(signalKey);
        signals.push({ ...snapshot });
      }
    }
    reportProgress(asOfIndex);
  }

  // Preserve the analyzer's stage/status distribution so a zero-signal
  // backtest can be diagnosed instead of being reported as an unexplained zero.
  const statusCounts = snapshots.reduce((counts, snapshot) => {
    const status = typeof snapshot.status === "string" && snapshot.status
      ? snapshot.status
      : "UNKNOWN";
    counts[status] = (counts[status] || 0) + 1;
    return counts;
  }, {});
  const reasonCounts = snapshots.reduce((counts, snapshot) => {
    const reason = typeof snapshot.reason === "string" && snapshot.reason
      ? snapshot.reason
      : "NO_REASON";
    counts[reason] = (counts[reason] || 0) + 1;
    return counts;
  }, {});
  const breakerStatusCounts = snapshots.reduce((counts, snapshot) => {
    const status = typeof snapshot.breakerStatus === "string" && snapshot.breakerStatus
      ? snapshot.breakerStatus
      : "NO_BREAKER_STATUS";
    counts[status] = (counts[status] || 0) + 1;
    return counts;
  }, {});
  const breakerReasonCounts = snapshots.reduce((counts, snapshot) => {
    const reason = typeof snapshot.breakerReason === "string" && snapshot.breakerReason
      ? snapshot.breakerReason
      : "NO_BREAKER_REASON";
    counts[reason] = (counts[reason] || 0) + 1;
    return counts;
  }, {});
  const breakerChronologyStatusCounts = snapshots.reduce((counts, snapshot) => {
    const chronologyCounts = snapshot.breakerChronologyDiagnostics?.chronologyCounts || {};
    for (const [status, count] of Object.entries(chronologyCounts)) {
      counts[status] = (counts[status] || 0) + count;
    }
    return counts;
  }, {});

  return {
    success: true,
    status: "WALK_FORWARD_COMPLETE",
    method: "EXPANDING_WINDOW_COMPLETED_CANDLES",
    lookAheadProtected: true,
    candlesAvailable: candles.length,
    startIndex: settings.startIndex,
    endIndex: settings.endIndex,
    snapshots,
    signals,
    statistics: {
      snapshotsEvaluated: snapshots.length,
      statusCounts,
      reasonCounts,
      breakerStatusCounts,
      breakerReasonCounts,
      breakerChronologyStatusCounts,
      fullSequenceConfirmations: signals.length,
      baseConfluenceSnapshots: snapshots.filter(item => item.baseConfirmed).length,
      breakerConfirmedSnapshots: snapshots.filter(item => item.fullSequenceConfirmed).length,
      pendingOrUnconfirmedSnapshots: snapshots.filter(item => !item.fullSequenceConfirmed).length
    },
    limitations: [
      "This is a walk-forward signal-timing backtest, not a profitability backtest.",
      "No entry, stop-loss, take-profit, spread, slippage, commission, or position-sizing model is applied.",
      "A full-sequence confirmation is recorded only when the analyzer reports both base confluence and a later Breaker Block rejection."
    ]
  };
}

module.exports = { backtestSweepStructureConfluence };
