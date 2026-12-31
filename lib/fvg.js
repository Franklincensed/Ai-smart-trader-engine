const MIN_CANDLES = 5;
const MIN_GAP_ATR_FACTOR = 0.05;
const ATR_PERIOD = 14;
const MIN_DISPLACEMENT_ATR_FACTOR = 0.5;
const MIN_BODY_TO_RANGE_RATIO = 0.5;

function validateCandles(candles) {
  if (!Array.isArray(candles) || candles.length < MIN_CANDLES) {
    return false;
  }

  return candles.every(candle => {
    if (
      candle === null ||
      typeof candle !== "object" ||
      Array.isArray(candle)
    ) {
      return false;
    }

    const values = [
      candle.open,
      candle.high,
      candle.low,
      candle.close
    ];

    return (
      values.every(value => typeof value === "number" && Number.isFinite(value)) &&
      values.every(value => value > 0) &&
      candle.high >= candle.low &&
      candle.high >= candle.open &&
      candle.high >= candle.close &&
      candle.low <= candle.open &&
      candle.low <= candle.close
    );
  });
}

function calculateATR(candles, endIndex = candles.length - 1) {
  const firstRangeIndex = Math.max(1, endIndex - ATR_PERIOD + 1);
  let total = 0;
  let count = 0;

  for (let i = firstRangeIndex; i <= endIndex; i++) {
    const current = candles[i];
    const previous = candles[i - 1];

    const trueRange = Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close)
    );

    total += trueRange;
    count++;
  }

  if (count === 0) {
    return null;
  }

  return total / count;
}

function assessDisplacement(middle, direction, atrAtFormation) {
  const bodySize = Math.abs(middle.close - middle.open);
  const candleRange = middle.high - middle.low;
  const bodyToRangeRatio = candleRange > 0 ? bodySize / candleRange : 0;
  const displacementAtr = bodySize / atrAtFormation;
  const directionAligned = direction === "BULLISH"
    ? middle.close > middle.open
    : middle.close < middle.open;

  return {
    qualifies: directionAligned &&
      bodyToRangeRatio >= MIN_BODY_TO_RANGE_RATIO &&
      displacementAtr >= MIN_DISPLACEMENT_ATR_FACTOR,
    bodySize,
    candleRange,
    bodyToRangeRatio,
    displacementAtr,
    directionAligned
  };
}

function detectFVGs(candles) {
  const gaps = [];

  for (let i = 2; i < candles.length; i++) {
    const first = candles[i - 2];
    const middle = candles[i - 1];
    const third = candles[i];

    // The ATR window ends at the third candle: later candles cannot
    // influence the volatility threshold used to qualify this FVG.
    const atrAtFormation = calculateATR(candles, i);
    const minimumGapAtFormation = atrAtFormation * MIN_GAP_ATR_FACTOR;

    const bullishGap = third.low - first.high;
    const bullishDisplacement = assessDisplacement(middle, "BULLISH", atrAtFormation);

    if (bullishGap >= minimumGapAtFormation && bullishDisplacement.qualifies) {
      gaps.push({
        type: "BULLISH_FVG",
        direction: "BULLISH",
        top: third.low,
        bottom: first.high,
        midpoint: (third.low + first.high) / 2,
        gapSize: bullishGap,
        atrAtFormation,
        minimumGapAtFormation,
        displacement: bullishDisplacement,
        formedAtIndex: i,
        formedAt: third.datetime || null,
        impulseCandle: {
          open: middle.open,
          high: middle.high,
          low: middle.low,
          close: middle.close
        }
      });
    }

    const bearishGap = first.low - third.high;
    const bearishDisplacement = assessDisplacement(middle, "BEARISH", atrAtFormation);

    if (bearishGap >= minimumGapAtFormation && bearishDisplacement.qualifies) {
      gaps.push({
        type: "BEARISH_FVG",
        direction: "BEARISH",
        top: first.low,
        bottom: third.high,
        midpoint: (first.low + third.high) / 2,
        gapSize: bearishGap,
        atrAtFormation,
        minimumGapAtFormation,
        displacement: bearishDisplacement,
        formedAtIndex: i,
        formedAt: third.datetime || null,
        impulseCandle: {
          open: middle.open,
          high: middle.high,
          low: middle.low,
          close: middle.close
        }
      });
    }
  }

  return gaps;
}

function classifyFVG(gap, candles) {
  let firstTouchIndex = null;
  let partialFillIndex = null;
  let midpointReachedIndex = null;
  let fullFillIndex = null;

  for (let i = gap.formedAtIndex + 1; i < candles.length; i++) {
    const candle = candles[i];
    const reachedTop = gap.direction === "BULLISH"
      ? candle.low <= gap.top
      : candle.high >= gap.bottom;
    const enteredZone = gap.direction === "BULLISH"
      ? candle.low < gap.top
      : candle.high > gap.bottom;
    const reachedMidpoint = gap.direction === "BULLISH"
      ? candle.low <= gap.midpoint
      : candle.high >= gap.midpoint;
    const filledZone = gap.direction === "BULLISH"
      ? candle.low <= gap.bottom
      : candle.high >= gap.top;

    if (reachedTop && firstTouchIndex === null) firstTouchIndex = i;
    if (enteredZone && partialFillIndex === null) partialFillIndex = i;
    if (reachedMidpoint && midpointReachedIndex === null) midpointReachedIndex = i;
    if (filledZone && fullFillIndex === null) fullFillIndex = i;
  }

  let status = "UNFILLED";
  if (fullFillIndex !== null) status = "FULLY_FILLED";
  else if (midpointReachedIndex !== null) status = "MIDPOINT_REACHED";
  else if (partialFillIndex !== null) status = "PARTIALLY_FILLED";
  else if (firstTouchIndex !== null) status = "TOUCHED";

  return {
    ...gap,
    status,
    touched: firstTouchIndex !== null,
    midpointReached: midpointReachedIndex !== null,
    fullyFilled: fullFillIndex !== null,
    firstTouchIndex,
    partialFillIndex,
    midpointReachedIndex,
    fullFillIndex
  };
}

function analyzeFVG(candles) {
  if (!validateCandles(candles)) {
    return {
      success: false,
      status: "INSUFFICIENT_DATA",
      error: "At least 5 valid completed candles are required"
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

  const minimumGap = atr * MIN_GAP_ATR_FACTOR;

  const detected = detectFVGs(candles);

  const classified = detected.map(gap =>
    classifyFVG(gap, candles)
  );

  const unfilled = classified.filter(
    gap => gap.status === "UNFILLED" || gap.status === "TOUCHED"
  );

  const partiallyFilled = classified.filter(
    gap =>
      gap.status === "PARTIALLY_FILLED" ||
      gap.status === "MIDPOINT_REACHED"
  );

  const fullyFilled = classified.filter(
    gap => gap.status === "FULLY_FILLED"
  );

  return {
    success: true,
    status: "ANALYZED",

    fairValueGaps: {
      all: classified,
      unfilled,
      partiallyFilled,
      fullyFilled
    },

    statistics: {
      candlesAnalyzed: candles.length,
      totalFVGs: classified.length,
      bullishFVGs: classified.filter(
        gap => gap.direction === "BULLISH"
      ).length,
      bearishFVGs: classified.filter(
        gap => gap.direction === "BEARISH"
      ).length,
      unfilledFVGs: unfilled.length,
      partiallyFilledFVGs: partiallyFilled.length,
      fullyFilledFVGs: fullyFilled.length,
      atr,
      minimumGap
    }
  };
}

module.exports = {
  analyzeFVG
};
