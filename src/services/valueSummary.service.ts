// GET /api/me/value-summary (README part 187): the counts behind the home's value panel. The rules and the exact
// definitions live in valueSummary.ts (pure, tested); this file only reads them from the database and Google.
//
// Site counts are read live (cheap head counts): a new inquiry shows at once. Google's daily series is cached per
// account for 6 hours (the Performance API quota is low; Google's numbers change once a day anyway). Calls that
// arrive while one is running share it. A failure is kept for 10 minutes only, so a quota burst is not repeated.
// Nothing is stored in the database and no token or Google id leaves this file.

import { supabase } from '../config/supabase';
import { gbpAllowedFor, gbpOAuthConfig } from '../config/gbp';
import { decryptToken } from './gbpCrypto';
import { GbpError, accessTokenFrom, fetchDailySeries } from './gbpGoogle';
import { getConnection, markNeedsReconnect } from './gbpStore';
import { hasProduct } from './entitlements.service';
import { SMOKE_SOURCE } from './leadEvents.service';
import {
  type GoogleDaily, type GoogleReason, type SiteCounts, type ValueSummary, googleFetchRange, siteWindows, summarize,
} from './valueSummary';

export const VALUE_CACHE_TTL_MS = 6 * 3600_000;
export const VALUE_FAIL_TTL_MS = 10 * 60_000;
const MAX_ENTRIES = 2000;
const NOT_SMOKE = `source_url.is.null,source_url.neq.${SMOKE_SOURCE}`;

type GoogleResult = GoogleDaily | GoogleReason;
const cache = new Map<string, { at: number; ttl: number; key: string; value: GoogleResult }>();
const inflight = new Map<string, Promise<GoogleResult>>();

export function clearValueCache(): void { cache.clear(); inflight.clear(); }

export interface ValueDeps {
  now?: () => Date;
  /** replaceable for tests: the Google part as the cache would return it */
  loadGoogle?: (email: string, location: string, range: { from: string; to: string }) => Promise<GoogleDaily>;
}

async function realLoadGoogle(email: string, location: string, range: { from: string; to: string }): Promise<GoogleDaily> {
  const cfg = gbpOAuthConfig();
  if (!cfg) throw new GbpError('google', 'disabled');
  const c = await getConnection(email);
  const refresh = c ? decryptToken(c.refresh_token_enc, cfg.key) : null;
  if (!refresh) { await markNeedsReconnect(email, 'undecryptable').catch(() => undefined); throw new GbpError('revoked'); }
  const access = await accessTokenFrom(refresh, cfg);
  const s = await fetchDailySeries(access, location, range.from, range.to);
  return { ...s, from: range.from, to: range.to };
}

/** The Google part: a reason it is left out, or the daily series (cached). Never throws. */
async function googlePart(email: string, deps: ValueDeps): Promise<GoogleResult> {
  if (!(await hasProduct(email, 'seo_autopilot'))) return 'not_in_plan';
  if (!deps.loadGoogle && (!gbpOAuthConfig() || !gbpAllowedFor(email))) return 'not_connected';
  let c;
  try { c = await getConnection(email); } catch { return 'failed'; }
  if (!c) return 'not_connected';
  if (c.status === 'needs_reconnect') return 'needs_reconnect';
  if (!c.location_name) return 'no_location';

  const now = (deps.now ?? (() => new Date()))();
  const range = googleFetchRange(now);
  const key = `${c.location_name}|${range.from}|${range.to}`;
  const id = email.trim().toLowerCase();
  const hit = cache.get(id);
  if (hit && hit.key === key && now.getTime() - hit.at < hit.ttl) return hit.value;
  const running = inflight.get(id);
  if (running) return running;
  const location = c.location_name;
  const p = (deps.loadGoogle ?? realLoadGoogle)(email, location, range)
    .then((v): GoogleResult => { remember(id, now, key, v, VALUE_CACHE_TTL_MS); return v; })
    .catch(async (e): Promise<GoogleResult> => {
      if (e instanceof GbpError && e.code === 'revoked') { await markNeedsReconnect(email, 'revoked').catch(() => undefined); return 'needs_reconnect'; }
      console.error('[VALUE] google:', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
      remember(id, now, key, 'failed', VALUE_FAIL_TTL_MS);
      return 'failed';
    })
    .finally(() => { if (inflight.get(id) === p) inflight.delete(id); });
  inflight.set(id, p);
  return p;
}

function remember(id: string, now: Date, key: string, value: GoogleResult, ttl: number) {
  cache.delete(id);
  cache.set(id, { at: now.getTime(), ttl, key, value });
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
}

/** Site counts in [from, to): forms, WhatsApp clicks, call clicks (Pagey pages + the tracked own website). */
async function siteCounts(pageIds: string[], bizIds: string[], from: Date, to: Date): Promise<SiteCounts> {
  const f = from.toISOString(), t = to.toISOString();
  const head = () => ({ count: 'exact' as const, head: true });
  const zero = Promise.resolve({ count: 0, error: null });
  const ev = (col: 'landing_page_id' | 'business_id', ids: string[], type: string) => (ids.length
    ? supabase.from('lead_events').select('id', head()).in(col, ids).eq('event_type', type).gte('created_at', f).lt('created_at', t).or(NOT_SMOKE)
    : zero);
  const rs = await Promise.all([
    pageIds.length ? supabase.from('leads').select('id', head()).in('landing_page_id', pageIds).gte('created_at', f).lt('created_at', t) : zero,
    ev('landing_page_id', pageIds, 'whatsapp'), ev('landing_page_id', pageIds, 'call'),
    ev('business_id', bizIds, 'whatsapp'), ev('business_id', bizIds, 'call'),
  ]);
  const bad = rs.find((r) => (r as { error: unknown }).error);
  if (bad) throw new Error(String(((bad as { error: { message?: string } }).error).message ?? 'db'));
  const n = (i: number) => (rs[i] as { count: number | null }).count ?? 0;
  return { forms: n(0), whatsapp: n(1) + n(3), calls: n(2) + n(4) };
}

export async function valueSummary(email: string, deps: ValueDeps = {}): Promise<ValueSummary> {
  const now = (deps.now ?? (() => new Date()))();
  const w = siteWindows(now);
  const [pagesRes, bizRes, google] = await Promise.all([
    supabase.from('landing_pages').select('id, status, published_at, created_at').eq('owner_email', email),
    supabase.from('seo_businesses').select('id').eq('owner_email', email),
    googlePart(email, deps),
  ]);
  if (pagesRes.error) throw new Error(pagesRes.error.message);
  const pages = (pagesRes.data ?? []) as { id: string; status: string | null; published_at: string | null; created_at: string | null }[];
  const bizIds = bizRes.error ? [] : ((bizRes.data ?? []) as { id: string }[]).map((b) => b.id);
  const pageIds = pages.map((p) => p.id);
  // live since: the first time any page went live (a draft cannot receive a form)
  const liveTimes = pages
    .map((p) => p.published_at ?? (p.status === 'published' || p.status === 'frozen' ? p.created_at : null))
    .filter((x): x is string => !!x).map((x) => new Date(x).getTime()).filter(Number.isFinite);
  const [cur, prev] = await Promise.all([siteCounts(pageIds, bizIds, w.cur.from, w.cur.to), siteCounts(pageIds, bizIds, w.prev.from, w.prev.to)]);
  const tracked = cur.whatsapp + cur.calls + prev.whatsapp + prev.calls > 0;
  const hasSite = liveTimes.length > 0 || (bizIds.length > 0 && tracked);
  return summarize({
    now,
    site: hasSite ? { cur, prev, liveSince: liveTimes.length ? new Date(Math.min(...liveTimes)) : null } : null,
    google,
  });
}
