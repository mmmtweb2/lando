// A reminder email to a customer who stopped in the middle of the setup of the automatic product
// (gap GX-09, README part 175). OFF unless SETUP_REMINDER_ENABLED=true (and DIGEST_SECRET + RESEND_API_KEY,
// for the unsubscribe link). It is switched on only after the legal review of marketing emails.
//
// Built on the automatic setup, not on the five ticks of the older guided setup (which an account that
// paid in /seo-plan and connected Google never had, so it was never reminded):
//   connect  paid, but the Google card is not connected (or no business was chosen in it)
//   approve  connected, the business details were read but not approved
//   site     approved, but the account has no website at Pagey yet
// The email deep-links to that step (/dashboard?area=home&step=<stage>).
//
// Who gets it: an account that holds the product, did not turn this email off (seo_email_prefs.
// setup_reminder; the monthly-summary switch no longer decides it), is not a manual-premium customer
// (we handle those personally), and made no progress for 48 hours. To avoid mailing old accounts when
// the flag is first switched on, only a stall of 2 to 7 days counts. A connection that needs
// reconnecting gets the "connection broke" email instead, not this one.
// ONE reminder per stage per account: the (email, 'setup-reminder:<stage>') row in seo_digest_log is
// claimed before sending and released only when the send failed.

import { supabase } from '../config/supabase';
import { gbpAllowedFor, gbpConnectEnabled } from '../config/gbp';
import { withHeartbeat } from './opsMetrics.service';
import { businessPageId } from './seoPageAddon.service';
import { type Claims, dbClaims, entitledAccounts, mailReady, prefsFooter, sendCustomerMail, typeUnsubUrl, wanting } from './emailPrefs';

const APP_URL = (process.env.PUBLIC_APP_URL || 'https://pagey.co.il').replace(/\/$/, '');
const HOUR = 3600_000;
export const STALL_MIN_MS = 48 * HOUR;
export const STALL_MAX_MS = 7 * 24 * HOUR;
const SWEEP_EVERY_MS = 6 * HOUR;
const MAX_PER_SWEEP = 50;
export const CLAIM_PREFIX = 'setup-reminder';

export function reminderEnabled(): boolean {
  return process.env.SETUP_REMINDER_ENABLED === 'true' && !!process.env.DIGEST_SECRET;
}

export type SetupStage = 'connect' | 'approve' | 'site';
export const STAGES: Record<SetupStage, { title: string; minutes: number; line: string }> = {
  connect: {
    title: 'חיבור הכרטיס בגוגל', minutes: 2,
    line: 'הקידום בגוגל פעיל, אבל הכרטיס שלכם בגוגל עוד לא מחובר. בלי החיבור אני לא יכול לפרסם פוסטים ולענות לביקורות בשבילכם.',
  },
  approve: {
    title: 'אישור פרטי העסק', minutes: 3,
    line: 'קראתי את הפרטים מהכרטיס שלכם בגוגל. נשאר לבדוק אותם ולאשר פעם אחת, ואז אני מתחיל לעבוד.',
  },
  site: {
    title: 'יצירת האתר שלכם', minutes: 2,
    line: 'פרטי העסק מאושרים. האתר שכלול בקידום עוד לא נוצר: אני מכין אותו מהפרטים שאישרתם, בלחיצה אחת.',
  },
};

export interface SetupFacts { connected: boolean; hasLocation: boolean; needsReconnect: boolean; approved: boolean; hasPage: boolean }

/** Where the automatic setup stands. Null = nothing left to remind about (or the reconnect email covers it). */
export function stageOf(f: SetupFacts): SetupStage | null {
  if (f.needsReconnect) return null;
  if (!f.connected || !f.hasLocation) return 'connect';
  if (!f.approved) return 'approve';
  if (!f.hasPage) return 'site';
  return null;
}

export interface Progress {
  stage: SetupStage | null;
  /** the latest sign of progress; null = unknown, never remind */
  lastProgressAt: Date | null;
  premium: boolean;
}

export function isDue(p: Progress, now: Date): boolean {
  if (p.premium || !p.lastProgressAt || !p.stage) return false;
  const stalled = now.getTime() - p.lastProgressAt.getTime();
  return stalled >= STALL_MIN_MS && stalled <= STALL_MAX_MS;
}

export const stepUrl = (stage: SetupStage) => `${APP_URL}/dashboard?area=home&step=${stage}`;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const minutesText = (n: number) => (n === 1 ? 'דקה אחת' : `${n} דקות`);

export function buildReminder(stage: SetupStage, unsub: string | null): { subject: string; html: string; text: string } {
  const s = STAGES[stage];
  const subject = `הצעד הבא בהקמת הקידום בגוגל: ${s.title}`;
  const link = stepUrl(stage);
  const foot = prefsFooter('זה המייל היחיד על השלב הזה. קיבלתם אותו כי יש לכם את הקידום בגוגל ב-Pagey.', unsub);
  const text = `${s.line}\n\nהצעד הבא: ${s.title} (${minutesText(s.minutes)}).\n\nהמשך ההקמה: ${link}\n\n${foot.text}`;
  const html = `<div dir="rtl" style="font-family:Heebo,Arial,sans-serif;max-width:520px;margin:0 auto;color:#1e293b;line-height:1.6">
  <h2 style="margin:0 0 8px;font-size:20px">הצעד הבא בהקמה</h2>
  <p style="margin:0 0 16px">${esc(s.line)}</p>
  <div style="background:#f1f5f9;border-radius:12px;padding:16px;margin-bottom:16px">
    <div style="font-size:18px;font-weight:700">${esc(s.title)}</div>
    <div style="color:#64748b;font-size:14px">${esc(minutesText(s.minutes))}</div>
  </div>
  <p style="margin:0 0 24px"><a href="${esc(link)}" style="background:#2E63F6;color:#fff;border-radius:8px;padding:10px 18px;text-decoration:none;font-weight:600;display:inline-block">המשך ההקמה</a></p>
  ${foot.html}
</div>`;
  return { subject, html, text };
}

// ─── Data ───────────────────────────────────────────────────────────────────
const t = (v: unknown) => { const d = typeof v === 'string' ? new Date(v) : null; return d && Number.isFinite(d.getTime()) ? d.getTime() : 0; };

export async function gatherProgress(email: string): Promise<Progress> {
  const [product, conn, truth, premium, pages] = await Promise.all([
    supabase.from('user_products').select('started_at').eq('email', email).eq('product', 'seo_autopilot').maybeSingle(),
    supabase.from('gbp_connections').select('status, location_name, connected_at').eq('email', email).maybeSingle(),
    supabase.from('business_truth').select('approved_at, fetched_at').eq('owner_email', email).maybeSingle(),
    supabase.from('seo_manual_premium').select('status').eq('email', email).maybeSingle(),
    supabase.from('landing_pages').select('id', { count: 'exact', head: true }).eq('owner_email', email).is('parent_id', null),
  ]);
  const c = (conn.data ?? null) as { status?: string; location_name?: string | null; connected_at?: string | null } | null;
  const tr = (truth.data ?? null) as { approved_at?: string | null; fetched_at?: string | null } | null;
  const hasPage = (pages.count ?? 0) > 0 || !!(await businessPageId(email));
  const stage = stageOf({ connected: !!c, hasLocation: !!c?.location_name, needsReconnect: c?.status === 'needs_reconnect', approved: !!tr?.approved_at, hasPage });
  const last = Math.max(t((product.data as { started_at?: string } | null)?.started_at), t(c?.connected_at), t(tr?.fetched_at), t(tr?.approved_at));
  return { stage, lastProgressAt: last > 0 ? new Date(last) : null, premium: ((premium.data ?? null) as { status?: string } | null)?.status === 'active' };
}

// ─── Sending ────────────────────────────────────────────────────────────────
export interface Mail { to: string; subject: string; html: string; text: string; unsub: string | null }
export interface SweepDeps {
  recipients(now: Date): Promise<string[]>;
  progress(email: string): Promise<Progress>;
  claims: Claims;
  send(mail: Mail): Promise<void>;
}

export const realDeps: SweepDeps = {
  /** Holds the product, uses the automatic product (Google connect open to it), and did not turn this email off. */
  async recipients(now) {
    if (!gbpConnectEnabled()) return [];
    return wanting((await entitledAccounts(now)).filter((e) => gbpAllowedFor(e)), 'setup_reminder');
  },
  progress: gatherProgress,
  claims: dbClaims,
  send: (m) => sendCustomerMail(m),
};

export async function sweepReminders(now = new Date(), deps: SweepDeps = realDeps): Promise<{ sent: number; skipped: number; failed: number }> {
  const out = { sent: 0, skipped: 0, failed: 0 };
  if (!reminderEnabled() || !mailReady()) return out;
  for (const email of await deps.recipients(now)) {
    if (out.sent + out.failed >= MAX_PER_SWEEP) break;
    let claimed = false;
    let key = '';
    try {
      const p = await deps.progress(email);
      if (!p.stage || !isDue(p, now)) { out.skipped++; continue; }
      key = `${CLAIM_PREFIX}:${p.stage}`;
      claimed = await deps.claims.claim(email, key);
      if (!claimed) { out.skipped++; continue; }
      const unsub = typeUnsubUrl(email, 'setup_reminder');
      await deps.send({ to: email, ...buildReminder(p.stage, unsub), unsub });
      out.sent++;
    } catch (e) {
      out.failed++;
      if (claimed) await deps.claims.release(email, key).catch(() => undefined);
      console.error('[SETUP-REMINDER] failed for one account:', e instanceof Error ? e.message : e);
    }
  }
  if (out.sent || out.failed) console.log('[SETUP-REMINDER] sweep', out);
  return out;
}

export function startSetupReminderSweep(): void {
  if (!reminderEnabled()) return;
  const run = () => { withHeartbeat('setup_reminder', sweepReminders).catch((e) => console.error('[SETUP-REMINDER] sweep crashed:', e)); };
  setTimeout(run, 4 * 60 * 1000);
  setInterval(run, SWEEP_EVERY_MS).unref?.();
}
