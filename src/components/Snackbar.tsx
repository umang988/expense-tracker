import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { radius, shadows, spacing, useAppTheme } from '../theme';

type Snack = { id: number; message: string; action?: { label: string; onPress: () => void } };

let current: Snack | null = null;
let seq = 0;
const listeners = new Set<(s: Snack | null) => void>();

function publish(s: Snack | null) {
  current = s;
  listeners.forEach((l) => l(s));
}

/** Brief message at the bottom of the screen, optionally with one action (e.g. Undo). */
export function snack(message: string, action?: Snack['action']) {
  publish({ id: ++seq, message, action });
}

export function SnackbarHost() {
  const { c } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [s, setS] = useState<Snack | null>(current);

  useEffect(() => {
    listeners.add(setS);
    return () => {
      listeners.delete(setS);
    };
  }, []);

  useEffect(() => {
    if (!s) return;
    const t = setTimeout(() => {
      if (current?.id === s.id) publish(null);
    }, s.action ? 6000 : 3500);
    return () => clearTimeout(t);
  }, [s]);

  if (!s) return null;
  return (
    <View
      pointerEvents="box-none"
      style={{ position: 'absolute', left: spacing.lg, right: spacing.lg, bottom: insets.bottom + 96 }}
    >
      <View
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing.md,
          minHeight: 48,
          paddingLeft: spacing.lg,
          paddingRight: s.action ? spacing.xs : spacing.lg,
          borderRadius: radius.sm,
          backgroundColor: c.snackbar,
          boxShadow: shadows.raised,
        }}
      >
        <Text style={{ flex: 1, color: c.onSnackbar, fontSize: 14, paddingVertical: spacing.md }}>{s.message}</Text>
        {s.action ? (
          <Pressable
            onPress={() => {
              s.action!.onPress();
              publish(null);
            }}
            accessibilityRole="button"
            hitSlop={8}
            style={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm }}
          >
            <Text style={{ color: c.snackbarAction, fontWeight: '700', fontSize: 14 }}>{s.action.label}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
