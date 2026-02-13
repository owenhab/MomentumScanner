/**
 * SettingsScreen
 *
 * Settings screen with per-scanner notification toggles,
 * Convex connection status, and account management.
 */

import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  Switch,
  Linking,
} from 'react-native';
import { FontAwesome6 } from '@expo/vector-icons';
import * as SecureStore from 'expo-secure-store';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../App';
import { useNotifications, NotificationSettings } from '../hooks/useNotifications';
import { useScannerSettings } from '../hooks/useScannerSettings';
import { useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';

type SettingsScreenProps = {
  navigation: NativeStackNavigationProp<RootStackParamList, 'Settings'>;
};

export default function SettingsScreen({ navigation }: SettingsScreenProps) {
  const {
    settings,
    updateSetting,
    permissionGranted,
    requestPermission,
    isRegisteredWithBackend,
    retryBackendRegistration,
    sendTestNotification,
  } = useNotifications();

  // Get health status from Convex
  const healthStatus = useQuery(api.health.check);

  // Scanner settings (price universe toggles)
  const {
    settings: scannerSettings,
    togglePennyStocks,
    toggleLargeStocks,
  } = useScannerSettings();

  const handleDisconnect = () => {
    Alert.alert(
      'Disconnect',
      'This will return you to the welcome screen. You can reconnect at any time.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            await SecureStore.deleteItemAsync('tradier_api_key');
            navigation.reset({
              index: 0,
              routes: [{ name: 'Setup' }],
            });
          },
        },
      ]
    );
  };

  const handleEnableNotifications = async () => {
    if (!permissionGranted) {
      await requestPermission();
    }
  };

  const handleTestNotification = async () => {
    if (!isRegisteredWithBackend) {
      Alert.alert(
        'Not Registered',
        'Your device needs to be registered for push notifications first. Make sure you have notification permissions enabled.',
        [{ text: 'OK' }]
      );
      return;
    }

    const success = await sendTestNotification();
    if (success) {
      Alert.alert('Test Sent', 'Check your notifications!');
    } else {
      Alert.alert('Failed', 'Could not send test notification.');
    }
  };

  // Toggle wrapper that handles notification permission check
  const handleToggle = async (key: keyof NotificationSettings, value: boolean) => {
    if (value && !permissionGranted) {
      Alert.alert(
        'Enable Notifications',
        'You need to enable push notifications to receive alerts.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Enable',
            onPress: async () => {
              await requestPermission();
            }
          },
        ]
      );
    } else {
      updateSetting(key, value);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Connection Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Connection</Text>

        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.rowContent}>
              <Text style={styles.rowTitle}>Convex Backend</Text>
              <Text style={[styles.rowSubtitle, { color: healthStatus ? '#4ade80' : '#f87171' }]}>
                {healthStatus ? 'Connected' : 'Connecting...'}
              </Text>
            </View>
            <TouchableOpacity onPress={handleDisconnect} style={styles.actionButton}>
              <Text style={styles.disconnectText}>Disconnect</Text>
            </TouchableOpacity>
          </View>

          {healthStatus && (
            <View style={styles.statsRow}>
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{healthStatus.database_stocks.toLocaleString()}</Text>
                <Text style={styles.statLabel}>Stocks</Text>
              </View>
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{healthStatus.market_mode}</Text>
                <Text style={styles.statLabel}>Market</Text>
              </View>
              <View style={styles.statItem}>
                <Text style={styles.statValue}>{healthStatus.scan_status}</Text>
                <Text style={styles.statLabel}>Scanner</Text>
              </View>
            </View>
          )}
        </View>
      </View>

      {/* Notifications Section */}
      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <Text style={styles.sectionTitle}>Notifications</Text>
          {!permissionGranted && (
            <TouchableOpacity onPress={handleEnableNotifications} style={styles.enableButton}>
              <Text style={styles.enableButtonText}>Enable</Text>
            </TouchableOpacity>
          )}
        </View>

        {!permissionGranted && (
          <View style={styles.permissionBanner}>
            <Text style={styles.permissionIcon}>🔔</Text>
            <Text style={styles.permissionText}>
              Enable notifications to get alerts when stocks hit your scanners
            </Text>
          </View>
        )}

        {/* Push Notification Status */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>📡</Text>
            <Text style={styles.cardTitle}>Background Notifications</Text>
          </View>

          <View style={styles.statusRow}>
            <View style={[
              styles.statusDot,
              isRegisteredWithBackend ? styles.statusDotGreen : styles.statusDotRed
            ]} />
            <Text style={styles.statusText}>
              {isRegisteredWithBackend
                ? 'Registered - notifications work when app is closed'
                : 'Not registered - notifications only work when app is open'
              }
            </Text>
          </View>

          <View style={styles.backendActions}>
            {!isRegisteredWithBackend && (
              <TouchableOpacity
                style={styles.configureButton}
                onPress={retryBackendRegistration}
              >
                <Text style={styles.configureButtonText}>Retry Registration</Text>
              </TouchableOpacity>
            )}

            {isRegisteredWithBackend && (
              <TouchableOpacity
                style={styles.testButton}
                onPress={handleTestNotification}
              >
                <Text style={styles.testButtonText}>Send Test</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Momentum Scanner Notifications */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <FontAwesome6 name="arrow-trend-up" size={18} color="#818CF8" style={styles.cardIcon} />
            <Text style={styles.cardTitle}>Momentum Scanner</Text>
          </View>

          <View style={styles.toggleRow}>
            <View style={styles.toggleContent}>
              <Text style={styles.toggleTitle}>New Stock Alert</Text>
              <Text style={styles.toggleSubtitle}>
                When a stock first hits the momentum scanner
              </Text>
            </View>
            <Switch
              value={settings.momentumNew}
              onValueChange={(value) => handleToggle('momentumNew', value)}
              trackColor={{ false: '#2a2a4a', true: '#4ade80' }}
              thumbColor="#fff"
              disabled={!permissionGranted}
            />
          </View>

          <View style={styles.innerDivider} />

          <View style={styles.toggleRow}>
            <View style={styles.toggleContent}>
              <Text style={styles.toggleTitle}>Hot Again Alert</Text>
              <Text style={styles.toggleSubtitle}>
                When a stock moves +10% from its last "hot" price
              </Text>
            </View>
            <Switch
              value={settings.momentumHotAgain}
              onValueChange={(value) => handleToggle('momentumHotAgain', value)}
              trackColor={{ false: '#2a2a4a', true: '#4ade80' }}
              thumbColor="#fff"
              disabled={!permissionGranted}
            />
          </View>
        </View>

        {/* Rapid Mover Scanner Notifications */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <FontAwesome6 name="bolt-lightning" size={18} color="#FBBF24" style={styles.cardIcon} />
            <Text style={styles.cardTitle}>Rapid Mover Scanner</Text>
          </View>

          <View style={styles.toggleRow}>
            <View style={styles.toggleContent}>
              <Text style={styles.toggleTitle}>New Stock Alert</Text>
              <Text style={styles.toggleSubtitle}>
                When a stock first hits the rapid mover scanner
              </Text>
            </View>
            <Switch
              value={settings.rapidNew}
              onValueChange={(value) => handleToggle('rapidNew', value)}
              trackColor={{ false: '#2a2a4a', true: '#4ade80' }}
              thumbColor="#fff"
              disabled={!permissionGranted}
            />
          </View>

          <View style={styles.innerDivider} />

          <View style={styles.toggleRow}>
            <View style={styles.toggleContent}>
              <Text style={styles.toggleTitle}>Hot Again Alert</Text>
              <Text style={styles.toggleSubtitle}>
                When a rapid mover surges +10% from its last "hot" price
              </Text>
            </View>
            <Switch
              value={settings.rapidHotAgain}
              onValueChange={(value) => handleToggle('rapidHotAgain', value)}
              trackColor={{ false: '#2a2a4a', true: '#4ade80' }}
              thumbColor="#fff"
              disabled={!permissionGranted}
            />
          </View>
        </View>
      </View>

      {/* Symbol Universe Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Symbol Universe</Text>

        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>{"$"}</Text>
            <Text style={styles.cardTitle}>Price Range</Text>
          </View>

          <View style={styles.universeNote}>
            <Text style={styles.universeNoteText}>
              Default range: $0.50 - $50. Stocks that cross into the default range
              during trading (e.g. a $0.40 stock squeezing to $0.60) are automatically
              included.
            </Text>
          </View>

          <View style={styles.toggleRow}>
            <View style={styles.toggleContent}>
              <Text style={styles.toggleTitle}>Penny Stocks</Text>
              <Text style={styles.toggleSubtitle}>
                Include stocks below $0.50
              </Text>
            </View>
            <Switch
              value={scannerSettings.includePennyStocks}
              onValueChange={(value) => togglePennyStocks(value)}
              trackColor={{ false: '#2a2a4a', true: '#4ade80' }}
              thumbColor="#fff"
            />
          </View>

          <View style={styles.innerDivider} />

          <View style={styles.toggleRow}>
            <View style={styles.toggleContent}>
              <Text style={styles.toggleTitle}>Large Cap Stocks</Text>
              <Text style={styles.toggleSubtitle}>
                Include stocks above $50
              </Text>
            </View>
            <Switch
              value={scannerSettings.includeLargeStocks}
              onValueChange={(value) => toggleLargeStocks(value)}
              trackColor={{ false: '#2a2a4a', true: '#4ade80' }}
              thumbColor="#fff"
            />
          </View>
        </View>
      </View>

      {/* Scanner Criteria Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Scanner Criteria</Text>

        {/* Momentum Criteria */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <FontAwesome6 name="arrow-trend-up" size={18} color="#818CF8" style={styles.cardIcon} />
            <Text style={styles.cardTitle}>Momentum Scanner</Text>
          </View>

          <View style={styles.criteriaGrid}>
            <View style={styles.criteriaItem}>
              <Text style={styles.criteriaValue}>20%+</Text>
              <Text style={styles.criteriaLabel}>Gap</Text>
            </View>
            <View style={styles.criteriaItem}>
              <Text style={styles.criteriaValue}>5x+</Text>
              <Text style={styles.criteriaLabel}>Rel Vol</Text>
            </View>
            <View style={styles.criteriaItem}>
              <Text style={styles.criteriaValue}>&lt;10M</Text>
              <Text style={styles.criteriaLabel}>Float</Text>
            </View>
            <View style={styles.criteriaItem}>
              <Text style={styles.criteriaValue}>
                {scannerSettings.includePennyStocks ? '$0+' : '$0.50'}
                -
                {scannerSettings.includeLargeStocks ? 'Any' : '$50'}
              </Text>
              <Text style={styles.criteriaLabel}>Price</Text>
            </View>
          </View>
        </View>

        {/* Rapid Mover Criteria */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <FontAwesome6 name="bolt-lightning" size={18} color="#FBBF24" style={styles.cardIcon} />
            <Text style={styles.cardTitle}>Rapid Mover Scanner</Text>
          </View>

          <View style={styles.criteriaGrid}>
            <View style={styles.criteriaItem}>
              <Text style={styles.criteriaValue}>10%+</Text>
              <Text style={styles.criteriaLabel}>2min Move</Text>
            </View>
            <View style={styles.criteriaItem}>
              <Text style={styles.criteriaValue}>&lt;10M</Text>
              <Text style={styles.criteriaLabel}>Float</Text>
            </View>
            <View style={styles.criteriaItem}>
              <Text style={styles.criteriaValue}>
                {scannerSettings.includePennyStocks ? '$0+' : '$0.50'}
                -
                {scannerSettings.includeLargeStocks ? 'Any' : '$50'}
              </Text>
              <Text style={styles.criteriaLabel}>Price</Text>
            </View>
          </View>
        </View>
      </View>

      {/* Heat Legend */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Heat Indicator Legend</Text>

        <View style={styles.card}>
          <View style={styles.legendGrid}>
            <View style={styles.legendItem}>
              <FontAwesome6 name="fire" size={20} color="#FF2D00" />
              <Text style={styles.legendText}>&lt;1 min</Text>
            </View>
            <View style={styles.legendItem}>
              <FontAwesome6 name="fire-flame-curved" size={18} color="#FF6B00" />
              <Text style={styles.legendText}>1-5 min</Text>
            </View>
            <View style={styles.legendItem}>
              <FontAwesome6 name="fire-flame-simple" size={16} color="#FF9500" />
              <Text style={styles.legendText}>5-10 min</Text>
            </View>
            <View style={styles.legendItem}>
              <FontAwesome6 name="snowflake" size={14} color="#6B7280" />
              <Text style={styles.legendText}>10+ min</Text>
            </View>
          </View>
          <Text style={styles.legendNote}>
            Timer resets when stock moves +10% from its "hot" price
          </Text>
        </View>
      </View>

      {/* About Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>About</Text>

        <View style={styles.card}>
          <TouchableOpacity
            style={styles.linkRow}
            onPress={() => Linking.openURL('https://tradier.com')}
          >
            <Text style={styles.linkText}>Tradier API Documentation</Text>
            <Text style={styles.linkArrow}>→</Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.versionText}>Momentum Scanner v2.0.0 (Convex)</Text>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f0f1a',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  section: {
    marginBottom: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: '#666',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 12,
  },
  enableButton: {
    backgroundColor: '#4ade80',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  enableButtonText: {
    color: '#000',
    fontWeight: '600',
    fontSize: 12,
  },
  permissionBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1a1a2e',
    padding: 12,
    borderRadius: 8,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#4ade8030',
  },
  permissionIcon: {
    fontSize: 20,
    marginRight: 12,
  },
  permissionText: {
    flex: 1,
    color: '#888',
    fontSize: 13,
    lineHeight: 18,
  },
  card: {
    backgroundColor: '#1a1a2e',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#2a2a4a',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a4a',
  },
  cardIcon: {
    fontSize: 18,
    marginRight: 10,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  rowContent: {
    flex: 1,
  },
  rowTitle: {
    fontSize: 15,
    fontWeight: '500',
    color: '#fff',
    marginBottom: 2,
  },
  rowSubtitle: {
    fontSize: 12,
    color: '#4ade80',
  },
  actionButton: {
    padding: 8,
  },
  disconnectText: {
    color: '#f87171',
    fontWeight: '600',
    fontSize: 14,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    marginTop: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#2a2a4a',
  },
  statItem: {
    alignItems: 'center',
  },
  statValue: {
    fontSize: 16,
    fontWeight: '700',
    color: '#4ade80',
    marginBottom: 2,
  },
  statLabel: {
    fontSize: 11,
    color: '#666',
    textTransform: 'uppercase',
  },
  innerDivider: {
    height: 1,
    backgroundColor: '#2a2a4a',
    marginVertical: 12,
    marginHorizontal: -16,
    marginLeft: 0,
    marginRight: 0,
  },
  toggleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  toggleContent: {
    flex: 1,
    marginRight: 12,
  },
  toggleTitle: {
    fontSize: 14,
    fontWeight: '500',
    color: '#fff',
    marginBottom: 2,
  },
  toggleSubtitle: {
    fontSize: 12,
    color: '#666',
    lineHeight: 16,
  },
  // Push notification status styles
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  statusDotGreen: {
    backgroundColor: '#4ade80',
  },
  statusDotRed: {
    backgroundColor: '#f87171',
  },
  statusText: {
    flex: 1,
    fontSize: 13,
    color: '#888',
  },
  backendActions: {
    flexDirection: 'row',
    gap: 8,
  },
  configureButton: {
    flex: 1,
    backgroundColor: '#2a2a4a',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  configureButtonText: {
    color: '#fff',
    fontWeight: '500',
    fontSize: 14,
  },
  testButton: {
    flex: 1,
    backgroundColor: '#4ade80',
    paddingVertical: 10,
    paddingHorizontal: 20,
    borderRadius: 8,
    alignItems: 'center',
  },
  testButtonText: {
    color: '#000',
    fontWeight: '600',
    fontSize: 14,
  },
  // Universe styles
  universeNote: {
    backgroundColor: '#0f0f1a',
    padding: 12,
    borderRadius: 8,
    marginBottom: 16,
  },
  universeNoteText: {
    fontSize: 12,
    color: '#666',
    lineHeight: 18,
  },
  // Criteria styles
  criteriaGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: -8,
  },
  criteriaItem: {
    width: '50%',
    paddingHorizontal: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  criteriaValue: {
    fontSize: 18,
    fontWeight: '700',
    color: '#4ade80',
    marginBottom: 2,
  },
  criteriaLabel: {
    fontSize: 12,
    color: '#666',
  },
  legendGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 12,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '50%',
    paddingVertical: 6,
    gap: 8,
  },
  legendText: {
    fontSize: 13,
    color: '#888',
  },
  legendNote: {
    fontSize: 12,
    color: '#666',
    fontStyle: 'italic',
    textAlign: 'center',
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#2a2a4a',
  },
  linkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  linkText: {
    fontSize: 14,
    color: '#4ade80',
  },
  linkArrow: {
    fontSize: 16,
    color: '#4ade80',
  },
  versionText: {
    textAlign: 'center',
    color: '#444',
    fontSize: 12,
    marginTop: 12,
  },
});
