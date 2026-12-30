const SUPPORTED_SYMBOLS = [
  "XAU/USD", "EUR/USD", "GBP/USD", "USD/JPY",
  "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD",
  "EUR/JPY", "GBP/JPY", "BTC/USD", "ETH/USD"
];

const TIMEFRAME_CONFIG = {
  "1min": { minutes: 1, lowerInterval: null, lowerMinutes: null, candlesPerParent: 0, maxLowerCandles: 0, providerInterval: null },
  "5min": { minutes: 5, lowerInterval: "1min", lowerMinutes: 1, candlesPerParent: 5, maxLowerCandles: 300, providerInterval: "1m" },
  "15min": { minutes: 15, lowerInterval: "5min", lowerMinutes: 5, candlesPerParent: 3, maxLowerCandles: 288, providerInterval: "5m" },
  "1h": { minutes: 60, lowerInterval: "15min", lowerMinutes: 15, candlesPerParent: 4, maxLowerCandles: 192, providerInterval: "15m" },
  "4h": { minutes: 240, lowerInterval: "1h", lowerMinutes: 60, candlesPerParent: 4, maxLowerCandles: 168, providerInterval: "1h" }
};

function parseUtcTimestamp(value) {
  if (typeof value !== "string" || !value.trim()) return NaN;
  const text = value.trim();
  const hasTimezone = /(?:Z|[+-]\\d{2}:?\\d{2})$/i.test(text);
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
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    return { success: false, status: "INVALID_OPTIONS", error: "Options must be an object" };
  }
  if (options.fetchImpl !== undefined && typeof options.fetchImpl !== "function") {
    return { success: false, status: "INVALID_FETCH_IMPLEMENTATION", error: "fetchImpl must be a function" };
  }

  const parentInterval = options.parentInterval === undefined ? "5min" : options.parentInterval;
  const config = TIMEFRAME_CONFIG[parentInterval];
  if (!config) {
    return { success: false, status: "UNSUPPORTED_PARENT_INTERVAL", error: "Unsupported parent timeframe" };
  }
  if (parentIndices.length === 0) {
    return {
      success: true, status: "NO_PARENT_CANDLES_REQUESTED", source: "Biquote",
      parentInterval, lowerInterval: config.lowerInterval,
      lowerTimeframeCandlesByIndex: {}, coveredIndices: [], unresolvedIndices: [],
      requestedIndices: [], candlesFetched: 0
    };
  }

  // M1 is the analysis timeframe. Its ambiguity can only be resolved with
  // ordered ticks; do not pretend a coarser OHLC series is intrabar evidence.
  if (parentInterval === "1min") {
    return {
      success: true, status: "TICK_DATA_REQUIRED", source: "Biquote",
      parentInterval, lowerInterval: null,
      lowerTimeframeCandlesByIndex: {}, coveredIndices: [],
      unresolvedIndices: [], requestedIndices: parentIndices.slice(),
      tickDataRequiredIndices: parentIndices.slice(), candlesFetched: 0,
      limitations: ["M1 analysis uses the one-minute parent candles; ambiguous M1 exits require ordered tickDataByIndex supplied to the simulator."]
    };
  }

  const fetchImpl = options.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== "function") {
    return { success: false, status: "FETCH_UNAVAILABLE", error: "Fetch is unavailable in this runtime" };
  }

  const url = new URL(`https://biquote.io/api/${symbol.replace("/", "")}/ohlc`);
  url.searchParams.set("interval", config.providerInterval);
  url.searchParams.set("limit", String(config.maxLowerCandles));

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

    const childIntervalMs = config.lowerMinutes * 60 * 1000;
    const parentIntervalMs = config.minutes * 60 * 1000;
    const lowerBars = payload.bars
      .filter(bar => bar && bar.isOpen !== true && bar.backfilled !== true && validOhlc(bar))
      .map(bar => ({
        timestamp: parseUtcTimestamp(bar.openTime),
        open: Number(bar.open), high: Number(bar.high),
        low: Number(bar.low), close: Number(bar.close)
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
      const parentStart = parseUtcTimestamp(parentCandles[index]?.datetime);
      if (!Number.isFinite(parentStart) || parentStart % parentIntervalMs !== 0) {
        unresolvedIndices.push(index);
        continue;
      }

      const children = [];
      let complete = true;
      for (let childIndex = 0; childIndex < config.candlesPerParent; childIndex++) {
        const child = byTimestamp.get(parentStart + childIndex * childIntervalMs);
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
      source: "Biquote", symbol, parentInterval,
      lowerInterval: config.lowerInterval,
      candlesFetched: lowerBars.length,
      requestedIndices: parentIndices.slice(),
      coveredIndices, unresolvedIndices,
      lowerTimeframeCandlesByIndex,
      limitations: [
        "Biquote lower-timeframe history is a rolling window; older parent candles outside that window remain unresolved.",
        `Each ${parentInterval} parent candle requires all ${config.candlesPerParent} completed ${config.lowerInterval} candles.`,
        "Missing, open, malformed, and backfilled child candles are excluded; unresolved parent candles retain stop-first fallback.",
        "Biquote candles are indicative data and may differ from the user's Exness MT5 feed."
      ]
    };
  } catch (error) {
    return {
      success: false, status: "PROVIDER_REQUEST_ERROR", source: "Biquote",
      error: error && error.name === "TimeoutError"
        ? "Biquote lower-timeframe request timed out"
        : "Unable to retrieve Biquote lower-timeframe candles"
    };
  }
}

module.exports = {
  getBiquoteLowerTimeframeCandles,
  parseUtcTimestamp,
  validOhlc,
  TIMEFRAME_CONFIG
};
