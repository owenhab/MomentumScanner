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

// ============================================
// DATABASE MAINTENANCE CRONS
// ============================================

// Daily price refresh: 2:00 AM ET = 7:00 UTC (Mon-Fri)
crons.cron(
  "daily price refresh",
  "0 7 * * 1-5",
  internal.database.refreshPrices
);

// Weekly float + volume rebuild: Monday 1:00 AM ET = 6:00 UTC
crons.cron(
  "weekly float volume refresh",
  "0 6 * * 1",
  internal.database.weeklyRefresh
);

// ============================================
// CLEANUP CRONS
// ============================================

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

// Cleanup price snapshots: every 1 minute (snapshots accumulate fast at 5s intervals)
crons.interval(
  "cleanup price snapshots",
  { minutes: 1 },
  internal.cleanup.priceSnapshots
);

// Cleanup old scan states: every hour
crons.interval(
  "cleanup scan states",
  { hours: 1 },
  internal.cleanup.scanStates
);

export default crons;
