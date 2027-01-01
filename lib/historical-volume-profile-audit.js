const { analyzeVolumeProfile } = require("./volume-profile");

const DEFAULT_WINDOWS = [
  { name: "rolling24H1", candles: 24 },
  { name: "rolling120H1", candles: 120 }
];

function summarizeCheckpoint(result, candle, asOfIndex, windowCandles, previous) {
  const profile = result.volumeProfile;
  const current = {
    asOfIndex,
    datetime: candle.datetime || null,
    windowCandles,
    latestClose: profile.latestClose,
    marketLocation: profile.marketLocation,
    poc: profile.poc.price,
    vah: profile.valueArea.vah,
    val: profile.valueArea.val,
    valueAreaVolumePercentage: profile.valueArea.volumePercentage,
    valueAreaWidth: profile.valueArea.vah - profile.valueArea.val,
    highVolumeNodes: profile.highVolumeNodes.map(node => ({
      price: node.price,
      volume: node.volume
    })),
    lowVolumeNodes: profile.lowVolumeNodes.map(node => ({
      price: node.price,
      volume: node.volume
    })),
    totalProviderVolume: result.statistics.totalVolume
  };

  current.changeFromPreviousValidCheckpoint = previous ? {
    poc: current.poc - previous.poc,
    vah: current.vah - previous.vah,
    val: current.val - previous.val,
    valueAreaWidth: current.valueAreaWidth - previous.valueAreaWidth
  } : null;

  return current;
}

function auditHistoricalVolumeProfiles(candles, options = {}) {
  if (!Array.isArray(candles)) {
    throw new Error("Historical Volume Profile audit requires a candle array");
  }

  const windows = options.windows || DEFAULT_WINDOWS;
  if (!Array.isArray(windows) || windows.length === 0) {
    throw new Error("At least one Volume Profile window is required");
  }

  const names = new Set();
  for (const window of windows) {
    if (
      !window ||
      typeof window.name !== "string" ||
      !window.name.trim() ||
      names.has(window.name) ||
      !Number.isInteger(window.candles) ||
      window.candles < 20
    ) {
      throw new Error("Each Volume Profile window needs a unique name and at least 20 candles");
    }
    names.add(window.name);
  }

  const results = {};
  for (const window of windows) {
    const checkpoints = [];
    let validCheckpoints = 0;
    let unavailableCheckpoints = 0;
    let previousValid = null;
    const locationCounts = {};

    for (
      let asOfIndex = window.candles - 1;
      asOfIndex < candles.length;
      asOfIndex++
    ) {
      const candle = candles[asOfIndex];
      const slice = candles.slice(
        asOfIndex - window.candles + 1,
        asOfIndex + 1
      );
      const analysis = analyzeVolumeProfile(slice);

      if (!analysis.success) {
        unavailableCheckpoints++;
        checkpoints.push({
          asOfIndex,
          datetime: candle?.datetime || null,
          windowCandles: window.candles,
          status: "UNAVAILABLE",
          reason: analysis.error || "Volume Profile analysis unavailable"
        });
        previousValid = null;
        continue;
      }

      const checkpoint = summarizeCheckpoint(
        analysis,
        candle,
        asOfIndex,
        window.candles,
        previousValid
      );
      checkpoint.status = "ANALYZED";
      checkpoints.push(checkpoint);
      validCheckpoints++;
      locationCounts[checkpoint.marketLocation] =
        (locationCounts[checkpoint.marketLocation] || 0) + 1;
      previousValid = checkpoint;
    }

    results[window.name] = {
      requestedWindowCandles: window.candles,
      checkpointsAttempted: checkpoints.length,
      validCheckpoints,
      unavailableCheckpoints,
      marketLocationCounts: locationCounts,
      checkpoints
    };
  }

  return {
    success: true,
    status: "HISTORICAL_VOLUME_PROFILE_AUDIT_COMPLETE",
    methodology: {
      checkpointTiming: "After each completed H1 candle; no future candles are included",
      windows: "Rolling windows count completed provider H1 candles, not wall-clock hours",
      distribution: "Candle volume allocated proportionally across candle price ranges",
      exactVolumeAtPrice: false,
      providerVolumeScope: "Dukascopy feed-reported traded volume; not consolidated market-wide XAU/USD volume",
      volumeUnits: "millions, explicitly requested from Dukascopy",
      tickVolumeUsed: false,
      tradeSignalsGenerated: false
    },
    sample: {
      candlesReceived: candles.length,
      firstDatetime: candles[0]?.datetime || null,
      latestDatetime: candles[candles.length - 1]?.datetime || null
    },
    windows: results
  };
}

module.exports = {
  auditHistoricalVolumeProfiles,
  DEFAULT_WINDOWS
};
