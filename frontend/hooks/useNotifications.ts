/**
 * useNotifications Hook
 *
 * Handles both:
 * 1. Local notifications (when app is open) - triggered by ScannerContext
 * 2. Server-side push notifications (when app is closed) - sent by Convex backend
 *
 * Registers device with Convex so notifications work even when app is closed.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMutation, useAction } from 'convex/react';
import { api } from '../../convex/_generated/api';

// Storage keys for notification preferences
const STORAGE_KEYS = {
  MOMENTUM_NEW: 'notifications_momentum_new',
  MOMENTUM_HOT: 'notifications_momentum_hot',
  RAPID_NEW: 'notifications_rapid_new',
  RAPID_HOT: 'notifications_rapid_hot',
  PUSH_TOKEN: 'push_token',
  DEVICE_ID: 'device_id',
};

// Notification settings type
export type NotificationSettings = {
  momentumNew: boolean;      // Notify when stock first hits momentum scanner
  momentumHotAgain: boolean; // Notify when momentum stock becomes "hot" again
  rapidNew: boolean;         // Notify when stock first hits rapid mover scanner
  rapidHotAgain: boolean;    // Notify when rapid mover becomes "hot" again
};

// Configure how notifications are handled when app is in foreground
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

// Generate a unique device ID
const generateDeviceId = (): string => {
  return 'device_' + Math.random().toString(36).substring(2) + Date.now().toString(36);
};

export function useNotifications() {
  const [expoPushToken, setExpoPushToken] = useState<string | null>(null);
  const [deviceId, setDeviceId] = useState<string | null>(null);
  const [settings, setSettings] = useState<NotificationSettings>({
    momentumNew: true,
    momentumHotAgain: true,
    rapidNew: true,
    rapidHotAgain: true,
  });
  const [permissionGranted, setPermissionGranted] = useState(false);
  const [isRegisteredWithBackend, setIsRegisteredWithBackend] = useState(false);

  const notificationListener = useRef<Notifications.EventSubscription | null>(null);
  const responseListener = useRef<Notifications.EventSubscription | null>(null);

  // Track if we've already tried to register to avoid duplicate calls
  const hasAttemptedRegistration = useRef(false);

  // Convex mutations and actions
  const registerDeviceMutation = useMutation(api.notificationsQueries.registerDevice);
  const updateSettingsMutation = useMutation(api.notificationsQueries.updateSettings);
  const sendTestNotificationAction = useAction(api.notifications.sendTestNotification);

  // Load saved settings and device ID on mount
  useEffect(() => {
    loadSettings();
    loadOrCreateDeviceId();
    registerForPushNotifications();

    // Listen for incoming notifications (when app is in foreground)
    notificationListener.current = Notifications.addNotificationReceivedListener(notification => {
      console.log('📬 Notification received:', notification.request.content.title);
    });

    // Listen for notification taps
    responseListener.current = Notifications.addNotificationResponseReceivedListener(response => {
      console.log('👆 Notification tapped:', response.notification.request.content.data);
      // TODO: Navigate to specific screen based on data
    });

    return () => {
      if (notificationListener.current) {
        notificationListener.current.remove();
      }
      if (responseListener.current) {
        responseListener.current.remove();
      }
    };
  }, []);

  // Register with Convex when we have token and device ID
  useEffect(() => {
    if (expoPushToken && deviceId && !hasAttemptedRegistration.current) {
      hasAttemptedRegistration.current = true;
      registerWithBackend();
    }
  }, [expoPushToken, deviceId]);

  // Update backend when settings change (if registered)
  useEffect(() => {
    if (isRegisteredWithBackend && deviceId) {
      updateSettingsOnBackend();
    }
  }, [settings, isRegisteredWithBackend]);

  const loadOrCreateDeviceId = async () => {
    try {
      let id = await AsyncStorage.getItem(STORAGE_KEYS.DEVICE_ID);
      if (!id) {
        id = generateDeviceId();
        await AsyncStorage.setItem(STORAGE_KEYS.DEVICE_ID, id);
      }
      setDeviceId(id);
    } catch (error) {
      console.error('Failed to load/create device ID:', error);
    }
  };

  const loadSettings = async () => {
    try {
      const [momentumNew, momentumHot, rapidNew, rapidHot] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.MOMENTUM_NEW),
        AsyncStorage.getItem(STORAGE_KEYS.MOMENTUM_HOT),
        AsyncStorage.getItem(STORAGE_KEYS.RAPID_NEW),
        AsyncStorage.getItem(STORAGE_KEYS.RAPID_HOT),
      ]);

      setSettings({
        momentumNew: momentumNew !== 'false',      // Default to true
        momentumHotAgain: momentumHot !== 'false', // Default to true
        rapidNew: rapidNew !== 'false',            // Default to true
        rapidHotAgain: rapidHot !== 'false',       // Default to true
      });
    } catch (error) {
      console.error('Failed to load notification settings:', error);
    }
  };

  const registerForPushNotifications = async () => {
    if (!Device.isDevice) {
      console.log('⚠️ Push notifications require a physical device');
      return;
    }

    try {
      // Check existing permissions
      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;

      // Request permission if not already granted
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }

      if (finalStatus !== 'granted') {
        console.log('❌ Push notification permission not granted');
        setPermissionGranted(false);
        return;
      }

      setPermissionGranted(true);

      // Get Expo push token (needed for server-side push notifications)
      try {
        const tokenData = await Notifications.getExpoPushTokenAsync({
          projectId: '48a7ded9-1aff-410c-9249-e6d481ecc3e1',
        });
        const token = tokenData.data;
        console.log('📱 Expo push token:', token.substring(0, 30) + '...');

        setExpoPushToken(token);
        await AsyncStorage.setItem(STORAGE_KEYS.PUSH_TOKEN, token);
      } catch (tokenError) {
        // Token fetch can fail in Expo Go or without EAS setup
        // This is OK - local notifications still work, just not server-side push
        console.log('⚠️ Could not get push token (expected in Expo Go):', tokenError);
      }

      // Configure Android notification channel
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('scanner-alerts', {
          name: 'Scanner Alerts',
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#FF6B35',
          sound: 'default',
        });
      }
    } catch (error) {
      console.error('Failed to register for push notifications:', error);
    }
  };

  const registerWithBackend = async () => {
    if (!expoPushToken || !deviceId) {
      return;
    }

    try {
      await registerDeviceMutation({
        deviceId,
        expoPushToken,
        notificationSettings: {
          momentumNew: settings.momentumNew,
          momentumHotAgain: settings.momentumHotAgain,
          rapidNew: settings.rapidNew,
          rapidHotAgain: settings.rapidHotAgain,
        },
      });

      console.log('✅ Registered with Convex for push notifications');
      setIsRegisteredWithBackend(true);
    } catch (error) {
      console.error('❌ Error registering with Convex:', error);
      setIsRegisteredWithBackend(false);
    }
  };

  const updateSettingsOnBackend = async () => {
    if (!deviceId) {
      return;
    }

    try {
      await updateSettingsMutation({
        deviceId,
        notificationSettings: {
          momentumNew: settings.momentumNew,
          momentumHotAgain: settings.momentumHotAgain,
          rapidNew: settings.rapidNew,
          rapidHotAgain: settings.rapidHotAgain,
        },
      });

      console.log('✅ Updated notification settings on Convex');
    } catch (error) {
      // Silent fail - Convex might not be reachable
      console.log('Could not update backend settings:', error);
    }
  };

  // Update a specific setting (saves locally and syncs to backend)
  const updateSetting = useCallback(async (
    key: keyof NotificationSettings,
    value: boolean
  ) => {
    const storageKey = {
      momentumNew: STORAGE_KEYS.MOMENTUM_NEW,
      momentumHotAgain: STORAGE_KEYS.MOMENTUM_HOT,
      rapidNew: STORAGE_KEYS.RAPID_NEW,
      rapidHotAgain: STORAGE_KEYS.RAPID_HOT,
    }[key];

    try {
      await AsyncStorage.setItem(storageKey, value.toString());
      setSettings(prev => ({ ...prev, [key]: value }));
      // Backend sync happens automatically via useEffect
    } catch (error) {
      console.error('Failed to save notification setting:', error);
    }
  }, []);

  // ============================================
  // LOCAL NOTIFICATION FUNCTIONS
  // (Fallback when push notifications are NOT registered -
  //  if push is active, Convex backend sends the same alerts
  //  and they'll display via the foreground notification handler)
  // ============================================

  // Send a local notification when a new stock hits a scanner
  const notifyNewStock = useCallback(async (
    scanner: 'momentum' | 'rapid',
    symbol: string,
    price: number,
    changePercent: number
  ) => {
    // Skip local notification if push is registered - Convex will send it
    // and the foreground handler will display it (avoids duplicates)
    if (isRegisteredWithBackend) return;

    // Check if "new stock" notifications are enabled for this scanner
    const isEnabled = scanner === 'momentum'
      ? settings.momentumNew
      : settings.rapidNew;

    if (!isEnabled || !permissionGranted) return;

    const title = scanner === 'momentum'
      ? `🚀 ${symbol} Hit Momentum Scanner`
      : `⚡ ${symbol} Rapid Mover Detected`;

    const body = scanner === 'momentum'
      ? `$${price.toFixed(2)} | Gap: ${changePercent >= 0 ? '+' : ''}${changePercent.toFixed(1)}%`
      : `$${price.toFixed(2)} | Move: ${changePercent >= 0 ? '+' : ''}${changePercent.toFixed(1)}% in 2min`;

    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: true,
        data: { scanner, symbol, price },
      },
      trigger: null, // Immediate notification
    });
  }, [settings.momentumNew, settings.rapidNew, permissionGranted, isRegisteredWithBackend]);

  // Send a local notification when a stock becomes "hot" again
  const notifyHotAgain = useCallback(async (
    scanner: 'momentum' | 'rapid',
    symbol: string,
    price: number,
    previousHotPrice: number
  ) => {
    // Skip local notification if push is registered - Convex will send it
    if (isRegisteredWithBackend) return;

    // Check if "hot again" notifications are enabled for this scanner
    const isEnabled = scanner === 'momentum'
      ? settings.momentumHotAgain
      : settings.rapidHotAgain;

    if (!isEnabled || !permissionGranted) return;

    const percentGain = ((price - previousHotPrice) / previousHotPrice) * 100;

    const title = scanner === 'momentum'
      ? `🔥 ${symbol} Hot Again!`
      : `🔥 ${symbol} Surging Again!`;

    const body = `$${price.toFixed(2)} | +${percentGain.toFixed(1)}% from $${previousHotPrice.toFixed(2)}`;

    await Notifications.scheduleNotificationAsync({
      content: {
        title,
        body,
        sound: true,
        data: { scanner, symbol, price, isHotAgain: true },
      },
      trigger: null,
    });
  }, [settings.momentumHotAgain, settings.rapidHotAgain, permissionGranted, isRegisteredWithBackend]);

  // Request permission manually (for settings screen)
  const requestPermission = async () => {
    await registerForPushNotifications();
  };

  // Send a test notification via Convex backend
  const sendTestNotification = useCallback(async () => {
    if (!deviceId) {
      console.log('No device ID');
      return false;
    }

    try {
      const result = await sendTestNotificationAction({ deviceId });
      if (result.success) {
        console.log('✅ Test notification sent');
        return true;
      } else {
        console.error('❌ Failed to send test notification:', result.message);
        return false;
      }
    } catch (error) {
      console.error('❌ Error sending test notification:', error);
      return false;
    }
  }, [deviceId, sendTestNotificationAction]);

  // Manually trigger registration (useful after permission is granted)
  const retryBackendRegistration = useCallback(() => {
    hasAttemptedRegistration.current = false;
    if (expoPushToken && deviceId) {
      registerWithBackend();
    }
  }, [expoPushToken, deviceId]);

  return {
    // Settings
    settings,
    updateSetting,

    // Permission state
    permissionGranted,
    requestPermission,

    // Token info
    expoPushToken,

    // Local notification triggers (for ScannerContext)
    notifyNewStock,
    notifyHotAgain,

    // Backend registration state
    isRegisteredWithBackend,
    retryBackendRegistration,

    // Testing
    sendTestNotification,
  };
}
