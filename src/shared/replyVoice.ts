// How Pagey signs and words a business's replies to Google reviews (README part 184, migration 069).
// A one-woman brow studio got replies signed "צוות Stella": a team that does not exist. Now:
//   • the owner chooses a signature (free text, up to 40 characters) and a voice: 'solo' or 'team';
//   • nothing chosen: the style is INFERRED from the business's name and category (classifyBusiness below,
//     and a cheap model call when the words are not enough): 'solo' + personal for "Stella", "רונית – קוסמטיקה",
//     'team' + formal for "מרפאת...", "משרד עו"ד ... ושות'". Nothing known at all = impersonal Hebrew ('neutral');
//   • 'solo' = one person, in gender-neutral forms only ("צר לי", "אשמח", "חשוב לי": never "שמחה/שמח");
//   • 'team' = first person plural, signed "צוות <business>" unless the owner wrote a signature.
// This file is pure (no imports, no DOM, no Node) and is copied byte for byte to client/src/lib/replyVoice.ts;
// scripts/test-reply-voice.ts fails if the two differ. The reviewer is addressed in the plural, as before
// (the gender-neutral way to address a customer in Hebrew).

export type ReplyVoice = 'solo' | 'team';
export type Formality = 'personal' | 'formal';
export interface ReplySettings {
  signature?: string | null;
  /** the owner's own choice: always wins */
  voice?: ReplyVoice | null;
  /** what we inferred from the business (stored apart from the owner's choice) */
  inferredVoice?: ReplyVoice | null;
  formality?: Formality | null;
}
/** team / solo: chosen by the owner or inferred. neutral: nothing known (impersonal wording). */
export type ReplyMode = 'team' | 'solo' | 'neutral';
export const MAX_SIGNATURE_LEN = 40;

export const normVoice = (v: unknown): ReplyVoice | null => (v === 'solo' || v === 'team' ? v : null);
export const normFormality = (v: unknown): Formality | null => (v === 'personal' || v === 'formal' ? v : null);
export const replyMode = (s?: ReplySettings | null): ReplyMode => normVoice(s?.voice) ?? normVoice(s?.inferredVoice) ?? 'neutral';
export const formalityOf = (s?: ReplySettings | null): Formality => normFormality(s?.formality) ?? (replyMode(s) === 'team' ? 'formal' : 'personal');

// ── Inferring the style from the business (when the owner chose nothing) ─────

export interface VoiceGuess { voice: ReplyVoice; formality: Formality; confidence: number }
/** Below this the server may ask a model (one cheap call per business, cached). */
export const LOW_CONFIDENCE = 0.7;

const TEAM_WORDS = [
  'מרפאה', 'מרפאת', 'קליניקה', 'קליניקת', 'מרכז', 'משרד', 'משרדי', 'חברה', 'חברת', 'בע"מ', 'בע״מ', 'בעמ', 'רשת', 'מסעדה', 'מסעדת',
  'סניף', 'ושות', 'שות\'', 'צוות', 'מכון', 'מכללה', 'מכללת', 'בית ספר', 'בית מרקחת', 'מלון', 'קבוצת', 'האחים', 'ובניו', 'אולם', 'גן אירועים',
  'סופרמרקט', 'מוסך', 'פיצריה', 'בית קפה', 'מאפייה', 'מאפיית', 'עמותה', 'עמותת', 'סוכנות', 'group', 'ltd', 'inc', 'clinic', 'center',
  'centre', 'restaurant', 'hotel', 'company', 'agency', '& co', '&co',
];
const SOLO_WORDS = [
  'גבות', 'עיצוב גבות', 'ציפורניים', 'לק ג\'ל', 'מניקור', 'פדיקור', 'איפור', 'מאפרת', 'קוסמטיקה', 'קוסמטיקאית', 'ריסים', 'הסרת שיער',
  'מאמן', 'מאמנת', 'אימון אישי', 'קואצ\'ינג', 'מטפל', 'מטפלת', 'פסיכולוג', 'פסיכולוגית', 'פסיכותרפיה', 'נטורופת', 'נטורופתית', 'רפלקסולוגיה',
  'דיאטנית', 'דיאטן', 'מורה', 'מורה פרטי', 'שיעורים פרטיים', 'צלם', 'צלמת', 'צילום', 'מעצבת', 'מעצב', 'פרילנס', 'עצמאי', 'עצמאית',
  'מדריכה', 'מדריך', 'יועצת', 'יועץ', 'brows', 'brow', 'lashes', 'nails', 'makeup', 'coach', 'coaching', 'therapist', 'tutor',
  'photography', 'photographer', 'freelance', 'beauty',
];
const TITLES = ['ד"ר', 'ד״ר', 'דר\'', 'עו"ד', 'עו״ד', 'רו"ח', 'רו״ח', 'פרופ\'', 'פרופסור', 'dr', 'adv'];

const has = (hay: string, words: string[]): boolean => words.some((w) => {
  const k = w.toLowerCase();
  // a Hebrew word may carry a one-letter prefix (ה, ו, ב, ל, מ, ש): "והקליניקה"
  return new RegExp(`(^|[^\\p{L}])[והבלמש]?${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}])`, 'u').test(hay);
});

/**
 * A fast guess from the name and the Google category (and any other facts, e.g. the page's description).
 * Institutional words win (team, formal); a one-person trade or a personal name is solo; a title (ד"ר, עו"ד)
 * makes it formal. Confidence below LOW_CONFIDENCE means: the words were not enough.
 */
export function classifyBusiness(name: string, category = '', extra = ''): VoiceGuess {
  const n = ` ${name.toLowerCase().replace(/\s+/g, ' ').trim()} `;
  const all = `${n} ${category.toLowerCase()} ${extra.toLowerCase()}`;
  const title = has(n, TITLES);
  if (has(n, TEAM_WORDS)) return { voice: 'team', formality: 'formal', confidence: 0.9 };
  if (has(n, SOLO_WORDS) || has(` ${category.toLowerCase()} `, SOLO_WORDS)) return { voice: 'solo', formality: title ? 'formal' : 'personal', confidence: 0.85 };
  if (has(` ${category.toLowerCase()} `, TEAM_WORDS)) return { voice: 'team', formality: 'formal', confidence: 0.75 };
  if (title) return { voice: 'solo', formality: 'formal', confidence: 0.6 };
  if (has(all, SOLO_WORDS)) return { voice: 'solo', formality: 'personal', confidence: 0.65 };
  // "Stella", "שיר – איפור": a short name with no institutional word reads as a person or a personal brand.
  const words = name.replace(/[–—-]/g, ' ').trim().split(/\s+/).filter(Boolean).length;
  return words <= 2 ? { voice: 'solo', formality: 'personal', confidence: 0.55 } : { voice: 'team', formality: 'formal', confidence: 0.4 };
}

const BAD_SIGNATURE = /https?:\/\/|www\.|@|[<>{}\n\r\t]/i;

/** The owner's signature: trimmed, one line, up to 40 characters, no links. "" / null = none. */
export function checkSignature(v: unknown): { ok: true; value: string | null } | { ok: false; error: string } {
  if (v === null || v === undefined) return { ok: true, value: null };
  if (typeof v !== 'string') return { ok: false, error: 'החתימה צריכה להיות טקסט.' };
  if (BAD_SIGNATURE.test(v)) return { ok: false, error: 'בחתימה אפשר לכתוב רק שם, בלי קישורים.' };
  const t = v.replace(/\s+/g, ' ').trim();
  if (!t) return { ok: true, value: null };
  if (t.length > MAX_SIGNATURE_LEN) return { ok: false, error: `החתימה ארוכה מדי (עד ${MAX_SIGNATURE_LEN} תווים).` };
  return { ok: true, value: t };
}

const bizName = (business: string): string => business.replace(/\s+/g, ' ').trim().slice(0, 60) || 'העסק';
const sigOf = (s?: ReplySettings | null): string | null => {
  const c = checkSignature(s?.signature ?? null);
  return c.ok ? c.value : null;
};

/** The name at the end: the owner's signature; otherwise "צוות <business>" in team voice, else the business's name. */
export function signOff(business: string, s?: ReplySettings | null): string {
  const sig = sigOf(s);
  if (sig) return sig;
  return replyMode(s) === 'team' ? `צוות ${bizName(business)}` : bizName(business);
}

export const withSignOff = (body: string, business: string, s?: ReplySettings | null): string => `${body.trim()} — ${signOff(business, s)}`;

// ── Our own sentences ────────────────────────────────────────────────────────
// TEAM: the wording Pagey always used (first person plural). PERSONAL: the same thanks with no "we" and no
// gendered first-person verb, for 'solo' and for the default. Index-aligned: a published team reply is
// mapped to its personal twin by fixLegacySignature.

/** 4-5 stars, a review with written text. */
export const THANKS_TEAM = [
  'תודה רבה על הביקורת ועל המילים החמות! שמחים מאוד שנהניתם, ונשמח לראות אתכם שוב.',
  'תודה שלקחתם רגע לכתוב לנו, זה ממש משמח. נשמח לעמוד לשירותכם גם בפעם הבאה.',
  'איזה כיף לקרוא, תודה רבה! שמחנו לתת שירות ומחכים לכם תמיד.',
  'תודה על הפרגון! המילים שלכם נותנות לנו הרבה כוח להמשיך. נתראה בפעם הבאה.',
  'תודה רבה! משמח מאוד לשמוע שיצאתם מרוצים. אנחנו כאן לכל דבר שתצטרכו.',
  'תודה על הביקורת! חשוב לנו לדעת שהשירות היה טוב, ונשמח לעזור גם בהמשך.',
];
export const THANKS_PERSONAL = [
  'תודה רבה על הביקורת ועל המילים החמות! כיף לשמוע שנהניתם, ותמיד כיף לראות אתכם שוב.',
  'תודה שלקחתם רגע לכתוב, זה ממש משמח. הדלת תמיד פתוחה בשבילכם.',
  'איזה כיף לקרוא, תודה רבה! מילים כאלה עושות את היום.',
  'תודה על הפרגון! מילים כאלה נותנות המון כוח להמשיך. להתראות בפעם הבאה.',
  'תודה רבה! משמח מאוד לשמוע שיצאתם מרוצים. לכל דבר שתצטרכו, אפשר לפנות בכל זמן.',
  'תודה על הביקורת! כיף לדעת שהחוויה הייתה טובה, ותמיד אפשר לפנות גם בהמשך.',
];
/** 4-5 stars, stars only: nothing about "words" or "writing". */
export const STARS_TEAM = [
  'תודה רבה על הדירוג! שמחים מאוד שבחרתם בנו, ונשמח לראות אתכם שוב.',
  'תודה רבה! משמח מאוד לשמוע שיצאתם מרוצים. אנחנו כאן לכל דבר שתצטרכו.',
  'תודה על הביקורת! חשוב לנו לדעת שהשירות היה טוב, ונשמח לעזור גם בהמשך.',
  'תודה רבה שדירגתם אותנו! זה ממש משמח, ומחכים לכם תמיד.',
];
export const STARS_PERSONAL = [
  'תודה רבה על הדירוג! משמח מאוד, ותמיד כיף לראות אתכם שוב.',
  'תודה רבה! משמח מאוד לשמוע שיצאתם מרוצים. לכל דבר שתצטרכו, אפשר לפנות בכל זמן.',
  'תודה על הדירוג! כיף לדעת שהחוויה הייתה טובה, ותמיד אפשר לפנות גם בהמשך.',
  'תודה רבה על הדירוג! זה ממש משמח, והדלת תמיד פתוחה בשבילכם.',
];
/** 4-5 stars, the review names one of the business's own services ({s}). */
export const FOR_TEAM = [
  'תודה רבה על הביקורת! שמחים לשמוע שהייתם מרוצים מהשירות של {s}, ונשמח לעזור גם בפעם הבאה.',
  'תודה שכתבתם לנו! משמח לדעת ש{s} אצלנו ענה על הציפיות. אנחנו כאן לכל דבר שתצטרכו.',
  'איזה כיף לקרוא, תודה! שמחנו לתת לכם שירות של {s}, ומחכים לכם תמיד.',
];
export const FOR_PERSONAL = [
  'תודה רבה על הביקורת! כיף לשמוע שהייתם מרוצים מהשירות של {s}, ותמיד אפשר לפנות גם בפעם הבאה.',
  'תודה שכתבתם! משמח לדעת שהשירות של {s} ענה על הציפיות. לכל דבר שתצטרכו, אפשר לפנות בכל זמן.',
  'תודה רבה על המילים! משמח לשמוע על חוויה טובה עם {s}, והדלת תמיד פתוחה.',
];

/** The drafts of reviewAlerts (index 0: 4-5 stars, 1: 3 stars, 2: 1-2 stars) and the stars-only low draft (3). */
export const DRAFT: Record<ReplyMode, [string, string, string, string]> = {
  team: [
    'תודה רבה על הביקורת ועל המילים החמות! שמחים שנהניתם, ונשמח לראות אתכם שוב.',
    'תודה שלקחתם את הזמן לכתוב לנו. נשמח לשמוע עוד על החוויה ולהשתפר, מוזמנים ליצור איתנו קשר ישירות.',
    'תודה על המשוב, ואנחנו מצטערים שהחוויה לא הייתה כפי שציפיתם. חשוב לנו להבין ולתקן, נשמח אם תיצרו איתנו קשר ישירות כדי שנוכל לטפל בזה.',
    'תודה על הדירוג. צר לנו שהחוויה לא הייתה כפי שציפיתם, ונשמח אם תיצרו איתנו קשר ישירות כדי שנוכל לטפל בזה.',
  ],
  solo: [
    'תודה רבה על הביקורת ועל המילים החמות! כיף לשמוע שנהניתם, ואשמח לראות אתכם שוב.',
    'תודה שלקחתם את הזמן לכתוב. אשמח לשמוע עוד על החוויה ולהשתפר, ואפשר ליצור איתי קשר ישירות.',
    'תודה על המשוב, וצר לי שהחוויה לא הייתה כפי שציפיתם. חשוב לי להבין ולתקן, ואשמח אם תיצרו איתי קשר ישירות כדי שאוכל לטפל בזה.',
    'תודה על הדירוג. צר לי שהחוויה לא הייתה כפי שציפיתם, ואשמח אם תיצרו איתי קשר ישירות כדי שאוכל לטפל בזה.',
  ],
  neutral: [
    'תודה רבה על הביקורת ועל המילים החמות! כיף לשמוע שנהניתם, והדלת תמיד פתוחה בשבילכם.',
    'תודה שלקחתם את הזמן לכתוב. כל משוב עוזר להשתפר, ואפשר ליצור קשר ישירות כדי לספר עוד על החוויה.',
    'תודה על המשוב. חבל מאוד שהחוויה לא הייתה כפי שציפיתם. חשוב להבין מה קרה ולתקן, ואפשר ליצור קשר ישירות כדי לטפל בזה.',
    'תודה על הדירוג. חבל מאוד שהחוויה לא הייתה כפי שציפיתם, ואפשר ליצור קשר ישירות כדי לטפל בזה.',
  ],
};

/** The thank-you Pagey may publish by itself (4-5 stars). `hash` picks the sentence, so a profile is not one sentence. */
export function thanksText(
  o: { hash: number; who: string | null; service: string | null; hasText: boolean }, business: string, s?: ReplySettings | null,
): string {
  const team = replyMode(s) === 'team';
  const pool = o.service ? (team ? FOR_TEAM : FOR_PERSONAL) : o.hasText ? (team ? THANKS_TEAM : THANKS_PERSONAL) : (team ? STARS_TEAM : STARS_PERSONAL);
  const body = pool[o.hash % pool.length].replace('{s}', o.service ?? '');
  // personal: "דנה, תודה..." (warm, short). formal: "שלום דנה, תודה..." (polite).
  const hello = formalityOf(s) === 'formal' ? (o.who ? `שלום ${o.who}, ` : 'שלום, ') : (o.who ? `${o.who}, ` : '');
  return withSignOff(`${hello}${body}`, business, s);
}

/** A draft the owner reads before it is published: "שלום <name>," and our sentence for the stars. */
export function draftText(rating: number, who: string | null, business: string, s?: ReplySettings | null): string {
  const d = DRAFT[replyMode(s)];
  return withSignOff(`${who ? `שלום ${who},` : 'שלום,'} ${rating >= 4 ? d[0] : rating === 3 ? d[1] : d[2]}`, business, s);
}

/** A 1-3 star review with stars only: nothing about what they "wrote". */
export function lowStarsOnlyText(who: string | null, business: string, s?: ReplySettings | null): string {
  return withSignOff(`${who ? `שלום ${who},` : 'שלום,'} ${DRAFT[replyMode(s)][3]}`, business, s);
}

/** The sample the settings screen shows while the owner chooses. */
export const sampleReply = (business: string, s?: ReplySettings | null): string =>
  thanksText({ hash: 0, who: 'דנה', service: null, hasText: true }, business, s);

// ── The model's drafts ───────────────────────────────────────────────────────

/** The "Voice:" line of the prompt (English, for the model). */
export function voiceInstruction(_business: string, s?: ReplySettings | null): string {
  const m = replyMode(s);
  const end = `${formalityOf(s) === 'formal'
    ? 'Tone: polite and somewhat fuller; open with "שלום <first name>," when a name is given.'
    : 'Tone: warm, short and friendly; you may open with the reviewer\'s first name.'} Do not sign the reply and do not end with a name: the signature is added after it.`;
  if (m === 'team') return `Voice: the business's team, first person plural ("we"). ${end}`;
  const noTeam = 'Never speak as a team: no "אנחנו", "נשמח", "שמחנו", "אצלנו", "הצוות" and never the word "צוות".';
  const neutral = 'Hebrew first-person present and past verbs are gendered: never use them (no "שמחה", "שמח", "מחכה", "מצטער", "מצטערת").';
  if (m === 'solo') return `Voice: ONE person, the owner, in the first person singular. ${noTeam} ${neutral} Use gender-neutral forms only: "צר לי", "חשוב לי", future tense such as "אשמח", or impersonal phrasing ("כיף לשמוע", "תודה רבה"). ${end}`;
  return `Voice: impersonal, warm Hebrew with no "we" and no "I". ${noTeam} ${neutral} Prefer phrasing like "תודה רבה", "כיף לשמוע", "אפשר ליצור קשר ישירות". ${end}`;
}

const esc = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Removes a sign-off at the end of a reply: "צוות <anything>", the business's name or the owner's signature,
 * after a sentence end, a dash or a new line (optionally "בברכה,"). "...לכל צוות המטבח" mid-sentence stays.
 */
export function stripSignOff(text: string, business: string, s?: ReplySettings | null): string {
  const names = [bizName(business), sigOf(s)].filter((x): x is string => !!x).map(esc);
  const who = `(?:צוות\\s+[^.!?\\n—–]{1,60}?${names.length ? `|${names.join('|')}` : ''})`;
  const re = new RegExp(`(^|[.!?…]|\\n)[\\s]*(?:[—–-]\\s*)?(?:בברכה,?\\s*|תודה,\\s*)?${who}\\s*[.!]?\\s*$`, 'u');
  let t = text.trim();
  for (let i = 0; i < 2; i++) {
    const next = t.replace(re, '$1').trim();
    if (next === t) break;
    t = next;
  }
  // "...שוב. — " leftovers
  return t.replace(/\s*[—–-]\s*$/, '').trim();
}

/**
 * The model's text, finished: its own sign-off (if any) is replaced by ours. Outside team voice a draft that
 * still says "צוות" is refused (null): the caller falls back to our own sentences.
 */
export function finishModelReply(text: string, business: string, s?: ReplySettings | null): string | null {
  const body = stripSignOff(text, business, s);
  if (body.length < 10) return null;
  if (replyMode(s) !== 'team' && /(^|[\s"'(])ה?צוות/u.test(body)) return null;
  return withSignOff(body, business, s);
}

// ── Replies already published with "צוות <business>" (README part 184) ─────

const PREFIX = "(?:שלום(?: [\\p{L}'’-]{2,20})?, |[\\p{L}'’-]{2,20}, )?";
const PAIRS: [string, (m: ReplyMode) => string][] = [
  ...THANKS_TEAM.map((t, i) => [t, () => THANKS_PERSONAL[i]] as [string, (m: ReplyMode) => string]),
  ...STARS_TEAM.map((t, i) => [t, () => STARS_PERSONAL[i]] as [string, (m: ReplyMode) => string]),
  ...FOR_TEAM.map((t, i) => [t, () => FOR_PERSONAL[i]] as [string, (m: ReplyMode) => string]),
  ...DRAFT.team.map((t, i) => [t, (m: ReplyMode) => DRAFT[m][i]] as [string, (m: ReplyMode) => string]),
];

/** Our own team sentence, swapped for its personal twin; any other body is kept as it is. */
export function personalBody(body: string, mode: ReplyMode): string {
  if (mode === 'team') return body;
  for (const [team, twin] of PAIRS) {
    const re = new RegExp(`^(${PREFIX})${esc(team).replace('\\{s\\}', '(.{1,80}?)')}$`, 'u');
    const m = body.match(re);
    if (m) return `${m[1] ?? ''}${twin(mode).replace('{s}', m[2] ?? '')}`;
  }
  return body;
}

/**
 * The corrected text of a reply Pagey published as `<body> צוות <business>`, or null when it must not be
 * touched: team voice, or the text does not end in exactly that sign-off. `names`: the business names the
 * reply may have been signed with (the Google title and the saved name).
 */
export function fixLegacySignature(text: string, names: string[], s?: ReplySettings | null): string | null {
  const mode = replyMode(s);
  if (mode === 'team') return null;
  const m = text.match(/^([\s\S]*[.!?])\s+צוות ([^\n]{1,60})$/u);
  if (!m) return null;
  const signed = m[2];
  const known = new Set(['העסק', ...names.map(bizName)]);
  if (!known.has(signed)) return null;
  const out = withSignOff(personalBody(m[1].trim(), mode), names[0] ?? signed, s);
  return out === text ? null : out;
}
