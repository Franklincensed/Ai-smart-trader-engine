const assert = require("assert");
const Module = require("module");

const state = {
  sent: [], testSent: 0,
  result: { success: true, status: "TELEGRAM_ALERT_SENT", messageId: 42 },
  testResult: { success: true, status: "TELEGRAM_TEST_SENT", messageId: 77 }
};
const originalLoad = Module._load;
Module._load = function(request, parent, isMain) {
  if (request === "../lib/telegram-alerts") {
    return {
      sendTelegramAlert: async alert => {
        state.sent.push(alert);
        return state.result;
      },
      sendTelegramTestMessage: async () => {
        state.testSent++;
        return state.testResult;
      }
    };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const apiPath = require.resolve("../api/market-data");
delete require.cache[apiPath];
const handler = require("../api/market-data");
Module._load = originalLoad;

function response() {
  return {
    statusCode: null, body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}
const originalSecret = process.env.TELEGRAM_ALERT_WEBHOOK_SECRET;

(async () => {
  process.env.TELEGRAM_ALERT_WEBHOOK_SECRET = "test-webhook-secret";

  // TEST 1: A valid bearer secret authorizes a POST alert and forwards only the alert payload.
  {
    state.sent = [];
    state.result = { success: true, status: "TELEGRAM_ALERT_SENT", messageId: 42 };
    const res = response();
    const alert = { signal: "BUY", symbol: "XAU/USD" };
    await handler({
      method: "POST",
      headers: { authorization: "Bearer test-webhook-secret" },
      body: { mode: "telegram-alert", alert },
      query: {}
    }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "TELEGRAM_ALERT_SENT");
    assert.strictEqual(state.sent.length, 1);
    assert.strictEqual(state.sent[0], alert);
    console.log("Test 1 passed");
  }

  // TEST 2: Missing authorization is rejected without invoking the Telegram sender.
  {
    state.sent = [];
    const res = response();
    await handler({ method: "POST", headers: {}, body: { mode: "telegram-alert", alert: {} }, query: {} }, res);
    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(state.sent.length, 0);
    console.log("Test 2 passed");
  }

  // TEST 3: Incorrect bearer secrets are rejected without invoking the Telegram sender.
  {
    state.sent = [];
    const res = response();
    await handler({
      method: "POST",
      headers: { authorization: "Bearer incorrect-secret" },
      body: { mode: "telegram-alert", alert: {} },
      query: {}
    }, res);
    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(state.sent.length, 0);
    console.log("Test 3 passed");
  }

  // TEST 4: The webhook secret must be configured before any alert can be sent.
  {
    delete process.env.TELEGRAM_ALERT_WEBHOOK_SECRET;
    state.sent = [];
    const res = response();
    await handler({
      method: "POST",
      headers: { authorization: "Bearer test-webhook-secret" },
      body: { mode: "telegram-alert", alert: {} },
      query: {}
    }, res);
    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(state.sent.length, 0);
    process.env.TELEGRAM_ALERT_WEBHOOK_SECRET = "test-webhook-secret";
    console.log("Test 4 passed");
  }

  // TEST 5: A Telegram delivery failure is surfaced without claiming the alert was sent.
  {
    state.sent = [];
    state.result = { success: false, status: "TELEGRAM_SEND_FAILED", error: "Telegram rejected alert" };
    const res = response();
    await handler({
      method: "POST",
      headers: { authorization: "Bearer test-webhook-secret" },
      body: { mode: "telegram-alert", alert: { signal: "BUY" } },
      query: {}
    }, res);
    assert.strictEqual(res.statusCode, 502);
    assert.strictEqual(res.body.success, false);
    assert.strictEqual(res.body.status, "TELEGRAM_SEND_FAILED");
    console.log("Test 5 passed");
  }

  // TEST 6: Unrelated POST requests are not accepted by this alert-only POST interface.
  {
    const res = response();
    await handler({ method: "POST", headers: {}, body: { mode: "other" }, query: {} }, res);
    assert.strictEqual(res.statusCode, 405);
    console.log("Test 6 passed");
  }

  // TEST 8: A valid bearer secret sends the fixed Telegram test notification.
  {
    state.testSent = 0;
    state.sent = [];
    const res = response();
    await handler({
      method: "POST",
      headers: { authorization: "Bearer test-webhook-secret" },
      body: { mode: "telegram-test", message: "must not control the message" },
      query: {}
    }, res);
    assert.strictEqual(res.statusCode, 200);
    assert.strictEqual(res.body.status, "TELEGRAM_TEST_SENT");
    assert.strictEqual(state.testSent, 1);
    assert.strictEqual(state.sent.length, 0);
    console.log("Test 8 passed");
  }

  // TEST 9: The Telegram test endpoint rejects missing authorization.
  {
    state.testSent = 0;
    const res = response();
    await handler({
      method: "POST", headers: {},
      body: { mode: "telegram-test" }, query: {}
    }, res);
    assert.strictEqual(res.statusCode, 401);
    assert.strictEqual(state.testSent, 0);
    console.log("Test 9 passed");
  }

  // TEST 7: Existing GET market-data requests remain supported.
  {
    const res = response();
    await handler({ method: "GET", headers: {}, query: { mode: "unknown" } }, res);
    assert.strictEqual(res.statusCode, 400);
    console.log("Test 7 passed");
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => {
  if (originalSecret === undefined) delete process.env.TELEGRAM_ALERT_WEBHOOK_SECRET;
  else process.env.TELEGRAM_ALERT_WEBHOOK_SECRET = originalSecret;
});
