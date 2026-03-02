/**
 * Convex HTTP push client.
 *
 * Batches dirty symbol updates and pushes them to the Convex HTTP
 * endpoint (POST /streaming/quotes) at regular intervals.
 */

import { QuotePushPayload } from "./types";
import { MAX_SYMBOLS_PER_PUSH, PUSH_INTERVAL_MS } from "./config";

export class ConvexPusher {
  private convexUrl: string;
  private authToken: string;
  private pushTimer: NodeJS.Timeout | null = null;
  private collectDirty: () => QuotePushPayload[];
  private inFlight = false;

  // Stats
  private totalPushes = 0;
  private totalSymbolsPushed = 0;
  private lastPushAt = 0;

  constructor(
    convexUrl: string,
    authToken: string,
    collectDirty: () => QuotePushPayload[]
  ) {
    this.convexUrl = convexUrl;
    this.authToken = authToken;
    this.collectDirty = collectDirty;
  }

  /**
   * Start the push loop.
   */
  start(): void {
    if (this.pushTimer) return;
    this.pushTimer = setInterval(() => this.pushCycle(), PUSH_INTERVAL_MS);
    console.log(`[Pusher] Started (interval: ${PUSH_INTERVAL_MS}ms)`);
  }

  /**
   * Stop the push loop.
   */
  stop(): void {
    if (this.pushTimer) {
      clearInterval(this.pushTimer);
      this.pushTimer = null;
    }
  }

  getStats() {
    return {
      totalPushes: this.totalPushes,
      totalSymbolsPushed: this.totalSymbolsPushed,
      lastPushAt: this.lastPushAt,
    };
  }

  private async pushCycle(): Promise<void> {
    // Prevent overlapping pushes — previous cycle still running
    if (this.inFlight) {
      console.warn(`[Pusher] Skipped cycle — previous push still in flight`);
      return;
    }

    const payloads = this.collectDirty();
    if (payloads.length === 0) return;

    this.inFlight = true;

    try {
      // Split into chunks of MAX_SYMBOLS_PER_PUSH
      for (let i = 0; i < payloads.length; i += MAX_SYMBOLS_PER_PUSH) {
        const chunk = payloads.slice(i, i + MAX_SYMBOLS_PER_PUSH);
        await this.pushBatch(chunk);
      }

      this.totalPushes++;
      this.totalSymbolsPushed += payloads.length;
      this.lastPushAt = Date.now();
    } catch (err: any) {
      console.error(`[Pusher] Push cycle error: ${err.message}`);
    } finally {
      this.inFlight = false;
    }
  }

  private async pushBatch(quotes: QuotePushPayload[]): Promise<void> {
    // Convex HTTP actions are served from .convex.site, not .convex.cloud
    const siteUrl = this.convexUrl.replace(".convex.cloud", ".convex.site");
    const url = `${siteUrl.replace(/\/$/, "")}/streaming/quotes`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.authToken}`,
      },
      body: JSON.stringify({ quotes }),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Push failed: ${response.status} ${text}`);
    }
  }
}
