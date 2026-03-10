/**
 * HaltScreen
 *
 * Displays active and recently-resumed trading halts in a stacked list.
 * Active halts on top, resumed halts below. Cards are clickable
 * and open StockDetailModal like the other scanner screens.
 *
 * LULD/volatility halts (LUDP, LUDS, M) show a 5-minute countdown timer
 * and transition to a "Resume Pending" state when the countdown expires.
 */

import React, { useState, useMemo, useEffect } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { FontAwesome6 } from '@expo/vector-icons';
import { useScanner, HaltScreenItem, ActiveHalt } from '../context/ScannerContext';
import StockDetailModal from '../components/StockDetailModal';
import HaltInfoModal from '../components/HaltInfoModal';
import { shouldSuppressTap } from '../utils/swipeGuard';

// ============================================
// CONSTANTS
// ============================================

/** LULD / volatility pause reason codes that typically resolve in ~5 minutes */
const LULD_CODES = new Set(['LUDP', 'LUDS', 'M']);

/** Standard LULD halt duration: 5 minutes */
const LULD_DURATION_MS = 5 * 60 * 1000;

// ============================================
// LIST ITEM UNION TYPE
// ============================================

type HaltListItem =
  | { type: 'sectionHeader'; title: string; count: number; key: string }
  | { type: 'halt'; data: HaltScreenItem; isResumed: boolean; isStale: boolean; key: string };

// ============================================
// HELPERS
// ============================================

/** Check if a halt is a LULD volatility pause */
function isLuldHalt(reasonCode?: string): boolean {
  return !!reasonCode && LULD_CODES.has(reasonCode);
}

/** Format remaining ms as "M:SS" countdown string */
function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return '0:00';
  const totalSeconds = Math.ceil(remainingMs / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/**
 * Format a halt time like "09:50:33" (24h ET) to "9:50:33 AM ET".
 */
function formatHaltTime(haltTime: string): string {
  const parts = haltTime.split(':');
  if (parts.length < 2) return haltTime;

  let hour = parseInt(parts[0], 10);
  const minute = parts[1];
  const second = parts[2] || '00';
  if (isNaN(hour)) return haltTime;

  const ampm = hour >= 12 ? 'PM' : 'AM';
  if (hour > 12) hour -= 12;
  if (hour === 0) hour = 12;

  return `${hour}:${minute}:${second} ${ampm} ET`;
}

/**
 * Format resumedAt epoch to a readable time string.
 */
function formatResumedAt(epochMs: number): string {
  if (!epochMs) return 'Unknown';
  const date = new Date(epochMs);
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
    timeZone: 'America/New_York',
  }) + ' ET';
}

// ============================================
// COMPONENT
// ============================================

export default function HaltScreen() {
  const {
    haltScreenData,
    haltScreenLoading,
    activeHalts,
  } = useScanner();

  const [infoModalVisible, setInfoModalVisible] = useState(false);
  const [detailModalVisible, setDetailModalVisible] = useState(false);
  const [detailStock, setDetailStock] = useState<{
    symbol: string;
    name: string;
    haltItem?: HaltScreenItem;
  } | null>(null);

  // Ticking clock for LULD countdown timers
  const [now, setNow] = useState(Date.now());

  // Only run the 1-second interval when there are active LULD halts
  const hasActiveLuld = useMemo(() => {
    if (!haltScreenData) return false;
    return haltScreenData.active.some(
      (h) => isLuldHalt(h.reasonCode) && h.haltStartEpoch
    );
  }, [haltScreenData]);

  useEffect(() => {
    if (!hasActiveLuld) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [hasActiveLuld]);

  const openDetailModal = (item: HaltScreenItem) => {
    if (shouldSuppressTap()) return;
    setDetailStock({ symbol: item.symbol, name: item.name, haltItem: item });
    setDetailModalVisible(true);
  };

  const closeDetailModal = () => {
    setDetailModalVisible(false);
    setDetailStock(null);
  };

  // Build haltInfo for the StockDetailModal
  const detailHaltInfo = useMemo<ActiveHalt | undefined>(() => {
    if (!detailStock) return undefined;
    // Try active halts map first (for active halts)
    const fromMap = activeHalts.get(detailStock.symbol);
    if (fromMap) return fromMap;
    // For resumed halts, construct from the stored item
    if (detailStock.haltItem) {
      return {
        symbol: detailStock.haltItem.symbol,
        name: detailStock.haltItem.name,
        exchange: detailStock.haltItem.exchange,
        haltTime: detailStock.haltItem.haltTime,
        reasonCode: detailStock.haltItem.reasonCode,
        reasonText: detailStock.haltItem.reasonText,
        resumptionTime: detailStock.haltItem.resumptionTime,
        estimatedResumption: detailStock.haltItem.estimatedResumption,
      };
    }
    return undefined;
  }, [detailStock, activeHalts]);

  // Build flattened list with section headers
  const listData = useMemo<HaltListItem[]>(() => {
    if (!haltScreenData) return [];

    const items: HaltListItem[] = [];

    // Active section
    items.push({
      type: 'sectionHeader',
      title: 'Active Halts',
      count: haltScreenData.active.length,
      key: 'header-active',
    });
    for (const halt of haltScreenData.active) {
      items.push({
        type: 'halt',
        data: halt,
        isResumed: false,
        isStale: false,
        key: `active-${halt.symbol}`,
      });
    }

    // Resumed section
    items.push({
      type: 'sectionHeader',
      title: 'Resumed',
      count: haltScreenData.resumed.length,
      key: 'header-resumed',
    });
    for (const halt of haltScreenData.resumed) {
      items.push({
        type: 'halt',
        data: halt,
        isResumed: true,
        isStale: false,
        key: `resumed-${halt.symbol}-${halt.resumedAt}`,
      });
    }

    // Stale section
    items.push({
      type: 'sectionHeader',
      title: 'Stale Halts',
      count: haltScreenData.stale.length,
      key: 'header-stale',
    });
    for (const halt of haltScreenData.stale) {
      items.push({
        type: 'halt',
        data: halt,
        isResumed: false,
        isStale: true,
        key: `stale-${halt.symbol}`,
      });
    }

    return items;
  }, [haltScreenData]);

  // ============================================
  // RENDER ITEMS
  // ============================================

  const renderItem = ({ item }: { item: HaltListItem }) => {
    if (item.type === 'sectionHeader') {
      const iconName = item.title === 'Active Halts'
        ? 'circle-pause'
        : item.title === 'Stale Halts'
          ? 'clock'
          : 'circle-play';
      const color = item.title === 'Active Halts'
        ? '#ef4444'
        : item.title === 'Stale Halts'
          ? '#f59e0b'
          : '#4ade80';
      return (
        <View style={styles.sectionHeader}>
          <FontAwesome6 name={iconName} size={12} color={color} />
          <Text style={[styles.sectionTitle, { color }]}>
            {item.title} ({item.count})
          </Text>
        </View>
      );
    }

    const { data, isResumed, isStale } = item;
    const isDimmed = isResumed || isStale;

    // LULD countdown logic (active halts only)
    const isLuld = !isResumed && !isStale && isLuldHalt(data.reasonCode);
    const luldRemainingMs = isLuld && data.haltStartEpoch
      ? (data.haltStartEpoch + LULD_DURATION_MS) - now
      : null;
    const isResumePending = isLuld && luldRemainingMs !== null && luldRemainingMs <= 0;

    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => openDetailModal(data)}
      >
        <View style={[
          styles.stockCard,
          isResumed ? styles.stockCardResumed
            : isStale ? styles.stockCardStale
            : styles.stockCardActive,
        ]}>
          {/* Row 1: Symbol + Reason Badge + Countdown/Pending + Time */}
          <View style={styles.cardRow1}>
            <View style={styles.symbolSection}>
              <Text style={[styles.symbol, isDimmed && styles.symbolDimmed]}>
                {data.symbol}
              </Text>
              {data.reasonCode && (
                <View style={[
                  styles.reasonBadge,
                  isResumed && styles.reasonBadgeDimmed,
                  isStale && styles.reasonBadgeStale,
                ]}>
                  <Text style={styles.reasonBadgeText}>{data.reasonCode}</Text>
                </View>
              )}
              {/* LULD countdown badge */}
              {isLuld && luldRemainingMs !== null && luldRemainingMs > 0 && (
                <View style={styles.countdownBadge}>
                  <Text style={styles.countdownText}>
                    {formatCountdown(luldRemainingMs)}
                  </Text>
                </View>
              )}
              {/* Resume pending badge */}
              {isResumePending && (
                <View style={styles.pendingBadge}>
                  <Text style={styles.pendingBadgeText}>PENDING</Text>
                </View>
              )}
              {isResumed && (
                <View style={styles.resumedBadge}>
                  <Text style={styles.resumedBadgeText}>RESUMED</Text>
                </View>
              )}
              {isStale && (
                <View style={styles.staleBadge}>
                  <Text style={styles.staleBadgeText}>STALE</Text>
                </View>
              )}
            </View>
            <Text style={[styles.haltTime, isDimmed && styles.textDimmed]}>
              {formatHaltTime(data.haltTime)}
            </Text>
          </View>

          {/* Row 2: Name + Exchange */}
          <View style={styles.cardRow2}>
            <Text style={[styles.companyName, isDimmed && styles.textDimmed]} numberOfLines={1}>
              {data.name}
            </Text>
            {data.exchange && (
              <Text style={[styles.exchange, isDimmed && styles.textDimmed]}>
                {data.exchange}
              </Text>
            )}
          </View>

          {/* Row 3: Reason text (override for resume pending) */}
          <Text style={[styles.reasonText, isDimmed && styles.textDimmed]}>
            {isResumePending
              ? 'Bands Restored - Awaiting Confirm'
              : data.reasonText}
          </Text>

          {/* Row 4: Resumption info */}
          {isResumed ? (
            <View style={styles.resumeRow}>
              <Text style={styles.resumeLabel}>Resumed:</Text>
              <Text style={styles.resumeValue}>
                {formatResumedAt(data.resumedAt ?? 0)}
              </Text>
            </View>
          ) : isStale ? (
            <View style={styles.resumeRow}>
              <Text style={styles.staleLabel}>Halted:</Text>
              <Text style={styles.staleValue}>{data.haltDate}</Text>
            </View>
          ) : isResumePending ? (
            <View style={styles.resumeRow}>
              <Text style={styles.resumePendingLabel}>Resume Pending:</Text>
              <Text style={styles.resumePendingValue}>Awaiting confirmation</Text>
            </View>
          ) : (
            <View style={styles.resumeRow}>
              <Text style={styles.estResumeLabel}>Est. Resume:</Text>
              <Text style={styles.estResumeValue}>{data.estimatedResumption}</Text>
            </View>
          )}
        </View>
      </TouchableOpacity>
    );
  };

  // ============================================
  // LIST HEADER
  // ============================================

  const ListHeader = () => (
    <View style={styles.header}>
      <View style={styles.criteriaBar}>
        <Text style={styles.criteriaText}>
          <FontAwesome6 name="circle-pause" size={10} color="#ef4444" />{' '}
          NYSE + NASDAQ Trading Halts
        </Text>
      </View>
      <TouchableOpacity
        style={styles.noteBar}
        onPress={() => setInfoModalVisible(true)}
        activeOpacity={0.7}
      >
        <Text style={styles.noteText}>
          Refreshes every 60 seconds{'  '}
          <FontAwesome6 name="circle-info" size={12} color="#ef4444" />
          {'  '}About Halts
        </Text>
      </TouchableOpacity>
    </View>
  );

  // ============================================
  // EMPTY STATE
  // ============================================

  const EmptyList = () => (
    <View style={styles.emptyContainer}>
      <FontAwesome6 name="circle-pause" size={48} color="#333" />
      <Text style={styles.emptyTitle}>No Halts</Text>
      <Text style={styles.emptyText}>
        No trading halts are currently active, and no recently resumed halts are on record.
        Halts typically occur during market hours.
      </Text>
    </View>
  );

  // ============================================
  // LOADING STATE
  // ============================================

  if (haltScreenLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#ef4444" />
        <Text style={styles.loadingText}>Loading halts...</Text>
      </View>
    );
  }

  // Check if truly empty (no active, no stale, and no resumed)
  const isEmpty = !haltScreenData ||
    (haltScreenData.active.length === 0 && haltScreenData.stale.length === 0 && haltScreenData.resumed.length === 0);

  return (
    <View style={styles.container}>
      <FlatList
        data={isEmpty ? [] : listData}
        renderItem={renderItem}
        keyExtractor={(item) => item.key}
        ListHeaderComponent={ListHeader}
        ListEmptyComponent={EmptyList}
        contentContainerStyle={styles.listContent}
        keyboardShouldPersistTaps="handled"
      />

      {/* Stock Detail Modal */}
      <StockDetailModal
        visible={detailModalVisible}
        symbol={detailStock?.symbol || ''}
        companyName={detailStock?.name}
        haltInfo={detailHaltInfo}
        onClose={closeDetailModal}
      />

      {/* Halt Info Modal */}
      <HaltInfoModal
        visible={infoModalVisible}
        onClose={() => setInfoModalVisible(false)}
      />
    </View>
  );
}

// ============================================
// STYLES
// ============================================

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f0f1a',
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 100,
  },
  loadingContainer: {
    flex: 1,
    backgroundColor: '#0f0f1a',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    color: '#888',
    fontSize: 14,
  },

  // Header
  header: {
    marginBottom: 8,
    paddingTop: 16,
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
  },
  noteBar: {
    backgroundColor: '#1a1212',
    borderRadius: 6,
    padding: 8,
  },
  noteText: {
    color: '#ef4444',
    fontSize: 11,
    textAlign: 'center',
  },

  // Section headers
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 4,
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: '700',
  },

  // Stock cards
  stockCard: {
    backgroundColor: '#1a1a2e',
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#2a2a4a',
  },
  stockCardActive: {
    borderLeftWidth: 4,
    borderLeftColor: '#ef4444',
  },
  stockCardStale: {
    borderLeftWidth: 4,
    borderLeftColor: '#f59e0b',
    opacity: 0.7,
  },
  stockCardResumed: {
    borderLeftWidth: 4,
    borderLeftColor: '#2a2a4a',
    opacity: 0.6,
  },

  // Card Row 1: Symbol + Badge + Time
  cardRow1: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  symbolSection: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  symbol: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#fff',
  },
  symbolDimmed: {
    color: '#aaa',
  },
  reasonBadge: {
    backgroundColor: '#ef4444',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  reasonBadgeDimmed: {
    backgroundColor: '#7f1d1d',
  },
  reasonBadgeStale: {
    backgroundColor: '#92400e',
  },
  reasonBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
    fontFamily: 'monospace',
  },

  // LULD countdown badge
  countdownBadge: {
    backgroundColor: '#7f1d1d',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    minWidth: 40,
    alignItems: 'center',
  },
  countdownText: {
    color: '#fca5a5',
    fontSize: 11,
    fontWeight: '800',
    fontFamily: 'monospace',
  },

  // Resume pending badge
  pendingBadge: {
    backgroundColor: '#14532d',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  pendingBadgeText: {
    color: '#4ade80',
    fontSize: 10,
    fontWeight: '800',
  },

  resumedBadge: {
    backgroundColor: '#166534',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  resumedBadgeText: {
    color: '#4ade80',
    fontSize: 10,
    fontWeight: '800',
  },
  staleBadge: {
    backgroundColor: '#78350f',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  staleBadgeText: {
    color: '#f59e0b',
    fontSize: 10,
    fontWeight: '800',
  },
  haltTime: {
    fontSize: 12,
    fontWeight: '600',
    color: '#f87171',
    fontFamily: 'monospace',
  },

  // Card Row 2: Name + Exchange
  cardRow2: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  companyName: {
    fontSize: 12,
    color: '#888',
    flex: 1,
    marginRight: 8,
  },
  exchange: {
    fontSize: 11,
    color: '#666',
    fontWeight: '600',
  },

  // Reason text
  reasonText: {
    fontSize: 12,
    color: '#999',
    marginBottom: 8,
    lineHeight: 17,
  },

  // Resume info row
  resumeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#2a2a4a',
  },
  estResumeLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#f87171',
  },
  estResumeValue: {
    fontSize: 11,
    color: '#fca5a5',
  },
  resumeLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4ade80',
  },
  resumeValue: {
    fontSize: 11,
    color: '#86efac',
    fontFamily: 'monospace',
  },
  staleLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#f59e0b',
  },
  staleValue: {
    fontSize: 11,
    color: '#fbbf24',
    fontFamily: 'monospace',
  },

  // Resume pending row
  resumePendingLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: '#4ade80',
  },
  resumePendingValue: {
    fontSize: 11,
    color: '#86efac',
  },

  // Dimmed text for resumed cards
  textDimmed: {
    color: '#666',
  },

  // Empty state
  emptyContainer: {
    alignItems: 'center',
    paddingTop: 60,
    paddingHorizontal: 40,
    gap: 12,
  },
  emptyTitle: {
    color: '#666',
    fontSize: 18,
    fontWeight: 'bold',
  },
  emptyText: {
    color: '#555',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
});
