import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { radius, spacing, useAppTheme } from '../theme';
import type { IconName } from './ui';

export const TAB_ICONS: Record<string, { label: string; icon: IconName; iconSelected: IconName }> = {
  '(home)': { label: 'Home', icon: 'home-outline', iconSelected: 'home' },
  transactions: { label: 'History', icon: 'receipt-outline', iconSelected: 'receipt' },
  accounts: { label: 'Accounts', icon: 'wallet-outline', iconSelected: 'wallet' },
  emis: { label: 'EMIs', icon: 'calendar-outline', iconSelected: 'calendar' },
  settings: { label: 'Settings', icon: 'settings-outline', iconSelected: 'settings' },
};

/**
 * Bottom menu. Every tab shows its icon and name; the selected tab is a filled rounded square styled
 * like the main Button (primary fill, onPrimary content, semibold label). Anchored to the bottom edge (not floating) and hidden while the keyboard is open.
 * Switching tabs is not animated: it happens many times a day.
 */
export function TabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const { c } = useAppTheme();
  const [keyboard, setKeyboard] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);

  if (keyboard && process.env.EXPO_OS === 'android') return null;

  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        backgroundColor: c.surface,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: c.separator,
        paddingTop: spacing.sm,
        paddingBottom: Math.max(insets.bottom, spacing.sm),
        paddingHorizontal: spacing.xs,
      }}
    >
      {state.routes.map((route, index) => {
        const focused = index === state.index;
        const meta = TAB_ICONS[route.name];
        const label = meta?.label ?? descriptors[route.key]?.options.title ?? route.name;

        const onPress = () => {
          const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (!focused && !event.defaultPrevented) navigateToTab(route.key);
        };

        return (
          <Pressable
            key={route.key}
            onPress={onPress}
            onLongPress={() => emitter.emit({ type: 'tabLongPress', target: route.key })}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={`${label}, tab ${index + 1} of ${state.routes.length}`}
            style={{ flex: 1, alignItems: 'center' }}
          >
            {({ pressed }) => (
              <View
                style={{
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  minWidth: 68,
                  minHeight: 52,
                  paddingHorizontal: spacing.sm,
                  paddingVertical: spacing.xs + 2,
                  borderRadius: radius.md,
                  borderCurve: 'continuous',
                  overflow: 'hidden',
                  backgroundColor: focused ? c.primary : pressed ? c.surfaceAlt : 'transparent',
                }}
              >
                <Ionicons
                  name={focused ? meta?.iconSelected ?? 'ellipse' : meta?.icon ?? 'ellipse-outline'}
                  size={22}
                  color={focused ? c.onPrimary : c.secondaryLabel}
                />
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: 12,
                    fontWeight: '600',
                    color: focused ? c.onPrimary : c.secondaryLabel,
                  }}
                >
                  {label}
                </Text>
              </View>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
