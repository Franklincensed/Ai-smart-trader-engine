const SWING_STRENGTH = 2;
const MIN_CANDLES = 15;
const ATR_PERIOD = 14;
const EQUAL_LEVEL_ATR_FACTOR = 0.10;

function snapshotCandles(candles) {
  try {
    if (!Array.isArray(candles) || candles.length < MIN_CANDLES) {
      return null;
    }

    const snapshots = [];

    for (let i = 0; i < candles.length; i++) {
      if (!(i in candles)) return null;

      const candle = candles[i];
      if (
        candle === null ||
        typeof candle !== "object" ||
        Array.isArray(candle)
      ) {
        return null;
      }

      // Read each required field exactly once. All later calculations use
      // this validated snapshot, not potentially changing input accessors.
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
        return null;
      }

      snapshots.push({ open, high, low, close });
    }

    return snapshots;
  } catch {
    // Malformed accessor-backed candle data must fail validation safely.
    return null;
  }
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

function calculateATRSeries(candles) {
  const atrSeries = new Array(candles.length).fill(null);

  for (let endIndex = 1; endIndex < candles.length; endIndex++) {
    const firstRangeIndex = Math.max(1, endIndex - ATR_PERIOD + 1);
    let mean = 0;
    let count = 0;

    for (let i = firstRangeIndex; i <= endIndex; i++) {
      const current = candles[i];
      const previous = candles[i - 1];
      const trueRange = Math.max(
        current.high - current.low,
        Math.abs(current.high - previous.close),
        Math.abs(current.low - previous.close)
      );

      count++;
      mean += (trueRange - mean) / count;
    }

    atrSeries[endIndex] = mean;
  }

  return atrSeries;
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
    let matchedGroup = groups.find(group => {
      const nextMinimum = Math.min(group.minimumPrice, swing.price);
      const nextMaximum = Math.max(group.maximumPrice, swing.price);
      const maximumPoolWidth = tolerance * 2;

      // Continue matching against the updated average, but prevent gradual
      // drift from combining touches whose total price span is wider than
      // the full band represented by the ATR tolerance on either side.
      return (
        Math.abs(group.price - swing.price) <= tolerance &&
        nextMaximum - nextMinimum <= maximumPoolWidth
      );
    });

    if (!matchedGroup) {
      groups.push({
        price: swing.price,
        minimumPrice: swing.price,
        maximumPrice: swing.price,
        points: [swing]
      });
    } else {
      matchedGroup.points.push(swing);
      matchedGroup.minimumPrice = Math.min(
        matchedGroup.minimumPrice,
        swing.price
      );
      matchedGroup.maximumPrice = Math.max(
        matchedGroup.maximumPrice,
        swing.price
      );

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
  equalPoolMemberIndices = { buySide: new Set(), sellSide: new Set() },
  atrSeries = []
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
    const isBuySide =
      level.type === "BSL" || level.type === "EQUAL_HIGHS_BSL";
    let wasPreviouslyConsumed = false;

    // Evaluate each completed historical candle with the ATR that was
    // available when that candle formed, not today's volatility.
    for (let i = Math.max(1, levelStartIndex); i < candles.length - 1; i++) {
      // Use volatility known before this candle opened. Including the
      // candle's own extreme would let a large wick inflate its threshold
      // and partially hide the very liquidity consumption being measured.
      const historicalATR = atrSeries[i - 1] ?? atrSeries[i];
      if (!Number.isFinite(historicalATR) || historicalATR <= 0) continue;

      const historicalTolerance = historicalATR * EQUAL_LEVEL_ATR_FACTOR;
      const candle = candles[i];
      const consumed = isBuySide
        ? candle.high > level.price + historicalTolerance
        : candle.low < level.price - historicalTolerance;

      if (consumed) {
        wasPreviouslyConsumed = true;
        break;
      }
    }

    if (wasPreviouslyConsumed) continue;

    // Buy-side liquidity sweep:
    // Price moves above a previous high,
    // then closes back below that level.

    if (
      (level.type === "BSL" || level.type === "EQUAL_HIGHS_BSL") &&
      previous.close <= level.price &&
      latest.high > level.price + tolerance &&
      latest.close < level.price
    ) {
      const candleRange = latest.high - latest.low;
      const closeLocation = candleRange > 0
        ? (latest.close - latest.low) / candleRange
        : 0.5;
      const reclaimDistance = level.price - latest.close;
      const reclaimDistanceATR = reclaimDistance / (tolerance / EQUAL_LEVEL_ATR_FACTOR);
      const rejectionStrength =
        closeLocation <= 0.25 && reclaimDistanceATR >= 0.10
          ? "STRONG"
          : closeLocation <= 0.50 && reclaimDistanceATR >= 0.05
            ? "MODERATE"
            : "WEAK";

      sweeps.push({
        type: "BEARISH_BSL_SWEEP",
        liquidityLevel: level.price,
        sweepHigh: latest.high,
        close: latest.close,
        confirmedByClose: true,
        rejectionStrength,
        reclaimDistance,
        reclaimDistanceATR,
        closeLocation,
        bodySizeATR: Math.abs(latest.close - latest.open) /
          (tolerance / EQUAL_LEVEL_ATR_FACTOR)
      });
    }

    // Sell-side liquidity sweep:
    // Price moves below a previous low,
    // then closes back above that level.

    if (
      (level.type === "SSL" || level.type === "EQUAL_LOWS_SSL") &&
      previous.close >= level.price &&
      latest.low < level.price - tolerance &&
      latest.close > level.price
    ) {
      const candleRange = latest.high - latest.low;
      const closeLocation = candleRange > 0
        ? (latest.close - latest.low) / candleRange
        : 0.5;
      const reclaimDistance = latest.close - level.price;
      const reclaimDistanceATR = reclaimDistance / (tolerance / EQUAL_LEVEL_ATR_FACTOR);
      const rejectionStrength =
        closeLocation >= 0.75 && reclaimDistanceATR >= 0.10
          ? "STRONG"
          : closeLocation >= 0.50 && reclaimDistanceATR >= 0.05
            ? "MODERATE"
            : "WEAK";

      sweeps.push({
        type: "BULLISH_SSL_SWEEP",
        liquidityLevel: level.price,
        sweepLow: latest.low,
        close: latest.close,
        confirmedByClose: true,
        rejectionStrength,
        reclaimDistance,
        reclaimDistanceATR,
        closeLocation,
        bodySizeATR: Math.abs(latest.close - latest.open) /
          (tolerance / EQUAL_LEVEL_ATR_FACTOR)
      });
    }
  }

  return sweeps;
}

function analyzeLiquidity(candles) {
  const validatedCandles = snapshotCandles(candles);

  if (!validatedCandles) {
    return {
      success: false,
      status: "INSUFFICIENT_DATA",
      error: "At least 15 valid completed candles are required"
    };
  }

  const atr = calculateATR(validatedCandles);

  if (!Number.isFinite(atr) || atr <= 0) {
    return {
      success: false,
      status: "INVALID_ATR",
      error: "Unable to calculate market volatility"
    };
  }

  const tolerance = atr * EQUAL_LEVEL_ATR_FACTOR;
  const atrSeries = calculateATRSeries(validatedCandles);

  const swingHighs = findSwingHighs(validatedCandles);
  const swingLows = findSwingLows(validatedCandles);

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
    validatedCandles,
    allLevels,
    tolerance,
    equalPoolMemberIndices,
    atrSeries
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
        high: validatedCandles[validatedCandles.length - 1].high,
        low: validatedCandles[validatedCandles.length - 1].low,
        close: validatedCandles[validatedCandles.length - 1].close
      }
    },

    statistics: {
      candlesAnalyzed: validatedCandles.length,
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
