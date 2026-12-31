const { analyzeOrderBlocks } = require("./order-blocks");
const { analyzeBreakerBlocks } = require("./breaker-blocks");

function candleEvidence(candles, index) {
  if (!Number.isInteger(index) || index < 0 || index >= candles.length) return null;
  const candle = candles[index];
  return {
    index,
    datetime: typeof candle.datetime === "string" ? candle.datetime : null,
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close
  };
}

function sourceKey(block) {
  return [block.direction || null, block.originIndex ?? null, block.displacementIndex ?? null].join(":");
}

function classifySource(block, breaker, setupDirection, sweepIndex, structureIndex) {
  const breakerDirection = block.direction === "BULLISH" ? "BEARISH" : "BULLISH";
  if (breakerDirection !== setupDirection) {
    return { blockingStage: "DIRECTION", blockingReason: "BREAKER_DIRECTION_DOES_NOT_MATCH_BASE_SETUP" };
  }
  if (block.status !== "INVALIDATED" || block.invalidated !== true) {
    return { blockingStage: "SOURCE_INVALIDATION", blockingReason: "SOURCE_ORDER_BLOCK_NOT_INVALIDATED" };
  }
  if (!breaker) {
    return { blockingStage: "BREAKER_CREATION", blockingReason: "INVALIDATED_SOURCE_HAS_NO_BREAKER_RECORD" };
  }
  if (!Number.isInteger(block.displacementIndex) || block.displacementIndex <= sweepIndex) {
    return { blockingStage: "SOURCE_CHRONOLOGY", blockingReason: "SOURCE_DISPLACEMENT_AT_OR_BEFORE_SWEEP" };
  }
  if (block.displacementIndex > structureIndex) {
    return { blockingStage: "SOURCE_CHRONOLOGY", blockingReason: "SOURCE_DISPLACEMENT_AFTER_STRUCTURE" };
  }
  if (!breaker.retest || !Number.isInteger(breaker.retest.index) ||
      breaker.retest.index <= breaker.invalidation.index) {
    return { blockingStage: "RETEST", blockingReason: "AWAITING_POST_INVALIDATION_RETEST" };
  }
  if (!breaker.rejection || !Number.isInteger(breaker.rejection.index) ||
      breaker.rejection.index < breaker.retest.index) {
    return { blockingStage: "REJECTION", blockingReason: "AWAITING_REJECTION_AFTER_RETEST" };
  }
  if (breaker.rejection.index <= structureIndex) {
    return { blockingStage: "REJECTION_CHRONOLOGY", blockingReason: "REJECTION_NOT_AFTER_STRUCTURE_CONFIRMATION" };
  }
  const zone = breaker.zone;
  if (!zone || !Number.isFinite(zone.high) || !Number.isFinite(zone.low) ||
      !Number.isFinite(zone.midpoint) || zone.high <= zone.low ||
      zone.midpoint < zone.low || zone.midpoint > zone.high) {
    return { blockingStage: "ZONE_VALIDATION", blockingReason: "BREAKER_ZONE_INVALID" };
  }
  return { blockingStage: "COMPLETE", blockingReason: "BREAKER_SEQUENCE_ELIGIBLE" };
}

function buildOrderBlockBreakerAudit(candles, backtest) {
  if (!Array.isArray(candles) || !backtest || !Array.isArray(backtest.snapshots)) {
    return { success: false, error: "Completed candles and walk-forward snapshots are required" };
  }

  const baseSnapshots = backtest.snapshots.filter(snapshot =>
    snapshot && snapshot.baseConfirmed === true &&
    Number.isInteger(snapshot.asOfIndex) && snapshot.asOfIndex >= 0 &&
    snapshot.asOfIndex < candles.length &&
    Number.isInteger(snapshot.sweepIndex) &&
    Number.isInteger(snapshot.structureIndex) &&
    snapshot.structureIndex > snapshot.sweepIndex &&
    ["BULLISH", "BEARISH"].includes(snapshot.direction)
  );

  const auditedSnapshots = baseSnapshots.map(snapshot => {
    const prefix = candles.slice(0, snapshot.asOfIndex + 1);
    const orderBlockAnalysis = analyzeOrderBlocks(prefix);
    const breakerAnalysis = analyzeBreakerBlocks(prefix);
    if (!orderBlockAnalysis.success || !breakerAnalysis.success) {
      return {
        asOfIndex: snapshot.asOfIndex,
        datetime: snapshot.datetime || null,
        direction: snapshot.direction,
        sweepIndex: snapshot.sweepIndex,
        structureIndex: snapshot.structureIndex,
        status: "AUDIT_UNAVAILABLE",
        reason: orderBlockAnalysis.error || breakerAnalysis.error || "Order Block or Breaker analysis failed",
        orderBlocks: []
      };
    }

    const breakers = breakerAnalysis.breakerBlocks.all;
    const orderBlocks = orderBlockAnalysis.orderBlocks.all.map(block => {
      const breakerDirection = block.direction === "BULLISH" ? "BEARISH" : "BULLISH";
      const breaker = breakers.find(candidate =>
        candidate.direction === breakerDirection &&
        candidate.originalOrderBlockDirection === block.direction &&
        candidate.originIndex === block.originIndex &&
        candidate.displacementIndex === block.displacementIndex
      ) || null;
      const classification = classifySource(
        block, breaker, snapshot.direction, snapshot.sweepIndex, snapshot.structureIndex
      );
      // Preserve the legacy first-failure reason while exposing the two
      // independent source-level prerequisites without precedence masking.
      const blockingReasons = [];
      if (breakerDirection !== snapshot.direction) {
        blockingReasons.push("BREAKER_DIRECTION_DOES_NOT_MATCH_BASE_SETUP");
      }
      if (block.status !== "INVALIDATED" || block.invalidated !== true) {
        blockingReasons.push("SOURCE_ORDER_BLOCK_NOT_INVALIDATED");
      }
      if (!blockingReasons.includes(classification.blockingReason)) {
        blockingReasons.push(classification.blockingReason);
      }
      const eventIndices = [
        block.originIndex,
        block.displacementIndex,
        block.lifecycle?.invalidatedIndex,
        breaker?.retest?.index,
        breaker?.rejection?.index
      ];
      const evidence = [...new Set(eventIndices)]
        .map(index => candleEvidence(prefix, index))
        .filter(Boolean)
        .sort((a, b) => a.index - b.index);

      return {
        source: {
          direction: block.direction,
          originIndex: block.originIndex,
          originDatetime: block.originDatetime || null,
          displacementIndex: block.displacementIndex,
          displacementDatetime: block.displacementDatetime || null,
          zone: { ...block.zone },
          status: block.status,
          invalidated: block.invalidated === true,
          invalidationIndex: block.lifecycle?.invalidatedIndex ?? null,
          displacementQuality: block.displacement || null
        },
        breaker: breaker ? {
          direction: breaker.direction,
          status: breaker.status,
          retest: breaker.retest || null,
          rejection: breaker.rejection || null,
          zone: breaker.zone,
          sourceOrderBlockStatus: breaker.sourceOrderBlockStatus
        } : null,
        blockingStage: classification.blockingStage,
        blockingReason: classification.blockingReason,
        blockingReasons,
        candleEvidence: evidence,
        sourceReuse: {
          distinctSweepIndices: [snapshot.sweepIndex],
          distinctSweepCount: 1,
          reusedAcrossIndependentSweeps: false
        }
      };
    });

    return {
      asOfIndex: snapshot.asOfIndex,
      datetime: snapshot.datetime || null,
      direction: snapshot.direction,
      sweepIndex: snapshot.sweepIndex,
      structureIndex: snapshot.structureIndex,
      status: "AUDITED",
      orderBlockCount: orderBlocks.length,
      invalidatedOrderBlockCount: orderBlocks.filter(item => item.source.invalidated).length,
      breakerCount: orderBlocks.filter(item => item.breaker !== null).length,
      eligibleBreakerCount: orderBlocks.filter(item => item.blockingReason === "BREAKER_SEQUENCE_ELIGIBLE").length,
      orderBlocks
    };
  });

  const reuse = new Map();
  for (const snapshot of auditedSnapshots) {
    for (const item of snapshot.orderBlocks || []) {
      const key = sourceKey({
        direction: item.source.direction,
        originIndex: item.source.originIndex,
        displacementIndex: item.source.displacementIndex
      });
      if (!reuse.has(key)) reuse.set(key, new Set());
      reuse.get(key).add(snapshot.sweepIndex);
    }
  }
  for (const snapshot of auditedSnapshots) {
    for (const item of snapshot.orderBlocks || []) {
      const key = sourceKey({
        direction: item.source.direction,
        originIndex: item.source.originIndex,
        displacementIndex: item.source.displacementIndex
      });
      const distinctSweepIndices = [...(reuse.get(key) || [])].sort((a, b) => a - b);
      item.sourceReuse = {
        distinctSweepIndices,
        distinctSweepCount: distinctSweepIndices.length,
        reusedAcrossIndependentSweeps: distinctSweepIndices.length > 1
      };
    }
  }

  const blockingReasonCounts = {};
  const independentBlockingReasonCounts = {};
  const uniqueSources = new Map();
  let totalOrderBlocks = 0;
  let totalInvalidated = 0;
  let totalBreakers = 0;
  let totalEligible = 0;
  for (const snapshot of auditedSnapshots) {
    for (const item of snapshot.orderBlocks || []) {
      totalOrderBlocks++;
      if (item.source.invalidated) totalInvalidated++;
      if (item.breaker) totalBreakers++;
      if (item.blockingReason === "BREAKER_SEQUENCE_ELIGIBLE") totalEligible++;
      blockingReasonCounts[item.blockingReason] = (blockingReasonCounts[item.blockingReason] || 0) + 1;
      for (const reason of item.blockingReasons || [item.blockingReason]) {
        independentBlockingReasonCounts[reason] = (independentBlockingReasonCounts[reason] || 0) + 1;
      }
      const key = sourceKey(item.source);
      if (!uniqueSources.has(key)) {
        uniqueSources.set(key, {
          invalidated: item.source.invalidated,
          hasBreaker: item.breaker !== null,
          eligible: item.blockingReason === "BREAKER_SEQUENCE_ELIGIBLE",
          blockingReasons: new Set(item.blockingReasons || [item.blockingReason])
        });
      } else {
        const source = uniqueSources.get(key);
        // A source can transition from active to invalidated as later
        // walk-forward snapshots become available. Preserve that lifecycle
        // progression in the deduplicated source record.
        source.invalidated ||= item.source.invalidated;
        source.hasBreaker ||= item.breaker !== null;
        source.eligible ||= item.blockingReason === "BREAKER_SEQUENCE_ELIGIBLE";
        for (const reason of item.blockingReasons || [item.blockingReason]) source.blockingReasons.add(reason);
      }
    }
  }
  // Unique-source lifecycle flags reflect the furthest state observed across snapshots.\n  const uniqueSourceRecords = [...uniqueSources.values()];
  const uniqueBlockingReasonCounts = {};
  for (const source of uniqueSourceRecords) {
    for (const reason of source.blockingReasons) {
      uniqueBlockingReasonCounts[reason] = (uniqueBlockingReasonCounts[reason] || 0) + 1;
    }
  }

  return {
    success: true,
    method: "AS_OF_BASE_CONFLUENCE_ORDER_BLOCK_BREAKER_LIFECYCLE_AUDIT",
    lookAheadProtected: true,
    snapshotsAudited: auditedSnapshots.length,
    summary: {
      // Existing totals remain snapshot-observation counts for compatibility.
      totalOrderBlocks,
      invalidatedOrderBlocks: totalInvalidated,
      breakerRecords: totalBreakers,
      eligibleBreakerSequences: totalEligible,
      blockingReasonCounts,
      independentBlockingReasonCounts,
      snapshotObservationCounts: {
        totalOrderBlocks,
        invalidatedOrderBlocks: totalInvalidated,
        breakerRecords: totalBreakers,
        eligibleBreakerSequences: totalEligible
      },
      uniqueSourceCounts: {
        totalOrderBlocks: uniqueSources.size,
        invalidatedOrderBlocks: uniqueSourceRecords.filter(source => source.invalidated).length,
        breakerRecords: uniqueSourceRecords.filter(source => source.hasBreaker).length,
        eligibleBreakerSequences: uniqueSourceRecords.filter(source => source.eligible).length,
        blockingReasonCounts: uniqueBlockingReasonCounts
      }
    },
    snapshots: auditedSnapshots,
    limitations: [
      "The audit evaluates Order Blocks and Breakers only at as-of snapshots where base sweep/structure/FVG/Order Block confluence was confirmed.",
      "Each snapshot uses only candles available through its as-of index; later candles cannot alter its audit.",
      "Eligibility is a diagnostic comparison with the existing Breaker chronology and lifecycle requirements; no strategy rules or signals are changed."
    ]
  };
}

module.exports = { buildOrderBlockBreakerAudit };
