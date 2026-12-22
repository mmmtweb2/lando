// Run: npx tsx scripts/test-gbp-discovery.ts
// "Connected, but no business" (README part 172): finding the customer's cards across every account the
// Google user reaches, with paging; what the dashboard is told in each state; the admin's overview.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'node:assert/strict';
import { supabase } from '../src/config/supabase';
import { GbpError, discoverLocations, listLocations, pickLocation } from '../src/services/gbpGoogle';
import * as gbp from '../src/controllers/gbp.controller';
import * as drafts from '../src/controllers/reviewDrafts.controller';
import { encryptToken } from '../src/services/gbpCrypto';
import { resetRunGuard, runDiagnosis } from '../src/services/gbpDiagnose.service';
import { clearLocationCache } from '../src/services/gbpLocationCache';
import { setReadRetryForTests } from '../src/services/gbpGoogle';
setReadRetryForTests({ sleep: async () => undefined }); // README part 180: 429 retries without waiting

const KEYHEX = 'cd'.repeat(32);
Object.assign(process.env, {
  GOOGLE_OAUTH_CLIENT_ID: '347917250920-a.apps.googleusercontent.com', GOOGLE_OAUTH_CLIENT_SECRET: 'GOCSPX-abc', GBP_TOKEN_ENCRYPTION_KEY: KEYHEX,
  PUBLIC_API_URL: 'https://api.pagey.co.il', GBP_CONNECT_ENABLED: 'true',
});

type Row = Record<string, any>;
const J = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
type Route = (url: string) => Response | null;
let calls: string[] = [];
const fake = (...routes: Route[]) => (async (u: string | URL | Request) => {
  const url = decodeURIComponent(String(u)); calls.push(url);
  for (const r of routes) { const x = r(url); if (x) return x; }
  throw new Error(`unexpected ${url}`);
}) as unknown as typeof fetch;
const TOKEN: Route = (u) => (u.includes('oauth2.googleapis.com/token') ? J(200, { access_token: 'AT-SECRET' }) : null);

// Google's answers for one Google user: a PERSONAL account with nothing, a LOCATION_GROUP with two pages of
// cards, an ORGANIZATION that refuses, and a second page of accounts with one more group.
const accountsPaged: Route = (u) => {
  if (!u.includes('mybusinessaccountmanagement.googleapis.com/v1/accounts')) return null;
  if (!u.includes('pageToken=')) return J(200, { accounts: [
    { name: 'accounts/1', accountName: 'Private Person', type: 'PERSONAL', role: 'PRIMARY_OWNER' },
    { name: 'accounts/2', type: 'LOCATION_GROUP', role: 'SITE_MANAGER' },
    { name: 'accounts/3', type: 'ORGANIZATION', role: 'MANAGER' },
  ], nextPageToken: 'ACC2' });
  return J(200, { accounts: [{ name: 'accounts/4', type: 'LOCATION_GROUP', role: 'OWNER' }, { name: 'accounts/2', type: 'LOCATION_GROUP' }] });
};
const locs = (map: Record<string, (u: string) => Response>): Route => (u) => {
  const m = /businessinformation\.googleapis\.com\/v1\/(accounts\/\d+)\/locations/.exec(u);
  return m ? (map[m[1]]?.(u) ?? J(200, {})) : null;
};
const multi = locs({
  'accounts/1': () => J(200, {}),
  'accounts/2': (u) => (u.includes('pageToken=L2')
    ? J(200, { locations: [{ name: 'locations/22', title: 'סניף צפון', metadata: { placeId: 'P22' } }] })
    : J(200, { locations: [{ name: 'locations/21', title: 'סניף מרכז', metadata: { placeId: 'P21' } }], nextPageToken: 'L2' })),
  'accounts/3': () => J(403, { error: { code: 403, status: 'PERMISSION_DENIED', message: 'The caller does not have permission' } }),
  'accounts/4': () => J(200, { locations: [{ name: 'locations/41', title: 'מספרה' }, { name: 'locations/21', title: 'סניף מרכז' }] }),
});

(async () => {
  // 1) every account (two pages), every page of locations, one refusing organization does not hide the rest
  calls = [];
  const d = await discoverLocations('AT', fake(accountsPaged, multi));
  assert.deepEqual(d.accounts.map((a) => `${a.name}:${a.type}`), ['accounts/1:PERSONAL', 'accounts/2:LOCATION_GROUP', 'accounts/3:ORGANIZATION', 'accounts/4:LOCATION_GROUP'], 'both pages of accounts, no duplicate');
  assert.deepEqual(d.locations.map((l) => `${l.name}@${l.account}`), ['locations/21@accounts/2', 'locations/22@accounts/2', 'locations/41@accounts/4'], 'second page of locations read; a card seen twice is kept once, with the first account');
  assert.deepEqual(d.perAccount, { 'accounts/1': 0, 'accounts/2': 2, 'accounts/3': 0, 'accounts/4': 2 });
  assert.equal(d.failed.length, 1); assert.equal(d.failed[0].type, 'ORGANIZATION'); assert.match(d.failed[0].error, /http_403/);
  assert.equal(d.truncated, false);
  assert.ok(calls.some((c) => c.includes('accounts?pageSize=20&pageToken=ACC2')), 'accounts are paged');
  assert.ok(calls.some((c) => c.includes('/accounts/2/locations?readMask=name,title,metadata&pageSize=100&pageToken=L2')), 'locations are paged');
  assert.ok(!JSON.stringify(d).includes('Private Person'), 'the personal account name is not kept');
  assert.deepEqual((await listLocations('AT', fake(accountsPaged, multi))).map((l) => l.name), ['locations/21', 'locations/22', 'locations/41']);

  // 2) more than the old limit of 5 accounts: the card in the 7th is found
  const seven: Route = (u) => (u.includes('/v1/accounts?') ? J(200, { accounts: Array.from({ length: 7 }, (_, i) => ({ name: `accounts/${i + 1}`, type: i ? 'LOCATION_GROUP' : 'PERSONAL' })) }) : null);
  const seventh = locs({ 'accounts/7': () => J(200, { locations: [{ name: 'locations/77', title: 'הכרטיס' }] }) });
  assert.deepEqual((await discoverLocations('AT', fake(seven, seventh))).locations.map((l) => l.name), ['locations/77']);

  // 3) page limits: stop, and say there may be more
  const endless: Route = (u) => (u.includes('/v1/accounts?') ? J(200, { accounts: [{ name: 'accounts/1' }], nextPageToken: 'more' }) : null);
  const t = await discoverLocations('AT', fake(endless, locs({ 'accounts/1': () => J(200, { locations: [{ name: 'locations/1' }], nextPageToken: 'x' }) })), { accountPages: 2, locationPages: 3 });
  assert.equal(t.truncated, true); assert.equal(t.accounts.length, 1); assert.equal(t.locations.length, 1);

  // 4) zero locations: an empty answer, not an error
  const z = await discoverLocations('AT', fake((u) => (u.includes('/v1/accounts?') ? J(200, { accounts: [{ name: 'accounts/1', type: 'PERSONAL' }] }) : null), locs({})));
  assert.deepEqual([z.accounts.length, z.locations.length, z.failed.length], [1, 0, 0]);
  const noAcc = await discoverLocations('AT', fake((u) => (u.includes('/v1/accounts?') ? J(200, {}) : null)));
  assert.deepEqual([noAcc.accounts.length, noAcc.locations.length], [0, 0]);

  // 5) a dead token or the project's quota is still an error (never "no businesses"); so is "every account refused"
  const oneAcc: Route = (u) => (u.includes('/v1/accounts?') ? J(200, { accounts: [{ name: 'accounts/1' }, { name: 'accounts/2' }] }) : null);
  await assert.rejects(discoverLocations('AT', fake(oneAcc, locs({ 'accounts/1': () => J(429, { error: { status: 'RESOURCE_EXHAUSTED' } }) }))), (e: unknown) => e instanceof GbpError && /http_429/.test(e.message));
  await assert.rejects(discoverLocations('AT', fake(oneAcc, locs({ 'accounts/2': () => J(401, {}) }))), (e: unknown) => e instanceof GbpError && e.code === 'revoked');
  const deny = () => J(403, { error: { status: 'PERMISSION_DENIED' } });
  await assert.rejects(discoverLocations('AT', fake(oneAcc, locs({ 'accounts/1': deny, 'accounts/2': deny }))), (e: unknown) => e instanceof GbpError && /http_403/.test(e.message));
  await assert.rejects(discoverLocations('AT', fake((u) => (u.includes('/v1/accounts?') ? J(403, { error: { status: 'PERMISSION_DENIED' } }) : null))), GbpError);

  // 6) chosen but missing: the saved card is not reachable any more
  const found = (await discoverLocations('AT', fake(accountsPaged, multi))).locations;
  assert.equal(pickLocation(found, 'locations/999', []), null, 'several cards, the saved one gone, no match: the customer chooses');
  assert.equal(pickLocation(found, 'locations/999', ['P22'])!.name, 'locations/22', 'a saved business with the same place id is chosen again');

  // 7) what the dashboard is told: GET /api/seo/gbp/stats in each state
  const conns: Row[] = [];
  let businesses: Row[] = [];
  (supabase as any).from = (table: string) => {
    const f: Array<(r: Row) => boolean> = []; let op = 'select'; let patch: Row = {};
    const run = (): any => {
      if (table === 'seo_businesses') return { data: businesses, error: null };
      if (op === 'update') { conns.filter((r) => f.every((fn) => fn(r))).forEach((r) => Object.assign(r, patch)); return { data: null, error: null }; }
      return { data: conns.find((r) => f.every((fn) => fn(r))) ?? null, error: null };
    };
    const q: any = {
      select: () => q, order: () => q, not: () => q, limit: () => q, in: () => q,
      update: (p: Row) => { op = 'update'; patch = p; return q; },
      eq: (k: string, v: unknown) => { f.push((r) => r[k] === v); return q; },
      maybeSingle: () => Promise.resolve(run()),
      then: (ok: any) => ok(run()),
    };
    return q;
  };
  conns.push({ email: 'a@x.co', refresh_token_enc: encryptToken('RT-SECRET', Buffer.from(KEYHEX, 'hex')), location_name: null, status: 'active', last_error: null });
  const res = () => { const r: any = { code: 200, body: null }; r.status = (c: number) => { r.code = c; return r; }; r.json = (b: any) => { r.body = b; return r; }; return r; };
  const req = (extra: Row = {}): any => ({ authEmail: 'a@x.co', query: {}, body: {}, ...extra });
  const g = globalThis as any;
  const logs: string[] = []; const log = console.log; console.log = (...a: unknown[]) => { logs.push(a.map(String).join(' ')); };

  // 7a) zero locations
  clearLocationCache(); g.fetch = fake(TOKEN, (u) => (u.includes('/v1/accounts?') ? J(200, { accounts: [{ name: 'accounts/1', type: 'PERSONAL' }] }) : null), locs({}));
  let r = res(); await gbp.stats(req(), r);
  assert.equal(r.code, 200);
  assert.deepEqual(r.body, { needsChoice: true, locations: [], noLocations: true, chosenMissing: false, accounts: 1 });
  assert.equal(conns[0].last_error, 'discovery: no locations (accounts=1)', 'the admin sees what was found');
  r = res(); await gbp.status(req(), r);
  assert.deepEqual(r.body, { enabled: true, connected: true, needsReconnect: false, hasLocation: false }, '"connected" now says there is no business');

  // 7b) several, none chosen: a picker with all of them
  clearLocationCache(); g.fetch = fake(TOKEN, accountsPaged, multi);
  r = res(); await gbp.stats(req(), r);
  assert.equal(r.body.needsChoice, true); assert.equal(r.body.noLocations, false); assert.equal(r.body.chosenMissing, false);
  assert.deepEqual(r.body.locations.map((l: Row) => l.title), ['סניף מרכז', 'סניף צפון', 'מספרה']);
  assert.match(conns[0].last_error, /^discovery: waiting for the customer to choose \(locations=3\)/);

  // 7c) the choice is saved, and the next look shows its numbers (and the list, to choose again)
  r = res(); await gbp.chooseLocation(req({ body: { location: 'locations/41' } }), r);
  assert.deepEqual(r.body, { ok: true, needsApproval: false }); assert.equal(conns[0].location_name, 'locations/41'); assert.equal(conns[0].last_error, null, 'a choice clears the note');
  clearLocationCache(); g.fetch = fake(TOKEN, accountsPaged, multi, (u) => (u.includes('businessprofileperformance') ? J(200, {}) : null));
  r = res(); await gbp.stats(req(), r);
  assert.equal(r.body.location.name, 'locations/41'); assert.equal(r.body.locations.length, 3, '"בחירת העסק מחדש" has the list');
  r = res(); await gbp.status(req(), r); assert.equal(r.body.hasLocation, true);

  // 7d) chosen but missing: the card was removed from this Google user
  conns[0].location_name = 'locations/999';
  clearLocationCache(); g.fetch = fake(TOKEN, accountsPaged, multi);
  r = res(); await gbp.stats(req(), r);
  assert.equal(r.body.needsChoice, true); assert.equal(r.body.chosenMissing, true); assert.equal(r.body.locations.length, 3);
  assert.match(conns[0].last_error, /chosen location not found/);

  // 7e) a needs_reconnect reason is never replaced by a discovery note
  conns[0].last_error = 'revoked'; conns[0].status = 'needs_reconnect';
  r = res(); await gbp.stats(req(), r);
  assert.equal(conns[0].last_error, 'revoked');
  conns[0].status = 'active'; conns[0].last_error = null;

  // 7f) "חיבור עם חשבון גוגל אחר": Google's account chooser first; same scope as always
  r = res(); r.cookie = () => r; await gbp.start(req({ query: { switch: '1' } }), r);
  const sw = new URL(r.body.url);
  assert.equal(sw.searchParams.get('prompt'), 'select_account consent'); assert.equal(sw.searchParams.get('scope'), 'https://www.googleapis.com/auth/business.manage');
  r = res(); r.cookie = () => r; await gbp.start(req(), r);
  assert.equal(new URL(r.body.url).searchParams.get('prompt'), 'consent', 'the normal button is unchanged');

  // 8) the old-review catch-up says why it has nothing, instead of hiding
  conns[0].location_name = null;
  clearLocationCache(); g.fetch = fake(TOKEN, accountsPaged, multi);
  r = res(); await drafts.getCatchup(req(), r);
  assert.deepEqual(r.body, { available: false, count: 0, old: 0, reason: 'no_location' });
  conns[0].location_name = 'locations/999';
  r = res(); await drafts.getCatchup(req(), r);
  assert.equal(r.body.reason, 'location_missing');

  // 9) logs: counts only (no token, no email, no account names)
  const disc = logs.filter((l) => l.startsWith('[GBP] discovery'));
  assert.ok(disc.length > 0);
  assert.ok(disc.every((l) => !/AT-SECRET|RT-SECRET|a@x\.co|accounts\/\d|Private Person/.test(l)), 'discovery logs carry no secrets or personal data');
  assert.ok(disc.some((l) => l.includes('"byType":{"PERSONAL":1,"LOCATION_GROUP":2,"ORGANIZATION":1}') && l.includes('"failedAccounts":1')));
  console.log = log;

  // 10) the admin diagnosis: counts, chosen location, found or not, the last note
  conns[0].location_name = 'locations/999'; conns[0].last_error = 'discovery: chosen location not found (locations=3)'; conns[0].connected_at = '2026-12-01T10:00:00Z';
  resetRunGuard();
  const diag = await runDiagnosis('a@x.co', fake(TOKEN, accountsPaged, multi,
    (u) => (/locations\/21\?readMask/.test(u) || u.includes('businessprofileperformance') || u.includes('mybusiness.googleapis.com/v4') ? J(200, {}) : null)));
  assert.equal(diag.verdict, 'chosen_missing');
  assert.deepEqual({ ...diag.overview, accountTypes: diag.overview.accountTypes.length }, {
    status: 'active', connectedAt: '2026-12-01T10:00:00Z', lastError: 'discovery: chosen location not found (locations=3)',
    accounts: 4, accountTypes: 4, failedAccounts: 1, locations: 3, locationTitles: ['סניף מרכז', 'סניף צפון', 'מספרה'],
    chosen: 'locations/999', chosenTitle: null, chosenFound: false,
  });
  assert.equal(diag.steps.find((s) => s.key === 'locations')!.detail, '3 מיקומים (לפי חשבון: PERSONAL: 0, LOCATION_GROUP: 2, ORGANIZATION: נכשל 403, LOCATION_GROUP: 2)');
  assert.ok(!JSON.stringify(diag).includes('AT-SECRET') && !JSON.stringify(diag).includes('RT-SECRET'));
  conns[0].location_name = null;
  resetRunGuard();
  const diag2 = await runDiagnosis('a@x.co', fake(TOKEN, accountsPaged, multi,
    (u) => (/locations\/21\?readMask/.test(u) || u.includes('businessprofileperformance') || u.includes('mybusiness.googleapis.com/v4') ? J(200, {}) : null)));
  assert.equal(diag2.verdict, 'no_choice'); assert.equal(diag2.overview.chosen, null);
  console.log('gbp discovery checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
