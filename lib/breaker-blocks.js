const { analyzeOrderBlocks } = require("./order-blocks");

function analyzeBreakerBlocks(candles) {
  const orderBlockAnalysis = analyzeOrderBlocks(candles);

  if (!orderBlockAnalysis.success) {
    return orderBlockAnalysis;
  }

  const breakers = [];
  const latestClose = Number(candles[candles.length - 1].close);
  const latestATR = orderBlockAnalysis.statistics.atr;

  // A Breaker Block must originate from the same confirmed Order Block
  // that later failed. Do not independently rediscover a similar-looking zone.
  for (const orderBlock of orderBlockAnalysis.orderBlocks.invalidated) {
    const invalidationIndex = orderBlock.lifecycle?.invalidatedIndex;

    if (
      !Number.isInteger(invalidationIndex) ||
      invalidationIndex <= orderBlock.displacementIndex
    ) continue;

    const breakerDirection = orderBlock.direction === "BULLISH"
      ? "BEARISH"
      : "BULLISH";
    const { high: blockHigh, low: blockLow, midpoint } = orderBlock.zone;

    let retest = null;
    let rejection = null;

    // The retest must occur strictly after the closing-candle invalidation.
    for (let i = invalidationIndex + 1; i < candles.length; i++) {
      const candle = candles[i];
      const candleHigh = Number(candle.high);
      const candleLow = Number(candle.low);
      const candleClose = Number(candle.close);
      const entersZone = candleHigh >= blockLow && candleLow <= blockHigh;

      if (!retest && entersZone) {
        retest = {
          index: i,
          datetime: candle.datetime || null
        };
      }

      if (!retest) continue;

      const confirmsRejection = breakerDirection === "BEARISH"
        ? candleClose < midpoint
        : candleClose > midpoint;

      if (confirmsRejection) {
        rejection = {
          index: i,
          datetime: candle.datetime || null,
          close: candleClose
        };
        break;
      }
    }

    const status = rejection
      ? "REJECTION_CONFIRMED"
      : retest
        ? "RETESTED"
        : "WAITING_FOR_RETEST";

    const ageCandles = candles.length - 1 - orderBlock.displacementIndex;
    const priceRelation = latestClose > blockHigh
      ? "ABOVE"
      : latestClose < blockLow
        ? "BELOW"
        : "INSIDE";
    const distanceFromPrice = priceRelation === "ABOVE"
      ? latestClose - blockHigh
      : priceRelation === "BELOW"
        ? blockLow - latestClose
        : 0;
    const distanceFromPriceATR = Number.isFinite(latestATR) && latestATR > 0
      ? distanceFromPrice / latestATR
      : null;

    // Descriptive context bands, not entry or profitability rules.
    const proximity = distanceFromPriceATR === null
      ? "UNAVAILABLE"
      : distanceFromPriceATR <= 0.5
        ? "NEAR"
        : distanceFromPriceATR <= 1.5
          ? "MODERATE_DISTANCE"
          : "FAR";
    const ageCategory = ageCandles <= 10
      ? "FRESH"
      : ageCandles <= 30
        ? "AGING"
        : "OLD";

    breakers.push({
      direction: breakerDirection,
      type: breakerDirection === "BULLISH"
        ? "BULLISH_BREAKER_BLOCK"
        : "BEARISH_BREAKER_BLOCK",
      originalOrderBlockDirection: orderBlock.direction,
      originIndex: orderBlock.originIndex,
      displacementIndex: orderBlock.displacementIndex,
      originDatetime: orderBlock.originDatetime,
      displacementDatetime: orderBlock.displacementDatetime,
      zone: { high: blockHigh, low: blockLow, midpoint },
      invalidation: {
        index: invalidationIndex,
        datetime: candles[invalidationIndex].datetime || null,
        close: Number(candles[invalidationIndex].close)
      },
      retest,
      rejection,
      displacement: {
        ...orderBlock.displacement
      },
      quality: {
        displacementStrength: orderBlock.displacement.strengthRating,
        bodySizeATR: orderBlock.displacement.bodySizeATR,
        breakDistanceATR: orderBlock.displacement.breakDistanceATR,
        closeLocation: orderBlock.displacement.closeLocation
      },
      relevance: {
        ageCandles,
        ageCategory,
        priceRelation,
        distanceFromPrice,
        distanceFromPriceATR,
        proximity
      },
      sourceOrderBlockStatus: orderBlock.status,
      status
    });
  }

  const bullish = breakers.filter(block => block.direction === "BULLISH");
  const bearish = breakers.filter(block => block.direction === "BEARISH");
  const waitingForRetest = breakers.filter(block => block.status === "WAITING_FOR_RETEST");
  const retested = breakers.filter(block => block.status === "RETESTED");
  const rejectionConfirmed = breakers.filter(block => block.status === "REJECTION_CONFIRMED");

  return {
    success: true,
    status: "ANALYZED",
    breakerBlocks: {
      all: breakers,
      bullish,
      bearish,
      waitingForRetest,
      retested,
      rejectionConfirmed
    },
    statistics: {
      candlesAnalyzed: candles.length,
      totalBreakerBlocks: breakers.length,
      bullishBreakers: bullish.length,
      bearishBreakers: bearish.length,
      waitingForRetest: waitingForRetest.length,
      retested: retested.length,
      rejectionConfirmed: rejectionConfirmed.length,
      freshBreakers: breakers.filter(block => block.relevance.ageCategory === "FRESH").length,
      oldBreakers: breakers.filter(block => block.relevance.ageCategory === "OLD").length,
      nearPriceBreakers: breakers.filter(block => block.relevance.proximity === "NEAR").length,
      farFromPriceBreakers: breakers.filter(block => block.relevance.proximity === "FAR").length
    }
  };
}

module.exports = { analyzeBreakerBlocks };
