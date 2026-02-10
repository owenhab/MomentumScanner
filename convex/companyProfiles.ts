/**
 * Internal query/mutation for company profile caching.
 * Used by tradier.ts getStockDetail action to cache Finnhub/Tradier profile data.
 */

import { internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";

export const getCached = internalQuery({
  args: { symbol: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("companyProfiles")
      .withIndex("by_symbol", (q) => q.eq("symbol", args.symbol))
      .first();
  },
});

export const setCache = internalMutation({
  args: {
    symbol: v.string(),
    sector: v.string(),
    industry: v.string(),
    country: v.string(),
  },
  handler: async (ctx, args) => {
    // Upsert: check if exists first
    const existing = await ctx.db
      .query("companyProfiles")
      .withIndex("by_symbol", (q) => q.eq("symbol", args.symbol))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        sector: args.sector,
        industry: args.industry,
        country: args.country,
        fetchedAt: Date.now(),
      });
    } else {
      await ctx.db.insert("companyProfiles", {
        symbol: args.symbol,
        sector: args.sector,
        industry: args.industry,
        country: args.country,
        fetchedAt: Date.now(),
      });
    }
  },
});
