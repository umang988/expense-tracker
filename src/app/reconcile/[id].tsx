import { Ionicons } from '@expo/vector-icons';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { snack } from '../../components/Snackbar';
import { Button, Empty, Group, ListItem, Money, Row, Screen, Section, T } from '../../components/ui';
import { getAccount } from '../../db/database';
import {
  dateInside,
  gapCandidates,
  moveTransactionToAccount,
  openingFix,
  reconcileAccount,
  setGapIgnored,
  setOpeningBalance,
  type AccountReconciliation,
  type Gap,
  type GapCandidate,
} from '../../services/reconcile';
import { emitDataChanged } from '../../store/events';
import { useLoad } from '../../store/useLoad';
import { spacing, useAppTheme } from '../../theme';
import type { Account } from '../../types';
import { fmtDate, fmtDateTime, money } from '../../utils/format';
import { TOLERANCE } from '../../utils/reconcile';

interface Data {
  account: Account | null;
  r: AccountReconciliation | null;
  candidates: Map<string, GapCandidate[]>;
}

export default function BalanceCheck() {
  const { c } = useAppTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const accountId = Number(id);
  const [busy, setBusy] = useState(false);

  const [data, , loaded] = useLoad<Data>(
    async () => {
      const account = await getAccount(accountId);
      if (!account) return { account: null, r: null, candidates: new Map() };
      const r = await reconcileAccount(account);
      const candidates = new Map<string, GapCandidate[]>();
      for (const g of r.open.slice(0, 30)) candidates.set(g.key, await gapCandidates(accountId, g));
      return { account, r, candidates };
    },
    [accountId],
    { account: null, r: null, candidates: new Map() },
  );

  const { account: a, r, candidates } = data;
  if (!a || !r) {
    return <Screen>{loaded ? <Empty icon="help-circle-outline" title="This account no longer exists" /> : null}</Screen>;
  }

  const isCard = a.type === 'credit_card';
  const label = isCard ? 'available limit' : 'balance';
  const openingOff = r.openingDiff != null && Math.abs(r.openingDiff) >= TOLERANCE;
  const issues = r.open.length + (openingOff ? 1 : 0);
  const first = r.points[0];
  const last = r.points[r.points.length - 1];

  const run = async (fn: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await fn();
      emitDataChanged();
      snack(done);
    } catch (e: any) {
      snack(`Couldn't update: ${e?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  };

  const fixOpening = () => {
    const v = openingFix(a, r.openingDiff!);
    run(() => setOpeningBalance(a.id, v), `${isCard ? 'Opening outstanding' : 'Opening balance'} set to ${money(v)}`);
  };

  const addMissing = (g: Gap) =>
    router.push({
      pathname: '/transaction/[id]',
      params: {
        id: 'new',
        accountId: String(a.id),
        amount: String(Math.abs(g.diff)),
        direction: g.diff > 0 ? 'credit' : 'debit',
        date: String(dateInside(g)),
        remark: 'Added from balance check',
      },
    });

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Balance check' }} />

      {r.points.length === 0 ? (
        <Group>
          <Empty
            icon="scan-outline"
            title="No balances to check against"
            subtitle={`None of this account's alerts state the ${label} after the payment, so there's nothing to compare yet. Most banks add it ("Avl Bal") to SMS alerts; some only to emails, so turning on Gmail sync can help.`}
          />
        </Group>
      ) : (
        <View style={{ alignItems: 'center', gap: spacing.sm }}>
          <Ionicons
            name={issues ? 'alert-circle' : 'checkmark-circle'}
            size={48}
            color={issues ? c.warning : c.credit}
            accessibilityElementsHidden
          />
          <T variant="headline" style={{ textAlign: 'center' }}>
            {issues ? `${issues} ${issues === 1 ? 'difference' : 'differences'} with your bank` : 'Matches your bank'}
          </T>
          {issues && r.latestDiff != null && Math.abs(r.latestDiff) >= TOLERANCE ? (
            <View style={{ alignItems: 'center' }}>
              <Money value={Math.abs(r.latestDiff)} size="lg" color={c.warning} />
              <T variant="caption">
                {r.latestDiff > 0 ? `more in the bank's ${label} than the app shows` : `less in the bank's ${label} than the app shows`}
              </T>
            </View>
          ) : null}
          <T variant="caption" style={{ textAlign: 'center' }}>
            Checked against {r.points.length} {r.points.length === 1 ? label : `${label} figures`} from bank alerts
            {first && last && first !== last ? `, ${fmtDate(first.date)} to ${fmtDate(last.date)}` : ''}.
          </T>
        </View>
      )}

      {openingOff ? (
        <Section title="Starting point">
          <Group>
            <T>
              On {fmtDateTime(first.date)} the bank said your {label} was {money(first.balance)}. Going by this account&apos;s{' '}
              {isCard ? 'opening outstanding' : 'opening balance'} and the transactions here, it should have been{' '}
              {money(first.balance - r.openingDiff!)}.
            </T>
            <T variant="subhead">
              This is usually money that was {isCard ? 'already owed' : 'already in the account'} before the app started tracking it.
            </T>
            <Button
              title={`Set ${isCard ? 'opening outstanding' : 'opening balance'} to ${money(openingFix(a, r.openingDiff!))}`}
              variant="tonal"
              onPress={fixOpening}
              disabled={busy}
            />
          </Group>
        </Section>
      ) : null}

      {isCard && a.credit_limit == null && r.points.length ? (
        <Group>
          <T variant="subhead">Set this card&apos;s credit limit to also check its total. Gaps between alerts are checked either way.</T>
          <Button
            title="Edit card"
            variant="text"
            size="sm"
            onPress={() => router.push({ pathname: '/account-form', params: { id: String(a.id) } })}
            style={{ alignSelf: 'flex-start' }}
          />
        </Group>
      ) : null}

      {r.open.length ? (
        <Section
          title="Gaps"
          footer={`Between each pair of alerts, the change in the bank's ${label} should equal the transactions recorded here. These don't.`}
        >
          {r.open.map((g) => (
            <GapCard
              key={g.key}
              g={g}
              label={label}
              accountId={a.id}
              candidates={candidates.get(g.key) ?? []}
              busy={busy}
              onAdd={() => addMissing(g)}
              onIgnore={() => run(() => setGapIgnored(a.id, g, true), 'Difference ignored')}
              onMove={(t) => run(() => moveTransactionToAccount(t.id, a.id), `Moved to ${a.name}`)}
            />
          ))}
        </Section>
      ) : null}

      {r.ignored.length ? (
        <Section title="Ignored">
          <Group divided>
            {r.ignored.map((g) => (
              <ListItem
                key={g.key}
                title={`${money(Math.abs(g.diff))} ${g.diff > 0 ? 'more' : 'less'} than recorded`}
                subtitle={`${fmtDate(g.from.date)} to ${fmtDate(g.to.date)}`}
                trailing={
                  <Button
                    title="Show again"
                    variant="text"
                    size="sm"
                    disabled={busy}
                    onPress={() => run(() => setGapIgnored(a.id, g, false), 'Difference restored')}
                  />
                }
              />
            ))}
          </Group>
        </Section>
      ) : null}
    </Screen>
  );
}

function GapCard({
  g,
  label,
  accountId,
  candidates,
  busy,
  onAdd,
  onIgnore,
  onMove,
}: {
  g: Gap;
  label: string;
  accountId: number;
  candidates: GapCandidate[];
  busy: boolean;
  onAdd: () => void;
  onIgnore: () => void;
  onMove: (t: GapCandidate) => void;
}) {
  const more = g.diff > 0;
  const signed = (n: number) => money(n, { sign: true });
  return (
    <Group>
      <View style={{ gap: spacing.xs }}>
        <Row gap={spacing.sm}>
          <Money value={Math.abs(g.diff)} size="lg" direction={more ? 'credit' : 'debit'} />
          <T variant="subhead">{more ? 'more than recorded' : 'less than recorded'}</T>
        </Row>
        <T variant="caption">
          {fmtDateTime(g.from.date)} to {fmtDateTime(g.to.date)}
        </T>
      </View>
      <T variant="subhead">
        Bank {label}: {money(g.from.balance)} → {money(g.to.balance)} ({signed(g.bankChange)}). Transactions recorded here:{' '}
        {signed(g.recordedChange)}.
      </T>
      <T variant="subhead">
        {more
          ? 'Likely money received without an alert (interest, refund, cashback), or a payment recorded twice.'
          : 'Likely a payment with no alert (bank charges, an auto-debit), or one filed under another account.'}
      </T>

      {candidates.length ? (
        <View style={{ gap: spacing.xs }}>
          <T variant="caption">Possible matches</T>
          {candidates.map((t) => (
            <ListItem
              key={`${t.kind}-${t.id}`}
              icon={t.kind === 'move' ? 'swap-horizontal' : 'copy-outline'}
              title={`${t.merchant ?? t.category} · ${money(t.amount)}`}
              subtitle={
                t.kind === 'move'
                  ? `${t.account_name ? `Filed under ${t.account_name}` : 'No account'} · ${fmtDateTime(t.date)}`
                  : `Recorded here, maybe twice · ${fmtDateTime(t.date)}`
              }
              onPress={() => router.push({ pathname: '/transaction/[id]', params: { id: String(t.id) } })}
              trailing={
                t.kind === 'move' && t.account_id !== accountId ? (
                  <Button title="Move here" variant="text" size="sm" disabled={busy} onPress={() => onMove(t)} />
                ) : undefined
              }
            />
          ))}
        </View>
      ) : null}

      <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
        <Button title={more ? 'Add money in' : 'Add money out'} icon="add" variant="tonal" size="sm" onPress={onAdd} disabled={busy} />
        <Button title="Ignore" variant="text" size="sm" onPress={onIgnore} disabled={busy} />
      </Row>
    </Group>
  );
}
