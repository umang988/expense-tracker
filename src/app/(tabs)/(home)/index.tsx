import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AccountFilter, accountIcon } from '../../../components/AccountFilter';
import { BarList, ColumnChart } from '../../../components/Charts';
import { snack } from '../../../components/Snackbar';
import { TxnRow } from '../../../components/TxnRow';
import { Button, Empty, Fab, Group, HeaderButton, IconBubble, ListItem, Money, Row, Screen, Section, T } from '../../../components/ui';
import {
  accountSummaries,
  categoryBreakdown,
  listAccounts,
  listCategories,
  listEmis,
  listTransactions,
  monthlyExpense,
  nextDueDate,
  totals,
} from '../../../db/database';
import { usePullToSync } from '../../../services/sync';
import { useLoad } from '../../../store/useLoad';
import { spacing, useAppTheme } from '../../../theme';
import { fmtDate, fmtMonth, monthRange, shortMonth } from '../../../utils/format';

const addTxn = () => router.push('/transaction/new');

function reportSync(added: number) {
  snack(added ? `${added} new transaction${added > 1 ? 's' : ''} imported` : 'Up to date');
}

export default function Dashboard() {
  const { c } = useAppTheme();
  const now = new Date();
  const [accountId, setAccountId] = useState<number | null>(null);
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [from, to] = monthRange(ym.y, ym.m);
  const pull = usePullToSync(reportSync);

  const load = async () => {
    const [accounts, t, cats, monthly, recent, summaries, emis, categories] = await Promise.all([
      listAccounts(),
      totals({ accountId, from, to }),
      categoryBreakdown({ accountId, from, to }),
      monthlyExpense(accountId, 6),
      listTransactions({ accountId, limit: 5 }),
      accountSummaries(),
      listEmis(),
      listCategories(),
    ]);
    return { accounts, t, cats, monthly, recent, summaries, emis, icons: new Map(categories.map((x) => [x.name, x.icon])) };
  };
  const [data] = useLoad(load, [accountId, from, to], null as Awaited<ReturnType<typeof load>> | null);

  const header = <Stack.Screen options={{ headerRight: process.env.EXPO_OS === 'ios' ? () => <HeaderButton icon="add" onPress={addTxn} /> : undefined }} />;
  if (!data) return <View style={{ flex: 1, backgroundColor: c.bg }}>{header}</View>;

  const { accounts, t, cats, monthly, recent, summaries, emis, icons } = data;
  const bankTotal = summaries.filter((s) => s.account.type !== 'credit_card').reduce((sum, s) => sum + (s.account.last_balance ?? s.computed), 0);
  const cards = summaries.filter((s) => s.account.type === 'credit_card');
  const cardDues = cards.reduce((sum, s) => sum + Math.max(0, s.computed), 0);
  const emiMonthly = emis.filter((e) => e.active && e.paid_before + e.paid_count < e.tenure_months).reduce((s, e) => s + e.emi_amount, 0);
  const isCurrentMonth = ym.y === now.getFullYear() && ym.m === now.getMonth();
  const net = t.income - t.expense;
  const isNew = accounts.length === 0 && recent.length === 0;

  const shiftMonth = (d: number) => {
    const n = new Date(ym.y, ym.m + d, 1);
    if (n.getTime() > now.getTime()) return;
    setYm({ y: n.getFullYear(), m: n.getMonth() });
  };

  return (
    <View style={{ flex: 1 }}>
      {header}
      <Screen refreshing={pull.refreshing} onRefresh={pull.onRefresh}>
        {/* Hero: the month's spend, set like a ledger total */}
        <View style={{ gap: spacing.md }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Pressable onPress={() => shiftMonth(-1)} hitSlop={16} accessibilityRole="button" accessibilityLabel="Previous month">
              <Ionicons name="chevron-back" size={22} color={c.secondaryLabel} />
            </Pressable>
            <T variant="subhead">{isCurrentMonth ? `Spent so far in ${fmtMonth(ym.y, ym.m)}` : `Spent in ${fmtMonth(ym.y, ym.m)}`}</T>
            <Pressable
              onPress={() => shiftMonth(1)}
              hitSlop={16}
              disabled={isCurrentMonth}
              accessibilityRole="button"
              accessibilityLabel="Next month"
              accessibilityState={{ disabled: isCurrentMonth }}
            >
              <Ionicons name="chevron-forward" size={22} color={isCurrentMonth ? c.separator : c.secondaryLabel} />
            </Pressable>
          </Row>
          <View style={{ alignItems: 'center' }}>
            <Money value={t.expense} size="hero" weight="700" />
          </View>
          <Row style={{ justifyContent: 'center', gap: spacing.xl }}>
            <View style={{ alignItems: 'center' }}>
              <T variant="caption">Income</T>
              <Money value={t.income} color={c.credit} />
            </View>
            <View style={{ width: 1, alignSelf: 'stretch', backgroundColor: c.separator }} />
            <View style={{ alignItems: 'center' }}>
              <T variant="caption">{net >= 0 ? 'Saved' : 'Overspent'}</T>
              <Money value={Math.abs(net)} color={net >= 0 ? c.credit : c.debit} />
            </View>
          </Row>
        </View>

        {accounts.length > 1 ? <AccountFilter accounts={accounts} value={accountId} onChange={setAccountId} allLabel="All accounts" /> : null}

        {isNew ? (
          <Group>
            <Empty
              icon="chatbubbles-outline"
              title="Bring in your transactions"
              subtitle="Allow SMS access and the app turns bank alerts into transactions for you. You can also add accounts and expenses by hand."
              action={
                <View style={{ gap: spacing.sm }}>
                  <Button title="Set up SMS import" icon="chatbubbles-outline" onPress={() => router.push('/settings')} />
                  <Button title="Add an account" variant="text" onPress={() => router.push('/account-form')} />
                </View>
              }
            />
          </Group>
        ) : null}

        {accountId == null && accounts.length > 0 ? (
          <Group padded={false} style={{ flexDirection: 'row' }}>
            {[
              { label: 'In banks', value: bankTotal, color: undefined, go: '/accounts' as const },
              { label: 'Card dues', value: cardDues, color: cardDues > 0 ? c.debit : undefined, go: '/accounts' as const },
              { label: 'EMIs a month', value: emiMonthly, color: undefined, go: '/emis' as const },
            ].map((s, i) => (
              <Pressable
                key={s.label}
                onPress={() => router.push(s.go)}
                accessibilityRole="button"
                android_ripple={{ color: c.ripple }}
                style={{ flex: 1, paddingVertical: spacing.lg, paddingHorizontal: spacing.md, gap: spacing.xs, borderLeftWidth: i ? 1 : 0, borderLeftColor: c.separator }}
              >
                <T variant="caption">{s.label}</T>
                <Money value={s.value} color={s.color} />
              </Pressable>
            ))}
          </Group>
        ) : null}

        {!isNew ? (
          <Section title="Spending by category">
            <Group>
              {cats.length ? (
                <BarList
                  data={cats.slice(0, 7).map((x) => ({ label: x.category, value: x.total }))}
                  onPress={(category) => router.push({ pathname: '/transactions', params: { category, from: String(from), to: String(to) } })}
                />
              ) : (
                <T variant="subhead">No spending recorded in {fmtMonth(ym.y, ym.m)}.</T>
              )}
            </Group>
          </Section>
        ) : null}

        {!isNew ? (
          <Section title="Monthly spending">
            <Group>
              <ColumnChart data={monthly.map((m) => ({ label: shortMonth(m.month), value: m.expense }))} />
            </Group>
          </Section>
        ) : null}

        {accountId == null && cards.length ? (
          <Section title="Credit cards">
            <Group divided>
              {cards.map((s) => {
                const due = nextDueDate(s.account.due_day);
                return (
                  <ListItem
                    key={s.account.id}
                    leading={<IconBubble name={accountIcon('credit_card')} size={36} />}
                    title={s.account.name}
                    subtitle={due ? `Due ${fmtDate(due)}` : 'Add a due day to see it here'}
                    trailing={<Money value={Math.max(0, s.computed)} color={s.computed > 0 ? c.debit : undefined} />}
                    onPress={() => router.push(`/account/${s.account.id}`)}
                  />
                );
              })}
            </Group>
          </Section>
        ) : null}

        {recent.length ? (
          <Section
            title="Recent"
            action={
              <Pressable onPress={() => router.push('/transactions')} hitSlop={12} accessibilityRole="link">
                <T variant="subhead" role="primary" style={{ fontWeight: '600' }}>
                  See all
                </T>
              </Pressable>
            }
          >
            <Group divided>
              {recent.map((x) => (
                <TxnRow key={x.id} t={x} icon={icons.get(x.category)} />
              ))}
            </Group>
          </Section>
        ) : null}
      </Screen>
      <Fab onPress={addTxn} label="Add transaction" />
    </View>
  );
}
