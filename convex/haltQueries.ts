/**
 * Trade halt queries and mutations (V8 runtime).
 * Called by halts.ts action via internal.haltQueries.*
 * Public queries consumed by frontend.
 *
 * Halts are upserted (not deleted) so the halt screen can show
 * both active and recently-resumed halts.
 */

import { internalMutation, internalQuery, query } from "./_generated/server";
import { v } from "convex/values";
import { REQUIRED_MISSED_FETCHES } from "./lib/config";
import { getStartOfTodayET } from "./lib/market";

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
        haltDateStr: v.string(),
        haltTimeStr: v.string(),
        haltStartEpoch: v.number(),
        reasonCode: v.optional(v.string()),
        reasonText: v.string(),
        resumptionTime: v.optional(v.string()),
        estimatedResumption: v.string(),
        source: v.optional(v.string()),
      })
    ),
    fetchedAt: v.number(),
    feedsHealthy: v.boolean(),
  },
  handler: async (ctx, args) => {
    // 1. Query only active halts using the index
    const activeHalts = await ctx.db
      .query("tradeHalts")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .collect();
    const activeBySymbol = new Map(activeHalts.map((h) => [h.symbol, h]));
    const freshSymbols = new Set(args.halts.map((h) => h.symbol));

    // 2. Handle active halts missing from fresh feed
    for (const record of activeHalts) {
      if (freshSymbols.has(record.symbol)) continue; // Still in feed, handled below

      // If feeds are unhealthy, don't touch any records
      if (!args.feedsHealthy) continue;

      const newMissedCount = (record.missedFetches ?? 0) + 1;

      if (newMissedCount >= REQUIRED_MISSED_FETCHES) {
        // Confirmed resumed: absent for N consecutive cycles
        const etFormatter = new Intl.DateTimeFormat("en-US", {
          timeZone: "America/New_York",
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          hour12: false,
        });
        const resumeTimeStr = etFormatter.format(new Date(args.fetchedAt));

        await ctx.db.patch(record._id, {
          status: "resumed",
          resumedAt: args.fetchedAt,
          resumptionTime: record.resumptionTime || resumeTimeStr,
          fetchedAt: args.fetchedAt,
          missedFetches: newMissedCount,
        });
      } else {
        // Not yet confirmed: just bump the counter
        await ctx.db.patch(record._id, {
          missedFetches: newMissedCount,
          fetchedAt: args.fetchedAt,
        });
      }
    }

    // 3. Upsert fresh halts
    for (const halt of args.halts) {
      const existingActive = activeBySymbol.get(halt.symbol);
      if (existingActive) {
        // Active record exists: update fields, reset missed counter
        await ctx.db.patch(existingActive._id, {
          ...halt,
          fetchedAt: args.fetchedAt,
          status: "active" as const,
          missedFetches: 0,
          resumedAt: undefined,
        });
      } else {
        // Check for a recently-resumed record with same haltStartEpoch
        // (false resumption recovery: halt reappeared in feed after brief absence)
        const resumedRecords = await ctx.db
          .query("tradeHalts")
          .withIndex("by_symbol_status", (q) =>
            q.eq("symbol", halt.symbol).eq("status", "resumed")
          )
          .collect();
        const matchingResumed = resumedRecords.find(
          (r) => r.haltStartEpoch === halt.haltStartEpoch
        );

        if (matchingResumed) {
          // Re-activate the same record (was a false resumption)
          await ctx.db.patch(matchingResumed._id, {
            ...halt,
            fetchedAt: args.fetchedAt,
            status: "active" as const,
            missedFetches: 0,
            resumedAt: undefined,
          });
        } else {
          // Genuinely new halt
          await ctx.db.insert("tradeHalts", {
            ...halt,
            fetchedAt: args.fetchedAt,
            status: "active",
            missedFetches: 0,
          });
        }
      }
    }
  },
});

// ============================================
// PUBLIC QUERY: active halts only (for halt badges on other screens)
// ============================================

export const getActiveHalts = query({
  args: {},
  handler: async (ctx) => {
    const halts = await ctx.db
      .query("tradeHalts")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .collect();

    return halts.map((h) => ({
      symbol: h.symbol,
      name: h.name,
      exchange: h.exchange ?? undefined,
      haltTime: h.haltTimeStr ?? h.haltTime ?? "",
      reasonCode: h.reasonCode ?? undefined,
      reasonText: h.reasonText,
      resumptionTime: h.resumptionTime ?? undefined,
      estimatedResumption: h.estimatedResumption,
    }));
  },
});

// ============================================
// PUBLIC QUERY: halt screen data (active + stale + resumed)
// ============================================

export const getHaltScreenData = query({
  args: {},
  handler: async (ctx) => {
    const allHalts = await ctx.db.query("tradeHalts").collect();

    // Epoch-based date comparison (eliminates string format bugs)
    const todayStartEpoch = getStartOfTodayET();
    const todayEndEpoch = todayStartEpoch + 86_400_000;

    type ActiveItem = {
      symbol: string;
      name: string;
      exchange?: string;
      haltDate: string;
      haltTime: string;
      reasonCode?: string;
      reasonText: string;
      resumptionTime?: string;
      estimatedResumption: string;
      fetchedAt: number;
      haltStartEpoch: number;
    };

    const active: ActiveItem[] = [];
    const stale: ActiveItem[] = [];

    const resumed: Array<{
      symbol: string;
      name: string;
      exchange?: string;
      haltDate: string;
      haltTime: string;
      reasonCode?: string;
      reasonText: string;
      resumptionTime?: string;
      estimatedResumption: string;
      resumedAt: number;
      fetchedAt: number;
    }> = [];

    for (const h of allHalts) {
      // Fallbacks for legacy records during migration
      const epoch = h.haltStartEpoch ?? 0;
      const dateStr = h.haltDateStr ?? h.haltDate ?? "";
      const timeStr = h.haltTimeStr ?? h.haltTime ?? "";

      if ((h.status ?? "active") === "active") {
        const item: ActiveItem = {
          symbol: h.symbol,
          name: h.name,
          exchange: h.exchange ?? undefined,
          haltDate: dateStr,
          haltTime: timeStr,
          reasonCode: h.reasonCode ?? undefined,
          reasonText: h.reasonText,
          resumptionTime: h.resumptionTime ?? undefined,
          estimatedResumption: h.estimatedResumption,
          fetchedAt: h.fetchedAt,
          haltStartEpoch: epoch,
        };
        if (epoch >= todayStartEpoch && epoch < todayEndEpoch) {
          active.push(item);
        } else {
          stale.push(item);
        }
      } else {
        resumed.push({
          symbol: h.symbol,
          name: h.name,
          exchange: h.exchange ?? undefined,
          haltDate: dateStr,
          haltTime: timeStr,
          reasonCode: h.reasonCode ?? undefined,
          reasonText: h.reasonText,
          resumptionTime: h.resumptionTime ?? undefined,
          estimatedResumption: h.estimatedResumption,
          resumedAt: h.resumedAt ?? 0,
          fetchedAt: h.fetchedAt,
        });
      }
    }

    // Epoch-based sorting (more reliable than string-based)
    active.sort((a, b) => b.haltStartEpoch - a.haltStartEpoch);
    // Stale: oldest first (longest-sitting halts at top)
    stale.sort((a, b) => a.haltStartEpoch - b.haltStartEpoch);
    // Most recently resumed first
    resumed.sort((a, b) => b.resumedAt - a.resumedAt);

    return { active, stale, resumed };
  },
});

// ============================================
// INTERNAL QUERY (used by halts.ts action to detect new LUDP halts)
// ============================================

export const getExistingHaltSymbols = internalQuery({
  args: {},
  handler: async (ctx) => {
    const halts = await ctx.db
      .query("tradeHalts")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .collect();
    return halts.map((h) => ({
      symbol: h.symbol,
      reasonCode: h.reasonCode ?? undefined,
    }));
  },
});
