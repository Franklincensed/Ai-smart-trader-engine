const { analyzeLiquidity } = require("./liquidity");
const { analyzeMarketStructure } = require("./market-structure");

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

function analyzeSweepStructureConfluence(candles) {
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
      const liquidity = analyzeLiquidity(prefix);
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

    for (let endIndex = latestSweepIndex + 1; endIndex < candles.length; endIndex++) {
      const structure = analyzeMarketStructure(candles.slice(0, endIndex + 1));
      if (!structure.success || structure.marketStructure.structureEvent === "NONE") continue;

      const evaluation = evaluateSweepStructureConfluence(
        latestSweep,
        structure,
        latestSweepIndex,
        endIndex
      );

      return {
        success: true,
        ...evaluation,
        sweep: latestSweep,
        structure: {
          event: structure.marketStructure.structureEvent,
          brokenLevel: structure.marketStructure.brokenLevel,
          displacement: structure.marketStructure.displacement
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
  evaluateSweepStructureConfluence
};
