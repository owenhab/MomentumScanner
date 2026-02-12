"use node";

import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { TRADIER_BASE_URL } from "./lib/config";

/**
 * Get a FINRA API access token via OAuth 2.0 client credentials flow.
 */
async function getFinraToken(): Promise<string | null> {
  const clientId = process.env.FINRA_CLIENT_ID;
  const clientSecret = process.env.FINRA_CLIENT_SECRET;
  if (!clientId || !clientSecret) return null;

  try {
    const credentials = btoa(`${clientId}:${clientSecret}`);
    const response = await fetch(
      "https://ews.fip.finra.org/fip/rest/ews/oauth2/access_token?grant_type=client_credentials",
      {
        method: "POST",
        headers: { Authorization: `Basic ${credentials}` },
        signal: AbortSignal.timeout(10000),
      }
    );

    if (!response.ok) return null;
    const data = await response.json();
    return data.access_token ?? null;
  } catch {
    return null;
  }
}

/**
 * Generate recent FINRA settlement dates (bimonthly: ~15th and ~end of month).
 * Returns dates in descending order (most recent first).
 */
function getRecentSettlementDates(): string[] {
  const now = new Date();
  const dates: string[] = [];
  const year = now.getFullYear();
  const month = now.getMonth();

  for (let m = 0; m < 3; m++) {
    const targetMonth = month - m;
    const targetDate = new Date(year, targetMonth, 1);
    const lastDayOfMonth = new Date(targetDate.getFullYear(), targetDate.getMonth() + 1, 0).getDate();

    const eomDate = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, "0")}-${lastDayOfMonth}`;
    const midDate = `${targetDate.getFullYear()}-${String(targetDate.getMonth() + 1).padStart(2, "0")}-15`;

    if (eomDate <= now.toISOString().slice(0, 10)) dates.push(eomDate);
    if (midDate <= now.toISOString().slice(0, 10)) dates.push(midDate);
  }

  dates.sort((a, b) => b.localeCompare(a));
  return dates;
}

/**
 * Fetch ALL FINRA consolidated short interest records for a given settlement
 * date using paginated bulk requests (5000 records per page).
 * Returns a Map of symbolCode -> { shortInterest, shortRatio }.
 */
async function fetchAllFinraShortInterest(
  token: string,
  settlementDate: string,
): Promise<Map<string, { shortInterest: number; shortRatio: number | null; settlementDate: string }>> {
  const map = new Map<string, { shortInterest: number; shortRatio: number | null; settlementDate: string }>();
  const PAGE_SIZE = 5000;
  let offset = 0;

  while (true) {
    const r = await fetch(
      "https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          compareFilters: [
            { compareType: "EQUAL", fieldName: "settlementDate", fieldValue: settlementDate },
          ],
          limit: PAGE_SIZE,
          offset,
        }),
        signal: AbortSignal.timeout(30000),
      }
    );

    if (!r.ok || r.status === 204) break;

    const rows = await r.json();
    if (!Array.isArray(rows) || rows.length === 0) break;

    for (const row of rows) {
      if (row.symbolCode) {
        map.set(row.symbolCode, {
          shortInterest: row.currentShortPositionQuantity ?? 0,
          shortRatio: row.daysToCoverQuantity ?? null,
          settlementDate,
        });
      }
    }

    if (rows.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return map;
}

/**
 * Weekly cron action: refresh short interest cache for all symbols
 * in the stock universe. Fetches:
 * 1. Tradier ETB list (one call for all symbols)
 * 2. FINRA consolidated short interest (bulk paginated — ~5 requests total)
 *
 * Runs weekly on Monday at 2:30 AM ET, after the float+volume refresh.
 */
export const refreshShortInterestCache = internalAction({
  args: {},
  handler: async (ctx) => {
    const apiKey = process.env.TRADIER_API_KEY;
    if (!apiKey) {
      console.log("[ShortInterest] No TRADIER_API_KEY, skipping refresh");
      return;
    }

    // Get all symbols from the stock universe
    const allSymbols = await ctx.runQuery(internal.databaseQueries.getAllSymbols);
    if (allSymbols.length === 0) {
      console.log("[ShortInterest] No symbols in universe, skipping");
      return;
    }

    console.log(`[ShortInterest] Refreshing short interest for ${allSymbols.length} symbols`);

    // ── Step 1: Fetch the full Tradier ETB list (single request) ──
    const etbSet = new Set<string>();
    try {
      const response = await fetch(`${TRADIER_BASE_URL}/markets/etb`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(30000),
      });

      if (response.ok) {
        const text = await response.text();
        try {
          const data = JSON.parse(text);
          const securities = data?.securities?.security;
          if (Array.isArray(securities)) {
            for (const s of securities) {
              if (s.symbol) etbSet.add(s.symbol);
            }
          } else if (securities?.symbol) {
            etbSet.add(securities.symbol);
          }
        } catch {
          const matches = text.matchAll(/"symbol":"([^"]+)"/g);
          for (const m of matches) {
            etbSet.add(m[1]);
          }
        }
        console.log(`[ShortInterest] ETB list: ${etbSet.size} securities`);
      }
    } catch (e: any) {
      console.log(`[ShortInterest] ETB fetch error: ${e.message}`);
    }

    // ── Step 2: Bulk fetch ALL FINRA short interest data ──
    const token = await getFinraToken();
    const settlementDates = getRecentSettlementDates();
    let finraMap = new Map<string, { shortInterest: number; shortRatio: number | null; settlementDate: string }>();
    let activeSettlementDate: string | null = null;
    const thresholdSet = new Set<string>();

    if (token) {
      // Find the most recent settlement date that has data
      for (const date of settlementDates) {
        try {
          const r = await fetch(
            "https://api.finra.org/data/group/otcMarket/name/consolidatedShortInterest",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                compareFilters: [
                  { compareType: "EQUAL", fieldName: "settlementDate", fieldValue: date },
                ],
                limit: 1,
                offset: 0,
              }),
              signal: AbortSignal.timeout(8000),
            }
          );
          if (r.ok && r.status !== 204) {
            const rows = await r.json();
            if (Array.isArray(rows) && rows.length > 0) {
              activeSettlementDate = date;
              break;
            }
          }
        } catch {
          // try next date
        }
      }

      if (activeSettlementDate) {
        console.log(`[ShortInterest] Using settlement date: ${activeSettlementDate}`);
        finraMap = await fetchAllFinraShortInterest(token, activeSettlementDate);
        console.log(`[ShortInterest] FINRA bulk fetch: ${finraMap.size} symbols with data`);
      } else {
        console.log("[ShortInterest] No active settlement date found");
      }

      // ── Step 2b: Fetch FINRA Reg SHO / Rule 4320 threshold list ──
      try {
        // Get the most recent trade date with threshold data
        const partRes = await fetch(
          "https://api.finra.org/partitions/group/otcMarket/name/thresholdList",
          {
            headers: {
              Accept: "application/json",
              Authorization: `Bearer ${token}`,
            },
            signal: AbortSignal.timeout(8000),
          }
        );

        let thresholdDate: string | null = null;
        if (partRes.ok) {
          const partData = await partRes.json();
          // Partitions come as { availablePartitions: [{ partitions: ["2026-02-11"] }, ...] }
          if (partData?.availablePartitions?.length > 0) {
            thresholdDate = partData.availablePartitions[0].partitions[0];
          }
        }

        if (thresholdDate) {
          const threshRes = await fetch(
            "https://api.finra.org/data/group/otcMarket/name/thresholdList",
            {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                Accept: "application/json",
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                compareFilters: [
                  { compareType: "EQUAL", fieldName: "tradeDate", fieldValue: thresholdDate },
                ],
                limit: 5000,
              }),
              signal: AbortSignal.timeout(15000),
            }
          );

          if (threshRes.ok) {
            const threshData = await threshRes.json();
            if (Array.isArray(threshData)) {
              for (const row of threshData) {
                if (row.issueSymbolIdentifier) {
                  thresholdSet.add(row.issueSymbolIdentifier);
                }
              }
            }
          }
          console.log(`[ShortInterest] Threshold list (${thresholdDate}): ${thresholdSet.size} securities`);
        }
      } catch (e: any) {
        console.log(`[ShortInterest] Threshold list fetch error: ${e.message}`);
      }
    } else {
      console.log("[ShortInterest] FINRA token failed, skipping short interest");
    }

    // ── Step 3: Save to cache in batches ──
    const SAVE_BATCH_SIZE = 50;
    let savedCount = 0;

    for (let i = 0; i < allSymbols.length; i += SAVE_BATCH_SIZE) {
      const batch = allSymbols.slice(i, i + SAVE_BATCH_SIZE);
      const entries = batch.map((symbol: string) => {
        const finra = finraMap.get(symbol);
        return {
          symbol,
          easyToBorrow: etbSet.has(symbol),
          shortInterest: finra?.shortInterest ?? null,
          shortRatio: finra?.shortRatio ?? null,
          settlementDate: finra?.settlementDate,
          thresholdSecurity: thresholdSet.has(symbol),
        };
      });

      await ctx.runMutation(internal.databaseQueries.saveShortInterestBatch, { entries });
      savedCount += entries.length;
    }

    const withData = allSymbols.filter((s: string) => finraMap.has(s)).length;
    const etbCount = allSymbols.filter((s: string) => etbSet.has(s)).length;
    const threshCount = allSymbols.filter((s: string) => thresholdSet.has(s)).length;
    console.log(`[ShortInterest] Cache refreshed: ${savedCount} symbols saved, ${withData} with FINRA data, ${etbCount} on ETB list, ${threshCount} threshold securities`);
  },
});
