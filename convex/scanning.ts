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
  // MAX_PRE_SPIKE_RANGE_PCT,    // Commented out — may return
  STABILITY_WINDOW_SECONDS,
  STABILITY_SPIKE_BUFFER_SECONDS,
  RAPID_HOT_FADE_SECONDS,
  MIN_PRICE_RANGE_PCT,
  ACTIVITY_WINDOW_SECONDS,
  PENNY_STOCK_THRESHOLD,
  LARGE_STOCK_THRESHOLD,
  MAX_PREVCLOSE_AGE_MS,
  // MAX_CANDLE_CHANGE_PCT,      // Commented out — may return
  // MAX_CANDLE_OUTLIERS,        // Commented out — may return
  MAX_STABILITY_TICK_VOLUME,
  MIN_FLAT_TICK_RATIO,
  MIN_STABILITY_TICKS,
  MIN_PULLBACK_PCT,
  RETRIGGER_MOVE_PCT,
  MOMENTUM_RENOTIFY_GAP_PERCENT,
  STAGNATION_THRESHOLD_MS,
  STAGNATION_COOLDOWN_MS,
  STAGNATION_VOLATILITY_WINDOW_MS,
  STAGNATION_MIN_VOLUME,
  RAPID_NOTIFY_WINDOW_MS,
  RAPID_NOTIFY_COOLDOWN_MS,
} from "./lib/config";
import { isBadTick } from "./lib/scannerHelpers";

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

      // Fetch quotes: prefer streaming data, fall back to REST
      const STREAMING_FRESHNESS_MS = 10_000;
      const liveQuotesArr = await ctx.runQuery(internal.streaming.getFreshLiveQuotes, {
        freshnessMs: STREAMING_FRESHNESS_MS,
      });
      const streamedSymbols = new Set(liveQuotesArr.map((q: any) => q.symbol));
      const restSymbols = symbols.filter((s) => !streamedSymbols.has(s));

      // REST fetch only for non-streamed symbols
      const restQuotes = restSymbols.length > 0
        ? await fetchAllQuotes(restSymbols, apiKey, marketMode)
        : {};

      // Merge: streaming data → ProcessedQuote format + REST data
      const allQuotes: Record<string, ProcessedQuote> = {};
      for (const lq of liveQuotesArr) {
        allQuotes[lq.symbol] = {
          price: lq.price,
          last: lq.price,
          close: null,
          prevclose: null, // Scanner uses stockInfo.prevClose from DB
          volume: lq.volume,
          changePct: 0,    // Scanner calculates gap% itself
          bid: lq.bid ?? null,
          ask: lq.ask ?? null,
        };
      }
      Object.assign(allQuotes, restQuotes);

      if (streamedSymbols.size > 0) {
        console.log(`[Momentum] ${streamedSymbols.size} streamed, ${restSymbols.length} REST`);
      }

      // Get proven movers (returns array, convert to Set for fast lookups)
      const provenMoversArr = await ctx.runQuery(
        internal.scanningQueries.getProvenMoversSet
      );
      const provenMovers = new Set(provenMoversArr);

      // Get existing momentum tracking (array -> map)
      const trackingArr = await ctx.runQuery(
        internal.scanningQueries.getMomentumTracking
      );
      const existingTracking: Record<string, { firstSeen: number; hotPrice: number; lastNotifiedAt?: number; lastNotifiedGapPercent?: number }> = {};
      for (const t of trackingArr) {
        existingTracking[t.symbol] = { firstSeen: t.firstSeen, hotPrice: t.hotPrice, lastNotifiedAt: t.lastNotifiedAt, lastNotifiedGapPercent: t.lastNotifiedGapPercent };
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
        lastNotifiedAt?: number;
        lastNotifiedGapPercent?: number;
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

        // BAD TICK FILTER — reject prices that jump >50% from the most recent
        // snapshot. Mirrors the streaming bridge's Layer 4 tick-jump check.
        // Must run BEFORE snapshot recording so bad ticks don't pollute history.
        const symbolHistory = priceHistoryMap[symbol] ?? [];
        if (isBadTick(price, symbolHistory)) continue;

        // ALWAYS collect for snapshot AFTER bad-tick filter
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
        let lastNotifiedAt = existingTrack?.lastNotifiedAt;
        let lastNotifiedGapPercent = existingTrack?.lastNotifiedGapPercent;

        if (!existingTrack) {
          // New stock — first time above 20%
          firstSeen = now;
          hotPrice = price;
          isNewStock = true;
          lastNotifiedAt = now;
          lastNotifiedGapPercent = gapPercent;
        } else {
          firstSeen = existingTrack.firstSeen;
          hotPrice = existingTrack.hotPrice;

          // Check for hot reset
          if (hotPrice > 0) {
            const percentGain = ((price - hotPrice) / hotPrice) * 100;
            if (percentGain >= HOT_RESET_PERCENT) {
              firstSeen = now;
              hotPrice = price;

              // Only notify if gap% has increased 10%+ since last notification
              // This prevents spam when a stock rides the 20% threshold
              const gapIncrease = gapPercent - (lastNotifiedGapPercent ?? 0);
              if (gapIncrease >= MOMENTUM_RENOTIFY_GAP_PERCENT) {
                isHotAgain = true;
                lastNotifiedAt = now;
                lastNotifiedGapPercent = gapPercent;
              }
            }
          }
        }

        trackingUpdates.push({ symbol, firstSeen, hotPrice, lastNotifiedAt, lastNotifiedGapPercent });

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

      // Fetch quotes: prefer streaming data, fall back to REST
      const STREAMING_FRESHNESS_MS_RAPID = 10_000;
      const liveQuotesArrRapid = await ctx.runQuery(internal.streaming.getFreshLiveQuotes, {
        freshnessMs: STREAMING_FRESHNESS_MS_RAPID,
      });
      const streamedSymbolsRapid = new Set(liveQuotesArrRapid.map((q: any) => q.symbol));
      const restSymbolsRapid = symbols.filter((s) => !streamedSymbolsRapid.has(s));

      const restQuotesRapid = restSymbolsRapid.length > 0
        ? await fetchAllQuotes(restSymbolsRapid, apiKey, marketMode)
        : {};

      const allQuotes: Record<string, ProcessedQuote> = {};
      for (const lq of liveQuotesArrRapid) {
        allQuotes[lq.symbol] = {
          price: lq.price,
          last: lq.price,
          close: null,
          prevclose: null,
          volume: lq.volume,
          changePct: 0,
          bid: lq.bid ?? null,
          ask: lq.ask ?? null,
        };
      }
      Object.assign(allQuotes, restQuotesRapid);

      if (streamedSymbolsRapid.size > 0) {
        console.log(`[Rapid] ${streamedSymbolsRapid.size} streamed, ${restSymbolsRapid.length} REST`);
      }

      // Get existing tracking (array -> map)
      const rapidTrackingArr = await ctx.runQuery(
        internal.scanningQueries.getRapidTracking
      );
      const rapidTracking: Record<string, { lastHotPrice: number; lastTriggerTime: number; hitCounter: number; consolidationLow?: number; peakSinceTrigger?: number; consolidationLockedAt?: number; lastSeenPrice?: number; stagnantSince?: number; haltCheckTriggeredAt?: number }> = {};
      for (const t of rapidTrackingArr) {
        rapidTracking[t.symbol] = { lastHotPrice: t.lastHotPrice, lastTriggerTime: t.lastTriggerTime, hitCounter: t.hitCounter, consolidationLow: t.consolidationLow ?? undefined, peakSinceTrigger: t.peakSinceTrigger ?? undefined, consolidationLockedAt: t.consolidationLockedAt ?? undefined, lastSeenPrice: t.lastSeenPrice ?? undefined, stagnantSince: t.stagnantSince ?? undefined, haltCheckTriggeredAt: t.haltCheckTriggeredAt ?? undefined };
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
        triggerType: "rapid" | "stability" | "continuation" | "consolidation";
        consolidationLow?: number;
      }> = [];

      const trackingUpdates: Array<{
        symbol: string;
        lastHotPrice: number;
        lastTriggerTime: number;
        hitCounter: number;
        consolidationLow?: number;
        peakSinceTrigger?: number;
        consolidationLockedAt?: number;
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

        // BAD TICK FILTER (same as momentum scanner)
        const symbolHistory = priceHistoryMap[symbol] ?? [];
        if (isBadTick(price, symbolHistory)) continue;

        // Collect for snapshot AFTER bad-tick filter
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
        // Rapid path: 7%+ move (no pre-spike check needed)
        // Stability path: 5-7% move with volume-based flat ticks check
        let triggerType: "rapid" | "stability" | "continuation" | "consolidation" | null = null;

        if (Math.abs(change2min) >= MIN_2MIN_CHANGE) {
          // Rapid path: 7%+ move
          triggerType = "rapid";
        } else if (Math.abs(change2min) >= MIN_STABILITY_CHANGE) {
          // Stability path: 5-7% move — only triggers if stock had minimal trading activity pre-spike
          const stabilityWindowMs = STABILITY_WINDOW_SECONDS * 1000;
          const spikeBufferMs = STABILITY_SPIKE_BUFFER_SECONDS * 1000;
          const stabilityStart = now - stabilityWindowMs - spikeBufferMs;
          const stabilityEnd = now - spikeBufferMs;

          const preSpikeEntries = symbolHistory
            .filter((e) => e.recordedAt >= stabilityStart && e.recordedAt <= stabilityEnd && e.price > 0)
            .sort((a, b) => a.recordedAt - b.recordedAt);

          // CHECK 1 (OLD — commented out, may return):
          // Overall price range in pre-spike window must be <= MAX_PRE_SPIKE_RANGE_PCT (3%)
          // const preSpikePrices = preSpikeEntries.map((e) => e.price);
          // if (preSpikePrices.length >= 3) {
          //   const minP = Math.min(...preSpikePrices);
          //   const maxP = Math.max(...preSpikePrices);
          //   const avgP = preSpikePrices.reduce((a, b) => a + b, 0) / preSpikePrices.length;
          //   if (avgP > 0) {
          //     const rangePct = ((maxP - minP) / avgP) * 100;
          //     if (rangePct > MAX_PRE_SPIKE_RANGE_PCT) continue;
          //   }
          // }

          // CHECK 2 (OLD — commented out, may return):
          // Candle-to-candle flatness
          // let outlierCount = 0;
          // for (let i = 1; i < preSpikePrices.length; i++) {
          //   const prev = preSpikePrices[i - 1];
          //   if (prev > 0) {
          //     const candleChange = Math.abs((preSpikePrices[i] - prev) / prev) * 100;
          //     if (candleChange > MAX_CANDLE_CHANGE_PCT) {
          //       outlierCount++;
          //     }
          //   }
          // }
          // if (outlierCount > MAX_CANDLE_OUTLIERS) continue;

          // CHECK (NEW): Volume-based flat ticks.
          // For each consecutive pair of snapshots, compute volume delta (cumulative vol).
          // If volume deltas are consistently very small, the stock had minimal trading
          // activity — a "flat line" on the chart pre-spike.
          const entriesWithVolume = preSpikeEntries.filter(
            (e) => e.volume !== undefined && e.volume !== null
          );

          if (entriesWithVolume.length >= 2) {
            const volumeDeltas: number[] = [];
            for (let i = 1; i < entriesWithVolume.length; i++) {
              const delta = (entriesWithVolume[i].volume ?? 0) - (entriesWithVolume[i - 1].volume ?? 0);
              // Volume is cumulative, so delta should be >= 0.
              // Clamp negative deltas to 0 (can happen on data gaps).
              volumeDeltas.push(Math.max(0, delta));
            }

            if (volumeDeltas.length >= MIN_STABILITY_TICKS) {
              const flatTicks = volumeDeltas.filter((d) => d <= MAX_STABILITY_TICK_VOLUME).length;
              const flatRatio = flatTicks / volumeDeltas.length;

              if (flatRatio >= MIN_FLAT_TICK_RATIO) {
                triggerType = "stability";
              }
            }
          }
        }

        if (triggerType === null) continue;

        // Re-trigger check — consolidation-anchored two-path system.
        // Path A: Continuation leg — price is 7%+ above lastHotPrice (parabolic moves).
        // Path B: New move from consolidation — stock pulled back ≥3% from peak,
        //         then made a 7%+ move from the consolidation low.
        const tracking = rapidTracking[symbol];
        let isHot = false;
        let resolvedConsolidationLow: number | undefined;

        if (tracking) {
          const lastHotPrice = tracking.lastHotPrice;
          const consolidationLow = tracking.consolidationLow ?? lastHotPrice;
          resolvedConsolidationLow = consolidationLow;
          const peakSinceTrigger = tracking.peakSinceTrigger ?? lastHotPrice;

          // PATH A: Continuation leg — price is 7%+ above last trigger price.
          // Handles parabolic moves that never pull back.
          const continuationLeg = lastHotPrice > 0 &&
            ((price - lastHotPrice) / lastHotPrice) * 100 >= HOT_RESET_PERCENT;

          // PATH B: New move from consolidation (no cooldown).
          // 1. Genuine pullback occurred (peak > consolidationLow by MIN_PULLBACK_PCT)
          // 2. Price is now RETRIGGER_MOVE_PCT above the consolidation low
          const hadPullback = peakSinceTrigger > 0 && consolidationLow > 0 &&
            ((peakSinceTrigger - consolidationLow) / consolidationLow) * 100 >= MIN_PULLBACK_PCT;

          const newMoveFromConsolidation = consolidationLow > 0 &&
            ((price - consolidationLow) / consolidationLow) * 100 >= RETRIGGER_MOVE_PCT;

          const consolidationRetrigger = hadPullback && newMoveFromConsolidation;

          if (continuationLeg || consolidationRetrigger) {
            isHot = true;
            // Override triggerType with re-trigger subtype (continuation takes priority)
            triggerType = continuationLeg ? "continuation" : "consolidation";
          } else {
            continue; // not a new move — already logged or still consolidating
          }
        }

        // Volume delta check — applies to ALL hits (new and re-triggers)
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

        // Additional quality filters for new symbols only (not re-triggers)
        if (!isHot && !tracking) {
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

        // Volume delta for hit record — reuse the value already computed above
        const volumeDelta: number | undefined = volumeDeltaVal > 0 ? volumeDeltaVal : undefined;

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
          consolidationLow: triggerType === "consolidation"
            ? resolvedConsolidationLow
            : undefined,
        });

        // Collect alerts for push notifications — only notify after 2+ hits in 5 min,
        // and respect a 3-min cooldown after the last notification for this symbol.
        const withinNotifyWindow = isHot && tracking &&
          (now - tracking.lastTriggerTime) <= RAPID_NOTIFY_WINDOW_MS;
        const offCooldown = !tracking?.lastNotifiedAt ||
          (now - tracking.lastNotifiedAt) >= RAPID_NOTIFY_COOLDOWN_MS;
        const shouldNotify = withinNotifyWindow && offCooldown;

        if (shouldNotify) {
          rapidAlerts.push({
            symbol,
            price,
            changePercent: Math.round(change2min * 100) / 100,
            alertType: "hotAgain",
          });
        }

        trackingUpdates.push({
          symbol,
          lastHotPrice: price,
          lastTriggerTime: now,
          hitCounter,
          // Reset consolidation state — fresh baseline from trigger price
          consolidationLow: price,
          peakSinceTrigger: price,
          consolidationLockedAt: now,
          lastNotifiedAt: shouldNotify ? now : tracking?.lastNotifiedAt,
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

      // Passive consolidation updates — track consolidationLow, peakSinceTrigger,
      // and stagnation detection for all previously-triggered symbols that did NOT re-trigger.
      const triggeredThisCycle = new Set(trackingUpdates.map((u) => u.symbol));
      const passiveUpdates: Array<{
        symbol: string;
        consolidationLow: number;
        peakSinceTrigger: number;
        consolidationLockedAt: number;
        lastSeenPrice?: number;
        stagnantSince?: number;
        haltCheckTriggeredAt?: number;
      }> = [];
      const stagnationHaltSymbols: string[] = [];

      for (const symbol of Object.keys(rapidTracking)) {
        if (triggeredThisCycle.has(symbol)) continue;

        const quote = allQuotes[symbol];
        if (!quote?.price || quote.price <= 0) continue;

        const track = rapidTracking[symbol];
        const currentPrice = quote.price;
        const prevLow = track.consolidationLow ?? track.lastHotPrice;
        const prevPeak = track.peakSinceTrigger ?? track.lastHotPrice;
        const prevLockedAt = track.consolidationLockedAt ?? track.lastTriggerTime;

        const newLow = Math.min(prevLow, currentPrice);
        const newPeak = Math.max(prevPeak, currentPrice);

        // --- Stagnation detection ---
        const priceUnchanged = track.lastSeenPrice !== undefined && currentPrice === track.lastSeenPrice;
        let stagnantSince = priceUnchanged ? (track.stagnantSince ?? now) : undefined;
        let haltCheckTriggeredAt = track.haltCheckTriggeredAt;

        // Reset halt check flag when price starts moving again
        if (!priceUnchanged) {
          haltCheckTriggeredAt = undefined;
        }

        // Check if stagnation threshold met and we should trigger a halt check
        // Only during market hours — premarket/afterhours use the normal 60s halt cron
        const dailyVolume = quote.volume ?? 0;
        if (
          marketMode === "market" &&
          stagnantSince !== undefined &&
          now - stagnantSince >= STAGNATION_THRESHOLD_MS &&
          dailyVolume >= STAGNATION_MIN_VOLUME &&
          (haltCheckTriggeredAt === undefined || now - haltCheckTriggeredAt >= STAGNATION_COOLDOWN_MS)
        ) {
          // Verify the symbol was actually volatile before going stagnant
          // by checking for price variation in the prior snapshot window
          const history = priceHistoryMap[symbol];
          if (history && history.length >= 2) {
            const volatilityWindowStart = now - STAGNATION_VOLATILITY_WINDOW_MS;
            const recentPrices = history
              .filter((h) => h.recordedAt >= volatilityWindowStart && h.recordedAt < (stagnantSince! - 1000))
              .map((h) => h.price);

            if (recentPrices.length >= 2) {
              const priceMin = Math.min(...recentPrices);
              const priceMax = Math.max(...recentPrices);
              const priceRange = priceMin > 0 ? ((priceMax - priceMin) / priceMin) * 100 : 0;

              // If there was at least 1% price variation before stagnation, this is suspicious
              if (priceRange >= 1.0) {
                const staleDuration = Math.round((now - stagnantSince) / 1000);
                console.log(
                  `[STAGNATION] ${symbol} frozen at $${currentPrice} for ${staleDuration}s ` +
                  `(prior range: ${priceRange.toFixed(1)}%) — triggering early halt check`
                );
                stagnationHaltSymbols.push(symbol);
                haltCheckTriggeredAt = now;
              }
            }
          }
        }

        // Always write if stagnation state changed or consolidation changed
        const stagnationChanged =
          currentPrice !== track.lastSeenPrice ||
          stagnantSince !== track.stagnantSince ||
          haltCheckTriggeredAt !== track.haltCheckTriggeredAt;

        if (newLow !== prevLow || newPeak !== prevPeak || stagnationChanged) {
          passiveUpdates.push({
            symbol,
            consolidationLow: newLow,
            peakSinceTrigger: newPeak,
            consolidationLockedAt: newLow < prevLow ? now : prevLockedAt,
            lastSeenPrice: currentPrice,
            stagnantSince,
            haltCheckTriggeredAt,
          });
        }
      }

      if (passiveUpdates.length > 0) {
        await ctx.runMutation(internal.scanningQueries.updateRapidConsolidationBatch, {
          updates: passiveUpdates,
        });
      }

      // Trigger early halt check if any symbols detected as stagnant
      if (stagnationHaltSymbols.length > 0) {
        await ctx.scheduler.runAfter(0, internal.halts.fetchHaltData, {
          triggeredBy: `stagnation:${stagnationHaltSymbols.join(",")}`,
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
