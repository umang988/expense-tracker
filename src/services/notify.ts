import * as Notifications from 'expo-notifications';
// Named import: the lint resolver can't see this enum through the namespace's re-exports.
import { AndroidImportance } from 'expo-notifications';
import {
  accountSummaries,
  budgetProgress,
  getSetting,
  listEmis,
  nextDueDate,
  setSetting,
  TOTAL_BUDGET,
} from '../db/database';
import { addMonths, money, monthRange } from '../utils/format';

const isNative = process.env.EXPO_OS !== 'web';
const DAY = 24 * 60 * 60 * 1000;
const REMINDER_PREFIX = 'due:';
const REMINDER_HOUR = 9;

// Show reminders and alerts even while the app is open.
if (isNative) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

let channelsReady: Promise<void> | null = null;

/** Android needs channels before the permission prompt can appear. */
function ensureChannels(): Promise<void> {
  if (!channelsReady) {
    channelsReady = (async () => {
      if (process.env.EXPO_OS !== 'android') return;
      await Notifications.setNotificationChannelAsync('reminders', {
        name: 'Bill and EMI reminders',
        description: 'Before a credit card bill or EMI is due',
        importance: AndroidImportance.HIGH,
      });
      await Notifications.setNotificationChannelAsync('budgets', {
        name: 'Budget alerts',
        description: 'When spending in a category nears or passes its budget',
        importance: AndroidImportance.DEFAULT,
      });
    })().catch((e) => {
      channelsReady = null;
      throw e;
    });
  }
  return channelsReady;
}

export async function hasNotificationPermission(): Promise<boolean> {
  if (!isNative) return false;
  return (await Notifications.getPermissionsAsync()).granted;
}

export async function requestNotificationPermission(): Promise<boolean> {
  if (!isNative) return false;
  await ensureChannels();
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  return (await Notifications.requestPermissionsAsync()).granted;
}

// ---------------------------------------------------------------- settings

/** Both are on by default; they still need notification permission to show anything. */
export async function remindersEnabled() {
  return (await getSetting('reminders')) !== '0';
}
export async function budgetAlertsEnabled() {
  return (await getSetting('budgetAlerts')) !== '0';
}

// ---------------------------------------------------------------- bill / EMI reminders

interface Due {
  key: string;
  title: string;
  body: string;
  at: number;
  url: string;
}

function at9(ms: number): number {
  const d = new Date(ms);
  d.setHours(REMINDER_HOUR, 0, 0, 0);
  return d.getTime();
}

/** The next two due dates for each card and each running EMI, with a heads-up 3 days before. */
async function upcomingDues(now = Date.now()): Promise<Due[]> {
  const out: Due[] = [];
  const add = (key: string, due: number, name: string, what: string, url: string) => {
    const early = at9(due - 3 * DAY);
    const onDay = at9(due);
    if (early > now) out.push({ key: `${key}:${due}:early`, title: `${name} due in 3 days`, body: what, at: early, url });
    if (onDay > now) out.push({ key: `${key}:${due}:day`, title: `${name} due today`, body: what, at: onDay, url });
  };

  for (const s of await accountSummaries()) {
    const a = s.account;
    if (a.type !== 'credit_card' || !a.due_day) continue;
    const first = nextDueDate(a.due_day);
    if (!first) continue;
    const owed = Math.max(0, s.computed);
    const what = owed > 0 ? `${money(owed)} outstanding on ${a.name}.` : `Bill payment for ${a.name}.`;
    for (const due of [first, addMonths(first, 1)]) add(`card:${a.id}`, due, a.name, what, `/account/${a.id}`);
  }

  for (const e of await listEmis()) {
    if (!e.active || e.paid_before + e.paid_count >= e.tenure_months) continue;
    const first = nextDueDate(new Date(e.start_date).getDate());
    if (!first) continue;
    for (const due of [first, addMonths(first, 1)]) {
      // Already paid for this month (an auto-debit that came a little early)?
      if (e.last_paid && e.last_paid > due - 15 * DAY && e.last_paid <= due + DAY) continue;
      add(`emi:${e.id}`, due, e.name, `EMI of ${money(e.emi_amount)}${e.lender ? ` to ${e.lender}` : ''}.`, '/emis');
    }
  }
  return out;
}

let scheduling: Promise<void> | null = null;

/**
 * Replace the scheduled bill / EMI reminders with ones for the current cards and EMIs.
 * Cheap enough to run after every data change; concurrent calls share one run.
 */
export function scheduleReminders(): Promise<void> {
  if (!isNative) return Promise.resolve();
  if (!scheduling) {
    scheduling = (async () => {
      const wanted = (await remindersEnabled()) && (await hasNotificationPermission()) ? await upcomingDues() : [];
      await ensureChannels();
      const scheduled = await Notifications.getAllScheduledNotificationsAsync();
      const have = new Set(scheduled.map((n) => n.identifier).filter((id) => id.startsWith(REMINDER_PREFIX)));
      const want = new Map(wanted.map((d) => [REMINDER_PREFIX + d.key + ':' + hashText(d.title + d.body), d]));
      for (const id of have) if (!want.has(id)) await Notifications.cancelScheduledNotificationAsync(id);
      for (const [id, d] of want) {
        if (have.has(id)) continue;
        await Notifications.scheduleNotificationAsync({
          identifier: id,
          content: { title: d.title, body: d.body, data: { url: d.url } },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: d.at, channelId: 'reminders' },
        });
      }
    })().finally(() => {
      scheduling = null;
    });
  }
  return scheduling;
}

/** Short content fingerprint, so a reminder whose text changed (new outstanding) is replaced. */
function hashText(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

// ---------------------------------------------------------------- budget alerts

/**
 * Notify once when a budget reaches 80% this month and once more when it is exceeded.
 * The level already announced is remembered per month and category.
 */
export async function checkBudgets(): Promise<void> {
  if (!isNative || !(await budgetAlertsEnabled()) || !(await hasNotificationPermission())) return;
  const now = new Date();
  const [from, to] = monthRange(now.getFullYear(), now.getMonth());
  const month = `${now.getFullYear()}-${now.getMonth() + 1}`;
  await ensureChannels();
  for (const b of await budgetProgress(from, to)) {
    const pct = b.spent / b.amount;
    const level = pct >= 1 ? 100 : pct >= 0.8 ? 80 : 0;
    const key = `budgetAlert:${month}:${b.category}`;
    const told = Number(await getSetting(key)) || 0;
    if (level <= told) continue;
    await setSetting(key, String(level));
    const name = b.category === TOTAL_BUDGET ? 'your monthly budget' : `your ${b.category} budget`;
    const title = level === 100 ? `Over ${name}` : `${Math.round(pct * 100)}% of ${name} used`;
    const body =
      level === 100
        ? `Spent ${money(b.spent)} of ${money(b.amount)} this month, ${money(b.spent - b.amount)} over.`
        : `Spent ${money(b.spent)} of ${money(b.amount)}. ${money(b.amount - b.spent)} left this month.`;
    await Notifications.scheduleNotificationAsync({
      content: { title, body, data: { url: '/budgets' } },
      trigger: { channelId: 'budgets' },
    });
  }
}

/** Opens the screen a notification points at, for taps while running and the tap that launched the app. */
export function listenForNotificationTaps(open: (url: string) => void): () => void {
  if (!isNative) return () => {};
  const handle = (r: Notifications.NotificationResponse | null) => {
    const url = r?.notification.request.content.data?.url;
    if (typeof url === 'string') open(url);
  };
  Notifications.getLastNotificationResponseAsync().then((r) => {
    handle(r);
    if (r) Notifications.clearLastNotificationResponseAsync();
  });
  const sub = Notifications.addNotificationResponseReceivedListener(handle);
  return () => sub.remove();
}
