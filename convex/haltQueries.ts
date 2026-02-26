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
    additiveOnly: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db.query("tradeHalts").collect();
    const existingBySymbol = new Map(existing.map((h) => [h.symbol, h]));
    const freshSymbols = new Set(args.halts.map((h) => h.symbol));

    // 1. Mark active halts that disappeared from the feed as resumed.
    //    Skip this step for additive-only calls (e.g. stagnation-triggered)
    //    to avoid flicker from feed inconsistencies between cron cycles.
    if (!args.additiveOnly) {
      for (const record of existing) {
        const isActive = (record.status ?? "active") === "active";
        if (isActive && !freshSymbols.has(record.symbol)) {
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
          });
        }
      }
    }

    // 2. Upsert active halts
    for (const halt of args.halts) {
      const existingRecord = existingBySymbol.get(halt.symbol);
      if (existingRecord) {
        await ctx.db.patch(existingRecord._id, {
          ...halt,
          fetchedAt: args.fetchedAt,
          status: "active",
          resumedAt: undefined,
        });
      } else {
        await ctx.db.insert("tradeHalts", {
          ...halt,
          fetchedAt: args.fetchedAt,
          status: "active",
        });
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
    const halts = await ctx.db.query("tradeHalts").collect();

    return halts
      .filter((h) => (h.status ?? "active") === "active")
      .map((h) => ({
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
// PUBLIC QUERY: halt screen data (active + stale + resumed)
// ============================================

export const getHaltScreenData = query({
  args: {},
  handler: async (ctx) => {
    const allHalts = await ctx.db.query("tradeHalts").collect();

    // Today's date in ET to distinguish fresh active vs stale
    const todayET = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      month: "2-digit",
      day: "2-digit",
      year: "numeric",
    }).format(Date.now()); // → "MM/DD/YYYY" matching haltDate format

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
      const status = h.status ?? "active";
      if (status === "active") {
        const item: ActiveItem = {
          symbol: h.symbol,
          name: h.name,
          exchange: h.exchange ?? undefined,
          haltDate: h.haltDate,
          haltTime: h.haltTime,
          reasonCode: h.reasonCode ?? undefined,
          reasonText: h.reasonText,
          resumptionTime: h.resumptionTime ?? undefined,
          estimatedResumption: h.estimatedResumption,
          fetchedAt: h.fetchedAt,
        };
        if (h.haltDate === todayET) {
          active.push(item);
        } else {
          stale.push(item);
        }
      } else {
        resumed.push({
          symbol: h.symbol,
          name: h.name,
          exchange: h.exchange ?? undefined,
          haltDate: h.haltDate,
          haltTime: h.haltTime,
          reasonCode: h.reasonCode ?? undefined,
          reasonText: h.reasonText,
          resumptionTime: h.resumptionTime ?? undefined,
          estimatedResumption: h.estimatedResumption,
          resumedAt: h.resumedAt ?? 0,
          fetchedAt: h.fetchedAt,
        });
      }
    }

    // Most recently halted first — combine date + time into a sortable string "YYYY-MM-DD HH:MM:SS"
    const toSortable = (date: string, time: string) => {
      // date is "MM/DD/YYYY", time is "HH:MM:SS"
      const [mm, dd, yyyy] = date.split("/");
      return `${yyyy}-${mm}-${dd} ${time}`;
    };
    active.sort((a, b) =>
      toSortable(b.haltDate, b.haltTime).localeCompare(toSortable(a.haltDate, a.haltTime))
    );
    // Stale: oldest first (longest-sitting halts at top)
    stale.sort((a, b) =>
      toSortable(a.haltDate, a.haltTime).localeCompare(toSortable(b.haltDate, b.haltTime))
    );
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
    const halts = await ctx.db.query("tradeHalts").collect();
    return halts
      .filter((h) => (h.status ?? "active") === "active")
      .map((h) => ({
        symbol: h.symbol,
        reasonCode: h.reasonCode ?? undefined,
      }));
  },
});
