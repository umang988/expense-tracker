import {
  addAccountNumber,
  addAppHint,
  addLenderReceipt,
  addTxnSource,
  applyAppHint,
  claimLenderReceipts,
  findNearDuplicate,
  getDb,
  getSetting,
  splitLast4,
  matchEmi,
  refExists,
  saveAccount,
  saveTransaction,
  setTransactionApp,
  updateAccountBalanceSnapshot,
} from '../db/database';
import type { Account, TxnSource } from '../types';
import { hash } from '../utils/format';
import {
  appForEmailSender,
  isLikelyBankSender,
  mentionsDebitCard,
  parseLenderReceipt,
  parseMessage,
  type ParsedTxn,
} from './parser';

export interface IncomingMessage {
  sender: string;
  body: string;
  date: number;
  source: Exclude<TxnSource, 'manual'>;
  /** Stable id from the source (Gmail message id). SMS use a content hash instead. */
  sourceId?: string;
}

export function refIdFor(msg: IncomingMessage): string {
  if (msg.source === 'email' && msg.sourceId) return `email:${msg.sourceId}`;
  // Content hash so the same SMS seen live and later in the inbox maps to one key.
  const sender = msg.sender.replace(/^[A-Z]{2}-/i, '').replace(/-[A-Z]$/i, '').toUpperCase();
  return `sms:${sender}:${hash(msg.body.replace(/\s+/g, ' ').trim())}`;
}

async function resolveAccount(p: ParsedTxn): Promise<number | null> {
  const db = await getDb();
  const accounts = await db.getAllAsync<Account>('SELECT * FROM accounts WHERE archived = 0');

  if (p.last4) {
    const byLast4 = accounts.filter((a) => splitLast4(a.last4).includes(p.last4!));
    if (byLast4.length === 1) return byLast4[0].id;
    if (byLast4.length > 1) {
      const narrowed = byLast4.find((a) => (p.isCreditCard ? a.type === 'credit_card' : a.type !== 'credit_card'));
      return (narrowed ?? byLast4[0]).id;
    }
  }

  // A debit card has its own number, different from the account it draws from. Link it to the
  // bank's account and remember the card number there, so later card alerts match directly.
  if (p.isDebitCard && p.last4 && p.bank) {
    const bankAccounts = accounts.filter((a) => a.bank === p.bank && a.type === 'bank');
    if (bankAccounts.length === 1) {
      await addAccountNumber(bankAccounts[0].id, p.last4);
      return bankAccounts[0].id;
    }
    // Several accounts at this bank: we can't tell which one the card belongs to. Leave it
    // unassigned instead of inventing a new account; once the user merges or edits, it sticks.
    if (bankAccounts.length > 1) return null;
  }

  if (p.bank) {
    const wantType = p.isCreditCard ? 'credit_card' : 'bank';
    const sameBank = accounts.filter((a) => a.bank === p.bank && a.type === wantType);
    // Only guess when there's exactly one candidate, otherwise leave it for the user.
    if (sameBank.length === 1 && !p.last4) return sameBank[0].id;
  }

  const autoCreate = (await getSetting('autoCreateAccounts')) !== '0';
  if (autoCreate && p.bank && p.last4) {
    const type = p.isCreditCard ? 'credit_card' : 'bank';
    return saveAccount({
      name: `${p.bank} ${type === 'credit_card' ? 'Card' : 'A/c'} ••${p.last4}`,
      type,
      bank: p.bank,
      last4: p.last4,
      color: null,
      opening_balance: 0,
      credit_limit: null,
      billing_day: null,
      due_day: null,
    });
  }
  return null;
}

/** The user's own UPI IDs from Settings ("Your UPI IDs"), comma or space separated. */
export async function getMyVpas(): Promise<string[]> {
  return ((await getSetting('myUpiIds')) ?? '').split(/[\s,;]+/).filter((v) => v.includes('@'));
}

// SMS sync, Gmail sync, the live SMS listener and the background task can all run at once.
// Ingesting two messages in parallel lets both see "no account ••1234" and both create one, so
// messages go through strictly one at a time.
let queue: Promise<unknown> = Promise.resolve();

/** Parse one message and store it as a transaction. Returns true when something new was added. */
export function ingestMessage(msg: IncomingMessage): Promise<boolean> {
  const run = queue.then(() => ingestOne(msg));
  queue = run.catch(() => {});
  return run;
}

async function ingestOne(msg: IncomingMessage): Promise<boolean> {
  if (msg.source === 'sms' && !isLikelyBankSender(msg.sender)) return false;
  const refId = refIdFor(msg);
  if (await refExists(refId)) return false;

  const raw = msg.body.slice(0, 2000);
  const p = parseMessage(msg.body, msg.sender, { myVpas: await getMyVpas() });
  if (!p) {
    // A lender's "EMI received" isn't a transaction; it goes with the bank's debit for that EMI.
    const receipt = parseLenderReceipt(msg.body);
    if (receipt) await addLenderReceipt({ ref: refId, channel: msg.source, sender: msg.sender, raw, date: msg.date, ...receipt });
    return false;
  }

  // A payment app's receipt email only says which app paid; the bank alert is the record.
  const receiptApp = msg.source === 'email' ? appForEmailSender(msg.sender) : null;
  if (receiptApp) {
    await addAppHint({
      ref: refId, app: receiptApp, amount: p.amount, direction: p.direction, merchant: p.merchant, date: msg.date,
      channel: 'email', sender: msg.sender, raw,
    });
    return false;
  }

  const accountId = await resolveAccount(p);

  const dup = await findNearDuplicate(p.amount, p.direction, accountId, msg.date, msg.source);
  if (dup) {
    // The same payment seen again (SMS + email): keep what this copy adds, and the copy itself.
    if (p.app) await setTransactionApp(dup, p.app);
    await addTxnSource({
      ref: refId, txn_id: dup, channel: msg.source, role: 'copy', sender: msg.sender, raw, date: msg.date,
      amount: p.amount, direction: p.direction,
    });
    return false;
  }

  const emiId = p.direction === 'debit' && (p.category === 'EMI' || p.mode === 'Auto-debit') ? await matchEmi(p.amount) : null;

  const txnId = await saveTransaction({
    account_id: accountId,
    amount: p.amount,
    direction: p.direction,
    category: emiId ? 'EMI' : p.category,
    mode: p.mode,
    merchant: p.merchant,
    app: p.app,
    remark: null,
    date: msg.date,
    source: msg.source,
    ref_id: refId,
    raw,
    emi_id: emiId,
    excluded: p.excluded ? 1 : 0,
  });

  await addTxnSource({
    ref: refId, txn_id: txnId, channel: msg.source, role: 'record', sender: msg.sender, raw, date: msg.date,
    amount: p.amount, direction: p.direction,
  });
  if (p.direction === 'debit') await claimLenderReceipts(txnId, p.amount, p.direction, msg.date);
  if (!p.app) await applyAppHint(txnId, p.amount, p.direction, msg.date);
  if (accountId && p.balance != null) await updateAccountBalanceSnapshot(accountId, p.balance, msg.date);
  return true;
}

export async function ingestMany(msgs: IncomingMessage[]): Promise<number> {
  // Oldest first, so balance snapshots and auto-created accounts follow real order. Debit card
  // alerts go after the rest: they can only join their bank account once that account exists.
  const card = (m: IncomingMessage) => (mentionsDebitCard(m.body) ? 1 : 0);
  const sorted = [...msgs].sort((a, b) => card(a) - card(b) || a.date - b.date);
  let added = 0;
  for (const m of sorted) {
    try {
      if (await ingestMessage(m)) added++;
    } catch (e) {
      console.warn('ingest failed', e);
    }
  }
  return added;
}
