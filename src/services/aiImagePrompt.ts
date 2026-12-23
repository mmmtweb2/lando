// The English prompt for every AI image the editor regenerates (README part 186).
//
// Why this exists: the editor used to pre-fill the prompt with Hebrew placeholders ("<name> - תמונה מקצועית
// לגלריה") and the server sent that text almost raw to fal.ai Flux. Flux does not understand Hebrew, so a dental
// clinic got a photo of a pizza. The prompt is now always built HERE, from the page's business type (category +
// a finer niche read from the business's own text) and the slot (hero / gallery / service). The owner's text is
// only an optional hint: English is used as written, anything else is turned into a short English subject by one
// claude-haiku-4-5 call grounded in the business type. If that call fails, or the result drifts to food on a
// business that is not about food, the prompt is rebuilt from the deterministic niche → scene map below.
//
// Pure except for the injectable `translate` dependency (default: one Haiku call; null without an API key).
import { aiClient } from './aiErrors';
import { detectCategory, isCategoryId, normalizeText, type CategoryId } from './pageCategory';

export type ImageSlotKind = 'hero' | 'gallery' | 'service';

export const HINT_MODEL = 'claude-haiku-4-5';
const MAX_HINT_CHARS = 300;

// ─── Niche → English scene map ────────────────────────────────────────────────

export interface Niche {
  id: string;
  category: CategoryId;
  /** "a dental clinic" — where the photo is taken. */
  place: string;
  hero: string;
  gallery: string;
  /** A service photo when the service itself can't be told. */
  service: string;
  /** Food may appear in this business's photos. */
  food?: boolean;
  /** A catch-all of its category (clinic, office, ...): chosen only when no specific niche matches. */
  broad?: boolean;
  /** Hebrew / English keywords (normalised words; a trailing * = English stem). */
  kw: string[];
}

export const NICHES: Niche[] = [
  // health
  { id: 'dental', category: 'health', place: 'a modern dental clinic',
    hero: 'a calm, bright, modern dental clinic treatment room with a clean dental chair, soft daylight through large windows, white and light-wood tones, empty, no people',
    gallery: 'a close detail of neatly arranged dental instruments on a clean tray beside a modern dental chair, soft clinic light',
    service: 'a modern dental treatment room with a dental chair and an overhead lamp',
    kw: ['שיניים', 'שיננית', 'אורתודנט', 'אורתודונט', 'אורתודנטיה', 'dentist*', 'dental', 'orthodont*', 'teeth'] },
  { id: 'physio', category: 'health', place: 'a physiotherapy clinic',
    hero: 'a calm, bright physiotherapy clinic room with a treatment bed and exercise equipment, soft daylight, empty, no people',
    gallery: 'a detail of physiotherapy equipment, resistance bands and a foam roller on a treatment bed, soft daylight',
    service: 'a physiotherapy treatment bed with rehabilitation equipment',
    kw: ['פיזיותרפיה', 'פיזיותרפיסט', 'פיזיותרפיסטית', 'physio*', 'physiotherap*', 'כירופרקט', 'אוסטאופת', 'chiropract*'] },
  { id: 'therapy', category: 'health', place: 'a calm therapy room',
    hero: 'a calm, bright therapy room with two comfortable armchairs, plants and soft daylight, empty, no people',
    gallery: 'a quiet corner of a therapy room with an armchair, a plant and a side table, soft daylight',
    service: 'a calm therapy room with two armchairs',
    kw: ['פסיכולוג', 'פסיכולוגית', 'פסיכותרפיה', 'פסיכותרפיסט', 'טיפול רגשי', 'קלינאית', 'קלינאי', 'psycholog*', 'therap*', 'counsel*'] },
  { id: 'clinic', broad: true, category: 'health', place: 'a modern medical clinic',
    hero: 'a calm, bright, modern medical clinic examination room, clean and tidy, soft daylight, empty, no people',
    gallery: 'a detail of a tidy modern clinic reception with plants and soft daylight',
    service: 'a clean modern clinic examination room',
    kw: ['רופא', 'רופאה', 'מרפאה', 'מרפאת', 'קליניקה', 'clinic', 'doctor', 'medical', 'רפואה', 'רפואי', 'רפואית'] },
  // beauty
  { id: 'brows', category: 'beauty', place: 'an elegant beauty studio',
    hero: 'an elegant, bright beauty studio with a treatment bed, soft lighting, neutral tones, empty, no people',
    gallery: 'a detail of brow and lash styling tools, brushes and tweezers on a marble surface in a beauty studio',
    service: 'brow and lash styling tools arranged on a marble table',
    kw: ['גבות', 'ריסים', 'brows', 'brow', 'lashes', 'lash', 'מיקרובליידינג', 'microblading', 'איפור קבוע'] },
  { id: 'nails', category: 'beauty', place: 'a bright nail salon',
    hero: 'a bright, stylish nail salon with a manicure table and pastel nail polish bottles, empty, no people',
    gallery: 'rows of pastel nail polish bottles on a white manicure table',
    service: 'a manicure station with nail polish bottles',
    kw: ['ציפורניים', 'מניקור', 'פדיקור', 'nails', 'nail', 'manicure', 'pedicure'] },
  { id: 'hair', category: 'beauty', place: 'a modern hair salon',
    hero: 'a modern, bright hair salon with styling chairs and large mirrors, empty, no people',
    gallery: 'a detail of professional hair styling tools, scissors and combs on a salon counter',
    service: 'a salon styling chair in front of a large mirror',
    kw: ['מספרה', 'מספרת', 'ספר', 'תספורת', 'שיער', 'עיצוב שיער', 'barber*', 'hair*', 'salon'] },
  { id: 'spa', category: 'beauty', place: 'a calm spa',
    hero: 'a calm spa treatment room with a massage bed, folded towels, candles and soft warm light, empty, no people',
    gallery: 'folded white towels, smooth stones and a plant in a calm spa',
    service: 'a massage bed with folded towels in a calm spa room',
    kw: ['ספא', 'עיסוי', 'עיסויים', 'מסאז', 'spa', 'massage', 'רפלקסולוגיה'] },
  { id: 'beauty', broad: true, category: 'beauty', place: 'an elegant beauty studio',
    hero: 'an elegant, bright beauty studio with a treatment bed and skincare products, soft lighting, empty, no people',
    gallery: 'skincare bottles and beauty tools neatly arranged on a marble surface',
    service: 'skincare products arranged on a marble surface in a beauty studio',
    kw: ['קוסמטיקאית', 'קוסמטיקה', 'אסתטיקה', 'איפור', 'מאפרת', 'טיפוח', 'יופי', 'beauty', 'cosmetic*', 'makeup', 'skincare'] },
  // professional
  { id: 'lawyer', category: 'professional', place: 'a law office',
    hero: 'a calm, bright, modern law office with a wooden desk, bookshelves with law books and large windows, empty, no people',
    gallery: 'a detail of law books, a pen and documents on a wooden desk',
    service: 'a tidy desk with legal documents and a pen in a law office',
    kw: ['עורך דין', 'עורכת דין', 'עורכי דין', 'עו"ד', 'משפטי', 'lawyer', 'attorney', 'law', 'legal', 'נוטריון', 'notary'] },
  { id: 'accounting', category: 'professional', place: 'a modern accounting office',
    hero: 'a calm, bright, modern office with a tidy desk, a laptop and neat folders, empty, no people',
    gallery: 'a detail of a calculator, a laptop and neat folders on a desk',
    service: 'a desk with a laptop, a calculator and neat documents',
    kw: ['רואה חשבון', 'רואת חשבון', 'רו"ח', 'הנהלת חשבונות', 'יועץ מס', 'accountant', 'accounting', 'bookkeep*', 'tax'] },
  { id: 'realestate', category: 'professional', place: 'a bright modern apartment',
    hero: 'a bright, modern, empty apartment living room with large windows and daylight',
    gallery: 'a modern building exterior on a sunny day',
    service: 'a bright modern living room in an apartment for sale',
    kw: ['נדל"ן', 'תיווך', 'מתווך', 'מתווכת', 'דירות', 'real', 'estate', 'realtor', 'משכנתאות', 'mortgage*'] },
  { id: 'architect', category: 'professional', place: 'an architecture studio',
    hero: 'a bright architecture studio with drafting tables, plans and a building model, empty, no people',
    gallery: 'a detail of architectural plans and a small building model on a desk',
    service: 'architectural plans spread on a desk with a building model',
    kw: ['אדריכל', 'אדריכלית', 'עיצוב פנים', 'מעצבת פנים', 'architect*', 'interior design*'] },
  { id: 'office', broad: true, category: 'professional', place: 'a modern office',
    hero: 'a calm, bright, modern office meeting room with a table and large windows, empty, no people',
    gallery: 'a detail of a notebook, a pen and a laptop on a meeting table',
    service: 'a bright modern meeting room',
    kw: ['ייעוץ', 'יועץ', 'יועצת', 'ביטוח', 'consult*', 'insurance', 'office', 'משרד'] },
  // food
  { id: 'cafe', category: 'food', place: 'a cozy café', food: true,
    hero: 'a cozy, bright café interior with wooden tables and warm light, empty, no people',
    gallery: 'a cup of coffee and a pastry on a wooden café table',
    service: 'a freshly made coffee on a café counter',
    kw: ['בית קפה', 'קפה', 'cafe', 'café', 'coffee'] },
  { id: 'bakery', category: 'food', place: 'a bakery', food: true,
    hero: 'a warm, bright bakery with fresh bread and pastries on wooden shelves, no people',
    gallery: 'fresh bread loaves and pastries on a wooden counter',
    service: 'fresh baked goods on a bakery counter',
    kw: ['מאפייה', 'מאפיה', 'קונדיטוריה', 'עוגות', 'bakery', 'bread', 'pastry', 'cakes'] },
  { id: 'restaurant', category: 'food', place: 'a restaurant', food: true,
    hero: 'a warm, inviting restaurant interior with set tables and soft light, empty, no people',
    gallery: 'a beautifully plated dish on a restaurant table',
    service: 'a beautifully plated dish',
    kw: ['מסעדה', 'מסעדת', 'קייטרינג', 'שף', 'פיצריה', 'פיצה', 'המבורגר', 'סושי', 'אוכל', 'restaurant', 'catering', 'chef', 'pizza*', 'burger', 'food', 'kitchen'] },
  // trades
  { id: 'plumber', category: 'trades', place: 'a home',
    hero: 'a clean, bright modern bathroom with new chrome fixtures, no people',
    gallery: 'a detail of new chrome pipes and plumbing tools on a clean surface',
    service: 'professional plumbing tools and new pipes',
    kw: ['אינסטלטור', 'אינסטלציה', 'שרברב', 'plumb*'] },
  { id: 'electrician', category: 'trades', place: 'a home',
    hero: 'a bright modern home interior with neat lighting fixtures, no people',
    gallery: 'a detail of a neat electrical panel and electrician tools',
    service: 'electrician tools and a neat electrical panel',
    kw: ['חשמלאי', 'חשמל', 'electric*'] },
  { id: 'cleaning', category: 'trades', place: 'a clean home',
    hero: 'a spotless, bright modern living room after cleaning, no people',
    gallery: 'cleaning supplies neatly arranged in a bright clean kitchen',
    service: 'professional cleaning supplies in a bright clean room',
    kw: ['ניקיון', 'נקיון', 'מנקה', 'cleaning', 'cleaner*'] },
  { id: 'garden', category: 'trades', place: 'a garden',
    hero: 'a lush, well-kept home garden with green lawn and plants on a sunny day, no people',
    gallery: 'a detail of gardening tools beside fresh green plants',
    service: 'a neatly landscaped garden',
    kw: ['גינון', 'גנן', 'גינה', 'garden*', 'landscap*'] },
  { id: 'renovation', category: 'trades', place: 'a renovated home',
    hero: 'a bright, freshly renovated modern home interior, no people',
    gallery: 'a detail of professional renovation tools on a workbench',
    service: 'a freshly renovated modern room',
    kw: ['שיפוצים', 'שיפוץ', 'שיפוצניק', 'קבלן', 'ריצוף', 'צביעה', 'נגר', 'נגרות', 'גבס', 'איטום', 'renovat*', 'contractor', 'carpent*', 'handyman'] },
  { id: 'trades', broad: true, category: 'trades', place: 'a workshop',
    hero: 'a tidy, bright professional workshop with tools neatly on the wall, no people',
    gallery: 'a detail of professional tools neatly arranged on a workbench',
    service: 'professional tools neatly arranged',
    kw: ['מזגנים', 'מנעולן', 'הובלות', 'הדברה', 'טכנאי', 'locksmith', 'hvac', 'moving'] },
  // arts & events
  { id: 'photo', category: 'arts_events', place: 'a photography studio',
    hero: 'a bright photography studio with a camera on a tripod and soft studio lights, no people',
    gallery: 'a detail of a professional camera and lenses on a wooden table',
    service: 'a professional camera with lenses',
    kw: ['צלם', 'צלמת', 'צילום', 'photograph*'] },
  { id: 'events', category: 'arts_events', place: 'an event venue',
    hero: 'an elegant event venue decorated with flowers and warm lights, no people',
    gallery: 'a detail of elegant table decorations with flowers and candles',
    service: 'an elegantly decorated event table',
    kw: ['אירועים', 'אירוע', 'חתונה', 'חתונות', 'הפקת', 'event*', 'wedding*'] },
  { id: 'music', category: 'arts_events', place: 'a music studio',
    hero: 'a stylish music studio with instruments and warm stage lights, no people',
    gallery: 'a detail of musical instruments and a microphone under warm light',
    service: 'musical instruments on a stage',
    kw: ['תקליטן', 'להקה', 'זמר', 'זמרת', 'נגן', 'מוזיקה', 'dj', 'band', 'music*'] },
  { id: 'art', broad: true, category: 'arts_events', place: 'an art studio',
    hero: 'a bright art studio with canvases, brushes and natural light, no people',
    gallery: 'a detail of paint brushes and colorful paints on a wooden table',
    service: 'art supplies and a canvas on an easel',
    kw: ['אמן', 'אמנית', 'אמנות', 'ציור', 'גרפיקאי', 'גרפיקאית', 'מאייר', 'artist*', 'art', 'design*'] },
  // other common small businesses (no page category of their own)
  { id: 'fitness', category: 'general', place: 'a fitness studio',
    hero: 'a bright, modern fitness studio with mats and training equipment, empty, no people',
    gallery: 'a detail of dumbbells and a yoga mat on a wooden studio floor',
    service: 'training equipment in a bright fitness studio',
    kw: ['כושר', 'מאמן', 'מאמנת', 'יוגה', 'פילאטיס', 'חדר כושר', 'fitness', 'gym', 'yoga', 'pilates', 'trainer'] },
  { id: 'education', category: 'general', place: 'a bright classroom',
    hero: 'a bright, welcoming classroom with desks, books and natural light, empty, no people',
    gallery: 'a detail of open books, notebooks and pencils on a desk',
    service: 'books and notebooks on a desk in a bright study room',
    kw: ['שיעורים', 'שיעורי', 'מורה', 'קורס', 'קורסים', 'לימוד', 'הוראה', 'חוגים', 'tutor*', 'course*', 'lesson*', 'teach*'] },
  { id: 'pets', category: 'general', place: 'a pet care studio',
    hero: 'a bright, friendly pet care studio, clean and tidy',
    gallery: 'a happy dog resting on a soft bed',
    service: 'pet grooming tools on a clean table',
    kw: ['וטרינר', 'וטרינרית', 'כלבים', 'חתולים', 'מספרת כלבים', 'אילוף', 'vet', 'veterinar*', 'pet*', 'dog*'] },
  { id: 'community', category: 'nonprofit', place: 'a community center',
    hero: 'a bright community center hall with tables set for activity, warm daylight, no people',
    gallery: 'a detail of hands packing donation boxes, no faces',
    service: 'donation boxes neatly packed on a table',
    kw: ['עמותה', 'עמותת', 'מלכ"ר', 'תרומה', 'תרומות', 'התנדבות', 'nonprofit', 'charity', 'donat*', 'volunteer*'] },
];

export const GENERIC_NICHE: Niche = {
  id: 'generic', category: 'general', place: 'a bright modern small business',
  hero: 'a bright, modern, welcoming small business interior, clean and tidy, natural daylight, empty, no people',
  gallery: 'a detail of a tidy, bright small business workspace with plants and natural light',
  service: 'a tidy, bright professional workspace',
  kw: [],
};

const CATEGORY_DEFAULT_NICHE: Partial<Record<CategoryId, string>> = {
  health: 'clinic', beauty: 'beauty', professional: 'office', food: 'restaurant', trades: 'trades', arts_events: 'art', nonprofit: 'community',
};

// Words tokenized the same way as pageCategory (Hebrew prefixes ו/ה/ב/ל/מ/ש/כ allowed in front of a Hebrew keyword).
function tokens(s: string): string[] {
  return normalizeText(s).match(/[א-ת]+(?:["'][א-ת]+)*|[a-z]+/g) ?? [];
}
const PREFIX_RE = /^ו?(?:ש?[בלמכ]?ה?|[כמ]שה?)$/;
function wordHit(t: string, kw: string): boolean {
  if (t === kw) return true;
  if (kw.endsWith('*')) return t.startsWith(kw.slice(0, -1));
  if (!/[א-ת]/.test(kw) || kw.length < 2 || t.length <= kw.length || !t.endsWith(kw)) return false;
  return PREFIX_RE.test(t.slice(0, t.length - kw.length));
}
function phraseHit(ts: string[], phrase: string): boolean {
  const ws = normalizeText(phrase).split(/\s+/).filter(Boolean);
  for (let i = 0; i <= ts.length - ws.length; i++) {
    if (ws.every((w, k) => wordHit(ts[i + k], w))) return true;
  }
  return false;
}

/**
 * The business's niche: the best keyword match in its own text, preferring niches of the page's category.
 * A page with a known category but no niche match gets that category's default; nothing at all = generic.
 */
export function nicheFor(category: CategoryId, text: string): Niche {
  const ts = tokens(text);
  const scored = NICHES.map((n) => ({ n, score: n.kw.reduce((a, k) => a + (phraseHit(ts, k) ? (k.includes(' ') ? 2 : 1) : 0), 0) }))
    .filter((x) => x.score > 0);
  const inCat = category !== 'general' ? scored.filter((x) => x.n.category === category) : [];
  const all = inCat.length ? inCat : category !== 'general' ? [] : scored;
  // A specific niche (dental) beats its category's catch-all (clinic) whatever the counts; on a tie the
  // map's order wins (sort is stable).
  const specific = all.filter((x) => !x.n.broad);
  const pool = specific.length ? specific : all;
  const best = pool.sort((a, b) => b.score - a.score)[0]?.n;
  if (best) return best;
  const def = CATEGORY_DEFAULT_NICHE[category];
  return (def && NICHES.find((n) => n.id === def)) || GENERIC_NICHE;
}

/** The page's category: the stored one when it is specific, else detected from the business's text. */
export function categoryForImages(stored: unknown, text: string, businessName?: string | null): CategoryId {
  // A stored stub category (beauty, food, ...) renders as GENERAL but still tells us the business type.
  if (isCategoryId(stored) && stored !== 'general') return stored;
  return detectCategory({ description: text, businessName }).id;
}

// ─── Text checks ──────────────────────────────────────────────────────────────

const FOOD_RE = /\b(pizz\w*|bread|breads|dish|dishes|plate|plates|plated|cake|cakes|cupcakes?|coffee|espresso|latte|cappuccino|food|foods|meal|meals|burgers?|pasta|desserts?|pastr(?:y|ies)|sandwich\w*|salads?|sushi|soups?|cuisine|restaurant|bakery|croissants?|cookies?|chocolate|wine|cocktails?|beverages?|drinks?|fruits?|vegetables?|cheese|meat|steak|bbq|barbecue|snacks?|breakfast|lunch|dinner|pancakes?|donuts?|ice cream|tea)\b/i;

/** Does an English prompt mention food? (used only for businesses that are not about food) */
export function mentionsFood(s: string): boolean {
  return FOOD_RE.test(s);
}

/** Latin text only (letters, digits, punctuation): safe to hand to Flux as written. */
export function isEnglish(s: string): boolean {
  return /[a-z]/i.test(s) && !/[^\x00-\x7F’‘“”–—é]/.test(s);
}

/** The old editor placeholders ("<name> - תמונה מקצועית לגלריה") and similar empty requests carry no subject. */
export function isPlaceholderHint(s: string): boolean {
  const t = s.trim();
  if (!t) return true;
  if (/תמונה\s+(?:ראשית\s+)?מקצועית(?:\s+לגלריה)?\s*$/.test(t)) return true;
  if (/^[^\n]{0,120}\s[-–—]\s*תמונה[^\n]{0,30}$/.test(t)) return true;
  if (/^(?:professional\s+)?(?:image|photo|picture)\.?$/i.test(t)) return true;
  return false;
}

const clean = (s: string) => s.replace(/[\r\n\t]+/g, ' ').replace(/["`<>{}]/g, '').replace(/\s{2,}/g, ' ').trim().slice(0, MAX_HINT_CHARS);

// ─── Style ────────────────────────────────────────────────────────────────────

export const PHOTO_SUFFIX = 'Photorealistic professional photograph, natural light, sharp focus, landscape 4:3. No text, no letters, no logos, no watermarks, no close-up faces.';
export const HEALTH_SUFFIX = 'Calm, bright and clean, soft daylight, no people, no medical procedures shown.';
export const ICON_SUFFIX = 'No text, no letters, no logos, no watermarks.';

/** The house style of a service image (unchanged from before part 186): photo or 3D glassmorphism icon. */
export function buildServiceImagePrompt(subject: string, imageStyle: string | undefined, primaryColorHex: string): string {
  if (imageStyle === 'photo') {
    return `Professional cinematic photograph of ${subject}, photorealistic, rich natural lighting, shallow depth of field, no text, no watermark, landscape orientation.`;
  }
  return `A sleek, modern 3D icon of ${subject}, glassmorphism style, minimalist UI asset, vibrant lighting, solid clean background matching hex ${primaryColorHex}. No text.`;
}

// ─── Builder ──────────────────────────────────────────────────────────────────

export interface ImagePromptInput {
  slot: ImageSlotKind;
  category: CategoryId;
  /** Everything known about the business, any language: name, description, owner text, page copy. */
  businessText: string;
  /** What the owner typed in the editor (optional, any language). */
  ownerHint?: string | null;
  /** The prompt stored with the page for this slot (hero_image_prompt / service_image_prompt / icon keyword). */
  storedPrompt?: string | null;
  /** Service slots: the service's title (usually Hebrew) — context for the translation. */
  serviceTitle?: string | null;
  imageStyle?: string;
  primaryColorHex?: string;
}

/** One cheap model call: non-English request → short English subject for THIS kind of business. null = failed. */
export type TranslateHint = (req: { text: string; niche: Niche; slot: ImageSlotKind; serviceTitle?: string | null }) => Promise<string | null>;

export interface BuiltImagePrompt {
  prompt: string;
  niche: string;
  /** Where the subject came from: the owner's hint, the stored prompt, or the niche map. */
  source: 'owner' | 'stored' | 'map';
  /** The food check rebuilt the prompt from the map. */
  rebuilt: boolean;
}

function scene(n: Niche, slot: ImageSlotKind): string {
  return slot === 'hero' ? n.hero : slot === 'gallery' ? n.gallery : n.service;
}

function compose(input: ImagePromptInput, n: Niche, subject: string | null): string {
  const health = n.category === 'health';
  if (input.slot === 'service' && input.imageStyle !== 'photo') {
    const icon = buildServiceImagePrompt(subject ?? n.service, input.imageStyle, input.primaryColorHex ?? '#4f46e5');
    return `${icon} ${ICON_SUFFIX}`;
  }
  let body: string;
  if (!subject) body = `Photograph of ${scene(n, input.slot)}.`;
  // A stored full prompt (the page's original hero prompt) is kept whole, with the place added.
  else if (subject.split(/\s+/).length > 14) body = `${subject}. Setting: ${n.place}.`;
  else if (input.slot === 'hero') body = `Wide photograph of ${subject}, in ${n.place}.`;
  else if (input.slot === 'gallery') body = `Photograph of ${subject}, in ${n.place}.`;
  else body = `Photograph of ${subject}, at ${n.place}.`;
  return [body, health ? HEALTH_SUFFIX : '', PHOTO_SUFFIX].filter(Boolean).join(' ');
}

/** Builds the final English Flux prompt for one image. Never throws (a failed translation falls back to the map). */
export async function buildRegenImagePrompt(input: ImagePromptInput, deps: { translate?: TranslateHint } = {}): Promise<BuiltImagePrompt> {
  const n = nicheFor(input.category, input.businessText);
  const translate = deps.translate ?? translateHintWithAi;
  const owner = clean(input.ownerHint ?? '');
  const stored = clean(input.storedPrompt ?? '');

  let subject: string | null = null;
  let source: BuiltImagePrompt['source'] = 'map';
  const candidates: Array<{ text: string; src: 'owner' | 'stored' }> = [];
  if (owner && !isPlaceholderHint(owner)) candidates.push({ text: owner, src: 'owner' });
  if (stored && !isPlaceholderHint(stored)) candidates.push({ text: stored, src: 'stored' });

  for (const c of candidates) {
    let english: string | null = null;
    if (isEnglish(c.text)) english = c.text;
    else {
      try { english = await translate({ text: c.text, niche: n, slot: input.slot, serviceTitle: input.serviceTitle }); } catch { english = null; }
      english = english ? clean(english) : null;
      if (english && (!isEnglish(english) || /^none\.?$/i.test(english))) english = null;
    }
    if (!english) continue;
    // A hint that drifts to food on a business that is not about food is dropped here already.
    if (!n.food && mentionsFood(english)) continue;
    subject = english.replace(/[.\s]+$/, '');
    source = c.src;
    break;
  }

  let prompt = compose(input, n, subject);
  let rebuilt = false;
  if (!n.food && mentionsFood(prompt)) {
    prompt = compose(input, n, null);
    source = 'map';
    rebuilt = true;
  }
  return { prompt, niche: n.id, source, rebuilt };
}

/** Default TranslateHint: one claude-haiku-4-5 call. null without an API key or on any failure. */
export const translateHintWithAi: TranslateHint = async ({ text, niche, slot, serviceTitle }) => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return null;
  const what = slot === 'hero' ? 'the main (hero) photo of the page' : slot === 'gallery' ? 'a gallery photo' : `the photo of the service${serviceTitle ? ` "${clean(serviceTitle)}"` : ''}`;
  const system = [
    'You turn a small business owner\'s image request (often Hebrew) into a short English subject for a photo generator.',
    `The business is ${niche.place}. The photo is ${what}.`,
    'Rules:',
    `- The subject MUST depict this kind of business (${niche.place}): its rooms, equipment, tools, products or work.`,
    niche.food ? '- Food may appear.' : '- NEVER mention food, drinks, dishes or a restaurant: this business is not about food.',
    '- If the request is empty, generic, or unrelated to this business, describe a typical scene of this business instead.',
    '- No people\'s faces, no text, no logos, no brand names, no business names.',
    '- Output ONLY the English subject phrase, 5 to 25 words, no quotes, no explanation.',
  ].join('\n');
  try {
    const r = await aiClient({ apiKey, timeout: 15_000, maxRetries: 1 }).messages.create({
      model: HINT_MODEL, max_tokens: 100, system, messages: [{ role: 'user', content: text.slice(0, MAX_HINT_CHARS) }],
    });
    const out = r.content[0]?.type === 'text' ? r.content[0].text.trim() : '';
    return out || null;
  } catch (err) {
    console.error('[IMAGE-PROMPT] hint translation failed:', err instanceof Error ? err.message : err);
    return null;
  }
};

/** All the business text the niche is read from: name, description, owner text, and the page's own copy. */
export function businessTextOf(page: {
  business_name?: string | null; about_business?: string | null; user_provided_text?: string | null; design_style?: string | null;
  ai_content?: { seo_title?: string; seo_description?: string; hero?: { title?: string; subtitle?: string }; services_or_benefits?: Array<{ title?: string }>; services?: Array<{ title?: string }> } | null;
}): string {
  const c = page.ai_content ?? {};
  const svc = (c.services_or_benefits ?? c.services ?? []).map((s) => s.title ?? '').join(', ');
  return [page.business_name, page.about_business, page.user_provided_text, c.seo_title, c.seo_description, c.hero?.title, c.hero?.subtitle, svc]
    .filter(Boolean).join('\n');
}

/**
 * The prompts of a whole image set (hero + up to 3 services), used by page CREATION and by the editor's
 * full-set regeneration, so both go through the same builder as a single image: the AI-written English hero
 * prompt is kept when it is English and passes the food check; a missing or non-English one is rebuilt; a
 * Hebrew service title never reaches Flux.
 */
export async function buildImageSetPrompts(
  set: {
    category: CategoryId;
    businessText: string;
    heroPrompt?: string | null;
    services: Array<{ title?: string; service_icon_keyword?: string }>;
    imageStyle?: string;
    primaryColorHex?: string;
  },
  deps: { translate?: TranslateHint } = {},
): Promise<{ hero: BuiltImagePrompt; services: BuiltImagePrompt[] }> {
  const base = { category: set.category, businessText: set.businessText, imageStyle: set.imageStyle, primaryColorHex: set.primaryColorHex };
  const [hero, ...services] = await Promise.all([
    buildRegenImagePrompt({ ...base, slot: 'hero', storedPrompt: set.heroPrompt }, deps),
    ...set.services.slice(0, 3).map((s) => buildRegenImagePrompt({
      ...base, slot: 'service', storedPrompt: s.service_icon_keyword ?? s.title, serviceTitle: s.title,
    }, deps)),
  ]);
  return { hero, services };
}
