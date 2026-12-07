// Run: npx tsx scripts/test-funnel-alerts.ts   (README part 161)
// Marketing funnel math from fixtures, first-touch source attribution, failure-alert dedupe window and formatting.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'node:assert/strict';
import { supabase } from '../src/config/supabase';
import {
  accountSource, lastWeeks, marketingFunnel, maskEmail, normalizeSource, stepReached, weekStart, UNKNOWN_SOURCE, type FunnelInput,
} from '../src/services/marketingFunnel';
import {
  FAILURE_WINDOW_MS, FailureDedupe, SPIKE_COUNT, cleanDetail, failureKey, formatFailure, listFailures, noteServerError,
  reportFailure, resetFailureState, type FailureMailer, type FailureRow, type FailureStore,
} from '../src/services/alerts';
import { recordSignupSource } from '../src/services/profile.service';
import { sourceFrom } from '../client/src/lib/firstTouch';

const NOW = new Date('2026-12-06T10:00:00Z'); // a Sunday
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86400000).toISOString();

(async () => {
  // ── Source attribution ─────────────────────────────────────────────────────
  assert.equal(normalizeSource('WA'), 'whatsapp');
  assert.equal(normalizeSource(' WhatsApp '), 'whatsapp');
  assert.equal(normalizeSource('l.facebook.com'), 'facebook');
  assert.equal(normalizeSource('www.google.co.il'), 'google');
  assert.equal(normalizeSource('Prospect'), 'prospect');
  assert.equal(normalizeSource('https://www.example.co.il/path?x=1'), 'example.co.il');
  assert.equal(normalizeSource(''), null);
  assert.equal(normalizeSource('<script>'), null, 'unsafe characters are dropped');
  assert.equal(normalizeSource(42), null);

  assert.equal(accountSource({ email: 'a', created_at: null, signup_source: 'prospect' }, { email: 'a', source: 'x.com', utm_source: 'wa' }), 'prospect', 'stored signup source wins');
  assert.equal(accountSource({ email: 'a', created_at: null, signup_source: null }, { email: 'a', source: 'x.com', utm_source: 'wa' }), 'whatsapp', 'then the journey utm');
  assert.equal(accountSource({ email: 'a', created_at: null }, { email: 'a', source: 'm.facebook.com', utm_source: null }), 'facebook', 'then the journey referrer');
  assert.equal(accountSource({ email: 'a', created_at: null, referred_by_code: 'ABC123' }), 'referral', 'then a ?ref= signup');
  assert.equal(accountSource({ email: 'a', created_at: null }), UNKNOWN_SOURCE, 'before migration 059 and nothing else known');

  // client first touch
  assert.equal(sourceFrom('?utm_source=Prospect&ref=X', '', 'pagey.co.il'), 'prospect');
  assert.equal(sourceFrom('?ref=ABC', 'https://wa.me/x', 'pagey.co.il'), 'referral');
  assert.equal(sourceFrom('', 'https://l.facebook.com/l.php?u=x', 'pagey.co.il'), 'l.facebook.com');
  assert.equal(sourceFrom('', 'https://pagey.co.il/seo', 'pagey.co.il'), 'direct', 'own site is not a referrer');
  assert.equal(sourceFrom('', 'https://cafe.pagey.co.il/', 'pagey.co.il'), 'direct', 'own subdomain is not a referrer');
  assert.equal(sourceFrom('', '', 'pagey.co.il'), 'direct');
  assert.equal(sourceFrom('?utm_source=%3Cb%3E', '', 'pagey.co.il'), 'direct', 'unsafe utm ignored');

  // write-once server capture (mocked DB)
  const calls: { table: string; patch: unknown; filters: string[] }[] = [];
  let colMissing = false;
  (supabase as any).from = (table: string) => {
    const c = { table, patch: null as unknown, filters: [] as string[] };
    calls.push(c);
    const q: any = {
      update: (p: unknown) => { c.patch = p; return q; },
      eq: (k: string, v: unknown) => { c.filters.push(`eq:${k}=${v}`); return q; },
      is: (k: string, v: unknown) => { c.filters.push(`is:${k}=${v}`); return q; },
      gte: (k: string) => { c.filters.push(`gte:${k}`); return q; },
      select: () => Promise.resolve(colMissing ? { data: null, error: { message: 'column "signup_source" does not exist', code: '42703' } } : { data: [{ email: 'x' }], error: null }),
    };
    return q;
  };
  assert.equal(await recordSignupSource(' New@X.co ', 'WA', NOW), true);
  assert.deepEqual(calls[0].patch, { signup_source: 'whatsapp' });
  assert.ok(calls[0].filters.includes('eq:email=new@x.co') && calls[0].filters.includes('is:signup_source=null') && calls[0].filters.includes('gte:created_at'), 'only empty, only new accounts');
  assert.equal(await recordSignupSource('a@x.co', '<bad>', NOW), false); assert.equal(calls.length, 1, 'invalid source never hits the DB');
  colMissing = true;
  assert.equal(await recordSignupSource('a@x.co', 'prospect', NOW), false, 'before migration 059: silent no-op');

  // ── Funnel math ────────────────────────────────────────────────────────────
  assert.equal(weekStart(new Date('2026-12-09T23:00:00Z')), '2026-12-06');
  const weeks = lastWeeks(NOW, 8);
  assert.equal(weeks.length, 8); assert.equal(weeks[0], '2026-12-06'); assert.equal(weeks[7], '2026-10-18');

  const ev = (event: string, anon: string, d: number, utm: string | null = null) => ({ event, anon_id: anon, source: null, utm_source: utm, created_at: daysAgo(d) });
  const input: FunnelInput = {
    now: NOW,
    auditEvents: [
      ev('audit_started', 'v1', 1, 'prospect'), ev('audit_completed', 'v1', 1, 'prospect'),
      ev('audit_started', 'v1', 0.5, 'prospect'),            // same visitor again: counted once
      ev('audit_started', 'v2', 3, 'wa'), ev('audit_completed', 'v2', 3, 'wa'),
      ev('audit_started', 'v3', 10),                          // direct, did not finish
      ev('audit_started', 'v4', 100, 'prospect'),             // outside the 8-week window
    ],
    profiles: [
      { email: 'paid.old@x.co', created_at: daysAgo(48), signup_source: 'prospect' },   // paid 45 days ago, still active
      { email: 'paid.gone@x.co', created_at: daysAgo(47), signup_source: 'prospect' },  // paid 40 days ago, page expired
      { email: 'paid.new@x.co', created_at: daysAgo(12), signup_source: 'WA' },         // paid 10 days ago
      { email: 'conn@x.co', created_at: daysAgo(2), signup_source: null },              // connected Google, journey says wa
      { email: 'plain@x.co', created_at: daysAgo(1), signup_source: null },             // nothing else known
      { email: 'ancient@x.co', created_at: daysAgo(200), signup_source: 'prospect' },   // outside the window
    ],
    journeys: [{ email: 'conn@x.co', anon_id: 'v2', source: null, utm_source: 'wa' }],
    connections: [{ email: 'CONN@x.co', connected_at: daysAgo(1) }, { email: 'paid.old@x.co', connected_at: daysAgo(48) }],
    payments: [
      { user_email: 'paid.gone@x.co', status: 'paid', paid_at: daysAgo(40), created_at: daysAgo(40) },
      { user_email: 'paid.new@x.co', status: 'paid', paid_at: daysAgo(10), created_at: daysAgo(10) },
      { user_email: 'plain@x.co', status: 'failed', paid_at: null, created_at: daysAgo(1) },
    ],
    subscriptions: [{ id: 's1', email: 'paid.old@x.co', status: 'active', created_at: daysAgo(46) }],
    subCharges: [{ subscription_id: 's1', kind: 'charge_ok', created_at: daysAgo(45) }, { subscription_id: 's1', kind: 'charge_ok', created_at: daysAgo(15) }],
    products: [],
    manualPremium: [],
    pages: [
      { owner_email: 'paid.gone@x.co', status: 'published', expires_at: daysAgo(1) },
      { owner_email: 'paid.new@x.co', status: 'published', expires_at: daysAgo(-300) },
    ],
  };
  const f = marketingFunnel(input);
  const n = Object.fromEntries(f.steps.map((s) => [s.key, s.n]));
  assert.deepEqual(n, { audit_started: 3, audit_completed: 2, signed_up: 5, connected: 2, paid: 3, active30: 1 });
  const conv = Object.fromEntries(f.steps.map((s) => [s.key, s.conv]));
  assert.equal(conv.audit_started, null);
  assert.equal(conv.audit_completed, 66.7);
  assert.equal(conv.signed_up, null, 'more sign-ups than audits: no meaningless >100%');
  assert.equal(conv.connected, 40);
  assert.equal(conv.paid, null, 'more payers than Google connections (a page buyer needs no Google): no conversion shown');
  assert.equal(conv.active30, 50, 'active30 is out of the two who paid 30+ days ago, not out of all payers');
  assert.match(f.steps[5].note ?? '', /מתוך 2/);

  // by week: sign-up cohorts and audit weeks
  const wk = (k: string) => f.byWeek.find((r) => r.key === k)!;
  assert.equal(f.byWeek.length, 8);
  assert.equal(wk('2026-11-29').signed_up, 2, 'conn (2d) + plain (1d) signed up in the week of 29.11');
  assert.equal(wk('2026-11-29').audit_started, 2, 'v1 + v2');
  assert.equal(wk('2026-11-22').signed_up, 1); assert.equal(wk('2026-11-22').paid, 1, 'paid.new is counted in its sign-up week');
  assert.equal(wk('2026-10-18').signed_up, 2); assert.equal(wk('2026-10-18').active30, 1);
  // by source
  const src = (k: string) => f.bySource.find((r) => r.key === k);
  assert.equal(src('prospect')!.signed_up, 2); assert.equal(src('prospect')!.audit_started, 1); assert.equal(src('prospect')!.active30, 1);
  assert.equal(src('whatsapp')!.signed_up, 2, 'paid.new (stored WA) + conn (journey wa) fold into one source');
  assert.equal(src('whatsapp')!.audit_completed, 1);
  assert.equal(src('direct')!.audit_started, 1);
  assert.equal(src(UNKNOWN_SOURCE)!.signed_up, 1);
  assert.equal(f.bySource[0].signed_up >= f.bySource[f.bySource.length - 1].signed_up, true, 'sorted by sign-ups');

  // latest sign-ups
  assert.equal(f.latest.length, 6);
  assert.equal(f.latest[0].email, 'pl***@x.co', 'newest first, masked');
  assert.deepEqual(f.latest.map((u) => u.step), ['signed_up', 'connected', 'paid', 'paid', 'active30', 'signed_up']);
  assert.equal(f.latest[1].didAudit, true, 'conn came through audit v2');
  assert.ok(f.latest.every((u) => !u.email.includes('paid.old')), 'no full email ever leaves');
  assert.equal(maskEmail('a@x.co'), 'a***@x.co'); assert.equal(maskEmail('moshe@gmail.com'), 'mo***@gmail.com'); assert.equal(maskEmail('nope'), '***');
  assert.equal(stepReached({ email: 'e', signedUpAt: 0, source: 's', connected: false, firstPaidAt: NOW.getTime() - 31 * 86400000, activeNow: false, didAudit: false }, NOW), 'paid', 'paid but no longer active');
  assert.equal(f.sourceCaptured, true);
  assert.equal(marketingFunnel({ ...input, sourceColumn: false }).sourceCaptured, false);
  const empty = marketingFunnel({ ...input, auditEvents: [], profiles: [], payments: [], subscriptions: [], subCharges: [], pages: [], connections: [], journeys: [] });
  assert.ok(empty.steps.every((s) => s.n === 0 && (s.conv === null)), 'empty funnel: zeros, no NaN');

  // ── Alerts: formatting ─────────────────────────────────────────────────────
  process.env.PUBLIC_APP_URL = 'https://pagey.co.il/';
  const m = formatFailure({ kind: 'post_failed', customer: 'dana@x.co', detail: 'quota <b>', at: NOW });
  assert.equal(m.subject, 'Pagey: פוסט שבועי לא פורסם בגוגל (dana@x.co)');
  assert.match(m.text, /^מה קרה: פוסט שבועי לא פורסם בגוגל\nלקוח: dana@x.co\nפרטים: quota <b>\nמה לעשות: /);
  assert.match(m.text, /לפאנל הניהול: https:\/\/pagey\.co\.il\/admin/);
  assert.match(m.text, /24 השעות/);
  assert.ok(m.html.includes('dir="rtl"') && m.html.includes('quota &lt;b&gt;') && !m.html.includes('<b>'), 'html escaped');
  assert.ok(m.html.includes('href="https://pagey.co.il/admin"'));
  const sys = formatFailure({ kind: 'server_errors', customer: 'system', detail: null, at: NOW });
  assert.equal(sys.subject, 'Pagey: קפיצה בשגיאות שרת'); assert.match(sys.text, /לקוח: כללי/); assert.ok(!/פרטים:/.test(sys.text));
  assert.equal(cleanDetail('GET /cb?code=SECRET123   failed'), 'GET /cb failed');
  assert.equal(cleanDetail('token ya29.' + 'a'.repeat(60) + ' x'), 'token … x');
  assert.equal(cleanDetail(''), null);
  assert.equal(failureKey('post_failed', ' Dana@X.co '), 'post_failed:dana@x.co');
  assert.equal(failureKey('server_errors', null), 'server_errors:system');

  // ── Alerts: dedupe window ──────────────────────────────────────────────────
  const d = new FailureDedupe();
  assert.equal(d.allow('k', 0), true); assert.equal(d.allow('k', FAILURE_WINDOW_MS - 1), false); assert.equal(d.allow('k', FAILURE_WINDOW_MS), true);
  assert.equal(d.allow('other', 1), true, 'keys are independent');

  const rows: FailureRow[] = []; let tableMissing = false; const sent: string[] = [];
  const store: FailureStore = {
    async sentSince(key, since) { if (tableMissing) return null; return rows.some((r) => r.dedupe_key === key && r.created_at >= since.toISOString()); },
    async insert(r) { if (tableMissing) return false; rows.push(r); return true; },
    async latest(limit) { return tableMissing ? null : rows.slice().reverse().slice(0, limit); },
  };
  let mailOn = true; let mailThrows = false;
  const mailer: FailureMailer = { async send(subject) { if (mailThrows) throw new Error('resend down'); if (!mailOn) return false; sent.push(subject); return true; } };
  const at = (ms: number) => new Date(NOW.getTime() + ms);
  resetFailureState();
  const deps = (ms: number, extra: object = {}) => ({ store, mailer, now: at(ms), ...extra });
  assert.equal(await reportFailure({ kind: 'post_failed', customer: 'Dana@x.co', detail: 'x' }, deps(0)), 'sent');
  assert.equal(await reportFailure({ kind: 'post_failed', customer: 'dana@x.co' }, deps(60_000)), 'deduped', 'same customer+kind within 24h');
  assert.equal(await reportFailure({ kind: 'review_reply_failed', customer: 'dana@x.co' }, deps(60_000)), 'sent', 'other kind');
  assert.equal(await reportFailure({ kind: 'post_failed', customer: 'avi@x.co' }, deps(60_000)), 'sent', 'other customer');
  // a restart (fresh memory) still respects the table
  assert.equal(await reportFailure({ kind: 'post_failed', customer: 'dana@x.co' }, deps(3_600_000, { dedupe: new FailureDedupe() })), 'deduped', 'table remembers across restarts');
  assert.equal(await reportFailure({ kind: 'post_failed', customer: 'dana@x.co' }, deps(FAILURE_WINDOW_MS + 1)), 'sent', 'after 24h it may go again');
  assert.equal(sent.length, 4); assert.equal(rows.length, 4);
  assert.equal(rows[0].customer, 'dana@x.co'); assert.equal(rows[0].emailed, true); assert.equal(rows[0].summary, 'פוסט שבועי לא פורסם בגוגל');
  mailOn = false;
  assert.equal(await reportFailure({ kind: 'page_publish_failed', customer: 'x@x.co' }, deps(0)), 'recorded', 'no email configured: still listed');
  mailThrows = true;
  assert.equal(await reportFailure({ kind: 'payment_failed', customer: 'y@x.co' }, deps(0)), 'recorded', 'a failing mailer never throws');
  mailThrows = false; mailOn = true;
  assert.equal(await reportFailure({ kind: 'nope' as any, customer: 'y@x.co' }, deps(0)), 'invalid');
  const crashStore: FailureStore = { sentSince: async () => { throw new Error('db down'); }, insert: async () => { throw new Error('db down'); }, latest: async () => null };
  assert.equal(await reportFailure({ kind: 'payment_mismatch', customer: null }, { store: crashStore, mailer, now: NOW }), 'sent', 'DB down: memory dedupe, email still goes');

  // admin list
  let list = await listFailures(50, store);
  assert.equal(list.notMigrated, false); assert.equal(list.alerts.length, rows.length); assert.equal(list.alerts[0].kind, 'payment_failed', 'newest first');
  tableMissing = true;
  list = await listFailures(50, store);
  assert.equal(list.notMigrated, true); assert.ok(list.alerts.length >= 6, 'before migration 059: this process\'s own alerts');

  // server error spike
  resetFailureState(); tableMissing = false; rows.length = 0; sent.length = 0;
  let crossed = false;
  for (let i = 0; i < SPIKE_COUNT - 1; i++) crossed = noteServerError(NOW.getTime() + i * 1000, { store, mailer }) || crossed;
  assert.equal(crossed, false, 'below the threshold');
  assert.equal(noteServerError(NOW.getTime() + 20 * 60 * 1000, { store, mailer }), false, 'old errors slide out of the 10-minute window');
  for (let i = 0; i < SPIKE_COUNT - 1; i++) crossed = noteServerError(NOW.getTime() + 21 * 60 * 1000 + i, { store, mailer }) || crossed;
  assert.equal(crossed, true);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(sent.length, 1); assert.equal(rows[0].kind, 'server_errors'); assert.equal(rows[0].customer, 'system');

  console.log('test-funnel-alerts: all passed');
})().catch((e) => { console.error(e); process.exit(1); });
