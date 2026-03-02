/**
 * Notification queries and mutations (non-Node.js / V8 runtime).
 * These cannot be in "use node" files.
 */

import { internalQuery, mutation } from "./_generated/server";
import { v } from "convex/values";

// ============================================
// DEVICE REGISTRATION (public mutations)
// ============================================

/**
 * Register a device for push notifications.
 */
export const registerDevice = mutation({
  args: {
    deviceId: v.string(),
    expoPushToken: v.string(),
    notificationSettings: v.object({
      momentumNew: v.boolean(),
      momentumHotAgain: v.boolean(),
      rapidNew: v.boolean(),
      rapidHotAgain: v.boolean(),
    }),
  },
  handler: async (ctx, args) => {
    // Check if device already registered
    const existing = await ctx.db
      .query("pushDevices")
      .withIndex("by_deviceId", (q) => q.eq("deviceId", args.deviceId))
      .unique();

    if (existing) {
      await ctx.db.patch(existing._id, {
        expoPushToken: args.expoPushToken,
        notificationSettings: args.notificationSettings,
        lastRegistered: Date.now(),
      });
    } else {
      await ctx.db.insert("pushDevices", {
        deviceId: args.deviceId,
        expoPushToken: args.expoPushToken,
        notificationSettings: args.notificationSettings,
        lastRegistered: Date.now(),
      });
    }
  },
});

/**
 * Update notification settings for a device.
 */
export const updateSettings = mutation({
  args: {
    deviceId: v.string(),
    notificationSettings: v.object({
      momentumNew: v.boolean(),
      momentumHotAgain: v.boolean(),
      rapidNew: v.boolean(),
      rapidHotAgain: v.boolean(),
    }),
  },
  handler: async (ctx, args) => {
    const device = await ctx.db
      .query("pushDevices")
      .withIndex("by_deviceId", (q) => q.eq("deviceId", args.deviceId))
      .unique();

    if (device) {
      await ctx.db.patch(device._id, {
        notificationSettings: args.notificationSettings,
      });
    }
  },
});

// ============================================
// INTERNAL QUERIES
// ============================================

export const getAllDevices = internalQuery({
  args: {},
  handler: async (ctx) => {
    return await ctx.db.query("pushDevices").collect();
  },
});
