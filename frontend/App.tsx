/**
 * App.tsx
 *
 * Main app entry point with navigation, scanner provider,
 * Convex connection, and notification integration.
 */

import React, { useState, useEffect } from 'react';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { StatusBar } from 'expo-status-bar';
import * as SecureStore from 'expo-secure-store';
import { Text, View } from 'react-native';
import { ConvexProvider, ConvexReactClient } from 'convex/react';

import { ScannerProvider, useScanner } from './context/ScannerContext';
import { useNotifications } from './hooks/useNotifications';
import ConnectionBanner, { ConvexErrorBoundary } from './components/ConnectionBanner';
import SetupScreen from './screens/SetupScreen';
import DashboardScreen from './screens/DashboardScreen';
import MomentumScreen from './screens/MomentumScreen';
import RapidMoverScreen from './screens/RapidMoverScreen';
import SettingsScreen from './screens/SettingsScreen';

// Convex client - connects to deployed backend
const convex = new ConvexReactClient(
  process.env.EXPO_PUBLIC_CONVEX_URL ?? "https://sensible-okapi-998.convex.cloud"
);

// Dark theme for the app
const DarkTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    primary: '#4ade80',
    background: '#0f0f1a',
    card: '#1a1a2e',
    text: '#ffffff',
    border: '#2a2a4a',
    notification: '#4ade80',
  },
};

export type RootStackParamList = {
  Setup: undefined;
  MainTabs: undefined;
  Settings: undefined;
};

export type TabParamList = {
  Dashboard: undefined;
  Momentum: undefined;
  Rapid: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();

// Tab icon component
function TabIcon({ emoji, focused }: { emoji: string; focused: boolean }) {
  return (
    <Text style={{ fontSize: 20, opacity: focused ? 1 : 0.5 }}>
      {emoji}
    </Text>
  );
}

// Main tabs navigator with notification wiring
function MainTabs() {
  const { setNotificationCallbacks } = useScanner();
  const { notifyNewStock, notifyHotAgain } = useNotifications();

  // Wire up notification callbacks to the scanner context
  useEffect(() => {
    setNotificationCallbacks({
      onNewStock: notifyNewStock,
      onHotAgain: notifyHotAgain,
    });
  }, [setNotificationCallbacks, notifyNewStock, notifyHotAgain]);

  return (
    <Tab.Navigator
      screenOptions={{
        tabBarStyle: {
          backgroundColor: '#1a1a2e',
          borderTopColor: '#2a2a4a',
          borderTopWidth: 1,
          height: 60,
          paddingBottom: 8,
          paddingTop: 8,
        },
        tabBarActiveTintColor: '#4ade80',
        tabBarInactiveTintColor: '#666',
        tabBarLabelStyle: {
          fontSize: 11,
          fontWeight: '600',
        },
        headerStyle: {
          backgroundColor: '#1a1a2e',
        },
        headerTintColor: '#fff',
        headerTitleStyle: {
          fontWeight: 'bold',
        },
      }}
    >
      <Tab.Screen
        name="Dashboard"
        component={DashboardScreen}
        options={{
          title: 'Dashboard',
          tabBarIcon: ({ focused }) => <TabIcon emoji="📊" focused={focused} />,
          headerRight: () => (
            <SettingsButton />
          ),
        }}
      />
      <Tab.Screen
        name="Momentum"
        component={MomentumScreen}
        options={{
          title: 'Momentum',
          tabBarIcon: ({ focused }) => <TabIcon emoji="🚀" focused={focused} />,
          headerRight: () => (
            <SettingsButton />
          ),
        }}
      />
      <Tab.Screen
        name="Rapid"
        component={RapidMoverScreen}
        options={{
          title: 'Rapid',
          tabBarIcon: ({ focused }) => <TabIcon emoji="⚡" focused={focused} />,
          headerRight: () => (
            <SettingsButton />
          ),
        }}
      />
    </Tab.Navigator>
  );
}

// Settings button for header
function SettingsButton() {
  const navigation = require('@react-navigation/native').useNavigation();

  return (
    <Text
      style={{ fontSize: 20, marginRight: 16 }}
      onPress={() => navigation.navigate('Settings')}
    >
      ⚙️
    </Text>
  );
}

export default function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [hasApiKey, setHasApiKey] = useState(false);

  useEffect(() => {
    checkApiKey();
  }, []);

  const checkApiKey = async () => {
    try {
      const key = await SecureStore.getItemAsync('tradier_api_key');
      setHasApiKey(!!key);
    } catch (error) {
      console.error('Error checking API key:', error);
    } finally {
      setIsLoading(false);
    }
  };

  if (isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: '#0f0f1a', justifyContent: 'center', alignItems: 'center' }}>
        <Text style={{ color: '#4ade80', fontSize: 24 }}>Loading...</Text>
      </View>
    );
  }

  return (
    <ConvexProvider client={convex}>
      <ConvexErrorBoundary>
        <ScannerProvider>
          <NavigationContainer theme={DarkTheme}>
            <StatusBar style="light" />
            <ConnectionBanner />
            <Stack.Navigator
            initialRouteName={hasApiKey ? 'MainTabs' : 'Setup'}
            screenOptions={{
              headerStyle: {
                backgroundColor: '#1a1a2e',
              },
              headerTintColor: '#fff',
              headerTitleStyle: {
                fontWeight: 'bold',
              },
            }}
          >
            <Stack.Screen
              name="Setup"
              component={SetupScreen}
              options={{
                title: 'Connect Your Account',
                headerShown: false
              }}
            />
            <Stack.Screen
              name="MainTabs"
              component={MainTabs}
              options={{
                headerShown: false,
              }}
            />
            <Stack.Screen
              name="Settings"
              component={SettingsScreen}
              options={{ title: 'Settings' }}
            />
            </Stack.Navigator>
          </NavigationContainer>
        </ScannerProvider>
      </ConvexErrorBoundary>
    </ConvexProvider>
  );
}
