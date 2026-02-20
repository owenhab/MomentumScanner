import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
} from 'react-native';
import { FontAwesome6 } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { RootStackParamList } from '../App';
import { useScanner, MomentumResult, RapidMoverResult } from '../context/ScannerContext';
import StockDetailModal from '../components/StockDetailModal';
import DashboardInfoModal from '../components/DashboardInfoModal';
import { shouldSuppressTap } from '../utils/swipeGuard';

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
    activeHalts,
    streamedSymbols,
  } = useScanner();

  // Panel visibility
  const [showMomentum, setShowMomentum] = useState(true);
  const [showRapid, setShowRapid] = useState(true);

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

  const isRefreshing = momentumLoading || rapidLoading;

  // Build a Set of symbols that appear in BOTH scanners (cross-scanner highlight)
  const crossScannerSymbols = useMemo(() => {
    const momentumSymbols = new Set(momentumResults.map(r => r.symbol));
    const cross = new Set<string>();
    for (const r of rapidResults) {
      if (momentumSymbols.has(r.symbol)) cross.add(r.symbol);
    }
    return cross;
  }, [momentumResults, rapidResults]);

  // Filter momentum results based on highlight toggle (cross-scanner: in both lists)
  const displayMomentumResults = highlightOnly
    ? momentumResults.filter(r => crossScannerSymbols.has(r.symbol))
    : momentumResults;

  // Filter rapid results based on highlight toggle (cross-scanner: in both lists)
  const displayRapidResults = highlightOnly
    ? rapidResults.filter(r => crossScannerSymbols.has(r.symbol))
    : rapidResults;

  // Count highlighted stocks for display
  const highlightedCount = momentumResults.filter(r => crossScannerSymbols.has(r.symbol)).length;
  const rapidHighlightedCount = rapidResults.filter(r => crossScannerSymbols.has(r.symbol)).length;

  const getHeatIcon = (seconds: number) => {
    if (seconds < 60) return <FontAwesome6 name="fire" size={16} color="#FF2D00" />;
    if (seconds < 300) return <FontAwesome6 name="fire-flame-curved" size={14} color="#FF6B00" />;
    if (seconds < 600) return <FontAwesome6 name="fire-flame-simple" size={12} color="#FF9500" />;
    return <FontAwesome6 name="snowflake" size={10} color="#6B7280" />;
  };

  const formatFloat = (shares: number | null): string => {
    if (shares === null || shares === undefined || shares >= 1_000_000_000) return 'N/A';
    if (shares >= 1_000_000) return `${(shares / 1_000_000).toFixed(1)}M`;
    if (shares >= 1_000) return `${(shares / 1_000).toFixed(0)}K`;
    return `${shares}`;
  };

  const formatTime = (date: Date | null): string => {
    if (!date) return '--:--:--';
    return date.toLocaleTimeString();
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


  // Calculate panel width based on how many are visible
  const getPanelWidth = () => {
    if (showMomentum && showRapid) {
      return (SCREEN_WIDTH - 24) / 2;
    }
    return SCREEN_WIDTH - 16;
  };

  // Compact momentum card for split view (with highlight support)
  const renderMomentumItem = ({ item }: { item: MomentumResult }) => {
    const halt = activeHalts.get(item.symbol);
    return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => openDetailModal(item.symbol, item.name, item.price, item.float_shares)}
    >
      <View style={[
        styles.splitCard,
        crossScannerSymbols.has(item.symbol) && styles.splitCardHighlighted
      ]}>
        <View style={styles.splitHeader}>
          <View style={styles.heatIcon}>{getHeatIcon(item.seconds_on_list)}</View>
          <Text style={styles.splitSymbol}>{item.symbol}</Text>
          {halt && <Text style={styles.haltBadge}>HALT</Text>}
          {streamedSymbols.has(item.symbol) && <Text style={styles.liveBadge}>LIVE</Text>}
          {item.has_fresh_news && <FontAwesome6 name="newspaper" size={10} color="#60a5fa" style={styles.newsIcon} />}
          {crossScannerSymbols.has(item.symbol) && <Text style={styles.setupBadge}>SETUP</Text>}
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
  };

  // Compact rapid mover card for split view (with highlight support)
  const renderRapidItem = ({ item }: { item: RapidMoverResult }) => {
    const halt = activeHalts.get(item.symbol);
    return (
    <TouchableOpacity
      activeOpacity={0.7}
      onPress={() => openDetailModal(item.symbol, item.name, item.price, item.float_shares)}
    >
      <View style={[
        styles.splitCard,
        item.is_hot && styles.splitCardHot,
        crossScannerSymbols.has(item.symbol) && styles.splitCardHighlighted
      ]}>
        <View style={styles.splitHeader}>
          <View style={styles.heatIcon}>{item.is_hot ? <FontAwesome6 name="fire" size={16} color="#FF2D00" /> : getHeatIcon(item.seconds_on_list)}</View>
          <Text style={styles.splitSymbol}>{item.symbol}</Text>
          {halt && <Text style={styles.haltBadge}>HALT</Text>}
          {streamedSymbols.has(item.symbol) && <Text style={styles.liveBadge}>LIVE</Text>}
          {item.has_fresh_news && <FontAwesome6 name="newspaper" size={10} color="#60a5fa" style={styles.newsIcon} />}
          {crossScannerSymbols.has(item.symbol) && <Text style={styles.setupBadge}>SETUP</Text>}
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
          <Text style={styles.splitStat}>
            {item.volume_delta !== null && item.volume_delta !== undefined
              ? item.volume_delta >= 1_000_000
                ? `${(item.volume_delta / 1_000_000).toFixed(1)}M vol`
                : item.volume_delta >= 1000
                  ? `${(item.volume_delta / 1000).toFixed(1)}K vol`
                  : `${item.volume_delta} vol`
              : '--'}
          </Text>
        </View>
      </View>
    </TouchableOpacity>
  );
  };

  // Header component for momentum FlatList
  const MomentumHeader = () => (
    <View>
      <View style={styles.panelHeader}>
        <Text style={styles.panelTitle}><FontAwesome6 name="arrow-trend-up" size={14} color="#818CF8" /> Momentum</Text>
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
            ? 'Also on Rapid scanner'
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
        <Text style={styles.panelTitle}><FontAwesome6 name="bolt-lightning" size={14} color="#FBBF24" /> Rapid</Text>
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
            ? 'Also on Momentum scanner'
            : '7%+ in 2min'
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
            {getMarketIcon()} {getMarketModeLabel()}
            {' • '}
            <Text style={styles.refreshInfo}><FontAwesome6 name="arrow-trend-up" size={10} color="#818CF8" /> 15s • <FontAwesome6 name="bolt-lightning" size={10} color="#FBBF24" /> 5s</Text>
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
              <FontAwesome6 name="arrow-trend-up" size={12} color={showMomentum ? '#818CF8' : '#888'} /> ({displayMomentumResults.length})
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.toggleButton, showRapid && styles.toggleActive]}
            onPress={() => setShowRapid(!showRapid)}
          >
            <Text style={[styles.toggleText, showRapid && styles.toggleTextActive]}>
              <FontAwesome6 name="bolt-lightning" size={12} color={showRapid ? '#FBBF24' : '#888'} /> ({displayRapidResults.length})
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
        <View style={styles.legendIcons}>
          <FontAwesome6 name="fire" size={12} color="#FF2D00" /><Text style={styles.legendText}> &lt;1m  </Text>
          <FontAwesome6 name="fire-flame-curved" size={11} color="#FF6B00" /><Text style={styles.legendText}> 1-5m  </Text>
          <FontAwesome6 name="fire-flame-simple" size={10} color="#FF9500" /><Text style={styles.legendText}> 5-10m  </Text>
          <FontAwesome6 name="snowflake" size={9} color="#6B7280" /><Text style={styles.legendText}> 10m+</Text>
        </View>
        <TouchableOpacity style={styles.legendInfoButton} onPress={() => setInfoModalVisible(true)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <FontAwesome6 name="circle-info" size={14} color="#4ade80" />
        </TouchableOpacity>
      </View>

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

      {/* Dashboard Info Modal */}
      <DashboardInfoModal visible={infoModalVisible} onClose={() => setInfoModalVisible(false)} />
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
  haltBadge: {
    fontSize: 8,
    fontWeight: '800',
    color: '#fff',
    backgroundColor: '#ef4444',
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: 3,
    marginRight: 4,
    overflow: 'hidden',
    letterSpacing: 0.5,
  },
  liveBadge: {
    fontSize: 7,
    fontWeight: '800',
    color: '#fff',
    backgroundColor: '#6366f1',
    paddingHorizontal: 3,
    paddingVertical: 1,
    borderRadius: 3,
    marginRight: 4,
    overflow: 'hidden',
    letterSpacing: 0.5,
  },
  splitHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  heatIcon: {
    width: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 4,
  },
  legendIcons: {
    flexDirection: 'row',
    alignItems: 'center',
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
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 8,
    paddingHorizontal: 12,
    backgroundColor: '#0f0f1a',
  },
  legendInfoButton: {
    position: 'absolute',
    right: 12,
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