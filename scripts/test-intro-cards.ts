// Run: npx tsx scripts/test-intro-cards.ts   (imports client ES modules)
// README part 155: the dashboard's first-visit cards and one-line area hints. Which cards per account, when the
// deck opens by itself, the hint visits, reading stored state safely, the moves, and the words.
import assert from 'node:assert/strict';
import {
  CARD_COPY, EMPTY_STATE, HINT_COPY, HINT_MAX_VISITS, INTRO_UI, cardsFor, deckFor, hintFor, hintVisible, keyDelta, parseState,
  shouldAutoOpen, stepCard, swipeDelta, withDeckSeen, withHintClosed, withHintVisit, type HintId,
} from '../client/src/dashboard/intro/intro';

// ── which cards per account ──
assert.deepEqual(cardsFor('promo').map((c) => c.id), ['profile', 'work', 'reviews', 'inquiries', 'page'], 'promotion: all five');
assert.deepEqual(cardsFor('both').map((c) => c.id), ['profile', 'work', 'reviews', 'inquiries', 'page'], 'both products: the promotion deck');
assert.deepEqual(cardsFor('pages').map((c) => c.id), ['page', 'inquiries'], 'pages only: the page and the inquiries, nothing about Google');
assert.equal(deckFor('pages'), 'pages');
assert.equal(deckFor('promo'), 'promo');
assert.equal(deckFor('both'), 'promo');
assert.ok(cardsFor('promo').length <= 5, 'never more than five cards');

// ── the deck opens by itself once per deck ──
assert.equal(shouldAutoOpen(EMPTY_STATE, 'promo', true), true, 'first visit: opens');
const seenPromo = withDeckSeen(EMPTY_STATE, 'promo');
assert.equal(shouldAutoOpen(seenPromo, 'promo', true), false, 'second visit: stays shut');
assert.equal(shouldAutoOpen(seenPromo, 'both', true), false, 'both products share the promotion deck');
assert.equal(withDeckSeen(seenPromo, 'both'), seenPromo, 'marking twice changes nothing');
const seenPages = withDeckSeen(EMPTY_STATE, 'pages');
assert.equal(shouldAutoOpen(seenPages, 'pages', true), false);
assert.equal(shouldAutoOpen(seenPages, 'promo', true), true, 'a pages account that bought the promotion sees its deck once');
assert.equal(shouldAutoOpen(EMPTY_STATE, 'promo', false), false, 'storage unreadable: we cannot remember, so it never opens by itself');

// ── the hints ──
assert.equal(hintFor('reviews'), 'reviews');
assert.equal(hintFor('inquiries'), 'inquiries');
assert.equal(hintFor('leads'), 'inquiries', 'לידים and פניות are one list, one hint');
assert.equal(hintFor('content'), 'pages');
assert.equal(hintFor('pages'), 'pages', 'הדפים שלי and תוכן share the pages hint');
assert.equal(hintFor('profile'), 'profile');
assert.equal(hintFor('business'), 'profile');
assert.equal(hintFor('site', 'auto'), 'site');
assert.equal(hintFor('site', 'legacy'), null, 'the site screen exists only in the automatic product');
for (const a of ['home', 'settings', 'credits', 'promote', 'automation', 'progress', 'more', 'setup', 'activity', 'extras'] as const) {
  assert.equal(hintFor(a), null, `${a}: no hint`);
}

let st = EMPTY_STATE;
assert.equal(hintVisible(st, 'reviews'), true, 'never seen: shows');
for (let k = 0; k < HINT_MAX_VISITS; k++) st = withHintVisit(st, 'reviews');
assert.equal(st.hints.reviews, HINT_MAX_VISITS);
assert.equal(hintVisible(st, 'reviews'), false, `after ${HINT_MAX_VISITS} visits it stops`);
assert.equal(hintVisible(st, 'inquiries'), true, 'each hint counts on its own');
st = withHintClosed(withHintVisit(EMPTY_STATE, 'inquiries'), 'inquiries');
assert.equal(hintVisible(st, 'inquiries'), false, '"הבנתי" closes it forever, after one visit');
assert.equal(withHintClosed(st, 'inquiries'), st, 'closing twice changes nothing');

// ── stored state is read safely ──
assert.deepEqual(parseState(null), EMPTY_STATE);
assert.deepEqual(parseState(''), EMPTY_STATE);
assert.deepEqual(parseState('{not json'), EMPTY_STATE);
assert.deepEqual(parseState('"text"'), EMPTY_STATE);
assert.deepEqual(parseState('[1,2]'), { decks: [], hints: {}, closed: [] });
assert.deepEqual(
  parseState(JSON.stringify({ decks: ['promo', 'nope', 3], hints: { reviews: 2, site: -1, pages: 'x', bogus: 4, profile: 1.7 }, closed: ['inquiries', 'other'] })),
  { decks: ['promo'], hints: { reviews: 2, profile: 1 }, closed: ['inquiries'] },
  'unknown ids, negative and non-number counts are dropped',
);
const round = withHintClosed(withHintVisit(withDeckSeen(EMPTY_STATE, 'pages'), 'pages'), 'profile');
assert.deepEqual(parseState(JSON.stringify(round)), round, 'what is written reads back the same');

// ── moving in the deck (right to left) ──
assert.equal(stepCard(0, 1, 5), 1);
assert.equal(stepCard(4, 1, 5), 4, 'never past the last card');
assert.equal(stepCard(0, -1, 5), 0, 'never before the first');
assert.equal(stepCard(0, 1, 0), 0);
assert.equal(keyDelta('ArrowLeft'), 1, 'RTL: the left arrow is "הבא"');
assert.equal(keyDelta('ArrowRight'), -1);
assert.equal(keyDelta('Enter'), 0);
assert.equal(swipeDelta(80, 5), 1, 'finger to the right: the next card (it comes in from the left)');
assert.equal(swipeDelta(-80, 5), -1);
assert.equal(swipeDelta(20, 0), 0, 'too short');
assert.equal(swipeDelta(60, 70), 0, 'mostly vertical: a scroll, not a swipe');

// ── the words: short, plain, plural, no jargon, never "AI" ──
const all: string[] = [
  ...Object.values(CARD_COPY).flatMap((c) => [c.title, c.line]),
  ...Object.values(HINT_COPY),
  INTRO_UI.next, INTRO_UI.prev, INTRO_UI.skip, INTRO_UI.start, INTRO_UI.help, INTRO_UI.hintClose,
];
const words = (s: string) => s.trim().split(/\s+/).length;
for (const s of all) {
  assert.ok(!/\bAI\b|בינה מלאכותית|אלגוריתם|SEO|דשבורד|אוטומציה/i.test(s), `no jargon: ${s}`);
  assert.ok(!/(?:^|\s)(?:את|אתה)(?:\s|$)|תלחץ|לחץ |היכנס/.test(s), `plural second person: ${s}`);
}
for (const c of Object.values(CARD_COPY)) {
  assert.ok(words(c.title) >= 2 && words(c.title) <= 5, `title of 2-5 words: ${c.title}`);
  assert.ok(words(c.line) <= 12, `one short sentence (at most 12 words): ${c.line}`);
}
for (const id of Object.keys(HINT_COPY) as HintId[]) {
  assert.ok(words(HINT_COPY[id]) <= 14, `a hint is one line: ${HINT_COPY[id]}`);
  assert.ok(!HINT_COPY[id].includes('\n'));
}
assert.equal(INTRO_UI.position(1, 5), '2 מתוך 5');
assert.equal(CARD_COPY.profile.title, 'הכרטיס שלכם בגוגל');
assert.equal(INTRO_UI.start, 'בואו נתחיל');

console.log('intro cards: all checks passed');
