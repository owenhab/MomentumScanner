import React, { useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
} from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../App';
import { useScanner, MomentumResult, RapidMoverResult } from '../context/ScannerContext';
import StockDetailModal from '../components/StockDetailModal';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

export default function DashboardScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {
    momentumResults,
    momentumLoading,
    momentumLastUpdate,
    rapidResults,
    rapidLoading,
    rapidLastUpdate,
    marketMode,
  } = useScanner();

  // Panel visibility
  const [showMomentum, setShowMomentum] = useState(true);
  const [showRapid, setShowRapid] = useState(true);

  // Highlight filter (default OFF = show all gappers)
  const [highlightOnly, setHighlightOnly] = useState(false);

  // Stock detail modal state
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [detailStock, setDetailStock] = useState<{ symbol: string; name: string; price: number } | null>(null);

  const openDetailModal = (symbol: string, name: string, price: number) => {
    setDetailStock({ symbol, name, price });
    setDetailModalVisible(true);
  };

  const closeDetailModal = () => {
    setDetailModalVisible(false);
    setDetailStock(null);
  };

  const isRefreshing = momentumLoading || rapidLoading;

  // Filter momentum results based on highlight toggle
  const displayMomentumResults = highlightOnly
    ? momentumResults.filter(r => r.meets_highlight_criteria)
    : momentumResults;

  // Filter rapid results based on highlight toggle
  const displayRapidResults = highlightOnly
    ? rapidResults.filter(r => r.meets_highlight_criteria)
    : rapidResults;

  // Count highlighted stocks for display
  const highlightedCount = momentumResults.filter(r => r.meets_highlight_criteria).length;
  const rapidHighlightedCount = rapidResults.filter(r => r.meets_highlight_criteria).length;

  const getHeatEmoji = (seconds: number): string => {
    if (seconds < 60) return '🔥';
    if (seconds < 300) return '🔴';
    if (seconds < 600) return '🟠';
    return '❄️';
  };

  const formatFloat = (shares: number | null): string => {
    if (shares === null || shares === undefined) return 'N/A';
    if (shares >= 1000000) return `${(shares / 1000000).toFixed(1)}M`;
    return `${(shares / 1000).toFixed(0)}K`;
  };

  const formatTime = (date: Date | null): string => {
    if (!date) return '--:--:--';
    return date.toLocaleTimeString();
  };

  const getMarketModeDisplay = () => {
    switch (marketMode) {
      case 'premarket':
        return '🌅 PRE-MARKET';
      case 'afterhours':
        return '🌙 AFTER-HOURS';
      case 'market':
        return '☀️ MARKET HOURS';
      default:
        return '🌠 CLOSED';
    }
  };


  // Calculate panel width based on how many are visible
  const getPanelWidth = () => {
    if (showMomentum && showRapid) {
      return (SCREEN_WIDTH - 24) / 2;
    }
    return SCREEN_WIDTH - 16;
  };

  // Compact momentum card for split view (with highlight support)
  const renderMomentumItem = ({ item }: { item: MomentumResult }) => (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => openDetailModal(item.symbol, item.name, item.price)}
    >
      <View style={[
        styles.splitCard,
        item.meets_highlight_criteria && styles.splitCardHighlighted
      ]}>
        <View style={styles.splitHeader}>
          <Text style={styles.heatEmoji}>{getHeatEmoji(item.seconds_on_list)}</Text>
          <Text style={styles.splitSymbol}>{item.symbol}</Text>
          {item.has_fresh_news && <Text style={styles.newsIcon}>📰</Text>}
          {item.meets_highlight_criteria && <Text style={styles.setupBadge}>SETUP</Text>}
          <View style={styles.splitHeaderSpacer} />
          <Text style={styles.splitPrice}>${item.price.toFixed(2)}</Text>
        </View>
        <View style={styles.splitStats}>
          <Text style={[styles.splitStat, item.gap_percent >= 0 ? styles.positive : styles.negative]}>
            {item.gap_percent >= 0 ? '+' : ''}{item.gap_percent.toFixed(0)}%
          </Text>
          <Text style={styles.splitStat}>{item.relative_volume.toFixed(1)}x</Text>
        </View>
      </View>
    </TouchableOpacity>
  );

  // Compact rapid mover card for split view (with highlight support)
  const renderRapidItem = ({ item }: { item: RapidMoverResult }) => (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => openDetailModal(item.symbol, item.name, item.price)}
    >
      <View style={[
        styles.splitCard,
        item.is_hot && styles.splitCardHot,
        item.meets_highlight_criteria && styles.splitCardHighlighted
      ]}>
        <View style={styles.splitHeader}>
          <Text style={styles.heatEmoji}>{item.is_hot ? '🔥' : getHeatEmoji(item.seconds_on_list)}</Text>
          <Text style={styles.splitSymbol}>{item.symbol}</Text>
          {item.has_fresh_news && <Text style={styles.newsIcon}>📰</Text>}
          {item.meets_highlight_criteria && <Text style={styles.setupBadge}>SETUP</Text>}
          <View style={styles.splitHeaderSpacer} />
          <Text style={styles.splitPrice}>${item.price.toFixed(2)}</Text>
        </View>
        <View style={styles.splitStats}>
          <Text style={[
            styles.splitStat,
            item.change_2min >= 0 ? styles.positive : styles.negative
          ]}>
            {item.change_2min >= 0 ? '+' : ''}{item.change_2min.toFixed(1)}%
          </Text>
          <Text style={styles.splitStat}>{formatFloat(item.float_shares)}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );

  // Header component for momentum FlatList
  const MomentumHeader = () => (
    <View>
      <View style={styles.panelHeader}>
        <Text style={styles.panelTitle}>🚀 Momentum</Text>
        <View style={styles.panelHeaderRight}>
          {momentumLoading && <Text style={styles.refreshingDot}>●</Text>}
          <Text style={styles.panelCount}>
            {highlightOnly ? highlightedCount : momentumResults.length}
            {!highlightOnly && highlightedCount > 0 && (
              <Text style={styles.highlightedSubcount}> ({highlightedCount})</Text>
            )}
          </Text>
        </View>
      </View>
      <View style={styles.panelSubheader}>
        <Text style={styles.panelCriteria}>
          {highlightOnly
            ? `${marketMode === 'afterhours' ? 'AH' : 'Gap'} 20%+ • RVol 5x+ • Float <10M`
            : `All ${marketMode === 'afterhours' ? 'AH' : 'Gap'} 20%+ Gappers`
          }
        </Text>
        <Text style={styles.panelTime}>{formatTime(momentumLastUpdate)}</Text>
      </View>
    </View>
  );

  // Header component for rapid FlatList
  const RapidHeader = () => (
    <View>
      <View style={styles.panelHeader}>
        <Text style={styles.panelTitle}>⚡ Rapid</Text>
        <View style={styles.panelHeaderRight}>
          {rapidLoading && <Text style={styles.refreshingDot}>●</Text>}
          <Text style={styles.panelCount}>
            {highlightOnly ? rapidHighlightedCount : rapidResults.length}
            {!highlightOnly && rapidHighlightedCount > 0 && (
              <Text style={styles.highlightedSubcount}> ({rapidHighlightedCount})</Text>
            )}
          </Text>
        </View>
      </View>
      <View style={styles.panelSubheader}>
        <Text style={styles.panelCriteria}>
          {highlightOnly
            ? '7%+ in 2min • Float <10M • $0.50-$20'
            : '7%+ in 2min • Setup: Float <10M'
          }
        </Text>
        <Text style={styles.panelTime}>{formatTime(rapidLastUpdate)}</Text>
      </View>
    </View>
  );

  const panelWidth = getPanelWidth();

  const MomentumEmptyComponent = (
    <View style={styles.emptyPanel}>
      <Text style={styles.emptyText}>
        {highlightOnly ? 'No setups' : 'No gappers'}
      </Text>
    </View>
  );

  const RapidEmptyComponent = (
    <View style={styles.emptyPanel}>
      <Text style={styles.emptyText}>
        {highlightOnly ? 'No setups' : 'No movers'}
      </Text>
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.marketBadge}>
          <Text style={styles.marketText}>
            {getMarketModeDisplay()}
            {' • '}
            <Text style={styles.refreshInfo}>🚀 15s • ⚡ 5s</Text>
          </Text>
          {marketMode === 'afterhours' && (
            <Text style={styles.afterhoursNote}>Gap = change from 4PM close</Text>
          )}
        </View>

        {/* Panel toggles */}
        <View style={styles.toggleRow}>
          <TouchableOpacity
            style={[styles.toggleButton, showMomentum && styles.toggleActive]}
            onPress={() => setShowMomentum(!showMomentum)}
          >
            <Text style={[styles.toggleText, showMomentum && styles.toggleTextActive]}>
              🚀 ({displayMomentumResults.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.toggleButton, showRapid && styles.toggleActive]}
            onPress={() => setShowRapid(!showRapid)}
          >
            <Text style={[styles.toggleText, showRapid && styles.toggleTextActive]}>
              ⚡ ({displayRapidResults.length})
            </Text>
          </TouchableOpacity>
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

      {/* Split Screen Panels */}
      <View style={styles.panelsContainer}>
        {showMomentum && (
          <View style={[styles.panel, { width: panelWidth }]}>
            <FlatList
              data={displayMomentumResults}
              renderItem={renderMomentumItem}
              keyExtractor={(item) => `mom-${item.symbol}`}
              style={styles.panelList}
              ListHeaderComponent={MomentumHeader}
              stickyHeaderIndices={[0]}
              ListEmptyComponent={MomentumEmptyComponent}
              showsVerticalScrollIndicator={false}
            />
          </View>
        )}
        {showRapid && (
          <View style={[styles.panel, { width: panelWidth }]}>
            <FlatList
              data={displayRapidResults}
              renderItem={renderRapidItem}
              keyExtractor={(item) => item.hit_id}
              style={styles.panelList}
              ListHeaderComponent={RapidHeader}
              stickyHeaderIndices={[0]}
              ListEmptyComponent={RapidEmptyComponent}
              showsVerticalScrollIndicator={false}
            />
          </View>
        )}
        {!showMomentum && !showRapid && (
          <View style={styles.noPanels}>
            <Text style={styles.noPanelsEmoji}>👆</Text>
            <Text style={styles.noPanelsText}>Toggle panels above</Text>
          </View>
        )}
      </View>

      {/* Legend */}
      <View style={styles.legend}>
        <Text style={styles.legendText}>
          🔥 &lt;1m  🔴 1-5m  🟠 5-10m  ❄️ 10m+
        </Text>
      </View>

      {/* Stock Detail Modal */}
      <StockDetailModal
        visible={detailModalVisible}
        symbol={detailStock?.symbol || ''}
        companyName={detailStock?.name}
        currentPrice={detailStock?.price}
        onClose={closeDetailModal}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f0f1a',
  },
  header: {
    padding: 12,
    paddingBottom: 8,
  },
  marketBadge: {
    backgroundColor: '#1a1a2e',
    borderRadius: 6,
    padding: 6,
    marginBottom: 8,
  },
  marketText: {
    color: '#888',
    fontSize: 11,
    textAlign: 'center',
  },
  refreshInfo: {
    color: '#4ade80',
  },
  afterhoursNote: {
    color: '#f59e0b',
    fontSize: 9,
    textAlign: 'center',
    marginTop: 2,
  },
  toggleRow: {
    flexDirection: 'row',
    gap: 6,
  },
  toggleButton: {
    flex: 1,
    backgroundColor: '#1a1a2e',
    borderRadius: 8,
    padding: 8,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#2a2a4a',
  },
  toggleActive: {
    backgroundColor: '#2a3a2a',
    borderColor: '#4ade80',
  },
  toggleText: {
    color: '#666',
    fontSize: 13,
    fontWeight: '600',
  },
  toggleTextActive: {
    color: '#4ade80',
  },
  panelsContainer: {
    flex: 1,
    flexDirection: 'row',
    paddingHorizontal: 8,
    gap: 8,
  },
  panel: {
    backgroundColor: '#1a1a2e',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#2a2a4a',
    flex: 1,
  },
  panelHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    paddingBottom: 6,
    backgroundColor: '#151525',
    borderTopLeftRadius: 11,
    borderTopRightRadius: 11,
  },
  panelHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  refreshingDot: {
    color: '#4ade80',
    fontSize: 10,
  },
  panelTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#fff',
  },
  panelCount: {
    fontSize: 14,
    color: '#4ade80',
    fontWeight: 'bold',
  },
  panelSubheader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: '#0f0f1a',
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a4a',
  },
  panelCriteria: {
    fontSize: 9,
    color: '#666',
  },
  panelTime: {
    fontSize: 9,
    color: '#555',
  },
  panelList: {
    flex: 1,
  },
  splitCard: {
    padding: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a4a',
  },
  splitCardHot: {
    backgroundColor: '#1a1a1e',
    borderLeftWidth: 2,
    borderLeftColor: '#f97316',
  },
  splitCardHighlighted: {
    backgroundColor: '#1a2a1a',
    borderLeftWidth: 3,
    borderLeftColor: '#4ade80',
  },
  setupBadge: {
    fontSize: 8,
    fontWeight: 'bold',
    color: '#000',
    backgroundColor: '#4ade80',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
    marginRight: 6,
    overflow: 'hidden',
  },
  splitHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  heatEmoji: {
    fontSize: 12,
    marginRight: 4,
  },
  splitSymbol: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#fff',
    marginRight: 4,
  },
  newsIcon: {
    fontSize: 10,
    marginRight: 4,
  },
  splitHeaderSpacer: {
    flex: 1,
  },
  splitPrice: {
    fontSize: 12,
    fontWeight: '600',
    color: '#fff',
  },
  splitStats: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingLeft: 16,
  },
  splitStat: {
    fontSize: 11,
    color: '#888',
  },
  positive: {
    color: '#4ade80',
  },
  negative: {
    color: '#f87171',
  },
  emptyPanel: {
    padding: 20,
    alignItems: 'center',
  },
  emptyText: {
    color: '#666',
    fontSize: 12,
  },
  noPanels: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noPanelsEmoji: {
    fontSize: 36,
    marginBottom: 8,
  },
  noPanelsText: {
    color: '#666',
    fontSize: 14,
  },
  legend: {
    padding: 8,
    alignItems: 'center',
    backgroundColor: '#0f0f1a',
  },
  legendText: {
    fontSize: 9,
    color: '#555',
  },
  highlightToggle: {
    backgroundColor: '#1a1a2e',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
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
    fontSize: 12,
    fontWeight: '600',
  },
  highlightToggleTextActive: {
    color: '#4ade80',
  },
  highlightedSubcount: {
    color: '#4ade80',
    fontSize: 12,
    fontWeight: 'normal',
  },
});