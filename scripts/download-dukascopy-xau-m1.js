const fs = require("fs");
const path = require("path");

const LOOKBACK_DAYS = Number(process.env.DUKASCOPY_LOOKBACK_DAYS || 90);
const SPREAD_POINTS = Number(process.env.DUKASCOPY_TEST_SPREAD_POINTS || 35);
const MINIMUM_COVERAGE = 0.25;
const MINUTE_MS = 60_000;

function monthRanges(from, to) {
  const ranges = [];
  let cursor = new Date(from + "T00:00:00Z");
  while (cursor.toISOString().slice(0, 10) < to) {
    const next = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
    const end = next.toISOString().slice(0, 10) < to ? next.toISOString().slice(0, 10) : to;
    ranges.push({ from: cursor.toISOString().slice(0, 10), to: end });
    cursor = next;
  }
  return ranges;
}

function normalize(rows, now) {
  if (!Array.isArray(rows)) throw new Error("Dukascopy response is not an array");
  const completedBefore = Math.floor(now / MINUTE_MS) * MINUTE_MS;
  const byTime = new Map();
  for (const row of rows) {
    const timestamp = Number(row?.timestamp);
    const values = [row?.open, row?.high, row?.low, row?.close].map(Number);
    if (!Number.isFinite(timestamp) || timestamp % MINUTE_MS !== 0) {
      throw new Error("Invalid or off-minute Dukascopy timestamp");
    }
    if (timestamp >= completedBefore) continue;
    const [open, high, low, close] = values;
    if (!values.every(Number.isFinite) || values.some(v => v <= 0) ||
        high < low || high < open || high < close || low > open || low > close) {
      throw new Error("Invalid Dukascopy OHLC row at " + new Date(timestamp).toISOString());
    }
    const key = Math.floor(timestamp / 1000);
    if (byTime.has(key)) throw new Error("Duplicate M1 timestamp: " + key);
    const volume = Number(row.volume);
    byTime.set(key, {
      epoch: key, open, high, low, close,
      volume: Number.isFinite(volume) && volume > 0 ? Math.round(volume) : 0,
      spread: SPREAD_POINTS
    });
  }
  return [...byTime.values()].sort((a, b) => a.epoch - b.epoch);
}

async function main() {
  if (!Number.isInteger(LOOKBACK_DAYS) || LOOKBACK_DAYS < 30 || LOOKBACK_DAYS > 180) {
    throw new Error("DUKASCOPY_LOOKBACK_DAYS must be 30..180");
  }
  if (!Number.isInteger(SPREAD_POINTS) || SPREAD_POINTS < 1 || SPREAD_POINTS > 2000) {
    throw new Error("DUKASCOPY_TEST_SPREAD_POINTS must be 1..2000");
  }

  const now = Date.now();
  const to = new Date(now).toISOString().slice(0, 10);
  const from = new Date(now - LOOKBACK_DAYS * 86_400_000).toISOString().slice(0, 10);
  const { getHistoricalRates } = await import("dukascopy-node");
  const allRows = [];
  const ranges = monthRanges(from, to);
  console.log("Dukascopy XAUUSD BID M1 download: " + from + " to " + to + " (end exclusive)");
  console.log("Configured synthetic tester spread: " + SPREAD_POINTS + " points; this is a scenario, not measured Exness spread.");

  for (let i = 0; i < ranges.length; i++) {
    const range = ranges[i];
    console.log("[M1 " + (i + 1) + "/" + ranges.length + "] " + range.from + " to " + range.to);
    const rows = await getHistoricalRates({
      instrument: "xauusd",
      dates: range,
      timeframe: "m1",
      priceType: "bid",
      format: "json",
      volumes: true,
      ignoreFlats: true,
      batchSize: 5,
      pauseBetweenBatchesMs: 1000,
      rateLimitRetryCount: 4,
      retryCount: 3,
      pauseBetweenRetriesMs: 1000,
      retryOnEmpty: false,
      failAfterRetryCount: true,
      useCache: true,
      cacheFolderPath: ".dukascopy-m1-cache"
    });
    if (!Array.isArray(rows)) throw new Error("M1 download did not return an array for " + range.from);
    allRows.push(...rows);
    console.log("Received " + rows.length + " rows for this segment.");
  }

  const candles = normalize(allRows, now);
  const minimum = Math.floor(LOOKBACK_DAYS * 24 * 60 * MINIMUM_COVERAGE);
  if (candles.length < minimum) {
    throw new Error("Insufficient history: " + candles.length + " M1 bars; expected at least " + minimum);
  }

  let missing = 0;
  for (let i = 1; i < candles.length; i++) {
    const elapsed = candles[i].epoch - candles[i - 1].epoch;
    if (elapsed > 60) missing += Math.max(0, Math.round(elapsed / 60) - 1);
  }

  const outputDir = path.join(process.cwd(), "mt5", "data");
  fs.mkdirSync(outputDir, { recursive: true });
  const csvPath = path.join(outputDir, "dukascopy_xauusd_m1.csv");
  const csv = candles.map(c => [c.epoch,c.open,c.high,c.low,c.close,c.volume,c.spread].join(",")).join("\n") + "\n";
  fs.writeFileSync(csvPath, csv, "utf8");

  const nonzeroVolumeBars = candles.filter(c => c.volume > 0).length;
  const manifest = {
    instrument: "XAUUSD",
    source: "Dukascopy BID M1",
    startUtc: new Date(candles[0].epoch * 1000).toISOString(),
    endUtc: new Date(candles[candles.length - 1].epoch * 1000).toISOString(),
    completedM1Bars: candles.length,
    missingMinuteSlotsBetweenReturnedBars: missing,
    nonzeroVolumeBars,
    zeroVolumeBars: candles.length - nonzeroVolumeBars,
    configuredSyntheticSpreadPoints: SPREAD_POINTS,
    spreadWarning: "Spread is a fixed test scenario, not measured Exness historical spread.",
    volumeWarning: nonzeroVolumeBars === 0 ? "Dukascopy export supplied zero volume for every M1 bar; volume-based filters are unavailable in this dataset." : "Dukascopy volume is provider feed volume, not consolidated XAUUSD traded volume.",
    tickWarning: "M1 OHLC is imported; Strategy Tester will synthesize intraminute ticks. These are not real Dukascopy or Exness ticks.",
    csvBytes: Buffer.byteLength(csv)
  };
  fs.writeFileSync(path.join(outputDir, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  console.log(JSON.stringify(manifest, null, 2));
}

main().catch(error => {
  console.error(error?.stack || error);
  process.exitCode = 1;
});
