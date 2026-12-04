import '../services/background'; // registers the background task definition at startup
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useMemo } from 'react';
import { AppState, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { LockGate } from '../components/LockGate';
import { SnackbarHost, snack } from '../components/Snackbar';
import { listenForAppNotifications } from '../services/paymentApps';
import { hasSmsPermission, listenForSms } from '../services/smsSync';
import { syncAll } from '../services/sync';
import { AppThemeProvider, useAppTheme } from '../theme';

// The brand screen in LockGate takes over from the splash once it has drawn
SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 300, fade: true });

function useAutoSync() {
  useEffect(() => {
    let unsubscribe = () => {};
    const stopAppNotifications = listenForAppNotifications();
    (async () => {
      if (await hasSmsPermission()) unsubscribe = listenForSms(() => snack('New transaction added from SMS'));
      syncAll();
    })();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') syncAll();
    });
    return () => {
      unsubscribe();
      stopAppNotifications();
      sub.remove();
    };
  }, []);
}

function Navigator() {
  const { c } = useAppTheme();
  useAutoSync();
  const navTheme = useMemo(() => {
    const base = c.dark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: { ...base.colors, background: c.bg, card: c.bg, text: c.label, border: c.separator, primary: c.primary },
    };
  }, [c]);

  const sheet = {
    presentation: 'formSheet',
    sheetAllowedDetents: 'fitToContents',
    sheetGrabberVisible: true,
    sheetCornerRadius: 24,
    contentStyle: { backgroundColor: c.surface },
  } as const;

  return (
    <ThemeProvider value={navTheme}>
      <StatusBar style={c.dark ? 'light' : 'dark'} />
      <View style={{ flex: 1, backgroundColor: c.bg }}>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: c.bg },
            headerTintColor: c.label,
            headerShadowVisible: false,
            contentStyle: { backgroundColor: c.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="transaction/[id]" options={{ title: 'Transaction', presentation: 'modal' }} />
          <Stack.Screen name="account/[id]" options={{ title: 'Account' }} />
          <Stack.Screen name="account-form" options={{ title: 'Account', presentation: 'modal' }} />
          <Stack.Screen name="emi-form" options={{ title: 'EMI', presentation: 'modal' }} />
          <Stack.Screen name="categories" options={{ title: 'Categories' }} />
          <Stack.Screen name="statement" options={{ title: 'Export statement', presentation: 'modal' }} />
          <Stack.Screen name="backup-password" options={{ ...sheet, headerShown: false }} />
          <Stack.Screen name="merge-account" options={{ ...sheet, headerShown: false }} />
        </Stack>
        <SnackbarHost />
      </View>
    </ThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <AppThemeProvider>
        <LockGate>
          <Navigator />
        </LockGate>
      </AppThemeProvider>
    </SafeAreaProvider>
  );
}
