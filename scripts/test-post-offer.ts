// Offer posts and the post button (README part 168): the one-in-three rule, the no-invention guard,
// the CALL / LEARN_MORE choice and the owner's "הצעה קבועה לפוסטים" field. No network, no database.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'assert';
import { CardInputError, applyEdit, emptyCard, factsText, mergeFromGoogle, postOfferText, type TruthCard } from '../src/services/businessTruth';
import { localPostBody } from '../src/services/gbpGoogle';
import {
  OFFER_EVERY, cleanPost, ctaFor, ctaUrl, dropInventedDeals, fallbackPost, inventedDeal, isOfferTopic, isOfferWeek, offerTopic, postPrompt, weekIndex, weekKey,
} from '../src/services/gbpPosts';
import { sweepPosts, writePost, type PostRow, type SweepDeps } from '../src/services/gbpPosts.service';

const card: TruthCard = {
  ...emptyCard(), name: 'אינסטלציה דני', phone: '03-5551234', category: 'אינסטלטור', city: 'גבעתיים',
  services: [{ name: 'תיקון נזילות', description: 'איתור ותיקון נזילות בבית', source: 'google' }, { name: 'פתיחת סתימות', description: '', source: 'customer' }],
  areas: ['גבעתיים', 'רמת גן'], description: 'אינסטלטור מוסמך עם זמינות גם בערב.', hours: [{ day: 'SUNDAY', open: '08:00', close: '18:00' }],
};
const withOffer: TruthCard = { ...card, postOffer: 'בדיקה ראשונה ללא עלות' };
const WEEK = 7 * 86_400_000;

(async () => {
  // ── one week in three, the same answer every time ──
  const monday = new Date('2026-11-16T09:00:00Z');
  assert.equal(weekIndex(monday), weekIndex(new Date('2026-11-22T20:00:00Z')), 'Monday to Sunday is one week');
  assert.equal(weekIndex(monday) + 1, weekIndex(new Date('2026-11-23T00:00:00Z')));
  for (const d of [monday, new Date('2026-11-22T21:00:00Z'), new Date('2027-01-01T12:00:00Z')]) {
    // weekIndex and weekKey agree on where a week starts and ends
    const same = new Date(d.getTime() - 86_400_000);
    assert.equal(weekIndex(same) === weekIndex(d), weekKey(same) === weekKey(d), `week bounds agree near ${d.toISOString()}`);
  }
  for (const email of ['a@b.co', 'dani@plumb.co.il', 'X@Y.COM', 'shop@example.org']) {
    const flags = Array.from({ length: 30 }, (_, i) => isOfferWeek(email, new Date(monday.getTime() + i * WEEK)));
    assert.equal(flags.filter(Boolean).length, 30 / OFFER_EVERY, `${email}: exactly one week in three`);
    for (let i = 0; i + 3 <= flags.length; i++) assert.equal(flags.slice(i, i + 3).filter(Boolean).length, 1, `${email}: one in every three weeks in a row`);
    assert.equal(isOfferWeek(email, monday), isOfferWeek(email, new Date(monday.getTime() + 3 * 86_400_000)), 'the same week, the same answer');
  }
  assert.equal(isOfferWeek('X@Y.COM', monday), isOfferWeek('x@y.com', monday), 'the e-mail case does not matter');
  const phases = new Set(['a@b.co', 'b@b.co', 'c@b.co', 'd@b.co', 'e@b.co', 'f@b.co', 'g@b.co', 'h@b.co'].map((e) => [0, 1, 2].find((i) => isOfferWeek(e, new Date(monday.getTime() + i * WEEK)))));
  assert.ok(phases.size > 1, 'accounts do not all get their offer in the same week');

  // ── the offer topic ──
  assert.equal(offerTopic(emptyCard(), []), null, 'no service, no offer post');
  assert.equal(offerTopic(card, [])!.key, 'offer:תיקון נזילות');
  assert.equal(offerTopic(card, ['offer:תיקון נזילות'])!.key, 'offer:פתיחת סתימות', 'the service offered longest ago');
  assert.ok(isOfferTopic('offer:x') && !isOfferTopic('service:x'));

  // ── prompt input comes only from the approved facts ──
  const data = (p: string) => p.slice(p.indexOf('<data>') + 6, p.indexOf('</data>')).trim();
  const t = offerTopic(withOffer, [])!;
  assert.equal(data(postPrompt(withOffer, t, [])), factsText(withOffer, { offer: true }), 'offer post: the data block is the card and nothing else');
  assert.ok(factsText(withOffer, { offer: true }).includes('בדיקה ראשונה ללא עלות'));
  assert.ok(!factsText(withOffer).includes('בדיקה ראשונה'), 'a regular post never sees the offer');
  assert.equal(data(postPrompt(card, offerTopic(card, [])!, [])), factsText(card), 'no offer on file: nothing about a deal in the data');
  assert.ok(/NO offer on file/.test(postPrompt(card, offerTopic(card, [])!, [])), 'the writer is told there is no offer');

  // ── the no-invention guard ──
  assert.equal(inventedDeal('קבעו תור עוד היום.', factsText(card)), null);
  assert.equal(inventedDeal('כדי שנוכל לקבל אתכם בלי המתנה.', ''), null, '"המתנה" is waiting, not a gift');
  assert.ok(inventedDeal('רק השבוע 20% הנחה!', factsText(card)));
  assert.ok(inventedDeal('בדיקה ראשונה בחינם.', factsText(card)));
  assert.equal(inventedDeal('בדיקה ראשונה ללא עלות.', factsText(withOffer, { offer: true })), null, 'the owner\'s own offer is allowed in an offer week');
  assert.ok(inventedDeal('בדיקה ראשונה ללא עלות.', factsText(withOffer)), 'but not in a regular week');
  const GOOD = 'נזילה קטנה מתחת לכיור יכולה להפוך תוך כמה ימים לכתם רטיבות בקיר. אצלנו מאתרים את מקור הנזילה ומתקנים אותו במקום, בגבעתיים וברמת גן. רואים טיפה שלא אמורה להיות שם? התקשרו לייעוץ.';
  const cleaned = cleanPost(`${GOOD} רק השבוע: הנחה מיוחדת לכל לקוח חדש!`, card, { offer: true })!;
  assert.ok(cleaned && !cleaned.includes('הנחה') && cleaned.includes('לייעוץ'), 'an invented discount is cut out of an offer post');
  assert.equal(dropInventedDeals(GOOD, ''), GOOD);
  const owned = cleanPost(`${GOOD} ובנוסף: בדיקה ראשונה ללא עלות.`, withOffer, { offer: true })!;
  assert.ok(owned.includes('ללא עלות'), 'the owner\'s offer stays');
  assert.ok(!cleanPost(`${GOOD} ובנוסף: בדיקה ראשונה ללא עלות.`, withOffer)!.includes('ללא עלות'), 'a regular post may not carry it');

  // ── the plain offer text ──
  for (const c of [card, withOffer, { ...card, phone: '', website: 'https://dani.co.il' }]) {
    const fb = cleanPost(fallbackPost(c, offerTopic(c, [])!), c, { offer: true });
    assert.ok(fb && fb.includes('תיקון נזילות') && /תור/.test(fb), 'the plain offer post names the service and the action');
    assert.equal(inventedDeal(fb, factsText(c, { offer: true })), null, 'and invents nothing');
    assert.equal(fb.includes('ללא עלות'), c === withOffer, 'the offer appears only when the owner wrote one');
  }

  // ── writePost: offer week, and a regular post when no offer can be written ──
  const none = async () => null;
  const w1 = (await writePost(withOffer, [], none, true))!;
  assert.ok(w1.topic.startsWith('offer:') && w1.body.includes('בדיקה ראשונה ללא עלות'));
  assert.ok(!(await writePost(withOffer, [], none, false))!.topic.startsWith('offer:'), 'a regular week');
  const noSvc = { ...card, services: [] };
  assert.equal((await writePost(noSvc, [], none, true))!.topic, 'about', 'no services: a regular post instead');
  const liar = async () => `${GOOD} 50% הנחה לכל מי שמתקשר היום!`;
  const w2 = (await writePost(card, [], liar, true))!;
  assert.ok(w2.topic.startsWith('offer:') && !/הנחה|%/.test(w2.body), 'the model\'s invented deal never reaches the post');

  // ── the button ──
  assert.equal(ctaFor(card), 'CALL');
  assert.equal(ctaFor({ ...card, phone: '', website: 'https://dani.co.il' }), 'LEARN_MORE');
  assert.equal(ctaFor({ ...card, phone: '' }, 'https://dani.pagey.co.il'), 'LEARN_MORE', 'no website: the landing page');
  assert.equal(ctaFor({ ...card, phone: '' }, 'http://insecure.example'), null, 'Google wants https');
  assert.equal(ctaFor({ ...card, phone: '' }), null);
  assert.equal(ctaUrl({ ...card, website: 'https://dani.co.il' }, 'https://x.pagey.co.il'), 'https://dani.co.il', 'the website comes first');
  assert.equal(ctaUrl(card, 'https://x.pagey.co.il'), 'https://x.pagey.co.il');
  assert.deepEqual(localPostBody({ summary: 'x', cta: 'CALL', url: 'https://a.co' }).callToAction, { actionType: 'CALL' }, 'CALL carries no url');
  assert.deepEqual(localPostBody({ summary: 'x', cta: 'LEARN_MORE', url: 'https://a.co' }).callToAction, { actionType: 'LEARN_MORE', url: 'https://a.co' });

  // ── the sweep: offer week, button and landing page url ──
  const email = ['a@b.co', 'b@b.co', 'c@b.co', 'd@b.co'].find((e) => isOfferWeek(e, monday))!;
  const created: Partial<PostRow>[] = [];
  const sent: string[] = [];
  const deps: SweepDeps = {
    accounts: async () => [email],
    context: async () => ({ card: { ...withOffer, phone: '' }, location: 'locations/1', mode: 'auto', recent: [], landingUrl: 'https://dani.pagey.co.il' }),
    write: none,
    create: async (row) => { created.push(row); return { ...row, id: 'p1', status: 'scheduled', edited: false, approved: false, published_at: null, attempts: 0, last_error: null, created_at: monday.toISOString() } as PostRow; },
    due: async () => [],
    claim: async () => null,
    send: async (_e, _r, url) => { sent.push(url); return 'n'; },
    finish: async () => undefined,
    tidy: async () => undefined,
    log: async () => undefined,
  };
  process.env.AUTOPILOT_ENABLED = 'true';
  await sweepPosts(monday, deps);
  assert.equal(created.length, 1);
  assert.ok(created[0].topic!.startsWith('offer:'), 'the offer week writes an offer post');
  assert.equal(created[0].cta, 'LEARN_MORE', 'no phone: the landing page button');

  // ── the owner's field ──
  assert.equal(postOfferText('בדיקה ראשונה ללא עלות'), 'בדיקה ראשונה ללא עלות');
  assert.equal(postOfferText('  '), '', 'empty clears it');
  assert.equal(postOfferText('x'.repeat(81)), null, 'too long');
  assert.equal(postOfferText('ab'), null, 'too short');
  for (const bad of ['פרטים ב-https://x.co', 'www.dani.co.il', 'dani.co.il', 'כתבו ל-a@b.co', 'התקשרו 050-1234567', 'חייגו 0501234567']) assert.equal(postOfferText(bad), null, `refused: ${bad}`);
  assert.equal(postOfferText(7), null);
  assert.equal(applyEdit(card, { postOffer: 'ייעוץ טלפוני ללא עלות' }).postOffer, 'ייעוץ טלפוני ללא עלות');
  assert.throws(() => applyEdit(card, { postOffer: 'www.x.com' }), (e: unknown) => e instanceof CardInputError && e.field === 'postOffer');
  assert.equal(mergeFromGoogle(withOffer, { ...emptyCard(), name: 'x' }).postOffer, 'בדיקה ראשונה ללא עלות', 'a read from Google keeps the owner\'s offer');

  console.log('post offer: all checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
