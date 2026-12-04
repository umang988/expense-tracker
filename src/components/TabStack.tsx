import { Stack } from 'expo-router';
import { useAppTheme } from '../theme';

/** Each tab owns a native stack so it gets a real header (large title on iOS). */
export function TabStack({ title }: { title: string }) {
  const { c } = useAppTheme();
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: c.bg },
        headerTintColor: c.label,
        headerShadowVisible: false,
        headerLargeTitleEnabled: true,
        headerLargeTitleShadowVisible: false,
        contentStyle: { backgroundColor: c.bg },
      }}
    >
      <Stack.Screen name="index" options={{ title }} />
    </Stack>
  );
}
