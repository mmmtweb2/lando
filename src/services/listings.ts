// "רישום העסק במקומות נוספים" (README part 170): the pure rules. No I/O.
//
// The kit is the business's approved details (business_truth.card) formatted the way other directories
// ask for them, so the owner copies the same name, address, phone and hours everywhere (NAP consistency).
// The change reminder names the directories the owner already listed in, when one of those details changes.

import { DAYS, DAY_HE, type Day, type TruthCard, type TruthHours } from './businessTruth';
import { normalizeIlPhone } from '../shared/pageInput';
import { LISTING_DIRECTORIES, type DirectoryId, type ListingDirectory } from '../config/listingsDirectories';

export type ListingStatus = 'none' | 'sent' | 'active';
export const LISTING_STATUSES: readonly ListingStatus[] = ['none', 'sent', 'active'];
export const isListingStatus = (v: unknown): v is ListingStatus => typeof v === 'string' && (LISTING_STATUSES as readonly string[]).includes(v);
export const STATUS_HE: Record<ListingStatus, string> = { none: 'לא נרשם', sent: 'נשלח', active: 'פעיל' };

export const SHORT_DESCRIPTION_MAX = 160;
export const MAX_CATEGORIES = 3;
export const MAX_PHOTOS = 6;

// ── Formatting ───────────────────────────────────────────────────────────────

/** "050-1234567" / "03-1234567" for an Israeli number; anything else as typed (trimmed). */
export function phoneLocal(raw: string): string {
  const n = normalizeIlPhone(raw);
  if (!n) return raw.trim();
  if (/^1[5-9]00\d{6}$/.test(n)) return `${n.slice(0, 1)}-${n.slice(1, 4)}-${n.slice(4, 7)}-${n.slice(7)}`;   // 1-700-123-456
  if (!n.startsWith('0')) return n;
  const area = /^0[2-489]\d{7}$/.test(n) ? 2 : 3;
  return `${n.slice(0, area)}-${n.slice(area)}`;
}

/** "+972501234567" for an Israeli number (what international forms such as Apple and Bing take), else ''. */
export function phoneIntl(raw: string): string {
  const n = normalizeIlPhone(raw);
  return n && n.startsWith('0') ? `+972${n.slice(1)}` : '';   // 1-700 numbers cannot be dialled from abroad
}

const spansOf = (hours: TruthHours[], d: Day): string => {
  const list = hours.filter((h) => h.day === d).sort((a, b) => a.open.localeCompare(b.open));
  if (list.length === 1 && list[0].open === '00:00' && (list[0].close === '24:00' || list[0].close === '00:00')) return '24 שעות';
  return list.map((h) => `${h.open}-${h.close}`).join(', ');
};

/** One line per day, Sunday first: "ראשון: 09:00-18:00" / "שבת: סגור". Empty when there are no hours at all. */
export function hoursPerDay(hours: TruthHours[]): string[] {
  if (!hours.length) return [];
  return DAYS.map((d) => `${DAY_HE[d]}: ${spansOf(hours, d) || 'סגור'}`);
}

/**
 * All the week in one line, neighbouring days with the same hours joined:
 * "ראשון-חמישי 09:00-18:00 · שישי 08:00-13:00 · שבת סגור". Empty when there are no hours at all.
 */
export function hoursOneLine(hours: TruthHours[]): string {
  if (!hours.length) return '';
  const groups: { from: Day; to: Day; text: string }[] = [];
  for (const d of DAYS) {
    const text = spansOf(hours, d) || 'סגור';
    const last = groups[groups.length - 1];
    if (last && last.text === text) last.to = d; else groups.push({ from: d, to: d, text });
  }
  return groups.map((g) => `${g.from === g.to ? DAY_HE[g.from] : `${DAY_HE[g.from]}-${DAY_HE[g.to]}`} ${g.text}`).join(' · ');
}

/**
 * A short description (most directories allow ~160 characters), made from the approved description
 * without AI: whole sentences from the start while they fit. When even the first sentence is too long,
 * it is cut at the last space that fits and ends with "…".
 */
export function shortDescription(text: string, max = SHORT_DESCRIPTION_MAX): string {
  const flat = (text ?? '').replace(/\s+/g, ' ').trim();
  if (flat.length <= max) return flat;
  const sentences = flat.match(/[^.!?]+(?:[.!?]+|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
  let out = '';
  for (const s of sentences) {
    const next = out ? `${out} ${s}` : s;
    if (next.length > max) break;
    out = next;
  }
  if (out) return out;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:–-]+$/, '')}…`;
}

const sameUrl = (a: string, b: string) => a.trim().replace(/\/+$/, '').toLowerCase() === b.trim().replace(/\/+$/, '').toLowerCase();

// ── The kit ──────────────────────────────────────────────────────────────────

export interface ListingKit {
  name: string;
  address: string;
  phone: string;
  phoneIntl: string;
  website: string;
  hoursLine: string;
  hoursDays: string[];
  shortDescription: string;
  categories: string[];
  logoUrl: string | null;
  photoUrls: string[];
}

export interface KitExtras {
  /** the business's own published landing page: the website when the card has none */
  pageUrl?: string | null;
  logoUrl?: string | null;
  photoUrls?: string[];
}

const httpUrl = (v: unknown): string | null => (typeof v === 'string' && /^https?:\/\/[^\s<>"']+$/i.test(v.trim()) ? v.trim() : null);

export function buildKit(card: TruthCard, extras: KitExtras = {}): ListingKit {
  const categories: string[] = [];
  for (const c of [card.category, ...(card.categories ?? [])]) {
    const t = (c ?? '').trim();
    if (t && !categories.includes(t)) categories.push(t);
  }
  const photos: string[] = [];
  for (const u of extras.photoUrls ?? []) { const ok = httpUrl(u); if (ok && !photos.includes(ok)) photos.push(ok); }
  return {
    name: card.name.trim(),
    address: card.address.trim(),
    phone: card.phone ? phoneLocal(card.phone) : '',
    phoneIntl: card.phone ? phoneIntl(card.phone) : '',
    website: httpUrl(card.website) ?? httpUrl(extras.pageUrl) ?? '',   // the card's website is what Google shows
    hoursLine: hoursOneLine(card.hours ?? []),
    hoursDays: hoursPerDay(card.hours ?? []),
    shortDescription: shortDescription(card.description ?? ''),
    categories: categories.slice(0, MAX_CATEGORIES),
    logoUrl: httpUrl(extras.logoUrl),
    photoUrls: photos.slice(0, MAX_PHOTOS),
  };
}

/** The images of a landing page row (`user_images` is an array or { hero_image_url, icon_urls }). */
export function pagePhotos(userImages: unknown): string[] {
  let v = userImages;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return []; } }
  const list: unknown[] = Array.isArray(v) ? v
    : v && typeof v === 'object' ? [(v as { hero_image_url?: unknown }).hero_image_url, ...(Array.isArray((v as { icon_urls?: unknown }).icon_urls) ? (v as { icon_urls: unknown[] }).icon_urls : [])]
      : [];
  return list.map(httpUrl).filter((x): x is string => !!x);
}

// ── What changed ─────────────────────────────────────────────────────────────

export type NapField = 'name' | 'phone' | 'address' | 'hours' | 'website';
export const NAP_FIELDS: readonly NapField[] = ['name', 'phone', 'address', 'hours', 'website'];
export const NAP_HE: Record<NapField, string> = { name: 'שם העסק', phone: 'טלפון', address: 'כתובת', hours: 'שעות פעילות', website: 'אתר' };

const phoneKey = (p: string) => normalizeIlPhone(p) ?? p.replace(/[^\d+]/g, '');
const textKey = (s: string) => (s ?? '').replace(/\s+/g, ' ').trim();

/** The details other directories hold that differ between two versions of the card, in a fixed order. */
export function changedNap(prev: TruthCard | null | undefined, next: TruthCard): NapField[] {
  if (!prev) return [];
  const out: NapField[] = [];
  if (textKey(prev.name) !== textKey(next.name)) out.push('name');
  if (phoneKey(prev.phone ?? '') !== phoneKey(next.phone ?? '')) out.push('phone');
  if (textKey(prev.address) !== textKey(next.address)) out.push('address');
  if (hoursOneLine(prev.hours ?? []) !== hoursOneLine(next.hours ?? [])) out.push('hours');
  if (!sameUrl(prev.website ?? '', next.website ?? '')) out.push('website');
  return out;
}

/** Merges a new change into a notice that is still showing: each field once, in the fixed order. */
export function mergeFields(a: readonly string[], b: readonly NapField[]): NapField[] {
  const set = new Set<string>([...a, ...b]);
  return NAP_FIELDS.filter((f) => set.has(f));
}

export interface StatusRow { directory: DirectoryId; status: ListingStatus; listingUrl: string | null }

/** Which directories get a reminder: the ones marked נשלח or פעיל, in the order of the checklist. */
export function remindTargets(rows: readonly StatusRow[]): (ListingDirectory & { listingUrl: string | null })[] {
  const by = new Map(rows.map((r) => [r.directory, r]));
  return LISTING_DIRECTORIES
    .filter((d) => { const s = by.get(d.id)?.status; return s === 'sent' || s === 'active'; })
    .map((d) => ({ ...d, listingUrl: by.get(d.id)?.listingUrl ?? null }));
}

/** The value of a changed field as it should be copied now. */
export function napValue(kit: ListingKit, f: NapField): string {
  if (f === 'hours') return kit.hoursLine || 'אין שעות פעילות';
  if (f === 'phone') return kit.phone || '—';
  return kit[f] || '—';
}

/** Same values, same key: an email for exactly these values is not sent twice. */
export function reminderKey(fields: readonly NapField[], kit: ListingKit): string {
  return fields.map((f) => `${f}=${napValue(kit, f)}`).join('|').slice(0, 2000);
}

/** A listing URL the owner pasted: http(s) only, one line, capped. '' clears it; null = not valid. */
export function cleanListingUrl(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string') return null;
  const s = v.trim();
  if (!s) return '';
  return s.length <= 500 && /^https?:\/\/[^\s<>"']+$/i.test(s) ? s : null;
}

// ── The reminder email ───────────────────────────────────────────────────────

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function buildReminderEmail(
  business: string, fields: readonly NapField[], kit: ListingKit, targets: ReturnType<typeof remindTargets>,
  dashboardUrl: string, footer: { html: string; text: string },
): { subject: string; html: string; text: string } {
  // \u200F after each comma keeps Latin names (Waze, Apple Maps) in reading order in a right-to-left line
  const names = targets.map((t) => t.name).join(',\u200F ');
  const biz = business.trim() || 'העסק שלכם';
  const subject = `עדכנתם את הפרטים של ${biz}. כדאי לעדכן גם ב: ${names}`.slice(0, 180);
  const lead = `עדכנתם את גוגל. כדאי לעדכן גם ב: ${names}.`;
  const why = 'כשהפרטים זהים בכל מקום, גוגל סומכת עליהם יותר, ולקוחות לא מתקשרים למספר ישן.';
  const values = fields.map((f) => ({ label: NAP_HE[f], value: napValue(kit, f) }));
  const link = (t: (typeof targets)[number]) => t.listingUrl || t.url;
  const text = [
    lead, why, '', 'הפרטים החדשים:', ...values.map((v) => `${v.label}: ${v.value}`), '',
    'איפה לעדכן:', ...targets.map((t) => `${t.name}: ${link(t)}`), '',
    `כל הפרטים מוכנים להעתקה בדשבורד: ${dashboardUrl}`, '', footer.text,
  ].join('\n');
  const html = `<div dir="rtl" style="font-family:Heebo,Arial,sans-serif;max-width:520px;margin:0 auto;color:#1e293b;line-height:1.6">
  <h2 style="margin:0 0 8px;font-size:20px">${esc(lead)}</h2>
  <p style="margin:0 0 16px">${esc(why)}</p>
  <p style="margin:0 0 4px;font-weight:600">הפרטים החדשים:</p>
  <ul style="margin:0 0 16px;padding:0 18px 0 0">${values.map((v) => `<li><b>${esc(v.label)}:</b> ${esc(v.value)}</li>`).join('')}</ul>
  <p style="margin:0 0 4px;font-weight:600">איפה לעדכן:</p>
  <ul style="margin:0 0 20px;padding:0 18px 0 0">${targets.map((t) => `<li><a href="${esc(link(t))}" style="color:#2E63F6">${esc(t.name)}</a></li>`).join('')}</ul>
  <p style="margin:0 0 24px"><a href="${esc(dashboardUrl)}" style="background:#2E63F6;color:#fff;border-radius:8px;padding:10px 18px;text-decoration:none;font-weight:600;display:inline-block">עדכון הפרטים ב-Waze ובמקומות נוספים</a></p>
  ${footer.html}
</div>`;
  return { subject, html, text };
}
