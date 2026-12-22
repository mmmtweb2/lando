// Owner alerts: tells the founder when something breaks on the server, so a tester's complaint is
// not the first sign of trouble. OFF unless ALERTS_ENABLED=true.
//
// Channels (any combination): ALERT_WEBHOOK_URL (JSON POST, works with Slack/Discord/Make/Zapier
// style incoming webhooks) and email through Resend to ADMIN_ALERT_EMAIL (RESEND_API_KEY needed).
// Never throws, never blocks a request. Spam guard: the same alert key is sent at most once per
// 15 minutes and at most 30 alerts per hour overall. Messages carry only a short description
// (method + path without query string, status, a trimmed error line) — no bodies, tokens or emails.

import { Resend } from 'resend';

const SAME_KEY_MS = 15 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const HOURLY_MAX = 30;

export interface AlertSender { webhook(text: string): Promise<void>; email(subject: string, text: string): Promise<void> }

export function alertsEnabled(): boolean { return process.env.ALERTS_ENABLED === 'true'; }

const lastByKey = new Map<string, number>();
let hourStart = 0;
let hourCount = 0;

export function resetAlertState(): void { lastByKey.clear(); hourStart = 0; hourCount = 0; }

/** True when this alert may go out now (and records it). */
export function allowAlert(key: string, now = Date.now()): boolean {
  if (now - hourStart > HOUR_MS) { hourStart = now; hourCount = 0; }
  if (hourCount >= HOURLY_MAX) return false;
  const last = lastByKey.get(key);
  if (last !== undefined && now - last < SAME_KEY_MS) return false;
  if (lastByKey.size > 500) { for (const [k, t] of lastByKey) if (now - t > SAME_KEY_MS) lastByKey.delete(k); }
  lastByKey.set(key, now);
  hourCount += 1;
  return true;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const defaultSender: AlertSender = {
  async webhook(text) {
    const url = process.env.ALERT_WEBHOOK_URL;
    if (!url || !/^https:\/\//i.test(url)) return;
    // `text` is the Slack shape, `content` the Discord one; generic receivers just read the JSON.
    await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, content: text }), signal: AbortSignal.timeout(5000) });
  },
  async email(subject, text) {
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return;
    const to = process.env.ADMIN_ALERT_EMAIL || 'tirnoer.digital@gmail.com';
    await new Resend(apiKey).emails.send({
      from: `Pagey <${process.env.RESEND_FROM_EMAIL ?? 'onboarding@resend.dev'}>`,
      to: [to], subject,
      html: `<div dir="rtl" style="font-family:sans-serif;font-size:15px;color:#1e293b;"><p>${escapeHtml(text)}</p><p style="color:#64748b;font-size:13px;">${new Date().toLocaleString('he-IL')}</p></div>`,
    });
  },
};

/** Fire-and-forget. `key` groups repeats of the same problem (default: the text itself). */
export async function notifyOwner(text: string, key?: string, sender: AlertSender = defaultSender): Promise<boolean> {
  if (!alertsEnabled()) return false;
  const msg = text.replace(/\s+/g, ' ').trim().slice(0, 500);
  if (!allowAlert(key ?? msg)) return false;
  const results = await Promise.allSettled([sender.webhook(`🚨 Pagey: ${msg}`), sender.email('Pagey: התראה מהשרת', msg)]);
  for (const r of results) if (r.status === 'rejected') console.error('[ALERT] send failed:', r.reason instanceof Error ? r.reason.message : r.reason);
  return true;
}

/** "GET /api/x?token=…" -> "GET /api/x" (query strings can hold secrets). */
export function describeRequest(method: string, originalUrl: string): string {
  return `${method} ${originalUrl.split('?')[0].slice(0, 120)}`;
}

// ─── Customer failure alerts (README part 161, migration 059) ───────────────────────────────────────
// When something fails FOR A CUSTOMER (a weekly post gave up, a review reply did not publish, the Google
// connection broke, a payment / renewal failed or a SUMIT charge matched nothing, a page did not go live,
// or the server throws 500s in a burst), Moshe gets ONE plain-Hebrew email with a link to the admin panel.
// At most one per (customer, kind) per 24 hours: remembered in memory and in admin_alerts (so a restart or
// a second server does not resend). Every alert is also listed in the admin "התראות" tab (last 50).
//
// ON by default (RESEND_API_KEY needed for the email); CUSTOMER_ALERTS=off turns the email off (the admin
// list keeps recording). Independent of ALERTS_ENABLED, which still governs notifyOwner above.
// Never throws, never blocks the caller: call it as `void reportFailure({...})`.

export const FAILURE_WINDOW_MS = 24 * 60 * 60 * 1000;

export const FAILURE_KINDS = {
  post_failed: { title: 'פוסט שבועי לא פורסם בגוגל', action: 'הלקוח רואה את זה ב"מה עשינו". בדקו את החיבור שלו לגוגל; הפוסט הבא ייכתב כרגיל.' },
  review_reply_failed: { title: 'תשובה לביקורת לא פורסמה בגוגל', action: 'התשובה נשארה טיוטה ממתינה אצל הלקוח. בדקו את החיבור שלו לגוגל.' },
  google_disconnected: { title: 'החיבור של הלקוח לגוגל נותק', action: 'הלקוח קיבל מייל לחבר מחדש. אם לא יחבר תוך יום-יומיים, כדאי להתקשר אליו.' },
  payment_failed: { title: 'תשלום או חיוב חודשי נכשל', action: 'בדקו את התשלום בממשק SUMIT ובלשונית "דפי נחיתה" (תשלומים לבדיקה).' },
  payment_mismatch: { title: 'תשלום שלא מתאים לאף הזמנה', action: 'תשלום הגיע מ-SUMIT ולא הותאם. בדקו אותו ידנית ב-SUMIT לפני כל פעולה.' },
  renewal_failed: { title: 'בעיה בהוראת הקבע', action: 'בדקו את הוראת הקבע של הלקוח בממשק SUMIT (יצירה או עצירה לא הצליחו).' },
  page_publish_failed: { title: 'פרסום דף נכשל', action: 'אם נוכה קרדיט, הוא הוחזר. בדקו את הדף בניהול ונסו לפרסם שוב.' },
  server_errors: { title: 'קפיצה בשגיאות שרת', action: 'בדקו את הלוגים בשרת ואת לשונית "בריאות מערכת".' },
  // README part 183: the AI provider rejected the key: every AI feature (pages, FAQ, posts, replies) is down.
  ai_key_failed: { title: 'מפתח ה-AI נדחה', action: 'החליפו את ANTHROPIC_API_KEY בשרת (Coolify) ופרסו מחדש. עד אז כל הכתיבה האוטומטית לא עובדת.' },
} as const;
export type FailureKind = keyof typeof FAILURE_KINDS;
export const isFailureKind = (v: unknown): v is FailureKind => typeof v === 'string' && Object.prototype.hasOwnProperty.call(FAILURE_KINDS, v);

export const SYSTEM_CUSTOMER = 'system';
export interface FailureInput { kind: FailureKind; customer?: string | null; detail?: string | null }
export interface FailureRow { kind: FailureKind; customer: string; dedupe_key: string; summary: string; detail: string | null; emailed: boolean; created_at: string }

export function normalizeCustomer(c: string | null | undefined): string {
  const v = (c ?? '').trim().toLowerCase().slice(0, 120);
  return v || SYSTEM_CUSTOMER;
}
export const failureKey = (kind: FailureKind, customer: string | null | undefined) => `${kind}:${normalizeCustomer(customer)}`;

/** One send per key per window. In memory; the table check in reportFailure covers restarts. */
export class FailureDedupe {
  private last = new Map<string, number>();
  constructor(private readonly windowMs = FAILURE_WINDOW_MS) {}
  allow(key: string, now = Date.now()): boolean {
    const t = this.last.get(key);
    if (t !== undefined && now - t < this.windowMs) return false;
    if (this.last.size > 2000) for (const [k, v] of this.last) if (now - v >= this.windowMs) this.last.delete(k);
    this.last.set(key, now);
    return true;
  }
  clear(): void { this.last.clear(); }
}

/** Free text from an error, made safe for an email: one line, no query strings or long tokens, 300 chars. */
export function cleanDetail(d: string | null | undefined): string | null {
  if (!d) return null;
  const v = String(d).replace(/\s+/g, ' ').replace(/\?\S*/g, '').replace(/[A-Za-z0-9_\-.]{40,}/g, '…').trim().slice(0, 300);
  return v || null;
}

const appUrl = () => (process.env.PUBLIC_APP_URL || 'https://pagey.co.il').replace(/\/$/, '');
const heTime = (d: Date) => d.toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' });

export function formatFailure(i: { kind: FailureKind; customer: string; detail: string | null; at: Date }): { subject: string; text: string; html: string } {
  const k = FAILURE_KINDS[i.kind];
  const sys = i.customer === SYSTEM_CUSTOMER;
  const link = `${appUrl()}/admin`;
  const body = [
    `מה קרה: ${k.title}`,
    `לקוח: ${sys ? 'כללי (לא לקוח מסוים)' : i.customer}`,
    ...(i.detail ? [`פרטים: ${i.detail}`] : []),
    `מה לעשות: ${k.action}`,
    `מתי: ${heTime(i.at)}`,
  ];
  const footer = 'התראה מאותו סוג על אותו לקוח לא תישלח שוב ב-24 השעות הקרובות.';
  const subject = `Pagey: ${k.title}${sys ? '' : ` (${i.customer})`}`.slice(0, 160);
  const html = `<div dir="rtl" style="font-family:sans-serif;font-size:15px;line-height:1.6;color:#1e293b;">`
    + body.map((l) => `<p style="margin:0 0 6px;">${escapeHtml(l)}</p>`).join('')
    + `<p style="margin:16px 0;"><a href="${escapeHtml(link)}" style="background:#2E63F6;color:#fff;padding:8px 16px;border-radius:8px;text-decoration:none;">לפאנל הניהול</a></p>`
    + `<p style="color:#64748b;font-size:13px;">${escapeHtml(footer)}</p></div>`;
  return { subject, text: [...body, `לפאנל הניהול: ${link}`, footer].join('\n'), html };
}

export interface FailureStore {
  /** true = already alerted inside the window, false = not, null = cannot tell (table missing / error). */
  sentSince(key: string, since: Date): Promise<boolean | null>;
  insert(row: FailureRow): Promise<boolean>;
  /** null = table missing (before migration 059). */
  latest(limit: number): Promise<FailureRow[] | null>;
}
export interface FailureMailer { send(subject: string, text: string, html: string): Promise<boolean> }

const tableMissing = (m?: string) => /admin_alerts|does not exist|schema cache|42P01|PGRST205/i.test(m ?? '');
// The supabase client is imported lazily: this module is loaded by app.ts and by tests that never touch the DB.
const db = async () => (await import('../config/supabase')).supabase;
export const supabaseFailureStore: FailureStore = {
  async sentSince(key, since) {
    const { data, error } = await (await db()).from('admin_alerts').select('id').eq('dedupe_key', key).gte('created_at', since.toISOString()).limit(1);
    if (error) return null;
    return ((data ?? []) as unknown[]).length > 0;
  },
  async insert(row) {
    const { error } = await (await db()).from('admin_alerts').insert(row);
    if (error && !tableMissing(error.message)) console.error('[ALERT] could not record alert:', error.message.slice(0, 120));
    return !error;
  },
  async latest(limit) {
    const { data, error } = await (await db()).from('admin_alerts').select('kind, customer, dedupe_key, summary, detail, emailed, created_at')
      .order('created_at', { ascending: false }).limit(limit);
    if (error) { if (tableMissing(error.message)) return null; throw new Error(error.message); }
    return (data ?? []) as FailureRow[];
  },
};

export const resendFailureMailer: FailureMailer = {
  async send(subject, text, html) {
    if (process.env.CUSTOMER_ALERTS === 'off') return false;
    const apiKey = process.env.RESEND_API_KEY;
    if (!apiKey) return false;
    const to = process.env.ADMIN_ALERT_EMAIL || 'tirnoer.digital@gmail.com';
    await new Resend(apiKey).emails.send({ from: `Pagey <${process.env.RESEND_FROM_EMAIL ?? 'onboarding@resend.dev'}>`, to: [to], subject, text, html });
    // The subject line only (no detail) to the optional webhook (Slack/Discord/Make).
    await defaultSender.webhook(`🚨 ${subject}`).catch(() => undefined);
    return true;
  },
};

const failureDedupe = new FailureDedupe();
const recentFailures: FailureRow[] = [];   // the admin list before migration 059 (since this process started)
const serverErrorTimes: number[] = [];
export function resetFailureState(): void { failureDedupe.clear(); recentFailures.length = 0; serverErrorTimes.length = 0; }

export type FailureOutcome = 'sent' | 'recorded' | 'deduped' | 'invalid';
export interface FailureDeps { store?: FailureStore; mailer?: FailureMailer; now?: Date; dedupe?: FailureDedupe }

/** The ONE entry point for "something failed for a customer". Never throws. */
export async function reportFailure(input: FailureInput, deps: FailureDeps = {}): Promise<FailureOutcome> {
  try {
    if (!isFailureKind(input.kind)) return 'invalid';
    const store = deps.store ?? supabaseFailureStore;
    const mailer = deps.mailer ?? resendFailureMailer;
    const now = deps.now ?? new Date();
    const customer = normalizeCustomer(input.customer);
    const key = failureKey(input.kind, customer);
    const detail = cleanDetail(input.detail);
    if (!(deps.dedupe ?? failureDedupe).allow(key, now.getTime())) return 'deduped';
    if ((await store.sentSince(key, new Date(now.getTime() - FAILURE_WINDOW_MS)).catch(() => null)) === true) return 'deduped';
    const msg = formatFailure({ kind: input.kind, customer, detail, at: now });
    let emailed = false;
    try { emailed = await mailer.send(msg.subject, msg.text, msg.html); } catch (e) {
      console.error('[ALERT] email failed:', e instanceof Error ? e.message.slice(0, 120) : 'unknown');
    }
    const row: FailureRow = { kind: input.kind, customer, dedupe_key: key, summary: FAILURE_KINDS[input.kind].title, detail, emailed, created_at: now.toISOString() };
    recentFailures.unshift(row);
    if (recentFailures.length > 50) recentFailures.length = 50;
    await store.insert(row).catch(() => false);
    return emailed ? 'sent' : 'recorded';
  } catch (e) {
    console.error('[ALERT] reportFailure crashed:', e instanceof Error ? e.message : e);
    return 'invalid';
  }
}

/** Last `limit` alerts for the admin tab. Before migration 059: this process's own, with notMigrated. */
export async function listFailures(limit = 50, store: FailureStore = supabaseFailureStore): Promise<{ alerts: FailureRow[]; notMigrated: boolean }> {
  const rows = await store.latest(limit);
  if (rows === null) return { alerts: recentFailures.slice(0, limit), notMigrated: true };
  return { alerts: rows, notMigrated: false };
}

// Server error spike: SPIKE_COUNT or more HTTP 500s inside SPIKE_WINDOW_MS -> one server_errors alert.
export const SPIKE_COUNT = 10;
export const SPIKE_WINDOW_MS = 10 * 60 * 1000;
/** Call on every HTTP 500. Returns true when this call crossed the spike threshold (alert attempted). */
export function noteServerError(now = Date.now(), deps: FailureDeps = {}): boolean {
  serverErrorTimes.push(now);
  while (serverErrorTimes.length && now - serverErrorTimes[0] > SPIKE_WINDOW_MS) serverErrorTimes.shift();
  if (serverErrorTimes.length < SPIKE_COUNT) return false;
  const n = serverErrorTimes.length;
  serverErrorTimes.length = 0;
  void reportFailure({ kind: 'server_errors', customer: SYSTEM_CUSTOMER, detail: `${n} שגיאות 500 ב-10 הדקות האחרונות` }, { ...deps, now: new Date(now) });
  return true;
}
