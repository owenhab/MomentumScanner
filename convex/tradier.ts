"use node";

import { action } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { TRADIER_BASE_URL } from "./lib/config";
import { getMarketMode } from "./lib/market";

/**
 * Validate a Tradier API key by attempting a simple quote request.
 */
export const validateKey = action({
  args: { apiKey: v.string() },
  returns: v.object({ valid: v.boolean(), message: v.string() }),
  handler: async (_ctx, args) => {
    try {
      const url = `${TRADIER_BASE_URL}/markets/quotes?symbols=AAPL`;
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${args.apiKey}`,
          Accept: "application/json",
        },
      });

      if (response.status === 200) {
        return { valid: true, message: "Tradier API key is valid" };
      } else if (response.status === 401) {
        return { valid: false, message: "Invalid Tradier API key" };
      } else {
        return {
          valid: false,
          message: `Tradier API error: ${response.status}`,
        };
      }
    } catch (error: any) {
      return { valid: false, message: `Connection error: ${error.message}` };
    }
  },
});

/**
 * Map Finnhub's industry labels to GICS-style sectors.
 * Finnhub profile2 only returns `finnhubIndustry`, not a sector.
 */
const INDUSTRY_TO_SECTOR: Record<string, string> = {
  // Technology
  "Technology": "Technology",
  "Semiconductors": "Technology",
  "Software": "Technology",
  // Healthcare
  "Pharmaceuticals": "Healthcare",
  "Biotechnology": "Healthcare",
  "Medical Devices": "Healthcare",
  "Medical Equipment & Supplies": "Healthcare",
  "Healthcare": "Healthcare",
  "Health Care": "Healthcare",
  // Financials
  "Banking": "Financials",
  "Insurance": "Financials",
  "Financial Services": "Financials",
  "Asset Management": "Financials",
  "Capital Markets": "Financials",
  // Industrials
  "Airlines": "Industrials",
  "Aerospace & Defense": "Industrials",
  "Industrial Conglomerates": "Industrials",
  "Machinery": "Industrials",
  "Construction": "Industrials",
  "Transportation": "Industrials",
  "Trucking": "Industrials",
  "Staffing": "Industrials",
  "Corporate Services": "Industrials",
  "Waste Management": "Industrials",
  // Consumer
  "Automobiles": "Consumer Discretionary",
  "Retail": "Consumer Discretionary",
  "Restaurants": "Consumer Discretionary",
  "Luxury Goods": "Consumer Discretionary",
  "Apparel": "Consumer Discretionary",
  "Media": "Communication Services",
  "Telecom": "Communication Services",
  "Entertainment": "Communication Services",
  // Energy / Materials
  "Oil & Gas": "Energy",
  "Energy": "Energy",
  "Chemicals": "Materials",
  "Metals & Mining": "Materials",
  "Mining": "Materials",
  "Basic Materials": "Materials",
  // Utilities / Real Estate
  "Utilities": "Utilities",
  "REIT": "Real Estate",
  "Real Estate": "Real Estate",
  // Consumer Staples
  "Food & Beverage": "Consumer Staples",
  "Household Products": "Consumer Staples",
  "Tobacco": "Consumer Staples",
};

function sectorFromIndustry(finnhubIndustry: string): string {
  if (!finnhubIndustry) return "";
  // Direct lookup
  if (INDUSTRY_TO_SECTOR[finnhubIndustry]) {
    return INDUSTRY_TO_SECTOR[finnhubIndustry];
  }
  // Fuzzy: check if any key is contained in the industry string
  for (const [key, sector] of Object.entries(INDUSTRY_TO_SECTOR)) {
    if (finnhubIndustry.toLowerCase().includes(key.toLowerCase())) {
      return sector;
    }
  }
  return "";
}

/**
 * Fetch company profile (sector, industry, country).
 * Non-critical: returns empty strings on failure so the modal still works.
 *
 * Strategy (in order):
 * 1. Finnhub profile2 (free, 60 req/min, no symbol restrictions)
 * 2. Tradier beta fundamentals (already have the API key)
 */
async function fetchCompanyProfile(
  symbol: string,
  tradierApiKey: string
): Promise<{
  sector: string;
  industry: string;
  country: string;
}> {
  const empty = { sector: "", industry: "", country: "" };

  // ── Attempt 1: Finnhub profile2 ──
  const finnhubKey = process.env.FINNHUB_API_KEY;
  if (finnhubKey) {
    try {
      const url = `https://finnhub.io/api/v1/stock/profile2?symbol=${encodeURIComponent(symbol)}&token=${finnhubKey}`;
      const response = await fetch(url, {
        signal: AbortSignal.timeout(5000),
      });

      console.log(`[Profile ${symbol}] Finnhub status: ${response.status}`);

      if (response.ok) {
        const data = await response.json();
        const industry = data?.finnhubIndustry ?? "";
        const country = data?.country ?? "";
        const sector = sectorFromIndustry(industry);

        if (industry || country) {
          const result = { sector, industry, country };
          console.log(`[Profile ${symbol}] SUCCESS via Finnhub:`, JSON.stringify(result));
          return result;
        } else {
          console.log(`[Profile ${symbol}] Finnhub ok but empty data`);
        }
      }
    } catch (e: any) {
      console.log(`[Profile ${symbol}] Finnhub failed: ${e.message}`);
    }
  }

  // ── Attempt 2: Tradier beta fundamentals ──
  try {
    const url = `https://api.tradier.com/beta/markets/fundamentals/company?symbols=${encodeURIComponent(symbol)}`;
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${tradierApiKey}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(5000),
    });

    console.log(`[Profile ${symbol}] Tradier beta status: ${response.status}`);

    if (response.status === 200) {
      const data = await response.json();
      const items = Array.isArray(data) ? data : [data];
      for (const item of items) {
        const results = item?.results ?? [item];
        for (const r of (Array.isArray(results) ? results : [results])) {
          const tables = r?.tables ?? r;
          const asset = tables?.asset_classification;
          const profile = tables?.company_profile;
          if (asset && (asset.morningstar_sector_code_name || asset.sector)) {
            const result = {
              sector: asset.morningstar_sector_code_name ?? asset.sector ?? "",
              industry: asset.morningstar_industry_group_code_name ?? asset.nace_name ?? asset.industry ?? "",
              country: profile?.country_id ?? asset.country_id ?? "",
            };
            console.log(`[Profile ${symbol}] SUCCESS via Tradier beta:`, JSON.stringify(result));
            return result;
          }
        }
      }
      console.log(`[Profile ${symbol}] Tradier beta: no valid asset_classification`);
    }
  } catch (e: any) {
    console.log(`[Profile ${symbol}] Tradier beta failed: ${e.message}`);
  }

  console.log(`[Profile ${symbol}] All attempts returned empty`);
  return empty;
}

/**
 * Fetch detailed stock quote info for a single symbol.
 * Combines Tradier quote data with Yahoo Finance company profile.
 * Returns exchange, description, pricing stats, volume, 52-week data,
 * plus sector, industry, and country.
 */
export const getStockDetail = action({
  args: { symbol: v.string() },
  returns: v.object({
    symbol: v.string(),
    description: v.string(),
    exchange: v.string(),
    type: v.string(),
    sector: v.string(),
    industry: v.string(),
    country: v.string(),
    last: v.union(v.number(), v.null()),
    change: v.union(v.number(), v.null()),
    changePercent: v.union(v.number(), v.null()),
    open: v.union(v.number(), v.null()),
    high: v.union(v.number(), v.null()),
    low: v.union(v.number(), v.null()),
    close: v.union(v.number(), v.null()),
    prevClose: v.union(v.number(), v.null()),
    volume: v.union(v.number(), v.null()),
    avgVolume: v.union(v.number(), v.null()),
    week52High: v.union(v.number(), v.null()),
    week52Low: v.union(v.number(), v.null()),
    bid: v.union(v.number(), v.null()),
    ask: v.union(v.number(), v.null()),
    bidSize: v.union(v.number(), v.null()),
    askSize: v.union(v.number(), v.null()),
  }),
  handler: async (ctx, args) => {
    const apiKey = process.env.TRADIER_API_KEY;
    if (!apiKey) {
      throw new Error("TRADIER_API_KEY not configured");
    }

    // Check cache for company profile first
    const cached = await ctx.runQuery(internal.companyProfiles.getCached, {
      symbol: args.symbol,
    });

    // Build the profile promise — use cache or fetch from API
    const profilePromise = cached
      ? Promise.resolve({ sector: cached.sector, industry: cached.industry, country: cached.country })
      : fetchCompanyProfile(args.symbol, apiKey);

    // Fetch Tradier quote and company profile in parallel
    const tradierUrl = `${TRADIER_BASE_URL}/markets/quotes?symbols=${encodeURIComponent(args.symbol)}`;
    const [tradierResponse, companyProfile] = await Promise.all([
      fetch(tradierUrl, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
      }),
      profilePromise,
    ]);

    // Cache the profile if it was freshly fetched and has data
    if (!cached && (companyProfile.sector || companyProfile.industry || companyProfile.country)) {
      await ctx.runMutation(internal.companyProfiles.setCache, {
        symbol: args.symbol,
        sector: companyProfile.sector,
        industry: companyProfile.industry,
        country: companyProfile.country,
      });
    }

    if (!tradierResponse.ok) {
      throw new Error(`Tradier API error: ${tradierResponse.status}`);
    }

    const data = await tradierResponse.json();
    let quote = data?.quotes?.quote;
    if (Array.isArray(quote)) quote = quote[0];
    if (!quote) {
      throw new Error(`No quote data for ${args.symbol}`);
    }

    // Tradier returns 0 for open/high/low when regular session hasn't started
    const numOrNull = (val: any): number | null =>
      val != null && val !== 0 ? val : null;

    // ── Extended hours price fix (same logic as tradierApi.ts) ──
    const marketMode = getMarketMode();
    const extended = marketMode === "premarket" || marketMode === "afterhours";

    const lastPrice: number | null = quote.last ?? null;
    const prevclose: number | null = quote.prevclose ?? null;
    const closePrice: number | null = quote.close ?? null;
    const bid: number | null = quote.bid ?? null;
    const ask: number | null = quote.ask ?? null;

    let effectivePrice = lastPrice;

    if (extended) {
      // Reference price: afterhours = today's close, premarket = prev close
      const refPrice = marketMode === "afterhours" ? closePrice : prevclose;

      // Check if a trade has actually happened during extended hours
      const tradeHappened =
        lastPrice !== null && refPrice !== null && lastPrice !== refPrice;

      if (tradeHappened) {
        effectivePrice = lastPrice;
      } else if (bid !== null && bid > 0) {
        // No trades yet - use bid as estimate (with spread check)
        if (ask !== null && ask > 0) {
          const spreadPct = (Math.abs(ask - bid) / bid) * 100;
          if (spreadPct < 20) {
            effectivePrice = bid;
          }
        } else {
          effectivePrice = bid;
        }
      }
    }

    // Compute change from effective price vs reference
    // During extended hours, Tradier's change/change_percentage are for the
    // regular session (often null/0), so we compute our own.
    const reference = extended
      ? (marketMode === "afterhours" ? closePrice : prevclose)
      : prevclose;

    let change: number | null = quote.change ?? null;
    let changePct: number | null = quote.change_percentage ?? null;

    if ((change === null || change === 0) && effectivePrice !== null && reference !== null && reference !== 0) {
      change = effectivePrice - reference;
      changePct = (change / reference) * 100;
    }

    return {
      symbol: quote.symbol ?? args.symbol,
      description: quote.description ?? "",
      exchange: quote.exch ?? "",
      type: quote.type ?? "",
      sector: companyProfile.sector,
      industry: companyProfile.industry,
      country: companyProfile.country,
      last: effectivePrice ?? lastPrice ?? null,
      change,
      changePercent: changePct,
      open: numOrNull(quote.open),
      high: numOrNull(quote.high),
      low: numOrNull(quote.low),
      close: closePrice,
      prevClose: prevclose,
      volume: quote.volume ?? null,
      avgVolume: quote.average_volume ?? null,
      week52High: quote.week_52_high ?? null,
      week52Low: quote.week_52_low ?? null,
      bid,
      ask,
      bidSize: quote.bidsize ?? null,
      askSize: quote.asksize ?? null,
    };
  },
});
