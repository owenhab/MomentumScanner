/**
 * SettingsScreen
 * 
 * Settings screen with per-scanner notification toggles,
 * backend connection status, and account management.
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  Switch,
  Linking,
  TextInput,
} from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../App';
import { useNotifications, NotificationSettings } from '../hooks/useNotifications';

type SettingsScreenProps = {
  navigation: NativeStackNavigationProp<RootStackParamList, 'Settings'>;
};

export default function SettingsScreen({ navigation }: SettingsScreenProps) {
  const [hasFinnhubKey, setHasFinnhubKey] = useState(false);
  const [showBackendInput, setShowBackendInput] = useState(false);
  const [backendInput, setBackendInput] = useState('');
  
  const { 
    settings, 
    updateSetting, 
    permissionGranted, 
    requestPermission,
    isRegisteredWithBackend,
    backendUrl,
    setBackendUrl,
    retryBackendRegistration,
    sendTestNotification,
  } = useNotifications();

  useEffect(() => {
    checkFinnhubKey();
  }, []);

  useEffect(() => {
    if (backendUrl) {
      setBackendInput(backendUrl);
    }
  }, [backendUrl]);

  const checkFinnhubKey = async () => {
    const key = await SecureStore.getItemAsync('finnhub_api_key');
    setHasFinnhubKey(!!key);
  };

  const handleDisconnect = () => {
    Alert.alert(
      'Disconnect Account',
      'This will remove your API keys from this device. You can reconnect at any time.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Disconnect',
          style: 'destructive',
          onPress: async () => {
            await SecureStore.deleteItemAsync('tradier_api_key');
            await SecureStore.deleteItemAsync('finnhub_api_key');
            navigation.reset({
              index: 0,
              routes: [{ name: 'Setup' }],
            });
          },
        },
      ]
    );
  };

  const handleRemoveFinnhub = () => {
    Alert.alert(
      'Remove Finnhub Key',
      'This will disable news headlines on scanner alerts.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            await SecureStore.deleteItemAsync('finnhub_api_key');
            setHasFinnhubKey(false);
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

  const handleSaveBackendUrl = async () => {
    if (backendInput.trim()) {
      // Ensure URL has protocol
      let url = backendInput.trim();
      if (!url.startsWith('http://') && !url.startsWith('https://')) {
        url = 'http://' + url;
      }
      await setBackendUrl(url);
      setShowBackendInput(false);
      
      // Try to register with the new URL
      setTimeout(() => {
        retryBackendRegistration();
      }, 500);
    }
  };

  const handleTestNotification = async () => {
    if (!isRegisteredWithBackend) {
      Alert.alert(
        'Not Connected',
        'You need to connect to a backend server first to test push notifications.',
        [{ text: 'OK' }]
      );
      return;
    }

    const success = await sendTestNotification('rapid_new');
    if (success) {
      Alert.alert('Test Sent', 'Check your notifications!');
    } else {
      Alert.alert('Failed', 'Could not send test notification. Check backend connection.');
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
      {/* Account Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Account</Text>
        
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.rowContent}>
              <Text style={styles.rowTitle}>Tradier API</Text>
              <Text style={styles.rowSubtitle}>Connected ✓</Text>
            </View>
            <TouchableOpacity onPress={handleDisconnect} style={styles.actionButton}>
              <Text style={styles.disconnectText}>Disconnect</Text>
            </TouchableOpacity>
          </View>
          
          <View style={styles.divider} />
          
          <View style={styles.row}>
            <View style={styles.rowContent}>
              <Text style={styles.rowTitle}>Finnhub API</Text>
              <Text style={styles.rowSubtitle}>
                {hasFinnhubKey ? 'Connected ✓ (News enabled)' : 'Not connected (Optional)'}
              </Text>
            </View>
            {hasFinnhubKey && (
              <TouchableOpacity onPress={handleRemoveFinnhub} style={styles.actionButton}>
                <Text style={styles.removeText}>Remove</Text>
              </TouchableOpacity>
            )}
          </View>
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

        {/* Backend Connection Status */}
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
                ? 'Connected - notifications work when app is closed'
                : 'Not connected - notifications only work when app is open'
              }
            </Text>
          </View>

          {showBackendInput ? (
            <View style={styles.inputContainer}>
              <TextInput
                style={styles.textInput}
                value={backendInput}
                onChangeText={setBackendInput}
                placeholder="http://192.168.1.100:8000"
                placeholderTextColor="#666"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <View style={styles.inputButtons}>
                <TouchableOpacity 
                  style={styles.cancelButton}
                  onPress={() => setShowBackendInput(false)}
                >
                  <Text style={styles.cancelButtonText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity 
                  style={styles.saveButton}
                  onPress={handleSaveBackendUrl}
                >
                  <Text style={styles.saveButtonText}>Save</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.backendActions}>
              <TouchableOpacity 
                style={styles.configureButton}
                onPress={() => setShowBackendInput(true)}
              >
                <Text style={styles.configureButtonText}>
                  {backendUrl ? 'Change Server' : 'Configure Server'}
                </Text>
              </TouchableOpacity>
              
              {isRegisteredWithBackend && (
                <TouchableOpacity 
                  style={styles.testButton}
                  onPress={handleTestNotification}
                >
                  <Text style={styles.testButtonText}>Test</Text>
                </TouchableOpacity>
              )}
            </View>
          )}

          {backendUrl && !showBackendInput && (
            <Text style={styles.serverUrl}>Server: {backendUrl}</Text>
          )}
        </View>
        
        {/* Momentum Scanner Notifications */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>🚀</Text>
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
            <Text style={styles.cardIcon}>⚡</Text>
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

      {/* Scanner Criteria Section */}
      <View style={styles.section}>
        <Text style={styles.sectionTitle}>Scanner Criteria</Text>
        
        {/* Momentum Criteria */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>🚀</Text>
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
              <Text style={styles.criteriaValue}>$0.50-$50</Text>
              <Text style={styles.criteriaLabel}>Price</Text>
            </View>
          </View>
        </View>
        
        {/* Rapid Mover Criteria */}
        <View style={styles.card}>
          <View style={styles.cardHeader}>
            <Text style={styles.cardIcon}>⚡</Text>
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
              <Text style={styles.criteriaValue}>$0.50-$50</Text>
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
              <Text style={styles.legendEmoji}>🔥</Text>
              <Text style={styles.legendText}>&lt;1 min</Text>
            </View>
            <View style={styles.legendItem}>
              <Text style={styles.legendEmoji}>🔴</Text>
              <Text style={styles.legendText}>1-3 min</Text>
            </View>
            <View style={styles.legendItem}>
              <Text style={styles.legendEmoji}>🟠</Text>
              <Text style={styles.legendText}>3-5 min</Text>
            </View>
            <View style={styles.legendItem}>
              <Text style={styles.legendEmoji}>🟡</Text>
              <Text style={styles.legendText}>5-10 min</Text>
            </View>
            <View style={styles.legendItem}>
              <Text style={styles.legendEmoji}>⚪</Text>
              <Text style={styles.legendText}>10-20 min</Text>
            </View>
            <View style={styles.legendItem}>
              <Text style={styles.legendEmoji}>🔵</Text>
              <Text style={styles.legendText}>20-30 min</Text>
            </View>
            <View style={styles.legendItem}>
              <Text style={styles.legendEmoji}>❄️</Text>
              <Text style={styles.legendText}>30+ min</Text>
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
          
          <View style={styles.divider} />
          
          <TouchableOpacity 
            style={styles.linkRow}
            onPress={() => Linking.openURL('https://finnhub.io')}
          >
            <Text style={styles.linkText}>Finnhub API Documentation</Text>
            <Text style={styles.linkArrow}>→</Text>
          </TouchableOpacity>
        </View>
        
        <Text style={styles.versionText}>Momentum Scanner v1.2.0</Text>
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
    color: '#666',
  },
  actionButton: {
    padding: 8,
  },
  disconnectText: {
    color: '#f87171',
    fontWeight: '600',
    fontSize: 14,
  },
  removeText: {
    color: '#fbbf24',
    fontWeight: '600',
    fontSize: 14,
  },
  divider: {
    height: 1,
    backgroundColor: '#2a2a4a',
    marginVertical: 12,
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
  // Backend connection styles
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
  serverUrl: {
    fontSize: 11,
    color: '#666',
    marginTop: 8,
  },
  inputContainer: {
    marginTop: 8,
  },
  textInput: {
    backgroundColor: '#0f0f1a',
    borderWidth: 1,
    borderColor: '#2a2a4a',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#fff',
    fontSize: 14,
    marginBottom: 8,
  },
  inputButtons: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
  },
  cancelButton: {
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  cancelButtonText: {
    color: '#888',
    fontWeight: '500',
  },
  saveButton: {
    backgroundColor: '#4ade80',
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 6,
  },
  saveButtonText: {
    color: '#000',
    fontWeight: '600',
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
  },
  legendEmoji: {
    fontSize: 16,
    marginRight: 8,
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