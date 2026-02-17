/**
 * Trade halt queries and mutations (V8 runtime).
 * Called by halts.ts action via internal.haltQueries.*
 * Public query consumed by frontend via useQuery(api.haltQueries.getActiveHalts).
 */

import { internalMutation, internalQuery, query } from "./_generated/server";
import { v } from "convex/values";

// ============================================
// WRITE HALT DATA (called by cron action)
// ============================================

export const writeHaltData = internalMutation({
  args: {
    halts: v.array(
      v.object({
        symbol: v.string(),
        name: v.string(),
        exchange: v.optional(v.string()),
        haltDate: v.string(),
        haltTime: v.string(),
        reasonCode: v.optional(v.string()),
        reasonText: v.string(),
        resumptionTime: v.optional(v.string()),
        estimatedResumption: v.string(),
      })
    ),
    fetchedAt: v.number(),
  },
  handler: async (ctx, args) => {
    // Delete all existing halt records
    const existing = await ctx.db.query("tradeHalts").collect();
    for (const halt of existing) {
      await ctx.db.delete(halt._id);
    }

    // Insert fresh halt data
    for (const halt of args.halts) {
      await ctx.db.insert("tradeHalts", {
        ...halt,
        fetchedAt: args.fetchedAt,
      });
    }
  },
});

// ============================================
// PUBLIC QUERY (frontend subscribes to this)
// ============================================

export const getActiveHalts = query({
  args: {},
  handler: async (ctx) => {
    const halts = await ctx.db.query("tradeHalts").collect();

    return halts.map((h) => ({
      symbol: h.symbol,
      name: h.name,
      exchange: h.exchange ?? undefined,
      haltTime: h.haltTime,
      reasonCode: h.reasonCode ?? undefined,
      reasonText: h.reasonText,
      resumptionTime: h.resumptionTime ?? undefined,
      estimatedResumption: h.estimatedResumption,
    }));
  },
});

// ============================================
// INTERNAL QUERY (used by halts.ts action to detect new LUDP halts)
// ============================================

export const getExistingHaltSymbols = internalQuery({
  args: {},
  handler: async (ctx) => {
    const halts = await ctx.db.query("tradeHalts").collect();
    return halts.map((h) => ({
      symbol: h.symbol,
      reasonCode: h.reasonCode ?? undefined,
    }));
  },
});
