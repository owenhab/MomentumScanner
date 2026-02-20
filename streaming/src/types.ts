/**
 * Shared type definitions for the streaming bridge.
 */

// ============================================
// TRADIER STREAMING EVENT TYPES
// ============================================

export interface TimesaleEvent {
  type: "timesale";
  symbol: string;
  exch: string;
  bid: number;
  ask: number;
  last: number;
  size: number;
  date: string; // epoch ms as string
  seq: number;
  flag: string;
  cancel: boolean;
  correction: boolean;
  session: string; // "normal", "premarket", "postmarket", etc.
}

export interface SummaryEvent {
  type: "summary";
  symbol: string;
  open: number;
  high: number;
  low: number;
  prevClose: number;
}

export type StreamEvent = TimesaleEvent | SummaryEvent;

// ============================================
// BRIDGE INTERNAL TYPES
// ============================================

export interface SymbolState {
  symbol: string;

  // From summary events
  prevClose: number | null;
  sessionOpen: number | null;

  // From timesale events (validated)
  lastPrice: number | null;
  lastBid: number | null;
  lastAsk: number | null;
  lastTradeTime: number; // epoch ms
  lastSeq: number;

  // Volume tracking (REST baseline + accumulated trades)
  volumeBaseline: number;
  volumeSinceBaseline: number;

  // Warmup state
  isWarmedUp: boolean;
  firstTimesaleAt: number | null;

  // Dirty flag — true if updated since last push
  dirty: boolean;
}

export type MarketMode = "premarket" | "market" | "afterhours" | "closed";

export interface QuotePushPayload {
  symbol: string;
  price: number;
  bid: number | null;
  ask: number | null;
  volume: number;
  lastTradeTime: number;
}

export interface BridgeConfig {
  tradierApiKey: string;
  convexUrl: string;
  streamingAuthToken: string;
}
