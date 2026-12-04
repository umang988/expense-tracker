import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, View } from 'react-native';
import { snack } from '../../../components/Snackbar';
import { Button, Field, Group, Input, ListItem, Notice, Screen, Section, Segmented, SwitchRow, T } from '../../../components/ui';
import { GOOGLE_WEB_CLIENT_ID } from '../../../config';
import { getSetting, setSetting, wipeAll } from '../../../db/database';
import { authenticate, isLockEnabled, lockSupport, setLockEnabled } from '../../../services/appLock';
import { setBackgroundSync } from '../../../services/background';
import { exportCsv, pickBackupFile, setPendingImport } from '../../../services/backup';
import {
  detectAppsInPastTransactions,
  getInstalledUpiApps,
  hasNotificationAccess,
  isPaymentAppsSupported,
  openNotificationAccess,
  processAppNotifications,
} from '../../../services/paymentApps';
import { connectGmail, disconnectGmail, syncGmail } from '../../../services/gmailSync';
import { hasSmsPermission, isSmsSupported, listenForSms, requestSmsPermission, syncSms } from '../../../services/smsSync';
import { emitDataChanged } from '../../../store/events';
import { spacing, useAppTheme, type ThemeMode } from '../../../theme';
import { fmtDateTime } from '../../../utils/format';

async function readState() {
  return {
    smsOk: await hasSmsPermission(),
    lastSms: Number(await getSetting('lastSmsSync')) || null,
    gmail: await getSetting('gmailEmail'),
    lastGmail: Number(await getSetting('lastGmailSync')) || null,
    bg: (await getSetting('bgSync')) === '1',
    autoCreate: (await getSetting('autoCreateAccounts')) !== '0',
    lock: await isLockEnabled(),
    lockSupport: await lockSupport(),
    notifAccess: hasNotificationAccess(),
    upiApps: (await getInstalledUpiApps(true)).map((a) => a.name),
    myUpiIds: (await getSetting('myUpiIds')) ?? '',
  };
}

type Status = { tone: 'success' | 'error' | 'neutral'; text: string } | null;

const plural = (n: number) => (n === 1 ? '1 transaction' : `${n} transactions`);

export default function Settings() {
  const { c, mode, setMode } = useAppTheme();
  const [st, setSt] = useState<Awaited<ReturnType<typeof readState>> | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [smsStatus, setSmsStatus] = useState<Status>(null);
  const [gmailStatus, setGmailStatus] = useState<Status>(null);
  const [appsStatus, setAppsStatus] = useState<Status>(null);
  const [upiIds, setUpiIds] = useState('');

  const refresh = useCallback(() => {
    readState().then((s) => {
      setSt(s);
      setUpiIds(s.myUpiIds);
    });
  }, []);
  useEffect(refresh, [refresh]);
  // Notification access is granted in system settings: re-check when the user comes back.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  /** Runs an action, showing its outcome inline in the section it belongs to. */
  const run = async (label: string, setStatus: (s: Status) => void, fn: () => Promise<string | null>) => {
    setBusy(label);
    setStatus(null);
    try {
      const msg = await fn();
      if (msg) setStatus({ tone: 'success', text: msg });
    } catch (e: any) {
      setStatus({ tone: 'error', text: e?.message ?? String(e) });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const enableSms = () =>
    run('sms', setSmsStatus, async () => {
      const ok = await requestSmsPermission();
      if (!ok) {
        setSmsStatus({ tone: 'error', text: 'SMS access was denied. Allow it in system settings to import bank messages.' });
        return null;
      }
      listenForSms(() => snack('New transaction added from SMS'));
      const n = await syncSms({ initialDays: 180 });
      return `Imported ${plural(n)} from the last 6 months.`;
    });

  const rescan = () =>
    run('rescan', setSmsStatus, async () => {
      const n = await syncSms({ fullDays: 365 });
      return n ? `Found ${plural(n)} that were missing.` : 'Nothing new in the last 12 months.';
    });

  const gmailConnect = () =>
    run('gmail', setGmailStatus, async () => {
      if (!GOOGLE_WEB_CLIENT_ID) throw new Error('Gmail needs a Google client ID in src/config.ts and a rebuild. See "Gmail setup" in the README.');
      const email = await connectGmail();
      if (!email) return null;
      const n = await syncGmail({ initialDays: 90 });
      return `Connected. Imported ${plural(n)} from the last 90 days.`;
    });

  const gmailSync = () =>
    run('gmailSync', setGmailStatus, async () => {
      const n = await syncGmail();
      return n ? `Imported ${plural(n)}.` : 'No new transactions.';
    });

  const saveUpiIds = () =>
    run('upiIds', setAppsStatus, async () => {
      const clean = upiIds.split(/[\s,;]+/).filter((v) => v.includes('@')).join(', ');
      if (clean === (st?.myUpiIds ?? '')) return null;
      await setSetting('myUpiIds', clean || null);
      setUpiIds(clean);
      const n = await detectAppsInPastTransactions();
      return n ? `Saved. Found the app for ${plural(n)}.` : 'Saved.';
    });

  const findPastApps = () =>
    run('pastApps', setAppsStatus, async () => {
      await processAppNotifications();
      const n = await detectAppsInPastTransactions();
      return n ? `Found the app for ${plural(n)}.` : 'No more apps found in past alerts.';
    });

  const toggleBg = async (v: boolean) => {
    setSt((s) => (s ? { ...s, bg: v } : s));
    try {
      await setBackgroundSync(v);
      await setSetting('bgSync', v ? '1' : '0');
    } catch (e: any) {
      snack(`Couldn't change background sync: ${e?.message ?? e}`);
      refresh();
    }
  };

  const toggleAutoCreate = async (v: boolean) => {
    setSt((s) => (s ? { ...s, autoCreate: v } : s));
    await setSetting('autoCreateAccounts', v ? '1' : '0');
  };

  // Changing the lock either way needs the owner, so an unlocked phone can't switch it off
  const toggleLock = async (v: boolean) => {
    const r = await authenticate(v ? 'Confirm to turn on app lock' : 'Confirm to turn off app lock');
    if (!r.ok) {
      if (!r.cancelled) snack(r.message);
      return;
    }
    await setLockEnabled(v);
    setSt((s) => (s ? { ...s, lock: v } : s));
    snack(v ? 'App lock is on' : 'App lock is off');
  };

  const startImport = async () => {
    try {
      const text = await pickBackupFile();
      if (!text) return;
      setPendingImport(text);
      router.push({ pathname: '/backup-password', params: { mode: 'import' } });
    } catch (e: any) {
      snack(`Couldn't open the file: ${e?.message ?? e}`);
    }
  };

  const csv = async () => {
    setBusy('csv');
    try {
      await exportCsv();
    } catch (e: any) {
      snack(`Export failed: ${e?.message ?? e}`);
    } finally {
      setBusy(null);
    }
  };

  // Irreversible and rare: a native confirmation is the right tool here.
  const wipe = () =>
    Alert.alert('Delete all data?', 'Accounts, transactions and EMIs are erased from this phone. Export a backup first if you might need them.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete everything',
        style: 'destructive',
        onPress: async () => {
          await wipeAll();
          emitDataChanged();
          refresh();
          snack('All data deleted');
        },
      },
    ]);

  const smsBody = !isSmsSupported ? (
    <Notice icon="alert-circle-outline">
      {process.env.EXPO_OS === 'ios'
        ? "iPhone doesn't let apps read SMS. Use Gmail import or add transactions yourself."
        : 'Reading SMS needs the installed app build, not Expo Go. See the README.'}
    </Notice>
  ) : st?.smsOk ? (
    <>
      <Row2 icon="checkmark-circle" color={c.credit} text="Bank SMS are imported automatically" />
      <T variant="subhead">
        New messages are picked up while the app is open and each time you open it.
        {st.lastSms ? ` Last checked ${fmtDateTime(st.lastSms)}.` : ''}
      </T>
      <Button title="Rescan the last 12 months" variant="tonal" icon="refresh" onPress={rescan} loading={busy === 'rescan'} style={{ alignSelf: 'flex-start' }} />
    </>
  ) : (
    <>
      <T variant="subhead">The app reads bank and card alerts and turns them into transactions. Your messages never leave this phone.</T>
      <Button title="Allow SMS access" icon="chatbubbles-outline" onPress={enableSms} loading={busy === 'sms'} style={{ alignSelf: 'flex-start' }} />
    </>
  );

  return (
    <Screen bottomInset={48}>
      <Section title="Appearance">
        <Segmented<ThemeMode>
          value={mode}
          onChange={setMode}
          options={[
            { label: 'System', value: 'system' },
            { label: 'Light', value: 'light' },
            { label: 'Dark', value: 'dark' },
          ]}
        />
      </Section>

      <Section
        title="Security"
        footer={
          st && !st.lockSupport.available
            ? 'Set up a fingerprint, PIN, pattern or password in your phone settings to use app lock.'
            : 'Asks again when you come back after 30 seconds away. Your fingerprint is used first, with your phone PIN as a backup.'
        }
      >
        <Group divided>
          <SwitchRow
            title="App lock"
            subtitle={st?.lockSupport.biometric ? `Unlock with ${st.lockSupport.method} or screen lock` : 'Unlock with your phone screen lock'}
            value={!!st?.lock && !!st?.lockSupport.available}
            onChange={st?.lockSupport.available ? toggleLock : () => snack('No screen lock is set up on this phone')}
          />
        </Group>
      </Section>

      <Section title="SMS import">
        <Group>
          {smsBody}
          {smsStatus ? <Notice tone={smsStatus.tone} icon={smsStatus.tone === 'error' ? 'alert-circle-outline' : 'checkmark-circle-outline'}>{smsStatus.text}</Notice> : null}
          {smsStatus?.tone === 'error' && !st?.smsOk ? (
            <Button title="Open system settings" variant="text" size="sm" onPress={() => Linking.openSettings()} style={{ alignSelf: 'flex-start' }} />
          ) : null}
        </Group>
      </Section>

      <Section title="Gmail import">
        <Group>
          {st?.gmail ? (
            <>
              <Row2 icon="checkmark-circle" color={c.credit} text={st.gmail} />
              {st.lastGmail ? <T variant="subhead">Last checked {fmtDateTime(st.lastGmail)}</T> : null}
              <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                <Button title="Check now" variant="tonal" icon="sync" onPress={gmailSync} loading={busy === 'gmailSync'} />
                <Button
                  title="Disconnect"
                  variant="text"
                  onPress={() =>
                    run('gmailOff', setGmailStatus, async () => {
                      await disconnectGmail();
                      return 'Gmail disconnected.';
                    })
                  }
                />
              </View>
            </>
          ) : (
            <>
              <T variant="subhead">Gives the app read-only access to bank alert emails. Mail comes straight from Google to this phone.</T>
              <Button title="Connect Gmail" icon="mail-outline" onPress={gmailConnect} loading={busy === 'gmail'} style={{ alignSelf: 'flex-start' }} />
            </>
          )}
          {gmailStatus ? <Notice tone={gmailStatus.tone} icon={gmailStatus.tone === 'error' ? 'alert-circle-outline' : 'checkmark-circle-outline'}>{gmailStatus.text}</Notice> : null}
        </Group>
      </Section>

      <Section
        title="Payment apps"
        footer="Shows which app (Google Pay, PhonePe, Paytm...) made each UPI payment. Only notifications from UPI apps that mention an amount are read, and they never leave this phone."
      >
        <Group>
          {!isPaymentAppsSupported ? (
            <Notice icon="alert-circle-outline">
              {process.env.EXPO_OS === 'ios'
                ? "iPhone doesn't let apps see other apps' notifications. You can still pick the app on each transaction."
                : 'Finding payment apps needs the installed app build, not Expo Go.'}
            </Notice>
          ) : (
            <>
              <T variant="subhead">
                {st?.upiApps.length ? `UPI apps on this phone: ${st.upiApps.join(', ')}.` : 'No UPI apps found on this phone.'}
              </T>
              {st?.notifAccess ? (
                <Row2 icon="checkmark-circle" color={c.credit} text="Reading payment notifications" />
              ) : (
                <>
                  <T variant="subhead">
                    Allow notification access so payment notifications like “₹250 paid to Swiggy” tag the bank transaction with the app.
                  </T>
                  <Button title="Allow notification access" icon="notifications-outline" onPress={openNotificationAccess} style={{ alignSelf: 'flex-start' }} />
                  <T variant="caption">
                    If Android says the setting is restricted: open App info for Expense Tracker, tap ⋮ and choose “Allow restricted settings”, then try again.
                  </T>
                </>
              )}
            </>
          )}
          <Field label="Your UPI IDs" hint="Optional. Some bank alerts mention your UPI ID, which tells which app paid. Separate several with commas.">
            <Input
              value={upiIds}
              onChangeText={setUpiIds}
              onEndEditing={saveUpiIds}
              placeholder="98xxxxxx10@ybl, name@okicici"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
            />
          </Field>
          <Button title="Find apps for past transactions" variant="tonal" icon="search" onPress={findPastApps} loading={busy === 'pastApps'} style={{ alignSelf: 'flex-start' }} />
          {appsStatus ? <Notice tone={appsStatus.tone} icon={appsStatus.tone === 'error' ? 'alert-circle-outline' : 'checkmark-circle-outline'}>{appsStatus.text}</Notice> : null}
        </Group>
      </Section>

      <Section title="Automation" footer="Android decides when background checks run, usually every 30 minutes or more.">
        <Group divided>
          <SwitchRow title="Check in the background" subtitle="Look for new SMS and email even when the app is closed" value={!!st?.bg} onChange={toggleBg} />
          <SwitchRow title="Create accounts automatically" subtitle="Add an account when a message mentions a new account or card number" value={st?.autoCreate ?? true} onChange={toggleAutoCreate} />
          <ListItem icon="pricetags-outline" title="Categories" onPress={() => router.push('/categories')} />
        </Group>
      </Section>

      <Section title="Backup" footer="Your data is stored only on this phone. Keep an encrypted backup somewhere safe, such as Google Drive or your email.">
        <Group divided>
          <ListItem
            icon="lock-closed-outline"
            title="Export encrypted backup"
            subtitle="Password-protected (AES-256)"
            onPress={() => router.push({ pathname: '/backup-password', params: { mode: 'export' } })}
          />
          <ListItem icon="download-outline" title="Restore from backup" subtitle="Merge with this phone, or replace it" onPress={startImport} />
          <ListItem icon="receipt-outline" title="Export statement" subtitle="PDF or CSV for a month or any date range" onPress={() => router.push('/statement')} />
          <ListItem icon="document-text-outline" title={busy === 'csv' ? 'Preparing CSV…' : 'Export CSV'} subtitle="All transactions, unencrypted, for spreadsheets" onPress={csv} />
        </Group>
      </Section>

      <Group divided>
        <ListItem icon="trash-outline" title="Delete all data" destructive onPress={wipe} />
      </Group>
    </Screen>
  );
}

function Row2({ icon, color, text }: { icon: 'checkmark-circle'; color: string; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <Ionicons name={icon} size={20} color={color} />
      <T variant="headline" style={{ flex: 1 }} selectable>
        {text}
      </T>
    </View>
  );
}
