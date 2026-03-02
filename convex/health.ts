/**
 * Health check query.
 * Replaces GET /health endpoint.
 */

import { query } from "./_generated/server";

export const check = query({
  args: {},
  handler: async (ctx) => {
    // Count stocks in database
    const stocks = await ctx.db.query("stocks").collect();

    // Get latest scan state
    const scanStates = await ctx.db
      .query("scanState")
      .withIndex("by_scanType", (q) => q.eq("scanType", "momentum"))
      .order("desc")
      .take(1);

    const latestScan = scanStates[0];

    return {
      status: "healthy",
      database_stocks: stocks.length,
      market_mode: latestScan?.marketMode ?? "unknown",
      last_scan: latestScan?.completedAt
        ? new Date(latestScan.completedAt).toISOString()
        : null,
      scan_status: latestScan?.status ?? "none",
    };
  },
});
