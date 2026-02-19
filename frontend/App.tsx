/**
 * App.tsx
 *
 * Main app entry point with navigation, scanner provider,
 * Convex connection, and notification integration.
 */

import React, { useState, useEffect } from 'react';
import { NavigationContainer, DefaultTheme } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs';
import { StatusBar } from 'expo-status-bar';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as SecureStore from 'expo-secure-store';
import { Text, View, TouchableOpacity, StyleSheet } from 'react-native';
import { FontAwesome6 } from '@expo/vector-icons';
import { ConvexProvider, ConvexReactClient } from 'convex/react';

import { ScannerProvider, useScanner } from './context/ScannerContext';
import { useNotifications } from './hooks/useNotifications';
import ConnectionBanner, { ConvexErrorBoundary } from './components/ConnectionBanner';
import SetupScreen from './screens/SetupScreen';
import DashboardScreen from './screens/DashboardScreen';
import MomentumScreen from './screens/MomentumScreen';
import RapidMoverScreen from './screens/RapidMoverScreen';
import HaltScreen from './screens/HaltScreen';
import SettingsScreen from './screens/SettingsScreen';
import { onTouchStart, onTouchMove, onTouchEnd } from './utils/swipeGuard';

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
  Halts: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createMaterialTopTabNavigator<TabParamList>();

// Header bar shared across all tabs
function TabHeader({ title }: { title: string }) {
  return (
    <View style={styles.header}>
      <View style={{ width: 36 }} />
      <Text style={styles.headerTitle}>{title}</Text>
      <SettingsButton />
    </View>
  );
}

// Stable screen wrapper components (avoids re-creation on every render)
function DashboardTab() {
  return (
    <View
      style={{ flex: 1 }}
      onTouchStart={(e) => onTouchStart(e.nativeEvent.pageX)}
      onTouchMove={(e) => onTouchMove(e.nativeEvent.pageX)}
      onTouchEnd={() => onTouchEnd()}
    >
      <TabHeader title="Dashboard" />
      <DashboardScreen />
    </View>
  );
}

function MomentumTab() {
  return (
    <View
      style={{ flex: 1 }}
      onTouchStart={(e) => onTouchStart(e.nativeEvent.pageX)}
      onTouchMove={(e) => onTouchMove(e.nativeEvent.pageX)}
      onTouchEnd={() => onTouchEnd()}
    >
      <TabHeader title="Momentum" />
      <MomentumScreen />
    </View>
  );
}

function RapidTab() {
  return (
    <View
      style={{ flex: 1 }}
      onTouchStart={(e) => onTouchStart(e.nativeEvent.pageX)}
      onTouchMove={(e) => onTouchMove(e.nativeEvent.pageX)}
      onTouchEnd={() => onTouchEnd()}
    >
      <TabHeader title="Rapid" />
      <RapidMoverScreen />
    </View>
  );
}

function HaltTab() {
  return (
    <View
      style={{ flex: 1 }}
      onTouchStart={(e) => onTouchStart(e.nativeEvent.pageX)}
      onTouchMove={(e) => onTouchMove(e.nativeEvent.pageX)}
      onTouchEnd={() => onTouchEnd()}
    >
      <TabHeader title="Halts" />
      <HaltScreen />
    </View>
  );
}

// Main tabs navigator with notification wiring and swipe support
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
    <View style={{ flex: 1, backgroundColor: '#0f0f1a' }}>
      <Tab.Navigator
        tabBarPosition="bottom"
        screenOptions={{
          swipeEnabled: true,
          lazy: true,
          tabBarStyle: {
            backgroundColor: '#1a1a2e',
            borderTopColor: '#2a2a4a',
            borderTopWidth: 1,
            height: 80,
            paddingBottom: 20,
            paddingTop: 6,
          },
          tabBarActiveTintColor: '#4ade80',
          tabBarInactiveTintColor: '#666',
          tabBarLabelStyle: {
            fontSize: 11,
            fontWeight: '600',
            textTransform: 'none',
          },
          tabBarIndicatorStyle: {
            backgroundColor: '#4ade80',
            height: 2,
            position: 'absolute',
            top: 0,
          },
          tabBarShowIcon: true,
        }}
      >
        <Tab.Screen
          name="Dashboard"
          component={DashboardTab}
          options={{
            title: 'Dashboard',
            tabBarIcon: ({ focused }) => <FontAwesome6 name="chart-column" size={20} color="#4ade80" style={{ opacity: focused ? 1 : 0.5 }} />,
          }}
        />
        <Tab.Screen
          name="Momentum"
          component={MomentumTab}
          options={{
            title: 'Momentum',
            tabBarIcon: ({ focused }) => <FontAwesome6 name="arrow-trend-up" size={20} color="#818CF8" style={{ opacity: focused ? 1 : 0.5 }} />,
          }}
        />
        <Tab.Screen
          name="Rapid"
          component={RapidTab}
          options={{
            title: 'Rapid',
            tabBarIcon: ({ focused }) => <FontAwesome6 name="bolt-lightning" size={20} color="#FBBF24" style={{ opacity: focused ? 1 : 0.5 }} />,
          }}
        />
        <Tab.Screen
          name="Halts"
          component={HaltTab}
          options={{
            title: 'Halts',
            tabBarIcon: ({ focused }) => <FontAwesome6 name="circle-pause" size={20} color="#ef4444" style={{ opacity: focused ? 1 : 0.5 }} />,
          }}
        />
      </Tab.Navigator>
    </View>
  );
}

// Settings button for header
function SettingsButton() {
  const navigation = require('@react-navigation/native').useNavigation();

  return (
    <TouchableOpacity
      style={{ marginRight: 16 }}
      onPress={() => navigation.navigate('Settings')}
    >
      <FontAwesome6 name="gear" size={20} color="#aaa" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  header: {
    backgroundColor: '#1a1a2e',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    paddingTop: 50,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a4a',
  },
  headerTitle: {
    color: '#fff',
    fontSize: 17,
    fontWeight: 'bold',
    textAlign: 'center',
    flex: 1,
  },
});

export default function App() {
  const [isLoading, setIsLoading] = useState(true);
  const [hasApiKey, setHasApiKey] = useState(false);

  useEffect(() => {
    // Unlock all orientations at runtime so iOS doesn't snap back to portrait
    // when a Modal opens (known iOS + React Native behavior on iPhone)
    ScreenOrientation.unlockAsync();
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
