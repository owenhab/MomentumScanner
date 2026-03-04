/**
 * Per-symbol state management.
 * Maintains an in-memory map of all tracked symbols with their current data.
 */

import { SymbolState, QuotePushPayload } from "./types";

export class SymbolStateManager {
  private states = new Map<string, SymbolState>();
  private globalWarmupDone = false;

  /**
   * Initialize or reset state for a set of symbols.
   * Preserves prevClose/sessionOpen from summary events if already received.
   */
  initSymbols(symbols: string[]): void {
    const newSet = new Set(symbols);

    // Remove symbols no longer in the set
    for (const sym of this.states.keys()) {
      if (!newSet.has(sym)) {
        this.states.delete(sym);
      }
    }

    // Add new symbols (keep existing state for symbols already tracked)
    for (const sym of symbols) {
      if (!this.states.has(sym)) {
        const newState = this.createEmpty(sym);
        // If global warmup already passed, new symbols are immediately ready
        if (this.globalWarmupDone) {
          newState.isWarmedUp = true;
        }
        this.states.set(sym, newState);
      }
    }
  }

  /**
   * Mark global warmup as complete — all symbols can now push data.
   * Called once after WARMUP_MS elapses from WebSocket connect.
   *
   * Also seeds lastPrice from prevClose for any symbol that received a
   * summary event during warmup but no accepted timesale yet. This ensures
   * the tick-jump check (Layer 4 in staleFilter) has a baseline for the
   * first post-warmup trade, preventing bad ticks from slipping through.
   */
  completeGlobalWarmup(): void {
    this.globalWarmupDone = true;
    for (const state of this.states.values()) {
      state.isWarmedUp = true;

      // Seed lastPrice from prevClose if no trades were accepted yet
      if (state.lastPrice === null && state.prevClose !== null && state.prevClose > 0) {
        state.lastPrice = state.prevClose;
      }
    }
  }

  /**
   * Reset warmup state for all symbols (called on reconnect).
   */
  resetWarmup(): void {
    this.globalWarmupDone = false;
    for (const state of this.states.values()) {
      state.isWarmedUp = false;
      state.firstTimesaleAt = null;
      // Keep prevClose and sessionOpen — they don't go stale on reconnect
    }
  }

  get(symbol: string): SymbolState | undefined {
    return this.states.get(symbol);
  }

  getAll(): IterableIterator<SymbolState> {
    return this.states.values();
  }

  /**
   * Get all dirty (updated since last push) symbols as push payloads.
   * Clears dirty flags after collecting.
   */
  collectDirty(): QuotePushPayload[] {
    const payloads: QuotePushPayload[] = [];

    for (const state of this.states.values()) {
      if (state.dirty && state.isWarmedUp && state.lastPrice !== null) {
        payloads.push({
          symbol: state.symbol,
          price: state.lastPrice,
          bid: state.lastBid,
          ask: state.lastAsk,
          volume: state.volumeBaseline + state.volumeSinceBaseline,
          lastTradeTime: state.lastTradeTime,
        });
        state.dirty = false;
      }
    }

    return payloads;
  }

  /**
   * Set volume baselines from REST API data (called during warmup/reconnect).
   */
  setVolumeBaselines(volumeMap: Record<string, number>): void {
    for (const [symbol, volume] of Object.entries(volumeMap)) {
      const state = this.states.get(symbol);
      if (state) {
        state.volumeBaseline = volume;
        state.volumeSinceBaseline = 0;
      }
    }
  }

  get trackedCount(): number {
    return this.states.size;
  }

  get warmedUpCount(): number {
    let count = 0;
    for (const state of this.states.values()) {
      if (state.isWarmedUp) count++;
    }
    return count;
  }

  private createEmpty(symbol: string): SymbolState {
    return {
      symbol,
      prevClose: null,
      sessionOpen: null,
      lastPrice: null,
      lastBid: null,
      lastAsk: null,
      lastTradeTime: 0,
      lastSeq: 0,
      volumeBaseline: 0,
      volumeSinceBaseline: 0,
      isWarmedUp: false,
      firstTimesaleAt: null,
      dirty: false,
    };
  }
}
