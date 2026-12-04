import PaymentApps, { isPaymentAppsSupported } from '../../modules/payment-apps';
import { addAppHint, setTransactionApp, transactionsMissingApp } from '../db/database';
import { emitDataChanged } from '../store/events';
import { hash } from '../utils/format';
import { getMyVpas } from './ingest';
import { appForPackage, parseMessage, UPI_APPS } from './parser';

export { isPaymentAppsSupported };

export interface InstalledUpiApp {
  packageName: string;
  /** Our usual name for a known app ("Google Pay"), else the label Android shows. */
  name: string;
}

let installed: Promise<InstalledUpiApp[]> | null = null;

/** UPI apps installed on this phone. Cached for the session; pass refresh to scan again. */
export function getInstalledUpiApps(refresh = false): Promise<InstalledUpiApp[]> {
  if (!PaymentApps) return Promise.resolve([]);
  if (!installed || refresh) {
    installed = PaymentApps.getUpiApps()
      .then((apps) => apps.map((a) => ({ packageName: a.packageName, name: appForPackage(a.packageName) ?? a.label })))
      .catch(() => {
        installed = null;
        return [];
      });
  }
  return installed;
}

/** Choices for "Paid using": apps found on the phone first, else the common ones. */
export async function appChoices(): Promise<string[]> {
  const found = (await getInstalledUpiApps()).map((a) => a.name);
  const names = found.length ? found : UPI_APPS.slice(0, 6).map((a) => a.name);
  return [...new Set(names)];
}

export function hasNotificationAccess(): boolean {
  try {
    return PaymentApps?.hasNotificationAccess() ?? false;
  } catch {
    return false;
  }
}

export function openNotificationAccess() {
  PaymentApps?.openNotificationAccessSettings();
}

/**
 * Turn queued payment-app notifications ("₹250 paid to Swiggy") into app hints, which tag the
 * bank transaction for the same payment. Returns how many transactions were tagged.
 */
export async function processAppNotifications(): Promise<number> {
  if (!PaymentApps) return 0;
  let items;
  try {
    items = PaymentApps.drainNotifications();
  } catch {
    return 0;
  }
  let tagged = 0;
  for (const n of items) {
    const p = parseMessage(`${n.title}. ${n.text}`);
    if (!p) continue;
    try {
      const matched = await addAppHint({
        ref: `notif:${n.packageName}:${n.date}:${hash(n.title + n.text)}`,
        app: appForPackage(n.packageName) ?? n.label,
        amount: p.amount,
        direction: p.direction,
        merchant: p.merchant,
        date: n.date,
        channel: 'notification',
        raw: [n.title, n.text].filter(Boolean).join('\n'),
      });
      if (matched) tagged++;
    } catch (e) {
      console.warn('app notification failed', e);
    }
  }
  if (tagged) emitDataChanged();
  return tagged;
}

/** While the app is open, handle payment notifications as they arrive. Returns an unsubscribe. */
export function listenForAppNotifications(): () => void {
  if (!PaymentApps) return () => {};
  const sub = PaymentApps.addListener('onPaymentNotification', () => {
    processAppNotifications().catch((e) => console.warn('app notifications failed', e));
  });
  return () => sub.remove();
}

/** Re-read past imported alerts for the user's own UPI ID. Returns how many were tagged. */
export async function detectAppsInPastTransactions(): Promise<number> {
  const myVpas = await getMyVpas();
  let tagged = 0;
  for (const t of await transactionsMissingApp()) {
    const app = parseMessage(t.raw, '', { myVpas })?.app;
    if (!app) continue;
    await setTransactionApp(t.id, app);
    tagged++;
  }
  if (tagged) emitDataChanged();
  return tagged;
}
