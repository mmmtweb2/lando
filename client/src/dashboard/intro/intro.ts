import type { AccountKind, AreaId, PromoMode } from '../shell/areas';

// The dashboard's first-visit explanation (README parts 155 and 157). Pure: no React, no network.
//   1. A deck of cards, shown once on the first dashboard visit, re-opened from "איך זה עובד?".
//      The cards themselves are built from the account's sidebar in cards.ts.
//   2. One plain line at the top of a main area, the first few times it opens, until it is closed.
// The customer is a small business owner: very few words, plural second person, no jargon.
// Remembered per account in this browser (there is no per-user settings column on the server).

/** promo: the promotion product's deck (promotion only, or both products); pages: the pages-only deck */
export type DeckId = 'promo' | 'pages';

export const deckFor = (kind: AccountKind): DeckId => (kind === 'pages' ? 'pages' : 'promo');

/**
 * The version of the deck. A new version opens by itself once more for everyone, even for an account that saw
 * the older one (v1 = README part 155, five fixed cards; v2 = part 157, a card per sidebar area; v3 = part 159,
 * the first card is Pagey saying hello, and Pagey stands in for a few drawings).
 * The hints are not versioned: a hint closed stays closed.
 */
export const INTRO_VERSION = 3;

/** The words around the cards. */
export const INTRO_UI = {
  dialogLabel: 'איך זה עובד',
  next: 'הבא',
  prev: 'הקודם',
  skip: 'דלגו',
  start: 'בואו נתחיל',
  open: 'לפתיחת המסך',
  you: 'אתם',
  we: 'אנחנו',
  help: 'איך זה עובד?',
  hintClose: 'הבנתי',
  hintCloseLabel: 'הסתרת ההסבר',
  position: (i: number, n: number) => `${i + 1} מתוך ${n}`,
} as const;

// ── the one-line hints ──────────────────────────────────────────────────────────

export type HintId = 'reviews' | 'inquiries' | 'pages' | 'profile' | 'site';

export const HINT_COPY: Record<HintId, string> = {
  reviews: 'כאן עונים לביקורות, ומבקשים מלקוחות ביקורת חדשה.',
  inquiries: 'כאן כל הפניות מלקוחות. כל פנייה מגיעה גם למייל שלכם.',
  pages: 'כאן הדפים שלכם. לחצו "עריכה" כדי לשנות טקסט או תמונה.',
  profile: 'כך העסק שלכם מופיע בגוגל. כדאי שכל הפרטים יהיו מלאים ונכונים.',
  site: 'כאן הדף שלכם, והחיפושים שבהם לקוחות מוצאים אתכם.',
};

/**
 * Which hint an area carries. Two names for one place share one hint (פניות / לידים, הדפים / תוכן).
 * "הדף והחיפושים שלכם" exists only in the automatic product; elsewhere that link lands on the home.
 */
export function hintFor(area: AreaId, mode: PromoMode = 'auto'): HintId | null {
  switch (area) {
    case 'reviews': return 'reviews';
    case 'inquiries': case 'leads': return 'inquiries';
    case 'content': case 'pages': return 'pages';
    case 'profile': case 'business': return 'profile';
    case 'site': return mode === 'auto' ? 'site' : null;
    default: return null;
  }
}

/** A hint shows on the first visits to its area, at most this many, and never again once closed. */
export const HINT_MAX_VISITS = 3;

// ── what this account has seen ──────────────────────────────────────────────────

export interface IntroState {
  /** the deck version the `decks` below belong to */
  v: number;
  /** the decks that were shown (automatically or from the link); each opens by itself once */
  decks: DeckId[];
  /** visits per hint */
  hints: Partial<Record<HintId, number>>;
  /** hints closed with "הבנתי" */
  closed: HintId[];
}

export const EMPTY_STATE: IntroState = { v: INTRO_VERSION, decks: [], hints: {}, closed: [] };

const DECK_IDS: readonly DeckId[] = ['promo', 'pages'];
const HINT_IDS = Object.keys(HINT_COPY) as HintId[];

/** Anything the storage hands back, read safely: unknown or broken data counts as nothing seen. */
export function parseState(raw: string | null | undefined): IntroState {
  if (!raw) return EMPTY_STATE;
  let v: unknown;
  try { v = JSON.parse(raw); } catch { return EMPTY_STATE; }
  if (!v || typeof v !== 'object') return EMPTY_STATE;
  const o = v as Record<string, unknown>;
  // decks seen in an older version (or before versions existed) do not count: the new deck opens once more
  const current = o.v === INTRO_VERSION;
  const decks = current && Array.isArray(o.decks) ? DECK_IDS.filter((d) => (o.decks as unknown[]).includes(d)) : [];
  const closed = Array.isArray(o.closed) ? HINT_IDS.filter((h) => (o.closed as unknown[]).includes(h)) : [];
  const hints: IntroState['hints'] = {};
  if (o.hints && typeof o.hints === 'object') {
    for (const h of HINT_IDS) {
      const n = (o.hints as Record<string, unknown>)[h];
      if (typeof n === 'number' && Number.isFinite(n) && n > 0) hints[h] = Math.floor(n);
    }
  }
  return { v: INTRO_VERSION, decks, hints, closed };
}

/**
 * Whether the deck opens by itself. Once per deck: an account that bought the promotion product after it saw
 * the pages deck gets the promotion deck once. While storage is unreadable we cannot remember, so it stays shut
 * rather than opening on every visit.
 */
export function shouldAutoOpen(state: IntroState, kind: AccountKind, storageOk: boolean): boolean {
  return storageOk && !state.decks.includes(deckFor(kind));
}

export function withDeckSeen(state: IntroState, kind: AccountKind): IntroState {
  const d = deckFor(kind);
  return state.decks.includes(d) ? state : { ...state, decks: [...state.decks, d] };
}

export function hintVisible(state: IntroState, id: HintId): boolean {
  return !state.closed.includes(id) && (state.hints[id] ?? 0) < HINT_MAX_VISITS;
}

/** One more visit to the hint's area. */
export function withHintVisit(state: IntroState, id: HintId): IntroState {
  return { ...state, hints: { ...state.hints, [id]: (state.hints[id] ?? 0) + 1 } };
}

export function withHintClosed(state: IntroState, id: HintId): IntroState {
  return state.closed.includes(id) ? state : { ...state, closed: [...state.closed, id] };
}

// ── the deck's own moves ───────────────────────────────────────────────────────

/** next / previous inside the deck; never past either end */
export const stepCard = (i: number, delta: number, n: number): number => Math.min(Math.max(i + delta, 0), Math.max(n - 1, 0));

/**
 * A horizontal swipe, as a move in the deck. Hebrew reads right to left, so the next card comes in from the
 * left: dragging the finger to the right is "הבא", to the left is "הקודם". Short or mostly vertical = nothing.
 */
export function swipeDelta(dx: number, dy: number, min = 48): -1 | 0 | 1 {
  if (Math.abs(dx) < min || Math.abs(dx) < Math.abs(dy) * 1.2) return 0;
  return dx > 0 ? 1 : -1;
}

/** Arrow keys, right to left: the left arrow is "הבא". */
export function keyDelta(key: string): -1 | 0 | 1 {
  if (key === 'ArrowLeft') return 1;
  if (key === 'ArrowRight') return -1;
  return 0;
}

// ── storage ────────────────────────────────────────────────────────────────────

const KEY = (email: string) => `pagey_intro:${email.toLowerCase()}`;

/** `ok: false` when the storage cannot be read at all (private windows, blocked site data). */
export function readIntro(email: string): { state: IntroState; ok: boolean } {
  try { return { state: parseState(window.localStorage.getItem(KEY(email))), ok: true }; } catch { return { state: EMPTY_STATE, ok: false }; }
}
export function writeIntro(email: string, state: IntroState): void {
  try { window.localStorage.setItem(KEY(email), JSON.stringify(state)); } catch { /* not remembered; nothing breaks */ }
}
