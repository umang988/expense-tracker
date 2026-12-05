import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, View } from 'react-native';
import type { TxnWithAccount } from '../db/database';
import { spacing, useAppTheme } from '../theme';
import { IconBubble, Money, T, type IconName } from './ui';

type RowProps = {
  id: number;
  title: string;
  detail: string;
  amount: number;
  direction: 'debit' | 'credit';
  excluded: boolean;
  source: TxnWithAccount['source'];
  icon?: string | null;
  hasReceipt: boolean;
  /** Selection mode (Transactions list): a press toggles instead of opening. */
  selecting?: boolean;
  selected?: boolean;
  onToggle?: (id: number) => void;
};

const open = (id: number) => router.push(`/transaction/${id}`);

/** One transaction as a list row. Takes a transaction; renders a memoised row of primitives. */
export function TxnRow({
  t,
  icon,
  selecting,
  selected,
  onToggle,
}: {
  t: TxnWithAccount;
  icon?: string | null;
  selecting?: boolean;
  selected?: boolean;
  onToggle?: (id: number) => void;
}) {
  return (
    <TxnRowView
      id={t.id}
      title={t.merchant || t.remark || t.category}
      detail={[t.merchant ? `${t.category}, ${t.account_name ?? 'no account'}` : t.account_name ?? 'No account', t.app, t.tags?.split(',').map((x) => `#${x}`).join(' ')]
        .filter(Boolean)
        .join(' · ')}
      amount={t.amount}
      direction={t.direction}
      excluded={!!t.excluded}
      source={t.source}
      icon={icon}
      hasReceipt={!!t.receipt}
      selecting={selecting}
      selected={selected}
      onToggle={onToggle}
    />
  );
}

const TxnRowView = memo(function TxnRowView({ id, title, detail, amount, direction, excluded, source, icon, hasReceipt, selecting, selected, onToggle }: RowProps) {
  const { c } = useAppTheme();
  return (
    <Pressable
      onPress={() => (selecting && onToggle ? onToggle(id) : open(id))}
      onLongPress={onToggle ? () => onToggle(id) : undefined}
      accessibilityState={selecting ? { selected: !!selected } : undefined}
      accessibilityRole="button"
      accessibilityLabel={`${title}, ${direction === 'debit' ? 'paid' : 'received'} ${amount} rupees`}
      android_ripple={{ color: c.ripple }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        minHeight: 64,
        paddingVertical: spacing.sm,
        marginHorizontal: -spacing.lg,
        paddingHorizontal: spacing.lg,
        backgroundColor: selected ? c.primaryContainer : process.env.EXPO_OS !== 'android' && pressed ? c.surfaceAlt : 'transparent',
        opacity: excluded ? 0.6 : 1,
      })}
    >
      {selecting ? (
        <IconBubble name={selected ? 'checkmark' : 'ellipse-outline'} color={selected ? c.onPrimary : c.tertiaryLabel} bg={selected ? c.primary : c.surfaceAlt} />
      ) : (
        <IconBubble
          name={(icon as IconName) || (direction === 'credit' ? 'arrow-down' : 'arrow-up')}
          color={direction === 'credit' ? c.credit : c.onPrimaryContainer}
          bg={c.surfaceAlt}
        />
      )}
      <View style={{ flex: 1, gap: 2 }}>
        <T numberOfLines={1}>{title}</T>
        <T variant="subhead" numberOfLines={1}>
          {detail}
        </T>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 2 }}>
        <Money value={amount} direction={direction} />
        <View style={{ flexDirection: 'row', gap: spacing.xs, alignItems: 'center' }}>
          {excluded ? <T variant="caption">Not counted</T> : null}
          {hasReceipt ? <Ionicons name="receipt-outline" size={12} color={c.tertiaryLabel} accessibilityLabel="Has a receipt" /> : null}
          {source !== 'manual' ? (
            <Ionicons
              name={source === 'sms' ? 'chatbubble-outline' : 'mail-outline'}
              size={12}
              color={c.tertiaryLabel}
              accessibilityLabel={source === 'sms' ? 'From SMS' : 'From email'}
            />
          ) : null}
        </View>
      </View>
    </Pressable>
  );
});
