/**
 * Market mode detection — mirrors convex/lib/market.ts logic.
 *
 * Schedule (Eastern Time):
 * - Premarket:    4:00 AM - 9:29 AM
 * - Market:       9:30 AM - 3:59 PM
 * - After-hours:  4:00 PM - 8:00 PM
 * - Closed:       8:00 PM - 4:00 AM
 */

import { MarketMode } from "./types";

function getEasternTime(): Date {
  const now = new Date();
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

export function getMarketMode(): MarketMode {
  const et = getEasternTime();
  const timeMinutes = et.getHours() * 60 + et.getMinutes();

  if (timeMinutes >= 240 && timeMinutes < 570) return "premarket";
  if (timeMinutes >= 570 && timeMinutes < 960) return "market";
  if (timeMinutes >= 960 && timeMinutes < 1200) return "afterhours";
  return "closed";
}

/**
 * Check if current time is within active scanning hours.
 * 7:00 AM - 5:00 PM ET (same window as Convex scanners).
 */
export function isWithinActiveHours(): boolean {
  const et = getEasternTime();
  const timeMinutes = et.getHours() * 60 + et.getMinutes();
  return timeMinutes >= 420 && timeMinutes < 1020;
}

/**
 * Get today's date string in ET (YYYY-MM-DD format).
 * Used for filtering out previous-day trades.
 */
export function getTodayET(): string {
  const et = getEasternTime();
  const y = et.getFullYear();
  const m = String(et.getMonth() + 1).padStart(2, "0");
  const d = String(et.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Convert an epoch ms timestamp to ET date string (YYYY-MM-DD).
 */
export function epochToDateET(epochMs: number): string {
  const date = new Date(epochMs);
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}
