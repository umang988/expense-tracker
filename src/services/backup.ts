import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import * as Crypto from 'expo-crypto';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { dumpAll, listTransactions, restoreAll, type DbDump } from '../db/database';
import { emitDataChanged } from '../store/events';

/**
 * Backup file format (JSON):
 *   { format: "expense-tracker-backup", v: 1, kdf: "PBKDF2-SHA256", iter, salt, iv, data }
 * `data` = AES-256-GCM(key = PBKDF2(password, salt), iv, JSON(dump)), all base64.
 * GCM authenticates the data, so a wrong password or a tampered file fails to decrypt.
 */
const FORMAT = 'expense-tracker-backup';
const ITERATIONS = 150_000;

// ---- encoding helpers (no reliance on TextEncoder/atob being present) ----
function utf8Encode(s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    let c = ch.codePointAt(0)!;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

function utf8Decode(b: Uint8Array): string {
  let out = '';
  const chunk: number[] = [];
  const flush = () => {
    out += String.fromCodePoint(...chunk);
    chunk.length = 0;
  };
  for (let i = 0; i < b.length; ) {
    const x = b[i++];
    let cp: number;
    if (x < 0x80) cp = x;
    else if (x < 0xe0) cp = ((x & 31) << 6) | (b[i++] & 63);
    else if (x < 0xf0) cp = ((x & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else cp = ((x & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    chunk.push(cp);
    if (chunk.length >= 4096) flush();
  }
  flush();
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function toB64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    s += B64[(n >> 18) & 63] + B64[(n >> 12) & 63];
    s += i + 1 < b.length ? B64[(n >> 6) & 63] : '=';
    s += i + 2 < b.length ? B64[n & 63] : '=';
  }
  return s;
}

function fromB64(s: string): Uint8Array {
  const clean = s.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buf = 0, bits = 0, j = 0;
  for (const ch of clean) {
    buf = (buf << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[j++] = (buf >> bits) & 0xff;
    }
  }
  return out.subarray(0, j);
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number) {
  return pbkdf2Async(sha256, utf8Encode(password), salt, { c: iterations, dkLen: 32 });
}

export async function encryptDump(dump: DbDump, password: string): Promise<string> {
  const salt = Crypto.getRandomBytes(16);
  const iv = Crypto.getRandomBytes(12);
  const key = await deriveKey(password, salt, ITERATIONS);
  const payload = utf8Encode(JSON.stringify({ exportedAt: Date.now(), ...dump }));
  const ct = gcm(key, iv).encrypt(payload);
  return JSON.stringify({
    format: FORMAT,
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iter: ITERATIONS,
    salt: toB64(salt),
    iv: toB64(iv),
    data: toB64(ct),
  });
}

export async function decryptBackup(fileText: string, password: string): Promise<DbDump> {
  let env: any;
  try {
    env = JSON.parse(fileText);
  } catch {
    throw new Error('This is not a valid backup file.');
  }
  if (env?.format !== FORMAT) throw new Error('This is not an Expense Tracker backup.');
  const key = await deriveKey(password, fromB64(env.salt), env.iter);
  let plain: Uint8Array;
  try {
    plain = gcm(key, fromB64(env.iv)).decrypt(fromB64(env.data));
  } catch {
    throw new Error('Wrong password, or the file is damaged.');
  }
  return JSON.parse(utf8Decode(plain));
}

function stamp() {
  const d = new Date();
  const p = (n: number) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

async function shareText(name: string, text: string, mimeType: string) {
  const file = new File(Paths.cache, name);
  if (file.exists) file.delete();
  file.create();
  file.write(text);
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType, dialogTitle: 'Save backup' });
  } else {
    throw new Error('Sharing is not available on this device.');
  }
}

export async function exportEncrypted(password: string) {
  const dump = await dumpAll();
  const text = await encryptDump(dump, password);
  await shareText(`expenses-${stamp()}.etbak`, text, 'application/octet-stream');
}

export async function pickBackupFile(): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, type: '*/*' });
  if (res.canceled) return null;
  return new File(res.assets[0].uri).text();
}

export async function importEncrypted(fileText: string, password: string, mode: 'replace' | 'merge') {
  const dump = await decryptBackup(fileText, password);
  const r = await restoreAll(dump, mode);
  emitDataChanged();
  return r;
}

function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Plain (unencrypted) CSV for spreadsheets. */
export async function exportCsv() {
  const rows = await listTransactions({ limit: 1_000_000 });
  const header = ['Date', 'Account', 'Type', 'Amount', 'Category', 'Mode', 'App', 'Merchant', 'Remark', 'Tags', 'Source', 'Excluded'];
  const lines = [header.join(',')];
  for (const t of rows) {
    lines.push(
      [new Date(t.date).toISOString(), t.account_name, t.direction, t.amount, t.category, t.mode, t.app, t.merchant, t.remark, t.tags, t.source, t.excluded ? 'yes' : '']
        .map(csvCell)
        .join(','),
    );
  }
  await shareText(`expenses-${stamp()}.csv`, lines.join('\n'), 'text/csv');
}

// A picked backup waits here while the password sheet is open (route params can't carry the file).
let pendingImport: string | null = null;
export function setPendingImport(text: string | null) {
  pendingImport = text;
}
export function takePendingImport(): string | null {
  return pendingImport;
}
