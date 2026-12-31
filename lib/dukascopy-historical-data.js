const HOUR_MS = 60 * 60 * 1000;
const M15_MS = 15 * 60 * 1000;

function buildUtcMonthRanges(from, to) {
  const isUtcDate = value => {
    if (typeof value !== "string" || !/^\\d{4}-\\d{2}-\\d{2}$/.test(value)) return false;
    const parsed = new Date(value + "T00:00:00Z");
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  };
  if (!isUtcDate(from) || !isUtcDate(to) || from >= to) {
    throw new Error("Month range requires valid UTC dates with from earlier than to");
  }

  const ranges = [];
  let cursor = new Date(from + "T00:00:00Z");
  while (cursor.toISOString().slice(0, 10) < to) {
    const year = cursor.getUTCFullYear();
    const month = cursor.getUTCMonth();
    const nextMonth = new Date(Date.UTC(year, month + 1, 1));
    const monthEnd = nextMonth.toISOString().slice(0, 10);
    const rangeEnd = monthEnd < to ? monthEnd : to;
    ranges.push({
      from: cursor.toISOString().slice(0, 10),
      to: rangeEnd
    });
    cursor = nextMonth;
  }
  return ranges;
}

function toUtcDatetime(timestamp) {
  if (!Number.isFinite(timestamp)) return null;
  return new Date(timestamp).toISOString().replace("T", " ").slice(0, 19);
}

function normalizeDukascopyCandles(rows, interval, now = Date.now()) {
  const intervalMs = interval === "h1" ? HOUR_MS : interval === "m15" ? M15_MS : null;
  if (!intervalMs) throw new Error("Only h1 and m15 intervals are supported");
  if (!Array.isArray(rows)) throw new Error("Dukascopy response must be an array");

  const completedBefore = Math.floor(now / intervalMs) * intervalMs;
  const seen = new Set();
  const candles = [];

  for (const row of rows) {
    const timestamp = Number(row?.timestamp);
    const values = [row?.open, row?.high, row?.low, row?.close].map(Number);
    if (!Number.isFinite(timestamp) || timestamp % intervalMs !== 0) {
      throw new Error("Dukascopy candle timestamp is invalid or off interval");
    }
    if (timestamp >= completedBefore) continue;
    if (seen.has(timestamp)) throw new Error("Duplicate Dukascopy candle timestamp");
    seen.add(timestamp);

    const [open, high, low, close] = values;
    if (!values.every(Number.isFinite) || !values.every(value => value > 0) ||
        high < low || high < open || high < close || low > open || low > close) {
      throw new Error("Dukascopy candle failed OHLC validation");
    }
    candles.push({
      datetime: toUtcDatetime(timestamp),
      timestamp,
      open, high, low, close,
      volume: Number.isFinite(Number(row.volume)) ? Number(row.volume) : 0,
      isOpen: false
    });
  }

  candles.sort((a, b) => a.timestamp - b.timestamp);
  for (let index = 1; index < candles.length; index++) {
    if (candles[index].timestamp <= candles[index - 1].timestamp) {
      throw new Error("Dukascopy candles are not strictly chronological");
    }
  }
  return candles;
}

function summarizeCandleGaps(candles, intervalMs = HOUR_MS) {
  if (!Array.isArray(candles) || candles.length < 2) {
    return { checkedIntervals: 0, missingBars: 0, gaps: [] };
  }
  const gaps = [];
  let missingBars = 0;
  for (let index = 1; index < candles.length; index++) {
    const elapsed = candles[index].timestamp - candles[index - 1].timestamp;
    if (elapsed > intervalMs) {
      const missing = Math.max(0, Math.round(elapsed / intervalMs) - 1);
      missingBars += missing;
      gaps.push({
        previous: candles[index - 1].datetime,
        next: candles[index].datetime,
        elapsedIntervals: elapsed / intervalMs,
        missingBars: missing
      });
    }
  }
  return { checkedIntervals: candles.length - 1, missingBars, gaps };
}

function mapLowerTimeframeCandles(parentCandles, lowerCandles) {
  if (!Array.isArray(parentCandles) || !Array.isArray(lowerCandles)) {
    throw new Error("Parent and lower timeframe candles must be arrays");
  }
  const result = {};
  let lowerIndex = 0;
  for (let parentIndex = 0; parentIndex < parentCandles.length; parentIndex++) {
    const start = parentCandles[parentIndex].timestamp;
    const end = start + HOUR_MS;
    const items = [];
    while (lowerIndex < lowerCandles.length && lowerCandles[lowerIndex].timestamp < start) {
      lowerIndex++;
    }
    let cursor = lowerIndex;
    while (cursor < lowerCandles.length && lowerCandles[cursor].timestamp < end) {
      if (lowerCandles[cursor].timestamp >= start) {
        const { timestamp, ...candle } = lowerCandles[cursor];
        items.push(candle);
      }
      cursor++;
    }
    const completeCoverage = items.length === 4 && items.every((item, index) =>
      item.datetime === toUtcDatetime(start + index * M15_MS)
    );
    if (completeCoverage) result[parentIndex] = items;
  }
  return result;
}

module.exports = {
  HOUR_MS, M15_MS, buildUtcMonthRanges, normalizeDukascopyCandles,
  summarizeCandleGaps, mapLowerTimeframeCandles
};
