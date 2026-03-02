/**
 * Momentum scanner results query.
 * Frontend subscribes to this via useQuery for real-time updates.
 */

import { query } from "./_generated/server";
import { v } from "convex/values";

// Price universe thresholds (matching config.ts)
const PENNY_STOCK_THRESHOLD = 0.5;
const LARGE_STOCK_THRESHOLD = 50.0;

/**
 * Get current momentum scan results.
 * Replaces GET /scan endpoint.
 * Filters results based on user's price universe settings.
 */
export const getResults = query({
  args: {},
  handler: async (ctx) => {
    const results = await ctx.db.query("momentumResults").collect();
    const now = Date.now();

    // Get scanner settings for price universe filtering
    const settings = await ctx.db.query("scannerSettings").first();
    const includePennyStocks = settings?.includePennyStocks ?? false;
    const includeLargeStocks = settings?.includeLargeStocks ?? false;

    // Get latest scan state for market mode
    const scanStates = await ctx.db
      .query("scanState")
      .withIndex("by_scanType", (q) => q.eq("scanType", "momentum"))
      .order("desc")
      .take(1);

    const latestScan = scanStates[0];
    const marketMode = latestScan?.marketMode ?? "closed";
    const scanTimestamp = latestScan?.completedAt ?? latestScan?.startedAt ?? 0;

    // Get proven movers count
    const provenMovers = await ctx.db.query("provenMovers").collect();

    return {
      success: true,
      timestamp: scanTimestamp,
      marketMode,
      provenMoversCount: provenMovers.length,
      results: results
        // Apply price universe filter - only show stocks that match user's settings
        .filter((r) => {
          // Filter out penny stocks if disabled
          if (r.price < PENNY_STOCK_THRESHOLD && !includePennyStocks) return false;
          // Filter out large cap stocks if disabled
          if (r.price > LARGE_STOCK_THRESHOLD && !includeLargeStocks) return false;
          return true;
        })
        .map((r) => ({
          symbol: r.symbol,
          name: r.name,
          price: r.price,
          change_5min: r.change5min,
          gap_percent: r.gapPercent,
          volume: r.volume,
          relative_volume: r.relativeVolume,
          float_shares: r.floatShares ?? null,
          prev_close: r.prevClose,
          first_seen: new Date(r.firstSeen).toISOString(),
          seconds_on_list: Math.floor((now - r.firstSeen) / 1000),
          hot_price: r.hotPrice,
          is_proven_mover: r.isProvenMover,
          meets_highlight_criteria: r.meetsHighlightCriteria,
          has_fresh_news: r.hasFreshNews,
          news: [] as Array<{
            headline: string;
            source: string;
            time: string;
            url: string;
          }>,
        }))
        .sort((a, b) => b.gap_percent - a.gap_percent),
    };
  },
});
