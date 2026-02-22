/**
 * HaltInfoModal Component
 *
 * Displays a user-friendly explanation of the halt screen,
 * common halt reason codes, and what active vs resumed means.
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

type HaltInfoModalProps = {
  visible: boolean;
  onClose: () => void;
};

export default function HaltInfoModal({ visible, onClose }: HaltInfoModalProps) {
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
            <Text style={styles.headerTitle}>About Trading Halts</Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <FontAwesome6 name="xmark" size={18} color="#888" />
            </TouchableOpacity>
          </View>

          {/* Content */}
          <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>

            {/* Overview */}
            <Text style={styles.sectionTitle}>Overview</Text>
            <Text style={styles.sectionSubtext}>
              This screen shows all NYSE and NASDAQ trading halts detected in the last cycle. Data refreshes every 60 seconds during market hours (7 AM - 5 PM ET).
            </Text>

            {/* Active vs Resumed */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Active Halts</Text>
            <View style={styles.infoRow}>
              <View style={[styles.infoIcon, { backgroundColor: '#2a1010' }]}>
                <FontAwesome6 name="circle-pause" size={12} color="#ef4444" />
              </View>
              <Text style={styles.infoDesc}>
                Stocks currently halted. No trading can occur until the halt is lifted by the exchange.
              </Text>
            </View>

            <View style={styles.divider} />
            <Text style={[styles.sectionTitle, { color: '#f59e0b' }]}>Stale Halts</Text>
            <View style={styles.infoRow}>
              <View style={[styles.infoIcon, { backgroundColor: '#2a1f10' }]}>
                <FontAwesome6 name="clock" size={12} color="#f59e0b" />
              </View>
              <Text style={styles.infoDesc}>
                Halts from a previous trading day that are still active. These are typically regulatory suspensions (H10, H9) or news-pending halts that carried over overnight.
              </Text>
            </View>

            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Resumed</Text>
            <View style={styles.infoRow}>
              <View style={[styles.infoIcon, { backgroundColor: '#102a18' }]}>
                <FontAwesome6 name="circle-play" size={12} color="#4ade80" />
              </View>
              <Text style={styles.infoDesc}>
                Stocks that were halted earlier today but have since resumed trading. Shows the actual resumption time.
              </Text>
            </View>

            {/* Common Reason Codes */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Common Halt Codes</Text>

            <View style={styles.codeRow}>
              <View style={styles.codeBadge}><Text style={styles.codeBadgeText}>LUDP</Text></View>
              <View style={styles.codeInfo}>
                <Text style={styles.codeLabel}>Volatility Pause (LULD)</Text>
                <Text style={styles.codeDesc}>Price hit the Limit Up/Limit Down band. Typically resumes in ~5 minutes.</Text>
              </View>
            </View>

            <View style={styles.codeRow}>
              <View style={styles.codeBadge}><Text style={styles.codeBadgeText}>T1</Text></View>
              <View style={styles.codeInfo}>
                <Text style={styles.codeLabel}>News Pending</Text>
                <Text style={styles.codeDesc}>Halted ahead of a material news release. Duration unknown.</Text>
              </View>
            </View>

            <View style={styles.codeRow}>
              <View style={styles.codeBadge}><Text style={styles.codeBadgeText}>T2</Text></View>
              <View style={styles.codeInfo}>
                <Text style={styles.codeLabel}>News Released</Text>
                <Text style={styles.codeDesc}>News has been disseminated. Typically resumes shortly.</Text>
              </View>
            </View>

            <View style={styles.codeRow}>
              <View style={styles.codeBadge}><Text style={styles.codeBadgeText}>T5</Text></View>
              <View style={styles.codeInfo}>
                <Text style={styles.codeLabel}>Single Stock Pause</Text>
                <Text style={styles.codeDesc}>Stock moved 10%+ in 5 minutes. Exchange-initiated circuit breaker.</Text>
              </View>
            </View>

            <View style={styles.codeRow}>
              <View style={styles.codeBadge}><Text style={styles.codeBadgeText}>H10</Text></View>
              <View style={styles.codeInfo}>
                <Text style={styles.codeLabel}>SEC Suspension</Text>
                <Text style={styles.codeDesc}>SEC-ordered trading suspension. Can last days or weeks.</Text>
              </View>
            </View>

            <View style={styles.codeRow}>
              <View style={styles.codeBadge}><Text style={styles.codeBadgeText}>MWC1</Text></View>
              <View style={styles.codeInfo}>
                <Text style={styles.codeLabel}>Market-Wide Circuit Breaker</Text>
                <Text style={styles.codeDesc}>S&P 500 dropped 7%. All trading halted for 15 minutes.</Text>
              </View>
            </View>

            {/* Tap a card */}
            <View style={styles.divider} />
            <Text style={styles.sectionTitle}>Tap a Card</Text>
            <Text style={styles.sectionSubtext}>
              Tap any halt card to open the full stock detail modal with live quote, news, short interest, and more.
            </Text>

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
    color: '#ef4444',
    marginBottom: 4,
  },
  sectionSubtext: {
    fontSize: 12,
    color: '#999',
    lineHeight: 17,
    marginBottom: 4,
  },
  divider: {
    height: 1,
    backgroundColor: '#2a2a4a',
    marginVertical: 14,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 6,
    gap: 10,
  },
  infoIcon: {
    width: 28,
    height: 28,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  infoDesc: {
    flex: 1,
    fontSize: 12,
    color: '#999',
    lineHeight: 17,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginBottom: 12,
    gap: 10,
  },
  codeBadge: {
    backgroundColor: '#ef4444',
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    minWidth: 42,
    alignItems: 'center',
    marginTop: 2,
  },
  codeBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
    fontFamily: 'monospace',
  },
  codeInfo: {
    flex: 1,
  },
  codeLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#fff',
    marginBottom: 2,
  },
  codeDesc: {
    fontSize: 12,
    color: '#999',
    lineHeight: 17,
  },
});
