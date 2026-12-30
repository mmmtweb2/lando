// Team access security tests (README part 154; migration 058). Runs the real Express app against an in-memory
// database and a fake Supabase Auth: tokens "t:<email>" sign in as <email>.
// Run: npx tsx scripts/test-team-access.ts
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import app from '../src/app';
import { supabase } from '../src/config/supabase';
import { EDITOR_ROUTES } from '../src/middleware/actingAccount';
import { INVITE_TTL_MS, hashToken, maskEmail, newInviteToken, tokenShape } from '../src/services/teamAccess.service';
import { buildInviteEmail, setInviteSender } from '../src/services/teamInvite.mailer';
import { accountHeaderFor, isMemberDenied } from '../client/src/lib/actingAccount';
import { loadCatchupStatus } from '../client/src/dashboard/v3/autopilot/catchupStatus';
import { readdirSync, statSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// README part 181: member routes added after part 154 (the day-to-day business dashboard).
const NEW_MEMBER_ROUTES = [
  'GET /api/seo/review-catchup', 'POST /api/seo/review-catchup', 'GET /api/seo/review-drafts/recent',
  'POST /api/seo/review-drafts/:id/approve', 'POST /api/seo/review-drafts/approve-positive',
  'GET /api/seo/businesses/:id/review-message', 'PUT /api/seo/businesses/:id/review-message',
  'GET /api/seo/gbp/categories', 'POST /api/seo/gbp/categories', 'DELETE /api/seo/gbp/categories/:id',
  'GET /api/seo/truth/subservices', 'POST /api/seo/truth/subservices/dismiss', 'POST /api/seo/truth/phrases',
  'POST /api/seo/posts/promo', 'POST /api/seo/posts/promo/draft',
  // the owner's decision (README part 181): everything except billing, account deletion, the team and admin
  'POST /api/seo/truth/manual', 'POST /api/seo/truth/landing', 'POST /api/landing/:id/logo-colors',
  'POST /api/landing', 'GET /api/landing/:id/included', 'POST /api/landing/:id/publish', 'POST /api/landing/:id/keep',
  'POST /api/landing/:id/pause', 'POST /api/landing/:id/business-page', 'DELETE /api/landing/:id',
  'GET /api/seo/gbp/oauth/start', 'POST /api/seo/gbp/disconnect', 'POST /api/seo/gbp/use-connected', 'PUT /api/seo/gbp/location',
  'GET /api/seo/journey', 'POST /api/seo/journey/start', 'PUT /api/seo/journey/business', 'PUT /api/seo/journey/profile-pending',
  'POST /api/seo/journey/setup-complete', 'POST /api/seo/journey/activate', 'POST /api/seo/journey/event',
  'POST /api/seo/places/autocomplete', 'POST /api/seo/businesses', 'DELETE /api/seo/businesses/:id',
  'POST /api/seo/businesses/:id/child-pages', 'DELETE /api/seo/businesses/:id/child-pages/:pageId',
  'GET /api/me/status',
  // README part 187: the home's value panel and the task card's state are the account's
  'GET /api/me/value-summary', 'GET /api/me/tasks', 'PUT /api/me/tasks/:key', 'POST /api/me/tasks/:key/signal',
];
// What a member may NEVER do (README part 181): billing and payments, deleting the account, the team, admin,
// and the personal email settings. Each one also carries requireAccountOwner or is simply off the list.
const MEMBER_NEVER = [
  'GET /api/seo/subscription', 'POST /api/seo/subscription/start', 'POST /api/seo/subscription/cancel',
  'POST /api/landing/:id/renewal-opt-out', 'GET /api/users/plan', 'GET /api/users/credits', 'POST /api/users/credits/purchase',
  'DELETE /api/users/me', 'POST /api/payments/start', 'POST /api/payments/validate-coupon',
  'GET /api/team/members', 'POST /api/team/members', 'DELETE /api/team/members/:id',
  'GET /api/me/email-prefs', 'PUT /api/me/email-prefs',
];
// Routes the v4 dashboard calls (with the account header) that a member is deliberately refused: since README
// part 181 only billing (and account deletion / the team / admin, which the dashboard calls without the header).
// A new dashboard call must land either in EDITOR_ROUTES or here, on purpose: the guard below fails otherwise.
const OWNER_ONLY_EXPECTED = [
  'GET /api/seo/subscription', 'POST /api/seo/subscription/start', 'POST /api/seo/subscription/cancel',
];
// Public routes (no requireAuth) the dashboard reads: the account header plays no part there.
const PUBLIC_EXPECTED = ['GET /api/landing/:slug'];   // optionalAuth: the page viewer checks the membership itself

/** Every `/api/landing/...` and `/api/seo/...` path in the v4 dashboard and the local modules it imports. */
function v4DashboardPaths(): Map<string, string> {
  const root = join(__dirname, '..');
  const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = resolve(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx?$/.test(f) ? [p] : []; });
  const resolveImport = (from: string, spec: string): string | null => {
    if (!spec.startsWith('.')) return null;
    const b = resolve(dirname(from), spec);
    for (const c of [b, `${b}.ts`, `${b}.tsx`, `${b}/index.ts`, `${b}/index.tsx`]) if (existsSync(c) && statSync(c).isFile()) return c;
    return null;
  };
  const seen = new Set<string>();
  const queue = walk(join(root, 'client/src/dashboard/v4'));
  while (queue.length) {
    const f = queue.pop()!;
    if (seen.has(f)) continue;
    seen.add(f);
    for (const m of readFileSync(f, 'utf8').matchAll(/(?:import|export)[^'"]*?from\s+['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g)) {
      const r = resolveImport(f, m[1] ?? m[2]); if (r) queue.push(r);
    }
  }
  const out = new Map<string, string>();
  for (const f of seen) {
    if (f.endsWith('lib/actingAccount.ts')) continue;   // the prefixes themselves, not calls
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/([`'"])\/api\/(?:landing|seo)\//g)) {
      // Read the literal to its closing quote; each `${...}` (braces balanced) becomes \u0000.
      const q = m[1];
      let i = m.index! + 1, lit = '';
      while (i < src.length && src[i] !== q && src[i] !== '\n') {
        if (q === '`' && src.startsWith('${', i)) {
          let depth = 0;
          for (; i < src.length; i++) { if (src[i] === '{') depth++; else if (src[i] === '}' && --depth === 0) { i++; break; } }
          lit += '\u0000';
        } else lit += src[i++];
      }
      // A segment that is only `${...}` is a parameter (':p'); `start${q}` is a query string or suffix.
      const p = lit.split('?')[0].split('/').map((seg) => (seg.startsWith('\u0000') ? ':p' : seg.split('\u0000')[0])).join('/').replace(/\/$/, '');
      if (p === '/api/landing' || p === '/api/seo') continue;
      if (!out.has(p)) out.set(p, f.slice(root.length + 1));
    }
  }
  return out;
}
/** A client path (':p' = anything) against a server route path (':name' = any one segment). */
const pathMatches = (client: string, server: string): boolean => {
  const a = client.split('/'), b = server.split('/');
  if (a.length !== b.length) {
    // `/posts/${id}${tail}` and `/gbp/profile/${k}${tail}`: the tail adds a segment on the server side.
    if (!(b.length === a.length + 1 && a[a.length - 1] === ':p')) return false;
  }
  return a.every((s, i) => s === ':p' || b[i].startsWith(':') || s === b[i]);
};

type Row = Record<string, any>;
const db: Record<string, Row[]> = {};
const T = (t: string) => (db[t] ??= []);
const missing = new Set<string>();

// ── a small in-memory PostgREST look-alike ──
(supabase as any).from = (table: string) => {
  const filters: Array<(r: Row) => boolean> = [];
  let op: 'select' | 'insert' | 'update' | 'delete' | 'upsert' = 'select';
  let patch: any = null;
  const run = (mode: 'many' | 'maybe' | 'single'): { data: any; error: any } => {
    if (missing.has(table)) return { data: null, error: { code: '42P01', message: `relation "${table}" does not exist` } };
    const rows = T(table);
    const match = rows.filter((r) => filters.every((f) => f(r)));
    const one = (arr: Row[]) => (mode === 'many' ? arr : arr[0] ?? null);
    if (op === 'insert' || op === 'upsert') {
      const add = (Array.isArray(patch) ? patch : [patch]).map((p: Row) => ({ id: randomUUID(), ...p }));
      if (table === 'account_members') {
        for (const a of add) {
          const live = rows.filter((r) => r.owner_email === a.owner_email && r.status !== 'revoked');
          if (live.some((r) => r.member_email === a.member_email)) return { data: null, error: { code: '23505', message: 'duplicate key value violates unique constraint "uq_account_members_live"' } };
          if (live.length >= 5) return { data: null, error: { code: '23514', message: 'account_members_limit' } };
          if (a.member_email !== a.member_email.toLowerCase() || a.member_email === a.owner_email.toLowerCase()) return { data: null, error: { code: '23514', message: 'account_members_email_lower_check' } };
        }
      }
      rows.push(...add);
      return { data: one(add), error: null };
    }
    if (op === 'update') { match.forEach((r) => Object.assign(r, patch)); return { data: one(match), error: null }; }
    if (op === 'delete') { db[table] = rows.filter((r) => !match.includes(r)); return { data: null, error: null }; }
    if (mode === 'single' && match.length !== 1) return { data: null, error: { code: 'PGRST116', message: 'no rows' } };
    return { data: one(match), error: null };
  };
  const q: any = new Proxy({}, {
    get(_t, prop: string) {
      switch (prop) {
        case 'select': return () => q;
        case 'insert': return (p: any) => { op = 'insert'; patch = p; return q; };
        case 'upsert': return (p: any) => { op = 'upsert'; patch = p; return q; };
        case 'update': return (p: any) => { op = 'update'; patch = p; return q; };
        case 'delete': return () => { op = 'delete'; return q; };
        case 'eq': return (k: string, v: unknown) => { filters.push((r) => r[k] === v); return q; };
        case 'neq': return (k: string, v: unknown) => { filters.push((r) => r[k] !== v); return q; };
        case 'is': return (k: string, v: unknown) => { filters.push((r) => (r[k] ?? null) === v); return q; };
        case 'in': return (k: string, v: unknown[]) => { filters.push((r) => v.includes(r[k])); return q; };
        case 'maybeSingle': return () => Promise.resolve(run('maybe'));
        case 'single': return () => Promise.resolve(run('single'));
        case 'then': return (ok: any, bad: any) => Promise.resolve(run('many')).then(ok, bad);
        default: return () => q;   // order, limit, gte, or, range, ...: no effect here
      }
    },
  });
  return q;
};
(supabase.auth as any).getUser = async (token: string) => {
  const m = /^t:(.+)$/.exec(token);
  return m ? { data: { user: { id: `uid-${m[1]}`, email: m[1] } }, error: null } : { data: { user: null }, error: { message: 'bad jwt' } };
};

const OWNER = 'owner@x.co', MEMBER = 'member@x.co', OTHER = 'other@x.co', STRANGER = 'stranger@x.co';
const AI = { hero: { headline: 'שלום' } };
for (const e of [OWNER, MEMBER, OTHER, STRANGER]) T('user_profiles').push({ email: e, is_admin: false, credits: 10 });
T('landing_pages').push(
  { id: 'p-owner', slug: 'owner-page', owner_email: OWNER, business_name: 'הנגרייה של דני', status: 'draft', parent_id: null, ai_content: AI, created_at: '2026-11-01' },
  { id: 'p-other', slug: 'other-page', owner_email: OTHER, business_name: 'עסק אחר', status: 'draft', parent_id: null, ai_content: AI, created_at: '2026-11-01' },
  { id: 'p-member', slug: 'member-page', owner_email: MEMBER, business_name: 'העסק שלי', status: 'draft', parent_id: null, ai_content: AI, created_at: '2026-11-01' },
);

const sent: Array<{ to: string; text: string }> = [];
setInviteSender(async (to, m) => { sent.push({ to, text: m.text }); });
const lastToken = (): string => /token=([A-Za-z0-9_-]{43})/.exec(sent[sent.length - 1].text)![1];

(async () => {
  // ── pure: tokens, expiry, masking, the email ──
  const { token, hash } = newInviteToken();
  assert.ok(tokenShape(token), 'token is 43 base64url chars (32 random bytes)');
  assert.equal(hash, createHash('sha256').update(token).digest('hex'));
  assert.equal(hashToken(token), hash);
  assert.notEqual(newInviteToken().token, token, 'tokens are random');
  assert.ok(!tokenShape('x'.repeat(42)) && !tokenShape(`${'x'.repeat(42)}!`) && !tokenShape(123));
  assert.equal(maskEmail('member@x.co'), 'm***@x.co');
  const mail = buildInviteEmail({ ownerEmail: OWNER, business: 'הנגרייה <b>', memberEmail: MEMBER, token });
  assert.match(mail.subject, /הוזמנתם לנהל את הנגרייה/);
  assert.ok(mail.html.includes('&lt;b&gt;') && !mail.html.includes('<b>'), 'business name is escaped');
  assert.ok(mail.text.includes(`/team/accept?token=${token}`) && mail.text.includes('7 ימים'));

  // ── client: which calls carry the shared-account header ──
  assert.equal(accountHeaderFor('/api/seo/truth', '/dashboard', OWNER), OWNER);
  assert.equal(accountHeaderFor('/api/landing/my-pages', '/dashboard', OWNER), OWNER);
  assert.equal(accountHeaderFor('/api/seo/truth', '/dashboard', null), null, 'own account: no header');
  assert.equal(accountHeaderFor('/api/landing/p1', '/p/owner-page', OWNER), null, 'the page editor never sends it');
  assert.equal(accountHeaderFor('/api/landing', '/create', OWNER), null, 'creating a page is always your own');
  for (const own of ['/api/users/plan', '/api/payments/start', '/api/team/members', '/api/users/auth', '/api/ratings/mine', '/api/me/email-prefs'])
    assert.equal(accountHeaderFor(own, '/dashboard', OWNER), null, `${own} belongs to the signed-in person`);
  assert.equal(accountHeaderFor('/api/me/status', '/dashboard', OWNER), OWNER, "README part 181: the account's status is the owner's");

  // ── client (README part 181): connecting Google, choosing the business, creating and publishing the subscription's
  // page are no longer hidden from members; billing, deletion and the team still are ──
  for (const file of ['client/src/components/GbpCard.tsx', 'client/src/dashboard/v3/autopilot/ShortSetup.tsx',
    'client/src/dashboard/GuidedSetup.tsx', 'client/src/components/BusinessAuditCard.tsx']) {
    const src = readFileSync(join(__dirname, '..', file), 'utf8');
    assert.ok(!src.includes('isMemberView') && !src.includes('OWNER_ONLY'), `${file} no longer hides member actions`);
  }
  {
    const site = readFileSync(join(__dirname, '..', 'client/src/dashboard/v3/autopilot/SiteScreen.tsx'), 'utf8');
    assert.ok(!site.includes('OWNER_ONLY'), 'SiteScreen: create/publish of the included page open to members');
    const conn = readFileSync(join(__dirname, '..', 'client/src/dashboard/v4/screens/Connection.tsx'), 'utf8');
    assert.ok(!/\bmember\b/.test(conn.replace(/\/\/.*$/gm, '')), 'v4 Connection: members connect, switch and disconnect');
  }
  for (const [file, needles] of [
    // the page editor's publish dialog mixes in the signed-in person's own credits/payment: still the owner's
    ['client/src/pages/LandingViewer.tsx', ["page.accessRole !== 'editor'"]],
    ['client/src/pages/Dashboard.tsx', ['shared={shared}', '<TeamAccessCard />', "area === 'settings' && shared"]],
  ] as Array<[string, string[]]>) {
    const src = readFileSync(join(__dirname, '..', file), 'utf8');
    for (const n of needles) assert.ok(src.includes(n), `${file} gates owner-only UI (${n})`);
  }

  const server = app.listen(0);
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const call = async (method: string, path: string, who: string | null, opts: { body?: unknown; account?: string } = {}) => {
    const headers: Record<string, string> = { 'content-type': 'application/json' };
    if (who) headers.authorization = `Bearer t:${who}`;
    if (opts.account) headers['x-pagey-account'] = opts.account;
    const r = await fetch(base + path, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) });
    const text = await r.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, json };
  };
  const members = () => T('account_members');

  try {
    // ── invite: validation, self, case-insensitivity, token stored hashed ──
    let r = await call('POST', '/api/team/members', OWNER, { body: { email: 'OWNER@X.co' } });
    assert.equal(r.status, 400); assert.equal(r.json.code, 'self', 'the owner cannot invite themselves (any case)');
    r = await call('POST', '/api/team/members', OWNER, { body: { email: 'not-an-email' } });
    assert.equal(r.status, 400); assert.equal(r.json.code, 'bad_email');
    r = await call('POST', '/api/team/members', OWNER, { body: { email: '  Member@X.CO ' } });
    assert.equal(r.status, 201); assert.equal(r.json.member.email, MEMBER, 'stored lowercased'); assert.equal(r.json.emailSent, true);
    assert.equal(sent[0].to, MEMBER);
    const tok1 = lastToken();
    const row = members().find((m) => m.member_email === MEMBER)!;
    assert.equal(row.invite_token_hash, hashToken(tok1), 'only the hash is stored');
    assert.ok(!JSON.stringify(members()).includes(tok1), 'the raw token is nowhere in the table');
    assert.ok(!JSON.stringify(r.json).includes(tok1), 'nor in the API response');

    // ── pending has no access ──
    r = await call('GET', '/api/landing/my-pages', MEMBER, { account: OWNER });
    assert.equal(r.status, 403, 'pending member: no access'); assert.equal(r.json.code, 'no_account_access');
    r = await call('PATCH', '/api/landing/p-owner', MEMBER, { body: { ai_content: AI } });
    assert.equal(r.status, 403, 'pending member cannot edit the page');

    // ── accept: the email must match ──
    r = await call('POST', '/api/team/invite/accept', STRANGER, { body: { token: tok1 } });
    assert.equal(r.status, 403); assert.equal(r.json.code, 'email_mismatch'); assert.equal(r.json.invitedEmail, 'm***@x.co');
    r = await call('POST', '/api/team/invite/accept', OWNER, { body: { token: tok1 } });
    assert.equal(r.status, 403, 'not even the owner can accept their own invite');
    r = await call('POST', '/api/team/invite/accept', MEMBER, { body: { token: 'A'.repeat(43) } });
    assert.equal(r.status, 400); assert.equal(r.json.code, 'invalid_token');
    r = await call('POST', '/api/team/invite/preview', MEMBER, { body: { token: tok1 } });
    assert.equal(r.status, 200); assert.equal(r.json.ownerEmail, OWNER); assert.equal(r.json.business, 'הנגרייה של דני');
    assert.equal(members().find((m) => m.member_email === MEMBER)!.status, 'pending', 'preview changes nothing');
    // Supabase lowercases emails, but the check itself is case-insensitive too.
    r = await call('POST', '/api/team/invite/accept', 'MEMBER@x.co', { body: { token: tok1 } });
    assert.equal(r.status, 200); assert.equal(r.json.ownerEmail, OWNER);
    const accepted = members().find((m) => m.member_email === MEMBER)!;
    assert.equal(accepted.status, 'active'); assert.ok(accepted.accepted_at); assert.equal(accepted.invite_token_hash, null);
    // ── single use ──
    r = await call('POST', '/api/team/invite/accept', MEMBER, { body: { token: tok1 } });
    assert.equal(r.status, 400, 'a token works once'); assert.equal(r.json.code, 'invalid_token');
    // re-inviting an active member is refused
    r = await call('POST', '/api/team/members', OWNER, { body: { email: MEMBER } });
    assert.equal(r.status, 409);

    // ── expiry (7 days) ──
    r = await call('POST', '/api/team/members', OWNER, { body: { email: 'late@x.co' } });
    assert.equal(r.status, 201);
    const tokLate = lastToken();
    members().find((m) => m.member_email === 'late@x.co')!.invited_at = new Date(Date.now() - INVITE_TTL_MS - 60_000).toISOString();
    r = await call('POST', '/api/team/invite/accept', 'late@x.co', { body: { token: tokLate } });
    assert.equal(r.status, 410); assert.equal(r.json.code, 'expired');
    r = await call('GET', '/api/team/members', OWNER);
    assert.equal(r.json.members.find((m: any) => m.email === 'late@x.co').expired, true, 'the owner sees the invite expired');
    // re-sending a pending invite gives a fresh link and invalidates the old one
    r = await call('POST', '/api/team/members', OWNER, { body: { email: 'late@x.co' } });
    assert.equal(r.status, 200);
    const tokLate2 = lastToken();
    assert.notEqual(tokLate2, tokLate);
    r = await call('POST', '/api/team/invite/accept', 'late@x.co', { body: { token: tokLate } });
    assert.equal(r.status, 400, 'the old link is dead after a resend');

    // ── the switcher list ──
    r = await call('GET', '/api/team/accounts', MEMBER);
    assert.deepEqual(r.json.accounts.map((a: any) => [a.ownerEmail, a.business, a.role]), [[OWNER, 'הנגרייה של דני', 'editor']]);
    r = await call('GET', '/api/team/accounts', STRANGER);
    assert.deepEqual(r.json.accounts, []);

    // ── an active member works in the owner's account ──
    r = await call('GET', '/api/landing/my-pages', MEMBER, { account: OWNER });
    assert.equal(r.status, 200); assert.deepEqual(r.json.map((p: any) => p.id), ['p-owner'], "the owner's pages, not the member's");
    r = await call('GET', '/api/landing/my-pages', MEMBER);
    assert.deepEqual(r.json.map((p: any) => p.id), ['p-member'], 'without the header: their own account');
    r = await call('GET', '/api/landing/my-pages', MEMBER, { account: 'OWNER@x.co' });
    assert.equal(r.status, 200, 'the header is case-insensitive');

    // page editing, with and without the header (the editor sends none)
    const before = T('account_audit').length;
    r = await call('PATCH', '/api/landing/p-owner', MEMBER, { body: { ai_content: { hero: { headline: 'שלום לכולם' } } } });
    assert.equal(r.status, 200, "the member saves the owner's page");
    assert.equal(T('landing_pages').find((p) => p.id === 'p-owner')!.ai_content.hero.headline, 'שלום לכולם');
    await new Promise((ok) => setTimeout(ok, 30));
    const log = T('account_audit').slice(before);
    assert.ok(log.some((a) => a.actor_email === MEMBER && a.account_email === OWNER && a.action === 'PATCH /api/landing/:id' && a.target === 'p-owner'), 'the edit is audited with the actor');
    r = await call('PATCH', '/api/landing/p-owner', MEMBER, { account: OWNER, body: { ai_content: AI } });
    assert.equal(r.status, 200);
    // ...but never a third party's page, with or without the header
    r = await call('PATCH', '/api/landing/p-other', MEMBER, { body: { ai_content: AI } });
    assert.equal(r.status, 403, "not a third party's page");
    r = await call('PATCH', '/api/landing/p-other', MEMBER, { account: OWNER, body: { ai_content: AI } });
    assert.equal(r.status, 403, "not a third party's page via the owner's account");
    // own page still works while the header names the owner
    r = await call('PATCH', '/api/landing/p-member', MEMBER, { account: OWNER, body: { ai_content: AI } });
    assert.equal(r.status, 200);
    // header naming an account the actor is not a member of
    r = await call('GET', '/api/landing/my-pages', MEMBER, { account: OTHER });
    assert.equal(r.status, 403);
    r = await call('GET', '/api/landing/my-pages', STRANGER, { account: OWNER });
    assert.equal(r.status, 403);

    // the page viewer: isOwner by membership, with the editor role
    r = await call('GET', '/api/landing/owner-page', MEMBER);
    assert.equal(r.status, 200, 'a member sees the draft'); assert.equal(r.json.isOwner, true); assert.equal(r.json.accessRole, 'editor');
    assert.equal(r.json.owner_email, undefined, 'owner_email still never leaves the server');
    r = await call('GET', '/api/landing/owner-page', OWNER);
    assert.equal(r.json.accessRole, 'owner');
    r = await call('GET', '/api/landing/owner-page', STRANGER);
    assert.equal(r.status, 404, 'a stranger still gets nothing for a draft');

    // ── README part 181: a member publishes, checks and deletes the owner's pages; never the renewal (billing) ──
    for (const [m, p] of [['POST', '/api/landing/p-owner/renewal-opt-out']] as const) {
      r = await call(m, p, MEMBER); assert.equal(r.status, 403, `${m} ${p} without header`);
      r = await call(m, p, MEMBER, { account: OWNER }); assert.equal(r.status, 403, `${m} ${p} with header`);
    }
    for (const [m, p] of [['POST', '/api/landing/p-owner/publish'], ['GET', '/api/landing/p-owner/included'], ['POST', '/api/landing/p-owner/keep']] as const) {
      for (const account of [undefined, OWNER]) {
        r = await call(m, p, MEMBER, { account, body: m === 'GET' ? undefined : {} });
        assert.ok(!['no_account_access', 'owner_only'].includes(r.json?.code) && r.status !== 401, `member reaches ${m} ${p} (${r.status} ${r.json?.code ?? ''})`);
      }
    }
    T('landing_pages').push({ id: 'p-owner2', slug: 'owner-page-2', owner_email: OWNER, business_name: 'עמוד שני', status: 'draft', parent_id: null, ai_content: AI, created_at: '2026-11-02' });
    const auditBefore = T('account_audit').length;
    r = await call('DELETE', '/api/landing/p-owner2', MEMBER, { account: OWNER });
    assert.ok(r.status < 300, `member deletes the owner's page (${r.status})`);
    assert.ok(!T('landing_pages').some((p) => p.id === 'p-owner2'), 'the page is gone');
    await new Promise((ok) => setTimeout(ok, 30));
    assert.ok(T('account_audit').slice(auditBefore).some((a) => a.actor_email === MEMBER && a.account_email === OWNER && a.action === 'DELETE /api/landing/:id' && a.target === 'p-owner2'), 'the deletion is audited with the member as actor');
    r = await call('DELETE', '/api/landing/p-other', MEMBER, { account: OWNER });
    assert.equal(r.status, 403, "never a third party's page");
    assert.ok(T('landing_pages').some((p) => p.id === 'p-owner'), 'the first page is still there');

    // ── billing, deletion, invites, coupons, admin: owner only (README part 181: Google connect is a member's too) ──
    for (const [m, p, body] of [
      ['GET', '/api/users/plan'], ['GET', '/api/users/credits'], ['POST', '/api/users/credits/purchase', {}], ['DELETE', '/api/users/me'],
      ['POST', '/api/payments/start', {}], ['POST', '/api/payments/validate-coupon', { code: 'X' }],
      ['GET', '/api/seo/subscription'], ['POST', '/api/seo/subscription/start', {}], ['POST', '/api/seo/subscription/cancel', {}],
      ['GET', '/api/team/members'], ['POST', '/api/team/members', { email: 'friend@x.co' }], ['DELETE', `/api/team/members/${accepted.id}`],
      ['POST', '/api/landing/p-owner/renewal-opt-out', {}], ['GET', '/api/me/email-prefs'], ['PUT', '/api/me/email-prefs', { all: false }],
      ['GET', '/api/admin/stats'], ['GET', '/api/admin/coupons'],
    ] as Array<[string, string, unknown?]>) {
      r = await call(m, p, MEMBER, { account: OWNER, body });
      assert.equal(r.status, 403, `member blocked: ${m} ${p}`);
    }
    assert.equal(T('user_profiles').some((u) => u.email === OWNER), true, 'the owner account still exists');
    assert.equal(members().filter((x) => x.status !== 'revoked').length, 2, 'the member invited nobody and removed nobody');

    // ── an admin owner does not make the member an admin ──
    T('user_profiles').find((u) => u.email === OWNER)!.is_admin = true;
    r = await call('GET', '/api/admin/stats', MEMBER, { account: OWNER });
    assert.equal(r.status, 403);
    r = await call('PATCH', '/api/landing/p-other', MEMBER, { account: OWNER, body: { ai_content: AI } });
    assert.equal(r.status, 403, "the owner's admin flag never reaches the member");
    T('user_profiles').find((u) => u.email === OWNER)!.is_admin = false;

    // ── DEFAULT DENY: every signed-in route that is not a member route refuses the header ──
    const mounts: Record<string, string> = { landing: '/api/landing', seo: '/api/seo', user: '/api/users', payment: '/api/payments', ratings: '/api/ratings', team: '/api/team', site: '/api/site', publicAudit: '/api/public', me: '/api/me' };
    const allRoutes = new Set<string>();
    let probed = 0;
    for (const [file, mount] of Object.entries(mounts)) {
      const src = readFileSync(join(__dirname, '..', 'src/routes', `${file}.routes.ts`), 'utf8');
      for (const m of src.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']+)'([\s\S]*?)\);/g)) {
        const key = `${m[1].toUpperCase()} ${mount}${m[2] === '/' ? '' : m[2]}`;
        allRoutes.add(key);
        if (!/\brequireAuth\b/.test(m[3]) || EDITOR_ROUTES.has(key)) continue;
        const path = key.split(' ')[1].replace(/:[A-Za-z]+/g, 'zz');
        const res = await call(m[1].toUpperCase(), path, MEMBER, { account: OWNER, body: m[1] === 'get' ? undefined : {} });
        assert.ok(res.status === 403 || res.status === 429, `default deny: ${key} answered ${res.status}`);
        if (res.status === 403) assert.equal(res.json?.code, 'no_account_access', `default deny: ${key}`);
        probed++;
      }
    }
    assert.ok(probed > 15, `probed ${probed} non-member routes`);   // fewer since README part 181
    for (const k of EDITOR_ROUTES) assert.ok(allRoutes.has(k), `member route exists: ${k}`);
    for (const ownerOnly of MEMBER_NEVER) {
      assert.ok(allRoutes.has(ownerOnly), `owner-only route exists: ${ownerOnly}`);
      assert.ok(!EDITOR_ROUTES.has(ownerOnly), `${ownerOnly} is not a member route`);
    }
    // the billing/deletion/team routes ALSO carry requireAccountOwner (or are personal): a slip in EDITOR_ROUTES is not enough
    for (const [file, path] of [['seo', '/subscription'], ['seo', '/subscription/start'], ['seo', '/subscription/cancel'], ['landing', '/:id/renewal-opt-out'],
      ['user', '/plan'], ['user', '/credits'], ['user', '/credits/purchase'], ['user', '/me'], ['payment', '/start'], ['team', '/members'], ['team', '/members/:id']] as const) {
      const src = readFileSync(join(__dirname, '..', 'src/routes', `${file}.routes.ts`), 'utf8');
      const lines = src.split('\n').filter((l) => l.includes(`'${path}'`) && /router\.(get|post|put|delete)\(/.test(l));
      assert.ok(lines.length > 0 && lines.every((l) => l.includes('requireAccountOwner')), `${file} ${path} keeps requireAccountOwner`);
    }
    {
      const pay = readFileSync(join(__dirname, '..', 'src/routes/payment.routes.ts'), 'utf8');
      assert.ok((pay.match(/requireAccountOwner/g) ?? []).length >= 3, 'payments: coupon validation and start stay owner-only');
    }
    // ── README part 181: the day-to-day routes added after part 154 are member routes; the owner's stay out ──
    for (const k of NEW_MEMBER_ROUTES) assert.ok(EDITOR_ROUTES.has(k), `member route (part 181): ${k}`);
    // public by nature (signed links, Google's redirect, the tracking snippet): never behind the account header
    for (const k of ['GET /api/seo/digest/unsubscribe', 'POST /api/seo/digest/unsubscribe', 'POST /api/seo/track/:businessId', 'GET /api/seo/gbp/oauth/callback'])
      assert.ok(!EDITOR_ROUTES.has(k), `${k} is public, not a member route`);
    // ...and over HTTP: the new member routes pass the account gate (no 'no_account_access'), the excluded ones do not.
    for (const k of NEW_MEMBER_ROUTES) {
      const [m, p] = k.split(' ');
      if (k === 'DELETE /api/landing/:id') continue;   // probed above on a real page
      r = await call(m, p.replace(/:[A-Za-z]+/g, 'zz'), MEMBER, { account: OWNER, body: m === 'GET' ? undefined : {} });
      assert.ok(!['no_account_access', 'owner_only'].includes(r.json?.code), `member reaches ${k} (answered ${r.status} ${r.json?.code ?? ''})`);
    }
    for (const k of MEMBER_NEVER) {
      const [m, p] = k.split(' ');
      r = await call(m, p.replace(/:[A-Za-z]+/g, 'zz'), MEMBER, { account: OWNER, body: m === 'GET' ? undefined : {} });
      assert.ok(r.status === 403 || r.status === 429, `member still refused: ${k} (${r.status})`);
    }

    // ── guard: every promotion/page call the v4 dashboard makes is a member route or an owner-only route ON PURPOSE ──
    const routePaths = [...allRoutes];
    const known = new Set<string>([...EDITOR_ROUTES, ...OWNER_ONLY_EXPECTED, ...PUBLIC_EXPECTED]);
    for (const k of PUBLIC_EXPECTED) assert.ok(routePaths.includes(k), `PUBLIC_EXPECTED names a real route: ${k}`);
    for (const k of OWNER_ONLY_EXPECTED) assert.ok(routePaths.includes(k), `OWNER_ONLY_EXPECTED names a real route: ${k}`);
    for (const k of OWNER_ONLY_EXPECTED) assert.ok(!EDITOR_ROUTES.has(k), `${k} is either a member route or owner-only, not both`);
    const dashPaths = v4DashboardPaths();
    assert.ok(dashPaths.size > 40, `found ${dashPaths.size} dashboard paths`);
    for (const [p, file] of dashPaths) {
      const matching = routePaths.filter((k) => pathMatches(p, k.split(' ')[1]));
      assert.ok(matching.length > 0, `${p} (${file}) is a real route`);
      assert.ok(matching.some((k) => known.has(k)),
        `${p} (${file}) is called by the dashboard but is neither in EDITOR_ROUTES nor in OWNER_ONLY_EXPECTED: members get 403 there`);
    }

    // ── client: a member refusal is said as such, and the catch-up check does not retry it ──
    assert.ok(isMemberDenied(403, { code: 'no_account_access' }) && isMemberDenied(403, { code: 'owner_only' }));
    assert.ok(!isMemberDenied(403, { code: 'other' }) && !isMemberDenied(500, { code: 'no_account_access' }) && !isMemberDenied(403, null));
    let hits = 0;
    const denied = await loadCatchupStatus(async () => { hits++; return new Response(JSON.stringify({ code: 'no_account_access' }), { status: 403 }); }, () => true, 1, async () => undefined);
    assert.equal(denied.denied, true); assert.equal(hits, 1, 'a member refusal is not retried');
    for (const [file, needles] of [
      ['client/src/dashboard/v4/areas/Reviews.tsx', ['s.denied', 'MEMBER_DENIED', 'isMemberDenied(r.status, b)']],
      ['client/src/dashboard/v4/screens/PromoPost.tsx', ['isMemberDenied(r.status, b)']],
    ] as Array<[string, string[]]>) {
      const src = readFileSync(join(__dirname, '..', file), 'utf8');
      for (const n of needles) assert.ok(src.includes(n), `${file} says a member refusal plainly (${n})`);
    }

    // an unknown route with the header is not a way in either
    r = await call('GET', '/api/seo/no-such-route', MEMBER, { account: OWNER });
    assert.ok(r.status === 404 || r.status === 403);

    // ── the 5-member limit (pending + active count) ──
    for (const e of ['a@x.co', 'b@x.co', 'c@x.co']) { r = await call('POST', '/api/team/members', OWNER, { body: { email: e } }); assert.equal(r.status, 201, e); }
    r = await call('POST', '/api/team/members', OWNER, { body: { email: 'sixth@x.co' } });
    assert.equal(r.status, 400); assert.equal(r.json.code, 'limit');

    // ── revoke: immediate, and frees a seat ──
    r = await call('DELETE', `/api/team/members/${accepted.id}`, OWNER);
    assert.equal(r.status, 204);
    r = await call('GET', '/api/landing/my-pages', MEMBER, { account: OWNER });
    assert.equal(r.status, 403, 'revoked: no access on the very next request');
    r = await call('PATCH', '/api/landing/p-owner', MEMBER, { body: { ai_content: AI } });
    assert.equal(r.status, 403, 'revoked: cannot edit the page');
    r = await call('GET', '/api/landing/owner-page', MEMBER);
    assert.equal(r.status, 404, 'revoked: the draft is hidden again');
    r = await call('DELETE', `/api/team/members/${accepted.id}`, OWNER);
    assert.equal(r.status, 404, 'revoking twice is a 404');
    r = await call('DELETE', `/api/team/members/${members().find((m) => m.member_email === 'a@x.co')!.id}`, OTHER);
    assert.equal(r.status, 404, "nobody revokes another owner's member");
    r = await call('POST', '/api/team/members', OWNER, { body: { email: 'sixth@x.co' } });
    assert.equal(r.status, 201, 'a revoked seat is free again');

    // ── without migration 058: nobody is a member, nothing breaks ──
    missing.add('account_members');
    r = await call('GET', '/api/team/members', OWNER);
    assert.equal(r.status, 200); assert.equal(r.json.ready, false);
    r = await call('GET', '/api/landing/my-pages', MEMBER, { account: OWNER });
    assert.equal(r.status, 403);
    r = await call('GET', '/api/landing/my-pages', OWNER);
    assert.equal(r.status, 200, 'owners are not affected');
    missing.delete('account_members');
  } finally {
    server.close();
  }
  console.log('team access checks passed');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
