/**
 * useNotifications Hook
 * 
 * Handles both:
 * 1. Local notifications (when app is open) - triggered by ScannerContext
 * 2. Server-side push notifications (when app is closed) - sent by backend
 * 
 * Registers device with backend so notifications work even when app is closed.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Storage keys for notification preferences
const STORAGE_KEYS = {
  MOMENTUM_NEW: 'notifications_momentum_new',
  MOMENTUM_HOT: 'notifications_momentum_hot',
  RAPID_NEW: 'notifications_rapid_new',
  RAPID_HOT: 'notifications_rapid_hot',
  PUSH_TOKEN: 'push_token',
  DEVICE_ID: 'device_id',
  BACKEND_URL: 'backend_url',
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
  const [backendUrl, setBackendUrlState] = useState<string | null>(null);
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

  // Load saved settings, device ID, and backend URL on mount
  useEffect(() => {
    loadSettings();
    loadOrCreateDeviceId();
    loadBackendUrl();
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

  // Register with backend when we have token, device ID, and backend URL
  useEffect(() => {
    if (expoPushToken && deviceId && backendUrl && !hasAttemptedRegistration.current) {
      hasAttemptedRegistration.current = true;
      registerWithBackend();
    }
  }, [expoPushToken, deviceId, backendUrl]);

  // Update backend when settings change (if registered)
  useEffect(() => {
    if (isRegisteredWithBackend && deviceId && backendUrl) {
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

  const loadBackendUrl = async () => {
    try {
      const url = await AsyncStorage.getItem(STORAGE_KEYS.BACKEND_URL);
      if (url) {
        setBackendUrlState(url);
      }
    } catch (error) {
      console.error('Failed to load backend URL:', error);
    }
  };

  // Set the backend URL (call this from your app when you know the URL)
  const setBackendUrl = async (url: string) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.BACKEND_URL, url);
      setBackendUrlState(url);
      // Reset registration flag so we can register with new URL
      hasAttemptedRegistration.current = false;
    } catch (error) {
      console.error('Failed to save backend URL:', error);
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
          projectId: 'your-project-id', // TODO: Replace with your Expo project ID from app.json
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
    if (!expoPushToken || !deviceId || !backendUrl) {
      return;
    }

    try {
      const response = await fetch(`${backendUrl}/register-device`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          expo_push_token: expoPushToken,
          device_id: deviceId,
          notification_settings: {
            momentum_new: settings.momentumNew,
            momentum_hot_again: settings.momentumHotAgain,
            rapid_new: settings.rapidNew,
            rapid_hot_again: settings.rapidHotAgain,
          },
        }),
      });

      if (response.ok) {
        console.log('✅ Registered with backend for push notifications');
        setIsRegisteredWithBackend(true);
      } else {
        console.error('❌ Failed to register with backend:', await response.text());
        setIsRegisteredWithBackend(false);
      }
    } catch (error) {
      console.error('❌ Error registering with backend:', error);
      setIsRegisteredWithBackend(false);
    }
  };

  const updateSettingsOnBackend = async () => {
    if (!deviceId || !backendUrl) {
      return;
    }

    try {
      const response = await fetch(`${backendUrl}/update-notification-settings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          device_id: deviceId,
          notification_settings: {
            momentum_new: settings.momentumNew,
            momentum_hot_again: settings.momentumHotAgain,
            rapid_new: settings.rapidNew,
            rapid_hot_again: settings.rapidHotAgain,
          },
        }),
      });

      if (response.ok) {
        console.log('✅ Updated notification settings on backend');
      } else {
        console.log('Could not update backend settings');
      }
    } catch (error) {
      // Silent fail - backend might not be reachable
      console.log('Could not update backend settings (backend may be offline)');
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
  // (Used when app is open - triggered by ScannerContext)
  // ============================================

  // Send a local notification when a new stock hits a scanner
  const notifyNewStock = useCallback(async (
    scanner: 'momentum' | 'rapid',
    symbol: string,
    price: number,
    changePercent: number
  ) => {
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
  }, [settings.momentumNew, settings.rapidNew, permissionGranted]);

  // Send a local notification when a stock becomes "hot" again
  const notifyHotAgain = useCallback(async (
    scanner: 'momentum' | 'rapid',
    symbol: string,
    price: number,
    previousHotPrice: number
  ) => {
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
  }, [settings.momentumHotAgain, settings.rapidHotAgain, permissionGranted]);

  // Request permission manually (for settings screen)
  const requestPermission = async () => {
    await registerForPushNotifications();
  };

  // Send a test notification via backend
  const sendTestNotification = useCallback(async (type: string = 'rapid_new') => {
    if (!backendUrl) {
      console.log('No backend URL configured');
      return false;
    }

    try {
      const response = await fetch(`${backendUrl}/test-notification?notification_type=${type}`, {
        method: 'POST',
      });
      
      if (response.ok) {
        console.log('✅ Test notification sent');
        return true;
      } else {
        console.error('❌ Failed to send test notification');
        return false;
      }
    } catch (error) {
      console.error('❌ Error sending test notification:', error);
      return false;
    }
  }, [backendUrl]);

  // Manually trigger registration (useful after setting backend URL)
  const retryBackendRegistration = useCallback(() => {
    hasAttemptedRegistration.current = false;
    if (expoPushToken && deviceId && backendUrl) {
      registerWithBackend();
    }
  }, [expoPushToken, deviceId, backendUrl]);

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
    backendUrl,
    setBackendUrl,
    retryBackendRegistration,
    
    // Testing
    sendTestNotification,
  };
}