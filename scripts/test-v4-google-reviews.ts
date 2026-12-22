// Run: npx tsx scripts/test-v4-google-reviews.ts   (no network, no database)
// Dashboard v4 stage 3 (README part 177): "הפסקה זמנית של Pagey" is respected by every sweep that publishes by
// itself; the manual business details (GX-08) are checked with the wizard's rules and make a card the site can be
// created from, merged with Google's on connect; the reviews area never promises publishing when only copying is
// possible; and the promo post ("פוסט על מבצע או חדשה") states only facts: no deal the owner did not write.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
process.env.AUTOPILOT_ENABLED = 'true';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GbpReview } from '../src/services/gbpGoogle';
import { emptyCard, landingInputFromCard, readiness, type TruthCard } from '../src/services/businessTruth';
import { sweepPosts, type PostRow, type SweepDeps } from '../src/services/gbpPosts.service';
import { cleanPost, promoLine, writePromo, quietNow } from '../src/services/gbpPosts';
import { sweepReplies, type ReplyDeps } from '../src/services/autoReplies.service';
import { sweepQueued, type QueueDeps } from '../src/services/reviewCatchup.service';
import { cardAfterSync, isManualCard, manualCard } from '../src/services/businessTruth.service';
import { MANUAL_CATEGORIES, MANUAL_MESSAGES, OTHER_CATEGORY, servicesList, validateManualBusiness } from '../src/shared/manualBusiness';
import { validatePageInput } from '../src/shared/pageInput';
import { REPLY_WORDS, bulkLabel, pauseLine, pendingLead, replyActions } from '../client/src/dashboard/v4/replies';
import { ROWS, row } from '../client/src/dashboard/v4/ia';

// Tuesday 12:00 in Israel: not a quiet time.
const NOW = new Date('2026-12-22T10:00:00Z');
assert.equal(quietNow(NOW), false, 'the test time is open for publishing');
const DAY = 86_400_000;
const ago = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString();

const card: TruthCard = {
  ...emptyCard(), name: 'אינסטלציה דני', phone: '03-5551234', category: 'אינסטלטור', city: 'גבעתיים', open: true,
  services: [{ name: 'תיקון נזילות', description: 'איתור ותיקון נזילות בבית', source: 'google' }, { name: 'ניקוי מזגנים', description: '', source: 'customer' }],
  areas: ['גבעתיים', 'רמת גן'], description: 'אינסטלטור מוסמך עם זמינות גם בערב.',
};

(async () => {
  // ── 1. "הפסקה זמנית של Pagey": every sweep that publishes by itself waits ─────────────────────────────────────
  {
    let paused = true;
    const created: string[] = [];
    const sent: string[] = [];
    const due: PostRow = {
      id: 'p1', owner_email: 'a@x.co', location_name: 'locations/1', week_key: '2026-W52', topic: 'service:תיקון נזילות', body: 'x'.repeat(120), cta: 'CALL',
      status: 'scheduled', edited: false, approved: true, publish_after: ago(1), published_at: null, attempts: 0, last_error: null, created_at: ago(3),
    };
    const deps: SweepDeps = {
      accounts: async () => ['a@x.co'],
      context: async () => ({ card, location: 'locations/1', mode: 'auto', recent: [due] }),
      write: async () => null,
      create: async (r) => { created.push(r.week_key); return null; },
      due: async () => [due],
      claim: async () => due,
      send: async (_e, r) => { sent.push(r.id); return 'localPosts/1'; },
      finish: async () => undefined,
      tidy: async () => undefined,
      log: async () => undefined,
      paused: async () => paused,
    };
    let r = await sweepPosts(NOW, deps);
    assert.deepEqual([sent.length, created.length, r.published, r.waiting], [0, 0, 0, 1], 'paused: no post is written or published, not even an approved one');
    paused = false;
    r = await sweepPosts(NOW, deps);
    assert.deepEqual([sent, r.published], [['p1'], 1], 'resumed: the approved post goes out at the next round');
    const { paused: _p, ...noPause } = deps;
    sent.length = 0;
    await sweepPosts(NOW, noPause as SweepDeps);
    assert.equal(sent.length, 1, 'deps without the check (older tests) are never paused');
  }
  {
    let paused = true;
    const sent: string[] = [];
    const claimed = new Map<string, boolean>();
    const rv = (id: string, rating: number, days: number): GbpReview => ({ id, rating, createdAt: ago(days), reviewer: 'דנה כהן', hasReply: false, text: 'שירות מהיר ואדיב' });
    const deps: ReplyDeps = {
      accounts: async () => ['a@x.co'],
      mode: async () => 'auto_positive',
      consentAt: async () => ago(90),
      autoToday: async () => 0,
      reviews: async () => ({ reviews: [rv('rev-five', 5, 3), rv('rev-two', 2, 3)], account: 'accounts/1', location: 'locations/1', business: 'אינסטלציה דני', services: [] }),
      handled: async (_e, ids) => new Set(ids.filter((id) => claimed.has(id))),
      write: async () => null,
      claim: async (row) => { if (claimed.has(row.review_id)) return false; claimed.set(row.review_id, row.auto); return true; },
      send: async (_e, _a, _l, id) => { sent.push(id); },
      markPublished: async () => undefined,
      log: async () => undefined,
      paused: async () => paused,
    };
    let r = await sweepReplies(NOW, deps);
    assert.deepEqual([sent.length, r.published, r.drafted], [0, 0, 1], 'paused: the thank-you is not published; the 1-3 star draft is still prepared');
    assert.ok(!claimed.has('rev-five'), 'the positive review is left for after the pause (not claimed, not lost)');
    paused = false;
    r = await sweepReplies(NOW, deps);
    assert.deepEqual([sent, r.published], [['rev-five'], 1], 'resumed: the thank-you goes out');
  }
  {
    let paused = true;
    const sent: string[] = [];
    const qd: QueueDeps = {
      accounts: async () => ['a@x.co'],
      entitled: async () => true,
      publishedToday: async () => 0,
      queued: async () => [{ id: 'q1', review_id: 'rev-q1', location_name: 'locations/1', rating: 5, reviewer_first: 'דנה', draft: 'תודה רבה!' }],
      target: async () => ({ account: 'accounts/1', location: 'locations/1' }),
      send: async (_e, _a, _l, id) => { sent.push(id); },
      markPublished: async () => undefined,
      backToOwner: async () => undefined,
      log: async () => undefined,
      paused: async () => paused,
    };
    let r = await sweepQueued(NOW, qd);
    assert.deepEqual([sent.length, r.published], [0, 0], 'paused: approved catch-up replies stay queued');
    paused = false;
    r = await sweepQueued(NOW, qd);
    assert.deepEqual([sent, r.published], [['rev-q1'], 1], 'resumed: the queue moves again');
  }
  // the real sweeps read the pause (a failed read counts as paused: nothing goes out by mistake)
  {
    const src = (f: string) => readFileSync(join(__dirname, '../src/services', f), 'utf8');
    for (const f of ['gbpPosts.service.ts', 'autoReplies.service.ts', 'reviewCatchup.service.ts']) assert.match(src(f), /paused: isPaused/, `${f}: the real dependencies check the pause`);
    assert.match(src('automation.service.ts'), /treating as paused[\s\S]{0,80}return true/, 'a failed pause read means "paused"');
    const mig = readFileSync(join(__dirname, '../migrations/068_automation_pause.sql'), 'utf8');
    assert.match(mig, /ADD COLUMN IF NOT EXISTS paused_at/);
    assert.match(mig, /ENABLE ROW LEVEL SECURITY/);
    assert.match(mig, /FORCE ROW LEVEL SECURITY/);
  }
  assert.equal(pauseLine(null), null);
  assert.equal(pauseLine(new Date(NOW.getTime() - 3 * DAY).toISOString(), NOW), 'Pagey מושהה כבר 3 ימים. שום דבר לא מתפרסם לבד עד שתחזירו אותו.');
  assert.match(pauseLine(NOW.toISOString(), NOW)!, /מהיום/);

  // ── 2. GX-08: the business details by hand ─────────────────────────────────────────────────────────────────
  const good = {
    name: 'דני אינסטלציה', category: 'אינסטלציה', city: 'רחובות', phone: '050-123 4567', whatsapp: '', description: 'אינסטלטור ברחובות והסביבה.',
    services: 'תיקון נזילות\nפתיחת סתימות, החלפת ברזים\n\nתיקון נזילות', hours: [{ day: 'SUNDAY', open: '08:00', close: '18:00' }],
  };
  const ok = validateManualBusiness(good);
  assert.ok(ok.ok, JSON.stringify(ok.errors));
  assert.equal(ok.value!.phone, '0501234567', 'the phone in national form');
  assert.deepEqual(ok.value!.services, ['תיקון נזילות', 'פתיחת סתימות', 'החלפת ברזים'], 'one service per line or comma, no duplicates');
  const bad = (patch: Record<string, unknown>) => validateManualBusiness({ ...good, ...patch }).errors;
  assert.ok(bad({ name: '' }).name, 'the name is required');
  assert.equal(bad({ category: 'פיצה' }).category, MANUAL_MESSAGES.category, 'the type comes from our list');
  assert.ok(bad({ category: OTHER_CATEGORY, categoryOther: '' }).categoryOther, '"אחר" asks for a word');
  assert.equal(validateManualBusiness({ ...good, category: OTHER_CATEGORY, categoryOther: 'ריפוד רהיטים' }).value!.category, 'ריפוד רהיטים');
  assert.ok(bad({ city: 'x' }).city);
  assert.ok(bad({ phone: '12345' }).phone, 'the wizard\'s phone rule');
  assert.ok(bad({ phone: '' }).phone, 'a phone is required: posts and the site call it');
  assert.equal(bad({ whatsapp: '03-5551234' }).whatsapp, MANUAL_MESSAGES.whatsapp, 'WhatsApp needs a mobile number');
  assert.ok(bad({ services: '' }).services, 'at least one service');
  assert.ok(bad({ services: ['https://spam.example'] }).services, 'no links');
  assert.ok(bad({ services: Array.from({ length: 21 }, (_, i) => `שירות ${i}`) }).services, 'at most 20');
  assert.ok(bad({ hours: [{ day: 'SUNDAY', open: '18:00', close: '08:00' }] }).hours, 'opening before closing');
  assert.ok(bad({ hours: [{ day: 'FUNDAY', open: '08:00', close: '18:00' }] }).hours);
  assert.ok(bad({ description: 'א'.repeat(751) }).description);
  assert.ok(validateManualBusiness({ ...good, hours: undefined, description: undefined }).ok, 'hours and a description are optional');
  assert.equal(validateManualBusiness(null).ok, false);
  assert.deepEqual(servicesList(7), null);
  assert.ok(MANUAL_CATEGORIES.length >= 20 && MANUAL_CATEGORIES.includes(OTHER_CATEGORY));
  // the client's copy is byte for byte the server's (one set of rules)
  assert.equal(readFileSync(join(__dirname, '../client/src/lib/manualBusiness.ts'), 'utf8'), readFileSync(join(__dirname, '../src/shared/manualBusiness.ts'), 'utf8'), 'client/src/lib/manualBusiness.ts differs from src/shared/manualBusiness.ts');

  // the card it makes: marked manual, ready, and a page the wizard would accept
  const m = manualCard({ ...ok.value!, whatsapp: '0527654321' }, null);
  assert.equal(m.source, 'manual');
  assert.ok(isManualCard(m));
  assert.deepEqual([m.open, m.city, m.areas[0], m.extraPhones], [true, 'רחובות', 'רחובות', ['0527654321']], 'open, its city as the first area, WhatsApp kept as the second number');
  assert.ok(m.services.every((s) => s.source === 'customer'));
  assert.ok(readiness(m).ready, 'a manual card is ready: the included site can be created now');
  const li = landingInputFromCard(m);
  const pv = validatePageInput(li, { combinedUserText: true });
  assert.ok(pv.ok, `the site input passes the wizard's rules: ${JSON.stringify(pv.errors)}`);
  assert.equal(li.cta_type, 'whatsapp', 'a mobile phone gets the WhatsApp button');
  // editing it again keeps what the owner wrote about a service
  const m2 = manualCard(ok.value!, { ...m, services: [{ name: 'תיקון נזילות', description: 'מגיעים תוך שעה', source: 'customer' }] });
  assert.equal(m2.services[0].description, 'מגיעים תוך שעה');

  // connecting Google later: merged with Google's, Google's fields first, and approval asked again
  const google: TruthCard = { ...emptyCard(), name: 'דני אינסטלציה בע"מ', phone: '08-9471234', category: 'שרברב', open: true, services: [{ name: 'פתיחת סתימות', description: '', source: 'google' }] };
  const merged = cardAfterSync({ location_name: null, card: m, approved_at: ago(10) }, 'locations/9', google);
  assert.equal(merged.manual, true);
  assert.equal(merged.approvedAt, null, 'the owner compares and approves once before anything is published');
  assert.equal(merged.card.source, undefined, 'a card read from Google is not "manual" any more');
  assert.equal(merged.card.name, google.name, 'Google\'s name wins');
  assert.equal(merged.card.phone, google.phone, 'Google\'s phone wins where it has one');
  assert.ok(merged.card.services.some((s) => s.name === 'תיקון נזילות') && merged.card.services.some((s) => s.name === 'פתיחת סתימות'), 'the owner\'s services are kept beside Google\'s');
  assert.equal(merged.card.description, m.description, 'the owner\'s description fills Google\'s gap');
  const same = cardAfterSync({ location_name: 'locations/9', card: google, approved_at: ago(5) }, 'locations/9', google);
  assert.deepEqual([same.manual, same.approvedAt], [false, ago(5)], 'the same listing: the approval stays');
  const other = cardAfterSync({ location_name: 'locations/1', card: google, approved_at: ago(5) }, 'locations/9', google);
  assert.equal(other.approvedAt, null, 'another listing: approval again (as before)');
  const notManual = cardAfterSync({ location_name: null, card: google, approved_at: ago(5) }, 'locations/9', { ...emptyCard(), name: 'x' });
  assert.equal(notManual.card.name, 'x', 'a card without a location that is NOT manual is replaced, as before');

  // ── 3. reviews: never promise publishing when only copying is possible ────────────────────────────────────────
  const PROMISE = /פרסום|יתפרסם|פורסם|מפרסם|עולה לגוגל|תעלה לגוגל|יעלו לגוגל/;
  for (const catchup of [false, true]) for (const paused of [false, true]) {
    const a = replyActions({ canPublish: false, catchup, paused });
    assert.equal(a.primary, 'copy', 'copy-only: the main action copies');
    assert.ok(!PROMISE.test(a.label) && !PROMISE.test(a.hint ?? ''), `copy-only never promises publishing: "${a.label}" / "${a.hint}"`);
  }
  for (const connected of [false, true]) assert.ok(!PROMISE.test(pendingLead(false, connected)), 'nor does the line above the list');
  assert.ok(!PROMISE.test(REPLY_WORDS.copyOnlyLead) && !PROMISE.test(REPLY_WORDS.copyOnlyConnected));
  assert.equal(bulkLabel(5, false), null, 'no "approve all" when nothing can go up');
  assert.equal(bulkLabel(1, true), null, 'and not for one');
  assert.equal(bulkLabel(3, true), 'אישור כל התשובות לביקורות הטובות (3)');
  assert.equal(replyActions({ canPublish: true, catchup: false, paused: false }).primary, 'publish');
  assert.equal(replyActions({ canPublish: true, catchup: true, paused: false }).primary, 'approve');
  assert.match(replyActions({ canPublish: true, catchup: true, paused: true }).hint!, /מושהה/, 'paused: an approved catch-up reply says it waits');
  // the copy-only row offers the way out (connect), and says why
  assert.equal(row('reviews.ctx.copyonly').label, 'חיבור הכרטיס בגוגל');
  assert.ok(!PROMISE.test(row('reviews.ctx.copyonly').desc));
  // the v4 area does not use the earlier card any more
  const reviewsArea = readFileSync(join(__dirname, '../client/src/dashboard/v4/areas/Reviews.tsx'), 'utf8');
  assert.ok(!/ReviewDraftsCard|ReviewCatchupCard/.test(reviewsArea), 'v4 reviews: its own pending list and catch-up row');
  const googleArea = readFileSync(join(__dirname, '../client/src/dashboard/v4/areas/Google.tsx'), 'utf8');
  assert.ok(!/GbpCard/.test(googleArea), 'v4 google: its own connection screen');
  // "?" bubbles: at most one per row, and only 2-3 short sentences
  for (const r of ROWS) if (r.help) assert.ok(r.help.split(/(?<=[.!?])\s/).length <= 3, `${r.id}: the "?" is 2-3 sentences`);

  // ── 4. the promo post: only facts, no invented deals (the weekly post's guard) ──────────────────────────────
  assert.equal(promoLine('  20% הנחה על ניקוי מזגנים עד סוף החודש  '), '20% הנחה על ניקוי מזגנים עד סוף החודש');
  assert.equal(promoLine('abc'), null, 'too short');
  assert.equal(promoLine('א'.repeat(121)), null, 'too long');
  assert.equal(promoLine('מבצע! היכנסו ל www.spam.co.il'), null, 'a link');
  assert.equal(promoLine('מבצע! התקשרו 050-9999999'), null, 'a phone number (the post has its own call button)');
  assert.equal(promoLine(7), null);
  const line = '20% הנחה על ניקוי מזגנים עד סוף החודש';
  const own = 'מתחיל להיות חם? זה הזמן לנקות את המזגן. אצל אינסטלציה דני יש עכשיו 20% הנחה על ניקוי מזגנים עד סוף החודש, בגבעתיים וברמת גן. רוצים לקבוע? דברו איתנו ונתאם מועד.';
  let t = await writePromo(card, line, [], async () => own);
  assert.equal(t, own, 'the owner\'s deal, word for word, is allowed');
  t = await writePromo(card, line, [], async () => `${own} ובנוסף מתנה לכל לקוח חדש!`);
  assert.ok(t && !/מתנה/.test(t), `a gift the owner did not write is dropped: ${t}`);
  t = await writePromo(card, line, [], async () => `${own} ביקור עולה רק 150 שקלים.`);
  assert.ok(t && !/150/.test(t) && !/שקלים/.test(t), 'a price the owner did not write is dropped');
  t = await writePromo(card, 'שירות חדש: ניקוי מזגנים', [], async () => 'שירות חדש אצל אינסטלציה דני: ניקוי מזגנים. 50% הנחה רק השבוע! דברו איתנו ונתאם מועד בגבעתיים וברמת גן, לפני שהקיץ מגיע ונהיה עמוסים.');
  assert.ok(t === null || !/הנחה|50|רק השבוע/.test(t), 'no deal at all when the owner wrote none');
  t = await writePromo(card, line, [], async () => { throw new Error('model down'); });
  assert.ok(t && t.includes(line) && t.includes(card.name), 'the model failed: the plain post with the owner\'s line');
  assert.equal(cleanPost(t, { ...card, postOffer: line }, { offer: true }), t, 'the plain post passes the same guard');
  t = await writePromo(card, 'אנחנו הכי זולים בעיר', [], async () => 'אנחנו הכי זולים בעיר! אצל אינסטלציה דני בגבעתיים וברמת גן תמצאו שירות מהיר, ותמיד אפשר להתקשר ולשאול לפני שמתחילים.');
  assert.equal(t, null, 'a boast stays out even when the owner wrote it ("הוגן": the same rule as every post)');

  console.log('v4 google + reviews: ok');
})().catch((e) => { console.error(e); process.exit(1); });
