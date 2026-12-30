// Google calls for the Business Profile connection (Stage 6.3). Every function takes the fetch
// implementation as a parameter so it can be tested without the network. Tokens and secrets are
// never logged; error messages carry Google's short error code only.
//
// APIs used (all behind the scope business.manage):
//   OAuth:        accounts.google.com/o/oauth2/v2/auth, oauth2.googleapis.com/token, /revoke
//   Accounts:     mybusinessaccountmanagement.googleapis.com/v1/accounts
//   Locations:    mybusinessbusinessinformation.googleapis.com/v1/{account}/locations
//   Performance:  businessprofileperformance.googleapis.com/v1/{location}:fetchMultiDailyMetricsTimeSeries

import { GBP_OAUTH_SCOPE } from '../config/gbp';

export type Fetch = typeof fetch;
export interface OAuthCfg { clientId: string; clientSecret: string; redirectUri: string }

export class GbpError extends Error {
  constructor(public readonly code: 'exchange' | 'no_refresh_token' | 'revoked' | 'google', message?: string) { super(message ?? code); }
}

export function authUrl(cfg: OAuthCfg, state: string): string {
  const q = new URLSearchParams({
    client_id: cfg.clientId, redirect_uri: cfg.redirectUri, response_type: 'code', scope: GBP_OAUTH_SCOPE,
    access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q.toString()}`;
}

async function tokenCall(form: Record<string, string>, f: Fetch): Promise<Record<string, unknown>> {
  const r = await f('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString(),
  });
  const body = (await r.json().catch(() => ({}))) as Record<string, unknown>;
  if (!r.ok) {
    if (body.error === 'invalid_grant') throw new GbpError('revoked');
    throw new GbpError('exchange', typeof body.error === 'string' ? body.error : `http_${r.status}`);
  }
  return body;
}

export async function exchangeCode(code: string, cfg: OAuthCfg, f: Fetch = fetch): Promise<{ refreshToken: string; scope: string | null }> {
  const b = await tokenCall({
    code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: 'authorization_code',
  }, f);
  if (typeof b.refresh_token !== 'string' || !b.refresh_token) throw new GbpError('no_refresh_token');
  const scope = typeof b.scope === 'string' ? b.scope : null;
  if (scope && !scope.split(' ').includes(GBP_OAUTH_SCOPE)) throw new GbpError('exchange', 'scope_not_granted');
  return { refreshToken: b.refresh_token, scope };
}

export async function accessTokenFrom(refreshToken: string, cfg: OAuthCfg, f: Fetch = fetch): Promise<string> {
  const b = await tokenCall({ refresh_token: refreshToken, client_id: cfg.clientId, client_secret: cfg.clientSecret, grant_type: 'refresh_token' }, f);
  if (typeof b.access_token !== 'string') throw new GbpError('exchange', 'no_access_token');
  return b.access_token;
}

/** Best effort: failing to revoke must never block a customer from disconnecting. */
export async function revokeToken(token: string, f: Fetch = fetch): Promise<void> {
  try {
    await f('https://oauth2.googleapis.com/revoke', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }).toString(),
    });
  } catch { /* ignore */ }
}

/**
 * Like revokeToken, but says what happened: 'revoked' (200), 'already_invalid' (Google answers 400
 * invalid_token: the grant is already gone) or 'failed' (network error or any other answer).
 * Never throws and never logs the token.
 */
export async function revokeTokenChecked(token: string, f: Fetch = fetch): Promise<'revoked' | 'already_invalid' | 'failed'> {
  try {
    const r = await f('https://oauth2.googleapis.com/revoke', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token }).toString(),
    });
    if (r.ok) return 'revoked';
    if (r.status === 400) {
      const body = (await r.json().catch(() => ({}))) as { error?: unknown };
      if (body?.error === 'invalid_token') return 'already_invalid';
    }
    return 'failed';
  } catch { return 'failed'; }
}

export interface ReadRetryOpts { retries?: number; budgetMs?: number; sleep?: (ms: number) => Promise<void>; random?: () => number }
const READ_RETRY_DEFAULTS = { retries: 2, budgetMs: 3000 };
let readRetryOverride: ReadRetryOpts = {};
/** Tests only: e.g. a sleep that does not wait. */
export function setReadRetryForTests(o: ReadRetryOpts): void { readRetryOverride = o; }

/** Seconds (or an HTTP date) from Retry-After, in ms; null when absent or unusable. */
export function retryAfterMs(v: string | null | undefined, nowMs = Date.now()): number | null {
  if (!v) return null;
  if (/^\d+(\.\d+)?$/.test(v.trim())) return Math.round(Number(v.trim()) * 1000);
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : Math.max(0, t - nowMs);
}

/**
 * A read (GET) with up to `retries` more attempts on HTTP 429 (README part 180): waits what Google's
 * Retry-After says, else 400ms, 800ms… plus jitter, and never more than `budgetMs` in all. When the
 * next wait would pass the budget it stops and returns the 429 as it is.
 */
export async function readWithRetry(call: () => Promise<Response>, o: ReadRetryOpts = {}): Promise<Response> {
  const retries = o.retries ?? READ_RETRY_DEFAULTS.retries, budget = o.budgetMs ?? READ_RETRY_DEFAULTS.budgetMs;
  const sleep = o.sleep ?? realSleep, random = o.random ?? Math.random;
  let r = await call();
  let waited = 0;
  for (let i = 0; i < retries && r.status === 429; i++) {
    const wait = retryAfterMs(r.headers?.get?.('retry-after')) ?? 400 * 2 ** i + Math.floor(random() * 200);
    if (waited + wait > budget) break;
    await sleep(wait);
    waited += wait;
    r = await call();
  }
  return r;
}

async function getJson(url: string, access: string, f: Fetch, step = 'google'): Promise<Record<string, any>> {
  const r = await readWithRetry(() => f(url, { headers: { authorization: `Bearer ${access}` } }), readRetryOverride);
  const body = (await r.json().catch(() => ({}))) as Record<string, any>;
  if (r.status === 401) throw new GbpError('revoked');
  if (!r.ok) {
    // Google's own short reason (no tokens or secrets in it) so an operator can see what to fix.
    const why = typeof body?.error?.message === 'string' ? ':' + body.error.message.replace(/\s+/g, ' ').slice(0, 160) : '';
    throw new GbpError('google', `${step}:http_${r.status}${body?.error?.status ? ':' + body.error.status : ''}${why}`);
  }
  return body;
}

export interface GbpLocation { name: string; title: string; placeId: string | null; account?: string }
const LOCATION_NAME_RE = /^locations\/[\w-]+$/;

export interface GbpAccountInfo { name: string; type: string | null; role: string | null }
export interface Discovery {
  /** every account the Google user can reach: PERSONAL, LOCATION_GROUP, ORGANIZATION, USER_GROUP (Google's enum names) */
  accounts: GbpAccountInfo[];
  /** each location once, with the first account it was found under */
  locations: GbpLocation[];
  /** locations found per account name */
  perAccount: Record<string, number>;
  /** accounts whose locations could not be read (403 on an organization account, etc.): Google's short reason */
  failed: { account: string; type: string | null; error: string }[];
  /** a page limit was reached: there may be more */
  truncated: boolean;
}
export interface DiscoveryLimits { accountPages?: number; locationPages?: number; maxAccounts?: number }

const ACCOUNT_NAME_RE = /^accounts\/[\w-]+$/;
const enumOf = (v: unknown) => (typeof v === 'string' && /^[A-Z_]{2,40}$/.test(v) ? v : null);

/**
 * Every location the signed-in Google user can read (README part 172). accounts.list returns all the
 * accounts the user owns or manages: their PERSONAL account (cards they manage one by one), LOCATION_GROUP
 * (business groups) and ORGANIZATION accounts (agencies). Both lists are paged with nextPageToken.
 * One account that refuses (403 on an organization the user is only a member of) does not hide the
 * others: it is recorded in `failed`. A revoked token or a quota answer (429) still throws, as before,
 * and so does "every account refused and nothing was found" (a real error, not "no locations").
 * Logs counts only: no tokens, no account names, no emails.
 */
export async function discoverLocations(access: string, f: Fetch = fetch, lim: DiscoveryLimits = {}): Promise<Discovery> {
  const accountPages = lim.accountPages ?? 10, locationPages = lim.locationPages ?? 10, maxAccounts = lim.maxAccounts ?? 50;
  const accounts: GbpAccountInfo[] = [];
  let truncated = false;
  let token = '';
  for (let page = 0; ; page++) {
    if (page >= accountPages) { truncated = true; break; }
    const q = new URLSearchParams({ pageSize: '20' });
    if (token) q.set('pageToken', token);
    const body = await getJson(`https://mybusinessaccountmanagement.googleapis.com/v1/accounts?${q.toString()}`, access, f, 'accounts');
    for (const a of (Array.isArray(body.accounts) ? body.accounts : []) as { name?: unknown; type?: unknown; role?: unknown }[]) {
      if (typeof a?.name === 'string' && ACCOUNT_NAME_RE.test(a.name) && !accounts.some((x) => x.name === a.name)) accounts.push({ name: a.name, type: enumOf(a.type), role: enumOf(a.role) });
    }
    token = typeof body.nextPageToken === 'string' ? body.nextPageToken : '';
    if (!token) break;
  }
  if (accounts.length > maxAccounts) { accounts.length = maxAccounts; truncated = true; }

  const locations: GbpLocation[] = [];
  const seen = new Set<string>();
  const perAccount: Record<string, number> = {};
  const failed: Discovery['failed'] = [];
  for (const a of accounts) {
    perAccount[a.name] = 0;
    let lt = '';
    try {
      for (let page = 0; ; page++) {
        if (page >= locationPages) { truncated = true; break; }
        const q = new URLSearchParams({ readMask: 'name,title,metadata', pageSize: '100' });
        if (lt) q.set('pageToken', lt);
        const l = await getJson(`https://mybusinessbusinessinformation.googleapis.com/v1/${a.name}/locations?${q.toString()}`, access, f, 'locations');
        for (const loc of (Array.isArray(l.locations) ? l.locations : []) as { name?: string; title?: string; metadata?: { placeId?: string } }[]) {
          if (!loc?.name || !LOCATION_NAME_RE.test(loc.name)) continue;
          perAccount[a.name]++;
          if (seen.has(loc.name)) continue;
          seen.add(loc.name);
          locations.push({ name: loc.name, title: typeof loc.title === 'string' ? loc.title : '', placeId: typeof loc.metadata?.placeId === 'string' ? loc.metadata.placeId : null, account: a.name });
        }
        lt = typeof l.nextPageToken === 'string' ? l.nextPageToken : '';
        if (!lt) break;
      }
    } catch (e) {
      // A dead token or the project's quota is not about this one account: stop and say so.
      if (e instanceof GbpError && (e.code === 'revoked' || /:http_429\b/.test(e.message))) throw e;
      failed.push({ account: a.name, type: a.type, error: (e instanceof Error ? e.message : 'unknown').slice(0, 200) });
    }
  }
  const byType: Record<string, number> = {};
  for (const a of accounts) byType[a.type ?? '?'] = (byType[a.type ?? '?'] ?? 0) + 1;
  console.log('[GBP] discovery', JSON.stringify({ accounts: accounts.length, byType, locations: locations.length, failedAccounts: failed.length, truncated }));
  if (!locations.length && failed.length && failed.length === accounts.length) throw new GbpError('google', failed[0].error);
  return { accounts, locations, perAccount, failed, truncated };
}

/** All locations the signed-in Google user can read, every account and every page (discoverLocations). */
export async function listLocations(access: string, f: Fetch = fetch): Promise<GbpLocation[]> {
  return (await discoverLocations(access, f)).locations;
}

/** Saved choice first, then the location whose Google place equals a business the customer saved, then a single location. */
export function pickLocation(locs: GbpLocation[], saved: string | null, placeIds: string[]): GbpLocation | null {
  const s = saved ? locs.find((l) => l.name === saved) : undefined;
  if (s) return s;
  const m = locs.find((l) => l.placeId && placeIds.includes(l.placeId));
  if (m) return m;
  return locs.length === 1 ? locs[0] : null;
}

export interface Totals { calls: number; directions: number; website: number; impressions: number }
const METRICS = [
  'CALL_CLICKS', 'BUSINESS_DIRECTION_REQUESTS', 'WEBSITE_CLICKS',
  'BUSINESS_IMPRESSIONS_DESKTOP_MAPS', 'BUSINESS_IMPRESSIONS_DESKTOP_SEARCH', 'BUSINESS_IMPRESSIONS_MOBILE_MAPS', 'BUSINESS_IMPRESSIONS_MOBILE_SEARCH',
] as const;

/** Last `days` days ending 2 days ago (Google's numbers lag by a couple of days). */
export function dateRange(now: Date, days = 30): { start: { y: number; m: number; d: number }; end: { y: number; m: number; d: number } } {
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 2));
  const start = new Date(end.getTime() - (days - 1) * 86400000);
  const p = (x: Date) => ({ y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate() });
  return { start: p(start), end: p(end) };
}

/** Adds up the daily values. Google omits a day's value when it is zero and sends numbers as strings. */
export function sumSeries(resp: any): Totals {
  const t: Totals = { calls: 0, directions: 0, website: 0, impressions: 0 };
  for (const m of resp?.multiDailyMetricTimeSeries ?? []) {
    for (const s of m?.dailyMetricTimeSeries ?? []) {
      const sum = ((s?.timeSeries?.datedValues ?? []) as { value?: string }[]).reduce((n, v) => n + (Number(v.value) || 0), 0);
      if (s?.dailyMetric === 'CALL_CLICKS') t.calls += sum;
      else if (s?.dailyMetric === 'BUSINESS_DIRECTION_REQUESTS') t.directions += sum;
      else if (s?.dailyMetric === 'WEBSITE_CLICKS') t.website += sum;
      else if (typeof s?.dailyMetric === 'string' && s.dailyMetric.startsWith('BUSINESS_IMPRESSIONS_')) t.impressions += sum;
    }
  }
  return t;
}

export async function fetchTotals(access: string, location: string, now: Date, f: Fetch = fetch): Promise<{ totals: Totals; days: number }> {
  if (!/^locations\/[\w-]+$/.test(location)) throw new GbpError('google', 'bad_location');
  const { start, end } = dateRange(now);
  const q = new URLSearchParams();
  for (const m of METRICS) q.append('dailyMetrics', m);
  q.set('dailyRange.start_date.year', String(start.y)); q.set('dailyRange.start_date.month', String(start.m)); q.set('dailyRange.start_date.day', String(start.d));
  q.set('dailyRange.end_date.year', String(end.y)); q.set('dailyRange.end_date.month', String(end.m)); q.set('dailyRange.end_date.day', String(end.d));
  const body = await getJson(`https://businessprofileperformance.googleapis.com/v1/${location}:fetchMultiDailyMetricsTimeSeries?${q.toString()}`, access, f, 'metrics');
  return { totals: sumSeries(body), days: 30 };
}

// ── Daily series for the home's value panel (README part 187) ──
/** The metrics the value panel reads. CONVERSATIONS and BOOKINGS are optional: a 400 on them is retried without. */
export const VALUE_CORE_METRICS = [
  'CALL_CLICKS', 'WEBSITE_CLICKS', 'BUSINESS_DIRECTION_REQUESTS',
  'BUSINESS_IMPRESSIONS_DESKTOP_MAPS', 'BUSINESS_IMPRESSIONS_DESKTOP_SEARCH', 'BUSINESS_IMPRESSIONS_MOBILE_MAPS', 'BUSINESS_IMPRESSIONS_MOBILE_SEARCH',
] as const;
export const VALUE_OPTIONAL_METRICS = ['BUSINESS_CONVERSATIONS', 'BUSINESS_BOOKINGS'] as const;

/** metric -> 'YYYY-MM-DD' -> value, exactly as Google sent it (a day Google omits is absent, not 0). */
export interface DailySeries { metrics: Record<string, Record<string, number>>; requested: string[] }

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Google's multiDailyMetricTimeSeries -> DailySeries. Numbers come as strings; a date with no value is a 0 Google reported. */
export function parseDaily(resp: any, requested: readonly string[]): DailySeries {
  const metrics: Record<string, Record<string, number>> = {};
  for (const m of requested) metrics[m] = {};
  for (const block of resp?.multiDailyMetricTimeSeries ?? []) {
    for (const s of block?.dailyMetricTimeSeries ?? []) {
      const name = typeof s?.dailyMetric === 'string' ? s.dailyMetric : '';
      if (!metrics[name]) continue;
      for (const dv of (s?.timeSeries?.datedValues ?? []) as { date?: { year?: number; month?: number; day?: number }; value?: string }[]) {
        const d = dv?.date;
        if (!d?.year || !d.month || !d.day) continue;
        const key = `${d.year}-${pad2(d.month)}-${pad2(d.day)}`;
        const v = Number(dv.value ?? 0);
        metrics[name][key] = (metrics[name][key] ?? 0) + (Number.isFinite(v) ? v : 0);
      }
    }
  }
  return { metrics, requested: [...requested] };
}

/** Daily values for [from, to] ('YYYY-MM-DD', the location's calendar days). One request; read-only. */
export async function fetchDailySeries(access: string, location: string, from: string, to: string, f: Fetch = fetch): Promise<DailySeries> {
  if (!/^locations\/[\w-]+$/.test(location)) throw new GbpError('google', 'bad_location');
  const [fy, fm, fd] = from.split('-').map(Number);
  const [ty, tm, td] = to.split('-').map(Number);
  const call = async (metrics: readonly string[]) => {
    const q = new URLSearchParams();
    for (const m of metrics) q.append('dailyMetrics', m);
    q.set('dailyRange.start_date.year', String(fy)); q.set('dailyRange.start_date.month', String(fm)); q.set('dailyRange.start_date.day', String(fd));
    q.set('dailyRange.end_date.year', String(ty)); q.set('dailyRange.end_date.month', String(tm)); q.set('dailyRange.end_date.day', String(td));
    return parseDaily(await getJson(`https://businessprofileperformance.googleapis.com/v1/${location}:fetchMultiDailyMetricsTimeSeries?${q.toString()}`, access, f, 'metrics'), metrics);
  };
  try {
    return await call([...VALUE_CORE_METRICS, ...VALUE_OPTIONAL_METRICS]);
  } catch (e) {
    // An optional metric Google refuses for this listing must not hide the rest: ask again without them.
    if (e instanceof GbpError && /:http_400/.test(e.message)) return call(VALUE_CORE_METRICS);
    throw e;
  }
}

// ── Reviews (My Business API v4: the only API that lists reviews and posts replies) ──
export interface GbpReview {
  id: string; rating: number; createdAt: string; reviewer: string | null; hasReply: boolean; text: string;
  /** the owner's reply as it is on Google now (README part 184: the signature fix touches only replies still exactly ours) */
  reply?: string;
}
const STARS: Record<string, number> = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };

/** Google sends the star rating as a word and omits fields freely; anything unusable is skipped. */
export function parseReviews(resp: any): GbpReview[] {
  const out: GbpReview[] = [];
  for (const r of (resp?.reviews ?? []) as any[]) {
    const id = typeof r?.reviewId === 'string' ? r.reviewId : '';
    const rating = STARS[String(r?.starRating)] ?? 0;
    const createdAt = typeof r?.createTime === 'string' ? r.createTime : '';
    if (!/^[\w-]{5,200}$/.test(id) || !rating || !createdAt || Number.isNaN(Date.parse(createdAt))) continue;
    out.push({
      id, rating, createdAt,
      reviewer: r?.reviewer?.isAnonymous ? null : (typeof r?.reviewer?.displayName === 'string' ? r.reviewer.displayName : null),
      hasReply: !!(r?.reviewReply && typeof r.reviewReply.comment === 'string' && r.reviewReply.comment.trim()),
      text: typeof r?.comment === 'string' ? r.comment.slice(0, 1500) : '',
      ...(typeof r?.reviewReply?.comment === 'string' && r.reviewReply.comment.trim() ? { reply: r.reviewReply.comment.slice(0, 4100) } : {}),
    });
  }
  return out;
}

const ACCOUNT_RE = /^accounts\/[\w-]+$/;
const LOCATION_RE = /^locations\/[\w-]+$/;

/** Newest 50 reviews of a location. Fetched live; the caller keeps only what it needs. */
export async function listReviews(access: string, account: string, location: string, f: Fetch = fetch): Promise<GbpReview[]> {
  if (!ACCOUNT_RE.test(account) || !LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  const body = await getJson(`https://mybusiness.googleapis.com/v4/${account}/${location}/reviews?pageSize=50&orderBy=updateTime%20desc`, access, f, 'reviews');
  return parseReviews(body);
}

/**
 * Reviews page after page (50 each, newest update first) until a page ends with a review last updated
 * before `since`, or after `maxPages`. Used by the one-time catch-up on old reviews (README part 164).
 */
export async function listReviewsPaged(access: string, account: string, location: string, since: Date, maxPages = 10, f: Fetch = fetch): Promise<GbpReview[]> {
  if (!ACCOUNT_RE.test(account) || !LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  const out: GbpReview[] = [];
  let token = '';
  for (let i = 0; i < maxPages; i++) {
    const body = await getJson(`https://mybusiness.googleapis.com/v4/${account}/${location}/reviews?pageSize=50&orderBy=updateTime%20desc${token ? `&pageToken=${encodeURIComponent(token)}` : ''}`, access, f, 'reviews');
    out.push(...parseReviews(body));
    const last = ((body?.reviews ?? []) as { updateTime?: unknown }[]).at(-1)?.updateTime;
    token = typeof body?.nextPageToken === 'string' ? body.nextPageToken : '';
    if (!token || (typeof last === 'string' && Date.parse(last) < since.getTime())) break;
  }
  return out;
}

/**
 * The overall rating and review count of the listing (`averageRating`, `totalReviewCount` on the v4
 * reviews.list answer), or null when Google sent no usable numbers.
 */
export function parseReviewSummary(resp: any): { average: number; total: number } | null {
  const average = Number(resp?.averageRating), total = Number(resp?.totalReviewCount);
  if (!Number.isFinite(average) || !Number.isInteger(total) || average < 1 || average > 5 || total < 0) return null;
  return { average, total };
}

/** Newest 50 reviews of a location with the listing's overall rating and count (the landing page's reviews, README part 143). */
export async function listReviewsWithSummary(access: string, account: string, location: string, f: Fetch = fetch): Promise<{ reviews: GbpReview[]; summary: { average: number; total: number } | null }> {
  if (!ACCOUNT_RE.test(account) || !LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  const body = await getJson(`https://mybusiness.googleapis.com/v4/${account}/${location}/reviews?pageSize=50&orderBy=updateTime%20desc`, access, f, 'reviews');
  return { reviews: parseReviews(body), summary: parseReviewSummary(body) };
}

/** Publishes (or replaces) the owner's reply to one review. Called only after the owner approved the text. */
export async function postReply(access: string, account: string, location: string, reviewId: string, comment: string, f: Fetch = fetch): Promise<void> {
  if (!ACCOUNT_RE.test(account) || !LOCATION_RE.test(location) || !/^[\w-]{5,200}$/.test(reviewId)) throw new GbpError('google', 'bad_location');
  const r = await f(`https://mybusiness.googleapis.com/v4/${account}/${location}/reviews/${reviewId}/reply`, {
    method: 'PUT', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' }, body: JSON.stringify({ comment }),
  });
  if (r.status === 401) throw new GbpError('revoked');
  if (!r.ok) {
    const body = (await r.json().catch(() => ({}))) as Record<string, any>;
    throw new GbpError('google', `reply:http_${r.status}${body?.error?.status ? ':' + body.error.status : ''}`);
  }
}

// ── Location details (Business Information API v1) ──
// The full profile of ONE location: what the customer wrote in their Google card. Parsed by
// businessTruth.ts. UNVERIFIED against live Google for every field: covered by tests with fake responses.
export const LOCATION_DETAIL_MASK = 'name,title,phoneNumbers,categories,storefrontAddress,websiteUri,regularHours,specialHours,serviceArea,profile,serviceItems,metadata,openInfo';

export async function fetchLocationDetail(access: string, location: string, f: Fetch = fetch): Promise<Record<string, any>> {
  if (!LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  return getJson(`https://mybusinessbusinessinformation.googleapis.com/v1/${location}?readMask=${LOCATION_DETAIL_MASK}`, access, f, 'location');
}

// ── Local posts (My Business API v4: the only API that publishes posts to a profile) ──
export const MAX_POST_LEN = 1500;
export type PostCta = 'CALL' | 'LEARN_MORE';
export interface NewLocalPost { summary: string; cta?: PostCta | null; url?: string | null }

/** The request body Google expects. A CALL button uses the profile's phone and must carry no url. */
export function localPostBody(p: NewLocalPost): Record<string, unknown> {
  const body: Record<string, unknown> = { languageCode: 'he', topicType: 'STANDARD', summary: p.summary };
  if (p.cta === 'CALL') body.callToAction = { actionType: 'CALL' };
  else if (p.cta === 'LEARN_MORE' && p.url && /^https:\/\/[^\s]+$/.test(p.url)) body.callToAction = { actionType: 'LEARN_MORE', url: p.url };
  return body;
}

/**
 * Publishes one post. Returns Google's resource name (accounts/…/locations/…/localPosts/…) and
 * state. Called only for an account whose owner approved automatic posts, or pressed "publish".
 */
export async function createLocalPost(access: string, account: string, location: string, p: NewLocalPost, f: Fetch = fetch): Promise<{ name: string | null; state: string | null }> {
  if (!ACCOUNT_RE.test(account) || !LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  const summary = p.summary.trim();
  if (summary.length < 20 || summary.length > MAX_POST_LEN) throw new GbpError('google', 'bad_post_text');
  const r = await f(`https://mybusiness.googleapis.com/v4/${account}/${location}/localPosts`, {
    method: 'POST', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' }, body: JSON.stringify(localPostBody({ ...p, summary })),
  });
  const body = (await r.json().catch(() => ({}))) as Record<string, any>;
  if (r.status === 401) throw new GbpError('revoked');
  if (!r.ok) throw new GbpError('google', `post:http_${r.status}${body?.error?.status ? ':' + body.error.status : ''}`);
  return { name: typeof body.name === 'string' ? body.name : null, state: typeof body.state === 'string' ? body.state : null };
}

// ── Updating a location (Business Information API v1) ──
// Sources: https://developers.google.com/my-business/reference/businessinformation/rest/v1/locations/patch
//          https://developers.google.com/my-business/content/limits (10 edits per minute per profile)
/**
 * The only fields we ever write to a customer's listing through locations.patch (docs/gbp-sync-spec.md,
 * phases 1 and A; the yes/no attributes have their own call, patchAttributes). Identity
 * fields (title, storefrontAddress, categories, openInfo) are deliberately absent: changing them can
 * send a listing to re-verification or suspension. Anything else in a mask is refused here.
 * (Additional categories only, after the owner approved each one, go through patchAdditionalCategories.)
 */
export const WRITABLE_MASKS = ['profile.description', 'serviceItems', 'websiteUri', 'phoneNumbers', 'regularHours', 'specialHours', 'serviceArea'] as const;
export type WritableMask = (typeof WRITABLE_MASKS)[number];

/** Google refused the content itself (HTTP 400): the message is Google's, shown to the customer. */
export class GbpRejected extends Error {
  constructor(public readonly googleMessage: string) { super('google_rejected'); }
}
/** Still 429 after the retries. */
export class GbpQuota extends Error { constructor() { super('quota'); } }

export interface RetryOpts { tries?: number; sleep?: (ms: number) => Promise<void>; random?: () => number }
const realSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * One request with up to `tries` attempts on HTTP 429 (Google allows 10 edits per minute per
 * profile), waiting 1s, 2s… plus random jitter. Any other status is returned as is.
 */
export async function withQuotaRetry(call: () => Promise<Response>, o: RetryOpts = {}): Promise<Response> {
  const tries = o.tries ?? 3, sleep = o.sleep ?? realSleep, random = o.random ?? Math.random;
  let r = await call();
  for (let i = 1; i < tries && r.status === 429; i++) {
    await sleep(1000 * 2 ** (i - 1) + Math.floor(random() * 750));
    r = await call();
  }
  return r;
}

async function googleError(r: Response, step: string): Promise<never> {
  const b = (await r.json().catch(() => ({}))) as Record<string, any>;
  if (r.status === 401) throw new GbpError('revoked');
  if (r.status === 429) throw new GbpQuota();
  const base = typeof b?.error?.message === 'string' ? b.error.message.replace(/\s+/g, ' ') : '';
  // Google puts the real reason in details (fieldViolations / ErrorInfo); "invalid argument" alone helps nobody.
  const why: string[] = [];
  for (const d of (Array.isArray(b?.error?.details) ? b.error.details : []) as any[]) {
    for (const v of (Array.isArray(d?.fieldViolations) ? d.fieldViolations : [])) {
      const t = [v?.field, v?.description].filter((x) => typeof x === 'string' && x).join(': ');
      if (t) why.push(t);
    }
    if (typeof d?.reason === 'string' && d.reason) why.push(d.reason);
  }
  const msg = [base, ...why].filter(Boolean).join(' | ').slice(0, 300);
  if (r.status === 400) console.warn(`[gbp] ${step} rejected: ${msg}`);
  // 400 = Google refused the value (bad phone, link in description…): the customer can fix it.
  if (r.status === 400) throw new GbpRejected(msg || 'Google refused the change');
  throw new GbpError('google', `${step}:http_${r.status}${b?.error?.status ? ':' + b.error.status : ''}`);
}

/**
 * PATCHes the customer's listing, only for the fields in WRITABLE_MASKS. With `validateOnly` Google
 * checks the change and saves nothing. Retries 429 (withQuotaRetry). UNVERIFIED against live Google.
 */
export async function patchLocation(access: string, location: string, body: Record<string, unknown>, mask: string[], f: Fetch = fetch, opts: { validateOnly?: boolean } & RetryOpts = {}): Promise<void> {
  if (!LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  if (!mask.length || mask.some((m) => !(WRITABLE_MASKS as readonly string[]).includes(m))) throw new GbpError('google', 'bad_mask');
  const q = `updateMask=${mask.join(',')}${opts.validateOnly ? '&validateOnly=true' : ''}`;
  const r = await withQuotaRetry(() => f(`https://mybusinessbusinessinformation.googleapis.com/v1/${location}?${q}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), opts);
  if (!r.ok) await googleError(r, 'patch');
}

/**
 * Which fields differ between what Google shows and what the owner set (`diffMask`), and which are
 * still being reviewed by Google (`pendingMask`). Source:
 * https://developers.google.com/my-business/content/accept-or-reject-updates
 */
export async function getGoogleUpdated(access: string, location: string, f: Fetch = fetch, o: RetryOpts = {}): Promise<{ diffMask: string[]; pendingMask: string[] }> {
  if (!LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  const r = await withQuotaRetry(() => f(`https://mybusinessbusinessinformation.googleapis.com/v1/${location}:getGoogleUpdated?readMask=${WRITABLE_MASKS.join(',')}`, { headers: { authorization: `Bearer ${access}` } }), o);
  if (!r.ok) await googleError(r, 'updated');
  const b = (await r.json().catch(() => ({}))) as Record<string, any>;
  const split = (v: unknown) => (typeof v === 'string' && v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
  return { diffMask: split(b.diffMask), pendingMask: split(b.pendingMask) };
}

// ── Attributes (Business Information API v1): yes/no only ──
// Sources: https://developers.google.com/my-business/reference/businessinformation/rest/v1/attributes/list
//          https://developers.google.com/my-business/reference/businessinformation/rest/v1/locations/getAttributes
//          https://developers.google.com/my-business/reference/businessinformation/rest/v1/locations/updateAttributes
// UNVERIFIED against live Google: covered by tests with fake responses.
const CATEGORY_RE = /^categories\/[\w:.-]{2,100}$/;

/** What the listing has set: `locations/{id}/attributes` (raw; parsed by gbpAttributes.parseAttributes). */
export async function fetchAttributes(access: string, location: string, f: Fetch = fetch): Promise<Record<string, any>> {
  if (!LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  return getJson(`https://mybusinessbusinessinformation.googleapis.com/v1/${location}/attributes`, access, f, 'attributes');
}

/**
 * What exists for a category, with display names in Hebrew (Google falls back to English where a
 * name has no Hebrew version). Up to 3 pages of 200. Raw `attributeMetadata` items.
 */
export async function listAttributeMetadata(access: string, category: string, f: Fetch = fetch, region = 'IL', language = 'he'): Promise<Record<string, any>[]> {
  if (!CATEGORY_RE.test(category)) throw new GbpError('google', 'bad_category');
  const out: Record<string, any>[] = [];
  let token = '';
  for (let page = 0; page < 3; page++) {
    const q = new URLSearchParams({ categoryName: category, regionCode: region, languageCode: language, pageSize: '200' });
    if (token) q.set('pageToken', token);
    const body = await getJson(`https://mybusinessbusinessinformation.googleapis.com/v1/attributes?${q.toString()}`, access, f, 'attributes_list');
    out.push(...((Array.isArray(body.attributeMetadata) ? body.attributeMetadata : []) as Record<string, any>[]));
    token = typeof body.nextPageToken === 'string' ? body.nextPageToken : '';
    if (!token) break;
  }
  return out;
}

const ATTR_NAME_RE = /^attributes\/[A-Za-z0-9_.-]{2,100}$/;

/**
 * Sets yes/no attributes on the listing: `updateAttributes` with `attributeMask` naming exactly the
 * attributes sent. Only boolean values: anything else is refused here. There is no validateOnly for
 * this call, so the caller reads the listing back afterwards. Retries 429 (withQuotaRetry).
 */
export async function patchAttributes(access: string, location: string, names: string[], body: { attributes: { name: string; valueType: string; values: unknown[] }[] }, f: Fetch = fetch, opts: RetryOpts = {}): Promise<void> {
  if (!LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  const sent = body.attributes.map((a) => a.name);
  if (!names.length || names.length > 100 || names.some((n) => !ATTR_NAME_RE.test(n)) || sent.length !== names.length || sent.some((n, i) => n !== names[i])) throw new GbpError('google', 'bad_mask');
  if (body.attributes.some((a) => a.valueType !== 'BOOL' || a.values.length !== 1 || typeof a.values[0] !== 'boolean')) throw new GbpError('google', 'bad_attribute');
  const r = await withQuotaRetry(() => f(`https://mybusinessbusinessinformation.googleapis.com/v1/${location}/attributes?attributeMask=${names.map(encodeURIComponent).join(',')}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
    body: JSON.stringify({ name: `${location}/attributes`, attributes: body.attributes }),
  }), opts);
  if (!r.ok) await googleError(r, 'attributes_patch');
}

// ── Categories (Business Information API v1): additional categories only (README part 169) ──
// Sources: https://developers.google.com/my-business/reference/businessinformation/rest/v1/categories/batchGet
//          https://developers.google.com/my-business/reference/businessinformation/rest/v1/locations#Categories
// UNVERIFIED against live Google: covered by tests with fake responses.
const GCID_RE = /^categories\/gcid:[a-z0-9_]{2,80}$/;

/**
 * Hebrew display names for category ids, and the check that Google knows them: an id Google does not
 * return is not a valid category. Up to 50 ids per call (the screen needs ~20). Retries 429.
 * If Google refuses the batch (HTTP 400: usually one unknown id), each id is asked alone and the
 * unknown ones are dropped. No cost: the Business Profile APIs are free (quota only).
 */
export async function batchGetCategories(access: string, names: string[], f: Fetch = fetch, opts: RetryOpts & { region?: string; language?: string } = {}): Promise<{ name: string; displayName: string }[]> {
  const ids = [...new Set(names.filter((n) => GCID_RE.test(n)))].slice(0, 50);
  if (!ids.length) return [];
  const one = async (batch: string[]): Promise<{ name: string; displayName: string }[]> => {
    const q = new URLSearchParams({ languageCode: opts.language ?? 'he', regionCode: opts.region ?? 'IL', view: 'BASIC' });
    for (const n of batch) q.append('names', n);
    const r = await withQuotaRetry(() => f(`https://mybusinessbusinessinformation.googleapis.com/v1/categories:batchGet?${q.toString()}`, { headers: { authorization: `Bearer ${access}` } }), opts);
    if (!r.ok) await googleError(r, 'categories');
    const b = (await r.json().catch(() => ({}))) as Record<string, any>;
    return ((Array.isArray(b.categories) ? b.categories : []) as { name?: unknown; displayName?: unknown }[])
      .filter((c) => typeof c?.name === 'string' && GCID_RE.test(c.name) && typeof c.displayName === 'string' && c.displayName.trim())
      .map((c) => ({ name: c.name as string, displayName: (c.displayName as string).trim().slice(0, 80) }));
  };
  try { return await one(ids); } catch (e) {
    if (!(e instanceof GbpRejected) || ids.length === 1) throw e;
    const out: { name: string; displayName: string }[] = [];
    for (const id of ids) { try { out.push(...(await one([id]))); } catch (x) { if (!(x instanceof GbpRejected)) throw x; } }
    return out;
  }
}

/**
 * Sets the listing's ADDITIONAL categories to exactly `names` (the caller merged them with what the
 * listing has now). The mask is always `categories.additionalCategories` and the body carries no
 * primary category, so the primary can never change through this call. At most 9 (Google's limit).
 * With `validateOnly` Google checks and saves nothing. Retries 429 (withQuotaRetry), then GbpQuota.
 */
export async function patchAdditionalCategories(access: string, location: string, primary: string, names: string[], f: Fetch = fetch, opts: { validateOnly?: boolean } & RetryOpts = {}): Promise<void> {
  if (!LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  if (!GCID_RE.test(primary)) throw new GbpError('google', 'bad_category');
  if (names.length > 9 || names.some((n) => !GCID_RE.test(n) || n === primary) || new Set(names).size !== names.length) throw new GbpError('google', 'bad_category');
  // Google refuses the sub-mask categories.additionalCategories ("Request contains an invalid argument"):
  // the mask is `categories`, and the primary is sent back exactly as it was just read, so it never changes.
  const q = `updateMask=categories${opts.validateOnly ? '&validateOnly=true' : ''}`;
  const body = { categories: { primaryCategory: { name: primary }, additionalCategories: names.map((name) => ({ name })) } };
  const r = await withQuotaRetry(() => f(`https://mybusinessbusinessinformation.googleapis.com/v1/${location}?${q}`, {
    method: 'PATCH', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), opts);
  if (!r.ok) await googleError(r, 'categories_patch');
}

// ── Photos (My Business API v4 media: still the only photo API) ──
// Sources: https://developers.google.com/my-business/reference/rest/v4/accounts.locations.media
//          https://developers.google.com/my-business/content/upload-photos
export const PHOTO_CATEGORIES = ['COVER', 'PROFILE', 'EXTERIOR', 'INTERIOR', 'PRODUCT', 'AT_WORK', 'TEAMS', 'ADDITIONAL'] as const;
export type PhotoCategory = (typeof PHOTO_CATEGORIES)[number];
export interface GbpPhoto { id: string; url: string; thumbUrl: string; category: string; createdAt: string | null; state: 'live' | 'processing' }

const MEDIA_ID = /^[\w-]{4,200}$/;
const httpsOnly = (v: unknown): string => (typeof v === 'string' && /^https:\/\/[^\s"'<>]+$/.test(v) ? v : '');

export function parseMedia(resp: any): GbpPhoto[] {
  const out: GbpPhoto[] = [];
  for (const m of (resp?.mediaItems ?? []) as any[]) {
    const id = (typeof m?.name === 'string' ? /^accounts\/[\w-]+\/locations\/[\w-]+\/media\/([\w-]+)$/.exec(m.name)?.[1] : '') ?? '';
    if (!MEDIA_ID.test(id) || (m?.mediaFormat && m.mediaFormat !== 'PHOTO')) continue;
    const url = httpsOnly(m?.googleUrl), thumbUrl = httpsOnly(m?.thumbnailUrl) || url;
    out.push({
      id, url, thumbUrl, category: typeof m?.locationAssociation?.category === 'string' ? m.locationAssociation.category : 'ADDITIONAL',
      createdAt: typeof m?.createTime === 'string' ? m.createTime : null, state: url ? 'live' : 'processing',
    });
  }
  return out;
}

export async function listMedia(access: string, account: string, location: string, f: Fetch = fetch): Promise<GbpPhoto[]> {
  if (!ACCOUNT_RE.test(account) || !LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  return parseMedia(await getJson(`https://mybusiness.googleapis.com/v4/${account}/${location}/media?pageSize=100`, access, f, 'media'));
}

/** Adds a photo that Google fetches from `sourceUrl` (must be public). Returns Google's media id. */
export async function createMedia(access: string, account: string, location: string, sourceUrl: string, category: PhotoCategory, f: Fetch = fetch, o: RetryOpts = {}): Promise<string | null> {
  if (!ACCOUNT_RE.test(account) || !LOCATION_RE.test(location)) throw new GbpError('google', 'bad_location');
  if (!httpsOnly(sourceUrl) || !(PHOTO_CATEGORIES as readonly string[]).includes(category)) throw new GbpError('google', 'bad_media');
  const r = await withQuotaRetry(() => f(`https://mybusiness.googleapis.com/v4/${account}/${location}/media`, {
    method: 'POST', headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
    body: JSON.stringify({ mediaFormat: 'PHOTO', locationAssociation: { category }, sourceUrl }),
  }), o);
  if (!r.ok) await googleError(r, 'media');
  const b = (await r.json().catch(() => ({}))) as Record<string, any>;
  return typeof b.name === 'string' ? b.name.split('/').pop() ?? null : null;
}

export async function deleteMedia(access: string, account: string, location: string, id: string, f: Fetch = fetch, o: RetryOpts = {}): Promise<void> {
  if (!ACCOUNT_RE.test(account) || !LOCATION_RE.test(location) || !MEDIA_ID.test(id)) throw new GbpError('google', 'bad_location');
  const r = await withQuotaRetry(() => f(`https://mybusiness.googleapis.com/v4/${account}/${location}/media/${id}`, {
    method: 'DELETE', headers: { authorization: `Bearer ${access}` },
  }), o);
  if (!r.ok && r.status !== 404) await googleError(r, 'media_delete');
}
