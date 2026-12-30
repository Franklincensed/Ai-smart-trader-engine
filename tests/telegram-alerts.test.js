const assert = require("assert");
const { formatTelegramAlert, sendTelegramAlert, sendTelegramTestMessage } = require("../lib/telegram-alerts");

function validAlert(overrides = {}) {
  return {
    signal: "BUY", symbol: "XAU/USD", interval: "1min",
    strategy: "Five-timeframe confluence", entry: 2000,
    stopLoss: 1990, takeProfit: 2020,
    confidence: 87.5, asOfTimestamp: "2026-12-30T12:00:00.000Z",
    warnings: ["Broker spread may differ"],
    ...overrides
  };
}

(async () => {
  // TEST 1: A valid BUY alert includes validated prices, calculated RR, and the key signal context.
  {
    const result = formatTelegramAlert(validAlert());
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.status, "ALERT_FORMATTED");
    assert.ok(result.message.includes("BUY XAU/USD"));
    assert.ok(result.message.includes("Risk/Reward: 1:2.00"));
    assert.ok(result.message.includes("87.5%"));
    assert.ok(result.message.includes("Broker spread may differ"));
    console.log("Test 1 passed");
  }

  // TEST 2: A valid SELL alert uses the same risk/reward calculation and directional price validation.
  {
    const result = formatTelegramAlert(validAlert({
      signal: "SELL", entry: 2000, stopLoss: 2010, takeProfit: 1970
    }));
    assert.strictEqual(result.success, true);
    assert.ok(result.message.includes("SELL XAU/USD"));
    assert.ok(result.message.includes("Risk/Reward: 1:3.00"));
    console.log("Test 2 passed");
  }

  // TEST 3: NO TRADE is deliberately skipped and never produces a notification body.
  {
    const result = formatTelegramAlert(validAlert({ signal: "NO TRADE" }));
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.skipped, true);
    assert.strictEqual(result.message, null);
    console.log("Test 3 passed");
  }

  // TEST 4: Invalid signal direction and inconsistent stop/target geometry fail closed.
  {
    assert.strictEqual(formatTelegramAlert(validAlert({ signal: "HOLD" })).status, "INVALID_SIGNAL");
    assert.strictEqual(formatTelegramAlert(validAlert({ stopLoss: 2005 })).status, "INVALID_PRICE_GEOMETRY");
    assert.strictEqual(formatTelegramAlert(validAlert({ signal: "SELL", stopLoss: 1990, takeProfit: 2020 })).status, "INVALID_PRICE_GEOMETRY");
    console.log("Test 4 passed");
  }

  // TEST 5: Telegram credentials are required before any network request is attempted.
  {
    let calls = 0;
    const result = await sendTelegramAlert(validAlert(), {
      botToken: "", chatId: "", fetch: async () => { calls++; }
    });
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.status, "TELEGRAM_NOT_CONFIGURED");
    assert.strictEqual(calls, 0);
    console.log("Test 5 passed");
  }

  // TEST 6: A successful Telegram API response sends the formatted message and returns its message ID.
  {
    let requestUrl = "";
    let requestOptions = null;
    const result = await sendTelegramAlert(validAlert(), {
      botToken: "test-token", chatId: "12345",
      fetch: async (url, options) => {
        requestUrl = url;
        requestOptions = options;
        return { ok: true, json: async () => ({ ok: true, result: { message_id: 77 } }) };
      }
    });
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.status, "TELEGRAM_ALERT_SENT");
    assert.strictEqual(result.messageId, 77);
    assert.ok(requestUrl.endsWith("/sendMessage"));
    const body = JSON.parse(requestOptions.body);
    assert.strictEqual(body.chat_id, "12345");
    assert.strictEqual(body.parse_mode, "HTML");
    assert.ok(body.text.includes("BUY XAU"));
    console.log("Test 6 passed");
  }

  // TEST 7: Telegram API rejection is reported as a send failure without exposing the bot token.
  {
    const result = await sendTelegramAlert(validAlert(), {
      botToken: "private-test-token", chatId: "12345",
      fetch: async () => ({
        ok: false, json: async () => ({ ok: false, description: "Chat not found" })
      })
    });
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.status, "TELEGRAM_SEND_FAILED");
    assert.ok(result.error.includes("Chat not found"));
    assert.ok(!JSON.stringify(result).includes("private-test-token"));
    console.log("Test 7 passed");
  }

  // TEST 8: User-controlled text is HTML-escaped and confidence is bounded to 0–100.
  {
    const result = formatTelegramAlert(validAlert({
      strategy: "<script>alert('x')</script>", confidence: 150,
      warnings: ["<b>unsafe</b> & untrusted"]
    }));
    assert.strictEqual(result.success, true);
    assert.ok(result.message.includes("&lt;script&gt;"));
    assert.ok(result.message.includes("100.0%"));
    assert.ok(result.message.includes("&lt;b&gt;unsafe&lt;/b&gt; &amp; untrusted"));
    assert.ok(!result.message.includes("<script>"));
    console.log("Test 8 passed");
  }

  // TEST 9: Missing market fields and non-finite or non-positive prices are rejected.
  {
    assert.strictEqual(formatTelegramAlert(validAlert({ symbol: "" })).status, "INVALID_MARKET");
    assert.strictEqual(formatTelegramAlert(validAlert({ entry: Infinity })).status, "INVALID_PRICES");
    assert.strictEqual(formatTelegramAlert(validAlert({ takeProfit: 0 })).status, "INVALID_PRICES");
    console.log("Test 9 passed");
  }

  // TEST 10: Network exceptions return a safe failure without leaking transport details.
  {
    const result = await sendTelegramAlert(validAlert(), {
      botToken: "secret-token", chatId: "12345",
      fetch: async () => { throw new Error("private network detail"); }
    });
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.status, "TELEGRAM_REQUEST_FAILED");
    assert.ok(!JSON.stringify(result).includes("private network detail"));
    assert.ok(!JSON.stringify(result).includes("secret-token"));
    console.log("Test 10 passed");
  }
  // TEST 11: The dedicated test sender sends only a fixed non-trading notification.
  {
    let requestOptions = null;
    const result = await sendTelegramTestMessage({
      botToken: "test-token", chatId: "12345",
      fetch: async (url, options) => {
        requestOptions = options;
        assert.ok(url.endsWith("/sendMessage"));
        return { ok: true, json: async () => ({ ok: true, result: { message_id: 88 } }) };
      }
    });
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.status, "TELEGRAM_TEST_SENT");
    assert.strictEqual(result.messageId, 88);
    const body = JSON.parse(requestOptions.body);
    assert.strictEqual(body.chat_id, "12345");
    assert.ok(body.text.includes("SYSTEM TEST SUCCESSFUL"));
    assert.ok(body.text.includes("not a trading signal"));
    assert.ok(!body.text.includes("BUY"));
    assert.ok(!body.text.includes("SELL"));
    console.log("Test 11 passed");
  }

  // TEST 12: The dedicated test sender fails closed when Telegram credentials are missing.
  {
    let calls = 0;
    const result = await sendTelegramTestMessage({
      botToken: "", chatId: "", fetch: async () => { calls++; }
    });
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.status, "TELEGRAM_NOT_CONFIGURED");
    assert.strictEqual(calls, 0);
    console.log("Test 12 passed");
  }

})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
