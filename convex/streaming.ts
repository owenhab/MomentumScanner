/**
 * Streaming mutations and queries (V8 runtime — no "use node").
 * Called by HTTP actions (http.ts) and scanning actions (scanning.ts).
 */

import { internalMutation, internalQuery, query } from "./_generated/server";
import { v } from "convex/values";
import {
  PENNY_STOCK_THRESHOLD,
  LARGE_STOCK_THRESHOLD,
} from "./lib/config";

// Max float for streaming symbol selection (20M shares)
const STREAM_MAX_FLOAT = 20_000_000;

// ============================================
// LIVE QUOTE MUTATIONS
// ============================================

/**
 * Batch upsert live quotes from the streaming bridge.
 * Called by the HTTP action in http.ts.
 */
export const upsertLiveQuotes = internalMutation({
  args: {
    quotes: v.array(
      v.object({
        symbol: v.string(),
        price: v.number(),
        bid: v.optional(v.number()),
        ask: v.optional(v.number()),
        volume: v.number(),
        lastTradeTime: v.number(),
      })
    ),
  },
  handler: async (ctx, args) => {
    const now = Date.now();

    for (const quote of args.quotes) {
      const existing = await ctx.db
        .query("liveQuotes")
        .withIndex("by_symbol", (q) => q.eq("symbol", quote.symbol))
        .first();

      if (existing) {
        await ctx.db.patch(existing._id, {
          price: quote.price,
          bid: quote.bid,
          ask: quote.ask,
          volume: quote.volume,
          lastTradeTime: quote.lastTradeTime,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("liveQuotes", {
          symbol: quote.symbol,
          price: quote.price,
          bid: quote.bid,
          ask: quote.ask,
          volume: quote.volume,
          lastTradeTime: quote.lastTradeTime,
          updatedAt: now,
        });
      }
    }
  },
});

// ============================================
// LIVE QUOTE QUERIES
// ============================================

/**
 * Get all fresh live quotes (within freshness window).
 * Called by scanners to merge streaming data with REST fallback.
 */
export const getFreshLiveQuotes = internalQuery({
  args: {
    freshnessMs: v.number(),
  },
  handler: async (ctx, args) => {
    const cutoff = Date.now() - args.freshnessMs;

    const allQuotes = await ctx.db.query("liveQuotes").collect();
    return allQuotes
      .filter((q) => q.updatedAt >= cutoff)
      .map((q) => ({
        symbol: q.symbol,
        price: q.price,
        bid: q.bid,
        ask: q.ask,
        volume: q.volume,
        lastTradeTime: q.lastTradeTime,
        updatedAt: q.updatedAt,
      }));
  },
});

/**
 * Get the set of symbols currently being streamed (have fresh liveQuotes).
 * Used by the frontend to show a "LIVE" indicator on stock cards.
 */
export const getStreamedSymbols = query({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 10_000; // 10s freshness
    const allQuotes = await ctx.db.query("liveQuotes").collect();
    return allQuotes
      .filter((q) => q.updatedAt >= cutoff)
      .map((q) => q.symbol);
  },
});

// ============================================
// STREAMABLE SYMBOLS QUERY
// ============================================

/**
 * Get symbols eligible for streaming.
 * Called by the streaming bridge to determine which symbols to subscribe to.
 * Filters: price $0.50-$50, float <= 20M.
 */
export const getStreamableSymbols = query({
  args: {},
  handler: async (ctx) => {
    const stocks = await ctx.db.query("stocks").collect();
    return stocks
      .filter((s) => {
        const price = s.prevClose ?? 0;
        const float = s.floatShares ?? Infinity;
        return (
          price >= PENNY_STOCK_THRESHOLD &&
          price <= LARGE_STOCK_THRESHOLD &&
          float > 0 &&
          float <= STREAM_MAX_FLOAT
        );
      })
      .map((s) => s.symbol);
  },
});

// ============================================
// CLEANUP
// ============================================

/**
 * Delete stale live quotes (not updated within threshold).
 * Called by cleanup cron every 30 seconds.
 */
export const cleanupStaleLiveQuotes = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 30_000; // 30 seconds
    const stale = await ctx.db
      .query("liveQuotes")
      .withIndex("by_updatedAt", (q) => q.lt("updatedAt", cutoff))
      .collect();

    for (const doc of stale) {
      await ctx.db.delete(doc._id);
    }

    if (stale.length > 0) {
      console.log(`Cleaned up ${stale.length} stale live quotes`);
    }
  },
});
