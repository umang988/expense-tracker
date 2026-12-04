import type { Direction } from '../types';

/**
 * Heuristic parser for Indian bank / card transaction alerts (SMS and email).
 * It is deliberately conservative: if a message doesn't clearly describe a completed
 * debit or credit with an amount, it returns null rather than guessing.
 */

export interface ParsedTxn {
  amount: number;
  direction: Direction;
  last4: string | null;
  bank: string | null;
  isCreditCard: boolean;
  /** The last4 belongs to a debit card, which is linked to a bank account with a different number. */
  isDebitCard: boolean;
  merchant: string | null;
  mode: string | null;
  category: string;
  /** Available balance (bank) or available limit (card), when the message states one. */
  balance: number | null;
  excluded: boolean;
  /** UPI app the payment was made with, when the message names the user's own UPI ID. */
  app: string | null;
}

export interface ParseOptions {
  /** The user's own UPI IDs. A message mentioning one of them names the app for sure. */
  myVpas?: string[];
}

/**
 * UPI apps: Android package names (for notifications and the installed-app scan), the UPI ID
 * endings ("handles") each app gives its users, and the domains its receipt emails come from.
 * A handle only identifies the app on the *user's own* UPI ID: a shop's ID says which app the
 * shop uses, so findOwnVpa never looks at the other party's ID.
 */
export const UPI_APPS: { name: string; packages: string[]; handles: string[]; emails: string[] }[] = [
  { name: 'Google Pay', packages: ['com.google.android.apps.nbu.paisa.user'], handles: ['okicici', 'okhdfcbank', 'oksbi', 'okaxis'], emails: [] },
  { name: 'PhonePe', packages: ['com.phonepe.app'], handles: ['ybl', 'ibl', 'axl'], emails: ['phonepe.com'] },
  { name: 'Paytm', packages: ['net.one97.paytm'], handles: ['paytm', 'ptyes', 'ptaxis', 'pthdfc', 'ptsbi'], emails: ['paytm.com'] },
  { name: 'CRED', packages: ['com.dreamplug.androidapp'], handles: ['axisb'], emails: ['cred.club'] },
  { name: 'Amazon Pay', packages: ['in.amazon.mShop.android.shopping'], handles: ['apl', 'yapl', 'rapl'], emails: ['amazonpay.in'] },
  { name: 'WhatsApp', packages: ['com.whatsapp', 'com.whatsapp.w4b'], handles: ['waicici', 'wahdfcbank', 'waaxis', 'wasbi'], emails: [] },
  { name: 'BHIM', packages: ['in.org.npci.upiapp'], handles: ['upi'], emails: [] },
  { name: 'MobiKwik', packages: ['com.mobikwik_new'], handles: ['ikwik'], emails: ['mobikwik.com'] },
  { name: 'Navi', packages: ['com.naviapp'], handles: ['naviaxis'], emails: [] },
  { name: 'Jupiter', packages: ['money.jupiter'], handles: ['jupiteraxis'], emails: [] },
  { name: 'Fi', packages: ['com.epifi.paisa'], handles: ['fifederal'], emails: [] },
  { name: 'super.money', packages: ['money.super.payments'], handles: ['superyes'], emails: [] },
];

export function appForVpa(vpa: string): string | null {
  const handle = vpa.split('@')[1]?.toLowerCase();
  return (handle && UPI_APPS.find((a) => a.handles.includes(handle))?.name) || null;
}

export function appForPackage(pkg: string): string | null {
  return UPI_APPS.find((a) => a.packages.includes(pkg))?.name ?? null;
}

/** Receipt emails from a payment app (not its bank: paytmbank.com is not paytm.com). */
export function appForEmailSender(sender: string): string | null {
  const domain = /@([A-Za-z0-9.\-]+)/.exec(sender)?.[1]?.toLowerCase();
  if (!domain) return null;
  return UPI_APPS.find((a) => a.emails.some((d) => domain === d || domain.endsWith(`.${d}`)))?.name ?? null;
}

// Sender-ID fragments (e.g. "VM-HDFCBK-S") and email domains -> display name.
const BANKS: { name: string; sms: string[]; email: string[]; text: RegExp }[] = [
  { name: 'HDFC Bank', sms: ['HDFCBK', 'HDFCBN', 'HDFC'], email: ['hdfcbank'], text: /\bhdfc\b/i },
  { name: 'ICICI Bank', sms: ['ICICIB', 'ICICIT', 'ICICI'], email: ['icicibank'], text: /\bicici\b/i },
  { name: 'SBI', sms: ['SBIINB', 'SBIPSG', 'SBICRD', 'SBMSMS', 'CBSSBI', 'SBIUPI', 'ATMSBI', 'SBI'], email: ['sbi.co.in', 'sbicard'], text: /\b(sbi|state bank)\b/i },
  { name: 'Axis Bank', sms: ['AXISBK', 'AXISBN', 'AXIS'], email: ['axisbank'], text: /\baxis\b/i },
  { name: 'Kotak Bank', sms: ['KOTAKB', 'KOTAK'], email: ['kotak'], text: /\bkotak\b/i },
  { name: 'Yes Bank', sms: ['YESBNK', 'YESBK'], email: ['yesbank'], text: /\byes bank\b/i },
  { name: 'IDFC First', sms: ['IDFCFB', 'IDFCBK', 'IDFC'], email: ['idfcfirstbank', 'idfcbank'], text: /\bidfc\b/i },
  { name: 'IndusInd Bank', sms: ['INDUSB', 'INDUS'], email: ['indusind'], text: /\bindusind\b/i },
  { name: 'PNB', sms: ['PNBSMS', 'PNBBNK', 'PUNBNK'], email: ['pnb.co.in', 'pnb.bank'], text: /\b(pnb|punjab national)\b/i },
  { name: 'Bank of Baroda', sms: ['BOBTXN', 'BOBSMS', 'BARODA'], email: ['bankofbaroda'], text: /\b(bob|bank of baroda)\b/i },
  { name: 'Canara Bank', sms: ['CANBNK', 'CNRBNK'], email: ['canarabank'], text: /\bcanara\b/i },
  { name: 'Union Bank', sms: ['UNIONB', 'UBININ'], email: ['unionbankofindia'], text: /\bunion bank\b/i },
  { name: 'Bank of India', sms: ['BOIIND', 'BOISMS'], email: ['bankofindia'], text: /\bbank of india\b/i },
  { name: 'Federal Bank', sms: ['FEDBNK', 'FEDFIB'], email: ['federalbank'], text: /\bfederal bank\b/i },
  { name: 'RBL Bank', sms: ['RBLBNK', 'RBLCRD'], email: ['rblbank'], text: /\brbl\b/i },
  { name: 'AU Bank', sms: ['AUBANK', 'AUSFBL'], email: ['aubank'], text: /\bau (small finance )?bank\b/i },
  { name: 'Standard Chartered', sms: ['SCBANK', 'STANCB'], email: ['sc.com'], text: /\bstandard chartered\b/i },
  { name: 'American Express', sms: ['AMEXIN', 'AMEX'], email: ['americanexpress', 'aexp'], text: /\bamex|american express\b/i },
  { name: 'HSBC', sms: ['HSBCIN', 'HSBC'], email: ['hsbc'], text: /\bhsbc\b/i },
  { name: 'Citi', sms: ['CITIBK', 'CITI'], email: ['citi'], text: /\bciti(bank)?\b/i },
  { name: 'OneCard', sms: ['ONECRD', 'ONECARD'], email: ['getonecard'], text: /\bonecard\b/i },
  { name: 'Paytm Payments Bank', sms: ['PAYTMB', 'PYTMBK'], email: ['paytmbank'], text: /\bpaytm payments bank\b/i },
  { name: 'Airtel Payments Bank', sms: ['AIRBNK', 'AIRTBK'], email: ['airtelbank'], text: /\bairtel payments bank\b/i },
];

export function detectBank(sender: string, text: string): string | null {
  const s = sender.toUpperCase();
  const isEmail = s.includes('@');
  for (const b of BANKS) {
    if (isEmail ? b.email.some((d) => s.includes(d.toUpperCase())) : b.sms.some((code) => s.includes(code))) return b.name;
  }
  for (const b of BANKS) if (b.text.test(text)) return b.name;
  return null;
}

/** Bank SMS come from alphanumeric sender IDs (AX-HDFCBK). Plain phone numbers are people. */
export function isLikelyBankSender(sender: string): boolean {
  const s = sender.replace(/[\s+\-]/g, '');
  if (s.includes('@')) return true;
  return /[A-Za-z]/.test(s);
}

const REJECT: RegExp[] = [
  /\bOTP\b|one[\s-]?time[\s-]?password|verification code|\bcode is\b/i,
  /\b(failed|declined|unsuccessful|could not be processed|has been blocked|not been processed)\b/i,
  /\b(will be (debited|deducted|charged)|to be debited|is due|due (date|on|by)|min(imum)?\.? ?(amt|amount)? due|total (amt|amount) due|statement (is |has been )?generated|bill (is )?generated|payment reminder|overdue)\b/i,
  /\b(has requested|requested (money|rs|inr|₹)|collect request|payment request|request of)\b/i,
  /\b(pre-?approved|you are eligible|apply now|offer|congratulations|reward points? (balance|worth))\b/i,
  /\bmandate\b.*\b(created|registered|set up|setup)\b/i,
];

// A lender's receipt ("EMI of Rs X received towards loan account ..."): the bank's debit alert is
// the record of this payment, and the receipt names no account of ours. parseLenderReceipt reads it.
const LENDER_RECEIPT = /\b(emi|instal?ment|repayment)\b.{0,60}\breceived\b|\breceived\b.{0,60}\b(towards|for|against)\b.{0,40}\bloan\b/i;

/** A lender confirming it got a loan payment: never a transaction, but it belongs to the bank's debit. */
export function parseLenderReceipt(rawText: string): { amount: number; direction: Direction } | null {
  const text = rawText.replace(/\s+/g, ' ').trim();
  if (!LENDER_RECEIPT.test(text) || REJECT.some((r) => r.test(text))) return null;
  AMOUNT_RE.lastIndex = 0;
  const m = AMOUNT_RE.exec(text);
  const amount = m ? cleanAmount(m[1]) : NaN;
  return Number.isFinite(amount) && amount > 0 ? { amount, direction: 'debit' } : null;
}

const AMOUNT_RE = /(?:rs\.?|inr|₹|rupees)\s*:?\s*([0-9]+(?:,[0-9]{2,3})*(?:\.[0-9]{1,2})?)/gi;
const BALANCE_CONTEXT = /(bal(ance)?|avl|avail(able)?|limit|outstanding|o\/s)[^0-9]{0,20}$/i;

const DEBIT_RE = /\b(debited|debit(?:ed)? (?:by|for|of|with)|spent|paid|payment of|withdrawn|withdrawal|purchase|sent|transferred to|trf to|txn of|deducted|charged|used (at|for)|for using|thank you for using|transaction of|dr\.?)\b/i;
const CREDIT_RE = /\b(credited|credit(?!\s*card)(?:ed)? (?:by|of|with)|received|deposited|refund(ed)?|reversed|reversal|cashback|cr\.?)\b/i;

function cleanAmount(s: string): number {
  return parseFloat(s.replace(/,/g, ''));
}

function firstIndex(re: RegExp, text: string): number {
  const m = re.exec(text);
  return m ? m.index : -1;
}

function findLast4(text: string): string | null {
  const patterns = [
    /(?:a\/c|acct|account|ac|card|a\/c no\.?)\s*(?:no\.?|number|num)?\s*(?:ending(?: with| in)?)?\s*[:\-]?\s*(?:[x*•.]+\s*)?(\d{3,6})\b/i,
    /\b[x*•]{2,}\s?(\d{3,6})\b/i,
    /ending\s*(?:with|in)?\s*[x*]*(\d{4})\b/i,
  ];
  for (const p of patterns) {
    const m = p.exec(text);
    if (m) return m[1].slice(-4);
  }
  return null;
}

const MERCHANT_STOP = /^(your|a\/c|ac|acct|account|card|the|rs|inr|bank|you|upi|imps|neft|nach|ecs|emi|on|via|ref)\b/i;

function tidyMerchant(m: string | undefined): string | null {
  if (!m) return null;
  let s = m.replace(/\s+/g, ' ').replace(/[.,;:\-*]+$/, '').trim();
  if (s.length < 2 || MERCHANT_STOP.test(s) || /^\d+$/.test(s)) return null;
  if (s.length > 40) s = s.slice(0, 40).trim();
  // UPI handles: show "swiggy" for "swiggy@icici" but keep phone-like handles intact
  return s;
}

function findMerchant(text: string, direction: Direction): string | null {
  const end = String.raw`(?=\s+(?:on|via|ref|txn|using|for|dated|avl|avail|from|upi|w\.e\.f|at|umrn|mandate|successful(?:ly)?)\b|[.,;(]|\s*$)`;
  const name = String.raw`([A-Za-z0-9][A-Za-z0-9 &'._\-\/*@]{1,45}?)`;
  const vpa = String.raw`([A-Za-z0-9._\-]+@[A-Za-z][A-Za-z0-9.\-]+)`;
  const patterns: RegExp[] =
    direction === 'debit'
      ? [
          new RegExp(String.raw`\bat\s+${name}${end}`, 'i'),
          new RegExp(String.raw`(?:to|towards)\s+(?:vpa\s+)?${vpa}`, 'i'),
          new RegExp(String.raw`(?:paid to|sent to|trf to|transfer(?:red)? to|to)\s+${name}${end}`, 'i'),
          new RegExp(String.raw`\btowards\s+${name}${end}`, 'i'),
          new RegExp(String.raw`\binfo[:\s-]+${name}${end}`, 'i'),
          new RegExp(String.raw`\bfor\s+${name}${end}`, 'i'),
        ]
      : [
          new RegExp(String.raw`(?:from|by)\s+(?:vpa\s+)?${vpa}`, 'i'),
          new RegExp(String.raw`(?:from|by)\s+${name}${end}`, 'i'),
          new RegExp(String.raw`\binfo[:\s-]+${name}${end}`, 'i'),
        ];
  for (const p of patterns) {
    const g = new RegExp(p.source, 'gi');
    for (const m of text.matchAll(g)) {
      const t = tidyMerchant(m[1]);
      if (t) return t;
    }
  }
  return null;
}

// A UPI ID's handle is a single word (ybl, okicici). "care@hdfcbank.net" is an email address.
const VPA = String.raw`([A-Za-z0-9._\-]+@[A-Za-z0-9]+)(?![A-Za-z0-9]|\.[A-Za-z])`;

/**
 * The user's own UPI ID in an alert, never the other party's. Either it is one the user listed,
 * or its position says so: a debit is "from" our ID (the payee follows "to"), a credit lands
 * "to/in your VPA" (the payer follows "from").
 */
function findOwnVpa(text: string, direction: Direction, merchant: string | null, myVpas: string[]): string | null {
  const mine = new Set(myVpas.map((v) => v.trim().toLowerCase()).filter(Boolean));
  if (mine.size) {
    for (const m of text.matchAll(new RegExp(VPA, 'g'))) {
      if (mine.has(m[1].toLowerCase())) return m[1];
    }
  }
  const idWord = String.raw`(?:upi\s*id|vpa|upi)`;
  const patterns =
    direction === 'debit'
      ? [
          new RegExp(String.raw`\b(?:from|by)\s+(?:your\s+)?(?:${idWord}\s*[:\-]?\s*)?${VPA}`, 'i'),
          new RegExp(String.raw`\byour\s+${idWord}\s*[:\-]?\s*${VPA}`, 'i'),
        ]
      : [
          new RegExp(String.raw`\b(?:to|in|into|on)\s+(?:your\s+)?${idWord}\s*[:\-]?\s*${VPA}`, 'i'),
          new RegExp(String.raw`\byour\s+${idWord}\s*[:\-]?\s*${VPA}`, 'i'),
        ];
  for (const p of patterns) {
    const m = p.exec(text);
    if (m && m[1].toLowerCase() !== merchant?.toLowerCase()) return m[1];
  }
  return null;
}

function detectMode(text: string): string | null {
  if (/\b(upi|vpa)\b/i.test(text)) return 'UPI';
  if (/\batm\b|cash withdrawal|withdrawn/i.test(text)) return 'ATM';
  if (/\bneft\b/i.test(text)) return 'NEFT';
  if (/\bimps\b/i.test(text)) return 'IMPS';
  if (/\brtgs\b/i.test(text)) return 'NetBanking';
  if (/\b(nach|ecs|umrn|auto[\s-]?debit|si\b|standing instruction|e-?mandate)/i.test(text)) return 'Auto-debit';
  if (/net ?banking|\bnetbanking\b/i.test(text)) return 'NetBanking';
  if (/\bcard\b|\bpos\b|spent/i.test(text)) return 'Card';
  return null;
}

const CATEGORY_RULES: [RegExp, string][] = [
  [/credit card (bill|payment)|\bpayment\b.{0,40}\breceived\b.{0,40}\bcard\b|payment (received )?(towards|on|for) (your )?(credit )?card|card ?(bill|dues)|cc bill|thank you for (the )?payment/i, 'Credit Card Bill'],
  [/\bemi\b|\bloan\b|\bnach\b.*financ|finserv|fincorp|bajaj fin|tata capital|home credit|home ?loan|car ?loan/i, 'EMI'],
  [/salary|\bsal\b|payroll/i, 'Salary'],
  [/interest (credited|paid)|\bint\.? (pd|cr)\b|interest/i, 'Interest'],
  [/refund|reversal|reversed|cashback/i, 'Refund'],
  [/\batm\b|cash withdrawal/i, 'Cash Withdrawal'],
  [/swiggy|zomato|restaurant|cafe|caf[eé]|domino|mcdonald|kfc|pizza|burger|starbucks|chaayos|haldiram|eatsure|food/i, 'Food & Dining'],
  [/bigbasket|blinkit|zepto|dmart|d-mart|grofers|instamart|grocery|jiomart|more retail|reliance fresh|nature'?s basket|spencer/i, 'Groceries'],
  [/petrol|diesel|fuel|hpcl|bpcl|iocl|indian ?oil|shell|nayara|hp pay/i, 'Fuel'],
  [/uber|\bola\b|rapido|irctc|metro|fastag|redbus|namma yatri|blusmart|parking|toll/i, 'Transport'],
  [/makemytrip|goibibo|indigo|air ?india|vistara|akasa|spicejet|\boyo\b|booking\.com|airbnb|cleartrip|yatra|ixigo|hotel/i, 'Travel'],
  [/amazon|flipkart|myntra|ajio|meesho|nykaa|tata ?cliq|croma|reliance digital|decathlon|ikea|lenskart|snapdeal/i, 'Shopping'],
  [/electricity|bescom|msedcl|tneb|tata power|adani|airtel|jio|vodafone|\bvi\b|bsnl|broadband|recharge|\bbill\b|gas|water|dth|tata ?play|act fibernet|postpaid|piped gas|mahanagar/i, 'Bills & Utilities'],
  [/netflix|prime video|hotstar|spotify|bookmyshow|\bpvr\b|inox|youtube|sonyliv|zee5|jiocinema|apple\.com|google play|steam/i, 'Entertainment'],
  [/pharma|apollo|medplus|hospital|1mg|pharmeasy|clinic|diagnostic|netmeds|practo|lab/i, 'Health'],
  [/zerodha|groww|mutual fund|\bsip\b|upstox|\bnps\b|\bppf\b|kuvera|coin by|indmoney|smallcase|angel ?one|\bmf\b/i, 'Investment'],
  [/insurance|lic\b|policy ?bazaar|premium|hdfc life|icici pru|max life|star health|acko|digit/i, 'Insurance'],
  [/school|college|university|udemy|coursera|byju|unacademy|tuition|fees/i, 'Education'],
  [/\brent\b|nobroker|housing\.com|nestaway/i, 'Rent'],
];

export function guessCategory(text: string, direction: Direction): string {
  for (const [re, cat] of CATEGORY_RULES) {
    if (re.test(text)) {
      // Income-type categories only make sense for credits and vice versa.
      if (direction === 'debit' && ['Salary', 'Interest', 'Refund'].includes(cat)) continue;
      if (direction === 'credit' && !['Salary', 'Interest', 'Refund', 'Credit Card Bill'].includes(cat)) continue;
      return cat;
    }
  }
  return direction === 'credit' ? 'Income' : 'Other';
}

/**
 * Debit card alerts. Some banks never say "debit card": HDFC writes "HDFC Bank Card 4922 ...
 * SMS BLOCK DC 4922" (and "BLOCK CC" for credit cards), so "DC" alone counts too.
 */
export function mentionsDebitCard(text: string): boolean {
  return /debit ?card|\bdc\b|\b(visa|rupay|mastercard) debit\b/i.test(text);
}

export function parseMessage(rawText: string, sender = '', opts: ParseOptions = {}): ParsedTxn | null {
  const text = rawText.replace(/\s+/g, ' ').trim();
  if (text.length < 15) return null;
  if (REJECT.some((r) => r.test(text)) || LENDER_RECEIPT.test(text)) return null;

  // Amounts: the first one that isn't a balance / limit is the transaction amount.
  let amount: number | null = null;
  let balance: number | null = null;
  AMOUNT_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = AMOUNT_RE.exec(text))) {
    const before = text.slice(Math.max(0, m.index - 30), m.index);
    const v = cleanAmount(m[1]);
    if (!Number.isFinite(v) || v <= 0) continue;
    if (BALANCE_CONTEXT.test(before)) {
      if (balance == null) balance = v;
    } else if (amount == null) {
      amount = v;
    }
  }
  if (amount == null) return null;

  const d = firstIndex(DEBIT_RE, text);
  const c = firstIndex(CREDIT_RE, text);
  let direction: Direction;
  if (d === -1 && c === -1) return null;
  if (d === -1) direction = 'credit';
  else if (c === -1) direction = 'debit';
  else direction = d < c ? 'debit' : 'credit';
  // "Payment of Rs X received towards your card" is money coming INTO the card account.
  if (/\bpayment\b.{0,40}\b(received|credited)\b|thank you for (the |your )?payment/i.test(text)) direction = 'credit';

  const isDebitCard = mentionsDebitCard(text);
  const isCreditCard = !isDebitCard && /credit card|\bcc\b|creditcard/i.test(text);
  const category = guessCategory(text, direction);
  const merchant = findMerchant(text, direction);
  const ownVpa = findOwnVpa(text, direction, merchant, opts.myVpas ?? []);

  return {
    amount,
    direction,
    last4: findLast4(text),
    bank: detectBank(sender, text),
    isCreditCard,
    isDebitCard,
    merchant,
    mode: detectMode(text),
    category,
    balance,
    excluded: category === 'Credit Card Bill' || category === 'Transfer',
    app: ownVpa ? appForVpa(ownVpa) : null,
  };
}
