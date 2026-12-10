const assert = require(assert);

const {
analyzeVolumeProfile
} = require(../lib/volume-profile);

function createCandles() {
const candles = [];

for (let i = 0; i < 20; i++) {
candles.push({
open: 100,
high: 110,
low: 90,
close: 105,
volume: 100
});
}

return candles;
}

function runTest(name, test) {
try {
test();
console.log(PASS: ${name});
} catch (error) {
console.error(FAIL: ${name});
console.error(error.message);
process.exitCode = 1;
}
}

runTest(Valid candles are accepted, () => {
const result = analyzeVolumeProfile(createCandles());
assert.strictEqual(result.success, true);
});

runTest(Allocated volume equals original volume, () => {
const candles = createCandles();

const originalVolume = candles.reduce(
(sum, candle) => sum + candle.volume,
0
);

const result = analyzeVolumeProfile(candles);

const allocatedVolume = result.volumeProfile.bins.reduce(
(sum, bin) => sum + bin.volume,
0
);

assert.ok(
Math.abs(originalVolume - allocatedVolume) < 0.000001
);
});

runTest(POC is calculated, () => {
const result = analyzeVolumeProfile(createCandles());

assert.ok(result.volumeProfile.poc.price > 0);
assert.ok(result.volumeProfile.poc.volume > 0);
});

runTest(Value Area reaches at least 70 percent, () => {
const result = analyzeVolumeProfile(createCandles());

assert.ok(
result.volumeProfile.valueArea.volumePercentage >= 70
);

assert.ok(
result.volumeProfile.valueArea.vah >=
result.volumeProfile.valueArea.val
);
});

runTest(HVN and LVN return arrays, () => {
const result = analyzeVolumeProfile(createCandles());

assert.ok(Array.isArray(result.volumeProfile.highVolumeNodes));
assert.ok(Array.isArray(result.volumeProfile.lowVolumeNodes));
});

runTest(Insufficient candles are rejected, () => {
const result = analyzeVolumeProfile(createCandles().slice(0, 10));
assert.strictEqual(result.success, false);
});

runTest(Zero volume is rejected, () => {
const candles = createCandles();
candles[0].volume = 0;

const result = analyzeVolumeProfile(candles);
assert.strictEqual(result.success, false);
});

runTest(Invalid OHLC data is rejected, () => {
const candles = createCandles();
candles[0].high = 80;

const result = analyzeVolumeProfile(candles);
assert.strictEqual(result.success, false);
});

console.log(Volume Profile tests completed.);
