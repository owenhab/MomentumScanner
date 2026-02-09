"use node";

/**
 * Push notification handling - actions only (Node.js runtime).
 * Mutations and queries are in notificationsQueries.ts (V8 runtime).
 */

import { action, internalAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { v } from "convex/values";

// ============================================
// SEND NOTIFICATIONS
// ============================================

/**
 * Send a scanner alert to all subscribed devices.
 * Called internally by the scanning engine.
 */
export const sendScannerAlert = internalAction({
  args: {
    scanner: v.union(v.literal("momentum"), v.literal("rapid")),
    alertType: v.union(v.literal("new"), v.literal("hotAgain")),
    symbol: v.string(),
    price: v.number(),
    changePercent: v.number(),
  },
  handler: async (ctx, args) => {
    // Get all registered devices
    const devices = await ctx.runQuery(internal.notificationsQueries.getAllDevices);

    // Filter devices by their notification settings
    const subscribedTokens: string[] = [];

    for (const device of devices) {
      const settings = device.notificationSettings;
      let shouldSend = false;

      if (args.scanner === "momentum") {
        if (args.alertType === "new" && settings.momentumNew) shouldSend = true;
        if (args.alertType === "hotAgain" && settings.momentumHotAgain)
          shouldSend = true;
      } else {
        if (args.alertType === "new" && settings.rapidNew) shouldSend = true;
        if (args.alertType === "hotAgain" && settings.rapidHotAgain)
          shouldSend = true;
      }

      if (shouldSend) {
        subscribedTokens.push(device.expoPushToken);
      }
    }

    if (subscribedTokens.length === 0) return;

    // Build notification - match the same format as local notifications
    let title: string;
    let body: string;

    if (args.alertType === "new") {
      title =
        args.scanner === "momentum"
          ? `🚀 ${args.symbol} Hit Momentum Scanner`
          : `⚡ ${args.symbol} Rapid Mover Detected`;
      body =
        args.scanner === "momentum"
          ? `$${args.price.toFixed(2)} | Gap: ${args.changePercent >= 0 ? "+" : ""}${args.changePercent.toFixed(1)}%`
          : `$${args.price.toFixed(2)} | Move: ${args.changePercent >= 0 ? "+" : ""}${args.changePercent.toFixed(1)}% in 2min`;
    } else {
      // hotAgain
      title =
        args.scanner === "momentum"
          ? `🔥 ${args.symbol} Hot Again!`
          : `🔥 ${args.symbol} Surging Again!`;
      body = `$${args.price.toFixed(2)} | +${args.changePercent.toFixed(1)}% surge`;
    }

    // Send via Expo Push API
    const messages = subscribedTokens.map((token) => ({
      to: token,
      sound: "default" as const,
      title,
      body,
      data: {
        scanner: args.scanner,
        alertType: args.alertType,
        symbol: args.symbol,
        price: args.price,
        changePercent: args.changePercent,
      },
    }));

    // Batch send (Expo allows up to 100 per request)
    for (let i = 0; i < messages.length; i += 100) {
      const batch = messages.slice(i, i + 100);
      try {
        await fetch("https://exp.host/--/api/v2/push/send", {
          method: "POST",
          headers: {
            Accept: "application/json",
            "Accept-Encoding": "gzip, deflate",
            "Content-Type": "application/json",
          },
          body: JSON.stringify(batch),
        });
      } catch (error) {
        console.error("Failed to send push notifications:", error);
      }
    }
  },
});

/**
 * Send a test notification to a specific device.
 */
export const sendTestNotification = action({
  args: { deviceId: v.string() },
  handler: async (ctx, args) => {
    const devices = await ctx.runQuery(internal.notificationsQueries.getAllDevices);
    const device = devices.find((d) => d.deviceId === args.deviceId);

    if (!device) {
      return { success: false, message: "Device not found" };
    }

    try {
      await fetch("https://exp.host/--/api/v2/push/send", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          to: device.expoPushToken,
          sound: "default",
          title: "Test Notification",
          body: "Push notifications are working!",
          data: { test: true },
        }),
      });
      return { success: true, message: "Test notification sent" };
    } catch (error: any) {
      return { success: false, message: error.message };
    }
  },
});
