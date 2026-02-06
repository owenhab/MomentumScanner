/**
 * Rapid mover results query.
 * Frontend subscribes to this via useQuery for real-time updates.
 */

import { query } from "./_generated/server";
import { v } from "convex/values";
import { RAPID_HOT_FADE_SECONDS } from "./lib/config";

/**
 * Get current rapid mover results.
 * Replaces GET /rapid endpoint.
 */
export const getResults = query({
  args: {},
  handler: async (ctx) => {
    const results = await ctx.db.query("rapidResults").collect();
    const now = Date.now();

    // Get latest scan state for market mode
    const scanStates = await ctx.db
      .query("scanState")
      .withIndex("by_scanType", (q) => q.eq("scanType", "rapid"))
      .order("desc")
      .take(1);

    const latestScan = scanStates[0];
    const marketMode = latestScan?.marketMode ?? "closed";
    const scanTimestamp = latestScan?.completedAt ?? latestScan?.startedAt ?? 0;

    const mapped = results.map((r) => {
      const secondsOnList = Math.floor((now - r.firstSeen) / 1000);
      // is_hot fades after RAPID_HOT_FADE_SECONDS
      const isHot = r.isHot && secondsOnList < RAPID_HOT_FADE_SECONDS;

      return {
        hit_id: r.hitId,
        symbol: r.symbol,
        name: r.name,
        price: r.price,
        change_2min: r.change2min,
        float_shares: r.floatShares ?? null,
        first_seen: new Date(r.firstSeen).toISOString(),
        seconds_on_list: secondsOnList,
        hot_price: r.hotPrice,
        volume_delta: r.volumeDelta ?? null,
        is_hot: isHot,
        meets_highlight_criteria: r.meetsHighlightCriteria,
        has_fresh_news: r.hasFreshNews,
      };
    });

    // Sort: hot hits first, then by first_seen (newest first)
    mapped.sort((a, b) => {
      if (a.is_hot !== b.is_hot) return a.is_hot ? -1 : 1;
      return b.first_seen.localeCompare(a.first_seen);
    });

    return {
      success: true,
      timestamp: scanTimestamp,
      marketMode,
      results: mapped,
    };
  },
});
