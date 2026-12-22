// Service emails about the account itself (README part 175): state changes the customer used to hear
// nothing about.
//
//   GX-05  the product (paid subscription that will not renew, or a beta/manual grant with an end date)
//          ends: one email 7 days before, one on the day it ended. What is kept, what stops, how to come back.
//   GX-04  the customer came back after the product ended: the details are still approved, but the consent
//          to publish in their name was cleared when it ended (gbpEntitlementEnd). One email asking them to
//          approve again. Consent is NEVER restored by the server: only the customer's own approval does it.
//   GX-14  a beta or manual activation: one "החשבון פעיל" email.
//
// "Approve again" and "active" are service messages (no switch, like the annual-plan reminder). The two
// "ends" emails obey their own switch (seo_email_prefs.subscription_ending, default on), with a one-click link. Each is claimed once in seo_digest_log
// (sendOnce): "ends_soon:<end day>", "ended:<end day>", "reconsent:<connected_at>", "activated:<end|open>".
// Payment and charging are not touched here: this file only reads user_products and seo_subscriptions.

import { supabase } from '../config/supabase';
import { PAST_DUE_GRACE_DAYS, isEntitled } from './entitlements.service';
import { missingTable } from './automation.service';
import { withHeartbeat } from './opsMetrics.service';
import { type Claims, PREFS_PAGE_URL, dbClaims, sendCustomerMail, sendOnce, typeUnsubUrl, wanting } from './emailPrefs';

const APP_URL = (process.env.PUBLIC_APP_URL || 'https://pagey.co.il').replace(/\/$/, '');
const DAY = 86_400_000;
/** The "ends soon" email goes out this many days before the end. */
export const ENDS_SOON_DAYS = 7;
/** The "ended" email is sent only this long after the end (so switching this on never mails old accounts). */
export const ENDED_WINDOW_DAYS = 3;

// ── The entitlement, as the customer should see it ──────────────────────────

export interface ProductRow { status: string; current_period_end: string | null; source?: string | null }
export interface SubLite { status: string; current_period_end: string | null; cancel_at_period_end?: boolean | null; cycle?: string | null }

export type EntitlementState = 'none' | 'active' | 'ending' | 'ended';
export interface EntitlementView {
  /** none = never had it; active = has it (renews, or no end date); ending = has it, ends at endsAt and will not renew; ended = had it. */
  state: EntitlementState;
  /** When access ends (ending) or ended (ended). Null when it renews by itself or has no end date. */
  endsAt: string | null;
  /** beta = a free/manual grant; paid = a subscription. */
  kind: 'beta' | 'paid' | null;
}

/**
 * Pure. user_products is what gives access; seo_subscriptions says whether a paid one renews by itself
 * (monthly with a standing order) or not (annual, or monthly the customer canceled).
 */
export function entitlementView(product: ProductRow | null, sub: SubLite | null, now = new Date()): EntitlementView {
  if (!product) return { state: 'none', endsAt: null, kind: null };
  const kind: 'beta' | 'paid' = product.source === 'sumit' ? 'paid' : 'beta';
  const end = product.current_period_end;
  if (!isEntitled(product, now)) {
    if (product.status === 'pending') return { state: 'none', endsAt: null, kind: null };
    return { state: 'ended', endsAt: end, kind };
  }
  if (!end) return { state: 'active', endsAt: null, kind };
  if (kind === 'beta') return { state: 'ending', endsAt: end, kind };
  // Paid: a past_due one ends when the grace window does, unless a charge goes through first.
  if (product.status === 'past_due') return { state: 'ending', endsAt: new Date(Date.parse(end) + PAST_DUE_GRACE_DAYS * DAY).toISOString(), kind };
  const renews = !!sub && sub.cycle !== 'year' && !sub.cancel_at_period_end && sub.status === 'active';
  return renews ? { state: 'active', endsAt: null, kind } : { state: 'ending', endsAt: end, kind };
}

export async function getEntitlementView(email: string, now = new Date()): Promise<EntitlementView> {
  const [p, s] = await Promise.all([
    supabase.from('user_products').select('status, current_period_end, source').eq('email', email).eq('product', 'seo_autopilot').maybeSingle(),
    supabase.from('seo_subscriptions').select('status, current_period_end, cancel_at_period_end, cycle').eq('email', email).maybeSingle(),
  ]);
  if (p.error) throw new Error(p.error.message);
  return entitlementView((p.data as ProductRow | null) ?? null, s.error ? null : ((s.data as SubLite | null) ?? null), now);
}

// ── The emails ───────────────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dateHe = (iso: string) => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(iso));
const dayKey = (iso: string) => new Date(iso).toISOString().slice(0, 10);

export interface Mail { subject: string; html: string; text: string; unsub?: string | null }

function layout(title: string, lines: string[], cta: string, href: string, reason: string, unsub: string | null = null): Mail {
  const foot = `${reason}${unsub ? ` הפסקת המיילים האלה: ${unsub}` : ''} בחירת המיילים שתקבלו: ${PREFS_PAGE_URL}`;
  return {
    unsub,
    subject: title,
    text: `${lines.join('\n')}\n\n${cta}: ${href}\n\n${foot}`,
    html: `<div dir="rtl" style="font-family:Heebo,Arial,sans-serif;max-width:520px;margin:0 auto;color:#1e293b;line-height:1.6">
  <h2 style="margin:0 0 8px;font-size:20px">${esc(title)}</h2>
  ${lines.map((l) => `<p style="margin:0 0 8px">${esc(l)}</p>`).join('\n  ')}
  <p style="margin:16px 0 24px"><a href="${esc(href)}" style="background:#2E63F6;color:#fff;border-radius:8px;padding:10px 18px;text-decoration:none;font-weight:600;display:inline-block">${esc(cta)}</a></p>
  <p style="color:#94a3b8;font-size:12px">${esc(reason)}${unsub ? ` <a href="${esc(unsub)}" style="color:#94a3b8">הפסקת המיילים האלה</a> ·` : ''} <a href="${esc(PREFS_PAGE_URL)}" style="color:#94a3b8">בחירת המיילים שתקבלו</a></p>
</div>`,
  };
}

const REASON = 'הודעת שירות על החשבון שלכם ב-Pagey.';
const PLANS_URL = `${APP_URL}/seo-plan`;
/** What is kept when the product ends (gbpEntitlementEnd.service.ts, seoPageAddon.service.ts). */
const KEPT = 'מה נשמר: פרטי העסק, הפוסטים, התשובות לביקורות, האתר וכל הפניות נשארים בחשבון שלכם. אם תחזרו, הכול מחכה לכם.';
const STOPS = 'מה נעצר: לא אפרסם עוד פוסטים ולא אענה לביקורות בשמכם, והאתר שכלול בקידום יוסתר מלקוחות. אחרי שבוע החיבור לכרטיס בגוגל מתנתק.';

export function buildEndsSoonEmail(v: { endsAt: string; kind: 'beta' | 'paid' }, unsub: string | null = null): Mail {
  const when = dateHe(v.endsAt);
  const line = v.kind === 'beta' ? `תקופת הניסיון של הקידום בגוגל מסתיימת ב-${when}.` : `המנוי לקידום בגוגל מסתיים ב-${when}.`;
  const how = v.kind === 'beta'
    ? 'כדי להמשיך בלי הפסקה, אפשר לבחור מנוי עכשיו.'
    : 'המנוי לא מתחדש לבד ולא יתבצע חיוב. כדי להמשיך בלי הפסקה, אפשר לחדש אותו עכשיו.';
  return layout(line.replace(/\.$/, ''), [line, how, STOPS, KEPT], v.kind === 'beta' ? 'בחירת מנוי' : 'חידוש המנוי', PLANS_URL, REASON, unsub);
}

export function buildEndedEmail(v: { kind: 'beta' | 'paid' }, unsub: string | null = null): Mail {
  const title = v.kind === 'beta' ? 'תקופת הניסיון של הקידום בגוגל הסתיימה' : 'המנוי לקידום בגוגל הסתיים';
  return layout(title, [
    `${title}.`,
    'לא אפרסם עוד פוסטים ולא אענה לביקורות בשמכם, והאתר שכלול בקידום מוסתר מלקוחות. אחרי שבוע החיבור לכרטיס בגוגל מתנתק.',
    KEPT,
    'כדי לחזור, בוחרים מנוי, מחברים את הכרטיס בגוגל אם צריך, ומאשרים שוב שאפרסם בשמכם.',
  ], v.kind === 'beta' ? 'בחירת מנוי' : 'חידוש המנוי', PLANS_URL, REASON, unsub);
}

export const RECONSENT_URL = `${APP_URL}/dashboard?area=home&step=approve`;
export function buildReconsentEmail(business: string): Mail {
  const biz = business.trim() || 'העסק שלכם';
  return layout(`אשרו שוב שאפרסם בשם ${biz}`, [
    'ברוכים השבים. הכרטיס שלכם בגוגל מחובר שוב, ופרטי העסק שמורים.',
    'כשהמנוי הקודם הסתיים, הפסקתי לפרסם בשמכם. כדי שאמשיך לפרסם פוסטים ולענות לביקורות, צריך לאשר שוב את פרטי העסק, פעם אחת.',
    'עד שתאשרו, לא יתפרסם שום דבר בשמכם.',
  ], 'אישור פרטי העסק', RECONSENT_URL, REASON);
}

export function buildActivatedEmail(v: { endsAt: string | null }): Mail {
  return layout('החשבון פעיל: הקידום בגוגל מחכה לכם', [
    'הפעלנו לכם את הקידום בגוגל.',
    v.endsAt ? `הגישה פעילה עד ${dateHe(v.endsAt)}. שבוע לפני הסוף נשלח לכם תזכורת.` : 'הגישה פעילה בלי תאריך סיום.',
    'הצעד הבא: חיבור הכרטיס שלכם בגוגל ואישור פרטי העסק. זה לוקח כמה דקות, ואז אני מתחיל לעבוד.',
  ], 'המשך ההקמה', `${APP_URL}/dashboard?area=home&step=connect`, REASON);
}

// ── Sending ──────────────────────────────────────────────────────────────────

export const noticesEnabled = (): boolean => !!process.env.RESEND_API_KEY && process.env.ACCOUNT_NOTICES_ENABLED !== 'false';

export interface NoticeDeps {
  /** Every seo_autopilot row with the subscription next to it. */
  accounts(): Promise<Array<{ email: string; product: ProductRow; sub: SubLite | null }>>;
  /** Accounts that came back without consent: entitled, active connection with a location, details approved, consent empty. */
  needsConsent(): Promise<Array<{ email: string; connectedAt: string; business: string }>>;
  send(to: string, m: Mail): Promise<void>;
  claims: Claims;
  /** Of these, who wants the "ends" emails (seo_email_prefs.subscription_ending). */
  wanting?(emails: string[]): Promise<string[]>;
}

const realDeps: NoticeDeps = {
  async accounts() {
    const { data, error } = await supabase.from('user_products').select('email, status, current_period_end, source').eq('product', 'seo_autopilot').limit(5000);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as Array<ProductRow & { email: string }>;
    const subs = new Map<string, SubLite>();
    const emails = rows.map((r) => r.email);
    for (let i = 0; i < emails.length; i += 200) {
      const { data: s, error: se } = await supabase.from('seo_subscriptions').select('email, status, current_period_end, cancel_at_period_end, cycle').in('email', emails.slice(i, i + 200));
      if (se) { if (missingTable(se.message, se.code)) break; throw new Error(se.message); }
      for (const r of (s ?? []) as Array<SubLite & { email: string }>) subs.set(r.email, r);
    }
    return rows.map((r) => ({ email: r.email, product: r, sub: subs.get(r.email) ?? null }));
  },
  async needsConsent() {
    const now = new Date();
    const { data: truth, error } = await supabase.from('business_truth').select('owner_email, card').not('approved_at', 'is', null).limit(5000);
    if (error) { if (missingTable(error.message, error.code)) return []; throw new Error(error.message); }
    const approved = new Map(((truth ?? []) as Array<{ owner_email: string; card: { name?: unknown } | null }>).map((r) => [r.owner_email, typeof r.card?.name === 'string' ? r.card.name : '']));
    if (!approved.size) return [];
    const emails = [...approved.keys()];
    const out: Array<{ email: string; connectedAt: string; business: string }> = [];
    for (let i = 0; i < emails.length; i += 200) {
      const chunk = emails.slice(i, i + 200);
      const [conn, auto, prod] = await Promise.all([
        supabase.from('gbp_connections').select('email, connected_at').eq('status', 'active').not('location_name', 'is', null).in('email', chunk),
        supabase.from('seo_automation').select('owner_email, consent_at').in('owner_email', chunk),
        supabase.from('user_products').select('email, status, current_period_end').eq('product', 'seo_autopilot').in('email', chunk),
      ]);
      for (const q of [conn, auto, prod]) if (q.error && !missingTable(q.error.message, q.error.code)) throw new Error(q.error.message);
      const consented = new Set(((auto.data ?? []) as Array<{ owner_email: string; consent_at: string | null }>).filter((r) => r.consent_at).map((r) => r.owner_email));
      const entitled = new Set(((prod.data ?? []) as Array<ProductRow & { email: string }>).filter((r) => isEntitled(r, now)).map((r) => r.email));
      for (const c of (conn.data ?? []) as Array<{ email: string; connected_at: string | null }>) {
        if (!consented.has(c.email) && entitled.has(c.email)) out.push({ email: c.email, connectedAt: c.connected_at ?? 'unknown', business: approved.get(c.email) ?? '' });
      }
    }
    return out;
  },
  send: (to, m) => sendCustomerMail({ to, ...m }),
  claims: dbClaims,
  wanting: (emails) => wanting(emails, 'subscription_ending'),
};

export interface NoticeResult { endsSoon: number; ended: number; reconsent: number; failed: number }

/** One pass: "ends in 7 days", "ended", "approve again". Each at most once per account and end date. */
export async function sweepAccountNotices(now = new Date(), deps: NoticeDeps = realDeps): Promise<NoticeResult> {
  const out: NoticeResult = { endsSoon: 0, ended: 0, reconsent: 0, failed: 0 };
  if (!noticesEnabled()) return out;
  const tally = (r: 'sent' | 'already' | 'failed', k: 'endsSoon' | 'ended' | 'reconsent') => { if (r === 'sent') out[k]++; else if (r === 'failed') out.failed++; };

  const accounts = await deps.accounts();
  const want = new Set(deps.wanting ? await deps.wanting(accounts.map((a) => a.email)) : accounts.map((a) => a.email));
  for (const a of accounts) {
    if (!want.has(a.email)) continue;
    const v = entitlementView(a.product, a.sub, now);
    const unsub = typeUnsubUrl(a.email, 'subscription_ending');
    if (!v.endsAt || !v.kind) continue;
    const left = Date.parse(v.endsAt) - now.getTime();
    if (v.state === 'ending' && left > 0 && left <= ENDS_SOON_DAYS * DAY && a.product.status !== 'past_due') {
      const kind = v.kind, endsAt = v.endsAt;
      tally(await sendOnce(a.email, `ends_soon:${dayKey(endsAt)}`, () => deps.send(a.email, buildEndsSoonEmail({ endsAt, kind }, unsub)), deps.claims), 'endsSoon');
    } else if (v.state === 'ended' && -left >= 0 && -left <= ENDED_WINDOW_DAYS * DAY) {
      const kind = v.kind;
      tally(await sendOnce(a.email, `ended:${dayKey(v.endsAt)}`, () => deps.send(a.email, buildEndedEmail({ kind }, unsub)), deps.claims), 'ended');
    }
  }

  for (const c of await deps.needsConsent()) {
    tally(await sendOnce(c.email, `reconsent:${c.connectedAt}`, () => deps.send(c.email, buildReconsentEmail(c.business)), deps.claims), 'reconsent');
  }
  if (out.endsSoon || out.ended || out.reconsent || out.failed) console.log('[ACCOUNT-NOTICES] sweep', out);
  return out;
}

/** GX-14: "החשבון פעיל" after a beta or manual activation. Once per grant (its end date). Never throws. */
export async function sendActivatedEmail(email: string, endsAt: string | null, deps: Pick<NoticeDeps, 'send' | 'claims'> = realDeps): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) return false;
  try {
    return (await sendOnce(email, `activated:${endsAt ? dayKey(endsAt) : 'open'}`, () => deps.send(email, buildActivatedEmail({ endsAt })), deps.claims)) === 'sent';
  } catch { return false; }
}

const SWEEP_EVERY_MS = 6 * 3_600_000;
export function startAccountNoticesSweep(): void {
  if (!noticesEnabled()) return;
  const run = () => { withHeartbeat('account_notices', () => sweepAccountNotices()).catch((e) => console.error('[ACCOUNT-NOTICES] sweep crashed:', e)); };
  setTimeout(run, 7 * 60 * 1000);
  setInterval(run, SWEEP_EVERY_MS).unref?.();
}

/**
 * GX-04, pure: the details are approved but the consent to publish is empty (it is cleared when the product
 * ends). Nothing automatic runs until the customer approves again; the screen asks them to.
 */
export const needsConsentOf = (approvedAt: string | null | undefined, consentAt: string | null | undefined): boolean => !!approvedAt && !consentAt;
