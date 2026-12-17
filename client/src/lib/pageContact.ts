// A landing page's contact details and the links built from them (README part 166). Pure: no React, no DOM,
// so scripts/test-contact-edit.ts can pin it.
//
// Two numbers, two jobs: `contact.phone` is the number to CALL (tel:), `contact.whatsapp` (optional) is the
// WhatsApp number (wa.me). An empty WhatsApp number means "the same as the phone", which is how every page
// worked before part 166. The page editor's "פרטי קשר" panel edits them with the wizard's rules (pageInput.ts).
import { fieldError, normalizeIlPhone, phoneKind } from './pageInput';

export type CtaMethod = 'whatsapp' | 'phone' | 'email' | 'link';
export const CTA_METHODS: readonly CtaMethod[] = ['whatsapp', 'phone', 'email', 'link'];
export const isCtaMethod = (v: unknown): v is CtaMethod => typeof v === 'string' && (CTA_METHODS as readonly string[]).includes(v);

/** wa.me link for an Israeli number (0501234567 / +972...), or null when there is no number. */
export function buildWhatsAppUrl(phone: string | null | undefined, message: string): string | null {
  const digits = (phone ?? '').replace(/\D/g, '');
  if (!digits) return null;
  const intl = digits.startsWith('972') ? digits : `972${digits.replace(/^0/, '')}`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(message)}`;
}

/** A tel: link, or null when the text holds no digits (never a dead tel:). */
export function telHref(phone: string | null | undefined): string | null {
  const p = (phone ?? '').trim();
  return /\d/.test(p) ? `tel:${p}` : null;
}

export interface ContactLinkInput {
  /** The page's own phone (contact.phone, else the phone_number column). WhatsApp falls back to it. */
  phone: string;
  /** The number to call when it differs from the page's own (the Google card's, README part 143). Default: phone. */
  callPhone?: string;
  /** contact.whatsapp; empty = the same as `phone`. */
  whatsapp?: string;
  email?: string;
  /** The page's external link, already checked as a safe http(s) URL. */
  externalLink?: string | null;
  /** contact.cta_type as stored (anything; unknown values fall back). */
  ctaType?: string;
  pageGoal?: string | null;
  /** The WhatsApp opening message. */
  waMessage: string;
}

export interface ContactLinks {
  ctaMethod: CtaMethod;
  /** The number WhatsApp opens: contact.whatsapp, else the phone. */
  waNumber: string;
  waUrl: string | null;
  callHref: string | null;
  /** The main button's target; '#' only when the page has no way in at all. */
  primaryCtaHref: string;
  /** The main button is not WhatsApp (brand colour, not green). */
  useExternalLink: boolean;
  showFab: boolean;
}

/**
 * The main button follows the owner's choice and cascades to whatever exists, never to a dead link:
 * chosen method → WhatsApp → email → call → link → '#'.
 */
export function contactLinks(i: ContactLinkInput): ContactLinks {
  const phone = (i.phone ?? '').trim();
  const waNumber = (i.whatsapp ?? '').trim() || phone;
  const waUrl = buildWhatsAppUrl(waNumber, i.waMessage);
  const callHref = telHref(i.callPhone || phone);
  const email = (i.email ?? '').trim();
  const link = i.externalLink || null;
  const ctaMethod: CtaMethod = isCtaMethod(i.ctaType)
    ? i.ctaType
    : link && (i.pageGoal === 'donation' || i.pageGoal === 'direct_sale') ? 'link' : 'whatsapp';
  const primaryCtaHref =
    (ctaMethod === 'email' && email ? `mailto:${email}`
    : ctaMethod === 'phone' && callHref ? callHref
    : ctaMethod === 'link' && link ? link
    : waUrl)
    ?? (email ? `mailto:${email}` : callHref ?? link ?? '#');
  const useExternalLink = !primaryCtaHref.startsWith('https://wa.me/');
  return { ctaMethod, waNumber, waUrl, callHref, primaryCtaHref, useExternalLink, showFab: primaryCtaHref !== '#' };
}

/** An Israeli number as people read it (050-1234567, 03-1234567, 1-700-123-456); anything else as typed. */
export function formatIlPhone(raw: string): string {
  const n = normalizeIlPhone(raw);
  if (!n) return raw.trim();
  const kind = phoneKind(n);
  if (kind === 'special') return `${n.slice(0, 1)}-${n.slice(1, 4)}-${n.slice(4, 7)}-${n.slice(7)}`;
  if (kind === 'landline') return `${n.slice(0, 2)}-${n.slice(2)}`;
  return `${n.slice(0, 3)}-${n.slice(3)}`;
}

// ─── The editor panel ─────────────────────────────────────────────────────────

export interface ContactDraft {
  phone: string;
  whatsapp: string;
  email: string;
  address: string;
  business_hours: string;
  cta_type: CtaMethod;
}
export type ContactKey = keyof ContactDraft;
export type ContactErrors = Partial<Record<ContactKey, string>>;

/** The ai_content paths the panel writes. Contact details are never translated: always the source page's. */
export const CONTACT_EDIT_PATHS: readonly string[] = ['contact.phone', 'contact.whatsapp', 'contact.email', 'contact.address', 'contact.business_hours', 'contact.cta_type'];
export const isContactEditPath = (p: string): boolean => CONTACT_EDIT_PATHS.includes(p);

export const CONTACT_MESSAGES = {
  emailForCta: 'הכפתור הראשי שולח אימייל, לכן צריך למלא כתובת אימייל.',
  linkForCta: 'לדף אין קישור, לכן הכפתור הראשי לא יכול לפתוח קישור. בחרו וואטסאפ, שיחה או אימייל.',
  ctaUnknown: 'בחרו מה הכפתור הראשי עושה: וואטסאפ, שיחה, אימייל או קישור.',
} as const;

export interface DraftRules {
  /** Fields that come from the Google card: shown read-only, never checked or written. */
  locked?: Partial<Record<'phone' | 'address' | 'business_hours', boolean>>;
  /** The page has an external link ("קישור" may be chosen). */
  hasLink?: boolean;
}

/** The panel's errors, with the wizard's rules (the server checks the same again). */
export function contactDraftErrors(d: ContactDraft, rules: DraftRules = {}): ContactErrors {
  const e: ContactErrors = {};
  const set = (k: ContactKey, m: string | null) => { if (m) e[k] = m; };
  if (!rules.locked?.phone) set('phone', fieldError('phone_number', d.phone, { required: true }));
  set('whatsapp', fieldError('phone_number', d.whatsapp));
  set('email', fieldError('email', d.email));
  if (!rules.locked?.address) set('address', fieldError('address', d.address));
  if (!rules.locked?.business_hours) set('business_hours', fieldError('business_hours', d.business_hours));
  if (!isCtaMethod(d.cta_type)) set('cta_type', CONTACT_MESSAGES.ctaUnknown);
  else if (d.cta_type === 'email' && !d.email.trim() && !e.email) e.email = CONTACT_MESSAGES.emailForCta;
  else if (d.cta_type === 'link' && !rules.hasLink) e.cta_type = CONTACT_MESSAGES.linkForCta;
  return e;
}

/**
 * The pending edits ({ 'contact.phone': '050-1234567', ... }) for what the owner changed. Phones are stored in
 * the readable form; a WhatsApp number equal to the phone is stored empty ("the same as the phone").
 */
export function contactChanges(before: ContactDraft, after: ContactDraft, rules: DraftRules = {}): Record<string, string> {
  const out: Record<string, string> = {};
  const phone = rules.locked?.phone ? before.phone.trim() : formatIlPhone(after.phone);
  let wa = after.whatsapp.trim() ? formatIlPhone(after.whatsapp) : '';
  if (wa && normalizeIlPhone(wa) && normalizeIlPhone(wa) === normalizeIlPhone(phone)) wa = '';
  const next: ContactDraft = {
    phone,
    whatsapp: wa,
    email: after.email.trim(),
    address: rules.locked?.address ? before.address : after.address.trim(),
    business_hours: rules.locked?.business_hours ? before.business_hours : after.business_hours.trim(),
    cta_type: after.cta_type,
  };
  for (const k of Object.keys(next) as ContactKey[]) {
    if (next[k] !== (before[k] ?? '').trim()) out[`contact.${k}`] = next[k];
  }
  return out;
}

/** Server field_errors ({ 'contact.phone': '...' }) as the panel's keys. */
export function contactErrorsFromServer(fieldErrors: Record<string, string> | null | undefined): ContactErrors {
  const out: ContactErrors = {};
  for (const [k, v] of Object.entries(fieldErrors ?? {})) {
    const m = k.match(/^contact\.(phone|whatsapp|email|address|business_hours|cta_type)$/);
    if (m && typeof v === 'string') out[m[1] as ContactKey] = v;
  }
  return out;
}
