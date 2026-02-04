/**
 * ScannerContext
 * 
 * Centralized data fetching for both scanners with notification integration.
 * Tracks which stocks are new vs returning to trigger appropriate notifications.
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef, ReactNode } from 'react';
import * as SecureStore from 'expo-secure-store';

// UPDATE THIS to your deployed API URL
const API_URL = 'http://192.168.1.185:8000';

// Refresh intervals
const MOMENTUM_REFRESH_MS = 15000; // 15 seconds
const RAPID_REFRESH_MS = 5000;     // 5 seconds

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
  float_shares: number | null;  // Now nullable - may be null for some stocks
  prev_close: number;     // Reference price (yesterday's close OR today's 4PM close for after-hours)
  seconds_on_list: number;
  hot_price: number;
  is_new: boolean;        // First time appearing this session
  is_hot_again: boolean;  // Just reset due to +10% move
  meets_highlight_criteria: boolean;  // True if meets full criteria (float/rvol/price)
  news: NewsArticle[];
};

export type RapidMoverResult = {
  hit_id: string;          // NEW: Unique ID for this hit (same symbol can appear multiple times)
  symbol: string;
  name: string;
  price: number;           // Frozen at trigger time
  change_2min: number;     // Frozen at trigger time
  float_shares: number | null;  // Now nullable - may be null for some stocks
  first_seen: string;      // ISO timestamp of when this hit triggered
  seconds_on_list: number;
  hot_price: number;       // Price when this hit triggered (same as price)
  volume_delta: number | null;  // Frozen at trigger time
  is_hot: boolean;              // True for first 10 seconds after trigger
  meets_highlight_criteria: boolean;  // True if meets float/price criteria (setup stock)
  is_new?: boolean;             // Client-side tracking
  is_hot_again?: boolean;       // Client-side tracking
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
  // Momentum state
  const [momentumResults, setMomentumResults] = useState<MomentumResult[]>([]);
  const [momentumLoading, setMomentumLoading] = useState(false);
  const [momentumLastUpdate, setMomentumLastUpdate] = useState<Date | null>(null);
  const [momentumError, setMomentumError] = useState<string | null>(null);
  
  // Rapid mover state
  const [rapidResults, setRapidResults] = useState<RapidMoverResult[]>([]);
  const [rapidLoading, setRapidLoading] = useState(false);
  const [rapidLastUpdate, setRapidLastUpdate] = useState<Date | null>(null);
  const [rapidError, setRapidError] = useState<string | null>(null);
  
  // Shared state
  const [marketMode, setMarketMode] = useState<string>('');
  const [hasApiKey, setHasApiKey] = useState(false);

  // Track seen stocks for notification purposes
  const seenMomentumStocks = useRef<Set<string>>(new Set());
  const seenRapidStocks = useRef<Set<string>>(new Set());
  
  // Track hot prices to detect "hot again" events
  const lastMomentumHotPrices = useRef<Map<string, number>>(new Map());
  const lastRapidHotPrices = useRef<Map<string, number>>(new Map());

  // Notification callbacks (set by the component using notifications hook)
  const notificationCallbacks = useRef<NotificationCallback | null>(null);

  const setNotificationCallbacks = useCallback((callbacks: NotificationCallback) => {
    notificationCallbacks.current = callbacks;
  }, []);

  // Check for API key on mount
  useEffect(() => {
    const checkApiKey = async () => {
      const key = await SecureStore.getItemAsync('tradier_api_key');
      setHasApiKey(!!key);
    };
    checkApiKey();
  }, []);

  // Fetch momentum scan results
  const refreshMomentum = useCallback(async () => {
    const tradierKey = await SecureStore.getItemAsync('tradier_api_key');
    const finnhubKey = await SecureStore.getItemAsync('finnhub_api_key');
    
    if (!tradierKey) {
      setMomentumError('No API key configured');
      return;
    }

    setMomentumLoading(true);
    setMomentumError(null);

    try {
      const headers: Record<string, string> = {
        'X-Tradier-Key': tradierKey,
      };
      if (finnhubKey) {
        headers['X-Finnhub-Key'] = finnhubKey;
      }

      const response = await fetch(`${API_URL}/scan`, { headers });
      const data = await response.json();

      if (data.success) {
        setMarketMode(data.market_mode || '');
        
        // Process results and detect new/hot-again stocks
        const processedResults: MomentumResult[] = data.results.map((result: any) => {
          const isNew = !seenMomentumStocks.current.has(result.symbol);
          const previousHotPrice = lastMomentumHotPrices.current.get(result.symbol);
          const isHotAgain = !isNew && 
            previousHotPrice !== undefined && 
            result.hot_price !== previousHotPrice &&
            result.seconds_on_list < 5; // Just reset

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
          };
        });

        // Sort by gap_percent descending (leading gaper at top)
        processedResults.sort((a, b) => b.gap_percent - a.gap_percent);
        
        setMomentumResults(processedResults);
        setMomentumLastUpdate(new Date());
      } else {
        setMomentumError(data.error || 'Unknown error');
      }
    } catch (err) {
      setMomentumError('Could not connect to server');
      console.error('Momentum fetch error:', err);
    } finally {
      setMomentumLoading(false);
    }
  }, []);

  // Fetch rapid mover scan results
  const refreshRapid = useCallback(async () => {
    const tradierKey = await SecureStore.getItemAsync('tradier_api_key');
    
    if (!tradierKey) {
      setRapidError('No API key configured');
      return;
    }

    setRapidLoading(true);
    setRapidError(null);

    try {
      const response = await fetch(`${API_URL}/rapid`, {
        headers: { 'X-Tradier-Key': tradierKey },
      });
      const data = await response.json();

      if (data.success) {
        // Process results and detect new/hot-again stocks
        const processedResults: RapidMoverResult[] = data.results.map((result: any) => {
          const isNew = !seenRapidStocks.current.has(result.symbol);
          const previousHotPrice = lastRapidHotPrices.current.get(result.symbol);
          const isHotAgain = !isNew && 
            previousHotPrice !== undefined && 
            result.hot_price !== previousHotPrice &&
            result.seconds_on_list < 5; // Just reset

          // Send notifications
          if (notificationCallbacks.current) {
            if (isNew) {
              notificationCallbacks.current.onNewStock(
                'rapid',
                result.symbol,
                result.price,
                result.change_2min
              );
            } else if (isHotAgain && previousHotPrice) {
              notificationCallbacks.current.onHotAgain(
                'rapid',
                result.symbol,
                result.price,
                previousHotPrice
              );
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

        // Backend already sorts by first_seen (newest first) - preserve that order
        setRapidResults(processedResults);
        setRapidLastUpdate(new Date());
      } else {
        setRapidError(data.error || 'Unknown error');
      }
    } catch (err) {
      setRapidError('Could not connect to server');
      console.error('Rapid fetch error:', err);
    } finally {
      setRapidLoading(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([refreshMomentum(), refreshRapid()]);
  }, [refreshMomentum, refreshRapid]);

  const clearApiKey = useCallback(async () => {
    await SecureStore.deleteItemAsync('tradier_api_key');
    await SecureStore.deleteItemAsync('finnhub_api_key');
    setHasApiKey(false);
    setMomentumResults([]);
    setRapidResults([]);
    
    // Clear tracking
    seenMomentumStocks.current.clear();
    seenRapidStocks.current.clear();
    lastMomentumHotPrices.current.clear();
    lastRapidHotPrices.current.clear();
  }, []);

  // Auto-refresh intervals
  useEffect(() => {
    console.log('🔄 Interval useEffect triggered at', new Date().toLocaleTimeString());
    
    if (!hasApiKey) return;

    // Initial fetch
    refreshMomentum();
    refreshRapid();

    // Set up intervals
    const momentumInterval = setInterval(refreshMomentum, MOMENTUM_REFRESH_MS);
    const rapidInterval = setInterval(refreshRapid, RAPID_REFRESH_MS);

    return () => {
      console.log('🛑 Interval cleanup at', new Date().toLocaleTimeString());
      clearInterval(momentumInterval);
      clearInterval(rapidInterval);
    };
  }, [hasApiKey, refreshMomentum, refreshRapid]);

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
        marketMode,
        hasApiKey,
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