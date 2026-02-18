/**
 * MomentumInfoModal Component
 *
 * Displays a user-friendly explanation of how the momentum scanner works.
 * Covers gap detection, card details, hot price, setups filter, heat icons, and badges.
 */

import React from 'react';
import {
  View,
  Text,
  Modal,
  StyleSheet,
  TouchableOpacity,
  Pressable,
  ScrollView,
  useWindowDimensions,
} from 'react-native';
import { FontAwesome6 } from '@expo/vector-icons';

type MomentumInfoModalProps = {
  visible: boolean;
  onClose: () => void;
};

export default function MomentumInfoModal({ visible, onClose }: MomentumInfoModalProps) {
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();

  const modalWidth = Math.min(windowWidth * 0.9, 600);
  const modalHeight = windowHeight * 0.85;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={[styles.modalContainer, { width: modalWidth, maxHeight: modalHeight }]}>

          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle}>How the Momentum Scanner Works</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <FontAwesome6 name="xmark" size={18} color="#888" />
            </TouchableOpacity>
          </View>

          {/* Content */}
          <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>

            {/* Overview */}
            <Text style={styles.sectionTitle}>Overview</Text>
            <Text style={styles.sectionDesc}>
              Scans for stocks gapping 20%+ from previous close. The scanner refreshes every 15 seconds during market hours.
            </Text>

            {/* Detection */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Detection</Text>
            <Text style={styles.sectionDesc}>
              Compares the current price to the previous day's closing price to calculate gap %. During after-hours, the gap is measured from today's 4PM close.
            </Text>

            {/* Card Details */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Card Details</Text>

            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>Gap %</Text>
              <Text style={styles.detailDesc}>Percentage change from previous close</Text>
            </View>
            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>RVol</Text>
              <Text style={styles.detailDesc}>Relative volume — current volume compared to the 30-day average</Text>
            </View>
            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>Vol</Text>
              <Text style={styles.detailDesc}>Total shares traded today</Text>
            </View>
            <View style={styles.detailItem}>
              <Text style={styles.detailLabel}>Float</Text>
              <Text style={styles.detailDesc}>Total shares available for public trading</Text>
            </View>

            {/* Hot Price */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Hot Price</Text>
            <Text style={styles.sectionDesc}>
              The price at which the stock first appeared on the scanner. The heat timer resets when the stock moves 10% above the hot price, indicating a significant continuation.
            </Text>

            {/* Setups Filter */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>"Setups" Filter</Text>
            <Text style={styles.sectionDesc}>
              Narrows the list to only high-quality setups matching all criteria:
            </Text>

            <View style={styles.filterItem}>
              <Text style={styles.filterBullet}>Gap</Text>
              <Text style={styles.filterDesc}>20%+ from previous close</Text>
            </View>
            <View style={styles.filterItem}>
              <Text style={styles.filterBullet}>Relative Volume</Text>
              <Text style={styles.filterDesc}>5x or higher vs 30-day average</Text>
            </View>
            <View style={styles.filterItem}>
              <Text style={styles.filterBullet}>Float</Text>
              <Text style={styles.filterDesc}>Under 10 million shares</Text>
            </View>
            <View style={styles.filterItem}>
              <Text style={styles.filterBullet}>Price</Text>
              <Text style={styles.filterDesc}>Between $0.50 and $20</Text>
            </View>

            {/* Heat Icons */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Heat Icons</Text>
            <Text style={styles.sectionSubtext}>Show how recently a stock appeared on the scanner:</Text>

            <View style={styles.heatRow}>
              <FontAwesome6 name="fire" size={14} color="#FF2D00" />
              <Text style={styles.heatText}>Less than 1 minute ago</Text>
            </View>
            <View style={styles.heatRow}>
              <FontAwesome6 name="fire-flame-curved" size={13} color="#FF6B00" />
              <Text style={styles.heatText}>1-5 minutes ago</Text>
            </View>
            <View style={styles.heatRow}>
              <FontAwesome6 name="fire-flame-simple" size={12} color="#FF9500" />
              <Text style={styles.heatText}>5-10 minutes ago</Text>
            </View>
            <View style={styles.heatRow}>
              <FontAwesome6 name="snowflake" size={11} color="#6B7280" />
              <Text style={styles.heatText}>More than 10 minutes ago</Text>
            </View>

            {/* Badges */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Badges</Text>

            <View style={styles.badgeRow}>
              <View style={[styles.badge, { backgroundColor: '#4ade80' }]}>
                <Text style={[styles.badgeText, { color: '#000' }]}>SETUP</Text>
              </View>
              <Text style={styles.badgeDesc}>Meets all highlight criteria</Text>
            </View>
            <View style={styles.badgeRow}>
              <View style={[styles.badge, { backgroundColor: '#ef4444' }]}>
                <Text style={[styles.badgeText, { color: '#fff' }]}>HALT</Text>
              </View>
              <Text style={styles.badgeDesc}>Trading is currently halted</Text>
            </View>
            <View style={styles.badgeRow}>
              <FontAwesome6 name="newspaper" size={12} color="#60a5fa" />
              <Text style={styles.badgeDesc}>Fresh news in the last 24 hours</Text>
            </View>

            <View style={{ height: 24 }} />
          </ScrollView>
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
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a4a',
    backgroundColor: '#0f0f1a',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#fff',
  },
  content: {
    padding: 16,
  },
  sectionTitle: {
    fontSize: 14,
    fontWeight: 'bold',
    color: '#fff',
    marginBottom: 4,
  },
  sectionDesc: {
    fontSize: 12,
    color: '#999',
    lineHeight: 17,
    marginBottom: 4,
  },
  sectionSubtext: {
    fontSize: 12,
    color: '#888',
    marginBottom: 10,
  },
  divider: {
    height: 1,
    backgroundColor: '#2a2a4a',
    marginVertical: 14,
  },
  detailItem: {
    marginBottom: 10,
  },
  detailLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 2,
  },
  detailDesc: {
    fontSize: 12,
    color: '#999',
    lineHeight: 17,
  },
  heatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 8,
    paddingLeft: 4,
  },
  heatText: {
    fontSize: 12,
    color: '#999',
  },
  filterItem: {
    marginBottom: 10,
  },
  filterBullet: {
    fontSize: 12,
    fontWeight: '700',
    color: '#60a5fa',
    marginBottom: 2,
  },
  filterDesc: {
    fontSize: 12,
    color: '#999',
    lineHeight: 17,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
    paddingLeft: 4,
  },
  badge: {
    paddingHorizontal: 5,
    paddingVertical: 2,
    borderRadius: 4,
  },
  badgeText: {
    fontSize: 9,
    fontWeight: 'bold',
  },
  badgeDesc: {
    fontSize: 12,
    color: '#999',
    flex: 1,
  },
});
