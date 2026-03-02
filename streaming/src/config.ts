/**
 * Configuration loading from environment variables.
 */

import { BridgeConfig } from "./types";

export function loadConfig(): BridgeConfig {
  const tradierApiKey = process.env.TRADIER_API_KEY;
  const convexUrl = process.env.CONVEX_URL;
  const streamingAuthToken = process.env.STREAMING_AUTH_TOKEN;

  if (!tradierApiKey) throw new Error("TRADIER_API_KEY not set in .env");
  if (!convexUrl) throw new Error("CONVEX_URL not set in .env");
  if (!streamingAuthToken) throw new Error("STREAMING_AUTH_TOKEN not set in .env");

  return { tradierApiKey, convexUrl, streamingAuthToken };
}

// ============================================
// BRIDGE CONSTANTS
// ============================================

/** Warmup window per symbol: discard data for this duration after first timesale on connect */
export const WARMUP_MS = 3_000;

/** Push interval: batch and push dirty symbols to Convex every N ms */
export const PUSH_INTERVAL_MS = 750;

/** Max symbols per HTTP push (avoids mutation size limits) */
export const MAX_SYMBOLS_PER_PUSH = 100;

/** Symbol refresh interval: re-query Convex for updated symbol list */
export const SYMBOL_REFRESH_INTERVAL_MS = 5 * 60 * 1_000; // 5 minutes

/** Reconnect backoff: initial, multiplier, max */
export const RECONNECT_INITIAL_MS = 1_000;
export const RECONNECT_MULTIPLIER = 2;
export const RECONNECT_MAX_MS = 30_000;

/** Price sanity: max % deviation from prevClose to accept a trade */
export const MAX_PREVCLOSE_DEVIATION_PCT = 500;

/** Price sanity: max single-tick % jump */
export const MAX_TICK_JUMP_PCT = 50;

/** Price sanity: max % a trade can be outside the bid-ask spread to still be accepted */
export const BID_ASK_TOLERANCE_PCT = 10;

/** Tradier API base URL */
export const TRADIER_BASE_URL = "https://api.tradier.com";
