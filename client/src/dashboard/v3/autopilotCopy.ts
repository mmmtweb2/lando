// The words of the automatic product's screens (docs/mvp-plan.md, part B): the business card, what
// we did, the next post and the automation choices. Same pattern as copy.ts: text only, no logic.
// Fair promotion: no ranking promise and no promised results. The Google listing is always
// "כרטיס העסק שלכם בגוגל". Second person plural, short sentences.

import type { ActivityKind, PostsMode, RepliesMode } from './autopilot/types';

export const GENERIC_ERROR = 'משהו השתבש. נסו שוב.';
export const SAMPLE_NOTE = 'תצוגה לדוגמה. הנתונים כאן אינם של עסק אמיתי, ושום דבר לא נשמר.';
export const RETRY = 'ניסיון חוזר';
export const BACK_HOME = 'חזרה לבית';
export const NO_NEED = 'אין צורך להתערב';

/** The business card as a task, in the three fixed parts. */
export const CARD = {
  kicker: 'פרטי העסק',
  title: 'פרטי העסק שלכם',
  hint: 'מהפרטים האלה Pagey כותב את הפוסטים, את התשובות לביקורות ואת האתר.',
  rowTitle: 'אשרו את פרטי העסק כדי שנתחיל לעבוד',
  what: 'לוודא שפרטי העסק נכונים ומלאים. אנחנו כותבים רק מה שמופיע בהם.',
  how: 'קראנו את הפרטים מכרטיס העסק שלכם בגוגל ובדקנו מה מלא ומה חסר.',
  howApproved: 'קראנו את הפרטים מכרטיס העסק שלכם בגוגל ואתם אישרתם אותם. מהם אנחנו כותבים.',
  howBefore: 'קוראים את הפרטים מכרטיס העסק שלכם בגוגל ובודקים מה מלא ומה חסר.',
  you: 'לעבור על הפרטים, להשלים מה שחסר, ולאשר פעם אחת.',
  youDone: 'אין צורך. אפשר לעדכן את הפרטים בכל רגע.',
  minutes: 5,
  cta: 'אישור פרטי העסק',
  syncing: 'קוראים את הפרטים מכרטיס העסק שלכם בגוגל',
  syncingSub: 'זה לוקח כמה שניות.',
  connectTitle: 'קודם מחברים את כרטיס העסק שלכם בגוגל',
  connectBody: 'אחרי החיבור נקרא את פרטי העסק ונציג אותם כאן לאישור שלכם.',
  connectOff: 'החיבור לכרטיס העסק שלכם בגוגל עדיין לא נפתח בחשבון. נעדכן אתכם כשיהיה אפשר להתחבר.',
  notReady: 'החלק הזה עדיין לא הופעל בחשבון שלכם. נעדכן אתכם כשהוא ייפתח.',
  loadError: 'לא הצלחנו לטעון את פרטי העסק.',
  readinessTitle: 'מה מלא ומה חסר',
  readinessCount: (done: number, total: number) => `${done} מתוך ${total} מלאים`,
  required: 'חובה כדי להתחיל',
  state: { ok: 'מלא', weak: 'כדאי להרחיב', missing: 'חסר' },
  googleTitle: 'כפי שמופיע בגוגל',
  googleNote: 'שם, כתובת וקטגוריה משנים בגוגל עצמה, לא כאן.',
  name: 'שם העסק', address: 'כתובת', category: 'קטגוריה', empty: 'לא מופיע בכרטיס',
  editTitle: 'פרטים שאפשר להשלים כאן',
  phone: 'טלפון', website: 'אתר או דף נחיתה', websiteHint: 'כתובת מלאה שמתחילה ב-https://. אין לכם אתר? אפשר להשאיר ריק: דף הנחיתה שכלול במנוי ייבנה אחרי האישור, ונציע להוסיף את הכתובת שלו לכרטיס.',
  description: 'תיאור העסק', descriptionHint: 'מה אתם עושים, למי, ואיפה. במילים שלכם.',
  postOffer: 'הצעה קבועה לפוסטים (לא חובה)',
  postOfferHint: 'משפט קצר שאתם באמת נותנים לכל לקוח, למשל "בדיקה ראשונה ללא עלות". בערך פעם בשלושה שבועות הפוסט יזמין לפנות עכשיו, ורק עם ההצעה הזו. בלי הצעה, הפוסט יזמין לקבוע תור או להתקשר לייעוץ. בלי קישורים ובלי מספרי טלפון.',
  postOfferBad: 'עד 80 תווים, בלי קישורים ובלי מספרי טלפון.',
  notes: 'מה מיוחד אצלכם', notesHint: 'כמה משפטים משלכם: ניסיון, שיטת עבודה, מה לקוחות אומרים. הטקסט לא מתפרסם כמו שהוא.',
  services: 'שירותים', servicesHint: 'עד 20 שירותים. שם קצר, ואפשר להוסיף הסבר.',
  serviceName: 'שם השירות', serviceDesc: 'הסבר קצר (לא חובה)', addService: 'הוספת שירות', removeService: 'הסרת השירות',
  noServices: 'עוד אין שירותים ברשימה.',
  areas: 'אזורי שירות', areasHint: 'עד 10 יישובים או אזורים שאתם מגיעים אליהם.', areaNew: 'יישוב או אזור להוספה', addArea: 'הוספה', removeArea: 'הסרת',
  noAreas: 'עוד אין אזורים ברשימה.',
  hours: 'שעות פעילות', hoursNote: 'על השעות האלה אנחנו כותבים בפוסטים ובדף הנחיתה. את השעות שמוצגות בגוגל עצמה משנים בגוגל.', noHours: 'לא מצאנו שעות פעילות בכרטיס.',
  hoursHint: 'סמנו ״סגור״ ביום שבו אתם לא עובדים. ליום עם הפסקה באמצע אפשר להוסיף טווח שני.',
  hoursClosed: 'סגור', hoursFrom: 'משעה', hoursTo: 'עד שעה',
  hoursDay: (day: string) => `יום ${day}`,
  hoursAdd: 'הוספת טווח שני', hoursAddLabel: (day: string) => `הוספת טווח שני ליום ${day}`,
  hoursRemove: 'הסרת הטווח השני', hoursRemoveLabel: (day: string) => `הסרת הטווח השני של יום ${day}`,
  hoursRange: (n: number) => (n === 0 ? 'טווח ראשון' : 'טווח שני'),
  hoursErrMissing: 'חסרה שעת פתיחה או שעת סגירה.',
  hoursErrOrder: 'שעת הסגירה צריכה להיות אחרי שעת הפתיחה.',
  hoursErrOverlap: 'הטווח השני צריך להתחיל אחרי שהראשון נגמר.',
  hoursErrSave: 'יש טעות בשעות הפעילות. תקנו אותה ושמרו שוב.',
  save: 'שמירת השינויים', saving: 'שומרים…', saved: 'השינויים נשמרו.',
  sync: 'קראו שוב מגוגל', syncDone: 'הפרטים נקראו שוב מגוגל.',
  approve: 'הפרטים נכונים, תתחילו לעבוד', approving: 'מאשרים…',
  notReadyWhy: 'אי אפשר לאשר עדיין. חסרים פרטי חובה:',
  consentLead: 'הלחיצה היא גם ההסכמה שלכם לפרסום אוטומטי. זה מה שמתחיל:',
  consent: [
    'פוסט שבועי בכרטיס העסק שלכם בגוגל. הוא מתפרסם לבד 48 שעות אחרי שאפשר לקרוא אותו כאן.',
    'תשובת תודה מאיתנו לביקורות של 4-5 כוכבים, גם לכאלה מ-30 הימים האחרונים שעוד לא נענו.',
    'תשובה לביקורת של 1-3 כוכבים תמיד מחכה לכם.',
  ],
  consentEnd: 'לא מפרסמים בשבת ובלילה. את הכול אפשר לשנות ב',
  consentLink: 'הגדרות הפרסום',
  /** the short consent of the approval step: three lines, the rest behind "פירוט" */
  consentShortLead: 'באישור אתם מסכימים שנפרסם בשמכם:',
  consentShort: [
    'פוסט שבועי בכרטיס העסק שלכם בגוגל, 48 שעות אחרי שהוא מופיע כאן.',
    'תשובת תודה לביקורות של 4-5 כוכבים.',
    'תשובה לביקורת של 1-3 כוכבים תמיד מחכה לאישור שלכם.',
  ],
  consentMore: 'פירוט',
  consentMoreLabel: 'פירוט מלא של מה מתפרסם לבד',
  approvedTitle: 'הפרטים אושרו',
  approvedOn: (date: string) => `אישרתם את הפרטים ב-${date}. אפשר לעדכן אותם בכל רגע.`,
  nextTitle: 'מה קורה עכשיו',
  nextLive: [
    'הפוסט הראשון ייכתב בתוך שבוע. תוכלו לקרוא ולערוך אותו כאן 48 שעות לפני שהוא מתפרסם.',
    'לביקורות של 4-5 כוכבים נפרסם תשובת תודה. תשובה לביקורת של 1-3 כוכבים מחכה תמיד לאישור שלכם.',
  ],
  nextNotLive: [
    'הפרסום עצמו יתחיל אחרי שנפעיל אותו בחשבון שלכם. נעדכן אתכם כשזה קורה.',
    'עד אז שום דבר לא מתפרסם. אפשר להמשיך לעדכן את הפרטים ולבחור הגדרות.',
  ],
  toSettings: 'להגדרות הפרסום',
  toProfile: 'החיבור לגוגל ובדיקה מול מתחרים',
};

export const FIRST_LABEL = 'הצעד הראשון';

/** "פרטי העסק" in three steps. */
export const STEPS = {
  label: 'שלבי אישור הפרטים',
  names: ['מה מצאנו', 'השלימו את החסר', 'אישור'],
  foundLead: 'קראנו את הפרטים מכרטיס העסק שלכם בגוגל ובדקנו מה מלא ומה חסר.',
  foundAllOk: 'כל הפרטים מלאים. אפשר לעבור לאישור.',
  okLine: (n: number) => (n === 1 ? 'פרט אחד מלא:' : `${n} פרטים מלאים:`),
  toFix: 'להשלמת החסר',
  toApprove: 'להמשך לאישור',
  fixLead: 'אלה הפרטים שחסרים או דלים. אנחנו כותבים רק ממה שמופיע כאן.',
  fixNone: 'לא חסר כלום. אפשר לעדכן פרטים, או להמשיך לאישור.',
  inGoogle: 'את אלה מעדכנים בגוגל עצמה:',
  inGoogleAfter: 'אחרי העדכון לחצו על ״קראו שוב מגוגל״.',
  allFields: 'עריכת כל הפרטים',
  saveNext: 'שמירה והמשך',
  back: 'חזרה',
  approveLead: 'מהפרטים האלה נכתוב את הפוסטים, את התשובות לביקורות ואת הדפים.',
  summary: (services: number, areas: number) => `${services} שירותים, ${areas} אזורי שירות.`,
  unsaved: 'יש שינויים שלא נשמרו. הם יישמרו עם האישור.',
};

export const ACTIVITY = {
  title: 'מה עשיתי בשבילכם',
  hint: 'כל פעולה שלי נרשמת כאן, מהחדשה לישנה, כולל פוסטים שפורסמו.',
  empty: 'עוד אין פעולות ברשימה',
  emptySub: 'כל פוסט שאכתוב ואפרסם, כל תשובה לביקורת וכל דף שאבנה יירשמו כאן, עם תאריך.',
  emptyCta: 'מה מתפרסם לבד',
  error: 'לא הצלחנו לטעון את רשימת הפעולות.',
  more: 'הצגת כל הפעולות', less: 'הצגת האחרונות בלבד',
};

export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  card_synced: 'פרטי העסק', card_approved: 'פרטי העסק',
  post_planned: 'פוסט', post_published: 'פוסט', post_skipped: 'פוסט', post_failed: 'פוסט',
  reply_published: 'ביקורת', reply_drafted: 'ביקורת',
  page_created: 'דף', business_page_set: 'האתר',
  card_field_synced: 'הכרטיס בגוגל',
  photo_added: 'תמונות', photo_removed: 'תמונות', photo_to_page: 'תמונות',
};
export const ACTIVITY_LABEL_OTHER = 'פעולה';

export const POST = {
  title: 'הפוסט הבא',
  what: 'לפרסם פעם בשבוע פוסט קצר בכרטיס העסק שלכם בגוגל, כדי שמי שמגיע לכרטיס יראה עסק פעיל.',
  how: 'כתבנו את הפוסט מפרטי העסק שאישרתם. זה הטקסט:',
  howNone: 'בכל שבוע אנחנו כותבים פוסט מפרטי העסק שאישרתם, ומציגים אותו כאן לפני הפרסום.',
  topic: (t: string) => `הנושא: ${t}`,
  offerTag: 'פוסט עם הזמנה לפנות עכשיו',
  ctaLabel: 'הכפתור בפוסט:',
  ctaCall: 'התקשרו', ctaCallSub: 'מחייג למספר שבכרטיס העסק',
  ctaLearn: 'מידע נוסף', ctaLearnSub: (u: string) => `מוביל אל ${u}`, ctaLearnNoUrl: 'מוביל לאתר שלכם',
  ctaNone: 'בלי כפתור: אין בכרטיס טלפון או אתר.',
  edited: 'ערכתם את הטקסט',
  whenAuto: (when: string) => `יתפרסם ב${when}.`,
  whenSoon: 'יתפרסם בשעות הקרובות.',
  whenApprove: 'מחכה לאישור שלכם. הוא לא יתפרסם עד שתלחצו על ״פרסום הפוסט עכשיו״.',
  whenOff: 'בחרתם לעבוד בלי פוסטים, ולכן הוא לא יתפרסם לבד.',
  whenNotLive: 'הפרסום יתחיל אחרי שנפעיל אותו בחשבון שלכם. בינתיים אפשר לקרוא ולערוך.',
  whenQuota: 'גוגל עדיין לא פתחה לנו את הפרסום. הפוסט שמור, ויתפרסם כשזה יתאפשר.',
  whenFailed: 'לא הצלחנו להעביר את הפוסט לגוגל. הוא שמור, וננסה שוב.',
  whenReconnect: 'הפוסט שמור, ויתפרסם אחרי שתחברו מחדש את כרטיס העסק.',
  chipWorking: 'אנחנו מטפלים בזה',
  youAuto: 'כלום. אם תרצו, אפשר לערוך, לפרסם כבר עכשיו או לדלג השבוע.',
  youApprove: 'לקרוא את הפוסט ולאשר את הפרסום.',
  youNone: 'כלום כרגע.',
  edit: 'עריכת הפוסט', publish: 'פרסום הפוסט עכשיו', skip: 'דילוג על הפוסט השבוע', skipLabel: 'דילוג על הפוסט השבוע',
  showAll: 'הצגת כל הפוסט', showLess: 'הצגה מקוצרת',

  editLabel: 'הטקסט של הפוסט', saveEdit: 'שמירת הפוסט', cancel: 'ביטול',
  savedEdit: 'הטקסט נשמר.', published: 'הפוסט פורסם.', skipped: 'דילגנו על הפוסט של השבוע.',
  noneTitle: 'אין כרגע פוסט שמחכה',
  none: 'הפוסט הבא ייכתב בתחילת השבוע, ויופיע כאן 48 שעות לפני הפרסום.',
  noneOff: 'בחרתם לעבוד בלי פוסטים. אפשר לשנות את זה בהגדרות הפרסום.',
  noneUnapproved: 'הפוסט הראשון ייכתב אחרי שתאשרו את פרטי העסק.',
  error: 'לא הצלחנו לטעון את הפוסטים.',
  history: 'פוסטים שפורסמו',
  historyEmpty: 'עוד לא פורסמו פוסטים.',
  /** redesign phase 2: the empty state, said by Pagey */
  historyEmptySub: 'הפוסט הראשון שאפרסם בכרטיס שלכם בגוגל יופיע כאן.',
  publishedAt: (when: string) => `פורסם ${when}`,
};

export const AUTOMATION = {
  kicker: 'הגדרות',
  title: 'מה Pagey עושה לבד',
  hint: 'אתם קובעים מה Pagey מפרסם לבד ומה מחכה לאישור שלכם.',
  link: 'הגדרות הפרסום',
  linkHint: 'מה מתפרסם לבד ומה מחכה לאישור שלכם.',
  postsLegend: 'פוסט שבועי בכרטיס העסק שלכם בגוגל',
  repliesLegend: 'תשובות לביקורות',
  always: 'תשובה לביקורת של 1-3 כוכבים אף פעם לא מתפרסמת בלי אישור שלכם, בכל אחת מהאפשרויות.',
  saved: 'הבחירה נשמרה.',
  saving: 'שומרים…',
  noConsent: 'הבחירות ייכנסו לפעולה אחרי שתאשרו את פרטי העסק.',
  notLive: 'הפרסום עצמו יתחיל אחרי שנפעיל אותו בחשבון שלכם. הבחירות שלכם נשמרות כבר עכשיו.',
  error: 'לא הצלחנו לטעון את ההגדרות.',
  toCard: 'אישור פרטי העסק',
  detailsTitle: 'עוד כמה דברים שכדאי לדעת',
  details: [
    'פוסט מתפרסם לבד 48 שעות אחרי שאפשר לקרוא אותו כאן. עד אז אפשר לערוך אותו או לדלג.',
    'תשובת תודה נשלחת גם לביקורות של 4-5 כוכבים מ-30 הימים האחרונים שעוד לא נענו.',
    'לא מפרסמים בשבת ובלילה.',
  ],
};

export const POSTS_OPTIONS: { value: PostsMode; label: string; hint: string }[] = [
  { value: 'auto', label: 'מתפרסם לבד אחרי 48 שעות', hint: 'אתם רואים את הפוסט כאן לפני כן, ויכולים לערוך או לדלג.' },
  { value: 'approve', label: 'רק אחרי שתאשרו', hint: 'הפוסט מחכה עד שתאשרו אותו.' },
  { value: 'off', label: 'בלי פוסטים', hint: 'לא נכתוב ולא נפרסם פוסטים.' },
];

export const REPLIES_OPTIONS: { value: RepliesMode; label: string; hint: string }[] = [
  { value: 'auto_positive', label: 'עונים לבד לביקורות של 4-5 כוכבים, והשאר מחכות לאישור שלכם', hint: 'תשובת תודה קצרה מ-Pagey. לביקורות של 1-3 כוכבים אכין תשובה לאישור שלכם.' },
  { value: 'approve', label: 'כל תשובה מחכה לאישור שלכם', hint: 'אכין תשובה לכל ביקורת, ושום דבר לא יתפרסם בלי אישור.' },
  { value: 'off', label: 'בלי תשובות', hint: 'לא נכין ולא נפרסם תשובות לביקורות.' },
];

export const BACK_MORE = 'חזרה ל״עוד״';

/** The home once the product works by itself: what we do first, what the owner may do last. */
export const HOME = {
  heroTitle: 'אנחנו עובדים בשבילכם',
  /** publishing switched off by the owner (redesign phase 2): same banner, not "working" */
  heroPaused: 'Pagey בהפסקה',
  heroPausedSub: 'לא מתפרסם כלום עד שתפעילו מחדש.',
  heroSince: (date: string) => `מאז ${date}`,
  heroNumber: 'פניות החודש',
  heroNumberNone: 'עדיין אין פניות החודש',
  /** the first step, alone on the home until the details are approved */
  firstBody: 'קראנו את הפרטים מכרטיס העסק שלכם בגוגל. עברו עליהם, השלימו מה שחסר ואשרו פעם אחת. מאותו רגע אנחנו כותבים ומפרסמים בשבילכם.',
  firstBodyBefore: 'נקרא את הפרטים מכרטיס העסק שלכם בגוגל. תעברו עליהם, תשלימו מה שחסר ותאשרו פעם אחת. מאותו רגע אנחנו כותבים ומפרסמים בשבילכם.',
  firstTime: 'כ-5 דקות מכם',
  firstNote: 'עד האישור שום דבר לא מתפרסם.',
  resultsTitle: 'מה עשיתי ומה זה הביא',
  resultsDid: 'הפעולות האחרונות שלי',
  resultsGot: 'מה זה הביא',
  resultsAll: 'כל מה ש-Pagey עשה',
  resultsEmpty: 'עוד אין פעולות. הראשונות יופיעו כאן בימים הקרובים.',
  numCalls: 'שיחות', numWhatsapp: 'וואטסאפ', numForms: 'טפסים', numDirections: 'הוראות הגעה', numEmail: 'אימייל',
  /** one period per number (autopilot/numbers.ts): normally everything is the last 30 days */
  hero30: 'פניות ישירות ב-30 יום',
  heroMonth: 'פניות ישירות מתחילת החודש',
  heroGoogle30: 'שיחות מגוגל ב-30 יום',
  /** Google's impressions of the listing: the "how they found you" part of the story */
  heroSeen: (n: number) => `הכרטיס שלכם הוצג ${n.toLocaleString('he-IL')} פעמים בחיפושים ובמפות של גוגל ב-30 הימים האחרונים.`,
  period30: 'ב-30 הימים האחרונים',
  periodMonth: 'מתחילת החודש',
  period30Google: 'מכרטיס העסק שלכם בגוגל, ב-30 הימים האחרונים',
  periodMonthOwn: 'דרך הקישורים שלכם, מתחילת החודש',
  numCallsGoogle: 'שיחות מהכרטיס', numCallsOwn: 'שיחות מהאתר',
  note30Google: 'פניות ישירות הן שיחות, וואטסאפ וטפסים. הוראות הגעה מוצגות בנפרד ולא נספרות כפנייה. שיחות מהכרטיס והוראות הגעה הם נתוני גוגל ומגיעים באיחור של כיומיים; השאר נספר דרך הקישורים שלכם.',
  note30Own: 'נספר דרך הקישורים שלכם.',
  noteMonth: 'נספר דרך הקישורים שלכם, מתחילת החודש.',
  noteSplit: 'אלה שתי תקופות שונות, ולכן המספר הגדול סופר רק את נתוני גוגל. הם מגיעים באיחור של כיומיים.',
  extrasLink: 'עוד דברים שאפשר לעשות',
  refresh: 'טעינת הנתונים מחדש',
  /** README part 174: Google's numbers could not be read (never a silent gap) */
  numbersFailed: 'המספרים מגוגל לא זמינים כרגע. ננסה שוב בכניסה הבאה.',
  /** the business details could not be loaded: the home stays, setup never comes back because of it */
  loadError: 'לא הצלחנו לטעון את הנתונים כרגע. הכל ממשיך לעבוד אצלנו.',
  waitingTitle: 'מה מחכה לכם',
  nothing: 'אין שום דבר שמחכה לכם',
  nothingSub: 'כשנצטרך אתכם, זה יופיע כאן.',
  replies: (n: number) => (n === 1 ? 'תשובה מוכנה לביקורת מחכה לאישור שלכם' : `${n} תשובות מוכנות לביקורות מחכות לאישור שלכם`),
  repliesSub: 'תשובה כזאת לא מתפרסמת בלי אישור שלכם.',
  repliesCta: 'אישור התשובות',
  reconnect: 'החיבור לכרטיס בגוגל נותק',
  reconnectSub: 'עד שתתחברו מחדש אנחנו לא יכולים לפרסם.',
  reconnectCta: 'חיבור הכרטיס בגוגל מחדש',
  post: 'הפוסט של השבוע מחכה לאישור שלכם',
  postSub: 'הוא לא יתפרסם עד שתאשרו.',
  postCta: 'אישור הפוסט',
  leadsTitle: 'פניות החודש מהאתר שלכם',
  leadsWhy: 'סופרים כאן פניות שהגיעו דרך הקישורים שלכם: וואטסאפ, שיחות, טפסים ואימייל.',
  leadsEmpty: 'עדיין אין פניות החודש.',
  extrasTitle: 'עוד דברים שאפשר לעשות',
  extrasHint: 'לא חובה. אנחנו ממשיכים לעבוד גם בלי זה.',
  extrasEmpty: 'אין כרגע פעולות נוספות להציע.',
};

/** "צרו לי דף נחיתה": a landing page written from the business details, always as a draft. */
export const LANDING = {
  title: 'דף נחיתה לעסק',
  what: 'דף אחד שמסביר מה אתם עושים, ונותן ללקוח דרך פשוטה לפנות אליכם.',
  how: 'אנחנו כותבים את הדף מפרטי העסק שלכם. הכתיבה לוקחת בערך דקה.',
  you: 'ללחוץ על הכפתור, ואחר כך לקרוא את הדף.',
  honest: 'הדף נוצר כטיוטה. הוא לא מתפרסם ואין שום חיוב עד שתפרסמו אותו בעצמכם, מהדף עצמו.',
  cta: 'צרו לי דף נחיתה',
  busyCta: 'כותבים את הדף…',
  busy: 'כותבים את הדף שלכם. זה לוקח בערך דקה.',
  busySub: 'אפשר להמשיך לעבוד בדשבורד בינתיים.',
  done: 'הדף מוכן, כטיוטה.',
  doneSub: 'קראו אותו ותקנו מה שצריך. הוא לא באוויר עד שתפרסמו אותו מהדף עצמו.',
  open: 'לפתיחת הטיוטה',
  existing: 'כבר יש לכם דף',
  existingStatus: (s: string) => `מצב הדף: ${s}.`,
  openExisting: 'לדף שלכם',
  status: { draft: 'טיוטה', published: 'באוויר', frozen: 'מוקפא' } as Record<string, string>,
  statusOther: 'לא ידוע',
  newTab: '(נפתח בלשונית חדשה)',
  notReady: 'כדי ליצור דף צריך קודם להשלים את פרטי החובה שלמעלה.',
  sampleLink: 'בתצוגה לדוגמה אין דף אמיתי לפתוח.',
};

/** "הדף והחיפושים שלכם": the landing page that comes with the subscription, and the search-phrase pages. */
export const SITE = {
  title: 'האתר שלי',
  hint: 'האתר של העסק, ועמודים קצרים לחיפושים של שירות ואזור.',
  pageTitle: 'האתר שלכם',
  included: 'כלול במנוי',
  includedLine: 'האתר כלול במנוי הקידום. הפרסום שלו בלי תשלום נוסף.',
  /** GET /api/landing/:id/included said no: the subscription's page is already another page */
  notIncludedLine: 'האתר הכלול במנוי כבר בשימוש באתר אחר. פרסום האתר הזה הוא רכישה רגילה, מהאתר עצמו.',
  includedUnknown: 'לא הצלחנו לבדוק אם האתר הזה כלול במנוי.',
  checking: 'בודקים אם האתר כלול במנוי…',
  draftBodyIncluded: 'קראו אותו ותקנו מה שצריך. כשהוא מוכן, פרסמו אותו מכאן.',
  draftBodyNotIncluded: 'קראו אותו ותקנו מה שצריך. הפרסום שלו נעשה מהאתר עצמו.',
  publish: 'פרסום האתר',
  publishing: 'מפרסמים…',
  publishingNote: 'מפרסמים את האתר. זה לוקח כמה שניות.',
  published: 'האתר פורסם. הוא פתוח ללקוחות בכתובת הזאת:',
  toPage: 'צפייה באתר',
  paymentNote: 'את הרכישה משלימים מהאתר עצמו. מכאן לא מתבצע שום חיוב.',
  samplePublished: 'בתצוגה לדוגמה הכתובת אינה של אתר אמיתי.',
  noneTitle: 'עוד אין לכם אתר',
  noneBody: 'אתר שמסביר מה אתם עושים ונותן ללקוח דרך פשוטה לפנות אליכם. Pagey כותב אותו מפרטי העסק, בערך בדקה.',
  create: 'יצירת האתר שלי',
  needApproval: 'קודם מאשרים את פרטי העסק, כי מהם Pagey כותב את האתר.',
  needDetails: 'כדי ליצור אתר צריך קודם להשלים את פרטי החובה בפרטי העסק.',
  toBusiness: 'השלמת פרטי העסק',
  busyTitle: 'כותבים את האתר שלכם',
  busyBody: 'זה לוקח בערך דקה. אפשר להמשיך לעבוד בינתיים.',
  draftTitle: 'האתר מוכן, ועוד לא פורסם',
  draftBody: 'קראו אותו ותקנו מה שצריך. הוא נפתח ללקוחות כשתפרסמו אותו.',
  openDraft: 'צפייה באתר (עוד לא פורסם)',
  editPage: 'עריכה ישר על האתר',
  liveTitle: 'האתר שלכם פתוח ללקוחות',
  liveBody: 'לקוחות יכולים להגיע אליו מהכרטיס בגוגל ומכל קישור שתשלחו.',
  openLive: 'צפייה באתר',
  frozenTitle: 'האתר מוסתר מלקוחות',
  frozenBody: 'הוא לא מוצג כרגע כי המנוי לא פעיל. התוכן והפניות נשמרו, והאתר חוזר ללקוחות כשהמנוי פעיל שוב.',
  toPlan: 'חידוש המנוי',
  otherTitle: 'יש לכם אתר',
  newTab: '(נפתח בלשונית חדשה)',
  sampleLink: 'בתצוגה לדוגמה אין אתר אמיתי לפתוח.',
  phrasesTitle: 'עמודים לחיפושים בגוגל',
  phrasesWhy: 'כל עמוד כזה עונה על חיפוש של שירות מסוים באזור, למשל ״פתיחת סתימות בנס ציונה״. Pagey מציע רק כמה, כי עמודים שחוזרים על עצמם מזיקים בגוגל.',
  phrasesNoPage: 'העמודים לחיפושים נבנים בתוך האתר שלכם. צרו אותו קודם, והם יוצעו כאן.',
  phrasesError: 'לא הצלחנו לטעון את העמודים לחיפושים.',
  existing: 'העמודים שיש לכם',
  ideas: 'עמודים שאפשר להוסיף',
  left: (n: number) => (n === 1
    ? 'הצענו את הצירוף הכי מתאים. אפשר עוד עמוד אחד.'
    : `הצענו את הצירופים הכי מתאימים. אפשר עד ${n} עמודים נוספים, ונציע עוד כשתוסיפו שירות או אזור.`),
  limit: 'הגעתם למספר העמודים שמתאים לעסק שלכם. הוספת שירותים או אזורים בפרטי העסק פותחת עמודים נוספים.',
  noIdeas: 'אין כרגע עמודים להציע. הוספת שירותים או אזורים בפרטי העסק פותחת הצעות חדשות.',
  // README part 178: a service the owner only named gets no page until they say something about it
  needDetailsTitle: 'צריך עוד פרטים על השירות הזה',
  needDetailsWhy: 'כדי שלכל עמוד יהיה תוכן משלו, ולא עוד עמוד כללי שגוגל מתעלם ממנו, כתבו כמה מילים על השירות: איך הוא נעשה, כמה זמן הוא לוקח ולמי הוא מתאים.',
  addDetails: 'הוספת פרטים על השירות',
  detailsHref: '/dashboard?area=business',
  noPagesYet: 'עוד לא הוספתם עמודים לחיפושים.',
  createPhrase: 'הוספת העמוד',
  creating: 'כותבים…',
  creatingNote: (phrase: string) => `כותבים את העמוד ״${phrase}״. זה לוקח עד חצי דקה.`,
  created: (phrase: string) => `העמוד ״${phrase}״ נוצר.`,
  createdWaits: 'הוא ייפתח ללקוחות יחד עם האתר שלכם.',
  waitsForParent: 'ייפתח יחד עם האתר',
  view: 'צפייה בעמוד',
  live: 'פתוח ללקוחות',
  ideaFor: (service: string, area: string) => `${service}, ${area}`,
  /** why this page: the fact that backs it ("כתבתם מחיר לשירות הזה") */
  ideaWhy: (why: string) => why,
  morePages: 'יצירת אתר נוסף',
  morePagesSub: 'לעסק אחר או לשירות נפרד. נרכש בנפרד.',
};

/** The short setup of the automatic product: three steps, one progress. */
export const SETUP3 = {
  label: 'הקמה קצרה',
  progress: (n: number) => `צעד ${n} מתוך 3`,
  names: ['חברו את כרטיס העסק שלכם בגוגל', 'אשרו את פרטי העסק', 'זהו. מכאן אנחנו עובדים'],
  short: ['חיבור', 'פרטי העסק', 'מתחילים'],
  connectBody: 'מתחברים עם חשבון הגוגל שמנהל את כרטיס העסק. משם אנחנו קוראים את פרטי העסק, ואחרי האישור שלכם מפרסמים בו פוסטים ותשובות לביקורות.',
  connectNote: 'עד שתאשרו את פרטי העסק שום דבר לא מתפרסם. אפשר לנתק בכל רגע.',
  connectCta: 'חיבור חשבון גוגל',
  reconnectCta: 'חיבור מחדש',
  reconnectBody: 'החיבור לכרטיס העסק שלכם בגוגל פג או בוטל. מתחברים מחדש וממשיכים.',
  connecting: 'עוברים לגוגל…',
  denied: 'לא אישרתם את החיבור, ולא נעשה שינוי. אפשר לנסות שוב.',
  failed: 'החיבור לא הושלם. נסו שוב.',
  noListing: 'אין לעסק כרטיס בגוגל עדיין?',
  approveBody: 'עברו על הפרטים, השלימו מה שחסר ואשרו פעם אחת. כ-5 דקות מכם.',
  doneBody: 'אישרתם את פרטי העסק. מעכשיו אנחנו כותבים ומפרסמים בשבילכם, ואתם רואים כאן כל דבר לפני שהוא יוצא.',
  nowTitle: 'מה קורה עכשיו',
  firstPost: 'הפוסט הראשון',
  now: [
    'פוסט חדש בכל שבוע בכרטיס העסק שלכם בגוגל. אפשר לקרוא ולערוך אותו כאן לפני הפרסום.',
    'תשובת תודה לביקורות של 4-5 כוכבים. תשובה לביקורת של 1-3 כוכבים תמיד מחכה לאישור שלכם.',
    'פעם בחודש נשלח לכם סיכום של מה שעשינו ומה הגיע.',
  ],
  nowNotLive: 'הפרסום עצמו יתחיל אחרי שנפעיל אותו בחשבון שלכם. נעדכן אתכם כשזה קורה.',
  home: 'לבית',
  optional: 'כל מה שאפשר לשנות לבד נמצא באזורים: האתר שלי, גוגל וביקורות. זה לא חובה.',
};

/** "בקשו ביקורות": three ready things at the top of the reviews area. */
export const KIT = {
  title: 'לקבל עוד ביקורות',
  why: 'ביקורות חדשות הן מהדברים שמשפיעים מאוד על התדירות שבה כרטיס העסק שלכם בגוגל מוצג. אנחנו לא יכולים לבקש מהלקוחות שלכם במקומכם, אז הכנו לכם את מה שצריך.',
  linkLabel: 'קישור ישיר לכתיבת ביקורת',
  copyLink: 'העתקת הקישור',
  qr: 'שלט להדפסה',
  qrTitle: (name: string) => `ביקורת בגוגל: ${name}`,
  msgLabel: 'הודעה מוכנה ללקוח',
  send: 'שליחה בוואטסאפ',
  copyMsg: 'העתקת ההודעה',
  copied: 'הועתק',
  newTab: '(נפתח בלשונית חדשה)',
  fair: 'כדאי לבקש מכל לקוח, לא רק ממי שהיה מרוצה. כך גוגל מבקשת.',
  noLink: 'הקישור יופיע כאן אחרי שכרטיס העסק שלכם בגוגל יחובר וייקרא.',
  toBusiness: 'השלמת פרטי העסק',
  error: 'לא הצלחנו לטעון את הקישור לביקורות.',
  readyTitle: 'קישור והודעה מוכנה, לכל לקוח',
  personalTitle: 'בקשה אישית ללקוח',
  personalLead: 'כתבו שם ונייד ולחצו ״שליחה בוואטסאפ״. ההודעה נפתחת מוכנה ויוצאת מהוואטסאפ שלכם, לא מאיתנו. בקשה אחת ותזכורת אחת בלבד, בהפרש של שבוע.',
};

/** The reviews area of the automatic product, in its order: what waits for you, asking for reviews, the widget. */
export const REVIEWS_AREA = {
  draftsTitle: 'תשובות שמחכות לאישור שלכם',
  draftsEmpty: 'אין תשובות שמחכות לכם',
  /** redesign phase 2: the empty state, said by Pagey, with one action */
  draftsEmptySub: 'כשתגיע ביקורת שצריכה את המילה שלכם, אכין טיוטה ואחכה לכם כאן.',
  draftsEmptyCta: 'בקשת ביקורת מלקוח',
  draftsHint: 'לביקורת של 1-3 כוכבים אני מכין תשובה ומחכה לכם. היא נשלחת לגוגל רק כשתאשרו, בדיוק בנוסח שבתיבה.',
  /** README part 174 (R-03): without permission to publish, the button copies, and the line says so */
  draftsHintCopy: 'עוד לא חיברתם את גוגל לפרסום תשובות, לכן צריך להעתיק את התשובה ולהדביק אותה בכרטיס בגוגל.',
  embedTitle: 'הצגת הביקורות באתר אחר שלכם',
  embedLead: 'מי שבנה לכם את האתר מדביק את הקוד פעם אחת, במקום שבו תרצו להציג ביקורות. הביקורות נטענות מגוגל בכל צפייה (עד 5, לפי הבחירה של גוגל), וכל אחת מקושרת לביקורת המקורית.',
  embedCode: (name: string) => `הקוד לאתר שלכם: ${name}`,
  embedCopy: 'העתקת הקוד לאתר שלכם',
  embedShow: 'תצוגה מקדימה',
  embedHide: 'הסתרת התצוגה',
  embedFrame: 'תצוגה מקדימה של הביקורות באתר',
};

/** "עונים על ביקורות ישנות" (README part 164): one press, a draft for each old unanswered review. */
export const CATCHUP = {
  title: 'הכנת תשובות לביקורות ישנות',
  /** README part 174: the check itself failed: said, never hidden */
  loadFailed: 'לא הצלחנו לבדוק עכשיו אם יש ביקורות ישנות בלי תשובה. זה בדרך כלל זמני.',
  retry: 'ניסיון חוזר',
  count: (n: number) => (n === 1 ? 'יש ביקורת אחת מהשנה האחרונה שעוד לא קיבלה תשובה.' : `יש ${n} ביקורות מהשנה האחרונה שעוד לא קיבלו תשובה.`),
  how: 'אכין תשובה אישית לכל אחת, אתם מאשרים, והתשובות יעלו לגוגל בהדרגה.',
  cta: 'הכנת התשובות',
  busy: 'מכינים את התשובות…',
  busyHint: 'זה יכול לקחת עד דקה.',
  done: (n: number) => (n === 0 ? 'אין תשובות חדשות להכין.' : n === 1 ? 'הכנתי תשובה אחת. היא מחכה לאישור שלכם כאן למטה.' : `הכנתי ${n} תשובות. הן מחכות לאישור שלכם כאן למטה.`),
  failed: 'לא הצלחנו להכין את התשובות. נסו שוב בעוד כמה דקות.',
  /** README part 172: connected to Google, but no business chosen yet / the chosen one is gone */
  noLocation: 'חשבון הגוגל מחובר, אבל עוד לא נבחר העסק שלכם. ברגע שתבחרו אותו, נבדוק אם יש ביקורות ישנות שמחכות לתשובה.',
  locationMissing: 'העסק שבחרתם כבר לא מופיע בחשבון הגוגל המחובר, ולכן אי אפשר לקרוא את הביקורות שלו. בחרו את העסק שוב.',
  chooseBusiness: 'בחירת העסק',
};

/** The screen behind "רוצים לעשות עוד בעצמכם?": optional tasks and the older screens. */
export const EXTRAS = {
  title: 'עוד דברים שאפשר לעשות',
  hint: 'לא חובה. אנחנו ממשיכים לעבוד גם בלי זה.',
  tasks: 'פעולות שרק אתם יכולים לעשות',
  open: 'לפרטים',
  done: 'הושלם',
  more: 'עוד מסכים',
  back: 'חזרה',
};

export const ACTIVITY_SCREEN = {
  title: 'מה עשיתי בשבילכם',
  hint: 'כל פעולה שלי נרשמת כאן, מהחדשה לישנה, כולל פוסטים שפורסמו.',
};
