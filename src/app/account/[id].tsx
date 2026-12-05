import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';
import { TxnRow } from '../../components/TxnRow';
import { Button, Empty, Group, HeaderButton, ListItem, Money, ProgressBar, Row, Screen, Section, T } from '../../components/ui';
import {
  accountSummaries,
  currentCycleStart,
  listCategories,
  listTransactions,
  nextDueDate,
  type AccountSummary,
  type TxnWithAccount,
} from '../../db/database';
import { canReconcile, reconcileAccount, type AccountReconciliation } from '../../services/reconcile';
import { useLoad } from '../../store/useLoad';
import { spacing, useAppTheme } from '../../theme';
import { ACCOUNT_TYPE_LABEL } from '../../types';
import { fmtDate, fmtDateTime } from '../../utils/format';
import { TOLERANCE } from '../../utils/reconcile';

export default function AccountDetail() {
  const { c } = useAppTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const accountId = Number(id);

  const [data, , loaded] = useLoad(
    async () => {
      const s = (await accountSummaries()).find((x) => x.account.id === accountId) ?? null;
      const txns = await listTransactions({ accountId, limit: 30 });
      const cats = await listCategories();
      const recon = s && canReconcile(s.account) ? await reconcileAccount(s.account) : null;
      return { s, txns, recon, icons: new Map(cats.map((x) => [x.name, x.icon])) };
    },
    [accountId],
    null as null | { s: AccountSummary | null; txns: TxnWithAccount[]; recon: AccountReconciliation | null; icons: Map<string, string> },
  );

  if (!data) return <View style={{ flex: 1, backgroundColor: c.bg }} />;
  const { s, txns, recon, icons } = data;
  if (!s) return <Screen>{loaded ? <Empty icon="help-circle-outline" title="This account no longer exists" /> : null}</Screen>;
  const a = s.account;
  const isCard = a.type === 'credit_card';
  const outstanding = Math.max(0, s.computed);
  const due = nextDueDate(a.due_day);
  const meta = [ACCOUNT_TYPE_LABEL[a.type], a.bank, a.last4 ? a.last4.split(',').map((n) => `••${n}`).join(', ') : null].filter(Boolean).join('  ');

  return (
    <Screen>
      <Stack.Screen
        options={{
          title: a.name,
          headerRight: () => <HeaderButton title="Edit" onPress={() => router.push({ pathname: '/account-form', params: { id: String(a.id) } })} />,
        }}
      />

      <View style={{ alignItems: 'center', gap: spacing.sm }}>
        <T variant="subhead">{meta}</T>
        <T variant="subhead">{isCard ? 'To pay' : 'Balance'}</T>
        <Money value={isCard ? outstanding : a.last_balance ?? s.computed} size="hero" weight="700" color={isCard && outstanding > 0 ? c.debit : undefined} />
        {isCard ? (
          due ? (
            <T variant="subhead" role="warning">
              Due {fmtDate(due)}
            </T>
          ) : null
        ) : (
          <T variant="caption" style={{ textAlign: 'center' }}>
            {a.last_balance != null ? `As reported by the bank on ${fmtDateTime(a.last_balance_at!)}` : 'Opening balance plus money in, minus money out'}
          </T>
        )}
      </View>

      {isCard ? (
        <Group>
          <Row style={{ justifyContent: 'space-between' }}>
            <View>
              <T variant="caption">Spent since {fmtDate(currentCycleStart(a.billing_day))}</T>
              <Money value={s.cycleSpend} size="lg" />
            </View>
            {a.credit_limit ? (
              <View style={{ alignItems: 'flex-end' }}>
                <T variant="caption">Available</T>
                <Money value={a.credit_limit - outstanding} size="lg" />
              </View>
            ) : null}
          </Row>
          {a.credit_limit ? <ProgressBar value={outstanding / a.credit_limit} color={outstanding / a.credit_limit > 0.8 ? c.debit : c.primary} /> : null}
          {a.last_balance != null ? (
            <T variant="caption">
              Bank says available limit is ₹{a.last_balance.toLocaleString('en-IN')} ({fmtDateTime(a.last_balance_at!)})
            </T>
          ) : null}
        </Group>
      ) : null}

      {recon ? <BalanceCheckRow accountId={a.id} r={recon} /> : null}

      <Group padded={false} style={{ flexDirection: 'row' }}>
        <View style={{ flex: 1, padding: spacing.lg, gap: spacing.xs }}>
          <T variant="caption">Money in, all time</T>
          <Money value={s.credits} color={c.credit} />
        </View>
        <View style={{ flex: 1, padding: spacing.lg, gap: spacing.xs, borderLeftWidth: 1, borderLeftColor: c.separator }}>
          <T variant="caption">Money out, all time</T>
          <Money value={s.debits} color={c.debit} />
        </View>
      </Group>

      <Section
        title="Recent transactions"
        action={
          txns.length ? (
            <Button
              title="See all"
              variant="text"
              size="sm"
              onPress={() => router.push({ pathname: '/transactions', params: { accountId: String(a.id) } })}
            />
          ) : undefined
        }
      >
        {txns.length ? (
          <Group divided>
            {txns.map((t) => (
              <TxnRow key={t.id} t={t} icon={icons.get(t.category)} />
            ))}
          </Group>
        ) : (
          <Group>
            <Empty title="Nothing here yet" subtitle="Transactions for this account appear as alerts arrive." />
          </Group>
        )}
      </Section>

      <Button
        title="Add transaction"
        variant="tonal"
        icon="add"
        onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: 'new', accountId: String(a.id) } })}
        style={{ alignSelf: 'center' }}
      />
    </Screen>
  );
}

function BalanceCheckRow({ accountId, r }: { accountId: number; r: AccountReconciliation }) {
  const { c } = useAppTheme();
  const issues = r.open.length + (r.openingDiff != null && Math.abs(r.openingDiff) >= TOLERANCE ? 1 : 0);
  const none = r.points.length === 0;
  const subtitle = none
    ? "No balance in this account's alerts yet"
    : issues
      ? `${issues} ${issues === 1 ? 'difference' : 'differences'} with your bank`
      : `Matches your bank, checked against ${r.points.length} alerts`;
  return (
    <Group divided>
      <ListItem
        leading={
          <Ionicons
            name={none ? 'scan-outline' : issues ? 'alert-circle' : 'checkmark-circle'}
            size={22}
            color={none ? c.secondaryLabel : issues ? c.warning : c.credit}
          />
        }
        title="Balance check"
        subtitle={subtitle}
        onPress={() => router.push({ pathname: '/reconcile/[id]', params: { id: String(accountId) } })}
      />
    </Group>
  );
}
