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

function findLatestUnbrokenSwing(candles, endIndex, direction) {
  const swings = [];

  // A swing needs two candles on both sides. Its two right-side
  // confirmation candles must be completed before the displacement candle.
  for (let i = 2; i + 2 < endIndex; i++) {
    const price = direction === "BULLISH"
      ? Number(candles[i].high)
      : Number(candles[i].low);

    let confirmed = true;
    for (let offset = 1; offset <= 2; offset++) {
      const left = direction === "BULLISH"
        ? Number(candles[i - offset].high)
        : Number(candles[i - offset].low);
      const right = direction === "BULLISH"
        ? Number(candles[i + offset].high)
        : Number(candles[i + offset].low);

      if (
        direction === "BULLISH"
          ? price <= left || price <= right
          : price >= left || price >= right
      ) {
        confirmed = false;
        break;
      }
    }

    if (confirmed) swings.push({ index: i, price });
  }

  // Use the latest confirmed swing that price has not already closed through.
  for (let k = swings.length - 1; k >= 0; k--) {
    const swing = swings[k];
    const confirmationIndex = swing.index + 2;
    let alreadyBroken = false;

    for (let j = confirmationIndex + 1; j < endIndex; j++) {
      const close = Number(candles[j].close);
      if (
        direction === "BULLISH"
          ? close > swing.price
          : close < swing.price
      ) {
        alreadyBroken = true;
        break;
      }
    }

    if (!alreadyBroken) return swing;
  }

  return null;
}

function findOrderBlocks(candles) {
  const blocks = [];
  const emittedOriginKeys = new Set();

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

    const previousCandleClose = Number(candles[i - 1].close);
    const confirmedSwingHigh = findLatestUnbrokenSwing(
      candles,
      i,
      "BULLISH"
    );
    const confirmedSwingLow = findLatestUnbrokenSwing(
      candles,
      i,
      "BEARISH"
    );

    // Require a close-through of a confirmed, previously unbroken swing.
    // The displacement candle must also agree with the break direction.
    const bullishBreak = Boolean(
      confirmedSwingHigh &&
      previousCandleClose <= confirmedSwingHigh.price &&
      close > confirmedSwingHigh.price &&
      close > open
    );
    const bearishBreak = Boolean(
      confirmedSwingLow &&
      previousCandleClose >= confirmedSwingLow.price &&
      close < confirmedSwingLow.price &&
      close < open
    );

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

    // One origin candle can only define one independent block per direction.
    // A later displacement reusing that same origin is not a new Order Block.
    const originKey = `${direction}:${origin.index}`;
    if (emittedOriginKeys.has(originKey)) continue;
    emittedOriginKeys.add(originKey);

    const blockHigh = Number(origin.candle.high);
    const blockLow = Number(origin.candle.low);
    const midpoint = (blockHigh + blockLow) / 2;

    let touched = false;
    let mitigated = false;
    let invalidated = false;
    let firstTouchedIndex = null;
    let firstMitigatedIndex = null;
    let invalidatedIndex = null;

    // Process candles strictly in chronological order. Once invalidated,
    // the block cannot receive any later lifecycle events.
    for (let j = i + 1; j < candles.length; j++) {
      const later = candles[j];

      const laterHigh = Number(later.high);
      const laterLow = Number(later.low);
      const laterClose = Number(later.close);

      if (direction === "BULLISH") {
        if (laterClose < blockLow) {
          invalidated = true;
          invalidatedIndex = j;
          break;
        }

        if (laterLow <= blockHigh && firstTouchedIndex === null) {
          touched = true;
          firstTouchedIndex = j;
        }

        if (laterLow <= midpoint && firstMitigatedIndex === null) {
          mitigated = true;
          firstMitigatedIndex = j;
        }
      } else {
        if (laterClose > blockHigh) {
          invalidated = true;
          invalidatedIndex = j;
          break;
        }

        if (laterHigh >= blockLow && firstTouchedIndex === null) {
          touched = true;
          firstTouchedIndex = j;
        }

        if (laterHigh >= midpoint && firstMitigatedIndex === null) {
          mitigated = true;
          firstMitigatedIndex = j;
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

    const brokenLevel = direction === "BULLISH"
      ? confirmedSwingHigh.price
      : confirmedSwingLow.price;
    const bodySizeATR = body / atr;
    const breakDistanceATR = Math.abs(close - brokenLevel) / atr;
    const closeLocation = (close - low) / range;
    const strongClose = direction === "BULLISH"
      ? closeLocation >= 0.75
      : closeLocation <= 0.25;
    const moderateClose = direction === "BULLISH"
      ? closeLocation >= 0.60
      : closeLocation <= 0.40;

    let strengthRating = "WEAK";
    if (
      bodySizeATR >= 1 &&
      breakDistanceATR >= 0.10 &&
      strongClose
    ) {
      strengthRating = "STRONG";
    } else if (
      bodySizeATR >= 0.50 &&
      breakDistanceATR >= 0.05 &&
      moderateClose
    ) {
      strengthRating = "MODERATE";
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
        strength: body / atr,
        strengthRating,
        bodySizeATR,
        breakDistanceATR,
        closeLocation
      },

      structureBreak: {
        confirmed: true,
        brokenLevel
      },

      status,
      touched,
      mitigated,
      invalidated,
      lifecycle: {
        firstTouchedIndex,
        firstMitigatedIndex,
        invalidatedIndex
      }
    });
  }

  return blocks;
}

function analyzeOrderBlocks(candles) {
  const validation = validateCandles(candles);

  if (!validation.success) {
    return validation;
  }

  const latestATR = calculateATR(candles, candles.length - 1);
  const latestClose = Number(candles[candles.length - 1].close);
  const detectedBlocks = findOrderBlocks(candles);
  const orderBlocks = detectedBlocks.map(block => {
    const priceRelation = latestClose > block.zone.high
      ? "ABOVE"
      : latestClose < block.zone.low
        ? "BELOW"
        : "INSIDE";
    const distanceFromPrice = priceRelation === "ABOVE"
      ? latestClose - block.zone.high
      : priceRelation === "BELOW"
        ? block.zone.low - latestClose
        : 0;

    return {
      ...block,
      relevance: {
        ageCandles: candles.length - 1 - block.displacementIndex,
        priceRelation,
        distanceFromPrice,
        distanceFromPriceATR: Number.isFinite(latestATR) && latestATR > 0
          ? distanceFromPrice / latestATR
          : null
      }
    };
  });

  if (orderBlocks.length === 0 && candles.length < ATR_PERIOD + BREAK_LOOKBACK + 2) {
    return {
      success: false,
      error: "Unable to calculate ATR"
    };
  }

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
