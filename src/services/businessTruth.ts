// "כרטיס האמת" — the business facts every automation writes from (docs/mvp-plan.md, A1). Pure, no I/O.
//
// The card is read from the customer's Google Business Profile, completed by the customer, and
// approved once. Posts, review replies, the landing page and the phrase pages may state ONLY what
// is in it. Everything that arrives from Google or from the customer is cleaned here: these strings
// end up in prompts, in Google posts and in HTML.

import { normalizeIlPhone } from '../shared/pageInput';

export type Day = 'SUNDAY' | 'MONDAY' | 'TUESDAY' | 'WEDNESDAY' | 'THURSDAY' | 'FRIDAY' | 'SATURDAY';
export const DAYS: Day[] = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
export const DAY_HE: Record<Day, string> = { SUNDAY: 'ראשון', MONDAY: 'שני', TUESDAY: 'שלישי', WEDNESDAY: 'רביעי', THURSDAY: 'חמישי', FRIDAY: 'שישי', SATURDAY: 'שבת' };

export interface TruthService { name: string; description: string; source: 'google' | 'customer' }
export interface TruthHours { day: Day; open: string; close: string }
/** A holiday or other one-off day: closed, or open at other hours. `date` is YYYY-MM-DD. */
export interface TruthSpecialHours { date: string; closed: boolean; open: string; close: string }
/** Google's two kinds of service-area business: shows the address too, or serves customers only at their place. */
export type ServiceAreaType = 'CUSTOMER_AND_BUSINESS_LOCATION' | 'CUSTOMER_LOCATION_ONLY';
export const SERVICE_AREA_TYPES: ServiceAreaType[] = ['CUSTOMER_AND_BUSINESS_LOCATION', 'CUSTOMER_LOCATION_ONLY'];
/** A region the business serves: Google needs its Place ID to accept it ('' = not resolved yet). */
export interface TruthAreaPlace { name: string; placeId: string }
export interface TruthServiceArea { type: ServiceAreaType | null; places: TruthAreaPlace[] }

export interface TruthCard {
  name: string; phone: string; website: string; address: string; city: string;
  category: string; categories: string[];
  description: string;
  services: TruthService[];
  areas: string[];
  hours: TruthHours[];
  /** Holidays and one-off days (Google: specialHours). */
  specialHours: TruthSpecialHours[];
  /** Up to two phone numbers besides the main one (Google: phoneNumbers.additionalPhones). */
  extraPhones: string[];
  /**
   * The regions the business serves, as the Google listing holds them (docs/gbp-sync-spec.md, phase A).
   * Absent on a card saved before phase A: the first read from Google fills it in (gbpSync.seedNewFields).
   * Not the same as `areas`, which also holds the home city and only feeds the posts.
   */
  serviceArea?: TruthServiceArea;
  /** Yes/no attributes (accessibility, parking, payments...) keyed by Google's name "attributes/<id>". Absent until first read. */
  attributes?: Record<string, boolean>;
  /** false when Google marks the business closed (temporarily or permanently). */
  open: boolean;
  reviewUrl: string; mapsUrl: string;
  /** Free text from the customer: what is special about the business. Facts for the writer, never published as is. */
  notes: string;
  /**
   * "הצעה קבועה לפוסטים" (README part 168): a short standing offer the owner wrote ("בדיקה ראשונה ללא
   * עלות"). Only the offer posts (about one week in three) may state it; nothing else ever invents one.
   * Absent on a card saved before part 168.
   */
  postOffer?: string;
  /**
   * 'manual' (GX-08, README part 177): the owner typed these details in by hand because the business has no
   * Google listing yet. Such a card has no location; the first read from Google merges into it and asks for
   * approval again. Absent on every card read from Google.
   */
  source?: 'manual';
}

export const MAX_SERVICES = 20;
export const MAX_AREAS = 10;
export const MAX_DESCRIPTION = 750; // Google's own limit for the profile description
export const MAX_NOTES = 1000;
export const MAX_SPECIAL_HOURS = 40;
export const MAX_SERVICE_AREA_PLACES = 20; // Google's limit for the regions of one listing
export const MAX_EXTRA_PHONES = 2;
export const MAX_POST_OFFER = 80;

export const emptyCard = (): TruthCard => ({
  name: '', phone: '', website: '', address: '', city: '', category: '', categories: [], description: '',
  services: [], areas: [], hours: [], specialHours: [], extraPhones: [], open: true, reviewUrl: '', mapsUrl: '', notes: '', postOffer: '',
});

/** One line of plain text: no control or bidi-override characters, collapsed spaces, capped. */
export function line(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/** Several lines of plain text (description, notes): keeps newlines, drops other control characters. */
export function para(v: unknown, max: number): string {
  if (typeof v !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return v.replace(/[\u0000-\u0009\u000b-\u001f\u007f‪-‮⁦-⁩]/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);
}

const httpsUrl = (v: unknown): string => {
  const s = line(v, 300);
  return /^https?:\/\/[^\s<>"']+$/i.test(s) ? s : '';
};

const hhmm = (t: any): string | null => {
  const h = Number(t?.hours ?? 0), m = Number(t?.minutes ?? 0);
  if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 24 || m < 0 || m > 59 || (h === 24 && m !== 0)) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
};

const TIME_RE = /^([01]\d|2[0-4]):[0-5]\d$/;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PHONE_RE = /^[+\d][\d\s()-]{6,28}$/;
const PLACE_ID = /^[A-Za-z0-9_-]{10,300}$/;

/** A real calendar date "YYYY-MM-DD", or ''. */
export function isoDate(v: unknown): string {
  if (typeof v !== 'string') return '';
  const m = DATE_RE.exec(v);
  if (!m) return '';
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? v : '';
}
const googleDate = (d: any): string => (d && Number.isInteger(d.year) && Number.isInteger(d.month) && Number.isInteger(d.day)
  ? isoDate(`${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`) : '');

function dedupe<T>(items: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>();
  return items.filter((x) => { const k = key(x).toLowerCase(); if (!k || seen.has(k)) return false; seen.add(k); return true; });
}

/** "תל אביב-יפו, ישראל" -> "תל אביב-יפו". */
const areaName = (v: unknown): string => line(v, 60).replace(/,\s*(ישראל|Israel)$/i, '').trim();

/**
 * Google's location resource (Business Information API v1) -> a card. Unknown or malformed fields
 * are skipped, never guessed. Structured service items carry only an id; their display name is
 * looked up in the service types Google lists under the location's categories.
 */
export function parseLocation(raw: any): TruthCard {
  const c = emptyCard();
  if (!raw || typeof raw !== 'object') return c;
  c.name = line(raw.title, 100);
  c.phone = line(raw.phoneNumbers?.primaryPhone, 30);
  c.website = httpsUrl(raw.websiteUri);
  const addr = raw.storefrontAddress;
  c.city = line(addr?.locality, 60);
  c.address = [...(Array.isArray(addr?.addressLines) ? addr.addressLines : []), addr?.locality].map((x: unknown) => line(x, 100)).filter(Boolean).join(', ').slice(0, 200);
  const cats = [raw.categories?.primaryCategory, ...(Array.isArray(raw.categories?.additionalCategories) ? raw.categories.additionalCategories : [])].filter(Boolean);
  c.category = line(cats[0]?.displayName, 80);
  c.categories = dedupe(cats.slice(1).map((x: any) => line(x?.displayName, 80)), (x) => x).slice(0, 9);
  c.description = para(raw.profile?.description, MAX_DESCRIPTION);

  const typeNames = new Map<string, string>();
  for (const cat of cats) for (const t of (Array.isArray(cat?.serviceTypes) ? cat.serviceTypes : [])) {
    if (typeof t?.serviceTypeId === 'string') typeNames.set(t.serviceTypeId, line(t.displayName, 60));
  }
  const services: TruthService[] = [];
  for (const it of (Array.isArray(raw.serviceItems) ? raw.serviceItems : [])) {
    const free = it?.freeFormServiceItem?.label, st = it?.structuredServiceItem;
    const name = free ? line(free.displayName, 60) : (typeof st?.serviceTypeId === 'string' ? typeNames.get(st.serviceTypeId) ?? '' : '');
    if (name) services.push({ name, description: line(free?.description ?? st?.description, 300), source: 'google' });
  }
  c.services = dedupe(services, (s) => s.name).slice(0, MAX_SERVICES);

  const infos = raw.serviceArea?.places?.placeInfos;
  c.areas = dedupe([...(Array.isArray(infos) ? infos.map((p: any) => areaName(p?.placeName)) : []), c.city], (x) => x).slice(0, MAX_AREAS);

  const sa = raw.serviceArea;
  c.serviceArea = {
    type: SERVICE_AREA_TYPES.includes(sa?.businessType) ? sa.businessType : null,
    places: dedupe(
      (Array.isArray(infos) ? infos : []).map((p: any): TruthAreaPlace => ({ name: areaName(p?.placeName), placeId: typeof p?.placeId === 'string' && PLACE_ID.test(p.placeId) ? p.placeId : '' })).filter((p: TruthAreaPlace) => p.name || p.placeId),
      (p: TruthAreaPlace) => p.placeId || p.name,
    ).slice(0, MAX_SERVICE_AREA_PLACES),
  };

  const hours: TruthHours[] = [];
  for (const p of (Array.isArray(raw.regularHours?.periods) ? raw.regularHours.periods : [])) {
    const open = hhmm(p?.openTime), close = hhmm(p?.closeTime);
    if (DAYS.includes(p?.openDay) && open && close) hours.push({ day: p.openDay, open, close });
  }
  c.hours = hours.slice(0, 21);
  c.extraPhones = dedupe((Array.isArray(raw.phoneNumbers?.additionalPhones) ? raw.phoneNumbers.additionalPhones : []).map((x: unknown) => line(x, 30)), (x: string) => x)
    .filter((x: string) => x && x !== c.phone).slice(0, MAX_EXTRA_PHONES);
  const special: TruthSpecialHours[] = [];
  for (const p of (Array.isArray(raw.specialHours?.specialHourPeriods) ? raw.specialHours.specialHourPeriods : [])) {
    const date = googleDate(p?.startDate);
    if (!date) continue;
    if (p?.closed) { special.push({ date, closed: true, open: '', close: '' }); continue; }
    const open = hhmm(p?.openTime), close = hhmm(p?.closeTime);
    if (open && close) special.push({ date, closed: false, open, close });
  }
  c.specialHours = dedupe(special.sort((a, b) => a.date.localeCompare(b.date)), (x) => `${x.date}|${x.open}`).slice(0, MAX_SPECIAL_HOURS);
  c.open = raw.openInfo?.status ? raw.openInfo.status === 'OPEN' : true;
  c.reviewUrl = httpsUrl(raw.metadata?.newReviewUri);
  c.mapsUrl = httpsUrl(raw.metadata?.mapsUri);
  return c;
}

/**
 * A fresh read from Google over what we already hold. Google wins for what Google owns (name,
 * address, category, links, open state) and for any field it has a value for; what the customer
 * added here (their own services, areas, notes) is kept.
 */
export function mergeFromGoogle(prev: TruthCard | null, fresh: TruthCard): TruthCard {
  if (!prev) return fresh;
  const mine = prev.services.filter((s) => s.source === 'customer');
  return {
    ...fresh,
    phone: fresh.phone || prev.phone,
    website: fresh.website || prev.website,
    description: fresh.description || prev.description,
    hours: fresh.hours.length ? fresh.hours : prev.hours,
    specialHours: fresh.specialHours.length ? fresh.specialHours : (prev.specialHours ?? []),
    extraPhones: fresh.extraPhones.length ? fresh.extraPhones : (prev.extraPhones ?? []),
    services: dedupe([...fresh.services, ...mine], (s) => s.name).slice(0, MAX_SERVICES),
    areas: dedupe([...fresh.areas, ...prev.areas], (x) => x).slice(0, MAX_AREAS),
    serviceArea: fresh.serviceArea?.places.length ? fresh.serviceArea : (prev.serviceArea ?? fresh.serviceArea),
    // attributes are read with their own call (gbpSync.service), never from the location resource
    ...(prev.attributes ? { attributes: prev.attributes } : {}),
    notes: prev.notes,
    postOffer: prev.postOffer ?? '',
  };
}

export class CardInputError extends Error {
  constructor(public readonly field: string) { super(`bad_${field}`); }
}

const NO_LINKS = /https?:|www\.|@/i;
const OFFER_DOMAIN = /\b[a-z0-9-]{2,}\.(?:co\.il|org\.il|net\.il|com|net|org|io|il|me|info|biz|app|shop|store|site|online|xyz|link|ly|co)\b/i;

/**
 * The owner's standing offer for posts: one short line, no links, no e-mail and no phone number
 * (the post's call button carries the phone). '' clears it. Null when it is not acceptable.
 */
export function postOfferText(v: unknown): string | null {
  if (typeof v !== 'string' || v.length > MAX_POST_OFFER * 2) return null;
  const s = line(v, MAX_POST_OFFER * 2);
  if (!s) return '';
  if (s.length > MAX_POST_OFFER || s.length < 4) return null;
  if (NO_LINKS.test(s) || OFFER_DOMAIN.test(s)) return null;
  if (/\d[\d\s()-]{6,}\d/.test(s) || (s.replace(/\D/g, '').length >= 7)) return null;
  return s;
}

/**
 * The customer's edit, applied over the stored card. Name, address and category stay as Google
 * has them (changing those belongs in Google, where it can trigger re-verification). Throws
 * CardInputError naming the first bad field; never silently drops what the customer typed.
 */
export function applyEdit(base: TruthCard, input: any): TruthCard {
  if (!input || typeof input !== 'object') throw new CardInputError('body');
  const out: TruthCard = { ...base };
  if ('phone' in input) {
    const p = line(input.phone, 30);
    if (p && !PHONE_RE.test(p)) throw new CardInputError('phone');
    out.phone = p;
  }
  if ('extraPhones' in input) {
    if (!Array.isArray(input.extraPhones) || input.extraPhones.length > MAX_EXTRA_PHONES) throw new CardInputError('extraPhones');
    out.extraPhones = dedupe(input.extraPhones.map((x: unknown) => {
      const p = line(x, 30);
      if (!PHONE_RE.test(p)) throw new CardInputError('extraPhones');
      return p;
    }), (x: string) => x).filter((x: string) => x !== out.phone);
  }
  if ('website' in input) {
    const w = line(input.website, 300);
    if (w && !httpsUrl(w)) throw new CardInputError('website');
    out.website = w;
  }
  if ('description' in input) {
    if (typeof input.description !== 'string' || input.description.length > MAX_DESCRIPTION * 2) throw new CardInputError('description');
    out.description = para(input.description, MAX_DESCRIPTION);
  }
  if ('notes' in input) {
    if (typeof input.notes !== 'string' || input.notes.length > MAX_NOTES * 2) throw new CardInputError('notes');
    out.notes = para(input.notes, MAX_NOTES);
  }
  if ('postOffer' in input) {
    const o = postOfferText(input.postOffer);
    if (o === null) throw new CardInputError('postOffer');
    out.postOffer = o;
  }
  if ('services' in input) {
    if (!Array.isArray(input.services) || input.services.length > MAX_SERVICES) throw new CardInputError('services');
    const known = new Map(base.services.map((s) => [s.name.toLowerCase(), s]));
    out.services = dedupe(input.services.map((s: any): TruthService => {
      const name = line(typeof s === 'string' ? s : s?.name, 60);
      const description = line(typeof s === 'string' ? '' : s?.description, 300);
      if (name.length < 2 || NO_LINKS.test(name) || NO_LINKS.test(description)) throw new CardInputError('services');
      const was = known.get(name.toLowerCase());
      return { name, description, source: was && was.description === description ? was.source : 'customer' };
    }), (s: TruthService) => s.name);
  }
  if ('areas' in input) {
    if (!Array.isArray(input.areas) || input.areas.length > MAX_AREAS) throw new CardInputError('areas');
    out.areas = dedupe(input.areas.map((a: unknown) => {
      const s = line(a, 60);
      if (s.length < 2 || NO_LINKS.test(s)) throw new CardInputError('areas');
      return s;
    }), (x: string) => x);
  }
  if ('hours' in input) {
    if (!Array.isArray(input.hours) || input.hours.length > 21) throw new CardInputError('hours');
    out.hours = input.hours.map((h: any): TruthHours => {
      if (!DAYS.includes(h?.day) || !TIME_RE.test(h?.open) || !TIME_RE.test(h?.close)) throw new CardInputError('hours');
      return { day: h.day, open: h.open, close: h.close };
    });
  }
  if ('specialHours' in input) {
    if (!Array.isArray(input.specialHours) || input.specialHours.length > MAX_SPECIAL_HOURS) throw new CardInputError('specialHours');
    out.specialHours = input.specialHours.map((h: any): TruthSpecialHours => {
      const date = isoDate(h?.date);
      if (!date) throw new CardInputError('specialHours');
      if (h?.closed === true) return { date, closed: true, open: '', close: '' };
      if (!TIME_RE.test(h?.open) || !TIME_RE.test(h?.close)) throw new CardInputError('specialHours');
      return { date, closed: false, open: h.open, close: h.close };
    }).sort((a: TruthSpecialHours, b: TruthSpecialHours) => a.date.localeCompare(b.date));
  }
  return out;
}

// ── Readiness ────────────────────────────────────────────────────────────────

export type CheckState = 'ok' | 'weak' | 'missing';
export interface ReadinessCheck {
  key: 'open' | 'phone' | 'category' | 'services' | 'description' | 'hours' | 'areas' | 'website' | 'notes';
  state: CheckState;
  /** Without this one we do not start working (a post with nothing true to say helps nobody). */
  required: boolean;
  title: string;
  why: string;
}
export interface Readiness { checks: ReadinessCheck[]; ready: boolean; done: number; total: number }

export const MIN_SERVICES_GOOD = 3;
export const MIN_DESCRIPTION_GOOD = 120;

/** What is filled, what is thin and what is missing, in the customer's language. */
export function readiness(c: TruthCard): Readiness {
  const s = (ok: boolean, weak = false): CheckState => (ok ? 'ok' : weak ? 'weak' : 'missing');
  const checks: ReadinessCheck[] = [
    { key: 'open', required: true, state: s(c.open), title: 'העסק מסומן כפתוח בגוגל', why: 'גוגל כמעט לא מציגה עסק שמסומן כסגור, ואי אפשר לפרסם בכרטיס שלו.' },
    { key: 'category', required: true, state: s(!!c.category), title: 'קטגוריה ראשית', why: 'לפי הקטגוריה גוגל מחליטה באילו חיפושים להציג אתכם.' },
    { key: 'phone', required: true, state: s(!!c.phone), title: 'טלפון', why: 'רוב הפניות מכרטיס העסק הן שיחות טלפון.' },
    { key: 'services', required: true, state: s(c.services.length >= MIN_SERVICES_GOOD, c.services.length > 0), title: 'רשימת שירותים', why: 'מהשירותים אנחנו כותבים את הפוסטים ואת הדפים, וגוגל מתאימה אותם לחיפושים.' },
    { key: 'description', required: false, state: s(c.description.length >= MIN_DESCRIPTION_GOOD, c.description.length > 0), title: 'תיאור העסק', why: 'תיאור מלא עוזר ללקוח להחליט לפנות, ולגוגל להבין מה אתם עושים.' },
    { key: 'hours', required: false, state: s(c.hours.length > 0), title: 'שעות פעילות', why: 'עסק בלי שעות מוצג פחות, ולקוחות חוששים להגיע.' },
    { key: 'areas', required: false, state: s(c.areas.length > 0), title: 'אזורי שירות', why: 'כך אנחנו יודעים על אילו יישובים לכתוב.' },
    { key: 'website', required: false, state: s(!!c.website), title: 'אתר או דף נחיתה', why: 'קישור מהכרטיס מוסיף אמינות ונותן ללקוח מקום להשאיר פרטים.' },
    { key: 'notes', required: false, state: s(c.notes.length >= 40, c.notes.length > 0), title: 'מה מיוחד אצלכם', why: 'כמה משפטים משלכם הופכים את הפוסטים מכלליים לאישיים.' },
  ];
  return {
    checks,
    ready: checks.every((k) => !k.required || k.state !== 'missing'),
    done: checks.filter((k) => k.state === 'ok').length,
    total: checks.length,
  };
}

/** Compact hours for prose: days with the same hours are listed together. */
export function hoursText(hours: TruthHours[]): string {
  const by = new Map<string, Day[]>();
  for (const d of DAYS) {
    const spans = hours.filter((h) => h.day === d).map((h) => `${h.open}-${h.close}`).join(', ');
    if (spans) by.set(spans, [...(by.get(spans) ?? []), d]);
  }
  return [...by.entries()].map(([spans, days]) => `${days.map((d) => DAY_HE[d]).join(', ')}: ${spans}`).join('; ');
}

/**
 * Everything a writer may rely on, as one block of text. It is also the whitelist for numbers:
 * a sentence with a number that does not appear here is dropped from generated text.
 */
export function factsText(c: TruthCard, opts: { offer?: boolean } = {}): string {
  return [
    c.name && `שם העסק: ${c.name}`,
    c.category && `תחום: ${[c.category, ...c.categories].join(', ')}`,
    c.services.length && `שירותים: ${c.services.map((s) => (s.description ? `${s.name} (${s.description})` : s.name)).join('; ')}`,
    c.areas.length && `אזורי שירות: ${c.areas.join(', ')}`,
    c.address && `כתובת: ${c.address}`,
    c.hours.length && `שעות פעילות: ${hoursText(c.hours)}`,
    c.phone && `טלפון: ${c.phone}`,
    c.description && `תיאור העסק: ${c.description}`,
    c.notes && `מה מיוחד בעסק (מפי בעל העסק): ${c.notes}`,
    opts.offer && c.postOffer && `הצעה קבועה של בעל העסק (מותר לציין אותה כלשונה): ${c.postOffer}`,
  ].filter(Boolean).join('\n');
}

// ── A landing page from the card (docs/mvp-plan.md, C1) ──────────────────────

export interface LandingInput {
  business_name: string; phone_number: string; vibe: string; image_source: 'stock';
  address: string; business_hours: string; about_business: string; user_provided_text: string;
  enable_form: 'true'; cta_type: 'whatsapp' | 'phone'; page_goal: 'lead_gen';
}

/** An Israeli mobile number (05x…, +9725x…): WhatsApp works on it. A landline gets a call button. */
export const isMobile = (phone: string): boolean => /^(?:\+?972|0)5\d{8}$/.test(phone.replace(/[^\d+]/g, ''));

/**
 * The same fields the page wizard collects, filled from the approved card, so that one press
 * creates a complete draft: the customer only reads it and presses publish. Everything the page
 * writer may state comes from here; it invents nothing (same rule as the wizard's writer).
 */
export function landingInputFromCard(c: TruthCard, specific: string[] = []): LandingInput {
  const services = c.services.map((s) => (s.description ? `${s.name}: ${s.description}` : s.name));
  // The concrete sub-services the facts above show (serviceBreakdown.ts, README part 173): the FAQ asks
  // about these, not about the field in general. Only OFFERED ones, never "commonly offered" candidates.
  const listed = new Set(c.services.map((s) => s.name.trim()));
  const subs = specific.map((s) => s.trim()).filter((s) => s && !listed.has(s)).slice(0, 12);
  return {
    business_name: c.name.slice(0, 120),
    // Same rules as the wizard (README part 150): an Israeli number in national form when it is one.
    phone_number: normalizeIlPhone(c.phone) ?? c.phone.replace(/[^\d+]/g, '').slice(0, 20),
    vibe: [c.category, ...c.categories.slice(0, 2)].filter(Boolean).join(', ').slice(0, 200) || c.name,
    image_source: 'stock',
    address: c.address.slice(0, 200),
    business_hours: DAYS.map((d) => { const h = c.hours.filter((x) => x.day === d).map((x) => `${x.open}–${x.close}`).join(', '); return h ? `יום ${DAY_HE[d]}: ${h}` : ''; }).filter(Boolean).join('\n').slice(0, 500),
    about_business: [c.description, c.notes].filter(Boolean).join('\n\n').slice(0, 1500),
    user_provided_text: [
      services.length ? `השירותים שלנו:\n${services.map((s) => `- ${s}`).join('\n')}` : '',
      subs.length ? `בפירוט (מתוך מה שכתוב למעלה): ${subs.join(', ')}` : '',
      c.areas.length ? `אזורי שירות: ${c.areas.join(', ')}` : '',
    ].filter(Boolean).join('\n\n').slice(0, 3000),
    enable_form: 'true',
    cta_type: isMobile(c.phone) ? 'whatsapp' : 'phone',
    page_goal: 'lead_gen',
  };
}

// ── Writing the completions back to Google (docs/mvp-plan.md, A5) ────────────

export interface WriteBack { mask: string[]; body: Record<string, unknown>; summary: string[] }

/**
 * What to write to the customer's Google listing after they approved their details: ONLY what
 * they added here and Google does not have.
 *   • the description, when Google has none (we never replace a description that is already there);
 *   • services the customer added, appended to the list Google already holds. The API replaces the
 *     whole list on update, so the existing items are sent back exactly as they were read (`raw`),
 *     with the new ones after them; nothing existing is removed or reworded.
 * `raw` must be a FRESH read of the location. Returns null when there is nothing to write.
 */
export function writeBackPlan(raw: any, c: TruthCard): WriteBack | null {
  const mask: string[] = [], body: Record<string, unknown> = {}, summary: string[] = [];
  const current = para(raw?.profile?.description, MAX_DESCRIPTION);
  if (!current && c.description.length >= 30) {
    mask.push('profile.description'); body.profile = { description: c.description }; summary.push('תיאור העסק');
  }
  const category = typeof raw?.categories?.primaryCategory?.name === 'string' ? raw.categories.primaryCategory.name : '';
  const existing = Array.isArray(raw?.serviceItems) ? raw.serviceItems : [];
  const have = new Set(parseLocation(raw).services.map((s) => s.name.toLowerCase()));
  const added = c.services.filter((s) => s.source === 'customer' && !have.has(s.name.toLowerCase()));
  if (category && added.length && existing.length + added.length <= 100) {
    mask.push('serviceItems');
    body.serviceItems = [...existing, ...added.map((s) => ({
      freeFormServiceItem: { category, label: { displayName: s.name, ...(s.description ? { description: s.description } : {}), languageCode: 'he' } },
    }))];
    summary.push(added.length === 1 ? `השירות "${added[0].name}"` : `${added.length} שירותים`);
  }
  return mask.length ? { mask, body, summary } : null;
}
