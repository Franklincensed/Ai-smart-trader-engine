const SWING_STRENGTH = 2;

function validateCandles(candles) {
  if (!Array.isArray(candles) || candles.length < 12) return false;

  for (let i = 0; i < candles.length; i++) {
    const candle = candles[i];
    if (candle === null || typeof candle !== "object" || Array.isArray(candle)) return false;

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

function findSwingHighs(candles) {
  const swings = [];
  for (let i = SWING_STRENGTH; i < candles.length - SWING_STRENGTH; i++) {
    const currentHigh = candles[i].high;
    let confirmed = true;
    for (let j = 1; j <= SWING_STRENGTH; j++) {
      if (currentHigh <= candles[i - j].high || currentHigh <= candles[i + j].high) {
        confirmed = false;
        break;
      }
    }
    if (confirmed) swings.push({ index: i, price: currentHigh, datetime: candles[i].datetime || null });
  }
  return swings;
}

function findSwingLows(candles) {
  const swings = [];
  for (let i = SWING_STRENGTH; i < candles.length - SWING_STRENGTH; i++) {
    const currentLow = candles[i].low;
    let confirmed = true;
    for (let j = 1; j <= SWING_STRENGTH; j++) {
      if (currentLow >= candles[i - j].low || currentLow >= candles[i + j].low) {
        confirmed = false;
        break;
      }
    }
    if (confirmed) swings.push({ index: i, price: currentLow, datetime: candles[i].datetime || null });
  }
  return swings;
}

function hasPriorBullishBreak(candles, swing) {
  for (let i = swing.index + 1; i < candles.length - 1; i++) {
    if (candles[i - 1].close <= swing.price && candles[i].close > swing.price) return true;
  }
  return false;
}

function hasPriorBearishBreak(candles, swing) {
  for (let i = swing.index + 1; i < candles.length - 1; i++) {
    if (candles[i - 1].close >= swing.price && candles[i].close < swing.price) return true;
  }
  return false;
}

function findLatestPriorStructureBreak(candles, swingHighs, swingLows) {
  let latestBreak = null;

  for (let i = 1; i < candles.length - 1; i++) {
    for (const swing of swingHighs) {
      if (
        swing.index < i &&
        candles[i - 1].close <= swing.price &&
        candles[i].close > swing.price
      ) latestBreak = { direction: "BULLISH", index: i, level: swing.price };
    }

    for (const swing of swingLows) {
      if (
        swing.index < i &&
        candles[i - 1].close >= swing.price &&
        candles[i].close < swing.price
      ) latestBreak = { direction: "BEARISH", index: i, level: swing.price };
    }
  }

  if (!latestBreak) return null;

  const oppositeSwings = latestBreak.direction === "BULLISH" ? swingLows : swingHighs;

  // A protected swing must have completed both right-side confirmation candles
  // strictly before the historical break candle. Otherwise this uses future information.
  const protectedSwing = oppositeSwings
    .filter(swing => swing.index + SWING_STRENGTH < latestBreak.index)
    .slice(-1)[0];

  if (!protectedSwing) return null;

  return {
    direction: latestBreak.direction,
    breakIndex: latestBreak.index,
    breakLevel: latestBreak.level,
    protectedLevel: protectedSwing.price,
    protectedSwingIndex: protectedSwing.index
  };
}


function calculatePreBreakATR(candles, breakIndex) {
  const start = Math.max(1, breakIndex - 14);
  let atr = 0;
  let count = 0;

  for (let i = start; i < breakIndex; i++) {
    const candle = candles[i];
    const previousClose = candles[i - 1].close;
    const trueRange = Math.max(
      candle.high - candle.low,
      Math.abs(candle.high - previousClose),
      Math.abs(candle.low - previousClose)
    );

    if (!Number.isFinite(trueRange) || trueRange < 0) return null;
    count++;
    atr += (trueRange - atr) / count;
  }

  return count > 0 && Number.isFinite(atr) && atr > 0 ? atr : null;
}

function measureDisplacement(candles, direction, brokenLevel) {
  const breakIndex = candles.length - 1;
  const candle = candles[breakIndex];
  const atr = calculatePreBreakATR(candles, breakIndex);
  const candleRange = candle.high - candle.low;
  const closeLocation = candleRange > 0
    ? (candle.close - candle.low) / candleRange
    : 0.5;

  if (atr === null) {
    return {
      status: "UNAVAILABLE",
      direction,
      strength: "UNAVAILABLE",
      referenceATR: null,
      bodySizeATR: null,
      breakDistanceATR: null,
      closeLocation
    };
  }

  const bodySizeATR = Math.abs(candle.close - candle.open) / atr;
  const breakDistanceATR = Math.abs(candle.close - brokenLevel) / atr;
  const directionallyAligned = direction === "BULLISH"
    ? candle.close > candle.open
    : candle.close < candle.open;
  const closeIsStrong = direction === "BULLISH"
    ? closeLocation >= 0.75
    : closeLocation <= 0.25;
  const closeIsModerate = direction === "BULLISH"
    ? closeLocation >= 0.60
    : closeLocation <= 0.40;

  let strength = "WEAK";
  if (
    directionallyAligned &&
    bodySizeATR >= 1 &&
    breakDistanceATR >= 0.10 &&
    closeIsStrong
  ) {
    strength = "STRONG";
  } else if (
    directionallyAligned &&
    bodySizeATR >= 0.50 &&
    breakDistanceATR >= 0.05 &&
    closeIsModerate
  ) {
    strength = "MODERATE";
  }

  return {
    status: "MEASURED",
    direction,
    strength,
    referenceATR: atr,
    bodySizeATR,
    breakDistanceATR,
    closeLocation
  };
}

function analyzeMarketStructure(candles) {
  if (!validateCandles(candles)) {
    return { success: false, status: "INSUFFICIENT_DATA", error: "At least 12 valid completed candles are required" };
  }

  const swingHighs = findSwingHighs(candles);
  const swingLows = findSwingLows(candles);

  if (swingHighs.length < 2 || swingLows.length < 2) {
    return {
      success: false,
      status: "INSUFFICIENT_SWINGS",
      error: "Not enough confirmed swing points",
      swingHighsFound: swingHighs.length,
      swingLowsFound: swingLows.length
    };
  }

  const previousHigh = swingHighs[swingHighs.length - 2];
  const latestHigh = swingHighs[swingHighs.length - 1];
  const previousLow = swingLows[swingLows.length - 2];
  const latestLow = swingLows[swingLows.length - 1];

  const higherHigh = latestHigh.price > previousHigh.price;
  const lowerHigh = latestHigh.price < previousHigh.price;
  const higherLow = latestLow.price > previousLow.price;
  const lowerLow = latestLow.price < previousLow.price;

  let trend = "RANGING";
  if (higherHigh && higherLow) trend = "BULLISH";
  else if (lowerHigh && lowerLow) trend = "BEARISH";

  const previousCandle = candles[candles.length - 2];
  const latestCandle = candles[candles.length - 1];

  const priorStructureBreak = findLatestPriorStructureBreak(candles, swingHighs, swingLows);
  const bullishProtectedHigh = priorStructureBreak?.direction === "BEARISH" ? priorStructureBreak.protectedLevel : null;
  const bearishProtectedLow = priorStructureBreak?.direction === "BULLISH" ? priorStructureBreak.protectedLevel : null;

  const bullishBreakLevel = bullishProtectedHigh ?? latestHigh.price;
  const bearishBreakLevel = bearishProtectedLow ?? latestLow.price;

  const bullishBreak =
    previousCandle.close <= bullishBreakLevel &&
    latestCandle.close > bullishBreakLevel &&
    (bullishProtectedHigh !== null || !hasPriorBullishBreak(candles, latestHigh));

  const bearishBreak =
    previousCandle.close >= bearishBreakLevel &&
    latestCandle.close < bearishBreakLevel &&
    (bearishProtectedLow !== null || !hasPriorBearishBreak(candles, latestLow));

  let structureEvent = "NONE";
  let brokenLevel = null;

  if (bullishBreak) {
    structureEvent = trend === "BEARISH" ? "BULLISH_CHOCH" : trend === "BULLISH" ? "BULLISH_BOS" : "BULLISH_BREAK";
    brokenLevel = bullishBreakLevel;
  } else if (bearishBreak) {
    structureEvent = trend === "BULLISH" ? "BEARISH_CHOCH" : trend === "BEARISH" ? "BEARISH_BOS" : "BEARISH_BREAK";
    brokenLevel = bearishBreakLevel;
  }

  const displacement = structureEvent === "NONE"
    ? {
        status: "NOT_APPLICABLE",
        direction: null,
        strength: null,
        referenceATR: null,
        bodySizeATR: null,
        breakDistanceATR: null,
        closeLocation: null
      }
    : measureDisplacement(
        candles,
        structureEvent.startsWith("BULLISH") ? "BULLISH" : "BEARISH",
        brokenLevel
      );

  return {
    success: true,
    status: "ANALYZED",
    marketStructure: {
      trend,
      structureEvent,
      brokenLevel,
      displacement,
      swingPoints: {
        previousHigh: previousHigh.price,
        latestHigh: latestHigh.price,
        previousLow: previousLow.price,
        latestLow: latestLow.price
      },
      patterns: { higherHigh, higherLow, lowerHigh, lowerLow },
      previousCompletedClose: previousCandle.close,
      latestCompletedClose: latestCandle.close,
      lastConfirmedSwingHigh: latestHigh,
      lastConfirmedSwingLow: latestLow
    },
    statistics: {
      candlesAnalyzed: candles.length,
      swingHighsFound: swingHighs.length,
      swingLowsFound: swingLows.length
    }
  };
}

module.exports = { analyzeMarketStructure };
