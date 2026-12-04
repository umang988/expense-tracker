import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { snack } from '../components/Snackbar';
import { Button, Field, Input, Notice, Segmented, T } from '../components/ui';
import { exportEncrypted, importEncrypted, setPendingImport, takePendingImport } from '../services/backup';
import { spacing } from '../theme';

/** Native form sheet: set a password to export, or enter it to restore. */
export default function BackupPassword() {
  const { mode } = useLocalSearchParams<{ mode: 'export' | 'import' }>();
  const isExport = mode !== 'import';
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (p1.length < 6) return setError('Use at least 6 characters.');
    if (isExport && p1 !== p2) return setError("The passwords don't match.");
    setError(null);
    setBusy(true);
    try {
      if (isExport) {
        await exportEncrypted(p1);
        router.back();
      } else {
        const text = takePendingImport();
        if (!text) throw new Error('Pick the backup file again.');
        const r = await importEncrypted(text, p1, importMode);
        setPendingImport(null);
        router.back();
        snack(importMode === 'merge' ? `Restored, ${r.added} transactions added` : `Restored ${r.added} transactions`);
      }
    } catch (e: any) {
      setError(e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.xl, paddingTop: spacing.xxl, gap: spacing.lg }}>
      <T variant="title">{isExport ? 'Encrypt your backup' : 'Restore backup'}</T>
      <T variant="subhead">
        {isExport
          ? 'Choose a password for this file. There is no way to recover it, so keep it somewhere safe.'
          : 'Enter the password you chose when you made this backup.'}
      </T>
      <Field label="Password" error={error}>
        <Input value={p1} onChangeText={setP1} secureTextEntry autoFocus invalid={!!error} returnKeyType={isExport ? 'next' : 'done'} onSubmitEditing={isExport ? undefined : submit} />
      </Field>
      {isExport ? (
        <Field label="Repeat password">
          <Input value={p2} onChangeText={setP2} secureTextEntry returnKeyType="done" onSubmitEditing={submit} />
        </Field>
      ) : (
        <View style={{ gap: spacing.sm }}>
          <Segmented
            value={importMode}
            onChange={setImportMode}
            options={[
              { label: 'Merge', value: 'merge' },
              { label: 'Replace all', value: 'replace' },
            ]}
          />
          <Notice icon={importMode === 'merge' ? 'git-merge-outline' : 'warning-outline'}>
            {importMode === 'merge'
              ? "Adds anything from the backup that isn't on this phone yet. Nothing here is removed."
              : 'Erases everything on this phone, then restores the backup exactly.'}
          </Notice>
        </View>
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.sm }}>
        <Button title="Cancel" variant="text" onPress={() => router.back()} disabled={busy} />
        <Button title={isExport ? 'Export' : 'Restore'} icon={isExport ? 'lock-closed' : 'download'} onPress={submit} loading={busy} />
      </View>
      {busy ? <T variant="caption">This takes a few seconds. Slow encryption makes the password much harder to crack.</T> : null}
    </ScrollView>
  );
}
