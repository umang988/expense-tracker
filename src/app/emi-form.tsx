import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { AccountFilter } from '../components/AccountFilter';
import { DateField } from '../components/DateField';
import { snack } from '../components/Snackbar';
import { TxnRow } from '../components/TxnRow';
import { Button, Field, Group, HeaderButton, Input, Row, Screen, Section, SwitchRow, T } from '../components/ui';
import { deleteEmi, getEmi, listAccounts, listTransactions, saveEmi, type TxnWithAccount } from '../db/database';
import { emitDataChanged } from '../store/events';
import { spacing } from '../theme';
import type { Account } from '../types';
import { calcEmi } from '../utils/emi';
import { money, parseAmount } from '../utils/format';

type Errors = Partial<Record<'name' | 'amount' | 'tenure', string>>;

export default function EmiForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = !!id;
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [payments, setPayments] = useState<TxnWithAccount[]>([]);
  const [name, setName] = useState('');
  const [lender, setLender] = useState('');
  const [accountId, setAccountId] = useState<number | null>(null);
  const [principal, setPrincipal] = useState('');
  const [rate, setRate] = useState('');
  const [tenure, setTenure] = useState('');
  const [emiAmount, setEmiAmount] = useState('');
  const [start, setStart] = useState(() => Date.now());
  const [paidBefore, setPaidBefore] = useState('');
  const [active, setActive] = useState(true);
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Errors>({});

  useEffect(() => {
    listAccounts().then(setAccounts);
    if (!id) return;
    getEmi(Number(id)).then((e) => {
      if (!e) return;
      setName(e.name);
      setLender(e.lender ?? '');
      setAccountId(e.account_id);
      setPrincipal(e.principal ? String(e.principal) : '');
      setRate(e.interest_rate != null ? String(e.interest_rate) : '');
      setTenure(String(e.tenure_months));
      setEmiAmount(String(e.emi_amount));
      setStart(e.start_date);
      setPaidBefore(e.paid_before ? String(e.paid_before) : '');
      setActive(!!e.active);
      setNotes(e.notes ?? '');
    });
    listTransactions({ emiId: Number(id), limit: 500 }).then(setPayments);
  }, [id]);

  const p = parseAmount(principal);
  const r = parseAmount(rate);
  const n = parseInt(tenure, 10);
  const suggested = p && n > 0 && r != null ? Math.round(calcEmi(p, r, n)) : null;
  const clear = (k: keyof Errors) => errors[k] && setErrors((e) => ({ ...e, [k]: undefined }));

  const save = async () => {
    const amt = parseAmount(emiAmount) ?? suggested;
    const next: Errors = {};
    if (!name.trim()) next.name = 'Give the EMI a name.';
    if (!amt || amt <= 0) next.amount = 'Enter the monthly amount, or fill loan amount, interest and months to calculate it.';
    if (!(n > 0)) next.tenure = 'Enter how many months it runs.';
    setErrors(next);
    if (Object.keys(next).length) return;
    await saveEmi(
      {
        name: name.trim(),
        lender: lender.trim() || null,
        account_id: accountId,
        principal: p,
        emi_amount: amt!,
        interest_rate: r,
        start_date: start,
        tenure_months: n,
        paid_before: Math.max(0, parseInt(paidBefore, 10) || 0),
        active: active ? 1 : 0,
        notes: notes.trim() || null,
      },
      editing ? Number(id) : undefined,
    );
    emitDataChanged();
    router.back();
    if (!editing) snack(`${name.trim()} added`);
  };

  const remove = () =>
    Alert.alert(`Delete ${name}?`, 'Payments already recorded stay as normal transactions.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteEmi(Number(id));
          emitDataChanged();
          router.back();
          snack('EMI deleted');
        },
      },
    ]);

  return (
    <Screen bottomInset={48}>
      <Stack.Screen options={{ title: editing ? 'Edit EMI' : 'New EMI', headerRight: () => <HeaderButton title="Save" onPress={save} /> }} />

      <View style={{ gap: spacing.lg }}>
        <Field label="Name" error={errors.name}>
          <Input value={name} onChangeText={(v) => { setName(v); clear('name'); }} invalid={!!errors.name} placeholder="Home loan, iPhone EMI…" />
        </Field>
        <Field label="Lender">
          <Input value={lender} onChangeText={setLender} placeholder="HDFC Bank, Bajaj Finserv…" />
        </Field>
      </View>

      <Section title="Loan details" footer="Fill these three to calculate the monthly amount. Use 0% for no-cost EMIs.">
        <Row style={{ alignItems: 'flex-start' }}>
          <View style={{ flex: 3 }}>
            <Field label="Loan amount">
              <Input value={principal} onChangeText={setPrincipal} keyboardType="decimal-pad" placeholder="₹" />
            </Field>
          </View>
          <View style={{ flex: 2 }}>
            <Field label="Interest % a year">
              <Input value={rate} onChangeText={setRate} keyboardType="decimal-pad" placeholder="10.5" />
            </Field>
          </View>
        </Row>
        <Field label="Months" error={errors.tenure}>
          <Input value={tenure} onChangeText={(v) => { setTenure(v); clear('tenure'); }} invalid={!!errors.tenure} keyboardType="number-pad" placeholder="12" />
        </Field>
      </Section>

      <View style={{ gap: spacing.lg }}>
        <Field
          label="Monthly EMI"
          error={errors.amount}
          hint={suggested ? `Works out to ${money(suggested)}. Leave empty to use that.` : undefined}
        >
          <Input
            value={emiAmount}
            onChangeText={(v) => { setEmiAmount(v); clear('amount'); }}
            invalid={!!errors.amount}
            keyboardType="decimal-pad"
            placeholder={suggested ? `₹${suggested}` : '₹'}
          />
        </Field>
        <Field label="First EMI date">
          <DateField value={start} onChange={setStart} withTime={false} />
        </Field>
        <Field label="EMIs paid before you started using this app" hint="Used to show how far along the EMI is.">
          <Input value={paidBefore} onChangeText={setPaidBefore} keyboardType="number-pad" placeholder="0" />
        </Field>
      </View>

      <Section title="Paid from">
        {accounts.length ? (
          <AccountFilter accounts={accounts} value={accountId} onChange={setAccountId} allLabel="Not set" scroll={false} />
        ) : (
          <T variant="subhead">No accounts yet.</T>
        )}
      </Section>

      <Section title="Note">
        <Input value={notes} onChangeText={setNotes} placeholder="Loan account number, etc." multiline style={{ minHeight: 72, textAlignVertical: 'top' }} />
      </Section>

      {editing ? (
        <Group divided>
          <SwitchRow title="Running" subtitle="Turn off for closed or foreclosed loans" value={active} onChange={setActive} />
        </Group>
      ) : null}

      {editing ? (
        <Section title={payments.length ? `Payments recorded (${payments.length})` : 'Payments recorded'}>
          {payments.length ? (
            <Group divided>
              {payments.map((t) => (
                <TxnRow key={t.id} t={t} />
              ))}
            </Group>
          ) : (
            <T variant="subhead" style={{ paddingHorizontal: spacing.xs }}>
              {'None yet. Tap "Mark this month paid" on the EMIs tab, or link a transaction to this EMI.'}
            </T>
          )}
        </Section>
      ) : null}

      {editing ? <Button title="Delete EMI" variant="destructive" icon="trash-outline" onPress={remove} style={{ alignSelf: 'center' }} /> : null}
    </Screen>
  );
}
