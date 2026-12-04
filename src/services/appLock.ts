import * as LocalAuthentication from 'expo-local-authentication';
import { getSetting, setSetting } from '../db/database';

/** How long the app may sit in the background before it locks again. */
export const RELOCK_AFTER_MS = 30_000;

export type LockSupport = {
  /** The phone has some screen lock (fingerprint, face, PIN, pattern or password). */
  available: boolean;
  /** A biometric is enrolled, so the prompt opens on it and offers the PIN as fallback. */
  biometric: boolean;
  /** Short name of the main method, for button labels. */
  method: 'fingerprint' | 'face' | 'screen lock';
};

export async function lockSupport(): Promise<LockSupport> {
  try {
    const [level, types] = await Promise.all([LocalAuthentication.getEnrolledLevelAsync(), LocalAuthentication.supportedAuthenticationTypesAsync()]);
    const biometric = level >= LocalAuthentication.SecurityLevel.BIOMETRIC_WEAK;
    const { AuthenticationType: A } = LocalAuthentication;
    const method = !biometric ? 'screen lock' : types.includes(A.FINGERPRINT) ? 'fingerprint' : types.includes(A.FACIAL_RECOGNITION) ? 'face' : 'fingerprint';
    return { available: level > LocalAuthentication.SecurityLevel.NONE, biometric, method };
  } catch {
    return { available: false, biometric: false, method: 'screen lock' };
  }
}

/** App lock is on unless the user turned it off. */
export async function isLockEnabled() {
  return (await getSetting('appLock')) !== '0';
}

export async function setLockEnabled(on: boolean) {
  await setSetting('appLock', on ? '1' : '0');
}

export type UnlockResult = { ok: true } | { ok: false; cancelled: boolean; message: string };

/**
 * Shows the system prompt. Biometrics come first (fingerprint where the phone has one);
 * the prompt offers the phone's PIN, pattern or password as the fallback, and goes
 * straight to it when no biometric is enrolled.
 */
export async function authenticate(promptMessage = 'Unlock Expense Tracker'): Promise<UnlockResult> {
  try {
    const r = await LocalAuthentication.authenticateAsync({
      promptMessage,
      promptSubtitle: 'Use your fingerprint or screen lock',
      cancelLabel: 'Cancel',
      disableDeviceFallback: false,
      biometricsSecurityLevel: 'weak',
      requireConfirmation: false,
    });
    if (r.success) return { ok: true };
    const cancelled = r.error === 'user_cancel' || r.error === 'system_cancel' || r.error === 'app_cancel';
    return { ok: false, cancelled, message: errorText(r.error) };
  } catch (e: any) {
    return { ok: false, cancelled: false, message: e?.message ?? String(e) };
  }
}

function errorText(error: string) {
  switch (error) {
    case 'user_cancel':
    case 'system_cancel':
    case 'app_cancel':
      return 'Unlock cancelled';
    case 'lockout':
      return 'Too many attempts. Try again in a moment or use your PIN.';
    case 'not_enrolled':
    case 'passcode_not_set':
      return 'No screen lock is set up on this phone.';
    case 'authentication_failed':
      return "That didn't match. Try again.";
    default:
      return "Couldn't unlock. Try again.";
  }
}
