import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { snack } from '../components/Snackbar';
import { Button, ChipRow, T } from '../components/ui';
import { getTransactions, listCategories, restoreCategories, setCategoryFor } from '../db/database';
import { emitDataChanged } from '../store/events';
import { takePicked } from '../store/selection';
import { spacing } from '../theme';
import type { Category, Transaction } from '../types';

/** Sheet: give every selected transaction one category, with Undo. */
export default function BulkCategory() {
  const [ids] = useState(takePicked);
  const [cats, setCats] = useState<Category[]>([]);
  const [category, setCategory] = useState<string | null>(null);

  useEffect(() => {
    listCategories().then(setCats);
  }, []);

  const apply = async () => {
    if (!category) return;
    const before: Transaction[] = await getTransactions(ids);
    const transfer = cats.find((x) => x.name === category)?.kind === 'transfer';
    await setCategoryFor(ids, category, transfer);
    emitDataChanged();
    router.back();
    snack(`${ids.length} moved to ${category}`, {
      label: 'Undo',
      onPress: async () => {
        await restoreCategories(before);
        emitDataChanged();
      },
    });
  };

  return (
    <ScrollView contentContainerStyle={{ padding: spacing.xl, paddingTop: spacing.xxl, gap: spacing.lg }}>
      <T variant="title">{ids.length === 1 ? 'Category for 1 transaction' : `Category for ${ids.length} transactions`}</T>
      <ChipRow<string | null> scroll={false} value={category} onChange={setCategory} options={cats.map((x) => ({ label: x.name, value: x.name, icon: x.icon as any }))} />
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm }}>
        <Button title="Cancel" variant="text" onPress={() => router.back()} />
        <Button title="Apply" onPress={apply} disabled={!category} />
      </View>
    </ScrollView>
  );
}
