const HOUR_MS = 60 * 60 * 1000;

function parseUtc(value) {
  if (typeof value !== "string" || !value.trim()) return NaN;
  const text = value.trim();
  const hasZone = /(?:Z|[+-]\\d{2}:?\\d{2})$/i.test(text);
  return Date.parse(hasZone ? text : text.replace(" ", "T") + "Z");
}

function nthSundayUtc(year, month, occurrence) {
  const first = new Date(Date.UTC(year, month, 1));
  const firstSunday = 1 + ((7 - first.getUTCDay()) % 7);
  return firstSunday + (occurrence - 1) * 7;
}

function isUsDaylightSaving(timestamp) {
  const date = new Date(timestamp);
  const year = date.getUTCFullYear();
  const dstStartDay = nthSundayUtc(year, 2, 2);
  const dstEndDay = nthSundayUtc(year, 10, 1);
  const dstStart = Date.UTC(year, 2, dstStartDay);
  const dstEnd = Date.UTC(year, 10, dstEndDay);
  return timestamp >= dstStart && timestamp < dstEnd;
}

function isExpectedXauDailyRollover(previousTimestamp, currentTimestamp, symbol) {
  if (symbol !== "XAU/USD" || currentTimestamp - previousTimestamp !== 2 * HOUR_MS) return false;
  const previous = new Date(previousTimestamp);
  const current = new Date(currentTimestamp);
  if (previous.toISOString().slice(0, 10) !== current.toISOString().slice(0, 10)) return false;
  const weekday = previous.getUTCDay();
  if (weekday < 1 || weekday > 4) return false;
  const summer = isUsDaylightSaving(previousTimestamp);
  return previous.getUTCHours() === (summer ? 20 : 21) &&
    current.getUTCHours() === (summer ? 22 : 23);
}

/**
 * Reconciles Biquote's short-gap detector with the known XAU/USD daily
 * rollover. It never suppresses a gap at an arbitrary hour. Longer gaps
 * are surfaced separately because they may represent weekends or holidays.
 */
function assessH1SessionGaps(candles, symbol = "XAU/USD") {
  if (!Array.isArray(candles) || candles.length < 2) {
    return {
      success: false, status: "INSUFFICIENT_CANDLES",
      error: "At least two candles are required for H1 gap assessment"
    };
  }

  const expectedSessionGaps = [];
  const unexpectedShortGaps = [];
  const extendedGaps = [];
  let previousTimestamp = -Infinity;

  for (let index = 0; index < candles.length; index++) {
    const candle = candles[index];
    const timestamp = parseUtc(candle?.datetime);
    if (!Number.isFinite(timestamp) || timestamp <= previousTimestamp) {
      return {
        success: false, status: "INVALID_CHRONOLOGY",
        error: "H1 candle timestamps must be valid and strictly increasing",
        invalidIndex: index
      };
    }

    if (index > 0) {
      const difference = timestamp - previousTimestamp;
      if (difference > HOUR_MS * 1.5 && difference <= HOUR_MS * 3.5) {
        const gap = {
          previousCandle: candles[index - 1].datetime,
          nextCandle: candle.datetime,
          missingCandles: Math.max(0, Math.round(difference / HOUR_MS) - 1)
        };
        if (isExpectedXauDailyRollover(previousTimestamp, timestamp, symbol)) {
          expectedSessionGaps.push({ ...gap, reason: "XAU_DAILY_ROLLOVER" });
        } else {
          unexpectedShortGaps.push({ ...gap, reason: "UNCLASSIFIED_SHORT_GAP" });
        }
      } else if (difference > HOUR_MS * 3.5) {
        extendedGaps.push({
          previousCandle: candles[index - 1].datetime,
          nextCandle: candle.datetime,
          elapsedHours: difference / HOUR_MS,
          reason: "EXTENDED_SESSION_GAP_REQUIRES_REVIEW"
        });
      }
    }
    previousTimestamp = timestamp;
  }

  return {
    success: unexpectedShortGaps.length === 0,
    status: unexpectedShortGaps.length ? "UNEXPECTED_GAPS_FOUND" : "SESSION_GAPS_RECONCILED",
    symbol,
    interval: "1h",
    providerCountedShortGaps: expectedSessionGaps.length + unexpectedShortGaps.length,
    expectedSessionGaps,
    unexpectedShortGaps,
    extendedGaps,
    extendedGapReviewRequired: extendedGaps.length > 0,
    note: "Only the recurring XAU/USD daily rollover gap is automatically classified as expected. Extended gaps remain visible for manual session/holiday review."
  };
}

module.exports = { assessH1SessionGaps, isExpectedXauDailyRollover };
