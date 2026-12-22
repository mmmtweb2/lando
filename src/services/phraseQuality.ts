// Search-page quality (README part 178). Pure, no I/O.
//
// The founder's complaint: the suggested search pages ("עמודים לחיפושים בגוגל") and what is written on them
// looked generic. Three things fix it, all in code and not only in the prompt:
//   1. NAMES the way Israelis search: a concrete sub-service and a place, and a modifier (מחיר, דחוף, לילדים,
//      בשבת, a neighbourhood) only when the business's own facts back it. A name filter rejects the generic
//      patterns ("שירותי X", "X מקצועי", "הכי", superlatives) and awkward joins.
//   2. Enough FACTS of its own: a sub-service the owner only NAMED gets no page (a page with nothing of its own
//      to say is a doorway page). It is listed as "צריך עוד פרטים על השירות הזה" instead.
//   3. CONTENT checks after the model wrote the page: filler sentences ("צוות מנוסה", "שביעות רצון") are removed
//      or cut down to their factual part, a sentence that mentions no fact is removed, a sentence copied from the
//      main page or a sibling page is removed, and a page left with too little is written again or not made.
import type { Day, TruthCard, TruthHours } from './businessTruth';
import { DAY_HE, hoursText } from './businessTruth';
import { normalizeText, tokenize } from './pageCategory';
import {
  FIELDS, breakdownByRules, contentWords, fieldOf, sameMeaning, sameWord, wordsCovered,
  type LibField, type ServiceBreakdown, type SubService,
} from './serviceBreakdown';

// ─── Words ────────────────────────────────────────────────────────────────────

const HB = 'א-ת';
/** A Hebrew word or phrase with its usual one/two-letter prefixes (ו, ב, ל, ה, ש, מ, כ). */
const W = (alts: string): RegExp => new RegExp(`(?<![${HB}])[ובלמכשה]{0,2}(?:${alts})(?![${HB}])`, 'g');

/** Function words and filler that say nothing concrete: never counted as a fact. */
const STOP = new Set([
  'של', 'את', 'עם', 'על', 'גם', 'כל', 'או', 'אם', 'לפי', 'אחרי', 'לפני', 'בלי', 'ללא', 'כולל', 'כמו', 'יותר', 'פחות', 'מאוד', 'רק',
  'זה', 'זו', 'זאת', 'הוא', 'היא', 'הם', 'הן', 'אנו', 'אנחנו', 'אתם', 'אצלנו', 'שלנו', 'שלכם', 'לכם', 'אתכם', 'יש', 'אין', 'כן', 'לא',
  'אפשר', 'צריך', 'כדי', 'בין', 'עד', 'מן', 'אל', 'כך', 'כי', 'אשר', 'אך', 'אבל', 'וגם', 'שם', 'פה', 'כאן', 'עכשיו', 'היום', 'תמיד',
  'כמה', 'מה', 'מי', 'איך', 'למה', 'מתי', 'איפה', 'האם', 'בדרך', 'כלל', 'בערך', 'כ', 'אחד', 'אחת', 'שני', 'שתי',
  'מקצועי', 'מקצועית', 'מקצועיים', 'מקצועיות', 'איכותי', 'איכותית', 'איכותיים', 'מנוסה', 'מנוסים', 'אדיב', 'אדיבה', 'אמין', 'אמינה',
  'מעולה', 'מצוין', 'מצוינת', 'נהדר', 'נהדרת', 'מושלם', 'מושלמת', 'טוב', 'טובה', 'טובים', 'ביותר', 'הכי', 'צוות', 'שירות', 'לקוחות',
  'עסק', 'העסק', 'בעל', 'פונים', 'לפנות', 'פנו', 'צרו', 'קשר', 'התקשרו', 'הזמינו', 'קבעו', 'תור',
]);

/** Comparable forms of a word: tokenized, prefixes and plural folded by sameWord. */
const isStop = (w: string): boolean => STOP.has(w) || STOP.has(w.replace(/^[ובלמכשה](?=[א-ת]{2,})/, ''));
function factWordsOf(text: string): string[] {
  return [...new Set(contentWords(text).filter((w) => w.length >= 2 && !isStop(w)))];
}
const hasWord = (list: string[], w: string): boolean => list.some((x) => sameWord(x, w));

/** Sentences of a text (a line break, ., !, ?, ; and a colon at the end of a label end one). */
export function sentencesOf(text: string): string[] {
  return (text ?? '').split(/\n+|(?<=[.!?;])\s+/).map((s) => s.trim()).filter((s) => s.length > 1);
}

// ─── Places ───────────────────────────────────────────────────────────────────

/** Regions written with the definite article lose it after ב ("השרון" -> "בשרון"). Cities that start with ה keep it ("בהרצליה"). */
const ARTICLE_REGIONS = new Set(['השרון', 'הגליל', 'הנגב', 'המרכז', 'הקריות', 'העמק', 'הכרמל', 'השפלה', 'הגולן', 'הערבה', 'השומרון', 'הגליל העליון', 'הגליל המערבי']);
/** "ב" + place, the way it is written ("ברמת גן", "בשרון", "באזור המרכז"). */
export function inArea(area: string): string {
  const a = area.trim().replace(/\s+/g, ' ');
  if (ARTICLE_REGIONS.has(a)) return `ב${a.slice(1)}`;
  return `ב${a}`;
}
/** How people shorten a city when they search with a modifier ("מחיר מיקרובליידינג בראשון"). */
const SHORT_CITY: Record<string, string> = {
  'ראשון לציון': 'ראשון', 'תל אביב-יפו': 'תל אביב', 'תל אביב יפו': 'תל אביב', 'פתח תקוה': 'פתח תקווה', 'מודיעין-מכבים-רעות': 'מודיעין', 'מודיעין מכבים רעות': 'מודיעין',
};
export const shortArea = (area: string): string => SHORT_CITY[area.trim()] ?? area.trim();

/** Neighbourhoods the owner named ("בשכונת נווה כרמית"): at most two words each, never a city of the card. */
export function neighbourhoodsOf(c: TruthCard): string[] {
  const text = [c.description, c.notes, ...(c.services ?? []).map((s) => s.description)].filter(Boolean).join('\n');
  const out: string[] = [];
  const re = /שכונ(?:ת|ות)\s+([א-ת"'-]+)(?:\s+([א-ת"'-]+))?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const first = m[1];
    const second = m[2] && !/^ו/.test(m[2]) && !isStop(m[2]) && !/^(?:ב|ל)?שכונ/.test(m[2]) && !/^(?:שבה|שבו|ליד|מול|בעיר|בצפון|בדרום|במזרח|במערב)$/.test(m[2]) ? m[2] : '';
    const name = `${first}${second ? ` ${second}` : ''}`.trim();
    if (name.length < 2 || isStop(first)) continue;
    if ([...(c.areas ?? []), c.city].some((a) => a && sameMeaning(a, name))) continue;
    if (!out.some((o) => o === name)) out.push(name);
  }
  return out.slice(0, 3);
}

// ─── The facts of one sub-service ─────────────────────────────────────────────

/** At least this many concrete words of its own (beyond its name, the place and the field) before a sub-service gets a page. */
export const MIN_DETAIL_WORDS = 4;

const PRICE_RE = /₪|ש["״]ח|(?<![א-ת])שקל(?:ים)?(?![א-ת])|מחירון/;
const URGENT_RE = /דחוף|דחופ(?:ה|ות|ים)|חירום|סביב השעון|24\/7|24 שעות ביממה|כל שעות היממה/;
const ROUND_CLOCK_RE = /סביב השעון|24\/7|24 שעות ביממה|כל שעות היממה/;
const PARKING_RE = /חני(?:ה|יה|ון|ות)|חנייה/;
const ACCESS_RE = /נגיש/;
const AUDIENCES: Array<{ re: RegExp; label: string }> = [
  { re: W('גברים|לגברים'), label: 'לגברים' },
  { re: W('ילדים|לילדים|ילד|ילדה'), label: 'לילדים' },
  { re: W('כלות|לכלות|כלה'), label: 'לכלות' },
  { re: W('נשים|לנשים'), label: 'לנשים' },
];

export interface SubFacts {
  service: string;
  /** the owner's own sentences about this sub-service */
  sentences: string[];
  /** concrete words in them that are not its name, the place or the field (method, material, duration, aftercare...) */
  detailWords: string[];
  /** a price or a price list is in its own sentences */
  price: string[];
  /** urgent / round-the-clock words in its own sentences */
  urgent: string[];
  /** an audience its own sentences name ("לילדים") */
  audience: string | null;
  /** enough facts of its own for a page */
  strong: boolean;
}

/** "הרמת גבות (למינציה)" -> "הרמת גבות": a search phrase has no brackets. */
export const searchName = (name: string): string => name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();

/** The words of every other OFFERED sub-service (names and evidence): a sentence about several is not this one's detail. */
function otherWords(b: ServiceBreakdown, sub: SubService): string[] {
  return [...new Set(b.offered.filter((o) => o.key !== sub.key).flatMap((o) => [...contentWords(o.name), ...contentWords(o.evidence)]))];
}

/** The owner's sentences about one sub-service, and what is concrete in them. */
export function subServiceFacts(c: TruthCard, b: ServiceBreakdown, sub: SubService): SubFacts {
  const field = FIELDS.find((f) => f.id === b.field) ?? null;
  const own: string[] = [];
  // its own service row (name and description)
  for (const s of c.services ?? []) {
    if (sameMeaning(s.name, sub.name) || (sub.source === 'service' && s.name.trim() === sub.name.trim())) own.push(...sentencesOf(s.description));
  }
  // sentences elsewhere that name it (by its evidence words or its whole name)
  const evidence = tokenize(sub.evidence);
  const elsewhere = [
    ...(c.services ?? []).filter((s) => !sameMeaning(s.name, sub.name)).flatMap((s) => sentencesOf(s.description)),
    ...sentencesOf(c.description), ...sentencesOf(c.notes),
  ];
  for (const s of elsewhere) {
    const toks = tokenize(s);
    const named = (evidence.length && evidence.every((e) => toks.some((t) => sameWord(t, e)))) || wordsCovered(searchName(sub.name), s);
    if (named && !own.includes(s)) own.push(s);
  }
  const exclude = [
    ...contentWords(sub.name), ...contentWords(sub.evidence), ...otherWords(b, sub),
    ...contentWords([c.city, ...(c.areas ?? []), c.name, c.category, ...(c.categories ?? []), ...(field?.umbrella ?? []), ...(field?.match ?? [])].filter(Boolean).join(' ')),
  ];
  const detailWords = [...new Set(own.flatMap((s) => factWordsOf(s)).filter((w) => !hasWord(exclude, w)))];
  const price = own.filter((s) => PRICE_RE.test(normalizeText(s)));
  const urgent = own.filter((s) => URGENT_RE.test(normalizeText(s)));
  const audience = AUDIENCES.find((a) => { const hit = own.some((s) => { a.re.lastIndex = 0; return a.re.test(normalizeText(s)); }); a.re.lastIndex = 0; return hit && !a.re.test(normalizeText(sub.name)); })?.label ?? null;
  AUDIENCES.forEach((a) => { a.re.lastIndex = 0; });
  return { service: searchName(sub.name), sentences: own, detailWords, price, urgent, audience, strong: detailWords.length >= MIN_DETAIL_WORDS };
}

// ─── Hours ────────────────────────────────────────────────────────────────────

const minutes = (t: string): number => { const [h, m] = t.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export const opensOnShabbat = (hours: TruthHours[]): boolean => hours.some((h) => h.day === 'SATURDAY');
/** Open until 21:00 or later on at least 3 days. */
export const eveningHours = (hours: TruthHours[]): boolean =>
  new Set(hours.filter((h) => minutes(h.close) >= 21 * 60 || (minutes(h.close) < minutes(h.open))).map((h) => h.day)).size >= 3;
/** Open around the clock every day (00:00-23:59 / 24:00). */
export const roundTheClock = (hours: TruthHours[]): boolean => {
  const days = new Set<Day>(hours.filter((h) => minutes(h.open) === 0 && minutes(h.close) >= 23 * 60 + 59).map((h) => h.day));
  return days.size === 7;
};

// ─── Name quality ─────────────────────────────────────────────────────────────

export type NameProblem = 'generic' | 'superlative' | 'claim' | 'number' | 'main_page' | 'candidate' | 'repeat' | 'awkward' | 'long';

const NAME_RULES: Array<[RegExp, NameProblem]> = [
  [W('שירות|שירותי|שירותים'), 'generic'],
  [W('מקצועי|מקצועית|מקצועיים|מקצוען|מקצוענים|איכותי|איכותית|מומלץ|מומלצת|מומלצים|אמין|אמינה|מעולה|מצוין|מצוינת|זול|זולה|זולים'), 'generic'],
  [W('איך בוחרים|איך לבחור|טיפים|מדריך|כל מה שצריך לדעת'), 'generic'],
  [W('הכי|ביותר|הטוב|הטובה|הטובים|מוביל|מובילה|המוביל|המובילה|מספר אחת|מהיר|מהירה|במהירות'), 'superlative'],
  [W('מבצע|הנחה|הנחות|חינם|בחינם|אחריות|מובטח|מובטחת|ערבות'), 'claim'],
];

export interface NameContext { main?: string; candidates?: string[]; offered?: string[] }

/** Why a phrase is not a good search-page name ([] = fine). */
export function nameProblems(phrase: string, ctx: NameContext = {}): NameProblem[] {
  const p = phrase.replace(/\s+/g, ' ').trim();
  const norm = normalizeText(p);
  const out = new Set<NameProblem>();
  for (const [re, why] of NAME_RULES) { re.lastIndex = 0; if (re.test(norm)) out.add(why); re.lastIndex = 0; }
  if (/\d/.test(p.replace(/24 שעות/g, ''))) out.add('number');
  if (ctx.main && sameMeaning(p, ctx.main)) out.add('main_page');
  if (ctx.candidates?.some((k) => wordsCovered(searchName(k), p)) && !ctx.offered?.some((o) => wordsCovered(searchName(o), p))) out.add('candidate');
  const words = contentWords(p);
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) if (sameWord(words[i], words[j]) && words[i].length > 2) out.add('repeat');
  if (/[()[\]{}:;!?|/\\]|\s[בלמו]\s|^[בלמו]\s|\s[בלמו]$|בב(?=ב)|\s{2}/.test(p) || /(?<![א-ת])[בל][בל](?![א-ת])/.test(p)) out.add('awkward');
  if (p.split(' ').length > 7 || p.length > 60) out.add('long');
  return [...out];
}

// ─── The ideas ────────────────────────────────────────────────────────────────

export type PhraseIntent = 'service' | 'price' | 'urgent' | 'audience' | 'second_area' | 'neighbourhood' | 'shabbat' | 'evening';
export interface QualityIdea {
  phrase: string; service: string; area: string; intent: PhraseIntent;
  /** one short Hebrew line: why this page (shown under the name) */
  why: string;
}
export interface PhraseQualityPlan {
  ideas: QualityIdea[];
  /** sub-services the owner offers but wrote too little about for a page of their own */
  needDetails: Array<{ service: string }>;
  mainPhrase: string;
}

/** The main page's own phrase: its topic in the main area. */
export function mainPhraseOf(c: TruthCard, b: ServiceBreakdown): string {
  const areas = c.areas.length ? c.areas : c.city ? [c.city] : [];
  return areas.length && b.mainTopic ? `${searchName(b.mainTopic)} ${inArea(areas[0])}` : '';
}

/**
 * Every search page this business may have, strongest first, each with enough facts of its own.
 * Order: each strong sub-service in the main area; one modifier per sub-service the facts back (price, urgent,
 * audience); a second area for a strong sub-service the owner described; one neighbourhood; the hours pages.
 */
export function planIdeas(c: TruthCard, bIn?: ServiceBreakdown | null): PhraseQualityPlan {
  const b = bIn ?? breakdownByRules(c);
  const areas = c.areas.length ? c.areas : c.city ? [c.city] : [];
  const main = mainPhraseOf(c, b);
  if (!areas.length) return { ideas: [], needDetails: [], mainPhrase: main };
  const field = FIELDS.find((f) => f.id === b.field) ?? fieldOf(c);
  const umbrella = (n: string) => b.umbrellas.some((u) => sameMeaning(u, n)) || (!!b.mainTopic && wordsCovered(n, b.mainTopic));
  const subs = b.offered.filter((s) => !umbrella(searchName(s.name)));
  const facts = subs.map((s) => ({ sub: s, f: subServiceFacts(c, b, s) }));
  const strong = facts.filter((x) => x.f.strong);
  const needDetails = facts.filter((x) => !x.f.strong).map((x) => ({ service: x.f.service }));
  const blob = normalizeText([c.description, c.notes, ...(c.services ?? []).map((s) => s.description)].join('\n'));
  const cardUrgent = URGENT_RE.test(blob) || roundTheClock(c.hours ?? []);
  const roundClock = ROUND_CLOCK_RE.test(blob) || roundTheClock(c.hours ?? []);
  const libId = (s: SubService): string | null => field?.items.find((i) => sameMeaning(i.name, s.name) || i.aliases.some((a) => wordsCovered(a, s.name) || wordsCovered(a, s.evidence)))?.id ?? null;

  const ctx: NameContext = { main, candidates: b.candidates.map((k) => k.name), offered: b.offered.map((o) => o.name) };
  const out: QualityIdea[] = [];
  const push = (i: QualityIdea) => {
    const phrase = i.phrase.replace(/\s+/g, ' ').trim();
    if (phrase.length < 5 || nameProblems(phrase, ctx).length) return;
    if (out.some((o) => o.phrase === phrase || sameMeaning(o.phrase, phrase))) return;
    out.push({ ...i, phrase });
  };
  const [home, second] = areas;

  for (const { f } of strong) push({ phrase: `${f.service} ${inArea(home)}`, service: f.service, area: home, intent: 'service', why: 'השירות והאזור מתוך פרטי העסק' });
  for (const { sub, f } of strong) {
    if (f.price.length) { push({ phrase: `מחיר ${f.service} ${inArea(shortArea(home))}`, service: f.service, area: home, intent: 'price', why: 'כתבתם מחיר לשירות הזה' }); continue; }
    const urgentHere = f.urgent.length > 0 || (cardUrgent && !!field?.urgent?.includes(libId(sub) ?? ''));
    if (urgentHere) {
      const word = ROUND_CLOCK_RE.test(normalizeText(f.urgent.join(' '))) || (roundClock && !f.urgent.length) ? '24 שעות' : 'דחוף';
      push({ phrase: `${f.service} ${word} ${inArea(shortArea(home))}`, service: f.service, area: home, intent: 'urgent', why: 'כתבתם שאתם מגיעים לקריאות דחופות' });
      continue;
    }
    if (f.audience) push({ phrase: `${f.service} ${f.audience} ${inArea(home)}`, service: f.service, area: home, intent: 'audience', why: `כתבתם שהשירות מתאים ${f.audience}` });
  }
  if (second) for (const { sub, f } of strong) if (sub.described) push({ phrase: `${f.service} ${inArea(second)}`, service: f.service, area: second, intent: 'second_area', why: 'אזור שירות נוסף שלכם' });
  const hood = neighbourhoodsOf(c)[0];
  if (hood && strong.length) push({ phrase: `${strong[0].f.service} ${inArea(hood)}`, service: strong[0].f.service, area: hood, intent: 'neighbourhood', why: `כתבתם שאתם עובדים בשכונת ${hood}` });
  // hours pages only where people book ahead (a dentist open in the evening); an emergency trade has its "דחוף" page instead
  const pro = field?.urgent?.length ? undefined : field?.pro;
  if (pro && strong.length) {
    if (opensOnShabbat(c.hours ?? [])) push({ phrase: `${pro} בשבת ${inArea(home)}`, service: pro, area: home, intent: 'shabbat', why: 'לפי שעות הפעילות, פתוח בשבת' });
    else if (eveningHours(c.hours ?? [])) push({ phrase: `${pro} בשעות הערב ${inArea(home)}`, service: pro, area: home, intent: 'evening', why: 'לפי שעות הפעילות, פתוח עד שעות הערב' });
  }
  return { ideas: out, needDetails, mainPhrase: main };
}

// ─── The facts block for one page ─────────────────────────────────────────────

export interface PageFacts {
  /** Hebrew lines: what this page may say beyond the business card */
  block: string;
  /** concrete words a sentence on this page may stand on */
  factWords: string[];
  service: string;
  intent: PhraseIntent;
}

/** What the writer of one search page gets as ITS facts, and the words the concreteness check accepts. */
export function pageFactsFor(c: TruthCard, bIn: ServiceBreakdown | null | undefined, idea: { service: string; area: string; intent?: PhraseIntent }): PageFacts {
  const b = bIn ?? breakdownByRules(c);
  const intent = idea.intent ?? 'service';
  const sub = b.offered.find((s) => sameMeaning(searchName(s.name), idea.service));
  const f = sub ? subServiceFacts(c, b, sub) : null;
  const all = [c.description, c.notes].flatMap(sentencesOf);
  const parking = all.filter((s) => PARKING_RE.test(s));
  const access = all.filter((s) => ACCESS_RE.test(s));
  const urgentLines = [...(f?.urgent ?? []), ...all.filter((s) => URGENT_RE.test(normalizeText(s)))];
  const priceLines = f?.price ?? [];
  const hoods = neighbourhoodsOf(c);
  const lines = [
    `השירות של הדף: ${idea.service}`,
    `האזור של הדף: ${idea.area}`,
    f?.sentences.length ? `מה בעל העסק כתב על השירות הזה:\n${f.sentences.map((s) => `- ${s}`).join('\n')}` : '',
    intent === 'price' && priceLines.length ? `מחיר (מפי בעל העסק, אפשר לציין כלשונו):\n${priceLines.map((s) => `- ${s}`).join('\n')}` : '',
    intent === 'urgent' && urgentLines.some((l) => !f?.sentences.includes(l)) ? `זמינות לקריאות דחופות (מפי בעל העסק):\n${[...new Set(urgentLines)].filter((l) => !f?.sentences.includes(l)).map((s) => `- ${s}`).join('\n')}` : '',
    (intent === 'shabbat' || intent === 'evening' || intent === 'urgent') && c.hours?.length ? `שעות פעילות: ${hoursText(c.hours)}` : '',
    hoods.length ? `שכונות שבעל העסק ציין: ${hoods.join(', ')}` : '',
    c.address ? `כתובת: ${c.address}` : '',
    parking.length ? `חניה: ${parking.join(' ')}` : '',
    access.length ? `נגישות: ${access.join(' ')}` : '',
    c.areas?.length ? `אזורי שירות: ${c.areas.join(', ')}` : '',
  ].filter(Boolean);
  const factWords = [...new Set([
    ...(f?.detailWords ?? []),
    ...factWordsOf([idea.area, ...hoods, c.address, ...parking, ...access, ...(intent === 'urgent' ? urgentLines : []), ...priceLines].join(' ')),
    ...(intent === 'shabbat' || intent === 'evening' ? [...Object.values(DAY_HE), 'ערב', 'שבת'] : []),
  ])];
  return { block: lines.join('\n'), factWords, service: idea.service, intent };
}

// ─── Content checks ───────────────────────────────────────────────────────────

/**
 * Filler a page must not say (unless the owner said it, word for word). Each is a sentence or clause that fits
 * every business and therefore tells the searcher nothing.
 */
export const BANNED_PHRASES: string[] = [
  'אנו מציעים שירות מקצועי ואיכותי', 'שירות מקצועי', 'שירותים מקצועיים', 'שירותי אינסטלציה מקצועיים', 'מקצועי ואיכותי', 'איכותי ומקצועי',
  'מקצועיים ואמינים', 'מקצועי ואמין', 'צוות מנוסה', 'צוות מקצועי', 'צוות מיומן', 'צוות מסור', 'הצוות המנוסה', 'הצוות המקצועי',
  'שביעות רצון', 'לשביעות רצונכם', 'המחירים הטובים ביותר', 'מחירים הוגנים', 'מחירים תחרותיים', 'מחירים אטרקטיביים', 'מחירים משתלמים',
  'הוגנים ותחרותיים', 'שירות אדיב', 'יחס אישי', 'אמינות', 'מקצועיות', 'ניסיון רב', 'ברמה הגבוהה ביותר', 'סטנדרטים גבוהים',
  'הטכנולוגיה המתקדמת ביותר', 'הציוד המתקדם ביותר', 'ציוד מתקדם', 'טכנולוגיה מתקדמת', 'המוביל', 'המובילה', 'מהמובילים',
  'אל תהססו', 'אל תחכו', 'לכל צורך', 'מגוון רחב', 'פתרון מקצועי', 'פתרונות מקצועיים', 'תוצאה מושלמת', 'תוצאות מושלמות',
  'חוויה נעימה', 'חוויה מושלמת', 'בלתי נשכחת', 'ללא כאבים', 'בלי כאבים', 'כאן בשבילכם', 'לא תתאכזבו', 'מחויבים', 'מחויבות',
  'הכי טוב', 'הטוב ביותר', 'הטובה ביותר', 'הטובים ביותר', 'ללא פשרות', 'למה לבחור בנו', 'ידאג לשביעות', 'דואג לחוויה',
];
const bannedRe = (p: string): RegExp => new RegExp(`(?<![${HB}])[ובלמכשה]{0,2}${p.split(' ').map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+[ובלה]{0,2}')}`, 'g');
const BANNED_RES = BANNED_PHRASES.map((p) => ({ p, re: bannedRe(normalizeText(p)) }));

/** The filler phrases in `text` the owner did not write themselves. */
export function bannedIn(text: string, ownerFacts = ''): string[] {
  const t = normalizeText(text), src = normalizeText(ownerFacts);
  const out: string[] = [];
  for (const { p, re } of BANNED_RES) {
    re.lastIndex = 0;
    if (re.test(t) && !src.includes(normalizeText(p))) out.push(p);
    re.lastIndex = 0;
  }
  return out;
}

/**
 * Removes filler: a sentence with a banned phrase is cut down to its clauses without one (when what is left still
 * says something), otherwise dropped. Returns the clean text and the removed sentences.
 */
export function stripFiller(text: string, ownerFacts = ''): { text: string; removed: string[] } {
  if (!bannedIn(text, ownerFacts).length) return { text: (text ?? '').trim(), removed: [] };
  const removed: string[] = [];
  const kept: string[] = [];
  for (const s of sentencesOf(text)) {
    if (!bannedIn(s, ownerFacts).length) { kept.push(s); continue; }
    const end = /[.!?]$/.test(s) ? '.' : '';
    const clauses = s.replace(/[.!?]+$/, '').split(/,\s+|\s+-\s+|:\s+/).filter((x) => x.trim() && !bannedIn(x, ownerFacts).length);
    const left = clauses.join(', ').trim();
    if (left && left.split(/\s+/).length >= 4 && left !== s) { kept.push(`${left}${end}`); removed.push(s); } else removed.push(s);
  }
  return { text: kept.join(' ').trim(), removed };
}

/** A sentence that stands on at least one fact of this page (a detail of the service, the place, a number the owner gave). */
export function isConcrete(sentence: string, factWords: string[], allowedText = ''): boolean {
  const nums = (sentence.match(/\d[\d,.]*/g) ?? []).map((n) => n.replace(/[,.]+$/, ''));
  if (nums.length && nums.every((n) => allowedText.includes(n))) return true;
  const words = factWordsOf(sentence);
  return words.some((w) => hasWord(factWords, w));
}

// word 3-grams, prefixes and plurals folded
const grams = (s: string): string[] => {
  const w = tokenize(s).map((x) => x.replace(/^[ובלמכשה](?=[א-ת]{3,})/, '').slice(0, 4));
  const out: string[] = [];
  for (let i = 0; i + 2 < w.length; i++) out.push(`${w[i]} ${w[i + 1]} ${w[i + 2]}`);
  return out;
};
/** 0..1: how much of `text` (its word triples) already appears in `others`. */
export function overlapRatio(text: string, others: string[]): number {
  const g = grams(text);
  if (!g.length) return 0;
  const pool = new Set(others.flatMap(grams));
  return g.filter((x) => pool.has(x)).length / g.length;
}
/** A sentence is a copy when most of its word triples are in another page. */
export const SENTENCE_COPY = 0.6;
/** A page is a near-duplicate of its main page and siblings when this much of it is already there. */
export const PAGE_OVERLAP = 0.35;
/** Below this the page has too little of its own. */
export const MIN_ABOUT_SENTENCES = 2;
export const MIN_ABOUT_CHARS = 100;
export const MIN_FAQ = 3;
export const MAX_FAQ = 5;

export interface ReviewInput {
  heroSubtitle: string;
  aboutContent: string;
  faq: Array<{ question: string; answer: string }>;
}
export type ReviewVerdict = 'ok' | 'retry' | 'thin' | 'duplicate';
export interface ReviewResult<T extends ReviewInput> {
  text: T;
  removed: string[];
  verdict: ReviewVerdict;
  overlap: number;
}

/**
 * The post-generation check of one search page. `factWords` are this page's facts (pageFactsFor); `others` the
 * main page's and the sibling pages' text; `ownerFacts` what the owner wrote (filler they wrote themselves stays).
 *   thin      — the about text has fewer than 2 concrete sentences left: write again, or do not make the page;
 *   duplicate — too much of the page is already on the main page or a sibling;
 *   retry     — usable, but too much was removed or fewer than 3 FAQ are left: one more try is worth it;
 *   ok.
 */
export function reviewPageText<T extends ReviewInput>(input: T, opts: { factWords: string[]; others: string[]; ownerFacts: string; allowedText: string }): ReviewResult<T> {
  const removed: string[] = [];
  const otherSentences = opts.others.flatMap(sentencesOf);
  const copied = (s: string) => { const g = grams(s); return g.length >= 2 && otherSentences.some((o) => overlapRatio(s, [o]) >= SENTENCE_COPY); };
  // a sentence of one or two words ("כן.") is neither a fact nor filler: kept, never counted as concrete
  const short = (s: string) => s.split(/\s+/).filter(Boolean).length <= 2;
  const keep = (text: string): { kept: string[]; concrete: number } => {
    const f = stripFiller(text, opts.ownerFacts);
    removed.push(...f.removed);
    let concrete = 0;
    const kept = sentencesOf(f.text).filter((s) => {
      if (short(s)) return true;
      const ok = isConcrete(s, opts.factWords, opts.allowedText) && !copied(s);
      if (ok) concrete++; else removed.push(s);
      return ok;
    });
    return { kept, concrete };
  };
  const aboutR = keep(input.aboutContent);
  const about = aboutR.kept;
  const faq = input.faq.flatMap((q) => {
    if (bannedIn(q.question, opts.ownerFacts).length) { removed.push(q.question); return []; }
    const a = keep(q.answer);
    return a.concrete ? [{ question: q.question, answer: a.kept.join(' ') }] : [];
  }).filter((q, i, arr) => arr.findIndex((x) => x.question === q.question || overlapRatio(x.question, [q.question]) >= 0.8) === i).slice(0, MAX_FAQ);
  const subRemoved = bannedIn(input.heroSubtitle, opts.ownerFacts).length > 0;
  if (subRemoved) removed.push(input.heroSubtitle);
  const aboutText = about.join(' ');
  const heroSubtitle = subRemoved ? (about[0] && about[0].length <= 140 ? about[0] : '') : input.heroSubtitle;
  const text = { ...input, heroSubtitle, aboutContent: aboutText, faq } as T;
  const overlap = overlapRatio([aboutText, ...faq.map((q) => q.answer)].join(' '), opts.others);
  const verdict: ReviewVerdict = aboutR.concrete < MIN_ABOUT_SENTENCES || aboutText.length < MIN_ABOUT_CHARS ? 'thin'
    : overlap >= PAGE_OVERLAP ? 'duplicate'
    : removed.length >= 3 || faq.length < MIN_FAQ ? 'retry' : 'ok';
  return { text, removed, verdict, overlap };
}

export { factWordsOf };
