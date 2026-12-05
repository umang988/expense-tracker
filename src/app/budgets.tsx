import { useState } from 'react';
import { View } from 'react-native';
import { Group, Input, Money, Notice, ProgressBar, Row, Screen, Section, T } from '../components/ui';
import { budgetProgress, categoryBreakdown, listCategories, setBudget, TOTAL_BUDGET } from '../db/database';
import { hasNotificationPermission } from '../services/notify';
import { emitDataChanged } from '../store/events';
import { useLoad } from '../store/useLoad';
import { spacing, useAppTheme } from '../theme';
import { fmtMonth, monthRange, parseAmount } from '../utils/format';

export default function Budgets() {
  const now = new Date();
  const [from, to] = monthRange(now.getFullYear(), now.getMonth());
  const [data] = useLoad(
    async () => {
      const [cats, progress, spent, notif] = await Promise.all([
        listCategories(),
        budgetProgress(from, to),
        categoryBreakdown({ from, to }),
        hasNotificationPermission(),
      ]);
      const spentBy = new Map(spent.map((x) => [x.category, x.total]));
      const limits = new Map(progress.map((p) => [p.category, p]));
      const total = progress.find((p) => p.category === TOTAL_BUDGET);
      const totalSpent = spent.reduce((s, x) => s + x.total, 0);
      return {
        notif,
        rows: [
          { category: TOTAL_BUDGET, label: 'All spending', spent: total?.spent ?? totalSpent, limit: total?.amount ?? null },
          ...cats
            .filter((x) => x.kind === 'expense')
            .map((x) => ({ category: x.name, label: x.name, spent: spentBy.get(x.name) ?? 0, limit: limits.get(x.name)?.amount ?? null }))
            // Categories with a limit first, then by what's been spent.
            .sort((a, b) => Number(b.limit != null) - Number(a.limit != null) || b.spent - a.spent),
        ],
      };
    },
    [from],
    null as null | { notif: boolean; rows: { category: string; label: string; spent: number; limit: number | null }[] },
  );

  if (!data) return <Screen>{null}</Screen>;
  const [overall, ...rest] = data.rows;

  return (
    <Screen bottomInset={48}>
      <T variant="subhead">
        Set a monthly limit for all spending, for any category, or both. Progress resets on the 1st. Spent so far in {fmtMonth(now.getFullYear(), now.getMonth())} is shown under each one.
      </T>
      {!data.notif ? (
        <Notice icon="notifications-off-outline">
          {'Turn on notifications in Settings › Reminders to be told at 80% and when you go over.'}
        </Notice>
      ) : null}
      <Section title="Overall">
        <Group divided>
          <BudgetRow key={`${overall.category}:${overall.limit}`} row={overall} />
        </Group>
      </Section>
      <Section title="By category">
        <Group divided>
          {rest.map((r) => (
            <BudgetRow key={`${r.category}:${r.limit}`} row={r} />
          ))}
        </Group>
      </Section>
    </Screen>
  );
}

function BudgetRow({ row }: { row: { category: string; label: string; spent: number; limit: number | null } }) {
  const { c } = useAppTheme();
  // Keyed by the stored limit, so a changed limit remounts the row with fresh text.
  const [text, setText] = useState(row.limit ? String(row.limit) : '');

  const commit = async () => {
    const v = parseAmount(text);
    const next = v && v > 0 ? v : null;
    if (next === row.limit) return;
    await setBudget(row.category, next);
    emitDataChanged();
  };

  const pct = row.limit ? row.spent / row.limit : 0;
  const color = pct >= 1 ? c.debit : pct >= 0.8 ? c.warning : c.primary;
  return (
    <View style={{ paddingVertical: spacing.md, gap: spacing.sm }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T style={{ flex: 1 }} numberOfLines={1}>
          {row.label}
        </T>
        <Input
          value={text}
          onChangeText={setText}
          onBlur={commit}
          onSubmitEditing={commit}
          returnKeyType="done"
          keyboardType="number-pad"
          placeholder="No limit"
          accessibilityLabel={`Monthly limit for ${row.label}`}
          style={{ width: 130, minHeight: 40, paddingVertical: spacing.xs, textAlign: 'right', fontVariant: ['tabular-nums'] }}
        />
      </Row>
      {row.limit ? (
        <>
          <ProgressBar value={pct} color={color} />
          <Row style={{ justifyContent: 'space-between' }}>
            <T variant="caption">
              <Money value={row.spent} size="sm" color={c.secondaryLabel} weight="400" /> spent
            </T>
            <T variant="caption" color={pct >= 1 ? c.debit : undefined}>
              {pct >= 1 ? `₹${Math.round(row.spent - row.limit).toLocaleString('en-IN')} over` : `₹${Math.round(row.limit - row.spent).toLocaleString('en-IN')} left`}
            </T>
          </Row>
        </>
      ) : row.spent > 0 ? (
        <T variant="caption">₹{Math.round(row.spent).toLocaleString('en-IN')} spent this month</T>
      ) : null}
    </View>
  );
}
