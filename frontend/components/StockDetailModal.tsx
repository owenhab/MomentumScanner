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
  Pressable,
  ActivityIndicator,
  ScrollView,
  Linking,
  useWindowDimensions,
} from 'react-native';
import { useAction, useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';
import { ActiveHalt } from '../context/ScannerContext';
import RiskRewardCalculator from './RiskRewardCalculator';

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
  // Short-sell data
  easyToBorrow: boolean;
  shortInterest: number | null;
  shortPercentOfFloat: number | null;
  shortRatio: number | null;
  thresholdSecurity: boolean;
};

type NewsArticle = {
  headline: string;
  source: string;
  time: string;
  url: string;
  summary?: string;
};

type StockDetailModalProps = {
  visible: boolean;
  symbol: string;
  companyName?: string;
  currentPrice?: number;
  floatShares?: number | null;
  haltInfo?: ActiveHalt;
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
  floatShares,
  haltInfo,
  onClose,
}: StockDetailModalProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const [detail, setDetail] = useState<StockDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [newsLoading, setNewsLoading] = useState(false);

  const getStockDetail = useAction(api.tradier.getStockDetail);
  const getNewsAction = useAction(api.news.getForSymbol);

  // Reactive live quote subscription — updates instantly when streaming bridge pushes data
  const liveQuote = useQuery(
    api.streaming.getLiveQuote,
    visible && symbol ? { symbol } : "skip"
  );

  const fetchDetail = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDetail(null);
    setArticles([]);

    try {
      const data = await getStockDetail({ symbol });
      setDetail(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch stock details');
    } finally {
      setLoading(false);
    }
  }, [symbol, getStockDetail]);

  const fetchNews = useCallback(async () => {
    setNewsLoading(true);
    try {
      const data = await getNewsAction({ symbol, maxArticles: 10, lookbackHours: 24 });
      setArticles(data.articles || []);
    } catch {
      // News is non-critical, fail silently
    } finally {
      setNewsLoading(false);
    }
  }, [symbol, getNewsAction]);

  useEffect(() => {
    if (visible && symbol) {
      fetchDetail(); // One-time REST fetch for static fields (sector, industry, 52-week, short data, etc.)
      fetchNews();
    }
  }, [visible, symbol, fetchDetail, fetchNews]);

  const formatTime = (isoTime: string): string => {
    try {
      const date = new Date(isoTime);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      const diffMins = Math.floor(diffMs / (1000 * 60));
      if (diffMins < 60) return `${diffMins}m ago`;
      if (diffHours < 24) return `${diffHours}h ago`;
      return `${Math.floor(diffHours / 24)}d ago`;
    } catch {
      return '';
    }
  };

  const formatNumber = (val: number | null, decimals: number = 2): string => {
    if (val === null || val === undefined) return '--';
    return val.toFixed(decimals);
  };

  const formatFloat = (shares: number | null | undefined): string => {
    if (shares === null || shares === undefined || shares >= 1_000_000_000) return 'N/A';
    if (shares >= 1_000_000) return `${(shares / 1_000_000).toFixed(1)}M`;
    if (shares >= 1_000) return `${(shares / 1_000).toFixed(0)}K`;
    return `${shares}`;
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

  // Prefer live streaming data for price/bid/ask/volume; fall back to REST detail
  const price = liveQuote?.price ?? detail?.last ?? currentPrice ?? null;
  const liveBid = liveQuote?.bid ?? detail?.bid ?? null;
  const liveAsk = liveQuote?.ask ?? detail?.ask ?? null;
  const liveVolume = liveQuote ? liveQuote.volume : detail?.volume ?? null;

  // Compute change from live data (prevClose from streaming query) or fall back to REST detail
  const prevClose = liveQuote?.prevClose ?? detail?.prevClose ?? null;
  let change: number | null = null;
  let changePct: number | null = null;
  if (price !== null && prevClose) {
    change = price - prevClose;
    changePct = (change / prevClose) * 100;
  } else {
    change = detail?.change ?? null;
    changePct = detail?.changePercent ?? null;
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
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
          <View style={[styles.modalContainer, { width: windowWidth * 0.9, maxWidth: 750, maxHeight: windowHeight * 0.85 }]}>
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
                  {detail.easyToBorrow ? (
                    <View style={[styles.tag, styles.tagETB]}>
                      <Text style={styles.tagETBText}>E</Text>
                    </View>
                  ) : (detail.thresholdSecurity || (!detail.easyToBorrow && detail.shortPercentOfFloat !== null && detail.shortPercentOfFloat >= 20)) ? (
                    <View style={[styles.tag, styles.tagHTB]}>
                      <Text style={styles.tagHTBText}>H</Text>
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
              {/* Halt Banner */}
              {haltInfo && (
                <View style={styles.haltBanner}>
                  <View style={styles.haltBannerHeader}>
                    <Text style={styles.haltBannerTitle}>TRADING HALTED</Text>
                    <Text style={styles.haltBannerTime}>Since {haltInfo.haltTime} ET</Text>
                  </View>
                  <View style={styles.haltBannerBody}>
                    {haltInfo.reasonCode ? (
                      <View style={styles.haltReasonBadge}>
                        <Text style={styles.haltReasonCode}>{haltInfo.reasonCode}</Text>
                      </View>
                    ) : null}
                    <Text style={styles.haltReasonText}>{haltInfo.reasonText}</Text>
                  </View>
                  <View style={styles.haltResumptionRow}>
                    <Text style={styles.haltResumptionLabel}>Est. Resumption</Text>
                    <Text style={styles.haltResumptionValue}>{haltInfo.estimatedResumption}</Text>
                  </View>
                  {haltInfo.exchange ? (
                    <View style={styles.haltResumptionRow}>
                      <Text style={styles.haltResumptionLabel}>Exchange</Text>
                      <Text style={styles.haltResumptionValue}>{haltInfo.exchange}</Text>
                    </View>
                  ) : null}
                </View>
              )}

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

              {/* R:R Calculator */}
              {price !== null && <RiskRewardCalculator currentPrice={price} />}

              {/* News Section */}
              {newsLoading ? (
                <View style={styles.newsLoadingRow}>
                  <ActivityIndicator size="small" color="#4ade80" />
                  <Text style={styles.newsLoadingText}>Loading news...</Text>
                </View>
              ) : articles.length > 0 ? (
                <View style={styles.section}>
                  <Text style={styles.sectionTitle}>News ({articles.length})</Text>
                  {articles.map((article, idx) => (
                    <TouchableOpacity
                      key={`${article.url}-${idx}`}
                      style={styles.articleCard}
                      onPress={() => article.url && Linking.openURL(article.url)}
                      activeOpacity={0.7}
                    >
                      <View style={styles.articleHeader}>
                        <Text style={styles.articleSource}>{article.source}</Text>
                        <Text style={styles.articleTime}>{formatTime(article.time)}</Text>
                      </View>
                      <Text style={styles.articleHeadline} numberOfLines={3}>
                        {article.headline}
                      </Text>
                      {article.summary ? (
                        <Text style={styles.articleSummary} numberOfLines={2}>
                          {article.summary}
                        </Text>
                      ) : null}
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}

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

              {/* Volume & Float */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Volume & Float</Text>
                {renderStatRow('Float', formatFloat(floatShares))}
                {renderStatRow('Volume', formatVolume(liveVolume))}
                {renderStatRow('Avg Volume', formatVolume(detail.avgVolume))}
                {liveVolume && detail.avgVolume && detail.avgVolume > 0 ? (
                  renderStatRow(
                    'Relative Volume',
                    `${(liveVolume / detail.avgVolume).toFixed(2)}x`,
                    liveVolume / detail.avgVolume >= 2 ? '#4ade80' : undefined,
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
                  liveBid !== null
                    ? `$${formatNumber(liveBid)}${!liveQuote && detail.bidSize ? ` x ${detail.bidSize}` : ''}`
                    : '--',
                )}
                {renderStatRow(
                  'Ask',
                  liveAsk !== null
                    ? `$${formatNumber(liveAsk)}${!liveQuote && detail.askSize ? ` x ${detail.askSize}` : ''}`
                    : '--',
                )}
                {liveBid !== null && liveAsk !== null && liveBid > 0 ? (
                  renderStatRow(
                    'Spread',
                    `$${(liveAsk - liveBid).toFixed(2)} (${(((liveAsk - liveBid) / liveBid) * 100).toFixed(2)}%)`,
                  )
                ) : null}
              </View>

              {/* Short Availability */}
              <View style={styles.section}>
                <Text style={styles.sectionTitle}>Short Availability</Text>
                {(() => {
                  const hasShortData = detail.shortInterest !== null || detail.shortRatio !== null;
                  const isETB = detail.easyToBorrow;
                  const isThreshold = detail.thresholdSecurity;
                  const isHTB = !isETB && detail.shortPercentOfFloat !== null && detail.shortPercentOfFloat >= 20;

                  // Four tiers: Threshold (worst) > HTB (>=20% short/float) > ETB > No Data
                  let statusLabel: string;
                  let badgeStyle: any;
                  let textStyle: any;

                  if (isThreshold) {
                    statusLabel = '⛔ Threshold Security';
                    badgeStyle = styles.borrowBadgeThreshold;
                    textStyle = styles.borrowBadgeTextThreshold;
                  } else if (isHTB) {
                    statusLabel = '⚠️ Hard to Borrow';
                    badgeStyle = styles.borrowBadgeHTB;
                    textStyle = styles.borrowBadgeTextHTB;
                  } else if (isETB) {
                    statusLabel = '✅ Easy to Borrow';
                    badgeStyle = styles.borrowBadgeETB;
                    textStyle = styles.borrowBadgeTextETB;
                  } else if (hasShortData) {
                    statusLabel = '📊 Check Broker';
                    badgeStyle = styles.borrowBadgeLocate;
                    textStyle = styles.borrowBadgeTextLocate;
                  } else {
                    statusLabel = '— No Data';
                    badgeStyle = styles.borrowBadgeUnknown;
                    textStyle = styles.borrowBadgeTextUnknown;
                  }

                  return (
                    <>
                      <View style={styles.statRow}>
                        <Text style={styles.statLabel}>Status</Text>
                        <View style={[styles.borrowBadge, badgeStyle]}>
                          <Text style={[styles.borrowBadgeText, textStyle]}>
                            {statusLabel}
                          </Text>
                        </View>
                      </View>
                      {detail.shortInterest !== null ? (
                        renderStatRow(
                          'Short Interest',
                          formatVolume(detail.shortInterest),
                        )
                      ) : null}
                      {detail.shortPercentOfFloat !== null ? (
                        renderStatRow(
                          'Short % of Float',
                          `${detail.shortPercentOfFloat.toFixed(1)}%`,
                          detail.shortPercentOfFloat >= 20 ? '#f87171' : detail.shortPercentOfFloat >= 10 ? '#f59e0b' : undefined,
                        )
                      ) : null}
                      {detail.shortRatio !== null ? (
                        renderStatRow(
                          'Days to Cover',
                          detail.shortRatio.toFixed(2),
                          detail.shortRatio >= 10 ? '#f87171' : detail.shortRatio >= 5 ? '#f59e0b' : undefined,
                        )
                      ) : null}
                    </>
                  );
                })()}
              </View>

              <View style={{ height: 20 }} />
            </ScrollView>
          ) : null}
          </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContainer: {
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
  tagETB: {
    backgroundColor: '#1a2a1a',
    borderWidth: 1,
    borderColor: '#4ade80',
  },
  tagETBText: {
    fontSize: 10,
    color: '#4ade80',
    fontWeight: '700',
  },
  tagHTB: {
    backgroundColor: '#2a1a1a',
    borderWidth: 1,
    borderColor: '#f87171',
  },
  tagHTBText: {
    fontSize: 10,
    color: '#f87171',
    fontWeight: '700',
  },
  tagThreshold: {
    backgroundColor: '#2a1a1a',
    borderWidth: 1,
    borderColor: '#ef4444',
  },
  tagThresholdText: {
    fontSize: 10,
    color: '#ef4444',
    fontWeight: '700',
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
  newsLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    marginBottom: 16,
    gap: 8,
  },
  newsLoadingText: {
    color: '#888',
    fontSize: 12,
  },
  articleCard: {
    backgroundColor: '#0f0f1a',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: '#2a2a4a',
  },
  articleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  articleSource: {
    fontSize: 11,
    color: '#4ade80',
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  articleTime: {
    fontSize: 11,
    color: '#666',
  },
  articleHeadline: {
    fontSize: 14,
    color: '#fff',
    lineHeight: 20,
    fontWeight: '500',
  },
  articleSummary: {
    fontSize: 12,
    color: '#888',
    lineHeight: 18,
    marginTop: 6,
  },
  borrowBadge: {
    borderRadius: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  borrowBadgeETB: {
    backgroundColor: '#1a2a1a',
    borderWidth: 1,
    borderColor: '#4ade80',
  },
  borrowBadgeHTB: {
    backgroundColor: '#2a1a1a',
    borderWidth: 1,
    borderColor: '#f87171',
  },
  borrowBadgeThreshold: {
    backgroundColor: '#2a0a0a',
    borderWidth: 1,
    borderColor: '#ef4444',
  },
  borrowBadgeLocate: {
    backgroundColor: '#2a2a1a',
    borderWidth: 1,
    borderColor: '#f59e0b',
  },
  borrowBadgeUnknown: {
    backgroundColor: '#1a1a2e',
    borderWidth: 1,
    borderColor: '#555',
  },
  borrowBadgeText: {
    fontSize: 12,
    fontWeight: '700',
  },
  borrowBadgeTextETB: {
    color: '#4ade80',
  },
  borrowBadgeTextHTB: {
    color: '#f87171',
  },
  borrowBadgeTextThreshold: {
    color: '#ef4444',
  },
  borrowBadgeTextLocate: {
    color: '#f59e0b',
  },
  borrowBadgeTextUnknown: {
    color: '#888',
  },
  haltBanner: {
    backgroundColor: '#1a0505',
    borderWidth: 1,
    borderColor: '#ef4444',
    borderRadius: 10,
    padding: 14,
    marginBottom: 16,
  },
  haltBannerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  haltBannerTitle: {
    fontSize: 14,
    fontWeight: '800',
    color: '#ef4444',
    letterSpacing: 1,
  },
  haltBannerTime: {
    fontSize: 12,
    color: '#f87171',
  },
  haltBannerBody: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  haltReasonBadge: {
    backgroundColor: '#ef4444',
    borderRadius: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  haltReasonCode: {
    fontSize: 12,
    fontWeight: '800',
    color: '#fff',
  },
  haltReasonText: {
    fontSize: 13,
    color: '#f87171',
    flex: 1,
  },
  haltResumptionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
    borderTopWidth: 1,
    borderTopColor: '#3a1515',
  },
  haltResumptionLabel: {
    fontSize: 12,
    color: '#888',
  },
  haltResumptionValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#fca5a5',
  },
});
