// Which emails a customer gets, one switch per kind (README part 175, gaps GX-02/GX-03/GX-17).
//
// Before this, ONE switch (seo_email_prefs.monthly_digest, "הפסקת קבלת סיכומים והתראות") decided every
// customer email AND, because the review sweep picked its accounts from the same list, whether we kept
// working for them (drafts for old reviews). Now:
//   • every optional email has its own switch (seo_email_prefs, migration 065), default on;
//   • the link at the bottom of an email turns off only that kind ("הפסקת המיילים האלה"), the page it
//     opens also offers "all of them", and the dashboard shows all switches (GET/PUT /api/me/email-prefs);
//   • work never depends on these switches: only the email about it does.
//
// Service messages about the account itself (activation, "approve again") are not optional and have no
// switch; they link to the switches instead. The subscription-ending emails have their own switch.
//
// Before migration 065 runs, the new columns are missing: reading falls back to the old single switch
// (monthly_digest=false meant "no emails at all"), so nobody who unsubscribed gets mail they refused.

import crypto from 'crypto';
import { Resend } from 'resend';
import { supabase } from '../config/supabase';
import { isEntitled } from './entitlements.service';

export const EMAIL_TYPES = [
  'review_waiting', 'gbp_disconnected', 'listings_reminder', 'setup_reminder', 'monthly_digest', 'draft_reminders', 'drafts_expiring',
  'subscription_ending',
] as const;
export type EmailType = (typeof EMAIL_TYPES)[number];
export type EmailPrefs = Record<EmailType, boolean>;

/** What the switch is called on screen and on the unsubscribe page. Plural, short. */
export const EMAIL_LABEL: Record<EmailType, string> = {
  review_waiting: 'ביקורות ופוסטים שמחכים לאישור שלכם',
  gbp_disconnected: 'כשהחיבור לכרטיס בגוגל מתנתק',
  listings_reminder: 'תזכורת לעדכן את הפרטים במקומות נוספים',
  setup_reminder: 'תזכורת להמשך ההקמה',
  monthly_digest: 'סיכום חודשי',
  draft_reminders: 'תזכורות על אתר שעוד לא פורסם',
  drafts_expiring: 'אזהרה לפני מחיקה של אתר שלא פורסם',
  subscription_ending: 'תזכורת לפני סוף המנוי או תקופת הניסיון, וכשהם מסתיימים',
};

/** The types that existed before 065 had their own column; the rest default from the old single switch. */
const LEGACY_FROM_DIGEST: EmailType[] = ['review_waiting', 'gbp_disconnected', 'listings_reminder', 'setup_reminder'];

export const defaultPrefs = (): EmailPrefs => Object.fromEntries(EMAIL_TYPES.map((t) => [t, true])) as EmailPrefs;
export const isEmailType = (v: unknown): v is EmailType => typeof v === 'string' && (EMAIL_TYPES as readonly string[]).includes(v);

const APP_URL = (process.env.PUBLIC_APP_URL || 'https://pagey.co.il').replace(/\/$/, '');
const API_URL = () => (process.env.PUBLIC_API_URL || process.env.PUBLIC_APP_URL || 'https://pagey.co.il').replace(/\/$/, '');
/** The dashboard sheet with all the switches (the client opens it from this query). */
export const PREFS_PAGE_URL = `${APP_URL}/dashboard?area=settings&emails=1`;

export class EmailPrefsError extends Error {
  constructor(public readonly code: 'not_migrated' | 'db', message?: string) { super(message ?? code); }
}
const missingCol = (m?: string, code?: string) => code === '42703' || code === 'PGRST204' || /column .* does not exist|schema cache/i.test(m ?? '');

type Row = Partial<Record<EmailType, boolean | null>> & { email: string };

/** One row → the full set of switches. A missing column (before 065) falls back to the old switch. */
export function prefsFromRow(r: Row | null | undefined): EmailPrefs {
  const p = defaultPrefs();
  if (!r) return p;
  for (const t of EMAIL_TYPES) if (typeof r[t] === 'boolean') p[t] = r[t] as boolean;
  if (r.monthly_digest === false) for (const t of LEGACY_FROM_DIGEST) if (typeof r[t] !== 'boolean') p[t] = false;
  return p;
}

/** Rows of these addresses, new columns when they exist, else the columns of 036/049. Never throws: a read error = defaults (sends), except a legacy opt-out we could read. */
async function readRows(emails: string[]): Promise<Row[]> {
  if (!emails.length) return [];
  const out: Row[] = [];
  for (let i = 0; i < emails.length; i += 200) {
    const chunk = emails.slice(i, i + 200);
    const q = (cols: string) => supabase.from('seo_email_prefs').select(cols).in('email', chunk) as unknown as PromiseLike<{ data: unknown[] | null; error: { message: string; code?: string } | null }>;
    let { data, error } = await q(`email, ${EMAIL_TYPES.join(', ')}`);
    if (error && missingCol(error.message, error.code)) {
      ({ data, error } = await q('email, monthly_digest, draft_reminders'));
      if (error && missingCol(error.message, error.code)) ({ data, error } = await q('email, monthly_digest'));
    }
    if (error) { console.error('[EMAIL-PREFS] read failed:', error.message.slice(0, 120)); continue; }
    out.push(...((data ?? []) as unknown as Row[]));
  }
  return out;
}

export async function getPrefs(email: string): Promise<EmailPrefs> {
  return prefsFromRow((await readRows([email]))[0]);
}

/** The addresses (of `emails`) that want this kind of email, in the same order. */
export async function wanting(emails: string[], type: EmailType): Promise<string[]> {
  const rows = new Map((await readRows(emails)).map((r) => [r.email, r]));
  return emails.filter((e) => prefsFromRow(rows.get(e))[type]);
}
export async function wants(email: string, type: EmailType): Promise<boolean> {
  return (await getPrefs(email))[type];
}

/** Saves some switches. Throws not_migrated when a new column does not exist yet (migration 065). */
export async function setPrefs(email: string, patch: Partial<EmailPrefs>, now = new Date()): Promise<EmailPrefs> {
  const clean: Partial<EmailPrefs> = {};
  for (const t of EMAIL_TYPES) if (typeof patch[t] === 'boolean') clean[t] = patch[t];
  if (Object.keys(clean).length) {
    // Every switch is written, not only the changed ones: a switch that still followed the old single
    // one (NULL, migration 065) is fixed at what the customer saw, so changing one never flips another.
    const full = { ...(await getPrefs(email)), ...clean };
    const { error } = await supabase.from('seo_email_prefs').upsert({ email, ...full, updated_at: now.toISOString() }, { onConflict: 'email' });
    if (error) throw missingCol(error.message, error.code) ? new EmailPrefsError('not_migrated') : new EmailPrefsError('db', error.message);
  }
  return getPrefs(email);
}

export const allOff = (): EmailPrefs => Object.fromEntries(EMAIL_TYPES.map((t) => [t, false])) as EmailPrefs;

// ── Who has the product ──────────────────────────────────────────────────────

/** Accounts that hold the Google-promotion product now. Throws on a failed read. */
export async function entitledAccounts(now = new Date()): Promise<string[]> {
  const { data, error } = await supabase.from('user_products').select('email, status, current_period_end').eq('product', 'seo_autopilot');
  if (error) throw new Error(error.message);
  return ((data ?? []) as { email: string; status: string; current_period_end: string | null }[]).filter((r) => isEntitled(r, now)).map((r) => r.email);
}

// ── Unsubscribe links: one per kind ──────────────────────────────────────────
// Same signed-token scheme as the monthly digest (DIGEST_SECRET), scoped to "email-unsub:<type>".

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');
const mac = (email: string, secret: string, purpose: string) => crypto.createHmac('sha256', secret).update(`${purpose}:${email}`).digest('base64url');
const purposeOf = (type: EmailType) => `email-unsub:${type}`;

export function signTypeUnsub(email: string, type: EmailType, secret = process.env.DIGEST_SECRET ?? ''): string {
  return `${b64(email)}.${mac(email, secret, purposeOf(type))}`;
}
export function verifyTypeUnsub(token: unknown, type: unknown, secret = process.env.DIGEST_SECRET ?? ''): string | null {
  if (typeof token !== 'string' || !isEmailType(type) || !secret || token.length > 400) return null;
  const [p, m] = token.split('.');
  if (!p || !m) return null;
  let email: string;
  try { email = Buffer.from(p, 'base64url').toString('utf8'); } catch { return null; }
  const want = Buffer.from(mac(email, secret, purposeOf(type))); const got = Buffer.from(m);
  return want.length === got.length && crypto.timingSafeEqual(want, got) ? email : null;
}
/** The one-click link for this kind, or null without DIGEST_SECRET (then no link, and callers that need one do not send). */
export function typeUnsubUrl(email: string, type: EmailType, secret = process.env.DIGEST_SECRET ?? ''): string | null {
  if (!secret) return null;
  return `${API_URL()}/api/me/email-prefs/unsubscribe?type=${type}&t=${signTypeUnsub(email, type, secret)}`;
}

/** Mail is configured: a provider key and the secret for the unsubscribe links. */
export const mailReady = (): boolean => !!process.env.RESEND_API_KEY && !!process.env.DIGEST_SECRET;

// ── Footer + sending ─────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The small print every customer email ends with: why they got it, stop THIS kind, and choose the others. */
export function prefsFooter(reason: string, unsub: string | null): { html: string; text: string } {
  const stop = unsub ? ` <a href="${esc(unsub)}" style="color:#94a3b8">הפסקת המיילים האלה</a> ·` : '';
  return {
    html: `<p style="color:#94a3b8;font-size:12px">${esc(reason)}${stop} <a href="${esc(PREFS_PAGE_URL)}" style="color:#94a3b8">בחירת המיילים שתקבלו</a></p>`,
    text: `${reason}${unsub ? `\nהפסקת המיילים האלה: ${unsub}` : ''}\nבחירת המיילים שתקבלו: ${PREFS_PAGE_URL}`,
  };
}

export interface CustomerMail { to: string; bcc?: string[]; subject: string; html: string; text: string; unsub?: string | null }

/** Sends one customer email through Resend. Throws on failure (callers release their claim). */
export async function sendCustomerMail(m: CustomerMail): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY missing');
  const r = await new Resend(apiKey).emails.send({
    from: `Pagey <${process.env.RESEND_FROM_EMAIL ?? 'onboarding@resend.dev'}>`, to: [m.to], subject: m.subject, html: m.html, text: m.text,
    ...(m.bcc?.length ? { bcc: m.bcc } : {}),
    ...(m.unsub ? { headers: { 'List-Unsubscribe': `<${m.unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
  });
  if (r.error) throw new Error(r.error.message);
}

// ── Once-only claims ─────────────────────────────────────────────────────────
// seo_digest_log (migration 036) is a (email, text key) primary key: the digest uses it per month and the
// setup reminder per account. The new one-off emails use it the same way with their own prefixed keys
// ("ends_soon:2027-01-05", "post_waiting:<id>"), so no new table is needed and nothing is sent twice.

export interface Claims { claim(email: string, key: string): Promise<boolean>; release(email: string, key: string): Promise<void> }
export const dbClaims: Claims = {
  async claim(email, key) {
    const { error } = await supabase.from('seo_digest_log').insert({ email, month: key.slice(0, 200) });
    if (!error) return true;
    if (error.code === '23505') return false;
    throw new Error(error.message);
  },
  async release(email, key) { await supabase.from('seo_digest_log').delete().eq('email', email).eq('month', key.slice(0, 200)); },
};

/** Claims `key`, sends, and releases the claim when the send fails. 'sent' | 'already' | 'failed'. */
export async function sendOnce(email: string, key: string, send: () => Promise<void>, claims: Claims = dbClaims): Promise<'sent' | 'already' | 'failed'> {
  let claimed = false;
  try {
    claimed = await claims.claim(email, key);
    if (!claimed) return 'already';
    await send();
    return 'sent';
  } catch (e) {
    if (claimed) await claims.release(email, key).catch(() => undefined);
    console.error('[MAIL] one email failed:', key.split(':')[0], e instanceof Error ? e.message.slice(0, 160) : 'unknown');
    return 'failed';
  }
}

// ── Team members (GX-17) ─────────────────────────────────────────────────────

/** Active members of this account who asked to get its lead and review emails too (migration 065). [] before it. */
export async function notifiedMembers(owner: string): Promise<string[]> {
  try {
    const { data, error } = await supabase.from('account_members').select('member_email')
      .eq('owner_email', owner).eq('status', 'active').eq('notify_emails', true).limit(10);
    if (error) return [];
    return ((data ?? []) as { member_email: string }[]).map((r) => r.member_email).filter((m) => m && m !== owner);
  } catch { return []; }
}
