const { analyzeMarketStructure } = require("./market-structure");
const { analyzeSweepStructureConfluence } = require("./sweep-structure-confluence");

const TIMEFRAMES = {
  "1min": { minutes: 1, role: "ENTRY" },
  "5min": { minutes: 5, role: "SETUP_CONFIRMATION" },
  "15min": { minutes: 15, role: "SETUP" },
  "1h": { minutes: 60, role: "DIRECTIONAL_BIAS" },
  "4h": { minutes: 240, role: "PRIMARY_BIAS" }
};

function parseTimestamp(value) {
  if (typeof value !== "string" || !value.trim()) return NaN;
  const text = value.trim();
  const zoned = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text);
  return Date.parse(zoned ? text : text.replace(" ", "T") + "Z");
}

function validateTimeframeCandles(candles, timeframe) {
  const config = TIMEFRAMES[timeframe];
  if (!config || !Array.isArray(candles) || candles.length < 15) return false;
  let previous = -Infinity;
  return candles.every(candle => {
    if (!candle || typeof candle !== "object" || Array.isArray(candle)) return false;
    const values = [candle.open, candle.high, candle.low, candle.close];
    const timestamp = parseTimestamp(candle.datetime);
    if (!values.every(Number.isFinite) || !values.every(value => value > 0) ||
        candle.high < candle.low || candle.high < candle.open ||
        candle.high < candle.close || candle.low > candle.open ||
        candle.low > candle.close || !Number.isFinite(timestamp) ||
        timestamp <= previous) return false;
    previous = timestamp;
    return true;
  });
}

function synchronizeCandles(candlesByTimeframe) {
  const latestEnds = Object.keys(TIMEFRAMES).map(timeframe => {
    const candles = candlesByTimeframe[timeframe];
    const latest = candles[candles.length - 1];
    return parseTimestamp(latest.datetime) + TIMEFRAMES[timeframe].minutes * 60000;
  });
  const asOfTimestamp = Math.min(...latestEnds);
  const synchronized = {};

  for (const timeframe of Object.keys(TIMEFRAMES)) {
    const duration = TIMEFRAMES[timeframe].minutes * 60000;
    synchronized[timeframe] = candlesByTimeframe[timeframe].filter(candle =>
      parseTimestamp(candle.datetime) + duration <= asOfTimestamp
    );
    if (synchronized[timeframe].length < 15) {
      return {
        success: false,
        status: "INSUFFICIENT_SYNCHRONIZED_DATA",
        asOfTimestamp,
        timeframe,
        error: "Fewer than 15 completed candles remain after aligning all five timeframes"
      };
    }
  }
  return { success: true, asOfTimestamp, candlesByTimeframe: synchronized };
}

function safeTrend(result) {
  const trend = result?.marketStructure?.trend;
  return ["BULLISH", "BEARISH"].includes(trend) ? trend : "NEUTRAL";
}

function analyzeMultiTimeframeConfluence(candlesByTimeframe, options = {}) {
  if (!candlesByTimeframe || typeof candlesByTimeframe !== "object" ||
      Array.isArray(candlesByTimeframe)) {
    return { success: false, status: "INVALID_CANDLES", signal: "NO TRADE", error: "candlesByTimeframe must be an object" };
  }
  if (!options || typeof options !== "object" || Array.isArray(options)) {
    return { success: false, status: "INVALID_OPTIONS", signal: "NO TRADE", error: "Options must be an object" };
  }

  for (const timeframe of Object.keys(TIMEFRAMES)) {
    if (!validateTimeframeCandles(candlesByTimeframe[timeframe], timeframe)) {
      return {
        success: false, status: "INVALID_TIMEFRAME_DATA", signal: "NO TRADE",
        timeframe, error: `At least 15 chronological valid ${timeframe} candles with UTC timestamps are required`
      };
    }
  }

  const synchronized = synchronizeCandles(candlesByTimeframe);
  if (!synchronized.success) {
    return { success: true, status: synchronized.status, signal: "NO TRADE",
      asOfTimestamp: synchronized.asOfTimestamp, reason: synchronized.error,
      insufficientTimeframe: synchronized.timeframe };
  }

  const analyzers = options.analyzers || {};
  const structureAnalyzer = analyzers.marketStructure || analyzeMarketStructure;
  const setupAnalyzer = analyzers.setup || analyzeSweepStructureConfluence;
  if (typeof structureAnalyzer !== "function" || typeof setupAnalyzer !== "function") {
    return { success: false, status: "INVALID_OPTIONS", signal: "NO TRADE", error: "Injected analyzers must be functions" };
  }

  const data = synchronized.candlesByTimeframe;
  const h4 = structureAnalyzer(data["4h"]);
  const h1 = structureAnalyzer(data["1h"]);
  const m1 = structureAnalyzer(data["1min"]);
  const m15 = setupAnalyzer(data["15min"]);
  const m5 = setupAnalyzer(data["5min"]);

  const trends = {
    "4h": safeTrend(h4),
    "1h": safeTrend(h1),
    "1min": safeTrend(m1)
  };
  const m15Direction = m15?.success === true && m15.confirmed === true &&
    m15.breakerConfirmed === true ? m15.direction : null;
  const m5Direction = m5?.success === true && m5.confirmed === true &&
    m5.breakerConfirmed === true ? m5.direction : null;

  const directional = [trends["4h"], trends["1h"], m15Direction, m5Direction, trends["1min"]];
  const allAligned = directional.every(direction =>
    direction && ["BULLISH", "BEARISH"].includes(direction) &&
    direction === directional[0]
  );

  const result = {
    success: true,
    status: allAligned ? "MULTI_TIMEFRAME_CONFLUENCE_CONFIRMED" : "MULTI_TIMEFRAME_CONFLUENCE_NOT_CONFIRMED",
    signal: allAligned ? directional[0] === "BULLISH" ? "BUY" : "SELL" : "NO TRADE",
    direction: allAligned ? directional[0] : null,
    asOfTimestamp: synchronized.asOfTimestamp,
    analysisTimeframes: ["4h", "1h", "15min", "5min", "1min"],
    timeframeResults: {
      "4h": { role: "PRIMARY_BIAS", trend: trends["4h"], available: h4?.success === true },
      "1h": { role: "DIRECTIONAL_BIAS", trend: trends["1h"], available: h1?.success === true },
      "15min": { role: "SETUP", direction: m15Direction, status: m15?.status || "UNAVAILABLE", confirmed: m15Direction !== null },
      "5min": { role: "SETUP_CONFIRMATION", direction: m5Direction, status: m5?.status || "UNAVAILABLE", confirmed: m5Direction !== null },
      "1min": { role: "ENTRY_TIMING", trend: trends["1min"], available: m1?.success === true }
    },
    reason: allAligned
      ? "H4 and H1 directional bias, M15 setup, M5 setup confirmation, and M1 entry-timeframe structure are aligned."
      : "All five timeframes must provide valid same-direction confirmation. Missing, neutral, unavailable, or conflicting evidence returns NO TRADE.",
    limitations: [
      "All timeframe candle sets are aligned to the earliest common completed-candle boundary to reduce cross-timeframe look-ahead.",
      "M1 trend alignment is an entry-timeframe filter, not proof of a precise fill price or tick-level execution.",
      "This module does not calculate position size, execution costs, or profitability.",
      "Biquote history windows may leave too few synchronized candles; the module fails closed rather than mixing different decision times."
    ]
  };
  return result;
}

module.exports = {
  analyzeMultiTimeframeConfluence,
  validateTimeframeCandles,
  synchronizeCandles,
  TIMEFRAMES
};
