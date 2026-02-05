/**
 * NewsModal Component
 *
 * Displays aggregated news for a stock symbol in a centered popup modal.
 * Fetches from multiple sources: Yahoo Finance, Google News, TickerTick, and Finnhub (if configured).
 */

import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  Linking,
  Dimensions,
} from 'react-native';
import { API_URL } from '../context/ScannerContext';

type NewsArticle = {
  headline: string;
  source: string;
  time: string;
  url: string;
  summary?: string;
};

type NewsModalProps = {
  visible: boolean;
  symbol: string;
  companyName?: string;
  onClose: () => void;
};

export default function NewsModal({ visible, symbol, companyName, onClose }: NewsModalProps) {
  const [articles, setArticles] = useState<NewsArticle[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sourceCount, setSourceCount] = useState(0);

  useEffect(() => {
    if (visible && symbol) {
      fetchNews();
    }
  }, [visible, symbol]);

  const fetchNews = async () => {
    setLoading(true);
    setError(null);
    setArticles([]);

    try {
      // No API key needed - uses free news sources
      // Use 24h lookback to match has_fresh_news check
      const response = await fetch(
        `${API_URL}/news/${symbol}?max_articles=15&lookback_hours=24`
      );

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }

      const data = await response.json();
      setArticles(data.articles || []);
      setSourceCount(data.source_count || 0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to fetch news');
    } finally {
      setLoading(false);
    }
  };

  const openUrl = (url: string) => {
    if (url) {
      Linking.openURL(url);
    }
  };

  const formatTime = (isoTime: string): string => {
    try {
      const date = new Date(isoTime);
      const now = new Date();
      const diffMs = now.getTime() - date.getTime();
      const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
      const diffMins = Math.floor(diffMs / (1000 * 60));

      if (diffMins < 60) {
        return `${diffMins}m ago`;
      } else if (diffHours < 24) {
        return `${diffHours}h ago`;
      } else {
        const days = Math.floor(diffHours / 24);
        return `${days}d ago`;
      }
    } catch {
      return '';
    }
  };

  const renderArticle = ({ item }: { item: NewsArticle }) => (
    <TouchableOpacity
      style={styles.articleCard}
      onPress={() => openUrl(item.url)}
      activeOpacity={0.7}
    >
      <View style={styles.articleHeader}>
        <Text style={styles.articleSource}>{item.source}</Text>
        <Text style={styles.articleTime}>{formatTime(item.time)}</Text>
      </View>
      <Text style={styles.articleHeadline} numberOfLines={3}>
        {item.headline}
      </Text>
      {item.summary ? (
        <Text style={styles.articleSummary} numberOfLines={2}>
          {item.summary}
        </Text>
      ) : null}
    </TouchableOpacity>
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
            <View style={styles.headerTitle}>
              <Text style={styles.symbol}>{symbol}</Text>
              {companyName && (
                <Text style={styles.companyName} numberOfLines={1}>
                  {companyName}
                </Text>
              )}
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Text style={styles.closeText}>X</Text>
            </TouchableOpacity>
          </View>

          {/* Source info */}
          {sourceCount > 0 && (
            <View style={styles.sourceBar}>
              <Text style={styles.sourceText}>
                {articles.length} articles from {sourceCount} sources
              </Text>
            </View>
          )}

          {/* Content */}
          {loading ? (
            <View style={styles.centerContent}>
              <ActivityIndicator size="large" color="#4ade80" />
              <Text style={styles.loadingText}>Fetching news...</Text>
            </View>
          ) : error ? (
            <View style={styles.centerContent}>
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity onPress={fetchNews} style={styles.retryButton}>
                <Text style={styles.retryText}>Retry</Text>
              </TouchableOpacity>
            </View>
          ) : articles.length === 0 ? (
            <View style={styles.centerContent}>
              <Text style={styles.emptyText}>No recent news found for {symbol}</Text>
            </View>
          ) : (
            <FlatList
              data={articles}
              renderItem={renderArticle}
              keyExtractor={(item, index) => `${item.url}-${index}`}
              contentContainerStyle={styles.articleList}
              showsVerticalScrollIndicator={true}
            />
          )}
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
    maxHeight: height * 0.75,
    backgroundColor: '#1a1a2e',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#2a2a4a',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a4a',
    backgroundColor: '#0f0f1a',
  },
  headerTitle: {
    flex: 1,
  },
  symbol: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#fff',
  },
  companyName: {
    fontSize: 12,
    color: '#888',
    marginTop: 2,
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
  sourceBar: {
    padding: 8,
    backgroundColor: '#0f0f1a',
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a4a',
  },
  sourceText: {
    fontSize: 11,
    color: '#4ade80',
    textAlign: 'center',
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
  emptyText: {
    color: '#888',
    textAlign: 'center',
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
  articleList: {
    padding: 12,
  },
  articleCard: {
    backgroundColor: '#0f0f1a',
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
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
});
