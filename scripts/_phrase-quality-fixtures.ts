// Fixtures for the search-page quality checks (README part 178): three businesses, and a fake model that
// answers the way a real model often does when nobody stops it: correct, fluent and generic. Used by
// scripts/test-phrase-quality.ts and by the before/after report. No network.
import { emptyCard, type TruthCard, type TruthHours, type TruthService, type Day } from '../src/services/businessTruth';

const svc = (name: string, description = ''): TruthService => ({ name, description, source: 'customer' });
const days = (list: Day[], open: string, close: string): TruthHours[] => list.map((day) => ({ day, open, close }));

/** An eyebrow studio in ראשון לציון: two sub-services with real details, two with a name only. */
export const BROWS: TruthCard = {
  ...emptyCard(),
  name: 'סטודיו ליאת לגבות', category: 'מעצבת גבות', city: 'ראשון לציון', areas: ['ראשון לציון', 'נס ציונה'],
  address: 'רחוב הרצל 40, ראשון לציון', phone: '0521234567',
  services: [
    svc('עיצוב גבות', 'עיצוב בחוט או בשעווה לפי סוג השיער'),
    svc('למינציה לגבות', 'הרמה וסידור של שערות הגבה בכיוון אחיד, כולל צביעה עדינה. הטיפול נמשך כ-45 דקות והתוצאה מחזיקה 6-8 שבועות. 24 שעות אחרי הטיפול לא מרטיבים את הגבות.'),
    svc('מיקרובליידינג', 'מילוי גבות דלילות בפיגמנט בשיטת שערה-שערה, כולל פגישת ייעוץ וטיפול חיזוק אחרי חודש. מחיר: 1,200 ₪ כולל החיזוק.'),
    svc('צביעת גבות בחינה'),
  ],
  description: 'סטודיו לגבות בראשון לציון, בקומה השנייה מעל בית הקפה. יש חניה כחולה-לבנה ברחוב.',
  notes: 'מגיעות אלינו גם כלות לפני החתונה.',
  hours: [...days(['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'], '09:00', '20:00'), ...days(['FRIDAY'], '08:00', '13:00')],
};

/** A dental clinic in רחובות: evening hours, a children's service, no price list. */
export const DENTAL: TruthCard = {
  ...emptyCard(),
  name: 'מרפאת שיניים ד"ר לוי', category: 'רופא שיניים', city: 'רחובות', areas: ['רחובות'],
  address: 'רחוב הרצל 120, רחובות', phone: '089123456',
  services: [
    svc('רפואת שיניים כללית', 'בדיקות תקופתיות, ניקוי אבנית וסתימות'),
    svc('השתלות שיניים', 'השתלה בשלב אחד או בשני שלבים לפי מצב העצם, כולל צילום CT לפני התכנון. תכנית הטיפול נבנית בפגישת ייעוץ.'),
    svc('הלבנת שיניים', 'הלבנה במרפאה בעזרת ג\'ל ואור, או ערכה ביתית עם תבניות שמותאמות אישית לשיניים.'),
    svc('טיפול שורש'),
    svc('רפואת שיניים לילדים', 'טיפולים לילדים מגיל 3 בחדר נפרד, עם הסבר רגוע לפני כל שלב.'),
  ],
  description: 'מרפאת שיניים במרכז רחובות. המרפאה בקומת הקרקע ונגישה לעגלות ולכיסאות גלגלים.',
  hours: days(['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'], '08:00', '21:00'),
};

/** A plumber in נס ציונה: urgent calls are a fact, two neighbourhoods are named, two services are a name only. */
export const PLUMBER: TruthCard = {
  ...emptyCard(),
  name: 'אבי אינסטלציה', category: 'אינסטלטור', city: 'נס ציונה', areas: ['נס ציונה', 'רחובות'],
  phone: '0547654321',
  services: [
    svc('אינסטלציה', 'כל עבודות האינסטלציה בבית'),
    svc('פתיחת סתימות', 'פתיחת סתימות בכיורים, באסלות ובקווי ניקוז עם קפיץ חשמלי ומכונת לחץ מים. זמינים לקריאות דחופות גם בלילה.'),
    svc('איתור נזילות', 'איתור נזילות סמויות במצלמה תרמית ובמכשיר אקוסטי, בלי לשבור קירות מיותרים. בסוף מקבלים דו"ח עם תמונות.'),
    svc('החלפת דוד שמש'),
    svc('החלפת ברזים'),
  ],
  description: 'אינסטלטור בנס ציונה. עובד בכל העיר, גם בשכונת נווה כרמית ובשכונת גני איריס.',
  notes: 'ביקור ואבחון: 250 ₪. קריאה דחופה בלילה בתוספת תשלום.',
  hours: days(['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY'], '07:00', '22:00'),
};

/** The main page of each business, as the page writer made it: the sibling and main-page text the checks compare with. */
export const MAIN_PAGES: Record<string, Record<string, any>> = {
  brows: {
    hero: { title: 'סטודיו ליאת לגבות בראשון לציון', subtitle: 'עיצוב גבות, למינציה ומיקרובליידינג', primary_cta_text: 'קבעו תור בוואטסאפ' },
    about: { heading: 'על הסטודיו', content: 'סטודיו ליאת לגבות נמצא ברחוב הרצל בראשון לציון. עיצוב בחוט או בשעווה לפי סוג השיער, למינציה לגבות ומיקרובליידינג.' },
    services_or_benefits: [{ title: 'למינציה לגבות', description: 'הרמה וסידור של שערות הגבה' }, { title: 'מיקרובליידינג', description: 'מילוי גבות דלילות' }],
    faq: [{ question: 'איפה הסטודיו?', answer: 'ברחוב הרצל 40 בראשון לציון, בקומה השנייה.' }],
  },
  dental: {
    hero: { title: 'מרפאת שיניים ד"ר לוי ברחובות', subtitle: 'בדיקות, השתלות, הלבנה וטיפולים לילדים', primary_cta_text: 'קבעו תור' },
    about: { heading: 'על המרפאה', content: 'מרפאת שיניים במרכז רחובות, בקומת הקרקע. בדיקות תקופתיות, ניקוי אבנית, השתלות והלבנת שיניים.' },
    services_or_benefits: [{ title: 'השתלות שיניים', description: 'בשלב אחד או בשני שלבים' }],
    faq: [{ question: 'עד מתי המרפאה פתוחה?', answer: 'בימים ראשון עד חמישי עד 21:00.' }],
  },
  plumbing: {
    hero: { title: 'אבי אינסטלציה בנס ציונה', subtitle: 'סתימות, נזילות ועבודות אינסטלציה בבית', primary_cta_text: 'התקשרו עכשיו' },
    about: { heading: 'מי אני', content: 'אבי אינסטלציה עובד בכל נס ציונה וגם ברחובות. פתיחת סתימות, איתור נזילות ועבודות אינסטלציה בבית.' },
    services_or_benefits: [{ title: 'פתיחת סתימות', description: 'קפיץ חשמלי ומכונת לחץ מים' }],
    faq: [{ question: 'אתם מגיעים לרחובות?', answer: 'כן, אבי עובד בנס ציונה וברחובות.' }],
  },
};

/** What a model typically writes when asked for a page, before anyone checks it: half filler, half real. */
export const GENERIC_DRAFTS: Record<string, unknown> = {
  brows: {
    heroTitle: 'למינציה לגבות בראשון לציון',
    heroSubtitle: 'שירות מקצועי ואיכותי ברמה הגבוהה ביותר',
    aboutHeading: 'למינציה לגבות אצלנו',
    aboutContent: 'אנו מציעים שירות מקצועי ואיכותי של למינציה לגבות בראשון לציון. הצוות המנוסה שלנו ידאג לשביעות רצונכם המלאה. למינציה לגבות היא הרמה וסידור של שערות הגבה בכיוון אחיד, וכוללת צביעה עדינה. הטיפול נמשך כ-45 דקות והתוצאה מחזיקה 6-8 שבועות. אצלנו תקבלו יחס אישי ושירות אדיב במחירים הטובים ביותר. אל תהססו לפנות אלינו!',
    faq: [
      { question: 'למה לבחור בנו?', answer: 'יש לנו צוות מנוסה ומקצועי שמעניק שירות אדיב ואיכותי.' },
      { question: 'כמה זמן מחזיקה למינציה לגבות?', answer: 'התוצאה מחזיקה 6-8 שבועות.' },
      { question: 'מה עושים אחרי הטיפול?', answer: '24 שעות אחרי הטיפול לא מרטיבים את הגבות.' },
      { question: 'האם התוצאה מובטחת?', answer: 'כן, אנחנו מבטיחים תוצאה מושלמת.' },
      { question: 'מה זה עיצוב גבות?', answer: 'עיצוב הצורה של הגבות.' },
    ],
    ctaText: 'קבעו תור',
    seoTitle: 'למינציה לגבות בראשון לציון | סטודיו ליאת',
    seoDescription: 'למינציה לגבות בראשון לציון: הרמה וסידור של שערות הגבה, כולל צביעה עדינה.',
  },
  dental: {
    heroTitle: 'השתלות שיניים ברחובות',
    heroSubtitle: 'המרפאה המובילה ברחובות להשתלות שיניים',
    aboutHeading: 'השתלות שיניים',
    aboutContent: 'מרפאת שיניים ד"ר לוי היא המרפאה המובילה להשתלות שיניים ברחובות. אנו משתמשים בטכנולוגיה המתקדמת ביותר. ההשתלה נעשית בשלב אחד או בשני שלבים לפי מצב העצם. לפני התכנון מצלמים צילום CT. צוות מקצועי ומנוסה מלווה אתכם לאורך כל הדרך.',
    faq: [
      { question: 'האם ההשתלה כואבת?', answer: 'הצוות המקצועי שלנו דואג לחוויה נעימה וללא כאבים.' },
      { question: 'איך נבנית תכנית הטיפול?', answer: 'בפגישת ייעוץ במרפאה, אחרי צילום CT.' },
      { question: 'כמה זמן לוקחת השתלה?', answer: 'בדרך כלל כשעה וחצי.' },
    ],
    ctaText: 'קבעו פגישת ייעוץ',
    seoTitle: 'השתלות שיניים ברחובות | ד"ר לוי',
    seoDescription: 'השתלות שיניים ברחובות בשלב אחד או בשני שלבים.',
  },
  plumbing: {
    heroTitle: 'פתיחת סתימות דחוף בנס ציונה',
    heroSubtitle: 'אינסטלטור מקצועי ואמין, זמין 24/7',
    aboutHeading: 'פתיחת סתימות',
    aboutContent: 'אבי אינסטלציה מעניק שירותי אינסטלציה מקצועיים ואמינים בנס ציונה. עם ניסיון רב ושירות אדיב, אנחנו מחויבים לשביעות רצון מלאה. אנחנו משתמשים בציוד המתקדם ביותר לפתיחת סתימות.',
    faq: [
      { question: 'אתם זמינים בלילה?', answer: 'אנחנו זמינים 24/7 לכל קריאה.' },
      { question: 'כמה עולה פתיחת סתימה?', answer: 'המחירים שלנו הוגנים ותחרותיים.' },
    ],
    ctaText: 'התקשרו עכשיו',
    seoTitle: 'פתיחת סתימות דחוף בנס ציונה',
    seoDescription: 'פתיחת סתימות דחוף בנס ציונה.',
  },
};

/** The second draft, after the checks sent back what they removed: what a model writes when told to use only the facts. */
export const FIXED_DRAFTS: Record<string, unknown> = {
  dental: {
    heroTitle: 'השתלות שיניים ברחובות',
    heroSubtitle: 'בשלב אחד או בשני שלבים, לפי מצב העצם',
    aboutHeading: 'איך עובדת השתלה אצל ד"ר לוי',
    aboutContent: 'השתלת שיניים במרפאת ד"ר לוי ברחובות נעשית בשלב אחד או בשני שלבים, לפי מצב העצם. לפני התכנון מצלמים צילום CT, ואת תכנית הטיפול בונים יחד בפגישת ייעוץ. המרפאה ברחוב הרצל 120 ברחובות, בקומת הקרקע, ונגישה לעגלות ולכיסאות גלגלים.',
    faq: [
      { question: 'השתלה נעשית בשלב אחד או בשניים?', answer: 'זה תלוי במצב העצם. ד"ר לוי מחליט על כך אחרי צילום CT.' },
      { question: 'מה קורה בפגישת הייעוץ?', answer: 'בונים את תכנית הטיפול, אחרי צילום CT.' },
      { question: 'המרפאה נגישה?', answer: 'כן. המרפאה בקומת הקרקע ונגישה לעגלות ולכיסאות גלגלים.' },
      { question: 'האם ההשתלה כואבת?', answer: 'אנחנו דואגים לחוויה נעימה וללא כאבים.' },
    ],
    ctaText: 'קבעו פגישת ייעוץ',
    seoTitle: 'השתלות שיניים ברחובות | מרפאת ד"ר לוי',
    seoDescription: 'השתלות שיניים ברחובות בשלב אחד או בשני שלבים, עם צילום CT לפני התכנון ופגישת ייעוץ.',
  },
  plumbing: {
    heroTitle: 'פתיחת סתימות דחוף בנס ציונה',
    heroSubtitle: 'קריאות דחופות גם בלילה, בכל נס ציונה',
    aboutHeading: 'סתימה בכיור, באסלה או בקו הניקוז',
    aboutContent: 'אבי אינסטלציה פותח סתימות בכיורים, באסלות ובקווי ניקוז בנס ציונה, עם קפיץ חשמלי ומכונת לחץ מים. אפשר להתקשר גם בלילה: אבי זמין לקריאות דחופות. קריאה דחופה בלילה היא בתוספת תשלום, וביקור ואבחון עולים 250 ₪. אבי עובד בכל נס ציונה, גם בנווה כרמית ובגני איריס.',
    faq: [
      { question: 'אפשר להזמין פתיחת סתימה בלילה?', answer: 'כן. אבי זמין לקריאות דחופות גם בלילה, בתוספת תשלום.' },
      { question: 'באיזה ציוד פותחים את הסתימה?', answer: 'בקפיץ חשמלי ובמכונת לחץ מים, לפי סוג הסתימה.' },
      { question: 'כמה עולה הגעה?', answer: 'ביקור ואבחון עולים 250 ₪.' },
      { question: 'אתם מגיעים לנווה כרמית?', answer: 'כן, אבי עובד בכל נס ציונה, גם בנווה כרמית ובגני איריס.' },
    ],
    ctaText: 'התקשרו לאבי',
    seoTitle: 'פתיחת סתימות דחוף בנס ציונה | אבי אינסטלציה',
    seoDescription: 'סתימה בכיור, באסלה או בקו ניקוז בנס ציונה? קפיץ חשמלי ומכונת לחץ מים, גם בלילה.',
  },
};
