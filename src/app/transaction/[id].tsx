import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Alert, Image, Pressable, View } from 'react-native';
import { AccountFilter } from '../../components/AccountFilter';
import { DateField } from '../../components/DateField';
import { snack } from '../../components/Snackbar';
import { Button, Chip, ChipRow, Field, Group, HeaderButton, Input, Row, Screen, Section, Segmented, SwitchRow, T } from '../../components/ui';
import {
  deleteTransaction,
  getTransaction,
  listAccounts,
  listCategories,
  listEmis,
  listSplits,
  listTags,
  listTxnSources,
  normalizeTags,
  restoreTransaction,
  saveRule,
  saveSplits,
  saveTransaction,
} from '../../db/database';
import { deleteReceipt, pickReceipt } from '../../services/receipts';
import { appChoices } from '../../services/paymentApps';
import { emitDataChanged } from '../../store/events';
import { radius, spacing, useAppTheme } from '../../theme';
import { PAYMENT_MODES, type Account, type Category, type Direction, type Emi, type Transaction, type TxnMessage } from '../../types';
import { fmtDateTime, money, parseAmount } from '../../utils/format';

export default function TransactionForm() {
  const { c } = useAppTheme();
  const {
    id,
    accountId: presetAccount,
    amount: presetAmount,
    direction: presetDirection,
    date: presetDate,
    remark: presetRemark,
  } = useLocalSearchParams<{ id: string; accountId?: string; amount?: string; direction?: Direction; date?: string; remark?: string }>();
  const isNew = id === 'new';
  const [existing, setExisting] = useState<Transaction | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [emis, setEmis] = useState<Emi[]>([]);

  const [amount, setAmount] = useState(presetAmount ?? '');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [direction, setDirection] = useState<Direction>(presetDirection === 'credit' ? 'credit' : 'debit');
  const [accountId, setAccountId] = useState<number | null>(presetAccount ? Number(presetAccount) : null);
  const [category, setCategory] = useState('Other');
  const [mode, setMode] = useState<string | null>(null);
  const [merchant, setMerchant] = useState('');
  const [app, setApp] = useState<string | null>(null);
  const [apps, setApps] = useState<string[]>([]);
  const [remark, setRemark] = useState(presetRemark ?? '');
  const [date, setDate] = useState(() => (presetDate ? Number(presetDate) : Date.now()));
  const [excluded, setExcluded] = useState(false);
  const [emiId, setEmiId] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [messages, setMessages] = useState<TxnMessage[]>([]);
  const [tags, setTags] = useState('');
  const [allTags, setAllTags] = useState<string[]>([]);
  const [receipt, setReceipt] = useState<string | null>(null);
  /** Extra parts of a split payment; whatever they don't cover stays in `category`. */
  const [parts, setParts] = useState<{ category: string; amount: string }[]>([]);
  const [partsError, setPartsError] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      setAccounts(await listAccounts());
      setCategories(await listCategories());
      setEmis((await listEmis()).filter((e) => e.active));
      setApps(await appChoices());
      setAllTags(await listTags());
      if (!isNew) {
        const t = await getTransaction(Number(id));
        if (!t) return;
        setExisting(t);
        setMessages(await listTxnSources(t.id));
        setAmount(String(t.amount));
        setDirection(t.direction);
        setAccountId(t.account_id);
        setCategory(t.category);
        setMode(t.mode);
        setMerchant(t.merchant ?? '');
        setApp(t.app);
        setRemark(t.remark ?? '');
        setDate(t.date);
        setExcluded(!!t.excluded);
        setEmiId(t.emi_id);
        setTags((t.tags ?? '').split(',').filter(Boolean).join(', '));
        setReceipt(t.receipt);
        // Stored parts cover the whole amount; the first one in the main category is the remainder.
        const stored = await listSplits(t.id);
        const main = stored.findIndex((x) => x.category === t.category);
        setParts(stored.filter((_, i) => i !== main).map((x) => ({ category: x.category, amount: String(x.amount) })));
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
    const extra = parts.map((x) => ({ category: x.category, amount: parseAmount(x.amount) ?? 0 }));
    const extraSum = extra.reduce((s2, x) => s2 + x.amount, 0);
    if (extra.some((x) => x.amount <= 0)) return setPartsError('Give every part an amount, or remove it.');
    if (extra.length && extraSum >= amt) return setPartsError(`The parts add up to ${money(extraSum)}, which leaves nothing for ${category}.`);
    setPartsError(null);
    setSaving(true);
    try {
      const transferKind = categories.find((x) => x.name === category)?.kind === 'transfer';
      const txnId = await saveTransaction(
        {
          account_id: accountId,
          amount: amt,
          direction,
          category,
          mode,
          merchant: merchant.trim() || null,
          app,
          remark: remark.trim() || null,
          date,
          source: existing?.source ?? 'manual',
          ref_id: existing?.ref_id ?? null,
          raw: existing?.raw ?? null,
          emi_id: emiId,
          excluded: excluded || (isNew && transferKind) ? 1 : 0,
          tags: normalizeTags(tags),
          receipt,
        },
        isNew ? undefined : Number(id),
      );
      await saveSplits(txnId, extra.length ? [{ category, amount: Math.round((amt - extraSum) * 100) / 100 }, ...extra] : []);
      if (existing?.receipt && existing.receipt !== receipt) deleteReceipt(existing.receipt);
      emitDataChanged();
      router.back();
      if (isNew) snack(`${direction === 'debit' ? 'Expense' : 'Income'} of ${money(amt)} added`);
      const shop = merchant.trim();
      if (existing && shop && existing.category !== category && !extra.length) offerRule(shop, category, transferKind);
    } catch (e: any) {
      snack(`Couldn't save: ${e?.message ?? e}`);
    } finally {
      setSaving(false);
    }
  };

  /** After a recategorise: should this merchant always get this category? */
  const offerRule = (shop: string, cat: string, transfer: boolean) =>
    Alert.alert(`Always put ${shop} in ${cat}?`, 'New payments to this merchant will get this category, and past ones will change to it too.', [
      { text: 'Only this one', style: 'cancel' },
      {
        text: 'Always',
        onPress: async () => {
          const n = await saveRule(shop, cat, transfer);
          emitDataChanged();
          snack(n ? `${n} past transaction${n > 1 ? 's' : ''} moved to ${cat}` : `${shop} will always go in ${cat}`);
        },
      },
    ]);

  const attach = async (from: 'camera' | 'library') => {
    try {
      const uri = await pickReceipt(from);
      if (!uri) return;
      // A photo replaced before saving is never referenced again.
      if (receipt && receipt !== existing?.receipt) deleteReceipt(receipt);
      setReceipt(uri);
    } catch (e: any) {
      snack(e?.message ?? String(e));
    }
  };

  const removeReceipt = () => {
    if (receipt && receipt !== existing?.receipt) deleteReceipt(receipt);
    setReceipt(null);
  };

  const tagList = (normalizeTags(tags) ?? '').split(',').filter(Boolean);
  const addTag = (t: string) => setTags([...tagList, t].join(', '));
  const amt = parseAmount(amount) ?? 0;
  const partsSum = parts.reduce((s2, x) => s2 + (parseAmount(x.amount) ?? 0), 0);
  const setPart = (i: number, patch: Partial<{ category: string; amount: string }>) => {
    setPartsError(null);
    setParts((ps) => ps.map((x, j) => (j === i ? { ...x, ...patch } : x)));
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

      {mode === 'UPI' || app ? (
        <Section title={direction === 'debit' ? 'Paid using' : 'Received in'}>
          <ChipRow<string | null>
            scroll={false}
            value={app}
            onChange={(v) => setApp(v === app ? null : v)}
            options={(app && !apps.includes(app) ? [...apps, app] : apps).map((a) => ({ label: a, value: a }))}
          />
        </Section>
      ) : null}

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

      {direction === 'debit' ? (
        <Section
          title="Split"
          footer={
            parts.length
              ? `${money(Math.max(0, amt - partsSum))} stays in ${category}. Use "Owed to me" for a friend's share: it isn't counted as your spending.`
              : undefined
          }
        >
          {parts.map((p, i) => (
            <Group key={i}>
              <Row>
                <Input
                  value={p.amount}
                  onChangeText={(v) => setPart(i, { amount: v })}
                  keyboardType="decimal-pad"
                  placeholder="₹0"
                  accessibilityLabel={`Amount for part ${i + 2}`}
                  style={{ flex: 1, fontVariant: ['tabular-nums'] }}
                />
                <Pressable
                  onPress={() => setParts((ps) => ps.filter((_, j) => j !== i))}
                  hitSlop={12}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove part ${i + 2}`}
                >
                  <Ionicons name="close-circle" size={24} color={c.tertiaryLabel} />
                </Pressable>
              </Row>
              <ChipRow value={p.category} onChange={(v) => setPart(i, { category: v })} options={visibleCats.map((x) => ({ label: x.name, value: x.name, icon: x.icon as any }))} />
            </Group>
          ))}
          {partsError ? (
            <T variant="caption" role="debit">
              {partsError}
            </T>
          ) : null}
          <Button
            title={parts.length ? 'Add another part' : 'Split into categories'}
            variant="tonal"
            size="sm"
            icon="git-branch-outline"
            onPress={() => setParts((ps) => [...ps, { category: ps.length ? 'Other' : 'Owed to me', amount: '' }])}
            style={{ alignSelf: 'flex-start' }}
          />
        </Section>
      ) : null}

      <Section title="Tags">
        <Input value={tags} onChangeText={setTags} placeholder="goa trip, work" autoCapitalize="none" />
        {allTags.filter((t) => !tagList.includes(t)).length ? (
          <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
            {allTags
              .filter((t) => !tagList.includes(t))
              .slice(0, 8)
              .map((t) => (
                <Chip key={t} label={t} icon="add" onPress={() => addTag(t)} />
              ))}
          </Row>
        ) : null}
      </Section>

      <Section title="Note">
        <Input value={remark} onChangeText={setRemark} placeholder="Anything to remember about this" multiline style={{ minHeight: 80, textAlignVertical: 'top' }} />
      </Section>

      <Section title="Receipt">
        {receipt ? (
          <Row style={{ alignItems: 'flex-start' }}>
            <Pressable onPress={() => router.push({ pathname: '/receipt', params: { uri: receipt } })} accessibilityRole="imagebutton" accessibilityLabel="Open receipt">
              <Image source={{ uri: receipt }} style={{ width: 96, height: 128, borderRadius: radius.md, backgroundColor: c.surfaceAlt }} />
            </Pressable>
            <View style={{ gap: spacing.sm }}>
              <Button title="Replace" variant="tonal" size="sm" icon="camera-outline" onPress={() => attach('camera')} />
              <Button title="Remove" variant="text" size="sm" onPress={removeReceipt} />
            </View>
          </Row>
        ) : (
          <Row gap={spacing.sm}>
            <Button title="Take photo" variant="tonal" size="sm" icon="camera-outline" onPress={() => attach('camera')} />
            <Button title="From gallery" variant="text" size="sm" icon="image-outline" onPress={() => attach('library')} />
          </Row>
        )}
      </Section>

      <Group divided>
        <SwitchRow
          title="Leave out of totals"
          subtitle="For moving money between your own accounts or paying a card bill"
          value={excluded}
          onChange={setExcluded}
        />
      </Group>

      {messages.length ? (
        <Section
          title={messages.length === 1 ? 'Original message' : `${messages.length} messages for this payment`}
          footer={messages.length > 1 ? 'Counted once. These are the alerts, receipts and notifications that reported it.' : undefined}
        >
          <Group divided>
            {messages.map((m) => (
              <View key={m.ref} style={{ paddingVertical: spacing.md, gap: spacing.xs }}>
                <Row gap={spacing.sm} style={{ justifyContent: 'space-between' }}>
                  <T variant="section" style={{ flexShrink: 1 }} numberOfLines={1}>
                    {CHANNEL_LABEL[m.channel]}
                    {m.sender ? ` · ${m.sender}` : ''}
                  </T>
                  <T variant="caption">{ROLE_LABEL[m.role]}</T>
                </Row>
                <T variant="caption">{fmtDateTime(m.date)}</T>
                {m.raw ? (
                  <T variant="subhead" selectable>
                    {m.raw}
                  </T>
                ) : null}
              </View>
            ))}
          </Group>
        </Section>
      ) : existing?.raw ? (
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

const CHANNEL_LABEL: Record<TxnMessage['channel'], string> = { sms: 'SMS', email: 'Email', notification: 'Notification' };

const ROLE_LABEL: Record<TxnMessage['role'], string> = {
  record: 'Recorded from',
  copy: 'Same alert',
  app: 'Payment app',
  receipt: 'Payee receipt',
};
