import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { getAccount, getDb, listCategories, listTransactions, type TxnWithAccount } from '../db/database';
import { ACCOUNT_TYPE_LABEL, type Account } from '../types';
import { fmtDate, fmtDateTime, money } from '../utils/format';

/** A statement period: `from` inclusive, `to` exclusive (both local-time ms). */
export interface StatementRange {
  from: number;
  to: number;
  accountId: number | null;
}

export interface Statement {
  range: StatementRange;
  account: Account | null;
  /** Oldest first, like a bank statement. */
  rows: (TxnWithAccount & { balance: number | null })[];
  moneyIn: number;
  moneyOut: number;
  /** Only for a single account: balance (or card outstanding) before the first and after the last day. */
  opening: number | null;
  closing: number | null;
  /** Spending (non-excluded, non-transfer debits) per category, largest first. */
  byCategory: { category: string; total: number }[];
}

const isCard = (a: Account | null) => a?.type === 'credit_card';

/** Balance effect of one transaction. A card tracks what is owed, so spending raises it. */
const effect = (a: Account | null, t: { direction: string; amount: number }) =>
  (t.direction === 'credit' ? 1 : -1) * (isCard(a) ? -1 : 1) * t.amount;

export async function buildStatement(range: StatementRange): Promise<Statement> {
  const { from, to, accountId } = range;
  const [account, desc, cats] = await Promise.all([
    accountId != null ? getAccount(accountId) : Promise.resolve(null),
    listTransactions({ accountId, from, to, limit: 1_000_000 }),
    listCategories(),
  ]);
  const transfer = new Set(cats.filter((c) => c.kind === 'transfer').map((c) => c.name));
  const txns = desc.slice().reverse();

  // One account: every row moves its balance, so every row counts. All accounts:
  // leave out excluded rows (self transfers, card bills) so money isn't counted twice.
  const counts = (t: TxnWithAccount) => account != null || !t.excluded;

  let opening: number | null = null;
  if (account) {
    const db = await getDb();
    const r = await db.getFirstAsync<{ c: number | null; d: number | null }>(
      `SELECT SUM(CASE WHEN direction='credit' THEN amount ELSE 0 END) AS c,
              SUM(CASE WHEN direction='debit' THEN amount ELSE 0 END) AS d
       FROM transactions WHERE account_id = ? AND date < ?`,
      account.id, from,
    );
    opening = account.opening_balance + effect(account, { direction: 'credit', amount: r?.c ?? 0 }) + effect(account, { direction: 'debit', amount: r?.d ?? 0 });
  }

  let running = opening;
  let moneyIn = 0;
  let moneyOut = 0;
  const spend = new Map<string, number>();
  const rows = txns.map((t) => {
    if (running != null) running += effect(account, t);
    if (counts(t)) {
      if (t.direction === 'credit') moneyIn += t.amount;
      else moneyOut += t.amount;
    }
    if (t.direction === 'debit' && !t.excluded && !transfer.has(t.category)) spend.set(t.category, (spend.get(t.category) ?? 0) + t.amount);
    return { ...t, balance: running };
  });

  return {
    range,
    account,
    rows,
    moneyIn,
    moneyOut,
    opening,
    closing: running,
    byCategory: [...spend].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total),
  };
}

// ---------------------------------------------------------------- files

const p2 = (n: number) => n.toString().padStart(2, '0');
const ymd = (ms: number) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
};
const lastDay = (s: Statement) => s.range.to - 1;

function fileName(s: Statement, ext: string) {
  const who = s.account ? s.account.name.replace(/[^\w-]+/g, '_').replace(/^_|_$/g, '') : 'all';
  return `statement-${who}-${ymd(s.range.from)}-to-${ymd(lastDay(s))}.${ext}`;
}

async function share(file: File, mimeType: string) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this device.');
  await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: 'Save statement', UTI: mimeType === 'application/pdf' ? 'com.adobe.pdf' : 'public.comma-separated-values-text' });
}

function freshFile(name: string) {
  const f = new File(Paths.cache, name);
  if (f.exists) f.delete();
  return f;
}

function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function exportStatementCsv(s: Statement) {
  const withBalance = s.opening != null;
  const header = ['Date', 'Time', 'Account', 'Description', 'Category', 'Mode', 'App', 'Remark', 'Debit', 'Credit', ...(withBalance ? ['Balance'] : []), 'Excluded'];
  const lines = [header.join(',')];
  for (const t of s.rows) {
    const d = new Date(t.date);
    lines.push(
      [
        ymd(t.date),
        `${p2(d.getHours())}:${p2(d.getMinutes())}`,
        t.account_name,
        t.merchant,
        t.category,
        t.mode,
        t.app,
        t.remark,
        t.direction === 'debit' ? t.amount : '',
        t.direction === 'credit' ? t.amount : '',
        ...(withBalance ? [t.balance == null ? '' : Math.round(t.balance * 100) / 100] : []),
        t.excluded ? 'yes' : '',
      ]
        .map(csvCell)
        .join(','),
    );
  }
  const f = freshFile(fileName(s, 'csv'));
  f.create();
  // A BOM makes Excel read ₹ and non-English merchant names correctly.
  f.write('﻿' + lines.join('\n'));
  await share(f, 'text/csv');
}

export async function exportStatementPdf(s: Statement) {
  // A4 at 72 PPI
  const { uri } = await Print.printToFileAsync({ html: statementHtml(s), width: 595, height: 842 });
  const f = freshFile(fileName(s, 'pdf'));
  await new File(uri).move(f);
  await share(f, 'application/pdf');
}

// ---------------------------------------------------------------- HTML

const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]!);

const amt = (n: number) => esc(money(n));

function statementHtml(s: Statement): string {
  const a = s.account;
  const card = isCard(a);
  const withBalance = s.opening != null;
  const title = a ? a.name : 'All accounts';
  const subtitle = a ? [ACCOUNT_TYPE_LABEL[a.type], a.bank, a.last4 ? `•••• ${a.last4.split(',')[0]}` : null].filter(Boolean).join(' · ') : 'Combined statement';
  const balLabel = card ? 'Outstanding' : 'Balance';

  const summary = [
    withBalance ? [`Opening ${balLabel.toLowerCase()}`, amt(s.opening!)] : null,
    ['Money in', `<span class="cr">${amt(s.moneyIn)}</span>`],
    ['Money out', `<span class="dr">${amt(s.moneyOut)}</span>`],
    withBalance ? [`Closing ${balLabel.toLowerCase()}`, amt(s.closing!)] : ['Net', amt(s.moneyIn - s.moneyOut)],
  ]
    .filter((x): x is string[] => !!x)
    .map(([k, v]) => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div></div>`)
    .join('');

  const spent = s.byCategory.reduce((x, y) => x + y.total, 0);
  const cats = s.byCategory.length
    ? `<h2>Spending by category</h2>
       <table class="cats"><tbody>${s.byCategory
         .map((c) => `<tr><td>${esc(c.category)}</td><td class="num">${amt(c.total)}</td><td class="num muted">${Math.round((c.total / spent) * 100)}%</td></tr>`)
         .join('')}</tbody></table>`
    : '';

  const rows = s.rows
    .map((t) => {
      const desc = esc(t.merchant || t.category) + (t.remark ? `<div class="muted">${esc(t.remark)}</div>` : '');
      const meta = [t.category, t.mode, t.app, a ? null : t.account_name].filter(Boolean).map(esc).join(' · ');
      return `<tr class="${t.excluded ? 'ex' : ''}">
        <td class="date">${esc(fmtDate(t.date))}</td>
        <td>${desc}<div class="meta">${meta}${t.excluded ? ' · excluded' : ''}</div></td>
        <td class="num dr">${t.direction === 'debit' ? amt(t.amount) : ''}</td>
        <td class="num cr">${t.direction === 'credit' ? amt(t.amount) : ''}</td>
        ${withBalance ? `<td class="num">${t.balance == null ? '' : amt(t.balance)}</td>` : ''}
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html><html><head><meta charset="utf-8">
<style>
  @page { margin: 28px; }
  * { box-sizing: border-box; }
  body { font-family: -apple-system, Roboto, 'Segoe UI', sans-serif; color: #1c1b1f; font-size: 10.5px; margin: 0; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #1c1b1f; padding-bottom: 10px; }
  h1 { font-size: 20px; margin: 0 0 2px; }
  h2 { font-size: 12px; margin: 18px 0 6px; text-transform: uppercase; letter-spacing: .06em; color: #49454f; }
  .muted, .meta { color: #6b6670; }
  .meta { font-size: 9px; margin-top: 2px; }
  .period { text-align: right; }
  .period b { font-size: 12px; }
  .tiles { display: flex; gap: 8px; margin-top: 14px; }
  .tile { flex: 1; border: 1px solid #ddd8e0; border-radius: 8px; padding: 8px 10px; }
  .tile .k { color: #6b6670; font-size: 9px; text-transform: uppercase; letter-spacing: .05em; }
  .tile .v { font-size: 14px; font-weight: 600; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; }
  th { text-align: left; font-size: 9px; text-transform: uppercase; letter-spacing: .05em; color: #49454f; border-bottom: 1px solid #1c1b1f; padding: 6px 6px; }
  td { padding: 6px; border-bottom: 1px solid #ece8ee; vertical-align: top; }
  .num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  th.num { text-align: right; }
  .date { white-space: nowrap; width: 72px; }
  .dr { color: #b3261e; }
  .cr { color: #1b7f3b; }
  tr.ex td { color: #8c8790; }
  .cats { width: 60%; }
  .cats td { padding: 4px 6px; }
  footer { margin-top: 16px; color: #8c8790; font-size: 8.5px; }
</style></head><body>
<header>
  <div><h1>${esc(title)}</h1><div class="muted">${esc(subtitle)}</div></div>
  <div class="period"><div class="muted">Statement period</div><b>${esc(fmtDate(s.range.from))} – ${esc(fmtDate(lastDay(s)))}</b></div>
</header>
<div class="tiles">${summary}</div>
${cats}
<h2>Transactions (${s.rows.length})</h2>
${
  s.rows.length
    ? `<table><thead><tr><th>Date</th><th>Description</th><th class="num">Debit</th><th class="num">Credit</th>${withBalance ? `<th class="num">${balLabel}</th>` : ''}</tr></thead><tbody>${rows}</tbody></table>`
    : '<p class="muted">No transactions in this period.</p>'
}
<footer>${
    a
      ? `${balLabel} is worked out from the opening balance set in the app and the transactions recorded in it, so it can differ from your bank's figure.`
      : 'Excluded transactions (self transfers, card bill payments) are listed in grey and left out of the totals.'
  } Generated ${esc(fmtDateTime(Date.now()))}.</footer>
</body></html>`;
}
