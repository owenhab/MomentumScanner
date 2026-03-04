"use node";

/**
 * Database build and refresh jobs.
 * Replaces build_float_database.py
 *
 * Uses scheduler chaining to process 10K+ symbols within Convex action limits.
 */

import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { fetchHistoricalData } from "./lib/tradierApi";

// Maximum age (in calendar days) for a history bar to be considered valid.
// Bars older than this are likely from thinly-traded ADRs or stocks with
// sparse Tradier data and would produce bogus prevClose values.
const MAX_BAR_AGE_DAYS = 5;

/** Returns true if the bar date is within MAX_BAR_AGE_DAYS of today. */
function isBarDateFresh(barDate: string): boolean {
  const bar = new Date(barDate + "T00:00:00Z");
  const now = new Date();
  const diffMs = now.getTime() - bar.getTime();
  const diffDays = diffMs / (24 * 60 * 60 * 1000);
  return diffDays <= MAX_BAR_AGE_DAYS;
}

// ============================================
// SYMBOL FETCHING FROM NASDAQ SCREENER
// ============================================

async function getAllTradableSymbols(): Promise<string[]> {
  const symbols = new Set<string>();

  const exchanges = [
    {
      name: "NASDAQ",
      url: "https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=10000&exchange=NASDAQ",
    },
    {
      name: "NYSE",
      url: "https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=10000&exchange=NYSE",
    },
    {
      name: "AMEX",
      url: "https://api.nasdaq.com/api/screener/stocks?tableonly=true&limit=10000&exchange=AMEX",
    },
  ];

  for (const exchange of exchanges) {
    try {
      const response = await fetch(exchange.url, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
      });

      if (response.status === 200) {
        const data = await response.json();
        const rows = data?.data?.table?.rows ?? [];
        for (const row of rows) {
          const symbol = row.symbol ?? "";
          if (
            symbol &&
            !symbol.includes("/") &&
            !symbol.includes(".") &&
            !symbol.includes("^")
          ) {
            symbols.add(symbol);
          }
        }
        console.log(
          `Got ${rows.length} symbols from ${exchange.name}, ${symbols.size} total unique`
        );
      }
    } catch (error) {
      console.error(`Could not fetch ${exchange.name} symbols:`, error);
    }
    // Small delay between exchanges
    await new Promise((r) => setTimeout(r, 1000));
  }

  console.log(`Total unique symbols: ${symbols.size}`);
  return Array.from(symbols);
}

// ============================================
// YAHOO FINANCE FLOAT DATA
// ============================================

interface FloatData {
  symbol: string;
  name: string;
  floatShares: number | null;
  sharesOutstanding: number | null;
  marketCap: number | null;
}

async function getFloatData(symbol: string): Promise<FloatData | null> {
  try {
    // Use Yahoo Finance v8 API
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${symbol}?modules=defaultKeyStatistics,summaryDetail,price`;
    const response = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      },
    });

    if (response.status !== 200) return null;

    const data = await response.json();
    const meta = data?.chart?.result?.[0]?.meta;

    if (!meta) return null;

    // Try to get float from the quoteSummary endpoint as a fallback
    let floatShares: number | null = null;
    let sharesOutstanding: number | null = null;
    let marketCap: number | null = null;
    const name = meta.shortName || meta.longName || symbol;

    try {
      const summaryUrl = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${symbol}?modules=defaultKeyStatistics,price`;
      const summaryResponse = await fetch(summaryUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        },
      });

      if (summaryResponse.status === 200) {
        const summaryData = await summaryResponse.json();
        const stats =
          summaryData?.quoteSummary?.result?.[0]?.defaultKeyStatistics;
        const price = summaryData?.quoteSummary?.result?.[0]?.price;

        floatShares = stats?.floatShares?.raw ?? null;
        sharesOutstanding = stats?.sharesOutstanding?.raw ?? null;
        marketCap = price?.marketCap?.raw ?? null;
      }
    } catch {
      // Fallback - continue without detailed stats
    }

    return {
      symbol,
      name,
      floatShares,
      sharesOutstanding,
      marketCap,
    };
  } catch {
    return null;
  }
}

// Mutations (saveStocksBatch, updateStockPrices) moved to databaseQueries.ts (V8 runtime)

// ============================================
// BUILD UNIVERSE (scheduler-chained)
// ============================================

/**
 * Step 1: Fetch all tradable symbols, then chain to float batch processing.
 */
export const buildUniverse = internalAction({
  args: {},
  handler: async (ctx) => {
    console.log("=== BUILDING STOCK UNIVERSE ===");

    // Step 1: Get all tradable symbols
    const symbols = await getAllTradableSymbols();

    if (symbols.length === 0) {
      console.error("No symbols retrieved. Check internet connection.");
      return;
    }

    console.log(`Got ${symbols.length} symbols. Starting float data fetch...`);

    // Step 2: Chain to float batch processing
    await ctx.scheduler.runAfter(0, internal.database.fetchFloatBatch, {
      symbols,
      offset: 0,
      batchSize: 50,
    });
  },
});

/**
 * Step 2: Fetch Yahoo Finance float data for a batch, then chain to next.
 */
export const fetchFloatBatch = internalAction({
  args: {
    symbols: v.array(v.string()),
    offset: v.number(),
    batchSize: v.number(),
  },
  handler: async (ctx, args) => {
    const { symbols, offset, batchSize } = args;
    const batch = symbols.slice(offset, offset + batchSize);

    if (batch.length === 0) {
      // Done with float data. Chain to volume batch processing.
      console.log(
        `Float data complete. Starting volume/price refresh...`
      );
      await ctx.scheduler.runAfter(0, internal.database.fetchVolumeBatch, {
        offset: 0,
        batchSize: 10,
      });
      return;
    }

    console.log(
      `Float batch: ${offset + 1}-${offset + batch.length} of ${symbols.length}`
    );

    const stocksToSave: Array<{
      symbol: string;
      name: string;
      floatShares?: number;
      sharesOutstanding?: number;
      marketCap?: number;
    }> = [];

    for (const symbol of batch) {
      const data = await getFloatData(symbol);
      if (data && data.name) {
        stocksToSave.push({
          symbol: data.symbol,
          name: data.name,
          floatShares: data.floatShares ?? undefined,
          sharesOutstanding: data.sharesOutstanding ?? undefined,
          marketCap: data.marketCap ?? undefined,
        });
      }
      // Rate limit Yahoo Finance
      await new Promise((r) => setTimeout(r, 200));
    }

    // Save batch
    if (stocksToSave.length > 0) {
      await ctx.runMutation(internal.databaseQueries.saveStocksBatch, {
        stocks: stocksToSave,
      });
    }

    // Chain to next batch
    await ctx.scheduler.runAfter(0, internal.database.fetchFloatBatch, {
      symbols,
      offset: offset + batchSize,
      batchSize,
    });
  },
});

/**
 * Step 3: Fetch Tradier historical data for volume/prevClose, then chain.
 */
export const fetchVolumeBatch = internalAction({
  args: {
    offset: v.number(),
    batchSize: v.number(),
  },
  handler: async (ctx, args) => {
    const { offset, batchSize } = args;
    const apiKey = process.env.TRADIER_API_KEY;

    if (!apiKey) {
      console.error("TRADIER_API_KEY not set. Skipping volume data.");
      return;
    }

    // Get all symbols from database
    const allStocks = await ctx.runQuery(internal.databaseQueries.getAllSymbols);
    const symbols = allStocks.slice(offset, offset + batchSize);

    if (symbols.length === 0) {
      console.log("=== VOLUME/PRICE REFRESH COMPLETE ===");
      return;
    }

    console.log(
      `Volume batch: ${offset + 1}-${offset + symbols.length} of ${allStocks.length}`
    );

    const updates: Array<{
      symbol: string;
      prevClose: number;
      avgVolume?: number;
    }> = [];

    for (const symbol of symbols) {
      try {
        const history = await fetchHistoricalData(symbol, apiKey, 90);

        if (history.length >= 10) {
          const lastBarDate = history[history.length - 1]?.date ?? "";

          // Skip if the last bar is too old (thinly-traded stocks / sparse Tradier data)
          if (!lastBarDate || !isBarDateFresh(lastBarDate)) continue;

          // Calculate 60-day average volume (exclude last day)
          const volumes = history
            .slice(0, -1)
            .slice(-60)
            .map((d) => d.volume ?? 0);
          const prevClose = history[history.length - 1]?.close ?? 0;

          if (volumes.length > 0 && prevClose > 0) {
            const avgVolume =
              volumes.reduce((a, b) => a + b, 0) / volumes.length;
            updates.push({ symbol, prevClose, avgVolume });
          }
        }
      } catch (error) {
        console.error(`Error fetching history for ${symbol}:`, error);
      }

      // Rate limit Tradier
      await new Promise((r) => setTimeout(r, 600));
    }

    // Save batch
    if (updates.length > 0) {
      await ctx.runMutation(internal.databaseQueries.updateStockPrices, { updates });
    }

    // Chain to next batch
    await ctx.scheduler.runAfter(0, internal.database.fetchVolumeBatch, {
      offset: offset + batchSize,
      batchSize,
    });
  },
});

// ============================================
// DAILY PRICE REFRESH
// ============================================

/**
 * Daily refresh: update prevClose from Tradier historical data.
 * Replaces `build_float_database.py refresh`
 */
export const refreshPrices = internalAction({
  args: {},
  handler: async (ctx) => {
    console.log("=== DAILY PRICE REFRESH ===");
    await ctx.scheduler.runAfter(0, internal.database.refreshPricesBatch, {
      offset: 0,
      batchSize: 20,
    });
  },
});

export const refreshPricesBatch = internalAction({
  args: {
    offset: v.number(),
    batchSize: v.number(),
  },
  handler: async (ctx, args) => {
    const { offset, batchSize } = args;
    const apiKey = process.env.TRADIER_API_KEY;

    if (!apiKey) {
      console.error("TRADIER_API_KEY not set.");
      return;
    }

    const allSymbols = await ctx.runQuery(internal.databaseQueries.getAllSymbols);
    const symbols = allSymbols.slice(offset, offset + batchSize);

    if (symbols.length === 0) {
      console.log("=== DAILY PRICE REFRESH COMPLETE ===");
      return;
    }

    console.log(
      `Price refresh: ${offset + 1}-${offset + symbols.length} of ${allSymbols.length}`
    );

    const today = new Date().toISOString().split("T")[0];
    const updates: Array<{ symbol: string; prevClose: number }> = [];

    for (const symbol of symbols) {
      try {
        const history = await fetchHistoricalData(symbol, apiKey, 5);

        if (history.length >= 1) {
          const lastBarDate = history[history.length - 1]?.date ?? "";
          let prevClose: number;
          let prevCloseDate: string;

          // If today's bar exists, use the bar before it
          if (lastBarDate === today && history.length >= 2) {
            prevClose = history[history.length - 2]?.close ?? 0;
            prevCloseDate = history[history.length - 2]?.date ?? "";
          } else {
            prevClose = history[history.length - 1]?.close ?? 0;
            prevCloseDate = lastBarDate;
          }

          // Skip if the bar is too old (thinly-traded stocks / sparse Tradier data)
          if (prevClose > 0 && prevCloseDate && isBarDateFresh(prevCloseDate)) {
            updates.push({ symbol, prevClose });
          }
        }
      } catch (error) {
        console.error(`Error refreshing ${symbol}:`, error);
      }

      // Rate limit
      await new Promise((r) => setTimeout(r, 500));
    }

    if (updates.length > 0) {
      await ctx.runMutation(internal.databaseQueries.updateStockPrices, { updates });
    }

    // Chain to next batch
    await ctx.scheduler.runAfter(0, internal.database.refreshPricesBatch, {
      offset: offset + batchSize,
      batchSize,
    });
  },
});

// ============================================
// WEEKLY FLOAT + VOLUME REFRESH
// ============================================

/**
 * Weekly job: refreshes float values and volume averages for existing stocks.
 * Lighter than full buildUniverse - only updates existing stocks.
 */
export const weeklyRefresh = internalAction({
  args: {},
  handler: async (ctx) => {
    console.log("=== WEEKLY FLOAT + VOLUME REFRESH ===");
    // Start with volume refresh (also updates prevClose)
    await ctx.scheduler.runAfter(0, internal.database.fetchVolumeBatch, {
      offset: 0,
      batchSize: 10,
    });
  },
});

// ============================================
// DAILY NEW LISTINGS CHECK
// ============================================

/**
 * Daily job: detect new symbols on NASDAQ/NYSE/AMEX that aren't in our DB yet.
 * Catches new IPOs/listings within 24 hours. Chains to float + volume fetch
 * for only the new symbols.
 */
export const checkNewListings = internalAction({
  args: {},
  handler: async (ctx) => {
    console.log("=== DAILY NEW LISTINGS CHECK ===");

    // Step 1: Fetch all tradable symbols from NASDAQ screener
    const allScreenerSymbols = await getAllTradableSymbols();

    if (allScreenerSymbols.length === 0) {
      console.error("No symbols retrieved from NASDAQ screener. Aborting.");
      return;
    }

    // Step 2: Get existing symbols from DB
    const existingSymbols = await ctx.runQuery(
      internal.databaseQueries.getAllSymbols
    );
    const existingSet = new Set(existingSymbols);

    // Step 3: Find new symbols not in our DB
    const newSymbols = allScreenerSymbols.filter((s) => !existingSet.has(s));

    console.log(
      `Screener: ${allScreenerSymbols.length} total | DB: ${existingSymbols.length} existing | New: ${newSymbols.length}`
    );

    if (newSymbols.length === 0) {
      console.log("No new symbols found. Nothing to do.");
      return;
    }

    console.log(`New symbols: ${newSymbols.slice(0, 50).join(", ")}${newSymbols.length > 50 ? "..." : ""}`);

    // Step 4: Chain to float data fetch for new symbols only
    await ctx.scheduler.runAfter(0, internal.database.fetchNewListingsBatch, {
      symbols: newSymbols,
      offset: 0,
      batchSize: 50,
    });
  },
});

/**
 * Fetch Yahoo Finance float data for new listings, then chain to volume fetch.
 * Similar to fetchFloatBatch but chains to a targeted volume fetch instead of
 * the full-universe fetchVolumeBatch.
 */
export const fetchNewListingsBatch = internalAction({
  args: {
    symbols: v.array(v.string()),
    offset: v.number(),
    batchSize: v.number(),
  },
  handler: async (ctx, args) => {
    const { symbols, offset, batchSize } = args;
    const batch = symbols.slice(offset, offset + batchSize);

    if (batch.length === 0) {
      // Done with float data. Chain to volume fetch for just these new symbols.
      console.log(
        `New listings float data complete (${symbols.length} symbols). Starting volume/price fetch...`
      );
      await ctx.scheduler.runAfter(
        0,
        internal.database.fetchNewListingsVolumeBatch,
        {
          symbols,
          offset: 0,
          batchSize: 10,
        }
      );
      return;
    }

    console.log(
      `New listings float batch: ${offset + 1}-${offset + batch.length} of ${symbols.length}`
    );

    const stocksToSave: Array<{
      symbol: string;
      name: string;
      floatShares?: number;
      sharesOutstanding?: number;
      marketCap?: number;
    }> = [];

    for (const symbol of batch) {
      const data = await getFloatData(symbol);
      if (data && data.name) {
        stocksToSave.push({
          symbol: data.symbol,
          name: data.name,
          floatShares: data.floatShares ?? undefined,
          sharesOutstanding: data.sharesOutstanding ?? undefined,
          marketCap: data.marketCap ?? undefined,
        });
      }
      // Rate limit Yahoo Finance
      await new Promise((r) => setTimeout(r, 200));
    }

    if (stocksToSave.length > 0) {
      await ctx.runMutation(internal.databaseQueries.saveStocksBatch, {
        stocks: stocksToSave,
      });
      console.log(`Saved ${stocksToSave.length} new stocks from this batch.`);
    }

    // Chain to next batch
    await ctx.scheduler.runAfter(0, internal.database.fetchNewListingsBatch, {
      symbols,
      offset: offset + batchSize,
      batchSize,
    });
  },
});

/**
 * Fetch Tradier historical data for new listings only.
 * More lenient than fetchVolumeBatch: accepts IPOs with as little as 1 day
 * of history (fetchVolumeBatch requires 10+ days).
 */
export const fetchNewListingsVolumeBatch = internalAction({
  args: {
    symbols: v.array(v.string()),
    offset: v.number(),
    batchSize: v.number(),
  },
  handler: async (ctx, args) => {
    const { symbols, offset, batchSize } = args;
    const apiKey = process.env.TRADIER_API_KEY;

    if (!apiKey) {
      console.error("TRADIER_API_KEY not set. Skipping volume data for new listings.");
      return;
    }

    const batch = symbols.slice(offset, offset + batchSize);

    if (batch.length === 0) {
      console.log(
        `=== NEW LISTINGS CHECK COMPLETE: ${symbols.length} new symbols processed ===`
      );
      return;
    }

    console.log(
      `New listings volume batch: ${offset + 1}-${offset + batch.length} of ${symbols.length}`
    );

    const updates: Array<{
      symbol: string;
      prevClose: number;
      avgVolume?: number;
    }> = [];

    for (const symbol of batch) {
      try {
        const history = await fetchHistoricalData(symbol, apiKey, 90);

        if (history.length >= 1) {
          const lastBarDate = history[history.length - 1]?.date ?? "";

          // Skip if the last bar is too old (thinly-traded stocks / sparse Tradier data)
          if (!lastBarDate || !isBarDateFresh(lastBarDate)) continue;

          const prevClose = history[history.length - 1]?.close ?? 0;

          if (prevClose > 0) {
            // Calculate avgVolume from whatever history is available
            const volumes = history
              .slice(0, -1)
              .map((d) => d.volume ?? 0)
              .filter((v) => v > 0);

            const avgVolume =
              volumes.length > 0
                ? volumes.reduce((a, b) => a + b, 0) / volumes.length
                : undefined;

            updates.push({ symbol, prevClose, avgVolume });
          }
        }
      } catch (error) {
        console.error(`Error fetching history for new listing ${symbol}:`, error);
      }

      // Rate limit Tradier
      await new Promise((r) => setTimeout(r, 600));
    }

    if (updates.length > 0) {
      await ctx.runMutation(internal.databaseQueries.updateStockPrices, {
        updates,
      });
      console.log(
        `Updated prevClose/avgVolume for ${updates.length} new listings.`
      );
    }

    // Chain to next batch
    await ctx.scheduler.runAfter(
      0,
      internal.database.fetchNewListingsVolumeBatch,
      {
        symbols,
        offset: offset + batchSize,
        batchSize,
      }
    );
  },
});

// Query helpers are in databaseQueries.ts (non-Node.js runtime)
