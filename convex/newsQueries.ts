/**
 * News queries and mutations (non-Node.js / V8 runtime).
 * These cannot be in "use node" files.
 */

import { internalQuery, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { NEWS_CACHE_TTL_MINUTES } from "./lib/config";

// ============================================
// QUERIES
// ============================================

export const getCached = internalQuery({
  args: { symbol: v.string() },
  handler: async (ctx, args) => {
    const cached = await ctx.db
      .query("newsCache")
      .withIndex("by_symbol", (q) => q.eq("symbol", args.symbol))
      .unique();

    if (!cached) return null;

    // Check TTL
    const age = Date.now() - cached.fetchedAt;
    if (age > NEWS_CACHE_TTL_MINUTES * 60 * 1000) {
      return null;
    }

    return cached;
  },
});

export const getStockName = internalQuery({
  args: { symbol: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("stocks")
      .withIndex("by_symbol", (q) => q.eq("symbol", args.symbol))
      .unique();
  },
});

// ============================================
// MUTATIONS
// ============================================

export const cacheNews = internalMutation({
  args: {
    symbol: v.string(),
    articles: v.array(
      v.object({
        headline: v.string(),
        source: v.string(),
        time: v.string(),
        url: v.string(),
        summary: v.string(),
      })
    ),
    hasNews: v.boolean(),
  },
  handler: async (ctx, args) => {
    // Delete old cache entry
    const existing = await ctx.db
      .query("newsCache")
      .withIndex("by_symbol", (q) => q.eq("symbol", args.symbol))
      .unique();

    if (existing) {
      await ctx.db.delete(existing._id);
    }

    await ctx.db.insert("newsCache", {
      symbol: args.symbol,
      articles: args.articles,
      hasNews: args.hasNews,
      fetchedAt: Date.now(),
    });
  },
});
