// "בינתיים: פרטי העסק ידנית" (GX-08, README part 177): a subscriber who has no Google listing yet types the
// business details in a short form, so the included site can be created now and the posts start once Google is
// connected. ONE set of rules, used twice: the form checks each field as it is typed, and the server checks the
// same fields again on POST /api/seo/truth/manual (a request can always skip the form).
//
// Pure (no DOM, no Node). The field rules are the page wizard's (./pageInput: name, phone, free text), so a
// manual card always makes a page the wizard would accept. Copied byte for byte to client/src/lib/manualBusiness.ts;
// scripts/test-v4-google-reviews.ts fails if the two differ.

import { fieldError, normalizeIlPhone, phoneKind } from './pageInput';

/** The business types the form offers (the Google category is chosen in Google itself, later). "אחר" asks for a word. */
export const MANUAL_CATEGORIES: readonly string[] = [
  'אינסטלציה', 'חשמלאי', 'מיזוג אוויר', 'שיפוצים', 'הובלות', 'ניקיון', 'גינון', 'מנעולן', 'הדברה', 'צבע ושפכטל',
  'קוסמטיקה', 'גבות וריסים', 'מספרה', 'ציפורניים', 'קליניקה', 'רפואת שיניים', 'פיזיותרפיה', 'טיפול רגשי',
  'אימון כושר', 'יוגה ופילאטיס', 'עריכת דין', 'ראיית חשבון', 'ביטוח', 'נדל"ן', 'צילום', 'אירועים', 'קייטרינג',
  'מסעדה או בית קפה', 'מאפייה', 'שיעורים פרטיים', 'חוגים לילדים', 'מוסך', 'וטרינר', 'אילוף כלבים', 'חנות', 'אחר',
];
export const OTHER_CATEGORY = 'אחר';

export const MANUAL_DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'] as const;
export type ManualDay = typeof MANUAL_DAYS[number];
export interface ManualHours { day: ManualDay; open: string; close: string }

export const MANUAL_LIMITS = { city: 60, category: 60, service: 60, services: 20, description: 750, hours: 21 } as const;

export type ManualField = 'name' | 'category' | 'categoryOther' | 'city' | 'phone' | 'whatsapp' | 'services' | 'hours' | 'description';

export interface ManualBusiness {
  name: string;
  /** the type as the customer chose it (or typed it under "אחר") */
  category: string;
  city: string;
  /** national form (0501234567) */
  phone: string;
  /** national form, a mobile number; '' when none */
  whatsapp: string;
  services: string[];
  hours: ManualHours[];
  description: string;
}

export interface ManualResult { ok: boolean; errors: Partial<Record<ManualField, string>>; value: ManualBusiness | null }

export const MANUAL_MESSAGES = {
  category: 'בחרו מהרשימה מה העסק עושה.',
  categoryOther: 'כתבו במילה או שתיים מה העסק עושה.',
  city: 'כתבו עיר או אזור, למשל "רחובות" או "השרון".',
  whatsapp: 'מספר הוואטסאפ צריך להיות נייד, למשל 050-1234567.',
  servicesNone: 'כתבו לפחות שירות אחד. מהשירותים Pagey כותב את האתר ואת הפוסטים.',
  services: `כל שירות בשורה משלו, עד ${MANUAL_LIMITS.service} תווים, בלי קישורים. עד ${MANUAL_LIMITS.services} שירותים.`,
  hours: 'שעות הפתיחה לא תקינות. בכל יום: שעת פתיחה לפני שעת סגירה.',
  description: `אפשר עד ${MANUAL_LIMITS.description} תווים בתיאור.`,
} as const;

const NO_LINKS = /https?:|www\.|@/i;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const str = (v: unknown): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');

/** The services as a list: an array, or one text with a service per line (or separated by commas). */
export function servicesList(v: unknown): string[] | null {
  const raw = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\n,،]+/) : null;
  if (!raw) return null;
  const out: string[] = [];
  for (const x of raw) {
    if (typeof x !== 'string') return null;
    const s = str(x);
    if (s && !out.some((o) => o.toLowerCase() === s.toLowerCase())) out.push(s);
  }
  return out;
}

/** Checks the whole form. `value` is the clean card input, only when ok. */
export function validateManualBusiness(input: unknown): ManualResult {
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const errors: ManualResult['errors'] = {};

  const nameErr = fieldError('business_name', o.name, { required: true });
  if (nameErr) errors.name = nameErr;

  let category = str(o.category);
  if (!MANUAL_CATEGORIES.includes(category)) errors.category = MANUAL_MESSAGES.category;
  else if (category === OTHER_CATEGORY) {
    const other = str(o.categoryOther);
    if (other.length < 2 || other.length > MANUAL_LIMITS.category || NO_LINKS.test(other) || fieldError('vibe', other)) errors.categoryOther = MANUAL_MESSAGES.categoryOther;
    else category = other;
  }

  const city = str(o.city);
  if (city.length < 2 || city.length > MANUAL_LIMITS.city || NO_LINKS.test(city) || fieldError('address', city)) errors.city = MANUAL_MESSAGES.city;

  const phoneErr = fieldError('phone_number', o.phone, { required: true });
  if (phoneErr) errors.phone = phoneErr;
  const phone = phoneErr ? '' : normalizeIlPhone(str(o.phone)) ?? '';

  let whatsapp = '';
  if (str(o.whatsapp)) {
    if (phoneKind(str(o.whatsapp)) !== 'mobile') errors.whatsapp = MANUAL_MESSAGES.whatsapp;
    else whatsapp = normalizeIlPhone(str(o.whatsapp)) ?? '';
  }

  const services = servicesList(o.services);
  if (!services || !services.length) errors.services = services ? MANUAL_MESSAGES.servicesNone : MANUAL_MESSAGES.services;
  else if (services.length > MANUAL_LIMITS.services || services.some((s) => s.length < 2 || s.length > MANUAL_LIMITS.service || NO_LINKS.test(s))) errors.services = MANUAL_MESSAGES.services;

  const hours: ManualHours[] = [];
  if (o.hours !== undefined && o.hours !== null) {
    if (!Array.isArray(o.hours) || o.hours.length > MANUAL_LIMITS.hours) errors.hours = MANUAL_MESSAGES.hours;
    else for (const h of o.hours as Array<Record<string, unknown>>) {
      const day = h?.day as ManualDay, open = h?.open, close = h?.close;
      if (!MANUAL_DAYS.includes(day) || typeof open !== 'string' || typeof close !== 'string' || !TIME.test(open) || !TIME.test(close) || open >= close) { errors.hours = MANUAL_MESSAGES.hours; break; }
      hours.push({ day, open, close });
    }
  }

  const description = typeof o.description === 'string' ? o.description.trim() : '';
  if (o.description !== undefined && o.description !== null && typeof o.description !== 'string') errors.description = MANUAL_MESSAGES.description;
  else if (description.length > MANUAL_LIMITS.description) errors.description = MANUAL_MESSAGES.description;
  else if (description) { const e = fieldError('about_business', description); if (e) errors.description = e; }

  const ok = Object.keys(errors).length === 0;
  return {
    ok, errors,
    value: ok ? { name: str(o.name), category, city, phone, whatsapp, services: services!, hours, description } : null,
  };
}
