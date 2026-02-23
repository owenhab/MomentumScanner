import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// ============================================
// SCANNING CRONS
// ============================================

// Momentum scanner: every 15 seconds
crons.interval(
  "momentum scan",
  { seconds: 15 },
  internal.scanning.runMomentumScan
);

// Rapid mover scanner: every 5 seconds
crons.interval(
  "rapid mover scan",
  { seconds: 5 },
  internal.scanning.runRapidScan
);

// Trade halt detection: every 60 seconds during active hours
crons.interval(
  "trade halt fetch",
  { seconds: 60 },
  internal.halts.fetchHaltData
);

// ============================================
// DATABASE MAINTENANCE CRONS
// ============================================

// Daily price refresh: 2:00 AM ET = 7:00 UTC (Mon-Fri)
crons.cron(
  "daily price refresh",
  "0 7 * * 1-5",
  internal.database.refreshPrices
);

// Daily new listings check: 12:00 AM ET = 5:00 UTC (Mon-Fri)
// Detects new IPOs/listings on NASDAQ/NYSE/AMEX and adds them to DB
// Runs before refreshPrices (7:00 UTC) so new symbols get prevClose same morning
crons.cron(
  "daily new listings check",
  "0 5 * * 1-5",
  internal.database.checkNewListings
);

// Weekly float + volume rebuild: Monday 1:00 AM ET = 6:00 UTC
crons.cron(
  "weekly float volume refresh",
  "0 6 * * 1",
  internal.database.weeklyRefresh
);

// ============================================
// NEWS PREFETCH
// ============================================

// Prefetch news for active scan results: every 5 minutes
// Keeps newsCache populated so "has_fresh_news" flag is accurate
crons.interval(
  "news prefetch",
  { minutes: 5 },
  internal.news.prefetchNews
);

// ============================================
// SHORT INTEREST CACHE
// ============================================

// Weekly short interest refresh: Monday 2:30 AM ET = 7:30 UTC
// Runs after weekly float+volume refresh (6:00 UTC) so float data is fresh
crons.cron(
  "short interest refresh",
  "30 7 * * 1",
  internal.shortInterest.refreshShortInterestCache
);

// ============================================
// CLEANUP CRONS
// ============================================

// Cleanup stale live quotes: every 30 seconds
crons.interval(
  "cleanup stale live quotes",
  { seconds: 30 },
  internal.streaming.cleanupStaleLiveQuotes
);

// Cleanup proven movers: daily at midnight UTC
crons.cron(
  "cleanup proven movers",
  "0 0 * * *",
  internal.cleanup.provenMovers
);

// Cleanup news cache: every 30 minutes
crons.interval(
  "cleanup news cache",
  { minutes: 30 },
  internal.cleanup.newsCache
);

// Cleanup price history: every 5 minutes
crons.interval(
  "cleanup price history",
  { minutes: 5 },
  internal.cleanup.priceHistory
);

// Cleanup price snapshots: every 30s (meta table is lightweight, 50 per run)
crons.interval(
  "cleanup price snapshots",
  { seconds: 30 },
  internal.cleanup.priceSnapshots
);

// Cleanup rapid results: daily at 10 PM CST = 4:00 UTC
crons.cron(
  "cleanup rapid results",
  "0 4 * * *",
  internal.cleanup.rapidResults
);

// Cleanup rapid tracking: daily at 8 PM CST = 2:00 UTC
crons.cron(
  "cleanup rapid tracking",
  "0 2 * * *",
  internal.cleanup.rapidTracking
);

// Cleanup old scan states: every hour
crons.interval(
  "cleanup scan states",
  { hours: 1 },
  internal.cleanup.scanStates
);

// Cleanup resumed halts: every 2 hours
crons.interval(
  "cleanup resumed halts",
  { hours: 2 },
  internal.cleanup.resumedHalts
);

export default crons;
