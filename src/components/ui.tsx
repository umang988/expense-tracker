import { Ionicons } from '@expo/vector-icons';
import { Children, Fragment, isValidElement, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { radius, shadows, spacing, typeRamp, useAppTheme, type TypeVariant } from '../theme';
import { money } from '../utils/format';

export type IconName = ComponentProps<typeof Ionicons>['name'];

const isAndroid = process.env.EXPO_OS === 'android';

// ---------------------------------------------------------------- layout

/** Scrollable screen body. Pass onRefresh to enable pull-to-refresh. */
export function Screen({
  children,
  refreshing,
  onRefresh,
  style,
  bottomInset = 120,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  style?: StyleProp<ViewStyle>;
  bottomInset?: number;
}) {
  const { c } = useAppTheme();
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[{ padding: spacing.lg, paddingBottom: bottomInset, gap: spacing.xl }, style]}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        onRefresh ? (
          <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} colors={[c.primary]} tintColor={c.primary} progressBackgroundColor={c.surface} />
        ) : undefined
      }
    >
      {children}
    </ScrollView>
  );
}

/** A titled block of content. Sections are separated by the screen's section gap. */
export function Section({ title, action, children, footer }: { title?: string; action?: ReactNode; children: ReactNode; footer?: string }) {
  return (
    <View style={{ gap: spacing.sm }}>
      {title || action ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.xs, minHeight: 24 }}>
          {title ? <T variant="section" role="primary">{title}</T> : <View />}
          {action}
        </View>
      ) : null}
      {children}
      {footer ? (
        <T variant="caption" style={{ paddingHorizontal: spacing.xs }}>
          {footer}
        </T>
      ) : null}
    </View>
  );
}

/**
 * Grouped surface. With `divided`, children become rows separated by hairlines
 * (the native grouped-list look) instead of each being its own card.
 */
export function Group({ children, divided, style, padded = true }: { children: ReactNode; divided?: boolean; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const { c } = useAppTheme();
  const items = Children.toArray(children).filter((x) => isValidElement(x));
  return (
    <View
      style={[
        {
          backgroundColor: c.surface,
          borderRadius: radius.lg,
          borderCurve: 'continuous',
          overflow: 'hidden',
          paddingHorizontal: padded ? spacing.lg : 0,
          paddingVertical: divided ? 0 : padded ? spacing.lg : 0,
          gap: divided ? 0 : spacing.md,
        },
        style,
      ]}
    >
      {divided
        ? items.map((child, i) => (
            <Fragment key={(isValidElement(child) && child.key) || i}>
              {i > 0 ? <Divider /> : null}
              {child}
            </Fragment>
          ))
        : children}
    </View>
  );
}

export function Row({ children, style, gap = spacing.md }: { children: ReactNode; style?: StyleProp<ViewStyle>; gap?: number }) {
  return <View style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>{children}</View>;
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const { c } = useAppTheme();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: c.separator, marginLeft: inset }} />;
}

// ---------------------------------------------------------------- text

type TextRole = 'label' | 'secondary' | 'tertiary' | 'primary' | 'debit' | 'credit' | 'warning';

export function T({
  children,
  variant = 'body',
  role,
  color,
  style,
  numberOfLines,
  selectable,
}: {
  children: ReactNode;
  variant?: TypeVariant;
  role?: TextRole;
  color?: string;
  style?: StyleProp<TextStyle>;
  numberOfLines?: number;
  selectable?: boolean;
}) {
  const { c } = useAppTheme();
  const defaultRole: TextRole = variant === 'subhead' || variant === 'caption' ? 'secondary' : 'label';
  const roleColor = {
    label: c.label,
    secondary: c.secondaryLabel,
    tertiary: c.tertiaryLabel,
    primary: c.primary,
    debit: c.debit,
    credit: c.credit,
    warning: c.warning,
  }[role ?? defaultRole];
  return (
    <Text numberOfLines={numberOfLines} selectable={selectable} style={[typeRamp[variant], { color: color ?? roleColor }, style]}>
      {children}
    </Text>
  );
}

const MONEY_SIZE = { sm: 14, md: 16, lg: 22, hero: 44 } as const;

/**
 * Rupee amount with tabular figures. Direction adds the sign and the in/out colour.
 * The hero size sets the ₹ smaller than the figures, like a printed ledger total.
 */
export function Money({
  value,
  direction,
  size = 'md',
  color,
  weight = '600',
}: {
  value: number;
  direction?: 'debit' | 'credit';
  size?: keyof typeof MONEY_SIZE;
  color?: string;
  weight?: TextStyle['fontWeight'];
}) {
  const { c } = useAppTheme();
  const fontSize = MONEY_SIZE[size];
  const tint = color ?? (direction === 'debit' ? c.debit : direction === 'credit' ? c.credit : c.label);
  const sign = direction === 'debit' ? '−' : direction === 'credit' ? '+' : value < 0 ? '−' : '';
  const digits = money(Math.abs(value)).replace('₹', '');
  const small = size === 'hero' || size === 'lg';
  return (
    <Text selectable style={{ color: tint, fontSize, fontWeight: weight, fontVariant: ['tabular-nums'], letterSpacing: size === 'hero' ? -1 : 0 }}>
      {sign}
      <Text style={small ? { fontSize: fontSize * 0.6, fontWeight: '500' } : undefined}>₹</Text>
      {digits}
    </Text>
  );
}

// ---------------------------------------------------------------- controls

const BUTTON_SIZE = {
  lg: { minHeight: 56, paddingHorizontal: spacing.xl, fontSize: 16 },
  md: { minHeight: 48, paddingHorizontal: spacing.xl, fontSize: 15 },
  sm: { minHeight: 36, paddingHorizontal: spacing.lg, fontSize: 14 },
} as const;

export function Button({
  title,
  onPress,
  variant = 'filled',
  size = 'md',
  icon,
  loading,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  /** filled = main action, tonal = secondary, text = low emphasis, destructive = irreversible */
  variant?: 'filled' | 'tonal' | 'text' | 'destructive';
  size?: keyof typeof BUTTON_SIZE;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const { c } = useAppTheme();
  const bg = { filled: c.primary, tonal: c.primaryContainer, text: 'transparent', destructive: 'transparent' }[variant];
  const fg = { filled: c.onPrimary, tonal: c.onPrimaryContainer, text: c.primary, destructive: c.debit }[variant];
  const s = BUTTON_SIZE[size];
  const inactive = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      android_ripple={{ color: variant === 'filled' ? 'rgba(255,255,255,0.22)' : c.ripple }}
      style={({ pressed }) => [
        {
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: spacing.sm,
          minHeight: s.minHeight,
          paddingHorizontal: s.paddingHorizontal,
          borderRadius: radius.full,
          overflow: 'hidden',
          backgroundColor: bg,
          opacity: disabled ? 0.45 : !isAndroid && pressed ? 0.7 : 1,
        },
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} size="small" /> : icon ? <Ionicons name={icon} size={18} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: '600', fontSize: s.fontSize }}>{title}</Text>
    </Pressable>
  );
}

/** Text/icon action for navigation headers (Save, Add, Edit). */
export function HeaderButton({ title, icon, onPress, disabled }: { title?: string; icon?: IconName; onPress: () => void; disabled?: boolean }) {
  const { c } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={title ?? icon}
      style={({ pressed }) => ({ paddingHorizontal: spacing.sm, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 })}
    >
      {icon ? <Ionicons name={icon} size={24} color={c.primary} /> : <Text style={{ color: c.primary, fontSize: 16, fontWeight: '600' }}>{title}</Text>}
    </Pressable>
  );
}

export function Field({ label, children, hint, error }: { label: string; children: ReactNode; hint?: string; error?: string | null }) {
  return (
    <View style={{ gap: spacing.xs }}>
      <T variant="subhead" style={{ fontWeight: '500', paddingHorizontal: spacing.xs }}>
        {label}
      </T>
      {children}
      {error ? (
        <T variant="caption" role="debit" style={{ paddingHorizontal: spacing.xs }}>
          {error}
        </T>
      ) : hint ? (
        <T variant="caption" style={{ paddingHorizontal: spacing.xs }}>
          {hint}
        </T>
      ) : null}
    </View>
  );
}

/** Filled text field: tinted surface, no outline until focused. */
export function Input({ invalid, ...props }: TextInputProps & { invalid?: boolean }) {
  const { c } = useAppTheme();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      placeholderTextColor={c.tertiaryLabel}
      selectionColor={c.primary}
      cursorColor={c.primary}
      {...props}
      onFocus={(e) => {
        setFocused(true);
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        props.onBlur?.(e);
      }}
      style={[
        {
          backgroundColor: c.surfaceAlt,
          color: c.label,
          borderRadius: radius.md,
          borderCurve: 'continuous',
          paddingHorizontal: spacing.lg,
          paddingVertical: spacing.md,
          minHeight: 50,
          fontSize: 16,
          borderWidth: 2,
          borderColor: invalid ? c.debit : focused ? c.primary : 'transparent',
        },
        props.style,
      ]}
    />
  );
}

export function Chip({ label, selected, onPress, icon }: { label: string; selected?: boolean; onPress?: () => void; icon?: IconName }) {
  const { c } = useAppTheme();
  const leading = selected && !icon ? 'checkmark' : icon;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      android_ripple={{ color: c.ripple }}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.xs + 2,
        minHeight: 36,
        paddingHorizontal: spacing.md,
        borderRadius: radius.sm,
        borderCurve: 'continuous',
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: selected ? 'transparent' : c.separator,
        backgroundColor: selected ? c.primaryContainer : 'transparent',
      }}
    >
      {leading ? <Ionicons name={leading} size={16} color={selected ? c.onPrimaryContainer : c.secondaryLabel} /> : null}
      <Text numberOfLines={1} style={{ color: selected ? c.onPrimaryContainer : c.label, fontSize: 14, fontWeight: '500' }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function ChipRow<V extends string | number | null>({
  options,
  value,
  onChange,
  scroll = true,
}: {
  options: { label: string; value: V; icon?: IconName }[];
  value: V;
  onChange: (v: V) => void;
  scroll?: boolean;
}) {
  const chips = options.map((o) => (
    <Chip key={String(o.value)} label={o.label} icon={o.icon} selected={o.value === value} onPress={() => onChange(o.value)} />
  ));
  if (!scroll) return <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>{chips}</View>;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -spacing.lg }} contentContainerStyle={{ gap: spacing.sm, paddingHorizontal: spacing.lg }}>
      {chips}
    </ScrollView>
  );
}

export function Segmented<V extends string>({ options, value, onChange }: { options: { label: string; value: V }[]; value: V; onChange: (v: V) => void }) {
  const { c } = useAppTheme();
  return (
    <View accessibilityRole="tablist" style={{ flexDirection: 'row', borderRadius: radius.full, borderWidth: 1, borderColor: c.separator, overflow: 'hidden' }}>
      {options.map((o, i) => {
        const sel = o.value === value;
        return (
          <Pressable
            key={o.value}
            onPress={() => onChange(o.value)}
            accessibilityRole="tab"
            accessibilityState={{ selected: sel }}
            android_ripple={{ color: c.ripple }}
            style={{
              flex: 1,
              flexDirection: 'row',
              gap: spacing.xs,
              alignItems: 'center',
              justifyContent: 'center',
              minHeight: 40,
              paddingHorizontal: spacing.sm,
              backgroundColor: sel ? c.primaryContainer : 'transparent',
              borderLeftWidth: i > 0 ? 1 : 0,
              borderLeftColor: c.separator,
            }}
          >
            {sel ? <Ionicons name="checkmark" size={16} color={c.onPrimaryContainer} /> : null}
            <Text numberOfLines={1} style={{ color: sel ? c.onPrimaryContainer : c.label, fontWeight: '500', fontSize: 14 }}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function IconBubble({ name, color, bg, size = 40 }: { name: IconName; color?: string; bg?: string; size?: number }) {
  const { c } = useAppTheme();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg ?? c.primaryContainer, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={name} size={size * 0.5} color={color ?? c.onPrimaryContainer} />
    </View>
  );
}

/** A row inside a divided Group. Highlights on press (ripple on Android). */
export function ListItem({
  icon,
  leading,
  title,
  subtitle,
  trailing,
  onPress,
  destructive,
}: {
  icon?: IconName;
  leading?: ReactNode;
  title: string;
  subtitle?: string;
  trailing?: ReactNode;
  onPress?: () => void;
  destructive?: boolean;
}) {
  const { c } = useAppTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      android_ripple={{ color: c.ripple }}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.lg,
        minHeight: 56,
        paddingVertical: spacing.md,
        marginHorizontal: -spacing.lg,
        paddingHorizontal: spacing.lg,
        backgroundColor: !isAndroid && pressed ? c.surfaceAlt : 'transparent',
      })}
    >
      {leading ?? (icon ? <Ionicons name={icon} size={22} color={destructive ? c.debit : c.secondaryLabel} /> : null)}
      <View style={{ flex: 1, gap: 2 }}>
        <T role={destructive ? 'debit' : undefined} numberOfLines={2}>
          {title}
        </T>
        {subtitle ? <T variant="subhead">{subtitle}</T> : null}
      </View>
      {trailing ?? (onPress && !destructive ? <Ionicons name="chevron-forward" size={18} color={c.tertiaryLabel} /> : null)}
    </Pressable>
  );
}

export function SwitchRow({ title, subtitle, value, onChange }: { title: string; subtitle?: string; value: boolean; onChange: (v: boolean) => void }) {
  const { c } = useAppTheme();
  return (
    <ListItem
      title={title}
      subtitle={subtitle}
      onPress={() => onChange(!value)}
      trailing={
        <Switch
          value={value}
          onValueChange={onChange}
          trackColor={{ true: c.primary, false: c.surfaceAlt }}
          thumbColor={isAndroid ? (value ? c.onPrimary : c.tertiaryLabel) : undefined}
          accessibilityLabel={title}
        />
      }
    />
  );
}

export function Empty({ icon = 'receipt-outline', title, subtitle, action }: { icon?: IconName; title: string; subtitle?: string; action?: ReactNode }) {
  const { c } = useAppTheme();
  return (
    <View style={{ alignItems: 'center', paddingVertical: spacing.xxl, paddingHorizontal: spacing.xl, gap: spacing.sm }}>
      <Ionicons name={icon} size={40} color={c.tertiaryLabel} />
      <T variant="headline" style={{ textAlign: 'center' }}>
        {title}
      </T>
      {subtitle ? (
        <T variant="subhead" style={{ textAlign: 'center' }}>
          {subtitle}
        </T>
      ) : null}
      {action ? <View style={{ marginTop: spacing.sm }}>{action}</View> : null}
    </View>
  );
}

/** Material floating action button: Android only. On iOS the screen puts an add button in its header. */
export function Fab({ onPress, icon = 'add', label }: { onPress: () => void; icon?: IconName; label: string }) {
  const { c } = useAppTheme();
  if (!isAndroid) return null;
  return (
    <View style={{ position: 'absolute', right: spacing.lg, bottom: spacing.lg, borderRadius: radius.lg, boxShadow: shadows.raised }}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={label}
        android_ripple={{ color: 'rgba(43,26,0,0.16)' }}
        style={{ width: 56, height: 56, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}
      >
        <Ionicons name={icon} size={26} color={c.onAccent} />
      </Pressable>
    </View>
  );
}

export function ProgressBar({ value, color }: { value: number; color?: string }) {
  const { c } = useAppTheme();
  const pct = Math.max(0, Math.min(1, value));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct * 100) }}
      style={{ height: 6, borderRadius: 3, backgroundColor: c.surfaceAlt, overflow: 'hidden' }}
    >
      <View style={{ width: `${pct * 100}%`, height: '100%', borderRadius: 3, backgroundColor: color ?? c.primary }} />
    </View>
  );
}

/** Inline status message (replaces "success" alerts). */
export function Notice({ icon = 'information-circle-outline', children, tone = 'neutral' }: { icon?: IconName; children: ReactNode; tone?: 'neutral' | 'success' | 'error' }) {
  const { c } = useAppTheme();
  const color = tone === 'success' ? c.credit : tone === 'error' ? c.debit : c.secondaryLabel;
  return (
    <Row gap={spacing.sm} style={{ alignItems: 'flex-start' }}>
      <Ionicons name={icon} size={18} color={color} style={{ marginTop: 1 }} />
      <T variant="subhead" color={color} style={{ flex: 1 }} selectable={tone === 'error'}>
        {children}
      </T>
    </Row>
  );
}
