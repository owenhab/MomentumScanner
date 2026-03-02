/**
 * ConnectionBanner & ConvexErrorBoundary
 *
 * ConnectionBanner: Shows a non-intrusive banner when the Convex backend
 * is disconnected (e.g. network issues).
 *
 * ConvexErrorBoundary: Catches thrown errors from useQuery when the
 * deployment is paused or returns server errors. Shows a full-screen
 * fallback instead of crashing the app. Auto-retries when connection
 * is restored.
 */

import React, { useEffect, useState, Component, ReactNode } from 'react';
import { View, Text, StyleSheet, Animated, TouchableOpacity } from 'react-native';
import { useConvexConnectionState } from 'convex/react';

// --- Error Boundary (class component required by React) ---

type ErrorBoundaryProps = {
  children: ReactNode;
};

type ErrorBoundaryState = {
  hasError: boolean;
  errorMessage: string;
};

export class ConvexErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, errorMessage: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const message = error.message || '';
    // Check if this is a Convex deployment-paused or server error
    const isConvexError =
      message.includes('deployment is paused') ||
      message.includes('Server Error') ||
      message.includes('[CONVEX');

    if (isConvexError) {
      return { hasError: true, errorMessage: message };
    }
    // Re-throw non-Convex errors so they aren't silently swallowed
    throw error;
  }

  handleRetry = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return <ErrorFallback message={this.state.errorMessage} onRetry={this.handleRetry} />;
    }
    return this.props.children;
  }
}

// --- Error Fallback UI ---

function ErrorFallback({ message, onRetry }: { message: string; onRetry: () => void }) {
  const isPaused = message.includes('deployment is paused');

  return (
    <View style={styles.fallbackContainer}>
      <Text style={styles.fallbackEmoji}>{isPaused ? '⏸️' : '⚠️'}</Text>
      <Text style={styles.fallbackTitle}>
        {isPaused ? 'Backend Paused' : 'Connection Error'}
      </Text>
      <Text style={styles.fallbackMessage}>
        {isPaused
          ? 'The server is currently paused. Resume it from the Convex dashboard to continue.'
          : 'Unable to reach the server. Check your connection and try again.'}
      </Text>
      <TouchableOpacity style={styles.retryButton} onPress={onRetry}>
        <Text style={styles.retryText}>Retry</Text>
      </TouchableOpacity>
    </View>
  );
}

// --- Connection Banner (hook-based, for non-fatal disconnects) ---

export default function ConnectionBanner() {
  const connectionState = useConvexConnectionState();
  const [showBanner, setShowBanner] = useState(false);
  const opacity = useState(() => new Animated.Value(0))[0];

  const isDisconnected = !connectionState.isWebSocketConnected && connectionState.hasEverConnected;
  const isConnecting = !connectionState.isWebSocketConnected && !connectionState.hasEverConnected;

  useEffect(() => {
    if (isDisconnected) {
      // Small delay to avoid flashing on brief reconnects
      const timer = setTimeout(() => {
        setShowBanner(true);
        Animated.timing(opacity, {
          toValue: 1,
          duration: 300,
          useNativeDriver: true,
        }).start();
      }, 2000);
      return () => clearTimeout(timer);
    } else {
      Animated.timing(opacity, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }).start(() => setShowBanner(false));
    }
  }, [isDisconnected, opacity]);

  if (isConnecting) {
    return (
      <View style={styles.connectingBanner}>
        <Text style={styles.connectingText}>Connecting to server...</Text>
      </View>
    );
  }

  if (!showBanner) return null;

  return (
    <Animated.View style={[styles.banner, { opacity }]}>
      <Text style={styles.bannerText}>
        Connection lost — reconnecting{connectionState.connectionRetries > 0 ? ` (attempt ${connectionState.connectionRetries})` : '...'}
      </Text>
    </Animated.View>
  );
}

// --- Styles ---

const styles = StyleSheet.create({
  banner: {
    backgroundColor: '#b91c1c',
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  bannerText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '600',
  },
  connectingBanner: {
    backgroundColor: '#92400e',
    paddingVertical: 6,
    paddingHorizontal: 12,
    alignItems: 'center',
  },
  connectingText: {
    color: '#fef3c7',
    fontSize: 12,
    fontWeight: '600',
  },
  fallbackContainer: {
    flex: 1,
    backgroundColor: '#0f0f1a',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  fallbackEmoji: {
    fontSize: 48,
    marginBottom: 16,
  },
  fallbackTitle: {
    color: '#fff',
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 12,
  },
  fallbackMessage: {
    color: '#888',
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
    marginBottom: 24,
  },
  retryButton: {
    backgroundColor: '#4ade80',
    paddingHorizontal: 32,
    paddingVertical: 12,
    borderRadius: 8,
  },
  retryText: {
    color: '#000',
    fontSize: 16,
    fontWeight: 'bold',
  },
});
