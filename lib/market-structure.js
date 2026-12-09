const SWING_STRENGTH = 2;

function validateCandles(candles) {
  if (!Array.isArray(candles) || candles.length < 12) {
    return false;
  }

  return candles.every(candle => {
    const values = [
      candle.open,
      candle.high,
      candle.low,
      candle.close
    ];

    return (
      values.every(Number.isFinite) &&
      values.every(value => value > 0) &&
      candle.high >= candle.low &&
      candle.high >= candle.open &&
      candle.high >= candle.close &&
      candle.low <= candle.open &&
      candle.low <= candle.close
    );
  });
}

function findSwingHighs(candles) {
  const swings = [];

  for (
    let i = SWING_STRENGTH;
    i < candles.length - SWING_STRENGTH;
    i++
  ) {
    const currentHigh = candles[i].high;

    let isSwingHigh = true;

    for (let j = 1; j <= SWING_STRENGTH; j++) {
      if (
        currentHigh <= candles[i - j].high ||
        currentHigh <= candles[i + j].high
      ) {
        isSwingHigh = false;
        break;
      }
    }

    if (isSwingHigh) {
      swings.push({
        index: i,
        price: currentHigh,
        datetime: candles[i].datetime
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
    const currentLow = candles[i].low;

    let isSwingLow = true;

    for (let j = 1; j <= SWING_STRENGTH; j++) {
      if (
        currentLow >= candles[i - j].low ||
        currentLow >= candles[i + j].low
      ) {
        isSwingLow = false;
        break;
      }
    }

    if (isSwingLow) {
      swings.push({
        index: i,
        price: currentLow,
        datetime: candles[i].datetime
      });
    }
  }

  return swings;
}

function analyzeMarketStructure(candles) {
  if (!validateCandles(candles)) {
    return {
      success: false,
      status: "INSUFFICIENT_DATA",
      error: "At least 12 valid completed candles are required"
    };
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

  if (higherHigh && higherLow) {
    trend = "BULLISH";
  } else if (lowerHigh && lowerLow) {
    trend = "BEARISH";
  }

  const latestCandle = candles[candles.length - 1];

  const lastSwingHigh = latestHigh;
  const lastSwingLow = latestLow;

  let structureEvent = "NONE";

  if (latestCandle.close > lastSwingHigh.price) {
    structureEvent = trend === "BEARISH"
      ? "BULLISH_CHOCH"
      : trend === "BULLISH"
        ? "BULLISH_BOS"
        : "BULLISH_BREAK";
  } else if (latestCandle.close < lastSwingLow.price) {
    structureEvent = trend === "BULLISH"
      ? "BEARISH_CHOCH"
      : trend === "BEARISH"
        ? "BEARISH_BOS"
        : "BEARISH_BREAK";
  }

  return {
    success: true,
    status: "ANALYZED",

    marketStructure: {
      trend,
      structureEvent,

      swingPoints: {
        previousHigh: previousHigh.price,
        latestHigh: latestHigh.price,
        previousLow: previousLow.price,
        latestLow: latestLow.price
      },

      patterns: {
        higherHigh,
        higherLow,
        lowerHigh,
        lowerLow
      },

      latestCompletedClose: latestCandle.close,

      lastConfirmedSwingHigh: lastSwingHigh,
      lastConfirmedSwingLow: lastSwingLow
    },

    statistics: {
      candlesAnalyzed: candles.length,
      swingHighsFound: swingHighs.length,
      swingLowsFound: swingLows.length
    }
  };
}

module.exports = {
  analyzeMarketStructure
};
