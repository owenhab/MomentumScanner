/**
 * DashboardInfoModal Component
 *
 * Displays a user-friendly explanation of how the dashboard works.
 * Covers both panels, heat icons, badges, and the setups filter.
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

type DashboardInfoModalProps = {
  visible: boolean;
  onClose: () => void;
};

export default function DashboardInfoModal({ visible, onClose }: DashboardInfoModalProps) {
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
            <Text style={styles.headerTitle}>How the Dashboard Works</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <FontAwesome6 name="xmark" size={18} color="#888" />
            </TouchableOpacity>
          </View>

          {/* Content */}
          <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>

            {/* Overview */}
            <Text style={styles.sectionTitle}>Overview</Text>
            <Text style={styles.sectionDesc}>
              A real-time split-screen showing two scanners side by side. Toggle each panel on or off with the buttons at the top.
            </Text>

            {/* Momentum Panel */}
            <View style={styles.divider} />
            <View style={styles.panelRow}>
              <View style={[styles.panelIcon, { backgroundColor: '#1a1a3a' }]}>
                <FontAwesome6 name="arrow-trend-up" size={12} color="#818CF8" />
              </View>
              <View style={styles.panelInfo}>
                <Text style={[styles.panelLabel, { color: '#818CF8' }]}>Momentum Panel</Text>
                <Text style={styles.panelDesc}>
                  Stocks gapping 20%+ from previous close. Shows gap % and relative volume. Refreshes every 15 seconds.
                </Text>
              </View>
            </View>

            {/* Rapid Panel */}
            <View style={styles.panelRow}>
              <View style={[styles.panelIcon, { backgroundColor: '#2a2a1a' }]}>
                <FontAwesome6 name="bolt-lightning" size={12} color="#FBBF24" />
              </View>
              <View style={styles.panelInfo}>
                <Text style={[styles.panelLabel, { color: '#FBBF24' }]}>Rapid Panel</Text>
                <Text style={styles.panelDesc}>
                  Stocks moving 7%+ in 2 minutes. Shows 2-minute change % and float size. Refreshes every 5 seconds.
                </Text>
              </View>
            </View>

            {/* Setups Filter */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>"Setups" Filter</Text>
            <Text style={styles.sectionDesc}>
              The All/Setups toggle filters both panels to only show high-quality setups:
            </Text>
            <View style={styles.filterItem}>
              <Text style={styles.filterBullet}>Momentum Setups</Text>
              <Text style={styles.filterDesc}>Gap 20%+, RVol 5x+, Float &lt;10M, Price $0.50-$20</Text>
            </View>
            <View style={styles.filterItem}>
              <Text style={styles.filterBullet}>Rapid Setups</Text>
              <Text style={styles.filterDesc}>7%+ in 2 min, Float &lt;10M, Price $0.50-$20</Text>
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
              <Text style={styles.badgeDesc}>Meets all highlight criteria (float, volume, price)</Text>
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
  panelRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
    gap: 10,
  },
  panelIcon: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  panelInfo: {
    flex: 1,
  },
  panelLabel: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 2,
  },
  panelDesc: {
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
