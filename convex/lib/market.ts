/**
 * Market mode detection utility.
 * Ported from core/scanner.py get_market_mode()
 *
 * Schedule (Eastern Time):
 * - Premarket:    4:00 AM - 9:29 AM
 * - Market:       9:30 AM - 3:59 PM
 * - After-hours:  4:00 PM - 8:00 PM
 * - Closed:       8:00 PM - 4:00 AM
 */

export type MarketMode = "premarket" | "market" | "afterhours" | "closed";

/**
 * Get the current Eastern Time date object.
 * Works in Node.js runtime (Convex actions with "use node").
 */
export function getEasternTime(): Date {
  const now = new Date();
  // Create a formatter for Eastern Time
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

  const parts = formatter.formatToParts(now);
  const get = (type: string) =>
    parseInt(parts.find((p) => p.type === type)?.value ?? "0");

  return new Date(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second")
  );
}

/**
 * Detect current market session.
 */
export function getMarketMode(): MarketMode {
  const et = getEasternTime();
  const timeMinutes = et.getHours() * 60 + et.getMinutes();

  // Premarket: 4:00 AM (240) to 9:29 AM (569)
  if (timeMinutes >= 240 && timeMinutes < 570) {
    return "premarket";
  }

  // Market hours: 9:30 AM (570) to 3:59 PM (959)
  if (timeMinutes >= 570 && timeMinutes < 960) {
    return "market";
  }

  // After-hours: 4:00 PM (960) to 8:00 PM (1200)
  if (timeMinutes >= 960 && timeMinutes < 1200) {
    return "afterhours";
  }

  // Closed: 8:00 PM to 4:00 AM
  return "closed";
}

/**
 * Check if we're in extended hours (premarket or after-hours).
 */
export function isExtendedHours(): boolean {
  const mode = getMarketMode();
  return mode === "premarket" || mode === "afterhours";
}

/**
 * Get the UTC epoch for the start of today in Eastern Time.
 * Uses the same differential approach as getEasternTime() to avoid
 * timezone offset arithmetic issues.
 */
export function getStartOfTodayET(): number {
  const et = getEasternTime();
  const startOfDay = new Date(
    et.getFullYear(), et.getMonth(), et.getDate(), 0, 0, 0, 0
  );
  const diffMs = et.getTime() - startOfDay.getTime();
  return Date.now() - diffMs;
}

/**
 * Check if current time is within active scanning hours.
 * Only allow live data fetching during 6:00 AM - 4:00 PM CST (7:00 AM - 5:00 PM ET).
 * Outside this window, scans should be skipped to conserve resources.
 */
export function isWithinActiveHours(): boolean {
  const et = getEasternTime();
  const timeMinutes = et.getHours() * 60 + et.getMinutes();

  // 6:00 AM CST = 7:00 AM ET = 420 minutes
  // 4:00 PM CST = 5:00 PM ET = 1020 minutes
  return timeMinutes >= 420 && timeMinutes < 1020;
}
