/**
 * Scanner settings queries and mutations.
 * Frontend subscribes via useQuery / useMutation for price universe toggles.
 */

import { query, mutation } from "./_generated/server";
import { v } from "convex/values";

/**
 * Get current scanner settings (price universe toggles).
 */
export const get = query({
  args: {},
  handler: async (ctx) => {
    const settings = await ctx.db.query("scannerSettings").first();
    return {
      includePennyStocks: settings?.includePennyStocks ?? false,
      includeLargeStocks: settings?.includeLargeStocks ?? false,
    };
  },
});

/**
 * Update scanner settings (price universe toggles).
 */
export const update = mutation({
  args: {
    includePennyStocks: v.boolean(),
    includeLargeStocks: v.boolean(),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("scannerSettings").first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        includePennyStocks: args.includePennyStocks,
        includeLargeStocks: args.includeLargeStocks,
        lastUpdated: Date.now(),
      });
    } else {
      await ctx.db.insert("scannerSettings", {
        includePennyStocks: args.includePennyStocks,
        includeLargeStocks: args.includeLargeStocks,
        lastUpdated: Date.now(),
      });
    }
  },
});
