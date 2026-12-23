// Unanswered-review alerts (task #8.4), and since README part 175 the one "something waits for you"
// email of the automatic product (reviews AND weekly posts).
//
// For customers who connected their Google Business Profile: a Google review that has waited
// 5-30 days without a reply gets a DRAFT reply, and the owner gets ONE email about what waits: those
// drafts, the 1-3 star drafts of the automatic replies, a weekly post waiting for approval ("approve"
// mode), and a post that was dropped because nobody approved it. Nothing is ever published by itself.
//
//   • Work and email are separate (gaps GX-02/GX-03): the sweep prepares drafts for every connected
//     account that holds the product. Whether an EMAIL goes out depends only on the customer's own
//     switch (seo_email_prefs.review_waiting, default on), never on the admin's ALERTS_ENABLED and
//     never on the monthly-summary switch. REVIEW_ALERTS_ENABLED=false stops the whole sweep (kill switch).
//   • Idempotent: the (owner_email, review_id) key in review_reply_drafts is claimed before any
//     email; a review is alerted once, ever. Posts are claimed in seo_digest_log ("post_waiting:<id>",
//     "post_dropped:<id>"). A failed email is retried on the next sweep (3 days max for reviews).
//   • Stores no review text (see migration 038); reviews are fetched live when the owner opens them.
//   • The Business Profile API quota is 0 until Google approves access: every Google call then
//     fails with 429, the sweep counts it and moves on.

import { recordHeartbeat, withHeartbeat } from './opsMetrics.service';
import { supabase } from '../config/supabase';
import { gbpOAuthConfig } from '../config/gbp';
import { decryptToken } from './gbpCrypto';
import { GbpError, accessTokenFrom, listLocations, listReviews, listReviewsPaged, postReply, type GbpReview } from './gbpGoogle';
import { getConnection, markNeedsReconnect } from './gbpStore';
import { cachedLocations } from './gbpLocationCache';
import { reportFailure } from './alerts';
import { autopilotEnabled, getAutomation, missingTable } from './automation.service';
import { type ReplySettings, draftText } from '../shared/replyVoice';
import { replySettingsFor } from './replyVoice.service';
import { type Claims, dbClaims, entitledAccounts, mailReady, notifiedMembers, prefsFooter, sendCustomerMail, typeUnsubUrl, wants } from './emailPrefs';

const APP_URL = (process.env.PUBLIC_APP_URL || 'https://pagey.co.il').replace(/\/$/, '');
export const MIN_AGE_DAYS = 5;
export const MAX_AGE_DAYS = 30;
const SWEEP_EVERY_MS = 12 * 60 * 60 * 1000;
const MAX_ACCOUNTS_PER_SWEEP = 50;
const MAX_NEW_DRAFTS_PER_ACCOUNT = 5;
const RETRY_NOTIFY_DAYS = 3;
const DAY = 86_400_000;

/** The sweep runs wherever Google connect is configured; REVIEW_ALERTS_ENABLED=false is the kill switch. Emails need mailReady() too. */
export function reviewAlertsEnabled(): boolean {
  return process.env.REVIEW_ALERTS_ENABLED !== 'false' && !!gbpOAuthConfig();
}

// ── Pure logic ───────────────────────────────────────────────────────────────

/** Reviews with no reply from the owner that are 5 to 30 days old. */
export function candidates(reviews: GbpReview[], now: Date): GbpReview[] {
  return reviews.filter(r => {
    if (r.hasReply) return false;
    const age = (now.getTime() - Date.parse(r.createdAt)) / DAY;
    return age >= MIN_AGE_DAYS && age <= MAX_AGE_DAYS;
  });
}

/** Letters only, at most 20 characters; anything else (links, emoji, digits) means "no name". */
export function firstName(display: string | null): string | null {
  if (!display) return null;
  const w = display.trim().split(/\s+/)[0] ?? '';
  return /^[\p{L}'’-]{2,20}$/u.test(w) ? w : null;
}

/**
 * A short, honest starting point in Hebrew. It never invents details of the visit and never
 * promises anything; the owner edits it before publishing.
 */
export function draftReply(rating: number, reviewer: string | null, business: string, voice?: ReplySettings | null): string {
  // README part 184: "צוות <business>" only for a team; otherwise the business's own voice and name.
  return draftText(rating, firstName(reviewer), business, voice);
}

export const MAX_REPLY_LEN = 4000;

export function validReplyText(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const t = v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
  return t.length >= 2 && t.length <= MAX_REPLY_LEN ? t : null;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface DraftRow {
  id: string; owner_email: string; review_id: string; location_name: string; rating: number;
  reviewer_first: string | null; review_created_at: string; draft: string; status: 'pending' | 'queued' | 'published' | 'dismissed';
  notified_at: string | null;
  /** migration 060 (README part 164): made by the catch-up on old reviews; may be approved with others */
  catchup?: boolean; bulk_ok?: boolean;
}
export type NewDraft = Omit<DraftRow, 'id' | 'status' | 'notified_at' | 'catchup' | 'bulk_ok'>;

export interface WaitingCounts { reviews: number; postsWaiting?: number; postsDropped?: number }

const DASH = `${APP_URL}/dashboard`;

/** "Something waits for you": reviews with a ready reply, a post to approve, a post that did not go up. */
export function buildWaitingEmail(business: string, c: WaitingCounts, unsub: string | null): { subject: string; html: string; text: string } {
  const biz = business.trim() || 'העסק שלכם';
  const waiting = c.postsWaiting ?? 0, dropped = c.postsDropped ?? 0;
  const lines: string[] = [];
  if (c.reviews) lines.push(c.reviews === 1 ? 'ביקורת אחת בגוגל מחכה לתשובה שלכם. הכנתי לה תשובה מוכנה: אפשר לקרוא, לשנות ולאשר.' : `${c.reviews} ביקורות בגוגל מחכות לתשובה שלכם. הכנתי לכל אחת תשובה מוכנה: אפשר לקרוא, לשנות ולאשר.`);
  if (waiting) lines.push(waiting === 1 ? 'הפוסט של השבוע לכרטיס בגוגל מחכה לאישור שלכם. בלי אישור הוא לא יעלה.' : `${waiting} פוסטים לכרטיס בגוגל מחכים לאישור שלכם. בלי אישור הם לא יעלו.`);
  if (dropped) lines.push(dropped === 1 ? 'פוסט אחד לא עלה לגוגל כי לא אושר בזמן. כתבתי במקומו פוסט חדש.' : `${dropped} פוסטים לא עלו לגוגל כי לא אושרו בזמן. כתבתי במקומם פוסטים חדשים.`);
  const subject = c.reviews && !waiting && !dropped
    ? (c.reviews === 1 ? `ביקורת אחת ב-${biz} מחכה לתשובה` : `${c.reviews} ביקורות ב-${biz} מחכות לתשובה`)
    : !c.reviews && !waiting && dropped ? `פוסט של ${biz} לא עלה לגוגל כי לא אושר`
      : `יש דברים של ${biz} שמחכים לאישור שלכם`;
  const [cta, href] = c.reviews ? ['אישור התשובות', `${DASH}?area=reviews`] : waiting ? ['אישור הפוסט', `${DASH}?area=home`] : ['הפוסטים הבאים', `${DASH}?area=automation`];
  const foot = prefsFooter('קיבלתם את המייל כי חיברתם את הכרטיס בגוגל ל-Pagey.', unsub);
  const text = `${lines.join('\n')}\n\n${cta}: ${href}\n\n${foot.text}`;
  const html = `<div dir="rtl" style="font-family:Heebo,Arial,sans-serif;max-width:520px;margin:0 auto;color:#1e293b;line-height:1.6">
  <h2 style="margin:0 0 8px;font-size:20px">${esc(subject)}</h2>
  ${lines.map((l) => `<p style="margin:0 0 8px">${esc(l)}</p>`).join('\n  ')}
  <p style="margin:12px 0 24px"><a href="${esc(href)}" style="background:#2E63F6;color:#fff;border-radius:8px;padding:10px 18px;text-decoration:none;font-weight:600;display:inline-block">${esc(cta)}</a></p>
  ${foot.html}
</div>`;
  return { subject, html, text };
}

/** Reviews only (kept for older callers and tests). */
export function buildAlertEmail(business: string, count: number, unsub: string | null): { subject: string; html: string; text: string } {
  return buildWaitingEmail(business, { reviews: count }, unsub);
}

// ── Sweep ────────────────────────────────────────────────────────────────────

export interface SweepDeps {
  /** True when the automatic product answers and drafts this account's reviews (autoReplies.service.ts). Then this sweep only e-mails about drafts that wait; it does not create drafts of its own. */
  managed?(email: string): Promise<boolean>;
  accounts(now: Date): Promise<string[]>;
  fetchReviews(email: string): Promise<{ reviews: GbpReview[]; location: string; business: string; voice?: ReplySettings } | null>;
  claim(rows: NewDraft[]): Promise<DraftRow[]>;
  unnotified(email: string, now: Date): Promise<DraftRow[]>;
  send(to: string, mail: { subject: string; html: string; text: string; unsub: string | null }): Promise<void>;
  markNotified(ids: string[], now: Date): Promise<void>;
  /** Posts that wait for the owner (approve mode) and posts dropped unapproved (activity log refs). */
  posts?(email: string, now: Date): Promise<{ waiting: string[]; dropped: string[] }>;
  /** The customer's own switch for this email (seo_email_prefs.review_waiting). Absent = yes. */
  wantsEmail?(email: string): Promise<boolean>;
  /** Team members who asked to get these emails too (GX-17). */
  members?(email: string): Promise<string[]>;
  claims?: Claims;
}

export interface SweepResult { accounts: number; drafted: number; emailed: number; failed: number }
export const lastRun: { at: Date | null; result: SweepResult | null } = { at: null, result: null };

/** One email about what waits for this owner, when there is something new and they want it. True when sent. */
async function emailWaiting(email: string, business: string, now: Date, deps: SweepDeps): Promise<boolean> {
  const todo = await deps.unnotified(email, now);
  const posts = deps.posts ? await deps.posts(email, now) : { waiting: [], dropped: [] };
  if (!todo.length && !posts.waiting.length && !posts.dropped.length) return false;
  // The email is the customer's choice; the drafts were prepared either way.
  if (!mailReady() || (deps.wantsEmail && !(await deps.wantsEmail(email)))) return false;
  const claims = deps.claims ?? dbClaims;
  const claimed: string[] = [];
  const counts = { reviews: todo.length, postsWaiting: 0, postsDropped: 0 };
  for (const [prefix, ids] of [['post_waiting', posts.waiting], ['post_dropped', posts.dropped]] as const) {
    for (const id of ids) {
      const key = `${prefix}:${id}`;
      if (!(await claims.claim(email, key))) continue;   // already in an earlier email
      claimed.push(key);
      if (prefix === 'post_waiting') counts.postsWaiting++; else counts.postsDropped++;
    }
  }
  if (!counts.reviews && !counts.postsWaiting && !counts.postsDropped) return false;
  const unsub = typeUnsubUrl(email, 'review_waiting');
  try {
    await deps.send(email, { ...buildWaitingEmail(business, counts, unsub), unsub });
  } catch (e) {
    for (const k of claimed) await claims.release(email, k).catch(() => undefined);
    throw e;
  }
  if (todo.length) await deps.markNotified(todo.map(r => r.id), now);
  // GX-17: team members who asked for these emails get their own copy, without the owner's one-click link
  // (a member must never turn off the owner's emails). Best effort: the owner's email already went out.
  for (const m of deps.members ? await deps.members(email).catch(() => [] as string[]) : []) {
    if (m.toLowerCase() === email.toLowerCase()) continue;
    await deps.send(m, { ...buildWaitingEmail(business, counts, null), unsub: null }).catch((e) => {
      console.error('[REVIEW-ALERTS] member copy failed:', e instanceof Error ? e.message.slice(0, 120) : 'unknown');
    });
  }
  return true;
}

export async function sweepReviewAlerts(now = new Date(), deps: SweepDeps = realDeps): Promise<SweepResult> {
  const out: SweepResult = { accounts: 0, drafted: 0, emailed: 0, failed: 0 };
  if (!reviewAlertsEnabled()) return out;
  for (const email of (await deps.accounts(now)).slice(0, MAX_ACCOUNTS_PER_SWEEP)) {
    out.accounts++;
    let got: Awaited<ReturnType<SweepDeps['fetchReviews']>> = null;
    let failedHere = false;
    const noteFailure = (e: unknown) => {
      failedHere = true;
      const msg = e instanceof Error ? e.message : String(e);
      void recordHeartbeat('gbp_google', /http_429/.test(msg) ? 'google quota pending' : msg.slice(0, 120));
      // Quota-pending is expected until Google approves access: one short line, no detail.
      console.error('[REVIEW-ALERTS] one account failed:', /http_429/.test(msg) ? 'google quota pending' : msg.slice(0, 160));
    };
    try {
      const managed = deps.managed ? await deps.managed(email) : false;
      got = await deps.fetchReviews(email);
      if (got && !managed) {
        void recordHeartbeat('gbp_google', null);
        const g = got;
        const fresh = candidates(g.reviews, now).slice(0, MAX_NEW_DRAFTS_PER_ACCOUNT);
        const claimed = await deps.claim(fresh.map(r => ({
          owner_email: email, review_id: r.id, location_name: g.location, rating: r.rating,
          reviewer_first: firstName(r.reviewer), review_created_at: r.createdAt,
          draft: draftReply(r.rating, r.reviewer, g.business, g.voice),
        })));
        out.drafted += claimed.length;
      }
    } catch (e) { noteFailure(e); }
    // Google failing for this account does not hold back the email about what already waits.
    try { if (await emailWaiting(email, got?.business ?? '', now, deps)) out.emailed++; } catch (e) { noteFailure(e); }
    if (failedHere) out.failed++;
  }
  lastRun.at = now; lastRun.result = out;
  if (out.drafted || out.emailed || out.failed) console.log('[REVIEW-ALERTS] sweep', out);
  return out;
}

// ── Real dependencies ────────────────────────────────────────────────────────

const COLS = 'id, owner_email, review_id, location_name, rating, reviewer_first, review_created_at, draft, status, notified_at';

/** Access token for a customer's connection, or null (not connected / needs reconnect). */
export async function accessFor(email: string): Promise<string | null> {
  const cfg = gbpOAuthConfig();
  if (!cfg) return null;
  const c = await getConnection(email);
  if (!c || c.status !== 'active') return null;
  const refresh = decryptToken(c.refresh_token_enc, cfg.key);
  if (!refresh) { await markNeedsReconnect(email, 'undecryptable'); return null; }
  try { return await accessTokenFrom(refresh, cfg); } catch (e) {
    if (e instanceof GbpError && e.code === 'revoked') { await markNeedsReconnect(email, 'revoked'); return null; }
    throw e;
  }
}

const realDeps: SweepDeps = {
  async managed(email) {
    if (!autopilotEnabled()) return false;
    const a = await getAutomation(email);
    return !!a.consentAt && a.repliesMode !== 'off';
  },
  /** Connected accounts that hold the product. NOT filtered by any email switch (GX-02): the work goes on. */
  async accounts(now) {
    const { data, error } = await supabase.from('gbp_connections').select('email').eq('status', 'active').not('location_name', 'is', null);
    if (error) throw new Error(error.message);
    const connected = new Set(((data ?? []) as { email: string }[]).map(r => r.email));
    return (await entitledAccounts(now)).filter(e => connected.has(e));
  },
  async posts(email, now) {
    const [auto, waitingQ, droppedQ] = await Promise.all([
      getAutomation(email),
      supabase.from('gbp_posts').select('id').eq('owner_email', email).eq('status', 'scheduled').eq('approved', false).limit(5),
      supabase.from('seo_activity').select('ref').eq('owner_email', email).eq('kind', 'post_dropped')
        .gte('created_at', new Date(now.getTime() - 14 * DAY).toISOString()).limit(10),
    ]);
    const ok = (e: { message: string; code?: string } | null) => !e || missingTable(e.message, e.code);
    if (!ok(waitingQ.error) || !ok(droppedQ.error)) throw new Error((waitingQ.error ?? droppedQ.error)!.message);
    // In "auto" mode a waiting post goes up by itself: nothing to ask the owner.
    const waiting = auto.postsMode === 'approve' && auto.consentAt ? ((waitingQ.data ?? []) as { id: string }[]).map((r) => r.id) : [];
    const dropped = ((droppedQ.data ?? []) as { ref: string | null }[]).map((r) => r.ref ?? '').filter(Boolean);
    return { waiting, dropped };
  },
  wantsEmail: (email) => wants(email, 'review_waiting'),
  members: notifiedMembers,
  async fetchReviews(email) {
    const access = await accessFor(email);
    const c = await getConnection(email);
    if (!access || !c?.location_name) return null;
    const loc = (await cachedLocations(email, access)).find(l => l.name === c.location_name);
    if (!loc?.account) return null;
    const { data } = await supabase.from('business_truth').select('card').eq('owner_email', email).maybeSingle();
    const card = (data as { card?: { category?: unknown; description?: unknown } } | null)?.card;
    const voice = await replySettingsFor(email, { placeId: loc.placeId, title: loc.title }, typeof card?.category === 'string' ? card.category : '', typeof card?.description === 'string' ? card.description : '');
    return { reviews: await listReviews(access, loc.account, loc.name), location: loc.name, business: loc.title, voice };
  },
  async claim(rows) {
    const created: DraftRow[] = [];
    for (const r of rows) {
      const { data, error } = await supabase.from('review_reply_drafts').insert(r).select(COLS).maybeSingle();
      if (error) { if (error.code === '23505') continue; throw new Error(error.message); }
      if (data) created.push(data as DraftRow);
    }
    return created;
  },
  async unnotified(email, now) {
    const since = new Date(now.getTime() - RETRY_NOTIFY_DAYS * DAY).toISOString();
    const { data, error } = await supabase.from('review_reply_drafts').select(COLS)
      .eq('owner_email', email).eq('status', 'pending').is('notified_at', null).gte('created_at', since);
    if (error) throw new Error(error.message);
    return (data ?? []) as DraftRow[];
  },
  async send(to, m) {
    await sendCustomerMail({ to, subject: m.subject, html: m.html, text: m.text, unsub: m.unsub });
  },
  async markNotified(ids, now) {
    const { error } = await supabase.from('review_reply_drafts').update({ notified_at: now.toISOString() }).in('id', ids);
    if (error) throw new Error(error.message);
  },
};

export function startReviewAlertSweep(): void {
  if (!reviewAlertsEnabled()) return;
  const run = () => { withHeartbeat('review_alerts', sweepReviewAlerts).catch((e) => console.error('[REVIEW-ALERTS] sweep crashed:', e)); };
  setTimeout(run, 5 * 60 * 1000);
  setInterval(run, SWEEP_EVERY_MS).unref?.();
}

// ── Owner actions (dashboard) ────────────────────────────────────────────────

export class DraftError extends Error {
  constructor(public readonly code: 'not_found' | 'bad_text' | 'not_pending' | 'not_connected' | 'quota_pending' | 'google' | 'not_migrated', message = code) { super(message); }
}

const missing = (m?: string) => /does not exist|schema cache|42P01|PGRST205/i.test(m ?? '');

/** A column of migration 060 is missing: the list works as before it. */
const noCatchupCols = (m?: string) => /catchup|bulk_ok|queued_at|42703/i.test(m ?? '');

/** Pending drafts, newest review first. Up to 100: the catch-up on old reviews can prepare many at once. */
export async function listPending(email: string): Promise<DraftRow[]> {
  const q = (cols: string) => supabase.from('review_reply_drafts').select(cols)
    .eq('owner_email', email).eq('status', 'pending').order('review_created_at', { ascending: false }).limit(100);
  let { data, error } = await q(`${COLS}, catchup, bulk_ok`);
  if (error && noCatchupCols(error.message)) ({ data, error } = await q(COLS));
  if (error) { if (missing(error.message)) return []; throw new Error(error.message); }
  return (data ?? []) as unknown as DraftRow[];
}

/** Approved replies waiting in the queue to go up gradually (0 before migration 060). */
export async function countQueued(email: string): Promise<number> {
  const { count, error } = await supabase.from('review_reply_drafts').select('id', { head: true, count: 'exact' }).eq('owner_email', email).eq('status', 'queued');
  if (error) return 0;
  return count ?? 0;
}

async function getOwned(email: string, id: string): Promise<DraftRow> {
  const { data, error } = await supabase.from('review_reply_drafts').select(COLS).eq('id', id).eq('owner_email', email).maybeSingle();
  if (error) { if (missing(error.message)) throw new DraftError('not_migrated'); throw new Error(error.message); }
  if (!data) throw new DraftError('not_found');
  return data as DraftRow;
}

export async function dismiss(email: string, id: string): Promise<void> {
  const d = await getOwned(email, id);
  // A queued reply (approved, not yet up) can still be taken back.
  if (d.status !== 'pending' && d.status !== 'queued') return;
  const { error } = await supabase.from('review_reply_drafts').update({ status: 'dismissed' }).eq('id', id).eq('owner_email', email).in('status', ['pending', 'queued']);
  if (error) throw new Error(error.message);
}

/** The review texts of the pending drafts, fetched live (never stored). Best effort: failure = no texts. */
export async function liveTexts(email: string, drafts: DraftRow[]): Promise<Map<string, GbpReview>> {
  const out = new Map<string, GbpReview>();
  if (!drafts.length) return out;
  try {
    const access = await accessFor(email);
    if (!access) return out;
    const loc = (await cachedLocations(email, access)).find(l => l.name === drafts[0].location_name);
    if (!loc?.account) return out;
    // Catch-up drafts can be months old: read back far enough to find their reviews (one page usually).
    const oldest = Math.min(...drafts.map(d => Date.parse(d.review_created_at)).filter(Number.isFinite));
    const reviews = Number.isFinite(oldest) && Date.now() - oldest > MAX_AGE_DAYS * DAY
      ? await listReviewsPaged(access, loc.account, loc.name, new Date(oldest))
      : await listReviews(access, loc.account, loc.name);
    for (const r of reviews) out.set(r.id, r);
  } catch { /* the card still works without the review text */ }
  return out;
}

/**
 * Publishes the owner-approved text. `text` is what the owner saw (possibly edited), never our draft
 * unseen: the endpoint requires it in the request. Idempotent: an already published draft is a no-op.
 */
export async function publish(email: string, id: string, rawText: unknown, now = new Date()): Promise<void> {
  const text = validReplyText(rawText);
  if (!text) throw new DraftError('bad_text');
  const d = await getOwned(email, id);
  if (d.status === 'published') return;
  if (d.status !== 'pending' && d.status !== 'queued') throw new DraftError('not_pending');
  try {
    const access = await accessFor(email);
    if (!access) throw new DraftError('not_connected');
    const loc = (await listLocations(access)).find(l => l.name === d.location_name);
    if (!loc?.account) throw new DraftError('not_connected');
    await postReply(access, loc.account, loc.name, d.review_id, text);
  } catch (e) {
    if (e instanceof DraftError) throw e;
    if (e instanceof GbpError && e.code === 'revoked') { await markNeedsReconnect(email, 'revoked').catch(() => undefined); throw new DraftError('not_connected'); }
    if (e instanceof GbpError && /http_429/.test(e.message)) throw new DraftError('quota_pending');
    console.error('[REVIEW-ALERTS] publish failed:', e instanceof Error ? e.message.slice(0, 160) : 'unknown');
    void reportFailure({ kind: 'review_reply_failed', customer: email, detail: `הלקוח לחץ "פרסם" ונכשל: ${e instanceof Error ? e.message.slice(0, 120) : 'unknown'}` });
    throw new DraftError('google');
  }
  // README part 184: the row keeps the words that really went up (the owner may have edited our draft).
  const { error } = await supabase.from('review_reply_drafts')
    .update({ status: 'published', published_at: now.toISOString(), draft: text }).eq('id', id).eq('owner_email', email);
  if (error) throw new Error(error.message);
}
