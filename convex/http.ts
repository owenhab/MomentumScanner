/**
 * HTTP endpoints for external services.
 * Currently handles streaming bridge quote ingestion.
 *
 * NOTE: http.ts CANNOT use "use node" directive.
 * process.env works here without "use node".
 */

import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";

const http = httpRouter();

// ============================================
// STREAMING BRIDGE: Quote Ingestion
// ============================================

http.route({
  path: "/streaming/quotes",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    // Validate auth token
    const authHeader = request.headers.get("Authorization");
    const expectedToken = process.env.STREAMING_AUTH_TOKEN;
    if (!expectedToken || authHeader !== `Bearer ${expectedToken}`) {
      return new Response("Unauthorized", { status: 401 });
    }

    try {
      const body = await request.json();

      if (!body.quotes || !Array.isArray(body.quotes)) {
        return new Response("Bad Request: missing quotes array", { status: 400 });
      }

      // Upsert live quotes into the database
      await ctx.runMutation(internal.streaming.upsertLiveQuotes, {
        quotes: body.quotes,
      });

      // Run scanner evaluation on the same batch for instant frontend updates
      await ctx.runMutation(internal.streamingScanner.evaluateStreamingBatch, {
        quotes: body.quotes,
      });

      return new Response("OK", { status: 200 });
    } catch (e: any) {
      console.error("Streaming quotes ingestion error:", e);
      return new Response(`Internal Error: ${e.message}`, { status: 500 });
    }
  }),
});

export default http;
