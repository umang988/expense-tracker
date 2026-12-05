import { biggestExpenses, categoryBreakdown, merchantDebits, totals } from '../db/database';
import { merchantKey, merchantLabel } from '../utils/merchant';

const DAY = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------- recurring payments

export type Cadence = 'weekly' | 'monthly' | 'yearly';

export interface Recurring {
  key: string;
  name: string;
  /** The merchant as the latest alert wrote it, for searching. */
  merchant: string;
  category: string;
  /** Typical amount (median of the matching payments). */
  amount: number;
  cadence: Cadence;
  /** What it costs per month on average. */
  monthly: number;
  count: number;
  lastDate: number;
  nextDate: number;
  /** The next payment should already have happened. */
  overdue: boolean;
  lastTxnId: number;
}

const CADENCES: { cadence: Cadence; min: number; max: number; perMonth: number; minCount: number }[] = [
  { cadence: 'weekly', min: 5, max: 9, perMonth: 52 / 12, minCount: 4 },
  { cadence: 'monthly', min: 25, max: 36, perMonth: 1, minCount: 3 },
  { cadence: 'yearly', min: 350, max: 380, perMonth: 1 / 12, minCount: 2 },
];

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Payments that repeat: same merchant, about the same amount (±15%), at a steady weekly,
 * monthly or yearly interval, and still going (the last one isn't long overdue).
 * Food orders and shopping vary in amount, so they don't count as subscriptions.
 */
export async function detectRecurring(now = Date.now()): Promise<Recurring[]> {
  const rows = await merchantDebits(now - 400 * DAY);
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = merchantKey(r.merchant);
    if (!k) continue;
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }

  const out: Recurring[] = [];
  for (const [key, all] of groups) {
    if (all.length < 2) continue;
    // Keep the payments near the most recent amount: a merchant can have a fixed plan plus extras.
    const ref = median(all.slice(-4).map((x) => x.amount));
    const txns = all.filter((x) => Math.abs(x.amount - ref) <= ref * 0.15);
    if (txns.length < 2) continue;
    const gaps = txns.slice(1).map((x, i) => (x.date - txns[i].date) / DAY).filter((g) => g >= 3);
    if (!gaps.length) continue;
    const gap = median(gaps);
    const c = CADENCES.find((x) => gap >= x.min && gap <= x.max);
    if (!c || txns.length < c.minCount) continue;
    // Most gaps must fit the cadence, not just the median.
    const steady = gaps.filter((g) => g >= c.min * 0.8 && g <= c.max * 1.2).length;
    if (steady < Math.ceil(gaps.length * 0.7)) continue;
    const last = txns[txns.length - 1];
    if (now - last.date > gap * 1.6 * DAY) continue; // stopped
    const amount = median(txns.map((x) => x.amount));
    out.push({
      key,
      name: merchantLabel(last.merchant),
      merchant: last.merchant,
      category: last.category,
      amount,
      cadence: c.cadence,
      monthly: amount * c.perMonth,
      count: txns.length,
      lastDate: last.date,
      nextDate: last.date + gap * DAY,
      overdue: last.date + gap * DAY < now,
      lastTxnId: last.id,
    });
  }
  return out.sort((a, b) => b.monthly - a.monthly);
}

// ---------------------------------------------------------------- month-on-month

export interface Insight {
  icon: 'trending-up' | 'trending-down' | 'flame' | 'repeat' | 'sparkles';
  text: string;
  tone: 'good' | 'bad' | 'neutral';
  /** Where tapping goes. */
  category?: string;
  txnId?: number;
}

/**
 * A few plain-language observations about [from, to) against the period just before it.
 * For the current month, the comparison is against the same number of days last month,
 * so "so far" isn't measured against a full month.
 */
export async function periodInsights(accountId: number | null, from: number, to: number, includeTransfers: boolean): Promise<Insight[]> {
  const now = Date.now();
  const end = Math.min(to, now);
  const prevFrom = new Date(from);
  prevFrom.setMonth(prevFrom.getMonth() - monthsBetween(from, to));

  const prevEnd = prevFrom.getTime() + (end - from);
  const f = { accountId, includeTransfers };

  const [cur, prev, curCats, prevCats, biggest] = await Promise.all([
    totals({ ...f, from, to: end }),
    totals({ ...f, from: prevFrom.getTime(), to: prevEnd }),
    categoryBreakdown({ ...f, from, to: end }),
    categoryBreakdown({ ...f, from: prevFrom.getTime(), to: prevEnd }),
    biggestExpenses({ ...f, from, to: end }, 1),
  ]);
  const out: Insight[] = [];
  const months = monthsBetween(from, to);
  const prevName = months === 1 ? 'last month' : months === 12 ? 'last year' : `the previous ${months} months`;
  const vs = to > now ? `than at this point ${prevName}` : `than ${prevName}`;

  if (prev.expense > 0 && cur.expense > 0) {
    const pct = Math.round(((cur.expense - prev.expense) / prev.expense) * 100);
    if (Math.abs(pct) >= 5) {
      out.push({
        icon: pct > 0 ? 'trending-up' : 'trending-down',
        tone: pct > 0 ? 'bad' : 'good',
        text: `Spending is ${Math.abs(pct)}% ${pct > 0 ? 'higher' : 'lower'} ${vs}.`,
      });
    }
  }

  // The category that grew the most in rupees (ignore tiny ones).
  const before = new Map(prevCats.map((x) => [x.category, x.total]));
  let best: { category: string; diff: number; pct: number | null } | null = null;
  for (const x of curCats) {
    const p = before.get(x.category) ?? 0;
    const diff = x.total - p;
    if (diff < 500) continue;
    if (!best || diff > best.diff) best = { category: x.category, diff, pct: p > 0 ? Math.round((diff / p) * 100) : null };
  }
  if (best) {
    out.push({
      icon: 'flame',
      tone: 'bad',
      category: best.category,
      text:
        best.pct != null
          ? `${best.category} is up ${best.pct}% (₹${Math.round(best.diff).toLocaleString('en-IN')} more).`
          : `₹${Math.round(best.diff).toLocaleString('en-IN')} on ${best.category}, which had nothing last time.`,
    });
  }

  const big = biggest[0];
  if (big && cur.expense > 0) {
    out.push({
      icon: 'sparkles',
      tone: 'neutral',
      txnId: big.id,
      text: `Biggest spend: ${big.merchant ? merchantLabel(big.merchant) : big.category}, ₹${Math.round(big.amount).toLocaleString('en-IN')} (${Math.round((big.amount / cur.expense) * 100)}% of the total).`,
    });
  }
  return out;
}

function monthsBetween(from: number, to: number): number {
  const a = new Date(from);
  const b = new Date(to);
  return Math.max(1, (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth());
}
