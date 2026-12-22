// What the customer lets us do by ourselves, and the log of what we did (docs/mvp-plan.md, A4;
// migration 048). The whole automatic product is OFF unless AUTOPILOT_ENABLED=true: with the switch
// off nothing here publishes anything, and the screens still work (cards can be read and approved).

import { supabase } from '../config/supabase';

export type PostsMode = 'auto' | 'approve' | 'off';
export type RepliesMode = 'auto_positive' | 'approve' | 'off';
/** What happens to the Google listing's website when the business's own page is published (migration 050). */
export type WebsiteMode = 'auto' | 'ask' | 'off';
/** What happens to a new photo of the business's own page: added to the Google listing by itself, offered in the dashboard, or never (migration 055). */
export type PhotosMode = 'auto' | 'ask' | 'off';
export interface Automation { postsMode: PostsMode; repliesMode: RepliesMode; websiteMode: WebsiteMode; photosMode: PhotosMode; consentAt: string | null }

export const POSTS_MODES: PostsMode[] = ['auto', 'approve', 'off'];
export const REPLIES_MODES: RepliesMode[] = ['auto_positive', 'approve', 'off'];
export const WEBSITE_MODES: WebsiteMode[] = ['auto', 'ask', 'off'];
export const PHOTOS_MODES: PhotosMode[] = ['auto', 'ask', 'off'];
/** What an account gets before it chose anything. Nothing runs without consentAt. */
export const DEFAULT_AUTOMATION: Automation = { postsMode: 'auto', repliesMode: 'auto_positive', websiteMode: 'auto', photosMode: 'auto', consentAt: null };

export const autopilotEnabled = (): boolean => process.env.AUTOPILOT_ENABLED === 'true';
export const missingTable = (m?: string, code?: string): boolean => code === '42P01' || /does not exist|schema cache|PGRST205/i.test(m ?? '');

/** A column added by a later migration is missing: 050 (website_mode) or 055 (photos_mode). Never let that look like "no row" (it would drop the consent). */
const noCol = (e: { message?: string; code?: string } | null, col: 'website_mode' | 'photos_mode'): boolean =>
  !!e && (new RegExp(col).test(e.message ?? '') || (e.code === '42703' && !/column/.test(e.message ?? '')));
const noWebsiteCol = (e: { message?: string; code?: string } | null): boolean => noCol(e, 'website_mode');
const noPhotosCol = (e: { message?: string; code?: string } | null): boolean => noCol(e, 'photos_mode');

const BASE_COLS = 'posts_mode, replies_mode, consent_at';

export async function getAutomation(email: string): Promise<Automation> {
  let { data, error } = await supabase.from('seo_automation').select(`${BASE_COLS}, website_mode, photos_mode`).eq('owner_email', email).maybeSingle();
  if (noPhotosCol(error) && !noWebsiteCol(error)) ({ data, error } = await supabase.from('seo_automation').select(`${BASE_COLS}, website_mode`).eq('owner_email', email).maybeSingle());
  if (noWebsiteCol(error) || noPhotosCol(error)) ({ data, error } = await supabase.from('seo_automation').select(BASE_COLS).eq('owner_email', email).maybeSingle());
  if (error) { if (missingTable(error.message, error.code)) return DEFAULT_AUTOMATION; throw new Error(error.message); }
  const r = data as { posts_mode: PostsMode; replies_mode: RepliesMode; consent_at: string | null; website_mode?: WebsiteMode | null; photos_mode?: PhotosMode | null } | null;
  return r ? {
    postsMode: r.posts_mode, repliesMode: r.replies_mode,
    websiteMode: r.website_mode && WEBSITE_MODES.includes(r.website_mode) ? r.website_mode : 'auto',
    photosMode: r.photos_mode && PHOTOS_MODES.includes(r.photos_mode) ? r.photos_mode : 'auto',
    consentAt: r.consent_at,
  } : DEFAULT_AUTOMATION;
}

/** Saves the customer's choice. `consent: true` stamps the moment they agreed to automatic publishing. */
export async function setAutomation(email: string, patch: { postsMode?: PostsMode; repliesMode?: RepliesMode; websiteMode?: WebsiteMode; photosMode?: PhotosMode; consent?: boolean }, now = new Date()): Promise<Automation> {
  const cur = await getAutomation(email);
  const next: Automation = {
    postsMode: patch.postsMode ?? cur.postsMode,
    repliesMode: patch.repliesMode ?? cur.repliesMode,
    websiteMode: patch.websiteMode ?? cur.websiteMode,
    photosMode: patch.photosMode ?? cur.photosMode,
    consentAt: patch.consent ? (cur.consentAt ?? now.toISOString()) : cur.consentAt,
  };
  const base = { owner_email: email, posts_mode: next.postsMode, replies_mode: next.repliesMode, consent_at: next.consentAt, updated_at: now.toISOString() };
  let { error } = await supabase.from('seo_automation').upsert({ ...base, website_mode: next.websiteMode, photos_mode: next.photosMode }, { onConflict: 'owner_email' });
  if (noPhotosCol(error) && !noWebsiteCol(error)) {
    if (patch.photosMode) throw new Error('photos_mode needs migration 055');
    ({ error } = await supabase.from('seo_automation').upsert({ ...base, website_mode: next.websiteMode }, { onConflict: 'owner_email' }));
  }
  if (noWebsiteCol(error)) {
    if (patch.websiteMode || patch.photosMode) throw new Error('website_mode needs migration 050');
    ({ error } = await supabase.from('seo_automation').upsert(base, { onConflict: 'owner_email' }));
  }
  if (error) throw new Error(error.message);
  return next;
}

// ── "הפסקה זמנית של Pagey" (README part 177, migration 068) ──────────────────
// One switch over everything published by itself: while paused the post, reply and catch-up sweeps publish
// nothing (posts and drafts are still prepared and wait). Kept apart from getAutomation, so an account before
// migration 068 reads exactly as before.

export class PauseError extends Error { constructor(public readonly code: 'not_migrated') { super(code); } }
const noPausedCol = (e: { message?: string; code?: string } | null): boolean => !!e && (/paused_at/.test(e.message ?? '') || e.code === '42703');

/** When the owner paused Pagey, or null (not paused, no row, or migration 068 not run yet). Never throws on a missing column. */
export async function getPausedAt(email: string): Promise<string | null> {
  const { data, error } = await supabase.from('seo_automation').select('paused_at').eq('owner_email', email).maybeSingle();
  if (error) {
    if (noPausedCol(error) || missingTable(error.message, error.code)) return null;
    throw new Error(error.message);
  }
  return (data as { paused_at?: string | null } | null)?.paused_at ?? null;
}

/** For the sweeps: a read that fails must not publish, so it counts as paused (the next sweep tries again). */
export async function isPaused(email: string): Promise<boolean> {
  try { return (await getPausedAt(email)) !== null; } catch (e) {
    console.error('[AUTOMATION] pause check failed, treating as paused:', e instanceof Error ? e.message.slice(0, 120) : 'unknown');
    return true;
  }
}

/** Pause (stamps now, keeps an earlier stamp) or resume (clears). Throws PauseError('not_migrated') before 068. */
export async function setPaused(email: string, paused: boolean, now = new Date()): Promise<string | null> {
  const cur = await getAutomation(email);
  const was = await getPausedAt(email);
  const at = paused ? (was ?? now.toISOString()) : null;
  const { error } = await supabase.from('seo_automation').upsert({
    owner_email: email, posts_mode: cur.postsMode, replies_mode: cur.repliesMode, consent_at: cur.consentAt, paused_at: at, updated_at: now.toISOString(),
  }, { onConflict: 'owner_email' });
  if (error) { if (noPausedCol(error)) throw new PauseError('not_migrated'); throw new Error(error.message); }
  return at;
}

// ── Activity log ─────────────────────────────────────────────────────────────

export type ActivityKind =
  | 'card_synced' | 'card_approved'
  | 'post_planned' | 'post_published' | 'post_skipped' | 'post_failed'
  // README part 175 (GX-03): a post that waited for approval and was dropped or replaced unapproved.
  | 'post_dropped'
  | 'reply_published' | 'reply_drafted'
  | 'page_created'
  // README part 176 (GX-07): the owner chose an existing site as the business's site.
  | 'business_page_set'
  // docs/gbp-sync-spec.md: what we changed in the customer's Google listing.
  | 'card_field_synced' | 'photo_added' | 'photo_removed'
  // README part 143: photos taken from the Google listing into the landing page.
  | 'photo_to_page';
export interface Activity { id: string; kind: ActivityKind; title: string; detail: string | null; createdAt: string }

/**
 * One line in the customer's log. Best effort: a failed log line never fails the action it
 * describes. With a `ref` the same event is written once (unique index), so retries are safe.
 */
export async function logActivity(email: string, kind: ActivityKind, title: string, detail: string | null = null, ref: string | null = null): Promise<void> {
  try {
    const { error } = await supabase.from('seo_activity').insert({ owner_email: email, kind, title: title.slice(0, 200), detail: detail ? detail.slice(0, 600) : null, ref });
    if (error && error.code !== '23505' && !missingTable(error.message, error.code)) console.error('[ACTIVITY] insert failed:', error.message.slice(0, 160));
  } catch (e) { console.error('[ACTIVITY] insert crashed:', e instanceof Error ? e.message.slice(0, 160) : 'unknown'); }
}

export async function listActivity(email: string, limit = 30): Promise<Activity[]> {
  const { data, error } = await supabase.from('seo_activity').select('id, kind, title, detail, created_at')
    .eq('owner_email', email).order('created_at', { ascending: false }).limit(Math.min(Math.max(limit, 1), 100));
  if (error) { if (missingTable(error.message, error.code)) return []; throw new Error(error.message); }
  return ((data ?? []) as { id: string; kind: ActivityKind; title: string; detail: string | null; created_at: string }[])
    .map((r) => ({ id: r.id, kind: r.kind, title: r.title, detail: r.detail, createdAt: r.created_at }));
}
