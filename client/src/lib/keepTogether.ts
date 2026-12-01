// Typography for Hebrew headings (fix 01.12: "בת [line break] ים" on a customer's page).
// A heading is split into words that may wrap anywhere between them. Some neighbours must never be
// separated: multi-word place names ("בת ים", "תל אביב"), and very short words ("בת", "בן", "על", "של")
// that would be left alone at the end of a line. groupWords() returns the tokens to render as unbreakable
// units, joined inside a unit with a no-break space. Pure, shared by every renderer that splits titles.

const NBSP = ' ';

/** Multi-word Israeli place names, written with spaces. Kept together wherever they appear. */
export const MULTIWORD_PLACES: readonly string[] = [
  'בת ים', 'תל אביב', 'תל אביב יפו', 'ראשון לציון', 'באר שבע', 'פתח תקווה', 'פתח תקוה', 'כפר סבא', 'רמת גן',
  'רמת השרון', 'בני ברק', 'ראש העין', 'נס ציונה', 'קריית גת', 'קרית גת', 'קריית שמונה', 'קרית שמונה',
  'קריית אתא', 'קרית אתא', 'קריית ביאליק', 'קרית ביאליק', 'קריית מוצקין', 'קרית מוצקין', 'קריית ים', 'קרית ים',
  'קריית אונו', 'קרית אונו', 'קריית מלאכי', 'קרית מלאכי', 'קריית ארבע', 'קרית ארבע', 'גבעת שמואל', 'גבעת זאב',
  'מעלה אדומים', 'מבשרת ציון', 'בית שמש', 'בית שאן', 'בית דגן', 'אור יהודה', 'אור עקיבא', 'יהוד מונוסון',
  'זכרון יעקב', 'נוף הגליל', 'מגדל העמק', 'עפולה עילית', 'נצרת עילית', 'כפר יונה', 'כפר קאסם', 'באקה אל גרבייה',
  'טירת כרמל', 'רמת ישי', 'גני תקווה', 'כוכב יאיר', 'צור יצחק', 'אבן יהודה', 'קדימה צורן', 'הוד השרון',
  'ראש פינה', 'מצפה רמון', 'ערד', 'שדרות', 'מודיעין עילית', 'ביתר עילית', 'אלעד', 'גן יבנה', 'קריית עקרון', 'קרית עקרון',
].filter((p) => p.includes(' '));

const PLACE_TOKENS = MULTIWORD_PLACES.map((p) => p.split(' ')).sort((a, b) => b.length - a.length);

/** Strip prefixes like ב/ל/מ/ו/ה/ש/כ glued to a place ("בבת ים", "מתל אביב") for matching only. */
function bare(word: string, first: boolean): string {
  const w = word.replace(/[״"'׳,.!?:;()]+$/u, '');
  return first ? w.replace(/^[ובלמהשכ]{1,2}(?=\p{Script=Hebrew}{2,})/u, '') : w;
}

function placeAt(words: string[], i: number): number {
  for (const p of PLACE_TOKENS) {
    if (i + p.length > words.length) continue;
    let ok = true;
    for (let k = 0; k < p.length && ok; k++) {
      const w = k === 0 ? words[i] : words[i + k];
      ok = bare(w, k === 0) === p[k] || (k === 0 && bare(w, false) === p[k]);
    }
    if (ok) return p.length;
  }
  return 0;
}

/** Letters only, to measure whether a word is a short one that must not end a line. */
const letters = (w: string) => w.replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Split a heading into unbreakable units. Each unit is one or more words joined by a no-break space:
 * a multi-word place name, or a 1–2 letter word together with the word after it.
 */
export function groupWords(text: string): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; ) {
    const n = placeAt(words, i);
    let take = n || 1;
    // A short single word ("של", "עם", "ד״ר") is glued to the next unit so it never sits alone at the end
    // of a line. Not after a place name, and not when the word ends a phrase (comma, period...).
    let lastWasPlace = n > 0;
    while (i + take < words.length && !lastWasPlace && letters(words[i + take - 1]).length <= 2
      && !/[,.;:!?)]$/.test(words[i + take - 1])) {
      const next = placeAt(words, i + take);
      take += next || 1;
      lastWasPlace = next > 0;
    }
    out.push(words.slice(i, i + take).join(NBSP));
    i += take;
  }
  return out;
}

/** The same text with no-break spaces inside the units, for headings rendered as plain text. */
export const keepTogether = (text: string): string => groupWords(text).join(' ');
