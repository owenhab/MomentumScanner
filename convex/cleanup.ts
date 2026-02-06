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

    if (stale.length > 0) {
      console.log(`Cleaned up ${stale.length} stale proven movers`);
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

    if (stale.length > 0) {
      console.log(`Cleaned up ${stale.length} old price history entries`);
    }
  },
});

/**
 * Remove old price snapshots.
 * 5min tracker: keep 6 minutes (momentum scan needs 5min history).
 * 2min tracker: keep 3.5 minutes (rapid scan needs 3min history + buffer).
 */
export const priceSnapshots = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoffs = {
      "5min": Date.now() - 6 * 60 * 1000,
      "2min": Date.now() - 3.5 * 60 * 1000,
    } as const;

    for (const tracker of ["5min", "2min"] as const) {
      const stale = await ctx.db
        .query("priceSnapshots")
        .withIndex("by_tracker_recordedAt", (q) =>
          q.eq("tracker", tracker).lt("recordedAt", cutoffs[tracker])
        )
        .take(25);

      for (const entry of stale) {
        await ctx.db.delete(entry._id);
      }

      if (stale.length > 0) {
        console.log(`Cleaned up ${stale.length} old ${tracker} price snapshots`);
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
        console.log(`Marked stuck ${scanType} scan as failed`);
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

      if (running.length > 0) {
        console.log(`Cleared ${running.length} stuck ${scanType} scans`);
      }
    }
  },
});
