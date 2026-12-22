import type { Request, Response } from 'express';
import { DraftError, countQueued, dismiss, listPending, liveTexts, publish } from '../services/reviewAlerts.service';
import { CatchupError, approve, catchupStatus, describeError, runCatchup } from '../services/reviewCatchup.service';
import { readHeartbeats } from '../services/opsMetrics.service';
import { getConnection } from '../services/gbpStore';
import { supabase } from '../config/supabase';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(res: Response, e: unknown): void {
  if (e instanceof DraftError) {
    const m: Record<string, [number, string, string]> = {
      not_found: [404, 'לא נמצא.', 'not_found'],
      bad_text: [400, 'הטקסט ריק או ארוך מדי.', 'bad_text'],
      not_pending: [409, 'כבר טיפלתם בתשובה הזו.', 'not_pending'],
      not_connected: [409, 'צריך לחבר מחדש את כרטיס העסק שלכם בגוגל.', 'needs_reconnect'],
      quota_pending: [503, 'הפרסום ישירות מכאן עדיין לא זמין. אפשר להעתיק את התשובה ולהדביק אותה בכרטיס העסק שלכם בגוגל.', 'quota_pending'],
      google: [502, 'לא הצלחנו להעביר את התשובה לגוגל. אפשר לנסות שוב בעוד כמה דקות, או להעתיק את התשובה ולהדביק אותה בכרטיס העסק שלכם.', 'google_error'],
      not_migrated: [503, 'התשובות המוכנות עדיין לא הופעלו.', 'drafts_not_migrated'],
    };
    const x = m[e.code];
    if (x) { res.status(x[0]).json({ error: x[1], code: x[2] }); return; }
  }
  console.error('[REVIEW-DRAFTS] failed:', e instanceof Error ? e.message : e);
  res.status(500).json({ error: 'שגיאה פנימית.' });
}

/**
 * True only when the Google connection last answered successfully (newer than its last error).
 * While Google's API access is not approved this stays false, and the card offers copy-and-paste only.
 */
async function canPublishToGoogle(): Promise<boolean> {
  try {
    const hb = (await readHeartbeats()).rows.find((r) => r.job === 'gbp_google');
    if (!hb?.last_ok_at) return false;
    return !hb.last_error_at || new Date(hb.last_ok_at) > new Date(hb.last_error_at);
  } catch { return false; }
}

/** GET /api/seo/review-drafts — pending drafts, with the live review text when Google answers. */
export async function listDrafts(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try {
    const rows = await listPending(req.authEmail);
    const [live, canPublish, queued] = await Promise.all([liveTexts(req.authEmail, rows), canPublishToGoogle(), countQueued(req.authEmail)]);
    res.json({
      canPublish,
      queued,
      drafts: rows
        .filter(r => !live.get(r.review_id)?.hasReply) // answered on Google meanwhile: nothing left to approve
        .map(r => ({
          id: r.id, rating: r.rating, reviewer: r.reviewer_first, createdAt: r.review_created_at, draft: r.draft,
          reviewText: live.get(r.review_id)?.text ?? null,
          // catch-up drafts (README part 164): approving queues them; `bulk` = may be approved with others
          ...(r.catchup ? { catchup: true, bulk: !!r.bulk_ok && r.rating >= 4 } : {}),
        })),
    });
  } catch (e) { fail(res, e); }
}

/** POST /api/seo/review-drafts/:id/publish {text} — the owner's explicit approval. */
export async function publishDraft(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  if (!UUID.test(req.params.id)) { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try { await publish(req.authEmail, req.params.id, (req.body ?? {}).text); res.json({ ok: true }); } catch (e) { fail(res, e); }
}

/** POST /api/seo/review-drafts/:id/dismiss */
export async function dismissDraft(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  if (!UUID.test(req.params.id)) { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try { await dismiss(req.authEmail, req.params.id); res.json({ ok: true }); } catch (e) { fail(res, e); }
}

// ── Catching up on old reviews (README part 164) ─────────────────────────────

function catchupFail(res: Response, e: unknown): void {
  if (e instanceof CatchupError) {
    const m: Record<CatchupError['code'], [number, string]> = {
      not_connected: [409, 'צריך לחבר מחדש את כרטיס העסק שלכם בגוגל.'],
      busy: [409, 'אנחנו כבר מכינים את התשובות. עוד רגע זה יופיע כאן.'],
      not_migrated: [503, 'האפשרות הזאת עוד לא הופעלה.'],
      bad_request: [400, 'בקשה לא תקינה.'],
    };
    res.status(m[e.code][0]).json({ error: m[e.code][1], code: e.code });
    return;
  }
  if (e instanceof Error && /http_429/.test(e.message)) { res.status(503).json({ error: 'גוגל עוד לא מאפשרת לנו לקרוא את הביקורות. ננסה שוב בקרוב.', code: 'quota_pending' }); return; }
  console.error('[REVIEW-CATCHUP] failed:', e instanceof Error ? e.message.slice(0, 160) : e);
  res.status(500).json({ error: 'שגיאה פנימית.' });
}

/** Why there is nothing to show: an active connection without a chosen business, or with one Google no longer lists. */
async function catchupBlocker(email: string): Promise<'no_location' | 'location_missing' | null> {
  const c = await getConnection(email);
  if (!c || c.status !== 'active') return null;
  return c.location_name ? 'location_missing' : 'no_location';
}

/** GET /api/seo/review-catchup — how many unanswered reviews of the last year we could prepare replies for. */
export async function getCatchup(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try {
    const s = await catchupStatus(req.authEmail);
    if (s) { res.json({ available: true, count: s.count, old: s.old }); return; }
    // README part 172: connected to Google but no business chosen (or the chosen one is gone) is said, not hidden.
    const reason = await catchupBlocker(req.authEmail).catch(() => null);
    res.json({ available: false, count: 0, old: 0, ...(reason ? { reason } : {}) });
  } catch (e) {
    // README part 174: a failure is said on the screen ("לא הצלחנו לבדוק ביקורות ישנות"), never hidden as "nothing to do".
    // README part 180: the real reason (e.g. "google reviews:http_429:RESOURCE_EXHAUSTED" or "google accounts:http_429…").
    console.error(`[REVIEW-CATCHUP] status failed: ${describeError(e)}`);
    res.json({ available: false, count: 0, old: 0, failed: true });
  }
}

/** POST /api/seo/review-catchup — prepares the drafts (nothing is published). */
export async function postCatchup(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try { res.json(await runCatchup(req.authEmail)); } catch (e) { catchupFail(res, e); }
}

/** POST /api/seo/review-drafts/:id/approve {text} — one catch-up draft into the queue (any rating). */
export async function approveDraft(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  if (!UUID.test(req.params.id)) { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try {
    const r = await approve(req.authEmail, [{ id: req.params.id, text: (req.body ?? {}).text }], false);
    if (!r.queued) { res.status(409).json({ error: 'כבר טיפלתם בתשובה הזו.', code: 'not_pending' }); return; }
    res.json({ ok: true });
  } catch (e) { catchupFail(res, e); }
}

/** POST /api/seo/review-drafts/approve-positive {items:[{id,text}]} — only 4-5 star `bulk` drafts are queued. */
export async function approvePositive(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try { res.json(await approve(req.authEmail, (req.body ?? {}).items, true)); } catch (e) { catchupFail(res, e); }
}

/**
 * GET /api/seo/review-drafts/recent — "ענינו לאחרונה" (README part 177): the last 30 replies that went up to
 * Google (by the owner, by Pagey's thank-you, or from the catch-up queue), newest first, with the words we answered.
 */
export async function recentReplies(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try {
    const { data, error } = await supabase.from('review_reply_drafts')
      .select('id, rating, reviewer_first, draft, auto, published_at, review_created_at')
      .eq('owner_email', req.authEmail).eq('status', 'published').not('published_at', 'is', null)
      .order('published_at', { ascending: false }).limit(30);
    if (error) {
      if (/does not exist|schema cache|42P01|PGRST205/i.test(`${error.message} ${error.code ?? ''}`)) { res.json({ replies: [] }); return; }
      throw new Error(error.message);
    }
    res.json({
      replies: ((data ?? []) as Array<{ id: string; rating: number; reviewer_first: string | null; draft: string; auto: boolean; published_at: string; review_created_at: string | null }>)
        .map((r) => ({ id: r.id, rating: r.rating, reviewer: r.reviewer_first, reply: r.draft, auto: r.auto, publishedAt: r.published_at, reviewedAt: r.review_created_at })),
    });
  } catch (e) { fail(res, e); }
}
