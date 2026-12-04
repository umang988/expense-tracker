import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { AccountFilter } from '../components/AccountFilter';
import { snack } from '../components/Snackbar';
import { Button, T } from '../components/ui';
import { getAccount, listAccounts, mergeAccount } from '../db/database';
import { emitDataChanged } from '../store/events';
import { spacing } from '../theme';
import type { Account } from '../types';

/** Native form sheet: fold a duplicate account into another one. */
export default function MergeAccount() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [source, setSource] = useState<Account | null>(null);
  const [others, setOthers] = useState<Account[]>([]);
  const [target, setTarget] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getAccount(Number(id)).then(setSource);
    listAccounts().then((all) => setOthers(all.filter((a) => a.id !== Number(id))));
  }, [id]);

  const merge = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await mergeAccount(Number(id), target);
      emitDataChanged();
      router.dismissAll();
      snack(`Merged into ${others.find((a) => a.id === target)?.name ?? 'account'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingTop: spacing.xxl, gap: spacing.lg }}>
      <T variant="title">Merge {source?.name ?? 'account'} into…</T>
      <T variant="subhead">
        Its transactions, EMIs and account numbers move to the account you pick, then this one is removed. Use it when SMS created a
        duplicate.
      </T>
      <AccountFilter accounts={others} value={target} onChange={setTarget} allLabel="" scroll={false} hideAll />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm }}>
        <Button title="Cancel" variant="text" onPress={() => router.back()} />
        <Button title="Merge" icon="git-merge" onPress={merge} disabled={!target} loading={busy} />
      </View>
    </ScrollView>
  );
}
