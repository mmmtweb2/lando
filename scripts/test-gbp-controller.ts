// Run: npx ts-node --transpile-only scripts/test-gbp-controller.ts
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'node:assert/strict';
import { supabase } from '../src/config/supabase';
import * as gbp from '../src/controllers/gbp.controller';
import { signState, verifyState } from '../src/services/gbpCrypto';
import { gbpOAuthConfig } from '../src/config/gbp';
import { setReadRetryForTests } from '../src/services/gbpGoogle';
setReadRetryForTests({ sleep: async () => undefined }); // README part 180: 429 retries without waiting

const KEYHEX = 'cd'.repeat(32);
Object.assign(process.env, {
  GOOGLE_OAUTH_CLIENT_ID: 'a.apps.googleusercontent.com', GOOGLE_OAUTH_CLIENT_SECRET: 'GOCSPX-abc', GBP_TOKEN_ENCRYPTION_KEY: KEYHEX,
  PUBLIC_API_URL: 'https://api.pagey.co.il', GBP_CONNECT_ENABLED: 'true',
});

type Row = Record<string, any>;
const conns: Row[] = []; let businesses: Row[] = []; let missing = false;
const members: Row[] = []; const audits: Row[] = [];   // README part 181: team members connect Google too
(supabase as any).from = (table: string) => {
  const f: Array<(r: Row) => boolean> = []; let op = 'select'; let patch: Row = {};
  const run = (): any => {
    if (missing) return { data: null, error: { code: '42P01', message: 'relation does not exist' } };
    if (table === 'account_members') return { data: members.find((r) => f.every((fn) => fn(r))) ?? null, error: null };
    if (table === 'account_audit') { if (op === 'insert') audits.push(patch); return { data: null, error: null }; }
    if (table === 'seo_businesses') return { data: businesses, error: null };
    assert.equal(table, 'gbp_connections');
    if (op === 'upsert') { const i = conns.findIndex((r) => r.email === patch.email); if (i >= 0) conns[i] = { ...conns[i], ...patch }; else conns.push({ ...patch }); return { data: null, error: null }; }
    if (op === 'update') { conns.filter((r) => f.every((fn) => fn(r))).forEach((r) => Object.assign(r, patch)); return { data: null, error: null }; }
    if (op === 'delete') { for (let i = conns.length - 1; i >= 0; i--) if (f.every((fn) => fn(conns[i]))) conns.splice(i, 1); return { data: null, error: null }; }
    return { data: conns.find((r) => f.every((fn) => fn(r))) ?? null, error: null };
  };
  const q: any = {
    select: () => q, order: () => q,
    upsert: (p: Row) => { op = 'upsert'; patch = p; return q; },
    insert: (p: Row) => { op = 'insert'; patch = p; return q; },
    update: (p: Row) => { op = 'update'; patch = p; return q; },
    delete: () => { op = 'delete'; return q; },
    eq: (k: string, v: unknown) => { f.push((r) => r[k] === v); return q; },
    maybeSingle: () => Promise.resolve(run()),
    then: (ok: any) => ok(run()),
  };
  return q;
};
const res = () => {
  const r: any = { code: 200, body: null, redirected: null, cookies: {} as Row, cleared: [] as string[] };
  r.status = (c: number) => { r.code = c; return r; }; r.json = (b: any) => { r.body = b; return r; }; r.redirect = (u: string) => { r.redirected = u; return r; };
  r.cookie = (n: string, v: string, o: Row) => { r.cookies[n] = { v, ...o }; return r; };
  r.clearCookie = (n: string) => { r.cleared.push(n); return r; };
  return r;
};
const withCookie = (v: string, extra: Row = {}) => ({ cookies: { gbp_oauth_nonce: v }, ...extra });
const req = (email: string | undefined, extra: Row = {}): any => ({ authEmail: email, query: {}, body: {}, ...extra });

let google: (url: string, init?: any) => Response = () => new Response('{}', { status: 404 });
(globalThis as any).fetch = async (url: any, init?: any) => google(String(url), init);
const J = (s: number, b: unknown) => new Response(JSON.stringify(b), { status: s, headers: { 'content-type': 'application/json' } });
const cfg = gbpOAuthConfig()!;

(async () => {
  // off by default switch
  process.env.GBP_CONNECT_ENABLED = 'false';
  let r = res(); await gbp.status(req('a@x.co'), r); assert.deepEqual(r.body, { enabled: false, connected: false, needsReconnect: false });
  r = res(); await gbp.start(req('a@x.co'), r); assert.equal(r.code, 503);
  r = res(); await gbp.stats(req('a@x.co'), r); assert.equal(r.code, 503);
  process.env.GBP_CONNECT_ENABLED = 'true';

  // allow-list: only listed accounts are offered the feature while the Google app is in testing mode
  process.env.GBP_CONNECT_ALLOWED_EMAILS = 'Owner@x.co, other@x.co';
  r = res(); await gbp.status(req('a@x.co'), r); assert.equal(r.body.enabled, false, 'not on the list');
  r = res(); await gbp.start(req('a@x.co'), r); assert.equal(r.code, 503);
  r = res(); await gbp.stats(req('a@x.co'), r); assert.equal(r.code, 503);
  r = res(); await gbp.status(req('owner@x.co'), r); assert.equal(r.body.enabled, true, 'listed (case-insensitive)');
  r = res(); await gbp.start(req('owner@x.co'), r); assert.equal(r.code, 200);
  { const n = 'c'.repeat(48); r = res(); await gbp.callback(req(undefined, withCookie(n, { query: { code: 'C', state: signState('a@x.co', gbpOAuthConfig()!.stateKey, Date.now(), 600000, n) } })), r); assert.match(r.redirected, /gbp=error$/, 'state of an unlisted account is refused'); }
  delete process.env.GBP_CONNECT_ALLOWED_EMAILS;

  // auth required
  r = res(); await gbp.start(req(undefined), r); assert.equal(r.code, 401);
  r = res(); await gbp.stats(req(undefined), r); assert.equal(r.code, 401);

  // start -> consent url bound to the account
  r = res(); await gbp.start(req('a@x.co'), r);
  const u = new URL(r.body.url); assert.equal(u.hostname, 'accounts.google.com');
  const state = u.searchParams.get('state')!;
  // login-CSRF binding: start sets a short-lived httpOnly SameSite=Lax cookie scoped to the callback path
  const ck = r.cookies['gbp_oauth_nonce'];
  assert.ok(ck && /^[0-9a-f]{48}$/.test(ck.v), 'nonce cookie set at start');
  assert.equal(ck.httpOnly, true); assert.equal(ck.sameSite, 'lax'); assert.equal(ck.path, '/api/seo/gbp/oauth/callback'); assert.ok(ck.maxAge <= 10 * 60 * 1000);
  assert.ok(!state.includes(ck.v) && !Buffer.from(state.split('.')[0], 'base64url').toString().includes(ck.v), 'the cookie value itself is not in the URL');

  // callback: bad state / denied / missing code
  r = res(); await gbp.callback(req(undefined, withCookie(ck.v, { query: { code: 'C', state: 'bad' } })), r); assert.match(r.redirected, /gbp=error$/);
  r = res(); await gbp.callback(req(undefined, withCookie(ck.v, { query: { error: 'access_denied' } })), r); assert.match(r.redirected, /gbp=denied$/);
  r = res(); await gbp.callback(req(undefined, withCookie(ck.v, { query: { state } })), r); assert.match(r.redirected, /gbp=error$/);
  assert.equal(conns.length, 0);

  google = (url) => url.includes('oauth2.googleapis.com/token') ? J(200, { refresh_token: 'RT-SECRET', scope: 'https://www.googleapis.com/auth/business.manage' }) : J(404, {});

  // CSRF: a valid state arriving in a browser WITHOUT the cookie / with a foreign cookie / with an unbound state is refused
  r = res(); await gbp.callback(req(undefined, { query: { code: 'C', state } }), r);
  assert.match(r.redirected, /gbp=error$/, 'no cookie'); assert.deepEqual(r.cleared, ['gbp_oauth_nonce']);
  r = res(); await gbp.callback(req(undefined, withCookie('f'.repeat(48), { query: { code: 'C', state } })), r);
  assert.match(r.redirected, /gbp=error$/, 'another browser\'s nonce');
  r = res(); await gbp.callback(req(undefined, withCookie(ck.v, { query: { code: 'C', state: signState('a@x.co', cfg.stateKey) } })), r);
  assert.match(r.redirected, /gbp=error$/, 'state minted without a browser binding');
  assert.equal(conns.length, 0, 'none of the refused callbacks wrote anything');

  // callback ok: refresh token stored encrypted
  r = res(); await gbp.callback(req(undefined, withCookie(ck.v, { query: { code: 'C', state } })), r);
  assert.match(r.redirected, /gbp=ok$/); assert.deepEqual(r.cleared, ['gbp_oauth_nonce'], 'cookie cleared after use');
  // single use: replaying the very same callback (cookie + state) is refused
  r = res(); await gbp.callback(req(undefined, withCookie(ck.v, { query: { code: 'C', state } })), r);
  assert.match(r.redirected, /gbp=error$/, 'state redeemable once only');
  assert.equal(conns.length, 1); assert.equal(conns[0].email, 'a@x.co');
  assert.ok(!JSON.stringify(conns).includes('RT-SECRET'), 'token is not stored in clear');
  // another account's state cannot write for someone else
  const otherNonce = 'b'.repeat(48);
  const other = signState('b@x.co', cfg.stateKey, Date.now(), 600000, otherNonce);
  r = res(); await gbp.callback(req(undefined, withCookie(otherNonce, { query: { code: 'C', state: other } })), r); assert.equal(conns.length, 2); assert.equal(conns[1].email, 'b@x.co');
  conns.splice(1, 1);

  // ── README part 181: a team member connects the OWNER's listing ──
  {
    // start (as requireAuth leaves it for a member): authEmail = the account, actorEmail = the member
    r = res(); await gbp.start(req('owner@x.co', { actorEmail: 'helper@x.co', accountRole: 'editor' }), r);
    const mState = new URL(r.body.url).searchParams.get('state')!;
    const mNonce = r.cookies['gbp_oauth_nonce'].v;
    const p = verifyState(mState, cfg.stateKey)!;
    assert.equal(p.email, 'owner@x.co', 'the signed state names the account'); assert.equal(p.act, 'helper@x.co', '...and the member');
    // the state is signed: changing the account inside it breaks the signature
    const [body, mac] = mState.split('.');
    const forged = Buffer.from(JSON.stringify({ ...p, email: 'victim@x.co' })).toString('base64url');
    assert.equal(verifyState(`${forged}.${mac}`, cfg.stateKey), null, 'a forged account is refused');
    assert.ok(body);
    // an owner's own flow carries no act
    assert.equal(verifyState(signState('a@x.co', cfg.stateKey, Date.now(), 600000, 'n', 'a@x.co'), cfg.stateKey)!.act, undefined);
    // not a member (or no longer one) when Google sends the browser back: nothing is saved
    r = res(); await gbp.callback(req(undefined, withCookie(mNonce, { query: { code: 'C', state: mState } })), r);
    assert.match(r.redirected, /gbp=error$/, 'no active membership at callback time');
    assert.ok(!conns.some((c) => c.email === 'owner@x.co'));
    // an active member: saved on the OWNER's account, audited with the member as the actor
    members.push({ owner_email: 'owner@x.co', member_email: 'helper@x.co', status: 'active', role: 'editor' });
    r = res(); await gbp.start(req('owner@x.co', { actorEmail: 'helper@x.co', accountRole: 'editor' }), r);
    const s2 = new URL(r.body.url).searchParams.get('state')!; const n2 = r.cookies['gbp_oauth_nonce'].v;
    r = res(); await gbp.callback(req(undefined, withCookie(n2, { query: { code: 'C', state: s2 } })), r);
    assert.match(r.redirected, /gbp=ok$/);
    assert.ok(conns.some((c) => c.email === 'owner@x.co'), 'the connection is the owner\'s');
    assert.ok(!conns.some((c) => c.email === 'helper@x.co'), 'never the member\'s own account');
    await new Promise((ok) => setTimeout(ok, 10));
    assert.ok(audits.some((a) => a.account_email === 'owner@x.co' && a.actor_email === 'helper@x.co' && a.action === 'GET /api/seo/gbp/oauth/callback'), 'audited');
    // revoked between start and callback: refused
    r = res(); await gbp.start(req('owner@x.co', { actorEmail: 'helper@x.co', accountRole: 'editor' }), r);
    const s3 = new URL(r.body.url).searchParams.get('state')!; const n3 = r.cookies['gbp_oauth_nonce'].v;
    members[0].status = 'revoked';
    const before = conns.length;
    r = res(); await gbp.callback(req(undefined, withCookie(n3, { query: { code: 'C', state: s3 } })), r);
    assert.match(r.redirected, /gbp=error$/, 'revoked meanwhile');
    assert.equal(conns.length, before);
    for (let i = conns.length - 1; i >= 0; i--) if (conns[i].email === 'owner@x.co') conns.splice(i, 1);
  }

  r = res(); await gbp.status(req('a@x.co'), r); assert.deepEqual(r.body, { enabled: true, connected: true, needsReconnect: false, hasLocation: false });
  r = res(); await gbp.status(req('zz@x.co'), r); assert.equal(r.body.connected, false);

  // stats: no connection
  r = res(); await gbp.stats(req('zz@x.co'), r); assert.equal(r.code, 409); assert.equal(r.body.code, 'not_connected');

  // stats: matched by the saved business's place id
  businesses = [{ google_place_id: 'ChIJa', name: 'x' }];
  const series = { multiDailyMetricTimeSeries: [{ dailyMetricTimeSeries: [{ dailyMetric: 'CALL_CLICKS', timeSeries: { datedValues: [{ value: '5' }] } }] }] };
  google = (url) => {
    if (url.includes('oauth2.googleapis.com/token')) return J(200, { access_token: 'AT' });
    if (url.includes('mybusinessaccountmanagement')) return J(200, { accounts: [{ name: 'accounts/1' }] });
    if (url.includes('mybusinessbusinessinformation')) return J(200, { locations: [{ name: 'locations/9', title: 'שרברב', metadata: { placeId: 'ChIJa' } }, { name: 'locations/8', title: 'אחר' }] });
    if (url.includes('businessprofileperformance')) return J(200, series);
    return J(404, {});
  };
  r = res(); await gbp.stats(req('a@x.co'), r);
  assert.equal(r.code, 200); assert.equal(r.body.location.name, 'locations/9'); assert.equal(r.body.totals.calls, 5);
  assert.equal(conns[0].location_name, 'locations/9', 'matched location remembered');

  // several locations and no match -> the customer chooses; choice validated against the account
  conns[0].location_name = null; businesses = [];
  r = res(); await gbp.stats(req('a@x.co'), r); assert.equal(r.body.needsChoice, true); assert.equal(r.body.locations.length, 2);
  r = res(); await gbp.chooseLocation(req('a@x.co', { body: { location: 'locations/666' } }), r); assert.equal(r.code, 400);
  r = res(); await gbp.chooseLocation(req('a@x.co', { body: { location: 'locations/8' } }), r); assert.equal(r.code, 200);
  r = res(); await gbp.stats(req('a@x.co'), r); assert.equal(r.body.location.name, 'locations/8');

  // google says the grant is gone -> reconnect needed, flagged
  google = (url) => url.includes('oauth2.googleapis.com/token') ? J(400, { error: 'invalid_grant' }) : J(404, {});
  r = res(); await gbp.stats(req('a@x.co'), r); assert.equal(r.code, 409); assert.equal(r.body.code, 'needs_reconnect');
  assert.equal(conns[0].status, 'needs_reconnect');
  r = res(); await gbp.status(req('a@x.co'), r); assert.equal(r.body.needsReconnect, true);

  // google outage -> 502, not flagged as revoked
  conns[0].status = 'active';
  google = (url) => url.includes('oauth2.googleapis.com/token') ? J(200, { access_token: 'AT' }) : J(503, {});
  r = res(); await gbp.stats(req('a@x.co'), r); assert.equal(r.code, 502); assert.equal(conns[0].status, 'active');

  // quota not yet granted (429) -> 503 quota_pending, connection stays active
  google = (url) => url.includes('oauth2.googleapis.com/token') ? J(200, { access_token: 'AT' }) : J(429, { error: { status: 'RESOURCE_EXHAUSTED', message: 'Quota exceeded' } });
  r = res(); await gbp.stats(req('a@x.co'), r); assert.equal(r.code, 503); assert.equal(r.body.code, 'quota_pending'); assert.equal(conns[0].status, 'active');

  // disconnect deletes (and revokes best effort)
  let revoked = false; google = (url) => { if (url.includes('/revoke')) revoked = true; return J(200, {}); };
  r = res(); await gbp.disconnect(req('a@x.co'), r); assert.equal(r.code, 200); assert.equal(conns.length, 0); assert.equal(revoked, true);

  // account deletion helper: revokes at Google, deletes the row; no connection / no table is fine
  { const { revokeAndDeleteGbpConnection } = await import('../src/services/gbpAccount');
    const { encryptToken } = await import('../src/services/gbpCrypto');
    conns.push({ email: 'del@x.co', refresh_token_enc: encryptToken('RT-DEL', cfg.key), location_name: null, status: 'active' });
    let revokedBody = ''; google = (url, init) => { if (url.includes('/revoke')) revokedBody = String(init?.body); return J(200, {}); };
    await revokeAndDeleteGbpConnection('del@x.co');
    assert.equal(conns.length, 0); assert.match(revokedBody, /token=RT-DEL/, 'Google token revoked');
    await revokeAndDeleteGbpConnection('nobody@x.co');
    missing = true; await revokeAndDeleteGbpConnection('del@x.co'); missing = false; }

  // table missing
  missing = true;
  r = res(); await gbp.stats(req('a@x.co'), r); assert.equal(r.code, 503); assert.equal(r.body.code, 'gbp_not_migrated');
  r = res(); await gbp.status(req('a@x.co'), r); assert.equal(r.body.connected, false);

  console.log('gbp controller checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
