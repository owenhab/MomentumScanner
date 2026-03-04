/**
 * Pure computation functions for scanner evaluation.
 * Shared between cron scanners (actions) and streaming scanner (mutations).
 * No Convex-specific imports — just math and logic.
 */

import {
  MIN_GAP_PERCENT,
  PENNY_STOCK_THRESHOLD,
  LARGE_STOCK_THRESHOLD,
  HIGHLIGHT_MAX_FLOAT,
  HIGHLIGHT_MIN_RVOL,
  HIGHLIGHT_MAX_PRICE,
  HIGHLIGHT_MIN_PRICE,
  PROVEN_MOVER_RVOL_THRESHOLD,
  HOT_RESET_PERCENT,
  MOMENTUM_RENOTIFY_GAP_PERCENT,
  PRICE_HISTORY_MINUTES,
  MIN_2MIN_CHANGE,
  MIN_STABILITY_CHANGE,
  STABILITY_WINDOW_SECONDS,
  STABILITY_SPIKE_BUFFER_SECONDS,
  // MAX_PRE_SPIKE_RANGE_PCT,    // Commented out — may return
  // MAX_CANDLE_CHANGE_PCT,      // Commented out — may return
  // MAX_CANDLE_OUTLIERS,        // Commented out — may return
  MAX_STABILITY_TICK_VOLUME,
  MIN_FLAT_TICK_RATIO,
  MIN_STABILITY_TICKS,
  MIN_VOLUME_DELTA,
  ACTIVITY_WINDOW_SECONDS,
  MIN_PRICE_RANGE_PCT,
  MIN_PULLBACK_PCT,
  RETRIGGER_MOVE_PCT,
  MAX_PREVCLOSE_AGE_MS,
} from "./config";

// ============================================
// TYPES
// ============================================

export type PriceHistoryEntry = {
  price: number;
  volume?: number;
  recordedAt: number;
};

export type MomentumTrackingState = {
  firstSeen: number;
  hotPrice: number;
  lastNotifiedAt?: number;
  lastNotifiedGapPercent?: number;
};

export type RapidTrackingState = {
  lastHotPrice: number;
  lastTriggerTime: number;
  hitCounter: number;
  consolidationLow?: number;
  peakSinceTrigger?: number;
  consolidationLockedAt?: number;
};

export type StockInfo = {
  name: string;
  floatShares?: number;
  avgVolume?: number;
  prevClose?: number;
  volumeUpdated?: number;
};

// ============================================
// MOMENTUM HELPERS
// ============================================

export function calculateGapPercent(price: number, referencePrice: number): number {
  return ((price - referencePrice) / referencePrice) * 100;
}

export function calculateRelativeVolume(volume: number, avgVolume: number): number {
  return avgVolume > 0 ? volume / avgVolume : 0;
}

export function checkHighlightCriteria(
  floatShares: number | undefined,
  relativeVolume: number,
  price: number,
  isProvenMover: boolean
): boolean {
  const rvolThreshold = isProvenMover
    ? PROVEN_MOVER_RVOL_THRESHOLD
    : HIGHLIGHT_MIN_RVOL;

  return (
    floatShares !== undefined &&
    floatShares > 0 &&
    floatShares <= HIGHLIGHT_MAX_FLOAT &&
    relativeVolume >= rvolThreshold &&
    price >= HIGHLIGHT_MIN_PRICE &&
    price <= HIGHLIGHT_MAX_PRICE
  );
}

/**
 * Calculate price change from history using closest entry to target time.
 * Used for 5-min change in momentum scanner.
 */
export function calculateChange5min(
  currentPrice: number,
  history: PriceHistoryEntry[],
  now: number
): number {
  if (history.length === 0) return 0;

  const targetTime = now - PRICE_HISTORY_MINUTES * 60 * 1000;
  let bestPrice: number | null = null;
  let bestTimeDiff = Infinity;

  for (const entry of history) {
    const timeDiff = Math.abs(entry.recordedAt - targetTime);
    if (timeDiff < bestTimeDiff) {
      bestTimeDiff = timeDiff;
      bestPrice = entry.price;
    }
  }

  // Only use if within 45 seconds of target
  if (bestPrice && bestTimeDiff < 45000 && bestPrice > 0) {
    return ((currentPrice - bestPrice) / bestPrice) * 100;
  }
  return 0;
}

/**
 * Evaluate momentum tracking state (firstSeen, hotPrice, notification triggers).
 */
export function evaluateMomentumTracking(
  price: number,
  gapPercent: number,
  existing: MomentumTrackingState | null,
  now: number
): {
  firstSeen: number;
  hotPrice: number;
  isNewStock: boolean;
  isHotAgain: boolean;
  lastNotifiedAt?: number;
  lastNotifiedGapPercent?: number;
} {
  if (!existing) {
    return {
      firstSeen: now,
      hotPrice: price,
      isNewStock: true,
      isHotAgain: false,
      lastNotifiedAt: now,
      lastNotifiedGapPercent: gapPercent,
    };
  }

  let firstSeen = existing.firstSeen;
  let hotPrice = existing.hotPrice;
  let isHotAgain = false;
  let lastNotifiedAt = existing.lastNotifiedAt;
  let lastNotifiedGapPercent = existing.lastNotifiedGapPercent;

  if (hotPrice > 0) {
    const percentGain = ((price - hotPrice) / hotPrice) * 100;
    if (percentGain >= HOT_RESET_PERCENT) {
      firstSeen = now;
      hotPrice = price;

      const gapIncrease = gapPercent - (lastNotifiedGapPercent ?? 0);
      if (gapIncrease >= MOMENTUM_RENOTIFY_GAP_PERCENT) {
        isHotAgain = true;
        lastNotifiedAt = now;
        lastNotifiedGapPercent = gapPercent;
      }
    }
  }

  return {
    firstSeen,
    hotPrice,
    isNewStock: false,
    isHotAgain,
    lastNotifiedAt,
    lastNotifiedGapPercent,
  };
}

// ============================================
// RAPID HELPERS
// ============================================

/**
 * Calculate 2-minute change from lowest price in window.
 */
export function calculateChange2min(
  currentPrice: number,
  history: PriceHistoryEntry[],
  now: number
): { change2min: number; minPrice: number; pricesInWindow: number[] } | null {
  const windowStart = now - 120000;
  const pricesInWindow = history
    .filter((e) => e.recordedAt >= windowStart && e.price > 0)
    .map((e) => e.price);

  pricesInWindow.push(currentPrice);

  if (pricesInWindow.length < 2) return null;

  const minPrice = Math.min(...pricesInWindow);
  if (minPrice <= 0) return null;

  const change2min = ((currentPrice - minPrice) / minPrice) * 100;
  return { change2min, minPrice, pricesInWindow };
}

/**
 * Detect trigger type via dual-path: rapid (7%+) or stability (5-7% with calm pre-spike).
 */
export function detectTriggerType(
  change2min: number,
  history: PriceHistoryEntry[],
  now: number
): "rapid" | "stability" | null {
  if (Math.abs(change2min) >= MIN_2MIN_CHANGE) {
    return "rapid";
  }

  if (Math.abs(change2min) >= MIN_STABILITY_CHANGE) {
    // Stability window: STABILITY_WINDOW_SECONDS (30s) of data ending at spike buffer
    const stabilityWindowMs = STABILITY_WINDOW_SECONDS * 1000;
    const spikeBufferMs = STABILITY_SPIKE_BUFFER_SECONDS * 1000;
    const stabilityStart = now - stabilityWindowMs - spikeBufferMs;
    const stabilityEnd = now - spikeBufferMs;

    const preSpikeEntries = history
      .filter((e) => e.recordedAt >= stabilityStart && e.recordedAt <= stabilityEnd && e.price > 0)
      .sort((a, b) => a.recordedAt - b.recordedAt);

    // CHECK 1 (OLD — commented out, may return):
    // Overall price range in pre-spike window must be <= MAX_PRE_SPIKE_RANGE_PCT (3%)
    // const preSpikePrices = preSpikeEntries.map((e) => e.price);
    // if (preSpikePrices.length >= 3) {
    //   const minP = Math.min(...preSpikePrices);
    //   const maxP = Math.max(...preSpikePrices);
    //   const avgP = preSpikePrices.reduce((a, b) => a + b, 0) / preSpikePrices.length;
    //   if (avgP > 0) {
    //     const rangePct = ((maxP - minP) / avgP) * 100;
    //     if (rangePct > MAX_PRE_SPIKE_RANGE_PCT) return null;
    //   }
    // }

    // CHECK 2 (OLD — commented out, may return):
    // Candle-to-candle flatness — each consecutive snapshot price change
    // must be small, allowing up to MAX_CANDLE_OUTLIERS exceptions.
    // let outlierCount = 0;
    // for (let i = 1; i < preSpikePrices.length; i++) {
    //   const prev = preSpikePrices[i - 1];
    //   if (prev > 0) {
    //     const candleChange = Math.abs((preSpikePrices[i] - prev) / prev) * 100;
    //     if (candleChange > MAX_CANDLE_CHANGE_PCT) {
    //       outlierCount++;
    //     }
    //   }
    // }
    // if (outlierCount > MAX_CANDLE_OUTLIERS) return null;

    // CHECK (NEW): Volume-based flat ticks.
    // For each consecutive pair of snapshots, compute volume delta (cumulative vol).
    // If volume deltas are consistently very small, the stock had minimal trading
    // activity — a "flat line" on the chart pre-spike.
    const entriesWithVolume = preSpikeEntries.filter(
      (e) => e.volume !== undefined && e.volume !== null
    );

    if (entriesWithVolume.length >= 2) {
      const volumeDeltas: number[] = [];
      for (let i = 1; i < entriesWithVolume.length; i++) {
        const delta = (entriesWithVolume[i].volume ?? 0) - (entriesWithVolume[i - 1].volume ?? 0);
        // Volume is cumulative, so delta should be >= 0.
        // Clamp negative deltas to 0 (can happen on data gaps).
        volumeDeltas.push(Math.max(0, delta));
      }

      if (volumeDeltas.length >= MIN_STABILITY_TICKS) {
        const flatTicks = volumeDeltas.filter((d) => d <= MAX_STABILITY_TICK_VOLUME).length;
        const flatRatio = flatTicks / volumeDeltas.length;

        if (flatRatio >= MIN_FLAT_TICK_RATIO) {
          return "stability";
        }
      }
    }
  }

  return null;
}

/**
 * Check re-trigger conditions for a previously-triggered symbol.
 * Returns the trigger type if should re-trigger, null otherwise.
 */
export function checkRetrigger(
  price: number,
  tracking: RapidTrackingState
): "continuation" | "consolidation" | null {
  const lastHotPrice = tracking.lastHotPrice;
  const consolidationLow = tracking.consolidationLow ?? lastHotPrice;
  const peakSinceTrigger = tracking.peakSinceTrigger ?? lastHotPrice;

  // Path A: Continuation leg
  const continuationLeg =
    lastHotPrice > 0 &&
    ((price - lastHotPrice) / lastHotPrice) * 100 >= HOT_RESET_PERCENT;

  // Path B: Consolidation retrigger
  const hadPullback =
    peakSinceTrigger > 0 &&
    consolidationLow > 0 &&
    ((peakSinceTrigger - consolidationLow) / consolidationLow) * 100 >= MIN_PULLBACK_PCT;

  const newMoveFromConsolidation =
    consolidationLow > 0 &&
    ((price - consolidationLow) / consolidationLow) * 100 >= RETRIGGER_MOVE_PCT;

  const consolidationRetrigger = hadPullback && newMoveFromConsolidation;

  if (continuationLeg) return "continuation";
  if (consolidationRetrigger) return "consolidation";
  return null;
}

/**
 * Calculate volume delta over 2-minute window.
 */
export function calculateVolumeDelta(
  history: PriceHistoryEntry[],
  now: number
): number {
  const volumeHistory = history
    .filter((e) => e.volume !== undefined)
    .sort((a, b) => a.recordedAt - b.recordedAt);

  if (volumeHistory.length < 2) return 0;

  const currentVol = volumeHistory[volumeHistory.length - 1].volume ?? 0;
  const targetTime = now - 120000;
  let oldVol = 0;
  let bestDiff = Infinity;

  for (const entry of volumeHistory) {
    const diff = Math.abs(entry.recordedAt - targetTime);
    if (diff < bestDiff) {
      bestDiff = diff;
      oldVol = entry.volume ?? 0;
    }
  }

  if (bestDiff < 45000) {
    return currentVol - oldVol;
  }
  return 0;
}

/**
 * Activity filter for new rapid hits (not re-triggers).
 * Ensures the stock is actually moving right now, not just crossing
 * a threshold from an old snapshot.
 */
export function passesActivityFilter(
  price: number,
  history: PriceHistoryEntry[],
  now: number
): boolean {
  const activityStart = now - ACTIVITY_WINDOW_SECONDS * 1000;
  const recentPrices = history
    .filter((e) => e.recordedAt >= activityStart && e.price > 0)
    .map((e) => e.price);
  recentPrices.push(price);

  if (recentPrices.length < 2) return false;

  const actMin = Math.min(...recentPrices);
  const actMax = Math.max(...recentPrices);
  if (actMin <= 0) return false;

  const actRange = ((actMax - actMin) / actMin) * 100;
  return actRange >= MIN_PRICE_RANGE_PCT;
}

/**
 * Check rapid highlight criteria (simpler than momentum — no RVol check).
 */
export function checkRapidHighlight(
  floatShares: number | undefined,
  price: number
): boolean {
  return (
    floatShares !== undefined &&
    floatShares > 0 &&
    floatShares <= HIGHLIGHT_MAX_FLOAT &&
    price >= HIGHLIGHT_MIN_PRICE &&
    price <= HIGHLIGHT_MAX_PRICE
  );
}

/**
 * Common price universe filter.
 */
export function passesPriceFilter(
  price: number,
  includePennyStocks: boolean,
  includeLargeStocks: boolean
): boolean {
  if (!includePennyStocks && price < PENNY_STOCK_THRESHOLD) return false;
  if (!includeLargeStocks && price > LARGE_STOCK_THRESHOLD) return false;
  return true;
}

/**
 * Check staleness of stock data.
 */
export function isStaleStock(volumeUpdated: number, now: number): boolean {
  return now - volumeUpdated > MAX_PREVCLOSE_AGE_MS;
}

/**
 * Bad-tick filter for the REST/cron path.
 * Compares the current price against the most recent snapshot price.
 * Mirrors the streaming bridge's Layer 4 tick-jump check (MAX_TICK_JUMP_PCT = 50%).
 * Returns true if the price looks like a bad tick and should be skipped.
 */
const REST_MAX_TICK_JUMP_PCT = 50;

export function isBadTick(
  price: number,
  history: PriceHistoryEntry[]
): boolean {
  if (history.length === 0) return false;

  // Find the most recent snapshot with a valid price
  let latest: PriceHistoryEntry | null = null;
  for (const entry of history) {
    if (entry.price > 0) {
      if (!latest || entry.recordedAt > latest.recordedAt) {
        latest = entry;
      }
    }
  }

  if (!latest) return false;

  const tickChange = Math.abs((price - latest.price) / latest.price) * 100;
  return tickChange > REST_MAX_TICK_JUMP_PCT;
}
