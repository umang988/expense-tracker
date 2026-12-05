import { budgetProgress, TOTAL_BUDGET, totals } from '../db/database';
import { fmtMonth, money, monthRange } from '../utils/format';

/** Refresh the home screen widget with this month's and today's spending. Android only. */
export async function updateWidget(): Promise<void> {
  if (process.env.EXPO_OS !== 'android') return;
  const now = new Date();
  const [from, to] = monthRange(now.getFullYear(), now.getMonth());
  const dayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const [month, today, budgets] = await Promise.all([
    totals({ from, to }),
    totals({ from: dayStart, to: dayStart + 24 * 60 * 60 * 1000 }),
    budgetProgress(from, to),
  ]);
  const overall = budgets.find((b) => b.category === TOTAL_BUDGET);
  const over = !!overall && overall.spent > overall.amount;
  // Loaded lazily so the widget runtime isn't touched on platforms or builds without it.
  const { default: SpendWidget } = await import('../widgets/SpendWidget');
  SpendWidget.updateSnapshot({
    month: fmtMonth(now.getFullYear(), now.getMonth()),
    spent: money(Math.round(month.expense)),
    today: money(Math.round(today.expense)),
    budget: overall
      ? over
        ? `${money(Math.round(overall.spent - overall.amount))} over ${money(overall.amount)}`
        : `${money(Math.round(overall.amount - overall.spent))} left of ${money(overall.amount)}`
      : '',
    budgetPct: overall ? Math.min(1, overall.spent / overall.amount) : 0,
    over,
  });
}
