import React, { useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  Linking,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../App';
import { useScanner, MomentumResult } from '../context/ScannerContext';
import NewsModal from '../components/NewsModal';

export default function MomentumScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {
    momentumResults,
    momentumLoading,
    momentumLastUpdate,
    momentumError,
    marketMode,
    refreshMomentum,
  } = useScanner();

  // Highlight filter (default OFF = show all gappers)
  const [highlightOnly, setHighlightOnly] = useState(false);

  // News modal state
  const [newsModalVisible, setNewsModalVisible] = useState(false);
  const [selectedStock, setSelectedStock] = useState<{ symbol: string; name: string } | null>(null);

  const openNewsModal = (symbol: string, name: string) => {
    setSelectedStock({ symbol, name });
    setNewsModalVisible(true);
  };

  const closeNewsModal = () => {
    setNewsModalVisible(false);
    setSelectedStock(null);
  };

  // Filter momentum results based on highlight toggle
  const displayMomentumResults = highlightOnly
    ? momentumResults.filter(r => r.meets_highlight_criteria)
    : momentumResults;

  // Count highlighted stocks for display
  const highlightedCount = momentumResults.filter(r => r.meets_highlight_criteria).length;

  const getHeatEmoji = (seconds: number): string => {
    if (seconds < 60) return '🔥';
    if (seconds < 180) return '🔴';
    if (seconds < 300) return '🟠';
    if (seconds < 600) return '🟡';
    if (seconds < 1200) return '⚪';
    if (seconds < 1800) return '🔵';
    return '❄️';
  };

  const formatVolume = (vol: number): string => {
    if (vol >= 1000000) return `${(vol / 1000000).toFixed(1)}M`;
    if (vol >= 1000) return `${(vol / 1000).toFixed(0)}K`;
    return vol.toString();
  };

  const formatFloat = (shares: number | null): string => {
    if (shares === null || shares === undefined) return 'N/A';
    if (shares >= 1000000) return `${(shares / 1000000).toFixed(1)}M`;
    return `${(shares / 1000).toFixed(0)}K`;
  };

  const openNewsUrl = (url: string) => {
    if (url) {
      Linking.openURL(url);
    }
  };

  const getMarketModeDisplay = () => {
    switch (marketMode) {
      case 'premarket':
        return '📊 PRE-MARKET';
      case 'afterhours':
        return '🌙 AFTER-HOURS';
      case 'market':
        return '📈 MARKET HOURS';
      default:
        return '⏸️ CLOSED';
    }
  };

  const renderStockItem = ({ item }: { item: MomentumResult }) => (
    <View style={[
      styles.stockCard,
      item.meets_highlight_criteria && styles.stockCardHighlighted
    ]}>
      <View style={styles.stockHeader}>
        <View style={styles.symbolContainer}>
          <Text style={styles.heatEmoji}>{getHeatEmoji(item.seconds_on_list)}</Text>
          <View>
            <View style={styles.symbolRow}>
              <Text style={styles.symbol}>{item.symbol}</Text>
              {item.meets_highlight_criteria && <Text style={styles.setupBadge}>SETUP</Text>}
            </View>
            <Text style={styles.stockName} numberOfLines={1}>{item.name}</Text>
          </View>
        </View>
        <View style={styles.priceContainer}>
          <Text style={styles.price}>${item.price.toFixed(2)}</Text>
          <Text style={[
            styles.change5min,
            item.change_5min >= 0 ? styles.positive : styles.negative
          ]}>
            {item.change_5min >= 0 ? '+' : ''}{item.change_5min.toFixed(1)}% (5m)
          </Text>
        </View>
      </View>
      
      <View style={styles.stockStats}>
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>{marketMode === 'afterhours' ? 'AH Chg' : 'Gap'}</Text>
          <Text style={[styles.statValue, item.gap_percent >= 0 ? styles.positive : styles.negative]}>
            {item.gap_percent >= 0 ? '+' : ''}{item.gap_percent.toFixed(1)}%
          </Text>
        </View>
        
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>RVol</Text>
          <Text style={styles.statValue}>{item.relative_volume.toFixed(1)}x</Text>
        </View>
        
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>Vol</Text>
          <Text style={styles.statValue}>{formatVolume(item.volume)}</Text>
        </View>
        
        <View style={styles.statItem}>
          <Text style={styles.statLabel}>Float</Text>
          <Text style={styles.statValue}>{formatFloat(item.float_shares)}</Text>
        </View>
      </View>

      {/* Reference price indicator + News button row */}
      <View style={styles.bottomRow}>
        {item.prev_close ? (
          <View style={styles.hotPriceInfo}>
            <Text style={styles.hotPriceLabel}>
              {marketMode === 'afterhours' ? `4PM Close: $${item.prev_close.toFixed(2)}` : `Prev Close: $${item.prev_close.toFixed(2)}`}
            </Text>
            <Text style={styles.hotPriceNote}>
              Hot @ ${item.hot_price.toFixed(2)} • +10% = ${(item.hot_price * 1.1).toFixed(2)}
            </Text>
          </View>
        ) : (
          <View style={styles.hotPriceInfo} />
        )}
        {item.has_fresh_news && (
          <TouchableOpacity
            style={styles.newsButton}
            onPress={() => openNewsModal(item.symbol, item.name)}
          >
            <Text style={styles.newsButtonText}>📰 News</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );

  const ListHeader = () => (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <View style={styles.titleWithCount}>
          <Text style={styles.title}>🚀 Momentum</Text>
          <Text style={styles.countBadge}>
            {highlightOnly ? highlightedCount : momentumResults.length}
            {!highlightOnly && highlightedCount > 0 && (
              <Text style={styles.highlightedSubcount}> ({highlightedCount})</Text>
            )}
          </Text>
        </View>
        <View style={styles.headerRight}>
          <View style={styles.refreshInfo}>
            {momentumLoading && <Text style={styles.refreshingDot}>●</Text>}
            {momentumLastUpdate && (
              <Text style={styles.lastUpdate}>
                {momentumLastUpdate.toLocaleTimeString()}
              </Text>
            )}
          </View>
          <TouchableOpacity onPress={() => navigation.navigate('Settings')}>
            <Text style={styles.settingsButton}>⚙️</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Toggle row */}
      <View style={styles.toggleRow}>
        <TouchableOpacity
          style={[styles.highlightToggle, highlightOnly && styles.highlightToggleActive]}
          onPress={() => setHighlightOnly(!highlightOnly)}
        >
          <Text style={[styles.highlightToggleText, highlightOnly && styles.highlightToggleTextActive]}>
            {highlightOnly ? '✓ Setups Only' : 'All Gappers'}
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.criteriaBar}>
        <Text style={styles.criteriaText}>
          {highlightOnly
            ? `${getMarketModeDisplay()} • Gap 20%+ • RVol 5x+ • Float <10M • $0.50-$20`
            : `${getMarketModeDisplay()} • All ${marketMode === 'afterhours' ? 'AH' : 'Gap'} 20%+ Gappers`
          }
        </Text>
        {marketMode === 'afterhours' && (
          <Text style={styles.criteriaSubtext}>Gap = change from today's 4PM close</Text>
        )}
      </View>

      {displayMomentumResults.length > 0 && (
        <View style={styles.legendRow}>
          <Text style={styles.legendText}>🔥 &lt;1m  🔴 1-3m  🟠 3-5m  🟡 5-10m  ⚪ 10-20m  🔵 20-30m  ❄️ &gt;30m</Text>
        </View>
      )}

      <View style={styles.noteBar}>
        <Text style={styles.noteText}>
          ℹ️ Timer resets when stock moves +10% from hot price
        </Text>
      </View>
    </View>
  );

  const EmptyList = () => (
    <View style={styles.emptyContainer}>
      <Text style={styles.emptyEmoji}>🔍</Text>
      <Text style={styles.emptyTitle}>{highlightOnly ? 'No Setups' : 'No Gappers'}</Text>
      <Text style={styles.emptyText}>
        {highlightOnly
          ? 'No stocks currently meet the full setup criteria. Try switching to "All Gappers" to see more.'
          : 'No stocks gapping 20%+ right now. The scanner refreshes every 15 seconds.'
        }
      </Text>
    </View>
  );

  if (momentumError) {
    return (
      <View style={styles.errorContainer}>
        <Text style={styles.errorEmoji}>⚠️</Text>
        <Text style={styles.errorText}>{momentumError}</Text>
        <TouchableOpacity style={styles.retryButton} onPress={refreshMomentum}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <FlatList
        data={displayMomentumResults}
        renderItem={renderStockItem}
        keyExtractor={(item) => item.symbol}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={EmptyList}
        contentContainerStyle={styles.listContent}
        scrollEnabled={displayMomentumResults.length > 0}
      />

      {/* News Modal */}
      <NewsModal
        visible={newsModalVisible}
        symbol={selectedStock?.symbol || ''}
        companyName={selectedStock?.name}
        onClose={closeNewsModal}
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
  criteriaSubtext: {
    color: '#f59e0b',
    fontSize: 10,
    textAlign: 'center',
    marginTop: 4,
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
  stockHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  symbolContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  heatEmoji: {
    fontSize: 18,
    marginRight: 10,
  },
  symbol: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },
  stockName: {
    fontSize: 12,
    color: '#888',
    maxWidth: 140,
  },
  priceContainer: {
    alignItems: 'flex-end',
  },
  price: {
    fontSize: 18,
    fontWeight: '600',
    color: '#fff',
  },
  change5min: {
    fontSize: 12,
    fontWeight: '500',
  },
  stockStats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  statItem: {
    alignItems: 'center',
  },
  statLabel: {
    fontSize: 11,
    color: '#666',
    marginBottom: 4,
  },
  statValue: {
    fontSize: 14,
    fontWeight: '600',
    color: '#fff',
  },
  positive: {
    color: '#4ade80',
  },
  negative: {
    color: '#f87171',
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#2a2a4a',
  },
  hotPriceInfo: {
    flex: 1,
  },
  hotPriceLabel: {
    fontSize: 12,
    color: '#f59e0b',
    fontWeight: '600',
  },
  hotPriceNote: {
    fontSize: 10,
    color: '#666',
  },
  newsButton: {
    backgroundColor: '#2a2a4a',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
    marginLeft: 10,
  },
  newsButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingTop: 60,
    paddingHorizontal: 40,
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
    lineHeight: 22,
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 40,
    backgroundColor: '#0f0f1a',
  },
  errorEmoji: {
    fontSize: 48,
    marginBottom: 16,
  },
  errorText: {
    fontSize: 16,
    color: '#f87171',
    textAlign: 'center',
    marginBottom: 20,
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
  // Highlight toggle and setup styles
  titleWithCount: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  countBadge: {
    fontSize: 16,
    color: '#4ade80',
    fontWeight: 'bold',
  },
  highlightedSubcount: {
    color: '#4ade80',
    fontSize: 14,
    fontWeight: 'normal',
  },
  toggleRow: {
    marginBottom: 8,
  },
  highlightToggle: {
    backgroundColor: '#1a1a2e',
    borderRadius: 8,
    padding: 10,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2a2a4a',
  },
  highlightToggleActive: {
    backgroundColor: '#2a3a2a',
    borderColor: '#4ade80',
  },
  highlightToggleText: {
    color: '#666',
    fontSize: 14,
    fontWeight: '600',
  },
  highlightToggleTextActive: {
    color: '#4ade80',
  },
  stockCardHighlighted: {
    backgroundColor: '#1a2a1a',
    borderColor: '#4ade80',
    borderWidth: 2,
  },
  symbolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  setupBadge: {
    fontSize: 9,
    fontWeight: 'bold',
    color: '#000',
    backgroundColor: '#4ade80',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden',
  },
});