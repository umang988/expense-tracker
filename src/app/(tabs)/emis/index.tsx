import { router, Stack } from 'expo-router';
import { Pressable, View } from 'react-native';
import { snack } from '../../../components/Snackbar';
import { Button, Empty, Fab, Group, HeaderButton, IconBubble, Money, ProgressBar, Row, Screen, Section, T } from '../../../components/ui';
import { deleteTransaction, listEmis, saveTransaction } from '../../../db/database';
import { emitDataChanged } from '../../../store/events';
import { useLoad } from '../../../store/useLoad';
import { spacing, useAppTheme } from '../../../theme';
import type { Emi } from '../../../types';
import { emiStatus, type EmiStatus } from '../../../utils/emi';
import { fmtDate, money } from '../../../utils/format';

type EmiRow = Emi & { paid_count: number; last_paid: number | null };

const addEmi = () => router.push('/emi-form');

async function recordPayment(e: EmiRow, due: number | null) {
  const now = Date.now();
  const id = await saveTransaction({
    account_id: e.account_id,
    amount: e.emi_amount,
    direction: 'debit',
    category: 'EMI',
    mode: 'Auto-debit',
    merchant: e.lender || e.name,
    app: null,
    remark: due ? `EMI for ${fmtDate(due)}` : 'EMI',
    date: due && due < now ? due : now,
    source: 'manual',
    ref_id: null,
    raw: null,
    emi_id: e.id,
    excluded: 0,
  });
  emitDataChanged();
  snack(`Recorded ${money(e.emi_amount)} for ${e.name}`, {
    label: 'Undo',
    onPress: async () => {
      await deleteTransaction(id);
      emitDataChanged();
    },
  });
}

function EmiItem({ e, s }: { e: EmiRow; s: EmiStatus }) {
  const { c } = useAppTheme();
  const running = !!e.active && !s.done;
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/emi-form', params: { id: String(e.id) } })}
      accessibilityRole="button"
      android_ripple={{ color: c.ripple }}
      style={({ pressed }) => ({
        gap: spacing.sm,
        paddingVertical: spacing.lg,
        marginHorizontal: -spacing.lg,
        paddingHorizontal: spacing.lg,
        opacity: running ? 1 : 0.65,
        backgroundColor: process.env.EXPO_OS !== 'android' && pressed ? c.surfaceAlt : 'transparent',
      })}
    >
      <Row>
        <IconBubble name={s.done ? 'checkmark-done' : 'repeat'} />
        <View style={{ flex: 1, gap: 2 }}>
          <T numberOfLines={1}>{e.name}</T>
          <T variant="subhead" numberOfLines={1}>
            {e.lender ? `${e.lender}, ` : ''}
            {s.paid} of {e.tenure_months} paid
          </T>
        </View>
        <Money value={e.emi_amount} />
      </Row>
      <View style={{ gap: spacing.sm, paddingLeft: 40 + spacing.md }}>
        <ProgressBar value={s.paid / e.tenure_months} color={s.done ? c.credit : undefined} />
        <Row style={{ justifyContent: 'space-between' }}>
          {s.done ? (
            <T variant="caption" role="credit">
              Completed
            </T>
          ) : !e.active ? (
            <T variant="caption">Paused</T>
          ) : (
            <T variant="caption" role={s.overdue ? 'debit' : 'secondary'}>
              {s.overdue ? 'Overdue since ' : 'Next on '}
              {s.nextDue ? fmtDate(s.nextDue) : ''}
            </T>
          )}
          <T variant="caption">Ends {fmtDate(s.endDate)}</T>
        </Row>
        {s.principalLeft != null && running ? <T variant="caption">About {money(Math.round(s.principalLeft))} of the loan left</T> : null}
        {running ? (
          <Button title="Mark this month paid" variant="tonal" size="sm" icon="checkmark" onPress={() => recordPayment(e, s.nextDue)} style={{ alignSelf: 'flex-start' }} />
        ) : null}
      </View>
    </Pressable>
  );
}

export default function Emis() {
  const [emis, , loaded] = useLoad(listEmis, [], [] as EmiRow[]);
  const items = emis.map((e) => ({ e, s: emiStatus(e) }));
  const running = items.filter((x) => x.e.active && !x.s.done);
  const finished = items.filter((x) => !(x.e.active && !x.s.done));
  const monthly = running.reduce((s, x) => s + x.e.emi_amount, 0);
  const payable = running.reduce((s, x) => s + x.s.remainingPayable, 0);
  const overdue = running.filter((x) => x.s.overdue).length;

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ headerRight: process.env.EXPO_OS === 'ios' ? () => <HeaderButton icon="add" onPress={addEmi} /> : undefined }} />
      <Screen>
        {items.length ? (
          <View style={{ alignItems: 'center', gap: spacing.sm }}>
            <T variant="subhead">Paid towards EMIs each month</T>
            <Money value={monthly} size="hero" weight="700" />
            <T variant="subhead">
              {money(payable)} left across {running.length} {running.length === 1 ? 'EMI' : 'EMIs'}
            </T>
            {overdue ? (
              <T variant="subhead" role="debit">
                {overdue} overdue
              </T>
            ) : null}
          </View>
        ) : loaded ? (
          <Group>
            <Empty
              icon="repeat-outline"
              title="No EMIs tracked"
              subtitle="Add a loan or a no-cost EMI to see what's left and when it's due. Bank debits that match an EMI amount are linked automatically."
              action={<Button title="Add EMI" icon="add" onPress={addEmi} />}
            />
          </Group>
        ) : null}

        {running.length ? (
          <Section title="Running">
            <Group divided>
              {running.map(({ e, s }) => (
                <EmiItem key={e.id} e={e} s={s} />
              ))}
            </Group>
          </Section>
        ) : null}

        {finished.length ? (
          <Section title="Finished or paused">
            <Group divided>
              {finished.map(({ e, s }) => (
                <EmiItem key={e.id} e={e} s={s} />
              ))}
            </Group>
          </Section>
        ) : null}
      </Screen>
      <Fab onPress={addEmi} label="Add EMI" />
    </View>
  );
}
