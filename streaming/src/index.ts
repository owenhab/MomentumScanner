/**
 * Streaming Bridge — Entry Point
 *
 * External Node.js process that connects to Tradier's WebSocket streaming API,
 * validates incoming data through a 4-layer stale filter, and pushes clean
 * real-time quotes to Convex via HTTP actions.
 *
 * Usage: npx tsx src/index.ts
 */

import "dotenv/config";
import { loadConfig } from "./config";
import { SYMBOL_REFRESH_INTERVAL_MS, WARMUP_MS } from "./config";
import { getMarketMode, isWithinActiveHours } from "./marketHours";
import { TradierStream } from "./tradierStream";
import { SymbolStateManager } from "./symbolState";
import { filterTimesale } from "./staleFilter";
import { fetchVolumeBaselines } from "./volumeTracker";
import { ConvexPusher } from "./convexPusher";
import { TimesaleEvent, SummaryEvent, MarketMode } from "./types";

// ============================================
// MAIN
// ============================================

async function main(): Promise<void> {
  const config = loadConfig();
  console.log("[Bridge] Starting streaming bridge...");
  console.log(`[Bridge] Convex URL: ${config.convexUrl}`);

  // Check market hours
  let marketMode = getMarketMode();
  console.log(`[Bridge] Market mode: ${marketMode}`);

  if (!isWithinActiveHours()) {
    console.log("[Bridge] Outside active hours (7 AM - 5 PM ET). Waiting...");
    await waitForActiveHours();
    marketMode = getMarketMode();
  }

  // Fetch streamable symbols from Convex
  let symbols = await fetchStreamableSymbols(config.convexUrl);
  console.log(`[Bridge] Got ${symbols.length} streamable symbols`);

  // DEBUG: Test with known liquid symbols first to confirm WebSocket works
  const TEST_MODE = process.env.STREAM_TEST_MODE === "true";
  if (TEST_MODE) {
    symbols = ["SPY", "AAPL", "TSLA", "AMD", "NVDA"];
    console.log(`[Bridge] TEST MODE: using ${symbols.length} test symbols`);
  }

  if (symbols.length === 0) {
    console.error("[Bridge] No streamable symbols found. Exiting.");
    process.exit(1);
  }

  // Initialize state manager
  const stateManager = new SymbolStateManager();
  stateManager.initSymbols(symbols);

  // Initialize pusher
  const pusher = new ConvexPusher(
    config.convexUrl,
    config.streamingAuthToken,
    () => stateManager.collectDirty()
  );

  // Initialize stream with callbacks
  const stream = new TradierStream(config.tradierApiKey, {
    onTimesale: (event: TimesaleEvent) => {
      handleTimesale(event, stateManager, marketMode);
    },
    onSummary: (event: SummaryEvent) => {
      handleSummary(event, stateManager);
    },
    onConnected: async () => {
      console.log(`[Bridge] Stream connected — ${WARMUP_MS}ms global warmup...`);

      // Fetch volume baselines from REST (runs during warmup window)
      const volumeMap = await fetchVolumeBaselines(symbols, config.tradierApiKey);
      stateManager.setVolumeBaselines(volumeMap);

      // Global warmup: discard all data for WARMUP_MS, then mark all symbols ready at once
      setTimeout(() => {
        stateManager.completeGlobalWarmup();
        console.log(`[Bridge] Global warmup complete — all ${stateManager.trackedCount} symbols ready`);
      }, WARMUP_MS);

      // Start pushing (will only push warmed symbols)
      pusher.start();
    },
    onDisconnected: (reason: string) => {
      console.log(`[Bridge] Stream disconnected: ${reason}`);
      // Reset warmup state — all symbols need re-validation on reconnect
      stateManager.resetWarmup();
    },
  });

  // Connect
  await stream.connect(symbols);

  // Symbol refresh loop
  const symbolRefreshTimer = setInterval(async () => {
    try {
      // Update market mode
      marketMode = getMarketMode();

      // Check if still in active hours
      if (!isWithinActiveHours()) {
        console.log("[Bridge] Active hours ended. Shutting down...");
        cleanup(stream, pusher, symbolRefreshTimer, heartbeatTimer);
        process.exit(0);
      }

      const newSymbols = await fetchStreamableSymbols(config.convexUrl);
      if (newSymbols.length > 0) {
        symbols = newSymbols;
        stateManager.initSymbols(symbols);
        await stream.updateSymbols(symbols);
      }
    } catch (err: any) {
      console.error(`[Bridge] Symbol refresh error: ${err.message}`);
    }
  }, SYMBOL_REFRESH_INTERVAL_MS);

  // Heartbeat log
  const heartbeatTimer = setInterval(() => {
    const stats = pusher.getStats();
    console.log(
      `[Bridge] Heartbeat — tracked: ${stateManager.trackedCount}, ` +
        `warmed: ${stateManager.warmedUpCount}, ` +
        `pushes: ${stats.totalPushes}, ` +
        `symbols pushed: ${stats.totalSymbolsPushed}, ` +
        `mode: ${marketMode}`
    );
  }, 60_000);

  // Graceful shutdown
  const shutdown = () => {
    console.log("[Bridge] Shutting down...");
    cleanup(stream, pusher, symbolRefreshTimer, heartbeatTimer);
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

// ============================================
// EVENT HANDLERS
// ============================================

function handleTimesale(
  event: TimesaleEvent,
  stateManager: SymbolStateManager,
  marketMode: MarketMode
): void {
  const state = stateManager.get(event.symbol);
  if (!state) return; // Not a tracked symbol

  // Run 4-layer stale filter
  const result = filterTimesale(event, state, marketMode);
  if (!result.accepted) {
    return;
  }

  // Handle correction — update price to corrected value
  if (event.correction) {
    state.lastPrice = event.last;
    state.dirty = true;
    return;
  }

  // Update symbol state with validated trade data
  state.lastPrice = event.last;
  state.lastBid = event.bid;
  state.lastAsk = event.ask;
  state.lastTradeTime = parseInt(event.date, 10);
  state.lastSeq = event.seq;
  state.volumeSinceBaseline += event.size;
  state.dirty = true;
}

function handleSummary(event: SummaryEvent, stateManager: SymbolStateManager): void {
  const state = stateManager.get(event.symbol);
  if (!state) return;

  // Summary events provide reliable prevClose and open
  if (event.prevClose > 0) {
    state.prevClose = event.prevClose;

    // Seed lastPrice from prevClose so the tick-jump check (Layer 4)
    // has a baseline even before the first accepted timesale.
    // Without this, the first post-warmup trade has no lastPrice to
    // compare against, allowing bad ticks to slip through.
    if (state.lastPrice === null) {
      state.lastPrice = event.prevClose;
    }
  }
  if (event.open > 0) {
    state.sessionOpen = event.open;
  }
}

// ============================================
// HELPERS
// ============================================

/**
 * Fetch streamable symbols from Convex via the public query.
 */
async function fetchStreamableSymbols(convexUrl: string): Promise<string[]> {
  try {
    // Use Convex's HTTP API to call a query function
    const url = `${convexUrl.replace(/\/$/, "")}/api/query`;
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path: "streaming:getStreamableSymbols",
        args: {},
        format: "json",
      }),
    });

    if (!response.ok) {
      throw new Error(`Query failed: ${response.status}`);
    }

    const data = await response.json();
    // Convex query API returns { value: [...], status: "success" }
    if (data.status === "success" && Array.isArray(data.value)) {
      return data.value;
    }

    throw new Error(`Unexpected response: ${JSON.stringify(data)}`);
  } catch (err: any) {
    console.error(`[Bridge] Failed to fetch streamable symbols: ${err.message}`);
    return [];
  }
}

/**
 * Wait until active hours begin (7 AM - 5 PM ET).
 * Checks every 60 seconds.
 */
async function waitForActiveHours(): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (isWithinActiveHours()) {
        resolve();
      } else {
        setTimeout(check, 60_000);
      }
    };
    check();
  });
}

function cleanup(
  stream: TradierStream,
  pusher: ConvexPusher,
  ...timers: NodeJS.Timeout[]
): void {
  stream.disconnect();
  pusher.stop();
  for (const timer of timers) {
    clearInterval(timer);
  }
}

// Run
main().catch((err) => {
  console.error("[Bridge] Fatal error:", err);
  process.exit(1);
});
