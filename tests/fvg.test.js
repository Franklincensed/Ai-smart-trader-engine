const assert = require("node:assert/strict");
const { analyzeFVG } = require("../lib/fvg");

let passed = 0;

function test(name, fn) {
  fn();
  passed++;
  console.log("PASS", passed, "-", name);
}

function validCandles() {
  return [
    { open: 100, high: 102, low: 99, close: 101 },
    { open: 101, high: 103, low: 100, close: 102 },
    { open: 102, high: 104, low: 101, close: 103 },
    { open: 103, high: 105, low: 102, close: 104 },
    { open: 104, high: 106, low: 103, close: 105 }
  ];
}

test("1. accepts the minimum five valid candles", () => {
  const result = analyzeFVG(validCandles());
  assert.equal(result.success, true);
  assert.equal(result.status, "ANALYZED");
  assert.equal(result.statistics.candlesAnalyzed, 5);
});

test("2. accepts more than the minimum number of valid candles", () => {
  const candles = validCandles();
  candles.push({ open: 105, high: 107, low: 104, close: 106 });
  const result = analyzeFVG(candles);
  assert.equal(result.success, true);
  assert.equal(result.statistics.candlesAnalyzed, 6);
});

test("3. rejects a non-array input without throwing", () => {
  for (const input of [null, undefined, {}, "candles", 5]) {
    assert.doesNotThrow(() => analyzeFVG(input));
    assert.equal(analyzeFVG(input).success, false);
  }
});

test("4. rejects fewer than five candles", () => {
  assert.equal(analyzeFVG(validCandles().slice(0, 4)).success, false);
});

test("5. rejects a null candle without throwing", () => {
  const candles = validCandles();
  candles[2] = null;
  assert.doesNotThrow(() => analyzeFVG(candles));
  assert.equal(analyzeFVG(candles).success, false);
});

test("6. rejects undefined candles", () => {
  const candles = validCandles();
  candles[2] = undefined;
  assert.equal(analyzeFVG(candles).success, false);
});

test("7. rejects array-valued candle entries", () => {
  const candles = validCandles();
  candles[2] = [102, 104, 101, 103];
  assert.equal(analyzeFVG(candles).success, false);
});

test("8. rejects primitive candle entries", () => {
  for (const value of ["candle", 10, true]) {
    const candles = validCandles();
    candles[2] = value;
    assert.equal(analyzeFVG(candles).success, false);
  }
});

test("9. rejects numeric strings rather than coercing market prices", () => {
  const candles = validCandles();
  candles[2].open = "102";
  assert.equal(analyzeFVG(candles).success, false);
});

test("10. rejects NaN and infinite OHLC values", () => {
  for (const value of [NaN, Infinity, -Infinity]) {
    const candles = validCandles();
    candles[2].close = value;
    assert.equal(analyzeFVG(candles).success, false);
  }
});

test("11. rejects zero and negative OHLC prices", () => {
  for (const value of [0, -1]) {
    const candles = validCandles();
    candles[2].open = value;
    assert.equal(analyzeFVG(candles).success, false);
  }
});

test("12. rejects high below low", () => {
  const candles = validCandles();
  candles[2].high = 100;
  candles[2].low = 101;
  assert.equal(analyzeFVG(candles).success, false);
});

test("13. rejects high below open or close", () => {
  for (const field of ["open", "close"]) {
    const candles = validCandles();
    candles[2].high = 102;
    candles[2][field] = 103;
    assert.equal(analyzeFVG(candles).success, false);
  }
});

test("14. rejects low above open or close", () => {
  for (const field of ["open", "close"]) {
    const candles = validCandles();
    candles[2].low = 103;
    candles[2][field] = 102;
    assert.equal(analyzeFVG(candles).success, false);
  }
});

test("15. rejects missing OHLC fields", () => {
  for (const field of ["open", "high", "low", "close"]) {
    const candles = validCandles();
    delete candles[2][field];
    assert.equal(analyzeFVG(candles).success, false);
  }
});

console.log("\\nFVG validation tests: " + passed + " passed, 0 failed.");
