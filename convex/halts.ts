"use node";

/**
 * Trade halt detection engine.
 * Primary source: NYSE CSV (covers all exchanges, no auth required).
 * Enrichment: NASDAQ RSS (provides ReasonCode like T1, LUDP, etc.)
 * Cron: every 60 seconds during active hours.
 */

import { internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { isWithinActiveHours } from "./lib/market";
import { getReasonText, getEstimatedResumption } from "./lib/haltUtils";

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

interface MergedHalt {
  symbol: string;
  name: string;
  exchange: string | undefined;
  haltDate: string;
  haltTime: string;
  reasonCode: string | undefined;
  reasonText: string;
  resumptionTime: string | undefined;
  estimatedResumption: string;
}

// ============================================
// NYSE CSV FETCHER
// ============================================

async function fetchNYSEHalts(): Promise<Map<string, NYSEHaltRow>> {
  try {
    const response = await fetch(
      "https://www.nyse.com/api/trade-halts/current/download",
      { signal: AbortSignal.timeout(10000) }
    );
    if (!response.ok) {
      console.warn(`NYSE halt fetch failed: ${response.status}`);
      return new Map();
    }

    const text = await response.text();
    const lines = text.trim().split("\n");

    // Validate header
    if (lines.length < 1) return new Map();
    const header = lines[0].toLowerCase();
    if (!header.includes("halt") || !header.includes("symbol")) {
      console.warn("NYSE halt CSV: unexpected header format:", lines[0]);
      return new Map();
    }

    if (lines.length < 2) return new Map(); // No active halts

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

    return result;
  } catch (err) {
    console.error("NYSE halt fetch error:", err);
    return new Map();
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

async function fetchNASDAQHalts(): Promise<Map<string, NASDAQHaltRow>> {
  try {
    const response = await fetch(
      "http://www.nasdaqtrader.com/rss.aspx?feed=tradehalts",
      { signal: AbortSignal.timeout(10000) }
    );
    if (!response.ok) {
      console.warn(`NASDAQ halt RSS failed: ${response.status}`);
      return new Map();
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

    return result;
  } catch (err) {
    console.error("NASDAQ halt RSS error:", err);
    return new Map();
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

  // Process all NYSE halts (primary source)
  for (const [symbol, nyseRow] of nyse) {
    processedSymbols.add(symbol);

    const nasdaqRow = nasdaq.get(symbol);
    const reasonCode = nasdaqRow?.reasonCode || undefined;
    const resumptionQuoteTime = nasdaqRow?.resumptionQuoteTime || undefined;

    // Use NASDAQ reason code if available, else fall back to NYSE human-readable reason
    const reasonText = reasonCode
      ? getReasonText(reasonCode)
      : nyseRow.reason || "Trading Halt";

    merged.push({
      symbol,
      name: nyseRow.name || nasdaqRow?.name || symbol,
      exchange: nyseRow.exchange || nasdaqRow?.market || undefined,
      haltDate: nyseRow.haltDate || nasdaqRow?.haltDate || "",
      haltTime: nyseRow.haltTime || nasdaqRow?.haltTime || "",
      reasonCode,
      reasonText,
      resumptionTime: resumptionQuoteTime || undefined,
      estimatedResumption: getEstimatedResumption(reasonCode, resumptionQuoteTime),
    });
  }

  // Add NASDAQ-only halts (not in NYSE feed but still active)
  for (const [symbol, nasdaqRow] of nasdaq) {
    if (processedSymbols.has(symbol)) continue;

    const reasonCode = nasdaqRow.reasonCode || undefined;
    const resumptionQuoteTime = nasdaqRow.resumptionQuoteTime || undefined;

    merged.push({
      symbol,
      name: nasdaqRow.name || symbol,
      exchange: nasdaqRow.market || undefined,
      haltDate: nasdaqRow.haltDate,
      haltTime: nasdaqRow.haltTime,
      reasonCode,
      reasonText: reasonCode ? getReasonText(reasonCode) : "Trading Halt",
      resumptionTime: resumptionQuoteTime || undefined,
      estimatedResumption: getEstimatedResumption(reasonCode, resumptionQuoteTime),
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
 * Parse a halt time string like "09:50:33" into a Date object for today (ET).
 * Returns null if parsing fails.
 */
function parseHaltTimeToEpoch(haltDate: string, haltTime: string): number | null {
  try {
    // haltDate format: "MM/DD/YYYY", haltTime format: "HH:MM:SS"
    const timeParts = haltTime.split(":");
    if (timeParts.length < 2) return null;

    const hour = parseInt(timeParts[0], 10);
    const minute = parseInt(timeParts[1], 10);
    const second = timeParts[2] ? parseInt(timeParts[2], 10) : 0;

    if (isNaN(hour) || isNaN(minute) || isNaN(second)) return null;

    // Build an ET timestamp using today's date
    // We use the halt date if available, else today
    let year: number, month: number, day: number;
    const dateParts = haltDate.split("/");
    if (dateParts.length === 3) {
      month = parseInt(dateParts[0], 10);
      day = parseInt(dateParts[1], 10);
      year = parseInt(dateParts[2], 10);
    } else {
      const now = new Date();
      // Get ET date components
      const etStr = now.toLocaleString("en-US", { timeZone: "America/New_York" });
      const etDate = new Date(etStr);
      year = etDate.getFullYear();
      month = etDate.getMonth() + 1;
      day = etDate.getDate();
    }

    // Create a date string in ET and convert to epoch
    // Format: "YYYY-MM-DDTHH:MM:SS" interpreted as ET
    const dateStr = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}`;

    // Use Intl to get the UTC offset for ET at this date/time
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      timeZoneName: "shortOffset",
    });
    const parts = formatter.formatToParts(new Date(`${dateStr}Z`));
    const tzPart = parts.find((p) => p.type === "timeZoneName");
    // Parse offset like "GMT-5" or "GMT-4"
    const offsetMatch = tzPart?.value?.match(/GMT([+-]\d+)/);
    const offsetHours = offsetMatch ? parseInt(offsetMatch[1], 10) : -5;

    // Create UTC timestamp by subtracting the ET offset
    const utcMs = new Date(`${dateStr}Z`).getTime() - offsetHours * 60 * 60 * 1000;
    return utcMs;
  } catch {
    return null;
  }
}

export const fetchHaltData = internalAction({
  args: {},
  handler: async (ctx) => {
    if (!isWithinActiveHours()) return;

    // Read existing halts before fetch to detect newly appearing LUDP halts
    const existingHalts: Array<{ symbol: string; reasonCode: string | undefined }> =
      await ctx.runQuery(internal.haltQueries.getExistingHaltSymbols, {});
    const previousVolatilitySymbols = new Set(
      existingHalts
        .filter((h) => h.reasonCode && VOLATILITY_PAUSE_CODES.has(h.reasonCode))
        .map((h) => h.symbol)
    );

    const [nyse, nasdaq] = await Promise.all([
      fetchNYSEHalts(),
      fetchNASDAQHalts(),
    ]);

    const merged = mergeHaltData(nyse, nasdaq);

    await ctx.runMutation(internal.haltQueries.writeHaltData, {
      halts: merged,
      fetchedAt: Date.now(),
    });

    if (merged.length > 0) {
      console.log(
        `Halt fetch: ${merged.length} active halts (NYSE: ${nyse.size}, NASDAQ: ${nasdaq.size})`
      );
    }

    // Schedule auto-recheck for newly detected volatility pauses (LUDP/LUDS/M).
    // These typically resolve in ~5 minutes, so we recheck at 5min+1sec after
    // the halt started to catch resumption faster than the 60s cron cycle.
    const now = Date.now();
    const RECHECK_AFTER_HALT_MS = 301_000; // 5 minutes + 1 second

    for (const halt of merged) {
      if (!halt.reasonCode || !VOLATILITY_PAUSE_CODES.has(halt.reasonCode)) continue;
      if (previousVolatilitySymbols.has(halt.symbol)) continue; // Already tracked

      // Compute delay: 5min+1sec from halt time, minus time already elapsed
      const haltEpoch = parseHaltTimeToEpoch(halt.haltDate, halt.haltTime);
      let delayMs: number;

      if (haltEpoch) {
        const targetTime = haltEpoch + RECHECK_AFTER_HALT_MS;
        delayMs = targetTime - now;
        // If the target time already passed (halt was a while ago), recheck in 10s
        if (delayMs < 5_000) delayMs = 10_000;
      } else {
        // Couldn't parse halt time — just schedule 5min+1sec from now
        delayMs = RECHECK_AFTER_HALT_MS;
      }

      console.log(
        `Scheduling LUDP recheck for ${halt.symbol} in ${Math.round(delayMs / 1000)}s ` +
        `(halt at ${halt.haltTime}, reason: ${halt.reasonCode})`
      );

      await ctx.scheduler.runAfter(delayMs, internal.halts.fetchHaltData, {});
      // Only schedule one follow-up per cycle (they all re-fetch all halts anyway)
      break;
    }
  },
});
