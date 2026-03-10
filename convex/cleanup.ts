/**
 * Cleanup mutations for stale data.
 * Called by cron jobs to keep tables tidy.
 */

import { internalMutation } from "./_generated/server";
import { PROVEN_MOVER_CLEANUP_DAYS, NEWS_CACHE_TTL_MINUTES } from "./lib/config";

/**
 * Remove proven movers inactive for > 30 days.
 */
export const provenMovers = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - PROVEN_MOVER_CLEANUP_DAYS * 24 * 60 * 60 * 1000;

    const stale = await ctx.db
      .query("provenMovers")
      .withIndex("by_lastTriggered", (q) => q.lt("lastTriggered", cutoff))
      .collect();

    for (const mover of stale) {
      await ctx.db.delete(mover._id);
    }
  },
});

/**
 * Remove expired news cache entries (older than TTL).
 */
export const newsCache = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - NEWS_CACHE_TTL_MINUTES * 60 * 1000;

    const stale = await ctx.db
      .query("newsCache")
      .withIndex("by_fetchedAt", (q) => q.lt("fetchedAt", cutoff))
      .collect();

    for (const entry of stale) {
      await ctx.db.delete(entry._id);
    }
  },
});

/**
 * Remove old price history entries.
 * - 5min tracker: keep last 6 minutes
 * - 2min tracker: keep last 3 minutes
 */
export const priceHistory = internalMutation({
  args: {},
  handler: async (ctx) => {
    // Use 6 minutes as the maximum cutoff (covers both trackers)
    const cutoff = Date.now() - 6 * 60 * 1000;

    const stale = await ctx.db
      .query("priceHistory")
      .withIndex("by_recordedAt", (q) => q.lt("recordedAt", cutoff))
      .take(1000); // Limit to avoid mutation timeout

    for (const entry of stale) {
      await ctx.db.delete(entry._id);
    }
  },
});

/**
 * Remove old price snapshots.
 * 5min tracker: keep 6 minutes (momentum scan needs 5min history).
 * 2min tracker: keep 4.5 minutes (stability lookback needs -3min data + buffer).
 */
export const priceSnapshots = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoffs = {
      "5min": Date.now() - 6 * 60 * 1000,
      "2min": Date.now() - 4.5 * 60 * 1000,
    } as const;

    for (const tracker of ["5min", "2min"] as const) {
      // Query lightweight meta table — no large blobs read here
      const stale = await ctx.db
        .query("priceSnapshotMeta")
        .withIndex("by_tracker_recordedAt", (q) =>
          q.eq("tracker", tracker).lt("recordedAt", cutoffs[tracker])
        )
        .take(50);

      for (const meta of stale) {
        await ctx.db.delete(meta.dataRef); // delete large data blob
        await ctx.db.delete(meta._id);     // delete meta row
      }
    }
  },
});

/**
 * Clean up old completed/failed scan states (keep only last 10 per type).
 * Also marks any "running" scans older than 2 minutes as failed (stuck).
 */
export const scanStates = internalMutation({
  args: {},
  handler: async (ctx) => {
    const stuckCutoff = Date.now() - 2 * 60 * 1000; // 2 minutes

    for (const scanType of ["momentum", "rapid"] as const) {
      // Mark stuck "running" scans as failed
      const runningScan = await ctx.db
        .query("scanState")
        .withIndex("by_scanType_status", (q) =>
          q.eq("scanType", scanType).eq("status", "running")
        )
        .first();

      if (runningScan && runningScan.startedAt < stuckCutoff) {
        await ctx.db.patch(runningScan._id, {
          status: "failed",
          completedAt: Date.now(),
          error: "Timed out (stuck running > 2min)",
        });
      }

      const states = await ctx.db
        .query("scanState")
        .withIndex("by_scanType", (q) => q.eq("scanType", scanType))
        .order("desc")
        .collect();

      // Keep the latest 10, delete the rest
      if (states.length > 10) {
        for (const state of states.slice(10)) {
          await ctx.db.delete(state._id);
        }
      }
    }
  },
});

/**
 * Clear all rapid mover results. Runs nightly at 10 PM CST.
 */
export const rapidResults = internalMutation({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("rapidResults").collect();
    for (const entry of all) {
      await ctx.db.delete(entry._id);
    }
  },
});

/**
 * Clear all rapid tracking data. Runs daily at 8 PM CST.
 * Prevents stale tracking from prior days causing false "continuation" labels.
 */
export const rapidTracking = internalMutation({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("rapidTracking").collect();
    for (const entry of all) {
      await ctx.db.delete(entry._id);
    }
  },
});

/**
 * Remove resumed halts older than 12 hours.
 * Keeps the table tidy while preserving the current day's halt history.
 */
export const resumedHalts = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 12 * 60 * 60 * 1000;

    const resumed = await ctx.db
      .query("tradeHalts")
      .withIndex("by_status", (q) => q.eq("status", "resumed"))
      .collect();

    for (const halt of resumed) {
      if (halt.resumedAt && halt.resumedAt < cutoff) {
        await ctx.db.delete(halt._id);
      }
    }
  },
});

/**
 * Clear all trade halt records.
 * Use from Convex dashboard during schema migrations.
 */
export const clearAllHalts = internalMutation({
  args: {},
  handler: async (ctx) => {
    const all = await ctx.db.query("tradeHalts").collect();
    for (const h of all) {
      await ctx.db.delete(h._id);
    }
    console.log(`[HALT CLEANUP] Cleared ${all.length} halt records`);
  },
});

/**
 * One-time utility: clear ALL running scan states.
 * Call from the Convex dashboard to unstick scans after a deploy.
 */
export const clearStuckScans = internalMutation({
  args: {},
  handler: async (ctx) => {
    for (const scanType of ["momentum", "rapid"] as const) {
      const running = await ctx.db
        .query("scanState")
        .withIndex("by_scanType_status", (q) =>
          q.eq("scanType", scanType).eq("status", "running")
        )
        .collect();

      for (const scan of running) {
        await ctx.db.patch(scan._id, {
          status: "failed",
          completedAt: Date.now(),
          error: "Manually cleared",
        });
      }

    }
  },
});
