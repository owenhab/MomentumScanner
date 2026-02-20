import React, { useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
} from 'react-native';
import { FontAwesome6 } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../App';
import { useScanner, MomentumResult } from '../context/ScannerContext';
import StockDetailModal from '../components/StockDetailModal';
import MomentumInfoModal from '../components/MomentumInfoModal';
import { shouldSuppressTap } from '../utils/swipeGuard';

export default function MomentumScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {
    momentumResults,
    momentumLoading,
    momentumLastUpdate,
    momentumError,
    marketMode,
    refreshMomentum,
    activeHalts,
    streamedSymbols,
  } = useScanner();

  // Highlight filter (default OFF = show all gappers)
  const [highlightOnly, setHighlightOnly] = useState(false);

  // Info modal state
  const [infoModalVisible, setInfoModalVisible] = useState(false);

  // Stock detail modal state
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [detailStock, setDetailStock] = useState<{ symbol: string; name: string; price: number; floatShares?: number | null } | null>(null);

  const openDetailModal = (symbol: string, name: string, price: number, floatShares?: number | null) => {
    if (shouldSuppressTap()) return;
    setDetailStock({ symbol, name, price, floatShares });
    setDetailModalVisible(true);
  };

  const closeDetailModal = () => {
    setDetailModalVisible(false);
    setDetailStock(null);
  };

  // Filter momentum results based on highlight toggle
  const displayMomentumResults = highlightOnly
    ? momentumResults.filter(r => r.meets_highlight_criteria)
    : momentumResults;

  // Count highlighted stocks for display
  const highlightedCount = momentumResults.filter(r => r.meets_highlight_criteria).length;

  const getHeatIcon = (seconds: number) => {
    if (seconds < 60) return <FontAwesome6 name="fire" size={22} color="#FF2D00" />;
    if (seconds < 300) return <FontAwesome6 name="fire-flame-curved" size={19} color="#FF6B00" />;
    if (seconds < 600) return <FontAwesome6 name="fire-flame-simple" size={16} color="#FF9500" />;
    return <FontAwesome6 name="snowflake" size={14} color="#6B7280" />;
  };

  const formatVolume = (vol: number): string => {
    if (vol >= 1000000) return `${(vol / 1000000).toFixed(1)}M`;
    if (vol >= 1000) return `${(vol / 1000).toFixed(0)}K`;
    return vol.toString();
  };

  const formatFloat = (shares: number | null): string => {
    if (shares === null || shares === undefined || shares >= 1_000_000_000) return 'N/A';
    if (shares >= 1_000_000) return `${(shares / 1_000_000).toFixed(1)}M`;
    if (shares >= 1_000) return `${(shares / 1_000).toFixed(0)}K`;
    return `${shares}`;
  };

  const getMarketIcon = () => {
    switch (marketMode) {
      case 'premarket':
        return <FontAwesome6 name="cloud-sun" size={10} color="#F59E0B" />;
      case 'afterhours':
        return <FontAwesome6 name="moon" size={10} color="#818CF8" />;
      case 'market':
        return <FontAwesome6 name="sun" size={10} color="#FBBF24" />;
      default:
        return <FontAwesome6 name="clock" size={10} color="#6B7280" />;
    }
  };

  const getMarketModeLabel = () => {
    switch (marketMode) {
      case 'premarket':
        return 'PRE-MARKET';
      case 'afterhours':
        return 'AFTER-HOURS';
      case 'market':
        return 'MARKET HOURS';
      default:
        return 'CLOSED';
    }
  };

  const renderStockItem = ({ item }: { item: MomentumResult }) => {
    const halt = activeHalts.get(item.symbol);
    return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => openDetailModal(item.symbol, item.name, item.price, item.float_shares)}
    >
    <View style={[
      styles.stockCard,
      item.meets_highlight_criteria && styles.stockCardHighlighted,
      halt && styles.stockCardHalted,
    ]}>
      <View style={styles.stockHeader}>
        <View style={styles.symbolContainer}>
          <View style={styles.heatIcon}>{getHeatIcon(item.seconds_on_list)}</View>
          <View>
            <View style={styles.symbolRow}>
              <Text style={styles.symbol}>{item.symbol}</Text>
              {halt && <Text style={styles.haltBadge}>HALT</Text>}
              {item.meets_highlight_criteria && <Text style={styles.setupBadge}>SETUP</Text>}
              {streamedSymbols.has(item.symbol) && <Text style={styles.liveBadge}>LIVE</Text>}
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
          <View style={styles.newsIndicator}>
            <Text style={styles.newsIndicatorText}><FontAwesome6 name="newspaper" size={10} color="#60a5fa" /> News</Text>
          </View>
        )}
      </View>

      {/* Halt info row - shown when stock is halted */}
      {halt && (
        <View style={styles.haltInfoRow}>
          <Text style={styles.haltInfoLabel}>HALTED</Text>
          <View style={styles.haltInfoDetails}>
            <Text style={styles.haltReason}>
              {halt.reasonCode ? `${halt.reasonCode} - ${halt.reasonText}` : halt.reasonText}
            </Text>
            <Text style={styles.haltResumption}>Resume: {halt.estimatedResumption}</Text>
          </View>
        </View>
      )}
    </View>
    </TouchableOpacity>
  );
  };

  const ListHeader = () => (
    <View style={styles.header}>
      <View style={styles.criteriaBar}>
        <View style={styles.criteriaRow}>
          <Text style={styles.criteriaText}>
            {getMarketIcon()} {highlightOnly
              ? `${getMarketModeLabel()} • Gap 20%+ • RVol 5x+ • Float <10M • $0.50-$20`
              : `${getMarketModeLabel()} • All ${marketMode === 'afterhours' ? 'AH' : 'Gap'} 20%+ Gappers`
            }
          </Text>
          <TouchableOpacity
            style={[styles.highlightToggle, highlightOnly && styles.highlightToggleActive]}
            onPress={() => setHighlightOnly(!highlightOnly)}
          >
            <Text style={[styles.highlightToggleText, highlightOnly && styles.highlightToggleTextActive]}>
              {highlightOnly ? 'Setups' : 'All'}
            </Text>
          </TouchableOpacity>
        </View>
        {marketMode === 'afterhours' && (
          <Text style={styles.criteriaSubtext}>Gap = change from today's 4PM close</Text>
        )}
      </View>

      {displayMomentumResults.length > 0 && (
        <View style={styles.legendRow}>
          <View style={styles.legendIcons}>
            <FontAwesome6 name="fire" size={14} color="#FF2D00" /><Text style={styles.legendText}> &lt;1m  </Text>
            <FontAwesome6 name="fire-flame-curved" size={13} color="#FF6B00" /><Text style={styles.legendText}> 1-5m  </Text>
            <FontAwesome6 name="fire-flame-simple" size={12} color="#FF9500" /><Text style={styles.legendText}> 5-10m  </Text>
            <FontAwesome6 name="snowflake" size={11} color="#6B7280" /><Text style={styles.legendText}> 10m+</Text>
          </View>
        </View>
      )}

      <TouchableOpacity style={styles.noteBar} onPress={() => setInfoModalVisible(true)} activeOpacity={0.7}>
        <Text style={styles.noteText}>
          Sorted by leading gappers  <FontAwesome6 name="circle-info" size={12} color="#4ade80" />  How it works
        </Text>
      </TouchableOpacity>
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

      {/* Stock Detail Modal */}
      <StockDetailModal
        visible={detailModalVisible}
        symbol={detailStock?.symbol || ''}
        companyName={detailStock?.name}
        currentPrice={detailStock?.price}
        floatShares={detailStock?.floatShares}
        haltInfo={detailStock ? activeHalts.get(detailStock.symbol) : undefined}
        onClose={closeDetailModal}
      />

      {/* Momentum Info Modal */}
      <MomentumInfoModal visible={infoModalVisible} onClose={() => setInfoModalVisible(false)} />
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
  criteriaBar: {
    backgroundColor: '#1a1a2e',
    borderRadius: 8,
    padding: 10,
    marginBottom: 8,
  },
  criteriaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  criteriaText: {
    color: '#888',
    fontSize: 12,
    flex: 1,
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
  heatIcon: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  legendIcons: {
    flexDirection: 'row',
    alignItems: 'center',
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
  newsIndicator: {
    backgroundColor: '#2a2a4a',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    marginLeft: 10,
  },
  newsIndicatorText: {
    color: '#888',
    fontSize: 11,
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
  highlightToggle: {
    backgroundColor: '#2a2a4a',
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginLeft: 8,
    borderWidth: 1,
    borderColor: '#3a3a5a',
  },
  highlightToggleActive: {
    backgroundColor: '#2a3a2a',
    borderColor: '#4ade80',
  },
  highlightToggleText: {
    color: '#666',
    fontSize: 12,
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
  liveBadge: {
    fontSize: 8,
    fontWeight: '800',
    color: '#fff',
    backgroundColor: '#6366f1',
    paddingHorizontal: 4,
    paddingVertical: 2,
    borderRadius: 3,
    overflow: 'hidden',
    letterSpacing: 0.5,
  },
  stockCardHalted: {
    borderLeftWidth: 4,
    borderLeftColor: '#ef4444',
  },
  haltBadge: {
    fontSize: 9,
    fontWeight: '800',
    color: '#fff',
    backgroundColor: '#ef4444',
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: 'hidden',
    letterSpacing: 0.5,
    marginRight: 4,
  },
  haltInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#3a1a1a',
    backgroundColor: '#1a0a0a',
    borderRadius: 6,
    padding: 8,
    gap: 8,
  },
  haltInfoLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: '#ef4444',
  },
  haltInfoDetails: {
    flex: 1,
  },
  haltReason: {
    fontSize: 11,
    fontWeight: '600',
    color: '#f87171',
  },
  haltResumption: {
    fontSize: 10,
    color: '#888',
    marginTop: 2,
  },
});