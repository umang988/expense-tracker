import { Ionicons } from '@expo/vector-icons';
import { useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BANK_OPTIONS } from '../services/parser';
import { radius, spacing, useAppTheme } from '../theme';
import { Button, Divider, HeaderButton, Input, T } from './ui';

// Most people bank with one of these: shown first, before the A–Z list.
const POPULAR = ['SBI', 'HDFC Bank', 'ICICI Bank', 'Axis Bank', 'Kotak Bank', 'PNB', 'Bank of Baroda'];

/**
 * Looks like a filled field; opens a searchable list of the banks the SMS reader knows, so the
 * name matches what alerts say exactly ("HDFC Bank", not "hdfc"). "Other bank" allows any name.
 */
export function BankPicker({
  value,
  onChange,
  cards,
}: {
  value: string;
  onChange: (bank: string) => void;
  /** Credit cards: include card-only issuers (Amex, OneCard). */
  cards?: boolean;
}) {
  const { c } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [custom, setCustom] = useState<string | null>(null);

  const options = useMemo(() => {
    const names = BANK_OPTIONS.filter((b) => cards || !b.cardOnly).map((b) => b.name);
    const q = query.trim().toLowerCase();
    if (q) return names.filter((n) => n.toLowerCase().includes(q)).sort((a, b) => a.localeCompare(b));
    const popular = POPULAR.filter((n) => names.includes(n));
    return [...popular, ...names.filter((n) => !popular.includes(n)).sort((a, b) => a.localeCompare(b))];
  }, [cards, query]);

  const known = BANK_OPTIONS.some((b) => b.name === value);

  const close = () => {
    setOpen(false);
    setQuery('');
    setCustom(null);
  };
  const pick = (name: string) => {
    onChange(name);
    close();
  };

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={value ? `Bank: ${value}. Change` : 'Choose bank'}
        android_ripple={{ color: c.ripple }}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          backgroundColor: c.surfaceAlt,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          overflow: 'hidden',
          minHeight: 50,
          paddingHorizontal: spacing.lg,
        }}
      >
        <Ionicons name="business-outline" size={20} color={c.secondaryLabel} />
        <T style={{ flex: 1 }} role={value ? 'label' : 'tertiary'}>
          {value || 'Choose bank'}
        </T>
        <Ionicons name="chevron-down" size={18} color={c.tertiaryLabel} />
      </Pressable>
      {value && !known ? (
        <T variant="caption" style={{ paddingHorizontal: spacing.xs }}>
          {"Not in the list, so alerts can't be matched to this account by bank name. The last 4 digits still match."}
        </T>
      ) : null}

      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
        <View style={{ flex: 1, backgroundColor: c.surface, paddingTop: process.env.EXPO_OS === 'android' ? insets.top : 0 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: spacing.lg, paddingBottom: spacing.sm }}>
            <T variant="title">Bank</T>
            <HeaderButton title="Cancel" onPress={close} />
          </View>

          {custom != null ? (
            <View style={{ padding: spacing.lg, gap: spacing.lg }}>
              <T variant="subhead">{"Type the bank's name as it appears in its messages."}</T>
              <Input value={custom} onChangeText={setCustom} autoFocus placeholder="Bank name" returnKeyType="done" onSubmitEditing={() => custom.trim() && pick(custom.trim())} />
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm }}>
                <Button title="Back to list" variant="text" onPress={() => setCustom(null)} />
                <Button title="Use this name" onPress={() => pick(custom.trim())} disabled={!custom.trim()} />
              </View>
            </View>
          ) : (
            <>
              <View style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.sm }}>
                <Input value={query} onChangeText={setQuery} placeholder="Search banks" autoCorrect={false} clearButtonMode="while-editing" accessibilityLabel="Search banks" />
              </View>
              <FlatList
                data={options}
                keyExtractor={(n) => n}
                keyboardShouldPersistTaps="handled"
                contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + spacing.xl }}
                ItemSeparatorComponent={Divider}
                ListHeaderComponent={
                  !query.trim() ? (
                    <T variant="section" role="primary" style={{ paddingVertical: spacing.sm }}>
                      Popular
                    </T>
                  ) : undefined
                }
                renderItem={({ item, index }) => (
                  <>
                    {!query.trim() && index === POPULAR.length ? (
                      <T variant="section" role="primary" style={{ paddingTop: spacing.lg, paddingBottom: spacing.sm }}>
                        All banks
                      </T>
                    ) : null}
                    <Pressable
                      onPress={() => pick(item)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: item === value }}
                      android_ripple={{ color: c.ripple }}
                      style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: spacing.md }}
                    >
                      <T style={{ flex: 1 }}>{item}</T>
                      {item === value ? <Ionicons name="checkmark" size={20} color={c.primary} /> : null}
                    </Pressable>
                  </>
                )}
                ListFooterComponent={
                  <Pressable
                    onPress={() => setCustom(query.trim() || (known ? '' : value))}
                    accessibilityRole="button"
                    android_ripple={{ color: c.ripple }}
                    style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: spacing.md, marginTop: spacing.sm }}
                  >
                    <Ionicons name="create-outline" size={20} color={c.primary} />
                    <T role="primary" style={{ flex: 1 }}>
                      {options.length ? 'Other bank' : `Not listed: use "${query.trim()}"`}
                    </T>
                  </Pressable>
                }
              />
            </>
          )}
        </View>
      </Modal>
    </>
  );
}
