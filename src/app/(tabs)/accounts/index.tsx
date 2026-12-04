import { router, Stack } from 'expo-router';
import { Pressable, View } from 'react-native';
import { accountIcon } from '../../../components/AccountFilter';
import { Button, Empty, Fab, Group, HeaderButton, IconBubble, Money, ProgressBar, Row, Screen, Section, T } from '../../../components/ui';
import { accountSummaries, nextDueDate, type AccountSummary } from '../../../db/database';
import { useLoad } from '../../../store/useLoad';
import { spacing, useAppTheme } from '../../../theme';
import { fmtDate } from '../../../utils/format';

const addAccount = () => router.push('/account-form');

export function balanceOf(s: AccountSummary) {
  return s.account.last_balance ?? s.computed;
}

function numbers(last4: string | null) {
  return last4 ? last4.split(',').map((n) => `••${n}`).join(', ') : null;
}

function AccountRow({ s }: { s: AccountSummary }) {
  const { c } = useAppTheme();
  const a = s.account;
  const isCard = a.type === 'credit_card';
  const outstanding = Math.max(0, s.computed);
  const due = isCard ? nextDueDate(a.due_day) : null;
  const subtitle = [a.bank, numbers(a.last4)].filter(Boolean).join('  ') || `${s.txnCount} transactions`;
  const used = isCard && a.credit_limit ? outstanding / a.credit_limit : null;

  return (
    <Pressable
      onPress={() => router.push(`/account/${a.id}`)}
      accessibilityRole="button"
      android_ripple={{ color: c.ripple }}
      style={({ pressed }) => ({
        gap: spacing.sm,
        paddingVertical: spacing.md,
        marginHorizontal: -spacing.lg,
        paddingHorizontal: spacing.lg,
        backgroundColor: process.env.EXPO_OS !== 'android' && pressed ? c.surfaceAlt : 'transparent',
      })}
    >
      <Row>
        <IconBubble name={accountIcon(a.type)} />
        <View style={{ flex: 1, gap: 2 }}>
          <T numberOfLines={1}>{a.name}</T>
          <T variant="subhead" numberOfLines={1}>
            {subtitle}
          </T>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 2 }}>
          <Money value={isCard ? outstanding : balanceOf(s)} color={isCard && outstanding > 0 ? c.debit : undefined} />
          <T variant="caption">{isCard ? 'to pay' : a.last_balance != null ? 'as per bank' : 'calculated'}</T>
        </View>
      </Row>
      {used != null ? (
        <View style={{ gap: spacing.xs, paddingLeft: 40 + spacing.md }}>
          <ProgressBar value={used} color={used > 0.8 ? c.debit : c.primary} />
          <T variant="caption">
            {Math.round(used * 100)}% of limit used{due ? `, due ${fmtDate(due)}` : ''}
          </T>
        </View>
      ) : due ? (
        <T variant="caption" role="warning" style={{ paddingLeft: 40 + spacing.md }}>
          Due {fmtDate(due)}
        </T>
      ) : null}
    </Pressable>
  );
}

export default function Accounts() {
  const { c } = useAppTheme();
  const [list, , loaded] = useLoad(accountSummaries, [], [] as AccountSummary[]);
  const banks = list.filter((s) => s.account.type !== 'credit_card');
  const cards = list.filter((s) => s.account.type === 'credit_card');
  const bankTotal = banks.reduce((s, x) => s + balanceOf(x), 0);
  const cardTotal = cards.reduce((s, x) => s + Math.max(0, x.computed), 0);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ headerRight: process.env.EXPO_OS === 'ios' ? () => <HeaderButton icon="add" onPress={addAccount} /> : undefined }} />
      <Screen>
        {list.length ? (
          <View style={{ alignItems: 'center', gap: spacing.sm }}>
            <T variant="subhead">Balance after card dues</T>
            <Money value={bankTotal - cardTotal} size="hero" weight="700" />
            <Row gap={spacing.xl}>
              <View style={{ alignItems: 'center' }}>
                <T variant="caption">In banks</T>
                <Money value={bankTotal} />
              </View>
              <View style={{ width: 1, alignSelf: 'stretch', backgroundColor: c.separator }} />
              <View style={{ alignItems: 'center' }}>
                <T variant="caption">Card dues</T>
                <Money value={cardTotal} color={cardTotal > 0 ? c.debit : undefined} />
              </View>
            </Row>
          </View>
        ) : loaded ? (
          <Group>
            <Empty
              icon="wallet-outline"
              title="No accounts yet"
              subtitle="Accounts appear automatically when a bank SMS mentions one. You can also add bank accounts, cards, cash or wallets yourself."
              action={<Button title="Add account" icon="add" onPress={addAccount} />}
            />
          </Group>
        ) : null}

        {banks.length ? (
          <Section title="Bank accounts, cash and wallets">
            <Group divided>
              {banks.map((s) => (
                <AccountRow key={s.account.id} s={s} />
              ))}
            </Group>
          </Section>
        ) : null}

        {cards.length ? (
          <Section title="Credit cards">
            <Group divided>
              {cards.map((s) => (
                <AccountRow key={s.account.id} s={s} />
              ))}
            </Group>
          </Section>
        ) : null}
      </Screen>
      <Fab onPress={addAccount} label="Add account" />
    </View>
  );
}
