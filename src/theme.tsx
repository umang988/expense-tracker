import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme, type TextStyle } from 'react-native';
import { getSetting, setSetting } from './db/database';

/**
 * Single source of truth for visual values. Screens use components; components use these tokens.
 *
 * Royal violet carries actions, selection and charts. Red and green mean money out and money in,
 * and nothing else, so an amount's colour always tells you which way the money went.
 *
 * Marigold is the one accent: violet's complement, used sparingly for the thing to look at first
 * (the add button, the highlighted chart value). It is a fill colour, never text on a light surface.
 */

export type ThemeMode = 'system' | 'light' | 'dark';

const light = {
  dark: false,
  bg: '#F5F4F9',
  surface: '#FFFFFF',
  surfaceAlt: '#ECEAF3',
  label: '#16141F',
  secondaryLabel: '#4C4858',
  tertiaryLabel: '#77728A',
  separator: '#DCD9E5',
  primary: '#5B47C8',
  primaryContainer: '#E6E1FF',
  onPrimary: '#FFFFFF',
  onPrimaryContainer: '#22155E',
  accent: '#F2A31B',
  onAccent: '#2B1A00',
  accentContainer: '#FFEBC7',
  onAccentContainer: '#4A3000',
  debit: '#B3261E',
  credit: '#1E7B45',
  warning: '#8F5F00',
  chart: '#5B47C8',
  chartMuted: '#CBC2F6',
  ripple: 'rgba(91,71,200,0.14)',
  scrim: 'rgba(16,12,32,0.45)',
  snackbar: '#2B2838',
  onSnackbar: '#F1EFF7',
  snackbarAction: '#C8BEFF',
};

const dark: typeof light = {
  dark: true,
  bg: '#0F0E14',
  surface: '#18171F',
  surfaceAlt: '#23212C',
  label: '#E7E5EE',
  secondaryLabel: '#ADA9B9',
  tertiaryLabel: '#7F7A92',
  separator: '#2D2B37',
  primary: '#BDB1FF',
  primaryContainer: '#342C6E',
  onPrimary: '#24166B',
  onPrimaryContainer: '#E6E0FF',
  accent: '#FFBE4D',
  onAccent: '#2B1A00',
  accentContainer: '#4D3608',
  onAccentContainer: '#FFE2AE',
  debit: '#FFB0A8',
  credit: '#7FD9A0',
  warning: '#E8B84A',
  chart: '#BDB1FF',
  chartMuted: '#3C3672',
  ripple: 'rgba(189,177,255,0.16)',
  scrim: 'rgba(0,0,0,0.6)',
  snackbar: '#E5E1F0',
  onSnackbar: '#1B1925',
  snackbarAction: '#5B47C8',
};

export type Colors = typeof light;

/** 4-point grid. row gap (sm) < group gap (lg) < section gap (xl). */
export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 24, full: 9999 } as const;

/** System font (Roboto / SF), sized after the platform type ramps. */
export const typeRamp = {
  largeTitle: { fontSize: 32, fontWeight: '700', letterSpacing: -0.5 },
  title: { fontSize: 22, fontWeight: '600' },
  headline: { fontSize: 17, fontWeight: '600' },
  body: { fontSize: 16, fontWeight: '400' },
  subhead: { fontSize: 14, fontWeight: '400' },
  caption: { fontSize: 12, fontWeight: '400' },
  section: { fontSize: 14, fontWeight: '600' },
} as const satisfies Record<string, TextStyle>;

export type TypeVariant = keyof typeof typeRamp;

export const shadows = {
  raised: '0 3px 8px rgba(0, 0, 0, 0.18)',
} as const;

interface ThemeCtx {
  c: Colors;
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
}

const Ctx = createContext<ThemeCtx>({ c: light, mode: 'system', setMode: () => {} });

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('system');

  useEffect(() => {
    getSetting('theme').then((v) => {
      if (v === 'light' || v === 'dark' || v === 'system') setModeState(v);
    });
  }, []);

  const setMode = useCallback((m: ThemeMode) => {
    setModeState(m);
    setSetting('theme', m);
  }, []);

  const isDark = mode === 'dark' || (mode === 'system' && system === 'dark');
  const value = useMemo(() => ({ c: isDark ? dark : light, mode, setMode }), [isDark, mode, setMode]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAppTheme() {
  return use(Ctx);
}
