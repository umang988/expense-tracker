import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { SectionList, View } from 'react-native';
import { AccountFilter } from '../../../components/AccountFilter';
import { snack } from '../../../components/Snackbar';
import { TxnRow } from '../../../components/TxnRow';
import { Chip, Divider, Empty, Fab, HeaderButton, Money, Row, Segmented, T } from '../../../components/ui';
import { listAccounts, listCategories, listTransactions, type TxnWithAccount } from '../../../db/database';
import { usePullToSync } from '../../../services/sync';
import { useLoad } from '../../../store/useLoad';
import { radius, spacing, useAppTheme } from '../../../theme';
import { dayLabel, fmtDate } from '../../../utils/format';

type DaySection = { title: string; net: number; data: TxnWithAccount[] };

const addTxn = () => router.push('/transaction/new');
const reportSync = (added: number) => snack(added ? `${added} new transaction${added > 1 ? 's' : ''} imported` : 'Up to date');

export default function Transactions() {
  const { c } = useAppTheme();
  const params = useLocalSearchParams<{ category?: string; from?: string; to?: string; accountId?: string }>();
  const [search, setSearch] = useState('');
  const [dir, setDir] = useState<'all' | 'debit' | 'credit'>('all');
  const pull = usePullToSync(reportSync);
  // Filters that other screens can link to live in the route params.
  const accountId = params.accountId ? Number(params.accountId) : null;
  const category = params.category || undefined;
  const from = params.from ? Number(params.from) : undefined;
  const to = params.to ? Number(params.to) : undefined;
  const setAccountId = useCallback((id: number | null) => router.setParams({ accountId: id == null ? '' : String(id) }), []);

  const [data, , loaded] = useLoad(
    async () => {
      const [accounts, txns, cats] = await Promise.all([
        listAccounts(),
        listTransactions({ accountId, search: search.trim() || undefined, direction: dir === 'all' ? undefined : dir, category, from, to, limit: 1000 }),
        listCategories(),
      ]);
      return { accounts, txns, icons: new Map(cats.map((x) => [x.name, x.icon])) };
    },
    [accountId, search, dir, category, from, to],
    { accounts: [], txns: [] as TxnWithAccount[], icons: new Map<string, string>() },
  );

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
          <TxnRow t={item} icon={data.icons.get(item.category)} />
        </View>
      );
    },
    [c.surface, data.icons],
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

  const filtered = !!(category || from);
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
      {filtered ? (
        <Row gap={spacing.sm} style={{ flexWrap: 'wrap' }}>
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
          headerRight: process.env.EXPO_OS === 'ios' ? () => <HeaderButton icon="add" onPress={addTxn} /> : undefined,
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
      <Fab onPress={addTxn} label="Add transaction" />
    </View>
  );
}
