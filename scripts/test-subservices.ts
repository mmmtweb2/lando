// The service breakdown (README part 173): concrete sub-services from the business's own facts, used by the
// phrase pages, the FAQ and the services polish. Fixtures: an eyebrow studio, a dentist, a plumber. No network.
import assert from 'assert';
import { emptyCard, landingInputFromCard, type TruthCard, type TruthService } from '../src/services/businessTruth';
import {
  breakdownByRules, contentWords, current, factsBlob, factsHash, fieldOf, isUmbrella, meaningKey, mergeModelAnswer, readBreakdown,
  sameMeaning, type ServiceBreakdown,
} from '../src/services/serviceBreakdown';
import { admit, allIdeas, mainPhrase, needDetails, suggest } from '../src/services/phrasePlan';
import * as Q from './_phrase-quality-fixtures';
import { forgottenWithCandidates, splitUmbrellas, type PolishedService } from '../src/services/businessPolish';
import { fieldWideQuestion, normalizeChildText } from '../src/services/seoChildPage';
import { type BreakdownDeps, dismissCandidates, getBreakdown, resetBreakdownMemory } from '../src/services/serviceBreakdown.service';
import { PolishCounter } from '../src/services/businessPolish';
import { polish, type PolishDeps } from '../src/services/businessPolish.service';
import { faqRule } from '../src/services/pageHonesty';

const svc = (name: string, description = '', source: TruthService['source'] = 'google'): TruthService => ({ name, description, source });

const BROWS: TruthCard = {
  ...emptyCard(), name: 'סטודיו נועה לגבות', category: 'מעצבת גבות', city: 'ראשון לציון', areas: ['ראשון לציון', 'חולון'],
  services: [svc('עיצוב גבות', 'עיצוב בחוט ובשעווה, וצביעה בחינה'), svc('הרמת גבות', 'למינציה לגבות שמחזיקה את הצורה לאורך זמן')],
  description: 'סטודיו לעיצוב גבות בראשון לציון. מיקרובליידינג ועיצוב גבות מותאם לפנים.',
};
const DENTIST: TruthCard = {
  ...emptyCard(), name: 'מרפאת ד"ר כהן', category: 'רופא שיניים', city: 'חיפה', areas: ['חיפה', 'קריית ביאליק'],
  services: [svc('רפואת שיניים כללית', 'בדיקות, ניקוי אבנית וסתימות לבנות'), svc('הלבנת שיניים')],
  description: 'מרפאת שיניים בחיפה. טיפולי שורש והשתלות, ויחס סבלני לילדים.',
};
const PLUMBER: TruthCard = {
  ...emptyCard(), name: 'אינסטלציה דני', category: 'אינסטלטור', city: 'גבעתיים', areas: ['גבעתיים', 'רמת גן'],
  services: [svc('אינסטלציה', 'פתיחת סתימות ואיתור נזילות'), svc('החלפת דוד שמש', 'פירוק הדוד הישן והתקנת דוד חדש')],
  description: 'אינסטלטור בגבעתיים וברמת גן.',
};
const names = (b: ServiceBreakdown) => b.offered.map((s) => s.name);

async function main() {
  // ── words ──
  assert.ok(sameMeaning('פתיחת סתימה', 'סתימות: פתיחה'), 'singular/plural and order');
  assert.ok(sameMeaning('צביעת גבות בחינה', 'צביעה בחינה לגבות'), 'Hebrew prefixes folded');
  assert.ok(!sameMeaning('עיצוב גבות', 'עיצוב גבות בחוט'), 'the more specific one is another service');
  assert.ok(!sameMeaning('התקנת דוד שמש', 'תיקון דוד שמש'));
  assert.deepEqual(contentWords('שירותי טיפול שורש'), ['שורש'], 'generic words dropped');
  assert.equal(meaningKey('צביעת גבות בחינה'), meaningKey('חינה לצביעת גבות'));

  // ── fields and umbrellas ──
  assert.equal(fieldOf(BROWS)?.id, 'brows');
  assert.equal(fieldOf(DENTIST)?.id, 'dental');
  assert.equal(fieldOf(PLUMBER)?.id, 'plumbing');
  assert.ok(isUmbrella('עיצוב גבות', BROWS) && !isUmbrella('עיצוב גבות בחוט', BROWS) && !isUmbrella('הרמת גבות', BROWS));
  assert.ok(isUmbrella('רפואת שיניים כללית', DENTIST) && isUmbrella('אינסטלציה', PLUMBER) && !isUmbrella('החלפת דוד שמש', PLUMBER));

  // ── the breakdown: offered only when evidenced; candidates never offered ──
  const fixtures: [string, TruthCard, string[], string[]][] = [
    ['brows', BROWS, ['הרמת גבות', 'מיקרובליידינג', 'צביעת גבות בחינה', 'עיצוב גבות בשעווה', 'עיצוב גבות בחוט'], ['גבות פודר (איפור קבוע)', 'טיפול לגבות דלילות']],
    ['dental', DENTIST, ['הלבנת שיניים', 'השתלות שיניים', 'טיפול שורש', 'ניקוי אבנית', 'רפואת שיניים לילדים', 'סתימות לבנות'], ['יישור שיניים', 'כתרים לשיניים']],
    ['plumbing', PLUMBER, ['החלפת דוד שמש', 'פתיחת סתימות', 'איתור ותיקון נזילות'], ['החלפת ברזים וסוללות', 'ניקוי קווי ביוב']],
  ];
  for (const [id, card, want, someCandidates] of fixtures) {
    const b = breakdownByRules(card);
    assert.equal(b.field, id);
    assert.deepEqual([...names(b)].sort(), [...want].sort(), `${id}: offered = exactly what the facts show`);
    for (const k of someCandidates) assert.ok(b.candidates.some((c) => c.name === k), `${id}: candidate ${k}`);
    const blob = factsBlob(card);
    for (const s of b.offered) assert.ok(blob.includes(s.evidence) || s.source === 'service', `${id}: evidence "${s.evidence}" is in the facts`);
    for (const c of b.candidates) assert.ok(!b.offered.some((s) => sameMeaning(s.name, c.name)), `${id}: a candidate is never also offered`);
    assert.ok(b.umbrellas.length === 1 && b.mainTopic === b.umbrellas[0], `${id}: one umbrella = the main topic`);
    assert.ok(!names(b).some((n) => isUmbrella(n, card)), `${id}: the main topic is not a sub-service`);
  }

  // ── phrase pages: per sub-service x city, specific, deduped, never the main topic, never a candidate ──
  const before = suggest(BROWS, []).ideas.map((i) => i.phrase);
  assert.ok(!before.includes('עיצוב גבות בראשון לציון'), 'no breakdown given: the rules\' breakdown is used, never the main topic (README part 178)');
  // README part 178: a sub-service needs facts of its own for a page, so this loop runs on the richer part-178 fixtures
  for (const [id, card] of [['brows', Q.BROWS], ['dental', Q.DENTAL], ['plumbing', Q.PLUMBER]] as const) {
    const b = breakdownByRules(card);
    const plan = suggest(card, [], b);
    const main = mainPhrase(card, b);
    assert.ok(plan.ideas.length >= 3, `${id}: several ideas`);
    for (const i of plan.ideas) {
      assert.ok(!sameMeaning(i.phrase, main), `${id}: never the main page's phrase (${i.phrase})`);
      if (i.intent === 'shabbat' || i.intent === 'evening') continue;   // part 178: the business itself + its hours ("רופא שיניים בשעות הערב")
      assert.ok(!isUmbrella(i.service, card), `${id}: never the umbrella service alone`);
      assert.ok(b.offered.some((s) => sameMeaning(s.name.replace(/\s*\([^)]*\)/, ''), i.service)), `${id}: only offered sub-services`);
      assert.ok(!b.candidates.some((c) => sameMeaning(c.name, i.service)), `${id}: never an unconfirmed candidate`);
    }
    for (let x = 0; x < plan.ideas.length; x++) for (let y = x + 1; y < plan.ideas.length; y++) {
      assert.ok(!sameMeaning(plan.ideas[x].phrase, plan.ideas[y].phrase), `${id}: no two ideas mean the same`);
    }
    // what exists (also in other words) is not offered again; admit agrees with suggest
    const first = plan.ideas[0];
    assert.equal(typeof admit(card, first.phrase, [], b), 'object');
    assert.equal(admit(card, main, [], b), 'not_offered', `${id}: the main phrase cannot be created as a phrase page`);
    const reworded = first.phrase.split(' ').reverse().join(' ');
    assert.ok(!suggest(card, [reworded], b).ideas.some((i) => i.phrase === first.phrase), `${id}: a page with the same words is not offered again`);
    assert.equal(admit(card, first.phrase, [reworded], b), 'too_similar');
  }
  const after = suggest(BROWS, [], breakdownByRules(BROWS)).ideas.map((i) => i.phrase);
  // part 178: only "הרמת גבות" has facts of its own here; the others are named in a list ("צריך עוד פרטים")
  assert.deepEqual(after, ['הרמת גבות בראשון לציון', 'הרמת גבות בחולון']);
  assert.deepEqual(needDetails(BROWS, breakdownByRules(BROWS)).map((x) => x.service), ['מיקרובליידינג', 'צביעת גבות בחינה', 'עיצוב גבות בשעווה', 'עיצוב גבות בחוט']);
  assert.equal(suggest(BROWS, [], breakdownByRules(BROWS)).cap, 10, '5 sub-services and 2 areas: room for 10');
  // only the umbrella is known: never the main topic in the main area
  const thin: TruthCard = { ...BROWS, services: [svc('עיצוב גבות', 'עיצוב גבות מותאם לכל פנים, בסטודיו שקט')], description: '' };
  const tb = breakdownByRules(thin);
  assert.deepEqual(tb.offered, []);
  assert.deepEqual(allIdeas(thin, tb).map((i) => i.phrase), [], 'nothing specific: no search page (part 178: the main topic in another city is a doorway page)');
  // a confirmed candidate (now a service) becomes an idea; before that it never is
  const confirmed: TruthCard = { ...BROWS, services: [...BROWS.services, svc('טיפול לגבות דלילות', '', 'customer')] };
  assert.ok(!allIdeas(BROWS, breakdownByRules(BROWS)).some((i) => i.service.includes('דלילות')));
  assert.ok(needDetails(confirmed, breakdownByRules(confirmed)).some((x) => x.service === 'טיפול לגבות דלילות'), 'confirmed but only named: it asks for details');
  const described: TruthCard = { ...BROWS, services: [...BROWS.services, svc('טיפול לגבות דלילות', 'סדרה של שלושה מפגשים עם סרום מחזק ועיסוי, למילוי אזורים ריקים', 'customer')] };
  assert.ok(allIdeas(described, breakdownByRules(described)).some((i) => i.service === 'טיפול לגבות דלילות'), 'confirmed and described: it is a page now');
  assert.ok(!breakdownByRules(confirmed).candidates.some((c) => c.key === 'sparse'), 'confirmed: no longer asked');

  // ── the model pass: the guard keeps only what the facts show ──
  const base = breakdownByRules(BROWS);
  const merged = mergeModelAnswer(base, {
    offered: [
      { name: 'עיצוב גבות מותאם לפנים', evidence: 'עיצוב גבות מותאם לפנים' },   // evidenced, specific: kept
      { name: 'איפור קבוע לגבות', evidence: 'איפור קבוע' },                       // not in the facts: dropped
      { name: 'הרמת ריסים', evidence: 'מותאם לפנים' },                             // name not in the facts: dropped
      { name: 'עיצוב גבות', evidence: 'עיצוב גבות' },                               // the umbrella: dropped
      { name: 'הרמת גבות 100%', evidence: 'הרמת גבות' },                           // a number: dropped
    ],
    common: ['הרמת ריסים', 'מיקרובליידינג', 'עיצוב גבות'],
  }, BROWS);
  assert.ok(names(merged).includes('עיצוב גבות מותאם לפנים'));
  assert.ok(!names(merged).some((n) => /איפור|ריסים|100/.test(n)) && !names(merged).includes('עיצוב גבות'));
  assert.ok(merged.candidates.some((c) => c.name === 'הרמת ריסים'), 'an unevidenced common service is only a candidate');
  assert.ok(!merged.candidates.some((c) => c.name === 'מיקרובליידינג'), 'an evidenced one is never asked about');
  assert.equal(mergeModelAnswer(base, 'garbage', BROWS), base);
  assert.deepEqual(readBreakdown(JSON.parse(JSON.stringify(merged))), merged, 'round-trips through storage');
  assert.equal(readBreakdown({ version: 2 }), null);
  // offered items whose evidence the owner removed are dropped; dismissed candidates are hidden
  const edited: TruthCard = { ...BROWS, description: 'סטודיו לעיצוב גבות בראשון לציון.' };
  assert.ok(!names(current(base, edited)).includes('מיקרובליידינג'));
  assert.ok(!current(base, BROWS, ['powder']).candidates.some((c) => c.key === 'powder'));

  // ── services polish: the umbrella split into the evidenced sub-services ──
  const rows: PolishedService[] = [
    { name: 'עיצוב גבות', description: 'עיצוב בחוט ובשעווה, וצביעה בחינה', from: [0], locked: true },
    { name: 'הרמת גבות', description: 'למינציה לגבות', from: [1], locked: true },
  ];
  const split = splitUmbrellas(rows, base, BROWS);
  assert.deepEqual(split.map((r) => r.name), ['עיצוב גבות', 'מיקרובליידינג', 'צביעת גבות בחינה', 'עיצוב גבות בשעווה', 'עיצוב גבות בחוט', 'הרמת גבות'], 'a row on Google stays; its sub-services follow it');
  assert.ok(split.filter((r) => r.split).every((r) => r.from[0] === 0 && !r.locked && r.description === ''));
  const unlocked = splitUmbrellas([{ ...rows[0], locked: false }, rows[1]], base, BROWS);
  assert.ok(!unlocked.some((r) => r.name === 'עיצוב גבות'), 'a row not on Google is replaced by its sub-services');
  assert.equal(splitUmbrellas(rows, null, BROWS), rows);
  assert.ok(!split.some((r) => base.candidates.some((c) => sameMeaning(c.name, r.name))), 'never a candidate in the list');
  const forgot = forgottenWithCandidates(['איפור קבוע', 'מיקרובליידינג'], base, split);
  assert.deepEqual(forgot, ['גבות פודר', 'טיפול לגבות דלילות', 'עיצוב גבות לגברים'], 'the field\'s candidates first, never an offered one');

  // ── the polish service end to end, with a fake model ──
  const fakeClient = { messages: { create: async () => ({ content: [{ type: 'text', text: JSON.stringify({ services: [{ from: [0], name: 'עיצוב גבות', description: 'עיצוב בחוט ובשעווה, וצביעה בחינה' }, { from: [1], name: 'הרמת גבות', description: 'למינציה לגבות' }], forgotten: [] }) }] }) } };
  const pdeps: PolishDeps = {
    client: fakeClient as unknown as PolishDeps['client'],
    card: async () => ({ card: BROWS, googleServices: ['עיצוב גבות', 'הרמת גבות'], attributeLabels: [] }),
    counter: new PolishCounter(),
    breakdown: async (_e, c) => breakdownByRules(c),
  };
  const pr = await polish('owner@example.com', 'services', {}, pdeps);
  assert.ok(pr.field === 'services' && pr.suggestion.some((r) => r.split && r.name === 'מיקרובליידינג') && pr.forgotten[0] === 'גבות פודר');

  // ── landing page input and FAQ ──
  const li = landingInputFromCard(BROWS, names(base));
  assert.ok(li.user_provided_text.includes('בפירוט (מתוך מה שכתוב למעלה): מיקרובליידינג, צביעת גבות בחינה'), 'the writer gets the specific services');
  for (const c of base.candidates) assert.ok(!li.user_provided_text.includes(c.name.split(' (')[0]), 'never a candidate in what the writer may state');
  assert.equal(landingInputFromCard(BROWS).user_provided_text.includes('בפירוט'), false, 'no breakdown: as before');
  assert.ok(faqRule({ about_business: 'x'.repeat(200) }).includes('SPECIFIC') && faqRule({ about_business: 'x'.repeat(200) }).includes('ONLY questions whose answer is written in the input'));
  const ctx = { businessName: 'סטודיו נועה', businessType: 'מעצבת גבות', area: 'ראשון לציון', phrase: 'הרמת גבות בראשון לציון', facts: factsBlob(BROWS), service: 'הרמת גבות', mainTopic: 'עיצוב גבות' };
  assert.ok(fieldWideQuestion('מה זה עיצוב גבות?', ctx), 'a question about the whole field');
  assert.ok(!fieldWideQuestion('למי מתאימה הרמת גבות?', ctx) && !fieldWideQuestion('כמה זמן מחזיקה הלמינציה?', ctx));
  const child = normalizeChildText({
    aboutContent: 'הרמת גבות בראשון לציון.',
    faq: [
      { question: 'למי מתאימה הרמת גבות?', answer: 'למי שרוצה גבות מסודרות לאורך זמן.' },
      { question: 'מה זה עיצוב גבות?', answer: 'עיצוב הצורה של הגבות.' },
      { question: 'יש אחריות?', answer: 'כן, אחריות מלאה על התוצאה.' },
    ],
  }, { hero: {}, about: {} }, ctx);
  assert.deepEqual(child.text.faq.map((f) => f.question), ['למי מתאימה הרמת גבות?'], 'specific FAQ kept; field-wide and invented promises dropped');

  // ── the cache: per business, by facts hash; the model at most once per hash; dismissals kept ──
  resetBreakdownMemory();
  let card = BROWS;
  const store = new Map<string, { facts_hash: string; breakdown: unknown; dismissed: string[] }>();
  let modelCalls = 0;
  const deps: BreakdownDeps = {
    client: { messages: { create: async () => { modelCalls++; return { content: [{ type: 'text', text: '{"offered":[],"common":["הרמת ריסים"]}' }] } as never; } } },
    card: async () => card,
    load: async (e) => store.get(e) ?? null,
    save: async (e, hash, b) => { store.set(e, { facts_hash: hash, breakdown: b, dismissed: store.get(e)?.dismissed ?? [] }); },
    saveDismissed: async (e, keys) => { const r = store.get(e); if (r) r.dismissed = keys; },
  };
  const b1 = await getBreakdown('a@x.com', { wait: true }, deps);
  assert.ok(b1 && b1.candidates.some((c) => c.name === 'הרמת ריסים') && modelCalls === 1);
  await getBreakdown('a@x.com', { wait: true }, deps);
  assert.equal(modelCalls, 1, 'same facts: from the cache');
  assert.equal(store.get('a@x.com')?.facts_hash, factsHash(BROWS));
  resetBreakdownMemory();
  const b2 = await getBreakdown('a@x.com', { wait: true }, deps);
  assert.equal(modelCalls, 1, 'after a restart: from the stored cache');
  assert.deepEqual(b2, b1);
  card = confirmed;
  const b3 = await getBreakdown('a@x.com', { wait: true }, deps);
  assert.equal(modelCalls, 2, 'facts changed: made again');
  assert.ok(b3!.offered.some((s) => s.name === 'טיפול לגבות דלילות'));
  const b4 = await dismissCandidates('a@x.com', ['powder', 'not-a-key'], deps);
  assert.ok(!b4!.candidates.some((c) => c.key === 'powder'));
  assert.deepEqual(store.get('a@x.com')?.dismissed, ['powder'], 'only known keys are kept');
  card = BROWS;
  const b5 = await getBreakdown('a@x.com', { wait: true }, deps);
  assert.ok(!b5!.candidates.some((c) => c.key === 'powder'), 'a "no" survives a change of facts');
  const none: BreakdownDeps = { ...deps, card: async () => null };
  assert.equal(await getBreakdown('b@x.com', {}, none), null);

  console.log('BEFORE (eyebrows):', before.join(' | '));
  console.log('AFTER  (eyebrows):', after.join(' | '));
  console.log('subservices: all checks passed');
}

main().catch((e) => { console.error(e); process.exit(1); });
