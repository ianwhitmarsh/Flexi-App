/**
 * Pull-to-refresh, one way, everywhere.
 *
 * Pairs with a loader that only shows its full-screen spinner on the *first*
 * load. Screens used to set `loading` at the start of every load — and loads
 * run on every tab focus — so switching tabs blanked the list and flashed a
 * spinner each time. It also meant a pull-to-refresh would unmount the very
 * list being pulled. Refreshes are now quiet: the list stays, the control spins.
 */

import { useCallback, useState } from 'react';
import { RefreshControl } from 'react-native';

import { palette } from '@/constants/theme';

export function useRefresh(reload: () => Promise<unknown>) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await reload();
    } finally {
      setRefreshing(false);
    }
  }, [reload]);
  return { refreshing, onRefresh };
}

/** The control itself, in brand colours on both platforms. */
export function refreshControl({
  refreshing,
  onRefresh,
}: {
  refreshing: boolean;
  onRefresh: () => void;
}) {
  return (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      tintColor={palette.primary}
      colors={[palette.primary]}
      progressBackgroundColor={palette.card}
    />
  );
}
