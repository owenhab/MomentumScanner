/**
 * ScannerInfoModal Component
 *
 * Displays a user-friendly explanation of how the rapid scanner works.
 * Covers trigger types, re-trigger logic, heat icons, and quality filters.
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

type ScannerInfoModalProps = {
  visible: boolean;
  onClose: () => void;
};

export default function ScannerInfoModal({ visible, onClose }: ScannerInfoModalProps) {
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
            <Text style={styles.headerTitle}>How the Rapid Scanner Works</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <FontAwesome6 name="xmark" size={18} color="#888" />
            </TouchableOpacity>
          </View>

          {/* Content */}
          <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>

            {/* Trigger Types */}
            <Text style={styles.sectionTitle}>Trigger Types</Text>

            <View style={styles.triggerRow}>
              <View style={[styles.triggerIcon, { backgroundColor: '#2a2a1a' }]}>
                <FontAwesome6 name="bolt-lightning" size={12} color="#FBBF24" />
              </View>
              <View style={styles.triggerInfo}>
                <Text style={[styles.triggerLabel, { color: '#FBBF24' }]}>Rapid</Text>
                <Text style={styles.triggerDesc}>Stock moved 7%+ in 2 minutes. The primary detection method.</Text>
              </View>
            </View>

            <View style={styles.triggerRow}>
              <View style={[styles.triggerIcon, { backgroundColor: '#1a2e2a' }]}>
                <FontAwesome6 name="chart-line" size={12} color="#34d399" />
              </View>
              <View style={styles.triggerInfo}>
                <Text style={[styles.triggerLabel, { color: '#34d399' }]}>Stability</Text>
                <Text style={styles.triggerDesc}>Stock moved 5-7% in 2 minutes AND was flat beforehand. Catches breakouts from quiet consolidation.</Text>
              </View>
            </View>

            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Re-Trigger Types</Text>
            <Text style={styles.sectionSubtext}>When a stock that already triggered makes another notable move:</Text>

            <View style={styles.triggerRow}>
              <View style={[styles.triggerIcon, { backgroundColor: '#2a2218' }]}>
                <FontAwesome6 name="arrow-trend-up" size={12} color="#FB923C" />
              </View>
              <View style={styles.triggerInfo}>
                <Text style={[styles.triggerLabel, { color: '#FB923C' }]}>Continuation</Text>
                <Text style={styles.triggerDesc}>Price moved another 7%+ above the last trigger price. The stock is running in a parabolic move.</Text>
              </View>
            </View>

            <View style={styles.triggerRow}>
              <View style={[styles.triggerIcon, { backgroundColor: '#2a1a3a' }]}>
                <FontAwesome6 name="chart-bar" size={12} color="#a78bfa" />
              </View>
              <View style={styles.triggerInfo}>
                <Text style={[styles.triggerLabel, { color: '#a78bfa' }]}>Consolidation</Text>
                <Text style={styles.triggerDesc}>Stock pulled back 3%+ from its peak, then made a new 7%+ move from the low. Catches second legs early.</Text>
              </View>
            </View>

            {/* Heat Icons */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Heat Icons</Text>
            <Text style={styles.sectionSubtext}>Show how recently a stock triggered:</Text>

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

            {/* Quality Filters */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Quality Filters</Text>

            <View style={styles.filterItem}>
              <Text style={styles.filterBullet}>Volume</Text>
              <Text style={styles.filterDesc}>At least 5,000 shares traded during the 2-minute move window.</Text>
            </View>
            <View style={styles.filterItem}>
              <Text style={styles.filterBullet}>Activity</Text>
              <Text style={styles.filterDesc}>Price must show at least 2% range in the last 10 seconds to filter out stale quotes.</Text>
            </View>
            <View style={styles.filterItem}>
              <Text style={styles.filterBullet}>Highlight</Text>
              <Text style={styles.filterDesc}>The "Setups" filter shows only stocks with float under 10M and price $0.50-$20.</Text>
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
  triggerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
    gap: 10,
  },
  triggerIcon: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  triggerInfo: {
    flex: 1,
  },
  triggerLabel: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  triggerDesc: {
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
});
