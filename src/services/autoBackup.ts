import { Directory, File } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { dumpAll, getSetting, setSetting } from '../db/database';
import { encryptDump } from './backup';

const DAY = 24 * 60 * 60 * 1000;
const EVERY = 7 * DAY;
const KEEP = 4;
const PREFIX = 'expenses-auto-';
const PASSWORD_KEY = 'autoBackupPassword';

export interface AutoBackupState {
  enabled: boolean;
  folder: string | null;
  last: number | null;
}

export async function autoBackupState(): Promise<AutoBackupState> {
  const folder = await getSetting('autoBackupDir');
  return {
    enabled: (await getSetting('autoBackup')) === '1' && !!folder,
    folder: folder ? folderLabel(folder) : null,
    last: Number(await getSetting('lastAutoBackup')) || null,
  };
}

/** "primary:Documents/Backups" → "Documents/Backups" for showing the picked folder. */
function folderLabel(uri: string): string {
  const tail = decodeURIComponent(uri).split('/tree/').pop() ?? uri;
  return tail.replace(/^primary:/, '').replace(/^[^:]+:/, '') || 'Selected folder';
}

/** Ask for a folder (Android remembers the access), then keep the password in the keystore. */
export async function enableAutoBackup(password: string): Promise<void> {
  const dir = await Directory.pickDirectoryAsync();
  await SecureStore.setItemAsync(PASSWORD_KEY, password);
  await setSetting('autoBackupDir', dir.uri);
  await setSetting('autoBackup', '1');
  await runAutoBackup(true);
}

export async function disableAutoBackup(): Promise<void> {
  await setSetting('autoBackup', '0');
  await SecureStore.deleteItemAsync(PASSWORD_KEY);
}

/**
 * Write an encrypted backup to the chosen folder when a week has passed (or `force`), and keep
 * only the newest few. Returns the file name written, or null when nothing was due.
 */
export async function runAutoBackup(force = false): Promise<string | null> {
  if ((await getSetting('autoBackup')) !== '1') return null;
  const uri = await getSetting('autoBackupDir');
  const last = Number(await getSetting('lastAutoBackup')) || 0;
  if (!uri || (!force && Date.now() - last < EVERY)) return null;
  const password = await SecureStore.getItemAsync(PASSWORD_KEY);
  if (!password) throw new Error('The automatic backup password is missing. Turn automatic backups off and on again.');

  const dir = new Directory(uri);
  const name = `${PREFIX}${new Date().toISOString().slice(0, 10)}.etbak`;
  const text = await encryptDump(await dumpAll(), password);
  for (const f of dir.list()) if (f instanceof File && f.name === name) f.delete();
  const file = dir.createFile(name, 'application/octet-stream');
  await file.write(text);
  await setSetting('lastAutoBackup', String(Date.now()));

  const old = dir
    .list()
    .filter((f): f is File => f instanceof File && f.name.startsWith(PREFIX))
    .sort((a, b) => b.name.localeCompare(a.name))
    .slice(KEEP);
  for (const f of old) {
    try {
      f.delete();
    } catch (e) {
      console.warn('could not remove old backup', f.name, e);
    }
  }
  return name;
}
