const crypto = require("crypto");

const DEFAULT_SYMBOLS = [
  "XAU/USD", "EUR/USD", "GBP/USD", "USD/JPY",
  "AUD/USD", "USD/CAD", "USD/CHF", "NZD/USD",
  "EUR/JPY", "GBP/JPY", "BTC/USD", "ETH/USD"
];

function isPositivePrice(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function validateScanPayload(payload, symbol) {
  if (!payload || typeof payload !== "object" || payload.success !== true ||
      payload.signal !== "BUY" && payload.signal !== "SELL" ||
      payload.symbol !== symbol || !payload.precisionEntry ||
      payload.precisionEntry.success !== true ||
      payload.precisionEntry.signal !== payload.signal) {
    return { success: false, reason: "NO_CONFIRMED_ENTRY" };
  }

  const entry = payload.precisionEntry;
  if (![entry.entry, entry.stopLoss, entry.takeProfit].every(isPositivePrice)) {
    return { success: false, reason: "INVALID_ENTRY_PRICES" };
  }

  const geometryValid = payload.signal === "BUY"
    ? entry.stopLoss < entry.entry && entry.takeProfit > entry.entry
    : entry.stopLoss > entry.entry && entry.takeProfit < entry.entry;
  if (!geometryValid) return { success: false, reason: "INVALID_PRICE_GEOMETRY" };

  if (typeof payload.asOfTimestamp !== "string" ||
      !Number.isFinite(Date.parse(payload.asOfTimestamp))) {
    return { success: false, reason: "INVALID_ANALYSIS_TIMESTAMP" };
  }

  const required = ["4h", "1h", "15min", "5min", "1min"];
  const quality = payload.dataQuality;
  for (const timeframe of required) {
    const item = quality?.[timeframe];
    if (!item || item.providerStatus !== 200 || item.freshness !== "FRESH" ||
        item.hasMissingCandles !== false || !Number.isInteger(item.completedCandles) ||
        item.completedCandles < 15) {
      return { success: false, reason: "TIMEFRAME_DATA_QUALITY_FAILED", timeframe };
    }
  }

  return { success: true, entry };
}

function createAlertKey(symbol, signal, entry) {
  const identity = {
    symbol,
    signal,
    sweep: entry.sweep || null,
    structureEvent: entry.structureEvent || null,
    poi: entry.poi || null
  };
  return crypto.createHash("sha256").update(JSON.stringify(identity)).digest("hex");
}

function createTelegramAlert(payload, entry) {
  const warnings = [
    "Automated analysis only; verify broker pricing and spread.",
    "Candle-close entry is not a guaranteed executable fill.",
    "Position sizing and account-specific risk are not calculated."
  ];
  return {
    signal: payload.signal,
    symbol: payload.symbol,
    interval: "1min",
    strategy: "H4/H1/M15/M5/M1 confluence with M1 precision entry",
    entry: entry.entry,
    stopLoss: entry.stopLoss,
    takeProfit: entry.takeProfit,
    confidence: null,
    asOfTimestamp: payload.asOfTimestamp,
    warnings
  };
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function runWorker() {
    while (true) {
      const index = nextIndex++;
      if (index >= items.length) return;
      try {
        results[index] = await worker(items[index], index);
      } catch (error) {
        results[index] = {
          success: false,
          status: "SCAN_ERROR",
          symbol: items[index],
          error: error?.message || "Unexpected scan error"
        };
      }
    }
  }
  const workers = Array.from(
    { length: Math.min(concurrency, items.length) },
    () => runWorker()
  );
  await Promise.all(workers);
  return results;
}

async function scanMarkets(options = {}) {
  const endpoint = options.endpoint;
  const webhookSecret = options.webhookSecret;
  const fetchFunction = options.fetch || globalThis.fetch;
  const symbols = options.symbols || DEFAULT_SYMBOLS;
  const state = options.state || {};
  const seen = new Set(Array.isArray(state.seenAlertKeys) ? state.seenAlertKeys : []);
  const concurrency = options.concurrency === undefined ? 2 : options.concurrency;

  if (typeof endpoint !== "string" || !endpoint.trim()) {
    return { success: false, error: "A deployed market-data API URL is required", results: [] };
  }
  if (typeof webhookSecret !== "string" || !webhookSecret.trim()) {
    return { success: false, error: "A Telegram webhook secret is required", results: [] };
  }
  if (typeof fetchFunction !== "function" || !Array.isArray(symbols) ||
      symbols.length === 0 || symbols.some(symbol => typeof symbol !== "string" || !symbol.trim()) ||
      !Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4) {
    return { success: false, error: "Invalid scanner configuration", results: [] };
  }

  let endpointUrl;
  try {
    endpointUrl = new URL(endpoint);
  } catch {
    return { success: false, error: "The market-data API URL is invalid", results: [] };
  }
  if (endpointUrl.protocol !== "https:") {
    return { success: false, error: "The market-data API must use HTTPS", results: [] };
  }

  const results = await mapWithConcurrency(symbols, concurrency, async symbol => {
    const scanUrl = new URL(endpointUrl.toString());
    scanUrl.searchParams.set("mode", "multi-timeframe-confluence");
    scanUrl.searchParams.set("symbol", symbol);

    let response;
    try {
      response = await fetchFunction(scanUrl.toString(), {
        method: "GET",
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(55000)
      });
    } catch {
      return { success: false, symbol, status: "MARKET_SCAN_REQUEST_FAILED" };
    }

    let payload;
    try {
      payload = await response.json();
    } catch {
      return { success: false, symbol, status: "INVALID_MARKET_API_RESPONSE" };
    }
    if (!response.ok) {
      return { success: false, symbol, status: "MARKET_SCAN_HTTP_ERROR", httpStatus: response.status };
    }

    const validated = validateScanPayload(payload, symbol);
    if (!validated.success) {
      return {
        success: true,
        symbol,
        status: validated.reason === "NO_CONFIRMED_ENTRY" ? "NO_TRADE" : "REJECTED_DATA_OR_ENTRY",
        reason: validated.reason,
        timeframe: validated.timeframe || null
      };
    }

    const alertKey = createAlertKey(symbol, payload.signal, validated.entry);
    if (seen.has(alertKey)) {
      return { success: true, symbol, status: "DUPLICATE_ALERT_SUPPRESSED" };
    }

    const alert = createTelegramAlert(payload, validated.entry);
    let delivery;
    try {
      delivery = await fetchFunction(endpointUrl.toString(), {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer " + webhookSecret
        },
        body: JSON.stringify({ mode: "telegram-alert", alert }),
        signal: AbortSignal.timeout(15000)
      });
    } catch {
      return { success: false, symbol, status: "TELEGRAM_WEBHOOK_REQUEST_FAILED" };
    }

    let deliveryBody;
    try {
      deliveryBody = await delivery.json();
    } catch {
      return { success: false, symbol, status: "TELEGRAM_WEBHOOK_INVALID_RESPONSE" };
    }
    if (!delivery.ok || deliveryBody?.success !== true) {
      return {
        success: false,
        symbol,
        status: "TELEGRAM_DELIVERY_FAILED",
        httpStatus: delivery.status,
        error: deliveryBody?.error || deliveryBody?.status || "Telegram delivery failed"
      };
    }

    seen.add(alertKey);
    return {
      success: true,
      symbol,
      status: "ALERT_SENT",
      signal: payload.signal,
      messageId: deliveryBody.messageId ?? null,
      asOfTimestamp: payload.asOfTimestamp
    };
  });

  const seenAlertKeys = Array.from(seen).slice(-1000);
  const sent = results.filter(result => result.status === "ALERT_SENT").length;
  const failed = results.filter(result => result.success !== true).length;
  return {
    success: failed === 0,
    scanned: results.length,
    alertsSent: sent,
    failures: failed,
    results,
    state: { seenAlertKeys }
  };
}

module.exports = {
  DEFAULT_SYMBOLS,
  validateScanPayload,
  createAlertKey,
  createTelegramAlert,
  mapWithConcurrency,
  scanMarkets
};
