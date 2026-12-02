// Run: npx tsx scripts/test-intro-cards.ts   (imports client ES modules)
// README parts 155, 157 and 159: the dashboard's intro cards and one-line area hints. Every sidebar area has a card, in
// sidebar order, for every kind of account; the deck never passes the maximum; the words are short and plain; when
// the deck opens by itself (once per version); the hint visits; reading stored state safely; the moves.
import assert from 'node:assert/strict';
import { navFor, type AccountKind, type AreaId } from '../client/src/dashboard/shell/areas';
import {
  CARDS, HELLO_LINE, HELLO_TITLE, MAX_CARDS, MORE_CHILDREN, deckCards, sidebarAreas, type AreaCard, type IntroCard, type PromoProduct, type SummaryCard,
} from '../client/src/dashboard/intro/cards';
import {
  EMPTY_STATE, HINT_COPY, HINT_MAX_VISITS, INTRO_UI, INTRO_VERSION, deckFor, hintFor, hintVisible, keyDelta, parseState,
  shouldAutoOpen, stepCard, swipeDelta, withDeckSeen, withHintClosed, withHintVisit, type HintId,
} from '../client/src/dashboard/intro/intro';

const isArea = (c: IntroCard): c is AreaCard => c.kind === 'area';
const ids = (cards: IntroCard[]) => cards.map((c) => c.id);

// ── every sidebar area has a card, in sidebar order, for every kind of account ──
const KINDS: AccountKind[] = ['promo', 'pages', 'both'];
const PRODUCTS: PromoProduct[] = ['auto', 'legacy'];
for (const kind of KINDS) for (const product of PRODUCTS) for (const shared of [false, true]) {
  const label = `${kind}/${product}${shared ? '/member' : ''}`;
  const cards = deckCards({ kind, product, shared });
  const areas = sidebarAreas({ kind, product, shared });
  const areaCards = cards.filter(isArea);

  assert.ok(cards.length <= MAX_CARDS, `${label}: at most ${MAX_CARDS} cards (got ${cards.length})`);
  assert.equal(cards[cards.length - 1].kind, 'summary', `${label}: the summary comes last`);
  assert.equal(cards.filter((c) => c.kind === 'summary').length, 1, `${label}: one summary`);
  assert.equal(new Set(ids(cards)).size, cards.length, `${label}: no card twice`);

  // the sidebar, as navFor gives it ("עוד" opened into its three screens)
  const nav = navFor(kind, product);
  const fromNav = [...nav.groups.flatMap((g) => g.items), ...nav.bottom].flatMap((a) => (a === 'more' ? MORE_CHILDREN : [a])).filter((a) => !(shared && a === 'credits'));
  assert.deepEqual(areas, fromNav, `${label}: sidebarAreas follows navFor`);

  for (const a of areas) {
    assert.ok(areaCards.some((c) => c.covers.includes(a)), `${label}: "${a}" has a card`);
  }
  // in sidebar order: each card stands where the first area it explains stands (a grouped card takes the place of
  // its first area, e.g. the credits join the pages card)
  const firstAt = (c: AreaCard) => Math.min(...c.covers.map((a: AreaId) => areas.indexOf(a)));
  for (let k = 1; k < areaCards.length; k++) {
    assert.ok(firstAt(areaCards[k]) > firstAt(areaCards[k - 1]), `${label}: ${areaCards[k].id} comes after ${areaCards[k - 1].id}`);
  }
  // a card covers only what this account's sidebar shows, and "לפתיחת המסך" leads to one of them or a screen of "עוד"
  for (const c of areaCards) {
    for (const a of c.covers) assert.ok(areas.includes(a), `${label}: ${c.id} covers "${a}", which is not in the sidebar`);
    assert.ok(c.covers.includes(c.area), `${label}: ${c.id} opens one of the screens it explains`);
  }
  if (kind === 'pages') {
    assert.ok(!areaCards.some((c) => /גוגל/.test(c.title + c.line + (c.you ?? '') + (c.we ?? ''))), `${label}: nothing about Google`);
  }
  if (shared) assert.equal(areaCards.find((c) => c.covers.includes('settings'))?.id, 'settings_member', `${label}: a member's settings card`);

  // README part 159: the first card is Pagey saying hello (waving), the others are not
  assert.equal(areaCards[0].hello, true, `${label}: the first card is the hello`);
  assert.equal(areaCards[0].title, HELLO_TITLE, `${label}: "היי, אני Pagey"`);
  assert.equal(areaCards[0].mood, 'waving', `${label}: Pagey waves on the first card`);
  assert.ok(/^אני /.test(areaCards[0].line), `${label}: Pagey speaks in the first person: ${areaCards[0].line}`);
  assert.equal(areaCards.filter((c) => c.hello).length, 1, `${label}: one hello`);
  assert.ok(areaCards[0].you && areaCards[0].we, `${label}: the hello keeps its "אתם / אנחנו" lines`);
}
// the drawings Pagey stands in for
assert.equal(CARDS.business.mood, 'pointing');
assert.equal(CARDS.automation.mood, 'working');
for (const l of Object.values(HELLO_LINE)) {
  assert.ok(l.trim().split(/\s+/).length <= 12, `a hello line of at most 12 words: ${l}`);
  assert.ok(!/גוגל/.test(HELLO_LINE.pages_only ?? ''), 'pages only: nothing about Google in the hello');
}

// the exact decks
assert.deepEqual(ids(deckCards({ kind: 'promo', product: 'auto' })), ['home_auto', 'reviews', 'site', 'business', 'automation', 'settings_promo', 'summary']);
assert.deepEqual(ids(deckCards({ kind: 'both', product: 'auto' })), ['home_auto', 'reviews', 'site', 'business', 'automation', 'pages_both', 'settings_promo', 'summary']);
assert.deepEqual(ids(deckCards({ kind: 'promo', product: 'legacy' })), ['home_legacy', 'reviews', 'progress', 'profile', 'content', 'inquiries', 'settings_promo', 'summary']);
assert.deepEqual(ids(deckCards({ kind: 'both', product: 'legacy' })), ['home_legacy', 'reviews', 'progress', 'profile', 'content', 'inquiries', 'settings_promo', 'summary'], 'both, older screens: the pages join "תוכן ודפים"');
assert.deepEqual(ids(deckCards({ kind: 'pages', product: 'auto' })), ['pages_only', 'leads', 'settings_pages', 'summary'], 'pages only: page, leads, settings');
assert.deepEqual(ids(deckCards({ kind: 'pages', product: 'legacy' })), ids(deckCards({ kind: 'pages', product: 'auto' })), 'pages only: the product version does not matter');
const bothAuto = deckCards({ kind: 'both', product: 'auto' }).filter(isArea).find((c) => c.id === 'pages_both')!;
assert.deepEqual(bothAuto.covers, ['pages', 'leads', 'credits'], 'both products: pages, leads and credits on one card');
assert.equal(deckCards({ kind: 'both', product: 'auto', shared: true }).filter(isArea).find((c) => c.id === 'pages_both')!.covers.includes('credits'), false, 'a member has no credits');

// ── the words: short, plain, plural, no jargon, never "AI" ──
const words = (s: string) => s.trim().split(/\s+/).length;
const JARGON = /\bAI\b|בינה מלאכותית|אלגוריתם|\bSEO\b|דשבורד|אוטומציה|API|סנכרון|אופטימיזציה|דירוג ראשון|מקום ראשון/i;
const SINGULAR = /(?:^|\s)אתה(?:\s|$)|שלך|תלחץ|(?:^|\s)לחץ |היכנס|(?:^|\s)שלח |(?:^|\s)בחר |(?:^|\s)אשר /;
const allText: string[] = [];
for (const c of Object.values(CARDS)) {
  assert.ok(words(c.title) >= 2 && words(c.title) <= 5, `title of 2-5 words: ${c.title}`);
  assert.ok(words(c.line) <= 12, `one short sentence (at most 12 words): ${c.line}`);
  if (c.you) assert.ok(words(c.you) <= 8, `"אתם" line of at most 8 words: ${c.you}`);
  if (c.we) assert.ok(words(c.we) <= 8, `"אנחנו" line of at most 8 words: ${c.we}`);
  allText.push(c.title, c.line, c.you ?? '', c.we ?? '');
}
// the owner's own action is concrete: the screens with a button name it in quotes
for (const k of ['reviews', 'site', 'progress', 'content', 'pages_both', 'pages_only', 'settings_promo', 'settings_pages'] as const) {
  assert.match(CARDS[k].you ?? '', /"[^"]+"/, `${k}: the action names its button`);
}
for (const kind of KINDS) for (const product of PRODUCTS) {
  const s = deckCards({ kind, product }).at(-1) as SummaryCard;
  assert.equal(s.you.length, 3, 'the summary: exactly 3 things you do');
  assert.equal(s.youTitle, 'מה אתם עושים: 3 דברים');
  assert.equal(s.weTitle, 'מה אנחנו עושים: כל השאר');
  assert.ok(s.we.length >= 3);
  for (const t of [...s.you, ...s.we]) assert.ok(words(t) <= 8, `summary line of at most 8 words: ${t}`);
  allText.push(s.title, s.youTitle, s.weTitle, ...s.you, ...s.we);
}
allText.push(...Object.values(HINT_COPY), INTRO_UI.next, INTRO_UI.prev, INTRO_UI.skip, INTRO_UI.start, INTRO_UI.open, INTRO_UI.help, INTRO_UI.hintClose, INTRO_UI.you, INTRO_UI.we);
allText.push(HELLO_TITLE, ...Object.values(HELLO_LINE));
for (const s of allText.filter(Boolean)) {
  assert.ok(!JARGON.test(s), `no jargon: ${s}`);
  assert.ok(!SINGULAR.test(s), `plural second person: ${s}`);
}
// what we do automatically is said on the auto cards: weekly posts, review replies, the listing kept in sync, the page, monthly
const autoWe = (deckCards({ kind: 'promo', product: 'auto' }).at(-1) as SummaryCard).we.join(' ');
for (const w of ['שבוע', 'ביקורות', 'כרטיס', 'דף', 'חודשי']) assert.ok(autoWe.includes(w), `the automatic summary mentions "${w}"`);

// ── the deck opens by itself once per deck and per version ──
assert.equal(shouldAutoOpen(EMPTY_STATE, 'promo', true), true, 'first visit: opens');
const seenPromo = withDeckSeen(EMPTY_STATE, 'promo');
assert.equal(shouldAutoOpen(seenPromo, 'promo', true), false, 'second visit: stays shut');
assert.equal(shouldAutoOpen(seenPromo, 'both', true), false, 'both products share the promotion deck');
assert.equal(deckFor('both'), 'promo');
const seenPages = withDeckSeen(EMPTY_STATE, 'pages');
assert.equal(shouldAutoOpen(seenPages, 'promo', true), true, 'a pages account that bought the promotion sees its deck once');
assert.equal(shouldAutoOpen(EMPTY_STATE, 'promo', false), false, 'storage unreadable: it never opens by itself');
// the version: whoever saw an older deck (v1 = README part 155, stored without a version; v2 = part 157) sees the new one once
assert.equal(INTRO_VERSION, 3);
const seenV2 = parseState(JSON.stringify({ v: 2, decks: ['promo', 'pages'], hints: { site: 1 }, closed: ['reviews'] }));
assert.deepEqual(seenV2.decks, [], 'v2 decks do not count: the hello deck opens once more');
assert.equal(shouldAutoOpen(seenV2, 'promo', true), true);
assert.equal(shouldAutoOpen(seenV2, 'pages', true), true);
assert.deepEqual(seenV2.closed, ['reviews'], 'a hint closed in v2 stays closed');
const v1 = parseState(JSON.stringify({ decks: ['promo'], hints: { reviews: 2 }, closed: ['inquiries'] }));
assert.deepEqual(v1.decks, [], 'v1 decks do not count');
assert.equal(shouldAutoOpen(v1, 'promo', true), true, 'existing users see the new deck once');
assert.deepEqual(v1.hints, { reviews: 2 }, 'hint visits are kept');
assert.deepEqual(v1.closed, ['inquiries'], 'a closed hint stays closed');
const v2 = parseState(JSON.stringify(withDeckSeen(v1, 'promo')));
assert.equal(shouldAutoOpen(v2, 'promo', true), false, 'after the new deck: shut again');
assert.equal(parseState(JSON.stringify({ v: 1, decks: ['promo'] })).decks.length, 0);

// ── the hints ──
assert.equal(hintFor('reviews'), 'reviews');
assert.equal(hintFor('leads'), 'inquiries', 'לידים and פניות are one list, one hint');
assert.equal(hintFor('pages'), 'pages');
assert.equal(hintFor('business'), 'profile');
assert.equal(hintFor('site', 'auto'), 'site');
assert.equal(hintFor('site', 'legacy'), null);
for (const a of ['home', 'settings', 'credits', 'promote', 'automation', 'progress', 'more'] as const) assert.equal(hintFor(a), null, `${a}: no hint`);
let st = EMPTY_STATE;
for (let k = 0; k < HINT_MAX_VISITS; k++) st = withHintVisit(st, 'reviews');
assert.equal(hintVisible(st, 'reviews'), false, `after ${HINT_MAX_VISITS} visits it stops`);
assert.equal(hintVisible(st, 'inquiries'), true);
assert.equal(hintVisible(withHintClosed(EMPTY_STATE, 'pages' as HintId), 'pages'), false, '"הבנתי" closes it forever');
for (const h of Object.values(HINT_COPY)) assert.ok(words(h) <= 14, `a hint is one line: ${h}`);

// ── stored state is read safely ──
assert.deepEqual(parseState(null), EMPTY_STATE);
assert.deepEqual(parseState('{not json'), EMPTY_STATE);
assert.deepEqual(parseState('"text"'), EMPTY_STATE);
assert.deepEqual(
  parseState(JSON.stringify({ v: INTRO_VERSION, decks: ['promo', 'nope', 3], hints: { reviews: 2, site: -1, pages: 'x', bogus: 4, profile: 1.7 }, closed: ['inquiries', 'other'] })),
  { v: INTRO_VERSION, decks: ['promo'], hints: { reviews: 2, profile: 1 }, closed: ['inquiries'] },
);
const round = withHintClosed(withHintVisit(withDeckSeen(EMPTY_STATE, 'pages'), 'pages'), 'profile');
assert.deepEqual(parseState(JSON.stringify(round)), round, 'what is written reads back the same');

// ── moving in the deck (right to left) ──
assert.equal(stepCard(0, 1, 8), 1);
assert.equal(stepCard(7, 1, 8), 7, 'never past the last card');
assert.equal(stepCard(0, -1, 8), 0);
assert.equal(keyDelta('ArrowLeft'), 1, 'RTL: the left arrow is "הבא"');
assert.equal(keyDelta('ArrowRight'), -1);
assert.equal(swipeDelta(80, 5), 1, 'finger to the right: the next card');
assert.equal(swipeDelta(-80, 5), -1);
assert.equal(swipeDelta(60, 70), 0, 'mostly vertical: a scroll');

console.log('intro cards: all checks passed');
