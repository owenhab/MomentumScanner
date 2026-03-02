/**
 * Database query and mutation helpers (non-Node.js / V8 runtime).
 * These cannot be in "use node" files.
 */

import { internalQuery, internalMutation } from "./_generated/server";
import { v } from "convex/values";

// ============================================
// QUERIES
// ============================================

/**
 * Get all symbols from the stocks table.
 */
export const getAllSymbols = internalQuery({
  args: {},
  handler: async (ctx) => {
    const stocks = await ctx.db.query("stocks").collect();
    return stocks.map((s) => s.symbol);
  },
});

/**
 * Get the full stock universe for scanning.
 * Returns all stocks with their data.
 */
export const getStockUniverse = internalQuery({
  args: {},
  handler: async (ctx) => {
    const stocks = await ctx.db.query("stocks").collect();
    return stocks.map((stock) => ({
      symbol: stock.symbol,
      name: stock.name,
      floatShares: stock.floatShares ?? undefined,
      avgVolume: stock.avgVolume ?? undefined,
      prevClose: stock.prevClose ?? undefined,
      volumeUpdated: stock.volumeUpdated ?? undefined,
    }));
  },
});

/**
 * Get float shares for a single symbol.
 */
export const getStockFloat = internalQuery({
  args: { symbol: v.string() },
  handler: async (ctx, args) => {
    const stock = await ctx.db
      .query("stocks")
      .withIndex("by_symbol", (q) => q.eq("symbol", args.symbol))
      .first();
    return stock?.floatShares ?? null;
  },
});

/**
 * Get cached short interest data for a single symbol.
 */
export const getShortInterestCache = internalQuery({
  args: { symbol: v.string() },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("shortInterestCache")
      .withIndex("by_symbol", (q) => q.eq("symbol", args.symbol))
      .first();
  },
});

// ============================================
// MUTATIONS
// ============================================

/**
 * Upsert a batch of stocks into the stocks table.
 */
export const saveStocksBatch = internalMutation({
  args: {
    stocks: v.array(
      v.object({
        symbol: v.string(),
        name: v.string(),
        floatShares: v.optional(v.number()),
        sharesOutstanding: v.optional(v.number()),
        marketCap: v.optional(v.number()),
      })
    ),
  },
  handler: async (ctx, args) => {
    for (const stock of args.stocks) {
      // Check if stock exists
      const existing = await ctx.db
        .query("stocks")
        .withIndex("by_symbol", (q) => q.eq("symbol", stock.symbol))
        .unique();

      if (existing) {
        await ctx.db.patch(existing._id, {
          name: stock.name,
          floatShares: stock.floatShares ?? existing.floatShares,
          sharesOutstanding:
            stock.sharesOutstanding ?? existing.sharesOutstanding,
          marketCap: stock.marketCap ?? existing.marketCap,
          lastUpdated: Date.now(),
        });
      } else {
        await ctx.db.insert("stocks", {
          symbol: stock.symbol,
          name: stock.name,
          floatShares: stock.floatShares,
          sharesOutstanding: stock.sharesOutstanding,
          marketCap: stock.marketCap,
          lastUpdated: Date.now(),
        });
      }
    }
  },
});

/**
 * Update price/volume data for a batch of stocks.
 */
export const updateStockPrices = internalMutation({
  args: {
    updates: v.array(
      v.object({
        symbol: v.string(),
        prevClose: v.number(),
        avgVolume: v.optional(v.number()),
      })
    ),
  },
  handler: async (ctx, args) => {
    for (const update of args.updates) {
      const existing = await ctx.db
        .query("stocks")
        .withIndex("by_symbol", (q) => q.eq("symbol", update.symbol))
        .unique();

      if (existing) {
        const patch: Record<string, any> = {
          prevClose: update.prevClose,
          volumeUpdated: Date.now(),
        };
        if (update.avgVolume !== undefined) {
          patch.avgVolume = update.avgVolume;
        }
        await ctx.db.patch(existing._id, patch);
      }
    }
  },
});

/**
 * Upsert a batch of short interest cache entries.
 */
export const saveShortInterestBatch = internalMutation({
  args: {
    entries: v.array(
      v.object({
        symbol: v.string(),
        easyToBorrow: v.boolean(),
        shortInterest: v.union(v.number(), v.null()),
        shortRatio: v.union(v.number(), v.null()),
        settlementDate: v.optional(v.string()),
        thresholdSecurity: v.optional(v.boolean()),
      })
    ),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const entry of args.entries) {
      const existing = await ctx.db
        .query("shortInterestCache")
        .withIndex("by_symbol", (q) => q.eq("symbol", entry.symbol))
        .first();

      if (existing) {
        await ctx.db.patch(existing._id, {
          easyToBorrow: entry.easyToBorrow,
          shortInterest: entry.shortInterest,
          shortRatio: entry.shortRatio,
          settlementDate: entry.settlementDate,
          thresholdSecurity: entry.thresholdSecurity,
          fetchedAt: now,
        });
      } else {
        await ctx.db.insert("shortInterestCache", {
          symbol: entry.symbol,
          easyToBorrow: entry.easyToBorrow,
          shortInterest: entry.shortInterest,
          shortRatio: entry.shortRatio,
          settlementDate: entry.settlementDate,
          thresholdSecurity: entry.thresholdSecurity,
          fetchedAt: now,
        });
      }
    }
  },
});


