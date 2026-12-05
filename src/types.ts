export type AccountType = 'bank' | 'credit_card' | 'cash' | 'wallet';
export type Direction = 'debit' | 'credit';
export type TxnSource = 'manual' | 'sms' | 'email';
export type CategoryKind = 'expense' | 'income' | 'transfer';

export interface Account {
  id: number;
  name: string;
  type: AccountType;
  bank: string | null;
  last4: string | null;
  color: string | null;
  opening_balance: number;
  credit_limit: number | null;
  billing_day: number | null;
  due_day: number | null;
  /** Bank: last available balance seen in an SMS/email. Credit card: last available limit seen. */
  last_balance: number | null;
  last_balance_at: number | null;
  archived: number;
  created_at: number;
}

export interface Transaction {
  id: number;
  account_id: number | null;
  amount: number;
  direction: Direction;
  category: string;
  mode: string | null;
  merchant: string | null;
  /** UPI app used (Google Pay, PhonePe...), from the alert, the app's notification or the user. */
  app: string | null;
  remark: string | null;
  date: number;
  source: TxnSource;
  ref_id: string | null;
  raw: string | null;
  emi_id: number | null;
  /** 1 = ignore in income/expense totals (self transfers, card bill payments...) */
  excluded: number;
  /** Comma-separated, lower-case labels that cut across categories ("goa trip,work"). */
  tags: string | null;
  /** file:// URI of a receipt photo kept in the app's documents folder. */
  receipt: string | null;
  created_at: number;
}

/** One part of a split transaction. When a transaction has splits they cover its whole amount. */
export interface TxnSplit {
  id: number;
  txn_id: number;
  category: string;
  amount: number;
}

/** Monthly spending limit. category '*' is the limit for all spending together. */
export interface Budget {
  category: string;
  amount: number;
}

/** "Payments to this merchant always go in this category." */
export interface CategoryRule {
  merchant_key: string;
  category: string;
  /** The merchant name as the user saw it, for showing the rule. */
  merchant: string | null;
}

/**
 * A message that reported a transaction. One payment often arrives several times: the bank SMS,
 * the bank email, the UPI app's notification, the lender's receipt. All of them are kept.
 */
export interface TxnMessage {
  ref: string;
  /** null while a lender receipt waits for the bank debit it belongs to. */
  txn_id: number | null;
  channel: 'sms' | 'email' | 'notification';
  /** record: the message the transaction was made from. copy: the same alert again (SMS + email).
   *  app: a payment app's notification or receipt. receipt: the payee confirming it was paid. */
  role: 'record' | 'copy' | 'app' | 'receipt';
  sender: string | null;
  raw: string | null;
  date: number;
  amount: number | null;
  direction: Direction | null;
}

export interface Category {
  name: string;
  icon: string;
  kind: CategoryKind;
  sort: number;
}

export interface Emi {
  id: number;
  name: string;
  lender: string | null;
  account_id: number | null;
  principal: number | null;
  emi_amount: number;
  interest_rate: number | null;
  start_date: number;
  tenure_months: number;
  /** Installments already paid before tracking started in this app. */
  paid_before: number;
  active: number;
  notes: string | null;
  created_at: number;
}

export const PAYMENT_MODES = ['UPI', 'Card', 'NetBanking', 'NEFT', 'IMPS', 'ATM', 'Cash', 'Auto-debit', 'Other'];

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  bank: 'Bank account',
  credit_card: 'Credit card',
  cash: 'Cash',
  wallet: 'Wallet',
};
