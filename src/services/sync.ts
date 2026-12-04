import { useCallback, useState } from 'react';
import { getSetting } from '../db/database';
import { syncGmail } from './gmailSync';
import { syncSms } from './smsSync';

let running: Promise<number> | null = null;

/** SMS + Gmail incremental sync. Concurrent callers share one run. Returns new transaction count. */
export function syncAll(): Promise<number> {
  if (!running) {
    running = (async () => {
      let added = 0;
      try {
        added += await syncSms();
      } catch (e) {
        console.warn('sms sync failed', e);
      }
      try {
        if (await getSetting('gmailEmail')) added += await syncGmail();
      } catch (e) {
        console.warn('gmail sync failed', e);
      }
      return added;
    })().finally(() => {
      running = null;
    });
  }
  return running;
}

/** Pull-to-refresh wiring: re-reads SMS / Gmail, then reports what arrived. */
export function usePullToSync(onDone?: (added: number) => void) {
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const added = await syncAll();
      onDone?.(added);
    } finally {
      setRefreshing(false);
    }
  }, [onDone]);
  return { refreshing, onRefresh };
}
