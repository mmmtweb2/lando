// Search-page quality (README part 178): names the way Israelis search, a page only with facts of its own, and
// content checks after the model wrote it. Fixtures: an eyebrow studio in ראשון לציון, a dental clinic in רחובות,
// a plumber in נס ציונה (scripts/_phrase-quality-fixtures.ts). The model is a fake that writes generic text. No network.
import assert from 'assert';
import { emptyCard, factsText, type TruthCard } from '../src/services/businessTruth';
import { breakdownByRules } from '../src/services/serviceBreakdown';
import { allIdeas, admit, needDetails, suggest } from '../src/services/phrasePlan';
import {
  BANNED_PHRASES, bannedIn, inArea, isConcrete, nameProblems, neighbourhoodsOf, overlapRatio, pageFactsFor, planIdeas,
  reviewPageText, sentencesOf, shortArea, stripFiller,
} from '../src/services/phraseQuality';
import { CHILD_SYSTEM, ChildQualityError, buildChildContent, childUserPrompt, generateChildText, type ChildContext } from '../src/services/seoChildPage';
import { cleanMoreFaq } from '../src/services/faqMore';
import { normalizeKit } from '../src/services/seoContent';
import { suggestPhrases } from '../src/services/seoPhrases';
import { BROWS, DENTAL, PLUMBER, MAIN_PAGES, GENERIC_DRAFTS, FIXED_DRAFTS } from './_phrase-quality-fixtures';

const CARDS: Record<string, TruthCard> = { brows: BROWS, dental: DENTAL, plumbing: PLUMBER };
const phrases = (c: TruthCard) => allIdeas(c, breakdownByRules(c)).map((i) => i.phrase);

async function main() {
  // ── places ──
  assert.equal(inArea('ראשון לציון'), 'בראשון לציון');
  assert.equal(inArea('השרון'), 'בשרון', 'a region with the article loses it after ב');
  assert.equal(inArea('הרצליה'), 'בהרצליה', 'a city that starts with ה keeps it');
  assert.equal(shortArea('ראשון לציון'), 'ראשון');
  assert.deepEqual(neighbourhoodsOf(PLUMBER), ['נווה כרמית', 'גני איריס']);

  // ── names: the three businesses ──
  assert.deepEqual(phrases(BROWS), [
    'למינציה לגבות בראשון לציון', 'מיקרובליידינג בראשון לציון', 'מחיר מיקרובליידינג בראשון',
    'למינציה לגבות בנס ציונה', 'מיקרובליידינג בנס ציונה',
  ]);
  assert.deepEqual(needDetails(BROWS).map((x) => x.service), ['צביעת גבות בחינה', 'עיצוב גבות בשעווה', 'עיצוב גבות בחוט'], 'named only: needs details, no page');
  assert.deepEqual(phrases(DENTAL), ['השתלות שיניים ברחובות', 'הלבנת שיניים ברחובות', 'רפואת שיניים לילדים ברחובות', 'רופא שיניים בשעות הערב ברחובות']);
  assert.deepEqual(needDetails(DENTAL).map((x) => x.service), ['טיפול שורש', 'ניקוי אבנית', 'סתימות לבנות']);
  assert.deepEqual(phrases(PLUMBER), [
    'פתיחת סתימות בנס ציונה', 'איתור נזילות בנס ציונה', 'פתיחת סתימות דחוף בנס ציונה',
    'פתיחת סתימות ברחובות', 'איתור נזילות ברחובות', 'פתיחת סתימות בנווה כרמית',
  ]);
  assert.deepEqual(needDetails(PLUMBER).map((x) => x.service), ['החלפת דוד שמש', 'החלפת ברזים']);

  for (const [id, c] of Object.entries(CARDS)) {
    const b = breakdownByRules(c);
    const plan = planIdeas(c, b);
    assert.ok(plan.ideas.length <= 10, `${id}: at most 10`);
    for (const i of plan.ideas) {
      assert.deepEqual(nameProblems(i.phrase), [], `${id}: "${i.phrase}" passes the name filter`);
      assert.ok(!i.phrase.includes(plan.mainPhrase), `${id}: never the main page (${plan.mainPhrase})`);
      assert.ok(!b.candidates.some((k) => i.phrase.includes(k.name.split(' (')[0])), `${id}: never an unconfirmed candidate`);
      assert.ok(i.why.length > 5, `${id}: every idea says why`);
      // every page idea has facts of its own to stand on
      assert.ok(pageFactsFor(c, b, i).factWords.length >= 4, `${id}: "${i.phrase}" has facts`);
    }
    for (const n of needDetails(c, b)) assert.equal(admit(c, `${n.service} ${inArea(c.areas[0])}`, [], b), 'not_offered', `${id}: a thin service cannot be created by hand either`);
  }

  // modifiers only with evidence
  assert.ok(!phrases(DENTAL).some((p) => p.startsWith('מחיר')), 'no price page without a price in the facts');
  assert.ok(!phrases(BROWS).some((p) => /דחוף|24 שעות/.test(p)), '"24 שעות אחרי הטיפול" is not "24 hours a day", and brows are booked, not urgent');
  assert.ok(!phrases({ ...PLUMBER, services: PLUMBER.services.map((s) => ({ ...s, description: s.description.replace('זמינים לקריאות דחופות גם בלילה.', '') })), notes: '' }).some((p) => p.includes('דחוף')), 'no "דחוף" when the facts never say it');
  const shabbat = { ...DENTAL, hours: [...DENTAL.hours, { day: 'SATURDAY' as const, open: '20:00', close: '23:00' }] };
  assert.ok(phrases(shabbat).includes('רופא שיניים בשבת ברחובות'), 'open on Saturday: a Shabbat page');
  assert.ok(!phrases(PLUMBER).some((p) => p.includes('ערב')), 'an emergency trade gets "דחוף", not an evening page');
  const kids = { ...BROWS, services: BROWS.services.map((s) => s.name === 'למינציה לגבות' ? { ...s, description: `${s.description} מתאים גם לגברים.` } : s) };
  assert.ok(phrases(kids).includes('למינציה לגבות לגברים בראשון לציון'), 'an audience the service\'s own facts name');
  assert.ok(!phrases(BROWS).some((p) => p.includes('לכלות')), '"כלות" in the notes is about the studio, not a service: no audience page');

  // the name filter
  for (const bad of ['שירותי אינסטלטור בחיפה', 'אינסטלטור מומלץ בחיפה', 'מעצבת גבות הכי טובה בראשון', 'רופא השיניים הטוב ביותר ברחובות', 'אינסטלטור זול בחולון', 'איך בוחרים רופא שיניים בחיפה', 'פתיחת סתימות מקצועית בנס ציונה', 'אינסטלטור מהיר בחולון', 'הלבנת שיניים במבצע ברחובות']) {
    assert.ok(nameProblems(bad).length > 0, `rejected: ${bad}`);
  }
  for (const good of ['למינציה לגבות בראשון לציון', 'מחיר מיקרובליידינג בראשון', 'פתיחת סתימות דחוף בנס ציונה', 'פתיחת סתימות 24 שעות בנס ציונה', 'רפואת שיניים לילדים ברחובות']) {
    assert.deepEqual(nameProblems(good), [], `fine: ${good}`);
  }
  assert.deepEqual(nameProblems('עיצוב גבות בראשון לציון', { main: 'עיצוב גבות בראשון לציון' }), ['main_page']);
  assert.ok(nameProblems('צביעת גבות בחינה לגבות בחולון').includes('repeat'));
  assert.ok(nameProblems('פתיחת סתימות ב נס ציונה').includes('awkward'));
  assert.ok(nameProblems('גבות פודר בחולון', { candidates: ['גבות פודר (איפור קבוע)'], offered: [] }).includes('candidate'));
  assert.ok(nameProblems('מחיר 300 למיקרובליידינג').includes('number'));

  // the old content-plan suggestions: no generic templates any more
  assert.deepEqual(suggestPhrases('אינסטלטור', ['נס ציונה', 'רחובות']), ['אינסטלטור בנס ציונה', 'אינסטלטור ברחובות']);

  // ── content: filler ──
  assert.deepEqual(bannedIn('אנו מציעים שירות מקצועי ואיכותי'), ['אנו מציעים שירות מקצועי ואיכותי', 'שירות מקצועי', 'מקצועי ואיכותי']);
  assert.deepEqual(bannedIn('ידאגו לשביעות רצונכם'), ['לשביעות רצונכם']);
  assert.deepEqual(bannedIn('לשביעות רצון מלאה'), ['שביעות רצון']);
  assert.deepEqual(bannedIn('יחס אישי לכל לקוחה', 'אצלנו יחס אישי לכל לקוחה'), [], 'filler the owner wrote is theirs to keep');
  assert.equal(stripFiller('הרמת גבות בראשון לציון, עם צוות מנוסה ושירות אדיב.').text, 'הרמת גבות בראשון לציון.', 'cut down to its factual part');
  assert.equal(stripFiller('בסטודיו, צוות מנוסה ושירות אדיב.').text, '', 'too little left: the sentence goes');
  assert.equal(
    stripFiller('הטיפול כולל הרמה וסידור של שערות הגבה וצביעה עדינה, עם צוות מנוסה ושירות אדיב.').text,
    'הטיפול כולל הרמה וסידור של שערות הגבה וצביעה עדינה.', 'the filler clause is cut, the fact stays',
  );
  assert.equal(stripFiller('בלי שום דבר כללי. b').text, 'בלי שום דבר כללי. b', 'no filler: untouched');
  assert.ok(BANNED_PHRASES.length >= 40);

  // concreteness and overlap
  const bf = pageFactsFor(BROWS, breakdownByRules(BROWS), { service: 'למינציה לגבות', area: 'ראשון לציון', intent: 'service' });
  assert.ok(isConcrete('הטיפול נמשך כ-45 דקות.', bf.factWords, factsText(BROWS)));
  assert.ok(!isConcrete('זה טיפול נהדר שכולן אוהבות.', bf.factWords, factsText(BROWS)));
  assert.ok(!isConcrete('בדרך כלל כשעה וחצי.', bf.factWords, factsText(BROWS)), 'a duration the owner never gave');
  assert.ok(overlapRatio(MAIN_PAGES.brows.about.content, [MAIN_PAGES.brows.about.content]) === 1);
  assert.ok(overlapRatio('הטיפול נמשך כ-45 דקות והתוצאה מחזיקה 6-8 שבועות.', [MAIN_PAGES.brows.about.content]) < 0.2);

  // ── content: the review of one page ──
  const review = reviewPageText({ heroSubtitle: 'שירות מקצועי ואיכותי', aboutContent: (GENERIC_DRAFTS.brows as any).aboutContent, faq: (GENERIC_DRAFTS.brows as any).faq }, { factWords: bf.factWords, others: [MAIN_PAGES.brows.about.content], ownerFacts: factsText(BROWS), allowedText: factsText(BROWS) });
  assert.equal(review.text.aboutContent, 'למינציה לגבות היא הרמה וסידור של שערות הגבה בכיוון אחיד, וכוללת צביעה עדינה. הטיפול נמשך כ-45 דקות והתוצאה מחזיקה 6-8 שבועות.');
  assert.ok(!review.text.faq.some((q) => q.question === 'למה לבחור בנו?'), '"why choose us" is not a question about the service');
  assert.ok(review.removed.length >= 5);
  const copy = reviewPageText({ heroSubtitle: '', aboutContent: `${MAIN_PAGES.plumbing.about.content} ${MAIN_PAGES.plumbing.about.content.replace('אבי', 'הוא')}`, faq: [] }, { factWords: ['נס', 'ציונה', 'סתימות'], others: [MAIN_PAGES.plumbing.about.content], ownerFacts: '', allowedText: '' });
  assert.equal(copy.verdict, 'thin', 'sentences copied from the main page are removed: nothing of its own is left');

  // ── the writer with a fake model ──
  const ctxOf = (id: string, phrase: string): ChildContext => {
    const c = CARDS[id], b = breakdownByRules(c);
    const idea = planIdeas(c, b).ideas.find((i) => i.phrase === phrase)!;
    assert.ok(idea, `${id}: "${phrase}" is an idea`);
    return { businessName: c.name, businessType: c.category, area: idea.area, phrase, facts: factsText(c), service: idea.service, mainTopic: b.mainTopic, page: pageFactsFor(c, b, idea) };
  };
  const fake = (drafts: unknown[]) => { let n = 0; const seen: string[] = []; return { seen, call: async (system: string, user: string) => { seen.push(`${system}\n---\n${user}`); return JSON.stringify(drafts[Math.min(n++, drafts.length - 1)]); } }; };
  const clean = (t: { aboutContent: string; heroSubtitle: string; faq: Array<{ question: string; answer: string }> }, id: string, page: ChildContext['page']) => {
    const all = [t.heroSubtitle, t.aboutContent, ...t.faq.flatMap((q) => [q.question, q.answer])].join(' ');
    assert.deepEqual(bannedIn(all, factsText(CARDS[id])), [], `${id}: no filler left`);
    for (const s of sentencesOf(t.aboutContent)) assert.ok(isConcrete(s, page!.factWords, factsText(CARDS[id])), `${id}: concrete: ${s}`);
  };

  // brows: the generic draft is cleaned down to its facts (one retry, then the best usable draft)
  let ctx = ctxOf('brows', 'למינציה לגבות בראשון לציון');
  let f = fake([GENERIC_DRAFTS.brows]);
  let out = await generateChildText(MAIN_PAGES.brows, ctx, { call: f.call });
  clean(out.text, 'brows', ctx.page);
  assert.ok(out.text.aboutContent.includes('45 דקות') && out.text.faq.length >= 2);
  assert.equal(f.seen.length, 2, 'one more try after a draft that lost too much');
  assert.ok(f.seen[1].includes('YOUR PREVIOUS DRAFT WAS REJECTED') && f.seen[1].includes('הצוות המנוסה שלנו ידאג לשביעות רצונכם המלאה.'), 'the second try is told what was removed');
  assert.ok(!out.text.faq.some((q) => q.question.includes('עיצוב גבות?')), 'a question about the whole field is the main page\'s');

  // dental: generic twice -> no page; generic then factual -> the factual page
  ctx = ctxOf('dental', 'השתלות שיניים ברחובות');
  await assert.rejects(generateChildText(MAIN_PAGES.dental, ctx, { call: fake([GENERIC_DRAFTS.dental]).call }), (e: unknown) => e instanceof ChildQualityError && e.verdict === 'thin');
  out = await generateChildText(MAIN_PAGES.dental, ctx, { call: fake([GENERIC_DRAFTS.dental, FIXED_DRAFTS.dental]).call });
  clean(out.text, 'dental', ctx.page);
  assert.ok(out.text.aboutContent.includes('צילום CT') && !out.text.faq.some((q) => q.question.includes('כואבת')), '"ללא כאבים" (a medical promise) is gone');

  // plumber: nothing usable in the first draft -> the second, factual one
  ctx = ctxOf('plumbing', 'פתיחת סתימות דחוף בנס ציונה');
  f = fake([GENERIC_DRAFTS.plumbing, FIXED_DRAFTS.plumbing]);
  out = await generateChildText(MAIN_PAGES.plumbing, ctx, { call: f.call });
  clean(out.text, 'plumbing', ctx.page);
  assert.equal(out.attempts, 2);
  assert.ok(out.text.aboutContent.includes('נווה כרמית') && out.text.faq.length >= 3, 'local relevance and 3+ FAQ');
  assert.equal(out.text.ctaText, 'התקשרו לאבי');
  const child = buildChildContent(MAIN_PAGES.plumbing, out.text);
  assert.equal(child.hero.primary_cta_text, 'התקשרו לאבי', 'the page\'s own button');
  assert.ok(!child.faq.some((q: { question: string }) => q.question === MAIN_PAGES.plumbing.faq[0].question), 'not the main page\'s FAQ');

  // a sibling page that already says the same: the new page is a near-duplicate and is not made
  const sib = (FIXED_DRAFTS.plumbing as any);
  await assert.rejects(generateChildText(MAIN_PAGES.plumbing, ctx, { call: fake([FIXED_DRAFTS.plumbing]).call, others: [sib.aboutContent, ...sib.faq.map((q: any) => q.answer)] }), (e: unknown) => e instanceof ChildQualityError);

  // numbers guard still on: an invented duration or price never survives
  out = await generateChildText(MAIN_PAGES.dental, ctx = ctxOf('dental', 'השתלות שיניים ברחובות'), { call: fake([{ ...(FIXED_DRAFTS.dental as any), aboutContent: `${(FIXED_DRAFTS.dental as any).aboutContent} השתלה עולה 4,500 ₪.` }]).call });
  assert.ok(!out.text.aboutContent.includes('4,500'));

  // ── the prompts ──
  assert.ok(CHILD_SYSTEM.includes('EVERY sentence must state at least one concrete fact') && CHILD_SYSTEM.includes('צוות מנוסה') && CHILD_SYSTEM.includes('NO FABRICATION'));
  const user = childUserPrompt(MAIN_PAGES.plumbing, ctxOf('plumbing', 'פתיחת סתימות דחוף בנס ציונה'));
  assert.ok(user.includes('PAGE FACTS') && user.includes('זמינות לקריאות דחופות') && user.includes('נווה כרמית') && user.includes('<data>'));

  // ── the other writers get the same filler check ──
  const facts = { businessName: 'אבי', ownerText: 'פתיחת סתימות עם קפיץ חשמלי בנס ציונה' };
  assert.deepEqual(cleanMoreFaq({ faq: [{ question: 'למה לבחור בנו?', answer: 'צוות מנוסה ושירות אדיב.' }, { question: 'במה פותחים סתימות?', answer: 'עם קפיץ חשמלי.' }] }, [], facts, 3).map((q) => q.question), ['במה פותחים סתימות?']);
  const kit = normalizeKit({ answer: 'אבי פותח סתימות עם קפיץ חשמלי בנס ציונה. אנו מציעים שירות מקצועי ואיכותי.', faq: [{ question: 'למה לבחור בנו?', answer: 'כי אנחנו הכי טובים.' }] }, { businessName: 'אבי', businessType: 'אינסטלטור', area: 'נס ציונה', phrase: 'פתיחת סתימות בנס ציונה', facts: 'קפיץ חשמלי' });
  assert.equal(kit.answer, 'אבי פותח סתימות עם קפיץ חשמלי בנס ציונה.');
  assert.equal(kit.faq.length, 0);

  // a card with nothing specific: no ideas, nothing asked of the owner that is not theirs
  assert.deepEqual(planIdeas({ ...emptyCard(), name: 'x', category: 'אינסטלטור', city: 'חולון', services: [] }).ideas, []);

  console.log('phrase quality: all checks passed');
}
main().catch((e) => { console.error(e); process.exit(1); });
