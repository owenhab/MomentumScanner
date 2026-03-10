/**
 * Scanner criteria constants.
 * Ported from core/config.py
 */

// ============================================
// API
// ============================================
export const TRADIER_BASE_URL = "https://api.tradier.com/v1";

// ============================================
// PRICE FILTERS (shared)
// ============================================
export const MIN_PRICE = 0.5;
export const MAX_PRICE = 50.0;
export const MAX_FLOAT = 10_000_000; // 10M shares

// Price universe thresholds
// Default range: $0.50 - $50
// Penny stocks toggle: includes stocks below $0.50
// Large stocks toggle: includes stocks above $50
export const PENNY_STOCK_THRESHOLD = 0.5;
export const LARGE_STOCK_THRESHOLD = 50.0;

// ============================================
// PREVCLOSE STALENESS
// ============================================
// Skip stocks whose prevClose hasn't been updated in over 2 days.
// Stale prevClose values produce bogus gap% and cause phantom scanner hits.
export const MAX_PREVCLOSE_AGE_MS = 2 * 24 * 60 * 60 * 1000; // 2 days

// ============================================
// MOMENTUM SCANNER CRITERIA
// ============================================
export const MIN_GAP_PERCENT = 20.0;
export const MIN_RELATIVE_VOLUME = 5.0;
export const PRICE_HISTORY_MINUTES = 5;

// ============================================
// RAPID MOVER SCANNER CRITERIA
// ============================================
export const MIN_2MIN_CHANGE = 7.0;
export const MIN_STABILITY_CHANGE = 5.0; // Stability path: trigger at 5% if stock was calm pre-spike
export const PRICE_HISTORY_SECONDS = 150; // 2.5 min window

// ============================================
// NEWS SETTINGS
// ============================================
export const NEWS_LOOKBACK_HOURS = 24;
export const NEWS_CACHE_TTL_MINUTES = 10;

// ============================================
// HIGHLIGHT CRITERIA (for expanded scanner)
// ============================================
export const HIGHLIGHT_MAX_FLOAT = 10_000_000;
export const HIGHLIGHT_MIN_RVOL = 5.0;
export const HIGHLIGHT_MAX_PRICE = 50.0;
export const HIGHLIGHT_MIN_PRICE = 0.5;

// ============================================
// HOT RESET / TRACKING
// ============================================
export const HOT_RESET_PERCENT = 7.0;
export const MOMENTUM_RENOTIFY_GAP_PERCENT = 10.0; // Gap% must increase by this much to re-notify

// ============================================
// RE-TRIGGER (CONSOLIDATION-ANCHORED)
// ============================================
export const MIN_PULLBACK_PCT = 3.0;          // Peak-to-low drop required to confirm genuine pullback
export const RETRIGGER_MOVE_PCT = 7.0;        // Move % from consolidation low to re-trigger

// ============================================
// RAPID MOVER QUALITY FILTERS
// ============================================
export const MIN_VOLUME_DELTA = 5000;
export const STABILITY_WINDOW_SECONDS = 60;
export const STABILITY_SPIKE_BUFFER_SECONDS = 15; // Exclude last 15s from stability check (spike zone)
export const MAX_PRE_SPIKE_RANGE_PCT = 3.0;
export const MAX_CANDLE_CHANGE_PCT = 3.0; // Max allowed % change between consecutive snapshots in stability window
export const MAX_CANDLE_OUTLIERS = 1; // Allow up to 1 candle to exceed MAX_CANDLE_CHANGE_PCT
// Volume-based stability check (replaces candle-to-candle flatness)
export const MAX_STABILITY_TICK_VOLUME = 500; // Max shares traded per ~5s tick to count as "flat"
export const MIN_FLAT_TICK_RATIO = 0.75;      // At least 75% of ticks must be flat (volume below threshold)
export const MIN_STABILITY_TICKS = 3;         // Minimum number of volume deltas needed to judge flatness
export const VOLUME_HISTORY_SECONDS = 180;
export const ACTIVITY_WINDOW_SECONDS = 10;
export const MIN_PRICE_RANGE_PCT = 2.0;

// ============================================
// PROVEN MOVERS
// ============================================
export const PROVEN_MOVER_RVOL_THRESHOLD = 3.0;
export const PROVEN_MOVER_CLEANUP_DAYS = 15;

// ============================================
// CONCURRENT API FETCHING
// ============================================
export const MAX_CONCURRENT_BATCHES = 10;
export const SYMBOLS_PER_BATCH = 100;

// ============================================
// RAPID MOVER TIMING
// ============================================
export const RAPID_HOT_FADE_SECONDS = 10;
export const MAX_RAPID_RESULTS = 50;

// ============================================
// RAPID MOVER NOTIFICATION GATE
// ============================================
// Only send push notifications after a symbol triggers 2+ times within this window.
export const RAPID_NOTIFY_MIN_HITS = 2;
export const RAPID_NOTIFY_WINDOW_MS = 5 * 60 * 1000; // 5 minutes
export const RAPID_NOTIFY_COOLDOWN_MS = 3 * 60 * 1000; // 3 min cooldown after sending a notification

// ============================================
// STAGNATION-BASED HALT DETECTION
// ============================================
export const STAGNATION_THRESHOLD_MS = 15_000;       // 15s of unchanged price = stagnant
export const STAGNATION_COOLDOWN_MS = 60_000;        // Don't re-trigger halt check for 60s per symbol
export const STAGNATION_VOLATILITY_WINDOW_MS = 60_000; // Look back 60s for prior price movement
export const STAGNATION_MIN_VOLUME = 10_000;         // Min cumulative daily volume to consider stagnation
export const REQUIRED_MISSED_FETCHES = 3;              // 3 consecutive cron misses (~3 min) before marking resumed

// ============================================
// DASHBOARD
// ============================================
export const MOMENTUM_SCAN_INTERVAL_SECONDS = 15;
export const RAPID_SCAN_INTERVAL_SECONDS = 5;
