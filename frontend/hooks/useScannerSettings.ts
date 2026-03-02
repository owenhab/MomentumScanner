/**
 * useScannerSettings Hook
 *
 * Manages scanner price universe settings (penny stocks / large stocks toggles).
 * Settings are persisted in Convex and apply to the scanning backend.
 */

import { useCallback } from 'react';
import { useQuery, useMutation } from 'convex/react';
import { api } from '../../convex/_generated/api';

export type ScannerSettings = {
  includePennyStocks: boolean;
  includeLargeStocks: boolean;
};

export function useScannerSettings() {
  const settings = useQuery(api.scannerSettings.get);
  const updateMutation = useMutation(api.scannerSettings.update);

  const updateSettings = useCallback(async (newSettings: ScannerSettings) => {
    await updateMutation({
      includePennyStocks: newSettings.includePennyStocks,
      includeLargeStocks: newSettings.includeLargeStocks,
    });
  }, [updateMutation]);

  const togglePennyStocks = useCallback(async (value: boolean) => {
    await updateMutation({
      includePennyStocks: value,
      includeLargeStocks: settings?.includeLargeStocks ?? false,
    });
  }, [updateMutation, settings]);

  const toggleLargeStocks = useCallback(async (value: boolean) => {
    await updateMutation({
      includePennyStocks: settings?.includePennyStocks ?? false,
      includeLargeStocks: value,
    });
  }, [updateMutation, settings]);

  return {
    settings: settings ?? { includePennyStocks: false, includeLargeStocks: false },
    isLoaded: settings !== undefined,
    updateSettings,
    togglePennyStocks,
    toggleLargeStocks,
  };
}
