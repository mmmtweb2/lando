// README part 171: editor colours (ready palettes, colours from the logo, contrast) and FAQ editing
// (cap, add / delete / reorder, "עוד 3 שאלות" written from the page's facts only).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AA_CONTRAST, PRESET_PALETTES, contrastRatio, extractLogoColors, normalizeHex, paletteFromLogo, primaryTooLight, readablePrimary, rgbToHsl, hexToRgb,
} from '../src/shared/brandColors';
import { FAQ_MAX, FAQ_MESSAGES, addFaq, cleanFaq, faqListError, faqRoom, isDuplicateQuestion, moveFaq, removeFaq, type FaqItem } from '../src/shared/faqEdit';
import { validateContentEdit } from '../src/utils/pageEditInput';
import { buildMoreFaqPrompt, cleanMoreFaq, enoughFacts, factsFromPage, moreFaqCount, writeMoreFaq } from '../src/services/faqMore';
import { logoSource } from '../src/controllers/editorTools.controller';

const root = join(__dirname, '..');
let n = 0;
const t = (name: string, fn: () => void | Promise<void>) => Promise.resolve().then(fn).then(() => { n++; }, (e) => { console.error(`FAIL: ${name}`); throw e; });

async function main() {
  // ── the client copies ─────────────────────────────────────────────────────
  await t('client copies are byte-identical', () => {
    for (const f of ['brandColors', 'faqEdit']) {
      assert.equal(readFileSync(join(root, `client/src/lib/${f}.ts`), 'utf8'), readFileSync(join(root, `src/shared/${f}.ts`), 'utf8'),
        `client/src/lib/${f}.ts must be an exact copy of src/shared/${f}.ts`);
    }
  });

  // ── colours ───────────────────────────────────────────────────────────────
  await t('hex + contrast', () => {
    assert.equal(normalizeHex('#ABC'), '#aabbcc');
    assert.equal(normalizeHex('1e3a8a'), '#1e3a8a');
    assert.equal(normalizeHex('red'), null);
    assert.equal(Math.round(contrastRatio('#000000', '#ffffff')), 21);
    assert.equal(contrastRatio('#777777', '#777777'), 1);
  });
  await t('every ready palette is readable (primary vs white reaches AA)', () => {
    assert.equal(PRESET_PALETTES.length, 6);
    for (const p of PRESET_PALETTES) assert.ok(contrastRatio(p.primary, '#ffffff') >= AA_CONTRAST, p.name);
    assert.equal(new Set(PRESET_PALETTES.map((p) => p.id)).size, 6);
  });
  await t('a light primary is flagged and darkened to AA, same hue', () => {
    assert.equal(primaryTooLight('#fde047'), true);
    assert.equal(primaryTooLight('#1e3a8a'), false);
    const fixed = readablePrimary('#38bdf8');
    assert.ok(contrastRatio(fixed, '#ffffff') >= AA_CONTRAST);
    assert.ok(Math.abs(rgbToHsl(hexToRgb(fixed))[0] - rgbToHsl(hexToRgb('#38bdf8'))[0]) < 6, 'hue kept');
    assert.equal(readablePrimary('#1e3a8a'), '#1e3a8a', 'a readable colour is unchanged');
  });

  const logo = (parts: Array<[number, [number, number, number, number]]>): Uint8Array => {
    const out: number[] = [];
    for (const [count, px] of parts) for (let i = 0; i < count; i++) out.push(...px);
    return new Uint8Array(out);
  };
  await t('logo colours: brand colours, not the background or transparency', () => {
    const rgba = logo([
      [1500, [0, 0, 0, 0]],            // transparent
      [1200, [255, 255, 255, 255]],    // white background
      [700, [30, 58, 138, 255]],       // navy
      [40, [32, 60, 140, 255]],        // anti-aliased navy
      [350, [245, 158, 11, 255]],      // orange
      [100, [200, 200, 200, 255]],     // light grey
    ]);
    const colors = extractLogoColors(rgba, 3);
    assert.equal(colors.length, 2, `two brand colours: ${colors}`);
    assert.ok(contrastRatio(colors[0], '#1e3a8a') < 1.2, 'navy first (most used)');
    assert.ok(contrastRatio(colors[1], '#f59e0b') < 1.2, 'then orange');
    const pal = paletteFromLogo(colors)!;
    assert.ok(contrastRatio(pal.primary, '#1e3a8a') < 1.2, 'navy is the primary');
    assert.ok(contrastRatio(pal.accent, '#f59e0b') < 1.2, 'orange is the accent');
    assert.equal(pal.adjusted, false);
  });
  await t('logo colours: black text is used only when colours are missing; a light logo is darkened', () => {
    const colors = extractLogoColors(logo([[800, [250, 204, 21, 255]], [300, [10, 10, 10, 255]]]), 3);
    assert.equal(colors.length, 2);
    const pal = paletteFromLogo(['#facc15'])!;
    assert.equal(pal.adjusted, true);
    assert.ok(contrastRatio(pal.primary, '#ffffff') >= AA_CONTRAST);
    assert.equal(pal.accent, '#facc15', 'the original yellow stays as the accent');
    // yellow + black: black has the better contrast → primary
    assert.equal(paletteFromLogo(colors)!.primary, colors[1]);
  });
  await t('logo colours: a gradient logo (many small shades) still gives colours', () => {
    const parts: Array<[number, [number, number, number, number]]> = [[2000, [255, 255, 255, 255]]];
    for (let i = 0; i < 40; i++) parts.push([20, [200 - i * 3, 40 + i * 2, 120, 255]]);
    const colors = extractLogoColors(logo(parts), 3);
    assert.ok(colors.length >= 1, 'at least one colour');
    assert.ok(paletteFromLogo(colors));
  });
  await t('logo colours: a white-on-transparent logo gives nothing', () => {
    assert.deepEqual(extractLogoColors(logo([[500, [0, 0, 0, 0]], [500, [255, 255, 255, 255]]])), []);
    assert.equal(paletteFromLogo([]), null);
  });
  await t('logo source: data URL or our own bucket only (no fetching of other URLs)', () => {
    assert.deepEqual(logoSource('data:image/png;base64,AAAA', 'https://x.supabase.co', 'page-assets'), { kind: 'data', base64: 'AAAA' });
    assert.deepEqual(logoSource('https://x.supabase.co/storage/v1/object/public/page-assets/uploads/logo-1.webp', 'https://x.supabase.co', 'page-assets'),
      { kind: 'storage', path: 'uploads/logo-1.webp' });
    assert.equal(logoSource('https://evil.example/storage/v1/object/public/page-assets/a.webp', 'https://x.supabase.co', 'page-assets'), null);
    assert.equal(logoSource('https://x.supabase.co/storage/v1/object/public/other/a.webp', 'https://x.supabase.co', 'page-assets'), null);
    assert.equal(logoSource('https://x.supabase.co/storage/v1/object/public/page-assets/..%2F..%2Fsecret', 'https://x.supabase.co', 'page-assets'), null);
    assert.equal(logoSource('http://169.254.169.254/latest', 'https://x.supabase.co', 'page-assets'), null);
  });

  // ── FAQ list ──────────────────────────────────────────────────────────────
  const q = (i: number): FaqItem => ({ question: `שאלה ${i}`, answer: `תשובה ${i}` });
  const list = (k: number) => Array.from({ length: k }, (_, i) => q(i + 1));
  await t('add / delete / reorder', () => {
    assert.equal(addFaq(list(2)).length, 3);
    assert.deepEqual(addFaq(list(2))[2], { question: '', answer: '' });
    assert.equal(addFaq(list(FAQ_MAX)).length, FAQ_MAX, 'full list unchanged');
    assert.deepEqual(removeFaq(list(3), 1).map((f) => f.question), ['שאלה 1', 'שאלה 3']);
    assert.equal(removeFaq(list(3), 7).length, 3);
    assert.deepEqual(moveFaq(list(3), 0, 1).map((f) => f.question), ['שאלה 2', 'שאלה 1', 'שאלה 3']);
    assert.deepEqual(moveFaq(list(3), 2, -1).map((f) => f.question), ['שאלה 1', 'שאלה 3', 'שאלה 2']);
    assert.deepEqual(moveFaq(list(3), 0, -1), list(3), 'the first cannot go up');
    assert.deepEqual(moveFaq(list(3), 2, 1), list(3), 'the last cannot go down');
    const orig = list(3); moveFaq(orig, 0, 1); assert.equal(orig[0].question, 'שאלה 1', 'pure');
    assert.equal(faqRoom(list(10)), 2);
  });
  await t('clean + duplicates', () => {
    assert.deepEqual(cleanFaq([{ question: '  א? ', answer: ' ב ' }, { question: ' ', answer: 'יתום' }]), [{ question: 'א?', answer: 'ב' }]);
    assert.equal(isDuplicateQuestion('כמה זמן זה לוקח', [{ question: 'כמה זמן, זה לוקח?', answer: '' }]), true);
    assert.equal(isDuplicateQuestion('איפה אתם', [{ question: 'מתי אתם פתוחים?', answer: '' }]), false);
  });
  await t('cap of 12 on both sides', () => {
    assert.equal(FAQ_MAX, 12);
    assert.equal(faqListError(list(12)), null);
    assert.equal(faqListError(list(13)), FAQ_MESSAGES.tooMany);
    assert.equal(faqListError(list(13), 14), null, 'an old longer list that does not grow');
    assert.equal(faqListError([{ question: 1 }]), FAQ_MESSAGES.badShape);
    assert.equal(faqListError('x'), FAQ_MESSAGES.badShape);
    const prev = { hero: { title: 'א' }, faq: list(3) };
    assert.deepEqual(validateContentEdit(prev, { ...prev, faq: list(12) }), {});
    assert.equal(validateContentEdit(prev, { ...prev, faq: list(13) }).faq, FAQ_MESSAGES.tooMany);
    assert.equal(validateContentEdit(prev, { ...prev, faq: [{ question: 'x' }] }).faq, FAQ_MESSAGES.badShape);
    const old = { faq: list(14) };
    assert.deepEqual(validateContentEdit(old, { faq: list(14) }), {}, 'unchanged old page saves');
    assert.deepEqual(validateContentEdit(prev, { ...prev, faq: moveFaq(list(3), 0, 1) }), {}, 'reorder saves');
  });

  // ── "עוד 3 שאלות" ─────────────────────────────────────────────────────────
  const row = {
    business_name: 'הגינה של דנה',
    about_business: 'גינון ותחזוקת גינות פרטיות באזור השרון. אנחנו מתכננים גינות חדשות, שותלים, מתקינים השקיה בטפטוף ומטפלים בגינה פעם בשבועיים. עובדים עם צמחים חסכוניים במים.',
    user_provided_text: '',
    phone_number: '050-1234567',
    address: 'רעננה',
    ai_content: {
      hero: { title: '500 לקוחות מרוצים — הגינה הכי יפה בשרון' },
      about: { content: 'מאז 1998 אנחנו מובילים את התחום' },
      services_or_benefits: [{ title: 'תכנון גינה', description: 'תכנון גינה חדשה לפי השמש והמקום' }, { title: 'השקיה', description: 'התקנת טפטוף ושעון השקיה' }],
      contact: { business_hours: 'א-ה 8:00-16:00' },
      faq: [{ question: 'באיזה אזור אתם עובדים?', answer: 'באזור השרון.' }],
    },
  };
  const facts = factsFromPage(row, 'שירותים: גיזום עצים');
  const existing = row.ai_content.faq;
  await t('the prompt holds the facts only, never the page copy', () => {
    const { system, user } = buildMoreFaqPrompt(facts, existing, 3);
    assert.ok(user.includes('השקיה בטפטוף'), 'owner text');
    assert.ok(user.includes('תכנון גינה'), 'services');
    assert.ok(user.includes('א-ה 8:00-16:00'), 'hours');
    assert.ok(user.includes('גיזום עצים'), 'approved card');
    assert.ok(user.includes('באיזה אזור אתם עובדים?'), 'existing questions, so they are not repeated');
    assert.ok(!user.includes('500 לקוחות') && !user.includes('1998') && !user.includes('מובילים'), 'no headline / about copy');
    assert.match(system, /NO FABRICATION/);
    assert.match(system, /No prices/);
    assert.match(system, /exactly 3 NEW/);
  });
  await t('enough facts + how many', () => {
    assert.equal(enoughFacts(facts), true);
    assert.equal(enoughFacts(factsFromPage({ business_name: 'x', about_business: 'ספר', ai_content: {} })), false);
    assert.equal(moreFaqCount(list(3)), 3);
    assert.equal(moreFaqCount(list(11)), 1);
    assert.equal(moreFaqCount(list(12)), 0);
  });
  await t('the answer is checked in code', () => {
    const raw = { faq: [
      { question: 'האם אתם מתקינים השקיה?', answer: 'כן, אנחנו מתקינים טפטוף ושעון השקיה.' },
      { question: 'באיזה אזור אתם עובדים', answer: 'בשרון.' },                          // duplicate of the page
      { question: 'כמה עולה תכנון?', answer: 'תכנון גינה עולה 1500 ₪.' },                // price + invented number
      { question: 'כמה שנים אתם בתחום?', answer: 'יותר מ-20 שנה.' },                     // invented number
      { question: 'מתי אתם עובדים?', answer: 'בימים א-ה בין 8:00 ל-16:00.' },             // numbers from the facts
      { question: 'האם יש Gardenשירות?', answer: 'כן.' },                                // mixed alphabet
      { question: 'האם אתם מתכננים גינה חדשה?', answer: 'כן, לפי השמש והמקום.' },
    ] };
    const out = cleanMoreFaq(raw, existing, facts, 3);
    assert.deepEqual(out.map((f) => f.question), ['האם אתם מתקינים השקיה?', 'מתי אתם עובדים?', 'האם אתם מתכננים גינה חדשה?']);
    assert.equal(cleanMoreFaq(raw, existing, facts, 1).length, 1, 'never more than asked');
    assert.deepEqual(cleanMoreFaq('nonsense', existing, facts, 3), []);
  });
  await t('writeMoreFaq: one call, the right count, parsed loosely', async () => {
    let calls = 0;
    let asked = '';
    const out = await writeMoreFaq(facts, list(10), async (_s, u) => {
      calls++; asked = u;
      return '```json\n{"faq":[{"question":"האם אתם גוזמים עצים?","answer":"כן, גיזום עצים הוא אחד השירותים."},{"question":"האם יש השקיה?","answer":"כן, טפטוף."},{"question":"ועוד?","answer":"כן."}]}\n```';
    });
    assert.equal(calls, 1);
    assert.match(asked, /Write 2 new items/);
    assert.equal(out.length, 2);
    assert.deepEqual(await writeMoreFaq(facts, list(12), async () => { throw new Error('must not call'); }), []);
  });

  // ── routes ────────────────────────────────────────────────────────────────
  await t('the new routes need login and page ownership', () => {
    const src = readFileSync(join(root, 'src/routes/landing.routes.ts'), 'utf8');
    for (const r of ["'/:id/logo-colors'", "'/:id/faq-more'"]) {
      const line = src.split('\n').find((l) => l.includes(r)) ?? '';
      assert.ok(line.includes('requireAuth') && line.includes('requireOwnPage'), r);
    }
    assert.ok((src.split('\n').find((l) => l.includes("'/:id/faq-more'")) ?? '').includes('aiLimiter'), 'AI rate limit');
  });

  console.log(`editor colours + FAQ: ${n} checks passed`);
}

main().catch((e) => { console.error(e); process.exit(1); });
