// Replies Pagey already published signed "צוות <business>" (README part 184).
//
// POST /api/admin/reviews/fix-signatures { dryRun = true, businessId?, limit = 50 } finds them in
// review_reply_drafts (status 'published': the automatic thank-yous, the replies the owner approved in the
// dashboard, and the catch-up queue), and gives each the business's own sign-off (and, when the body is one of
// our own team sentences, its personal twin). The same Google call that publishes a reply replaces it
// (PUT .../reviews/{id}/reply).
//
// A reply is touched ONLY when all of these hold:
//   • the business does not speak as a team (the owner's choice, or what we inferred);
//   • our stored text ends in exactly " צוות <business name>" after a sentence end;
//   • the reply on Google now is exactly our stored text (an owner who edited it, or answered differently,
//     is never overwritten), and it is on the location that is connected now.
// Real mode: never at a quiet time (night, Shabbat, yom tov), one reply a second, stops at Google's 429.

import { supabase } from '../config/supabase';
import { GbpError, type GbpReview, listReviewsPaged, postReply } from './gbpGoogle';
import { cachedLocations } from './gbpLocationCache';
import { getConnection } from './gbpStore';
import { accessFor } from './reviewAlerts.service';
import { replySettingsFor } from './replyVoice.service';
import { quietNow } from './gbpPosts';
import { type ReplySettings, fixLegacySignature, replyMode } from '../shared/replyVoice';

export interface PublishedRow { id: string; review_id: string; location_name: string; draft: string; review_created_at: string | null }
export type SkipReason = 'other_location' | 'team_voice' | 'no_pattern' | 'no_live_reply' | 'edited';
export interface PlanItem { id: string; reviewId: string; action: 'fix' | 'skip'; reason?: SkipReason; before: string; after?: string }

/** Pure: what would happen to each published reply of one account. `live`: review id → the reply on Google now. */
export function planSignatureFixes(
  rows: PublishedRow[], ctx: { location: string; names: string[]; voice: ReplySettings; live: Map<string, string | undefined> },
): PlanItem[] {
  return rows.map((r) => {
    const base = { id: r.id, reviewId: r.review_id, before: r.draft };
    const skip = (reason: SkipReason): PlanItem => ({ ...base, action: 'skip', reason });
    if (r.location_name !== ctx.location) return skip('other_location');
    if (replyMode(ctx.voice) === 'team') return skip('team_voice');
    const after = fixLegacySignature(r.draft, ctx.names, ctx.voice);
    if (!after) return skip('no_pattern');
    const now = ctx.live.get(r.review_id);
    if (!now) return skip('no_live_reply');
    if (now.trim() !== r.draft.trim()) return skip('edited');
    return { ...base, action: 'fix', after };
  });
}

export interface Target { account: string; location: string; title: string; placeId: string | null }
export interface FixDeps {
  /** Accounts with a published reply that mentions "צוות" (one account when businessId is given). */
  accounts(businessId?: string): Promise<{ email: string; name?: string }[]>;
  published(email: string): Promise<PublishedRow[]>;
  target(email: string): Promise<Target | null>;
  /** The location's reviews back to `since`, with the reply on each. */
  live(email: string, t: Target, since: Date): Promise<GbpReview[]>;
  voice(email: string, t: Target): Promise<ReplySettings>;
  send(email: string, t: Target, reviewId: string, text: string): Promise<void>;
  record(email: string, id: string, text: string, now: Date): Promise<void>;
  sleep(ms: number): Promise<void>;
}

export interface FixResult {
  dryRun: boolean; accounts: number; checked: number; toFix: number; fixed: number; failed: number; stoppedOn429: boolean;
  skipped: Record<SkipReason, number>; notConnected: number; items: (PlanItem & { email: string; result?: 'fixed' | 'failed' })[];
}

export class FixError extends Error { constructor(public readonly code: 'quiet_time') { super(code); } }

export const THROTTLE_MS = 1000;
const DAY = 86_400_000;

export async function runSignatureFix(
  opts: { dryRun: boolean; businessId?: string; limit: number }, deps: FixDeps = realDeps, now = new Date(),
): Promise<FixResult> {
  if (!opts.dryRun && quietNow(now)) throw new FixError('quiet_time');
  const out: FixResult = {
    dryRun: opts.dryRun, accounts: 0, checked: 0, toFix: 0, fixed: 0, failed: 0, stoppedOn429: false, notConnected: 0,
    skipped: { other_location: 0, team_voice: 0, no_pattern: 0, no_live_reply: 0, edited: 0 }, items: [],
  };
  let sent = 0;
  for (const acc of await deps.accounts(opts.businessId)) {
    if (out.stoppedOn429 || out.toFix >= opts.limit) break;
    out.accounts++;
    try {
      const rows = (await deps.published(acc.email)).filter((r) => r.draft.includes('צוות'));
      if (!rows.length) continue;
      const t = await deps.target(acc.email);
      if (!t) { out.notConnected++; continue; }
      const oldest = Math.min(...rows.map((r) => Date.parse(r.review_created_at ?? '')).filter(Number.isFinite), now.getTime());
      const live = new Map((await deps.live(acc.email, t, new Date(oldest - DAY))).map((r) => [r.id, r.reply]));
      const voice = await deps.voice(acc.email, t);
      const names = [t.title, ...(acc.name ? [acc.name] : [])];
      for (const item of planSignatureFixes(rows, { location: t.location, names, voice, live })) {
        out.checked++;
        if (item.action === 'skip') { out.skipped[item.reason!]++; if (out.items.length < 200) out.items.push({ ...item, email: acc.email }); continue; }
        if (out.toFix >= opts.limit) break;
        out.toFix++;
        const rec: FixResult['items'][number] = { ...item, email: acc.email };
        if (out.items.length < 200) out.items.push(rec);
        if (opts.dryRun) continue;
        if (sent++) await deps.sleep(THROTTLE_MS);
        try {
          await deps.send(acc.email, t, item.reviewId, item.after!);
          await deps.record(acc.email, item.id, item.after!, now);
          out.fixed++; rec.result = 'fixed';
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          rec.result = 'failed'; out.failed++;
          if (/http_429/.test(msg)) { out.stoppedOn429 = true; break; }
          if (e instanceof GbpError && e.code === 'revoked') break; // this account's connection is gone
          console.error('[FIX-SIGNATURES] one reply failed:', msg.slice(0, 160));
        }
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/http_429/.test(msg)) { out.stoppedOn429 = true; break; }
      out.failed++;
      console.error('[FIX-SIGNATURES] one account failed:', msg.slice(0, 160));
    }
  }
  console.log('[FIX-SIGNATURES]', { ...out, items: out.items.length });
  return out;
}

// ── Real dependencies ────────────────────────────────────────────────────────

const realDeps: FixDeps = {
  async accounts(businessId) {
    if (businessId) {
      const { data, error } = await supabase.from('seo_businesses').select('owner_email, name').eq('id', businessId).maybeSingle();
      if (error) throw new Error(error.message);
      const b = data as { owner_email: string; name: string } | null;
      return b ? [{ email: b.owner_email, name: b.name }] : [];
    }
    const { data, error } = await supabase.from('review_reply_drafts').select('owner_email')
      .eq('status', 'published').like('draft', '%צוות%').limit(5000);
    if (error) throw new Error(error.message);
    return [...new Set(((data ?? []) as { owner_email: string }[]).map((r) => r.owner_email))].map((email) => ({ email }));
  },
  async published(email) {
    const { data, error } = await supabase.from('review_reply_drafts').select('id, review_id, location_name, draft, review_created_at')
      .eq('owner_email', email).eq('status', 'published').like('draft', '%צוות%').order('published_at', { ascending: false }).limit(500);
    if (error) throw new Error(error.message);
    return (data ?? []) as PublishedRow[];
  },
  async target(email) {
    const access = await accessFor(email);
    const c = await getConnection(email);
    if (!access || !c?.location_name) return null;
    const l = (await cachedLocations(email, access)).find((x) => x.name === c.location_name);
    return l?.account ? { account: l.account, location: l.name, title: l.title, placeId: l.placeId } : null;
  },
  async live(email, t, since) {
    const access = await accessFor(email);
    if (!access) throw new GbpError('revoked');
    return listReviewsPaged(access, t.account, t.location, since);
  },
  async voice(email, t) {
    const { data } = await supabase.from('business_truth').select('card').eq('owner_email', email).maybeSingle();
    const card = (data as { card?: { category?: unknown; description?: unknown } } | null)?.card;
    return replySettingsFor(email, { placeId: t.placeId, title: t.title }, typeof card?.category === 'string' ? card.category : '', typeof card?.description === 'string' ? card.description : '');
  },
  async send(email, t, reviewId, text) {
    const access = await accessFor(email);
    if (!access) throw new GbpError('revoked');
    await postReply(access, t.account, t.location, reviewId, text);
  },
  async record(email, id, text, now) {
    let { error } = await supabase.from('review_reply_drafts').update({ draft: text, signature_fixed_at: now.toISOString() }).eq('id', id).eq('owner_email', email);
    // before migration 069: the text is still recorded
    if (error && /signature_fixed_at|42703|schema cache/i.test(error.message)) ({ error } = await supabase.from('review_reply_drafts').update({ draft: text }).eq('id', id).eq('owner_email', email));
    if (error) throw new Error(error.message);
  },
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};
