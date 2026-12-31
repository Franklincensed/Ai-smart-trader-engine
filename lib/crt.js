const MIN_CANDLES = 20;
const RANGE_LOOKBACK = 10;
const ATR_PERIOD = 14;
const SWEEP_ATR_FACTOR = 0.05;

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

function getRange(candles) {
  const highs = candles.map(c => Number(c.high));
  const lows = candles.map(c => Number(c.low));

  return {
    high: Math.max(...highs),
    low: Math.min(...lows)
  };
}

function analyzeCRT(candles) {
  if (
    !Array.isArray(candles) ||
    candles.length < MIN_CANDLES ||
    !candles.every(isValidCandle)
  ) {
    return {
      success: false,
      error: `At least ${MIN_CANDLES} valid candles are required`
    };
  }

  const atr = calculateATR(candles);

  if (!Number.isFinite(atr) || atr <= 0) {
    return {
      success: false,
      error: "Unable to calculate reliable ATR"
    };
  }

  const latest = candles[candles.length - 1];
  const previous = candles[candles.length - 2];

  // The reference range excludes the candle being tested.
  const referenceCandles = candles.slice(
    -(RANGE_LOOKBACK + 1),
    -1
  );

  const range = getRange(referenceCandles);

  const high = Number(latest.high);
  const low = Number(latest.low);
  const close = Number(latest.close);
  const open = Number(latest.open);

  const previousClose = Number(previous.close);

  const sweepBuffer = atr * SWEEP_ATR_FACTOR;

  const sweptHigh =
    high > range.high + sweepBuffer;

  const sweptLow =
    low < range.low - sweepBuffer;

  const closedBackBelowHigh =
    sweptHigh && close < range.high;

  const closedBackAboveLow =
    sweptLow && close > range.low;

  const bullishSweep =
    closedBackAboveLow;

  const bearishSweep =
    closedBackBelowHigh;

  const candleRange = high - low;

  const bodySize = Math.abs(close - open);

  const bodyRatio =
    candleRange > 0
      ? bodySize / candleRange
      : 0;

  const bullishCandle = close > open;
  const bearishCandle = close < open;

  const bullishReversal =
    bullishSweep &&
    bullishCandle &&
    close > previousClose;

  const bearishReversal =
    bearishSweep &&
    bearishCandle &&
    close < previousClose;

  let event = "NONE";

  if (bullishReversal && bearishReversal) {
    event = "CONFLICTING_SWEEPS";
  } else if (bullishReversal) {
    event = "BULLISH_CRT_REVERSAL";
  } else if (bearishReversal) {
    event = "BEARISH_CRT_REVERSAL";
  } else if (bullishSweep && bearishSweep) {
    event = "CONFLICTING_SWEEPS";
  } else if (bullishSweep) {
    event = "BULLISH_LIQUIDITY_SWEEP";
  } else if (bearishSweep) {
    event = "BEARISH_LIQUIDITY_SWEEP";
  }

  const expansion =
    candleRange > atr * 1.5;

  return {
    success: true,
    status: "ANALYZED",

    crt: {
      referenceRange: {
        high: range.high,
        low: range.low,
        size: range.high - range.low
      },

      latestCandle: {
        open,
        high,
        low,
        close,
        datetime: latest.datetime || null
      },

      liquiditySweep: {
        sweptHigh,
        sweptLow,
        bullishSweep,
        bearishSweep,
        sweepBuffer
      },

      reversal: {
        bullish: bullishReversal,
        bearish: bearishReversal,
        event
      },

      candleAnalysis: {
        bodySize,
        bodyRatio: Number(bodyRatio.toFixed(3)),
        bullishCandle,
        bearishCandle,
        expansion
      },

      statistics: {
        candlesAnalyzed: candles.length,
        rangeLookback: RANGE_LOOKBACK,
        atr,
        sweepBuffer
      }
    }
  };
}

module.exports = {
  analyzeCRT
};
