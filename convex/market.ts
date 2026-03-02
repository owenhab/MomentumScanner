/**
 * Market status query.
 * Replaces GET /market-status endpoint.
 */

import { query } from "./_generated/server";

export const getStatus = query({
  args: {},
  handler: async (ctx) => {
    // Get latest scan state for market mode
    const scanStates = await ctx.db
      .query("scanState")
      .withIndex("by_scanType", (q) => q.eq("scanType", "momentum"))
      .order("desc")
      .take(1);

    const latestScan = scanStates[0];
    const marketMode = latestScan?.marketMode ?? "closed";

    const sessionInfo: Record<string, string> = {
      premarket: "Pre-market session (4:00 AM - 9:30 AM ET)",
      market: "Regular market hours (9:30 AM - 4:00 PM ET)",
      afterhours: "After-hours session (4:00 PM - 8:00 PM ET)",
      closed: "Market closed (8:00 PM - 4:00 AM ET)",
    };

    return {
      market_mode: marketMode,
      session_description: sessionInfo[marketMode] ?? "Unknown",
      extended_hours_active:
        marketMode === "premarket" || marketMode === "afterhours",
    };
  },
});
