import type * as GoogleSigninLib from '@react-native-google-signin/google-signin';
import { GMAIL_QUERY, GMAIL_SCOPE, GOOGLE_WEB_CLIENT_ID } from '../config';
import { getSetting, setSetting } from '../db/database';
import { emitDataChanged } from '../store/events';
import { ingestMany, type IncomingMessage } from './ingest';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const DAY = 24 * 60 * 60 * 1000;
let lib: typeof GoogleSigninLib | null = null;

/**
 * Loaded lazily: the library's native module is missing in Expo Go, and importing it
 * at startup would crash the whole app instead of just disabling Gmail.
 */
async function google(): Promise<typeof GoogleSigninLib> {
  if (lib) return lib;
  try {
    const mod = await import('@react-native-google-signin/google-signin');
    mod.GoogleSignin.configure({
      scopes: [GMAIL_SCOPE],
      ...(GOOGLE_WEB_CLIENT_ID ? { webClientId: GOOGLE_WEB_CLIENT_ID } : {}),
    });
    lib = mod;
    return mod;
  } catch {
    throw new Error("Gmail sign-in doesn't work in Expo Go. Install the app build to use it.");
  }
}

export async function connectGmail(): Promise<string | null> {
  const { GoogleSignin, isSuccessResponse } = await google();
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const res = await GoogleSignin.signIn();
  if (!isSuccessResponse(res)) return null;
  if (!res.data.scopes.includes(GMAIL_SCOPE)) {
    const added = await GoogleSignin.addScopes({ scopes: [GMAIL_SCOPE] });
    if (!added || !isSuccessResponse(added)) return null;
  }
  await setSetting('gmailEmail', res.data.user.email);
  return res.data.user.email;
}

export async function disconnectGmail() {
  try {
    const { GoogleSignin } = await google();
    await GoogleSignin.revokeAccess();
    await GoogleSignin.signOut();
  } catch {
    // already signed out
  }
  await setSetting('gmailEmail', null);
  await setSetting('lastGmailSync', null);
}

async function accessToken(): Promise<string | null> {
  if (!(await getSetting('gmailEmail'))) return null;
  try {
    const { GoogleSignin } = await google();
    const silent = await GoogleSignin.signInSilently();
    if (silent.type !== 'success') return null;
    const { accessToken } = await GoogleSignin.getTokens();
    return accessToken;
  } catch {
    return null;
  }
}

async function gfetch<T>(token: string, path: string): Promise<T> {
  const r = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  if (r.status === 401) {
    await (await google()).GoogleSignin.clearCachedAccessToken(token);
    throw new Error('Your Gmail sign-in expired. Try again to sign back in.');
  }
  if (!r.ok) throw new Error(`Gmail API ${r.status}: ${await r.text()}`);
  return r.json() as Promise<T>;
}

// ---- MIME helpers ----
type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[]; headers?: { name: string; value: string }[] };

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function b64urlToUtf8(data: string): string {
  const s = data.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, '');
  const bytes: number[] = [];
  let buf = 0;
  let bits = 0;
  for (const ch of s) {
    const v = B64.indexOf(ch);
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buf >> bits) & 0xff);
    }
  }
  // UTF-8 decode
  let out = '';
  for (let i = 0; i < bytes.length; ) {
    const b = bytes[i++];
    if (b < 0x80) out += String.fromCharCode(b);
    else if (b < 0xe0) out += String.fromCharCode(((b & 0x1f) << 6) | (bytes[i++] & 0x3f));
    else if (b < 0xf0) out += String.fromCharCode(((b & 0x0f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f));
    else {
      const cp = ((b & 0x07) << 18) | ((bytes[i++] & 0x3f) << 12) | ((bytes[i++] & 0x3f) << 6) | (bytes[i++] & 0x3f);
      out += String.fromCodePoint(cp);
    }
  }
  return out;
}

function findBody(p: Part, mime: string): string | null {
  if (p.mimeType === mime && p.body?.data) return b64urlToUtf8(p.body.data);
  for (const c of p.parts ?? []) {
    const r = findBody(c, mime);
    if (r) return r;
  }
  return null;
}

function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|td|li)>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#8377;|&#x20b9;/gi, '₹')
    .replace(/&[a-z]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface GmailMessage {
  id: string;
  internalDate: string;
  payload: Part;
}

export async function syncGmail(opts: { initialDays?: number } = {}): Promise<number> {
  const token = await accessToken();
  if (!token) return 0;
  const last = Number((await getSetting('lastGmailSync')) ?? 0);
  const now = Date.now();
  const since = last ? last - DAY : now - (opts.initialDays ?? 60) * DAY;
  const q = `${GMAIL_QUERY} after:${Math.floor(since / 1000)}`;

  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const res = await gfetch<{ messages?: { id: string }[]; nextPageToken?: string }>(
      token,
      `/messages?maxResults=100&q=${encodeURIComponent(q)}${pageToken ? `&pageToken=${pageToken}` : ''}`,
    );
    ids.push(...(res.messages ?? []).map((m) => m.id));
    pageToken = res.nextPageToken;
  } while (pageToken && ids.length < 1000);

  const msgs: IncomingMessage[] = [];
  for (const id of ids) {
    try {
      const m = await gfetch<GmailMessage>(token, `/messages/${id}?format=full`);
      const headers = m.payload.headers ?? [];
      const from = headers.find((h) => h.name.toLowerCase() === 'from')?.value ?? '';
      const subject = headers.find((h) => h.name.toLowerCase() === 'subject')?.value ?? '';
      const plain = findBody(m.payload, 'text/plain');
      const html = plain ? null : findBody(m.payload, 'text/html');
      const body = (plain ?? (html ? htmlToText(html) : '')).replace(/\s+/g, ' ').slice(0, 3000);
      msgs.push({ sender: from, body: `${subject}. ${body}`, date: Number(m.internalDate), source: 'email', sourceId: id });
    } catch (e) {
      console.warn('gmail message failed', id, e);
    }
  }
  const added = await ingestMany(msgs);
  await setSetting('lastGmailSync', String(now));
  if (added) emitDataChanged();
  return added;
}
