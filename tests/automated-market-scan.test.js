const assert = require("assert");
const {
  validateScanPayload,
  createAlertKey,
  scanMarkets
} = require("../lib/automated-market-scan");

function validPayload(symbol = "XAU/USD", overrides = {}) {
  const dataQuality = {};
  for (const timeframe of ["4h", "1h", "15min", "5min", "1min"]) {
    dataQuality[timeframe] = {
      providerStatus: 200,
      freshness: "FRESH",
      hasMissingCandles: false,
      completedCandles: 30
    };
  }
  return {
    success: true,
    signal: "BUY",
    symbol,
    asOfTimestamp: "2026-12-30T12:00:00.000Z",
    dataQuality,
    precisionEntry: {
      success: true, signal: "BUY", entry: 2000,
      stopLoss: 1990, takeProfit: 2020,
      sweep: { type: "BULLISH_SSL_SWEEP", sweepLow: 1988 },
      structureEvent: "BULLISH_CHOCH",
      poi: { top: 2001, bottom: 1998, midpoint: 1999.5 }
    },
    ...overrides
  };
}

function jsonResponse(body, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

(async () => {
  // TEST 1: A BUY signal is accepted only when all five timeframes have fresh, gap-free data and valid M1 prices.
  {
    const result = validateScanPayload(validPayload(), "XAU/USD");
    assert.strictEqual(result.success, true);
    assert.strictEqual(result.entry.entry, 2000);
    assert.strictEqual(validateScanPayload(validPayload("EUR/USD"), "XAU/USD").success, false);
    console.log("Test 1 passed");
  }

  // TEST 2: Stale, missing, or incomplete timeframe data fails closed before a Telegram alert can be sent.
  {
    const stale = validPayload();
    stale.dataQuality["15min"].freshness = "STALE";
    assert.strictEqual(validateScanPayload(stale, "XAU/USD").reason, "TIMEFRAME_DATA_QUALITY_FAILED");
    const gap = validPayload();
    gap.dataQuality["1h"].hasMissingCandles = true;
    assert.strictEqual(validateScanPayload(gap, "XAU/USD").success, false);
    const noTrade = validPayload("XAU/USD", { signal: "NO TRADE" });
    assert.strictEqual(validateScanPayload(noTrade, "XAU/USD").reason, "NO_CONFIRMED_ENTRY");
    console.log("Test 2 passed");
  }

  // TEST 3: A confirmed setup is delivered once and its identity is suppressed on the next scan.
  {
    let calls = 0;
    const state = { seenAlertKeys: [] };
    const fetch = async (url, options) => {
      calls++;
      if (options.method === "GET") return jsonResponse(validPayload());
      return jsonResponse({ success: true, status: "TELEGRAM_ALERT_SENT", messageId: 77 });
    };
    const first = await scanMarkets({
      endpoint: "https://example.vercel.app/api/market-data",
      webhookSecret: "secret", symbols: ["XAU/USD"], state, fetch
    });
    assert.strictEqual(first.alertsSent, 1);
    assert.strictEqual(first.results[0].status, "ALERT_SENT");
    const second = await scanMarkets({
      endpoint: "https://example.vercel.app/api/market-data",
      webhookSecret: "secret", symbols: ["XAU/USD"],
      state: first.state, fetch
    });
    assert.strictEqual(second.alertsSent, 0);
    assert.strictEqual(second.results[0].status, "DUPLICATE_ALERT_SUPPRESSED");
    assert.strictEqual(calls, 3);
    console.log("Test 3 passed");
  }

  // TEST 4: Failed Telegram delivery is not recorded as sent, allowing a later retry.
  {
    let posts = 0;
    const fetch = async (url, options) => {
      if (options.method === "GET") return jsonResponse(validPayload());
      posts++;
      return jsonResponse({ success: false, error: "Rejected" }, 502);
    };
    const result = await scanMarkets({
      endpoint: "https://example.vercel.app/api/market-data",
      webhookSecret: "secret", symbols: ["XAU/USD"], state: {}, fetch
    });
    assert.strictEqual(result.results[0].status, "TELEGRAM_DELIVERY_FAILED");
    assert.strictEqual(result.state.seenAlertKeys.length, 0);
    assert.strictEqual(posts, 1);
    console.log("Test 4 passed");
  }

  // TEST 5: Scanner rejects non-HTTPS endpoints and missing credentials without making requests.
  {
    let calls = 0;
    const fetch = async () => { calls++; };
    const insecure = await scanMarkets({
      endpoint: "http://example.com/api/market-data",
      webhookSecret: "secret", symbols: ["XAU/USD"], fetch
    });
    const missingSecret = await scanMarkets({
      endpoint: "https://example.com/api/market-data",
      webhookSecret: "", symbols: ["XAU/USD"], fetch
    });
    assert.strictEqual(insecure.success, false);
    assert.strictEqual(missingSecret.success, false);
    assert.strictEqual(calls, 0);
    console.log("Test 5 passed");
  }

  // TEST 6: A confirmed BUY setup reaches the protected webhook with the correct alert fields.
  {
    const requests = [];
    const fetch = async (url, options) => {
      requests.push({ url, options });
      if (options.method === "GET") return jsonResponse(validPayload());
      return jsonResponse({ success: true, status: "TELEGRAM_ALERT_SENT", messageId: 101 });
    };
    const result = await scanMarkets({
      endpoint: "https://example.vercel.app/api/market-data",
      webhookSecret: "test-secret", symbols: ["XAU/USD"], state: {}, fetch
    });
    assert.strictEqual(result.alertsSent, 1);
    assert.strictEqual(requests.length, 2);
    const post = requests.find(item => item.options.method === "POST");
    assert.ok(post);
    assert.strictEqual(post.options.headers.authorization, "Bearer test-secret");
    const body = JSON.parse(post.options.body);
    assert.strictEqual(body.mode, "telegram-alert");
    assert.strictEqual(body.alert.signal, "BUY");
    assert.strictEqual(body.alert.symbol, "XAU/USD");
    assert.strictEqual(body.alert.interval, "1min");
    assert.strictEqual(body.alert.entry, 2000);
    assert.strictEqual(body.alert.stopLoss, 1990);
    assert.strictEqual(body.alert.takeProfit, 2020);
    assert.strictEqual(body.alert.asOfTimestamp, "2026-12-30T12:00:00.000Z");
    console.log("Test 6 passed");
  }

  // TEST 7: A confirmed SELL setup is delivered with correctly oriented stop-loss and take-profit values.
  {
    const sellPayload = validPayload("XAU/USD", {
      signal: "SELL",
      precisionEntry: {
        ...validPayload().precisionEntry,
        signal: "SELL", entry: 2000, stopLoss: 2010, takeProfit: 1970
      }
    });
    let postedAlert = null;
    const fetch = async (url, options) => {
      if (options.method === "GET") return jsonResponse(sellPayload);
      postedAlert = JSON.parse(options.body).alert;
      return jsonResponse({ success: true, status: "TELEGRAM_ALERT_SENT", messageId: 102 });
    };
    const result = await scanMarkets({
      endpoint: "https://example.vercel.app/api/market-data",
      webhookSecret: "test-secret", symbols: ["XAU/USD"], state: {}, fetch
    });
    assert.strictEqual(result.alertsSent, 1);
    assert.strictEqual(postedAlert.signal, "SELL");
    assert.strictEqual(postedAlert.entry, 2000);
    assert.strictEqual(postedAlert.stopLoss, 2010);
    assert.strictEqual(postedAlert.takeProfit, 1970);
    console.log("Test 7 passed");
  }

  // TEST 8: Invalid entry, stop-loss, or take-profit values are rejected before webhook delivery.
  {
    const invalidPayloads = [
      validPayload("XAU/USD", {
        precisionEntry: { ...validPayload().precisionEntry, entry: 0 }
      }),
      validPayload("XAU/USD", {
        precisionEntry: { ...validPayload().precisionEntry, stopLoss: 2005 }
      }),
      validPayload("XAU/USD", {
        precisionEntry: { ...validPayload().precisionEntry, takeProfit: 1995 }
      })
    ];
    for (const payload of invalidPayloads) {
      let posts = 0;
      const fetch = async (url, options) => {
        if (options.method === "GET") return jsonResponse(payload);
        posts++;
        return jsonResponse({ success: true, status: "TELEGRAM_ALERT_SENT" });
      };
      const result = await scanMarkets({
        endpoint: "https://example.vercel.app/api/market-data",
        webhookSecret: "test-secret", symbols: ["XAU/USD"], state: {}, fetch
      });
      assert.strictEqual(result.alertsSent, 0);
      assert.strictEqual(result.results[0].status, "REJECTED_DATA_OR_ENTRY");
      assert.strictEqual(posts, 0);
    }
    console.log("Test 8 passed");
  }

  // TEST 9: Stale or gap-affected timeframe data never reaches the Telegram webhook.
  {
    const badPayloads = [];
    const stale = validPayload();
    stale.dataQuality["5min"].freshness = "STALE";
    badPayloads.push(stale);
    const gap = validPayload();
    gap.dataQuality["4h"].hasMissingCandles = true;
    badPayloads.push(gap);
    for (const payload of badPayloads) {
      let posts = 0;
      const fetch = async (url, options) => {
        if (options.method === "GET") return jsonResponse(payload);
        posts++;
        return jsonResponse({ success: true, status: "TELEGRAM_ALERT_SENT" });
      };
      const result = await scanMarkets({
        endpoint: "https://example.vercel.app/api/market-data",
        webhookSecret: "test-secret", symbols: ["XAU/USD"], state: {}, fetch
      });
      assert.strictEqual(result.alertsSent, 0);
      assert.strictEqual(result.results[0].status, "REJECTED_DATA_OR_ENTRY");
      assert.strictEqual(posts, 0);
    }
    console.log("Test 9 passed");
  }

  // TEST 10: A mismatched M1 direction or invalid analysis timestamp is rejected before delivery.
  {
    const mismatched = validPayload("XAU/USD", {
      precisionEntry: { ...validPayload().precisionEntry, signal: "SELL" }
    });
    const invalidTimestamp = validPayload("XAU/USD", { asOfTimestamp: "not-a-date" });
    for (const [payload, expectedStatus] of [
      [mismatched, "NO_TRADE"],
      [invalidTimestamp, "REJECTED_DATA_OR_ENTRY"]
    ]) {
      let posts = 0;
      const fetch = async (url, options) => {
        if (options.method === "GET") return jsonResponse(payload);
        posts++;
        return jsonResponse({ success: true, status: "TELEGRAM_ALERT_SENT" });
      };
      const result = await scanMarkets({
        endpoint: "https://example.vercel.app/api/market-data",
        webhookSecret: "test-secret", symbols: ["XAU/USD"], state: {}, fetch
      });
      assert.strictEqual(result.alertsSent, 0);
      assert.strictEqual(result.results[0].status, expectedStatus);
      assert.strictEqual(posts, 0);
    }
    console.log("Test 10 passed");
  }

})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
