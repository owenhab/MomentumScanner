"use node";

/**
 * Trade halt detection engine.
 * Primary source: NYSE CSV (covers all exchanges, no auth required).
 * Enrichment: NASDAQ RSS (provides ReasonCode like T1, LUDP, etc.)
 * Cron: every 60 seconds during active hours.
 */

import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";
import { getEasternTime } from "./lib/market";
import {
  getReasonText,
  getEstimatedResumption,
  normalizeDateStr,
} from "./lib/haltUtils";

// ============================================
// TYPES
// ============================================

interface NYSEHaltRow {
  haltDate: string;
  haltTime: string;
  symbol: string;
  name: string;
  exchange: string;
  reason: string;
  resumeDate: string;
  resumeTime: string;
}

interface NASDAQHaltRow {
  symbol: string;
  name: string;
  market: string;
  reasonCode: string;
  haltDate: string;
  haltTime: string;
  resumptionDate: string;
  resumptionQuoteTime: string;
  resumptionTradeTime: string;
}

type HaltSource = "NYSE" | "NASDAQ" | "NYSE+NASDAQ";

interface FeedResult<T> {
  data: Map<string, T>;
  healthy: boolean;
}

interface MergedHalt {
  symbol: string;
  name: string;
  exchange: string | undefined;
  haltDateStr: string;
  haltTimeStr: string;
  haltStartEpoch: number;
  reasonCode: string | undefined;
  reasonText: string;
  resumptionTime: string | undefined;
  estimatedResumption: string;
  source: HaltSource;
}

// ============================================
// NYSE CSV FETCHER
// ============================================

async function fetchNYSEHalts(): Promise<FeedResult<NYSEHaltRow>> {
  try {
    const response = await fetch(
      "https://www.nyse.com/api/trade-halts/current/download",
      { signal: AbortSignal.timeout(10000) }
    );
    if (!response.ok) {
      console.warn(`NYSE halt fetch failed: ${response.status}`);
      return { data: new Map(), healthy: false };
    }

    const text = await response.text();
    const lines = text.trim().split("\n");

    // Validate header
    if (lines.length < 1) return { data: new Map(), healthy: true };
    const header = lines[0].toLowerCase();
    if (!header.includes("halt") || !header.includes("symbol")) {
      console.warn("NYSE halt CSV: unexpected header format:", lines[0]);
      return { data: new Map(), healthy: false };
    }

    if (lines.length < 2) return { data: new Map(), healthy: true }; // No active halts

    const result = new Map<string, NYSEHaltRow>();
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;

      // Parse CSV - handle quoted fields
      const cols = parseCSVLine(line);
      if (cols.length < 6) continue;

      const symbol = cols[2].toUpperCase();
      if (!symbol) continue;

      const resumeDate = cols[6] || "";
      const resumeTime = cols[7] || "";

      // Skip halts that have already resumed (both resume date and time set)
      if (resumeDate && resumeTime && !resumeDate.includes("See Subsequent")) {
        continue;
      }

      result.set(symbol, {
        haltDate: cols[0],
        haltTime: cols[1],
        symbol,
        name: cols[3],
        exchange: cols[4],
        reason: cols[5],
        resumeDate,
        resumeTime,
      });
    }

    return { data: result, healthy: true };
  } catch (err) {
    console.error("NYSE halt fetch error:", err);
    return { data: new Map(), healthy: false };
  }
}

/**
 * Parse a CSV line handling quoted fields (e.g. company names with commas).
 */
function parseCSVLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

// ============================================
// NASDAQ RSS FETCHER
// ============================================

async function fetchNASDAQHalts(): Promise<FeedResult<NASDAQHaltRow>> {
  try {
    const response = await fetch(
      "http://www.nasdaqtrader.com/rss.aspx?feed=tradehalts",
      { signal: AbortSignal.timeout(10000) }
    );
    if (!response.ok) {
      console.warn(`NASDAQ halt RSS failed: ${response.status}`);
      return { data: new Map(), healthy: false };
    }

    const text = await response.text();
    const result = new Map<string, NASDAQHaltRow>();

    // Parse each <item> from the RSS feed
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match;

    while ((match = itemRegex.exec(text)) !== null) {
      const itemContent = match[1];

      const getTag = (tag: string): string => {
        // Handle both namespaced (ndaq:Tag) and plain tags
        const patterns = [
          new RegExp(`<ndaq:${tag}[^>]*>(?:<!\\[CDATA\\[)?(.*?)(?:\\]\\]>)?</ndaq:${tag}>`, "s"),
          new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?(.*?)(?:\\]\\]>)?</${tag}>`, "s"),
        ];
        for (const pattern of patterns) {
          const m = pattern.exec(itemContent);
          if (m) return m[1].trim();
        }
        return "";
      };

      const symbol = getTag("IssueSymbol").toUpperCase();
      if (!symbol) continue;

      const resumptionTradeTime = getTag("ResumptionTradeTime");

      // Skip items that have already resumed
      if (resumptionTradeTime) continue;

      const haltTime = getTag("HaltTime");
      const resumptionQuoteTime = getTag("ResumptionQuoteTime");

      // NASDAQ echoes HaltTime into ResumptionQuoteTime as a placeholder
      // for unresolved halts. Only trust it when it actually differs from
      // the halt time (meaning a real resumption is scheduled).
      const realQuoteTime =
        resumptionQuoteTime && resumptionQuoteTime !== haltTime
          ? resumptionQuoteTime
          : "";

      result.set(symbol, {
        symbol,
        name: getTag("IssueName"),
        market: getTag("Market"),
        reasonCode: getTag("ReasonCode"),
        haltDate: getTag("HaltDate"),
        haltTime,
        resumptionDate: getTag("ResumptionDate"),
        resumptionQuoteTime: realQuoteTime,
        resumptionTradeTime: "",
      });
    }

    return { data: result, healthy: true };
  } catch (err) {
    console.error("NASDAQ halt RSS error:", err);
    return { data: new Map(), healthy: false };
  }
}

// ============================================
// MERGE HALT DATA
// ============================================

function mergeHaltData(
  nyse: Map<string, NYSEHaltRow>,
  nasdaq: Map<string, NASDAQHaltRow>
): MergedHalt[] {
  const merged: MergedHalt[] = [];
  const processedSymbols = new Set<string>();

  // Process all NYSE halts
  for (const [symbol, nyseRow] of nyse) {
    processedSymbols.add(symbol);

    const nasdaqRow = nasdaq.get(symbol);
    const source: HaltSource = nasdaqRow ? "NYSE+NASDAQ" : "NYSE";
    const reasonCode = nasdaqRow?.reasonCode || undefined;
    const resumptionQuoteTime = nasdaqRow?.resumptionQuoteTime || undefined;

    // Use NASDAQ reason code if available, else fall back to NYSE human-readable reason
    const reasonText = reasonCode
      ? getReasonText(reasonCode)
      : nyseRow.reason || "Trading Halt";

    const rawDate = nyseRow.haltDate || nasdaqRow?.haltDate || "";
    const rawTime = nyseRow.haltTime || nasdaqRow?.haltTime || "";
    const haltDateStr = normalizeDateStr(rawDate);
    const haltStartEpoch = parseHaltTimeToEpoch(haltDateStr, rawTime) ?? Date.now();

    merged.push({
      symbol,
      name: nyseRow.name || nasdaqRow?.name || symbol,
      exchange: nyseRow.exchange || nasdaqRow?.market || undefined,
      haltDateStr,
      haltTimeStr: rawTime,
      haltStartEpoch,
      reasonCode,
      reasonText,
      resumptionTime: resumptionQuoteTime || undefined,
      estimatedResumption: getEstimatedResumption(reasonCode, resumptionQuoteTime),
      source,
    });
  }

  // Add NASDAQ-only halts (not in NYSE feed)
  for (const [symbol, nasdaqRow] of nasdaq) {
    if (processedSymbols.has(symbol)) continue;

    const reasonCode = nasdaqRow.reasonCode || undefined;
    const resumptionQuoteTime = nasdaqRow.resumptionQuoteTime || undefined;

    const haltDateStr = normalizeDateStr(nasdaqRow.haltDate);
    const haltStartEpoch = parseHaltTimeToEpoch(haltDateStr, nasdaqRow.haltTime) ?? Date.now();

    merged.push({
      symbol,
      name: nasdaqRow.name || symbol,
      exchange: nasdaqRow.market || undefined,
      haltDateStr,
      haltTimeStr: nasdaqRow.haltTime,
      haltStartEpoch,
      reasonCode,
      reasonText: reasonCode ? getReasonText(reasonCode) : "Trading Halt",
      resumptionTime: resumptionQuoteTime || undefined,
      estimatedResumption: getEstimatedResumption(reasonCode, resumptionQuoteTime),
      source: "NASDAQ",
    });
  }

  return merged;
}

// ============================================
// CRON ACTION
// ============================================

// Volatility pause reason codes that typically resolve in ~5 minutes
const VOLATILITY_PAUSE_CODES = new Set(["LUDP", "LUDS", "M"]);

/**
 * Parse a halt time string like "09:50:33" (Eastern Time) into a UTC epoch.
 * Uses the proven getEasternTime() differential approach to avoid
 * fragile timezone offset arithmetic (shortOffset is unreliable on some runtimes).
 *
 * Strategy: Compute the ET time difference between "now" and "halt time",
 * then apply that same difference to the real UTC clock.
 * Both etNow and etHalt use the same local-time coordinate system,
 * so their getTime() difference equals real elapsed wall-clock time.
 */
function parseHaltTimeToEpoch(haltDate: string, haltTime: string): number | null {
  try {
    const timeParts = haltTime.split(":");
    if (timeParts.length < 2) return null;

    const hour = parseInt(timeParts[0], 10);
    const minute = parseInt(timeParts[1], 10);
    const second = timeParts[2] ? parseInt(timeParts[2], 10) : 0;

    if (isNaN(hour) || isNaN(minute) || isNaN(second)) return null;

    // Get current ET time using the proven Intl.DateTimeFormat approach from market.ts
    const etNow = getEasternTime();
    const nowUtc = Date.now();

    // Build halt time in same ET-as-local coordinate system as getEasternTime()
    let etHalt: Date;
    const dateParts = haltDate.split("/");
    if (dateParts.length === 3) {
      const month = parseInt(dateParts[0], 10);
      const day = parseInt(dateParts[1], 10);
      const year = parseInt(dateParts[2], 10);
      if (isNaN(month) || isNaN(day) || isNaN(year)) return null;
      etHalt = new Date(year, month - 1, day, hour, minute, second, 0);
    } else {
      // No valid date — use today's ET date with the halt time
      etHalt = new Date(
        etNow.getFullYear(), etNow.getMonth(), etNow.getDate(),
        hour, minute, second, 0
      );
    }

    // Both dates use same local tz context, so difference = real wall-clock ms
    const diffMs = etNow.getTime() - etHalt.getTime();
    return nowUtc - diffMs;
  } catch {
    return null;
  }
}

export const fetchHaltData = internalAction({
  args: {
    triggeredBy: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    // Wider window than normal scanning: 4 AM - 8 PM ET
    // Halts can occur in premarket/afterhours (company-requested news halts)
    const et = getEasternTime();
    const etMinutes = et.getHours() * 60 + et.getMinutes();
    if (etMinutes < 240 || etMinutes >= 1200) return; // 4:00 AM - 8:00 PM ET

    const source = args.triggeredBy ?? "cron";
    console.log(`[HALT FETCH] Source: ${source}`);

    // Read existing halts before fetch to detect newly appearing LUDP halts
    const existingHalts: Array<{ symbol: string; reasonCode: string | undefined }> =
      await ctx.runQuery(internal.haltQueries.getExistingHaltSymbols, {});
    const previousVolatilitySymbols = new Set(
      existingHalts
        .filter((h) => h.reasonCode && VOLATILITY_PAUSE_CODES.has(h.reasonCode))
        .map((h) => h.symbol)
    );

    const [nyseResult, nasdaqResult] = await Promise.all([
      fetchNYSEHalts(),
      fetchNASDAQHalts(),
    ]);

    const feedsHealthy = nyseResult.healthy || nasdaqResult.healthy;
    const merged = mergeHaltData(nyseResult.data, nasdaqResult.data);

    console.log(
      `[HALT FETCH] NYSE healthy=${nyseResult.healthy} (${nyseResult.data.size} halts), ` +
      `NASDAQ healthy=${nasdaqResult.healthy} (${nasdaqResult.data.size} halts), ` +
      `merged=${merged.length}`
    );

    // Prepare halts for database write
    const haltsForDb = merged.map(({ source: haltSource, ...rest }) => ({
      ...rest,
      source: haltSource,
    }));

    await ctx.runMutation(internal.haltQueries.writeHaltData, {
      halts: haltsForDb,
      fetchedAt: Date.now(),
      feedsHealthy,
    });

    if (merged.length > 0) {
      const haltDetails = merged
        .map((h) => `${h.symbol}(${h.source})`)
        .join(", ");
      console.log(
        `[HALT FETCH] ${merged.length} active halts: ${haltDetails}`
      );
    }

    // Schedule auto-recheck for newly detected volatility pauses (LUDP/LUDS/M).
    // These typically resolve in ~5 minutes, so we recheck at 5min+5sec after
    // the halt started to give feeds time to update with the resumption.
    const now = Date.now();
    const RECHECK_AFTER_HALT_MS = 305_000; // 5 minutes + 5 seconds

    // Log all volatility halts for debugging
    const volatilityHalts = merged.filter(
      (h) => h.reasonCode && VOLATILITY_PAUSE_CODES.has(h.reasonCode)
    );
    if (volatilityHalts.length > 0) {
      console.log(
        `[HALT VOLATILITY] Active: ${volatilityHalts.map((h) => `${h.symbol}(${h.reasonCode})`).join(", ")}` +
        ` | Already tracked: [${[...previousVolatilitySymbols].join(", ")}]`
      );
    }

    for (const halt of merged) {
      if (!halt.reasonCode || !VOLATILITY_PAUSE_CODES.has(halt.reasonCode)) continue;
      if (previousVolatilitySymbols.has(halt.symbol)) continue; // Already tracked

      // Use the pre-computed haltStartEpoch directly
      const targetTime = halt.haltStartEpoch + RECHECK_AFTER_HALT_MS;
      let delayMs = targetTime - now;

      // If the target time already passed (halt was a while ago), recheck in 10s
      if (delayMs < 5_000) delayMs = 10_000;

      console.log(
        `[HALT RECHECK] Scheduling for ${halt.symbol} (${halt.reasonCode}): ` +
        `haltTime=${halt.haltTimeStr}, haltEpoch=${new Date(halt.haltStartEpoch).toISOString()}, ` +
        `recheckAt=${new Date(now + delayMs).toISOString()}, delay=${Math.round(delayMs / 1000)}s`
      );

      await ctx.scheduler.runAfter(delayMs, internal.halts.fetchHaltData, {
        triggeredBy: `volatility-recheck:${halt.symbol}`,
      });
    }
  },
});
