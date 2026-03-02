/**
 * Tradier WebSocket streaming connection manager.
 *
 * Handles:
 * - Session creation (POST /v1/markets/events/session)
 * - WebSocket connection lifecycle
 * - Event parsing and routing
 * - Reconnection with exponential backoff
 */

import WebSocket from "ws";
import {
  TRADIER_BASE_URL,
  RECONNECT_INITIAL_MS,
  RECONNECT_MULTIPLIER,
  RECONNECT_MAX_MS,
} from "./config";
import { TimesaleEvent, SummaryEvent, StreamEvent } from "./types";

export interface StreamCallbacks {
  onTimesale: (event: TimesaleEvent) => void;
  onSummary: (event: SummaryEvent) => void;
  onConnected: () => void;
  onDisconnected: (reason: string) => void;
}

export class TradierStream {
  private ws: WebSocket | null = null;
  private sessionId: string | null = null;
  private streamUrl: string | null = null;
  private symbols: string[] = [];
  private apiKey: string;
  private callbacks: StreamCallbacks;
  private reconnectDelay = RECONNECT_INITIAL_MS;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private shouldReconnect = true;
  private isConnected = false;
  private messageLoggedOnce = false;

  constructor(apiKey: string, callbacks: StreamCallbacks) {
    this.apiKey = apiKey;
    this.callbacks = callbacks;
  }

  /**
   * Create a Tradier streaming session and connect the WebSocket.
   */
  async connect(symbols: string[]): Promise<void> {
    this.symbols = symbols;
    this.shouldReconnect = true;

    await this.createSessionAndConnect();
  }

  /**
   * Update the symbol subscription without reconnecting.
   * Tradier doesn't support updating filters mid-stream,
   * so this requires a full reconnect.
   */
  async updateSymbols(symbols: string[]): Promise<void> {
    const oldSet = new Set(this.symbols);
    const newSet = new Set(symbols);

    // Check if symbol sets are different
    if (oldSet.size === newSet.size && symbols.every((s) => oldSet.has(s))) {
      return; // No change
    }

    console.log(`[Stream] Symbol set changed: ${this.symbols.length} → ${symbols.length}`);
    this.symbols = symbols;

    // Must reconnect to change subscription
    if (this.ws) {
      this.ws.close();
    }
  }

  /**
   * Gracefully disconnect and stop reconnection.
   */
  disconnect(): void {
    this.shouldReconnect = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.isConnected = false;
  }

  get connected(): boolean {
    return this.isConnected;
  }

  // ============================================
  // PRIVATE
  // ============================================

  private async createSessionAndConnect(): Promise<void> {
    try {
      // Step 1: Create streaming session
      console.log("[Stream] Creating Tradier streaming session...");
      const response = await fetch(`${TRADIER_BASE_URL}/v1/markets/events/session`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          Accept: "application/json",
        },
      });

      if (!response.ok) {
        throw new Error(`Session creation failed: ${response.status} ${response.statusText}`);
      }

      const data = await response.json();
      this.sessionId = data.stream?.sessionid;

      if (!this.sessionId) {
        throw new Error(`Invalid session response: ${JSON.stringify(data)}`);
      }

      // The session endpoint returns an HTTP streaming URL (https://stream.tradier.com/...)
      // but we need the WebSocket endpoint instead
      this.streamUrl = "wss://ws.tradier.com/v1/markets/events";

      console.log(`[Stream] Session created (id: ${this.sessionId.slice(0, 8)}...)`);

      // Step 2: Connect WebSocket
      this.connectWebSocket();
    } catch (err: any) {
      console.error(`[Stream] Session/connect error: ${err.message}`);
      this.scheduleReconnect();
    }
  }

  private connectWebSocket(): void {
    if (!this.streamUrl) return;

    this.ws = new WebSocket(this.streamUrl);

    this.ws.on("open", () => {
      console.log(`[Stream] WebSocket connected. Subscribing to ${this.symbols.length} symbols...`);
      this.isConnected = true;
      this.reconnectDelay = RECONNECT_INITIAL_MS; // Reset backoff on success

      // Send subscription message
      const subscribeMsg = JSON.stringify({
        symbols: this.symbols,
        sessionid: this.sessionId,
        filter: ["timesale", "summary"],
        linebreak: true,
      });
      console.log(`[Stream] Payload size: ${subscribeMsg.length} bytes`);
      this.ws!.send(subscribeMsg);
      console.log(`[Stream] Subscription sent (${this.symbols.length} symbols, first 3: ${this.symbols.slice(0, 3).join(",")})`);

      this.callbacks.onConnected();
    });

    this.ws.on("message", (data: WebSocket.Data) => {
      const str = data.toString();
      if (!this.messageLoggedOnce) {
        console.log(`[Stream] First raw message (${str.length} bytes): ${str.slice(0, 300)}`);
        this.messageLoggedOnce = true;
      }
      this.handleMessage(str);
    });

    this.ws.on("close", (code, reason) => {
      const reasonStr = reason?.toString() || `code ${code}`;
      console.log(`[Stream] WebSocket closed: ${reasonStr}`);
      this.isConnected = false;
      this.callbacks.onDisconnected(reasonStr);

      if (this.shouldReconnect) {
        this.scheduleReconnect();
      }
    });

    this.ws.on("error", (err) => {
      console.error(`[Stream] WebSocket error: ${err.message}`);
      // 'close' event will fire after 'error', triggering reconnect
    });
  }

  private handleMessage(raw: string): void {
    // Tradier can send multiple JSON objects per message, newline-delimited
    const lines = raw.split("\n").filter((l) => l.trim());

    for (const line of lines) {
      try {
        const event = JSON.parse(line);

        if (event.type === "timesale") {
          // Tradier sends all values as strings — parse to proper types
          this.callbacks.onTimesale({
            type: "timesale",
            symbol: event.symbol,
            exch: event.exch || "",
            bid: parseFloat(event.bid) || 0,
            ask: parseFloat(event.ask) || 0,
            last: parseFloat(event.last) || 0,
            size: parseInt(event.size, 10) || 0,
            date: event.date, // kept as string, parseInt'd in staleFilter
            seq: parseInt(event.seq, 10) || 0,
            flag: event.flag || "",
            cancel: event.cancel === true || event.cancel === "true",
            correction: event.correction === true || event.correction === "true",
            session: event.session || "normal",
          });
        } else if (event.type === "summary") {
          this.callbacks.onSummary({
            type: "summary",
            symbol: event.symbol,
            open: parseFloat(event.open) || 0,
            high: parseFloat(event.high) || 0,
            low: parseFloat(event.low) || 0,
            prevClose: parseFloat(event.prevClose) || 0,
          });
        } else {
          // Log ALL other messages — errors, acks, unknown event types
          console.log(`[Stream] Received: ${JSON.stringify(event).slice(0, 300)}`);
        }
      } catch {
        // Log unparseable messages (don't silently swallow)
        console.log(`[Stream] Non-JSON message: ${line.slice(0, 300)}`);
      }
    }
  }

  private scheduleReconnect(): void {
    if (!this.shouldReconnect) return;

    console.log(`[Stream] Reconnecting in ${this.reconnectDelay}ms...`);
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      // Increase backoff for next attempt
      this.reconnectDelay = Math.min(
        this.reconnectDelay * RECONNECT_MULTIPLIER,
        RECONNECT_MAX_MS
      );
      await this.createSessionAndConnect();
    }, this.reconnectDelay);
  }
}
