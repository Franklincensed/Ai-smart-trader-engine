const { analyzeLiquidity } = require("./liquidity");
const { analyzeMarketStructure } = require("./market-structure");
const { analyzeFVG } = require("./fvg");
const { analyzeOrderBlocks } = require("./order-blocks");
const { analyzeBreakerBlocks } = require("./breaker-blocks");

const MAX_ORDER_BLOCK_DISTANCE_ATR = 2;
const OPPOSING_BLOCK_PROXIMITY_ATR = 0.25;

function validateCandles(candles) {
  if (!Array.isArray(candles) || candles.length < 15) return false;

  for (const candle of candles) {
    if (candle === null || typeof candle !== "object" || Array.isArray(candle)) {
      return false;
    }
    const values = [candle.open, candle.high, candle.low, candle.close];
    if (
      !values.every(Number.isFinite) ||
      !values.every(value => value > 0) ||
      candle.high < candle.low ||
      candle.high < candle.open ||
      candle.high < candle.close ||
      candle.low > candle.open ||
      candle.low > candle.close
    ) return false;
  }
  return true;
}

function expectedDirection(sweepType) {
  if (sweepType === "BEARISH_BSL_SWEEP") return "BEARISH";
  if (sweepType === "BULLISH_SSL_SWEEP") return "BULLISH";
  return null;
}

function evaluateSweepStructureOrderBlockConfluence(fvgResult, orderBlockAnalysis, sweepIndex, structureIndex) {
  if (!fvgResult || fvgResult.confirmed !== true) {
    return {
      ...(fvgResult || {
        status: "FVG_NOT_CONFIRMED",
        confirmed: false
      }),
      orderBlockConfirmed: false,
      orderBlock: null
    };
  }

  if (
    !Number.isInteger(sweepIndex) ||
    !Number.isInteger(structureIndex) ||
    structureIndex <= sweepIndex
  ) {
    return {
      ...fvgResult,
      status: "ORDER_BLOCK_UNAVAILABLE",
      confirmed: false,
      orderBlockConfirmed: false,
      orderBlock: null,
      reason: "Valid sweep and structure indices are required for Order Block confirmation"
    };
  }

  if (
    !orderBlockAnalysis ||
    orderBlockAnalysis.success !== true ||
    !orderBlockAnalysis.orderBlocks ||
    !Array.isArray(orderBlockAnalysis.orderBlocks.all)
  ) {
    return {
      ...fvgResult,
      status: "ORDER_BLOCK_UNAVAILABLE",
      confirmed: false,
      orderBlockConfirmed: false,
      orderBlock: null,
      reason: "Order Block analysis is unavailable"
    };
  }

  const eligible = orderBlockAnalysis.orderBlocks.all.filter(block =>
    block &&
    typeof block === "object" &&
    block.direction === fvgResult.direction &&
    Number.isInteger(block.originIndex) &&
    Number.isInteger(block.displacementIndex) &&
    block.originIndex < block.displacementIndex &&
    block.displacementIndex > sweepIndex &&
    block.displacementIndex <= structureIndex &&
    block.zone &&
    Number.isFinite(block.zone.high) &&
    Number.isFinite(block.zone.low) &&
    Number.isFinite(block.zone.midpoint) &&
    block.zone.high > block.zone.low &&
    block.zone.midpoint >= block.zone.low &&
    block.zone.midpoint <= block.zone.high &&
    ["UNMITIGATED", "TOUCHED"].includes(block.status) &&
    block.invalidated !== true &&
    block.mitigated !== true
  );

  if (eligible.length === 0) {
    return {
      ...fvgResult,
      status: "AWAITING_ORDER_BLOCK_CONFIRMATION",
      confirmed: false,
      orderBlockConfirmed: false,
      orderBlock: null,
      reason: "Sweep, structure and FVG align, but no same-direction unmitigated Order Block formed after the sweep and by the structure break"
    };
  }

  const strengthRank = { STRONG: 3, MODERATE: 2, WEAK: 1 };
  const ranked = [...eligible].sort((a, b) => {
    const strengthDifference =
      (strengthRank[b.displacement?.strengthRating] || 0) -
      (strengthRank[a.displacement?.strengthRating] || 0);
    if (strengthDifference !== 0) return strengthDifference;

    const aDistance = Number.isFinite(a.relevance?.distanceFromPriceATR)
      ? a.relevance.distanceFromPriceATR : Number.POSITIVE_INFINITY;
    const bDistance = Number.isFinite(b.relevance?.distanceFromPriceATR)
      ? b.relevance.distanceFromPriceATR : Number.POSITIVE_INFINITY;
    if (aDistance !== bDistance) return aDistance - bDistance;

    const aAge = Number.isFinite(a.relevance?.ageCandles)
      ? a.relevance.ageCandles : Number.POSITIVE_INFINITY;
    const bAge = Number.isFinite(b.relevance?.ageCandles)
      ? b.relevance.ageCandles : Number.POSITIVE_INFINITY;
    if (aAge !== bAge) return aAge - bAge;

    return b.displacementIndex - a.displacementIndex;
  });
  const selectedOrderBlock = ranked[0];

  // Overlapping same-direction zones form one price-area cluster, not
  // multiple independent confirmations. Keep the best-ranked block as
  // the representative and expose the other overlapping blocks as context.
  const overlappingOrderBlocks = eligible.filter(block =>
    block !== selectedOrderBlock &&
    Math.min(selectedOrderBlock.zone.high, block.zone.high) >=
      Math.max(selectedOrderBlock.zone.low, block.zone.low)
  );
  const orderBlockClusterSize = 1 + overlappingOrderBlocks.length;

  const atr = orderBlockAnalysis.statistics?.atr;
  const opposingBlocks = orderBlockAnalysis.orderBlocks.all.filter(block => {
    if (
      !block || typeof block !== "object" ||
      block.direction === fvgResult.direction ||
      !["BULLISH", "BEARISH"].includes(block.direction) ||
      !Number.isInteger(block.originIndex) ||
      !Number.isInteger(block.displacementIndex) ||
      block.originIndex >= block.displacementIndex ||
      block.displacementIndex <= sweepIndex ||
      block.displacementIndex > structureIndex ||
      !block.zone ||
      !Number.isFinite(block.zone.high) ||
      !Number.isFinite(block.zone.low) ||
      block.zone.high <= block.zone.low ||
      !["UNMITIGATED", "TOUCHED"].includes(block.status) ||
      block.invalidated === true ||
      block.mitigated === true
    ) return false;

    const overlap = Math.min(selectedOrderBlock.zone.high, block.zone.high) >=
      Math.max(selectedOrderBlock.zone.low, block.zone.low);
    if (overlap) return true;

    if (!Number.isFinite(atr) || atr <= 0) return false;
    const gap = selectedOrderBlock.zone.high < block.zone.low
      ? block.zone.low - selectedOrderBlock.zone.high
      : block.zone.high < selectedOrderBlock.zone.low
        ? selectedOrderBlock.zone.low - block.zone.high
        : 0;
    return gap / atr <= OPPOSING_BLOCK_PROXIMITY_ATR;
  });

  if (opposingBlocks.length > 0) {
    return {
      ...fvgResult,
      status: "CONFLICTING_ORDER_BLOCKS",
      confirmed: false,
      orderBlockConfirmed: false,
      orderBlock: selectedOrderBlock,
      conflictingOrderBlocks: opposingBlocks,
      overlappingOrderBlocks,
      orderBlockClusterSize,
      reason: "An active opposing Order Block overlaps or is very close to the selected confirmation zone"
    };
  }

  const selectedDistance = selectedOrderBlock.relevance?.distanceFromPriceATR;
  if (
    Number.isFinite(selectedDistance) &&
    selectedDistance > MAX_ORDER_BLOCK_DISTANCE_ATR
  ) {
    return {
      ...fvgResult,
      status: "ORDER_BLOCK_TOO_DISTANT",
      confirmed: false,
      orderBlockConfirmed: false,
      orderBlock: selectedOrderBlock,
      overlappingOrderBlocks,
      orderBlockClusterSize,
      reason: "The best qualifying Order Block is more than 2 ATR from the structure-confirmation price"
    };
  }

  return {
    ...fvgResult,
    status: "CONFIRMED_WITH_FVG_AND_ORDER_BLOCK",
    confirmed: true,
    orderBlockConfirmed: true,
    orderBlock: selectedOrderBlock,
    conflictingOrderBlocks: [],
    overlappingOrderBlocks,
    orderBlockClusterSize,
    reason: "Liquidity sweep, aligned structure break, active FVG and the best-quality relevant same-direction Order Block cluster are aligned; overlapping zones count as one price-area confirmation"
  };
}


function evaluateSweepStructureBreakerBlockConfluence(fvgResult, breakerAnalysis, sweepIndex, structureIndex) {
  const base = { ...(fvgResult || {}), breakerConfirmed: false, breakerBlock: null };
  if (!fvgResult || fvgResult.confirmed !== true) return base;
  if (!Number.isInteger(sweepIndex) || !Number.isInteger(structureIndex) || structureIndex <= sweepIndex) {
    return { ...base, breakerStatus: "BREAKER_UNAVAILABLE", breakerReason: "Valid sweep and structure indices are required" };
  }
  if (!breakerAnalysis || breakerAnalysis.success !== true || !breakerAnalysis.breakerBlocks || !Array.isArray(breakerAnalysis.breakerBlocks.all)) {
    return { ...base, breakerStatus: "BREAKER_UNAVAILABLE", breakerReason: "Breaker Block analysis is unavailable" };
  }
  const sameDirection = breakerAnalysis.breakerBlocks.all.filter(block =>
    block && block.direction === fvgResult.direction
  );
  const chronologyCandidates = sameDirection.map(block => {
    let chronologyStatus;
    if (
      !Number.isInteger(block.originIndex) ||
      !Number.isInteger(block.displacementIndex) ||
      block.originIndex >= block.displacementIndex
    ) {
      chronologyStatus = "INVALID_SOURCE_INDICES";
    } else if (
      !Number.isInteger(block.invalidation?.index) ||
      block.invalidation.index <= block.displacementIndex
    ) {
      chronologyStatus = "INVALID_SOURCE_LIFECYCLE";
    } else if (block.invalidation.index <= sweepIndex) {
      chronologyStatus = "INVALIDATION_AT_OR_BEFORE_SWEEP";
    } else if (
      Number.isInteger(block.rejection?.index) &&
      block.rejection.index > structureIndex &&
      Number.isInteger(block.retest?.index) &&
      block.retest.index > block.invalidation.index &&
      block.rejection.index >= block.retest.index
    ) {
      chronologyStatus = "CHRONOLOGY_QUALIFIED";
    } else if (
      Number.isInteger(block.rejection?.index) &&
      block.rejection.index <= structureIndex
    ) {
      chronologyStatus = "REJECTION_AT_OR_BEFORE_STRUCTURE";
    } else if (
      Number.isInteger(block.retest?.index) &&
      block.retest.index > block.invalidation.index
    ) {
      chronologyStatus = "AWAITING_POST_STRUCTURE_REJECTION";
    } else {
      chronologyStatus = "AWAITING_POST_INVALIDATION_RETEST";
    }
    return {
      direction: block.direction,
      originalOrderBlockDirection: block.originalOrderBlockDirection || null,
      originIndex: Number.isInteger(block.originIndex) ? block.originIndex : null,
      displacementIndex: Number.isInteger(block.displacementIndex) ? block.displacementIndex : null,
      invalidationIndex: Number.isInteger(block.invalidation?.index) ? block.invalidation.index : null,
      retestIndex: Number.isInteger(block.retest?.index) ? block.retest.index : null,
      retestDatetime: typeof block.retest?.datetime === "string" ? block.retest.datetime : null,
      rejectionIndex: Number.isInteger(block.rejection?.index) ? block.rejection.index : null,
      rejectionDatetime: typeof block.rejection?.datetime === "string" ? block.rejection.datetime : null,
      rejectionClose: Number.isFinite(block.rejection?.close) ? block.rejection.close : null,
      status: block.status || null,
      chronologyStatus
    };
  });
  const chronologyCounts = chronologyCandidates.reduce((counts, candidate) => {
    counts[candidate.chronologyStatus] = (counts[candidate.chronologyStatus] || 0) + 1;
    return counts;
  }, {});
  const breakerChronologyDiagnostics = {
    sweepIndex,
    structureIndex,
    sameDirectionBreakerCount: sameDirection.length,
    chronologyCounts,
    candidates: chronologyCandidates
  };
  // A Breaker may originate from an Order Block formed before the sweep.
  // What must happen after the sweep is the source block's invalidation;
  // the later retest/rejection then confirms the reversal after structure.
  const sourceQualified = sameDirection.filter(block =>
    Number.isInteger(block.originIndex) &&
    Number.isInteger(block.displacementIndex) &&
    block.originIndex < block.displacementIndex &&
    Number.isInteger(block.invalidation?.index) &&
    block.invalidation.index > block.displacementIndex &&
    block.invalidation.index > sweepIndex
  );
  const eligible = sourceQualified.filter(block =>
    block.status === "REJECTION_CONFIRMED" &&
    Number.isInteger(block.invalidation?.index) && block.invalidation.index > block.displacementIndex &&
    Number.isInteger(block.retest?.index) && block.retest.index > block.invalidation.index &&
    Number.isInteger(block.rejection?.index) && block.rejection.index >= block.retest.index &&
    block.rejection.index > structureIndex &&
    block.zone && Number.isFinite(block.zone.high) && Number.isFinite(block.zone.low) &&
    Number.isFinite(block.zone.midpoint) && block.zone.high > block.zone.low &&
    block.zone.midpoint >= block.zone.low && block.zone.midpoint <= block.zone.high
  );
  if (!eligible.length) {
    let breakerReason;
    if (!sameDirection.length) {
      breakerReason = "No same-direction Breaker Block was detected from an invalidated source Order Block";
    } else if (!sourceQualified.length) {
      breakerReason = "Same-direction Breaker Blocks exist, but none have a valid source Order Block invalidation after the sweep";
    } else {
      const diagnosticStages = sourceQualified.map(block => {
        if (!Number.isInteger(block.invalidation?.index) || block.invalidation.index <= block.displacementIndex) {
          return { stage: 0, reason: "A qualifying source Order Block has not completed closing-candle invalidation" };
        }
        if (!Number.isInteger(block.retest?.index) || block.retest.index <= block.invalidation.index) {
          return { stage: 1, reason: "A qualifying Breaker Block is awaiting a zone retest after invalidation" };
        }
        if (!Number.isInteger(block.rejection?.index) || block.rejection.index < block.retest.index) {
          return { stage: 2, reason: "A qualifying Breaker Block has been retested but has not confirmed rejection beyond its midpoint" };
        }
        if (block.rejection.index <= structureIndex) {
          return { stage: 3, reason: "The Breaker rejection occurred before or at structure confirmation; a later rejection is required" };
        }
        if (
          !block.zone || !Number.isFinite(block.zone.high) || !Number.isFinite(block.zone.low) ||
          !Number.isFinite(block.zone.midpoint) || block.zone.high <= block.zone.low ||
          block.zone.midpoint < block.zone.low || block.zone.midpoint > block.zone.high
        ) {
          return { stage: 4, reason: "The Breaker lifecycle completed, but its price zone is malformed" };
        }
        return { stage: 0, reason: "The Breaker lifecycle is incomplete or inconsistent" };
      });
      diagnosticStages.sort((a, b) => b.stage - a.stage);
      breakerReason = diagnosticStages[0].reason;
    }
    return {
      ...base, breakerStatus: "AWAITING_BREAKER_CONFIRMATION",
      breakerReason,
      breakerChronologyDiagnostics
    };
  }
  eligible.sort((a, b) => a.rejection.index - b.rejection.index || b.displacementIndex - a.displacementIndex);
  return {
    ...base, breakerConfirmed: true, breakerStatus: "CONFIRMED_BREAKER_BLOCK",
    breakerBlock: eligible[0],
    breakerChronologyDiagnostics,
    breakerReason: "A same-direction Breaker Block completed its retest and rejection after the aligned structure confirmation"
  };
}


function evaluateSweepStructureBreakerBlockConfluenceAsOf(
  fvgResult, candles, sweepIndex, structureIndex, asOfIndex
) {
  if (
    !Array.isArray(candles) ||
    !Number.isInteger(asOfIndex) ||
    !Number.isInteger(structureIndex) ||
    asOfIndex < structureIndex ||
    asOfIndex >= candles.length
  ) {
    return evaluateSweepStructureBreakerBlockConfluence(
      fvgResult, null, sweepIndex, structureIndex
    );
  }

  // Only candles available at the requested decision time may contribute
  // to invalidation, retest, or rejection lifecycle events.
  const availableCandles = candles.slice(0, asOfIndex + 1);
  const breakerAnalysis = analyzeBreakerBlocks(availableCandles);
  const evaluation = evaluateSweepStructureBreakerBlockConfluence(
    fvgResult, breakerAnalysis, sweepIndex, structureIndex
  );

  if (!fvgResult || fvgResult.confirmed !== true) return evaluation;

  return {
    ...evaluation,
    breakerAsOfIndex: asOfIndex,
    breakerConfirmationIndex: evaluation.breakerConfirmed
      ? evaluation.breakerBlock.rejection.index
      : null
  };
}

function evaluateSweepStructureFVGConfluence(sweep, structure, fvgAnalysis, sweepIndex, structureIndex) {
  const structureResult = evaluateSweepStructureConfluence(
    sweep,
    structure,
    sweepIndex,
    structureIndex
  );

  if (!structureResult.confirmed) {
    return {
      ...structureResult,
      structureConfirmed: false,
      fvgConfirmed: false
    };
  }

  if (
    !fvgAnalysis ||
    fvgAnalysis.success !== true ||
    !fvgAnalysis.fairValueGaps ||
    !Array.isArray(fvgAnalysis.fairValueGaps.all)
  ) {
    return {
      ...structureResult,
      status: "FVG_UNAVAILABLE",
      confirmed: false,
      structureConfirmed: true,
      fvgConfirmed: false,
      reason: "Structure confirmed, but fair value gap analysis is unavailable"
    };
  }

  const alignedFVGs = fvgAnalysis.fairValueGaps.all.filter(gap =>
    gap &&
    typeof gap === "object" &&
    gap.direction === structureResult.direction &&
    gap.type === (structureResult.direction === "BULLISH" ? "BULLISH_FVG" : "BEARISH_FVG") &&
    [gap.top, gap.bottom, gap.midpoint, gap.gapSize].every(Number.isFinite) &&
    gap.top > gap.bottom &&
    gap.midpoint >= gap.bottom &&
    gap.midpoint <= gap.top &&
    gap.gapSize > 0 &&
    Number.isInteger(gap.formedAtIndex) &&
    gap.formedAtIndex > sweepIndex &&
    gap.formedAtIndex <= structureIndex &&
    ["UNFILLED", "PARTIALLY_FILLED", "MIDPOINT_REACHED"].includes(gap.status)
  );

  if (alignedFVGs.length === 0) {
    return {
      ...structureResult,
      status: "AWAITING_FVG_CONFIRMATION",
      confirmed: false,
      structureConfirmed: true,
      fvgConfirmed: false,
      fvg: null,
      reason: "Liquidity sweep and structure break align, but no active same-direction FVG formed between them"
    };
  }

  // Prefer the most recently formed eligible imbalance.
  const selectedFVG = alignedFVGs.reduce((latest, gap) =>
    gap.formedAtIndex > latest.formedAtIndex ? gap : latest
  );

  return {
    ...structureResult,
    status: "CONFIRMED_WITH_FVG",
    confirmed: true,
    structureConfirmed: true,
    fvgConfirmed: true,
    fvg: selectedFVG,
    reason: "A later aligned BOS/CHOCH has sufficient displacement and an active same-direction FVG"
  };
}

function evaluateSweepStructureConfluence(sweep, structure, sweepIndex, structureIndex) {
  if (!sweep || typeof sweep !== "object") {
    return { status: "NO_SWEEP", confirmed: false, reason: "No liquidity sweep supplied" };
  }

  const direction = expectedDirection(sweep.type);
  if (!direction) {
    return { status: "INVALID_SWEEP", confirmed: false, reason: "Unsupported sweep type" };
  }

  if (!Number.isInteger(sweepIndex) || !Number.isInteger(structureIndex) || structureIndex <= sweepIndex) {
    return {
      status: "AWAITING_STRUCTURE_CONFIRMATION",
      confirmed: false,
      direction,
      sweepIndex,
      structureIndex: Number.isInteger(structureIndex) ? structureIndex : null,
      reason: "A later completed candle is required for structure confirmation"
    };
  }

  if (!structure || typeof structure !== "object" || structure.success !== true) {
    return {
      status: "STRUCTURE_UNAVAILABLE",
      confirmed: false,
      direction,
      sweepIndex,
      structureIndex,
      reason: "Market structure analysis is unavailable"
    };
  }

  const marketStructure = structure.marketStructure || {};
  const event = marketStructure.structureEvent;
  const qualifiedStructureEvents = [
    "BULLISH_BOS",
    "BULLISH_CHOCH",
    "BEARISH_BOS",
    "BEARISH_CHOCH"
  ];

  if (!qualifiedStructureEvents.includes(event)) {
    return {
      status: "AWAITING_STRUCTURE_CONFIRMATION",
      confirmed: false,
      direction,
      sweepIndex,
      structureIndex,
      reason: "No subsequent BOS or CHOCH has confirmed the sweep"
    };
  }

  const eventDirection = event.startsWith("BULLISH")
    ? "BULLISH"
    : event.startsWith("BEARISH")
      ? "BEARISH"
      : null;

  if (!eventDirection || eventDirection !== direction) {
    return {
      status: "INVALIDATED_BY_OPPOSITE_STRUCTURE",
      confirmed: false,
      direction,
      sweepIndex,
      structureIndex,
      structureEvent: event,
      reason: "Subsequent market structure broke in the opposite direction"
    };
  }

  const displacement = marketStructure.displacement || {};
  if (displacement.status !== "MEASURED") {
    return {
      status: "DISPLACEMENT_UNAVAILABLE",
      confirmed: false,
      direction,
      sweepIndex,
      structureIndex,
      structureEvent: event,
      displacement,
      reason: "Aligned structure break exists but displacement could not be measured"
    };
  }

  if (displacement.direction !== direction) {
    return {
      status: "DISPLACEMENT_DIRECTION_MISMATCH",
      confirmed: false,
      direction,
      sweepIndex,
      structureIndex,
      structureEvent: event,
      displacement,
      reason: "Displacement direction does not match the sweep reversal"
    };
  }

  if (displacement.strength === "STRONG" || displacement.strength === "MODERATE") {
    return {
      status: "CONFIRMED",
      confirmed: true,
      direction,
      sweepIndex,
      structureIndex,
      structureEvent: event,
      displacementStrength: displacement.strength,
      displacement,
      reason: "A later aligned structure break has measurable displacement"
    };
  }

  return {
    status: "WEAK_DISPLACEMENT",
    confirmed: false,
    direction,
    sweepIndex,
    structureIndex,
    structureEvent: event,
    displacementStrength: displacement.strength || "UNAVAILABLE",
    displacement,
    reason: "Aligned structure break lacks sufficient displacement strength"
  };
}

function analyzeSweepStructureConfluence(candles, analysisContext = null) {
  try {
    if (!validateCandles(candles)) {
      return {
        success: false,
        status: "INSUFFICIENT_DATA",
        confirmed: false,
        reason: "At least 15 valid completed candles are required"
      };
    }

    let latestSweep = null;
    let latestSweepIndex = -1;
    let latestSweepCount = 0;

    // Analyze each historical prefix so the sweep is detected using only
    // candles that were available at the time it occurred.
    for (let endIndex = 14; endIndex < candles.length; endIndex++) {
      const prefix = candles.slice(0, endIndex + 1);
      const liquidity = analysisContext && typeof analysisContext.getLiquidity === "function"
        ? analysisContext.getLiquidity(endIndex)
        : analyzeLiquidity(prefix);
      if (!liquidity.success || liquidity.liquidity.sweeps.length === 0) continue;

      latestSweep = liquidity.liquidity.sweeps[0];
      latestSweepIndex = endIndex;
      latestSweepCount = liquidity.liquidity.sweeps.length;
    }

    if (!latestSweep) {
      return {
        success: true,
        status: "NO_SWEEP",
        confirmed: false,
        sweep: null,
        structure: null,
        reason: "No completed liquidity sweep was detected in the available candles"
      };
    }

    if (latestSweepCount > 1) {
      return {
        success: true,
        status: "AMBIGUOUS_MULTIPLE_SWEEPS",
        confirmed: false,
        sweep: latestSweep,
        sweepIndex: latestSweepIndex,
        structure: null,
        reason: "Multiple liquidity levels were swept on the same latest sweep candle"
      };
    }

    const qualifiedStructureEvents = [
      "BULLISH_BOS",
      "BULLISH_CHOCH",
      "BEARISH_BOS",
      "BEARISH_CHOCH"
    ];

    for (let endIndex = latestSweepIndex + 1; endIndex < candles.length; endIndex++) {
      const structure = analyzeMarketStructure(candles.slice(0, endIndex + 1));
      if (
        !structure.success ||
        !qualifiedStructureEvents.includes(structure.marketStructure.structureEvent)
      ) continue;

      const fvgAnalysis = analyzeFVG(candles.slice(0, endIndex + 1));
      const fvgEvaluation = evaluateSweepStructureFVGConfluence(
        latestSweep,
        structure,
        fvgAnalysis,
        latestSweepIndex,
        endIndex
      );

      // Analyze only the candle prefix ending at the structure event.
      // Later candles therefore cannot mitigate or invalidate this historical setup.
      const orderBlockAnalysis = analyzeOrderBlocks(
        candles.slice(0, endIndex + 1)
      );
      const orderBlockEvaluation = evaluateSweepStructureOrderBlockConfluence(
        fvgEvaluation,
        orderBlockAnalysis,
        latestSweepIndex,
        endIndex
      );
      // Evaluate the Breaker lifecycle only with data available at the
      // latest completed candle. The reported confirmation index is the
      // actual later rejection candle, never the earlier structure candle.
      const evaluation = evaluateSweepStructureBreakerBlockConfluenceAsOf(
        orderBlockEvaluation,
        candles,
        latestSweepIndex,
        endIndex,
        candles.length - 1
      );

      return {
        success: true,
        ...evaluation,
        sweep: latestSweep,
        structure: {
          event: structure.marketStructure.structureEvent,
          brokenLevel: structure.marketStructure.brokenLevel,
          displacement: structure.marketStructure.displacement
        },
        fvgAnalysis: fvgAnalysis.success ? {
          totalFVGs: fvgAnalysis.statistics.totalFVGs,
          activeFVGs: fvgAnalysis.fairValueGaps.unfilled.length +
            fvgAnalysis.fairValueGaps.partiallyFilled.length,
          selectedFVG: evaluation.fvg || null
        } : {
          status: fvgAnalysis.status,
          error: fvgAnalysis.error
        }
      };
    }

    return {
      success: true,
      status: "AWAITING_STRUCTURE_CONFIRMATION",
      confirmed: false,
      direction: expectedDirection(latestSweep.type),
      sweepIndex: latestSweepIndex,
      structureIndex: null,
      sweep: latestSweep,
      structure: null,
      reason: "Sweep detected; waiting for a later completed candle to break market structure"
    };
  } catch {
    return {
      success: false,
      status: "ANALYSIS_ERROR",
      confirmed: false,
      reason: "Sweep and structure confluence analysis failed safely"
    };
  }
}

module.exports = {
  analyzeSweepStructureConfluence,
  evaluateSweepStructureConfluence,
  evaluateSweepStructureFVGConfluence,
  evaluateSweepStructureOrderBlockConfluence,
  evaluateSweepStructureBreakerBlockConfluence,
  evaluateSweepStructureBreakerBlockConfluenceAsOf
};
