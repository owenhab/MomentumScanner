/**
 * Scanning queries and mutations (non-Node.js / V8 runtime).
 * These cannot be in "use node" files.
 * Called by the scanning actions in scanning.ts via internal.scanningQueries.*
 */

import { internalQuery, internalMutation } from "./_generated/server";
import { v } from "convex/values";
import { MAX_RAPID_RESULTS } from "./lib/config";

// ============================================
// SCAN STATE QUERIES
// ============================================

export const getActiveScan = internalQuery({
  args: { scanType: v.union(v.literal("momentum"), v.literal("rapid")) },
  handler: async (ctx, args) => {
    return await ctx.db
      .query("scanState")
      .withIndex("by_scanType_status", (q) =>
        q.eq("scanType", args.scanType).eq("status", "running")
      )
      .first();
  },
});

// ============================================
// SCAN STATE MUTATIONS
// ============================================

export const createScanState = internalMutation({
  args: {
    scanType: v.union(v.literal("momentum"), v.literal("rapid")),
    marketMode: v.string(),
  },
  returns: v.id("scanState"),
  handler: async (ctx, args) => {
    return await ctx.db.insert("scanState", {
      scanType: args.scanType,
      status: "running",
      startedAt: Date.now(),
      totalBatches: 0,
      completedBatches: 0,
      totalSymbolsProcessed: 0,
      marketMode: args.marketMode,
    });
  },
});

export const completeScanState = internalMutation({
  args: {
    scanId: v.id("scanState"),
    status: v.union(v.literal("completed"), v.literal("failed")),
    error: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.scanId, {
      status: args.status,
      completedAt: Date.now(),
      error: args.error,
    });
  },
});

// ============================================
// TRACKING STATE QUERIES
// ============================================

export const getMomentumTracking = internalQuery({
  args: {},
  handler: async (ctx) => {
    const tracking = await ctx.db.query("momentumTracking").collect();
    return tracking.map((t) => ({
      symbol: t.symbol,
      firstSeen: t.firstSeen,
      hotPrice: t.hotPrice,
      lastNotifiedAt: t.lastNotifiedAt,
      lastNotifiedGapPercent: t.lastNotifiedGapPercent,
    }));
  },
});

export const getRapidTracking = internalQuery({
  args: {},
  handler: async (ctx) => {
    const tracking = await ctx.db.query("rapidTracking").collect();
    return tracking.map((t) => ({
      symbol: t.symbol,
      lastHotPrice: t.lastHotPrice,
      lastTriggerTime: t.lastTriggerTime,
      hitCounter: t.hitCounter,
      consolidationLow: t.consolidationLow,
      peakSinceTrigger: t.peakSinceTrigger,
      consolidationLockedAt: t.consolidationLockedAt,
      lastSeenPrice: t.lastSeenPrice,
      stagnantSince: t.stagnantSince,
      haltCheckTriggeredAt: t.haltCheckTriggeredAt,
      lastNotifiedAt: t.lastNotifiedAt,
    }));
  },
});

// ============================================
// TRACKING STATE MUTATIONS
// ============================================

export const updateMomentumTrackingBatch = internalMutation({
  args: {
    updates: v.array(
      v.object({
        symbol: v.string(),
        firstSeen: v.number(),
        hotPrice: v.number(),
        lastNotifiedAt: v.optional(v.number()),
        lastNotifiedGapPercent: v.optional(v.number()),
      })
    ),
    currentSymbols: v.array(v.string()),
  },
  handler: async (ctx, args) => {
    const currentSet = new Set(args.currentSymbols);

    // Update or create tracking for current symbols
    for (const update of args.updates) {
      const existing = await ctx.db
        .query("momentumTracking")
        .withIndex("by_symbol", (q) => q.eq("symbol", update.symbol))
        .unique();

      if (existing) {
        await ctx.db.patch(existing._id, {
          firstSeen: update.firstSeen,
          hotPrice: update.hotPrice,
          lastNotifiedAt: update.lastNotifiedAt,
          lastNotifiedGapPercent: update.lastNotifiedGapPercent,
        });
      } else {
        await ctx.db.insert("momentumTracking", update);
      }
    }

    // Clean up stale tracking (symbols no longer on list for > 10 min)
    const now = Date.now();
    const allTracking = await ctx.db.query("momentumTracking").collect();
    for (const track of allTracking) {
      if (
        !currentSet.has(track.symbol) &&
        now - track.firstSeen > 600000
      ) {
        await ctx.db.delete(track._id);
      }
    }
  },
});

export const updateRapidTrackingBatch = internalMutation({
  args: {
    updates: v.array(
      v.object({
        symbol: v.string(),
        lastHotPrice: v.number(),
        lastTriggerTime: v.number(),
        hitCounter: v.number(),
        consolidationLow: v.optional(v.number()),
        peakSinceTrigger: v.optional(v.number()),
        consolidationLockedAt: v.optional(v.number()),
        lastNotifiedAt: v.optional(v.number()),
      })
    ),
  },
  handler: async (ctx, args) => {
    for (const update of args.updates) {
      const existing = await ctx.db
        .query("rapidTracking")
        .withIndex("by_symbol", (q) => q.eq("symbol", update.symbol))
        .unique();

      if (existing) {
        await ctx.db.patch(existing._id, {
          lastHotPrice: update.lastHotPrice,
          lastTriggerTime: update.lastTriggerTime,
          hitCounter: update.hitCounter,
          consolidationLow: update.consolidationLow,
          peakSinceTrigger: update.peakSinceTrigger,
          consolidationLockedAt: update.consolidationLockedAt,
          lastNotifiedAt: update.lastNotifiedAt,
          // Reset stagnation state on re-trigger (fresh trigger = no longer stagnant)
          lastSeenPrice: update.lastHotPrice,
          stagnantSince: undefined,
          haltCheckTriggeredAt: undefined,
        });
      } else {
        await ctx.db.insert("rapidTracking", update);
      }
    }
  },
});

export const updateRapidConsolidationBatch = internalMutation({
  args: {
    updates: v.array(
      v.object({
        symbol: v.string(),
        consolidationLow: v.number(),
        peakSinceTrigger: v.number(),
        consolidationLockedAt: v.number(),
        lastSeenPrice: v.optional(v.number()),
        stagnantSince: v.optional(v.number()),
        haltCheckTriggeredAt: v.optional(v.number()),
      })
    ),
  },
  handler: async (ctx, args) => {
    for (const update of args.updates) {
      const existing = await ctx.db
        .query("rapidTracking")
        .withIndex("by_symbol", (q) => q.eq("symbol", update.symbol))
        .unique();

      if (existing) {
        await ctx.db.patch(existing._id, {
          consolidationLow: update.consolidationLow,
          peakSinceTrigger: update.peakSinceTrigger,
          consolidationLockedAt: update.consolidationLockedAt,
          lastSeenPrice: update.lastSeenPrice,
          stagnantSince: update.stagnantSince,
          haltCheckTriggeredAt: update.haltCheckTriggeredAt,
        });
      }
    }
  },
});

// ============================================
// PRICE HISTORY QUERIES
// ============================================

export const getPriceHistory = internalQuery({
  args: {
    tracker: v.union(v.literal("5min"), v.literal("2min")),
    page: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const PAGE_SIZE = 8000;
    const page = args.page ?? 0;
    const cutoff =
      args.tracker === "5min"
        ? Date.now() - 6 * 60 * 1000 // 6 minutes
        : Date.now() - 4 * 60 * 1000; // 4 minutes (stability lookback needs -3min data + buffer)

    const entries = await ctx.db
      .query("priceHistory")
      .withIndex("by_tracker_recordedAt", (q) =>
        q.eq("tracker", args.tracker).gte("recordedAt", cutoff)
      )
      .collect();

    const pageStart = page * PAGE_SIZE;
    const pageEntries = entries.slice(pageStart, pageStart + PAGE_SIZE);

    return {
      entries: pageEntries.map((entry) => ({
        symbol: entry.symbol,
        price: entry.price,
        volume: entry.volume ?? undefined,
        recordedAt: entry.recordedAt,
      })),
      hasMore: pageStart + PAGE_SIZE < entries.length,
    };
  },
});

// ============================================
// PRICE HISTORY MUTATIONS
// ============================================

export const recordPriceHistoryBatch = internalMutation({
  args: {
    records: v.array(
      v.object({
        symbol: v.string(),
        price: v.number(),
        volume: v.optional(v.number()),
        tracker: v.union(v.literal("5min"), v.literal("2min")),
        recordedAt: v.number(),
      })
    ),
  },
  handler: async (ctx, args) => {
    for (const record of args.records) {
      await ctx.db.insert("priceHistory", record);
    }
  },
});

// ============================================
// PRICE SNAPSHOTS (compact alternative to per-symbol records)
// ============================================

/**
 * Record a price snapshot: one row with all symbols' data as JSON.
 */
export const recordPriceSnapshot = internalMutation({
  args: {
    tracker: v.union(v.literal("5min"), v.literal("2min")),
    recordedAt: v.number(),
    data: v.string(),
  },
  handler: async (ctx, args) => {
    // Insert the large JSON blob into the data table
    const dataRef = await ctx.db.insert("priceSnapshotData", {
      data: args.data,
    });
    // Insert lightweight meta row (used by cleanup + queries)
    await ctx.db.insert("priceSnapshotMeta", {
      tracker: args.tracker,
      recordedAt: args.recordedAt,
      dataRef,
    });
  },
});

/**
 * Get recent price snapshots for a tracker.
 * Returns raw snapshot rows; caller parses JSON in action memory.
 *
 * To avoid returning too much data (each snapshot is ~200KB JSON for 6K+ symbols),
 * we sample snapshots: keep the oldest, the newest, and one every ~15 seconds in between.
 * This gives the caller the same data quality for change calculations while
 * returning ~12 snapshots instead of ~36 for the 2min tracker.
 */
export const getPriceSnapshots = internalQuery({
  args: {
    tracker: v.union(v.literal("5min"), v.literal("2min")),
  },
  handler: async (ctx, args) => {
    const cutoff =
      args.tracker === "5min"
        ? Date.now() - 6 * 60 * 1000
        : Date.now() - 4 * 60 * 1000; // 4 minutes (stability lookback needs -3min data + buffer)

    // Query lightweight meta table first (no large data blobs loaded)
    const metas = await ctx.db
      .query("priceSnapshotMeta")
      .withIndex("by_tracker_recordedAt", (q) =>
        q.eq("tracker", args.tracker).gte("recordedAt", cutoff)
      )
      .collect();

    // Sample: keep every ~5s worth of snapshots (aligned with scan interval)
    // Always keep the oldest and newest for accurate range calculations
    const SAMPLE_INTERVAL_MS = 5_000;
    let sampled: typeof metas;

    if (metas.length <= 3) {
      sampled = metas;
    } else {
      sampled = [metas[0]]; // always keep oldest
      let lastKeptTime = metas[0].recordedAt;

      for (let i = 1; i < metas.length - 1; i++) {
        if (metas[i].recordedAt - lastKeptTime >= SAMPLE_INTERVAL_MS) {
          sampled.push(metas[i]);
          lastKeptTime = metas[i].recordedAt;
        }
      }

      // Always keep newest
      sampled.push(metas[metas.length - 1]);
    }

    // Only fetch the large data blobs for the sampled subset
    const results = [];
    for (const meta of sampled) {
      const dataDoc = await ctx.db.get(meta.dataRef);
      if (dataDoc) {
        results.push({
          recordedAt: meta.recordedAt,
          data: dataDoc.data,
        });
      }
    }

    return results;
  },
});

// ============================================
// PROVEN MOVERS QUERIES
// ============================================

/**
 * Get all proven mover symbols as an array.
 * (Convex can't serialize Sets across query boundaries, so returns string[])
 */
export const getProvenMoversSet = internalQuery({
  args: {},
  handler: async (ctx) => {
    const movers = await ctx.db.query("provenMovers").collect();
    return movers.map((m) => m.symbol);
  },
});

// ============================================
// PROVEN MOVERS MUTATIONS
// ============================================

export const updateProvenMoversBatch = internalMutation({
  args: { symbols: v.array(v.string()) },
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const symbol of args.symbols) {
      const existing = await ctx.db
        .query("provenMovers")
        .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
        .unique();

      if (existing) {
        await ctx.db.patch(existing._id, {
          lastTriggered: now,
          triggerCount: existing.triggerCount + 1,
        });
      } else {
        await ctx.db.insert("provenMovers", {
          symbol,
          firstTriggered: now,
          lastTriggered: now,
          triggerCount: 1,
        });
      }
    }
  },
});

// ============================================
// MOMENTUM RESULTS WRITING
// ============================================

export const writeMomentumResults = internalMutation({
  args: {
    results: v.array(
      v.object({
        symbol: v.string(),
        name: v.string(),
        price: v.number(),
        change5min: v.number(),
        gapPercent: v.number(),
        volume: v.number(),
        relativeVolume: v.number(),
        floatShares: v.optional(v.number()),
        prevClose: v.number(),
        firstSeen: v.number(),
        hotPrice: v.number(),
        isProvenMover: v.boolean(),
        meetsHighlightCriteria: v.boolean(),
        hasFreshNews: v.boolean(),
      })
    ),
    scanTimestamp: v.number(),
  },
  handler: async (ctx, args) => {
    // Delete all existing momentum results
    const existing = await ctx.db.query("momentumResults").collect();
    for (const result of existing) {
      await ctx.db.delete(result._id);
    }

    // Deduplicate by symbol (keep first occurrence — results arrive sorted by gap% desc)
    const seen = new Set<string>();
    for (const result of args.results) {
      if (seen.has(result.symbol)) continue;
      seen.add(result.symbol);
      await ctx.db.insert("momentumResults", {
        ...result,
        scanTimestamp: args.scanTimestamp,
      });
    }
  },
});

// ============================================
// RAPID HITS WRITING
// ============================================

export const writeRapidHits = internalMutation({
  args: {
    hits: v.array(
      v.object({
        hitId: v.string(),
        symbol: v.string(),
        name: v.string(),
        price: v.number(),
        change2min: v.number(),
        floatShares: v.optional(v.number()),
        firstSeen: v.number(),
        hotPrice: v.number(),
        volumeDelta: v.optional(v.number()),
        isHot: v.boolean(),
        meetsHighlightCriteria: v.boolean(),
        hasFreshNews: v.boolean(),
        triggerType: v.optional(v.union(v.literal("rapid"), v.literal("stability"), v.literal("continuation"), v.literal("consolidation"))),
        consolidationLow: v.optional(v.number()),
      })
    ),
  },
  handler: async (ctx, args) => {
    for (const hit of args.hits) {
      // Skip if hitId already exists (prevents cron/streaming race duplicates)
      const existing = await ctx.db
        .query("rapidResults")
        .withIndex("by_hitId", (q) => q.eq("hitId", hit.hitId))
        .first();
      if (existing) continue;
      await ctx.db.insert("rapidResults", hit);
    }

    // Cap rapid results at MAX_RAPID_RESULTS by removing oldest entries
    const all = await ctx.db
      .query("rapidResults")
      .withIndex("by_firstSeen")
      .order("asc")
      .collect();

    if (all.length > MAX_RAPID_RESULTS) {
      const toRemove = all.slice(0, all.length - MAX_RAPID_RESULTS);
      for (const entry of toRemove) {
        await ctx.db.delete(entry._id);
      }
    }
  },
});

// ============================================
// ACTIVE SYMBOLS (for news prefetch)
// ============================================

export const getActiveSymbols = internalQuery({
  args: {},
  handler: async (ctx) => {
    const momentumResults = await ctx.db.query("momentumResults").collect();
    const rapidResults = await ctx.db.query("rapidResults").collect();

    const symbolMap = new Map<string, string>();
    for (const r of momentumResults) {
      symbolMap.set(r.symbol, r.name);
    }
    for (const r of rapidResults) {
      if (!symbolMap.has(r.symbol)) {
        symbolMap.set(r.symbol, r.name);
      }
    }

    return Array.from(symbolMap.entries()).map(([symbol, name]) => ({
      symbol,
      name,
    }));
  },
});

// ============================================
// NEWS CACHE STATUS
// ============================================

// ============================================
// SCANNER SETTINGS
// ============================================

export const getScannerSettings = internalQuery({
  args: {},
  handler: async (ctx) => {
    const settings = await ctx.db.query("scannerSettings").first();
    return {
      includePennyStocks: settings?.includePennyStocks ?? false,
      includeLargeStocks: settings?.includeLargeStocks ?? false,
    };
  },
});

export const getNewsCacheStatus = internalQuery({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - 10 * 60 * 1000; // 10 min
    const cached = await ctx.db
      .query("newsCache")
      .withIndex("by_fetchedAt", (q) => q.gte("fetchedAt", cutoff))
      .collect();

    return cached.map((entry) => ({
      symbol: entry.symbol,
      hasNews: entry.hasNews,
    }));
  },
});
