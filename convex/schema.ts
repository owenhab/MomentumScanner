import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  // ============================================
  // STOCK UNIVERSE (replaces SQLite stocks table)
  // ============================================
  stocks: defineTable({
    symbol: v.string(),
    name: v.string(),
    floatShares: v.optional(v.number()),
    sharesOutstanding: v.optional(v.number()),
    marketCap: v.optional(v.number()),
    avgVolume: v.optional(v.number()),
    prevClose: v.optional(v.number()),
    volumeUpdated: v.optional(v.number()),
    lastUpdated: v.number(),
  })
    .index("by_symbol", ["symbol"]),

  // ============================================
  // PROVEN MOVERS (replaces SQLite proven_movers table)
  // ============================================
  provenMovers: defineTable({
    symbol: v.string(),
    firstTriggered: v.number(),
    lastTriggered: v.number(),
    triggerCount: v.number(),
  })
    .index("by_symbol", ["symbol"])
    .index("by_lastTriggered", ["lastTriggered"]),

  // ============================================
  // MOMENTUM SCAN RESULTS
  // Written by scanning cron, read by frontend via useQuery
  // ============================================
  momentumResults: defineTable({
    symbol: v.string(),
    name: v.string(),
    price: v.number(),
    change5min: v.number(),
    gapPercent: v.number(),
    volume: v.number(),
    relativeVolume: v.number(),
    floatShares: v.optional(v.number()),
    prevClose: v.number(),
    firstSeen: v.number(),
    hotPrice: v.number(),
    isProvenMover: v.boolean(),
    meetsHighlightCriteria: v.boolean(),
    hasFreshNews: v.boolean(),
    scanTimestamp: v.number(),
  })
    .index("by_symbol", ["symbol"])
    .index("by_scanTimestamp", ["scanTimestamp"]),

  // ============================================
  // RAPID MOVER RESULTS
  // Each trigger logged as separate hit with frozen data
  // ============================================
  rapidResults: defineTable({
    hitId: v.string(),
    symbol: v.string(),
    name: v.string(),
    price: v.number(),
    change2min: v.number(),
    floatShares: v.optional(v.number()),
    firstSeen: v.number(),
    hotPrice: v.number(),
    volumeDelta: v.optional(v.number()),
    isHot: v.boolean(),
    meetsHighlightCriteria: v.boolean(),
    hasFreshNews: v.boolean(),
    triggerType: v.optional(v.union(v.literal("rapid"), v.literal("stability"), v.literal("continuation"), v.literal("consolidation"))),
    consolidationLow: v.optional(v.number()),
  })
    .index("by_symbol", ["symbol"])
    .index("by_firstSeen", ["firstSeen"])
    .index("by_hitId", ["hitId"]),

  // ============================================
  // PRICE HISTORY
  // Rolling price/volume snapshots for change calculations
  // ============================================
  priceHistory: defineTable({
    symbol: v.string(),
    price: v.number(),
    volume: v.optional(v.number()),
    recordedAt: v.number(),
    tracker: v.union(v.literal("5min"), v.literal("2min")),
  })
    .index("by_symbol_tracker", ["symbol", "tracker"])
    .index("by_symbol_tracker_time", ["symbol", "tracker", "recordedAt"])
    .index("by_recordedAt", ["recordedAt"])
    .index("by_tracker_recordedAt", ["tracker", "recordedAt"]),

  // ============================================
  // PRICE SNAPSHOTS (split: meta + data)
  // Meta table is lightweight for cleanup queries.
  // Data table holds the large JSON blob separately.
  // ============================================
  priceSnapshotMeta: defineTable({
    tracker: v.union(v.literal("5min"), v.literal("2min")),
    recordedAt: v.number(),
    dataRef: v.id("priceSnapshotData"),
  })
    .index("by_tracker_recordedAt", ["tracker", "recordedAt"]),

  priceSnapshotData: defineTable({
    data: v.string(), // JSON string: {symbol: {p: price, v?: volume}}
  }),

  // ============================================
  // MOMENTUM TRACKING STATE
  // Per-symbol first_seen + hot_price for timer/hot detection
  // ============================================
  momentumTracking: defineTable({
    symbol: v.string(),
    firstSeen: v.number(),
    hotPrice: v.number(),
    lastNotifiedAt: v.optional(v.number()),
    lastNotifiedGapPercent: v.optional(v.number()),
  }).index("by_symbol", ["symbol"]),

  // ============================================
  // RAPID MOVER TRACKING STATE
  // Per-symbol last hot price + trigger time for re-trigger/cooldown
  // ============================================
  rapidTracking: defineTable({
    symbol: v.string(),
    lastHotPrice: v.number(),
    lastTriggerTime: v.number(),
    hitCounter: v.number(),
    lastMinPrice: v.optional(v.number()), // DEPRECATED — kept for backward compat during migration
    consolidationLow: v.optional(v.number()),    // Lowest price since last trigger
    peakSinceTrigger: v.optional(v.number()),     // Highest price since last trigger
    consolidationLockedAt: v.optional(v.number()), // Timestamp when consolidationLow was last lowered
    // Stagnation-based halt detection
    lastSeenPrice: v.optional(v.number()),          // Price on previous scan cycle
    stagnantSince: v.optional(v.number()),           // Timestamp when price first stopped changing
    haltCheckTriggeredAt: v.optional(v.number()),    // When we last triggered an early halt check
    lastNotifiedAt: v.optional(v.number()),            // When we last sent a push notification for this symbol
  }).index("by_symbol", ["symbol"]),

  // ============================================
  // SCAN STATE
  // Orchestration: prevents overlapping scans, tracks progress
  // ============================================
  scanState: defineTable({
    scanType: v.union(v.literal("momentum"), v.literal("rapid")),
    status: v.union(
      v.literal("running"),
      v.literal("completed"),
      v.literal("failed")
    ),
    startedAt: v.number(),
    completedAt: v.optional(v.number()),
    totalBatches: v.number(),
    completedBatches: v.number(),
    totalSymbolsProcessed: v.number(),
    marketMode: v.string(),
    error: v.optional(v.string()),
  })
    .index("by_scanType", ["scanType"])
    .index("by_scanType_status", ["scanType", "status"]),

  // ============================================
  // DEVICE REGISTRATIONS (for push notifications)
  // ============================================
  pushDevices: defineTable({
    deviceId: v.string(),
    expoPushToken: v.string(),
    notificationSettings: v.object({
      momentumNew: v.boolean(),
      momentumHotAgain: v.boolean(),
      rapidNew: v.boolean(),
      rapidHotAgain: v.boolean(),
    }),
    lastRegistered: v.number(),
  })
    .index("by_deviceId", ["deviceId"])
    .index("by_token", ["expoPushToken"]),

  // ============================================
  // NEWS CACHE
  // Cached news articles per symbol (10-min TTL)
  // ============================================
  // ============================================
  // SCANNER SETTINGS
  // Global scanner settings (price universe toggles)
  // ============================================
  scannerSettings: defineTable({
    includePennyStocks: v.boolean(), // Include stocks below $0.50
    includeLargeStocks: v.boolean(), // Include stocks above $50
    lastUpdated: v.number(),
  }),

  // ============================================
  // SHORT INTEREST CACHE
  // Refreshed weekly Mon 2:30 AM ET via cron.
  // FINRA short interest updates bimonthly; ETB/threshold lists update daily.
  // ============================================
  shortInterestCache: defineTable({
    symbol: v.string(),
    easyToBorrow: v.boolean(),
    shortInterest: v.union(v.number(), v.null()),
    shortRatio: v.union(v.number(), v.null()),
    settlementDate: v.optional(v.string()),
    // Reg SHO / Rule 4320 threshold flag — persistent fails-to-deliver
    thresholdSecurity: v.optional(v.boolean()),
    fetchedAt: v.number(),
  })
    .index("by_symbol", ["symbol"]),

  newsCache: defineTable({
    symbol: v.string(),
    articles: v.array(
      v.object({
        headline: v.string(),
        source: v.string(),
        time: v.string(),
        url: v.string(),
        summary: v.string(),
      })
    ),
    hasNews: v.boolean(),
    fetchedAt: v.number(),
  })
    .index("by_symbol", ["symbol"])
    .index("by_fetchedAt", ["fetchedAt"]),

  // ============================================
  // TRADE HALTS (with history)
  // Refreshed every 60 seconds via cron during active hours.
  // Sources: NYSE CSV (primary) + NASDAQ RSS (enrichment)
  // Active halts are upserted; resumed halts are kept for the halt screen.
  // ============================================
  // ============================================
  // LIVE QUOTES (from streaming bridge)
  // Real-time price data pushed by external WebSocket bridge.
  // Scanners prefer this over REST when fresh (< 10s old).
  // ============================================
  liveQuotes: defineTable({
    symbol: v.string(),
    price: v.number(),
    bid: v.optional(v.number()),
    ask: v.optional(v.number()),
    volume: v.number(),
    lastTradeTime: v.number(),
    updatedAt: v.number(),
  })
    .index("by_symbol", ["symbol"])
    .index("by_updatedAt", ["updatedAt"]),

  // NOTE: After deploying, run cleanup.clearAllHalts from the Convex dashboard,
  // then remove the legacy optional fields (haltDate, haltTime) and make the
  // new fields required (haltDateStr, haltTimeStr, haltStartEpoch, missedFetches, status).
  tradeHalts: defineTable({
    symbol: v.string(),
    name: v.string(),
    exchange: v.optional(v.string()),

    // Legacy fields (kept optional for migration — remove after clearing table)
    haltDate: v.optional(v.string()),
    haltTime: v.optional(v.string()),

    // New display strings (optional during migration)
    haltDateStr: v.optional(v.string()),       // Normalized "MM/DD/YYYY"
    haltTimeStr: v.optional(v.string()),       // "HH:MM:SS" (ET)

    // Epoch timestamp (optional during migration)
    haltStartEpoch: v.optional(v.number()),    // UTC epoch ms when halt started

    // Reason
    reasonCode: v.optional(v.string()),
    reasonText: v.string(),

    // Resumption
    resumptionTime: v.optional(v.string()),
    estimatedResumption: v.string(),

    // Lifecycle (optional during migration — old records may have it optional)
    status: v.optional(v.union(v.literal("active"), v.literal("resumed"))),
    missedFetches: v.optional(v.number()),     // Consecutive cron cycles absent from feeds
    resumedAt: v.optional(v.number()),

    // Metadata
    fetchedAt: v.number(),
    source: v.optional(v.string()),            // "NYSE", "NASDAQ", "NYSE+NASDAQ"
  })
    .index("by_symbol_status", ["symbol", "status"])
    .index("by_status", ["status"])
    .index("by_haltStartEpoch", ["haltStartEpoch"]),
});
