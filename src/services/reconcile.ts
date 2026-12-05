import { getDb, getSetting, setSetting } from '../db/database';
import type { Account, Direction } from '../types';
import { reconcile, type Checkpoint, type Gap, type LedgerTxn, type Reconciliation } from '../utils/reconcile';
import { parseMessage } from './parser';

export type { Gap, Reconciliation };

export interface AccountReconciliation extends Reconciliation {
  /** Gaps the user hasn't dismissed. */
  open: Gap[];
  ignored: Gap[];
}

/** Only accounts with bank alerts can be checked. */
export function canReconcile(a: Account): boolean {
  return a.type === 'bank' || a.type === 'credit_card' || a.type === 'wallet';
}

/** The app's available balance before any transaction (see reconcile's base). */
function baseOf(a: Account): number | null {
  if (a.type !== 'credit_card') return a.opening_balance;
  return a.credit_limit != null ? a.credit_limit - a.opening_balance : null;
}

// A stored message never changes, so its balance is read once per session.
const balanceCache = new Map<string, number | null>();

function balanceIn(ref: string, raw: string, sender: string | null): number | null {
  if (!balanceCache.has(ref)) {
    const p = parseMessage(raw, sender ?? '');
    balanceCache.set(ref, p && p.balance != null && p.balanceKind === 'available' ? p.balance : null);
  }
  return balanceCache.get(ref)!;
}

const IGNORED_KEY = 'reconIgnored';

async function ignoredSet(): Promise<Set<string>> {
  try {
    return new Set(JSON.parse((await getSetting(IGNORED_KEY)) ?? '[]'));
  } catch {
    return new Set();
  }
}

// The amount is part of the key: if the gap later changes (a payment added, another missing),
// it shows again.
const ignoreId = (accountId: number, g: Gap) => `${accountId}:${g.key}:${g.diff}`;

export async function reconcileAccount(a: Account): Promise<AccountReconciliation> {
  const db = await getDb();
  const txns = await db.getAllAsync<LedgerTxn>('SELECT id, date, amount, direction FROM transactions WHERE account_id = ?', a.id);
  // Records before copies: the alert the transaction was made from is the one to trust.
  const msgs = await db.getAllAsync<{ ref: string; txn_id: number; raw: string; sender: string | null }>(
    `SELECT s.ref, s.txn_id, s.raw, s.sender FROM txn_sources s JOIN transactions t ON t.id = s.txn_id
     WHERE t.account_id = ? AND s.role IN ('record', 'copy') AND s.raw IS NOT NULL
     ORDER BY s.role = 'record' DESC, s.date`,
    a.id,
  );
  const checkpoints: Checkpoint[] = [];
  for (const m of msgs) {
    const balance = balanceIn(m.ref, m.raw, m.sender);
    if (balance != null) checkpoints.push({ txnId: m.txn_id, balance });
  }

  const r = reconcile(txns, checkpoints, baseOf(a));
  const ignored = await ignoredSet();
  return {
    ...r,
    open: r.gaps.filter((g) => !ignored.has(ignoreId(a.id, g))),
    ignored: r.gaps.filter((g) => ignored.has(ignoreId(a.id, g))),
  };
}

export async function setGapIgnored(accountId: number, g: Gap, ignore: boolean) {
  const set = await ignoredSet();
  if (ignore) set.add(ignoreId(accountId, g));
  else set.delete(ignoreId(accountId, g));
  await setSetting(IGNORED_KEY, JSON.stringify([...set]));
}

export interface GapCandidate {
  id: number;
  amount: number;
  direction: Direction;
  date: number;
  merchant: string | null;
  category: string;
  account_id: number | null;
  account_name: string | null;
  /** move: recorded under no account or another one, belongs here. extra: recorded here, but the bank never saw it. */
  kind: 'move' | 'extra';
}

/** Around a gap: how far outside it an alert with the wrong account may sit. */
const SLACK = 30 * 60 * 1000;

/**
 * Transactions that would close a gap exactly. Money in missing (diff > 0): a credit of that size
 * filed elsewhere, or a debit of that size here that the bank never made (a duplicate).
 */
export async function gapCandidates(accountId: number, g: Gap): Promise<GapCandidate[]> {
  const db = await getDb();
  const amount = Math.abs(g.diff);
  const missingDir: Direction = g.diff > 0 ? 'credit' : 'debit';
  const extraDir: Direction = g.diff > 0 ? 'debit' : 'credit';
  const cols = `t.id, t.amount, t.direction, t.date, t.merchant, t.category, t.account_id, a.name AS account_name`;
  const move = await db.getAllAsync<Omit<GapCandidate, 'kind'>>(
    `SELECT ${cols} FROM transactions t LEFT JOIN accounts a ON a.id = t.account_id
     WHERE (t.account_id IS NULL OR t.account_id != ?) AND t.direction = ? AND ABS(t.amount - ?) < 0.01
     AND t.date BETWEEN ? AND ? ORDER BY t.account_id IS NOT NULL, t.date LIMIT 5`,
    accountId, missingDir, amount, g.from.date - SLACK, g.to.date + SLACK,
  );
  const extra = await db.getAllAsync<Omit<GapCandidate, 'kind'>>(
    `SELECT ${cols} FROM transactions t LEFT JOIN accounts a ON a.id = t.account_id
     WHERE t.account_id = ? AND t.direction = ? AND ABS(t.amount - ?) < 0.01
     AND t.date >= ? AND t.date <= ? AND t.id != ? ORDER BY t.date LIMIT 5`,
    accountId, extraDir, amount, g.from.date, g.to.date, g.from.txnId,
  );
  return [...move.map((x) => ({ ...x, kind: 'move' as const })), ...extra.map((x) => ({ ...x, kind: 'extra' as const }))];
}

export async function moveTransactionToAccount(txnId: number, accountId: number) {
  const db = await getDb();
  await db.runAsync('UPDATE transactions SET account_id = ? WHERE id = ?', accountId, txnId);
}

/** The opening balance (card: opening outstanding) that makes the first checkpoint match. */
export function openingFix(a: Account, openingDiff: number): number {
  const v = a.type === 'credit_card' ? a.opening_balance - openingDiff : a.opening_balance + openingDiff;
  return Math.round(v * 100) / 100;
}

export async function setOpeningBalance(accountId: number, value: number) {
  const db = await getDb();
  await db.runAsync('UPDATE accounts SET opening_balance = ? WHERE id = ?', value, accountId);
}

/** A date strictly inside the gap, for a transaction added to fill it. */
export function dateInside(g: Gap): number {
  return g.to.date - g.from.date >= 2 ? Math.floor((g.from.date + g.to.date) / 2) : g.to.date;
}
