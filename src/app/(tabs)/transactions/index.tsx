import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BackHandler, SectionList, View } from 'react-native';
import { AccountFilter } from '../../../components/AccountFilter';
import { snack } from '../../../components/Snackbar';
import { TxnRow } from '../../../components/TxnRow';
import { Button, Chip, ChipRow, Divider, Empty, Fab, HeaderButton, Input, Money, Row, Segmented, T } from '../../../components/ui';
import {
  deleteTransactions,
  getTransactions,
  listAccounts,
  listCategories,
  listTags,
  listTransactions,
  restoreTransaction,
  type TxnWithAccount,
} from '../../../db/database';
import { emitDataChanged } from '../../../store/events';
import { setPicked } from '../../../store/selection';
import { usePullToSync } from '../../../services/sync';
import { useLoad } from '../../../store/useLoad';
import { radius, spacing, useAppTheme } from '../../../theme';
import { dayLabel, fmtDate, parseAmount } from '../../../utils/format';

type DaySection = { title: string; net: number; data: TxnWithAccount[] };

const addTxn = () => router.push('/transaction/new');
const reportSync = (added: number) => snack(added ? `${added} new transaction${added > 1 ? 's' : ''} imported` : 'Up to date');

export default function Transactions() {
  const { c } = useAppTheme();
  const params = useLocalSearchParams<{ category?: string; from?: string; to?: string; accountId?: string; search?: string; tag?: string; review?: string }>();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [amountOpen, setAmountOpen] = useState(false);
  const [tagsOpen, setTagsOpen] = useState(false);
  const [minText, setMinText] = useState('');
  const [maxText, setMaxText] = useState('');
  const minAmount = parseAmount(minText) ?? undefined;
  const maxAmount = parseAmount(maxText) ?? undefined;
  const selecting = selected.size > 0;
  const [dir, setDir] = useState<'all' | 'debit' | 'credit'>('all');
  const pull = usePullToSync(reportSync);
  // Filters that other screens can link to live in the route params.
  const accountId = params.accountId ? Number(params.accountId) : null;
  const category = params.category || undefined;
  const from = params.from ? Number(params.from) : undefined;
  const to = params.to ? Number(params.to) : undefined;
  const linkedSearch = params.search || undefined;
  const tag = params.tag || undefined;
  const needsReview = params.review === '1';
  const query = search.trim() || linkedSearch;
  const setAccountId = useCallback((id: number | null) => router.setParams({ accountId: id == null ? '' : String(id) }), []);

  const [data, , loaded] = useLoad(
    async () => {
      const [accounts, txns, cats, tags] = await Promise.all([
        listAccounts(),
        listTransactions({
          accountId,
          search: query,
          direction: dir === 'all' ? undefined : dir,
          category,
          from,
          to,
          tag,
          needsReview,
          minAmount,
          maxAmount,
          limit: 1000,
        }),
        listCategories(),
        listTags(),
      ]);
      return { accounts, txns, tags, icons: new Map(cats.map((x) => [x.name, x.icon])) };
    },
    [accountId, query, dir, category, from, to, tag, needsReview, minAmount, maxAmount],
    { accounts: [], txns: [] as TxnWithAccount[], tags: [] as string[], icons: new Map<string, string>() },
  );

  const toggle = useCallback((id: number) => {
    setSelected((cur) => {
      const next = new Set(cur);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const clearSelection = useCallback(() => setSelected(new Set()), []);

  // Android back leaves selection mode before leaving the screen.
  useEffect(() => {
    if (!selecting) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      clearSelection();
      return true;
    });
    return () => sub.remove();
  }, [selecting, clearSelection]);

  const recategorise = () => {
    setPicked([...selected]);
    clearSelection();
    router.push('/bulk-category');
  };

  const removeSelected = async () => {
    const ids = [...selected];
    const snapshot = await getTransactions(ids);
    await deleteTransactions(ids);
    clearSelection();
    emitDataChanged();
    snack(`${ids.length} transaction${ids.length > 1 ? 's' : ''} deleted`, {
      label: 'Undo',
      onPress: async () => {
        for (const t of snapshot) await restoreTransaction(t);
        emitDataChanged();
      },
    });
  };

  const sections = useMemo(() => {
    const groups: DaySection[] = [];
    let key = '';
    for (const t of data.txns) {
      const k = new Date(t.date).toDateString();
      if (k !== key) {
        groups.push({ title: dayLabel(t.date), net: 0, data: [] });
        key = k;
      }
      const g = groups[groups.length - 1];
      g.data.push(t);
      if (!t.excluded) g.net += t.direction === 'debit' ? -t.amount : t.amount;
    }
    return groups;
  }, [data.txns]);

  const sum = useMemo(
    () =>
      data.txns.reduce(
        (s, t) => (t.excluded ? s : { in: s.in + (t.direction === 'credit' ? t.amount : 0), out: s.out + (t.direction === 'debit' ? t.amount : 0) }),
        { in: 0, out: 0 },
      ),
    [data.txns],
  );

  const renderItem = useCallback(
    ({ item, index, section }: { item: TxnWithAccount; index: number; section: DaySection }) => {
      const first = index === 0;
      const last = index === section.data.length - 1;
      return (
        <View
          style={{
            backgroundColor: c.surface,
            paddingHorizontal: spacing.lg,
            overflow: 'hidden',
            borderTopLeftRadius: first ? radius.lg : 0,
            borderTopRightRadius: first ? radius.lg : 0,
            borderBottomLeftRadius: last ? radius.lg : 0,
            borderBottomRightRadius: last ? radius.lg : 0,
          }}
        >
          {first ? null : <Divider />}
          <TxnRow t={item} icon={data.icons.get(item.category)} selecting={selecting} selected={selected.has(item.id)} onToggle={toggle} />
        </View>
      );
    },
    [c.surface, data.icons, selecting, selected, toggle],
  );

  const renderSectionHeader = useCallback(
    ({ section }: { section: DaySection }) => (
      <Row style={{ justifyContent: 'space-between', backgroundColor: c.bg, paddingTop: spacing.lg, paddingBottom: spacing.sm, paddingHorizontal: spacing.xs }}>
        <T variant="section" role="primary">
          {section.title}
        </T>
        <T variant="subhead" style={{ fontVariant: ['tabular-nums'] }}>
          {section.net >= 0 ? '+' : '−'}₹{Math.abs(Math.round(section.net)).toLocaleString('en-IN')}
        </T>
      </Row>
    ),
    [c.bg],
  );

  const filtered = !!(category || from || linkedSearch || tag || needsReview || minAmount != null || maxAmount != null);
  const header = (
    <View style={{ gap: spacing.md, paddingTop: spacing.sm }}>
      {data.accounts.length > 1 ? <AccountFilter accounts={data.accounts} value={accountId} onChange={setAccountId} /> : null}
      <Segmented
        value={dir}
        onChange={setDir}
        options={[
          { label: 'All', value: 'all' },
          { label: 'Spent', value: 'debit' },
          { label: 'Received', value: 'credit' },
        ]}
      />
      <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
        <Chip label="Needs review" icon={needsReview ? 'close' : 'alert-circle-outline'} selected={needsReview} onPress={() => router.setParams({ review: needsReview ? '' : '1' })} />
        <Chip
          label={minAmount != null || maxAmount != null ? `₹${minText || '0'} – ${maxText ? `₹${maxText}` : 'any'}` : 'Amount'}
          icon="cash-outline"
          selected={amountOpen || minAmount != null || maxAmount != null}
          onPress={() => setAmountOpen((v) => !v)}
        />
        {data.tags.length ? (
          <Chip label={tag ? `#${tag}` : 'Tags'} icon={tag ? 'close' : 'pricetag-outline'} selected={!!tag || tagsOpen} onPress={() => (tag ? router.setParams({ tag: '' }) : setTagsOpen((v) => !v))} />
        ) : null}
      </Row>
      {amountOpen ? (
        <Row gap={spacing.sm}>
          <Input value={minText} onChangeText={setMinText} keyboardType="number-pad" placeholder="Min ₹" accessibilityLabel="Minimum amount" style={{ flex: 1, minHeight: 44, paddingVertical: spacing.xs }} />
          <T variant="subhead">to</T>
          <Input value={maxText} onChangeText={setMaxText} keyboardType="number-pad" placeholder="Max ₹" accessibilityLabel="Maximum amount" style={{ flex: 1, minHeight: 44, paddingVertical: spacing.xs }} />
          {minText || maxText ? (
            <Button title="Clear" variant="text" size="sm" onPress={() => { setMinText(''); setMaxText(''); }} />
          ) : null}
        </Row>
      ) : null}
      {tagsOpen && !tag ? (
        <ChipRow<string | null>
          value={null}
          onChange={(v) => {
            setTagsOpen(false);
            router.setParams({ tag: v ?? '' });
          }}
          options={data.tags.map((x) => ({ label: `#${x}`, value: x }))}
        />
      ) : null}
      {category || from || linkedSearch ? (
        <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
          {linkedSearch ? <Chip label={`"${linkedSearch}"`} icon="close" selected onPress={() => router.setParams({ search: '' })} /> : null}
          {category ? <Chip label={category} icon="close" selected onPress={() => router.setParams({ category: '' })} /> : null}
          {from ? (
            <Chip
              label={`${fmtDate(from)} to ${to ? fmtDate(to - 1) : 'today'}`}
              icon="close"
              selected
              onPress={() => router.setParams({ from: '', to: '' })}
            />
          ) : null}
        </Row>
      ) : null}
      {data.txns.length ? (
        <Row style={{ justifyContent: 'space-between', paddingHorizontal: spacing.xs }}>
          <T variant="subhead">{data.txns.length === 1 ? '1 transaction' : `${data.txns.length} transactions`}</T>
          <Row gap={spacing.md}>
            <Money value={sum.out} direction="debit" size="sm" />
            <Money value={sum.in} direction="credit" size="sm" />
          </Row>
        </Row>
      ) : null}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Stack.Screen
        options={{
          headerSearchBarOptions: {
            placeholder: 'Merchant, remark or amount',
            onChangeText: (e) => setSearch(e.nativeEvent.text),
            onCancelButtonPress: () => setSearch(''),
            headerIconColor: c.label,
            tintColor: c.primary,
            textColor: c.label,
            hintTextColor: c.tertiaryLabel,
          },
          headerRight: selecting
            ? () => <HeaderButton title="Cancel" onPress={clearSelection} />
            : process.env.EXPO_OS === 'ios'
              ? () => <HeaderButton icon="add" onPress={addTxn} />
              : undefined,
        }}
      />
      <SectionList
        sections={sections}
        keyExtractor={(t) => String(t.id)}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        ListHeaderComponent={header}
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: 120 }}
        keyboardShouldPersistTaps="handled"
        stickySectionHeadersEnabled
        refreshing={pull.refreshing}
        onRefresh={pull.onRefresh}
        ListEmptyComponent={
          loaded ? (
            search || filtered || dir !== 'all' || accountId != null ? (
              <Empty icon="search-outline" title="No matches" subtitle="Try a different search or clear the filters." />
            ) : (
              <Empty
                title="No transactions yet"
                subtitle="Pull down to check SMS and Gmail, or add one yourself."
              />
            )
          ) : undefined
        }
      />
      {selecting ? (
        <Row
          style={{
            position: 'absolute',
            left: spacing.lg,
            right: spacing.lg,
            bottom: spacing.lg,
            backgroundColor: c.surface,
            borderRadius: radius.lg,
            paddingVertical: spacing.sm,
            paddingHorizontal: spacing.lg,
            boxShadow: '0 4px 16px rgba(0,0,0,0.18)',
            justifyContent: 'space-between',
          }}
        >
          <T variant="headline">{selected.size} selected</T>
          <Row gap={spacing.xs}>
            <Button title="Category" variant="tonal" size="sm" icon="pricetags-outline" onPress={recategorise} />
            <Button title="Delete" variant="destructive" size="sm" icon="trash-outline" onPress={removeSelected} />
          </Row>
        </Row>
      ) : (
        <Fab onPress={addTxn} label="Add transaction" />
      )}
    </View>
  );
}
