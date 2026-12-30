function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function validPrice(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function formatTelegramAlert(alert) {
  if (!alert || typeof alert !== "object" || Array.isArray(alert)) {
    return { success: false, status: "INVALID_ALERT", error: "Alert must be an object" };
  }

  if (alert.signal === "NO TRADE") {
    return { success: true, skipped: true, status: "NO_TRADE_SKIPPED", message: null };
  }

  if (!["BUY", "SELL"].includes(alert.signal)) {
    return { success: false, status: "INVALID_SIGNAL", error: "Only BUY or SELL alerts can be formatted" };
  }

  if (typeof alert.symbol !== "string" || !alert.symbol.trim() ||
      typeof alert.interval !== "string" || !alert.interval.trim()) {
    return { success: false, status: "INVALID_MARKET", error: "A symbol and timeframe are required" };
  }

  if (!validPrice(alert.entry) || !validPrice(alert.stopLoss) || !validPrice(alert.takeProfit)) {
    return { success: false, status: "INVALID_PRICES", error: "Entry, stop loss, and take profit must be finite positive numbers" };
  }

  const geometryValid = alert.signal === "BUY"
    ? alert.stopLoss < alert.entry && alert.takeProfit > alert.entry
    : alert.stopLoss > alert.entry && alert.takeProfit < alert.entry;

  if (!geometryValid) {
    return { success: false, status: "INVALID_PRICE_GEOMETRY", error: "Stop loss and take profit do not match the signal direction" };
  }

  const riskReward = Math.abs(alert.takeProfit - alert.entry) /
    Math.abs(alert.entry - alert.stopLoss);
  if (!Number.isFinite(riskReward) || riskReward <= 0) {
    return { success: false, status: "INVALID_RISK_REWARD", error: "Risk-to-reward could not be calculated" };
  }

  const strategy = typeof alert.strategy === "string" && alert.strategy.trim()
    ? alert.strategy.trim() : "Multi-timeframe confluence";
  const confidence = Number.isFinite(alert.confidence)
    ? Math.max(0, Math.min(100, alert.confidence)) : null;
  const asOf = typeof alert.asOfTimestamp === "string" && alert.asOfTimestamp.trim()
    ? alert.asOfTimestamp.trim() : "Not provided";
  const warnings = Array.isArray(alert.warnings)
    ? alert.warnings.filter(item => typeof item === "string" && item.trim()).slice(0, 5)
    : [];

  const lines = [
    "<b>AI SMART TRADER</b>",
    "<b>" + escapeHtml(alert.signal) + " " + escapeHtml(alert.symbol.trim()) + "</b>",
    "Timeframe: " + escapeHtml(alert.interval.trim()),
    "Strategy: " + escapeHtml(strategy),
    "Entry: " + alert.entry,
    "Stop Loss: " + alert.stopLoss,
    "Take Profit: " + alert.takeProfit,
    "Risk/Reward: 1:" + riskReward.toFixed(2),
    "Confidence: " + (confidence === null ? "Not available" : confidence.toFixed(1) + "%"),
    "Signal time: " + escapeHtml(asOf)
  ];

  if (warnings.length) {
    lines.push("<b>Data warnings</b>");
    for (const warning of warnings) lines.push("• " + escapeHtml(warning));
  }

  lines.push("<i>Analysis only — verify broker price, spread, and execution before acting.</i>");
  return { success: true, skipped: false, status: "ALERT_FORMATTED", message: lines.join("\n") };
}

async function sendTelegramAlert(alert, options = {}) {
  const formatted = formatTelegramAlert(alert);
  if (!formatted.success || formatted.skipped) return formatted;

  const token = options.botToken || process.env.TELEGRAM_BOT_TOKEN;
  const chatId = options.chatId || process.env.TELEGRAM_CHAT_ID;
  if (typeof token !== "string" || !token.trim() ||
      typeof chatId !== "string" && typeof chatId !== "number" ||
      String(chatId).trim() === "") {
    return {
      success: false, status: "TELEGRAM_NOT_CONFIGURED",
      error: "Telegram bot credentials are not configured"
    };
  }

  const fetchFunction = options.fetch || globalThis.fetch;
  if (typeof fetchFunction !== "function") {
    return { success: false, status: "TELEGRAM_FETCH_UNAVAILABLE", error: "HTTP fetch is unavailable" };
  }

  try {
    const response = await fetchFunction(
      "https://api.telegram.org/bot" + token.trim() + "/sendMessage",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: String(chatId).trim(),
          text: formatted.message,
          parse_mode: "HTML",
          disable_web_page_preview: true
        }),
        signal: options.signal || AbortSignal.timeout(10000)
      }
    );

    let body;
    try {
      body = await response.json();
    } catch {
      return { success: false, status: "TELEGRAM_INVALID_RESPONSE", error: "Telegram returned an unreadable response" };
    }

    if (!response.ok || body?.ok !== true) {
      return {
        success: false,
        status: "TELEGRAM_SEND_FAILED",
        error: typeof body?.description === "string"
          ? body.description : "Telegram rejected the alert"
      };
    }

    return {
      success: true,
      status: "TELEGRAM_ALERT_SENT",
      messageId: body.result?.message_id ?? null,
      chatId: String(chatId).trim()
    };
  } catch (error) {
    return {
      success: false,
      status: "TELEGRAM_REQUEST_FAILED",
      error: error?.name === "TimeoutError"
        ? "Telegram request timed out" : "Telegram request failed"
    };
  }
}


const TELEGRAM_TEST_MESSAGE = [
  "<b>AI SMART TRADER</b>",
  "<b>SYSTEM TEST SUCCESSFUL</b>",
  "Telegram connection verified.",
  "This is a test notification, not a trading signal."
].join("\\n");

async function sendTelegramTestMessage(options = {}) {
  const token = options.botToken || process.env.TELEGRAM_BOT_TOKEN;
  const chatId = options.chatId || process.env.TELEGRAM_CHAT_ID;
  if (typeof token !== "string" || !token.trim() ||
      typeof chatId !== "string" && typeof chatId !== "number" ||
      String(chatId).trim() === "") {
    return {
      success: false, status: "TELEGRAM_NOT_CONFIGURED",
      error: "Telegram bot credentials are not configured"
    };
  }

  const fetchFunction = options.fetch || globalThis.fetch;
  if (typeof fetchFunction !== "function") {
    return { success: false, status: "TELEGRAM_FETCH_UNAVAILABLE", error: "HTTP fetch is unavailable" };
  }

  try {
    const response = await fetchFunction(
      "https://api.telegram.org/bot" + token.trim() + "/sendMessage",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chat_id: String(chatId).trim(),
          text: TELEGRAM_TEST_MESSAGE,
          parse_mode: "HTML",
          disable_web_page_preview: true
        }),
        signal: options.signal || AbortSignal.timeout(10000)
      }
    );

    let body;
    try {
      body = await response.json();
    } catch {
      return { success: false, status: "TELEGRAM_INVALID_RESPONSE", error: "Telegram returned an unreadable response" };
    }

    if (!response.ok || body?.ok !== true) {
      return {
        success: false, status: "TELEGRAM_SEND_FAILED",
        error: typeof body?.description === "string"
          ? body.description : "Telegram rejected the test notification"
      };
    }

    return {
      success: true, status: "TELEGRAM_TEST_SENT",
      messageId: body.result?.message_id ?? null,
      chatId: String(chatId).trim()
    };
  } catch (error) {
    return {
      success: false, status: "TELEGRAM_REQUEST_FAILED",
      error: error?.name === "TimeoutError"
        ? "Telegram request timed out" : "Telegram request failed"
    };
  }
}

module.exports = { formatTelegramAlert, sendTelegramAlert, sendTelegramTestMessage };
