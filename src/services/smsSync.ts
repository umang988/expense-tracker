import { PermissionsAndroid, Platform } from 'react-native';
import SmsReader, { isSmsSupported } from '../../modules/sms-reader';
import { getImportFloor, getSetting, setSetting } from '../db/database';
import { emitDataChanged } from '../store/events';
import { ingestMany, ingestMessage } from './ingest';

const DAY = 24 * 60 * 60 * 1000;

export { isSmsSupported };

export async function hasSmsPermission(): Promise<boolean> {
  if (!SmsReader) return false;
  try {
    return SmsReader.hasPermission();
  } catch {
    return false;
  }
}

export async function requestSmsPermission(): Promise<boolean> {
  if (Platform.OS !== 'android' || !SmsReader) return false;
  const res = await PermissionsAndroid.requestMultiple([
    PermissionsAndroid.PERMISSIONS.READ_SMS,
    PermissionsAndroid.PERMISSIONS.RECEIVE_SMS,
  ]);
  return res[PermissionsAndroid.PERMISSIONS.READ_SMS] === PermissionsAndroid.RESULTS.GRANTED;
}

/**
 * Read inbox SMS newer than the last sync (with a 1-day overlap, de-duplicated by content)
 * or the last `initialDays` days on first run.
 */
export async function syncSms(opts: { initialDays?: number; fullDays?: number } = {}): Promise<number> {
  if (!SmsReader || !(await hasSmsPermission())) return 0;
  const last = Number((await getSetting('lastSmsSync')) ?? 0);
  const now = Date.now();
  let since: number;
  if (opts.fullDays) since = now - opts.fullDays * DAY;
  else if (last) since = last - DAY;
  else since = now - (opts.initialDays ?? 90) * DAY;
  since = Math.max(since, await getImportFloor());

  const msgs = await SmsReader.getMessages(since, 5000);
  const added = await ingestMany(
    msgs.map((m) => ({ sender: m.address, body: m.body, date: m.date, source: 'sms' as const })),
  );
  await setSetting('lastSmsSync', String(now));
  if (added) emitDataChanged();
  return added;
}

/** Live listener while the app is running. Returns an unsubscribe function. */
export function listenForSms(onAdded?: () => void): () => void {
  if (!SmsReader) return () => {};
  const sub = SmsReader.addListener('onSmsReceived', async (sms) => {
    try {
      const added = await ingestMessage({ sender: sms.address, body: sms.body, date: sms.date, source: 'sms' });
      if (added) {
        emitDataChanged();
        onAdded?.();
      }
    } catch (e) {
      console.warn('live sms ingest failed', e);
    }
  });
  return () => sub.remove();
}
