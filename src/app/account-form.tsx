import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { BankPicker } from '../components/BankPicker';
import { snack } from '../components/Snackbar';
import { Button, ChipRow, Field, Group, HeaderButton, Input, Row, Screen, Section, SwitchRow } from '../components/ui';
import { deleteAccount, getAccount, listAccounts, saveAccount, splitLast4 } from '../db/database';
import { emitDataChanged } from '../store/events';
import { spacing } from '../theme';
import { ACCOUNT_TYPE_LABEL, type AccountType } from '../types';
import { parseAmount } from '../utils/format';

function intOrNull(s: string, min: number, max: number): number | null {
  const n = parseInt(s, 10);
  return Number.isFinite(n) && n >= min && n <= max ? n : null;
}

const TYPE_ICON = { bank: 'business', credit_card: 'card', cash: 'cash', wallet: 'wallet' } as const;

export default function AccountForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const editing = !!id;
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [type, setType] = useState<AccountType>('bank');
  const [bank, setBank] = useState('');
  const [last4, setLast4] = useState('');
  const [opening, setOpening] = useState('');
  const [limit, setLimit] = useState('');
  const [billingDay, setBillingDay] = useState('');
  const [dueDay, setDueDay] = useState('');
  const [dayError, setDayError] = useState<string | null>(null);
  const [archived, setArchived] = useState(false);
  const [hasOthers, setHasOthers] = useState(false);

  useEffect(() => {
    if (!id) return;
    getAccount(Number(id)).then((a) => {
      if (!a) return;
      setName(a.name);
      setType(a.type);
      setBank(a.bank ?? '');
      setLast4(a.last4 ?? '');
      setOpening(a.opening_balance ? String(a.opening_balance) : '');
      setLimit(a.credit_limit ? String(a.credit_limit) : '');
      setBillingDay(a.billing_day ? String(a.billing_day) : '');
      setDueDay(a.due_day ? String(a.due_day) : '');
      setArchived(!!a.archived);
    });
    listAccounts().then((all) => setHasOthers(all.some((a) => a.id !== Number(id))));
  }, [id]);

  const isCard = type === 'credit_card';
  const suggestedName = (b: string, t: AccountType) => (b ? `${b} ${t === 'credit_card' ? 'Card' : 'Savings'}` : '');

  /** Picking a bank fills in the name too, unless the user already typed their own. */
  const pickBank = (b: string) => {
    if (!name.trim() || name === suggestedName(bank, type)) {
      setName(suggestedName(b, type));
      setNameError(null);
    }
    setBank(b);
  };

  const save = async () => {
    if (!name.trim()) {
      setNameError('Give the account a name.');
      return;
    }
    if (isCard && ((billingDay && !intOrNull(billingDay, 1, 31)) || (dueDay && !intOrNull(dueDay, 1, 31)))) {
      setDayError('Days must be between 1 and 31.');
      return;
    }
    await saveAccount(
      {
        name: name.trim(),
        type,
        bank: bank.trim() || null,
        last4: splitLast4(last4).join(',') || null,
        color: null,
        opening_balance: parseAmount(opening) ?? 0,
        credit_limit: isCard ? parseAmount(limit) : null,
        billing_day: isCard ? intOrNull(billingDay, 1, 31) : null,
        due_day: isCard ? intOrNull(dueDay, 1, 31) : null,
        archived: archived ? 1 : 0,
      },
      editing ? Number(id) : undefined,
    );
    emitDataChanged();
    router.back();
    if (!editing) snack(`${name.trim()} added`);
  };

  // Rare and not undoable: confirm natively, with the choice that matters.
  const remove = () =>
    Alert.alert(`Delete ${name}?`, 'What should happen to its transactions?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Keep them',
        onPress: async () => {
          await deleteAccount(Number(id), false);
          emitDataChanged();
          router.dismissAll();
          snack('Account deleted, transactions kept');
        },
      },
      {
        text: 'Delete them too',
        style: 'destructive',
        onPress: async () => {
          await deleteAccount(Number(id), true);
          emitDataChanged();
          router.dismissAll();
          snack('Account and its transactions deleted');
        },
      },
    ]);

  return (
    <Screen bottomInset={48}>
      <Stack.Screen
        options={{ title: editing ? 'Edit account' : 'New account', headerRight: () => <HeaderButton title="Save" onPress={save} /> }}
      />
      <Section title="Type">
        <ChipRow
          scroll={false}
          value={type}
          onChange={(t) => {
            if (bank && name === suggestedName(bank, type)) setName(suggestedName(bank, t));
            setType(t);
          }}
          options={(Object.keys(ACCOUNT_TYPE_LABEL) as AccountType[]).map((t) => ({ label: ACCOUNT_TYPE_LABEL[t], value: t, icon: TYPE_ICON[t] }))}
        />
      </Section>

      <View style={{ gap: spacing.lg }}>
        <Field label="Name" error={nameError}>
          <Input
            value={name}
            onChangeText={(v) => {
              setName(v);
              if (nameError) setNameError(null);
            }}
            invalid={!!nameError}
            placeholder={isCard ? 'HDFC Millennia' : type === 'bank' ? 'SBI Savings' : type === 'wallet' ? 'Paytm' : 'Cash in hand'}
          />
        </Field>
        {type === 'bank' || isCard ? (
          <>
            <Field label={isCard ? 'Card from' : 'Bank'}>
              <BankPicker value={bank} onChange={pickBank} cards={isCard} />
            </Field>
            <Field
              label={isCard ? 'Last 4 digits of the card' : 'Last 4 digits'}
              hint={
                isCard
                  ? 'Matches card alerts to this account.'
                  : 'Matches alerts to this account. Add the debit card too, separated by a comma: 1234, 5678'
              }
            >
              <Input value={last4} onChangeText={setLast4} keyboardType="numbers-and-punctuation" placeholder="1234" />
            </Field>
          </>
        ) : null}
        <Field
          label={isCard ? 'Amount owed when you started tracking' : 'Balance before tracking started'}
          hint={isCard ? 'Leave empty if the card was fully paid.' : "If your bank's SMS include the balance, the app shows that instead."}
        >
          <Input value={opening} onChangeText={setOpening} keyboardType="decimal-pad" placeholder="₹0" />
        </Field>
        {isCard ? (
          <>
            <Field label="Credit limit">
              <Input value={limit} onChangeText={setLimit} keyboardType="decimal-pad" placeholder="₹2,00,000" />
            </Field>
            <Row style={{ alignItems: 'flex-start' }}>
              <View style={{ flex: 1 }}>
                <Field label="Statement day" hint="Day the bill is made" error={dayError}>
                  <Input value={billingDay} onChangeText={(v) => { setBillingDay(v); setDayError(null); }} keyboardType="number-pad" maxLength={2} placeholder="15" />
                </Field>
              </View>
              <View style={{ flex: 1 }}>
                <Field label="Due day" hint="Day payment is due">
                  <Input value={dueDay} onChangeText={(v) => { setDueDay(v); setDayError(null); }} keyboardType="number-pad" maxLength={2} placeholder="5" />
                </Field>
              </View>
            </Row>
          </>
        ) : null}
      </View>

      {editing ? (
        <Group divided>
          <SwitchRow title="Hide this account" subtitle="Keeps its history but removes it from lists and filters" value={archived} onChange={setArchived} />
        </Group>
      ) : null}

      {editing ? (
        <View style={{ gap: spacing.sm, alignItems: 'center' }}>
          {hasOthers ? (
            <Button title="Merge into another account" variant="text" icon="git-merge-outline" onPress={() => router.push({ pathname: '/merge-account', params: { id: String(id) } })} />
          ) : null}
          <Button title="Delete account" variant="destructive" icon="trash-outline" onPress={remove} />
        </View>
      ) : null}
    </Screen>
  );
}
