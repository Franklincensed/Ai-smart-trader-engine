const assert = require("assert");
const { formatTelegramAlert, sendTelegramAlert } = require("../lib/telegram-alerts");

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

// TEST 1: A valid BUY alert includes validated prices, calculated RR, and the key signal context.
{
  const result = formatTelegramAlert(validAlert());
  assert.strictEqual(result.success, true);
  assert.strictEqual(result.status, "ALERT_FORMATTED");
  assert.match(result.message, /BUY XAU\/USD/);
  assert.match(result.message, /Risk\/Reward: 1:2\.00/);
  assert.match(result.message, /87\.5%/);
  assert.match(result.message, /Broker spread may differ/);
  console.log("Test 1 passed");
}

// TEST 2: A valid SELL alert uses the same risk/reward calculation and directional price validation.
{
  const result = formatTelegramAlert(validAlert({
    signal: "SELL", entry: 2000, stopLoss: 2010, takeProfit: 1970
  }));
  assert.strictEqual(result.success, true);
  assert.match(result.message, /SELL XAU\/USD/);
  assert.match(result.message, /Risk\/Reward: 1:3\.00/);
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
  sendTelegramAlert(validAlert(), {
    botToken: "", chatId: "", fetch: async () => { calls++; }
  }).then(result => {
    assert.strictEqual(result.success, false);
    assert.strictEqual(result.status, "TELEGRAM_NOT_CONFIGURED");
    assert.strictEqual(calls, 0);
    console.log("Test 5 passed");
  }).catch(error => {
    console.error(error);
    process.exitCode = 1;
  });
}
