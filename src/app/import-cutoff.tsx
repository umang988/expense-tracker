import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { DateField } from '../components/DateField';
import { snack } from '../components/Snackbar';
import { Button, Field, Notice, T } from '../components/ui';
import { getImportFloor, setSetting } from '../db/database';
import { syncAll } from '../services/sync';
import { spacing } from '../theme';
import { fmtDate } from '../utils/format';

/**
 * Sheet: move the "don't import before" date set when data was cleared, or remove it.
 * The next sync then reads SMS and Gmail from the new date.
 */
export default function ImportCutoff() {
  const [floor, setFloor] = useState<number | null>(null);
  const [date, setDate] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getImportFloor().then((f) => {
      setFloor(f || null);
      if (f) setDate(f);
    });
  }, []);

  const apply = async (next: number | null) => {
    setBusy(true);
    try {
      const start = next == null ? null : new Date(next).setHours(0, 0, 0, 0);
      await setSetting('importFloor', start == null ? null : String(start));
      // Read again from the new start. With no limit, the next sync looks back its usual window.
      await setSetting('lastSmsSync', start == null ? null : String(start));
      await setSetting('lastGmailSync', start == null ? null : String(start));
      router.back();
      const n = await syncAll();
      snack(n ? `Imported ${n} older transaction${n > 1 ? 's' : ''}` : 'No older transactions found');
    } catch (e: any) {
      snack(`Couldn't change it: ${e?.message ?? e}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.xl, paddingTop: spacing.xxl, gap: spacing.lg }}>
      <T variant="title">Import older messages</T>
      <T variant="subhead">
        {floor
          ? `When you cleared your data, messages from before ${fmtDate(floor)} stopped being imported. Pick an earlier date to bring them back.`
          : 'All messages in the usual window (90 days of SMS, 60 days of email) are imported. Pick a date to ignore anything before it.'}
      </T>
      <Field label="Import messages from">
        <DateField value={date} onChange={setDate} withTime={false} />
      </Field>
      <Notice icon="information-outline">Transactions you deleted yourself stay deleted.</Notice>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm }}>
        {floor ? <Button title="Remove the limit" variant="text" onPress={() => apply(null)} disabled={busy} /> : null}
        <Button title="Cancel" variant="text" onPress={() => router.back()} disabled={busy} />
        <Button title="Save" onPress={() => apply(date)} loading={busy} />
      </View>
    </ScrollView>
  );
}
