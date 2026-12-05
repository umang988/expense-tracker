import * as SQLite from 'expo-sqlite';
import type { Account, Budget, Category, CategoryRule, Direction, Emi, Transaction, TxnMessage, TxnSplit } from '../types';
import { merchantKey } from '../utils/merchant';

const DB_NAME = 'expenses.db';
const SCHEMA_VERSION = 4;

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
  { name: 'Owed to me', icon: 'people', kind: 'transfer' },
];

/** Each imported transaction's own message, for data from before txn_sources (or old backups). */
const BACKFILL_SOURCES = `INSERT OR IGNORE INTO txn_sources (ref, txn_id, channel, role, raw, date, amount, direction)
  SELECT ref_id, id, source, 'record', raw, date, amount, direction FROM transactions WHERE ref_id IS NOT NULL AND source != 'manual';`;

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
  if (version < 2) {
    // app_hints: payment-app notifications / receipt emails waiting to tag the matching bank
    // transaction. They never become transactions themselves, so nothing is counted twice.
    await db.execAsync(`
      ALTER TABLE transactions ADD COLUMN app TEXT;
      CREATE TABLE IF NOT EXISTS app_hints (
        ref TEXT PRIMARY KEY,
        app TEXT NOT NULL,
        amount REAL NOT NULL,
        direction TEXT NOT NULL,
        merchant TEXT,
        date INTEGER NOT NULL,
        txn_id INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_hint_date ON app_hints(date);
    `);
  }
  if (version < 3) {
    // txn_sources: every message seen for a transaction (see TxnMessage). No foreign key: a
    // deleted transaction's rows stay so Undo (same id) finds them again.
    await db.execAsync(`
      ALTER TABLE app_hints ADD COLUMN channel TEXT;
      ALTER TABLE app_hints ADD COLUMN sender TEXT;
      ALTER TABLE app_hints ADD COLUMN raw TEXT;
      CREATE TABLE IF NOT EXISTS txn_sources (
        ref TEXT PRIMARY KEY,
        txn_id INTEGER,
        channel TEXT NOT NULL,
        role TEXT NOT NULL,
        sender TEXT,
        raw TEXT,
        date INTEGER NOT NULL,
        amount REAL,
        direction TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_src_txn ON txn_sources(txn_id);
      ${BACKFILL_SOURCES}
    `);
  }
  if (version < 4) {
    // Tags and receipt photos on transactions; budgets; merchant → category rules; splits.
    // txn_splits has no foreign key, like txn_sources, so Undo after delete finds them again.
    await db.execAsync(`
      ALTER TABLE transactions ADD COLUMN tags TEXT;
      ALTER TABLE transactions ADD COLUMN receipt TEXT;
      CREATE TABLE IF NOT EXISTS budgets (
        category TEXT PRIMARY KEY,
        amount REAL NOT NULL
      );
      CREATE TABLE IF NOT EXISTS category_rules (
        merchant_key TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        merchant TEXT
      );
      CREATE TABLE IF NOT EXISTS txn_splits (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        txn_id INTEGER NOT NULL,
        category TEXT NOT NULL,
        amount REAL NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_split_txn ON txn_splits(txn_id);
      INSERT OR IGNORE INTO categories (name, icon, kind, sort)
        SELECT 'Owed to me', 'people', 'transfer', COALESCE(MAX(sort), 0) + 1 FROM categories;
    `);
  }
  // Future migrations: `if (version < 5) { ... }`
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
    await db.runAsync("UPDATE txn_splits SET category = 'Other' WHERE category = ?", name);
    await db.runAsync('DELETE FROM budgets WHERE category = ?', name);
    await db.runAsync('DELETE FROM category_rules WHERE category = ?', name);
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
  minAmount?: number;
  maxAmount?: number;
  /** Uncategorised ("Other") or not tied to an account. */
  needsReview?: boolean;
  tag?: string;
  /** Totals only: count transfers and "left out" transactions too. */
  includeTransfers?: boolean;
}

/**
 * Totals and breakdowns read from `t` = one row per *line*: a split transaction becomes one row
 * per part (with that part's category and amount), any other transaction is one row.
 */
const LINES = `WITH t AS (
  SELECT t0.id, t0.account_id, t0.date, t0.direction, t0.excluded, t0.merchant, t0.remark, t0.app, t0.raw,
         t0.emi_id, t0.tags, t0.category AS txn_category,
         COALESCE(s.category, t0.category) AS category, COALESCE(s.amount, t0.amount) AS amount
  FROM transactions t0 LEFT JOIN txn_splits s ON s.txn_id = t0.id)`;

/** Whether totals leave a line out: marked "not counted", or a transfer-kind category. */
function countedSql(f: TxnFilter): string {
  return f.includeTransfers ? '1 = 1' : "t.excluded = 0 AND COALESCE(c.kind, '') != 'transfer'";
}

export function normalizeTags(v: string | null | undefined): string | null {
  const tags = [...new Set((v ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean))];
  return tags.length ? tags.join(',') : null;
}

function buildWhere(f: TxnFilter, lines = false): { sql: string; params: (string | number)[] } {
  const w: string[] = [];
  const p: (string | number)[] = [];
  if (f.accountId != null) { w.push('t.account_id = ?'); p.push(f.accountId); }
  if (f.from != null) { w.push('t.date >= ?'); p.push(f.from); }
  if (f.to != null) { w.push('t.date < ?'); p.push(f.to); }
  if (f.direction) { w.push('t.direction = ?'); p.push(f.direction); }
  if (f.category) {
    // A split transaction shows up under each of its parts' categories.
    if (lines) {
      w.push('t.category = ?');
      p.push(f.category);
    } else {
      w.push('(t.category = ? OR t.id IN (SELECT txn_id FROM txn_splits WHERE category = ?))');
      p.push(f.category, f.category);
    }
  }
  if (f.minAmount != null) { w.push('t.amount >= ?'); p.push(f.minAmount); }
  if (f.maxAmount != null) { w.push('t.amount <= ?'); p.push(f.maxAmount); }
  if (f.needsReview) w.push("(t.category = 'Other' OR t.account_id IS NULL)");
  if (f.tag) { w.push("(',' || COALESCE(t.tags, '') || ',') LIKE ?"); p.push(`%,${f.tag.toLowerCase()},%`); }
  if (f.emiId != null) { w.push('t.emi_id = ?'); p.push(f.emiId); }
  if (f.search) {
    const s = `%${f.search}%`;
    w.push('(t.merchant LIKE ? OR t.remark LIKE ? OR t.category LIKE ? OR t.app LIKE ? OR t.raw LIKE ? OR t.tags LIKE ? OR CAST(t.amount AS TEXT) LIKE ?)');
    p.push(s, s, s, s, s, s, s);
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

/** tags / receipt left out (undefined) keep what is stored; null clears them. */
export type TxnInput = Omit<Transaction, 'id' | 'created_at' | 'tags' | 'receipt'> & { tags?: string | null; receipt?: string | null };

export async function saveTransaction(t: TxnInput, id?: number): Promise<number> {
  const db = await getDb();
  const tags = t.tags === undefined ? undefined : normalizeTags(t.tags);
  if (id) {
    await db.runAsync(
      `UPDATE transactions SET account_id=?, amount=?, direction=?, category=?, mode=?, merchant=?, app=?, remark=?, date=?, emi_id=?, excluded=? WHERE id=?`,
      t.account_id, t.amount, t.direction, t.category, t.mode, t.merchant, t.app, t.remark, t.date, t.emi_id, t.excluded, id,
    );
    if (tags !== undefined) await db.runAsync('UPDATE transactions SET tags = ? WHERE id = ?', tags, id);
    if (t.receipt !== undefined) await db.runAsync('UPDATE transactions SET receipt = ? WHERE id = ?', t.receipt, id);
    return id;
  }
  const r = await db.runAsync(
    `INSERT INTO transactions (account_id, amount, direction, category, mode, merchant, app, remark, date, source, ref_id, raw, emi_id, excluded, tags, receipt, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    t.account_id, t.amount, t.direction, t.category, t.mode, t.merchant, t.app, t.remark, t.date, t.source, t.ref_id, t.raw, t.emi_id, t.excluded,
    tags ?? null, t.receipt ?? null, Date.now(),
  );
  return r.lastInsertRowId;
}

// ---------- bulk edits ----------

export async function getTransactions(ids: number[]): Promise<Transaction[]> {
  if (!ids.length) return [];
  const db = await getDb();
  return db.getAllAsync<Transaction>(`SELECT * FROM transactions WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids);
}

/** Recategorise several transactions at once. Split transactions keep their parts. */
export async function setCategoryFor(ids: number[], category: string, excluded: boolean) {
  if (!ids.length) return;
  const db = await getDb();
  await db.runAsync(
    `UPDATE transactions SET category = ?, excluded = CASE WHEN ? THEN 1 ELSE excluded END WHERE id IN (${ids.map(() => '?').join(',')})`,
    category, excluded ? 1 : 0, ...ids,
  );
}

/** Put back categories and "left out" flags exactly as they were (Undo of a bulk edit). */
export async function restoreCategories(rows: Pick<Transaction, 'id' | 'category' | 'excluded'>[]) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    for (const r of rows) await db.runAsync('UPDATE transactions SET category = ?, excluded = ? WHERE id = ?', r.category, r.excluded, r.id);
  });
}

export async function deleteTransactions(ids: number[]) {
  for (const id of ids) await deleteTransaction(id);
}

// ---------- splits ----------

export async function listSplits(txnId: number): Promise<TxnSplit[]> {
  const db = await getDb();
  return db.getAllAsync<TxnSplit>('SELECT * FROM txn_splits WHERE txn_id = ? ORDER BY id', txnId);
}

/** Replace a transaction's parts. An empty list un-splits it. */
export async function saveSplits(txnId: number, parts: { category: string; amount: number }[]) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM txn_splits WHERE txn_id = ?', txnId);
    for (const x of parts) {
      await db.runAsync('INSERT INTO txn_splits (txn_id, category, amount) VALUES (?, ?, ?)', txnId, x.category, x.amount);
    }
  });
}

// ---------- tags ----------

/** Every tag in use, most used first. */
export async function listTags(): Promise<string[]> {
  const db = await getDb();
  const rows = await db.getAllAsync<{ tags: string }>('SELECT tags FROM transactions WHERE tags IS NOT NULL');
  const n = new Map<string, number>();
  for (const r of rows) for (const t of r.tags.split(',')) if (t) n.set(t, (n.get(t) ?? 0) + 1);
  return [...n.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t);
}

// ---------- budgets ----------

export const TOTAL_BUDGET = '*';

export async function listBudgets(): Promise<Budget[]> {
  const db = await getDb();
  return db.getAllAsync<Budget>('SELECT * FROM budgets ORDER BY category');
}

export async function setBudget(category: string, amount: number | null) {
  const db = await getDb();
  if (amount == null || amount <= 0) await db.runAsync('DELETE FROM budgets WHERE category = ?', category);
  else await db.runAsync('INSERT OR REPLACE INTO budgets (category, amount) VALUES (?, ?)', category, amount);
}

export interface BudgetProgress extends Budget {
  spent: number;
}

/** Each budget with what has been spent against it in [from, to). The overall budget comes first. */
export async function budgetProgress(from: number, to: number): Promise<BudgetProgress[]> {
  const [budgets, cats, t] = await Promise.all([listBudgets(), categoryBreakdown({ from, to }), totals({ from, to })]);
  const spent = new Map(cats.map((x) => [x.category, x.total]));
  return budgets
    .map((b) => ({ ...b, spent: b.category === TOTAL_BUDGET ? t.expense : spent.get(b.category) ?? 0 }))
    .sort((a, b) => (a.category === TOTAL_BUDGET ? -1 : b.category === TOTAL_BUDGET ? 1 : b.spent / b.amount - a.spent / a.amount));
}

// ---------- category rules ----------

export async function listRules(): Promise<CategoryRule[]> {
  const db = await getDb();
  return db.getAllAsync<CategoryRule>('SELECT * FROM category_rules ORDER BY merchant_key');
}

/** The category a rule gives this merchant, if any. */
export async function ruleCategoryFor(merchant: string | null | undefined): Promise<string | null> {
  const key = merchantKey(merchant);
  if (!key) return null;
  const db = await getDb();
  const r = await db.getFirstAsync<{ category: string }>('SELECT category FROM category_rules WHERE merchant_key = ?', key);
  return r?.category ?? null;
}

/**
 * Remember "this merchant → this category" and apply it to past payments to the same merchant
 * (split transactions are left alone). Returns how many past transactions changed.
 */
export async function saveRule(merchant: string, category: string, excluded: boolean): Promise<number> {
  const key = merchantKey(merchant);
  if (!key) return 0;
  const db = await getDb();
  await db.runAsync('INSERT OR REPLACE INTO category_rules (merchant_key, category, merchant) VALUES (?, ?, ?)', key, category, merchant);
  const rows = await db.getAllAsync<{ id: number; merchant: string }>(
    'SELECT id, merchant FROM transactions WHERE merchant IS NOT NULL AND category != ? AND id NOT IN (SELECT txn_id FROM txn_splits)',
    category,
  );
  const ids = rows.filter((r) => merchantKey(r.merchant) === key).map((r) => r.id);
  await setCategoryFor(ids, category, excluded);
  return ids.length;
}

export async function deleteRule(key: string) {
  const db = await getDb();
  await db.runAsync('DELETE FROM category_rules WHERE merchant_key = ?', key);
}

/** Put back a transaction exactly as it was (Undo after delete). */
export async function restoreTransaction(t: Transaction) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    if (t.ref_id) await db.runAsync('DELETE FROM ignored_refs WHERE ref_id = ?', t.ref_id);
    await db.runAsync('DELETE FROM ignored_refs WHERE ref_id IN (SELECT ref FROM txn_sources WHERE txn_id = ?)', t.id);
    await insertRow(db, 'transactions', pick(t, COLUMNS.transactions), 'OR REPLACE');
  });
}

/**
 * Deleting an imported transaction remembers its refs, and those of every other message for the
 * same payment, so the next sync doesn't re-add it from the email copy.
 */
export async function deleteTransaction(id: number) {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.runAsync('INSERT OR IGNORE INTO ignored_refs (ref_id) SELECT ref_id FROM transactions WHERE id = ? AND ref_id IS NOT NULL', id);
    await db.runAsync('INSERT OR IGNORE INTO ignored_refs (ref_id) SELECT ref FROM txn_sources WHERE txn_id = ?', id);
    await db.runAsync('DELETE FROM transactions WHERE id = ?', id);
  });
}

export async function refExists(refId: string): Promise<boolean> {
  const db = await getDb();
  const r = await db.getFirstAsync<{ x: number }>(
    `SELECT 1 AS x FROM transactions WHERE ref_id = ? UNION ALL SELECT 1 FROM ignored_refs WHERE ref_id = ?
     UNION ALL SELECT 1 FROM txn_sources WHERE ref = ? LIMIT 1`,
    refId, refId, refId,
  );
  return r != null;
}

/**
 * Same money movement already recorded from a *different* source (SMS + email of one payment,
 * or a manual entry followed by the bank SMS)? Same-source repeats are genuine separate payments.
 */
export async function findNearDuplicate(amount: number, direction: Direction, accountId: number | null, date: number, source: string): Promise<number | null> {
  const db = await getDb();
  const window = 20 * 60 * 1000;
  const r = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM transactions WHERE ABS(amount - ?) < 0.01 AND direction = ? AND date BETWEEN ? AND ?
     AND source != ? AND (account_id IS ? OR account_id IS NULL OR ? IS NULL) LIMIT 1`,
    amount, direction, date - window, date + window, source, accountId, accountId,
  );
  return r?.id ?? null;
}

// ---------- messages behind a transaction ----------

/** Remember a message that reported a transaction (see TxnMessage). */
export async function addTxnSource(m: TxnMessage) {
  const db = await getDb();
  await db.runAsync(
    `INSERT OR IGNORE INTO txn_sources (ref, txn_id, channel, role, sender, raw, date, amount, direction)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    m.ref, m.txn_id, m.channel, m.role, m.sender, m.raw, m.date, m.amount, m.direction,
  );
}

/** Every message for a transaction, oldest first. */
export async function listTxnSources(txnId: number): Promise<TxnMessage[]> {
  const db = await getDb();
  return db.getAllAsync<TxnMessage>('SELECT * FROM txn_sources WHERE txn_id = ? ORDER BY date, rowid', txnId);
}

/** A lender's receipt can come days before or after the bank's NACH debit (advance EMIs). */
const RECEIPT_WINDOW = 4 * 24 * 60 * 60 * 1000;

/**
 * File a lender's receipt under the bank debit it confirms: same amount, closest in time, EMIs
 * and auto-debits first. With no such debit yet it waits (txn_id null) for claimLenderReceipts.
 */
export async function addLenderReceipt(m: Omit<TxnMessage, 'txn_id' | 'role'>): Promise<number | null> {
  const db = await getDb();
  const t = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM transactions t WHERE ABS(amount - ?) < 0.01 AND direction = ? AND date BETWEEN ? AND ?
     ORDER BY EXISTS (SELECT 1 FROM txn_sources s WHERE s.txn_id = t.id AND s.role = 'receipt'),
              (category = 'EMI' OR mode = 'Auto-debit' OR emi_id IS NOT NULL) DESC, ABS(date - ?) LIMIT 1`,
    m.amount, m.direction, m.date - RECEIPT_WINDOW, m.date + RECEIPT_WINDOW, m.date,
  );
  await addTxnSource({ ...m, txn_id: t?.id ?? null, role: 'receipt' });
  return t?.id ?? null;
}

/** A new transaction picks up a lender receipt that arrived before it. */
export async function claimLenderReceipts(txnId: number, amount: number, direction: Direction, date: number) {
  const db = await getDb();
  await db.runAsync(
    `UPDATE txn_sources SET txn_id = ? WHERE ref = (
       SELECT ref FROM txn_sources WHERE txn_id IS NULL AND role = 'receipt' AND ABS(amount - ?) < 0.01 AND direction = ?
       AND date BETWEEN ? AND ? ORDER BY ABS(date - ?) LIMIT 1)`,
    txnId, amount, direction, date - RECEIPT_WINDOW, date + RECEIPT_WINDOW, date,
  );
}

// ---------- payment apps ----------

/** How far apart a payment's bank alert and its app notification / receipt email may be. */
const HINT_WINDOW = 15 * 60 * 1000;

// Keep a shop name over a bare UPI ID or a "UPI/P2M/433/..." reference.
const MERCHANT_FROM_HINT = `merchant = CASE WHEN merchant IS NULL OR merchant LIKE '%@%' OR merchant LIKE '%/%' THEN COALESCE(?, merchant) ELSE merchant END`;

/** Tag a transaction with its app if it has none yet. */
export async function setTransactionApp(id: number, app: string) {
  const db = await getDb();
  await db.runAsync('UPDATE transactions SET app = ? WHERE id = ? AND app IS NULL', app, id);
}

export interface AppHint {
  ref: string;
  app: string;
  amount: number;
  direction: Direction;
  merchant: string | null;
  date: number;
  channel?: TxnMessage['channel'];
  sender?: string | null;
  raw?: string | null;
}

/** Tie a hint to its transaction, and list the notification / receipt among its messages. */
async function linkHint(db: SQLite.SQLiteDatabase, h: AppHint, txnId: number) {
  await db.runAsync('UPDATE app_hints SET txn_id = ? WHERE ref = ?', txnId, h.ref);
  await db.runAsync(
    `INSERT OR IGNORE INTO txn_sources (ref, txn_id, channel, role, sender, raw, date, amount, direction)
     VALUES (?, ?, ?, 'app', ?, ?, ?, ?, ?)`,
    h.ref, txnId, h.channel ?? 'notification', h.sender ?? h.app, h.raw ?? null, h.date, h.amount, h.direction,
  );
}

/**
 * Record that a payment app reported this payment, and tag the matching transaction
 * (same amount and direction, closest in time) if it is already here. Returns true when a
 * transaction was tagged.
 */
export async function addAppHint(h: AppHint): Promise<boolean> {
  const db = await getDb();
  const r = await db.runAsync(
    `INSERT OR IGNORE INTO app_hints (ref, app, amount, direction, merchant, date, channel, sender, raw)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    h.ref, h.app, h.amount, h.direction, h.merchant, h.date, h.channel ?? 'notification', h.sender ?? null, h.raw ?? null,
  );
  if (!r.changes) return false;
  await db.runAsync('DELETE FROM app_hints WHERE date < ?', Date.now() - 60 * 24 * 60 * 60 * 1000);
  const t = await db.getFirstAsync<{ id: number }>(
    `SELECT id FROM transactions WHERE app IS NULL AND ABS(amount - ?) < 0.01 AND direction = ? AND date BETWEEN ? AND ?
     ORDER BY ABS(date - ?) LIMIT 1`,
    h.amount, h.direction, h.date - HINT_WINDOW, h.date + HINT_WINDOW, h.date,
  );
  if (!t) return false;
  await db.withTransactionAsync(async () => {
    await db.runAsync(`UPDATE transactions SET app = ?, ${MERCHANT_FROM_HINT} WHERE id = ?`, h.app, h.merchant, t.id);
    await linkHint(db, h, t.id);
  });
  return true;
}

/** A new transaction picks up an app hint that arrived before it. Returns the app, if any. */
export async function applyAppHint(txnId: number, amount: number, direction: Direction, date: number): Promise<string | null> {
  const db = await getDb();
  const h = await db.getFirstAsync<AppHint>(
    `SELECT * FROM app_hints WHERE txn_id IS NULL AND ABS(amount - ?) < 0.01 AND direction = ? AND date BETWEEN ? AND ?
     ORDER BY ABS(date - ?) LIMIT 1`,
    amount, direction, date - HINT_WINDOW, date + HINT_WINDOW, date,
  );
  if (!h) return null;
  await db.withTransactionAsync(async () => {
    await db.runAsync(`UPDATE transactions SET app = ?, ${MERCHANT_FROM_HINT} WHERE id = ? AND app IS NULL`, h.app, h.merchant, txnId);
    await linkHint(db, h, txnId);
  });
  return h.app;
}

/** Imported transactions without an app, for re-reading their original message. */
export async function transactionsMissingApp(): Promise<{ id: number; raw: string }[]> {
  const db = await getDb();
  return db.getAllAsync("SELECT id, raw FROM transactions WHERE app IS NULL AND raw IS NOT NULL AND source != 'manual'");
}

export interface Totals { income: number; expense: number }

export async function totals(f: TxnFilter): Promise<Totals> {
  const db = await getDb();
  const { sql, params } = buildWhere(f, true);
  const r = await db.getFirstAsync<{ income: number | null; expense: number | null }>(
    `${LINES} SELECT
       SUM(CASE WHEN t.direction='credit' THEN t.amount ELSE 0 END) AS income,
       SUM(CASE WHEN t.direction='debit' THEN t.amount ELSE 0 END) AS expense
     FROM t LEFT JOIN categories c ON c.name = t.category
     ${sql ? sql + ' AND' : 'WHERE'} ${countedSql(f)}`,
    ...params,
  );
  return { income: r?.income ?? 0, expense: r?.expense ?? 0 };
}

export async function categoryBreakdown(f: TxnFilter): Promise<{ category: string; icon: string | null; total: number; n: number }[]> {
  const db = await getDb();
  const { sql, params } = buildWhere({ ...f, direction: 'debit' }, true);
  return db.getAllAsync(
    `${LINES} SELECT t.category AS category, c.icon AS icon, SUM(t.amount) AS total, COUNT(*) AS n
     FROM t LEFT JOIN categories c ON c.name = t.category
     ${sql} AND ${countedSql(f)}
     GROUP BY t.category ORDER BY total DESC`,
    ...params,
  );
}

/** The biggest counted payments in a range. */
export async function biggestExpenses(f: TxnFilter, limit = 1): Promise<{ id: number; merchant: string | null; category: string; amount: number; date: number }[]> {
  const db = await getDb();
  const { sql, params } = buildWhere({ ...f, direction: 'debit' }, true);
  return db.getAllAsync(
    `${LINES} SELECT t.id, t.merchant, t.txn_category AS category, SUM(t.amount) AS amount, t.date
     FROM t LEFT JOIN categories c ON c.name = t.category
     ${sql} AND ${countedSql(f)} GROUP BY t.id ORDER BY amount DESC LIMIT ?`,
    ...params, limit,
  );
}

/** Debit transactions with a merchant since `from`, oldest first, for finding repeat payments. */
export async function merchantDebits(from: number): Promise<{ id: number; merchant: string; amount: number; date: number; category: string }[]> {
  const db = await getDb();
  return db.getAllAsync(
    `SELECT t.id, t.merchant, t.amount, t.date, t.category FROM transactions t LEFT JOIN categories c ON c.name = t.category
     WHERE t.direction = 'debit' AND t.merchant IS NOT NULL AND t.date >= ? AND t.excluded = 0 AND COALESCE(c.kind, '') != 'transfer'
     ORDER BY t.date`,
    from,
  );
}

export async function monthlyExpense(accountId: number | null, months: number, includeTransfers = false): Promise<{ year: number; month: number; expense: number; income: number }[]> {
  const now = new Date();
  const out: { year: number; month: number; expense: number; income: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const from = d.getTime();
    const to = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
    const t = await totals({ accountId, from, to, includeTransfers });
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
  /** Absent in backups made before messages were kept per transaction. */
  txn_sources?: TxnMessage[];
  /** Absent in backups made before budgets, rules and splits. */
  budgets?: Budget[];
  category_rules?: CategoryRule[];
  txn_splits?: TxnSplit[];
}

/** Settings that are device-specific and should not travel in a backup. */
const LOCAL_ONLY_SETTINGS = ['lastSmsSync', 'lastGmailSync', 'gmailEmail', 'importFloor', 'autoBackupDir', 'lastAutoBackup', 'autoBackup'];

export async function dumpAll(): Promise<DbDump> {
  const db = await getDb();
  return {
    accounts: await db.getAllAsync<Account>('SELECT * FROM accounts'),
    transactions: await db.getAllAsync<Transaction>('SELECT * FROM transactions'),
    categories: await db.getAllAsync<Category>('SELECT * FROM categories'),
    emis: await db.getAllAsync<Emi>('SELECT * FROM emis'),
    txn_sources: await db.getAllAsync<TxnMessage>('SELECT * FROM txn_sources'),
    budgets: await db.getAllAsync<Budget>('SELECT * FROM budgets'),
    category_rules: await db.getAllAsync<CategoryRule>('SELECT * FROM category_rules'),
    txn_splits: await db.getAllAsync<TxnSplit>('SELECT * FROM txn_splits'),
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
  transactions: ['id', 'account_id', 'amount', 'direction', 'category', 'mode', 'merchant', 'app', 'remark', 'date', 'source', 'ref_id', 'raw', 'emi_id', 'excluded', 'tags', 'receipt', 'created_at'],
  categories: ['name', 'icon', 'kind', 'sort'],
  settings: ['key', 'value'],
  txn_sources: ['ref', 'txn_id', 'channel', 'role', 'sender', 'raw', 'date', 'amount', 'direction'],
  budgets: ['category', 'amount'],
  category_rules: ['merchant_key', 'category', 'merchant'],
  txn_splits: ['id', 'txn_id', 'category', 'amount'],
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
      await db.execAsync('DELETE FROM transactions; DELETE FROM emis; DELETE FROM accounts; DELETE FROM categories; DELETE FROM txn_sources; DELETE FROM budgets; DELETE FROM category_rules; DELETE FROM txn_splits;');
      await db.runAsync(`DELETE FROM settings WHERE key NOT IN (${LOCAL_ONLY_SETTINGS.map(() => '?').join(',')})`, ...LOCAL_ONLY_SETTINGS);
      for (const table of ['categories', 'settings', 'accounts', 'emis', 'transactions', 'txn_sources', 'budgets', 'category_rules', 'txn_splits'] as (keyof DbDump)[]) {
        for (const r of (d[table] ?? []) as object[]) {
          await insertRow(db, table, pick(r, COLUMNS[table]), 'OR REPLACE');
          if (table === 'transactions') added++;
        }
      }
      await db.execAsync(BACKFILL_SOURCES);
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

    const txnMap = new Map<number, number>();
    for (const t of d.transactions ?? []) {
      const accountId = t.account_id != null ? accMap.get(t.account_id) ?? null : null;
      const dup = t.ref_id
        ? await db.getFirstAsync<{ id: number }>('SELECT id FROM transactions WHERE ref_id = ?', t.ref_id)
        : await db.getFirstAsync<{ id: number }>(
            'SELECT id FROM transactions WHERE amount = ? AND date = ? AND direction = ? AND account_id IS ?',
            t.amount, t.date, t.direction, accountId,
          );
      if (dup) {
        txnMap.set(t.id, dup.id);
        continue;
      }
      const { id: _id, ...rest } = pick(t, COLUMNS.transactions) as any;
      rest.account_id = accountId;
      rest.emi_id = t.emi_id != null ? emiMap.get(t.emi_id) ?? null : null;
      const r = await insertRow(db, 'transactions', rest, 'OR IGNORE');
      if (r.changes) txnMap.set(t.id, r.lastInsertRowId);
      added++;
    }

    for (const s of d.txn_sources ?? []) {
      const txnId = s.txn_id != null ? txnMap.get(s.txn_id) : null;
      if (txnId === undefined) continue;
      await insertRow(db, 'txn_sources', { ...pick(s, COLUMNS.txn_sources), txn_id: txnId }, 'OR IGNORE');
    }
    // Parts of transactions that were added just now (not ones that were already here).
    const split = new Set((await db.getAllAsync<{ txn_id: number }>('SELECT DISTINCT txn_id FROM txn_splits')).map((r) => r.txn_id));
    for (const x of d.txn_splits ?? []) {
      const txnId = txnMap.get(x.txn_id);
      if (txnId == null || split.has(txnId)) continue;
      await db.runAsync('INSERT INTO txn_splits (txn_id, category, amount) VALUES (?, ?, ?)', txnId, x.category, x.amount);
    }
    for (const b of d.budgets ?? []) await insertRow(db, 'budgets', pick(b, COLUMNS.budgets), 'OR IGNORE');
    for (const r of d.category_rules ?? []) await insertRow(db, 'category_rules', pick(r, COLUMNS.category_rules), 'OR IGNORE');
    await db.execAsync(BACKFILL_SOURCES);
  });
  return { added };
}

/** Messages dated before this (ms) are never imported: set when data is cleared, so old SMS/emails stay gone. */
export async function getImportFloor(): Promise<number> {
  return Number(await getSetting('importFloor')) || 0;
}

/** Start importing afresh from now: older messages are skipped and sync cursors resume from here. */
async function startImportFromNow(db: SQLite.SQLiteDatabase) {
  const now = String(Date.now());
  for (const key of ['importFloor', 'lastSmsSync', 'lastGmailSync']) {
    await db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, now);
  }
}

/** Erase transactions (and the messages behind them) but keep accounts, EMIs and settings. */
export async function clearTransactions() {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.execAsync('DELETE FROM transactions; DELETE FROM ignored_refs; DELETE FROM app_hints; DELETE FROM txn_sources; DELETE FROM txn_splits;');
    await startImportFromNow(db);
  });
}

export async function wipeAll() {
  const db = await getDb();
  await db.withTransactionAsync(async () => {
    await db.execAsync('DELETE FROM transactions; DELETE FROM emis; DELETE FROM accounts; DELETE FROM ignored_refs; DELETE FROM app_hints; DELETE FROM txn_sources; DELETE FROM txn_splits; DELETE FROM budgets; DELETE FROM category_rules;');
    await startImportFromNow(db);
  });
}
