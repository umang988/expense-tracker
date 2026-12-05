import type { Direction } from '../types';

/**
 * Balance reconciliation. Many bank alerts end with the balance after the payment ("Avl Bal
 * Rs 8,450"). Each of those is a checkpoint: between two checkpoints, the bank's balance moved by
 * some amount, and the transactions recorded in the app should add up to the same. Where they
 * don't, a payment is missing, duplicated or recorded with the wrong amount.
 *
 * Works for credit cards too when the alert gives the available limit: it moves the same way
 * (down on spends, up on payments). Pure code, no database, so scripts can test it.
 */

export interface LedgerTxn {
  id: number;
  date: number;
  amount: number;
  direction: Direction;
}

/** The bank's available balance (or card's available limit) right after transaction txnId. */
export interface Checkpoint {
  txnId: number;
  balance: number;
}

export interface Point {
  txnId: number;
  date: number;
  balance: number;
}

export interface Gap {
  /** Stable while the two checkpoints exist: `<from txn>-<to txn>`. */
  key: string;
  from: Point;
  to: Point;
  /** How much the bank's balance changed between the two checkpoints. */
  bankChange: number;
  /** What the transactions recorded in between add up to. */
  recordedChange: number;
  /** bankChange - recordedChange. Positive: money in is missing (or a debit is recorded twice). */
  diff: number;
}

export interface Reconciliation {
  /** Checkpoints used, oldest first (after dropping ones that contradict both neighbours). */
  points: Point[];
  gaps: Gap[];
  /**
   * Bank balance minus the app's balance at the first checkpoint, when the app's starting point
   * is known. Usually money that was there before tracking began: fixed by the opening balance.
   */
  openingDiff: number | null;
  /** The same difference at the latest checkpoint: openingDiff plus every gap. */
  latestDiff: number | null;
}

/** Differences smaller than this are rounding, not a missing payment. */
export const TOLERANCE = 1;

const round2 = (n: number) => Math.round(n * 100) / 100;
const signed = (t: LedgerTxn) => (t.direction === 'credit' ? t.amount : -t.amount);

/**
 * @param base The app's available balance before any transaction: the opening balance for a bank
 *   account, credit limit minus opening outstanding for a card. null when unknown (card with no
 *   limit set): gaps are still found, the opening difference isn't.
 */
export function reconcile(txns: LedgerTxn[], checkpoints: Checkpoint[], base: number | null): Reconciliation {
  // Running total of recorded money in minus out, after each transaction, in ledger order.
  const ordered = [...txns].sort((a, b) => a.date - b.date || a.id - b.id);
  const after = new Map<number, { net: number; pos: number; date: number }>();
  let net = 0;
  ordered.forEach((t, pos) => {
    net += signed(t);
    after.set(t.id, { net, pos, date: t.date });
  });

  // One checkpoint per transaction (the first given wins: the record before its copies).
  const seen = new Set<number>();
  let pts = checkpoints
    .filter((c) => after.has(c.txnId) && !seen.has(c.txnId) && seen.add(c.txnId))
    .map((c) => ({ ...c, ...after.get(c.txnId)! }))
    .sort((a, b) => a.pos - b.pos);

  const delta = (a: (typeof pts)[number], b: (typeof pts)[number]) => b.balance - a.balance - (b.net - a.net);

  // A checkpoint that disagrees with both neighbours by equal and opposite amounts is the odd one
  // out (two payments seconds apart whose alerts arrived in the other order, or a misread
  // balance), not two real gaps that cancel. Drop it.
  for (let i = 1; i < pts.length - 1; ) {
    const d1 = delta(pts[i - 1], pts[i]);
    const d2 = delta(pts[i], pts[i + 1]);
    if (Math.abs(d1) >= TOLERANCE && Math.abs(d2) >= TOLERANCE && Math.abs(d1 + d2) < TOLERANCE) {
      pts = pts.slice(0, i).concat(pts.slice(i + 1));
      i = Math.max(1, i - 1);
    } else i++;
  }

  const gaps: Gap[] = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const diff = round2(delta(a, b));
    if (Math.abs(diff) < TOLERANCE) continue;
    gaps.push({
      key: `${a.txnId}-${b.txnId}`,
      from: { txnId: a.txnId, date: a.date, balance: a.balance },
      to: { txnId: b.txnId, date: b.date, balance: b.balance },
      bankChange: round2(b.balance - a.balance),
      recordedChange: round2(b.net - a.net),
      diff,
    });
  }

  const first = pts[0];
  const last = pts[pts.length - 1];
  return {
    points: pts.map(({ txnId, date, balance }) => ({ txnId, date, balance })),
    gaps,
    openingDiff: base != null && first ? round2(first.balance - (base + first.net)) : null,
    latestDiff: base != null && last ? round2(last.balance - (base + last.net)) : null,
  };
}
