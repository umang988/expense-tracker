import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { AccountFilter } from '../../components/AccountFilter';
import { DateField } from '../../components/DateField';
import { snack } from '../../components/Snackbar';
import { Button, ChipRow, Field, Group, HeaderButton, Input, Screen, Section, Segmented, SwitchRow, T } from '../../components/ui';
import {
  deleteTransaction,
  getTransaction,
  listAccounts,
  listCategories,
  listEmis,
  restoreTransaction,
  saveTransaction,
} from '../../db/database';
import { emitDataChanged } from '../../store/events';
import { spacing, useAppTheme } from '../../theme';
import { PAYMENT_MODES, type Account, type Category, type Direction, type Emi, type Transaction } from '../../types';
import { fmtDateTime, money, parseAmount } from '../../utils/format';

export default function TransactionForm() {
  const { c } = useAppTheme();
  const { id, accountId: presetAccount } = useLocalSearchParams<{ id: string; accountId?: string }>();
  const isNew = id === 'new';
  const [existing, setExisting] = useState<Transaction | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [emis, setEmis] = useState<Emi[]>([]);

  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [direction, setDirection] = useState<Direction>('debit');
  const [accountId, setAccountId] = useState<number | null>(presetAccount ? Number(presetAccount) : null);
  const [category, setCategory] = useState('Other');
  const [mode, setMode] = useState<string | null>(null);
  const [merchant, setMerchant] = useState('');
  const [remark, setRemark] = useState('');
  const [date, setDate] = useState(() => Date.now());
  const [excluded, setExcluded] = useState(false);
  const [emiId, setEmiId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      setAccounts(await listAccounts());
      setCategories(await listCategories());
      setEmis((await listEmis()).filter((e) => e.active));
      if (!isNew) {
        const t = await getTransaction(Number(id));
        if (!t) return;
        setExisting(t);
        setAmount(String(t.amount));
        setDirection(t.direction);
        setAccountId(t.account_id);
        setCategory(t.category);
        setMode(t.mode);
        setMerchant(t.merchant ?? '');
        setRemark(t.remark ?? '');
        setDate(t.date);
        setExcluded(!!t.excluded);
        setEmiId(t.emi_id);
      }
    })();
  }, [id, isNew]);

  const visibleCats = categories.filter((x) =>
    direction === 'credit' ? x.kind !== 'expense' || x.name === category : x.kind !== 'income' || x.name === category,
  );

  const save = async () => {
    const amt = parseAmount(amount);
    if (!amt || amt <= 0) {
      setAmountError('Enter an amount greater than zero.');
      return;
    }
    setSaving(true);
    try {
      const transferKind = categories.find((x) => x.name === category)?.kind === 'transfer';
      await saveTransaction(
        {
          account_id: accountId,
          amount: amt,
          direction,
          category,
          mode,
          merchant: merchant.trim() || null,
          remark: remark.trim() || null,
          date,
          source: existing?.source ?? 'manual',
          ref_id: existing?.ref_id ?? null,
          raw: existing?.raw ?? null,
          emi_id: emiId,
          excluded: excluded || (isNew && transferKind) ? 1 : 0,
        },
        isNew ? undefined : Number(id),
      );
      emitDataChanged();
      router.back();
      if (isNew) snack(`${direction === 'debit' ? 'Expense' : 'Income'} of ${money(amt)} added`);
    } catch (e: any) {
      snack(`Couldn't save: ${e?.message ?? e}`);
    } finally {
      setSaving(false);
    }
  };

  // Deleting is routine and easy to reverse, so it happens at once with Undo instead of a confirmation.
  const remove = async () => {
    if (!existing) return;
    const snapshot = existing;
    await deleteTransaction(snapshot.id);
    emitDataChanged();
    router.back();
    snack('Transaction deleted', {
      label: 'Undo',
      onPress: async () => {
        await restoreTransaction(snapshot);
        emitDataChanged();
      },
    });
  };

  return (
    <Screen bottomInset={48}>
      <Stack.Screen
        options={{
          title: isNew ? 'New transaction' : 'Edit transaction',
          headerRight: () => <HeaderButton title="Save" onPress={save} disabled={saving} />,
        }}
      />

      <View style={{ gap: spacing.lg }}>
        <Segmented
          value={direction}
          onChange={setDirection}
          options={[
            { label: 'Money out', value: 'debit' },
            { label: 'Money in', value: 'credit' },
          ]}
        />
        <Field label="Amount" error={amountError}>
          <Input
            value={amount}
            onChangeText={(v) => {
              setAmount(v);
              if (amountError) setAmountError(null);
            }}
            keyboardType="decimal-pad"
            placeholder="₹0"
            autoFocus={isNew}
            invalid={!!amountError}
            accessibilityLabel="Amount in rupees"
            style={{ fontSize: 28, fontWeight: '700', fontVariant: ['tabular-nums'], color: direction === 'debit' ? c.debit : c.credit, minHeight: 64 }}
          />
        </Field>
        <Field label={direction === 'debit' ? 'Paid to' : 'Received from'}>
          <Input value={merchant} onChangeText={setMerchant} placeholder="Shop, person or UPI ID" />
        </Field>
        <Field label="When">
          <DateField value={date} onChange={setDate} />
        </Field>
      </View>

      <Section title="Category">
        <ChipRow scroll={false} value={category} onChange={setCategory} options={visibleCats.map((x) => ({ label: x.name, value: x.name, icon: x.icon as any }))} />
      </Section>

      <Section title="Account">
        {accounts.length ? (
          <AccountFilter accounts={accounts} value={accountId} onChange={setAccountId} allLabel="None" scroll={false} />
        ) : (
          <T variant="subhead">No accounts yet. You can add them from the Accounts tab.</T>
        )}
      </Section>

      <Section title="Paid by">
        <ChipRow<string | null> scroll={false} value={mode} onChange={(v) => setMode(v === mode ? null : v)} options={PAYMENT_MODES.map((m) => ({ label: m, value: m }))} />
      </Section>

      {direction === 'debit' && emis.length ? (
        <Section title="Part of an EMI?">
          <ChipRow<number | null>
            scroll={false}
            value={emiId}
            onChange={(v) => {
              setEmiId(v);
              if (v) setCategory('EMI');
            }}
            options={[{ label: 'No', value: null }, ...emis.map((e) => ({ label: e.name, value: e.id }))]}
          />
        </Section>
      ) : null}

      <Section title="Note">
        <Input value={remark} onChangeText={setRemark} placeholder="Anything to remember about this" multiline style={{ minHeight: 80, textAlignVertical: 'top' }} />
      </Section>

      <Group divided>
        <SwitchRow
          title="Leave out of totals"
          subtitle="For moving money between your own accounts or paying a card bill"
          value={excluded}
          onChange={setExcluded}
        />
      </Group>

      {existing?.raw ? (
        <Section title={existing.source === 'sms' ? 'Original SMS' : 'Original email'}>
          <Group>
            <T variant="caption">{fmtDateTime(existing.date)}</T>
            <T variant="subhead" selectable>
              {existing.raw}
            </T>
          </Group>
        </Section>
      ) : null}

      {!isNew ? <Button title="Delete transaction" variant="destructive" icon="trash-outline" onPress={remove} style={{ alignSelf: 'center' }} /> : null}
    </Screen>
  );
}
