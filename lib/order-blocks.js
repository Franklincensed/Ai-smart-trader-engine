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
    const values = [
      candle.open,
      candle.high,
      candle.low,
      candle.close
    ].map(Number);

    if (
      values.some(value => !Number.isFinite(value)) ||
      values[1] < values[2] ||
      values[0] > values[1] ||
      values[0] < values[2] ||
      values[3] > values[1] ||
      values[3] < values[2]
    ) {
      return {
        success: false,
        error: "Invalid OHLC candle data"
      };
    }
  }

  return { success: true };
}

function calculateATR(candles, endIndex) {
  // Use only completed candles before the displacement candle.
  // This prevents the displacement itself and all future candles
  // from changing the historical volatility reference.
  const ranges = [];

  for (let i = 1; i < endIndex; i++) {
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

function findOrderBlocks(candles) {
  const blocks = [];

  for (
    let i = BREAK_LOOKBACK + 1;
    i < candles.length;
    i++
  ) {
    const atr = calculateATR(candles, i);
    if (!Number.isFinite(atr) || atr <= 0) continue;

    const candle = candles[i];

    const open = Number(candle.open);
    const high = Number(candle.high);
    const low = Number(candle.low);
    const close = Number(candle.close);

    const body = Math.abs(close - open);
    const range = high - low;

    if (range <= 0) continue;

    const bodyRatio = body / range;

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

    // A bullish structure break must be driven by a bullish candle;
    // a bearish structure break must be driven by a bearish candle.
    const bullishBreak = close > previousHigh && close > open;
    const bearishBreak = close < previousLow && close < open;

    const isDisplacement =
      body >= atr * DISPLACEMENT_ATR_FACTOR &&
      bodyRatio >= MIN_BODY_RATIO &&
      (bullishBreak || bearishBreak);

    if (!isDisplacement) continue;

    const direction = bullishBreak
      ? "BULLISH"
      : "BEARISH";

    let origin = null;

    for (
      let j = i - 1;
      j >= Math.max(0, i - ORDER_BLOCK_LOOKBACK);
      j--
    ) {
      const previous = candles[j];

      const previousOpen = Number(previous.open);
      const previousClose = Number(previous.close);

      const isOppositeCandle =
        direction === "BULLISH"
          ? previousClose < previousOpen
          : previousClose > previousOpen;

      if (isOppositeCandle) {
        origin = {
          index: j,
          candle: previous
        };

        break;
      }
    }

    if (!origin) continue;

    const blockHigh = Number(origin.candle.high);
    const blockLow = Number(origin.candle.low);
    const midpoint = (blockHigh + blockLow) / 2;

    let touched = false;
    let mitigated = false;
    let invalidated = false;

    for (let j = i + 1; j < candles.length; j++) {
      const later = candles[j];

      const laterHigh = Number(later.high);
      const laterLow = Number(later.low);
      const laterClose = Number(later.close);

      if (direction === "BULLISH") {
        if (laterClose < blockLow) {
          invalidated = true;
          break;
        }

        if (laterLow <= blockHigh) {
          touched = true;
        }

        if (laterLow <= midpoint) {
          mitigated = true;
        }
      } else {
        if (laterClose > blockHigh) {
          invalidated = true;
          break;
        }

        if (laterHigh >= blockLow) {
          touched = true;
        }

        if (laterHigh >= midpoint) {
          mitigated = true;
        }
      }
    }

    let status = "UNMITIGATED";

    if (invalidated) {
      status = "INVALIDATED";
    } else if (mitigated) {
      status = "MITIGATED";
    } else if (touched) {
      status = "TOUCHED";
    }

    blocks.push({
      direction,
      type: direction === "BULLISH"
        ? "BULLISH_ORDER_BLOCK"
        : "BEARISH_ORDER_BLOCK",

      zone: {
        high: blockHigh,
        low: blockLow,
        midpoint
      },

      originIndex: origin.index,
      displacementIndex: i,

      originDatetime:
        origin.candle.datetime || null,

      displacementDatetime:
        candle.datetime || null,

      displacement: {
        body,
        bodyRatio,
        atr,
        strength: body / atr
      },

      structureBreak: {
        confirmed: true,
        brokenLevel: direction === "BULLISH"
          ? previousHigh
          : previousLow
      },

      status,
      touched,
      mitigated,
      invalidated
    });
  }

  return blocks;
}

function analyzeOrderBlocks(candles) {
  const validation = validateCandles(candles);

  if (!validation.success) {
    return validation;
  }

  const orderBlocks = findOrderBlocks(candles);

  if (orderBlocks.length === 0 && candles.length < ATR_PERIOD + BREAK_LOOKBACK + 2) {
    return {
      success: false,
      error: "Unable to calculate ATR"
    };
  }

  const latestATR = calculateATR(candles, candles.length - 1);

  const bullishBlocks = orderBlocks.filter(
    block => block.direction === "BULLISH"
  );

  const bearishBlocks = orderBlocks.filter(
    block => block.direction === "BEARISH"
  );

  return {
    success: true,
    status: "ANALYZED",

    orderBlocks: {
      all: orderBlocks,
      bullish: bullishBlocks,
      bearish: bearishBlocks,

      active: orderBlocks.filter(
        block =>
          block.status !== "INVALIDATED"
      ),

      unmitigated: orderBlocks.filter(
        block =>
          block.status === "UNMITIGATED" ||
          block.status === "TOUCHED"
      ),

      mitigated: orderBlocks.filter(
        block =>
          block.status === "MITIGATED"
      ),

      invalidated: orderBlocks.filter(
        block =>
          block.status === "INVALIDATED"
      )
    },

    statistics: {
      candlesAnalyzed: candles.length,
      totalOrderBlocks: orderBlocks.length,
      bullishBlocks: bullishBlocks.length,
      bearishBlocks: bearishBlocks.length,
      unmitigatedBlocks: orderBlocks.filter(
        block => block.status === "UNMITIGATED"
      ).length,
      touchedBlocks: orderBlocks.filter(
        block => block.status === "TOUCHED"
      ).length,
      mitigatedBlocks: orderBlocks.filter(
        block => block.status === "MITIGATED"
      ).length,
      invalidatedBlocks: orderBlocks.filter(
        block => block.status === "INVALIDATED"
      ).length,
      atr: Number.isFinite(latestATR) ? latestATR : null
    }
  };
}

module.exports = {
  analyzeOrderBlocks
};
