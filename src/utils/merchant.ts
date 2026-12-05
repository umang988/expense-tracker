/** Web-address endings: "NETFLIX.COM" is Netflix. */
const DOMAIN = /\.(com|in|net|org|co|io|app)(\.in)?\b/gi;

/** Words that don't tell two merchants apart ("Zomato Ltd" and "ZOMATO" are one merchant). */
const NOISE = /\b(pvt|private|ltd|limited|llp|inc|india|co|corp|corporation|the|payments?|services?|technologies|tech|retail|online|store)\b/g;

/**
 * A stable key for a merchant across differently written alerts: "ZOMATO LTD", "Zomato" and
 * "zomato@hdfcbank" all give "zomato". UPI references like "UPI/P2M/433/ZOMATO LTD" keep the
 * last part. Returns null when nothing recognisable is left.
 */
export function merchantKey(merchant: string | null | undefined): string | null {
  if (!merchant) return null;
  let m = merchant.toLowerCase().trim();
  if (m.includes('/')) m = m.split('/').filter(Boolean).pop() ?? m;
  if (m.includes('@')) m = m.split('@')[0];
  m = m.replace(DOMAIN, '').replace(/[^a-z0-9 ]+/g, ' ').replace(NOISE, ' ');
  // UPI handles often end in digits ("swiggy123"); a bare number isn't a merchant.
  const key = m.replace(/\s+/g, '').replace(/\d+$/, '');
  return key.length >= 2 ? key : null;
}

/** A readable merchant name for lists: the shop name, not the UPI handle. */
export function merchantLabel(merchant: string): string {
  let m = merchant.trim();
  if (m.includes('/')) m = m.split('/').filter(Boolean).pop() ?? m;
  if (m.includes('@')) m = m.split('@')[0];
  m = m.replace(DOMAIN, '').replace(/[._-]+/g, ' ').trim().toLowerCase();
  return m.replace(/\b\w/g, (ch) => ch.toUpperCase()) || merchant;
}
