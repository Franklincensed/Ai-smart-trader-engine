const ATR_PERIOD = 14;
const DISPLACEMENT_ATR_FACTOR = 0.8;
const MIN_BODY_RATIO = 0.60;
const BREAK_LOOKBACK = 5;
const ORDER_BLOCK_LOOKBACK = 5;

function validateCandles(candles) {
  if (!Array.isArray(candles) || candles.length < 25) {
    return {
      success: false,
      error: "At least 25 candles are required"
    };
  }

  for (const candle of candles) {
    const open = Number(candle.open);
    const high = Number(candle.high);
    const low = Number(candle.low);
    const close = Number(candle.close);

    if (
      ![open, high, low, close].every(Number.isFinite) ||
      high < low ||
      open > high ||
      open < low ||
      close > high ||
      close < low
    ) {
      return {
        success: false,
        error: "Invalid OHLC candle data"
      };
    }
  }

  return { success: true };
}

function calculateATR(candles) {
  const ranges = [];

  for (let i = 1; i < candles.length; i++) {
    const current = candles[i];
    const previous = candles[i - 1];

    const high = Number(current.high);
    const low = Number(current.low);
    const previousClose = Number(previous.close);

    ranges.push(
      Math.max(
        high - low,
        Math.abs(high - previousClose),
        Math.abs(low - previousClose)
      )
    );
  }

  const recent = ranges.slice(-ATR_PERIOD);

  if (recent.length < ATR_PERIOD) {
    return null;
  }

  return recent.reduce(
    (sum, value) => sum + value,
    0
  ) / recent.length;
}

function detectBreakerBlocks(candles, atr) {
  const breakers = [];

  for (
    let i = BREAK_LOOKBACK + 1;
    i < candles.length - 2;
    i++
  ) {
    const displacement = candles[i];

    const open = Number(displacement.open);
    const high = Number(displacement.high);
    const low = Number(displacement.low);
    const close = Number(displacement.close);

    const body = Math.abs(close - open);
    const range = high - low;

    if (range <= 0) continue;

    const bodyRatio = body / range;

    const strongDisplacement =
      body >= atr * DISPLACEMENT_ATR_FACTOR &&
      bodyRatio >= MIN_BODY_RATIO;

    if (!strongDisplacement) continue;

    const previousCandles = candles.slice(
      i - BREAK_LOOKBACK,
      i
    );

    const previousHigh = Math.max(
      ...previousCandles.map(c => Number(c.high))
    );

    const previousLow = Math.min(
      ...previousCandles.map(c => Number(c.low))
    );

    const bullishBreak = close > previousHigh;
    const bearishBreak = close < previousLow;

    if (!bullishBreak && !bearishBreak) continue;

    const originalDirection = bullishBreak
      ? "BULLISH"
      : "BEARISH";

    let origin = null;

    for (
      let j = i - 1;
      j >= Math.max(0, i - ORDER_BLOCK_LOOKBACK);
      j--
    ) {
      const candidate = candles[j];

      const candidateOpen = Number(candidate.open);
      const candidateClose = Number(candidate.close);

      const oppositeCandle =
        originalDirection === "BULLISH"
          ? candidateClose < candidateOpen
          : candidateClose > candidateOpen;

      if (oppositeCandle) {
        origin = {
          index: j,
          candle: candidate
        };

        break;
      }
    }

    if (!origin) continue;

    const blockHigh = Number(origin.candle.high);
    const blockLow = Number(origin.candle.low);
    const midpoint = (blockHigh + blockLow) / 2;

    let invalidation = null;

    for (let j = i + 1; j < candles.length; j++) {
      const candle = candles[j];
      const candleClose = Number(candle.close);

      const failed =
        originalDirection === "BULLISH"
          ? candleClose < blockLow
          : candleClose > blockHigh;

      if (failed) {
        invalidation = {
          index: j,
          datetime: candle.datetime || null,
          close: candleClose
        };

        break;
      }
    }

    if (!invalidation) continue;

    const breakerDirection =
      originalDirection === "BULLISH"
        ? "BEARISH"
        : "BULLISH";

    let retest = null;
    let rejection = null;

    for (
      let j = invalidation.index + 1;
      j < candles.length;
      j++
    ) {
      const candle = candles[j];

      const candleHigh = Number(candle.high);
      const candleLow = Number(candle.low);
      const candleClose = Number(candle.close);

      const entersZone =
        candleHigh >= blockLow &&
        candleLow <= blockHigh;

      if (!retest && entersZone) {
        retest = {
          index: j,
          datetime: candle.datetime || null
        };
      }

      if (!retest) continue;

      const confirmsRejection =
        breakerDirection === "BEARISH"
          ? candleClose < midpoint
          : candleClose > midpoint;

      if (confirmsRejection) {
        rejection = {
          index: j,
          datetime: candle.datetime || null,
          close: candleClose
        };

        break;
      }
    }

    let status = "WAITING_FOR_RETEST";

    if (retest) {
      status = "RETESTED";
    }

    if (rejection) {
      status = "REJECTION_CONFIRMED";
    }

    breakers.push({
      direction: breakerDirection,

      type: breakerDirection === "BULLISH"
        ? "BULLISH_BREAKER_BLOCK"
        : "BEARISH_BREAKER_BLOCK",

      originalOrderBlockDirection: originalDirection,

      zone: {
        high: blockHigh,
        low: blockLow,
        midpoint
      },

      originIndex: origin.index,
      displacementIndex: i,

      invalidation,
      retest,
      rejection,

      displacement: {
        body,
        bodyRatio,
        atr,
        strength: body / atr
      },

      status
    });
  }

  return breakers;
}

function analyzeBreakerBlocks(candles) {
  const validation = validateCandles(candles);

  if (!validation.success) {
    return validation;
  }

  const atr = calculateATR(candles);

  if (!Number.isFinite(atr) || atr <= 0) {
    return {
      success: false,
      error: "Unable to calculate ATR"
    };
  }

  const breakers = detectBreakerBlocks(
    candles,
    atr
  );

  const bullish = breakers.filter(
    block => block.direction === "BULLISH"
  );

  const bearish = breakers.filter(
    block => block.direction === "BEARISH"
  );

  return {
    success: true,
    status: "ANALYZED",

    breakerBlocks: {
      all: breakers,
      bullish,
      bearish,

      waitingForRetest: breakers.filter(
        block => block.status === "WAITING_FOR_RETEST"
      ),

      retested: breakers.filter(
        block => block.status === "RETESTED"
      ),

      rejectionConfirmed: breakers.filter(
        block => block.status === "REJECTION_CONFIRMED"
      )
    },

    statistics: {
      candlesAnalyzed: candles.length,
      totalBreakerBlocks: breakers.length,
      bullishBreakers: bullish.length,
      bearishBreakers: bearish.length,

      waitingForRetest: breakers.filter(
        block => block.status === "WAITING_FOR_RETEST"
      ).length,

      retested: breakers.filter(
        block => block.status === "RETESTED"
      ).length,

      rejectionConfirmed: breakers.filter(
        block => block.status === "REJECTION_CONFIRMED"
      ).length,

      atr
    }
  };
}

module.exports = {
  analyzeBreakerBlocks
};
