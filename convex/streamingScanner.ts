/**
 * Real-time scanner evaluation triggered by streaming bridge quote pushes.
 *
 * When the bridge pushes a batch of quotes, this mutation evaluates both
 * momentum and rapid scanner criteria and writes results directly to
 * momentumResults/rapidResults — bypassing the 5-15 second cron delay.
 *
 * The cron scanners continue running as fallback for non-streamed symbols
 * and as periodic reconciliation (momentum cron's delete-all resets the table).
 */

import { internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { getMarketMode, type MarketMode } from "./lib/market";
import {
  MIN_GAP_PERCENT,
  MAX_PREVCLOSE_AGE_MS,
  NEWS_CACHE_TTL_MINUTES,
  MIN_VOLUME_DELTA,
  MAX_RAPID_RESULTS,
} from "./lib/config";
import {
  calculateGapPercent,
  calculateRelativeVolume,
  checkHighlightCriteria,
  calculateChange5min,
  evaluateMomentumTracking,
  calculateChange2min,
  detectTriggerType,
  checkRetrigger,
  calculateVolumeDelta,
  passesActivityFilter,
  checkRapidHighlight,
  passesPriceFilter,
  isStaleStock,
  isBadTick,
  type PriceHistoryEntry,
  type StockInfo,
} from "./lib/scannerHelpers";

// ============================================
// MAIN MUTATION
// ============================================

export const evaluateStreamingBatch = internalMutation({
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
    const marketMode = getMarketMode();

    // Skip evaluation when market is closed
    if (marketMode === "closed") return;

    const symbols = args.quotes.map((q) => q.symbol);
    const quoteMap = new Map(args.quotes.map((q) => [q.symbol, q]));

    // ========================================
    // PHASE 1: Batch-load reference data
    // ========================================

    // Load stock info for incoming symbols
    const stockInfoMap = new Map<string, StockInfo>();
    for (const symbol of symbols) {
      const stock = await ctx.db
        .query("stocks")
        .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
        .first();
      if (stock) {
        stockInfoMap.set(symbol, {
          name: stock.name,
          floatShares: stock.floatShares ?? undefined,
          avgVolume: stock.avgVolume ?? undefined,
          prevClose: stock.prevClose ?? undefined,
          volumeUpdated: stock.volumeUpdated ?? undefined,
        });
      }
    }

    // Load momentum tracking
    const momTrackingMap = new Map<
      string,
      {
        _id: any;
        firstSeen: number;
        hotPrice: number;
        lastNotifiedAt?: number;
        lastNotifiedGapPercent?: number;
      }
    >();
    for (const symbol of symbols) {
      const track = await ctx.db
        .query("momentumTracking")
        .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
        .first();
      if (track) {
        momTrackingMap.set(symbol, {
          _id: track._id,
          firstSeen: track.firstSeen,
          hotPrice: track.hotPrice,
          lastNotifiedAt: track.lastNotifiedAt ?? undefined,
          lastNotifiedGapPercent: track.lastNotifiedGapPercent ?? undefined,
        });
      }
    }

    // Load rapid tracking
    const rapidTrackingMap = new Map<
      string,
      {
        _id: any;
        lastHotPrice: number;
        lastTriggerTime: number;
        hitCounter: number;
        consolidationLow?: number;
        peakSinceTrigger?: number;
        consolidationLockedAt?: number;
      }
    >();
    for (const symbol of symbols) {
      const track = await ctx.db
        .query("rapidTracking")
        .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
        .first();
      if (track) {
        rapidTrackingMap.set(symbol, {
          _id: track._id,
          lastHotPrice: track.lastHotPrice,
          lastTriggerTime: track.lastTriggerTime,
          hitCounter: track.hitCounter,
          consolidationLow: track.consolidationLow ?? undefined,
          peakSinceTrigger: track.peakSinceTrigger ?? undefined,
          consolidationLockedAt: track.consolidationLockedAt ?? undefined,
        });
      }
    }

    // Load proven movers (only for incoming symbols)
    const provenMoversSet = new Set<string>();
    for (const symbol of symbols) {
      const pm = await ctx.db
        .query("provenMovers")
        .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
        .first();
      if (pm) provenMoversSet.add(symbol);
    }

    // Load news cache status
    const newsStatusMap = new Map<string, boolean>();
    const newsCacheCutoff = now - NEWS_CACHE_TTL_MINUTES * 60 * 1000;
    for (const symbol of symbols) {
      const news = await ctx.db
        .query("newsCache")
        .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
        .first();
      if (news && news.fetchedAt >= newsCacheCutoff) {
        newsStatusMap.set(symbol, news.hasNews);
      }
    }

    // Load scanner settings
    const settings = await ctx.db.query("scannerSettings").first();
    const includePennyStocks = settings?.includePennyStocks ?? false;
    const includeLargeStocks = settings?.includeLargeStocks ?? false;

    // Load price snapshots for both trackers
    const history5min = await loadPriceHistory(ctx, "5min", now, symbols);
    const history2min = await loadPriceHistory(ctx, "2min", now, symbols);

    // ========================================
    // PHASE 2: Momentum evaluation
    // ========================================

    const momSnapshotData: Record<string, { p: number }> = {};

    for (const symbol of symbols) {
      const quote = quoteMap.get(symbol)!;
      const stockInfo = stockInfoMap.get(symbol);
      if (!stockInfo) continue;

      const price = quote.price;
      const volume = quote.volume;
      if (!price || price <= 0) continue;

      // Bad tick filter
      const symbolHistory5min = history5min.get(symbol) ?? [];
      if (isBadTick(price, symbolHistory5min)) continue;

      // Always record for snapshot (even if filtered out by price)
      momSnapshotData[symbol] = { p: price };

      // Price universe filter
      if (!passesPriceFilter(price, includePennyStocks, includeLargeStocks)) continue;

      // Staleness check
      if (isStaleStock(stockInfo.volumeUpdated ?? 0, now)) continue;

      // Gap calculation
      let referencePrice: number;
      if (marketMode === "afterhours") {
        referencePrice = stockInfo.prevClose ?? 0;
      } else {
        referencePrice = stockInfo.prevClose ?? 0;
      }
      if (!referencePrice || referencePrice <= 0) continue;

      const gapPercent = calculateGapPercent(price, referencePrice);
      if (gapPercent < MIN_GAP_PERCENT) continue;

      // Relative volume
      const relativeVolume = calculateRelativeVolume(volume, stockInfo.avgVolume ?? 0);

      // Highlight criteria
      const isProven = provenMoversSet.has(symbol);
      const meetsHighlight = checkHighlightCriteria(
        stockInfo.floatShares,
        relativeVolume,
        price,
        isProven
      );

      // 5-min change (reuse symbolHistory5min from bad-tick check above)
      const change5min = calculateChange5min(price, symbolHistory5min, now);

      // News
      const hasFreshNews = newsStatusMap.get(symbol) ?? false;

      // Momentum tracking
      const existingTrack = momTrackingMap.get(symbol);
      const trackResult = evaluateMomentumTracking(
        price,
        gapPercent,
        existingTrack
          ? {
              firstSeen: existingTrack.firstSeen,
              hotPrice: existingTrack.hotPrice,
              lastNotifiedAt: existingTrack.lastNotifiedAt,
              lastNotifiedGapPercent: existingTrack.lastNotifiedGapPercent,
            }
          : null,
        now
      );

      // Upsert momentum result
      const resultData = {
        name: stockInfo.name,
        price,
        change5min: Math.round(change5min * 100) / 100,
        gapPercent: Math.round(gapPercent * 100) / 100,
        volume,
        relativeVolume: Math.round(relativeVolume * 10) / 10,
        floatShares: stockInfo.floatShares,
        prevClose: referencePrice,
        firstSeen: trackResult.firstSeen,
        hotPrice: Math.round(trackResult.hotPrice * 10000) / 10000,
        isProvenMover: isProven,
        meetsHighlightCriteria: meetsHighlight,
        hasFreshNews,
        scanTimestamp: now,
      };

      const existingResult = await ctx.db
        .query("momentumResults")
        .withIndex("by_symbol", (q) => q.eq("symbol", symbol))
        .first();

      if (existingResult) {
        await ctx.db.patch(existingResult._id, resultData);
      } else {
        await ctx.db.insert("momentumResults", { symbol, ...resultData });
      }

      // Update momentum tracking
      if (existingTrack) {
        await ctx.db.patch(existingTrack._id, {
          firstSeen: trackResult.firstSeen,
          hotPrice: trackResult.hotPrice,
          lastNotifiedAt: trackResult.lastNotifiedAt,
          lastNotifiedGapPercent: trackResult.lastNotifiedGapPercent,
        });
      } else {
        await ctx.db.insert("momentumTracking", {
          symbol,
          firstSeen: trackResult.firstSeen,
          hotPrice: trackResult.hotPrice,
          lastNotifiedAt: trackResult.lastNotifiedAt,
          lastNotifiedGapPercent: trackResult.lastNotifiedGapPercent,
        });
      }

      // Push notifications
      if (trackResult.isNewStock) {
        await ctx.scheduler.runAfter(0, internal.notifications.sendScannerAlert, {
          scanner: "momentum",
          alertType: "new",
          symbol,
          price,
          changePercent: Math.round(gapPercent * 100) / 100,
        });
      }
      if (trackResult.isHotAgain) {
        await ctx.scheduler.runAfter(0, internal.notifications.sendScannerAlert, {
          scanner: "momentum",
          alertType: "hotAgain",
          symbol,
          price,
          changePercent: Math.round(gapPercent * 100) / 100,
        });
      }
    }

    // ========================================
    // PHASE 3: Rapid evaluation
    // ========================================

    const rapidSnapshotData: Record<string, { p: number; v?: number }> = {};
    const rapidTriggeredSet = new Set<string>();

    for (const symbol of symbols) {
      const quote = quoteMap.get(symbol)!;
      const stockInfo = stockInfoMap.get(symbol);

      const price = quote.price;
      const volume = quote.volume;
      if (!price || price <= 0) continue;

      // Bad tick filter
      const symbolHistory2min = history2min.get(symbol) ?? [];
      if (isBadTick(price, symbolHistory2min)) continue;

      // Always record for snapshot
      rapidSnapshotData[symbol] = { p: price, v: volume || undefined };

      if (!stockInfo) continue;

      // Price universe filter
      if (!passesPriceFilter(price, includePennyStocks, includeLargeStocks)) continue;

      // Staleness check
      if (isStaleStock(stockInfo.volumeUpdated ?? 0, now)) continue;
      const changeResult = calculateChange2min(price, symbolHistory2min, now);
      if (!changeResult) continue;

      const { change2min } = changeResult;

      // Detect trigger type (rapid vs stability)
      let triggerType = detectTriggerType(change2min, symbolHistory2min, now);
      if (!triggerType) continue;

      // Re-trigger check
      const tracking = rapidTrackingMap.get(symbol);
      let isHot = false;

      if (tracking) {
        // Dedup: skip if triggered within last 5 seconds
        if (now - tracking.lastTriggerTime < 5000) continue;

        const retriggerType = checkRetrigger(price, {
          lastHotPrice: tracking.lastHotPrice,
          lastTriggerTime: tracking.lastTriggerTime,
          hitCounter: tracking.hitCounter,
          consolidationLow: tracking.consolidationLow,
          peakSinceTrigger: tracking.peakSinceTrigger,
          consolidationLockedAt: tracking.consolidationLockedAt,
        });

        if (retriggerType) {
          isHot = true;
          triggerType = retriggerType;
        } else {
          continue; // Already tracked, not a new move
        }
      }

      // Volume delta check
      const volumeDeltaVal = calculateVolumeDelta(symbolHistory2min, now);
      if (volumeDeltaVal < MIN_VOLUME_DELTA) continue;

      // Activity filter for new symbols only
      if (!isHot && !tracking) {
        if (!passesActivityFilter(price, symbolHistory2min, now)) continue;
      }

      // Highlight criteria
      const meetsHighlight = checkRapidHighlight(stockInfo.floatShares, price);
      const hasFreshNews = newsStatusMap.get(symbol) ?? false;

      const hitCounter = (tracking?.hitCounter ?? 0) + 1;
      const hitId = `${symbol}_${hitCounter}`;

      // Check hitId doesn't already exist (prevents cron/streaming race)
      const existingHit = await ctx.db
        .query("rapidResults")
        .withIndex("by_hitId", (q) => q.eq("hitId", hitId))
        .first();
      if (existingHit) continue;

      // Insert rapid hit
      await ctx.db.insert("rapidResults", {
        hitId,
        symbol,
        name: stockInfo.name,
        price,
        change2min: Math.round(change2min * 100) / 100,
        floatShares: stockInfo.floatShares,
        firstSeen: now,
        hotPrice: Math.round(price * 10000) / 10000,
        volumeDelta: volumeDeltaVal > 0 ? volumeDeltaVal : undefined,
        isHot,
        meetsHighlightCriteria: meetsHighlight,
        hasFreshNews,
        triggerType,
      });

      rapidTriggeredSet.add(symbol);

      // Update rapid tracking
      if (tracking) {
        await ctx.db.patch(tracking._id, {
          lastHotPrice: price,
          lastTriggerTime: now,
          hitCounter,
          consolidationLow: price,
          peakSinceTrigger: price,
          consolidationLockedAt: now,
        });
      } else {
        await ctx.db.insert("rapidTracking", {
          symbol,
          lastHotPrice: price,
          lastTriggerTime: now,
          hitCounter,
          consolidationLow: price,
          peakSinceTrigger: price,
          consolidationLockedAt: now,
        });
      }

      // Push notification
      await ctx.scheduler.runAfter(0, internal.notifications.sendScannerAlert, {
        scanner: "rapid",
        alertType: isHot ? "hotAgain" : "new",
        symbol,
        price,
        changePercent: Math.round(change2min * 100) / 100,
      });
    }

    // Cap rapid results at MAX_RAPID_RESULTS
    const allRapid = await ctx.db
      .query("rapidResults")
      .withIndex("by_firstSeen")
      .order("asc")
      .collect();
    if (allRapid.length > MAX_RAPID_RESULTS) {
      const toRemove = allRapid.slice(0, allRapid.length - MAX_RAPID_RESULTS);
      for (const entry of toRemove) {
        await ctx.db.delete(entry._id);
      }
    }

    // Passive consolidation updates for tracked symbols that didn't re-trigger
    for (const symbol of symbols) {
      if (rapidTriggeredSet.has(symbol)) continue;

      const tracking = rapidTrackingMap.get(symbol);
      if (!tracking) continue;

      const quote = quoteMap.get(symbol)!;
      if (!quote.price || quote.price <= 0) continue;

      const prevLow = tracking.consolidationLow ?? tracking.lastHotPrice;
      const prevPeak = tracking.peakSinceTrigger ?? tracking.lastHotPrice;
      const prevLockedAt = tracking.consolidationLockedAt ?? tracking.lastTriggerTime;

      const newLow = Math.min(prevLow, quote.price);
      const newPeak = Math.max(prevPeak, quote.price);

      if (newLow !== prevLow || newPeak !== prevPeak) {
        await ctx.db.patch(tracking._id, {
          consolidationLow: newLow,
          peakSinceTrigger: newPeak,
          consolidationLockedAt: newLow < prevLow ? now : prevLockedAt,
        });
      }
    }

    // ========================================
    // PHASE 4: Record price snapshots
    // ========================================

    if (Object.keys(momSnapshotData).length > 0) {
      const dataRef = await ctx.db.insert("priceSnapshotData", {
        data: JSON.stringify(momSnapshotData),
      });
      await ctx.db.insert("priceSnapshotMeta", {
        tracker: "5min",
        recordedAt: now,
        dataRef,
      });
    }

    if (Object.keys(rapidSnapshotData).length > 0) {
      const dataRef = await ctx.db.insert("priceSnapshotData", {
        data: JSON.stringify(rapidSnapshotData),
      });
      await ctx.db.insert("priceSnapshotMeta", {
        tracker: "2min",
        recordedAt: now,
        dataRef,
      });
    }
  },
});

// ============================================
// HELPERS
// ============================================

/**
 * Load price history from compact snapshots for given symbols.
 * Same logic as scanningQueries.getPriceSnapshots but inline for mutations.
 */
async function loadPriceHistory(
  ctx: any,
  tracker: "5min" | "2min",
  now: number,
  symbols: string[]
): Promise<Map<string, PriceHistoryEntry[]>> {
  const cutoff = tracker === "5min"
    ? now - 6 * 60 * 1000
    : now - 4 * 60 * 1000;

  const symbolSet = new Set(symbols);
  const result = new Map<string, PriceHistoryEntry[]>();

  // Query lightweight meta table
  const metas = await ctx.db
    .query("priceSnapshotMeta")
    .withIndex("by_tracker_recordedAt", (q: any) =>
      q.eq("tracker", tracker).gte("recordedAt", cutoff)
    )
    .collect();

  // Sample: keep every ~5s (same logic as getPriceSnapshots)
  const SAMPLE_INTERVAL_MS = 5_000;
  let sampled: typeof metas;

  if (metas.length <= 3) {
    sampled = metas;
  } else {
    sampled = [metas[0]];
    let lastKeptTime = metas[0].recordedAt;

    for (let i = 1; i < metas.length - 1; i++) {
      if (metas[i].recordedAt - lastKeptTime >= SAMPLE_INTERVAL_MS) {
        sampled.push(metas[i]);
        lastKeptTime = metas[i].recordedAt;
      }
    }
    sampled.push(metas[metas.length - 1]);
  }

  // Fetch and parse data blobs, extracting only our symbols
  for (const meta of sampled) {
    const dataDoc = await ctx.db.get(meta.dataRef);
    if (!dataDoc) continue;

    const parsed: Record<string, { p: number; v?: number }> = JSON.parse(dataDoc.data);
    for (const [sym, val] of Object.entries(parsed)) {
      if (!symbolSet.has(sym)) continue;

      if (!result.has(sym)) result.set(sym, []);
      result.get(sym)!.push({
        price: val.p,
        volume: val.v,
        recordedAt: meta.recordedAt,
      });
    }
  }

  return result;
}
