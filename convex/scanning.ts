"use node";

/**
 * Scanning engine - core logic for both momentum and rapid mover scanners.
 * Ported from backend/main.py
 *
 * Runs on cron intervals, fetches quotes from Tradier, applies criteria,
 * writes results to tables for frontend subscription.
 */

import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { fetchAllQuotes, type ProcessedQuote } from "./lib/tradierApi";
import { getMarketMode, isWithinActiveHours } from "./lib/market";
import {
  MIN_GAP_PERCENT,
  MIN_RELATIVE_VOLUME,
  HIGHLIGHT_MAX_FLOAT,
  HIGHLIGHT_MIN_RVOL,
  HIGHLIGHT_MAX_PRICE,
  HIGHLIGHT_MIN_PRICE,
  PROVEN_MOVER_RVOL_THRESHOLD,
  HOT_RESET_PERCENT,
  PRICE_HISTORY_MINUTES,
  MIN_2MIN_CHANGE,
  MIN_STABILITY_CHANGE,
  MIN_VOLUME_DELTA,
  MAX_PRE_SPIKE_RANGE_PCT,
  STABILITY_WINDOW_SECONDS,
  STABILITY_SPIKE_BUFFER_SECONDS,
  RAPID_HOT_FADE_SECONDS,
  MIN_PRICE_RANGE_PCT,
  ACTIVITY_WINDOW_SECONDS,
  PENNY_STOCK_THRESHOLD,
  LARGE_STOCK_THRESHOLD,
  MAX_PREVCLOSE_AGE_MS,
} from "./lib/config";

// ============================================
// MOMENTUM SCAN ORCHESTRATOR
// ============================================

export const runMomentumScan = internalAction({
  args: {},
  handler: async (ctx) => {
    // Skip scanning outside active hours (6 AM - 4 PM CST)
    if (!isWithinActiveHours()) return;

    const marketMode = getMarketMode();

    // Skip scanning when market is closed
    if (marketMode === "closed") return;

    // Check if a scan is already running
    const activeScan = await ctx.runQuery(internal.scanningQueries.getActiveScan, {
      scanType: "momentum",
    });
    if (activeScan) return;

    const apiKey = process.env.TRADIER_API_KEY;
    if (!apiKey) {
      console.error("TRADIER_API_KEY not set");
      return;
    }

    const now = Date.now();

    // Create scan state
    const scanId = await ctx.runMutation(internal.scanningQueries.createScanState, {
      scanType: "momentum",
      marketMode,
    });

    try {
      // Get stock universe (returned as array to avoid Convex 1024 field limit)
      const universeArray = await ctx.runQuery(internal.databaseQueries.getStockUniverse);

      if (universeArray.length === 0) {
        await ctx.runMutation(internal.scanningQueries.completeScanState, {
          scanId,
          status: "failed",
          error: "No stocks in database",
        });
        return;
      }

      // Build lookup map in action memory (no field limit here)
      const universe: Record<string, { name: string; floatShares?: number; avgVolume?: number; prevClose?: number; volumeUpdated?: number }> = {};
      for (const s of universeArray) {
        universe[s.symbol] = { name: s.name, floatShares: s.floatShares, avgVolume: s.avgVolume, prevClose: s.prevClose, volumeUpdated: s.volumeUpdated };
      }
      const symbols = Object.keys(universe);

      // Fetch all quotes
      const allQuotes = await fetchAllQuotes(symbols, apiKey, marketMode);

      // Get proven movers (returns array, convert to Set for fast lookups)
      const provenMoversArr = await ctx.runQuery(
        internal.scanningQueries.getProvenMoversSet
      );
      const provenMovers = new Set(provenMoversArr);

      // Get existing momentum tracking (array -> map)
      const trackingArr = await ctx.runQuery(
        internal.scanningQueries.getMomentumTracking
      );
      const existingTracking: Record<string, { firstSeen: number; hotPrice: number }> = {};
      for (const t of trackingArr) {
        existingTracking[t.symbol] = { firstSeen: t.firstSeen, hotPrice: t.hotPrice };
      }

      // Get existing price history for 5-min change via compact snapshots
      const snapshots = await ctx.runQuery(
        internal.scanningQueries.getPriceSnapshots,
        { tracker: "5min" }
      );
      const priceHistoryMap: Record<string, Array<{ price: number; volume?: number; recordedAt: number }>> = {};
      for (const snap of snapshots) {
        const parsed: Record<string, { p: number; v?: number }> = JSON.parse(snap.data);
        for (const [sym, val] of Object.entries(parsed)) {
          if (!priceHistoryMap[sym]) priceHistoryMap[sym] = [];
          priceHistoryMap[sym].push({ price: val.p, volume: val.v, recordedAt: snap.recordedAt });
        }
      }

      // Get scanner settings for price universe filtering
      const scannerSettings = await ctx.runQuery(
        internal.scanningQueries.getScannerSettings
      );
      const { includePennyStocks, includeLargeStocks } = scannerSettings;

      // Check news cache for all qualifying symbols (array -> map)
      const newsArr = await ctx.runQuery(internal.scanningQueries.getNewsCacheStatus);
      const newsStatus: Record<string, boolean> = {};
      for (const n of newsArr) {
        newsStatus[n.symbol] = n.hasNews;
      }

      // Process all symbols
      const results: Array<{
        symbol: string;
        name: string;
        price: number;
        change5min: number;
        gapPercent: number;
        volume: number;
        relativeVolume: number;
        floatShares?: number;
        prevClose: number;
        firstSeen: number;
        hotPrice: number;
        isProvenMover: boolean;
        meetsHighlightCriteria: boolean;
        hasFreshNews: boolean;
      }> = [];

      // Build snapshot data for price history
      const snapshotData: Record<string, { p: number }> = {};

      const trackingUpdates: Array<{
        symbol: string;
        firstSeen: number;
        hotPrice: number;
      }> = [];

      const provenMoverUpdates: string[] = [];
      const newStockAlerts: Array<{
        symbol: string;
        price: number;
        gapPercent: number;
      }> = [];
      const hotAgainAlerts: Array<{
        symbol: string;
        price: number;
        gapPercent: number;
      }> = [];

      for (const symbol of symbols) {
        const quote = allQuotes[symbol];
        if (!quote) continue;

        const stockInfo = universe[symbol];
        const price = quote.price;
        const volume = quote.volume;

        if (!price || price <= 0) continue;

        // ALWAYS collect for snapshot BEFORE filtering
        // This ensures we have complete price history for all stocks,
        // even when they cross in/out of price thresholds
        snapshotData[symbol] = { p: price };

        // PRICE UNIVERSE FILTERING
        // Only check live price against penny/large thresholds.
        // A stock that gaps from $0.40 to $0.70 should appear on the default
        // scanner view. Same for a $45 stock that gaps to $55.
        if (!includePennyStocks) {
          if (price < PENNY_STOCK_THRESHOLD) continue;
        }
        if (!includeLargeStocks) {
          if (price > LARGE_STOCK_THRESHOLD) continue;
        }

        // STALENESS CHECK
        // Skip stocks whose prevClose hasn't been refreshed recently.
        // A stale prevClose produces bogus gap% and phantom scanner hits.
        const volumeUpdated = stockInfo.volumeUpdated ?? 0;
        if (now - volumeUpdated > MAX_PREVCLOSE_AGE_MS) continue;

        // GAP CALCULATION
        // Require a valid prevClose from the database — do NOT fall back to
        // the Tradier quote's prevclose field, which can be inconsistent for
        // thinly-traded or recently-listed tickers and causes them to flicker
        // in and out of the scanner.
        let referencePrice: number;

        if (marketMode === "afterhours") {
          referencePrice = quote.close ?? stockInfo.prevClose ?? 0;
        } else {
          referencePrice = stockInfo.prevClose ?? 0;
        }

        if (!referencePrice || referencePrice <= 0) continue;

        const gapPercent =
          ((price - referencePrice) / referencePrice) * 100;

        // Base filter: 20% gap
        if (gapPercent < MIN_GAP_PERCENT) continue;

        // Calculate relative volume
        const avgVol = stockInfo.avgVolume ?? 0;
        const relativeVolume = avgVol > 0 ? volume / avgVol : 0;

        // Highlight criteria
        const floatShares = stockInfo.floatShares;
        const isProven = provenMovers.has(symbol);
        const rvolThreshold = isProven
          ? PROVEN_MOVER_RVOL_THRESHOLD
          : HIGHLIGHT_MIN_RVOL;

        const meetsHighlightCriteria =
          floatShares !== undefined &&
          floatShares > 0 &&
          floatShares <= HIGHLIGHT_MAX_FLOAT &&
          relativeVolume >= rvolThreshold &&
          price >= HIGHLIGHT_MIN_PRICE &&
          price <= HIGHLIGHT_MAX_PRICE;

        // Calculate 5-min change from price history
        const symbolHistory = priceHistoryMap[symbol] ?? [];
        let change5min = 0;
        if (symbolHistory.length > 0) {
          const targetTime = now - PRICE_HISTORY_MINUTES * 60 * 1000;
          // Find the price closest to 5 minutes ago
          let bestPrice: number | null = null;
          let bestTimeDiff = Infinity;

          for (const entry of symbolHistory) {
            const timeDiff = Math.abs(entry.recordedAt - targetTime);
            if (timeDiff < bestTimeDiff) {
              bestTimeDiff = timeDiff;
              bestPrice = entry.price;
            }
          }

          // Only use if within 45 seconds of target
          if (bestPrice && bestTimeDiff < 45000 && bestPrice > 0) {
            change5min = ((price - bestPrice) / bestPrice) * 100;
          }
        }

        // News check
        const hasFreshNews = newsStatus[symbol] ?? false;

        // Momentum tracking (hot price / first seen)
        const existingTrack = existingTracking[symbol];
        let firstSeen: number;
        let hotPrice: number;
        let isNewStock = false;
        let isHotAgain = false;

        if (!existingTrack) {
          // New stock
          firstSeen = now;
          hotPrice = price;
          isNewStock = true;
        } else {
          firstSeen = existingTrack.firstSeen;
          hotPrice = existingTrack.hotPrice;

          // Check for hot reset
          if (hotPrice > 0) {
            const percentGain = ((price - hotPrice) / hotPrice) * 100;
            if (percentGain >= HOT_RESET_PERCENT) {
              firstSeen = now;
              hotPrice = price;
              isHotAgain = true;
            }
          }
        }

        trackingUpdates.push({ symbol, firstSeen, hotPrice });

        // Track as proven mover if meets highlight criteria
        if (meetsHighlightCriteria) {
          provenMoverUpdates.push(symbol);
        }

        // Collect alerts for push notifications
        // Send for ALL qualifying stocks, not just highlighted ones,
        // so push notifications match local notification behavior
        if (isNewStock) {
          newStockAlerts.push({
            symbol,
            price,
            gapPercent: Math.round(gapPercent * 100) / 100,
          });
        }
        if (isHotAgain) {
          hotAgainAlerts.push({
            symbol,
            price,
            gapPercent: Math.round(gapPercent * 100) / 100,
          });
        }

        results.push({
          symbol,
          name: stockInfo.name,
          price,
          change5min: Math.round(change5min * 100) / 100,
          gapPercent: Math.round(gapPercent * 100) / 100,
          volume,
          relativeVolume: Math.round(relativeVolume * 10) / 10,
          floatShares,
          prevClose: referencePrice,
          firstSeen,
          hotPrice: Math.round(hotPrice * 10000) / 10000,
          isProvenMover: isProven,
          meetsHighlightCriteria,
          hasFreshNews,
        });
      }

      // Sort by gap percent descending
      results.sort((a, b) => b.gapPercent - a.gapPercent);

      // Write results atomically
      await ctx.runMutation(internal.scanningQueries.writeMomentumResults, {
        results,
        scanTimestamp: now,
      });

      // Update tracking state
      await ctx.runMutation(internal.scanningQueries.updateMomentumTrackingBatch, {
        updates: trackingUpdates,
        currentSymbols: results.map((r) => r.symbol),
      });

      // Record price snapshot
      const snapshotSymbolCount = Object.keys(snapshotData).length;
      if (snapshotSymbolCount > 0) {
        await ctx.runMutation(internal.scanningQueries.recordPriceSnapshot, {
          tracker: "5min",
          recordedAt: now,
          data: JSON.stringify(snapshotData),
        });
      }

      // Update proven movers
      if (provenMoverUpdates.length > 0) {
        await ctx.runMutation(internal.scanningQueries.updateProvenMoversBatch, {
          symbols: provenMoverUpdates,
        });
      }

      // Send push notifications for new stocks
      for (const alert of newStockAlerts) {
        await ctx.scheduler.runAfter(
          0,
          internal.notifications.sendScannerAlert,
          {
            scanner: "momentum",
            alertType: "new",
            symbol: alert.symbol,
            price: alert.price,
            changePercent: alert.gapPercent,
          }
        );
      }

      // Send push notifications for hot again
      for (const alert of hotAgainAlerts) {
        await ctx.scheduler.runAfter(
          0,
          internal.notifications.sendScannerAlert,
          {
            scanner: "momentum",
            alertType: "hotAgain",
            symbol: alert.symbol,
            price: alert.price,
            changePercent: alert.gapPercent,
          }
        );
      }

      await ctx.runMutation(internal.scanningQueries.completeScanState, {
        scanId,
        status: "completed",
      });
    } catch (error: any) {
      console.error("Momentum scan error:", error);
      await ctx.runMutation(internal.scanningQueries.completeScanState, {
        scanId,
        status: "failed",
        error: error.message,
      });
    }
  },
});

// ============================================
// RAPID MOVER SCAN ORCHESTRATOR
// ============================================

export const runRapidScan = internalAction({
  args: {},
  handler: async (ctx) => {
    // Skip scanning outside active hours (6 AM - 4 PM CST)
    if (!isWithinActiveHours()) return;

    const marketMode = getMarketMode();
    if (marketMode === "closed") return;

    const activeScan = await ctx.runQuery(internal.scanningQueries.getActiveScan, {
      scanType: "rapid",
    });
    if (activeScan) return;

    const apiKey = process.env.TRADIER_API_KEY;
    if (!apiKey) return;

    const now = Date.now();

    const scanId = await ctx.runMutation(internal.scanningQueries.createScanState, {
      scanType: "rapid",
      marketMode,
    });

    try {
      // Get stock universe (returned as array to avoid Convex 1024 field limit)
      const universeArray = await ctx.runQuery(internal.databaseQueries.getStockUniverse);

      if (universeArray.length === 0) {
        await ctx.runMutation(internal.scanningQueries.completeScanState, {
          scanId,
          status: "failed",
          error: "No stocks in database",
        });
        return;
      }

      // Build lookup map in action memory (no field limit here)
      const universe: Record<string, { name: string; floatShares?: number; avgVolume?: number; prevClose?: number; volumeUpdated?: number }> = {};
      for (const s of universeArray) {
        universe[s.symbol] = { name: s.name, floatShares: s.floatShares, avgVolume: s.avgVolume, prevClose: s.prevClose, volumeUpdated: s.volumeUpdated };
      }
      const symbols = Object.keys(universe);

      const allQuotes = await fetchAllQuotes(symbols, apiKey, marketMode);

      // Get existing tracking (array -> map)
      const rapidTrackingArr = await ctx.runQuery(
        internal.scanningQueries.getRapidTracking
      );
      const rapidTracking: Record<string, { lastHotPrice: number; lastTriggerTime: number; hitCounter: number; lastMinPrice?: number }> = {};
      for (const t of rapidTrackingArr) {
        rapidTracking[t.symbol] = { lastHotPrice: t.lastHotPrice, lastTriggerTime: t.lastTriggerTime, hitCounter: t.hitCounter, lastMinPrice: t.lastMinPrice ?? undefined };
      }

      // Get price history for 2-min via compact snapshots
      const snapshots = await ctx.runQuery(
        internal.scanningQueries.getPriceSnapshots,
        { tracker: "2min" }
      );
      const priceHistoryMap: Record<string, Array<{ price: number; volume?: number; recordedAt: number }>> = {};
      for (const snap of snapshots) {
        const parsed: Record<string, { p: number; v?: number }> = JSON.parse(snap.data);
        for (const [sym, val] of Object.entries(parsed)) {
          if (!priceHistoryMap[sym]) priceHistoryMap[sym] = [];
          priceHistoryMap[sym].push({ price: val.p, volume: val.v, recordedAt: snap.recordedAt });
        }
      }
      // Get scanner settings for price universe filtering
      const scannerSettings = await ctx.runQuery(
        internal.scanningQueries.getScannerSettings
      );
      const { includePennyStocks, includeLargeStocks } = scannerSettings;

      // Get news cache status (array -> map)
      const newsArr = await ctx.runQuery(internal.scanningQueries.getNewsCacheStatus);
      const newsStatus: Record<string, boolean> = {};
      for (const n of newsArr) {
        newsStatus[n.symbol] = n.hasNews;
      }

      // Build snapshot data for all quoted symbols
      const snapshotData: Record<string, { p: number; v?: number }> = {};

      const newHits: Array<{
        hitId: string;
        symbol: string;
        name: string;
        price: number;
        change2min: number;
        floatShares?: number;
        firstSeen: number;
        hotPrice: number;
        volumeDelta?: number;
        isHot: boolean;
        meetsHighlightCriteria: boolean;
        hasFreshNews: boolean;
        triggerType: "rapid" | "stability";
      }> = [];

      const trackingUpdates: Array<{
        symbol: string;
        lastHotPrice: number;
        lastTriggerTime: number;
        hitCounter: number;
        lastMinPrice?: number;
      }> = [];

      const rapidAlerts: Array<{
        symbol: string;
        price: number;
        changePercent: number;
        alertType: "new" | "hotAgain";
      }> = [];

      for (const symbol of symbols) {
        const quote = allQuotes[symbol];
        if (!quote) continue;

        const price = quote.price;
        const volume = quote.volume;

        if (!price || price <= 0) continue;

        // Collect for snapshot BEFORE price filtering so we have history
        // when stocks cross price thresholds
        snapshotData[symbol] = { p: price, v: volume || undefined };

        // PRICE UNIVERSE FILTERING (same logic as momentum)
        // Only check live price — a stock gapping above/below threshold should appear.
        const stockInfoCheck = universe[symbol];
        if (!includePennyStocks) {
          if (price < PENNY_STOCK_THRESHOLD) continue;
        }
        if (!includeLargeStocks) {
          if (price > LARGE_STOCK_THRESHOLD) continue;
        }

        // STALENESS CHECK (same logic as momentum)
        const volumeUpdated = stockInfoCheck?.volumeUpdated ?? 0;
        if (now - volumeUpdated > MAX_PREVCLOSE_AGE_MS) continue;

        // Calculate 2-min change from price history
        const symbolHistory = priceHistoryMap[symbol] ?? [];
        const windowStart = now - 120000; // 2 minutes

        const pricesInWindow = symbolHistory
          .filter((e) => e.recordedAt >= windowStart && e.price > 0)
          .map((e) => e.price);

        // Add current price
        pricesInWindow.push(price);

        if (pricesInWindow.length < 2) continue;

        const minPrice = Math.min(...pricesInWindow);
        if (minPrice <= 0) continue;

        const change2min = ((price - minPrice) / minPrice) * 100;

        // Dual-path detection gate
        // NOTE: Stability path disabled — was producing false positives on volatile stocks (e.g. GVH).
        // The stability window needs redesign before re-enabling.
        let triggerType: "rapid" | "stability" | null = null;

        if (Math.abs(change2min) >= MIN_2MIN_CHANGE) {
          // Rapid path: 7%+ move
          triggerType = "rapid";
        }
        // } else if (Math.abs(change2min) >= MIN_STABILITY_CHANGE) {
        //   // Stability path: 5-7% move — only triggers if stock was calm right up to the spike
        //   const stabilityStart = now - 120000; // -2 minutes (same window as change2min)
        //   const stabilityEnd = now - STABILITY_SPIKE_BUFFER_SECONDS * 1000; // -15s (exclude the spike itself)
        //   const preSpikePrices = symbolHistory
        //     .filter((e) => e.recordedAt >= stabilityStart && e.recordedAt <= stabilityEnd && e.price > 0)
        //     .map((e) => e.price);
        //
        //   if (preSpikePrices.length >= 3) {
        //     const minP = Math.min(...preSpikePrices);
        //     const maxP = Math.max(...preSpikePrices);
        //     const avgP = preSpikePrices.reduce((a, b) => a + b, 0) / preSpikePrices.length;
        //     if (avgP > 0) {
        //       const rangePct = ((maxP - minP) / avgP) * 100;
        //       if (rangePct <= MAX_PRE_SPIKE_RANGE_PCT) {
        //         triggerType = "stability";
        //       }
        //     }
        //   }
        // }

        if (triggerType === null) continue;

        // Re-trigger check — based on whether this is a NEW move, not lastHotPrice
        // A "new move" means the 2-min low has changed from what we last triggered on,
        // OR the price has moved 7%+ above lastHotPrice (continuation leg).
        const tracking = rapidTracking[symbol];
        let isHot = false;

        if (tracking) {
          const lastMinPriceTracked = tracking.lastMinPrice ?? 0;
          const lastHotPrice = tracking.lastHotPrice;

          // Check if this is a new move (different 2-min low base)
          const minPriceChanged = lastMinPriceTracked > 0 &&
            Math.abs(minPrice - lastMinPriceTracked) / lastMinPriceTracked > 0.02; // 2% tolerance

          // Check if price made a 7%+ continuation above lastHotPrice
          const continuationLeg = lastHotPrice > 0 &&
            ((price - lastHotPrice) / lastHotPrice) * 100 >= HOT_RESET_PERCENT;

          if (minPriceChanged || continuationLeg) {
            isHot = true;
          } else {
            continue; // same move, same base — already logged
          }
        }

        // Quality filters for new symbols (not re-triggers)
        if (!isHot && !tracking) {
          // Volume delta
          const volumeHistory = symbolHistory
            .filter((e) => e.volume !== undefined)
            .sort((a, b) => a.recordedAt - b.recordedAt);

          let volumeDeltaVal = 0;
          if (volumeHistory.length >= 2) {
            const currentVol =
              volumeHistory[volumeHistory.length - 1].volume ?? 0;
            const targetTime = now - 120000;
            let oldVol = 0;
            let bestDiff = Infinity;

            for (const entry of volumeHistory) {
              const diff = Math.abs(entry.recordedAt - targetTime);
              if (diff < bestDiff) {
                bestDiff = diff;
                oldVol = entry.volume ?? 0;
              }
            }

            if (bestDiff < 45000) {
              volumeDeltaVal = currentVol - oldVol;
            }
          }

          if (volumeDeltaVal < MIN_VOLUME_DELTA) continue;

          // Pre-spike stability check — DISABLED
          // Was filtering out volatile gappers like MLEC (+31% pre-market)
          // that had too much price range in the -3min to -2min window.

          // Activity filter
          const activityStart = now - ACTIVITY_WINDOW_SECONDS * 1000;
          const recentPrices = symbolHistory
            .filter((e) => e.recordedAt >= activityStart && e.price > 0)
            .map((e) => e.price);
          recentPrices.push(price); // Include current live quote (same pattern as 2-min change calc)

          if (recentPrices.length >= 2) {
            const actMin = Math.min(...recentPrices);
            const actMax = Math.max(...recentPrices);
            if (actMin > 0) {
              const actRange = ((actMax - actMin) / actMin) * 100;
              if (actRange < MIN_PRICE_RANGE_PCT) continue;
            }
          } else {
            continue; // Not enough data
          }
        }

        // Highlight criteria
        const stockInfo = universe[symbol];
        const floatShares = stockInfo?.floatShares;
        const meetsHighlight =
          floatShares !== undefined &&
          floatShares > 0 &&
          floatShares <= HIGHLIGHT_MAX_FLOAT &&
          price >= HIGHLIGHT_MIN_PRICE &&
          price <= HIGHLIGHT_MAX_PRICE;

        const hasFreshNews = newsStatus[symbol] ?? false;

        // Calculate volume delta for hit record
        const volumeHistoryFull = symbolHistory
          .filter((e) => e.volume !== undefined)
          .sort((a, b) => a.recordedAt - b.recordedAt);
        let volumeDelta: number | undefined;
        if (volumeHistoryFull.length >= 2) {
          const currentVol =
            volumeHistoryFull[volumeHistoryFull.length - 1].volume ?? 0;
          const targetTime = now - 120000;
          let oldVol = 0;
          let bestDiff = Infinity;
          for (const entry of volumeHistoryFull) {
            const diff = Math.abs(entry.recordedAt - targetTime);
            if (diff < bestDiff) {
              bestDiff = diff;
              oldVol = entry.volume ?? 0;
            }
          }
          if (bestDiff < 45000) {
            volumeDelta = currentVol - oldVol;
          }
        }

        const hitCounter = (tracking?.hitCounter ?? 0) + 1;
        const hitId = `${symbol}_${hitCounter}`;

        newHits.push({
          hitId,
          symbol,
          name: stockInfo?.name ?? symbol,
          price,
          change2min: Math.round(change2min * 100) / 100,
          floatShares,
          firstSeen: now,
          hotPrice: Math.round(price * 10000) / 10000,
          volumeDelta,
          isHot,
          meetsHighlightCriteria: meetsHighlight,
          hasFreshNews,
          triggerType,
        });

        trackingUpdates.push({
          symbol,
          lastHotPrice: price,
          lastTriggerTime: now,
          hitCounter,
          lastMinPrice: minPrice,
        });

        // Collect alerts for push notifications
        // Send for ALL qualifying stocks, not just highlighted ones,
        // so push notifications match local notification behavior
        rapidAlerts.push({
          symbol,
          price,
          changePercent: Math.round(change2min * 100) / 100,
          alertType: isHot ? "hotAgain" : "new",
        });
      }

      // Write new hits
      if (newHits.length > 0) {
        await ctx.runMutation(internal.scanningQueries.writeRapidHits, {
          hits: newHits,
        });
      }

      // Update rapid tracking
      if (trackingUpdates.length > 0) {
        await ctx.runMutation(internal.scanningQueries.updateRapidTrackingBatch, {
          updates: trackingUpdates,
        });
      }

      // Record price snapshot (single row instead of 6K+ individual inserts)
      const snapshotSymbolCount = Object.keys(snapshotData).length;
      if (snapshotSymbolCount > 0) {
        await ctx.runMutation(internal.scanningQueries.recordPriceSnapshot, {
          tracker: "2min",
          recordedAt: now,
          data: JSON.stringify(snapshotData),
        });
      }
      // Send push notifications
      for (const alert of rapidAlerts) {
        await ctx.scheduler.runAfter(
          0,
          internal.notifications.sendScannerAlert,
          {
            scanner: "rapid",
            alertType: alert.alertType,
            symbol: alert.symbol,
            price: alert.price,
            changePercent: alert.changePercent,
          }
        );
      }

      await ctx.runMutation(internal.scanningQueries.completeScanState, {
        scanId,
        status: "completed",
      });
    } catch (error: any) {
      console.error("Rapid scan error:", error);
      await ctx.runMutation(internal.scanningQueries.completeScanState, {
        scanId,
        status: "failed",
        error: error.message,
      });
    }
  },
});

// All queries and mutations moved to scanningQueries.ts (V8 runtime)
