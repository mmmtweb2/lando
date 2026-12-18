// Additional ("secondary") Google categories: storage and Google calls (README part 169; migration 061).
// The rules are in gbpCategories.ts. In short: suggest up to 5 relevant categories, write only the
// ones the owner approved, never the primary, never more than 9, and let the owner remove what we added.
//
// Writes reach Google only with GBP_WRITEBACK_ENABLED=true (like every GBP write), and only for an
// account with the seo_autopilot product (the routes are behind requireProduct). 429 after the retries
// is "try again in a minute", never a failure: nothing is recorded, nothing is alerted.

import { supabase } from '../config/supabase';
import { emptyCard, type TruthCard } from './businessTruth';
import { writeBackEnabled } from './businessTruth.service';
import {
  CategoryInputError, MAX_ADDITIONAL, approvedFrom, buildSuggestions, candidateNames, mergeAdditional, readCategories, tallyCompetitors, verticalFor,
  type CompetitorPlace, type CompetitorTally, type Suggestion, isCategoryName,
} from './gbpCategories';
import { GbpError, GbpQuota, GbpRejected, batchGetCategories, fetchLocationDetail, patchAdditionalCategories } from './gbpGoogle';
import { getConnection, markNeedsReconnect } from './gbpStore';
import { accessFor } from './reviewAlerts.service';
import { logActivity, missingTable } from './automation.service';
import { fetchTopCompetitorTypes, placesConfigured } from './places.service';

export type CategoryErrorCode =
  | 'not_found' | 'not_connected' | 'not_migrated' | 'sync_off' | 'no_category'
  | 'google_rejected' | 'quota' | 'google'
  | CategoryInputError['code'];
export class CategoryError extends Error {
  constructor(public readonly code: CategoryErrorCode, public readonly detail: string | null = null) { super(code); }
}

export const CACHE_DAYS = 7;
const CACHE_MS = CACHE_DAYS * 86_400_000;
/** A failed competitor lookup is not tried again for an hour (a broken Places key must not bill on every view). */
const RETRY_LOOKUP_MS = 3_600_000;

export interface CacheRow {
  location_name: string | null;
  primary_category: string | null;
  competitors: CompetitorTally | null;
  names: Record<string, string>;
  fetched_at: string | null;
  added: { name: string; at: string }[];
  removed: string[];
}

export interface CategoryDeps {
  writeEnabled(): boolean;
  card(email: string): Promise<{ location: string | null; card: TruthCard } | null>;
  /** The location connected NOW (null when not connected). */
  connected(email: string): Promise<string | null>;
  access(email: string): Promise<string | null>;
  revoked(email: string): Promise<void>;
  detail(access: string, location: string): Promise<Record<string, any>>;
  names(access: string, ids: string[]): Promise<{ name: string; displayName: string }[]>;
  placesOn(): boolean;
  competitors(query: string, includedType?: string): Promise<CompetitorPlace[]>;
  cacheGet(email: string): Promise<CacheRow | null>;
  cacheSave(email: string, row: CacheRow, now: Date): Promise<void>;
  patch(access: string, location: string, primary: string, names: string[], validateOnly: boolean): Promise<void>;
  log: typeof logActivity;
}

const TABLE = 'gbp_category_suggestions';
const asCache = (r: Record<string, any> | null): CacheRow | null => {
  if (!r) return null;
  const t = r.competitors && typeof r.competitors === 'object' && Number.isInteger(r.competitors.total) && r.competitors.counts && typeof r.competitors.counts === 'object' ? r.competitors as CompetitorTally : null;
  return {
    location_name: typeof r.location_name === 'string' ? r.location_name : null,
    primary_category: typeof r.primary_category === 'string' ? r.primary_category : null,
    competitors: t,
    names: r.names && typeof r.names === 'object' && !Array.isArray(r.names) ? r.names as Record<string, string> : {},
    fetched_at: typeof r.fetched_at === 'string' ? r.fetched_at : null,
    added: Array.isArray(r.added) ? (r.added as { name?: unknown; at?: unknown }[]).filter((a) => isCategoryName(a?.name)).map((a) => ({ name: a.name as string, at: typeof a.at === 'string' ? a.at : '' })) : [],
    removed: Array.isArray(r.removed) ? (r.removed as unknown[]).filter(isCategoryName) : [],
  };
};

export const realCategoryDeps: CategoryDeps = {
  writeEnabled: writeBackEnabled,
  async card(email) {
    const { data, error } = await supabase.from('business_truth').select('location_name, card').eq('owner_email', email).maybeSingle();
    if (error) { if (missingTable(error.message, error.code)) throw new CategoryError('not_migrated'); throw new Error(error.message); }
    const r = data as { location_name: string | null; card: TruthCard | null } | null;
    return r ? { location: r.location_name, card: { ...emptyCard(), ...(r.card ?? {}) } } : null;
  },
  async connected(email) { const c = await getConnection(email); return c?.status === 'active' ? c.location_name ?? null : null; },
  access: accessFor,
  revoked: async (email) => { await markNeedsReconnect(email, 'revoked').catch(() => undefined); },
  detail: (a, l) => fetchLocationDetail(a, l),
  names: (a, ids) => batchGetCategories(a, ids),
  placesOn: placesConfigured,
  competitors: (q, t) => fetchTopCompetitorTypes(q, t),
  async cacheGet(email) {
    const { data, error } = await supabase.from(TABLE).select('location_name, primary_category, competitors, names, fetched_at, added, removed').eq('owner_email', email).maybeSingle();
    if (error) { if (missingTable(error.message, error.code)) throw new CategoryError('not_migrated'); throw new Error(error.message); }
    return asCache(data as Record<string, any> | null);
  },
  async cacheSave(email, row, now) {
    const { error } = await supabase.from(TABLE).upsert({ owner_email: email, ...row, updated_at: now.toISOString() }, { onConflict: 'owner_email' });
    if (error) { if (missingTable(error.message, error.code)) throw new CategoryError('not_migrated'); throw new Error(error.message); }
  },
  patch: (a, l, primary, names, validateOnly) => patchAdditionalCategories(a, l, primary, names, fetch, { validateOnly }),
  log: logActivity,
};

async function mapGoogle(e: unknown, email: string, deps: CategoryDeps): Promise<never> {
  if (e instanceof CategoryError) throw e;
  if (e instanceof CategoryInputError) throw new CategoryError(e.code);
  if (e instanceof GbpRejected) throw new CategoryError('google_rejected', e.googleMessage);
  if (e instanceof GbpQuota) throw new CategoryError('quota');
  if (e instanceof GbpError && e.code === 'revoked') { await deps.revoked(email); throw new CategoryError('not_connected'); }
  console.error('[GBP-CATEGORIES] google call failed:', e instanceof Error ? e.message.slice(0, 160) : 'unknown');
  throw new CategoryError('google');
}

// ── the view ─────────────────────────────────────────────────────────────────

export interface CategoriesView {
  syncEnabled: boolean;
  primary: { name: string; displayName: string };
  /** the listing's additional categories now; `ours` = we added it after the owner approved (can be removed here) */
  current: { name: string; displayName: string; ours: boolean }[];
  suggestions: Suggestion[];
  max: number;
  /** when the competitors were last looked at (null = not yet / not available) */
  checkedAt: string | null;
}

interface Ctx { access: string; location: string; card: TruthCard; primary: string; primaryName: string; existing: { name: string; displayName: string }[]; cache: CacheRow }

const lastLookup = new Map<string, number>();
/** For tests: forget the in-memory "tried an hour ago" marks. */
export const resetLookupGuard = () => lastLookup.clear();

const cityOf = (card: TruthCard, raw: Record<string, any>): string => {
  const c = card.city || (typeof raw?.storefrontAddress?.locality === 'string' ? raw.storefrontAddress.locality : '') || card.serviceArea?.places?.[0]?.name || card.areas?.[0] || '';
  return c.replace(/\s+/g, ' ').trim().slice(0, 60);
};

/** Reads the listing, refreshes the weekly competitor cache when needed, and fills in the Hebrew names. */
async function context(email: string, now: Date, deps: CategoryDeps): Promise<Ctx> {
  const row = await deps.card(email);
  if (!row) throw new CategoryError('not_found');
  const location = await deps.connected(email);
  if (!location || !row.location || location !== row.location) throw new CategoryError('not_connected');
  const cache: CacheRow = (await deps.cacheGet(email)) ?? { location_name: null, primary_category: null, competitors: null, names: {}, fetched_at: null, added: [], removed: [] };
  try {
    const access = await deps.access(email);
    if (!access) throw new CategoryError('not_connected');
    const raw = await deps.detail(access, location);
    const { primary, primaryName, additional } = readCategories(raw);
    if (!primary) throw new CategoryError('no_category');
    const fetched = Date.parse(cache.fetched_at ?? '');
    const fresh = cache.location_name === location && cache.primary_category === primary && !Number.isNaN(fetched) && now.getTime() - fetched < CACHE_MS;
    const next: CacheRow = { ...cache, location_name: location, primary_category: primary, names: fresh ? { ...cache.names } : {} };
    if (!fresh) next.competitors = null;

    // Hebrew names (and validity) for the primary, the existing ones and the vertical's map.
    const want = candidateNames(primary, additional.map((a) => a.name), next.competitors);
    const missing = want.filter((n) => !next.names[n]);
    if (missing.length) for (const c of await deps.names(access, missing)) next.names[c.name] = c.displayName;

    // The competitors: at most one Places call a week per business (and not again within an hour of a failure).
    let changed = !fresh || missing.length > 0;
    const tried = lastLookup.get(email) ?? 0;
    if (!fresh && verticalFor(primary) && deps.placesOn() && now.getTime() - tried > RETRY_LOOKUP_MS) {
      const city = cityOf(row.card, raw);
      const label = next.names[primary] || row.card.category || primaryName;
      if (city && label) {
        lastLookup.set(email, now.getTime());
        try {
          const places = await deps.competitors(`${label} ${city}`, verticalFor(primary)?.placesType);
          next.competitors = tallyCompetitors(places, typeof raw?.metadata?.placeId === 'string' ? raw.metadata.placeId : null);
          next.fetched_at = now.toISOString();
          changed = true;
          const extra = Object.keys(next.competitors.counts).filter((n) => !next.names[n]);
          if (extra.length) for (const c of await deps.names(access, extra)) next.names[c.name] = c.displayName;
        } catch (e) {
          if (e instanceof GbpError || e instanceof GbpQuota || e instanceof GbpRejected) throw e;
          console.error('[GBP-CATEGORIES] competitor lookup failed:', e instanceof Error ? e.message.slice(0, 120) : 'unknown');
        }
      }
    }
    if (changed) await deps.cacheSave(email, next, now);
    return { access, location, card: row.card, primary, primaryName, existing: additional, cache: next };
  } catch (e) { return mapGoogle(e, email, deps); }
}

const textsOf = (card: TruthCard): string[] => [
  ...card.services.map((s) => s.name), ...card.services.map((s) => s.description), card.description,
].map((t) => (t ?? '').trim()).filter(Boolean);

function viewOf(c: Ctx, existing: string[], deps: CategoryDeps): CategoriesView {
  const known = new Map(c.existing.map((a) => [a.name, a.displayName]));
  const ours = new Set(c.cache.added.map((a) => a.name));
  return {
    syncEnabled: deps.writeEnabled(),
    primary: { name: c.primary, displayName: c.cache.names[c.primary] || c.primaryName || c.card.category },
    current: existing.map((n) => ({ name: n, displayName: c.cache.names[n] || known.get(n) || n.replace(/^categories\/gcid:/, '').replace(/_/g, ' '), ours: ours.has(n) })),
    suggestions: buildSuggestions({ primary: c.primary, existing, tally: c.cache.competitors, texts: textsOf(c.card), names: c.cache.names, removed: c.cache.removed }),
    max: MAX_ADDITIONAL,
    checkedAt: c.cache.fetched_at,
  };
}

/** GET /gbp/categories */
export async function getCategories(email: string, now = new Date(), deps: CategoryDeps = realCategoryDeps): Promise<CategoriesView> {
  const c = await context(email, now, deps);
  return viewOf(c, c.existing.map((a) => a.name), deps);
}

/**
 * POST /gbp/categories {add: [{name, doesIt: true}]}: the categories the owner approved. Each must be
 * one of the suggestions shown now and carry the explicit "אנחנו באמת עושים את זה". The list sent to
 * Google = what the listing has now + the approved ones (max 9); validateOnly first, then the write.
 */
export async function addCategories(email: string, body: unknown, now = new Date(), deps: CategoryDeps = realCategoryDeps): Promise<CategoriesView> {
  if (!deps.writeEnabled()) throw new CategoryError('sync_off');
  const c = await context(email, now, deps);
  const current = c.existing.map((a) => a.name);
  const shown = viewOf(c, current, deps).suggestions.map((s) => s.name);
  try {
    const approved = approvedFrom(body, shown);
    const next = mergeAdditional(current, c.primary, approved);
    await deps.patch(c.access, c.location, c.primary, next, true);
    await deps.patch(c.access, c.location, c.primary, next, false);
    const at = now.toISOString();
    const cache: CacheRow = {
      ...c.cache,
      added: [...c.cache.added.filter((a) => !approved.includes(a.name)), ...approved.map((name) => ({ name, at }))],
      removed: c.cache.removed.filter((n) => !approved.includes(n)),
    };
    await deps.cacheSave(email, cache, now);
    const he = approved.map((n) => c.cache.names[n] || n).join(', ');
    await deps.log(email, 'card_field_synced', `הוספנו לכרטיס שלכם בגוגל ${approved.length === 1 ? 'קטגוריה' : 'קטגוריות'}: ${he}`.slice(0, 200), 'אישרתם כל קטגוריה בעצמכם. הקטגוריה הראשית לא השתנתה. גוגל לפעמים בודקת שינוי עד כמה ימים.', null);
    return viewOf({ ...c, cache }, next, deps);
  } catch (e) { return mapGoogle(e, email, deps); }
}

/** DELETE /gbp/categories/:id: removes one additional category that WE added. Never the primary. */
export async function removeCategory(email: string, name: string, now = new Date(), deps: CategoryDeps = realCategoryDeps): Promise<CategoriesView> {
  if (!deps.writeEnabled()) throw new CategoryError('sync_off');
  if (!isCategoryName(name)) throw new CategoryError('invalid');
  const c = await context(email, now, deps);
  if (name === c.primary) throw new CategoryError('primary');
  if (!c.cache.added.some((a) => a.name === name)) throw new CategoryError('not_ours');
  const current = c.existing.map((a) => a.name);
  try {
    let next = current;
    if (current.includes(name)) {
      next = mergeAdditional(current, c.primary, [], [name]);
      await deps.patch(c.access, c.location, c.primary, next, true);
      await deps.patch(c.access, c.location, c.primary, next, false);
      await deps.log(email, 'card_field_synced', `הסרנו מהכרטיס שלכם בגוגל את הקטגוריה: ${c.cache.names[name] || name}`.slice(0, 200), 'לבקשתכם. הקטגוריה הראשית לא השתנתה.', null);
    }
    const cache: CacheRow = { ...c.cache, added: c.cache.added.filter((a) => a.name !== name), removed: [...c.cache.removed.filter((n) => n !== name), name] };
    await deps.cacheSave(email, cache, now);
    return viewOf({ ...c, cache }, next, deps);
  } catch (e) { return mapGoogle(e, email, deps); }
}
