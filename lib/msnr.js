const SWING_STRENGTH = 2;
const ATR_PERIOD = 14;
const LEVEL_TOLERANCE_FACTOR = 0.15;
const MIN_LEVEL_TOUCHES = 2;

function isValidCandle(candle) {
  return (
    candle &&
    Number.isFinite(Number(candle.open)) &&
    Number.isFinite(Number(candle.high)) &&
    Number.isFinite(Number(candle.low)) &&
    Number.isFinite(Number(candle.close)) &&
    Number(candle.high) >= Number(candle.low)
  );
}

function calculateATR(candles) {
  const ranges = [];

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previous = candles[i - 1];

    const high = Number(current.high);
    const low = Number(current.low);
    const previousClose = Number(previous.close);

    const trueRange = Math.max(
      high - low,
      Math.abs(high - previousClose),
      Math.abs(low - previousClose)
    );

    ranges.push(trueRange);
  }

  const recentRanges = ranges.slice(-ATR_PERIOD);

  if (recentRanges.length === 0) return 0;

  return recentRanges.reduce(
    (sum, value) => sum + value,
    0
  ) / recentRanges.length;
}

function findSwingPoints(candles) {
  const highs = [];
  const lows = [];

  for (
    let i = SWING_STRENGTH;
    i < candles.length - SWING_STRENGTH;
    i++
  ) {
    const high = Number(candles[i].high);
    const low = Number(candles[i].low);

    let isSwingHigh = true;
    let isSwingLow = true;

    for (let j = 1; j <= SWING_STRENGTH; j++) {
      if (
        high <= Number(candles[i - j].high) ||
        high <= Number(candles[i + j].high)
      ) {
        isSwingHigh = false;
      }

      if (
        low >= Number(candles[i - j].low) ||
        low >= Number(candles[i + j].low)
      ) {
        isSwingLow = false;
      }
    }

    if (isSwingHigh) {
      highs.push({
        price: high,
        index: i,
        datetime: candles[i].datetime || null
      });
    }

    if (isSwingLow) {
      lows.push({
        price: low,
        index: i,
        datetime: candles[i].datetime || null
      });
    }
  }

  return { highs, lows };
}

function buildLevels(points, type, tolerance) {
  const sorted = [...points].sort(
    (a, b) => a.price - b.price
  );

  const groups = [];

  for (const point of sorted) {
    let group = groups.find(
      item =>
        Math.abs(
          point.price - item.total / item.points.length
        ) <= tolerance
    );

    if (!group) {
      group = {
        points: [],
        total: 0
      };

      groups.push(group);
    }

    group.points.push(point);
    group.total += point.price;
  }

  return groups.map(group => ({
    type,
    price: group.total / group.points.length,
    swingCount: group.points.length,
    firstIndex: Math.min(
      ...group.points.map(point => point.index)
    ),
    lastIndex: Math.max(
      ...group.points.map(point => point.index)
    )
  }));
}

function evaluateLevel(level, candles, tolerance) {
  let touches = 0;
  let rejections = 0;

  for (const candle of candles) {
    const high = Number(candle.high);
    const low = Number(candle.low);
    const close = Number(candle.close);

    if (level.type === "SUPPORT") {
      if (
        Math.abs(low - level.price) <= tolerance &&
        close > level.price
      ) {
        touches++;

        if (close - low >= tolerance) {
          rejections++;
        }
      }
    }

    if (level.type === "RESISTANCE") {
      if (
        Math.abs(high - level.price) <= tolerance &&
        close < level.price
      ) {
        touches++;

        if (high - close >= tolerance) {
          rejections++;
        }
      }
    }
  }

  const rejectionRate =
    touches > 0 ? rejections / touches : 0;

  const recency =
    candles.length - 1 - level.lastIndex;

  const recencyScore = Math.max(
    0,
    1 - recency / candles.length
  );

  const score = Math.min(
    100,
    Math.round(
      touches * 15 +
      rejectionRate * 30 +
      recencyScore * 20 +
      level.swingCount * 10
    )
  );

  return {
    ...level,
    touches,
    rejections,
    rejectionRate: Number(
      rejectionRate.toFixed(2)
    ),
    recencyCandles: recency,
    strengthScore: score,
    strength:
      score >= 75
        ? "STRONG"
        : score >= 45
        ? "MODERATE"
        : "WEAK"
  };
}

function analyzeMSNR(candles) {
  if (
    !Array.isArray(candles) ||
    candles.length < 20 ||
    !candles.every(isValidCandle)
  ) {
    return {
      success: false,
      error: "At least 20 valid candles are required"
    };
  }

  const atr = calculateATR(candles);

  if (!Number.isFinite(atr) || atr <= 0) {
    return {
      success: false,
      error: "Unable to calculate reliable ATR"
    };
  }

  const tolerance =
    atr * LEVEL_TOLERANCE_FACTOR;

  const swingPoints = findSwingPoints(candles);

  const rawLevels = [
    ...buildLevels(
      swingPoints.lows,
      "SUPPORT",
      tolerance
    ),
    ...buildLevels(
      swingPoints.highs,
      "RESISTANCE",
      tolerance
    )
  ];

  const evaluatedLevels = rawLevels
    .map(level =>
      evaluateLevel(level, candles, tolerance)
    )
    .filter(
      level => level.touches >= MIN_LEVEL_TOUCHES
    );

  const latestPrice = Number(
    candles[candles.length - 1].close
  );

  const supports = evaluatedLevels
    .filter(
      level =>
        level.type === "SUPPORT" &&
        level.price < latestPrice
    )
    .sort((a, b) => b.price - a.price);

  const resistances = evaluatedLevels
    .filter(
      level =>
        level.type === "RESISTANCE" &&
        level.price > latestPrice
    )
    .sort((a, b) => a.price - b.price);

  return {
    success: true,
    status: "ANALYZED",

    msnr: {
      latestPrice,

      supportLevels: supports,
      resistanceLevels: resistances,

      nearestSupport: supports[0] || null,
      nearestResistance: resistances[0] || null,

      statistics: {
        candlesAnalyzed: candles.length,
        swingHighsFound: swingPoints.highs.length,
        swingLowsFound: swingPoints.lows.length,
        rawLevelsDetected: rawLevels.length,
        validLevels: evaluatedLevels.length,
        atr,
        levelTolerance: tolerance
      }
    }
  };
}

module.exports = {
  analyzeMSNR
};
