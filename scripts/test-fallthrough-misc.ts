// Run: npx tsx scripts/test-fallthrough-misc.ts
// README part 175: the Google-connect allow-list safeguard, the monthly-summary flag (GX-16), feedback for both
// products (GX-23), and the /api/me/status endpoint.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'node:assert/strict';
import { gbpAllowList, gbpAllowedFor, warnIfGbpAllowList } from '../src/config/gbp';
import * as gbp from '../src/controllers/gbp.controller';
import { publicConfig } from '../src/controllers/publicAudit.controller';
import { getMyStatus } from '../src/controllers/emailPrefs.controller';
import seoRouter from '../src/routes/seo.routes';
import meRouter from '../src/routes/me.routes';
import { supabase } from '../src/config/supabase';
import { deckCards } from '../client/src/dashboard/intro/cards';

const res = () => {
  const r: any = { code: 200, body: undefined };
  r.status = (c: number) => { r.code = c; return r; };
  r.json = (b: unknown) => { r.body = b; return r; };
  r.setHeader = () => r;
  return r;
};

(async () => {
  Object.assign(process.env, {
    GOOGLE_OAUTH_CLIENT_ID: '347917250920-a.apps.googleusercontent.com', GOOGLE_OAUTH_CLIENT_SECRET: 'GOCSPX-abc', GBP_TOKEN_ENCRYPTION_KEY: 'cd'.repeat(32),
    PUBLIC_API_URL: 'https://api.pagey.co.il', GBP_CONNECT_ENABLED: 'true',
  });

  // ── the allow-list safeguard ──
  const env = { GBP_CONNECT_ENABLED: 'true', GBP_CONNECT_ALLOWED_EMAILS: ' Founder@x.co, second@x.co ,' } as NodeJS.ProcessEnv;
  assert.deepEqual(gbpAllowList(env), ['founder@x.co', 'second@x.co']);
  assert.equal(gbpAllowedFor('founder@x.co', env), true);
  assert.equal(gbpAllowedFor('customer@x.co', env), false);
  assert.equal(gbpAllowedFor('customer@x.co', { GBP_CONNECT_ALLOWED_EMAILS: '' } as NodeJS.ProcessEnv), true, 'empty = everyone');
  const warned: string[] = []; const w = console.warn; console.warn = (m: string) => { warned.push(m); };
  warnIfGbpAllowList(env); warnIfGbpAllowList({ GBP_CONNECT_ENABLED: 'true' } as NodeJS.ProcessEnv);
  console.warn = w;
  assert.equal(warned.length, 1); assert.match(warned[0], /limited to 2 account/);

  // status: an account left out gets connectBlocked, not a silent "feature off"
  process.env.GBP_CONNECT_ALLOWED_EMAILS = 'founder@x.co';
  let r = res(); await gbp.status({ authEmail: 'customer@x.co' } as any, r);
  assert.deepEqual(r.body, { enabled: false, connected: false, needsReconnect: false, connectBlocked: true });
  process.env.GBP_CONNECT_ENABLED = 'false';
  r = res(); await gbp.status({ authEmail: 'customer@x.co' } as any, r);
  assert.deepEqual(r.body, { enabled: false, connected: false, needsReconnect: false }, 'feature off for everyone: no "blocked"');
  process.env.GBP_CONNECT_ENABLED = 'true';

  // ── GX-16: the flag, and the intro that promises the summary only when it is sent ──
  delete process.env.MONTHLY_DIGEST_ENABLED;
  r = res(); publicConfig({} as any, r); assert.equal(r.body.monthlyDigest, false);
  process.env.MONTHLY_DIGEST_ENABLED = 'true'; process.env.DIGEST_SECRET = 's';
  r = res(); publicConfig({} as any, r); assert.equal(r.body.monthlyDigest, true);
  const text = (cards: ReturnType<typeof deckCards>) => JSON.stringify(cards);
  assert.ok(text(deckCards({ kind: 'promo', product: 'auto' })).includes('סיכום חודשי'), 'unknown flag: as before');
  assert.ok(text(deckCards({ kind: 'promo', product: 'auto', monthlyDigest: true })).includes('סיכום חודשי'));
  assert.ok(!text(deckCards({ kind: 'promo', product: 'auto', monthlyDigest: false })).includes('סיכום חודשי'), 'no promise while it is off');
  assert.ok(!text(deckCards({ kind: 'promo', product: 'legacy', monthlyDigest: false })).includes('סיכום חודשי'));

  // ── GX-23: feedback is open to both products (requireAuth only) ──
  const layer = (seoRouter as any).stack.find((l: any) => l.route?.path === '/feedback');
  assert.ok(layer, 'feedback route exists');
  const names = layer.route.stack.map((s: any) => s.name);
  assert.ok(names.includes('requireAuth'), 'signed in');
  assert.equal(names.length, 3, 'limiter + requireAuth + handler, no product gate');

  // ── /api/me/status ──
  assert.ok((meRouter as any).stack.some((l: any) => l.route?.path === '/status'));
  (supabase as any).from = (t: string) => {
    const q: any = {
      select: () => q, eq: () => q,
      maybeSingle: async () => {
        if (t === 'user_products') return { data: { status: 'active', current_period_end: '2027-01-01T00:00:00Z', source: 'manual' }, error: null };
        if (t === 'business_truth') return { data: { approved_at: '2026-10-01T00:00:00Z' }, error: null };
        if (t === 'seo_automation') return { data: { posts_mode: 'auto', replies_mode: 'auto_positive', consent_at: null }, error: null };
        return { data: null, error: null };
      },
    };
    return q;
  };
  r = res(); await getMyStatus({ authEmail: 'customer@x.co' } as any, r);
  assert.equal(r.code, 200);
  assert.deepEqual(r.body.entitlement, { state: 'ending', endsAt: '2027-01-01T00:00:00Z', kind: 'beta' });
  assert.equal(r.body.needsConsent, true, 'approved, consent cleared: ask again');
  assert.equal(r.body.connectBlocked, true);
  assert.equal(r.body.monthlyDigest, true);
  r = res(); await getMyStatus({} as any, r); assert.equal(r.code, 401);

  console.log('fallthrough misc checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
