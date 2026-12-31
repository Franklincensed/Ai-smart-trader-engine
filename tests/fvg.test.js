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


function bullishGapCandles() {
  return [
    { open: 100, high: 101, low: 99, close: 100 },
    { open: 102, high: 106, low: 102, close: 105 },
    { open: 104, high: 105, low: 103, close: 104 },
    { open: 104, high: 105, low: 103, close: 104 },
    { open: 104, high: 105, low: 103, close: 104 }
  ];
}

function bearishGapCandles() {
  return [
    { open: 101, high: 102, low: 99, close: 100 },
    { open: 98, high: 98, low: 94, close: 95 },
    { open: 96, high: 97, low: 95, close: 96 },
    { open: 96, high: 97, low: 95, close: 96 },
    { open: 96, high: 97, low: 95, close: 96 }
  ];
}

test("16. detects a bullish FVG only when the third candle low is above the first candle high", () => {
  const result = analyzeFVG(bullishGapCandles());
  const bullish = result.fairValueGaps.all.filter(gap => gap.direction === "BULLISH");
  assert.equal(bullish.length, 1);
  assert.equal(bullish[0].top, 103);
  assert.equal(bullish[0].bottom, 101);
  assert.equal(bullish[0].gapSize, 2);
});

test("17. detects a bearish FVG only when the third candle high is below the first candle low", () => {
  const result = analyzeFVG(bearishGapCandles());
  const bearish = result.fairValueGaps.all.filter(gap => gap.direction === "BEARISH");
  assert.equal(bearish.length, 1);
  assert.equal(bearish[0].top, 99);
  assert.equal(bearish[0].bottom, 97);
  assert.equal(bearish[0].gapSize, 2);
});

test("18. records the third candle index and midpoint for a bullish FVG", () => {
  const result = analyzeFVG(bullishGapCandles());
  const gap = result.fairValueGaps.all.find(item => item.direction === "BULLISH");
  assert.equal(gap.formedAtIndex, 2);
  assert.equal(gap.midpoint, 102);
});

test("19. does not detect an FVG when the outer candle boundaries only touch", () => {
  const candles = bullishGapCandles();
  candles[2] = { open: 101, high: 102, low: 101, close: 101.5 };
  const result = analyzeFVG(candles);
  assert.equal(result.fairValueGaps.all.some(gap => gap.formedAtIndex === 2), false);
});

test("20. does not detect an FVG when the outer candle ranges overlap", () => {
  const candles = bullishGapCandles();
  candles[2] = { open: 100.5, high: 102, low: 100, close: 101 };
  const result = analyzeFVG(candles);
  assert.equal(result.fairValueGaps.all.some(gap => gap.formedAtIndex === 2), false);
});

console.log("\\nFVG tests: " + passed + " passed, 0 failed.");


test("21. calculates formation ATR using only candles through the FVG's third candle", () => {
  const result = analyzeFVG(bullishGapCandles());
  const gap = result.fairValueGaps.all.find(item => item.direction === "BULLISH");
  assert.equal(gap.formedAtIndex, 2);
  assert.equal(gap.atrAtFormation, 4);
});

test("22. later high volatility cannot remove an earlier qualifying FVG", () => {
  const original = analyzeFVG(bullishGapCandles());
  const originalGap = original.fairValueGaps.all.find(item => item.direction === "BULLISH");

  const extended = bullishGapCandles();
  for (let i = 0; i < 15; i++) {
    extended.push({ open: 150, high: 200, low: 100, close: 150 });
  }

  const later = analyzeFVG(extended);
  const laterGap = later.fairValueGaps.all.find(
    item => item.direction === "BULLISH" && item.formedAtIndex === 2
  );

  assert.ok(laterGap);
  assert.equal(laterGap.atrAtFormation, originalGap.atrAtFormation);
  assert.equal(laterGap.minimumGapAtFormation, originalGap.minimumGapAtFormation);
  assert.equal(laterGap.gapSize, originalGap.gapSize);
});

test("23. stores the ATR-based minimum gap threshold used at formation", () => {
  const result = analyzeFVG(bullishGapCandles());
  const gap = result.fairValueGaps.all.find(item => item.direction === "BULLISH");
  assert.equal(gap.minimumGapAtFormation, gap.atrAtFormation * 0.05);
  assert.ok(gap.gapSize >= gap.minimumGapAtFormation);
});

test("24. reports the latest ATR separately from each historical FVG formation ATR", () => {
  const candles = bullishGapCandles();
  for (let i = 0; i < 15; i++) {
    candles.push({ open: 150, high: 200, low: 100, close: 150 });
  }

  const result = analyzeFVG(candles);
  const historicalGap = result.fairValueGaps.all.find(
    item => item.direction === "BULLISH" && item.formedAtIndex === 2
  );

  assert.ok(result.statistics.atr > historicalGap.atrAtFormation);
  assert.equal(
    result.statistics.minimumGap,
    result.statistics.atr * 0.05
  );
});

test("25. calculates the latest ATR from no more than the most recent 14 true ranges", () => {
  const candles = [
    { open: 100, high: 101, low: 99, close: 100 },
    { open: 100, high: 200, low: 1, close: 100 }
  ];

  for (let i = 0; i < 15; i++) {
    candles.push({ open: 100, high: 101, low: 99, close: 100 });
  }

  const result = analyzeFVG(candles);
  assert.equal(result.statistics.atr, 2);
});

console.log("\\nFVG ATR chronology tests: 5 passed, 0 failed.");


// Batch 4: directional displacement quality.
test("26. accepts a bullish FVG with a strong bullish displacement candle", () => {
  const result = analyzeFVG(bullishGapCandles());
  const gap = result.fairValueGaps.all.find(item => item.direction === "BULLISH" && item.formedAtIndex === 2);
  assert.ok(gap);
  assert.equal(gap.displacement.directionAligned, true);
  assert.equal(gap.displacement.bodyToRangeRatio, 0.75);
  assert.equal(gap.displacement.displacementAtr, 0.75);
});

test("27. accepts a bearish FVG with a strong bearish displacement candle", () => {
  const result = analyzeFVG(bearishGapCandles());
  const gap = result.fairValueGaps.all.find(item => item.direction === "BEARISH" && item.formedAtIndex === 2);
  assert.ok(gap);
  assert.equal(gap.displacement.directionAligned, true);
  assert.equal(gap.displacement.bodyToRangeRatio, 0.75);
  assert.equal(gap.displacement.displacementAtr, 0.75);
});

test("28. rejects a geometrical bullish gap when the middle candle body is weak", () => {
  const candles = bullishGapCandles();
  candles[1] = { open: 102, high: 106, low: 102, close: 103 };
  const result = analyzeFVG(candles);
  assert.equal(result.fairValueGaps.all.some(gap => gap.direction === "BULLISH" && gap.formedAtIndex === 2), false);
});

test("29. rejects a bullish gap when the middle candle closes against bullish direction", () => {
  const candles = bullishGapCandles();
  candles[1] = { open: 105, high: 106, low: 102, close: 102 };
  const result = analyzeFVG(candles);
  assert.equal(result.fairValueGaps.all.some(gap => gap.direction === "BULLISH" && gap.formedAtIndex === 2), false);
});

test("30. rejects a bullish gap when displacement body is too small relative to formation ATR", () => {
  const candles = bullishGapCandles();
  candles[0] = { open: 90, high: 101, low: 89, close: 90 };
  const result = analyzeFVG(candles);
  assert.equal(result.fairValueGaps.all.some(gap => gap.direction === "BULLISH" && gap.formedAtIndex === 2), false);
});

console.log("\nFVG displacement quality tests: 5 passed, 0 failed.");


// Batch 5: mitigation lifecycle event indices and chronological state.
function bullishLifecycleCandles() {
  const candles = bullishGapCandles();
  candles[3] = { open: 104, high: 105, low: 104, close: 104.5 };
  candles[4] = { open: 104.5, high: 105, low: 104, close: 104.5 };
  return candles;
}

function getBullishLifecycle(candles) {
  return analyzeFVG(candles).fairValueGaps.all.find(
    gap => gap.direction === "BULLISH" && gap.formedAtIndex === 2
  );
}

test("31. records a boundary first touch without falsely calling it a partial fill", () => {
  const candles = bullishLifecycleCandles();
  candles[3] = { open: 103.5, high: 104, low: 103, close: 103.5 };
  const gap = getBullishLifecycle(candles);
  assert.equal(gap.firstTouchIndex, 3);
  assert.equal(gap.partialFillIndex, null);
  assert.equal(gap.status, "TOUCHED");
  assert.equal(gap.touched, true);
  assert.equal(gap.fullyFilled, false);
});

test("32. records the first candle that enters the FVG as a partial fill", () => {
  const candles = bullishLifecycleCandles();
  candles[3] = { open: 103.5, high: 104, low: 102.5, close: 103 };
  const gap = getBullishLifecycle(candles);
  assert.equal(gap.firstTouchIndex, 3);
  assert.equal(gap.partialFillIndex, 3);
  assert.equal(gap.midpointReachedIndex, null);
  assert.equal(gap.status, "PARTIALLY_FILLED");
});

test("33. records the first midpoint-reaching candle index", () => {
  const candles = bullishLifecycleCandles();
  candles[3] = { open: 103.5, high: 104, low: 102.5, close: 103 };
  candles[4] = { open: 103, high: 103.5, low: 102, close: 102.5 };
  const gap = getBullishLifecycle(candles);
  assert.equal(gap.partialFillIndex, 3);
  assert.equal(gap.midpointReachedIndex, 4);
  assert.equal(gap.fullFillIndex, null);
  assert.equal(gap.status, "MIDPOINT_REACHED");
});

test("34. records the first full-fill candle and preserves earlier event indices", () => {
  const candles = bullishLifecycleCandles();
  candles[3] = { open: 103.5, high: 104, low: 102.5, close: 103 };
  candles[4] = { open: 103, high: 103.5, low: 100.5, close: 101 };
  const gap = getBullishLifecycle(candles);
  assert.equal(gap.firstTouchIndex, 3);
  assert.equal(gap.partialFillIndex, 3);
  assert.equal(gap.midpointReachedIndex, 4);
  assert.equal(gap.fullFillIndex, 4);
  assert.equal(gap.status, "FULLY_FILLED");
});

test("35. later candles do not change previously observed lifecycle events or their indices", () => {
  const candles = bullishLifecycleCandles();
  candles[3] = { open: 103.5, high: 104, low: 102.5, close: 103 };
  const prefixGap = getBullishLifecycle(candles);
  const extended = candles.concat([
    { open: 104, high: 105, low: 104, close: 104.5 },
    { open: 104.5, high: 105, low: 100.5, close: 101 }
  ]);
  const extendedGap = getBullishLifecycle(extended);
  assert.equal(extendedGap.firstTouchIndex, prefixGap.firstTouchIndex);
  assert.equal(extendedGap.partialFillIndex, prefixGap.partialFillIndex);
  assert.equal(prefixGap.midpointReachedIndex, null);
  assert.equal(extendedGap.midpointReachedIndex, 6);
  assert.equal(extendedGap.fullFillIndex, 6);
  assert.equal(prefixGap.fullFillIndex, null);
});


// Batch 6: bearish mitigation lifecycle symmetry.
function bearishLifecycleCandles() {
  const candles = bearishGapCandles();
  candles[3] = { open: 96.5, high: 96.8, low: 96, close: 96.4 };
  candles[4] = { open: 96.4, high: 96.8, low: 96, close: 96.3 };
  return candles;
}

function getBearishLifecycle(candles) {
  return analyzeFVG(candles).fairValueGaps.all.find(
    gap => gap.direction === "BEARISH" && gap.formedAtIndex === 2
  );
}

test("36. records a bearish boundary first touch without partial fill", () => {
  const candles = bearishLifecycleCandles();
  candles[3] = { open: 96.5, high: 97, low: 96, close: 96.5 };
  const gap = getBearishLifecycle(candles);
  assert.equal(gap.firstTouchIndex, 3);
  assert.equal(gap.partialFillIndex, null);
  assert.equal(gap.status, "TOUCHED");
});

test("37. records the first bearish partial-fill candle", () => {
  const candles = bearishLifecycleCandles();
  candles[3] = { open: 96.5, high: 97.5, low: 96, close: 97 };
  const gap = getBearishLifecycle(candles);
  assert.equal(gap.firstTouchIndex, 3);
  assert.equal(gap.partialFillIndex, 3);
  assert.equal(gap.midpointReachedIndex, null);
  assert.equal(gap.status, "PARTIALLY_FILLED");
});

test("38. records the first bearish midpoint-reaching candle", () => {
  const candles = bearishLifecycleCandles();
  candles[3] = { open: 96.5, high: 97.5, low: 96, close: 97 };
  candles[4] = { open: 97, high: 98, low: 96.8, close: 97.5 };
  const gap = getBearishLifecycle(candles);
  assert.equal(gap.partialFillIndex, 3);
  assert.equal(gap.midpointReachedIndex, 4);
  assert.equal(gap.fullFillIndex, null);
  assert.equal(gap.status, "MIDPOINT_REACHED");
});

test("39. records the first bearish full-fill candle and preserves earlier indices", () => {
  const candles = bearishLifecycleCandles();
  candles[3] = { open: 96.5, high: 97.5, low: 96, close: 97 };
  candles[4] = { open: 97, high: 99.5, low: 96.8, close: 99 };
  const gap = getBearishLifecycle(candles);
  assert.equal(gap.firstTouchIndex, 3);
  assert.equal(gap.partialFillIndex, 3);
  assert.equal(gap.midpointReachedIndex, 4);
  assert.equal(gap.fullFillIndex, 4);
  assert.equal(gap.status, "FULLY_FILLED");
});

test("40. later candles add bearish lifecycle events without rewriting earlier event indices", () => {
  const candles = bearishLifecycleCandles();
  candles[3] = { open: 96.5, high: 97.5, low: 96, close: 97 };
  const prefixGap = getBearishLifecycle(candles);
  const extended = candles.concat([
    { open: 96.4, high: 96.8, low: 96, close: 96.3 },
    { open: 97, high: 99.5, low: 96.8, close: 99 }
  ]);
  const extendedGap = getBearishLifecycle(extended);
  assert.equal(extendedGap.firstTouchIndex, prefixGap.firstTouchIndex);
  assert.equal(extendedGap.partialFillIndex, prefixGap.partialFillIndex);
  assert.equal(prefixGap.midpointReachedIndex, null);
  assert.equal(extendedGap.midpointReachedIndex, 6);
  assert.equal(prefixGap.fullFillIndex, null);
  assert.equal(extendedGap.fullFillIndex, 6);
});


// Batch 7: historical formation properties must be prefix-causal.
function formationSnapshot(gap) {
  return {
    type: gap.type,
    direction: gap.direction,
    top: gap.top,
    bottom: gap.bottom,
    midpoint: gap.midpoint,
    gapSize: gap.gapSize,
    atrAtFormation: gap.atrAtFormation,
    minimumGapAtFormation: gap.minimumGapAtFormation,
    displacement: gap.displacement,
    formedAtIndex: gap.formedAtIndex,
    formedAt: gap.formedAt
  };
}

function appendExtremeFutureCandles(candles) {
  return candles.concat([
    { open: 150, high: 220, low: 80, close: 170 },
    { open: 170, high: 250, low: 90, close: 120 },
    { open: 120, high: 240, low: 70, close: 200 },
    { open: 200, high: 260, low: 100, close: 130 },
    { open: 130, high: 230, low: 60, close: 210 }
  ]);
}

test("41. later extreme volatility cannot alter a bullish FVG's formation snapshot", () => {
  const prefix = analyzeFVG(bullishGapCandles());
  const original = prefix.fairValueGaps.all.find(
    gap => gap.direction === "BULLISH" && gap.formedAtIndex === 2
  );
  const extended = analyzeFVG(appendExtremeFutureCandles(bullishGapCandles()));
  const later = extended.fairValueGaps.all.find(
    gap => gap.direction === "BULLISH" && gap.formedAtIndex === 2
  );
  assert.deepEqual(formationSnapshot(later), formationSnapshot(original));
});

test("42. later extreme volatility cannot alter a bearish FVG's formation snapshot", () => {
  const prefix = analyzeFVG(bearishGapCandles());
  const original = prefix.fairValueGaps.all.find(
    gap => gap.direction === "BEARISH" && gap.formedAtIndex === 2
  );
  const extended = analyzeFVG(appendExtremeFutureCandles(bearishGapCandles()));
  const later = extended.fairValueGaps.all.find(
    gap => gap.direction === "BEARISH" && gap.formedAtIndex === 2
  );
  assert.deepEqual(formationSnapshot(later), formationSnapshot(original));
});

test("43. appending future candles preserves every pre-existing FVG formation record", () => {
  const baseCandles = bullishGapCandles().concat(bearishGapCandles());
  const prefix = analyzeFVG(baseCandles);
  const extended = analyzeFVG(appendExtremeFutureCandles(baseCandles));
  const oldRecords = extended.fairValueGaps.all
    .filter(gap => gap.formedAtIndex < baseCandles.length)
    .map(formationSnapshot);
  assert.deepEqual(oldRecords, prefix.fairValueGaps.all.map(formationSnapshot));
});

test("44. future volatility cannot retroactively qualify or disqualify an earlier candidate", () => {
  const base = bullishGapCandles();
  const prefix = analyzeFVG(base);
  const original = prefix.fairValueGaps.all.find(
    gap => gap.direction === "BULLISH" && gap.formedAtIndex === 2
  );
  const extended = analyzeFVG(appendExtremeFutureCandles(base));
  const later = extended.fairValueGaps.all.find(
    gap => gap.direction === "BULLISH" && gap.formedAtIndex === 2
  );
  assert.ok(original);
  assert.ok(later);
  assert.equal(later.atrAtFormation, original.atrAtFormation);
  assert.equal(later.minimumGapAtFormation, original.minimumGapAtFormation);
  assert.equal(later.displacement.qualifies, original.displacement.qualifies);
});

test("45. historical FVG formation timestamps remain tied to their own third candle", () => {
  const base = bullishGapCandles();
  base[2].datetime = "2026-12-30T10:00:00.000Z";
  const prefix = analyzeFVG(base);
  const original = prefix.fairValueGaps.all.find(
    gap => gap.direction === "BULLISH" && gap.formedAtIndex === 2
  );
  const extendedCandles = appendExtremeFutureCandles(base);
  extendedCandles[5].datetime = "2030-01-01T00:00:00.000Z";
  const extended = analyzeFVG(extendedCandles);
  const later = extended.fairValueGaps.all.find(
    gap => gap.direction === "BULLISH" && gap.formedAtIndex === 2
  );
  assert.equal(original.formedAt, "2026-12-30T10:00:00.000Z");
  assert.equal(later.formedAt, original.formedAt);
});
