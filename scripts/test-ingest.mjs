// Run: npm run test:ingest
// End to end: messages go through the real import pipeline into an in-memory database, the way
// SMS sync, the live SMS listener, Gmail sync and payment-app notifications deliver them.
const src = new URL('../src/', import.meta.url).href;
const db = await import(src + 'db/database.ts');
const { ingestMessage, ingestMany } = await import(src + 'services/ingest.ts');

let fails = 0;
let total = 0;
function check(name, ok, info) {
  total++;
  if (!ok) {
    fails++;
    console.log('FAIL', name, info === undefined ? '' : JSON.stringify(info));
  }
}

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const T0 = Date.now() - 10 * DAY;
const sms = (sender, body, at) => ({ sender, body, date: at, source: 'sms' });
const email = (sender, body, at, id) => ({ sender, body, date: at, source: 'email', sourceId: id });
const count = async () => (await db.listTransactions({ limit: 10000 })).length;
const accounts = () => db.listAccounts(true);

// 1. A bank SMS creates the transaction and, with auto-create on, the account it names.
const upi = sms('VM-HDFCBK-S', 'Sent Rs.500.00 From HDFC Bank A/C *1234 To SWIGGY On 03/12/26 Ref 433712345678 Not You? Call 18002586161', T0);
check('UPI SMS imported', (await ingestMessage(upi)) === true);
let accs = await accounts();
check('bank account auto-created', accs.length === 1 && accs[0].type === 'bank' && accs[0].last4 === '1234' && accs[0].bank === 'HDFC Bank', accs);

// 2. The same SMS again (live listener + inbox scan) is not a second payment.
check('same SMS twice ignored', (await ingestMessage({ ...upi })) === false && (await count()) === 1);

// 3. The bank's email for the same payment: counted once, the email kept as a copy.
const copy = email('alerts@hdfcbank.net', 'You have done a UPI txn. Dear Customer, Rs.500.00 has been debited from account 1234 to VPA swiggy@icici SWIGGY on 03-12-26.', T0 + 2 * MIN, 'gm1');
check('email copy not double counted', (await ingestMessage(copy)) === false && (await count()) === 1);
const first = (await db.listTransactions({}))[0];
const srcs = await db.listTxnSources(first.id);
check('email kept as a copy of the payment', srcs.length === 2 && srcs.some((x) => x.role === 'copy' && x.channel === 'email'), srcs.map((x) => x.role));

// 4. Two real payments of the same amount from the same source both count.
check('second identical payment (different SMS) counted', await ingestMessage(sms('VM-HDFCBK-S', 'Sent Rs.500.00 From HDFC Bank A/C *1234 To SWIGGY On 03/12/26 Ref 433712349999', T0 + 5 * MIN)));

// 5. A debit card alert joins the one HDFC bank account and teaches it the card number.
check('debit card alert imported', await ingestMessage(sms('VM-HDFCBK-S', 'Spent Rs.450 On HDFC Bank Card 2468 At DMART On 2026-12-01:13:05:22. Not You? SMS BLOCK DC 2468 to 7308080808', T0 + 1 * DAY)));
accs = await accounts();
check('debit card linked to bank account, no new account', accs.length === 1 && db.splitLast4(accs[0].last4).includes('2468'), accs.map((a) => a.last4));

// 6. A credit card alert creates a card account; paying its bill is not spending.
await ingestMessage(sms('VM-HDFCBK-S', 'Spent Rs.1,299 On HDFC Bank Card 1357 At AMAZON On 2026-12-02:20:11:09. Not You? SMS BLOCK CC 1357 to 7308080808', T0 + 1 * DAY + MIN));
accs = await accounts();
const card = accs.find((a) => a.type === 'credit_card');
check('credit card account auto-created', !!card && card.last4 === '1357', accs);
await ingestMessage(sms('AM-HDFCBK', 'Payment of Rs 15,000.00 received towards your HDFC Bank Credit Card ending 1357 on 05-Dec-26. Thank you.', T0 + 2 * DAY));
const bill = (await db.listTransactions({ accountId: card?.id })).find((t) => t.amount === 15000);
check('card bill payment left out of totals', bill?.excluded === 1 && bill.category === 'Credit Card Bill', bill);

// 7. Balance in the alert updates the account's last known balance.
await ingestMessage(sms('VM-HDFCBK', 'IMPS INR 5,000.00 sent from HDFC Bank A/c XX1234 on 03-12-26 To A/c xx9876 Ref-433712345678 Avl Bal:INR 20,000.00', T0 + 3 * DAY));
accs = await accounts();
check('balance snapshot saved', accs.find((a) => a.last4?.includes('1234'))?.last_balance === 20000, accs);

// 8. An EMI the user set up is linked when its NACH debit arrives; the lender's receipt that came first is attached.
const emiId = await db.saveEmi({ name: 'Navi loan', lender: 'Navi', account_id: null, principal: 100000, emi_amount: 7200, interest_rate: 14, start_date: T0 - 60 * DAY, tenure_months: 12, paid_before: 0, active: 1, notes: null });
check('lender receipt is not a transaction', (await ingestMessage(sms('VM-NAVIFN', 'Payment Successful: Advance EMI of Rs.7,200/- received towards Navi Finserv loan account 010016732131 for November 2026.', T0 + 4 * DAY))) === false);
await ingestMessage(sms('AX-HDFCBK-S', 'PAYMENT ALERT! INR 7200.00 deducted from HDFC Bank A/C No 1234 towards NAVI FINSERV LIMITED UMRN: HDFC7000000000000001', T0 + 4 * DAY + 30 * MIN));
const emiTxn = (await db.listTransactions({ emiId }))[0];
check('NACH debit linked to the EMI', emiTxn?.category === 'EMI' && emiTxn.amount === 7200, emiTxn);
check('lender receipt attached to the debit', emiTxn && (await db.listTxnSources(emiTxn.id)).some((x) => x.role === 'receipt'));

// 9. A payment-app notification that came first tags the bank alert with the app.
await db.addAppHint({ ref: 'notif:1', app: 'PhonePe', amount: 349, direction: 'debit', merchant: 'Zomato', date: T0 + 5 * DAY });
await ingestMessage(sms('VK-KOTAKB', 'Sent Rs.349.00 from Kotak Bank AC X9876 to zomato@hdfcbank on 03-12-26.UPI Ref 433712345678.', T0 + 5 * DAY + 2 * MIN));
const tagged = (await db.listTransactions({ search: 'zomato' }))[0];
check('app hint tags the bank transaction', tagged?.app === 'PhonePe', tagged);

// 10. A payment app's receipt email is a hint, never a second transaction.
const before = await count();
check('PhonePe receipt email not a transaction', (await ingestMessage(email('noreply@phonepe.com', 'Payment successful. You paid ₹ 349 to Zomato using PhonePe UPI', T0 + 5 * DAY + 3 * MIN, 'gm2'))) === false && (await count()) === before);

// 11. Messages that must never become transactions.
const junk = [
  sms('VM-HDFCBK', '123456 is the OTP for txn of INR 2000.00 at AMAZON on HDFC Bank card ending 1234. Do not share OTP.', T0 + 6 * DAY),
  sms('AD-SBIUPI', 'Your UPI payment of Rs 500 to swiggy@icici has failed. Amount if debited will be refunded in 3 days.', T0 + 6 * DAY),
  sms('VM-HDFCBK', 'Your UPI txn of Rs 250 to SWIGGY is pending. Please do not retry.', T0 + 6 * DAY),
  sms('+919876543210', 'Rs 500 debited from my account, send back', T0 + 6 * DAY),
  email('offers@axisbank.com', 'Exclusive offer: Get flat Rs 500 cashback on spends of Rs 5,000. T&C apply.', T0 + 6 * DAY, 'gm3'),
];
const n0 = await count();
await ingestMany(junk);
check('OTP / failed / pending / personal / promo ignored', (await count()) === n0, (await count()) - n0);

// 12. Debit card alerts in a batch wait for the bank account to exist (ingestMany order).
await db.clearTransactions();
for (const a of await accounts()) await db.deleteAccount(a.id, true);
// Clearing sets the import cutoff to now; these fixtures are dated earlier, so lift it here.
await db.setSetting('importFloor', null);
await ingestMany([
  sms('AD-SBIINB', 'Your SBI Debit Card ending 3344 used for Rs 650 at SWIGGY on 07Dec26.', T0 + 7 * DAY),
  sms('AD-SBIUPI', 'Dear UPI user A/C X7788 debited by 250.0 on date 03Dec26 trf to ZOMATO Refno 433712345678. -SBI', T0 + 7 * DAY + MIN),
]);
accs = await accounts();
check('batch: card alert joins the account from the other SMS', accs.length === 1 && db.splitLast4(accs[0].last4).sort().join() === '3344,7788', accs.map((a) => a.last4));

// 13. A merchant rule decides the category of new imports.
await db.saveRule('Swiggy', 'Groceries', false);
await ingestMessage(sms('AD-SBIUPI', 'Dear UPI user A/C X7788 debited by 120.0 on date 04Dec26 trf to SWIGGY Refno 433712345111. -SBI', T0 + 8 * DAY));
const ruled = (await db.listTransactions({ search: '433712345111' }))[0];
check('rule applied on import', ruled?.category === 'Groceries', ruled?.category);

// 14. After "Clear data", nothing from before the clear comes back.
await db.clearTransactions();
const old = sms('AD-SBIUPI', 'Dear UPI user A/C X7788 debited by 99.0 on date 01Dec26 trf to UBER Refno 433712340001. -SBI', Date.now() - DAY);
check('message from before clearing is skipped', (await ingestMessage(old)) === false && (await count()) === 0);
const fresh = sms('AD-SBIUPI', 'Dear UPI user A/C X7788 debited by 99.0 on date 06Dec26 trf to UBER Refno 433712340002. -SBI', Date.now() + MIN);
check('message after clearing is imported', (await ingestMessage(fresh)) === true);

// 15. Deleting an imported transaction keeps it deleted when the SMS is seen again.
const t = (await db.listTransactions({}))[0];
await db.deleteTransaction(t.id);
check('deleted transaction stays deleted on rescan', (await ingestMessage({ ...fresh })) === false);

// 16. Auto-create off: an unknown account is not invented.
await db.setSetting('autoCreateAccounts', '0');
await ingestMessage(sms('VM-ICICIB', 'ICICI Bank Acct XX555 debited for Rs 240.00 on 06-Dec-26; SWIGGY credited. UPI:433712340003.', Date.now() + 2 * MIN));
check('no account created when auto-create is off', !(await accounts()).some((a) => a.bank === 'ICICI Bank'));

// 17. Adding the user's name marks past payments to themselves as transfers, and new ones too.
await db.setSetting('autoCreateAccounts', '1');
const { markPastSelfTransfers } = await import(src + 'services/ingest.ts');
await ingestMessage(sms('VM-HDFCBK-S', 'Sent Rs.4000.00 From HDFC Bank A/C *1234 To RAVI KUMAR SHAH On 06/12/26 Ref 433712340004', Date.now() + 3 * MIN));
await ingestMessage(sms('VM-HDFCBK-S', 'Sent Rs.300.00 From HDFC Bank A/C *1234 To PRIYA SHAH On 06/12/26 Ref 433712340005', Date.now() + 4 * MIN));
await db.setSetting('myNames', 'Ravi Kumar Shah');
check('past payment to own name marked as transfer', (await markPastSelfTransfers()) === 1);
const self = (await db.listTransactions({ search: '433712340004' }))[0];
const other = (await db.listTransactions({ search: '433712340005' }))[0];
check('own-name payment is Transfer, other person untouched', self?.category === 'Transfer' && other?.category !== 'Transfer', [self?.category, other?.category]);
await ingestMessage(sms('VM-HDFCBK-S', 'Sent Rs.2500.00 From HDFC Bank A/C *1234 To SHAH RAVI KUMAR On 07/12/26 Ref 433712340006', Date.now() + 5 * MIN));
check('new payment to own name imported as transfer', (await db.listTransactions({ search: '433712340006' }))[0]?.category === 'Transfer');

console.log(fails ? `${fails}/${total} failed` : `${total}/${total} passed`);
process.exit(fails ? 1 : 0);
