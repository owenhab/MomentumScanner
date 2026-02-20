/**
 * Volume baseline tracker.
 *
 * On startup and each reconnect, fetches cumulative session volume
 * from Tradier REST API for all streamed symbols. This becomes the
 * baseline that timesale trade sizes accumulate on top of.
 *
 * Result: cumulative volume = volumeBaseline + sum(timesale.size)
 * This matches what the REST /markets/quotes endpoint returns.
 */

import { TRADIER_BASE_URL } from "./config";

/**
 * Fetch current cumulative volume for a list of symbols via REST.
 * Returns a map of symbol → volume.
 */
export async function fetchVolumeBaselines(
  symbols: string[],
  apiKey: string
): Promise<Record<string, number>> {
  const result: Record<string, number> = {};

  // Batch by 100 (Tradier limit per request)
  const batches: string[][] = [];
  for (let i = 0; i < symbols.length; i += 100) {
    batches.push(symbols.slice(i, i + 100));
  }

  console.log(`[Volume] Fetching baselines for ${symbols.length} symbols in ${batches.length} batch(es)...`);

  const batchResults = await Promise.all(
    batches.map(async (batch) => {
      try {
        const url = `${TRADIER_BASE_URL}/v1/markets/quotes?symbols=${batch.join(",")}`;
        const response = await fetch(url, {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: "application/json",
          },
        });

        if (!response.ok) {
          console.error(`[Volume] REST batch failed: ${response.status}`);
          return {};
        }

        const data = await response.json();
        const quotes = data.quotes?.quote;
        if (!quotes) return {};

        const quoteArr = Array.isArray(quotes) ? quotes : [quotes];
        const batchResult: Record<string, number> = {};
        for (const q of quoteArr) {
          if (q.symbol && typeof q.volume === "number") {
            batchResult[q.symbol] = q.volume;
          }
        }
        return batchResult;
      } catch (err: any) {
        console.error(`[Volume] REST batch error: ${err.message}`);
        return {};
      }
    })
  );

  for (const batchResult of batchResults) {
    Object.assign(result, batchResult);
  }

  console.log(`[Volume] Got baselines for ${Object.keys(result).length} symbols`);
  return result;
}
