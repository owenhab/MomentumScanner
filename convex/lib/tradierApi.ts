/**
 * Tradier API wrapper.
 * Ported from core/tradier.py
 *
 * Includes the critical extended hours price fix:
 * - Premarket: If last != prevclose → trade happened, use last; else use bid
 * - After-hours: If last != close → trade happened, use last; else use bid
 */

import { TRADIER_BASE_URL } from "./config";
import { type MarketMode } from "./market";

// ============================================
// TYPES
// ============================================

export interface ProcessedQuote {
  price: number;
  last: number | null;
  close: number | null;
  prevclose: number | null;
  volume: number;
  changePct: number;
  bid: number | null;
  ask: number | null;
}

export interface HistoricalBar {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

// ============================================
// RAW API REQUEST
// ============================================

async function tradierRequest(
  endpoint: string,
  params: Record<string, string>,
  apiKey: string
): Promise<any> {
  const url = new URL(`${TRADIER_BASE_URL}${endpoint}`);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }

  const response = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
    },
  });

  if (response.status === 200) {
    return response.json();
  } else if (response.status === 401) {
    throw new Error("Invalid Tradier API key");
  } else {
    const text = await response.text();
    throw new Error(`Tradier API error: ${response.status} - ${text}`);
  }
}

// ============================================
// QUOTE FETCHING WITH EXTENDED HOURS FIX
// ============================================

/**
 * Fetch quotes for a batch of symbols (up to 100).
 * Applies the extended hours price fix.
 */
export async function fetchQuotesBatch(
  symbols: string[],
  apiKey: string,
  marketMode: MarketMode
): Promise<Record<string, ProcessedQuote>> {
  if (symbols.length === 0) return {};

  const symbolStr = symbols.join(",");
  const data = await tradierRequest(
    "/markets/quotes",
    { symbols: symbolStr },
    apiKey
  );

  if (!data) return {};

  const quotes: Record<string, ProcessedQuote> = {};
  let quoteData = data?.quotes?.quote ?? [];

  // Handle single quote (comes as dict) vs multiple (comes as list)
  if (!Array.isArray(quoteData)) {
    quoteData = [quoteData];
  }

  const extended =
    marketMode === "premarket" || marketMode === "afterhours";

  for (const quote of quoteData) {
    if (!quote?.symbol) continue;

    const lastPrice: number | null = quote.last ?? null;
    const prevclose: number | null = quote.prevclose ?? null;
    const closePrice: number | null = quote.close ?? null;
    const bid: number | null = quote.bid ?? null;
    const ask: number | null = quote.ask ?? null;

    // Start with last price as default
    let price = lastPrice;

    // EXTENDED HOURS FIX
    if (extended) {
      // Determine reference price based on session
      const reference =
        marketMode === "afterhours" ? closePrice : prevclose;

      // Check if a trade has actually happened during extended hours
      const tradeHappened =
        lastPrice !== null &&
        reference !== null &&
        lastPrice !== reference;

      if (tradeHappened) {
        // Last price has been updated with a real trade - use it
        price = lastPrice;
      } else if (bid !== null && bid > 0) {
        // No trades yet - use bid as estimate
        // Verify bid is reasonable (spread check)
        if (ask !== null && ask > 0) {
          const spreadPct =
            bid > 0 ? (Math.abs(ask - bid) / bid) * 100 : 100;
          if (spreadPct < 20) {
            price = bid;
          } else {
            // Spread too wide — bid is unreliable, but still better than
            // the stale last price which is from the previous session.
            // Zero out so the stock is skipped rather than triggering
            // on a phantom price.
            price = 0;
          }
        } else {
          price = bid;
        }
      } else {
        // No trade happened AND no valid bid — price is stale from
        // the previous session. Zero out to prevent false triggers.
        price = 0;
      }
    } else if (lastPrice === prevclose) {
      // Market hours but last equals prevclose - edge case, use bid
      if (bid !== null && bid > 0) {
        if (ask !== null && ask > 0) {
          const spreadPct =
            bid > 0 ? (Math.abs(ask - bid) / bid) * 100 : 100;
          if (spreadPct < 20) {
            price = bid;
          }
        } else {
          price = bid;
        }
      }
    }

    quotes[quote.symbol] = {
      price: price ?? 0,
      last: lastPrice,
      close: closePrice,
      prevclose: prevclose,
      volume: quote.volume ?? 0,
      changePct: quote.change_percentage ?? 0,
      bid: bid,
      ask: ask,
    };
  }

  return quotes;
}

// ============================================
// HISTORICAL DATA
// ============================================

/**
 * Fetch historical daily data for a symbol.
 */
export async function fetchHistoricalData(
  symbol: string,
  apiKey: string,
  days: number = 30
): Promise<HistoricalBar[]> {
  const endDate = new Date();
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);

  const formatDate = (d: Date) => d.toISOString().split("T")[0];

  const data = await tradierRequest(
    "/markets/history",
    {
      symbol,
      interval: "daily",
      start: formatDate(startDate),
      end: formatDate(endDate),
    },
    apiKey
  );

  if (!data) return [];

  const history = data?.history;
  if (!history) return [];

  let dayData = history?.day ?? [];

  if (!Array.isArray(dayData)) {
    dayData = [dayData];
  }

  return dayData as HistoricalBar[];
}

// ============================================
// BATCH QUOTE FETCHING (for full universe)
// ============================================

/**
 * Fetch quotes for all symbols by splitting into batches of 100.
 * Runs batches in parallel groups of 10 for speed.
 */
export async function fetchAllQuotes(
  symbols: string[],
  apiKey: string,
  marketMode: MarketMode
): Promise<Record<string, ProcessedQuote>> {
  const allQuotes: Record<string, ProcessedQuote> = {};
  const BATCH_SIZE = 100;
  const CONCURRENCY = 40;

  // Split into chunks of 100
  const chunks: string[][] = [];
  for (let i = 0; i < symbols.length; i += BATCH_SIZE) {
    chunks.push(symbols.slice(i, i + BATCH_SIZE));
  }

  // Process in parallel groups of CONCURRENCY
  for (let i = 0; i < chunks.length; i += CONCURRENCY) {
    const group = chunks.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(
      group.map((chunk) => fetchQuotesBatch(chunk, apiKey, marketMode))
    );

    for (const result of results) {
      if (result.status === "fulfilled") {
        Object.assign(allQuotes, result.value);
      } else {
        console.error("Error fetching quote batch:", result.reason);
      }
    }
  }

  return allQuotes;
}
