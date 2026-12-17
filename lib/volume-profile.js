const MIN_CANDLES = 20;
const PROFILE_BINS = 24;
const VALUE_AREA_PERCENT = 0.70;
const HVN_FACTOR = 1.5;
const LVN_FACTOR = 0.5;

function validateCandles(candles) {
  if (
    !Array.isArray(candles) ||
    candles.length < MIN_CANDLES
  ) {
    return {
      success: false,
      error: `At least ${MIN_CANDLES} candles are required`
    };
  }

  let aggregateVolume = 0;

  for (const candle of candles) {
    if (
      !candle ||
      typeof candle !== "object" ||
      Array.isArray(candle)
    ) {
      return {
        success: false,
        error: "Invalid candle data"
      };
    }

    const rawValues = [
      candle.open,
      candle.high,
      candle.low,
      candle.close,
      candle.volume
    ];

    if (
      rawValues.some(
        value =>
          typeof value !== "number" &&
          typeof value !== "string"
      )
    ) {
      return {
        success: false,
        error: "Invalid OHLC or volume data"
      };
    }

    if (
      rawValues.some(
        value =>
          typeof value === "string" &&
          value.trim().length === 0
      )
    ) {
      return {
        success: false,
        error: "Invalid OHLC or volume data"
      };
    }

    let open;
    let high;
    let low;
    let close;
    let volume;

    try {
      open = Number(candle.open);
      high = Number(candle.high);
      low = Number(candle.low);
      close = Number(candle.close);
      volume = Number(candle.volume);
    } catch (error) {
      return {
        success: false,
        error: "Invalid OHLC or volume data"
      };
    }

    if (
      ![
        open,
        high,
        low,
        close,
        volume
      ].every(Number.isFinite) ||
      high < low ||
      open > high ||
      open < low ||
      close > high ||
      close < low ||
      volume < 0
    ) {
      return {
        success: false,
        error: "Invalid OHLC or volume data"
      };
    }

    if (volume <= 0) {
      return {
        success: false,
        error: "Genuine positive volume data is unavailable"
      };
    }

    aggregateVolume += volume;

    if (!Number.isFinite(aggregateVolume)) {
      return {
        success: false,
        error: "Aggregate volume exceeds the supported numeric range"
      };
    }
  }

  return { success: true };
}

function buildVolumeProfile(candles) {
  const lowestPrice = Math.min(
    ...candles.map(c => Number(c.low))
  );

  const highestPrice = Math.max(
    ...candles.map(c => Number(c.high))
  );

  const priceRange = highestPrice - lowestPrice;

  if (
    !Number.isFinite(priceRange) ||
    priceRange <= 0
  ) {
    return {
      success: false,
      error: "Invalid price range"
    };
  }

  const binSize = priceRange / PROFILE_BINS;

  if (
    !Number.isFinite(binSize) ||
    binSize <= 0
  ) {
    return {
      success: false,
      error: "Invalid price bin size"
    };
  }

  const bins = Array.from(
    { length: PROFILE_BINS },
    (_, index) => ({
      index,
      low: lowestPrice + index * binSize,
      high: lowestPrice + (index + 1) * binSize,
      midpoint:
        lowestPrice + (index + 0.5) * binSize,
      volume: 0
    })
  );

  // Reject invalid or zero-width price bins.
  if (
    bins.some(
      bin =>
        !Number.isFinite(bin.low) ||
        !Number.isFinite(bin.high) ||
        !Number.isFinite(bin.midpoint) ||
        bin.high <= bin.low ||
        bin.midpoint <= bin.low ||
        bin.midpoint >= bin.high
    )
  ) {
    return {
      success: false,
      error: "Invalid price bin boundaries"
    };
  }

  for (const candle of candles) {
    const candleLow = Number(candle.low);
    const candleHigh = Number(candle.high);
    const volume = Number(candle.volume);

    const candleRange = candleHigh - candleLow;

    if (candleRange <= 0) {
      const index = Math.min(
        PROFILE_BINS - 1,
        Math.floor(
          (candleLow - lowestPrice) / binSize
        )
      );

      const previousBinVolume = bins[index].volume;
      const updatedBinVolume =
        previousBinVolume + volume;

      if (!Number.isFinite(updatedBinVolume)) {
        return {
          success: false,
          error: "Volume allocation overflow"
        };
      }

      if (
        volume > 0 &&
        updatedBinVolume === previousBinVolume
      ) {
        return {
          success: false,
          error: "Volume allocation lost to floating-point precision"
        };
      }

      if (
        previousBinVolume > 0 &&
        updatedBinVolume === volume
      ) {
        return {
          success: false,
          error: "Previously accumulated volume lost to floating-point precision"
        };
      }

      bins[index].volume = updatedBinVolume;

      continue;
    }

    let allocatedVolume = 0;
    const allocations = [];

    for (const bin of bins) {
      const overlap = Math.max(
        0,
        Math.min(candleHigh, bin.high) -
        Math.max(candleLow, bin.low)
      );

      if (overlap > 0) {
        allocations.push({
          bin,
          overlap
        });
      }
    }

    for (let i = 0; i < allocations.length; i++) {
      const item = allocations[i];

      const allocationRatio = item.overlap / candleRange;
      const proportionalAllocation = volume * allocationRatio;

      const allocation =
        i === allocations.length - 1
          ? volume - allocatedVolume
          : proportionalAllocation;

      if (
        !Number.isFinite(allocation) ||
        allocation <= 0
      ) {
        return {
          success: false,
          error: "Invalid volume allocation"
        };
      }

      const previousBinVolume = item.bin.volume;

      const newBinVolume =
        previousBinVolume + allocation;

      if (!Number.isFinite(newBinVolume)) {
        return {
          success: false,
          error: "Volume allocation overflow"
        };
      }

      if (
        allocation > 0 &&
        newBinVolume === previousBinVolume
      ) {
        return {
          success: false,
          error: "Volume allocation lost to floating-point precision"
        };
      }

      if (
        previousBinVolume > 0 &&
        newBinVolume === allocation
      ) {
        return {
          success: false,
          error: "Previously accumulated volume lost to floating-point precision"
        };
      }

      item.bin.volume = newBinVolume;

      const updatedAllocatedVolume =
        allocatedVolume + allocation;

      if (!Number.isFinite(updatedAllocatedVolume)) {
        return {
          success: false,
          error: "Volume allocation overflow"
        };
      }

      if (
        allocation > 0 &&
        updatedAllocatedVolume === allocatedVolume
      ) {
        return {
          success: false,
          error: "Volume allocation lost to floating-point precision"
        };
      }

      if (
        allocatedVolume > 0 &&
        updatedAllocatedVolume === allocation
      ) {
        return {
          success: false,
          error: "Previously allocated volume lost to floating-point precision"
        };
      }

      allocatedVolume = updatedAllocatedVolume;
    }
  }

  if (
    bins.some(
      bin =>
        !Number.isFinite(bin.volume) ||
        bin.volume < 0
    )
  ) {
    return {
      success: false,
      error: "Invalid volume profile bins"
    };
  }

  return {
    success: true,
    bins,
    binSize,
    lowestPrice,
    highestPrice
  };
}

function calculateValueArea(bins, pocIndex) {
  const totalVolume = bins.reduce(
    (sum, bin) => sum + bin.volume,
    0
  );

  const targetVolume =
    totalVolume * VALUE_AREA_PERCENT;

  const comparisonTolerance =
    Number.EPSILON *
    Math.max(
      Math.abs(totalVolume),
      Math.abs(targetVolume)
    ) *
    4;

  let accumulatedVolume = bins[pocIndex].volume;

  let lowerIndex = pocIndex;
  let upperIndex = pocIndex;

  while (
    targetVolume - accumulatedVolume >
    comparisonTolerance
  ) {
    const lowerVolume =
      lowerIndex > 0
        ? bins[lowerIndex - 1].volume
        : -1;

    const upperVolume =
      upperIndex < bins.length - 1
        ? bins[upperIndex + 1].volume
        : -1;

    if (lowerVolume === -1 && upperVolume === -1) {
      break;
    }

    if (upperVolume > lowerVolume) {
      upperIndex++;
      accumulatedVolume += bins[upperIndex].volume;
    } else {
      lowerIndex--;
      accumulatedVolume += bins[lowerIndex].volume;
    }
  }

  return {
    lowerIndex,
    upperIndex,
    low: bins[lowerIndex].low,
    high: bins[upperIndex].high,
    volumePercentage:
      (accumulatedVolume / totalVolume) * 100
  };
}

function analyzeVolumeProfile(candles) {
  const validation = validateCandles(candles);

  if (!validation.success) {
    return validation;
  }

  const profile = buildVolumeProfile(candles);

  if (!profile.success) {
    return profile;
  }

  const bins = profile.bins;

  const totalVolume = bins.reduce(
    (sum, bin) => sum + bin.volume,
    0
  );

  if (
    !Number.isFinite(totalVolume) ||
    totalVolume <= 0
  ) {
    return {
      success: false,
      error: "Invalid total profile volume"
    };
  }

  let pocIndex = 0;

  for (let i = 1; i < bins.length; i++) {
    if (bins[i].volume > bins[pocIndex].volume) {
      pocIndex = i;
    }
  }

  const poc = bins[pocIndex];

  const valueArea = calculateValueArea(
    bins,
    pocIndex
  );

  if (
    !Number.isFinite(valueArea.volumePercentage) ||
    !Number.isFinite(valueArea.low) ||
    !Number.isFinite(valueArea.high)
  ) {
    return {
      success: false,
      error: "Invalid Value Area calculation"
    };
  }

  const averageVolume = totalVolume / bins.length;

  const highVolumeNodes = bins.filter(
    (bin, index) => {
      const leftVolume =
        index > 0
          ? bins[index - 1].volume
          : -Infinity;

      const rightVolume =
        index < bins.length - 1
          ? bins[index + 1].volume
          : -Infinity;

      return (
        bin.volume >= averageVolume * HVN_FACTOR &&
        bin.volume > leftVolume &&
        bin.volume > rightVolume
      );
    }
  );

  const lowVolumeNodes = bins.filter(
    (bin, index) => {
      const leftVolume =
        index > 0
          ? bins[index - 1].volume
          : null;

      const rightVolume =
        index < bins.length - 1
          ? bins[index + 1].volume
          : null;

      const comparisonScale =
        Math.max(
          Math.abs(bin.volume),
          Math.abs(leftVolume ?? 0),
          Math.abs(rightVolume ?? 0)
        );

      const tolerance =
        comparisonScale * Number.EPSILON * 64;

      return (
        bin.volume > 0 &&
        bin.volume <= averageVolume * LVN_FACTOR &&
        (
          leftVolume === null ||
          bin.volume < leftVolume - tolerance
        ) &&
        (
          rightVolume === null ||
          bin.volume < rightVolume - tolerance
        )
      );
    }
  );

  const latestClose = Number(
    candles[candles.length - 1].close
  );

  let marketLocation = "INSIDE_VALUE_AREA";

  if (latestClose > valueArea.high) {
    marketLocation = "ABOVE_VALUE_AREA";
  } else if (latestClose < valueArea.low) {
    marketLocation = "BELOW_VALUE_AREA";
  }

  return {
    success: true,
    status: "ANALYZED",

    volumeProfile: {
      poc: {
        price: poc.midpoint,
        volume: poc.volume
      },

      valueArea: {
        vah: valueArea.high,
        val: valueArea.low,
        volumePercentage:
          valueArea.volumePercentage
      },

      highVolumeNodes: highVolumeNodes.map(
        bin => ({
          price: bin.midpoint,
          volume: bin.volume
        })
      ),

      lowVolumeNodes: lowVolumeNodes.map(
        bin => ({
          price: bin.midpoint,
          volume: bin.volume
        })
      ),

      marketLocation,
      latestClose,

      bins
    },

    methodology: {
      source: "Candle OHLCV volume",
      distribution:
        "Volume allocated proportionally across candle price ranges",
      exactVolumeAtPrice: false,
      tickVolumeUsed: false,
      valueAreaPercentage: 70
    },

    statistics: {
      candlesAnalyzed: candles.length,
      profileBins: bins.length,
      totalVolume,
      averageVolumePerBin: averageVolume,
      pocIndex
    }
  };
}

module.exports = {
  analyzeVolumeProfile
};
