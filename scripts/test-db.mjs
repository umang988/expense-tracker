// Run: npm run test:db   Exercises the real database code against an in-memory SQLite.
const root = new URL('../src/', import.meta.url).href;
const db = await import(root + 'db/database.ts');
const { detectRecurring } = await import(root + 'services/insights.ts');
const { merchantKey } = await import(root + 'utils/merchant.ts');
let fails = 0;
const check = (name, ok, info) => { if (!ok) { fails++; console.log('FAIL', name, JSON.stringify(info)); } else console.log('ok  ', name); };

const base = { account_id: null, direction: 'debit', mode: null, app: null, remark: null, source: 'manual', ref_id: null, raw: null, emi_id: null, excluded: 0 };
const DAY = 864e5, now = Date.now();
const a = await db.saveTransaction({ ...base, amount: 1000, category: 'Groceries', merchant: 'DMART', date: now - DAY, tags: ' Goa Trip, work ,goa trip' });
await db.saveTransaction({ ...base, amount: 500, category: 'Food & Dining', merchant: 'swiggy@ybl', date: now - DAY });
await db.saveTransaction({ ...base, amount: 300, category: 'Transfer', merchant: 'me', date: now - DAY });
// split 1000: 700 groceries + 300 owed to me
await db.saveSplits(a, [{ category: 'Groceries', amount: 700 }, { category: 'Owed to me', amount: 300 }]);

const t = await db.totals({ from: now - 10 * DAY, to: now + DAY });
check('totals exclude split owed part + transfer', t.expense === 1200, t);
const tAll = await db.totals({ from: now - 10 * DAY, to: now + DAY, includeTransfers: true });
check('includeTransfers counts everything', tAll.expense === 1800, tAll);
const cats = await db.categoryBreakdown({ from: now - 10 * DAY, to: now + DAY });
check('breakdown uses split parts', cats.find((x) => x.category === 'Groceries')?.total === 700 && !cats.some((x) => x.category === 'Owed to me'), cats);
const byCat = await db.listTransactions({ category: 'Owed to me' });
check('list by split category finds parent', byCat.length === 1 && byCat[0].id === a, byCat.map((x) => x.id));
const tagged = await db.listTransactions({ tag: 'goa trip' });
check('tags normalised + filter', tagged.length === 1 && tagged[0].tags === 'goa trip,work', tagged.map((x) => x.tags));
check('listTags', JSON.stringify(await db.listTags()) === JSON.stringify(['goa trip', 'work']), await db.listTags());
const rev = await db.listTransactions({ needsReview: true });
check('needsReview (no account)', rev.length === 3, rev.length);
const amt = await db.listTransactions({ minAmount: 400, maxAmount: 600 });
check('amount range', amt.length === 1 && amt[0].amount === 500, amt.map((x) => x.amount));

await db.setBudget('*', 1000);
await db.setBudget('Groceries', 600);
const bp = await db.budgetProgress(now - 10 * DAY, now + DAY);
check('budget progress', bp[0].category === '*' && bp[0].spent === 1200 && bp.find((x) => x.category === 'Groceries').spent === 700, bp);

const big = await db.biggestExpenses({ from: now - 10 * DAY, to: now + DAY });
check('biggest expense counts only counted parts', big[0].id === a && big[0].amount === 700, big);

// rules
const s2 = await db.saveTransaction({ ...base, amount: 250, category: 'Other', merchant: 'SWIGGY LTD', date: now - 2 * DAY });
const n = await db.saveRule('Swiggy', 'Food & Dining', false);
check('rule applies to past (other spelling)', n === 1 && (await db.getTransaction(s2)).category === 'Food & Dining', n);
check('ruleCategoryFor upi handle', (await db.ruleCategoryFor('swiggy@axl')) === 'Food & Dining');

// recurring: netflix monthly 649 x4, plus random food
for (let i = 0; i < 4; i++) await db.saveTransaction({ ...base, amount: 649, category: 'Entertainment', merchant: 'NETFLIX.COM', date: now - (5 + i * 30) * DAY });
for (let i = 0; i < 5; i++) await db.saveTransaction({ ...base, amount: 100 + i * 137, category: 'Food & Dining', merchant: 'zomato', date: now - (3 + i * 29) * DAY });
const rec = await detectRecurring(now);
check('recurring finds netflix only', rec.length === 1 && rec[0].key === 'netflix' && rec[0].cadence === 'monthly' && rec[0].amount === 649, rec);

// clear transactions keeps budgets, removes splits
await db.clearTransactions();
const left = await db.getDb().then((d) => d.getFirstAsync('SELECT (SELECT COUNT(*) FROM txn_splits) s, (SELECT COUNT(*) FROM budgets) b'));
check('clearTransactions', left.s === 0 && left.b === 2, left);

// backup round trip
const dump = await db.dumpAll();
check('dump has new tables', Array.isArray(dump.budgets) && Array.isArray(dump.txn_splits) && Array.isArray(dump.category_rules));

for (const [m, k] of [['ZOMATO LTD', 'zomato'], ['zomato@hdfcbank', 'zomato'], ['UPI/P2M/433/ZOMATO LTD', 'zomato'], ['swiggy123@ybl', 'swiggy'], ['9876543210@ybl', null]]) {
  check(`merchantKey ${m}`, merchantKey(m) === k, merchantKey(m));
}
console.log(fails ? `${fails} failed` : "all passed");
process.exit(fails ? 1 : 0);
