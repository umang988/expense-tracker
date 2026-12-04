import * as SQLite from 'expo-sqlite';
import type { Account, Category, Direction, Emi, Transaction } from '../types';

const DB_NAME = 'expenses.db';
const SCHEMA_VERSION = 1;

export const DEFAULT_CATEGORIES: Omit<Category, 'sort'>[] = [
  { name: 'Food & Dining', icon: 'restaurant', kind: 'expense' },
  { name: 'Groceries', icon: 'cart', kind: 'expense' },
  { name: 'Shopping', icon: 'bag-handle', kind: 'expense' },
  { name: 'Transport', icon: 'car', kind: 'expense' },
  { name: 'Fuel', icon: 'speedometer', kind: 'expense' },
  { name: 'Bills & Utilities', icon: 'flash', kind: 'expense' },
  { name: 'Rent', icon: 'home', kind: 'expense' },
  { name: 'EMI', icon: 'calendar', kind: 'expense' },
  { name: 'Health', icon: 'medkit', kind: 'expense' },
  { name: 'Entertainment', icon: 'film', kind: 'expense' },
  { name: 'Travel', icon: 'airplane', kind: 'expense' },
  { name: 'Education', icon: 'school', kind: 'expense' },
  { name: 'Investment', icon: 'trending-up', kind: 'expense' },
  { name: 'Insurance', icon: 'shield-checkmark', kind: 'expense' },
  { name: 'Cash Withdrawal', icon: 'cash', kind: 'expense' },
  { name: 'Other', icon: 'ellipsis-horizontal-circle', kind: 'expense' },
  { name: 'Salary', icon: 'briefcase', kind: 'income' },
  { name: 'Income', icon: 'wallet', kind: 'income' },
  { name: 'Refund', icon: 'return-down-back', kind: 'income' },
  { name: 'Interest', icon: 'stats-chart', kind: 'income' },
  { name: 'Transfer', icon: 'swap-horizontal', kind: 'transfer' },
  { name: 'Credit Card Bill', icon: 'card', kind: 'transfer' },
];

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

export function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync(DB_NAME);
      await migrate(db);
      return db;
    })().catch((e) => {
      dbPromise = null;
      throw e;
    });
  }
  return dbPromise;
}

async function migrate(db: SQLite.SQLiteDatabase) {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version ?? 0;
  if (version >= SCHEMA_VERSION) return;

  if (version < 1) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        type TEXT NOT NULL DEFAULT 'bank',
        bank TEXT,
        last4 TEXT,
        color TEXT,
        opening_balance REAL NOT NULL DEFAULT 0,
        credit_limit REAL,
        billing_day INTEGER,
        due_day INTEGER,
        last_balance REAL,
        last_balance_at INTEGER,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS emis (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        lender TEXT,
        account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
        principal REAL,
        emi_amount REAL NOT NULL,
        interest_rate REAL,
        start_date INTEGER NOT NULL,
        tenure_months INTEGER NOT NULL,
        paid_before INTEGER NOT NULL DEFAULT 0,
        active INTEGER NOT NULL DEFAULT 1,
        notes TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
        amount REAL NOT NULL,
        direction TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Other',
        mode TEXT,
        merchant TEXT,
        remark TEXT,
        date INTEGER NOT NULL,
        source TEXT NOT NULL DEFAULT 'manual',
        ref_id TEXT UNIQUE,
        raw TEXT,
        emi_id INTEGER REFERENCES emis(id) ON DELETE SET NULL,
        excluded INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_txn_date ON transactions(date);
      CREATE INDEX IF NOT EXISTS idx_txn_account ON transactions(account_id);
      CREATE TABLE IF NOT EXISTS categories (
        name TEXT PRIMARY KEY,
        icon TEXT NOT NULL DEFAULT 'pricetag',
        kind TEXT NOT NULL DEFAULT 'expense',
        sort INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS ignored_refs (
        ref_id TEXT PRIMARY KEY
      );
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT
      );
    `);
    for (let i = 0; i < DEFAULT_CATEGORIES.length; i++) {
      const c = DEFAULT_CATEGORIES[i];
      await db.runAsync('INSERT OR IGNORE INTO categories (name, icon, kind, sort) VALUES (?, ?, ?, ?)', c.name, c.icon, c.kind, i);
    }
  }
  // Future migrations: `if (version < 2) { ... }`
  await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}

// ---------- settings ----------

export async function getSetting(key: string): Promise<string | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<{ value: string | null }>('SELECT value FROM settings WHERE key = ?', key);
  return r?.value ?? null;
}

export async function setSetting(key: string, value: string | null) {
  const db = await getDb();
  if (value == null) await db.runAsync('DELETE FROM settings WHERE key = ?', key);
  else await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, value);
}

// ---------- accounts ----------

/** An account may list several numbers ("1234,5678": account no. + debit card). */
export function splitLast4(v: string | null | undefined): string[] {
  return (v ?? '').split(/[^0-9]+/).filter(Boolean).map((x) => x.slice(-4));
}

export async function listAccounts(includeArchived = false): Promise<Account[]> {
  const db = await getDb();
  return db.getAllAsync<Account>(
    `SELECT * FROM accounts ${includeArchived ? '' : 'WHERE archived = 0'} ORDER BY type, name`,
  );
}

export async function getAccount(id: number): Promise<Account | null> {
  const db = await getDb();
  return db.getFirstAsync<Account>('SELECT * FROM accounts WHERE id = ?', id);
}

export type AccountInput = Omit<Account, 'id' | 'created_at' | 'last_balance' | 'last_balance_at' | 'archived'> & {
  archived?: number;
};

export async function saveAccount(a: AccountInput, id?: number): Promise<number> {
  const db = await getDb();
  if (id) {
    await db.runAsync(
      `UPDATE accounts SET name=?, type=?, bank=?, last4=?, color=?, opening_balance=?, credit_limit=?, billing_day=?, due_day=?, archived=? WHERE id=?`,
      a.name, a.type, a.bank, a.last4, a.color, a.opening_balance, a.credit_limit, a.billing_day, a.due_day, a.archived ?? 0, id,
    );
    return id;
  }
  const r = await db.runAsync(
    `INSERT INTO accounts (name, type, bank, last4, color, opening_balance, credit_limit, billing_day, due_day, archived, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    a.name, a.type, a.bank, a.last4, a.color, a.opening_balance, a.credit_limit, a.billing_day, a.due_day, a.archived ?? 0, Date.now(),
  );
  return r.lastInsertRowId;
}

export async function deleteAccount(id: number, deleteTransactions: boolean) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    if (deleteTransactions) await db.runAsync('DELETE FROM transactions WHERE account_id = ?', id);
    await db.runAsync('DELETE FROM accounts WHERE id = ?', id);
  });
}

/** Move everything from one account into another and delete the source. */
export async function mergeAccount(fromId: number, intoId: number) {
  const db = await getDb();
  const from = await getAccount(fromId);
  const into = await getAccount(intoId);
  // Keep the merged account's numbers so future SMS for it match the surviving account.
  const numbers = splitLast4(into?.last4).concat(splitLast4(from?.last4));
  const merged = [...new Set(numbers)].join(',') || null;
  await db.withTransactionAsync(async () => {
    await db.runAsync('UPDATE accounts SET last4 = ? WHERE id = ?', merged, intoId);
    await db.runAsync('UPDATE transactions SET account_id = ? WHERE account_id = ?', intoId, fromId);
    await db.runAsync('UPDATE emis SET account_id = ? WHERE account_id = ?', intoId, fromId);
    await db.runAsync('DELETE FROM accounts WHERE id = ?', fromId);
  });
}

/** Add another number (e.g. a linked debit card's last 4) to an account so future alerts match it. */
export async function addAccountNumber(id: number, last4: string) {
  const db = await getDb();
  const acc = await getAccount(id);
  const numbers = [...new Set(splitLast4(acc?.last4).concat(last4))].join(',');
  await db.runAsync('UPDATE accounts SET last4 = ? WHERE id = ?', numbers, id);
}

export async function updateAccountBalanceSnapshot(id: number, balance: number, at: number) {
  const db = await getDb();
  await db.runAsync(
    'UPDATE accounts SET last_balance = ?, last_balance_at = ? WHERE id = ? AND (last_balance_at IS NULL OR last_balance_at <= ?)',
    balance, at, id, at,
  );
}

export interface AccountSummary {
  account: Account;
  credits: number;
  debits: number;
  /** Bank/cash/wallet: opening + credits - debits. Card: outstanding amount (debits - credits + opening). */
  computed: number;
  /** Spend in the current billing cycle (cards only) */
  cycleSpend: number;
  txnCount: number;
}

export function currentCycleStart(billingDay: number | null, now = new Date()): number {
  if (!billingDay) return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  // The cycle starts the day after the statement day.
  const start = new Date(now.getFullYear(), now.getMonth(), billingDay + 1);
  if (start.getTime() > now.getTime()) start.setMonth(start.getMonth() - 1);
  return start.getTime();
}

export function nextDueDate(dueDay: number | null, now = new Date()): number | null {
  if (!dueDay) return null;
  const d = new Date(now.getFullYear(), now.getMonth(), dueDay);
  if (d.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) d.setMonth(d.getMonth() + 1);
  return d.getTime();
}

export async function accountSummaries(): Promise<AccountSummary[]> {
  const db = await getDb();
  const accounts = await listAccounts();
  const sums = await db.getAllAsync<{ account_id: number; credits: number; debits: number; n: number }>(
    `SELECT account_id,
            SUM(CASE WHEN direction='credit' THEN amount ELSE 0 END) AS credits,
            SUM(CASE WHEN direction='debit' THEN amount ELSE 0 END) AS debits,
            COUNT(*) AS n
     FROM transactions WHERE account_id IS NOT NULL GROUP BY account_id`,
  );
  const byId = new Map(sums.map((s) => [s.account_id, s]));
  const out: AccountSummary[] = [];
  for (const a of accounts) {
    const s = byId.get(a.id);
    const credits = s?.credits ?? 0;
    const debits = s?.debits ?? 0;
    let cycleSpend = 0;
    if (a.type === 'credit_card') {
      const r = await db.getFirstAsync<{ t: number | null }>(
        `SELECT SUM(amount) AS t FROM transactions WHERE account_id = ? AND direction='debit' AND date >= ?`,
        a.id, currentCycleStart(a.billing_day),
      );
      cycleSpend = r?.t ?? 0;
    }
    out.push({
      account: a,
      credits,
      debits,
      computed: a.type === 'credit_card' ? a.opening_balance + debits - credits : a.opening_balance + credits - debits,
      cycleSpend,
      txnCount: s?.n ?? 0,
    });
  }
  return out;
}

// ---------- categories ----------

export async function listCategories(): Promise<Category[]> {
  const db = await getDb();
  return db.getAllAsync<Category>('SELECT * FROM categories ORDER BY sort, name');
}

export async function addCategory(name: string, kind: Category['kind'], icon = 'pricetag') {
  const db = await getDb();
  const r = await db.getFirstAsync<{ m: number | null }>('SELECT MAX(sort) AS m FROM categories');
  await db.runAsync('INSERT OR REPLACE INTO categories (name, icon, kind, sort) VALUES (?, ?, ?, ?)', name, icon, kind, (r?.m ?? 0) + 1);
}

export async function deleteCategory(name: string) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync("UPDATE transactions SET category = 'Other' WHERE category = ?", name);
    await db.runAsync('DELETE FROM categories WHERE name = ?', name);
  });
}

// ---------- transactions ----------

export interface TxnFilter {
  accountId?: number | null;
  from?: number;
  to?: number;
  direction?: Direction;
  category?: string;
  search?: string;
  emiId?: number;
  limit?: number;
}

function buildWhere(f: TxnFilter): { sql: string; params: (string | number)[] } {
  const w: string[] = [];
  const p: (string | number)[] = [];
  if (f.accountId != null) { w.push('t.account_id = ?'); p.push(f.accountId); }
  if (f.from != null) { w.push('t.date >= ?'); p.push(f.from); }
  if (f.to != null) { w.push('t.date < ?'); p.push(f.to); }
  if (f.direction) { w.push('t.direction = ?'); p.push(f.direction); }
  if (f.category) { w.push('t.category = ?'); p.push(f.category); }
  if (f.emiId != null) { w.push('t.emi_id = ?'); p.push(f.emiId); }
  if (f.search) {
    const s = `%${f.search}%`;
    w.push('(t.merchant LIKE ? OR t.remark LIKE ? OR t.category LIKE ? OR t.raw LIKE ? OR CAST(t.amount AS TEXT) LIKE ?)');
    p.push(s, s, s, s, s);
  }
  return { sql: w.length ? 'WHERE ' + w.join(' AND ') : '', params: p };
}

export type TxnWithAccount = Transaction & { account_name: string | null; account_type: string | null };

export async function listTransactions(f: TxnFilter = {}): Promise<TxnWithAccount[]> {
  const db = await getDb();
  const { sql, params } = buildWhere(f);
  return db.getAllAsync<TxnWithAccount>(
    `SELECT t.*, a.name AS account_name, a.type AS account_type
     FROM transactions t LEFT JOIN accounts a ON a.id = t.account_id
     ${sql} ORDER BY t.date DESC, t.id DESC LIMIT ?`,
    ...params, f.limit ?? 500,
  );
}

export async function getTransaction(id: number): Promise<Transaction | null> {
  const db = await getDb();
  return db.getFirstAsync<Transaction>('SELECT * FROM transactions WHERE id = ?', id);
}

export type TxnInput = Omit<Transaction, 'id' | 'created_at'>;

export async function saveTransaction(t: TxnInput, id?: number): Promise<number> {
  const db = await getDb();
  if (id) {
    await db.runAsync(
      `UPDATE transactions SET account_id=?, amount=?, direction=?, category=?, mode=?, merchant=?, remark=?, date=?, emi_id=?, excluded=? WHERE id=?`,
      t.account_id, t.amount, t.direction, t.category, t.mode, t.merchant, t.remark, t.date, t.emi_id, t.excluded, id,
    );
    return id;
  }
  const r = await db.runAsync(
    `INSERT INTO transactions (account_id, amount, direction, category, mode, merchant, remark, date, source, ref_id, raw, emi_id, excluded, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    t.account_id, t.amount, t.direction, t.category, t.mode, t.merchant, t.remark, t.date, t.source, t.ref_id, t.raw, t.emi_id, t.excluded, Date.now(),
  );
  return r.lastInsertRowId;
}

/** Put back a transaction exactly as it was (Undo after delete). */
export async function restoreTransaction(t: Transaction) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    if (t.ref_id) await db.runAsync('DELETE FROM ignored_refs WHERE ref_id = ?', t.ref_id);
    await insertRow(db, 'transactions', pick(t, COLUMNS.transactions), 'OR REPLACE');
  });
}

/** Deleting an imported transaction remembers its ref so the next sync doesn't re-add it. */
export async function deleteTransaction(id: number) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('INSERT OR IGNORE INTO ignored_refs (ref_id) SELECT ref_id FROM transactions WHERE id = ? AND ref_id IS NOT NULL', id);
    await db.runAsync('DELETE FROM transactions WHERE id = ?', id);
  });
}

export async function refExists(refId: string): Promise<boolean> {
  const db = await getDb();
  const r = await db.getFirstAsync<{ x: number }>(
    'SELECT 1 AS x FROM transactions WHERE ref_id = ? UNION ALL SELECT 1 FROM ignored_refs WHERE ref_id = ? LIMIT 1',
    refId, refId,
  );
  return r != null;
}

/**
 * Same money movement already recorded from a *different* source (SMS + email of one payment,
 * or a manual entry followed by the bank SMS)? Same-source repeats are genuine separate payments.
 */
export async function findNearDuplicate(amount: number, direction: Direction, accountId: number | null, date: number, source: string): Promise<boolean> {
  const db = await getDb();
  const window = 20 * 60 * 1000;
  const r = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM transactions WHERE ABS(amount - ?) < 0.01 AND direction = ? AND date BETWEEN ? AND ?
     AND source != ? AND (account_id IS ? OR account_id IS NULL OR ? IS NULL) LIMIT 1`,
    amount, direction, date - window, date + window, source, accountId, accountId,
  );
  return r != null;
}

export interface Totals { income: number; expense: number }

export async function totals(f: TxnFilter): Promise<Totals> {
  const db = await getDb();
  const { sql, params } = buildWhere(f);
  const r = await db.getFirstAsync<{ income: number | null; expense: number | null }>(
    `SELECT
       SUM(CASE WHEN t.direction='credit' THEN t.amount ELSE 0 END) AS income,
       SUM(CASE WHEN t.direction='debit' THEN t.amount ELSE 0 END) AS expense
     FROM transactions t LEFT JOIN categories c ON c.name = t.category
     ${sql ? sql + ' AND' : 'WHERE'} t.excluded = 0 AND COALESCE(c.kind, '') != 'transfer'`,
    ...params,
  );
  return { income: r?.income ?? 0, expense: r?.expense ?? 0 };
}

export async function categoryBreakdown(f: TxnFilter): Promise<{ category: string; icon: string | null; total: number; n: number }[]> {
  const db = await getDb();
  const { sql, params } = buildWhere({ ...f, direction: 'debit' });
  return db.getAllAsync(
    `SELECT t.category AS category, c.icon AS icon, SUM(t.amount) AS total, COUNT(*) AS n
     FROM transactions t LEFT JOIN categories c ON c.name = t.category
     ${sql} AND t.excluded = 0 AND COALESCE(c.kind, '') != 'transfer'
     GROUP BY t.category ORDER BY total DESC`,
    ...params,
  );
}

export async function monthlyExpense(accountId: number | null, months: number): Promise<{ year: number; month: number; expense: number; income: number }[]> {
  const now = new Date();
  const out: { year: number; month: number; expense: number; income: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const from = d.getTime();
    const to = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
    const t = await totals({ accountId, from, to });
    out.push({ year: d.getFullYear(), month: d.getMonth(), expense: t.expense, income: t.income });
  }
  return out;
}

// ---------- EMIs ----------

export async function listEmis(): Promise<(Emi & { paid_count: number; last_paid: number | null })[]> {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT e.*, (SELECT COUNT(*) FROM transactions t WHERE t.emi_id = e.id) AS paid_count,
            (SELECT MAX(date) FROM transactions t WHERE t.emi_id = e.id) AS last_paid
     FROM emis e ORDER BY e.active DESC, e.start_date`,
  );
}

export async function getEmi(id: number): Promise<Emi | null> {
  const db = await getDb();
  return db.getFirstAsync<Emi>('SELECT * FROM emis WHERE id = ?', id);
}

export type EmiInput = Omit<Emi, 'id' | 'created_at'>;

export async function saveEmi(e: EmiInput, id?: number): Promise<number> {
  const db = await getDb();
  if (id) {
    await db.runAsync(
      `UPDATE emis SET name=?, lender=?, account_id=?, principal=?, emi_amount=?, interest_rate=?, start_date=?, tenure_months=?, paid_before=?, active=?, notes=? WHERE id=?`,
      e.name, e.lender, e.account_id, e.principal, e.emi_amount, e.interest_rate, e.start_date, e.tenure_months, e.paid_before, e.active, e.notes, id,
    );
    return id;
  }
  const r = await db.runAsync(
    `INSERT INTO emis (name, lender, account_id, principal, emi_amount, interest_rate, start_date, tenure_months, paid_before, active, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    e.name, e.lender, e.account_id, e.principal, e.emi_amount, e.interest_rate, e.start_date, e.tenure_months, e.paid_before, e.active, e.notes, Date.now(),
  );
  return r.lastInsertRowId;
}

export async function deleteEmi(id: number) {
  const db = await getDb();
  await db.runAsync('DELETE FROM emis WHERE id = ?', id);
}

/** Active EMI whose amount matches (±₹1), for auto-linking EMI debits found in SMS. */
export async function matchEmi(amount: number): Promise<number | null> {
  const db = await getDb();
  const r = await db.getFirstAsync<{ id: number }>(
    'SELECT id FROM emis WHERE active = 1 AND ABS(emi_amount - ?) <= 1 ORDER BY start_date LIMIT 1',
    amount,
  );
  return r?.id ?? null;
}

// ---------- backup ----------

export interface DbDump {
  accounts: Account[];
  transactions: Transaction[];
  categories: Category[];
  emis: Emi[];
  settings: { key: string; value: string | null }[];
}

/** Settings that are device-specific and should not travel in a backup. */
const LOCAL_ONLY_SETTINGS = ['lastSmsSync', 'lastGmailSync', 'gmailEmail'];

export async function dumpAll(): Promise<DbDump> {
  const db = await getDb();
  return {
    accounts: await db.getAllAsync<Account>('SELECT * FROM accounts'),
    transactions: await db.getAllAsync<Transaction>('SELECT * FROM transactions'),
    categories: await db.getAllAsync<Category>('SELECT * FROM categories'),
    emis: await db.getAllAsync<Emi>('SELECT * FROM emis'),
    settings: (await db.getAllAsync<{ key: string; value: string | null }>('SELECT * FROM settings')).filter(
      (s) => !LOCAL_ONLY_SETTINGS.includes(s.key),
    ),
  };
}

function insertRow(db: SQLite.SQLiteDatabase, table: string, row: object, mode: 'OR REPLACE' | 'OR IGNORE') {
  const keys = Object.keys(row);
  const vals = Object.values(row) as SQLite.SQLiteBindValue[];
  return db.runAsync(
    `INSERT ${mode} INTO ${table} (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`,
    ...vals,
  );
}

const COLUMNS: Record<keyof DbDump, string[]> = {
  accounts: ['id', 'name', 'type', 'bank', 'last4', 'color', 'opening_balance', 'credit_limit', 'billing_day', 'due_day', 'last_balance', 'last_balance_at', 'archived', 'created_at'],
  emis: ['id', 'name', 'lender', 'account_id', 'principal', 'emi_amount', 'interest_rate', 'start_date', 'tenure_months', 'paid_before', 'active', 'notes', 'created_at'],
  transactions: ['id', 'account_id', 'amount', 'direction', 'category', 'mode', 'merchant', 'remark', 'date', 'source', 'ref_id', 'raw', 'emi_id', 'excluded', 'created_at'],
  categories: ['name', 'icon', 'kind', 'sort'],
  settings: ['key', 'value'],
};

function pick(row: any, cols: string[]) {
  const o: Record<string, unknown> = {};
  for (const c of cols) if (c in row) o[c] = row[c] ?? null;
  return o;
}

/**
 * replace: wipe everything and load the backup exactly.
 * merge: keep current data; add backup accounts/EMIs/transactions that aren't already here,
 *        re-mapping ids so imported rows never collide with local ones.
 */
export async function restoreAll(d: DbDump, mode: 'replace' | 'merge'): Promise<{ added: number }> {
  const db = await getDb();
  let added = 0;
  await db.withTransactionAsync(async () => {
    if (mode === 'replace') {
      await db.execAsync('DELETE FROM transactions; DELETE FROM emis; DELETE FROM accounts; DELETE FROM categories;');
      await db.runAsync(`DELETE FROM settings WHERE key NOT IN (${LOCAL_ONLY_SETTINGS.map(() => '?').join(',')})`, ...LOCAL_ONLY_SETTINGS);
      for (const table of ['categories', 'settings', 'accounts', 'emis', 'transactions'] as (keyof DbDump)[]) {
        for (const r of (d[table] ?? []) as object[]) {
          await insertRow(db, table, pick(r, COLUMNS[table]), 'OR REPLACE');
          if (table === 'transactions') added++;
        }
      }
      return;
    }

    for (const c of d.categories ?? []) await insertRow(db, 'categories', pick(c, COLUMNS.categories), 'OR IGNORE');

    const accMap = new Map<number, number>();
    for (const a of d.accounts ?? []) {
      const existing = await db.getFirstAsync<{ id: number }>(
        'SELECT id FROM accounts WHERE name = ? AND type = ? AND COALESCE(last4, \'\') = COALESCE(?, \'\')',
        a.name, a.type, a.last4,
      );
      if (existing) accMap.set(a.id, existing.id);
      else {
        const { id: _id, ...rest } = pick(a, COLUMNS.accounts) as any;
        const r = await insertRow(db, 'accounts', rest, 'OR IGNORE');
        accMap.set(a.id, r.lastInsertRowId);
      }
    }

    const emiMap = new Map<number, number>();
    for (const e of d.emis ?? []) {
      const existing = await db.getFirstAsync<{ id: number }>('SELECT id FROM emis WHERE name = ? AND start_date = ?', e.name, e.start_date);
      if (existing) emiMap.set(e.id, existing.id);
      else {
        const { id: _id, ...rest } = pick(e, COLUMNS.emis) as any;
        rest.account_id = e.account_id != null ? accMap.get(e.account_id) ?? null : null;
        const r = await insertRow(db, 'emis', rest, 'OR IGNORE');
        emiMap.set(e.id, r.lastInsertRowId);
      }
    }

    for (const t of d.transactions ?? []) {
      const accountId = t.account_id != null ? accMap.get(t.account_id) ?? null : null;
      const dup = t.ref_id
        ? await db.getFirstAsync('SELECT id FROM transactions WHERE ref_id = ?', t.ref_id)
        : await db.getFirstAsync(
            'SELECT id FROM transactions WHERE amount = ? AND date = ? AND direction = ? AND account_id IS ?',
            t.amount, t.date, t.direction, accountId,
          );
      if (dup) continue;
      const { id: _id, ...rest } = pick(t, COLUMNS.transactions) as any;
      rest.account_id = accountId;
      rest.emi_id = t.emi_id != null ? emiMap.get(t.emi_id) ?? null : null;
      await insertRow(db, 'transactions', rest, 'OR IGNORE');
      added++;
    }
  });
  return { added };
}

export async function wipeAll() {
  const db = await getDb();
  await db.execAsync('DELETE FROM transactions; DELETE FROM emis; DELETE FROM accounts; DELETE FROM ignored_refs;');
  await db.runAsync("DELETE FROM settings WHERE key IN ('lastSmsSync', 'lastGmailSync')");
}
