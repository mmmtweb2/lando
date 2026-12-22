// Run: npx tsx scripts/test-dashboard-areas.ts   (imports client ES modules)
// The dashboard's one navigation model (docs/dashboard-v4-spec.md): who sees which group, where a
// URL lands, and that the old deep links keep working.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ROWS, TABS, row, shows } from '../client/src/dashboard/v4/ia';
import { LEGACY_AREA, queryFor, routeFromQuery } from '../client/src/dashboard/v4/routing';
import { bidiParts, needsIsolation } from '../client/src/dashboard/v4/bidi';
import { allEmailsOff, endNotice, parseEmailPrefs, parseMeStatus, ENDING_NOTICE_DAYS } from '../client/src/dashboard/v4/me';
import { taskCopy } from '../client/src/dashboard/v4/task';
import { buildPageyNote } from '../client/src/dashboard/pagey/note';
import { AREA_LABEL, accountKind, areaFromQuery, navFor, navParent, queryWithArea, resolveArea } from '../client/src/dashboard/shell/areas';

// three kinds of account
assert.equal(accountKind({ hasSeo: false, pageCount: 3, pageCredits: 2, pageCreditsTotal: 5 }), 'pages');
assert.equal(accountKind({ hasSeo: true, pageCount: 0, pageCredits: 0, pageCreditsTotal: 0 }), 'promo');
assert.equal(accountKind({ hasSeo: true, pageCount: 1, pageCredits: 0, pageCreditsTotal: 0 }), 'promo', 'the included page alone is not the pages product');
assert.equal(accountKind({ hasSeo: true, pageCount: 2, pageCredits: 0, pageCreditsTotal: 0 }), 'both');
assert.equal(accountKind({ hasSeo: true, pageCount: 1, pageCredits: 0, pageCreditsTotal: 5 }), 'both');

// promotion only: no pages group, no credits anywhere, one soft link to more pages
const promo = navFor('promo', 'auto');
assert.deepEqual(promo.groups.map((g) => g.product), ['promo']);
assert.deepEqual(promo.groups[0].items, ['home', 'reviews', 'site', 'business', 'automation']);
assert.equal(promo.offer, 'pages');
assert.ok(!promo.groups.flatMap((g) => g.items).includes('credits'));
// pages only: the pages group and one quiet entry to the promotion product
const pages = navFor('pages', 'unknown');
assert.deepEqual(pages.groups.map((g) => g.product), ['pages']);
assert.deepEqual(pages.groups[0].items, ['pages', 'leads', 'credits']);
assert.equal(pages.offer, 'promo');
// both: two groups, promotion first, no offer
const both = navFor('both', 'auto');
assert.deepEqual(both.groups.map((g) => g.product), ['promo', 'pages']);
assert.equal(both.offer, null);
assert.deepEqual(both.bottom, ['settings']);
// an account where the automatic product is not open keeps its screens; older dashboards get one entry
assert.deepEqual(navFor('promo', 'legacy').groups[0].items, ['home', 'reviews', 'progress', 'more']);
assert.deepEqual(navFor('promo', 'classic').groups[0].items, ['home']);
assert.deepEqual(navFor('promo', 'setup').groups[0].items, ['home']);

// every entry has a name; no entry appears twice (the old "סקירה כללית" / "הדפים שלי" pair)
for (const kind of ['promo', 'pages', 'both'] as const) for (const mode of ['auto', 'legacy', 'setup', 'classic', 'unknown'] as const) {
  const n = navFor(kind, mode);
  const all = [...n.groups.flatMap((g) => g.items), ...n.bottom];
  assert.equal(new Set(all).size, all.length);
  for (const a of all) assert.ok(AREA_LABEL[a]);
}

// where a request lands
assert.equal(resolveArea('promo', null), 'home');
assert.equal(resolveArea('pages', null), 'pages');
assert.equal(resolveArea('both', null), 'home');
assert.equal(resolveArea('promo', 'pages'), 'site', 'promotion only: the page lives under the promotion product');
assert.equal(resolveArea('promo', 'credits'), 'home');
assert.equal(resolveArea('pages', 'reviews'), 'pages');
assert.equal(resolveArea('both', 'credits'), 'credits');
assert.equal(resolveArea('pages', 'settings'), 'settings');

// URL: the canonical form and the old deep links
assert.equal(areaFromQuery('?area=reviews'), 'reviews');
assert.equal(areaFromQuery('?area=nonsense'), null);
assert.equal(areaFromQuery('?area=plan'), 'settings');
assert.equal(areaFromQuery('?leads=1'), 'leads');
assert.equal(areaFromQuery('?renew=abc'), 'pages');
assert.equal(areaFromQuery('?upgrade=1'), 'credits');
assert.equal(areaFromQuery('?bundles=1'), 'credits');
assert.equal(areaFromQuery('?screen=card&dash=v3&preview=ongoing'), 'business');
assert.equal(areaFromQuery('?screen=automation'), 'automation');
assert.equal(areaFromQuery('?gbp=connected'), 'profile');
assert.equal(areaFromQuery('?seo_subscription=ok'), null, 'the return banner shows on the default area');
assert.equal(areaFromQuery('?dash=v2'), null);
assert.equal(areaFromQuery(''), null);
// the rest of the query survives; one-shot params are dropped
assert.equal(queryWithArea('?dash=v3&preview=ongoing&sample=approved', 'site', false), '?dash=v3&preview=ongoing&sample=approved&area=site');
assert.equal(queryWithArea('?leads=1', 'leads', false), '?area=leads');
assert.equal(queryWithArea('?screen=card&preview=ongoing', 'business', false), '?preview=ongoing&area=business');
assert.equal(queryWithArea('?area=reviews&seo_subscription=ok', 'home', false), '?area=home&seo_subscription=ok');

// which entry is lit for a screen without one
assert.equal(navParent('activity', 'auto'), 'home');
assert.equal(navParent('extras', 'auto'), 'home');
assert.equal(navParent('profile', 'auto'), 'business');
assert.equal(navParent('profile', 'legacy'), 'more');
assert.equal(navParent('reviews', 'classic'), 'home');
assert.equal(navParent('credits', 'auto'), 'credits');

// ── Dashboard v4 (README part 174): the five areas and the parity of capabilities ─────────────────────────
// 1. the URL: every old area name and deep link still lands somewhere real
assert.deepEqual(TABS.map((t) => t.id), ['home', 'site', 'google', 'reviews', 'more']);
for (const a of Object.keys(AREA_LABEL).concat('plan')) {
  const r = routeFromQuery(`?area=${a}`);
  assert.ok(LEGACY_AREA[a], `old area ${a} has a new place`);
  assert.equal(r.tab, LEGACY_AREA[a].tab, a);
}
assert.deepEqual(routeFromQuery('?area=reviews'), { tab: 'reviews', screen: null, site: null }, 'email: reviews wait');
assert.deepEqual(routeFromQuery('?area=inquiries'), { tab: 'more', screen: 'inquiries', site: null });
assert.deepEqual(routeFromQuery('?area=leads'), { tab: 'more', screen: 'inquiries', site: null });
assert.deepEqual(routeFromQuery('?area=listings'), { tab: 'google', screen: 'listings', site: null }, 'email: other directories');
assert.deepEqual(routeFromQuery('?area=connection'), { tab: 'google', screen: 'connection', site: null }, 'email: reconnect');
assert.deepEqual(routeFromQuery('?area=business'), { tab: 'google', screen: null, site: null });
assert.deepEqual(routeFromQuery('?area=profile'), { tab: 'google', screen: 'connection', site: null });
assert.deepEqual(routeFromQuery('?leads=1'), { tab: 'more', screen: 'inquiries', site: null });
assert.deepEqual(routeFromQuery('?renew=p1'), { tab: 'site', screen: null, site: 'p1' });
assert.deepEqual(routeFromQuery('?bundles=1'), { tab: 'more', screen: 'credits', site: null });
assert.deepEqual(routeFromQuery('?gbp=connected'), { tab: 'google', screen: 'connection', site: null });
assert.deepEqual(routeFromQuery('?area=nonsense'), { tab: 'home', screen: null, site: null });
assert.equal(queryFor('?preview=ongoing&leads=1', { tab: 'more', screen: 'inquiries', site: null }), '?preview=ongoing&area=inquiries');
assert.equal(queryFor('?area=reviews', { tab: 'home', screen: null, site: null }), '');

// 2. the rows: unique ids, words that follow the glossary (no "שלך", no "לידים", no "דף נחיתה", no ✦ / AI / QR)
const ids = ROWS.map((r) => r.id);
assert.equal(new Set(ids).size, ids.length, 'row ids are unique');
const FORBIDDEN = /שלך|לידים|דף נחיתה|דפי נחיתה|באוויר|טיוטה|✦|\bAI\b|\bQR\b|CSV|קוד הטמעה/;
for (const r of ROWS) {
  for (const t of [r.label, r.desc, r.help ?? '']) assert.ok(!FORBIDDEN.test(t), `${r.id}: "${t}" breaks the glossary`);
  assert.ok(r.desc.length > 0, `${r.id}: one visible description line`);
  assert.ok(r.id.startsWith(`${r.tab}.`), `${r.id} is in its own tab`);
}
// at most 7 main rows per tab and product (6, and "פוסטים" as the approved 7th in גוגל)
for (const t of TABS) for (const p of ['seo', 'pages'] as const) {
  const main = ROWS.filter((r) => r.tab === t.id && r.place === 'main' && shows(r, p, false));
  assert.ok(main.length <= 7, `${t.id}/${p}: ${main.length} main rows`);
}
// the pages-only home: "שיתוף האתר" instead of "שלט ביקורות"
assert.ok(shows(row('home.share'), 'pages', false) && !shows(row('home.sign'), 'pages', false));
assert.ok(shows(row('home.sign'), 'seo', false) && !shows(row('home.share'), 'seo', false));
// a team member never gets an owner-only action
assert.ok(shows(row('site.delete'), 'pages', true), 'README part 181: a member deletes a site too');
assert.ok(!shows(row('more.credits'), 'pages', true) && !shows(row('site.whitelabel'), 'pages', true), 'billing stays the owner\'s');

// 3. parity: every capability of the product has a row in its area, and a stage-1 row is really used on screen
interface ParityItem { id: string; feature: string; tab?: string; row?: string; stage?: 1 | 2; status?: 'removed' | 'done'; reason?: string; done?: string }
const parity = JSON.parse(readFileSync(join(__dirname, '../client/src/dashboard/v4/parity.json'), 'utf8')) as ParityItem[];
assert.ok(parity.length >= 69, 'the 69 capabilities of parity.csv, and the gaps after them');
const v4dir = join(__dirname, '../client/src/dashboard/v4');
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : /\.tsx$/.test(f) ? [p] : []; });
const code = walk(v4dir).map((f) => readFileSync(f, 'utf8')).join('\n');
// a row is used when a screen names its id as a string (row('x'), <Row id="x" />, data-row="x")
const used = (id: string) => code.includes(`'${id}'`) || code.includes(`"${id}"`);
for (const it of parity) {
  if (it.status === 'removed') { assert.ok(it.reason && it.reason.length > 10, `${it.id} (${it.feature}) is removed only with a reason`); continue; }
  assert.ok(it.tab && it.row, `${it.id} (${it.feature}) has an area and a row`);
  const r = ROWS.find((x) => x.id === it.row);
  assert.ok(r, `${it.id} (${it.feature}): row ${it.row} exists in the IA`);
  assert.equal(r!.tab, it.tab, `${it.id}: row ${it.row} is in ${it.tab}`);
  assert.ok(r!.caps.includes(it.id), `${it.id} (${it.feature}) is registered on row ${it.row}`);
  if (it.stage === 1) {
    assert.ok(!r!.planned, `${it.id} (${it.feature}) is stage 1, but row ${it.row} is only planned`);
    assert.ok(used(it.row!), `${it.id} (${it.feature}): row ${it.row} is not used by any v4 screen`);
  }
}
// every row that is not planned is used on screen (nothing declared and forgotten)
for (const r of ROWS) if (!r.planned) assert.ok(used(r.id), `row ${r.id} is not used by any v4 screen`);
// every capability registered on a row is in the parity list
const known = new Set(parity.map((p) => p.id));
for (const r of ROWS) for (const c of r.caps) assert.ok(known.has(c), `${r.id}: unknown capability ${c}`);

// ── README part 175 contracts, as the v4 screens read them ─────────────────────────────────────────────────
// GET /api/me/status
const NOW = new Date('2026-12-22T10:00:00Z');
const day = (n: number) => new Date(NOW.getTime() + n * 864e5).toISOString();
assert.equal(parseMeStatus(null), null);
assert.equal(parseMeStatus({ entitlement: { state: 'weird' } }), null, 'an unknown state is not guessed');
assert.deepEqual(parseMeStatus({ entitlement: { state: 'ending', endsAt: day(5), kind: 'beta' }, needsConsent: true, connectBlocked: false, monthlyDigest: false }),
  { entitlement: { state: 'ending', endsAt: day(5), kind: 'beta' }, needsConsent: true, connectBlocked: false, monthlyDigest: false });
assert.deepEqual(parseMeStatus({ entitlement: { state: 'none', endsAt: null, kind: null } })!.entitlement, { state: 'none', endsAt: null, kind: null });
// GX-05: ended → said; ending soon → said; far away, active, none → nothing
assert.deepEqual(endNotice({ state: 'ended', endsAt: day(-3), kind: 'paid' }, NOW), { ended: true, at: day(-3), beta: false });
assert.deepEqual(endNotice({ state: 'ending', endsAt: day(6), kind: 'beta' }, NOW), { ended: false, at: day(6), beta: true });
assert.equal(endNotice({ state: 'ending', endsAt: day(ENDING_NOTICE_DAYS + 20), kind: 'beta' }, NOW), null, 'a beta ending in months is not news yet');
assert.deepEqual(endNotice({ state: 'ending', endsAt: day(-1), kind: 'paid' }, NOW)?.ended, true, 'past its date = ended');
assert.equal(endNotice({ state: 'active', endsAt: null, kind: 'paid' }, NOW), null);
assert.equal(endNotice({ state: 'none', endsAt: null, kind: null }, NOW), null, '"none" is never "ended"');
assert.equal(endNotice(null, NOW), null);
// GET/PUT /api/me/email-prefs: the server's items, in its order and words
const prefsBody = { prefs: {}, monthlyDigest: false, items: [
  { type: 'review_waiting', label: 'ביקורות ופוסטים שמחכים לאישור שלכם', on: true, available: true },
  { type: 'monthly_digest', label: 'סיכום חודשי', on: true, available: false },
  { type: 'drafts_expiring', label: 'אזהרה לפני מחיקה של אתר שלא פורסם', on: false, available: true },
] };
const items = parseEmailPrefs(prefsBody)!;
assert.deepEqual(items.map((i) => i.type), ['review_waiting', 'monthly_digest', 'drafts_expiring']);
assert.equal(parseEmailPrefs({ review_waiting: true }), null, 'a body without items is not the endpoint');
assert.equal(allEmailsOff(items), false);
assert.equal(allEmailsOff(items.map((i) => (i.available ? { ...i, on: false } : i))), true, 'a kind that is not sent does not count');
// the client's keys are the server's keys
{
  const src = readFileSync(join(__dirname, '../src/services/emailPrefs.ts'), 'utf8');
  const keys = /EMAIL_TYPES = \[([\s\S]*?)\] as const/.exec(src)![1].match(/'([a-z_]+)'/g)!.map((k) => k.slice(1, -1));
  assert.deepEqual([...keys].sort(), ['draft_reminders', 'drafts_expiring', 'gbp_disconnected', 'listings_reminder', 'monthly_digest', 'review_waiting', 'setup_reminder', 'subscription_ending']);
  const more = readFileSync(join(__dirname, '../client/src/dashboard/v4/areas/More.tsx'), 'utf8');
  assert.ok(!/PREF_LABEL|review_alerts|lead_alerts/.test(more), 'no guessed email keys or labels left in the client');
}

// the task card: one headline and one line, never the list of what was done (it is the "השבוע עשיתי" row)
{
  const busy = buildPageyNote({
    product: 'promo', now: NOW, member: false, details: { approvedAt: day(-60) },
    activity: [
      { id: 'a', kind: 'post_published', title: 'פרסמתי פוסט', detail: null, createdAt: day(-1) },
      { id: 'b', kind: 'reply_published', title: 'פרסמתי תשובה', detail: null, createdAt: day(-2) },
    ],
    activityFailed: false, automation: { postsMode: 'auto', repliesMode: 'auto_positive', websiteMode: 'auto', consentAt: day(-60), live: true, editWindowHours: 48 },
    posts: [], pendingReplies: 2, gbp: { enabled: true, connected: true, needsReconnect: false }, leads: [], reviewRequestsThisMonth: 3,
  } as Parameters<typeof buildPageyNote>[0])!;
  assert.equal(busy.ask?.id, 'approve_replies');
  assert.ok(busy.done.length > 0, 'the note itself still knows what was done');
  const c = taskCopy(busy, { pendingReplies: 2 });
  assert.equal(c.title, '2 תשובות לביקורות מחכות לכם');
  assert.ok(c.line && !c.line.includes('\n') && c.line.length < 80, 'one short line');
  for (const d of busy.done) assert.ok(!c.title.includes(d) && !(c.line ?? '').includes(d), 'no report line in the card');
  assert.equal(taskCopy(busy, { pendingReplies: 1 }).title, 'תשובה לביקורת מחכה לכם');
  const calm = { ...busy, ask: null, tail: 'אין שום דבר שמחכה לכם.' };
  assert.deepEqual(taskCopy(calm), { title: 'אין שום דבר שמחכה לכם.', line: null });
}

// numbers inside Hebrew: time ranges, phones and dates are isolated left to right
assert.deepEqual(bidiParts("א'-ה' 08:00–18:00 · ו' 08:00–13:00").filter((p) => p.ltr).map((p) => p.text), ['08:00–18:00', '08:00–13:00']);
assert.deepEqual(bidiParts('חייגו 050-1234567 עכשיו').filter((p) => p.ltr).map((p) => p.text), ['050-1234567']);
assert.deepEqual(bidiParts('+972 50-123-4567').map((p) => p.text), ['+972 50-123-4567']);
assert.deepEqual(bidiParts('עד 22.12.2026, ואז').filter((p) => p.ltr).map((p) => p.text), ['22.12.2026']);
assert.equal(bidiParts("א'-ה' 08:00–18:00 · ו' 08:00–13:00").map((p) => p.text).join(''), "א'-ה' 08:00–18:00 · ו' 08:00–13:00", 'nothing is lost');
assert.equal(needsIsolation('3 שירותים'), false, 'a lone number needs nothing');
assert.equal(needsIsolation('בלי מספרים'), false);
// every hours / phone value in v4 goes through Row (which isolates) or an explicit <bdi dir="ltr">
assert.ok(!/<bdi>/.test(code), 'every <bdi> in v4 says dir="ltr"');

console.log('dashboard areas: ok');
