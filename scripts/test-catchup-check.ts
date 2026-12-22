// README part 180: "לא הצלחנו לבדוק ביקורות ישנות". The shared location-discovery cache (one Google walk
// for concurrent callers, 10 minutes, dropped on a new connection or location), reads that retry Google's
// 429 within a small budget, and the catch-up check that shows its last good answer instead of failing.
// No network, no database.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'node:assert/strict';
import { type Discovery, GbpError, type GbpReview, listReviewsPaged, readWithRetry, retryAfterMs, setReadRetryForTests } from '../src/services/gbpGoogle';
import { LOCATION_CACHE_TTL_MS, cachedDiscovery, cachedLocations, clearLocationCache, forgetLocations } from '../src/services/gbpLocationCache';
import { type CatchupDeps, STALE_OK_MS, catchupStatus, clearCatchupStatus } from '../src/services/reviewCatchup.service';
import { CATCHUP } from '../client/src/dashboard/v3/autopilotCopy';
import { loadCatchupStatus } from '../client/src/dashboard/v3/autopilot/catchupStatus';

const disc = (n: string): Discovery => ({ accounts: [], locations: [{ name: `locations/${n}`, title: n, placeId: null, account: 'accounts/1' }], perAccount: {}, failed: [], truncated: false });
const tick = () => new Promise((r) => setTimeout(r, 0));

(async () => {
  // ── 1. concurrent callers share one discovery ──
  clearLocationCache();
  let loads = 0;
  let release!: (d: Discovery) => void;
  const load = (_a: string) => { loads++; return new Promise<Discovery>((r) => { release = r; }); };
  let t = 1_000;
  const now = () => t;
  const p = [cachedLocations('A@x.co', 'tok1', { load, now }), cachedLocations('a@x.co', 'tok2', { load, now }), cachedDiscovery('a@x.co', 'tok3', { load, now })];
  await tick();
  assert.equal(loads, 1, 'three parallel calls (the reviews area opening) walk Google once');
  release(disc('1'));
  const [l1, l2, d3] = await Promise.all(p);
  assert.equal(l1[0].name, 'locations/1'); assert.equal(l2[0].name, 'locations/1'); assert.equal(d3.locations[0].name, 'locations/1');

  // ── 2. kept for 10 minutes per owner, then asked again ──
  t += LOCATION_CACHE_TTL_MS - 1;
  await cachedLocations('a@x.co', 'tok4', { load, now });
  assert.equal(loads, 1, 'fresh: from the cache, whatever the access token');
  t += 2;
  const again = cachedLocations('a@x.co', 'tok5', { load, now });
  await tick(); assert.equal(loads, 2, 'expired: Google again');
  release(disc('2')); assert.equal((await again)[0].name, 'locations/2');

  // another owner has their own entry
  const other = cachedLocations('b@x.co', 'tok', { load, now });
  await tick(); assert.equal(loads, 3); release(disc('9')); assert.equal((await other)[0].name, 'locations/9');

  // ── 3. a failure is shared by the callers waiting on it, and never kept ──
  clearLocationCache(); loads = 0;
  let fail!: (e: Error) => void;
  const failing = (_a: string) => { loads++; return new Promise<Discovery>((_r, j) => { fail = j; }); };
  const f1 = cachedLocations('c@x.co', 't', { load: failing, now }), f2 = cachedLocations('c@x.co', 't', { load: failing, now });
  await tick(); assert.equal(loads, 1);
  fail(new GbpError('google', 'accounts:http_429:RESOURCE_EXHAUSTED'));
  await assert.rejects(f1, /http_429/); await assert.rejects(f2, /http_429/);
  const ok = cachedLocations('c@x.co', 't', { load, now });
  await tick(); assert.equal(loads, 2, 'the next call tries Google again'); release(disc('3')); await ok;

  // ── 4. a new connection or a new location drops the entry; a walk that started before is not stored ──
  forgetLocations('c@x.co');
  const fresh = cachedLocations('c@x.co', 't', { load, now });
  await tick(); assert.equal(loads, 3, 'forgotten: asked again');
  forgetLocations('c@x.co');            // the owner reconnected while that walk was running
  release(disc('old'));
  assert.equal((await fresh)[0].name, 'locations/old', 'the caller still gets its answer');
  const after = cachedLocations('c@x.co', 't', { load, now });
  await tick(); assert.equal(loads, 4, 'but it was not kept for the new connection'); release(disc('new'));
  assert.equal((await after)[0].name, 'locations/new');

  // ── 5. reads retry 429 within ~3 seconds, honouring Retry-After ──
  assert.equal(retryAfterMs('2'), 2000); assert.equal(retryAfterMs(null), null); assert.equal(retryAfterMs('soon'), null);
  assert.equal(retryAfterMs(new Date(10_000).toUTCString(), 9_000), 1000);
  const R = (s: number, h: Record<string, string> = {}) => new Response(JSON.stringify(s === 200 ? { reviews: [] } : { error: { status: 'RESOURCE_EXHAUSTED' } }), { status: s, headers: h });
  const slept: number[] = [];
  const sleep = async (ms: number) => { slept.push(ms); };
  let n = 0;
  let r = await readWithRetry(async () => (++n < 3 ? R(429) : R(200)), { sleep, random: () => 0 });
  assert.equal(r.status, 200); assert.equal(n, 3, 'two retries'); assert.deepEqual(slept, [400, 800]);
  n = 0; slept.length = 0;
  r = await readWithRetry(async () => { n++; return R(429); }, { sleep, random: () => 0 });
  assert.equal(r.status, 429); assert.equal(n, 3, 'at most 2 retries, then the 429 goes up');
  n = 0; slept.length = 0;
  r = await readWithRetry(async () => (++n < 2 ? R(429, { 'retry-after': '1' }) : R(200)), { sleep });
  assert.equal(r.status, 200); assert.deepEqual(slept, [1000], "Google's Retry-After");
  n = 0; slept.length = 0;
  r = await readWithRetry(async () => { n++; return R(429, { 'retry-after': '30' }); }, { sleep });
  assert.equal(n, 1, 'a wait past the budget is not made'); assert.deepEqual(slept, []);
  n = 0; slept.length = 0;
  r = await readWithRetry(async () => { n++; return R(500); }, { sleep });
  assert.equal(n, 1, 'only 429 is retried');

  // listReviewsPaged: one page answered 429 once, then the paging goes on
  setReadRetryForTests({ sleep: async () => undefined });
  let calls = 0;
  const page = (token: string | null) => ({ reviews: [{ reviewId: `rev-${calls}aaaa`, starRating: 'FIVE', createTime: '2026-12-01T00:00:00Z', updateTime: '2026-12-01T00:00:00Z' }], ...(token ? { nextPageToken: token } : {}) });
  const fetchPaged = (async (u: string | URL | Request) => {
    calls++;
    if (calls === 2) return R(429);
    return new Response(JSON.stringify(String(u).includes('pageToken') ? page(null) : page('p2')), { status: 200 });
  }) as unknown as typeof fetch;
  const all = await listReviewsPaged('AT', 'accounts/1', 'locations/1', new Date('2026-01-01'), 10, fetchPaged);
  assert.equal(all.length, 2, 'both pages read'); assert.equal(calls, 3, 'the second page was retried once');
  setReadRetryForTests({});

  // ── 6. catchupStatus: the last good answer (up to 24h) instead of a failure ──
  clearCatchupStatus();
  const now0 = new Date('2026-12-22T10:00:00Z');
  const oldReview: GbpReview = { id: 'rev-old01', rating: 5, createdAt: '2026-06-01T00:00:00Z', reviewer: 'דנה', hasReply: false, text: '' };
  let broken = false;
  let reads = 0;
  const deps: CatchupDeps = {
    async reviews() { reads++; if (broken) throw new GbpError('google', 'reviews:http_429:RESOURCE_EXHAUSTED'); return { reviews: [oldReview], location: 'locations/1', business: 'עסק', services: [] }; },
    async handled() { return new Set(); },
    async write() { return null; },
    async claim() { return true; },
    log: async () => undefined,
  } as unknown as CatchupDeps;
  assert.deepEqual(await catchupStatus('s@x.co', now0, deps), { count: 1, old: 1 });
  broken = true;
  const warns: string[] = []; const warn = console.warn; console.warn = (...a: unknown[]) => { warns.push(a.map(String).join(' ')); };
  const later = new Date(now0.getTime() + 11 * 60_000); // past the 10-minute status cache
  assert.deepEqual(await catchupStatus('s@x.co', later, deps), { count: 1, old: 1 }, 'Google failed: the last good answer');
  assert.equal(reads, 2, 'Google was asked');
  assert.match(warns.join('\n'), /\[REVIEW-CATCHUP\].*google reviews:http_429/, 'the real reason is logged');
  console.warn = warn;
  await assert.rejects(catchupStatus('s@x.co', new Date(now0.getTime() + STALE_OK_MS + 60_000), deps), /http_429/, 'older than a day: the failure is said');
  await assert.rejects(catchupStatus('new@x.co', later, deps), /http_429/, 'no good answer yet: the failure is said');

  // ── 7. the wording (README part 174: said, not hidden) ──
  assert.equal(CATCHUP.loadFailed, 'לא הצלחנו לבדוק עכשיו אם יש ביקורות ישנות בלי תשובה. זה בדרך כלל זמני.');

  // ── 8. the screen retries once, quietly, before the warning ──
  const J = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s });
  const waits: number[] = [];
  const fsleep = async (ms: number) => { waits.push(ms); };
  let hits = 0;
  let st = await loadCatchupStatus(async () => (++hits === 1 ? J({ available: false, count: 0, old: 0, failed: true }) : J({ available: true, count: 3, old: 2 })), () => true, 4000, fsleep);
  assert.deepEqual(st, { available: true, count: 3, old: 2 }); assert.equal(hits, 2); assert.deepEqual(waits, [4000]);
  hits = 0;
  st = await loadCatchupStatus(async () => { hits++; return J({}, 500); }, () => true, 4000, fsleep);
  assert.equal(st.failed, true, 'two failures: the warning'); assert.equal(hits, 2);
  hits = 0;
  st = await loadCatchupStatus(async () => { hits++; throw new Error('offline'); }, () => false, 4000, fsleep);
  assert.equal(hits, 1, 'screen closed: no retry');
  hits = 0;
  st = await loadCatchupStatus(async () => { hits++; return J({ available: true, count: 0, old: 0 }); }, () => true, 4000, fsleep);
  assert.equal(hits, 1, 'a good answer: no retry');

  console.log('catch-up check: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
