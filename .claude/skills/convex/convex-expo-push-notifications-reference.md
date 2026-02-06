# Convex Expo Push Notifications Component Reference

A Convex component integrating with Expo's push notification API, enabling mobile push notifications with built-in batching and retry handling.

## Installation

```bash
npm i @convex-dev/expo-push-notifications
```

## Configuration

Create `convex/convex.config.ts`:
```typescript
import { defineApp } from "convex/server";
import pushNotifications from "@convex-dev/expo-push-notifications/convex.config.js";

const app = defineApp();
app.use(pushNotifications);
export default app;
```

## Client Instantiation

```typescript
import { PushNotifications } from "@convex-dev/expo-push-notifications";

const pushNotifications = new PushNotifications(components.pushNotifications);
```

Supports optional generic type parameter for custom identifier types (defaults to `Id<"users">`):
```typescript
export type Email = string & { __isEmail: true };
const pushNotifications = new PushNotifications<Email>(
  components.pushNotifications,
);
```

## Key Methods

### Token Registration
```typescript
export const recordPushNotificationToken = mutation({
  args: { token: v.string() },
  handler: async (ctx, args) => {
    await pushNotifications.recordToken(ctx, {
      userId: args.to,
      pushToken: args.token,
    });
  },
});
```

### Send Notifications
```typescript
export const sendPushNotification = mutation({
  args: { title: v.string(), to: v.string() },
  handler: async (ctx, args) => {
    return pushNotifications.sendPushNotification(ctx, {
      userId: args.to,
      notification: { title: args.title },
    });
  },
});
```

### User Management
- `pausePushNotifications()` — Suspend delivery for a user
- `resumePushNotifications()` — Resume delivery
- `getStatusForUser()` — Check token status and pause state

### Notification Tracking
- `getNotification()` — Query notification delivery status (queryable)
- `getNotificationsForUser()` — Retrieve user's notification history

## Advanced Configuration

### Logging
```typescript
const pushNotifications = new PushNotifications(
  components.pushNotifications,
  { logLevel: "DEBUG" }
);
```

### Lifecycle Management
- `shutdown()` — Graceful shutdown
- `restart()` — Resume operations

## References
- Expo Push Docs: https://docs.expo.dev/push-notifications/overview/
- Convex Setup Guide: https://docs.convex.dev/get-started
