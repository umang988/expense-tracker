import { Ionicons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { AccountFilter, accountIcon } from '../../../components/AccountFilter';
import { BarList, ColumnChart } from '../../../components/Charts';
import { snack } from '../../../components/Snackbar';
import { TxnRow } from '../../../components/TxnRow';
import { Button, Chip, Empty, Fab, Group, HeaderButton, IconBubble, ListItem, Money, ProgressBar, Row, Screen, Section, Segmented, T } from '../../../components/ui';
import {
  accountSummaries,
  budgetProgress,
  categoryBreakdown,
  listAccounts,
  listCategories,
  listEmis,
  listTransactions,
  monthlyExpense,
  nextDueDate,
  TOTAL_BUDGET,
  totals,
} from '../../../db/database';
import { detectRecurring, periodInsights } from '../../../services/insights';
import { usePullToSync } from '../../../services/sync';
import { useLoad } from '../../../store/useLoad';
import { spacing, useAppTheme } from '../../../theme';
import { fmtDate, fmtMonth, money, monthRange, shortMonth } from '../../../utils/format';

type Period = 'month' | '3m' | 'year';

const addTxn = () => router.push('/transaction/new');

function reportSync(added: number) {
  snack(added ? `${added} new transaction${added > 1 ? 's' : ''} imported` : 'Up to date');
}

export default function Dashboard() {
  const { c } = useAppTheme();
  const now = new Date();
  const [accountId, setAccountId] = useState<number | null>(null);
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [period, setPeriod] = useState<Period>('month');
  const [withTransfers, setWithTransfers] = useState(false);
  const [from, to] =
    period === 'month'
      ? monthRange(ym.y, ym.m)
      : period === '3m'
        ? [new Date(now.getFullYear(), now.getMonth() - 2, 1).getTime(), monthRange(now.getFullYear(), now.getMonth())[1]]
        : [new Date(now.getFullYear(), 0, 1).getTime(), new Date(now.getFullYear() + 1, 0, 1).getTime()];
  const pull = usePullToSync(reportSync);

  const load = async () => {
    const f = { accountId, from, to, includeTransfers: withTransfers };
    const [accounts, t, cats, monthly, recent, summaries, emis, categories, budgets, insights, recurring] = await Promise.all([
      listAccounts(),
      totals(f),
      categoryBreakdown(f),
      monthlyExpense(accountId, period === 'year' ? 12 : 6, withTransfers),
      listTransactions({ accountId, limit: 5 }),
      accountSummaries(),
      listEmis(),
      listCategories(),
      period === 'month' && accountId == null ? budgetProgress(from, to) : Promise.resolve([]),
      periodInsights(accountId, from, to, withTransfers),
      detectRecurring(),
    ]);
    return {
      accounts, t, cats, monthly, recent, summaries, emis, budgets, insights, recurring,
      icons: new Map(categories.map((x) => [x.name, x.icon])),
    };
  };
  const [data] = useLoad(load, [accountId, from, to, period, withTransfers], null as Awaited<ReturnType<typeof load>> | null);

  const header = <Stack.Screen options={{ headerRight: process.env.EXPO_OS === 'ios' ? () => <HeaderButton icon="add" onPress={addTxn} /> : undefined }} />;
  if (!data) return <View style={{ flex: 1, backgroundColor: c.bg }}>{header}</View>;

  const { accounts, t, cats, monthly, recent, summaries, emis, icons, budgets, insights, recurring } = data;
  const recurringMonthly = recurring.reduce((sum, x) => sum + x.monthly, 0);
  const periodName = period === 'month' ? fmtMonth(ym.y, ym.m) : period === '3m' ? 'the last 3 months' : String(now.getFullYear());
  const bankTotal = summaries.filter((s) => s.account.type !== 'credit_card').reduce((sum, s) => sum + (s.account.last_balance ?? s.computed), 0);
  const cards = summaries.filter((s) => s.account.type === 'credit_card');
  const cardDues = cards.reduce((sum, s) => sum + Math.max(0, s.computed), 0);
  const emiMonthly = emis.filter((e) => e.active && e.paid_before + e.paid_count < e.tenure_months).reduce((s, e) => s + e.emi_amount, 0);
  const isCurrentMonth = period !== 'month' || (ym.y === now.getFullYear() && ym.m === now.getMonth());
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
        {!isNew ? (
          <Segmented
            value={period}
            onChange={setPeriod}
            options={[
              { label: 'Month', value: 'month' },
              { label: '3 months', value: '3m' },
              { label: 'This year', value: 'year' },
            ]}
          />
        ) : null}

        {/* Hero: the period's spend, set like a ledger total */}
        <View style={{ gap: spacing.md }}>
          <Row style={{ justifyContent: 'space-between' }}>
            {period === 'month' ? (
              <Pressable onPress={() => shiftMonth(-1)} hitSlop={16} accessibilityRole="button" accessibilityLabel="Previous month">
                <Ionicons name="chevron-back" size={22} color={c.secondaryLabel} />
              </Pressable>
            ) : (
              <View style={{ width: 22 }} />
            )}
            <T variant="subhead">{isCurrentMonth ? `Spent so far in ${periodName}` : `Spent in ${periodName}`}</T>
            {period === 'month' ? (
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
            ) : (
              <View style={{ width: 22 }} />
            )}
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
        {!isNew ? (
          <Row style={{ marginTop: -spacing.md }}>
            <Chip
              label="Include transfers"
              icon={withTransfers ? undefined : 'swap-horizontal'}
              selected={withTransfers}
              onPress={() => setWithTransfers((v) => !v)}
            />
          </Row>
        ) : null}

        {insights.length ? (
          <Group divided>
            {insights.map((x) => (
              <ListItem
                key={x.text}
                leading={
                  <IconBubble
                    name={x.icon}
                    size={32}
                    color={x.tone === 'bad' ? c.debit : x.tone === 'good' ? c.credit : c.onPrimaryContainer}
                    bg={c.surfaceAlt}
                  />
                }
                title={x.text}
                onPress={
                  x.category
                    ? () => router.push({ pathname: '/transactions', params: { category: x.category, from: String(from), to: String(to) } })
                    : x.txnId
                      ? () => router.push(`/transaction/${x.txnId}`)
                      : undefined
                }
              />
            ))}
          </Group>
        ) : null}

        {period === 'month' && accountId == null && !isNew ? (
          <Section
            title="Budgets"
            action={
              <Pressable onPress={() => router.push('/budgets')} hitSlop={12} accessibilityRole="link">
                <T variant="subhead" role="primary" style={{ fontWeight: '600' }}>
                  {budgets.length ? 'Edit' : 'Set up'}
                </T>
              </Pressable>
            }
          >
            <Group>
              {budgets.length ? (
                budgets.slice(0, 5).map((b) => {
                  const pct = b.spent / b.amount;
                  return (
                    <View key={b.category} style={{ gap: spacing.xs }}>
                      <Row style={{ justifyContent: 'space-between' }}>
                        <T numberOfLines={1} style={{ flex: 1 }}>
                          {b.category === TOTAL_BUDGET ? 'All spending' : b.category}
                        </T>
                        <T variant="subhead" color={pct >= 1 ? c.debit : undefined} style={{ fontVariant: ['tabular-nums'] }}>
                          {money(Math.round(b.spent))} / {money(b.amount)}
                        </T>
                      </Row>
                      <ProgressBar value={pct} color={pct >= 1 ? c.debit : pct >= 0.8 ? c.warning : c.primary} />
                    </View>
                  );
                })
              ) : (
                <T variant="subhead">Set a monthly limit for your spending or for a category, and get a heads-up at 80%.</T>
              )}
            </Group>
          </Section>
        ) : null}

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
                <T variant="subhead">No spending recorded in {periodName}.</T>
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

        {accountId == null && recurring.length ? (
          <Group divided>
            <ListItem
              leading={<IconBubble name="repeat" size={36} />}
              title="Recurring payments"
              subtitle={`${recurring.length} found: ${recurring.slice(0, 3).map((x) => x.name).join(', ')}${recurring.length > 3 ? '…' : ''}`}
              trailing={
                <View style={{ alignItems: 'flex-end' }}>
                  <Money value={recurringMonthly} />
                  <T variant="caption">a month</T>
                </View>
              }
              onPress={() => router.push('/recurring')}
            />
          </Group>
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
