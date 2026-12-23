// Unit checks for the server-built AI image prompt (README part 186): a dental clinic's gallery with the old
// Hebrew placeholder must never become a pizza; the owner's English hint is kept when on-topic.
import {
  buildImageSetPrompts, buildRegenImagePrompt, categoryForImages, isEnglish, isPlaceholderHint, mentionsFood, nicheFor, businessTextOf,
  type TranslateHint,
} from '../src/services/aiImagePrompt';

function ok(c: unknown, m: string) { if (!c) { console.error('FAIL:', m); process.exit(1); } }

const noAi: TranslateHint = async () => null;
const pizzaAi: TranslateHint = async () => 'a delicious pizza on a wooden plate';
let calls = 0;
const fakeAi = (out: string): TranslateHint => async () => { calls++; return out; };

async function main() {
  // ── The real case: dental clinic, gallery slot, Hebrew placeholder ──
  const dentistName = 'מרפאת שיניים ד"ר טפירו לאה';
  const dentistText = businessTextOf({ business_name: dentistName, about_business: 'מרפאה משפחתית בחולון', ai_content: { services_or_benefits: [{ title: 'הלבנת שיניים' }] } });
  const dentCat = categoryForImages(null, dentistText, dentistName);
  ok(dentCat === 'health', `dentist category = health (${dentCat})`);
  ok(nicheFor(dentCat, dentistText).id === 'dental', 'dentist niche = dental');

  calls = 0;
  const g = await buildRegenImagePrompt({ slot: 'gallery', category: dentCat, businessText: dentistText, ownerHint: `${dentistName} - תמונה מקצועית לגלריה` }, { translate: fakeAi('should not be called') });
  ok(calls === 0, 'placeholder is not sent to the model');
  ok(/dental/i.test(g.prompt) && /clinic/i.test(g.prompt), `dentist gallery mentions dental clinic: ${g.prompt}`);
  ok(!mentionsFood(g.prompt), `dentist gallery has no food: ${g.prompt}`);
  ok(/no text/i.test(g.prompt) && /no logos/i.test(g.prompt), 'style suffix');
  ok(/no people/i.test(g.prompt), 'health calm rule');
  ok(isEnglish(g.prompt), 'final prompt is English');
  console.log('dentist gallery:', g.prompt);

  // Hero with no stored prompt and an empty field
  const h = await buildRegenImagePrompt({ slot: 'hero', category: dentCat, businessText: dentistText, ownerHint: '' }, { translate: noAi });
  ok(/dental/i.test(h.prompt) && !mentionsFood(h.prompt), `dentist hero: ${h.prompt}`);
  console.log('dentist hero:', h.prompt);

  // Hebrew owner hint → model drifts to pizza → dropped, rebuilt from the map
  const p = await buildRegenImagePrompt({ slot: 'gallery', category: dentCat, businessText: dentistText, ownerHint: 'תמונה יפה של המרפאה' }, { translate: pizzaAi });
  ok(!mentionsFood(p.prompt) && /dental/i.test(p.prompt), `pizza translation rejected: ${p.prompt}`);
  ok(p.source === 'map', 'falls back to map');

  // Hebrew owner hint → good translation used
  const t = await buildRegenImagePrompt({ slot: 'gallery', category: dentCat, businessText: dentistText, ownerHint: 'כיסא טיפולים חדש ליד חלון' }, { translate: fakeAi('a new dental treatment chair beside a bright window') });
  ok(t.source === 'owner' && /dental treatment chair/.test(t.prompt), `translated hint used: ${t.prompt}`);

  // AI failure → map
  const f = await buildRegenImagePrompt({ slot: 'gallery', category: dentCat, businessText: dentistText, ownerHint: 'משהו בעברית' }, { translate: async () => { throw new Error('down'); } });
  ok(f.source === 'map' && /dental/i.test(f.prompt), 'AI failure falls back to map');

  // English owner hint, on-topic → respected
  const e = await buildRegenImagePrompt({ slot: 'gallery', category: dentCat, businessText: dentistText, ownerHint: 'a smiling tooth model on a reception desk' }, { translate: noAi });
  ok(e.source === 'owner' && e.prompt.includes('a smiling tooth model on a reception desk'), `english hint kept: ${e.prompt}`);

  // English owner hint with food on a dentist → rebuilt
  const ef = await buildRegenImagePrompt({ slot: 'hero', category: dentCat, businessText: dentistText, ownerHint: 'pizza with cheese' }, { translate: noAi });
  ok(!mentionsFood(ef.prompt) && /dental/i.test(ef.prompt), `food hint dropped on dentist: ${ef.prompt}`);

  // ── Brows studio ──
  const browsText = 'סטודיו לעיצוב גבות וריסים - שרית';
  const browsCat = categoryForImages(null, browsText, 'שרית גבות');
  ok(browsCat === 'beauty', `brows category beauty (${browsCat})`);
  const b = await buildRegenImagePrompt({ slot: 'gallery', category: browsCat, businessText: browsText, ownerHint: 'שרית - תמונה מקצועית לגלריה' }, { translate: noAi });
  ok(/brow|beauty/i.test(b.prompt) && !mentionsFood(b.prompt), `brows gallery: ${b.prompt}`);
  ok(!/no people, no medical/.test(b.prompt), 'no health rule on beauty');

  // Stored "general" category with a brows text → still beauty (stub categories resolve by text)
  ok(categoryForImages('beauty', browsText) === 'beauty', 'stored stub category kept');

  // ── Restaurant keeps food ──
  const restText = 'מסעדה איטלקית, פסטה ופיצה מהטאבון';
  const restCat = categoryForImages(null, restText, 'טראטוריה');
  ok(restCat === 'food', `restaurant category food (${restCat})`);
  const r = await buildRegenImagePrompt({ slot: 'gallery', category: restCat, businessText: restText, ownerHint: '' }, { translate: noAi });
  ok(mentionsFood(r.prompt), `restaurant gallery keeps food: ${r.prompt}`);
  const r2 = await buildRegenImagePrompt({ slot: 'gallery', category: restCat, businessText: restText, ownerHint: 'wood-fired pizza with fresh basil' }, { translate: noAi });
  ok(r2.source === 'owner' && /pizza/.test(r2.prompt), 'restaurant food hint kept');

  // ── Lawyer and generic ──
  const law = await buildRegenImagePrompt({ slot: 'hero', category: categoryForImages(null, 'משרד עורכי דין לדיני משפחה'), businessText: 'משרד עורכי דין לדיני משפחה' }, { translate: noAi });
  ok(/law office/i.test(law.prompt), `lawyer hero: ${law.prompt}`);
  const gen = await buildRegenImagePrompt({ slot: 'hero', category: 'general', businessText: 'משהו כללי' }, { translate: noAi });
  ok(/small business/i.test(gen.prompt), `generic hero: ${gen.prompt}`);

  // ── Service slot keeps the set style ──
  const icon = await buildRegenImagePrompt({ slot: 'service', category: dentCat, businessText: dentistText, storedPrompt: 'tooth whitening', imageStyle: 'icon', primaryColorHex: '#123456' }, { translate: noAi });
  ok(/3D icon of tooth whitening/.test(icon.prompt) && /#123456/.test(icon.prompt), `icon service: ${icon.prompt}`);
  const photoSvc = await buildRegenImagePrompt({ slot: 'service', category: dentCat, businessText: dentistText, storedPrompt: 'הלבנת שיניים', imageStyle: 'photo' }, { translate: noAi });
  ok(/dental/i.test(photoSvc.prompt) && !/[א-ת]/.test(photoSvc.prompt), `hebrew service title never reaches Flux: ${photoSvc.prompt}`);

  // ── Stored hero prompt (English, full) is kept ──
  const sh = await buildRegenImagePrompt({ slot: 'hero', category: dentCat, businessText: dentistText, storedPrompt: 'Bright modern dental clinic reception with white furniture and plants, soft daylight, photorealistic, no text, no logos, landscape 4:3' }, { translate: noAi });
  ok(sh.source === 'stored' && /reception with white furniture/.test(sh.prompt), `stored hero kept: ${sh.prompt}`);

  // ── Page creation / full set: one builder for hero + services ──
  const set = await buildImageSetPrompts({
    category: dentCat, businessText: dentistText, heroPrompt: null, imageStyle: 'photo',
    services: [{ title: 'הלבנת שיניים' }, { title: 'יישור שיניים', service_icon_keyword: 'clear aligners' }, { title: 'טיפולי שורש' }, { title: 'רביעי' }],
  }, { translate: noAi });
  ok(set.services.length === 3, 'at most 3 services');
  ok(/dental/i.test(set.hero.prompt) && set.hero.source === 'map', `missing hero prompt rebuilt: ${set.hero.prompt}`);
  for (const sp of set.services) ok(!/[א-ת]/.test(sp.prompt) && !mentionsFood(sp.prompt), `service prompt is clean English: ${sp.prompt}`);
  ok(/clear aligners/.test(set.services[1].prompt), 'English icon keyword kept');
  const aiHero = 'Bright modern dental clinic reception with white furniture and plants, soft daylight, photorealistic, no text, no logos, landscape 4:3';
  const set2 = await buildImageSetPrompts({ category: dentCat, businessText: dentistText, heroPrompt: aiHero, services: [] }, { translate: noAi });
  ok(set2.hero.source === 'stored' && set2.hero.prompt.includes('reception with white furniture'), 'AI-written English hero kept');
  const set3 = await buildImageSetPrompts({ category: dentCat, businessText: dentistText, heroPrompt: 'Cozy table with fresh bread, coffee and a warm pizza, photorealistic, no text, cinematic lighting, landscape', services: [] }, { translate: noAi });
  ok(!mentionsFood(set3.hero.prompt) && /dental/i.test(set3.hero.prompt), `off-topic AI hero rejected: ${set3.hero.prompt}`);
  const set4 = await buildImageSetPrompts({ category: dentCat, businessText: dentistText, heroPrompt: 'Professional business interior for "מרפאת שיניים", warm ambient lighting', services: [] }, { translate: noAi });
  ok(!/[א-ת]/.test(set4.hero.prompt) && /dental/i.test(set4.hero.prompt), `non-English hero rebuilt: ${set4.hero.prompt}`);

  // ── Helpers ──
  ok(isPlaceholderHint('פיצה של יוסי - תמונה ראשית מקצועית'), 'hero placeholder');
  ok(isPlaceholderHint('הלבנה - תמונה מקצועית'), 'service placeholder');
  ok(!isPlaceholderHint('חדר טיפולים מואר'), 'real hint is not a placeholder');
  ok(!isEnglish('מרפאה'), 'hebrew is not english');
  ok(!mentionsFood('a bright dental clinic treatment room with a clean tray'), 'clinic has no food words');

  console.log('ai image prompt: all checks passed');
}

main().catch((e) => { console.error(e); process.exit(1); });
