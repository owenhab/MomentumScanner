"use node";

import { action } from "./_generated/server";
import { v } from "convex/values";
import { TRADIER_BASE_URL } from "./lib/config";

/**
 * Validate a Tradier API key by attempting a simple quote request.
 */
export const validateKey = action({
  args: { apiKey: v.string() },
  returns: v.object({ valid: v.boolean(), message: v.string() }),
  handler: async (_ctx, args) => {
    try {
      const url = `${TRADIER_BASE_URL}/markets/quotes?symbols=AAPL`;
      const response = await fetch(url, {
        headers: {
          Authorization: `Bearer ${args.apiKey}`,
          Accept: "application/json",
        },
      });

      if (response.status === 200) {
        return { valid: true, message: "Tradier API key is valid" };
      } else if (response.status === 401) {
        return { valid: false, message: "Invalid Tradier API key" };
      } else {
        return {
          valid: false,
          message: `Tradier API error: ${response.status}`,
        };
      }
    } catch (error: any) {
      return { valid: false, message: `Connection error: ${error.message}` };
    }
  },
});
