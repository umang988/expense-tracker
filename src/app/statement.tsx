import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { AccountFilter } from '../components/AccountFilter';
import { DateField } from '../components/DateField';
import { snack } from '../components/Snackbar';
import { Button, ChipRow, Field, Group, Money, Notice, Row, Screen, Section, Segmented, T } from '../components/ui';
import { listAccounts } from '../db/database';
import { buildStatement, exportStatementCsv, exportStatementPdf, type Statement } from '../services/statement';
import { useLoad } from '../store/useLoad';
import { spacing } from '../theme';
import { fmtDate, money } from '../utils/format';

type Period = 'thisMonth' | 'lastMonth' | 'last3' | 'fy' | 'custom';

const startOfDay = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
};
const nextDay = (ms: number) => {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
};

/** [from, to) for a preset period; `to` stops at the end of today. */
function presetRange(p: Exclude<Period, 'custom'>, now = new Date()): [number, number] {
  const y = now.getFullYear();
  const m = now.getMonth();
  const endOfToday = nextDay(now.getTime());
  switch (p) {
    case 'thisMonth':
      return [new Date(y, m, 1).getTime(), endOfToday];
    case 'lastMonth':
      return [new Date(y, m - 1, 1).getTime(), new Date(y, m, 1).getTime()];
    case 'last3':
      return [new Date(y, m - 2, 1).getTime(), endOfToday];
    case 'fy': // Indian financial year, 1 April to 31 March
      return [new Date(m >= 3 ? y : y - 1, 3, 1).getTime(), endOfToday];
  }
}

const PERIODS: { label: string; value: Period }[] = [
  { label: 'This month', value: 'thisMonth' },
  { label: 'Last month', value: 'lastMonth' },
  { label: 'Last 3 months', value: 'last3' },
  { label: 'This financial year', value: 'fy' },
  { label: 'Custom', value: 'custom' },
];

/** Pick a period and account, then share the statement as a PDF or CSV. */
export default function StatementScreen() {
  const [period, setPeriod] = useState<Period>('lastMonth');
  const [customFrom, setCustomFrom] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime());
  const [customTo, setCustomTo] = useState(() => startOfDay(Date.now()));
  const [accountId, setAccountId] = useState<number | null>(null);
  const [format, setFormat] = useState<'pdf' | 'csv'>('pdf');
  const [busy, setBusy] = useState(false);

  const [from, to] = useMemo<[number, number]>(
    () => (period === 'custom' ? [startOfDay(customFrom), nextDay(customTo)] : presetRange(period)),
    [period, customFrom, customTo],
  );
  const invalid = period === 'custom' && customFrom > customTo;

  const [accounts] = useLoad(() => listAccounts(), [], []);
  const [stmt, , loaded] = useLoad<Statement | null>(
    () => (invalid ? Promise.resolve(null) : buildStatement({ from, to, accountId })),
    [from, to, accountId, invalid],
    null,
  );

  const exportNow = async () => {
    if (!stmt) return;
    setBusy(true);
    try {
      await (format === 'pdf' ? exportStatementPdf(stmt) : exportStatementCsv(stmt));
      router.back();
    } catch (e: any) {
      snack(`Export failed: ${e?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  };

  const balLabel = stmt?.account?.type === 'credit_card' ? 'outstanding' : 'balance';

  return (
    <Screen bottomInset={48}>
      <Section title="Period">
        <ChipRow value={period} onChange={setPeriod} options={PERIODS} />
        {period === 'custom' ? (
          <View style={{ gap: spacing.md, marginTop: spacing.md }}>
            <Field label="From">
              <DateField value={customFrom} onChange={setCustomFrom} withTime={false} />
            </Field>
            <Field label="To" error={invalid ? 'The end date is before the start date.' : null}>
              <DateField value={customTo} onChange={setCustomTo} withTime={false} />
            </Field>
          </View>
        ) : (
          <T variant="subhead" style={{ marginTop: spacing.sm }}>
            {fmtDate(from)} to {fmtDate(to - 1)}
          </T>
        )}
      </Section>

      {accounts.length > 1 ? (
        <Section title="Account">
          <AccountFilter accounts={accounts} value={accountId} onChange={setAccountId} />
        </Section>
      ) : null}

      <Section title="Format">
        <Segmented
          value={format}
          onChange={setFormat}
          options={[
            { label: 'PDF', value: 'pdf' },
            { label: 'CSV (spreadsheet)', value: 'csv' },
          ]}
        />
      </Section>

      {stmt ? (
        <Group>
          <Row style={{ justifyContent: 'space-between' }}>
            <T variant="headline">{stmt.rows.length === 1 ? '1 transaction' : `${stmt.rows.length} transactions`}</T>
            <Row gap={spacing.md}>
              <Money value={stmt.moneyOut} direction="debit" size="sm" />
              <Money value={stmt.moneyIn} direction="credit" size="sm" />
            </Row>
          </Row>
          {stmt.opening != null && stmt.closing != null ? (
            <T variant="subhead">
              Opening {balLabel} {money(stmt.opening)}, closing {money(stmt.closing)}
            </T>
          ) : null}
        </Group>
      ) : null}

      {loaded && stmt && !stmt.rows.length ? <Notice icon="information-circle-outline">No transactions in this period. The statement will be empty.</Notice> : null}

      <Button
        title={format === 'pdf' ? 'Export PDF' : 'Export CSV'}
        icon="share-outline"
        onPress={exportNow}
        loading={busy}
        disabled={!stmt || invalid}
      />
    </Screen>
  );
}
