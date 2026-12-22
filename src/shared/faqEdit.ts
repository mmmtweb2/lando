// Editing a page's FAQ (README part 171): how many questions, and the add / delete / reorder steps.
// This file is pure (no imports, no DOM, no Node) and is copied byte for byte to client/src/lib/faqEdit.ts;
// scripts/test-editor-colors-faq.ts fails if the two differ. The server checks the same cap on save
// (src/utils/pageEditInput.ts), because a request can always skip the editor.

export interface FaqItem { question: string; answer: string }

/** Most questions a page may hold. The page shows 5 and "הצג עוד" above 6 (client/src/lib/pageCalm.ts). */
export const FAQ_MAX = 12;
/** How many questions one "הוסיפו לי עוד 3 שאלות" asks the AI for. */
export const FAQ_AI_BATCH = 3;

export const FAQ_MESSAGES = {
  tooMany: `אפשר עד ${FAQ_MAX} שאלות.`,
  badShape: 'כל שאלה צריכה שאלה ותשובה.',
} as const;

/** A blank question added at the end. Unchanged when the list is full. */
export function addFaq(list: FaqItem[], item: FaqItem = { question: '', answer: '' }): FaqItem[] {
  return list.length >= FAQ_MAX ? list : [...list, item];
}

/** The list without item i. */
export function removeFaq(list: FaqItem[], i: number): FaqItem[] {
  return i < 0 || i >= list.length ? list : list.filter((_, j) => j !== i);
}

/** Item i moved one place up (-1) or down (+1). Unchanged at the ends. */
export function moveFaq(list: FaqItem[], i: number, dir: -1 | 1): FaqItem[] {
  const j = i + dir;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** How many more questions fit. */
export const faqRoom = (list: FaqItem[]): number => Math.max(0, FAQ_MAX - list.length);

/** Questions compared without punctuation, spaces or case: "כמה זמן זה לוקח?" = "כמה זמן זה לוקח". */
export function normQuestion(q: string): string {
  return (q || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

export function isDuplicateQuestion(q: string, list: FaqItem[]): boolean {
  const n = normQuestion(q);
  return !!n && list.some((f) => normQuestion(f.question) === n);
}

/** Before saving: trimmed, and a question left empty is dropped (an answer without a question means nothing). */
export function cleanFaq(list: FaqItem[]): FaqItem[] {
  return list
    .map((f) => ({ question: (f.question || '').trim(), answer: (f.answer || '').trim() }))
    .filter((f) => !!f.question);
}

/**
 * The save check: an array of { question, answer } strings, at most FAQ_MAX items. A page stored with more
 * (none today) may still be saved as long as the list does not grow: `prevLength` is the stored list's length.
 */
export function faqListError(list: unknown, prevLength = 0): string | null {
  if (list === undefined || list === null) return null;
  if (!Array.isArray(list)) return FAQ_MESSAGES.badShape;
  for (const f of list) {
    if (!f || typeof f !== 'object' || typeof (f as FaqItem).question !== 'string' || typeof (f as FaqItem).answer !== 'string') {
      return FAQ_MESSAGES.badShape;
    }
  }
  if (list.length > FAQ_MAX && list.length > prevLength) return FAQ_MESSAGES.tooMany;
  return null;
}

/**
 * README part 183: what "הוסיפו לי עוד שאלות" says when the answer is not the server's own JSON (a proxy's
 * error page, a timeout). The server's message always wins when there is one.
 */
export function faqMoreFallback(status: number): string {
  if (status === 401) return 'פג תוקף ההתחברות. התחברו מחדש ונסו שוב.';
  if (status === 402) return 'אין מספיק קרדיטים בחשבון.';
  if (status === 429) return 'יותר מדי בקשות בזמן קצר. נסו שוב בעוד כמה דקות.';
  if (status === 502 || status === 503 || status === 504) return 'שירות הכתיבה לא זמין כרגע. הקרדיטים לא נוצלו. נסו שוב בעוד דקה.';
  return 'הכתיבה נכשלה. הקרדיטים לא נוצלו. נסו שוב.';
}
