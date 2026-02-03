import React from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useScanner, RapidMoverResult } from '../context/ScannerContext';
import { RootStackParamList } from '../App';

export default function RapidMoverScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {
    rapidResults,
    rapidLoading,
    rapidLastUpdate,
    rapidError,
    refreshRapid,
  } = useScanner();

  const getHeatEmoji = (item: RapidMoverResult): string => {
    // If is_hot flag is set, always show fire emoji
    if (item.is_hot) return '🔥';
    
    const seconds = item.seconds_on_list;
    if (seconds < 60) return '🔥';
    if (seconds < 180) return '🔴';
    if (seconds < 300) return '🟠';
    if (seconds < 600) return '🟡';
    return '⚪';  // 10 min max now
  };

  const formatFloat = (shares: number | null): string => {
    if (shares === null || shares === undefined) return 'N/A';
    if (shares >= 1000000) return `${(shares / 1000000).toFixed(1)}M`;
    return `${(shares / 1000).toFixed(0)}K`;
  };

  const formatAge = (seconds: number): string => {
    if (seconds < 60) return `${Math.floor(seconds)}s`;
    if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${Math.floor(seconds % 60)}s`;
    return `${Math.floor(seconds / 3600)}h${Math.floor((seconds % 3600) / 60)}m`;
  };

  const formatTriggerTime = (isoString: string): string => {
    // Parse the ISO string and format as HH:MM:SS
    const date = new Date(isoString);
    return date.toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
  };

  const renderStockItem = ({ item }: { item: RapidMoverResult }) => (
    <View style={[
      styles.stockCard,
      item.is_hot && styles.stockCardHot
    ]}>
      <View style={styles.stockHeader}>
        <View style={styles.symbolContainer}>
          <Text style={styles.heatEmoji}>{getHeatEmoji(item)}</Text>
          <View>
            <Text style={styles.symbol}>{item.symbol}</Text>
            <Text style={styles.stockName} numberOfLines={1}>{item.name}</Text>
          </View>
        </View>
        <View style={styles.priceContainer}>
          <Text style={styles.price}>${item.price.toFixed(2)}</Text>
          <Text style={[
            styles.change2min,
            item.change_2min >= 0 ? styles.positive : styles.negative
          ]}>
            {item.change_2min >= 0 ? '↑' : '↓'} {Math.abs(item.change_2min).toFixed(1)}%
          </Text>
        </View>
      </View>
      
      <View style={styles.stockStats}>
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>Triggered</Text>
          <Text style={[styles.statValue, styles.triggerTime]}>
            {formatTriggerTime(item.first_seen)}
          </Text>
        </View>
        
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>2min Δ</Text>
          <Text style={[
            styles.statValue,
            item.change_2min >= 0 ? styles.positive : styles.negative
          ]}>
            {item.change_2min >= 0 ? '+' : ''}{item.change_2min.toFixed(1)}%
          </Text>
        </View>
        
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>Float</Text>
          <Text style={styles.statValue}>{formatFloat(item.float_shares)}</Text>
        </View>

        <View style={styles.statItem}>
          <Text style={styles.statLabel}>Age</Text>
          <Text style={styles.statValue}>{formatAge(item.seconds_on_list)}</Text>
        </View>
      </View>

      {item.volume_delta !== null && item.volume_delta !== undefined && (
        <View style={styles.volumeRow}>
          <Text style={styles.volumeLabel}>Vol on move:</Text>
          <Text style={styles.volumeValue}>
            {item.volume_delta >= 1000 
              ? `${(item.volume_delta / 1000).toFixed(1)}K` 
              : item.volume_delta.toLocaleString()}
          </Text>
        </View>
      )}
    </View>
  );

  const ListHeader = () => (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <Text style={styles.title}>⚡ Rapid Movers</Text>
        <View style={styles.headerRight}>
          <View style={styles.refreshInfo}>
            {rapidLoading && <Text style={styles.refreshingDot}>●</Text>}
            {rapidLastUpdate && (
              <Text style={styles.lastUpdate}>
                {rapidLastUpdate.toLocaleTimeString()}
              </Text>
            )}
          </View>
          <TouchableOpacity onPress={() => navigation.navigate('Settings')}>
            <Text style={styles.settingsButton}>⚙️</Text>
          </TouchableOpacity>
        </View>
      </View>
      
      <View style={styles.criteriaBar}>
        <Text style={styles.criteriaText}>
          Stocks moving 7%+ in 2 minutes • Float &lt;10M
        </Text>
      </View>

      {rapidResults.length > 0 && (
        <View style={styles.legendRow}>
          <Text style={styles.legendText}>🔥 Hot/New  🔴 1-3m  🟠 3-5m  🟡 5-10m  ⚪ Fading</Text>
        </View>
      )}

      <View style={styles.noteBar}>
        <Text style={styles.noteText}>
          ℹ️ Sorted by trigger time (newest first) • +10% = hot again
        </Text>
      </View>
    </View>
  );

  const EmptyList = () => (
    <View style={styles.emptyContainer}>
      <Text style={styles.emptyEmoji}>⚡</Text>
      <Text style={styles.emptyTitle}>No Rapid Movers</Text>
      <Text style={styles.emptyText}>
        No stocks moving 7%+ in 2 minutes right now.{'\n\n'}
        Note: Needs ~2 minutes of price history to detect moves. Keep the app open.
      </Text>
    </View>
  );

  if (rapidError) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorEmoji}>⚠️</Text>
        <Text style={styles.errorText}>{rapidError}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={refreshRapid}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={rapidResults}
        renderItem={renderStockItem}
        keyExtractor={(item) => item.hit_id}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={EmptyList}
        contentContainerStyle={styles.listContent}
        scrollEnabled={rapidResults.length > 0}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f0f1a',
  },
  listContent: {
    padding: 16,
    paddingBottom: 100,
  },
  header: {
    marginBottom: 16,
  },
  titleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  title: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#fff',
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  refreshInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  refreshingDot: {
    color: '#4ade80',
    fontSize: 10,
  },
  lastUpdate: {
    fontSize: 12,
    color: '#666',
  },
  settingsButton: {
    fontSize: 20,
  },
  criteriaBar: {
    backgroundColor: '#1a1a2e',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  criteriaText: {
    color: '#888',
    fontSize: 12,
    textAlign: 'center',
  },
  legendRow: {
    paddingVertical: 4,
  },
  legendText: {
    fontSize: 11,
    color: '#666',
    textAlign: 'center',
  },
  noteBar: {
    backgroundColor: '#1a2a1a',
    borderRadius: 6,
    padding: 8,
    marginTop: 8,
  },
  noteText: {
    color: '#4ade80',
    fontSize: 11,
    textAlign: 'center',
  },
  stockCard: {
    backgroundColor: '#1a1a2e',
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#2a2a4a',
  },
  stockCardHot: {
    borderColor: '#f97316',
    borderWidth: 2,
    backgroundColor: '#1a1a1e',
  },
  stockHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  symbolContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  heatEmoji: {
    fontSize: 24,
  },
  symbol: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },
  stockName: {
    fontSize: 12,
    color: '#888',
    maxWidth: 150,
  },
  priceContainer: {
    alignItems: 'flex-end',
  },
  price: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },
  change2min: {
    fontSize: 14,
    fontWeight: '600',
  },
  stockStats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  statItem: {
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 10,
    color: '#666',
    marginBottom: 2,
  },
  statValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#fff',
  },
  triggerTime: {
    color: '#60a5fa',
    fontFamily: 'monospace',
  },
  volumeRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#2a2a4a',
    gap: 6,
  },
  volumeLabel: {
    fontSize: 11,
    color: '#666',
  },
  volumeValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#a78bfa',
  },
  positive: {
    color: '#4ade80',
  },
  negative: {
    color: '#f87171',
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  emptyEmoji: {
    fontSize: 48,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    color: '#888',
    textAlign: 'center',
    paddingHorizontal: 32,
  },
  errorContainer: {
    flex: 1,
    backgroundColor: '#0f0f1a',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  errorEmoji: {
    fontSize: 48,
    marginBottom: 16,
  },
  errorText: {
    fontSize: 14,
    color: '#f87171',
    textAlign: 'center',
    marginBottom: 16,
  },
  retryButton: {
    backgroundColor: '#4ade80',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#000',
    fontWeight: 'bold',
  },
});