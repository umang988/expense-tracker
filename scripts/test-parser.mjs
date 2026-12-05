// Run: npm run test:parser   (Node 22.6+ strips TypeScript types natively)
import { parseLenderReceipt, parseMessage } from '../src/services/parser.ts';
import { reconcile } from '../src/utils/reconcile.ts';

const cases = [
  // [sender, text, expected subset | null]
  ['VM-HDFCBK-S', 'Sent Rs.500.00 From HDFC Bank A/C x1234 To swiggy@ybl On 01/12/26 Ref 433512345678 Not You? Call 18002586161/SMS BLOCK UPI to 7308080808',
    { amount: 500, direction: 'debit', last4: '1234', bank: 'HDFC Bank', mode: 'UPI', merchant: 'swiggy@ybl', category: 'Food & Dining' }],
  ['AD-SBICRD', 'Rs.2,499.00 spent on your SBI Credit Card ending 5678 at AMAZON on 12/11/26. Trxn. not done by you? Report at https://sbicard.com/Dispute',
    { amount: 2499, direction: 'debit', last4: '5678', isCreditCard: true, merchant: 'AMAZON', category: 'Shopping' }],
  ['JD-ICICIT', 'Dear Customer, Acct XX789 is credited with Rs 50,000.00 on 01-Dec-26 from ACME CORP. UPI:123456789. Avl Bal Rs 1,20,345.50',
    { amount: 50000, direction: 'credit', last4: '789', balance: 120345.5, bank: 'ICICI Bank' }],
  ['AX-AXISBK', 'INR 1,250.00 debited from A/c no. XX4321 on 02-12-26 at 14:22:10 IST. Info- UPI/P2M/433/ZOMATO LTD. Avl Bal- INR 8,450.00',
    { amount: 1250, direction: 'debit', last4: '4321', balance: 8450, category: 'Food & Dining' }],
  ['VK-KOTAKB', 'Rs 3000 withdrawn at ATM from Kotak Bank a/c XX9876 on 03-Dec-26. Avl bal: Rs 12000',
    { amount: 3000, direction: 'debit', mode: 'ATM', category: 'Cash Withdrawal' }],
  ['AM-HDFCBK', 'Payment of Rs 15,000.00 received towards your HDFC Bank Credit Card ending 1111 on 05-Dec-26. Thank you.',
    { amount: 15000, direction: 'credit', isCreditCard: true, category: 'Credit Card Bill', excluded: true }],
  ['BZ-ICICIB', 'Your A/c XX2222 has been debited with INR 12,345.00 on 05-Dec-26 towards NACH for HOME LOAN EMI. Avl Bal INR 40,000.00',
    { amount: 12345, direction: 'debit', category: 'EMI', mode: 'Auto-debit' }],
  ['alerts@hdfcbank.net', 'Transaction alert for your HDFC Bank Credit Card. Dear Card Member, Thank you for using your HDFC Bank Credit Card ending 4455 for Rs 899.00 at NETFLIX on 06-12-2026.',
    { amount: 899, direction: 'debit', bank: 'HDFC Bank', last4: '4455', isCreditCard: true }],
  ['JM-SBIINB', 'Dear Customer, your a/c no. XXXXXXXX3456 is credited by Rs.25.00 on 30Nov26 towards interest. -SBI',
    { amount: 25, direction: 'credit', category: 'Interest' }],
  ['VM-HDFCBK', 'Rs.1,200.00 spent on HDFC Bank Debit Card XX9012 at DMART on 07-12-26. Avl Bal: Rs.20,000.00',
    { amount: 1200, direction: 'debit', bank: 'HDFC Bank', last4: '9012', isDebitCard: true, isCreditCard: false, balance: 20000 }],
  ['AD-SBIINB', 'Your SBI Debit Card ending 3344 used for Rs 650 at SWIGGY on 07Dec26. Not you? Call 1800111109',
    { amount: 650, direction: 'debit', bank: 'SBI', last4: '3344', isDebitCard: true, isCreditCard: false }],
  ['AD-SBICRD', 'Rs.2,499.00 spent on your SBI Credit Card ending 5678 at AMAZON on 12/11/26.',
    { isDebitCard: false, isCreditCard: true }],
  // HDFC never says "debit card": only "BLOCK DC" vs "BLOCK CC" tells them apart.
  ['VM-HDFCBK-S', 'Spent Rs.450 On HDFC Bank Card 2468 At SWIGGY On 2026-12-01:13:05:22. Not You? To Block+Reissue Call 18002586161/SMS BLOCK DC 2468 to 7308080808',
    { amount: 450, direction: 'debit', bank: 'HDFC Bank', last4: '2468', isDebitCard: true, isCreditCard: false }],
  ['VM-HDFCBK-S', 'Spent Rs.1,299 On HDFC Bank Card 1357 At AMAZON On 2026-12-02:20:11:09. Not You? To Block+Reissue Call 18002586161/SMS BLOCK CC 1357 to 7308080808',
    { amount: 1299, direction: 'debit', bank: 'HDFC Bank', last4: '1357', isDebitCard: false, isCreditCard: true }],
  // Payment app: only the user's own UPI ID counts, never the shop's / other person's
  ['VM-HDFCBK-S', 'Sent Rs.500.00 From HDFC Bank A/C x1234 To swiggy@ybl On 01/12/26 Ref 433512345678',
    { merchant: 'swiggy@ybl', app: null }],
  ['AX-AXISBK', 'Rs 250.00 debited from VPA ravi99@okicici to merchant@paytm on 03-12-26. UPI Ref 4335. Not you? Call 18004195959',
    { amount: 250, direction: 'debit', merchant: 'merchant@paytm', app: 'Google Pay' }],
  ['JD-ICICIB', 'Your UPI ID 9876543210@ybl has been debited with Rs 120.00 for payment to chaiwala@okaxis. Ref 4321',
    { direction: 'debit', app: 'PhonePe' }],
  ['VK-KOTAKB', 'Rs 1,000 credited to your VPA 9876543210@ptyes from rahul@okhdfcbank on 04-12-26. UPI Ref 987',
    { direction: 'credit', merchant: 'rahul@okhdfcbank', app: 'Paytm' }],
  ['VK-KOTAKB', 'Rs 1,000 received from rahul@okhdfcbank in A/c XX1234 on 04-12-26. UPI Ref 987',
    { direction: 'credit', app: null }],
  ['AD-SBIINB', 'Rs 300 debited from A/c XX1111 to shop@okicici. For queries write to care@hdfcbank.net', { app: null }],
  // Loan EMI by NACH mandate: the bank's alert is a debit to the lender
  ['AX-HDFCBK-S', ' PAYMENT ALERT! \nINR 7200.00 deducted from HDFC Bank A/C No 8642 towards NAVI FINSERV LIMITED UMRN: HDFC7000000000000001',
    { amount: 7200, direction: 'debit', bank: 'HDFC Bank', last4: '8642', merchant: 'NAVI FINSERV LIMITED', mode: 'Auto-debit', category: 'EMI' }],
  // Must be rejected
  // The lender's receipt for that same EMI: not a credit, and the bank alert already records it
  ['VM-NAVIFN', 'Payment Successful: Advance EMI of Rs.7,200/- received towards Navi Finserv loan account 010016732131 for November 2026.', null],
  ['VM-HDFCBK', '123456 is the OTP for txn of INR 2000.00 at AMAZON on HDFC Bank card ending 1234. Valid till 10:20. Do not share OTP.', null],
  ['AD-SBICRD', 'Your SBI Card statement is generated. Total amount due Rs 12,000, minimum amount due Rs 600, due date 20-Dec-26.', null],
  ['VK-PAYTMB', 'Rahul has requested money Rs 500 from you on Paytm. Click to pay.', null],
  ['JD-ICICIB', 'Congratulations! You are eligible for a pre-approved personal loan of Rs 5,00,000. Apply now.', null],
  ['AX-AXISBK', 'Transaction of Rs 4,000 at FLIPKART on your Axis card ending 9999 has been declined due to insufficient limit.', null],
  ['+919876543210', 'Bro I paid Rs 500 for dinner, send me back', null],
];

let pass = 0;
let total = cases.length + 4;

// A lender's receipt is filed under the bank debit it confirms; card bill payments aren't receipts.
const receipt = parseLenderReceipt('Payment Successful: Advance EMI of Rs.7,200/- received towards Navi Finserv loan account 010016732131 for November 2026.');
if (receipt?.amount === 7200 && receipt.direction === 'debit') pass++;
else console.log('FAIL: lender receipt', receipt);
if (parseLenderReceipt('Payment of Rs 15,000.00 received towards your HDFC Bank Credit Card ending 1111 on 05-Dec-26.') === null) pass++;
else console.log('FAIL: card payment read as lender receipt');
if (parseLenderReceipt('INR 7200.00 deducted from HDFC Bank A/C No 8642 towards NAVI FINSERV LIMITED') === null) pass++;
else console.log('FAIL: bank debit read as lender receipt');

// A UPI ID the user listed in Settings wins wherever it appears in the message.
const listed = parseMessage('Rs 75 debited for UPI txn to shop@okaxis. Payer myname@axisb. Ref 11', 'AX-AXISBK', { myVpas: ['MyName@axisb'] });
if (listed?.app === 'CRED') pass++;
else console.log('FAIL: listed UPI ID', listed);

for (const [sender, text, exp] of cases) {
  const isBankSender = /[A-Za-z]/.test(sender);
  const got = isBankSender ? parseMessage(text, sender) : null;
  let ok;
  if (exp === null) ok = got === null;
  else ok = got !== null && Object.entries(exp).every(([k, v]) => got[k] === v);
  if (ok) pass++;
  else {
    console.log('FAIL:', text.slice(0, 80));
    console.log('  expected', exp);
    console.log('  got     ', got);
  }
}
function check(name, ok, info) {
  total++;
  if (ok) pass++;
  else console.log('FAIL:', name, info ?? '');
}

// Balance kinds: an outstanding amount moves the other way to an available balance.
check('available balance', parseMessage('INR 1,250.00 debited from A/c no. XX4321 on 02-12-26. Avl Bal- INR 8,450.00', 'AX-AXISBK')?.balanceKind === 'available');
const owed = parseMessage('Rs.2,499.00 spent on your SBI Credit Card ending 5678 at AMAZON. Total outstanding Rs 12,000.00', 'AD-SBICRD');
check('outstanding amount', owed?.balance === 12000 && owed?.balanceKind === 'outstanding', owed);

// Reconciliation. Opening 1000; three debits, the bank reports the balance after each.
const D = (id, date, amount, direction = 'debit') => ({ id, date, amount, direction });
const txns = [D(1, 100, 200), D(2, 200, 300), D(3, 300, 100)];
let r = reconcile(txns, [{ txnId: 1, balance: 800 }, { txnId: 2, balance: 500 }, { txnId: 3, balance: 400 }], 1000);
check('clean account', r.gaps.length === 0 && r.openingDiff === 0 && r.latestDiff === 0, r);

// Money spent between alerts 1 and 2 with no alert of its own (bank charges).
r = reconcile(txns, [{ txnId: 1, balance: 800 }, { txnId: 2, balance: 450 }, { txnId: 3, balance: 350 }], 1000);
check('missing debit', r.gaps.length === 1 && r.gaps[0].diff === -50 && r.gaps[0].key === '1-2' && r.latestDiff === -50, r);

// Opening balance never set: everything is off by the same amount, no gaps.
r = reconcile(txns, [{ txnId: 1, balance: 5800 }, { txnId: 3, balance: 5400 }], 0);
check('opening difference', r.gaps.length === 0 && r.openingDiff === 6000, r);

// Two payments at almost the same moment whose alerts came in the other order: alert 2 shows a
// balance that already includes payment 3. That one checkpoint is dropped, not two gaps reported.
r = reconcile(txns, [{ txnId: 1, balance: 800 }, { txnId: 2, balance: 400 }, { txnId: 3, balance: 400 }], 1000);
check('out-of-order alert', r.gaps.length === 0 && r.points.length === 2, r);

// A credit card's available limit: no limit set, so only gaps are checked.
r = reconcile([D(1, 1, 500), D(2, 2, 1000, 'credit'), D(3, 3, 250)], [{ txnId: 1, balance: 49500 }, { txnId: 3, balance: 49250 }], null);
check('card gap', r.gaps.length === 1 && r.gaps[0].diff === -1000 && r.openingDiff === null, r);

// Record before copy: the first checkpoint for a transaction wins.
r = reconcile(txns, [{ txnId: 1, balance: 800 }, { txnId: 1, balance: 9999 }], 1000);
check('one checkpoint per transaction', r.points.length === 1 && r.points[0].balance === 800, r);

console.log(`${pass}/${total} passed`);
process.exit(pass === total ? 0 : 1);
