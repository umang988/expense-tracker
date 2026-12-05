import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Alert, Pressable } from 'react-native';
import { snack } from '../components/Snackbar';
import { Button, Field, Group, Input, ListItem, Screen, Section, Segmented, type IconName } from '../components/ui';
import { addCategory, deleteCategory, deleteRule, listCategories, listRules } from '../db/database';
import { emitDataChanged } from '../store/events';
import { useLoad } from '../store/useLoad';
import { spacing, useAppTheme } from '../theme';
import type { Category, CategoryKind, CategoryRule } from '../types';

const SECTIONS: { kind: CategoryKind; title: string; footer?: string }[] = [
  { kind: 'expense', title: 'Spending' },
  { kind: 'income', title: 'Income' },
  { kind: 'transfer', title: 'Not counted', footer: 'Transactions in these categories are left out of spending and income totals.' },
];

export default function Categories() {
  const { c } = useAppTheme();
  const [cats, reload] = useLoad(listCategories, [], [] as Category[]);
  const [rules, reloadRules] = useLoad(listRules, [], [] as CategoryRule[]);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<CategoryKind>('expense');

  const add = async () => {
    const n = name.trim();
    if (!n) return setError('Enter a name.');
    if (cats.some((x) => x.name.toLowerCase() === n.toLowerCase())) return setError(`"${n}" already exists.`);
    await addCategory(n, kind);
    setName('');
    setError(null);
    emitDataChanged();
    reload();
    snack(`${n} added`);
  };

  const remove = (cat: Category) =>
    Alert.alert(`Delete ${cat.name}?`, 'Its transactions move to Other.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await deleteCategory(cat.name);
          emitDataChanged();
          reload();
        },
      },
    ]);

  return (
    <Screen bottomInset={48}>
      <Section title="New category">
        <Group>
          <Field label="Name" error={error}>
            <Input value={name} onChangeText={(v) => { setName(v); setError(null); }} invalid={!!error} placeholder="Pets, Gifts, Subscriptions…" returnKeyType="done" onSubmitEditing={add} />
          </Field>
          <Segmented
            value={kind}
            onChange={setKind}
            options={[
              { label: 'Spending', value: 'expense' },
              { label: 'Income', value: 'income' },
              { label: 'Not counted', value: 'transfer' },
            ]}
          />
          <Button title="Add category" icon="add" onPress={add} style={{ alignSelf: 'flex-start', marginTop: spacing.xs }} />
        </Group>
      </Section>
      <Section
        title="Merchant rules"
        footer={
          rules.length
            ? 'New payments to these merchants get the category shown. Deleting a rule leaves past transactions as they are.'
            : 'Change the category of an imported transaction and choose "Always" to add a rule here.'
        }
      >
        {rules.length ? (
          <Group divided>
            {rules.map((r) => (
              <ListItem
                key={r.merchant_key}
                icon="git-compare-outline"
                title={r.merchant ?? r.merchant_key}
                subtitle={`Always ${r.category}`}
                trailing={
                  <Pressable
                    onPress={async () => {
                      await deleteRule(r.merchant_key);
                      reloadRules();
                      snack(`Rule for ${r.merchant ?? r.merchant_key} removed`);
                    }}
                    hitSlop={12}
                    accessibilityRole="button"
                    accessibilityLabel={`Delete rule for ${r.merchant ?? r.merchant_key}`}
                  >
                    <Ionicons name="trash-outline" size={20} color={c.tertiaryLabel} />
                  </Pressable>
                }
              />
            ))}
          </Group>
        ) : null}
      </Section>
      {SECTIONS.map((s) => (
        <Section key={s.kind} title={s.title} footer={s.footer}>
          <Group divided>
            {cats
              .filter((x) => x.kind === s.kind)
              .map((x) => (
                <ListItem
                  key={x.name}
                  icon={x.icon as IconName}
                  title={x.name}
                  trailing={
                    x.name !== 'Other' ? (
                      <Pressable onPress={() => remove(x)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Delete ${x.name}`}>
                        <Ionicons name="trash-outline" size={20} color={c.tertiaryLabel} />
                      </Pressable>
                    ) : undefined
                  }
                />
              ))}
          </Group>
        </Section>
      ))}
    </Screen>
  );
}
