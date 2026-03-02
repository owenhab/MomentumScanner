import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import { FontAwesome6 } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';

type RiskRewardCalculatorProps = {
  currentPrice: number;
};

export default function RiskRewardCalculator({ currentPrice }: RiskRewardCalculatorProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const [entryPrice, setEntryPrice] = useState<string>('');
  const [shares, setShares] = useState<string>('100');
  const [stopLoss, setStopLoss] = useState<string>('');
  const [takeProfit, setTakeProfit] = useState<string>('');
  const [ratio, setRatio] = useState<number>(2.0);
  const [userEditedSL, setUserEditedSL] = useState(false);
  const [userEditedTP, setUserEditedTP] = useState(false);
  const hasInitialized = useRef(false);
  const isSlidingRef = useRef(false);

  useEffect(() => {
    if (!hasInitialized.current && currentPrice > 0) {
      const entry = currentPrice;
      const sl = entry - entry * 0.05;
      const tp = entry + entry * 0.10;
      const risk = entry - sl;
      const reward = tp - entry;
      const newRatio = risk > 0 ? reward / risk : 2.0;

      setEntryPrice(entry.toFixed(2));
      setStopLoss(sl.toFixed(2));
      setTakeProfit(tp.toFixed(2));
      setRatio(Math.max(1.0, Math.min(5.0, newRatio)));
      hasInitialized.current = true;
    }
  }, [currentPrice]);

  const handleEntryChange = (text: string) => {
    setEntryPrice(text);
    const entry = parseFloat(text);
    if (!isNaN(entry) && entry > 0) {
      if (!userEditedSL) {
        const newSL = entry - entry * 0.05;
        setStopLoss(newSL.toFixed(2));
      }
      if (!userEditedTP) {
        const newTP = entry + entry * 0.10;
        setTakeProfit(newTP.toFixed(2));
      }
      // Recalculate ratio from current SL/TP
      const sl = userEditedSL ? parseFloat(stopLoss) : entry - entry * 0.05;
      const tp = userEditedTP ? parseFloat(takeProfit) : entry + entry * 0.10;
      if (!isNaN(sl) && !isNaN(tp)) {
        const risk = entry - sl;
        if (risk > 0) {
          const newRatio = (tp - entry) / risk;
          setRatio(Math.max(1.0, Math.min(5.0, newRatio)));
        }
      }
    }
  };

  const recalcRatio = (entry: number, sl: number, tp: number) => {
    const risk = entry - sl;
    if (risk > 0) {
      const newRatio = (tp - entry) / risk;
      setRatio(Math.max(1.0, Math.min(5.0, newRatio)));
    }
  };

  const handleStopLossChange = (text: string) => {
    setStopLoss(text);
    setUserEditedSL(true);
    // Recalculate ratio from current TP and new SL
    const entry = parseFloat(entryPrice);
    const sl = parseFloat(text);
    const tp = parseFloat(takeProfit);
    if (!isNaN(entry) && !isNaN(sl) && !isNaN(tp) && entry > 0 && sl > 0) {
      recalcRatio(entry, sl, tp);
    }
  };

  const handleTakeProfitChange = (text: string) => {
    setTakeProfit(text);
    setUserEditedTP(true);
    // Recalculate ratio from new TP and current SL
    const entry = parseFloat(entryPrice);
    const sl = parseFloat(stopLoss);
    const tp = parseFloat(text);
    if (!isNaN(entry) && !isNaN(sl) && !isNaN(tp) && entry > 0 && sl > 0) {
      recalcRatio(entry, sl, tp);
    }
  };

  // Invert slider: left=5:1 (aggressive), right=1:1 (conservative)
  const sliderToRatio = (value: number) => 6 - value;
  const ratioToSlider = (r: number) => 6 - r;

  const handleRatioSlideStart = useCallback(() => {
    isSlidingRef.current = true;
  }, []);

  const handleRatioSlide = useCallback((value: number) => {
    const mapped = sliderToRatio(value);
    setRatio(mapped);

    // Live-update the Take Profit text field during sliding
    const entry = parseFloat(entryPrice);
    const sl = parseFloat(stopLoss);
    if (!isNaN(entry) && !isNaN(sl) && entry > 0 && sl > 0) {
      const risk = entry - sl;
      setTakeProfit((entry + risk * mapped).toFixed(2));
    }
  }, [entryPrice, stopLoss]);

  const handleRatioSlideComplete = useCallback((value: number) => {
    isSlidingRef.current = false;

    const mapped = sliderToRatio(value);
    setRatio(mapped);

    const entry = parseFloat(entryPrice);
    const sl = parseFloat(stopLoss);
    if (!isNaN(entry) && !isNaN(sl) && entry > 0 && sl > 0) {
      const risk = entry - sl;
      setTakeProfit((entry + risk * mapped).toFixed(2));
    }
  }, [entryPrice, stopLoss]);

  const calculations = useMemo(() => {
    const entry = parseFloat(entryPrice);
    const sl = parseFloat(stopLoss);
    const shareCount = parseInt(shares, 10);

    if (isNaN(entry) || isNaN(sl) || isNaN(shareCount) || entry <= 0 || sl <= 0 || shareCount <= 0) {
      return null;
    }

    const risk = entry - sl;
    const reward = risk * ratio;
    const tp = entry + reward;
    const totalProfit = reward * shareCount;
    const totalLoss = risk * shareCount;
    const slAboveEntry = sl > entry;

    return { takeProfit: tp, risk, reward, totalProfit, totalLoss, ratio, slAboveEntry };
  }, [entryPrice, stopLoss, shares, ratio]);

  const formatDollar = (val: number): string => {
    const abs = Math.abs(val);
    if (abs >= 1000) {
      return abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }
    return abs.toFixed(2);
  };

  const formatRatio = (r: number) => r % 1 === 0 ? `${r.toFixed(0)} : 1` : `${r.toFixed(1)} : 1`;
  const ratioLabel = formatRatio(ratio);
  const displayRatio = ratioLabel;

  return (
    <View style={styles.container}>
      <TouchableOpacity
        style={styles.header}
        onPress={() => setIsExpanded(!isExpanded)}
        activeOpacity={0.7}
      >
        <View style={styles.headerLeft}>
          <FontAwesome6 name="calculator" size={13} color="#4ade80" />
          <Text style={styles.headerTitle}>R:R Calculator</Text>
        </View>
        <FontAwesome6
          name={isExpanded ? 'chevron-up' : 'chevron-down'}
          size={12}
          color="#888"
        />
      </TouchableOpacity>

      {isExpanded && (
        <View style={styles.body}>
          {/* Input Row 1: Entry + Shares */}
          <View style={styles.inputRow}>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Entry Price</Text>
              <TextInput
                style={styles.input}
                value={entryPrice}
                onChangeText={handleEntryChange}
                keyboardType="decimal-pad"
                placeholderTextColor="#555"
                placeholder="0.00"
                selectTextOnFocus
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Shares</Text>
              <TextInput
                style={styles.input}
                value={shares}
                onChangeText={setShares}
                keyboardType="number-pad"
                placeholderTextColor="#555"
                placeholder="100"
                selectTextOnFocus
              />
            </View>
          </View>

          {/* Input Row 2: Stop Loss + Take Profit */}
          <View style={[styles.inputRow, { marginTop: 10 }]}>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Stop Loss</Text>
              <TextInput
                style={styles.input}
                value={stopLoss}
                onChangeText={handleStopLossChange}
                keyboardType="decimal-pad"
                placeholderTextColor="#555"
                placeholder="0.00"
                selectTextOnFocus
              />
            </View>
            <View style={styles.inputGroup}>
              <Text style={styles.inputLabel}>Take Profit</Text>
              <TextInput
                style={styles.input}
                value={takeProfit}
                onChangeText={handleTakeProfitChange}
                keyboardType="decimal-pad"
                placeholderTextColor="#555"
                placeholder="0.00"
                selectTextOnFocus
              />
            </View>
          </View>

          {/* R:R Ratio Slider */}
          <View style={styles.ratioSection}>
            <Text style={styles.inputLabel}>R:R Ratio</Text>
            <Text style={styles.ratioValue}>{ratioLabel}</Text>
            <View style={styles.sliderRow}>
              <Text style={styles.sliderBound}>5:1</Text>
              <Slider
                style={styles.slider}
                minimumValue={1}
                maximumValue={5}
                step={0.1}
                value={isSlidingRef.current ? undefined : ratioToSlider(ratio)}
                onSlidingStart={handleRatioSlideStart}
                onValueChange={handleRatioSlide}
                onSlidingComplete={handleRatioSlideComplete}
                minimumTrackTintColor="#4ade80"
                maximumTrackTintColor="#2a2a4a"
                thumbTintColor="#4ade80"
              />
              <Text style={styles.sliderBound}>1:1</Text>
            </View>
          </View>

          {/* Results */}
          {calculations ? (
            <View style={styles.resultsCard}>
              {calculations.slAboveEntry && (
                <View style={styles.warningRow}>
                  <FontAwesome6 name="triangle-exclamation" size={11} color="#f59e0b" />
                  <Text style={styles.warningText}>Stop loss is above entry</Text>
                </View>
              )}
              <View style={styles.resultRow}>
                <Text style={styles.resultLabel}>Take Profit</Text>
                <Text style={[styles.resultValue, styles.profitColor]}>
                  ${formatDollar(calculations.takeProfit)}
                </Text>
              </View>
              <View style={styles.resultRow}>
                <Text style={styles.resultLabel}>Stop Loss</Text>
                <Text style={[styles.resultValue, styles.lossColor]}>
                  ${formatDollar(parseFloat(stopLoss))}
                </Text>
              </View>
              <View style={styles.divider} />
              <View style={styles.resultRow}>
                <Text style={styles.resultLabel}>Est. Profit</Text>
                <Text style={[styles.resultValue, styles.profitColor]}>
                  +${formatDollar(calculations.totalProfit)}
                </Text>
              </View>
              <View style={styles.resultRow}>
                <Text style={styles.resultLabel}>Est. Loss</Text>
                <Text style={[styles.resultValue, styles.lossColor]}>
                  -${formatDollar(calculations.totalLoss)}
                </Text>
              </View>
              <View style={styles.resultRow}>
                <Text style={styles.resultLabel}>R : R</Text>
                <Text style={[styles.resultValue, styles.profitColor]}>{displayRatio}</Text>
              </View>
            </View>
          ) : (
            <Text style={styles.invalidText}>Enter valid prices and shares</Text>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 16,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a4a',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: '#4ade80',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  body: {
    marginTop: 12,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 10,
  },
  inputGroup: {
    flex: 1,
  },
  inputLabel: {
    fontSize: 11,
    color: '#888',
    marginBottom: 4,
  },
  input: {
    backgroundColor: '#0f0f1a',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2a2a4a',
    color: '#fff',
    fontSize: 14,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  ratioSection: {
    alignItems: 'center',
    marginTop: 14,
  },
  ratioValue: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#4ade80',
    marginTop: 4,
  },
  sliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    marginTop: 4,
  },
  slider: {
    flex: 1,
    height: 40,
  },
  sliderBound: {
    fontSize: 11,
    color: '#666',
    fontWeight: '600',
    width: 28,
    textAlign: 'center',
  },
  resultsCard: {
    backgroundColor: '#0f0f1a',
    borderRadius: 10,
    padding: 14,
    borderWidth: 1,
    borderColor: '#2a2a4a',
    marginTop: 14,
  },
  warningRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#2a2a4a',
  },
  warningText: {
    fontSize: 11,
    color: '#f59e0b',
    fontWeight: '600',
  },
  resultRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 5,
  },
  resultLabel: {
    fontSize: 13,
    color: '#888',
  },
  resultValue: {
    fontSize: 13,
    fontWeight: '600',
  },
  profitColor: {
    color: '#4ade80',
  },
  lossColor: {
    color: '#f87171',
  },
  divider: {
    height: 1,
    backgroundColor: '#2a2a4a',
    marginVertical: 6,
  },
  invalidText: {
    fontSize: 12,
    color: '#666',
    fontStyle: 'italic',
    textAlign: 'center',
    marginTop: 14,
  },
});
