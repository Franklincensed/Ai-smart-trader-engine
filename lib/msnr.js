const SWING_STRENGTH = 2;
const ATR_PERIOD = 14;
const LEVEL_TOLERANCE_FACTOR = 0.15;
const MIN_LEVEL_TOUCHES = 2;

function isValidCandle(candle) {
  if (!candle || typeof candle !== "object" || Array.isArray(candle)) {
    return false;
  }

  const fields = ["open", "high", "low", "close"];
  const values = {};

  for (const field of fields) {
    const raw = candle[field];

    if (
      (typeof raw !== "number" && typeof raw !== "string") ||
      (typeof raw === "string" && raw.trim() === "")
    ) {
      return false;
    }

    values[field] = Number(raw);

    if (!Number.isFinite(values[field])) {
      return false;
    }
  }

  return (
    values.high >= values.low &&
    values.high >= values.open &&
    values.high >= values.close &&
    values.low <= values.open &&
    values.low <= values.close
  );
}

function calculateATR(candles) {
  const ranges = [];

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previous = candles[i - 1];

    ranges.push(
      Math.max(
        Number(current.high) - Number(current.low),
        Math.abs(
          Number(current.high) - Number(previous.close)
        ),
        Math.abs(
          Number(current.low) - Number(previous.close)
        )
      )
    );
  }

  const recent = ranges.slice(-ATR_PERIOD);

  if (!recent.length) return 0;

  return recent.reduce((a, b) => a + b, 0) /
    recent.length;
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
        index: i
      });
    }

    if (isSwingLow) {
      lows.push({
        price: low,
        index: i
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
    let group = groups.find(item => {
      const average = item.total / item.points.length;

      return Math.abs(point.price - average) <= tolerance;
    });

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
      ...group.points.map(p => p.index)
    ),
    lastIndex: Math.max(
      ...group.points.map(p => p.index)
    )
  }));
}

// Count separate visits to a price zone.
// Consecutive candles inside the same zone count as one visit.
function evaluateLevel(level, candles, tolerance) {
  let touches = 0;
  let rejections = 0;
  let lastTouchIndex = -1;

  const rejectionDistance = tolerance * 0.25;

  // A swing at lastIndex is only confirmed after SWING_STRENGTH
  // candles to its right. Begin counting retests on the following candle;
  // the confirmation candles themselves cannot strengthen the new level.
  const firstEligibleTouchIndex = Math.min(
    candles.length,
    level.lastIndex + SWING_STRENGTH + 1
  );

  // Preserve zone state across the confirmation boundary. A visit that
  // began before confirmation is not a fresh post-confirmation retest.
  const previousCandle =
    firstEligibleTouchIndex > 0
      ? candles[firstEligibleTouchIndex - 1]
      : null;

  let insideZone = false;

  if (previousCandle) {
    const previousPrice = level.type === "SUPPORT"
      ? Number(previousCandle.low)
      : Number(previousCandle.high);

    insideZone = level.type === "SUPPORT"
      ? previousPrice <= level.price + tolerance &&
        previousPrice >= level.price - tolerance
      : previousPrice >= level.price - tolerance &&
        previousPrice <= level.price + tolerance;
  }

  for (let i = firstEligibleTouchIndex; i < candles.length; i++) {
    const candle = candles[i];

    const high = Number(candle.high);
    const low = Number(candle.low);
    const close = Number(candle.close);

    let inZone = false;
    let rejected = false;

    if (level.type === "SUPPORT") {
      inZone =
        low <= level.price + tolerance &&
        low >= level.price - tolerance;

      rejected =
        close > level.price + rejectionDistance;
    }

    if (level.type === "RESISTANCE") {
      inZone =
        high >= level.price - tolerance &&
        high <= level.price + tolerance;

      rejected =
        close < level.price - rejectionDistance;
    }

    if (inZone && !insideZone) {
      touches++;
      lastTouchIndex = i;

      if (rejected) {
        rejections++;
      }
    }

    insideZone = inZone;
  }

  const rejectionRate =
    touches > 0 ? rejections / touches : 0;

  const recencyCandles =
    lastTouchIndex >= 0
      ? candles.length - 1 - lastTouchIndex
      : candles.length;

  const recencyScore = Math.max(
    0,
    15 * (1 - recencyCandles / candles.length)
  );

  const touchScore = Math.min(touches, 5) * 10;

  const swingScore = Math.min(
    level.swingCount,
    3
  ) * 10;

  const rejectionScore = rejectionRate * 25;

  const strengthScore = Math.min(
    100,
    Math.round(
      touchScore +
      swingScore +
      rejectionScore +
      recencyScore
    )
  );

  let strength = "WEAK";

  if (
    touches >= 4 &&
    rejections >= 3 &&
    strengthScore >= 75
  ) {
    strength = "STRONG";
  } else if (
    touches >= 3 &&
    strengthScore >= 45
  ) {
    strength = "MODERATE";
  }

  return {
    ...level,
    touches,
    rejections,
    rejectionRate: Number(
      rejectionRate.toFixed(2)
    ),
    lastTouchIndex,
    recencyCandles,
    strengthScore,
    strength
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
  analyzeMSNR,
  evaluateLevel
};
