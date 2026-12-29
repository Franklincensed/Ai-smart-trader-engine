const assert = require("assert");
const { analyzeOrderBlocks } = require("../lib/order-blocks");

function candlesWithBreak(direction = "BULLISH", length = 25) {
  const candles = Array.from({ length }, () => ({
    open: 100,
    high: 101,
    low: 99,
    close: 100,
    isOpen: false
  }));

  if (direction === "BULLISH") {
    // Confirmed swing high: two lower highs on each side before displacement.
    candles[16] = { open: 100, high: 102, low: 99, close: 100 };
    // Last opposite candle before an upward displacement.
    candles[19] = { open: 100.5, high: 101, low: 99.5, close: 100 };
    candles[20] = { open: 100, high: 103.2, low: 99.8, close: 103 };
    for (let i = 21; i < length; i++) {
      candles[i] = { open: 103, high: 104, low: 102, close: 103 };
    }
  } else {
    // Confirmed swing low: two higher lows on each side before displacement.
    candles[16] = { open: 100, high: 101, low: 98, close: 100 };
    // Last opposite candle before a downward displacement.
    candles[19] = { open: 99.5, high: 100.5, low: 99, close: 100 };
    candles[20] = { open: 100, high: 100.2, low: 96.8, close: 97 };
    for (let i = 21; i < length; i++) {
      candles[i] = { open: 97, high: 98, low: 96, close: 97 };
    }
  }
  return candles;
}

function firstBlock(candles) {
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true, result.error);
  assert.ok(result.orderBlocks.all.length > 0, "Expected at least one Order Block");
  return result.orderBlocks.all[0];
}

// TEST 1: Reject fewer than 25 candles.
{
  const result = analyzeOrderBlocks(candlesWithBreak("BULLISH", 24));
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "At least 25 candles are required");
  console.log("Test 1 passed");
}

// TEST 2: Detect a bullish Order Block from an opposite candle before bullish displacement.
{
  const block = firstBlock(candlesWithBreak("BULLISH"));
  assert.strictEqual(block.direction, "BULLISH");
  assert.strictEqual(block.type, "BULLISH_ORDER_BLOCK");
  assert.strictEqual(block.originIndex, 19);
  assert.strictEqual(block.displacementIndex, 20);
  assert.strictEqual(block.structureBreak.confirmed, true);
  console.log("Test 2 passed");
}

// TEST 3: Detect a bearish Order Block from an opposite candle before bearish displacement.
{
  const block = firstBlock(candlesWithBreak("BEARISH"));
  assert.strictEqual(block.direction, "BEARISH");
  assert.strictEqual(block.type, "BEARISH_ORDER_BLOCK");
  assert.strictEqual(block.originIndex, 19);
  assert.strictEqual(block.displacementIndex, 20);
  assert.strictEqual(block.structureBreak.confirmed, true);
  console.log("Test 3 passed");
}

// TEST 4: The Order Block zone uses the full high/low of its origin candle and a correct midpoint.
{
  const block = firstBlock(candlesWithBreak("BULLISH"));
  assert.strictEqual(block.zone.high, 101);
  assert.strictEqual(block.zone.low, 99.5);
  assert.strictEqual(block.zone.midpoint, 100.25);
  assert.ok(block.zone.midpoint >= block.zone.low);
  assert.ok(block.zone.midpoint <= block.zone.high);
  console.log("Test 4 passed");
}

// TEST 5: A later bullish retest that only enters the outer part of the zone is TOUCHED, not MITIGATED.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 102, high: 102.5, low: 100.75, close: 101.5 };
  for (let i = 22; i < candles.length; i++) {
    candles[i] = { open: 103, high: 104, low: 102, close: 103 };
  }
  const block = firstBlock(candles);
  assert.strictEqual(block.touched, true);
  assert.strictEqual(block.mitigated, false);
  assert.strictEqual(block.invalidated, false);
  assert.strictEqual(block.status, "TOUCHED");
  console.log("Test 5 passed");
}

// TEST 6: A later bullish move to the midpoint marks the block MITIGATED.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 102, high: 102.5, low: 100, close: 101 };
  for (let i = 22; i < candles.length; i++) {
    candles[i] = { open: 103, high: 104, low: 102, close: 103 };
  }
  const block = firstBlock(candles);
  assert.strictEqual(block.touched, true);
  assert.strictEqual(block.mitigated, true);
  assert.strictEqual(block.invalidated, false);
  assert.strictEqual(block.status, "MITIGATED");
  console.log("Test 6 passed");
}

// TEST 7: A later close below a bullish block invalidates it.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 100, high: 100.5, low: 98.5, close: 99 };
  for (let i = 22; i < candles.length; i++) {
    candles[i] = { open: 103, high: 104, low: 102, close: 103 };
  }
  const block = firstBlock(candles);
  assert.strictEqual(block.invalidated, true);
  assert.strictEqual(block.status, "INVALIDATED");
  console.log("Test 7 passed");
}

// TEST 8: The bearish Order Block applies mirrored touch, mitigation, and invalidation rules.
{
  const touchedCandles = candlesWithBreak("BEARISH");
  touchedCandles[21] = { open: 96.5, high: 99.25, low: 96, close: 98.5 };
  for (let i = 22; i < touchedCandles.length; i++) {
    touchedCandles[i] = { open: 97, high: 98, low: 96, close: 97 };
  }
  const touched = firstBlock(touchedCandles);
  assert.strictEqual(touched.direction, "BEARISH");
  assert.strictEqual(touched.touched, true);
  assert.strictEqual(touched.mitigated, false);
  assert.strictEqual(touched.status, "TOUCHED");

  const invalidCandles = candlesWithBreak("BEARISH");
  invalidCandles[21] = { open: 100, high: 101, low: 99, close: 101 };
  for (let i = 22; i < invalidCandles.length; i++) {
    invalidCandles[i] = { open: 97, high: 98, low: 96, close: 97 };
  }
  const invalid = firstBlock(invalidCandles);
  assert.strictEqual(invalid.invalidated, true);
  assert.strictEqual(invalid.status, "INVALIDATED");
  console.log("Test 8 passed");
}

// TEST 9: A valid input with no qualifying displacement break produces an empty, successful analysis.
{
  const candles = Array.from({ length: 30 }, () => ({
    open: 100, high: 101, low: 99, close: 100
  }));
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.deepStrictEqual(result.orderBlocks.all, []);
  assert.strictEqual(result.statistics.totalOrderBlocks, 0);
  console.log("Test 9 passed");
}

// TEST 10: Invalid OHLC geometry is rejected.
{
  const candles = candlesWithBreak("BULLISH");
  candles[5] = { open: 100, high: 99, low: 98, close: 99.5 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, false);
  assert.strictEqual(result.error, "Invalid OHLC candle data");
  console.log("Test 10 passed");
}

// TEST 11: Displacement ATR is calculated from the 14 true ranges immediately before that candle.
{
  const candles = candlesWithBreak("BULLISH");
  const block = firstBlock(candles);
  const expectedRanges = [];
  for (let i = 6; i <= 19; i++) {
    const current = candles[i];
    const previous = candles[i - 1];
    expectedRanges.push(Math.max(
      current.high - current.low,
      Math.abs(current.high - previous.close),
      Math.abs(current.low - previous.close)
    ));
  }
  const expectedATR = expectedRanges.reduce((sum, value) => sum + value, 0) / 14;
  assert.ok(Math.abs(block.displacement.atr - expectedATR) < 1e-12);
  console.log("Test 11 passed");
}

// TEST 12: Large future volatility cannot change the ATR assigned to an earlier Order Block.
{
  const baseline = candlesWithBreak("BULLISH");
  const alteredFuture = candlesWithBreak("BULLISH");
  for (let i = 21; i < alteredFuture.length; i++) {
    alteredFuture[i] = { open: 150, high: 151, low: 149, close: 150 };
  }
  const originalBlock = firstBlock(baseline);
  const futureBlock = analyzeOrderBlocks(alteredFuture).orderBlocks.all
    .find(block => block.displacementIndex === 20);
  assert.ok(futureBlock);
  assert.strictEqual(futureBlock.displacement.atr, originalBlock.displacement.atr);
  assert.strictEqual(futureBlock.originIndex, originalBlock.originIndex);
  console.log("Test 12 passed");
}

// TEST 13: The displacement candle itself is excluded from its own ATR reference.
{
  const normal = candlesWithBreak("BULLISH");
  const alteredBreak = candlesWithBreak("BULLISH");
  alteredBreak[20] = { open: 100, high: 103.1, low: 99.9, close: 103 };
  const normalBlock = firstBlock(normal);
  const alteredBlock = analyzeOrderBlocks(alteredBreak).orderBlocks.all
    .find(block => block.displacementIndex === 20);
  assert.ok(alteredBlock);
  assert.strictEqual(alteredBlock.displacement.atr, normalBlock.displacement.atr);
  console.log("Test 13 passed");
}

// TEST 14: An early displacement without 14 preceding true ranges is not qualified using future ATR.
{
  const candles = Array.from({ length: 25 }, () => ({
    open: 100, high: 101, low: 99, close: 100
  }));
  candles[8] = { open: 100.5, high: 101, low: 99.5, close: 100 };
  candles[9] = { open: 100, high: 103.2, low: 99.8, close: 103 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 9),
    false
  );
  console.log("Test 14 passed");
}

// TEST 15: Historical ATR values are stable when later candles are appended.
{
  const original = candlesWithBreak("BEARISH");
  const extended = candlesWithBreak("BEARISH", 30);
  for (let i = 25; i < extended.length; i++) {
    extended[i] = { open: 180, high: 182, low: 178, close: 181 };
  }
  const originalBlock = firstBlock(original);
  const extendedBlock = analyzeOrderBlocks(extended).orderBlocks.all
    .find(block => block.displacementIndex === 20);
  assert.ok(extendedBlock);
  assert.strictEqual(extendedBlock.displacement.atr, originalBlock.displacement.atr);
  console.log("Test 15 passed");
}


 
// TEST 16: A bearish candle closing above prior highs cannot create a bullish Order Block.
{
  const candles = candlesWithBreak("BULLISH");
  candles[20] = { open: 104, high: 104.2, low: 101.8, close: 102 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 16 passed");
}

// TEST 17: A bullish candle closing below prior lows cannot create a bearish Order Block.
{
  const candles = candlesWithBreak("BEARISH");
  candles[20] = { open: 96, high: 98.2, low: 95.8, close: 98 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 17 passed");
}

// TEST 18: The origin is the most recent qualifying opposite-direction candle.
{
  const candles = candlesWithBreak("BULLISH");
  candles[18] = { open: 100.5, high: 101, low: 99.5, close: 100 };
  candles[19] = { open: 99.5, high: 101, low: 99, close: 100.5 };
  const block = firstBlock(candles);
  assert.strictEqual(block.originIndex, 18);
  assert.strictEqual(block.direction, "BULLISH");
  console.log("Test 18 passed");
}

// TEST 19: A doji or same-direction candle is not accepted as the Order Block origin.
{
  const candles = candlesWithBreak("BULLISH");
  candles[19] = { open: 99.5, high: 101, low: 99, close: 100.5 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 19 passed");
}

// TEST 20: A wick-dominated candle cannot qualify as displacement even if it closes beyond prior highs.
{
  const candles = candlesWithBreak("BULLISH");
  candles[20] = { open: 100, high: 110, low: 99, close: 102 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 20 passed");
}



// TEST 21: A five-candle range break without a confirmed swing point is rejected.
{
  const candles = candlesWithBreak("BULLISH");
  candles[16] = { open: 100, high: 101, low: 99, close: 100 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 21 passed");
}

// TEST 22: A wick that pierces a confirmed swing high but closes below it is not a structure break.
{
  const candles = candlesWithBreak("BULLISH");
  candles[20] = { open: 100, high: 103, low: 100, close: 101.8 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 22 passed");
}

// TEST 23: A swing already closed through before the displacement cannot be reused as a fresh break.
{
  const candles = candlesWithBreak("BULLISH");
  candles[18] = { open: 100.5, high: 101, low: 99.5, close: 100 };
  candles[19] = { open: 100, high: 103, low: 99.8, close: 102.5 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 23 passed");
}

// TEST 24: The reported broken level is the confirmed swing price, not an arbitrary local-range value.
{
  const candles = candlesWithBreak("BULLISH");
  const block = firstBlock(candles);
  assert.strictEqual(block.structureBreak.brokenLevel, 102);
  console.log("Test 24 passed");
}

// TEST 25: A swing with only one completed right-side candle before displacement is not confirmed in time.
{
  const candles = candlesWithBreak("BULLISH");
  candles[16] = { open: 100, high: 101, low: 99, close: 100 };
  candles[18] = { open: 100, high: 102, low: 99, close: 100 };
  candles[19] = { open: 100.5, high: 101, low: 99.5, close: 100 };
  candles[20] = { open: 100, high: 104, low: 99.8, close: 104 };
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  assert.strictEqual(
    result.orderBlocks.all.some(block => block.displacementIndex === 20),
    false
  );
  console.log("Test 25 passed");
}



// TEST 26: Repeated bearish displacement events using the same origin candle create only one block.
{
  const rows = [
    [100,100.506683826359,99.282039098425,99.418544493790],
    [99.418544493790,100.972865001782,98.748599292329,100.494945828347],
    [100.494945828347,100.593296773093,100.030015966695,100.184713724358],
    [100.184713724358,100.465165249359,99.440425725775,99.926875048417],
    [99.926875048417,100.716918855673,99.257879395768,100.199921887937],
    [100.199921887937,101.478031127434,99.811664469363,101.420236388094],
    [101.420236388094,101.834070689754,100.764589288349,101.303745886214],
    [101.303745886214,101.886445664389,100.822655136063,101.087203193457],
    [101.087203193457,101.463359573989,100.589265396044,101.379798466544],
    [101.379798466544,102.488416524766,101.071555145147,101.822419753436],
    [101.822419753436,102.255303549156,101.283587157121,101.353428949728],
    [101.353428949728,102.896383479394,100.863976393962,102.375876032704],
    [102.375876032704,103.643604846780,102.141546467035,102.984359734388],
    [102.984359734388,103.335724310973,102.168293671236,102.826658306097],
    [102.826658306097,103.297002934964,102.712430438800,102.804757958828],
    [102.804757958828,103.171664218580,102.737286673545,102.994119698142],
    [102.994119698142,104.211373563211,102.837522261131,103.845483168965],
    [103.845483168965,105.989072747013,103.640863759475,105.691702782388],
    [105.691702782388,106.332283709600,104.822823427526,105.337016976486],
    [105.337016976486,106.271848723075,104.834361383165,106.041143412946],
    [106.041143412946,106.235754994424,105.358794150427,106.137058759507],
    [106.137058759507,106.391856260223,104.687621610520,104.790703014998],
    [104.790703014998,105.401951588949,104.464780120426,104.675793729279],
    [104.675793729279,105.137835544953,103.480614879037,103.658344786000],
    [103.658344786000,104.961669061956,103.310139053693,104.926279396933],
    [104.926279396933,105.346536809163,103.362281122884,103.813766934554],
    [103.813766934554,104.174951204200,103.206856982369,103.851163980176],
    [103.851163980176,103.944442422243,102.014967118711,102.654124068569],
    [102.654124068569,103.606258381717,102.528297163991,103.548409570159],
    [103.548409570159,106.495175123097,102.858777240416,105.842457528547],
    [105.842457528547,107.016080391774,105.780179885280,106.731423705140],
    [106.731423705140,108.024255134015,106.439236392616,107.341690141155],
    [107.341690141155,107.666257588491,106.024380084906,106.663413775667],
    [106.663413775667,107.067464742027,104.922667916671,105.201262312852],
    [105.201262312852,105.767493191944,104.942715919400,105.230913201028],
    [105.230913201028,105.310048006035,103.916299224090,104.544751010856],
    [104.544751010856,105.161886928341,104.406549457988,105.150556012257],
    [105.150556012257,105.630428384678,104.609863699715,104.947080434322],
    [104.947080434322,105.766678985689,104.945609910437,105.312638770832],
    [105.312638770832,105.594895236420,103.889957310541,104.445401312854],
    [104.445401312854,104.486490507601,103.804992255850,103.974295685450],
    [103.974295685450,104.465428174112,102.005441455728,102.684452474095],
    [102.684452474095,102.858007653703,101.991807287113,102.229215049867],
    [102.229215049867,103.017574423166,101.998120142700,102.416606653444],
    [102.416606653444,102.571264593630,98.755521973555,99.367372261428],
    [99.367372261428,99.649000101576,96.631297423456,96.789167702042]
  ];
  const candles = rows.map(([open, high, low, close]) => ({ open, high, low, close }));
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  const repeatedOriginBlocks = result.orderBlocks.all.filter(
    block => block.direction === "BEARISH" && block.originIndex === 43
  );
  assert.strictEqual(repeatedOriginBlocks.length, 1);
  assert.strictEqual(repeatedOriginBlocks[0].displacementIndex, 44);
  console.log("Test 26 passed");
}

// TEST 27: Distinct Order Block origins are preserved even when their zones overlap.
{
  const rows = [
    [100,100.031883714830,97.336923031247,97.888036294266],
    [97.888036294266,98.561330704970,94.495001462166,94.964885510063],
    [94.964885510063,95.263377121203,94.369386230974,94.465770670977],
    [94.465770670977,95.360617989416,93.858639907634,95.293076745245],
    [95.293076745245,96.429706421289,95.138242224552,95.797981421684],
    [95.797981421684,97.617856048854,95.510400747514,97.349050148817],
    [97.349050148817,98.186005947466,96.686067686168,97.539343610650],
    [97.539343610650,98.187729095272,95.600451835375,95.992517467585],
    [95.992517467585,96.541006680625,94.146500290574,94.369159629873],
    [94.369159629873,95.128259416057,94.231441070089,94.896793601858],
    [94.896793601858,95.562006736820,92.662693387970,93.418090107359],
    [93.418090107359,93.652149913914,92.443565485001,92.665805442242],
    [92.665805442242,95.451034714556,91.881651201410,95.132818423554],
    [95.132818423554,95.510755541977,94.631370132053,94.899346487474],
    [94.899346487474,95.266301029767,94.314345140177,94.572223214119],
    [94.572223214119,94.931596511773,92.064934378759,92.404032933579],
    [92.404032933579,93.164885937653,90.785204435957,91.488726392622],
    [91.488726392622,92.088455746953,90.628078623375,90.662401378357],
    [90.662401378357,91.973691712062,90.013130547981,91.216674411277],
    [91.216674411277,92.078739493723,90.479592906425,91.759270053893],
    [91.759270053893,92.009252070522,88.938846761923,89.417452087666],
    [89.417452087666,89.558417008069,88.525804120360,89.211525337251],
    [89.211525337251,90.837768244428,88.949571327337,90.259184078089],
    [90.259184078089,92.408131888000,90.084745965858,91.858730860154],
    [91.858730860154,92.491115580223,90.987823833707,91.630596226775],
    [91.630596226775,92.430171439177,90.990205965366,91.144941521767],
    [91.144941521767,91.178851387418,90.268507887744,90.444954634500],
    [90.444954634500,90.591529517438,90.196805193697,90.256251866778],
    [90.256251866778,91.151473496860,89.868605404121,90.511149041802],
    [90.511149041802,91.410424747108,90.249077480066,91.092887490946],
    [91.092887490946,92.482569224104,90.577325000178,92.464719885661],
    [92.464719885661,93.612140155371,92.157472930371,93.391317674193],
    [93.391317674193,93.976443562158,92.497204827962,93.233955465659],
    [93.233955465659,94.338578812688,92.725200007432,93.908674032255],
    [93.908674032255,94.432791482869,92.964194334608,93.153421789984],
    [93.153421789984,94.886296911437,92.538805852721,94.731171433915],
    [94.731171433915,95.773791412279,94.529510852383,95.191827534812],
    [95.191827534812,97.421009335614,94.869414779084,96.873641342827],
    [96.873641342827,97.499995133804,95.338423877552,95.592331767586],
    [95.592331767586,96.058880702355,94.847143930708,95.893743452712],
    [95.893743452712,96.808805728302,95.505851736761,96.252677785347],
    [96.252677785347,97.753150401198,96.152100976882,97.458635220490],
    [97.458635220490,98.467855150264,96.952626076281,97.929671308073],
    [97.929671308073,98.722615451588,97.267807024511,97.901076957619],
    [97.901076957619,98.579828859165,95.784396737343,96.451680891001],
    [96.451680891001,96.659880619348,94.879558196589,95.232861042294],
    [95.232861042294,95.837461483617,94.594271952790,95.602068006956],
    [95.602068006956,96.015751233297,91.954005502827,92.595952011841],
    [92.595952011841,93.140748231101,91.715288257027,92.094232932499],
    [92.094232932499,92.900539032550,91.887189001974,92.406546213474],
    [92.406546213474,94.070097393210,91.845304221087,93.951449773802],
    [93.951449773802,94.266868427463,93.184128673507,93.682368493494],
    [93.682368493494,95.489750706002,93.561951866151,95.144870956708],
    [95.144870956708,95.697261815621,94.691851668605,94.695117806044],
    [94.695117806044,95.000285482382,90.733477855336,91.089960139736],
    [91.089960139736,91.840595902877,85.968414099278,86.711665909298]
  ];
  const candles = rows.map(([open, high, low, close]) => ({ open, high, low, close }));
  const result = analyzeOrderBlocks(candles);
  assert.strictEqual(result.success, true);
  const first = result.orderBlocks.all.find(
    block => block.direction === "BEARISH" && block.originIndex === 46
  );
  const second = result.orderBlocks.all.find(
    block => block.direction === "BEARISH" && block.originIndex === 52
  );
  assert.ok(first);
  assert.ok(second);
  assert.notStrictEqual(first.originIndex, second.originIndex);
  const overlap = Math.min(first.zone.high, second.zone.high) -
    Math.max(first.zone.low, second.zone.low);
  assert.ok(overlap > 0, "The two distinct Order Block zones should overlap");
  console.log("Test 27 passed");
}



// TEST 28: First touch and first mitigation are recorded at their actual candle indices.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 102, high: 102.5, low: 100.75, close: 101.5 };
  candles[22] = { open: 101.5, high: 102, low: 100, close: 101 };
  const block = firstBlock(candles);
  assert.strictEqual(block.status, "MITIGATED");
  assert.deepStrictEqual(block.lifecycle, {
    firstTouchedIndex: 21,
    firstMitigatedIndex: 22,
    invalidatedIndex: null
  });
  console.log("Test 28 passed");
}

// TEST 29: A later invalidation takes status precedence but preserves earlier touch and mitigation history.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 102, high: 102.5, low: 100.75, close: 101.5 };
  candles[22] = { open: 101.5, high: 102, low: 100, close: 101 };
  candles[23] = { open: 100, high: 100.5, low: 98.5, close: 99 };
  const block = firstBlock(candles);
  assert.strictEqual(block.touched, true);
  assert.strictEqual(block.mitigated, true);
  assert.strictEqual(block.invalidated, true);
  assert.strictEqual(block.status, "INVALIDATED");
  assert.deepStrictEqual(block.lifecycle, {
    firstTouchedIndex: 21,
    firstMitigatedIndex: 22,
    invalidatedIndex: 23
  });
  console.log("Test 29 passed");
}

// TEST 30: Bearish Order Block lifecycle events are recorded chronologically with mirrored boundaries.
{
  const candles = candlesWithBreak("BEARISH");
  candles[21] = { open: 97, high: 99.25, low: 96.5, close: 98.5 };
  candles[22] = { open: 98.5, high: 99.8, low: 98, close: 99.7 };
  candles[23] = { open: 100, high: 101, low: 99, close: 100.6 };
  const block = firstBlock(candles);
  assert.strictEqual(block.direction, "BEARISH");
  assert.strictEqual(block.status, "INVALIDATED");
  assert.deepStrictEqual(block.lifecycle, {
    firstTouchedIndex: 21,
    firstMitigatedIndex: 22,
    invalidatedIndex: 23
  });
  console.log("Test 30 passed");
}

// TEST 31: A bullish block is not invalidated by a wick below its low when the candle closes back above it.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 100.5, high: 101, low: 98.5, close: 100 };
  const block = firstBlock(candles);
  assert.strictEqual(block.invalidated, false);
  assert.notStrictEqual(block.status, "INVALIDATED");
  assert.strictEqual(block.lifecycle.invalidatedIndex, null);
  console.log("Test 31 passed");
}

// TEST 32: A close exactly at the bullish block's lower boundary does not meet the strict invalidation rule.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 100.5, high: 101, low: 99.5, close: 99.5 };
  const block = firstBlock(candles);
  assert.strictEqual(block.invalidated, false);
  assert.strictEqual(block.lifecycle.invalidatedIndex, null);
  console.log("Test 32 passed");
}



// TEST 33: Appending later candles does not rewrite an already-observed bullish lifecycle.
{
  const prefix = candlesWithBreak("BULLISH");
  prefix[21] = { open: 102, high: 102.5, low: 100.75, close: 101.5 };
  prefix[22] = { open: 101.5, high: 102, low: 100, close: 101 };
  const extended = prefix.concat(Array.from({ length: 5 }, () => ({
    open: 103, high: 104, low: 102, close: 103
  })));
  const before = firstBlock(prefix);
  const after = firstBlock(extended);
  assert.strictEqual(before.status, "MITIGATED");
  assert.strictEqual(after.status, before.status);
  assert.deepStrictEqual(after.lifecycle, before.lifecycle);
  console.log("Test 33 passed");
}

// TEST 34: A genuinely new future invalidation may change status without rewriting earlier event indices.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 102, high: 102.5, low: 100.75, close: 101.5 };
  candles[22] = { open: 101.5, high: 102, low: 100, close: 101 };
  const prefix = candles.slice();
  const extended = prefix.concat([
    { open: 100, high: 100.5, low: 98.5, close: 99 },
    { open: 103, high: 104, low: 102, close: 103 }
  ]);
  const before = firstBlock(prefix);
  const after = firstBlock(extended);
  assert.strictEqual(before.status, "MITIGATED");
  assert.strictEqual(after.status, "INVALIDATED");
  assert.strictEqual(after.lifecycle.firstTouchedIndex, before.lifecycle.firstTouchedIndex);
  assert.strictEqual(after.lifecycle.firstMitigatedIndex, before.lifecycle.firstMitigatedIndex);
  assert.strictEqual(after.lifecycle.invalidatedIndex, 25);
  console.log("Test 34 passed");
}

// TEST 35: Candles after invalidation cannot create later touch or mitigation events.
{
  const candles = candlesWithBreak("BULLISH");
  candles[21] = { open: 102, high: 102.5, low: 100.75, close: 101.5 };
  candles[25] = { open: 100, high: 100.5, low: 98.5, close: 99 };
  candles[26] = { open: 99, high: 101, low: 98, close: 100 };
  const block = firstBlock(candles);
  assert.strictEqual(block.status, "INVALIDATED");
  assert.strictEqual(block.lifecycle.invalidatedIndex, 25);
  assert.strictEqual(block.lifecycle.firstMitigatedIndex, null);
  assert.strictEqual(block.lifecycle.firstTouchedIndex, 21);
  console.log("Test 35 passed");
}

// TEST 36: Appending future candles preserves the bearish block's previously observed lifecycle.
{
  const prefix = candlesWithBreak("BEARISH");
  prefix[21] = { open: 96.5, high: 99.25, low: 96, close: 98.5 };
  prefix[22] = { open: 98.5, high: 99.8, low: 98, close: 99.7 };
  const extended = prefix.concat(Array.from({ length: 5 }, () => ({
    open: 97, high: 98, low: 96, close: 97
  })));
  const before = firstBlock(prefix);
  const after = firstBlock(extended);
  assert.strictEqual(before.status, "MITIGATED");
  assert.strictEqual(after.status, before.status);
  assert.deepStrictEqual(after.lifecycle, before.lifecycle);
  console.log("Test 36 passed");
}

// TEST 37: Large future price movement cannot alter the historical displacement or lifecycle metadata.
{
  const baseline = candlesWithBreak("BULLISH");
  baseline[21] = { open: 102, high: 102.5, low: 100.75, close: 101.5 };
  const alteredFuture = baseline.slice();
  alteredFuture[22] = { open: 103, high: 180, low: 102, close: 179 };
  alteredFuture[23] = { open: 179, high: 181, low: 178, close: 180 };
  const original = firstBlock(baseline);
  const changed = firstBlock(alteredFuture);
  assert.strictEqual(changed.displacement.atr, original.displacement.atr);
  assert.strictEqual(changed.displacementIndex, original.displacementIndex);
  assert.deepStrictEqual(changed.lifecycle, original.lifecycle);
  console.log("Test 37 passed");
}

// TEST 38: Displacement quality exposes normalized measurements and a strong rating for a decisive bullish break.
{
  const block = firstBlock(candlesWithBreak("BULLISH"));
  assert.strictEqual(block.displacement.strengthRating, "STRONG");
  assert.ok(block.displacement.bodySizeATR >= 1);
  assert.ok(block.displacement.breakDistanceATR >= 0.10);
  assert.ok(block.displacement.closeLocation >= 0.75);
  assert.ok(Math.abs(
    block.displacement.bodySizeATR - block.displacement.body / block.displacement.atr
  ) < 1e-12);
  console.log("Test 38 passed");
}

// TEST 39: A smaller but adequately sized bullish displacement is classified MODERATE, not STRONG.
{
  const candles = candlesWithBreak("BULLISH");
  candles[20] = { open: 100.5, high: 102.4, low: 100.3, close: 102.3 };
  const block = firstBlock(candles);
  assert.strictEqual(block.displacement.strengthRating, "MODERATE");
  assert.ok(block.displacement.bodySizeATR >= 0.50);
  assert.ok(block.displacement.bodySizeATR < 1);
  assert.ok(block.displacement.breakDistanceATR >= 0.05);
  console.log("Test 39 passed");
}

// TEST 40: A marginal break that fails the normalized break-distance requirement is retained but rated WEAK.
{
  const candles = candlesWithBreak("BULLISH");
  candles[20] = { open: 100.3, high: 102.2, low: 100.2, close: 102.05 };
  const block = firstBlock(candles);
  assert.strictEqual(block.displacement.strengthRating, "WEAK");
  assert.ok(block.displacement.bodySizeATR >= 0.8);
  assert.ok(block.displacement.breakDistanceATR < 0.05);
  console.log("Test 40 passed");
}

// TEST 41: Bearish displacement quality uses mirrored close-location and break measurements.
{
  const block = firstBlock(candlesWithBreak("BEARISH"));
  assert.strictEqual(block.displacement.strengthRating, "STRONG");
  assert.ok(block.displacement.closeLocation <= 0.25);
  assert.ok(block.displacement.breakDistanceATR >= 0.10);
  console.log("Test 41 passed");
}

// TEST 42: Block age is reported as the number of completed candles since displacement.
{
  const block = firstBlock(candlesWithBreak("BULLISH"));
  assert.strictEqual(block.relevance.ageCandles, 4);
  console.log("Test 42 passed");
}

// TEST 43: A current price above a bullish block reports its positive distance from the zone in ATR units.
{
  const block = firstBlock(candlesWithBreak("BULLISH"));
  assert.strictEqual(block.relevance.priceRelation, "ABOVE");
  assert.ok(Math.abs(
    block.relevance.distanceFromPrice - (103 - block.zone.high)
  ) < 1e-12);
  assert.ok(block.relevance.distanceFromPriceATR > 0);
  console.log("Test 43 passed");
}

// TEST 44: A current price inside the block zone has zero distance from the zone.
{
  const candles = candlesWithBreak("BULLISH");
  candles[24] = { open: 100, high: 100.8, low: 99.8, close: 100.5 };
  const block = firstBlock(candles);
  assert.strictEqual(block.relevance.priceRelation, "INSIDE");
  assert.strictEqual(block.relevance.distanceFromPrice, 0);
  assert.strictEqual(block.relevance.distanceFromPriceATR, 0);
  console.log("Test 44 passed");
}

// TEST 45: Relevance distance and age update with new candles without rewriting historical displacement quality.
{
  const baseline = candlesWithBreak("BULLISH");
  const extended = baseline.concat([
    { open: 103, high: 104, low: 102, close: 103 },
    { open: 103, high: 104, low: 102, close: 103 }
  ]);
  const before = firstBlock(baseline);
  const after = firstBlock(extended);
  assert.strictEqual(after.relevance.ageCandles, before.relevance.ageCandles + 2);
  assert.strictEqual(after.displacement.strengthRating, before.displacement.strengthRating);
  assert.strictEqual(after.displacement.bodySizeATR, before.displacement.bodySizeATR);
  assert.strictEqual(after.displacement.breakDistanceATR, before.displacement.breakDistanceATR);
  console.log("Test 45 passed");
}

console.log("All 45 Order Block tests passed.");



