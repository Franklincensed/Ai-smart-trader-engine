const SUPPORTED_SYMBOLS = [
  "XAU/USD", "EUR/USD", "GBP/USD", "USD/JPY",
  "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD",
  "EUR/JPY", "GBP/JPY", "BTC/USD", "ETH/USD"
];

const PARENT_INTERVAL_MINUTES = 5;
const LOWER_INTERVAL_MINUTES = 1;
const LOWER_CANDLES_PER_PARENT = 5;
const MAX_LOWER_CANDLES = 300;

function parseUtcTimestamp(value) {
  if (typeof value !== "string" || !value.trim()) return NaN;
  const text = value.trim();
  const hasTimezone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
  return Date.parse(hasTimezone ? text : text.replace(" ", "T") + "Z");
}

function validOhlc(bar) {
  if (!bar || typeof bar !== "object" || Array.isArray(bar)) return false;
  const values = [bar.open, bar.high, bar.low, bar.close].map(Number);
  return values.every(Number.isFinite) &&
    values.every(value => value > 0) &&
    values[1] >= values[2] &&
    values[1] >= values[0] &&
    values[1] >= values[3] &&
    values[2] <= values[0] &&
    values[2] <= values[3];
}

async function getBiquoteLowerTimeframeCandles(
  symbol,
  parentCandles,
  parentIndices,
  options = {}
) {
  if (!SUPPORTED_SYMBOLS.includes(symbol)) {
    return { success: false, status: "UNSUPPORTED_SYMBOL", error: "Unsupported Biquote symbol" };
  }
  if (!Array.isArray(parentCandles) || parentCandles.length < 2) {
    return { success: false, status: "INVALID_PARENT_CANDLES", error: "At least two parent candles are required" };
  }
  if (!Array.isArray(parentIndices) ||
      parentIndices.some(index => !Number.isInteger(index) || index < 0 || index >= parentCandles.length) ||
      new Set(parentIndices).size !== parentIndices.length) {
    return { success: false, status: "INVALID_PARENT_INDICES", error: "Parent indices must be unique valid candle indices" };
  }
  if (options.fetchImpl !== undefined && typeof options.fetchImpl !== "function") {
    return { success: false, status: "INVALID_FETCH_IMPLEMENTATION", error: "fetchImpl must be a function" };
  }
  const parentInterval = options.parentInterval === undefined ? "5min" : options.parentInterval;
  if (parentInterval !== "5min") {
    return { success: false, status: "UNSUPPORTED_PARENT_INTERVAL", error: "This adapter currently resolves five-minute parent candles only" };
  }
  if (parentIndices.length === 0) {
    return {
      success: true, status: "NO_PARENT_CANDLES_REQUESTED", source: "Biquote",
      lowerTimeframeCandlesByIndex: {}, coveredIndices: [], unresolvedIndices: [],
      candlesFetched: 0
    };
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return { success: false, status: "FETCH_UNAVAILABLE", error: "Fetch is unavailable in this runtime" };
  }

  const symbolCode = symbol.replace("/", "");
  const url = new URL(`https://biquote.io/api/${symbolCode}/ohlc`);
  url.searchParams.set("interval", "1m");
  url.searchParams.set("limit", String(MAX_LOWER_CANDLES));

  try {
    const response = await fetchImpl(url.toString(), {
      headers: { accept: "application/json" },
      signal: typeof AbortSignal !== "undefined" && AbortSignal.timeout
        ? AbortSignal.timeout(15000) : undefined
    });
    if (!response || !response.ok) {
      return {
        success: false, status: "PROVIDER_REQUEST_FAILED", source: "Biquote",
        httpStatus: response && response.status,
        error: "Biquote lower-timeframe candle request failed"
      };
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      return { success: false, status: "INVALID_PROVIDER_RESPONSE", source: "Biquote", error: "Biquote returned invalid JSON" };
    }
    if (!payload || !Array.isArray(payload.bars)) {
      return { success: false, status: "INVALID_PROVIDER_RESPONSE", source: "Biquote", error: "Biquote response did not contain a bars array" };
    }

    const lowerBars = payload.bars
      .filter(bar => bar && bar.isOpen !== true && bar.backfilled !== true && validOhlc(bar))
      .map(bar => ({
        timestamp: parseUtcTimestamp(bar.openTime),
        open: Number(bar.open),
        high: Number(bar.high),
        low: Number(bar.low),
        close: Number(bar.close)
      }))
      .filter(bar => Number.isFinite(bar.timestamp))
      .sort((a, b) => a.timestamp - b.timestamp);

    const byTimestamp = new Map();
    for (const bar of lowerBars) {
      if (!byTimestamp.has(bar.timestamp)) byTimestamp.set(bar.timestamp, bar);
    }

    const lowerTimeframeCandlesByIndex = {};
    const coveredIndices = [];
    const unresolvedIndices = [];

    for (const index of parentIndices) {
      const parent = parentCandles[index];
      const parentStart = parseUtcTimestamp(parent && parent.datetime);
      if (!Number.isFinite(parentStart) ||
          parentStart % (PARENT_INTERVAL_MINUTES * 60 * 1000) !== 0) {
        unresolvedIndices.push(index);
        continue;
      }

      const children = [];
      let complete = true;
      for (let minute = 0; minute < LOWER_CANDLES_PER_PARENT; minute++) {
        const child = byTimestamp.get(
          parentStart + minute * LOWER_INTERVAL_MINUTES * 60 * 1000
        );
        if (!child) {
          complete = false;
          break;
        }
        children.push({
          open: child.open, high: child.high,
          low: child.low, close: child.close
        });
      }

      if (complete) {
        lowerTimeframeCandlesByIndex[index] = children;
        coveredIndices.push(index);
      } else {
        unresolvedIndices.push(index);
      }
    }

    return {
      success: true,
      status: unresolvedIndices.length ? "PARTIAL_INTRABAR_COVERAGE" : "INTRABAR_COVERAGE_COMPLETE",
      source: "Biquote",
      symbol,
      parentInterval: "5min",
      lowerInterval: "1min",
      candlesFetched: lowerBars.length,
      requestedIndices: parentIndices.slice(),
      coveredIndices,
      unresolvedIndices,
      lowerTimeframeCandlesByIndex,
      limitations: [
        "Biquote OHLC history is a rolling window; only parent candles covered by the returned one-minute history can be resolved.",
        "A parent candle is considered covered only when all five completed one-minute candles are present.",
        "Missing minutes, open candles, and backfilled candles are excluded; unresolved parent candles retain the simulator's stop-first fallback.",
        "Biquote candles are indicative mid-price data and may differ from the user's Exness MT5 feed."
      ]
    };
  } catch (error) {
    return {
      success: false,
      status: "PROVIDER_REQUEST_ERROR",
      source: "Biquote",
      error: error && error.name === "TimeoutError"
        ? "Biquote lower-timeframe request timed out"
        : "Unable to retrieve Biquote lower-timeframe candles"
    };
  }
}

module.exports = {
  getBiquoteLowerTimeframeCandles,
  parseUtcTimestamp,
  validOhlc
};
