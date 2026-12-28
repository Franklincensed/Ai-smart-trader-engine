const MIN_CANDLES = 20;
const PROFILE_BINS = 24;
const VALUE_AREA_PERCENT = 0.70;
const HVN_FACTOR = 1.5;
const LVN_FACTOR = 0.5;
const FLOAT_TOLERANCE = 1e-10;

// VALIDATE TICK ACTIVITY CANDLES

function validateCandles(candles) {
  if (!Array.isArray(candles)) {
    return {
      success: false,
      error: "Candles must be an array"
    };
  }

  // Reject invalid candle structures before filtering.
  for (const candle of candles) {
    if (
      !candle ||
      typeof candle !== "object" ||
      Array.isArray(candle)
    ) {
      return {
        success: false,
        error: "Invalid candle structure"
      };
    }
  }

  // Exclude unfinished candles.
  const completedCandles = candles.filter(
    candle => candle.isOpen !== true
  );

  if (completedCandles.length < MIN_CANDLES) {
    return {
      success: false,
      error: `At least ${MIN_CANDLES} completed candles are required`,
      completedCandles: completedCandles.length
    };
  }

  const validated = [];

  for (const candle of completedCandles) {
    const fields = [
      candle.open,
      candle.high,
      candle.low,
      candle.close,
      candle.tickVolume
    ];

    for (const value of fields) {
      if (
        typeof value === "string" &&
        value.trim() === ""
      ) {
        return {
          success: false,
          error: "Empty OHLC or tick activity value"
        };
      }

      if (
        typeof value === "string" &&
        !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())
      ) {
        return {
          success: false,
          error: "Invalid numeric string format"
        };
      }

      if (
        typeof value !== "number" &&
        typeof value !== "string"
      ) {
        return {
          success: false,
          error: "Invalid OHLC or tick activity data"
        };
      }
    }

    const open = Number(candle.open);
    const high = Number(candle.high);
    const low = Number(candle.low);
    const close = Number(candle.close);
    const tickVolume = Number(candle.tickVolume);

    if (
      ![
        open,
        high,
        low,
        close,
        tickVolume
      ].every(Number.isFinite)
    ) {
      return {
        success: false,
        error: "Non-finite OHLC or tick activity data"
      };
    }

    if (
      open <= 0 ||
      high <= 0 ||
      low <= 0 ||
      close <= 0 ||
      high < low ||
      open > high ||
      open < low ||
      close > high ||
      close < low
    ) {
      return {
        success: false,
        error: "Invalid OHLC price data"
      };
    }

    if (tickVolume <= 0) {
      return {
        success: false,
        error: "Positive tick activity data is unavailable"
      };
    }

    validated.push({
      open,
      high,
      low,
      close,
      tickVolume
    });
  }

  const totalTickActivity = validated.reduce(
    (total, candle) => total + candle.tickVolume,
    0
  );

  if (
    !Number.isFinite(totalTickActivity) ||
    totalTickActivity <= 0
  ) {
    return {
      success: false,
      error: "Invalid aggregate tick activity"
    };
  }

  return {
    success: true,
    candles: validated,
    totalTickActivity
  };
}

// BUILD TICK ACTIVITY PROFILE

function buildTickActivityProfile(candles) {
  const lowestPrice = Math.min(
    ...candles.map(candle => candle.low)
  );

  const highestPrice = Math.max(
    ...candles.map(candle => candle.high)
  );

  const priceRange = highestPrice - lowestPrice;

  if (
    !Number.isFinite(priceRange) ||
    priceRange <= 0
  ) {
    return {
      success: false,
      error: "Invalid or zero-width price range"
    };
  }

  const binSize = priceRange / PROFILE_BINS;

  if (
    !Number.isFinite(binSize) ||
    binSize <= 0
  ) {
    return {
      success: false,
      error: "Invalid tick activity bin size"
    };
  }

  const bins = Array.from(
    { length: PROFILE_BINS },
    (_, index) => ({
      index,
      low: lowestPrice + index * binSize,
      high:
        index === PROFILE_BINS - 1
          ? highestPrice
          : lowestPrice + (index + 1) * binSize,
      tickActivity: 0
    })
  );

  // Reject bins whose boundaries collapse at the current floating-point
  // magnitude. A profile with zero-width bins cannot represent 24
  // distinct price intervals reliably.
  for (const bin of bins) {
    if (
      !Number.isFinite(bin.low) ||
      !Number.isFinite(bin.high) ||
      bin.high <= bin.low
    ) {
      return {
        success: false,
        error: "Invalid tick activity bin boundaries"
      };
    }
  }

  // PROPORTIONAL CANDLE-RANGE ALLOCATION

  for (const candle of candles) {
    const candleRange = candle.high - candle.low;

    if (
      !Number.isFinite(candleRange) ||
      candleRange < 0
    ) {
      return {
        success: false,
        error: "Invalid candle price range"
      };
    }

    let allocatedTickActivity = 0;
    const overlappingBins = [];

    for (let i = 0; i < PROFILE_BINS; i++) {
      const bin = bins[i];

      const overlapLow = Math.max(
        candle.low,
        bin.low
      );

      const overlapHigh = Math.min(
        candle.high,
        bin.high
      );

      const overlap = Math.max(
        0,
        overlapHigh - overlapLow
      );

      if (overlap > 0) {
        overlappingBins.push({
          index: i,
          overlap
        });
      }
    }

    if (candleRange === 0) {
      const index = Math.min(
        PROFILE_BINS - 1,
        Math.max(
          0,
          Math.floor(
            (candle.close - lowestPrice) / binSize
          )
        )
      );

      bins[index].tickActivity += candle.tickVolume;

      if (!Number.isFinite(bins[index].tickActivity)) {
        return {
          success: false,
          error: "Tick activity allocation overflow"
        };
      }

      continue;
    }

    if (overlappingBins.length === 0) {
      return {
        success: false,
        error: "Candle does not overlap any profile bin"
      };
    }

    for (
      let j = 0;
      j < overlappingBins.length;
      j++
    ) {
      const item = overlappingBins[j];
      let allocation;

      if (j === overlappingBins.length - 1) {
        allocation =
          candle.tickVolume - allocatedTickActivity;
      } else {
        allocation =
          candle.tickVolume *
          (item.overlap / candleRange);
      }

      if (
        !Number.isFinite(allocation) ||
        allocation < 0
      ) {
        return {
          success: false,
          error: "Invalid tick activity allocation"
        };
      }

      if (allocation === 0 && item.overlap > 0) {
        return {
          success: false,
          error: "Tick activity allocation precision loss"
        };
      }

      const previousValue =
        bins[item.index].tickActivity;

      const newValue = previousValue + allocation;

      if (
        !Number.isFinite(newValue) ||
        (
          allocation > 0 &&
          newValue === previousValue
        )
      ) {
        return {
          success: false,
          error: "Tick activity allocation precision loss"
        };
      }

      bins[item.index].tickActivity = newValue;
      allocatedTickActivity += allocation;

      if (!Number.isFinite(allocatedTickActivity)) {
        return {
          success: false,
          error: "Tick activity allocation overflow"
        };
      }
    }

    const difference = Math.abs(
      allocatedTickActivity - candle.tickVolume
    );

    const tolerance =
      Math.max(1, candle.tickVolume) * FLOAT_TOLERANCE;

    if (difference > tolerance) {
      return {
        success: false,
        error: "Tick activity conservation check failed"
      };
    }
  }

  // VERIFY TOTAL TICK ACTIVITY CONSERVATION

  const totalProfileTickActivity = bins.reduce(
    (total, bin) => total + bin.tickActivity,
    0
  );

  const expectedTickActivity = candles.reduce(
    (total, candle) => total + candle.tickVolume,
    0
  );

  const conservationTolerance =
    Math.max(1, expectedTickActivity) *
    FLOAT_TOLERANCE;

  if (
    !Number.isFinite(totalProfileTickActivity) ||
    Math.abs(
      totalProfileTickActivity - expectedTickActivity
    ) > conservationTolerance
  ) {
    return {
      success: false,
      error: "Profile tick activity conservation failed"
    };
  }

  return {
    success: true,
    bins,
    binSize,
    lowestPrice,
    highestPrice
  };
}

// CALCULATE POC

function calculatePOC(bins) {
  let pocIndex = 0;

  for (let i = 1; i < bins.length; i++) {
    if (
      bins[i].tickActivity >
      bins[pocIndex].tickActivity
    ) {
      pocIndex = i;
    }
  }

  const bin = bins[pocIndex];

  return {
    index: pocIndex,
    price: bin.low + (bin.high - bin.low) / 2,
    tickActivity: bin.tickActivity
  };
}

// CALCULATE VALUE AREA

function calculateValueArea(
  bins,
  pocIndex,
  totalTickActivity
) {
  const targetTickActivity =
    totalTickActivity * VALUE_AREA_PERCENT;

  let accumulatedTickActivity =
    bins[pocIndex].tickActivity;

  let lowerIndex = pocIndex;
  let upperIndex = pocIndex;

  while (
    accumulatedTickActivity +
      FLOAT_TOLERANCE * Math.max(1, totalTickActivity) <
    targetTickActivity
  ) {
    const lowerCandidate = lowerIndex > 0
      ? bins[lowerIndex - 1].tickActivity
      : -1;

    const upperCandidate = upperIndex < bins.length - 1
      ? bins[upperIndex + 1].tickActivity
      : -1;

    if (
      lowerCandidate < 0 &&
      upperCandidate < 0
    ) {
      break;
    }

    if (lowerCandidate > upperCandidate) {
      lowerIndex--;
      accumulatedTickActivity += lowerCandidate;
    } else if (upperCandidate > lowerCandidate) {
      upperIndex++;
      accumulatedTickActivity += upperCandidate;
    } else if (lowerCandidate >= 0) {
      lowerIndex--;
      upperIndex++;
      accumulatedTickActivity +=
        lowerCandidate + upperCandidate;
    } else {
      break;
    }
  }

  return {
    low: bins[lowerIndex].low,
    high: bins[upperIndex].high,
    lowerIndex,
    upperIndex,
    tickActivity: accumulatedTickActivity,
    targetTickActivity
  };
}

// IDENTIFY HIGH AND LOW TICK ACTIVITY NODES

function calculateNodes(bins, averageTickActivity) {
  const highActivityNodes = [];
  const lowActivityNodes = [];

  for (let i = 0; i < bins.length; i++) {
    const current = bins[i].tickActivity;

    const previous = i > 0
      ? bins[i - 1].tickActivity
      : -Infinity;

    const next = i < bins.length - 1
      ? bins[i + 1].tickActivity
      : -Infinity;

    const previousForLVN = i > 0
      ? bins[i - 1].tickActivity
      : Infinity;

    const nextForLVN = i < bins.length - 1
      ? bins[i + 1].tickActivity
      : Infinity;

    const highActivityThreshold =
      averageTickActivity * HVN_FACTOR;
    const highActivityTolerance =
      Math.abs(highActivityThreshold) * FLOAT_TOLERANCE;

    const lowActivityThreshold =
      averageTickActivity * LVN_FACTOR;
    const lowActivityTolerance =
      Math.abs(lowActivityThreshold) * FLOAT_TOLERANCE;

    const comparisonTolerance =
      Math.max(
        1,
        Math.abs(current),
        Number.isFinite(previous) ? Math.abs(previous) : 0,
        Number.isFinite(next) ? Math.abs(next) : 0,
        Math.abs(averageTickActivity)
      ) * FLOAT_TOLERANCE;

    if (
      current + highActivityTolerance >= highActivityThreshold &&
      current >= previous &&
      current >= next &&
      (
        current > previous + comparisonTolerance ||
        current > next + comparisonTolerance
      )
    ) {
      highActivityNodes.push({
        index: i,
        low: bins[i].low,
        high: bins[i].high,
        tickActivity: current
      });
    }

    if (
      current <= lowActivityThreshold + lowActivityTolerance &&
      current <= previousForLVN &&
      current <= nextForLVN &&
      (
        (
          i > 0 &&
          current < previousForLVN - comparisonTolerance
        ) ||
        (
          i < bins.length - 1 &&
          current < nextForLVN - comparisonTolerance
        )
      )
    ) {
      lowActivityNodes.push({
        index: i,
        low: bins[i].low,
        high: bins[i].high,
        tickActivity: current
      });
    }
  }

  return {
    highActivityNodes,
    lowActivityNodes
  };
}

// MAIN ANALYSIS

function analyzeTickActivityProfile(inputCandles) {
  const validation = validateCandles(inputCandles);

  if (!validation.success) {
    return validation;
  }

  const candles = validation.candles;

  const profile = buildTickActivityProfile(candles);

  if (!profile.success) {
    return profile;
  }

  const bins = profile.bins;

  const totalTickActivity =
    validation.totalTickActivity;

  const averageTickActivity =
    totalTickActivity / bins.length;

  if (
    !Number.isFinite(averageTickActivity) ||
    averageTickActivity <= 0
  ) {
    return {
      success: false,
      error: "Invalid average tick activity"
    };
  }

  const poc = calculatePOC(bins);

  const valueArea = calculateValueArea(
    bins,
    poc.index,
    totalTickActivity
  );

  const nodes = calculateNodes(
    bins,
    averageTickActivity
  );

  const latestClose =
    candles[candles.length - 1].close;

  let marketLocation = "INSIDE_VALUE_AREA";

  if (latestClose > valueArea.high) {
    marketLocation = "ABOVE_VALUE_AREA";
  } else if (latestClose < valueArea.low) {
    marketLocation = "BELOW_VALUE_AREA";
  }

  const maximumTickActivity = Math.max(
    ...bins.map(bin => bin.tickActivity)
  );

  const minimumTickActivity = Math.min(
    ...bins.map(bin => bin.tickActivity)
  );

  return {
    success: true,
    status: "ANALYZED",

    tickActivityProfile: {
      poc,
      valueArea,
      highActivityNodes: nodes.highActivityNodes,
      lowActivityNodes: nodes.lowActivityNodes,
      marketLocation,
      latestClose,
      bins
    },

    methodology: {
      source: "Biquote tickVolume",
      dataType: "Tick activity",
      genuineTradedVolume: false,
      allocation:
        "Proportional candle OHLC range allocation",
      profileBins: PROFILE_BINS,
      valueAreaPercentage: VALUE_AREA_PERCENT,
      highActivityFactor: HVN_FACTOR,
      lowActivityFactor: LVN_FACTOR,
      unfinishedCandlesExcluded: true
    },

    statistics: {
      completedCandlesAnalyzed: candles.length,
      totalTickActivity,
      averageTickActivity,
      maximumTickActivity,
      minimumTickActivity,
      profileBins: bins.length,
      genuineTradedVolumeUsed: false,
      tickVolumeUsed: true
    }
  };
}

module.exports = {
  analyzeTickActivityProfile
};
