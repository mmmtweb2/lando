// "רישום העסק במקומות נוספים" (README part 170): the directories where a business should appear with the
// SAME name, address, phone and hours as in Google (citations / NAP consistency). This file is the only
// place their links and texts live: the dashboard, the admin table and the reminder email all read it.
//
// Links: only official add/claim pages we are sure of. Where we were not sure, the link is the directory's
// main page and the entry carries `urlToVerify: true` plus a TODO comment, for Moshe to check and replace.
// Nothing here is automated: the owner (or Moshe, as a service) fills in each directory by hand.

export type DirectoryId = 'waze' | 'apple' | 'bing' | 'facebook' | 'b144' | 'dapei_zahav';

export interface ListingDirectory {
  id: DirectoryId;
  name: string;
  /** one line: why it matters */
  why: string;
  /** the add/claim page (or the main page, when `urlToVerify`) */
  url: string;
  /** rough time it takes */
  time: string;
  /** who has to confirm, and how */
  verify: string;
  /** an optional extra tip */
  note?: string;
  /** true while the link is the main page and not a confirmed add/claim page */
  urlToVerify?: boolean;
}

/** In the order the owner should do them. */
export const LISTING_DIRECTORIES: readonly ListingDirectory[] = [
  {
    id: 'waze',
    name: 'Waze',
    why: 'נהגים שמחפשים אתכם בוויז מגיעים ישר לדלת, בלי לטעות בכתובת.',
    // Waze's own help page for adding a business with the Waze Map Editor (the free way to appear on the map).
    url: 'https://support.google.com/waze/answer/6263233',
    time: 'כ-10 דקות',
    verify: 'כניסה עם חשבון Waze. עורכי המפה של Waze מאשרים את השינוי, לפעמים תוך כמה ימים.',
  },
  {
    id: 'apple',
    name: 'Apple Maps',
    why: 'כל מי שמחפש באייפון (Siri, מפות של אפל) רואה את הפרטים מכאן.',
    url: 'https://businessconnect.apple.com',
    time: 'כ-15 דקות',
    verify: 'כניסה עם Apple ID, ואימות של העסק מול אפל (בדרך כלל שיחה לטלפון של העסק או מסמך).',
    note: 'השירות נקרא Apple Business Connect.',
  },
  {
    id: 'bing',
    name: 'Bing Places',
    why: 'החיפוש של מיקרוסופט, וגם מקור מידע לעוזרים חכמים ולמפות אחרות.',
    url: 'https://www.bingplaces.com',
    time: 'כ-5 דקות',
    verify: 'כניסה עם חשבון Google, ואז ייבוא העסק מכרטיס הגוגל. לפעמים צריך אישור במייל או בטלפון של העסק.',
    note: 'אפשר לייבא את כל הפרטים מכרטיס העסק בגוגל בכמה לחיצות.',
  },
  {
    id: 'facebook',
    name: 'עמוד עסקי בפייסבוק',
    why: 'הרבה לקוחות בודקים בפייסבוק לפני שהם מתקשרים, וגוגל מציגה את העמוד בתוצאות.',
    url: 'https://www.facebook.com/pages/create',
    time: 'כ-15 דקות',
    verify: 'כניסה עם החשבון האישי שלכם בפייסבוק. בדרך כלל אין צורך באימות נוסף.',
    note: 'אם כבר יש לכם עמוד, רק בדקו שהפרטים בו זהים לפרטים כאן.',
  },
  {
    id: 'b144',
    name: 'B144',
    why: 'אינדקס עסקים ישראלי ותיק, שגוגל סומכת עליו כמקור לפרטי עסקים.',
    // TODO(Moshe): confirm the free "add your business" page of B144 and replace this main-page link.
    url: 'https://www.b144.co.il',
    time: 'כ-10 דקות',
    // TODO(Moshe): confirm how B144 verifies a new business.
    verify: 'בדרך כלל נציג של B144 יוצר קשר בטלפון של העסק כדי לאשר את הפרטים.',
    note: 'באתר מחפשים את הקישור "העסק שלך לא כאן? להצטרפות חינם".',
    urlToVerify: true,
  },
  {
    id: 'dapei_zahav',
    name: 'דפי זהב',
    why: 'אינדקס העסקים של זאפ, שמופיע גבוה בחיפושים בגוגל בעברית.',
    // TODO(Moshe): confirm the free "add your business" page of d.co.il and replace this main-page link.
    url: 'https://www.d.co.il',
    time: 'כ-10 דקות',
    // TODO(Moshe): confirm how דפי זהב verifies a new business.
    verify: 'בדרך כלל נציג של דפי זהב יוצר קשר בטלפון של העסק כדי לאשר את הפרטים.',
    urlToVerify: true,
  },
];

export const DIRECTORY_IDS: readonly DirectoryId[] = LISTING_DIRECTORIES.map((d) => d.id);
export const isDirectoryId = (v: unknown): v is DirectoryId => typeof v === 'string' && (DIRECTORY_IDS as readonly string[]).includes(v);
export const directoryById = (id: DirectoryId): ListingDirectory => LISTING_DIRECTORIES.find((d) => d.id === id)!;
