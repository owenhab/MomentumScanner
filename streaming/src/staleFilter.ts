/**
 * 4-layer stale data filtering for timesale events.
 *
 * Layer 1: Date filter — reject trades from previous calendar day
 * Layer 2: Session filter — reject non-normal-session during market hours
 * Layer 3: Warmup window — discard first 3s of data per symbol on connect
 * Layer 4: Price sanity — reject extreme deviations
 *
 * Also handles cancel/correction flags.
 */

import { TimesaleEvent, SymbolState, MarketMode } from "./types";
import { getTodayET, epochToDateET } from "./marketHours";
import {
  MAX_PREVCLOSE_DEVIATION_PCT,
  MAX_TICK_JUMP_PCT,
  BID_ASK_TOLERANCE_PCT,
} from "./config";

export type FilterResult =
  | { accepted: true }
  | { accepted: false; reason: string };

/**
 * Run all 4 filter layers on a timesale event.
 * Returns accepted:true or accepted:false with reason.
 */
export function filterTimesale(
  event: TimesaleEvent,
  state: SymbolState,
  marketMode: MarketMode
): FilterResult {
  // Handle cancel — always reject
  if (event.cancel) {
    return { accepted: false, reason: "cancelled trade" };
  }

  // Layer 1: Date filter — reject trades from previous calendar day
  const tradeEpochMs = parseInt(event.date, 10);
  if (isNaN(tradeEpochMs)) {
    return { accepted: false, reason: "invalid date" };
  }
  const tradeDateET = epochToDateET(tradeEpochMs);
  const todayET = getTodayET();
  if (tradeDateET < todayET) {
    return { accepted: false, reason: `previous day trade (${tradeDateET} < ${todayET})` };
  }

  // Layer 2: Session filter — validate trade session matches market mode
  // During market hours: only accept normal session trades
  // During after-hours/premarket: reject normal session trades (delayed regular-hours reports)
  if (marketMode === "market" && event.session !== "normal") {
    return { accepted: false, reason: `non-normal session (${event.session}) during market hours` };
  }
  if (marketMode === "afterhours" && event.session === "normal") {
    return { accepted: false, reason: `delayed normal-session trade during after-hours` };
  }
  if (marketMode === "premarket" && event.session === "normal") {
    return { accepted: false, reason: `delayed normal-session trade during premarket` };
  }

  // Layer 3: Global warmup — reject all data until global warmup completes
  // (warmup is managed by SymbolStateManager.completeGlobalWarmup())
  if (!state.isWarmedUp) {
    return { accepted: false, reason: "warmup window" };
  }

  // Layer 4: Price sanity checks
  const price = event.last;
  if (price <= 0) {
    return { accepted: false, reason: "zero/negative price" };
  }

  // Check bid-ask spread — reject trades far outside the quoted spread
  // Use wider tolerance during extended hours (spreads are naturally much wider)
  const isExtendedHours = marketMode === "afterhours" || marketMode === "premarket";
  const bidAskTolerancePct = isExtendedHours ? 50 : BID_ASK_TOLERANCE_PCT;
  const bid = event.bid;
  const ask = event.ask;
  if (bid > 0 && ask > 0 && ask >= bid) {
    const spread = ask - bid;
    const tolerance = Math.max(spread * (bidAskTolerancePct / 100), 0.01);
    if (price < bid - tolerance || price > ask + tolerance) {
      return {
        accepted: false,
        reason: `trade $${price.toFixed(2)} outside bid-ask $${bid.toFixed(2)}-$${ask.toFixed(2)} (tolerance ${tolerance.toFixed(3)})`,
      };
    }
  }

  // Check deviation from prevClose (if available)
  if (state.prevClose !== null && state.prevClose > 0) {
    const changePct = Math.abs((price - state.prevClose) / state.prevClose) * 100;
    if (changePct > MAX_PREVCLOSE_DEVIATION_PCT) {
      return {
        accepted: false,
        reason: `${changePct.toFixed(1)}% deviation from prevClose ($${state.prevClose})`,
      };
    }
  }

  // Check single-tick jump (if we have a recent price)
  if (state.lastPrice !== null && state.lastPrice > 0) {
    const tickChange = Math.abs((price - state.lastPrice) / state.lastPrice) * 100;
    if (tickChange > MAX_TICK_JUMP_PCT) {
      return {
        accepted: false,
        reason: `${tickChange.toFixed(1)}% single-tick jump ($${state.lastPrice} → $${price})`,
      };
    }
  }

  return { accepted: true };
}
