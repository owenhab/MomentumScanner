/**
 * Trading halt utility functions.
 * Pure helpers for reason code mapping and resumption time display.
 * Shared between halts.ts (action) and haltQueries.ts (query).
 */

// ============================================
// HALT REASON CODE MAPPING
// ============================================

const REASON_CODES: Record<string, string> = {
  // News / Information Halts
  T1: "News Pending",
  T2: "News Released",
  T3: "News - Resume Time Set",
  T5: "Single Stock Pause (10%+ in 5min)",
  T6: "Extraordinary Market Activity",
  T7: "Pause - Quotation Only",
  T8: "ETF Halt",
  T12: "Additional Info Requested",

  // LULD / Volatility Pauses
  LUDP: "Volatility Pause (LULD)",
  LUDS: "Volatility Straddle (LULD)",
  M: "Volatility Pause (Exchange)",

  // Market-Wide Circuit Breakers
  MWC1: "Circuit Breaker L1 (S&P -7%)",
  MWC2: "Circuit Breaker L2 (S&P -13%)",
  MWC3: "Circuit Breaker L3 (S&P -20%)",
  MWC0: "Circuit Breaker Carryover",
  MWCQ: "Circuit Breaker Resumption",

  // Regulatory Halts
  H4: "Non-Compliance",
  H9: "Not Current (SEC Filings)",
  H10: "SEC Trading Suspension",
  H11: "Regulatory Concern",

  // Operations / Corporate
  O1: "Operations Halt",
  IPO1: "IPO Not Yet Trading",
  IPOQ: "IPO Quotation Released",
  IPOE: "IPO Positioning Extension",
  M1: "Corporate Action",
  M2: "Quotation Not Available",
  D: "Security Deleted",
};

/**
 * Map a halt reason code to human-readable text.
 * Returns the code itself if unknown.
 */
export function getReasonText(reasonCode: string | undefined): string {
  if (!reasonCode) return "Trading Halt";
  return REASON_CODES[reasonCode.trim()] ?? reasonCode;
}

// ============================================
// RESUMPTION TIME ESTIMATION
// ============================================

/**
 * Format a time string like "11:15:00" to "11:15 AM ET".
 */
function formatTimeET(time: string): string {
  const parts = time.split(":");
  if (parts.length < 2) return time;

  let hour = parseInt(parts[0], 10);
  const minute = parts[1];
  const ampm = hour >= 12 ? "PM" : "AM";

  if (hour > 12) hour -= 12;
  if (hour === 0) hour = 12;

  return `${hour}:${minute} ${ampm} ET`;
}

/**
 * Compute a display string for the estimated resumption time.
 */
export function getEstimatedResumption(
  reasonCode: string | undefined,
  resumptionTime: string | undefined
): string {
  // If we have an actual resumption time, use it
  if (resumptionTime && resumptionTime.trim()) {
    return formatTimeET(resumptionTime.trim());
  }

  // Estimate based on halt type
  if (!reasonCode) return "Not yet scheduled";

  const code = reasonCode.trim();

  // LULD pauses are typically 5 minutes
  if (code === "LUDP" || code === "LUDS" || code === "M") {
    return "~5 min (standard LULD)";
  }

  // News halts have no predictable resumption
  if (code === "T1" || code === "T12") {
    return "Unknown - awaiting news";
  }

  // T2 = news released, usually resumes soon
  if (code === "T2") {
    return "Soon - news disseminating";
  }

  // SEC suspension - could be days
  if (code === "H10") {
    return "Indefinite - SEC suspension";
  }

  // Market-wide circuit breakers
  if (code === "MWC1") return "~15 min halt";
  if (code === "MWC2") return "~15 min halt";
  if (code === "MWC3") return "Halted for day";

  // IPO
  if (code === "IPO1" || code === "IPOQ" || code === "IPOE") {
    return "Awaiting IPO release";
  }

  return "Not yet scheduled";
}

// ============================================
// DATE NORMALIZATION
// ============================================

/**
 * Normalize a date string to zero-padded "MM/DD/YYYY" format.
 * Handles both NYSE ISO format ("YYYY-MM-DD") and NASDAQ US format ("MM/DD/YYYY").
 */
export function normalizeDateStr(dateStr: string): string {
  // NYSE ISO format: "2026-03-10" → "03/10/2026"
  if (dateStr.includes("-")) {
    const parts = dateStr.split("-");
    if (parts.length === 3) {
      const [y, m, d] = parts;
      return `${m.padStart(2, "0")}/${d.padStart(2, "0")}/${y}`;
    }
  }
  // NASDAQ US format: "3/10/2026" → "03/10/2026"
  if (dateStr.includes("/")) {
    const parts = dateStr.split("/");
    if (parts.length === 3) {
      const [m, d, y] = parts;
      return `${m.padStart(2, "0")}/${d.padStart(2, "0")}/${y}`;
    }
  }
  return dateStr;
}
