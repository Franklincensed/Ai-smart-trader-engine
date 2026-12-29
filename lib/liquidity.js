const SWING_STRENGTH = 2;
const MIN_CANDLES = 15;
const ATR_PERIOD = 14;
const EQUAL_LEVEL_ATR_FACTOR = 0.10;

function validateCandles(candles) {
  try {
    if (!Array.isArray(candles) || candles.length < MIN_CANDLES) {
      return false;
    }

    for (let i = 0; i < candles.length; i++) {
      if (!(i in candles)) return false;

      const candle = candles[i];
      if (
        candle === null ||
        typeof candle !== "object" ||
        Array.isArray(candle)
      ) {
        return false;
      }

      const open = candle.open;
      const high = candle.high;
      const low = candle.low;
      const close = candle.close;
      const values = [open, high, low, close];

      if (
        !values.every(Number.isFinite) ||
        !values.every(value => value > 0) ||
        high < low ||
        high < open ||
        high < close ||
        low > open ||
        low > close
      ) {
        return false;
      }
    }
  } catch {
    // Malformed accessor-backed candle data must fail validation safely.
    return false;
  }

  return true;
}

function calculateATR(candles) {
  const ranges = [];

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previous = candles[i - 1];

    const trueRange = Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close)
    );

    ranges.push(trueRange);
  }

  const recentRanges = ranges.slice(-ATR_PERIOD);

  if (recentRanges.length === 0) {
    return null;
  }

  // Maintain the running mean instead of summing all ranges first.
  // The sum can overflow even when the mathematically correct ATR is finite.
  let mean = 0;
  for (let i = 0; i < recentRanges.length; i++) {
    mean += (recentRanges[i] - mean) / (i + 1);
  }

  return mean;
}

function findSwingHighs(candles) {
  const swings = [];

  for (
    let i = SWING_STRENGTH;
    i < candles.length - SWING_STRENGTH;
    i++
  ) {
    let confirmed = true;

    for (let j = 1; j <= SWING_STRENGTH; j++) {
      if (
        candles[i].high <= candles[i - j].high ||
        candles[i].high <= candles[i + j].high
      ) {
        confirmed = false;
        break;
      }
    }

    if (confirmed) {
      swings.push({
        index: i,
        price: candles[i].high
      });
    }
  }

  return swings;
}

function findSwingLows(candles) {
  const swings = [];

  for (
    let i = SWING_STRENGTH;
    i < candles.length - SWING_STRENGTH;
    i++
  ) {
    let confirmed = true;

    for (let j = 1; j <= SWING_STRENGTH; j++) {
      if (
        candles[i].low >= candles[i - j].low ||
        candles[i].low >= candles[i + j].low
      ) {
        confirmed = false;
        break;
      }
    }

    if (confirmed) {
      swings.push({
        index: i,
        price: candles[i].low
      });
    }
  }

  return swings;
}

function findEqualLevels(swings, tolerance) {
  const groups = [];

  for (const swing of swings) {
    let matchedGroup = groups.find(group =>
      Math.abs(group.price - swing.price) <= tolerance
    );

    if (!matchedGroup) {
      groups.push({
        price: swing.price,
        points: [swing]
      });
    } else {
      matchedGroup.points.push(swing);

      // Update the arithmetic mean incrementally to avoid overflowing
      // when individually finite, very large prices are added together.
      matchedGroup.price +=
        (swing.price - matchedGroup.price) /
        matchedGroup.points.length;
    }
  }

  return groups
    .filter(group => group.points.length >= 2)
    .map(group => ({
      price: group.price,
      touches: group.points.length,
      firstIndex: group.points[0].index,
      lastIndex: group.points[group.points.length - 1].index,
      memberIndices: group.points.map(point => point.index)
    }));
}

function detectSweeps(
  candles,
  levels,
  tolerance,
  equalPoolMemberIndices = { buySide: new Set(), sellSide: new Set() }
) {
  const latest = candles[candles.length - 1];
  const previous = candles[candles.length - 2];

  const sweeps = [];

  for (const level of levels) {
    // Suppress only the actual swing members of an equal-liquidity pool.
    // Price proximity alone can incorrectly hide an independent swing level
    // that was never grouped with that pool.
    const belongsToEqualPool =
      (level.type === "BSL" &&
        equalPoolMemberIndices.buySide.has(level.index)) ||
      (level.type === "SSL" &&
        equalPoolMemberIndices.sellSide.has(level.index));

    if (belongsToEqualPool) continue;

    // A level is consumed once a later completed candle wicks beyond it
    // by more than the ATR-based tolerance, even if it later closes back.
    // Do not report a subsequent move as a fresh sweep of that same level.
    const levelStartIndex = Number.isInteger(level.index) ? level.index + 1 : 0;
    const wasPreviouslyConsumed = candles
      .slice(levelStartIndex, -1)
      .some(candle =>
        (level.type === "BSL" || level.type === "EQUAL_HIGHS_BSL")
          ? candle.high > level.price + tolerance
          : candle.low < level.price - tolerance
      );

    if (wasPreviouslyConsumed) continue;

    // Buy-side liquidity sweep:
    // Price moves above a previous high,
    // then closes back below that level.

    if (
      previous.close <= level.price &&
      latest.high > level.price + tolerance &&
      latest.close < level.price
    ) {
      sweeps.push({
        type: "BEARISH_BSL_SWEEP",
        liquidityLevel: level.price,
        sweepHigh: latest.high,
        close: latest.close,
        confirmedByClose: true
      });
    }

    // Sell-side liquidity sweep:
    // Price moves below a previous low,
    // then closes back above that level.

    if (
      previous.close >= level.price &&
      latest.low < level.price - tolerance &&
      latest.close > level.price
    ) {
      sweeps.push({
        type: "BULLISH_SSL_SWEEP",
        liquidityLevel: level.price,
        sweepLow: latest.low,
        close: latest.close,
        confirmedByClose: true
      });
    }
  }

  return sweeps;
}

function analyzeLiquidity(candles) {
  if (!validateCandles(candles)) {
    return {
      success: false,
      status: "INSUFFICIENT_DATA",
      error: "At least 15 valid completed candles are required"
    };
  }

  const atr = calculateATR(candles);

  if (!Number.isFinite(atr) || atr <= 0) {
    return {
      success: false,
      status: "INVALID_ATR",
      error: "Unable to calculate market volatility"
    };
  }

  const tolerance = atr * EQUAL_LEVEL_ATR_FACTOR;

  const swingHighs = findSwingHighs(candles);
  const swingLows = findSwingLows(candles);

  const equalHighGroups = findEqualLevels(
    swingHighs,
    tolerance
  );

  const equalLowGroups = findEqualLevels(
    swingLows,
    tolerance
  );

  // Keep member indices internal so the public pool shape remains stable.
  const equalHighs = equalHighGroups.map(({ memberIndices, ...pool }) => pool);
  const equalLows = equalLowGroups.map(({ memberIndices, ...pool }) => pool);

  const equalPoolMemberIndices = {
    buySide: new Set(equalHighGroups.flatMap(pool => pool.memberIndices)),
    sellSide: new Set(equalLowGroups.flatMap(pool => pool.memberIndices))
  };

  const buySideLevels = [
    ...swingHighs.map(swing => ({
      type: "BSL",
      price: swing.price,
      index: swing.index
    })),
    ...equalHighs.map(level => ({
      type: "EQUAL_HIGHS_BSL",
      price: level.price,
      touches: level.touches,
      index: level.lastIndex
    }))
  ];

  const sellSideLevels = [
    ...swingLows.map(swing => ({
      type: "SSL",
      price: swing.price,
      index: swing.index
    })),
    ...equalLows.map(level => ({
      type: "EQUAL_LOWS_SSL",
      price: level.price,
      touches: level.touches,
      index: level.lastIndex
    }))
  ];

  const allLevels = [
    ...buySideLevels,
    ...sellSideLevels
  ];

  const sweeps = detectSweeps(
    candles,
    allLevels,
    tolerance,
    equalPoolMemberIndices
  );

  return {
    success: true,
    status: "ANALYZED",

    liquidity: {
      buySideLiquidity: buySideLevels,
      sellSideLiquidity: sellSideLevels,

      equalHighs,
      equalLows,

      sweeps,

      latestCompletedCandle: {
        high: candles[candles.length - 1].high,
        low: candles[candles.length - 1].low,
        close: candles[candles.length - 1].close
      }
    },

    statistics: {
      candlesAnalyzed: candles.length,
      swingHighsFound: swingHighs.length,
      swingLowsFound: swingLows.length,
      equalHighPools: equalHighs.length,
      equalLowPools: equalLows.length,
      sweepsDetected: sweeps.length,
      atr,
      equalLevelTolerance: tolerance
    }
  };
}

module.exports = {
  analyzeLiquidity
};
