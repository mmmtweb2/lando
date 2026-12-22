import { navFor, type AccountKind, type AreaId } from '../shell/areas';

// The intro deck, v2 (README part 157). Pure: no React, no network.
// One card for every area the sidebar shows, in sidebar order, then a "סיכום" card. Each card says what the
// screen is (title + one sentence) and, when it helps, a two-line split: what YOU do there (one concrete action,
// with the button's own name) and what WE do for you without you touching anything.
// Fair promotion: no ranking promise. Plural second person, no jargon, never "AI".

/** Which version of the promotion product the account has: the automatic one, or the older screens. */
export type PromoProduct = 'auto' | 'legacy';

export type ArtId = 'work' | 'steps' | 'reviews' | 'page' | 'profile' | 'inquiries' | 'toggles' | 'pages' | 'team' | 'progress';

/** Redesign phase 2: where Pagey himself reads better than a drawing, the card shows him in this mood. */
export type CardMood = 'waving' | 'working' | 'pointing';

export interface AreaCard {
  kind: 'area';
  id: string;
  art: ArtId;
  title: string;
  line: string;
  /** what the business owner does here: one action, with the button's name (at most ~8 words) */
  you?: string;
  /** what we do for them, automatically (at most ~8 words) */
  we?: string;
  /** "לפתיחת המסך" goes here */
  area: AreaId;
  /** the sidebar entries this card explains (small areas are grouped into one card) */
  covers: AreaId[];
  /** Pagey instead of the drawing (redesign phase 2) */
  mood?: CardMood;
  /** the first card: Pagey introduces himself ("היי, אני Pagey") and then says what the first screen is */
  hello?: boolean;
}

export interface SummaryCard {
  kind: 'summary';
  id: 'summary';
  title: string;
  youTitle: string;
  you: string[];
  weTitle: string;
  we: string[];
}

export type IntroCard = AreaCard | SummaryCard;

/** Never more than this many cards, the summary included. */
export const MAX_CARDS = 8;

type CardKey =
  | 'home_auto' | 'home_legacy' | 'reviews' | 'site' | 'business' | 'automation' | 'progress' | 'profile' | 'content' | 'inquiries'
  | 'pages_both' | 'pages_only' | 'leads' | 'settings_promo' | 'settings_pages' | 'settings_member';

export const CARDS: Record<CardKey, Omit<AreaCard, 'kind' | 'id' | 'covers'>> = {
  home_auto: {
    art: 'work', area: 'home', title: 'הבית: מה עשינו השבוע',
    line: 'כל מה שעשינו בשבילכם, ומה מחכה לאישור שלכם.',
    you: 'עברו על מה שמחכה לאישור.',
    we: 'פוסט חדש בגוגל, כל שבוע.',
  },
  home_legacy: {
    art: 'steps', area: 'home', title: 'הבית: הצעד הבא',
    line: 'בכל פעם צעד אחד ברור, לפי הסדר.',
    you: 'לחצו על הצעד שמופיע למעלה.',
    we: 'בודקים מה חסר ומכינים לכם הכול.',
  },
  reviews: {
    art: 'reviews', area: 'reviews', title: 'ביקורות מלקוחות',
    line: 'ביקורות חדשות עוזרות ללקוחות חדשים לבחור בכם.',
    you: 'לחצו "שליחה בוואטסאפ" אחרי כל עבודה.',
    we: 'מכינים תשובה מוכנה לכל ביקורת.',
  },
  site: {
    art: 'page', area: 'site', title: 'הדף והחיפושים שלכם',
    line: 'דף נחיתה שמחובר לכרטיס שלכם בגוגל.',
    you: 'לחצו "עריכת הדף" ושנו כל טקסט.',
    we: 'כותבים דפים לחיפושים של שירות ואזור.',
  },
  business: {
    art: 'profile', mood: 'pointing', area: 'business', title: 'פרטי העסק',
    line: 'מהפרטים האלה אנחנו כותבים את כל השאר.',
    you: 'בדקו את הפרטים ואשרו פעם אחת.',
    we: 'הכרטיס בגוגל מעודכן ותואם לדף.',
  },
  automation: {
    art: 'toggles', mood: 'working', area: 'automation', title: 'מה מתפרסם לבד',
    line: 'אתם מחליטים מה יוצא לבד ומה מחכה לכם.',
    you: 'בחרו: לפרסם לבד, או לחכות לאישור.',
    we: 'ביקורת לא טובה תמיד מחכה לכם.',
  },
  progress: {
    art: 'progress', area: 'progress', title: 'התקדמות החודש',
    line: 'כמה פניות הגיעו החודש, ומה עוד נשאר.',
    you: 'לחצו "לבדיקה" פעם בחודש.',
    we: 'סופרים פניות ושולחים סיכום חודשי.',
  },
  profile: {
    art: 'profile', area: 'profile', title: 'הכרטיס שלכם בגוגל',
    line: 'מה שלקוחות רואים כשהם מחפשים אתכם.',
    you: 'חברו את כרטיס העסק שלכם בגוגל.',
    we: 'משווים את הכרטיס לעסקים המובילים באזור.',
  },
  content: {
    art: 'pages', area: 'content', title: 'תוכן ודפים',
    line: 'כל הדפים שלכם, במקום אחד.',
    you: 'לחצו "עריכה" ושנו כל טקסט.',
    we: 'מציעים דפים לחיפושים של שירות ואזור.',
  },
  inquiries: {
    art: 'inquiries', area: 'inquiries', title: 'פניות מלקוחות',
    line: 'כל לקוח שפנה אליכם מהדף, ברשימה אחת.',
    you: 'חזרו ללקוח מהר, בטלפון או בוואטסאפ.',
    we: 'כל פנייה מגיעה גם למייל שלכם.',
  },
  pages_both: {
    art: 'pages', area: 'pages', title: 'דפי הנחיתה שלכם',
    line: 'הדפים שבניתם, הלידים מהם והקרדיטים.',
    you: 'לחצו "צפייה בדף" ושנו טקסט בלחיצה.',
    we: 'כל ליד מגיע גם למייל שלכם.',
  },
  pages_only: {
    art: 'page', area: 'pages', title: 'דפי הנחיתה שלכם',
    line: 'כל הדפים שבניתם, וכמה אנשים ראו אותם.',
    you: 'לחצו "צפייה בדף" ושנו טקסט בלחיצה.',
    we: 'סופרים צפיות וקליקים בכל דף.',
  },
  leads: {
    art: 'inquiries', area: 'leads', title: 'לידים: פניות מלקוחות',
    line: 'כל לקוח שפנה אליכם מהדף, ברשימה אחת.',
    you: 'חזרו ללקוח מהר, בטלפון או בוואטסאפ.',
    we: 'כל ליד מגיע גם למייל שלכם.',
  },
  settings_promo: {
    art: 'team', area: 'settings', title: 'הגדרות ושיתוף גישה',
    line: 'המנוי, הסיסמה, ומי עוד עובד איתכם בחשבון.',
    you: 'לחצו "שליחת הזמנה" ושתפו עובד.',
    we: 'שולחים לו הזמנה במייל.',
  },
  settings_pages: {
    art: 'team', area: 'settings', title: 'הגדרות ושיתוף גישה',
    line: 'הסיסמה, התמיכה, ומי עוד עובד איתכם בחשבון.',
    you: 'לחצו "שליחת הזמנה" ושתפו עובד.',
    we: 'שולחים לו הזמנה במייל.',
  },
  settings_member: {
    art: 'team', area: 'settings', title: 'חשבון ששותף איתכם',
    line: 'חיוב, מחיקה ושיתוף גישה נשארים אצל בעלי החשבון.',
  },
};

const SUMMARY_PROMO_AUTO: SummaryCard = {
  kind: 'summary', id: 'summary', title: 'סיכום: מי עושה מה',
  youTitle: 'מה אתם עושים: 3 דברים',
  you: ['מאשרים את פרטי העסק, פעם אחת', 'שולחים ללקוחות קישור לביקורת', 'חוזרים מהר לכל פנייה'],
  weTitle: 'מה אנחנו עושים: כל השאר',
  we: ['פוסט חדש בגוגל, כל שבוע', 'תשובות לביקורות', 'כרטיס גוגל מעודכן ומחובר לדף', 'סיכום חודשי במייל'],
};
const SUMMARY_PROMO_LEGACY: SummaryCard = {
  kind: 'summary', id: 'summary', title: 'סיכום: מי עושה מה',
  youTitle: 'מה אתם עושים: 3 דברים',
  you: ['עושים את הצעד שמופיע בבית', 'שולחים ללקוחות קישור לביקורת', 'חוזרים מהר לכל פנייה'],
  weTitle: 'מה אנחנו עושים: כל השאר',
  we: ['בודקים את הכרטיס מול מתחרים', 'מכינים תשובות לביקורות', 'כל פנייה גם במייל', 'סיכום חודשי במייל'],
};
const SUMMARY_PAGES: SummaryCard = {
  kind: 'summary', id: 'summary', title: 'סיכום: מי עושה מה',
  youTitle: 'מה אתם עושים: 3 דברים',
  you: ['משנים טקסט בדף בלחיצה', 'משתפים את הקישור ללקוחות', 'חוזרים מהר לכל פנייה'],
  weTitle: 'מה אנחנו עושים: כל השאר',
  we: ['הדף באוויר, מהיר ונוח בטלפון', 'כל פנייה גם במייל', 'ספירת צפיות וקליקים'],
};

/**
 * The first card of every deck: Pagey says hello, in the first person, and then what the first screen is.
 * Same "אתם / אנחנו" lines as the card it replaces. Shown with the waving Pagey.
 */
export const HELLO_TITLE = 'היי, אני Pagey';
export const HELLO_LINE: Partial<Record<CardKey, string>> = {
  home_auto: 'אני מקדם את העסק שלכם בגוגל. בבית אני מספר מה עשיתי.',
  home_legacy: 'אני עוזר לכם להתקדם בגוגל, צעד אחד בכל פעם.',
  pages_only: 'אני בונה לכם דפי נחיתה. כאן כולם, וכמה אנשים ראו אותם.',
  pages_both: 'אני בונה לכם דפי נחיתה. כאן כולם, וכמה אנשים ראו אותם.',
};

/** "עוד" in the older screens is a list of three screens: it gets their cards. */
export const MORE_CHILDREN: AreaId[] = ['profile', 'content', 'inquiries'];

export interface DeckInput {
  kind: AccountKind;
  /** the version of the promotion product; ignored for pages-only accounts */
  product: PromoProduct;
  /** a team member working in someone else's account (README part 154): no credits, settings is only an explanation */
  shared?: boolean;
  /** README part 175 (GX-16): the server sends the monthly summary (MONTHLY_DIGEST_ENABLED). Promised only when true. */
  monthlyDigest?: boolean;
}

/** The sidebar entries of the account in its full menu, in order ("עוד" opened into its three screens). */
export function sidebarAreas({ kind, product, shared = false }: DeckInput): AreaId[] {
  const nav = navFor(kind, product);
  const out: AreaId[] = [];
  for (const g of nav.groups) for (const a of g.items) {
    if (shared && a === 'credits') continue;
    if (a === 'more') out.push(...MORE_CHILDREN); else out.push(a);
  }
  return [...out, ...nav.bottom];
}

function card(key: CardKey, covers: AreaId[]): AreaCard {
  return { kind: 'area', id: key, covers, ...CARDS[key] };
}

/**
 * The cards, in sidebar order. Small areas are grouped so a deck never passes MAX_CARDS:
 * with both products the pages group is one card (and in the older screens it joins "תוכן ודפים"),
 * the inquiries and the leads are one list, and the credits belong to the pages card.
 */
export function deckCards(input: DeckInput): IntroCard[] {
  const { kind, product, shared = false } = input;
  const areas = sidebarAreas(input);
  const out: AreaCard[] = [];
  const done = new Set<AreaId>();
  // a card covers only what this sidebar shows (a member has no credits, for example)
  const push = (c: AreaCard) => { c.covers = c.covers.filter((a) => areas.includes(a)); out.push(c); c.covers.forEach((a) => done.add(a)); };
  const pagesGroup = (['pages', 'leads', 'credits'] as AreaId[]).filter((a) => areas.includes(a));

  for (const a of areas) {
    if (done.has(a)) continue;
    switch (a) {
      case 'home': push(card(product === 'auto' ? 'home_auto' : 'home_legacy', ['home'])); break;
      case 'reviews': push(card('reviews', ['reviews'])); break;
      case 'site': push(card('site', ['site'])); break;
      case 'business': push(card('business', ['business'])); break;
      case 'automation': push(card('automation', ['automation'])); break;
      case 'progress': push(card('progress', ['progress'])); break;
      case 'profile': push(card('profile', ['profile'])); break;
      case 'content': push(card('content', kind === 'both' ? ['content', 'pages', 'credits'] : ['content'])); break;
      case 'inquiries': push(card('inquiries', kind === 'both' ? ['inquiries', 'leads'] : ['inquiries'])); break;
      case 'pages':
        if (kind === 'pages') push(card('pages_only', pagesGroup.filter((x) => x !== 'leads')));
        else push(card('pages_both', pagesGroup));
        break;
      case 'leads': push(card('leads', ['leads'])); break;
      case 'credits': push(card(kind === 'pages' ? 'pages_only' : 'pages_both', ['credits'])); break;
      case 'settings': push(card(shared ? 'settings_member' : kind === 'pages' ? 'settings_pages' : 'settings_promo', ['settings'])); break;
      default: break;
    }
  }
  const base = kind === 'pages' ? SUMMARY_PAGES : product === 'auto' ? SUMMARY_PROMO_AUTO : SUMMARY_PROMO_LEGACY;
  // No monthly summary is promised while the server does not send one (GX-16). Unknown (undefined) = as before.
  const noDigest = input.monthlyDigest === false;
  const summary: SummaryCard = noDigest ? { ...base, we: base.we.filter((l) => !l.includes('סיכום חודשי')) } : base;
  if (noDigest) for (const c of out) if (c.we?.includes('סיכום חודשי')) c.we = 'סופרים את הפניות שהגיעו.';
  // the first card is Pagey saying hello (redesign phase 2)
  if (out[0]) {
    const first = out[0];
    out[0] = { ...first, hello: true, mood: 'waving', title: HELLO_TITLE, line: HELLO_LINE[first.id as CardKey] ?? first.line };
  }
  return [...out, summary];
}
