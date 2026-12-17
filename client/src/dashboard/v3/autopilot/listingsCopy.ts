// "רישום העסק במקומות נוספים" (README part 170): the words of the screen. Plain Hebrew, plural.
import type { ListingStatus, NapField } from './listingsApi';

export const LISTINGS = {
  // \u200F after the comma keeps the Latin names in reading order inside a right-to-left line
  title: 'העסק שלכם גם ב-Waze,\u200F Apple ועוד',
  hint: 'אותם פרטים בכל מקום. כשהשם, הכתובת, הטלפון והשעות זהים בכל האתרים, גוגל סומכת עליהם יותר ולקוחות מוצאים אתכם גם שם.',
  back: 'חזרה לפרטי העסק',
  entryTitle: 'העסק שלכם גם ב-Waze,\u200F Apple ועוד',
  entryText: 'הפרטים שלכם מוכנים להעתקה, עם רשימה של 6 מקומות שכדאי להירשם בהם.',
  entryCta: 'לרשימה',

  kitTitle: 'הפרטים להעתקה',
  kitLead: 'העתיקו בדיוק כמו שכתוב כאן. אלה הפרטים שאישרתם, והם זהים לכרטיס שלכם בגוגל.',
  kitNotApproved: 'אלה הפרטים שקראנו מכרטיס העסק שלכם. כדאי לאשר אותם בפרטי העסק לפני שנרשמים במקומות אחרים.',
  kitEmpty: 'עוד לא קראנו את פרטי העסק שלכם מגוגל. חברו את כרטיס העסק, ואז הפרטים יופיעו כאן.',
  toBusiness: 'לפרטי העסק',
  copy: 'העתקה',
  copied: 'הועתק',
  missing: 'חסר. אפשר להשלים בפרטי העסק.',
  fields: {
    name: 'שם העסק', address: 'כתובת', phone: 'טלפון', phoneIntl: 'טלפון בפורמט בינלאומי', website: 'אתר',
    hoursLine: 'שעות פעילות (בשורה אחת)', hoursDays: 'שעות פעילות (לפי ימים)', shortDescription: 'תיאור קצר (עד 160 תווים)',
    categories: 'תחומים עיקריים', media: 'לוגו ותמונות',
  },
  logo: 'הלוגו',
  photo: (n: number) => `תמונה ${n}`,
  mediaHint: 'נפתח בחלון חדש. לחיצה ימנית ו"שמירה בשם" מורידה את הקובץ.',
  noMedia: 'אין לוגו או תמונות בדף שלכם עדיין.',

  listTitle: 'איפה להירשם',
  listLead: 'לפי הסדר הזה. כל מקום לוקח כמה דקות. אחרי שנרשמתם, סמנו כאן, ואם תשנו פרטים נזכיר לכם לעדכן גם שם.',
  open: (name: string) => `לפתיחת ${name}`,
  time: 'זמן משוער',
  verify: 'מי מאשר',
  statusLabel: (name: string) => `מצב הרישום ב-${name}`,
  urlLabel: 'קישור לעמוד שלכם שם (לא חובה)',
  urlSave: 'שמירת הקישור',
  urlBad: 'הקישור צריך להתחיל ב-https://.',
  saved: 'נשמר',
  doneCount: (done: number, total: number) => `${done} מתוך ${total} מקומות`,

  noticeLead: (names: string) => `עדכנתם את גוגל. כדאי לעדכן גם ב: ${names}.`,
  noticeChanged: (fields: string) => `מה השתנה: ${fields}.`,
  noticeOpen: 'לפרטים המעודכנים',
  noticeDismiss: 'עדכנתי, אפשר להסתיר',
  notReady: 'החלק הזה עדיין לא הופעל.',
  preview: 'בתצוגה לדוגמה הרשימה לא נטענת. היא מוצגת בחשבון פעיל.',
};

/** A list of directory names in a right-to-left line: \u200F keeps Latin names in reading order. */
export const joinNames = (names: string[]): string => names.join(',\u200F ');

export const STATUS_HE: Record<ListingStatus, string> = { none: 'לא נרשם', sent: 'נשלח', active: 'פעיל' };
export const STATUS_ORDER: ListingStatus[] = ['none', 'sent', 'active'];
export const NAP_HE: Record<NapField, string> = { name: 'שם העסק', phone: 'טלפון', address: 'כתובת', hours: 'שעות פעילות', website: 'אתר' };
