import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { radius, spacing, useAppTheme } from '../theme';
import { compactMoney, money } from '../utils/format';
import { T } from './ui';

/**
 * Single-series columns (spend per month). One hue; the selected column takes the accent and its
 * exact value is read out above the plot. Tap is the mobile stand-in for hover.
 */
export function ColumnChart({ data, height = 132 }: { data: { label: string; value: number }[]; height?: number }) {
  const { c } = useAppTheme();
  const [sel, setSel] = useState<number>(data.length - 1);
  const max = Math.max(1, ...data.map((d) => d.value));
  const selected = data[Math.min(sel, data.length - 1)];
  return (
    <View style={{ gap: spacing.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm }}>
        <T variant="headline" style={{ fontVariant: ['tabular-nums'] }}>
          {selected ? money(selected.value) : ''}
        </T>
        <T variant="subhead">{selected?.label}</T>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', height, gap: spacing.sm }}>
        {data.map((d, i) => (
          <Pressable
            key={d.label + i}
            onPress={() => setSel(i)}
            hitSlop={{ top: 8, bottom: 8 }}
            style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}
            accessibilityRole="button"
            accessibilityLabel={`${d.label}: ${money(d.value)}`}
            accessibilityState={{ selected: i === sel }}
          >
            <View
              style={{
                height: Math.max(2, (d.value / max) * (height - 4)),
                backgroundColor: i === sel ? c.accent : c.chartMuted,
                borderTopLeftRadius: 4,
                borderTopRightRadius: 4,
              }}
            />
          </Pressable>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: -spacing.xs }}>
        {data.map((d, i) => (
          <T key={d.label + i} variant="caption" role={i === sel ? 'label' : 'secondary'} style={{ flex: 1, textAlign: 'center' }}>
            {d.label}
          </T>
        ))}
      </View>
    </View>
  );
}

/**
 * Horizontal bars, each named and valued in text (identity is never colour-only).
 * The largest bar takes the accent: where most of the money went.
 */
export function BarList({ data, onPress }: { data: { label: string; value: number }[]; onPress?: (label: string) => void }) {
  const { c } = useAppTheme();
  const max = Math.max(1, ...data.map((d) => d.value));
  const total = data.reduce((s, d) => s + d.value, 0) || 1;
  const top = data.reduce((best, d, i) => (d.value > data[best].value ? i : best), 0);
  return (
    <View style={{ gap: spacing.xs }}>
      {data.map((d, i) => (
        <Pressable
          key={d.label}
          onPress={() => onPress?.(d.label)}
          accessibilityRole="button"
          accessibilityLabel={`${d.label}: ${money(d.value)}, ${Math.round((d.value / total) * 100)} percent. Show transactions`}
          android_ripple={{ color: c.ripple }}
          style={{ gap: spacing.xs + 2, paddingVertical: spacing.sm, marginHorizontal: -spacing.lg, paddingHorizontal: spacing.lg }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: spacing.md }}>
            <T numberOfLines={1} style={{ flex: 1 }}>
              {d.label}
            </T>
            <T variant="subhead" style={{ fontVariant: ['tabular-nums'] }}>
              {compactMoney(d.value)}
              <T variant="subhead" role="tertiary">{`  ${Math.round((d.value / total) * 100)}%`}</T>
            </T>
          </View>
          <View style={{ height: 6, borderRadius: radius.full, backgroundColor: c.surfaceAlt }}>
            <View style={{ width: `${(d.value / max) * 100}%`, height: '100%', borderRadius: radius.full, backgroundColor: i === top ? c.accent : c.chart }} />
          </View>
        </Pressable>
      ))}
    </View>
  );
}
