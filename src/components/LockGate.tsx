import { Ionicons } from '@expo/vector-icons';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, AppState, Easing, Image, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { authenticate, isLockEnabled, lockSupport, RELOCK_AFTER_MS, type LockSupport } from '../services/appLock';
import { radius, spacing, useAppTheme } from '../theme';
import { Button, T } from './ui';

const LOGO = require('../../assets/logo.png');
const LOGO_SIZE = 112;

/** Lock is wanted and the phone can do it. Re-read each time, so Settings changes apply. */
async function readLock() {
  const [on, support] = await Promise.all([isLockEnabled(), lockSupport()]);
  return { lock: on && support.available, support };
}

type Phase =
  | 'boot' // first launch: brand intro over the app
  | 'locked' // waiting for fingerprint / PIN
  | 'covered' // app is in the background; hide its content from the task switcher
  | 'open';

/**
 * Wraps the app. The app renders underneath from the start so data is ready the moment
 * the overlay lifts; the overlay is opaque, so nothing shows until the user is in.
 */
export function LockGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>('boot');
  const [support, setSupport] = useState<LockSupport | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [mounted, setMounted] = useState(true);

  const authing = useRef(false);
  const phaseRef = useRef<Phase>(phase);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  const backgroundAt = useRef<number | null>(null);
  const [fade] = useState(() => new Animated.Value(1));

  const lift = useCallback(() => {
    setPhase('open');
    Animated.timing(fade, { toValue: 0, duration: 320, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(({ finished }) => {
      if (finished) setMounted(false);
    });
  }, [fade]);

  const cover = useCallback((next: Phase) => {
    fade.stopAnimation();
    fade.setValue(1);
    setMounted(true);
    setPhase(next);
  }, [fade]);

  const unlock = useCallback(async () => {
    if (authing.current) return;
    authing.current = true;
    setBusy(true);
    setMessage(null);
    const r = await authenticate();
    authing.current = false;
    setBusy(false);
    if (r.ok) lift();
    else setMessage(r.message);
  }, [lift]);

  // Cold start
  useEffect(() => {
    let alive = true;
    const started = Date.now();
    readLock().then(({ lock, support: s }) => {
      if (!alive) return;
      setSupport(s);
      if (lock) {
        setPhase('locked');
        setTimeout(unlock, 450); // let the intro land before the system sheet slides up
      } else {
        // Hold the intro just long enough to be seen, then get out of the way
        setTimeout(() => alive && lift(), Math.max(0, 900 - (Date.now() - started)));
      }
    });
    return () => {
      alive = false;
    };
  }, [unlock, lift]);

  // Background / foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', async (s) => {
      // The PIN screen is its own activity on Android, so the app "backgrounds" while it shows
      if (authing.current) return;
      if (s === 'background') {
        backgroundAt.current = Date.now();
        const { lock, support: sup } = await readLock();
        setSupport(sup);
        // Already locked (or still on the intro): leave it; never downgrade a lock to a cover.
        // Also skip if the user came straight back before the settings read finished.
        if (lock && phaseRef.current === 'open' && AppState.currentState !== 'active') cover('covered');
      } else if (s === 'active') {
        const away = backgroundAt.current == null ? 0 : Date.now() - backgroundAt.current;
        backgroundAt.current = null;
        if (phaseRef.current !== 'covered') return;
        if (away >= RELOCK_AFTER_MS) {
          setPhase('locked');
          setTimeout(unlock, 250);
        } else {
          lift();
        }
      }
    });
    return () => sub.remove();
  }, [cover, unlock, lift]);

  return (
    <View style={{ flex: 1 }}>
      {children}
      {mounted ? (
        <Animated.View
          style={[StyleSheet.absoluteFill, { opacity: fade }]}
          pointerEvents={phase === 'open' ? 'none' : 'auto'}
          onLayout={() => SplashScreen.hide()}
        >
          <BrandScreen phase={phase} support={support} message={message} busy={busy} onUnlock={unlock} />
        </Animated.View>
      ) : null}
    </View>
  );
}

function BrandScreen({
  phase,
  support,
  message,
  busy,
  onUnlock,
}: {
  phase: Phase;
  support: LockSupport | null;
  message: string | null;
  busy: boolean;
  onUnlock: () => void;
}) {
  const { c } = useAppTheme();
  const insets = useSafeAreaInsets();
  const [logo] = useState(() => new Animated.Value(0));
  const [text] = useState(() => new Animated.Value(0));
  const [action] = useState(() => new Animated.Value(0));
  const showAction = phase === 'locked';

  useEffect(() => {
    Animated.parallel([
      Animated.spring(logo, { toValue: 1, damping: 14, stiffness: 140, mass: 0.9, useNativeDriver: true }),
      Animated.timing(text, { toValue: 1, duration: 420, delay: 160, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
    ]).start();
  }, [logo, text]);

  useEffect(() => {
    Animated.timing(action, { toValue: showAction ? 1 : 0, duration: 300, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [action, showAction]);

  const method = support?.method ?? 'fingerprint';
  const icon = method === 'face' ? 'scan-outline' : method === 'fingerprint' ? 'finger-print' : 'keypad-outline';
  const title = method === 'screen lock' ? 'Unlock' : `Unlock with ${method}`;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, overflow: 'hidden' }}>
      {/* Soft colour fields: the brand violet and its marigold accent */}
      <View style={[styles.glow, { width: 420, height: 420, top: -140, right: -160, backgroundColor: c.primary, opacity: c.dark ? 0.16 : 0.1 }]} />
      <View style={[styles.glow, { width: 300, height: 300, bottom: -90, left: -120, backgroundColor: c.accent, opacity: c.dark ? 0.14 : 0.16 }]} />

      <View style={styles.center}>
        <Animated.View
          style={{
            opacity: logo.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }),
            transform: [{ scale: logo.interpolate({ inputRange: [0, 1], outputRange: [0.72, 1] }) }],
          }}
        >
          <View
            style={{
              width: LOGO_SIZE,
              height: LOGO_SIZE,
              borderRadius: LOGO_SIZE * 0.227,
              boxShadow: c.dark ? '0 18px 40px rgba(0,0,0,0.55)' : '0 18px 40px rgba(91,71,200,0.38)',
            }}
          >
            <Image source={LOGO} style={{ width: LOGO_SIZE, height: LOGO_SIZE }} accessibilityIgnoresInvertColors />
          </View>
        </Animated.View>

        <Animated.View
          style={{
            alignItems: 'center',
            gap: spacing.xs,
            marginTop: spacing.xl,
            opacity: text,
            transform: [{ translateY: text.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
          }}
        >
          <View accessibilityRole="header">
            <T variant="largeTitle">Expense Tracker</T>
          </View>
          <T variant="subhead" color={c.secondaryLabel}>
            Every rupee, accounted for.
          </T>
        </Animated.View>
      </View>

      <Animated.View
        pointerEvents={showAction ? 'auto' : 'none'}
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: insets.bottom + spacing.xxxl,
          alignItems: 'center',
          gap: spacing.md,
          paddingHorizontal: spacing.xl,
          opacity: action,
          transform: [{ translateY: action.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }],
        }}
      >
        <View style={[styles.lockBadge, { backgroundColor: c.primaryContainer }]}>
          <Ionicons name="lock-closed" size={14} color={c.onPrimaryContainer} />
          <T variant="caption" color={c.onPrimaryContainer} style={{ fontWeight: '600' }}>
            Locked
          </T>
        </View>
        <Button title={title} icon={icon} size="lg" onPress={onUnlock} loading={busy} style={{ alignSelf: 'stretch' }} />
        <View accessibilityLiveRegion="polite">
          <T variant="caption" color={message ? c.debit : c.tertiaryLabel} style={{ textAlign: 'center', minHeight: 16 }}>
            {message ?? (support?.biometric ? 'You can also use your phone PIN, pattern or password' : ' ')}
          </T>
        </View>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  glow: { position: 'absolute', borderRadius: radius.full },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: spacing.xxxl },
  lockBadge: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, borderRadius: radius.full },
});
