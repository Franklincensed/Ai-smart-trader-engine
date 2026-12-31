const ATR_PERIOD = 14;
const SWING_STRENGTH = 2;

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

    let isHigh = true;
    let isLow = true;

    for (let j = 1; j <= SWING_STRENGTH; j++) {
      if (
        high <= Number(candles[i - j].high) ||
        high <= Number(candles[i + j].high)
      ) {
        isHigh = false;
      }

      if (
        low >= Number(candles[i - j].low) ||
        low >= Number(candles[i + j].low)
      ) {
        isLow = false;
      }
    }

    if (isHigh) {
      highs.push({
        price: high,
        index: i
      });
    }

    if (isLow) {
      lows.push({
        price: low,
        index: i
      });
    }
  }

  return { highs, lows };
}

function findDisplacement(candles, atr) {
  const results = [];

  for (let i = 1; i < candles.length; i++) {
    const candle = candles[i];

    const open = Number(candle.open);
    const close = Number(candle.close);
    const high = Number(candle.high);
    const low = Number(candle.low);

    const body = Math.abs(close - open);
    const range = high - low;

    if (range <= 0) continue;

    const bodyRatio = body / range;

    const isDisplacement =
      body >= atr * 0.8 &&
      bodyRatio >= 0.65;

    if (isDisplacement) {
      results.push({
        direction:
          close > open ? "BULLISH" : "BEARISH",
        index: i,
        open,
        close,
        bodySize: body,
        bodyRatio: Number(bodyRatio.toFixed(3)),
        datetime: candle.datetime || null
      });
    }
  }

  return results;
}

function analyzeICT(candles) {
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

  const swings = findSwingPoints(candles);

  if (!swings.highs.length || !swings.lows.length) {
    return {
      success: false,
      error: "Insufficient confirmed swing points"
    };
  }

  const latestHigh =
    swings.highs[swings.highs.length - 1];

  const latestLow =
    swings.lows[swings.lows.length - 1];

  const rangeHigh = latestHigh.price;
  const rangeLow = latestLow.price;

  if (rangeHigh <= rangeLow) {
    return {
      success: false,
      error: "Invalid dealing range"
    };
  }

  const rangeSize = rangeHigh - rangeLow;

  const midpoint =
    rangeLow + rangeSize * 0.5;

  const oteUpper =
    rangeHigh - rangeSize * 0.62;

  const oteLower =
    rangeHigh - rangeSize * 0.79;

  const latestPrice = Number(
    candles[candles.length - 1].close
  );

  let zone = "EQUILIBRIUM";

  if (latestPrice > midpoint) {
    zone = "PREMIUM";
  } else if (latestPrice < midpoint) {
    zone = "DISCOUNT";
  }

  const inBullishOTE =
    latestPrice >= oteLower &&
    latestPrice <= oteUpper;

  const inBearishOTE =
    latestPrice >= rangeLow + rangeSize * 0.62 &&
    latestPrice <= rangeLow + rangeSize * 0.79;

  const displacements =
    findDisplacement(candles, atr);

  const recentDisplacements =
    displacements.filter(
      item => item.index >= candles.length - 6
    );

  const bullishDisplacement =
    recentDisplacements.some(
      item => item.direction === "BULLISH"
    );

  const bearishDisplacement =
    recentDisplacements.some(
      item => item.direction === "BEARISH"
    );

  const previousClose = Number(
    candles[candles.length - 2].close
  );

  const bullishBreak =
    previousClose <= latestHigh.price &&
    latestPrice > latestHigh.price;

  const bearishBreak =
    previousClose >= latestLow.price &&
    latestPrice < latestLow.price;

  let structure = "RANGING";

  if (bullishBreak) {
    structure = "BULLISH_BOS";
  } else if (bearishBreak) {
    structure = "BEARISH_BOS";
  }

  return {
    success: true,
    status: "ANALYZED",

    ict: {
      dealingRange: {
        high: rangeHigh,
        low: rangeLow,
        size: rangeSize,
        midpoint
      },

      marketLocation: {
        latestPrice,
        zone,
        premium: latestPrice > midpoint,
        discount: latestPrice < midpoint
      },

      ote: {
        bullishZone: {
          lower: oteLower,
          upper: oteUpper
        },

        bearishZone: {
          lower: rangeLow + rangeSize * 0.62,
          upper: rangeLow + rangeSize * 0.79
        },

        inBullishOTE,
        inBearishOTE
      },

      marketStructure: {
        direction: structure,
        latestSwingHigh: latestHigh,
        latestSwingLow: latestLow
      },

      displacement: {
        detected: recentDisplacements.length > 0,
        bullish: bullishDisplacement,
        bearish: bearishDisplacement,
        recentEvents: recentDisplacements
      },

      statistics: {
        candlesAnalyzed: candles.length,
        swingHighsFound: swings.highs.length,
        swingLowsFound: swings.lows.length,
        displacementCandlesFound:
          displacements.length,
        atr
      }
    }
  };
}

module.exports = {
  analyzeICT
};
