import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { snack } from '../components/Snackbar';
import { Button, Field, Input, Notice, T } from '../components/ui';
import { enableAutoBackup } from '../services/autoBackup';
import { spacing } from '../theme';

/** Sheet: choose the password for weekly backups, then the folder they go in. */
export default function AutoBackupSetup() {
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (p1.length < 6) return setError('Use at least 6 characters.');
    if (p1 !== p2) return setError("The passwords don't match.");
    setError(null);
    setBusy(true);
    try {
      await enableAutoBackup(p1);
      router.back();
      snack('Automatic backups are on. The first one is saved.');
    } catch (e: any) {
      // Closing the folder picker without choosing lands here too.
      setError(/cancel/i.test(String(e?.message)) ? 'Choose a folder to save backups in.' : e?.message ?? String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: spacing.xl, paddingTop: spacing.xxl, gap: spacing.lg }}>
      <T variant="title">Weekly automatic backup</T>
      <T variant="subhead">
        Once a week an encrypted backup is saved to a folder you choose, and the 4 newest are kept. Pick a folder that is synced elsewhere, such as Google Drive, so the backup survives losing this phone.
      </T>
      <Field label="Backup password" error={error}>
        <Input value={p1} onChangeText={setP1} secureTextEntry autoFocus invalid={!!error} returnKeyType="next" />
      </Field>
      <Field label="Repeat password">
        <Input value={p2} onChangeText={setP2} secureTextEntry returnKeyType="done" onSubmitEditing={submit} />
      </Field>
      <Notice icon="key-outline">
        {"The password is kept in this phone's secure storage so backups can run on their own. You need it to restore, so write it down somewhere else too."}
      </Notice>
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.sm }}>
        <Button title="Cancel" variant="text" onPress={() => router.back()} disabled={busy} />
        <Button title="Choose folder" icon="folder-open-outline" onPress={submit} loading={busy} />
      </View>
    </ScrollView>
  );
}
