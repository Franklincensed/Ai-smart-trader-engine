function validZone(zone) {
  return zone && Number.isFinite(zone.high) && Number.isFinite(zone.low) &&
    zone.high > zone.low &&
    Number.isFinite(zone.midpoint) &&
    zone.midpoint >= zone.low && zone.midpoint <= zone.high;
}

function withSharedOrderBlockStop(signal) {
  const zone = signal?.setupEvidence?.orderBlock?.zone;
  return {
    ...signal,
    riskStopZone: validZone(zone) ? { high: zone.high, low: zone.low, midpoint: zone.midpoint } : null,
    riskStopSource: "SAME_ORDER_BLOCK_ZONE_FOR_ALL_BREAKER_VARIANTS"
  };
}

function buildSweepStructureAblationVariants(backtest) {
  if (!backtest || backtest.success !== true || !Array.isArray(backtest.snapshots) ||
      !Array.isArray(backtest.signals)) {
    return { success: false, error: "A successful walk-forward result with snapshots and signals is required" };
  }

  const mandatoryBySetup = new Map();
  for (const signal of backtest.signals) {
    const normalized = withSharedOrderBlockStop(signal);
    if (!validZone(normalized.riskStopZone)) continue;
    const key = [signal.direction, signal.sweepIndex, signal.structureIndex].join(":");
    if (!mandatoryBySetup.has(key)) mandatoryBySetup.set(key, normalized);
  }
  const mandatorySignals = [...mandatoryBySetup.values()];
  const baseSetups = new Map();
  for (const snapshot of backtest.snapshots) {
    if (!snapshot || snapshot.baseConfirmed !== true) continue;
    const key = [
      snapshot.direction,
      snapshot.sweepIndex,
      snapshot.structureIndex
    ].join(":");
    if (!baseSetups.has(key)) baseSetups.set(key, snapshot);
  }

  const optionalSignals = [...baseSetups.values()].map(snapshot => ({
    ...withSharedOrderBlockStop(snapshot),
    breakerPolicy: "OPTIONAL_NON_BLOCKING",
    breakerObservedAtEntry: snapshot.breakerConfirmed === true,
    breakerStatusAtEntry: snapshot.breakerStatus || null
  })).filter(signal => validZone(signal.riskStopZone));
  const noBreakerSignals = [...baseSetups.values()].map(snapshot => ({
    ...withSharedOrderBlockStop(snapshot),
    breakerPolicy: "DISABLED",
    breakerEvidenceUsed: false
  })).filter(signal => validZone(signal.riskStopZone));

  return {
    success: true,
    method: "SAME_WALK_FORWARD_SNAPSHOTS_AND_SHARED_ORDER_BLOCK_STOP",
    variants: {
      mandatory: {
        policy: "MANDATORY",
        description: "A trade is eligible only after base confluence and a fully confirmed Breaker lifecycle.",
        signals: mandatorySignals
      },
      optional: {
        policy: "OPTIONAL_NON_BLOCKING",
        description: "A trade is eligible at first base-confluence confirmation; Breaker is recorded only as non-blocking evidence available at that decision time.",
        signals: optionalSignals
      },
      noBreaker: {
        policy: "DISABLED",
        description: "A trade is eligible at first base-confluence confirmation; Breaker evidence is not used.",
        signals: noBreakerSignals
      }
    },
    controls: {
      sameCandles: true,
      sameBaseConfluence: true,
      sameEntryTimingForOptionalAndNoBreaker: true,
      sameStopZone: "Selected confirmed Order Block zone for all three variants",
      sameExecutionModel: true,
      futureBreakerEvidenceUsedForEntry: false
    }
  };
}

module.exports = { buildSweepStructureAblationVariants };
