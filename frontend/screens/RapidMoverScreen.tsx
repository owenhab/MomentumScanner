import React, { useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  Modal,
  Pressable,
  ScrollView,
} from 'react-native';
import { FontAwesome6 } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { useScanner, RapidMoverResult } from '../context/ScannerContext';
import { RootStackParamList } from '../App';
import StockDetailModal from '../components/StockDetailModal';
import ScannerInfoModal from '../components/ScannerInfoModal';
import { shouldSuppressTap } from '../utils/swipeGuard';

export default function RapidMoverScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {
    rapidResults,
    rapidLoading,
    rapidLastUpdate,
    rapidError,
    refreshRapid,
    marketMode,
    activeHalts,
    streamedSymbols,
  } = useScanner();

  // Highlight filter (default OFF = show all movers)
  const [highlightOnly, setHighlightOnly] = useState(false);

  // Symbol search filter
  const [symbolSearch, setSymbolSearch] = useState('');

  // Trigger type filter
  const [triggerTypeFilter, setTriggerTypeFilter] = useState<"all" | "rapid" | "stability" | "continuation" | "consolidation">("all");

  // Scanner info modal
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

  // Filter rapid results based on highlight toggle, symbol search, and trigger type
  const displayRapidResults = rapidResults.filter(r => {
    // Apply highlight filter
    if (highlightOnly && !r.meets_highlight_criteria) return false;
    // Apply symbol search filter (case-insensitive)
    if (symbolSearch.trim() && !r.symbol.toLowerCase().includes(symbolSearch.trim().toLowerCase())) return false;
    // Apply trigger type filter
    if (triggerTypeFilter !== "all" && r.trigger_type !== triggerTypeFilter) return false;
    return true;
  });

  // Count highlighted stocks for display
  const highlightedCount = rapidResults.filter(r => r.meets_highlight_criteria).length;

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

  const getHeatIcon = (item: RapidMoverResult) => {
    // If is_hot flag is set, always show blazing fire
    if (item.is_hot) return <FontAwesome6 name="fire" size={22} color="#FF2D00" />;

    const seconds = item.seconds_on_list;
    if (seconds < 60) return <FontAwesome6 name="fire" size={22} color="#FF2D00" />;
    if (seconds < 300) return <FontAwesome6 name="fire-flame-curved" size={19} color="#FF6B00" />;
    if (seconds < 600) return <FontAwesome6 name="fire-flame-simple" size={16} color="#FF9500" />;
    return <FontAwesome6 name="snowflake" size={14} color="#6B7280" />;
  };

  const formatFloat = (shares: number | null): string => {
    if (shares === null || shares === undefined || shares >= 1_000_000_000) return 'N/A';
    if (shares >= 1_000_000) return `${(shares / 1_000_000).toFixed(1)}M`;
    if (shares >= 1_000) return `${(shares / 1_000).toFixed(0)}K`;
    return `${shares}`;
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

  const renderStockItem = ({ item }: { item: RapidMoverResult }) => {
    const halt = activeHalts.get(item.symbol);
    return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => openDetailModal(item.symbol, item.name, item.price, item.float_shares)}
    >
    <View style={[
      styles.stockCard,
      item.is_hot && styles.stockCardHot,
      item.meets_highlight_criteria && styles.stockCardHighlight
    ]}>
      <View style={styles.stockHeader}>
        <View style={styles.symbolContainer}>
          <View style={styles.heatIcon}>{getHeatIcon(item)}</View>
          <View>
            <View style={styles.symbolRow}>
              <Text style={[
                styles.symbol,
                item.meets_highlight_criteria && styles.symbolHighlight
              ]}>{item.symbol}</Text>
              {halt && <Text style={styles.haltBadge}>HALT</Text>}
              {streamedSymbols.has(item.symbol) && <Text style={styles.liveBadge}>LIVE</Text>}
            </View>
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

      {/* Bottom row with volume and news button */}
      <View style={styles.bottomRow}>
        {item.volume_delta !== null && item.volume_delta !== undefined ? (
          <View style={styles.volumeInfo}>
            <Text style={styles.volumeLabel}>Vol on move:</Text>
            <Text style={styles.volumeValue}>
              {item.volume_delta >= 1000
                ? `${(item.volume_delta / 1000).toFixed(1)}K`
                : item.volume_delta.toLocaleString()}
            </Text>
          </View>
        ) : (
          <View style={styles.volumeInfo} />
        )}
        {item.trigger_type === 'rapid' && (
          <View style={styles.triggerBadgeRapid}>
            <Text style={styles.triggerBadgeRapidText}><FontAwesome6 name="bolt-lightning" size={10} color="#FBBF24" /> Rapid</Text>
          </View>
        )}
        {item.trigger_type === 'continuation' && (
          <View style={styles.triggerBadgeContinuation}>
            <Text style={styles.triggerBadgeContinuationText}><FontAwesome6 name="arrow-trend-up" size={10} color="#FB923C" /> Continuation</Text>
          </View>
        )}
        {item.trigger_type === 'consolidation' && (
          <View style={styles.triggerBadgeConsolidation}>
            <Text style={styles.triggerBadgeConsolidationText}><FontAwesome6 name="chart-bar" size={10} color="#a78bfa" /> Consolidation</Text>
          </View>
        )}
        {item.trigger_type === 'stability' && (
          <View style={styles.triggerBadgeStability}>
            <Text style={styles.triggerBadgeStabilityText}><FontAwesome6 name="chart-line" size={10} color="#34d399" /> Stability</Text>
          </View>
        )}
        {item.has_fresh_news && (
          <View style={styles.newsIndicator}>
            <Text style={styles.newsIndicatorText}><FontAwesome6 name="newspaper" size={10} color="#60a5fa" /> News</Text>
          </View>
        )}
      </View>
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
              ? `${getMarketModeLabel()} • 5-7%+ in 2 min • Float <10M • $0.50-$20`
              : `${getMarketModeLabel()} • 5-7%+ in 2 minutes • All floats`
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
      </View>

      {/* Trigger type filter chips */}
      <View style={styles.filterChipRow}>
        {([
          { key: "all", label: "All", color: "#888" },
          { key: "rapid", label: "Rapid", color: "#FBBF24" },
          { key: "continuation", label: "Cont.", color: "#FB923C" },
          { key: "consolidation", label: "Consol.", color: "#a78bfa" },
          { key: "stability", label: "Stab.", color: "#34d399" },
        ] as const).map((chip) => (
          <TouchableOpacity
            key={chip.key}
            style={[
              styles.filterChip,
              triggerTypeFilter === chip.key && { backgroundColor: chip.color + '22', borderColor: chip.color },
            ]}
            onPress={() => setTriggerTypeFilter(triggerTypeFilter === chip.key ? "all" : chip.key)}
          >
            <Text style={[
              styles.filterChipText,
              triggerTypeFilter === chip.key && { color: chip.color },
            ]}>
              {chip.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {displayRapidResults.length > 0 && (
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
          Sorted by trigger time (newest first)  <FontAwesome6 name="circle-info" size={12} color="#4ade80" />  How it works
        </Text>
      </TouchableOpacity>
    </View>
  );

  const EmptyList = () => (
    <View style={styles.emptyContainer}>
      <FontAwesome6 name="bolt-lightning" size={48} color="#FBBF24" style={styles.emptyIcon} />
      <Text style={styles.emptyTitle}>{highlightOnly ? 'No Setups' : 'No Rapid Movers'}</Text>
      <Text style={styles.emptyText}>
        {highlightOnly
          ? 'No stocks currently meet the setup criteria. Try switching to "All Movers" to see more.'
          : 'No stocks moving 7%+ in 2 minutes right now.\n\nNote: Needs ~2 minutes of price history to detect moves. Keep the app open.'
        }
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
      {/* Fixed header with search - outside FlatList to prevent keyboard dismissal */}
      <View style={styles.fixedHeader}>
        {/* Symbol search input */}
        <View style={styles.searchContainer}>
          <TextInput
            style={styles.searchInput}
            placeholder="Search symbol..."
            placeholderTextColor="#666"
            value={symbolSearch}
            onChangeText={setSymbolSearch}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          {symbolSearch.length > 0 && (
            <TouchableOpacity
              style={styles.clearButton}
              onPress={() => setSymbolSearch('')}
            >
              <Text style={styles.clearButtonText}>✕</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      <FlatList
        data={displayRapidResults}
        renderItem={renderStockItem}
        keyExtractor={(item) => item.hit_id}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={EmptyList}
        contentContainerStyle={styles.listContent}
        scrollEnabled={displayRapidResults.length > 0}
        keyboardShouldPersistTaps="handled"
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

      {/* Scanner Info Modal */}
      <ScannerInfoModal
        visible={infoModalVisible}
        onClose={() => setInfoModalVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f0f1a',
  },
  fixedHeader: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
    backgroundColor: '#0f0f1a',
  },
  listContent: {
    paddingHorizontal: 16,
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
  stockCardHighlight: {
    borderColor: '#4ade80',
    borderWidth: 2,
    backgroundColor: '#0f1a0f',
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
  heatIcon: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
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
  symbolHighlight: {
    color: '#4ade80',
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
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#2a2a4a',
  },
  volumeInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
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
  triggerBadgeRapid: {
    backgroundColor: '#2a2a1a',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginLeft: 10,
  },
  triggerBadgeRapidText: {
    color: '#FBBF24',
    fontSize: 10,
    fontWeight: '600',
  },
  triggerBadgeContinuation: {
    backgroundColor: '#2a2218',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginLeft: 10,
  },
  triggerBadgeContinuationText: {
    color: '#FB923C',
    fontSize: 10,
    fontWeight: '600',
  },
  triggerBadgeConsolidation: {
    backgroundColor: '#2a1a3a',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginLeft: 10,
  },
  triggerBadgeConsolidationText: {
    color: '#a78bfa',
    fontSize: 10,
    fontWeight: '600',
  },
  triggerBadgeStability: {
    backgroundColor: '#1a2e2a',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginLeft: 10,
  },
  triggerBadgeStabilityText: {
    color: '#34d399',
    fontSize: 10,
    fontWeight: '600',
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
  emptyIcon: {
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
  filterChipRow: {
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#333',
    backgroundColor: '#1a1a2e',
  },
  filterChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#666',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1a1a2e',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2a2a4a',
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    color: '#fff',
    fontSize: 14,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  clearButton: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  clearButtonText: {
    color: '#666',
    fontSize: 14,
  },
  symbolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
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
});