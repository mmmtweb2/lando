// Dashboard v4, stage 1: the information architecture (design-research/actions/actions.md, sections 1 and 2).
// Pure: no React, no network. ONE place holds every row's words (label = verb + object or a plain noun,
// one visible description line, an optional "?" bubble) and the capabilities it carries (parity.json).
// The area components read their rows from here by id, and scripts/test-dashboard-areas.ts checks that every
// capability of the product has a row here, and that every row that is not `planned` is used by a component.

export type TabId = 'home' | 'site' | 'google' | 'reviews' | 'more';
export type Product = 'seo' | 'pages';

/** What a row's end sign promises: › sheet or screen in the dashboard, ↗ the site editor, ⤴ out (Google, WhatsApp, print). */
export type Opens = 'sheet' | 'screen' | 'editor' | 'external' | 'action' | 'inline';

export interface RowDef {
  id: string;
  tab: TabId;
  label: string;
  /** the one visible description line under the label */
  desc: string;
  /** the "?" bubble (second layer): 2-3 short sentences; its accessible name is "הסבר על <helpName ?? label>" */
  help?: string;
  helpName?: string;
  opens: Opens;
  /** main list (at most 6-7), contextual (only when relevant, above the list) or "עוד אפשרויות" */
  place: 'main' | 'context' | 'more' | 'header';
  /** the heading of its group inside "עוד אפשרויות" */
  group?: string;
  /** which product's accounts see it */
  products: Product[];
  /** a team member does not get it (owner-only: billing and payments, account deletion; README part 181) */
  ownerOnly?: boolean;
  /** parity.json ids this row carries */
  caps: string[];
  /** a row the spec asks for that has no working backend yet (stage 2): declared, not rendered */
  planned?: boolean;
}

export const TABS: { id: TabId; label: string }[] = [
  { id: 'home', label: 'בית' },
  { id: 'site', label: 'האתר שלי' },
  { id: 'google', label: 'גוגל' },
  { id: 'reviews', label: 'ביקורות' },
  { id: 'more', label: 'עוד' },
];

export const TAB_TITLE: Record<TabId, string> = {
  home: 'בית', site: 'האתר שלי', google: 'איך רואים אתכם בגוגל', reviews: 'ביקורות', more: 'עוד',
};

const BOTH: Product[] = ['seo', 'pages'];
const SEO: Product[] = ['seo'];
const PAGES: Product[] = ['pages'];

/** Costs in words (approved decision): the editor's own constants decide the charge; these are the labels. */
export const COST = { heroImage: '2 קרדיטים', headline: 'קרדיט אחד', fullRewrite: '6 קרדיטים' } as const;

export const ROWS: RowDef[] = [
  // ── בית ─────────────────────────────────────────────────────────────────────────────
  { id: 'home.setup', tab: 'home', label: 'ההקמה', desc: 'חיבור הכרטיס בגוגל ואישור פרטי העסק, צעד אחרי צעד', opens: 'inline', place: 'context', products: SEO, caps: ['P01', 'P05', 'P06', 'GX-08', 'GX-09', 'GX-11', 'GX-14'] },
  { id: 'home.task', tab: 'home', label: 'פתק מ-Pagey', desc: 'הדבר האחד שמחכה לכם השבוע', opens: 'action', place: 'header', products: BOTH, caps: ['GX-03'] },
  { id: 'home.status', tab: 'home', label: 'סטטוס', desc: 'גוגל · האתר · ביקורות', opens: 'screen', place: 'header', products: BOTH, caps: [] },
  {
    id: 'home.inquiries', tab: 'home', label: 'לקוחות פנו אליכם השבוע', desc: 'מי פנה, מתי ואיך לחזור אליהם', opens: 'screen', place: 'header', products: BOTH, caps: ['P54'],
    help: 'נספרים לקוחות שהתקשרו, שלחו וואטסאפ או מילאו טופס דרך האתר או הכרטיס בגוגל. הוראות הגעה לא נספרות כפנייה. נתוני גוגל מגיעים באיחור של כיומיים.', helpName: 'מה נספר כפנייה',
  },
  // README part 187: how many people reached out in the last 30 days, from the site and from Google (value.ts)
  {
    id: 'home.value', tab: 'home', label: 'פניות ב-30 הימים האחרונים', desc: 'מהאתר ומגוגל, לפי מקור', opens: 'inline', place: 'header', products: BOTH, caps: [],
    help: 'נספרים טפסים שנשלחו מהאתר ולחיצות על וואטסאפ וחיוג באתר, ומגוגל: לחיצות על חיוג והודעות מהכרטיס. לחיצה היא לא בהכרח שיחה. כניסות לאתר מגוגל לא נספרות כאן, כדי שאותו לקוח לא ייספר פעמיים.',
    helpName: 'מה נספר כאן',
  },
  { id: 'home.colors', tab: 'home', label: 'צבעי האתר', desc: 'ערכות מוכנות, או צבע לפי הלוגו', opens: 'sheet', place: 'main', products: BOTH, caps: ['P38'] },
  { id: 'home.hero', tab: 'home', label: 'תמונה ראשית באתר', desc: 'העלאה מהטלפון, או ש-Pagey יכין תמונה', opens: 'editor', place: 'main', products: BOTH, caps: ['P41'] },
  { id: 'home.services', tab: 'home', label: 'שירותים', desc: 'מה אתם עושים. מתעדכן בגוגל ובאתר', opens: 'sheet', place: 'main', products: BOTH, caps: [] },
  { id: 'home.phone', tab: 'home', label: 'טלפון ווואטסאפ', desc: 'המספרים שלקוחות רואים בגוגל ובאתר', opens: 'sheet', place: 'main', products: BOTH, caps: ['P39'] },
  { id: 'home.hours', tab: 'home', label: 'שעות פתיחה', desc: 'כולל חגים וימים מיוחדים', opens: 'sheet', place: 'main', products: BOTH, caps: [] },
  { id: 'home.sign', tab: 'home', label: 'שלט ביקורות', desc: 'שלט להדפסה, עם קוד שלקוחות סורקים', opens: 'external', place: 'main', products: SEO, caps: ['P29'] },
  { id: 'home.share', tab: 'home', label: 'שיתוף האתר', desc: 'קישור לאתר וקוד לסריקה', opens: 'sheet', place: 'main', products: PAGES, caps: ['P51'] },
  { id: 'home.done', tab: 'home', label: 'השבוע עשיתי בשבילכם', desc: 'פוסט בגוגל, תשובה לביקורת, בדיקת האתר', opens: 'screen', place: 'main', products: SEO, caps: [] },
  { id: 'home.ctx.pastdue', tab: 'home', label: 'עדכון כרטיס האשראי', desc: 'התשלום החודשי לא עבר. בלי עדכון הקידום ייעצר', opens: 'screen', place: 'context', products: SEO, ownerOnly: true, caps: [] },
  {
    id: 'home.ctx.website', tab: 'home', label: 'הצגת האתר בכרטיס בגוגל', desc: 'לקוחות שלוחצים "אתר" בגוגל יגיעו לאתר מ-Pagey', opens: 'action', place: 'context', products: SEO, caps: ['P16'],
    help: 'בכרטיס שלכם בגוגל יש כפתור "אתר". אם תאשרו, הוא יוביל לאתר שבנינו לכם. אם כבר יש שם אתר אחר, הוא יוחלף, ואפשר להחזיר אותו בכל רגע.',
  },
  { id: 'home.ctx.consent', tab: 'home', label: 'אישור מחדש שנפרסם בשמכם', desc: 'הפרטים מאושרים, אבל הפרסום בשמכם עוד לא חזר לפעול', opens: 'action', place: 'context', products: SEO, ownerOnly: true, caps: ['GX-04'] },
  { id: 'home.ctx.ended', tab: 'home', label: 'המנוי לקידום בגוגל הסתיים', desc: 'מה נשמר, ואיך מחזירים', opens: 'screen', place: 'context', products: BOTH, ownerOnly: true, caps: ['GX-05'] },
  { id: 'home.ctx.blocked', tab: 'home', label: 'החיבור האוטומטי לגוגל עוד לא פתוח בחשבון שלכם', desc: 'זה לא תקלה, ושום דבר לא נמחק', opens: 'action', place: 'context', products: SEO, caps: [] },
  { id: 'home.ctx.gbperror', tab: 'home', label: 'לא הצלחנו לבדוק את החיבור לגוגל', desc: 'זה בדרך כלל זמני. שום דבר לא נמחק', opens: 'action', place: 'context', products: SEO, caps: ['GX-10'] },
  { id: 'home.ctx.listings', tab: 'home', label: 'עדכון הפרטים ב-Waze ובמקומות נוספים', desc: 'שיניתם פרטים. כדאי לעדכן גם שם', opens: 'screen', place: 'context', products: SEO, caps: [] },
  // GX-08 (README part 177): a subscriber with no Google listing yet: a short guide, and the details by hand meanwhile
  {
    id: 'home.nocard', tab: 'home', label: 'אין לכם כרטיס בגוגל?', desc: 'איך פותחים אחד, ומה אפשר לעשות כבר היום', opens: 'sheet', place: 'context', products: SEO, caps: ['GX-08'],
    help: 'גוגל דורשת שבעלי העסק יפתחו את הכרטיס ויאמתו אותו בעצמם, וזה יכול לקחת כמה ימים. בינתיים אפשר לכתוב כאן את פרטי העסק, ו-Pagey ייצור את האתר כבר עכשיו.',
  },
  { id: 'home.manual', tab: 'home', label: 'כתיבת פרטי העסק ידנית', desc: 'שם, טלפון, שירותים ושעות. מהם Pagey יוצר את האתר', opens: 'sheet', place: 'context', products: SEO, caps: ['GX-08', 'V4-05'] },
  { id: 'home.ctx.rating', tab: 'home', label: 'דירוג Pagey', desc: 'פעם אחת, אם תרצו', opens: 'inline', place: 'context', products: BOTH, caps: ['P67'] },

  // ── האתר שלי ────────────────────────────────────────────────────────────────────────
  { id: 'site.header', tab: 'site', label: 'האתר שלכם', desc: 'סטטוס, צפיות ולחיצות', opens: 'inline', place: 'header', products: BOTH, caps: ['P52'] },
  { id: 'site.list', tab: 'site', label: 'האתרים שלכם', desc: 'כל אתר פותח את אותה רשימת פעולות', opens: 'screen', place: 'header', products: BOTH, caps: [] },
  { id: 'site.edit', tab: 'site', label: 'עריכה ישר על האתר', desc: 'השינויים נשמרים רק כשתלחצו "שמירת השינויים"', opens: 'editor', place: 'header', products: BOTH, caps: ['P36'] },
  { id: 'site.view', tab: 'site', label: 'צפייה באתר', desc: 'כך לקוחות רואים את האתר שלכם עכשיו', opens: 'external', place: 'header', products: BOTH, caps: [] },
  { id: 'site.share', tab: 'site', label: 'שיתוף האתר', desc: 'שליחת הקישור בוואטסאפ, באינסטגרם או בכל מקום', opens: 'sheet', place: 'header', products: BOTH, caps: ['P51'] },
  { id: 'site.ctx.publish', tab: 'site', label: 'פרסום האתר', desc: 'האתר נפתח ללקוחות', opens: 'action', place: 'context', products: BOTH, ownerOnly: true, caps: ['P34'] },
  {
    id: 'site.ctx.create', tab: 'site', label: 'יצירת האתר שלי', desc: 'Pagey כותב אותו מפרטי העסק, בערך דקה. עוד לא יפורסם', opens: 'action', place: 'context', products: BOTH, caps: ['P33', 'GX-19'],
    help: 'האתר כלול במנוי. Pagey כותב אותו מהפרטים שאישרתם, ואתם קוראים ומתקנים לפני שהוא נפתח ללקוחות. שום דבר לא מתפרסם ואין חיוב עד שתלחצו "פרסום".',
  },
  {
    id: 'site.ctx.renew', tab: 'site', label: 'חידוש האתר לשנה', desc: 'האתר נשאר פתוח ללקוחות עוד שנה. תשלום חד-פעמי', opens: 'action', place: 'context', products: PAGES, ownerOnly: true, caps: ['P49'],
    help: 'חידוש הוא תשלום חד-פעמי, בלי חיוב אוטומטי. אם לא תחדשו, האתר יוסתר מלקוחות, והתוכן והפניות יישמרו 12 חודשים.',
  },
  { id: 'site.ctx.frozen', tab: 'site', label: 'חידוש המנוי', desc: 'האתר מוסתר כי המנוי לא פעיל. התוכן שמור', opens: 'screen', place: 'context', products: SEO, ownerOnly: true, caps: [] },
  { id: 'site.ctx.draftclock', tab: 'site', label: 'עוד לא פורסם', desc: 'אם לא יהיה בו שינוי. "להשאיר", או כל שמירה בעריכה, מתחילים את הספירה מחדש', opens: 'action', place: 'context', products: BOTH, caps: ['GX-06'] },
  { id: 'site.colors', tab: 'site', label: 'צבעים', desc: 'ערכות מוכנות, או צבע לפי הלוגו', opens: 'sheet', place: 'main', products: BOTH, caps: ['P38'] },
  {
    id: 'site.hero', tab: 'site', label: 'תמונה ראשית', desc: 'העלאה מהטלפון, חיתוך, או ש-Pagey יכין תמונה', opens: 'editor', place: 'main', products: BOTH, caps: ['P41'],
    help: `עלות: תמונה ש-Pagey מכין עולה ${COST.heroImage}. העלאה של תמונה שלכם וחיתוך שלה הם בחינם.`,
  },
  { id: 'site.services', tab: 'site', label: 'שירותים באתר', desc: 'הוספה, הסרה וסדר, וניסוח טוב יותר', opens: 'sheet', place: 'main', products: BOTH, caps: [] },
  {
    id: 'site.texts', tab: 'site', label: 'טקסטים', desc: 'כותרות, אודות ושאלות נפוצות. לוחצים על טקסט ומשנים', opens: 'sheet', place: 'main', products: BOTH, caps: ['P36', 'P40'],
    help: `ניסוח חדש לכותרת עולה ${COST.headline}. ניסוח מחדש של כל האתר עולה ${COST.fullRewrite}: כל הטקסטים מוחלפים, ותמונות, צבעים ופרטי קשר נשארים.`,
  },
  { id: 'site.gallery', tab: 'site', label: 'תמונות וגלריה', desc: 'הוספה, הסרה, ותמונות מהכרטיס בגוגל', opens: 'editor', place: 'main', products: BOTH, caps: ['P18'] },
  {
    id: 'site.contact', tab: 'site', label: 'פרטי קשר והכפתור הראשי', desc: 'טלפון, וואטסאפ, מייל, ולאן מוביל הכפתור הגדול', opens: 'sheet', place: 'main', products: BOTH, caps: ['P39'],
    help: 'הכפתור הגדול בראש האתר. רוב העסקים בוחרים וואטסאפ או שיחה. את הטקסט שעל הכפתור משנים בלחיצה עליו באתר.', helpName: 'הכפתור הראשי',
  },
  { id: 'site.logo', tab: 'site', label: 'החלפת הלוגו', desc: 'מופיע בראש האתר. עדיף קובץ עם רקע שקוף', opens: 'editor', place: 'more', group: 'עיצוב ותוכן', products: BOTH, caps: ['P37'] },
  { id: 'site.faq', tab: 'site', label: 'שאלות נפוצות', desc: 'הוספה, הסרה ועריכה של שאלות ותשובות', opens: 'editor', place: 'more', group: 'עיצוב ותוכן', products: BOTH, caps: [] },
  { id: 'site.sections', tab: 'site', label: 'הסתרת חלקים באתר', desc: 'למשל ביקורות או המלצות. אפשר להחזיר בכל רגע', opens: 'editor', place: 'more', group: 'עיצוב ותוכן', products: BOTH, caps: ['P45'] },
  {
    id: 'site.category', tab: 'site', label: 'סוג העסק באתר', desc: 'משנה את סדר החלקים לפי התחום', opens: 'editor', place: 'more', group: 'עיצוב ותוכן', products: BOTH, caps: ['P42'],
    help: 'הסוג קובע אילו חלקים יש באתר ובאיזה סדר (למשל "לפני ואחרי" לקליניקה). הטקסטים נשארים, ואפשר לנסח אותם מחדש בקרדיטים.',
  },
  {
    id: 'site.languages', tab: 'site', label: 'האתר בשפות נוספות', desc: 'אנגלית, רוסית, ערבית, צרפתית. לכל שפה כתובת משלה', opens: 'editor', place: 'more', group: 'עיצוב ותוכן', products: BOTH, caps: ['P43', 'GX-18'],
    help: 'Pagey מתרגם את כל האתר בלחיצה. כל שפה מחכה לאישור שלכם לפני שהיא מוצגת ללקוחות. פרטי הקשר זהים בכל השפות.',
  },
  {
    id: 'site.refresh', tab: 'site', label: 'עדכון האתר לפי פרטי העסק', desc: 'Pagey כותב מחדש טקסטים שהשתנו, ואתם בוחרים', opens: 'action', place: 'more', group: 'עיצוב ותוכן', products: BOTH, caps: ['P44'],
    help: 'Pagey קורא שוב את פרטי העסק וכותב מחדש רק את הטקסטים. לפני שמשהו משתנה תראו מה יוחלף. תמונות, צבעים ופרטי קשר לא משתנים.',
  },
  {
    id: 'site.phrases', tab: 'site', label: 'עמודים לחיפושים בגוגל', desc: 'עמוד קצר לשירות באזור, למשל "פתיחת סתימות בנס ציונה"', opens: 'sheet', place: 'more', group: 'חשיפה בגוגל', products: SEO, caps: ['P46', 'GX-15'],
    help: 'כל עמוד כזה עונה על חיפוש של שירות אחד באזור אחד. Pagey מציע רק כמה, כי עמודים שחוזרים על עצמם מזיקים בגוגל. שירות או אזור חדש בפרטי העסק פותח הצעות נוספות.',
  },
  {
    id: 'site.external', tab: 'site', label: 'יש לכם אתר נוסף? ספירת פניות ממנו', desc: 'שורת קוד אחת סופרת שם לחיצות על טלפון ווואטסאפ', opens: 'screen', place: 'more', group: 'חשיפה בגוגל', products: SEO, caps: ['P48'],
    help: 'הקוד סופר רק לחיצות על טלפון, וואטסאפ ומייל באתר האחר שלכם, ולא אוסף פרטים אישיים. בעל האתר או מי שבנה אותו מדביק אותו פעם אחת.',
  },
  { id: 'site.contentkits', tab: 'site', label: 'טקסטים לאתר אחר שלכם', desc: 'ביטויי חיפוש, כותרות ותיאורים מוכנים להעתקה לאתר שלא נבנה ב-Pagey', opens: 'screen', place: 'more', group: 'חשיפה בגוגל', products: SEO, caps: ['P47'] },
  {
    id: 'site.linkbusiness', tab: 'site', label: 'זה האתר של העסק', desc: 'לחבר אתר קיים לכרטיס בגוגל: ביקורות, פרטים ותמונות עוברים לבד', opens: 'sheet', place: 'more', group: 'האתר והחשבון', products: SEO, caps: ['GX-07'],
    help: 'לכל עסק יש אתר אחד שמחובר לכרטיס בגוגל. בו מופיעים הביקורות מגוגל והטלפון והשעות מהכרטיס, ואותו מציעים לכפתור "אתר" בגוגל. אתרים אחרים שלכם לא משתנים.',
  },
  { id: 'site.newsite', tab: 'site', label: 'יצירת אתר נוסף', desc: 'לעסק אחר או לשירות נפרד. נרכש בנפרד', opens: 'external', place: 'more', group: 'האתר והחשבון', products: BOTH, ownerOnly: true, caps: ['P35'] },
  {
    id: 'site.hide', tab: 'site', label: 'הסתרת האתר מלקוחות', desc: 'האתר נשאר שמור, ואפשר להחזיר אותו בלחיצה', opens: 'sheet', place: 'more', group: 'האתר והחשבון', products: BOTH, caps: ['GX-24'],
    help: 'מי שייכנס לאתר יראה "האתר בהפסקה קצרה" עם הטלפון שלכם. זה לא ביטול ולא שינוי בתשלום, והתוכן והפניות נשמרים.',
  },
  { id: 'site.optout', tab: 'site', label: 'לא לחדש את האתר', desc: 'האתר יוסתר בסוף השנה. התוכן נשמר 12 חודשים', opens: 'action', place: 'more', group: 'האתר והחשבון', products: PAGES, ownerOnly: true, caps: ['P49'] },
  { id: 'site.whitelabel', tab: 'site', label: 'הסרת "נוצר ב-Pagey"', desc: 'תשלום חד-פעמי. השורה בתחתית האתר נעלמת', opens: 'screen', place: 'more', group: 'האתר והחשבון', products: PAGES, ownerOnly: true, caps: [] },
  { id: 'site.delete', tab: 'site', label: 'מחיקת האתר', desc: 'מוחק את האתר ואת הפניות שלו. אי אפשר לבטל', opens: 'action', place: 'more', group: 'האתר והחשבון', products: PAGES, caps: ['P50'] },

  // ── גוגל ────────────────────────────────────────────────────────────────────────────
  { id: 'google.header', tab: 'google', label: 'צפייה בכרטיס בגוגל', desc: 'הכרטיס בגוגל, ומתי בדקנו אותו', opens: 'external', place: 'header', products: SEO, caps: [] },
  { id: 'google.ctx.reconnect', tab: 'google', label: 'חיבור הכרטיס בגוגל מחדש', desc: 'בלי חיבור Pagey לא יכול לפרסם ולענות', opens: 'screen', place: 'context', products: SEO, caps: ['P02'] },
  { id: 'google.ctx.changed', tab: 'google', label: 'שונה בגוגל', desc: 'להשאיר את מה שבגוגל, או להחזיר את מה שהיה כאן', opens: 'sheet', place: 'context', products: SEO, caps: ['P10'] },
  { id: 'google.ctx.syncoff', tab: 'google', label: 'השינויים נשמרים כאן', desc: 'בקרוב הם יעברו לגוגל לבד', opens: 'inline', place: 'context', products: SEO, caps: [] },
  { id: 'google.ctx.approve', tab: 'google', label: 'אישור פרטי העסק', desc: 'כ-5 דקות. עד האישור שום דבר לא מתפרסם', opens: 'screen', place: 'context', products: SEO, caps: ['P06'] },
  // GX-08 (README part 177): details typed in by hand, no listing connected yet
  { id: 'google.ctx.manual', tab: 'google', label: 'חיבור הכרטיס בגוגל', desc: 'הפרטים שכתבתם שמורים. אחרי החיבור Pagey יתחיל לפרסם', opens: 'screen', place: 'context', products: SEO, caps: ['GX-08'] },
  { id: 'google.manual.edit', tab: 'google', label: 'עריכת פרטי העסק', desc: 'הפרטים שכתבתם ידנית, עד שהכרטיס בגוגל יחובר', opens: 'sheet', place: 'context', products: SEO, caps: ['GX-08'] },
  {
    id: 'google.nocard', tab: 'google', label: 'פתיחת כרטיס בגוגל', desc: 'מדריך קצר: איך פותחים, ומה לצפות באימות', opens: 'sheet', place: 'context', products: SEO, caps: ['P05'],
    help: 'הכרטיס בגוגל הוא מה שמופיע בחיפוש ובמפות. פותחים אותו בחינם באתר של גוגל, וגוגל מאמתת שהעסק שלכם. האימות לוקח בדרך כלל כמה ימים.',
  },
  { id: 'google.hours', tab: 'google', label: 'שעות פתיחה וחגים', desc: 'שעות קבועות, וימים שבהם סגור או פתוח אחרת', opens: 'sheet', place: 'main', products: SEO, caps: ['P09', 'P11'] },
  { id: 'google.phone', tab: 'google', label: 'טלפון', desc: 'המספר שמופיע בגוגל ובאתר', opens: 'sheet', place: 'main', products: SEO, caps: ['P09'] },
  {
    id: 'google.services', tab: 'google', label: 'שירותים', desc: 'מה אתם עושים. מופיע בגוגל ובאתר', opens: 'sheet', place: 'main', products: SEO, caps: ['P09', 'P12', 'P13', 'GX-22'],
    help: 'Pagey כותב הצעה רק מהפרטים שכבר בכרטיס, בלי להמציא. אפשר לשנות בה כל מילה לפני ההחלפה. עד 3 ניסוחים ביום לכל שדה.', helpName: 'שיפור הניסוח',
  },
  {
    id: 'google.areas', tab: 'google', label: 'אזורי שירות', desc: 'הערים שאליהן אתם מגיעים', opens: 'sheet', place: 'main', products: SEO, caps: ['P09'],
    help: 'גוגל מציגה אתכם למי שמחפש באזורים האלה. כתבו כל אזור כמו שהוא מופיע במפות. כתובת העסק לא משתנה.',
  },
  {
    id: 'google.description', tab: 'google', label: 'תיאור העסק', desc: 'כמה משפטים על מה שאתם עושים ואיפה', opens: 'sheet', place: 'main', products: SEO, caps: ['P09', 'P12'],
    help: 'Pagey כותב הצעה רק מהפרטים שכבר בכרטיס, בלי להמציא. אפשר לשנות בה כל מילה לפני ההחלפה. עד 3 ניסוחים ביום לכל שדה.', helpName: 'שיפור הניסוח',
  },
  { id: 'google.photos', tab: 'google', label: 'תמונות בכרטיס', desc: 'העלאה מהטלפון או מהאתר. גוגל בודקת כל תמונה', opens: 'sheet', place: 'main', products: SEO, caps: ['P15'] },
  {
    id: 'google.posts', tab: 'google', label: 'פוסטים: הפוסט הבא', desc: 'הצצה ושינוי לפני שהוא יוצא. יוצא לבד אם לא תעשו כלום', opens: 'sheet', place: 'main', products: SEO, caps: ['P22'],
    help: 'פוסט מתפרסם לבד 48 שעות אחרי שהוא מופיע כאן, ועד אז אפשר לערוך או לדלג. לא מפרסמים בשבת ובלילה.', helpName: 'פוסט שבועי בגוגל',
  },
  { id: 'google.attributes', tab: 'google', label: 'מה יש אצלכם', desc: 'נגישות, חניה, אמצעי תשלום ועוד', opens: 'sheet', place: 'more', group: 'עוד בכרטיס', products: SEO, caps: ['P09'] },
  {
    id: 'google.categories', tab: 'google', label: 'סוגי עסק נוספים בגוגל', desc: 'קובעים באילו חיפושים אתם מופיעים', opens: 'sheet', place: 'more', group: 'עוד בכרטיס', products: SEO, caps: ['P14', 'GX-20'],
    help: 'הוסיפו רק סוג שמתאר משהו שאתם באמת עושים. סוג לא נכון יכול להזיק לכרטיס. הסוג הראשי לא משתנה מכאן.',
  },
  {
    id: 'google.basics', tab: 'google', label: 'שם, כתובת וסוג העסק הראשי', desc: 'משנים בגוגל עצמה. נראה לכם איך', opens: 'sheet', place: 'more', group: 'עוד בכרטיס', products: SEO, caps: [],
    help: 'גוגל לא מאפשרת לשנות את השם, הכתובת והסוג הראשי דרך Pagey. שינוי כזה עובר אצלם בדיקה. אחרי השינוי לחצו "קריאת הפרטים מגוגל מחדש".',
  },
  {
    id: 'google.newpost', tab: 'google', label: 'פוסט על מבצע או חדשה', desc: 'כותבים בשורה מה חדש, ו-Pagey מנסח ומפרסם', opens: 'sheet', place: 'more', group: 'עוד בכרטיס', products: SEO, caps: ['V4-02'],
    help: 'Pagey כותב את הפוסט רק ממה שכתבתם ומפרטי העסק. מבצע, מחיר או תאריך יופיעו רק אם כתבתם אותם. שום דבר לא עולה לפני שתאשרו.', helpName: 'פוסט על מבצע',
  },
  { id: 'google.postdetails', tab: 'google', label: 'פרטים לכתיבת הפוסטים', desc: 'הצעה קבועה ומה מיוחד אצלכם. לא מוצג בגוגל', opens: 'sheet', place: 'more', group: 'עוד בכרטיס', products: SEO, caps: ['P08'] },
  {
    id: 'google.website', tab: 'google', label: 'האתר בכפתור "אתר" בגוגל', desc: 'להציג את האתר מ-Pagey? כן, אוטומטית / לשאול אותי קודם / לא', opens: 'sheet', place: 'more', group: 'האתר והכרטיס', products: SEO, caps: ['P16', 'P09'],
    help: 'אם יש לכם אתר אחר שמופיע היום בגוגל, Pagey לא ידרוס אותו בלי לשאול. "אוטומטית" מוסיף את האתר מ-Pagey רק כשאין אתר בכרטיס.',
  },
  {
    id: 'google.sitephotos', tab: 'google', label: 'תמונות מהאתר לכרטיס', desc: 'להעביר תמונות חדשות? כן, אוטומטית / לשאול אותי קודם / לא', opens: 'sheet', place: 'more', group: 'האתר והכרטיס', products: SEO, caps: ['P17'],
    help: 'גוגל בודקת כל תמונה לפני שהיא מוצגת, וזה יכול לקחת כמה ימים. בכיוון ההפוך, תמונות מהכרטיס מוסיפים לאתר בעריכת האתר.',
  },
  {
    id: 'google.listings', tab: 'google', label: 'העסק גם ב-Waze, Apple ועוד', desc: 'אותם פרטים בכל מקום, מוכנים להעתקה', opens: 'screen', place: 'more', group: 'מעבר לגוגל', products: SEO, caps: ['P21'],
    help: 'כשהשם, הכתובת, הטלפון והשעות זהים בכל האתרים, גוגל סומכת עליהם יותר. כל רישום לוקח כמה דקות, ואנחנו נזכיר לכם לעדכן כשמשהו משתנה.',
  },
  {
    id: 'google.competitors', tab: 'google', label: 'השוואה לעסקים דומים באזור', desc: 'איך הכרטיס שלכם נראה מול המובילים באזור', opens: 'screen', place: 'more', group: 'מעבר לגוגל', products: SEO, caps: ['P20'],
    help: 'הבדיקה משווה את הכרטיס שלכם לעסקים דומים באזור: ביקורות, דירוג, תמונות ופרטים. היא לא מבטיחה מקום בחיפוש.',
  },
  { id: 'google.resync', tab: 'google', label: 'קריאת הפרטים מגוגל מחדש', desc: 'אחרי ששיניתם משהו ישירות בגוגל', opens: 'action', place: 'more', group: 'החיבור', products: SEO, caps: ['P07'] },
  {
    id: 'google.connection', tab: 'google', label: 'החיבור לגוגל', desc: 'חיבור מחדש, החלפת כרטיס או חשבון, וניתוק', opens: 'screen', place: 'more', group: 'החיבור', products: SEO, caps: ['P01', 'P02', 'P03', 'P04', 'GX-12', 'GX-13'],
    help: 'אחרי ניתוק Pagey לא יפרסם פוסטים ולא יענה לביקורות. הפרטים, האתר והפניות נשמרים.', helpName: 'ניתוק הכרטיס בגוגל',
  },
  // inside "החיבור לגוגל" (README part 177): one row per choice, each with what it does
  { id: 'google.conn.reconnect', tab: 'google', label: 'חיבור הכרטיס בגוגל מחדש', desc: 'כשהחיבור פג או בוטל. הפרטים והאתר נשמרים', opens: 'action', place: 'more', group: 'החיבור', products: SEO, caps: [] },
  { id: 'google.conn.switchbiz', tab: 'google', label: 'החלפת הכרטיס', desc: 'כשבחשבון הגוגל יש יותר מעסק אחד', opens: 'sheet', place: 'more', group: 'החיבור', products: SEO, caps: [] },
  {
    id: 'google.conn.switchaccount', tab: 'google', label: 'חיבור עם חשבון גוגל אחר', desc: 'כשהכרטיס מנוהל מחשבון גוגל אחר', opens: 'sheet', place: 'more', group: 'החיבור', products: SEO, caps: [],
    help: 'קודם מנתקים את החשבון הנוכחי, ואז גוגל מבקשת לבחור חשבון. אם תבחרו כרטיס של עסק אחר, תעברו על פרטי העסק ותאשרו אותם שוב לפני שמשהו מתפרסם.',
  },
  {
    id: 'google.conn.disconnect', tab: 'google', label: 'ניתוק הכרטיס בגוגל', desc: 'Pagey יפסיק לפרסם ולענות. הפרטים, האתר והפניות נשמרים', opens: 'sheet', place: 'more', group: 'החיבור', products: SEO, caps: [],
    help: 'אחרי ניתוק Pagey לא יפרסם פוסטים ולא יענה לביקורות, וההרשאה שנתתם לגוגל מבוטלת. אפשר לחבר שוב בכל רגע.', helpName: 'ניתוק הכרטיס בגוגל',
  },
  { id: 'google.offer.what', tab: 'google', label: 'מה כולל הקידום בגוגל', desc: 'פוסטים, תשובות לביקורות והכרטיס בגוגל. מנוי נפרד', opens: 'screen', place: 'main', products: PAGES, caps: [] },
  { id: 'google.offer.audit', tab: 'google', label: 'בדיקה חינמית של הכרטיס בגוגל', desc: 'מה חסר בכרטיס, תוך דקה', opens: 'external', place: 'main', products: PAGES, caps: [] },
  { id: 'google.offer.draft', tab: 'google', label: 'יצירת אתר מהפרטים בגוגל', desc: 'Pagey ממלא שם, טלפון, כתובת ושעות. אתם בודקים', opens: 'inline', place: 'main', products: PAGES, ownerOnly: true, caps: [] },

  // ── ביקורות ─────────────────────────────────────────────────────────────────────────
  {
    id: 'reviews.ctx.catchup', tab: 'reviews', label: 'הכנת תשובות לביקורות ישנות', desc: 'ביקורות מהשנה האחרונה שעוד לא נענו', opens: 'action', place: 'context', products: SEO, caps: ['P25'],
    help: 'Pagey מכין תשובה אישית לכל ביקורת מהשנה האחרונה שלא נענתה. שום דבר לא עולה לגוגל לפני שתאשרו, והתשובות עולות בהדרגה.',
  },
  { id: 'reviews.ctx.bulk', tab: 'reviews', label: 'אישור כל התשובות לביקורות הטובות', desc: 'תשובות מוכנות לביקורות של 4-5 כוכבים. קראו לפני האישור', opens: 'action', place: 'context', products: SEO, caps: [] },
  {
    id: 'reviews.ctx.copyonly', tab: 'reviews', label: 'חיבור הכרטיס בגוגל', desc: 'בינתיים מעתיקים כל תשובה ומדביקים אותה בגוגל', opens: 'screen', place: 'context', products: SEO, caps: [],
    help: 'כשהכרטיס מחובר וגוגל פותחת לנו פרסום, תשובה שתאשרו עולה לגוגל ישר מכאן. עד אז Pagey מכין את התשובה, ואתם מדביקים אותה בכרטיס בגוגל.', helpName: 'העתקה במקום פרסום',
  },
  {
    id: 'reviews.pending', tab: 'reviews', label: 'מחכות לאישור שלכם', desc: 'כל ביקורת עם תשובה מוכנה: אישור · עריכה · בלי תשובה', opens: 'inline', place: 'main', products: SEO, caps: ['P24', 'P32'],
  },
  {
    id: 'reviews.whatsapp', tab: 'reviews', label: 'שליחה בוואטסאפ', desc: 'הודעה מוכנה עם קישור. אפשר גם בקשה אישית ותזכורת', opens: 'sheet', place: 'main', group: 'לקבל עוד ביקורות', products: SEO, caps: ['P26', 'GX-01'],
    help: 'בקשה אחת ותזכורת אחת בלבד, בהפרש של שבוע, כדי לא להציק. ההודעה יוצאת מהוואטסאפ שלכם, לא מ-Pagey.', helpName: 'בקשה אישית ללקוח',
  },
  {
    id: 'reviews.sign', tab: 'reviews', label: 'שלט להדפסה', desc: 'לתלות ליד הקופה או ברכב, עם קוד לסריקה', opens: 'external', place: 'main', group: 'לקבל עוד ביקורות', products: SEO, caps: ['P29'],
    help: 'לקוח סורק את הקוד בטלפון ומגיע ישר לכתיבת ביקורת עליכם בגוגל. יש שלט A4 לדלפק או 4 כרטיסים קטנים לגזירה.',
  },
  { id: 'reviews.copylink', tab: 'reviews', label: 'העתקת הקישור לביקורת', desc: 'להדביק בכל מקום: מייל, אינסטגרם, חשבונית', opens: 'action', place: 'main', group: 'לקבל עוד ביקורות', products: SEO, caps: ['P26'] },
  { id: 'reviews.answered', tab: 'reviews', label: 'ענינו לאחרונה', desc: 'הביקורות שענינו עליהן, ומה ענינו לכל אחת', opens: 'screen', place: 'main', products: SEO, caps: ['V4-04'] },
  {
    id: 'reviews.how', tab: 'reviews', label: 'איך עונים לבד', desc: '4-5 כוכבים: תשובת תודה לבד. 1-3: תמיד מחכות לכם', opens: 'screen', place: 'main', products: SEO, caps: [],
    help: 'תשובה לביקורת של 1-3 כוכבים אף פעם לא מתפרסמת בלי אישור שלכם. תשובת תודה נשלחת גם לביקורות טובות מ-30 הימים האחרונים שלא נענו.', helpName: 'תשובות לביקורות',
  },
  { id: 'reviews.onsite', tab: 'reviews', label: 'הביקורות באתר מ-Pagey', desc: 'מוצגות מ-5 ביקורות ודירוג 4.3. אפשר להסתיר', opens: 'sheet', place: 'more', products: SEO, caps: ['P31'] },
  { id: 'reviews.embed', tab: 'reviews', label: 'הצגת הביקורות באתר אחר שלכם', desc: 'קוד אחד שמציג את הביקורות מגוגל באתר שלכם', opens: 'sheet', place: 'more', products: SEO, caps: ['P30'] },
  { id: 'reviews.requests', tab: 'reviews', label: 'הלקוחות שביקשתם מהם', desc: 'מי קיבל בקשה, מי קיבל תזכורת ומי כתב ביקורת', opens: 'sheet', place: 'more', products: SEO, caps: ['P27'] },
  { id: 'reviews.message', tab: 'reviews', label: 'שינוי נוסח ההודעה ללקוחות', desc: 'הנוסח שנשלח בוואטסאפ עם הקישור לביקורת', opens: 'sheet', place: 'more', products: SEO, caps: [] },
  { id: 'reviews.signature', tab: 'reviews', label: 'איך לחתום על התשובות', desc: 'בשם אדם אחד או בשם צוות, ואיזה שם מופיע בסוף', opens: 'sheet', place: 'more', products: SEO, caps: [] },
  { id: 'reviews.offer', tab: 'reviews', label: 'קבלו עוד ביקורות בגוגל', desc: 'חלק מהקידום בגוגל, מנוי נפרד', opens: 'screen', place: 'main', products: PAGES, caps: [] },

  // ── עוד ─────────────────────────────────────────────────────────────────────────────
  {
    id: 'more.inquiries', tab: 'more', label: 'פניות', desc: 'מי פנה, מתי ואיך לחזור אליהם', opens: 'screen', place: 'main', products: BOTH, caps: ['P54', 'P55', 'P56'],
    help: 'נספרים לקוחות שהתקשרו, שלחו וואטסאפ או מילאו טופס דרך האתר או הכרטיס בגוגל. הוראות הגעה לא נספרות כפנייה. נתוני גוגל מגיעים באיחור של כיומיים.', helpName: 'מה נספר כפנייה',
  },
  { id: 'more.automation', tab: 'more', label: 'מה Pagey עושה לבד', desc: 'פוסטים, תשובות לביקורות, האתר בגוגל', opens: 'screen', place: 'main', products: SEO, caps: ['P23'] },
  { id: 'more.activity', tab: 'more', label: 'מה עשיתי בשבילכם', desc: 'כל פעולה, מהחדשה לישנה, כולל פוסטים שפורסמו', opens: 'screen', place: 'main', products: SEO, caps: ['P19', 'GX-21'] },
  { id: 'more.settings', tab: 'more', label: 'הגדרות וחיוב', desc: 'מנוי, תשלום, סיסמה, תצוגה גדולה', opens: 'screen', place: 'main', products: BOTH, caps: ['P57', 'P58', 'P59', 'P63', 'P64'] },
  { id: 'more.credits', tab: 'more', label: 'יתרה ורכישות', desc: 'חבילת אתרים, קרדיטים והסרת "נוצר ב-Pagey"', opens: 'screen', place: 'main', products: PAGES, ownerOnly: true, caps: ['P60'],
    help: 'קרדיטים משמשים לשינויים ש-Pagey עושה בשבילכם: כתיבה מחדש של טקסטים ויצירת תמונות. כל פעולה מציינת מראש כמה קרדיטים היא עולה.', helpName: 'קרדיטים',
  },
  {
    id: 'more.team', tab: 'more', label: 'צוות', desc: 'מי עוד מנהל איתכם את החשבון', opens: 'screen', place: 'main', products: BOTH, caps: ['P62', 'GX-17'],
    help: 'מי שתזמינו יוכל לנהל את הביקורות, הכרטיס בגוגל והאתר. הוא לא יראה חיוב ותשלומים, ולא יוכל למחוק, לפרסם בתשלום או לנתק את גוגל.', helpName: 'הזמנת עובד לחשבון',
  },
  { id: 'more.help', tab: 'more', label: 'עזרה', desc: 'איך זה עובד, וואטסאפ אלינו, שליחת הערה', opens: 'screen', place: 'main', products: BOTH, caps: ['P66', 'GX-23'] },
  // inside "מה Pagey עושה לבד" (README part 177)
  {
    id: 'more.auto.pause', tab: 'more', label: 'הפסקה זמנית של Pagey', desc: 'למשל בחופשה. שום דבר לא מתפרסם לבד עד שתחזירו', opens: 'inline', place: 'context', products: SEO, caps: ['V4-01'],
    help: 'בזמן ההפסקה Pagey ממשיך להכין פוסטים ותשובות, והם מחכים לכם. שום דבר לא עולה לגוגל לבד: לא פוסט, לא תשובת תודה ולא תשובות שאישרתם. "פרסום עכשיו" שלכם עדיין עובד.',
  },
  {
    id: 'more.auto.posts', tab: 'more', label: 'פוסט שבועי בגוגל', desc: 'יוצא לבד אחרי 48 שעות / רק אחרי שתאשרו / בלי פוסטים', opens: 'inline', place: 'context', products: SEO, caps: [],
    help: 'פוסט מתפרסם לבד 48 שעות אחרי שהוא מופיע כאן, ועד אז אפשר לערוך או לדלג. לא מפרסמים בשבת ובלילה.',
  },
  {
    id: 'more.auto.replies', tab: 'more', label: 'תשובות לביקורות', desc: 'עונים לבד ל-4-5 כוכבים / כל תשובה מחכה לכם / בלי תשובות', opens: 'inline', place: 'context', products: SEO, caps: [],
    help: 'תשובה לביקורת של 1-3 כוכבים אף פעם לא מתפרסמת בלי אישור שלכם. תשובת תודה נשלחת גם לביקורות טובות מ-30 הימים האחרונים שלא נענו.',
  },
  { id: 'more.receipts', tab: 'more', label: 'קבלות וחשבוניות', desc: 'בקרוב: כל הקבלות במקום אחד. בינתיים הן מגיעות במייל', opens: 'screen', place: 'context', products: BOTH, ownerOnly: true, caps: ['V4-03'] },
  { id: 'more.loginemail', tab: 'more', label: 'שינוי המייל לכניסה', desc: 'בקרוב. בינתיים כתבו לנו בוואטסאפ ונחליף בשבילכם', opens: 'screen', place: 'context', products: BOTH, ownerOnly: true, caps: [] },
  { id: 'more.referral', tab: 'more', label: 'הזמנת חברים ל-Pagey', desc: 'על כל חבר שמפרסם אתר תקבלו קרדיטים', opens: 'sheet', place: 'more', products: PAGES, ownerOnly: true, caps: ['P61'] },
  { id: 'more.whatpromotes', tab: 'more', label: 'מה עוזר לעסק להופיע בגוגל', desc: 'הסבר קצר, בלי מילים טכניות', opens: 'sheet', place: 'more', products: SEO, caps: [] },
  { id: 'more.switch', tab: 'more', label: 'החלפת חשבון', desc: 'לחשבון אחר שנתנו לכם גישה אליו', opens: 'sheet', place: 'more', products: BOTH, caps: [] },
  { id: 'more.logout', tab: 'more', label: 'יציאה מהחשבון', desc: 'אפשר להיכנס שוב בכל רגע', opens: 'action', place: 'more', products: BOTH, caps: [] },
  { id: 'more.emails', tab: 'more', label: 'מיילים שתקבלו', desc: 'התראות ותזכורות', opens: 'sheet', place: 'more', products: BOTH, caps: ['P65', 'GX-02', 'GX-16'] },
];

const BY_ID = new Map(ROWS.map((r) => [r.id, r]));

/** One row's words by id. Throws on a typo, so a renamed row fails the build's tests, not the customer. */
export function row(id: string): RowDef {
  const r = BY_ID.get(id);
  if (!r) throw new Error(`v4: unknown row ${id}`);
  return r;
}

/** Does this account see the row? */
export function shows(r: RowDef, product: Product, member: boolean): boolean {
  if (r.planned) return false;
  if (!r.products.includes(product)) return false;
  if (member && r.ownerOnly) return false;
  return true;
}

/** The "?" bubble's accessible name (approved rule: "הסבר על …"). */
export const helpLabel = (r: RowDef) => `הסבר על ${r.helpName ?? r.label}`;
