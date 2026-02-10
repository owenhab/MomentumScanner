/**
 * StockDetailModal Component
 *
 * Displays detailed stock quote info in a centered popup modal.
 * Shows: symbol, company name, exchange, price, change, day stats,
 * volume, 52-week range, bid/ask, and more.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  Dimensions,
} from 'react-native';
import { useAction } from 'convex/react';
import { api } from '../../convex/_generated/api';

type StockDetail = {
  symbol: string;
  description: string;
  exchange: string;
  type: string;
  sector: string;
  industry: string;
  country: string;
  last: number | null;
  change: number | null;
  changePercent: number | null;
  open: number | null;
  high: number | null;
  low: number | null;
  close: number | null;
  prevClose: number | null;
  volume: number | null;
  avgVolume: number | null;
  week52High: number | null;
  week52Low: number | null;
  bid: number | null;
  ask: number | null;
  bidSize: number | null;
  askSize: number | null;
};

type StockDetailModalProps = {
  visible: boolean;
  symbol: string;
  companyName?: string;
  currentPrice?: number;
  onClose: () => void;
};

const EXCHANGE_NAMES: Record<string, string> = {
  Q: 'NASDAQ',
  N: 'NYSE',
  A: 'NYSE American',
  P: 'NYSE Arca',
  Z: 'BATS',
  V: 'IEXG',
};

export default function StockDetailModal({
  visible,
  symbol,
  companyName,
  currentPrice,
  onClose,
}: StockDetailModalProps) {
  const [detail, setDetail] = useState<StockDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const getStockDetail = useAction(api.tradier.getStockDetail);

  const fetchDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDetail(null);

    try {
      const data = await getStockDetail({ symbol });
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch stock details');
    } finally {
      setLoading(false);
    }
  }, [symbol, getStockDetail]);

  useEffect(() => {
    if (visible && symbol) {
      fetchDetail();
    }
  }, [visible, symbol]);

  const formatNumber = (val: number | null, decimals: number = 2): string => {
    if (val === null || val === undefined) return '--';
    return val.toFixed(decimals);
  };

  const formatVolume = (vol: number | null): string => {
    if (vol === null || vol === undefined) return '--';
    if (vol >= 1_000_000) return `${(vol / 1_000_000).toFixed(2)}M`;
    if (vol >= 1_000) return `${(vol / 1_000).toFixed(2)}K`;
    return vol.toLocaleString();
  };

  const exchangeName = detail
    ? EXCHANGE_NAMES[detail.exchange] || detail.exchange
    : '';

  const price = detail?.last ?? currentPrice ?? null;

  // Tradier returns null for change/changePercent outside regular hours.
  // Fall back to computing from last vs prevClose.
  let change = detail?.change ?? null;
  let changePct = detail?.changePercent ?? null;
  if (change === null && price !== null && detail?.prevClose) {
    change = price - detail.prevClose;
    changePct = (change / detail.prevClose) * 100;
  }
  const isPositive = (change ?? 0) >= 0;

  const renderStatRow = (label: string, value: string, color?: string) => (
    <View style={styles.statRow}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, color ? { color } : null]}>{value}</Text>
    </View>
  );

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.overlay}>
        <View style={styles.modalContainer}>
          {/* Header */}
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Text style={styles.symbolText}>{symbol}</Text>
              {(detail?.description || companyName) && (
                <Text style={styles.descriptionText} numberOfLines={2}>
                  {detail?.description || companyName}
                </Text>
              )}
              {/* Info tags: country | exchange | sector/industry */}
              {detail ? (
                <View style={styles.tagRow}>
                  {detail.country ? (
                    <View style={styles.tag}>
                      <Text style={styles.tagText}>{detail.country}</Text>
                    </View>
                  ) : null}
                  {exchangeName ? (
                    <View style={styles.tag}>
                      <Text style={styles.tagText}>{exchangeName}</Text>
                    </View>
                  ) : null}
                  {detail.sector ? (
                    <View style={styles.tag}>
                      <Text style={styles.tagText}>{detail.sector}</Text>
                    </View>
                  ) : null}
                  {detail.industry ? (
                    <View style={[styles.tag, styles.tagIndustry]}>
                      <Text style={styles.tagIndustryText}>{detail.industry}</Text>
                    </View>
                  ) : null}
                </View>
              ) : exchangeName ? (
                <Text style={styles.exchangeText}>
                  {exchangeName}
                  {detail?.type ? ` | ${detail.type}` : ''}
                </Text>
              ) : null}
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Text style={styles.closeText}>X</Text>
            </TouchableOpacity>
          </View>

          {/* Content */}
          {loading ? (
            <View style={styles.centerContent}>
              <ActivityIndicator size="large" color="#4ade80" />
              <Text style={styles.loadingText}>Loading quote...</Text>
            </View>
          ) : error ? (
            <View style={styles.centerContent}>
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity onPress={fetchDetail} style={styles.retryButton}>
                <Text style={styles.retryText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : detail ? (
            <ScrollView style={styles.scrollContent} showsVerticalScrollIndicator={true}>
              {/* Price Section */}
              <View style={styles.priceSection}>
                <Text style={styles.priceText}>
                  ${formatNumber(price)}
                </Text>
                <Text style={[
                  styles.changeText,
                  isPositive ? styles.positive : styles.negative,
                ]}>
                  {isPositive ? '+' : ''}{formatNumber(change)} ({isPositive ? '+' : ''}{formatNumber(changePct)}%)
                </Text>
              </View>

              {/* Day Stats */}
              <View style={styles.section}>
                {detail.open !== null ? (
                  <>
                    <Text style={styles.sectionTitle}>Today</Text>
                    {renderStatRow('Open', `$${formatNumber(detail.open)}`)}
                    {renderStatRow('High', `$${formatNumber(detail.high)}`)}
                    {renderStatRow('Low', `$${formatNumber(detail.low)}`)}
                    {renderStatRow('Prev Close', `$${formatNumber(detail.prevClose)}`)}
                  </>
                ) : (
                  <>
                    <Text style={styles.sectionTitle}>Price Info</Text>
                    {renderStatRow('Prev Close', `$${formatNumber(detail.prevClose)}`)}
                    {detail.close !== null && renderStatRow('Last Close', `$${formatNumber(detail.close)}`)}
                    <Text style={styles.noDataNote}>Regular session has not started</Text>
                  </>
                )}
              </View>

              {/* Volume */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Volume</Text>
                {renderStatRow('Volume', formatVolume(detail.volume))}
                {renderStatRow('Avg Volume', formatVolume(detail.avgVolume))}
                {detail.volume && detail.avgVolume && detail.avgVolume > 0 ? (
                  renderStatRow(
                    'Relative Volume',
                    `${(detail.volume / detail.avgVolume).toFixed(2)}x`,
                    detail.volume / detail.avgVolume >= 2 ? '#4ade80' : undefined,
                  )
                ) : null}
              </View>

              {/* 52-Week Range */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>52-Week Range</Text>
                {renderStatRow('52W High', `$${formatNumber(detail.week52High)}`)}
                {renderStatRow('52W Low', `$${formatNumber(detail.week52Low)}`)}
                {price !== null && detail.week52High !== null && detail.week52Low !== null && detail.week52High !== detail.week52Low ? (
                  renderStatRow(
                    'Position',
                    `${(((price - detail.week52Low) / (detail.week52High - detail.week52Low)) * 100).toFixed(0)}%`,
                  )
                ) : null}
              </View>

              {/* Bid / Ask */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Bid / Ask</Text>
                {renderStatRow(
                  'Bid',
                  detail.bid !== null
                    ? `$${formatNumber(detail.bid)}${detail.bidSize ? ` x ${detail.bidSize}` : ''}`
                    : '--',
                )}
                {renderStatRow(
                  'Ask',
                  detail.ask !== null
                    ? `$${formatNumber(detail.ask)}${detail.askSize ? ` x ${detail.askSize}` : ''}`
                    : '--',
                )}
                {detail.bid !== null && detail.ask !== null && detail.bid > 0 ? (
                  renderStatRow(
                    'Spread',
                    `$${(detail.ask - detail.bid).toFixed(2)} (${(((detail.ask - detail.bid) / detail.bid) * 100).toFixed(2)}%)`,
                  )
                ) : null}
              </View>

              <View style={{ height: 20 }} />
            </ScrollView>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const { width, height } = Dimensions.get('window');

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
    width: width * 0.9,
    maxHeight: height * 0.8,
    backgroundColor: '#1a1a2e',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#2a2a4a',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a4a',
    backgroundColor: '#0f0f1a',
  },
  headerLeft: {
    flex: 1,
  },
  symbolText: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#fff',
  },
  descriptionText: {
    fontSize: 12,
    color: '#888',
    marginTop: 2,
  },
  exchangeText: {
    fontSize: 11,
    color: '#4ade80',
    marginTop: 4,
  },
  tagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 6,
  },
  tag: {
    backgroundColor: '#2a2a4a',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  tagText: {
    fontSize: 10,
    color: '#4ade80',
    fontWeight: '600',
  },
  tagIndustry: {
    backgroundColor: '#1a2a3a',
    borderWidth: 1,
    borderColor: '#3a5a7a',
  },
  tagIndustryText: {
    fontSize: 10,
    color: '#60a5fa',
    fontWeight: '600',
  },
  closeButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#2a2a4a',
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 12,
  },
  closeText: {
    color: '#fff',
    fontSize: 16,
    fontWeight: 'bold',
  },
  centerContent: {
    padding: 40,
    alignItems: 'center',
  },
  loadingText: {
    color: '#888',
    marginTop: 12,
  },
  errorText: {
    color: '#ef4444',
    textAlign: 'center',
    marginBottom: 12,
  },
  retryButton: {
    paddingHorizontal: 20,
    paddingVertical: 8,
    backgroundColor: '#4ade80',
    borderRadius: 8,
  },
  retryText: {
    color: '#000',
    fontWeight: '600',
  },
  scrollContent: {
    padding: 16,
  },
  priceSection: {
    alignItems: 'center',
    marginBottom: 20,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a4a',
  },
  priceText: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#fff',
  },
  changeText: {
    fontSize: 16,
    fontWeight: '600',
    marginTop: 4,
  },
  positive: {
    color: '#4ade80',
  },
  negative: {
    color: '#f87171',
  },
  section: {
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#4ade80',
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: '#1f1f3a',
  },
  statLabel: {
    fontSize: 13,
    color: '#888',
  },
  statValue: {
    fontSize: 13,
    fontWeight: '600',
    color: '#fff',
  },
  noDataNote: {
    fontSize: 11,
    color: '#666',
    fontStyle: 'italic',
    textAlign: 'center',
    marginTop: 6,
  },
});
