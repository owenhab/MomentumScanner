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
 * Map SEC EDGAR state-of-incorporation codes to country codes.
 * Foreign private issuers use country codes like "X2" (UK), "V8" (Ireland), etc.
 * US states use two-letter codes like "DE", "CA", "NY".
 */
const EDGAR_STATE_TO_COUNTRY: Record<string, string> = {
  // Foreign country codes used by EDGAR
  A0: "AF", A1: "AL", A2: "DZ", A3: "AS", A4: "AD", A5: "AO", A6: "AI",
  A7: "AQ", A8: "AG", A9: "AR", B0: "AM", B1: "AW", B2: "AU", B3: "AT",
  B4: "AZ", B5: "BS", B6: "BH", B7: "BD", B8: "BB", B9: "BY", C0: "BE",
  C1: "BZ", C2: "BJ", C3: "BM", C4: "BT", C5: "BO", C6: "BA", C7: "BW",
  C8: "BR", C9: "BN", D0: "BG", D1: "BF", D2: "BI", D3: "KH", D4: "CM",
  D5: "CA", D6: "CV", D7: "KY", D8: "CF", D9: "TD", E0: "CL", E1: "CN",
  E2: "CO", E3: "KM", E4: "CG", E5: "CD", E9: "CR", F0: "CI", F1: "HR",
  F2: "CU", F3: "CY", F4: "CZ", F5: "DK", F6: "DJ", F7: "DM", F8: "DO",
  G0: "EC", G1: "EG", G2: "SV", G3: "GQ", G4: "ER", G5: "EE", G6: "ET",
  G7: "FJ", G8: "FI", G9: "FR", H1: "GA", H2: "GM", H3: "GE", H4: "DE",
  H5: "GH", H6: "GR", H7: "GD", H8: "GT", H9: "GN", I0: "GW", I1: "GY",
  I2: "HT", I3: "HN", I4: "HK", I5: "HU", I6: "IS", I7: "IN", I8: "ID",
  I9: "IR", J0: "IQ", J1: "IE", J2: "IL", J3: "IT", J4: "JM", J5: "JP",
  J6: "JO", J7: "KZ", J8: "KE", J9: "KI", K0: "KP", K1: "KR", K2: "KW",
  K3: "KG", K4: "LA", K5: "LV", K6: "LB", K7: "LS", K8: "LR", K9: "LY",
  L0: "LI", L1: "LT", L2: "LU", L3: "MO", L4: "MK", L5: "MG", L6: "MW",
  L7: "MY", L8: "MV", L9: "ML", M0: "MT", M1: "MH", M2: "MR", M3: "MU",
  M4: "MX", M5: "FM", M6: "MD", M7: "MC", M8: "MN", M9: "MA", N0: "MZ",
  N1: "MM", N2: "NA", N3: "NR", N4: "NP", N5: "NL", N6: "NZ", N7: "NI",
  N8: "NE", N9: "NG", O0: "NO", O1: "OM", O2: "PK", O3: "PW", O4: "PA",
  O5: "PG", O6: "PY", O7: "PE", O8: "PH", O9: "PL", P0: "PT", P1: "QA",
  P2: "RO", P3: "RU", P4: "RW", P5: "WS", P6: "SM", P7: "ST", P8: "SA",
  P9: "SN", Q0: "RS", Q1: "SC", Q2: "SL", Q3: "SG", Q4: "SK", Q5: "SI",
  Q6: "SB", Q7: "SO", Q8: "ZA", Q9: "ES", R0: "LK", R1: "SD", R2: "SR",
  R3: "SZ", R4: "SE", R5: "CH", R6: "SY", R7: "TW", R8: "TJ", R9: "TZ",
  S0: "TH", S1: "TG", S2: "TO", S3: "TT", S4: "TN", S5: "TR", S6: "TM",
  S7: "TV", S8: "UG", S9: "UA", T0: "AE", T1: "GB", T6: "UY", T7: "UZ",
  T8: "VU", T9: "VE", U0: "VN", U6: "YE", U7: "ZM", U8: "ZW",
  V8: "IE", // Ireland — common for corporate domicile
  X2: "GB", // United Kingdom alternate code
};

function edgarStateToCountry(stateCode: string): string {
  if (!stateCode) return "";
  // If it's in the foreign map, use it
  if (EDGAR_STATE_TO_COUNTRY[stateCode]) return EDGAR_STATE_TO_COUNTRY[stateCode];
  // If it's a 2-letter US state code, it's a US company
  if (/^[A-Z]{2}$/.test(stateCode)) return "US";
  return "";
}

/**
 * Fetch company profile (sector, industry, country).
 * Non-critical: returns empty strings on failure so the modal still works.
 *
 * Strategy:
 * 1. Yahoo Finance search (sector + industry, no auth needed)
 * 2. SEC EDGAR submissions (country via state-of-incorporation)
 * Both run in parallel — Yahoo for sector/industry, EDGAR for country.
 */
async function fetchCompanyProfile(
  symbol: string
): Promise<{
  sector: string;
  industry: string;
  country: string;
}> {
  const yaHeaders = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
  };
  const edgarHeaders = { "User-Agent": "MomentumScanner contact@example.com" };

  // Run Yahoo search and SEC EDGAR in parallel
  const [yahooResult, edgarCountry] = await Promise.all([
    // ── Yahoo Finance search (sector + industry) ──
    (async (): Promise<{ sector: string; industry: string }> => {
      try {
        const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(symbol)}&quotesCount=5&newsCount=0&enableFuzzyQuery=0`;
        const response = await fetch(url, {
          headers: yaHeaders,
          signal: AbortSignal.timeout(5000),
        });

        if (response.ok) {
          const data = await response.json();
          const quotes = data?.quotes ?? [];
          const match = quotes.find(
            (q: any) => q.symbol === symbol && q.quoteType === "EQUITY"
          ) ?? quotes.find((q: any) => q.symbol === symbol);

          if (match && (match.sector || match.industry)) {
            return { sector: match.sector ?? "", industry: match.industry ?? "" };
          }
        }
      } catch { /* fail silently */ }
      return { sector: "", industry: "" };
    })(),

    // ── SEC EDGAR (country via state of incorporation) ──
    (async (): Promise<string> => {
      try {
        // Step 1: ticker → CIK
        const tickersUrl = "https://www.sec.gov/files/company_tickers.json";
        const tickersResponse = await fetch(tickersUrl, {
          headers: edgarHeaders,
          signal: AbortSignal.timeout(5000),
        });

        if (!tickersResponse.ok) return "";

        const tickers = await tickersResponse.json();
        let cik: string | null = null;
        for (const entry of Object.values(tickers) as any[]) {
          if (entry.ticker === symbol) {
            cik = String(entry.cik_str).padStart(10, "0");
            break;
          }
        }
        if (!cik) return "";

        // Step 2: CIK → submissions (has stateOfIncorporation)
        const subUrl = `https://data.sec.gov/submissions/CIK${cik}.json`;
        const subResponse = await fetch(subUrl, {
          headers: edgarHeaders,
          signal: AbortSignal.timeout(5000),
        });

        if (subResponse.ok) {
          const sub = await subResponse.json();
          const stateCode = sub?.stateOfIncorporation ?? "";
          return edgarStateToCountry(stateCode);
        }
      } catch { /* fail silently */ }
      return "";
    })(),
  ]);

  const result = {
    sector: yahooResult.sector,
    industry: yahooResult.industry,
    country: edgarCountry,
  };

  return result;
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
    // Short-sell data
    easyToBorrow: v.boolean(),
    shortInterest: v.union(v.number(), v.null()),
    shortPercentOfFloat: v.union(v.number(), v.null()),
    shortRatio: v.union(v.number(), v.null()),
    thresholdSecurity: v.boolean(),
  }),
  handler: async (ctx, args): Promise<{
    symbol: string;
    description: string;
    exchange: string;
    type: string;
    sector: string;
    industry: string;
    country: string;
    last: number | null;
    change: number | null;
    changePercent: number | null;
    open: number | null;
    high: number | null;
    low: number | null;
    close: number | null;
    prevClose: number | null;
    volume: number | null;
    avgVolume: number | null;
    week52High: number | null;
    week52Low: number | null;
    bid: number | null;
    ask: number | null;
    bidSize: number | null;
    askSize: number | null;
    easyToBorrow: boolean;
    shortInterest: number | null;
    shortPercentOfFloat: number | null;
    shortRatio: number | null;
    thresholdSecurity: boolean;
  }> => {
    const apiKey = process.env.TRADIER_API_KEY;
    if (!apiKey) {
      throw new Error("TRADIER_API_KEY not configured");
    }

    // Fetch Tradier quote, company profile, cached short data, and float all in parallel
    const tradierUrl = `${TRADIER_BASE_URL}/markets/quotes?symbols=${encodeURIComponent(args.symbol)}`;
    const [tradierResponse, companyProfile, shortCache, floatShares] = await Promise.all([
      fetch(tradierUrl, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
      }),
      fetchCompanyProfile(args.symbol),
      ctx.runQuery(internal.databaseQueries.getShortInterestCache, { symbol: args.symbol }),
      ctx.runQuery(internal.databaseQueries.getStockFloat, { symbol: args.symbol }),
    ]);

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
      easyToBorrow: shortCache?.easyToBorrow ?? false,
      shortInterest: shortCache?.shortInterest ?? null,
      shortPercentOfFloat:
        shortCache?.shortInterest != null && floatShares && floatShares > 0
          ? Math.round((shortCache.shortInterest / floatShares) * 10000) / 100
          : null,
      shortRatio: shortCache?.shortRatio ?? null,
      thresholdSecurity: shortCache?.thresholdSecurity ?? false,
    };
  },
});
