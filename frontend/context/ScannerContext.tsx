/**
 * ScannerContext
 *
 * Real-time scanner data via Convex subscriptions.
 * Replaces REST polling with useQuery hooks that auto-update.
 * Tracks which stocks are new vs returning to trigger appropriate notifications.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, useMemo, ReactNode } from 'react';
import { useQuery } from 'convex/react';
import { api } from '../../convex/_generated/api';

type NewsArticle = {
  headline: string;
  source: string;
  time: string;
  url: string;
};

export type MomentumResult = {
  symbol: string;
  name: string;
  price: number;
  change_5min: number;
  gap_percent: number;
  volume: number;
  relative_volume: number;
  float_shares: number | null;
  prev_close: number;
  seconds_on_list: number;
  hot_price: number;
  is_new: boolean;
  is_hot_again: boolean;
  meets_highlight_criteria: boolean;
  has_fresh_news: boolean;
  news: NewsArticle[];
  is_proven_mover?: boolean;
};

export type RapidMoverResult = {
  hit_id: string;
  symbol: string;
  name: string;
  price: number;
  change_2min: number;
  float_shares: number | null;
  first_seen: string;
  seconds_on_list: number;
  hot_price: number;
  volume_delta: number | null;
  is_hot: boolean;
  meets_highlight_criteria: boolean;
  has_fresh_news: boolean;
  trigger_type: "rapid" | "stability" | "continuation" | "consolidation";
  consolidation_low: number | null;
  is_new?: boolean;
  is_hot_again?: boolean;
};

export type ActiveHalt = {
  symbol: string;
  name: string;
  exchange?: string;
  haltTime: string;
  reasonCode?: string;
  reasonText: string;
  resumptionTime?: string;
  estimatedResumption: string;
};

export type HaltScreenItem = {
  symbol: string;
  name: string;
  exchange?: string;
  haltDate: string;
  haltTime: string;
  reasonCode?: string;
  reasonText: string;
  resumptionTime?: string;
  estimatedResumption: string;
  resumedAt?: number;
  haltStartEpoch?: number;  // UTC epoch ms, used for LULD countdown
};

export type HaltScreenData = {
  active: HaltScreenItem[];
  stale: HaltScreenItem[];
  resumed: HaltScreenItem[];
};

// Notification callback type
type NotificationCallback = {
  onNewStock: (scanner: 'momentum' | 'rapid', symbol: string, price: number, changePercent: number) => void;
  onHotAgain: (scanner: 'momentum' | 'rapid', symbol: string, price: number, previousHotPrice: number) => void;
};

type ScannerContextType = {
  // Momentum data
  momentumResults: MomentumResult[];
  momentumLoading: boolean;
  momentumLastUpdate: Date | null;
  momentumError: string | null;

  // Rapid mover data
  rapidResults: RapidMoverResult[];
  rapidLoading: boolean;
  rapidLastUpdate: Date | null;
  rapidError: string | null;

  // Halt data
  activeHalts: Map<string, ActiveHalt>;
  haltsLoading: boolean;

  // Halt screen data (active + resumed)
  haltScreenData: HaltScreenData | null;
  haltScreenLoading: boolean;

  // Streaming status
  streamedSymbols: Set<string>;

  // Shared
  marketMode: string;
  hasApiKey: boolean;

  // Actions
  refreshMomentum: () => Promise<void>;
  refreshRapid: () => Promise<void>;
  refreshAll: () => Promise<void>;
  clearApiKey: () => Promise<void>;

  // Notification registration
  setNotificationCallbacks: (callbacks: NotificationCallback) => void;
};

const ScannerContext = createContext<ScannerContextType | undefined>(undefined);

export function ScannerProvider({ children }: { children: ReactNode }) {
  // Convex real-time queries - these auto-update when data changes!
  const rawMomentumResults = useQuery(api.momentum.getResults);
  const rawRapidResults = useQuery(api.rapid.getResults);
  const rawHaltData = useQuery(api.haltQueries.getActiveHalts);
  const rawHaltScreenData = useQuery(api.haltQueries.getHaltScreenData);
  const rawStreamedSymbols = useQuery(api.streaming.getStreamedSymbols);

  // Local state for processed results (with is_new / is_hot_again tracking)
  const [momentumResults, setMomentumResults] = useState<MomentumResult[]>([]);
  const [momentumLastUpdate, setMomentumLastUpdate] = useState<Date | null>(null);
  const [momentumError] = useState<string | null>(null);

  const [rapidResults, setRapidResults] = useState<RapidMoverResult[]>([]);
  const [rapidLastUpdate, setRapidLastUpdate] = useState<Date | null>(null);
  const [rapidError] = useState<string | null>(null);

  const [marketMode, setMarketMode] = useState<string>('');

  // Track seen stocks for notification purposes
  const seenMomentumStocks = useRef<Set<string>>(new Set());
  const seenRapidStocks = useRef<Set<string>>(new Set());

  // Track hot prices to detect "hot again" events
  const lastMomentumHotPrices = useRef<Map<string, number>>(new Map());
  const lastRapidHotPrices = useRef<Map<string, number>>(new Map());

  // Rapid notification gate: 2+ hits in 5 min, 3 min cooldown between notifications
  const rapidFirstSeenTime = useRef<Map<string, number>>(new Map());
  const rapidLastNotifiedAt = useRef<Map<string, number>>(new Map());
  const RAPID_NOTIFY_WINDOW = 5 * 60 * 1000;   // 5 minutes
  const RAPID_NOTIFY_COOLDOWN = 3 * 60 * 1000;  // 3 minutes

  // Notification callbacks (set by the component using notifications hook)
  const notificationCallbacks = useRef<NotificationCallback | null>(null);

  const setNotificationCallbacks = useCallback((callbacks: NotificationCallback) => {
    notificationCallbacks.current = callbacks;
  }, []);

  // Process momentum results when Convex data updates
  useEffect(() => {
    if (!rawMomentumResults) return;

    const resultsList = rawMomentumResults.results ?? [];
    const processedResults: MomentumResult[] = resultsList.map((result: any) => {
      const isNew = !seenMomentumStocks.current.has(result.symbol);
      const previousHotPrice = lastMomentumHotPrices.current.get(result.symbol);
      const isHotAgain = !isNew &&
        previousHotPrice !== undefined &&
        result.hot_price !== previousHotPrice &&
        result.seconds_on_list < 5;

      // Send notifications
      if (notificationCallbacks.current) {
        if (isNew) {
          notificationCallbacks.current.onNewStock(
            'momentum',
            result.symbol,
            result.price,
            result.gap_percent
          );
        } else if (isHotAgain && previousHotPrice) {
          notificationCallbacks.current.onHotAgain(
            'momentum',
            result.symbol,
            result.price,
            previousHotPrice
          );
        }
      }

      // Update tracking
      seenMomentumStocks.current.add(result.symbol);
      lastMomentumHotPrices.current.set(result.symbol, result.hot_price);

      return {
        ...result,
        is_new: isNew,
        is_hot_again: isHotAgain,
        news: [], // News fetched separately via NewsModal
      };
    });

    setMomentumResults(processedResults);
    setMomentumLastUpdate(
      rawMomentumResults.timestamp
        ? new Date(rawMomentumResults.timestamp)
        : new Date()
    );
  }, [rawMomentumResults]);

  // Process rapid results when Convex data updates
  useEffect(() => {
    if (!rawRapidResults) return;

    const resultsList = rawRapidResults.results ?? [];
    const processedResults: RapidMoverResult[] = resultsList.map((result: any) => {
      const isNew = !seenRapidStocks.current.has(result.symbol);
      const previousHotPrice = lastRapidHotPrices.current.get(result.symbol);
      const isHotAgain = !isNew &&
        previousHotPrice !== undefined &&
        result.hot_price !== previousHotPrice &&
        result.seconds_on_list < 5;

      // Send notifications — gated: 2+ hits in 5 min, 3 min cooldown
      const now = Date.now();
      if (notificationCallbacks.current) {
        if (isNew) {
          // First hit — record time but don't notify
          rapidFirstSeenTime.current.set(result.symbol, now);
        } else if (isHotAgain && previousHotPrice) {
          const firstSeen = rapidFirstSeenTime.current.get(result.symbol);
          const lastNotified = rapidLastNotifiedAt.current.get(result.symbol);
          const withinWindow = firstSeen && (now - firstSeen) <= RAPID_NOTIFY_WINDOW;
          const offCooldown = !lastNotified || (now - lastNotified) >= RAPID_NOTIFY_COOLDOWN;

          if (withinWindow && offCooldown) {
            notificationCallbacks.current.onHotAgain(
              'rapid',
              result.symbol,
              result.price,
              previousHotPrice
            );
            rapidLastNotifiedAt.current.set(result.symbol, now);
          }
          // Reset window anchor to latest trigger for rolling behavior
          rapidFirstSeenTime.current.set(result.symbol, now);
        }
      }

      // Update tracking
      seenRapidStocks.current.add(result.symbol);
      lastRapidHotPrices.current.set(result.symbol, result.hot_price);

      return {
        ...result,
        is_new: isNew,
        is_hot_again: isHotAgain,
      };
    });

    setRapidResults(processedResults);
    setRapidLastUpdate(
      rawRapidResults.timestamp
        ? new Date(rawRapidResults.timestamp)
        : new Date()
    );
  }, [rawRapidResults]);

  // Fetch market mode from Convex
  const rawMarketStatus = useQuery(api.market.getStatus);
  useEffect(() => {
    if (rawMarketStatus) {
      setMarketMode(rawMarketStatus.market_mode || '');
    }
  }, [rawMarketStatus]);

  // These are no-ops now since Convex subscriptions auto-refresh
  const refreshMomentum = useCallback(async () => {}, []);
  const refreshRapid = useCallback(async () => {}, []);
  const refreshAll = useCallback(async () => {}, []);

  const clearApiKey = useCallback(async () => {
    seenMomentumStocks.current.clear();
    seenRapidStocks.current.clear();
    lastMomentumHotPrices.current.clear();
    lastRapidHotPrices.current.clear();
    setMomentumResults([]);
    setRapidResults([]);
  }, []);

  // Build halt Map for O(1) lookups in card renders
  const activeHalts = useMemo(() => {
    const map = new Map<string, ActiveHalt>();
    if (rawHaltData) {
      for (const halt of rawHaltData) {
        map.set(halt.symbol, halt as ActiveHalt);
      }
    }
    return map;
  }, [rawHaltData]);

  // Build halt screen data
  const haltScreenData = useMemo<HaltScreenData | null>(() => {
    if (!rawHaltScreenData) return null;
    return rawHaltScreenData as HaltScreenData;
  }, [rawHaltScreenData]);

  // Build streamed symbols Set for O(1) lookups
  const streamedSymbols = useMemo(() => {
    return new Set<string>(rawStreamedSymbols ?? []);
  }, [rawStreamedSymbols]);

  const momentumLoading = rawMomentumResults === undefined;
  const rapidLoading = rawRapidResults === undefined;
  const haltsLoading = rawHaltData === undefined;
  const haltScreenLoading = rawHaltScreenData === undefined;

  return (
    <ScannerContext.Provider
      value={{
        momentumResults,
        momentumLoading,
        momentumLastUpdate,
        momentumError,
        rapidResults,
        rapidLoading,
        rapidLastUpdate,
        rapidError,
        activeHalts,
        haltsLoading,
        haltScreenData,
        haltScreenLoading,
        streamedSymbols,
        marketMode,
        hasApiKey: true, // Always true with Convex (key is server-side env var)
        refreshMomentum,
        refreshRapid,
        refreshAll,
        clearApiKey,
        setNotificationCallbacks,
      }}
    >
      {children}
    </ScannerContext.Provider>
  );
}

export function useScanner() {
  const context = useContext(ScannerContext);
  if (context === undefined) {
    throw new Error('useScanner must be used within a ScannerProvider');
  }
  return context;
}
