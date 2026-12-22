// The one contact sheet (README part 176, GX / M5): the rules behind ContactSheet.tsx. Pure: no React, no DOM, so
// scripts/test-v4-site.ts pins them.
//
// One form for the site's phone, WhatsApp (optional: "אותו מספר לוואטסאפ" is the default), email, address, opening
// hours and the main button. The checks are the editor's own (lib/pageContact.ts, the wizard's rules; the server
// checks again on save). For an account whose site is linked to its Google listing, the phone is the LISTING's
// phone: it is saved through the business-details path (the listing and the site change together), never as a
// separate site value; address and hours shown from the listing are read-only here (the hours have their own
// editor, the address is changed in Google itself).

import {
  contactChanges, contactDraftErrors, formatIlPhone, isCtaMethod,
  type ContactDraft, type ContactErrors, type CtaMethod, type DraftRules,
} from '../../../lib/pageContact';
import { normalizeIlPhone } from '../../../lib/pageInput';

export interface ContactForm extends ContactDraft {
  /** WhatsApp is the same number as the phone (the stored WhatsApp is then empty) */
  sameWhatsApp: boolean;
}

export const CONTACT_SHEET_MESSAGES = {
  whatsappMissing: 'כתבו את מספר הוואטסאפ, או סמנו "אותו מספר לוואטסאפ".',
} as const;

/** The form the sheet starts from: "אותו מספר" is on when no WhatsApp number of its own is stored (or it equals the phone). */
export function formFromDraft(d: ContactDraft): ContactForm {
  const wa = d.whatsapp.trim();
  const same = !wa || (!!normalizeIlPhone(wa) && normalizeIlPhone(wa) === normalizeIlPhone(d.phone));
  return { ...d, whatsapp: same ? '' : d.whatsapp, sameWhatsApp: same };
}

export function draftFromForm(f: ContactForm): ContactDraft {
  const { sameWhatsApp, ...d } = f;
  return { ...d, whatsapp: sameWhatsApp ? '' : d.whatsapp };
}

/** The sheet's errors: the editor's rules, and a separate WhatsApp number when "אותו מספר" is off. */
export function contactFormErrors(f: ContactForm, rules: DraftRules = {}): ContactErrors {
  const e = contactDraftErrors(draftFromForm(f), rules);
  if (!f.sameWhatsApp && !f.whatsapp.trim() && !e.whatsapp) e.whatsapp = CONTACT_SHEET_MESSAGES.whatsappMissing;
  return e;
}

export interface ContactPlan {
  /** the site's pending edits ({ 'contact.email': … }), saved with PATCH /api/landing/:id */
  site: Record<string, string>;
  /** the listing's phone, saved through the business details (Google and the site together); null = unchanged */
  googlePhone: string | null;
}

/**
 * What one "שמירה" writes. `googlePhone`: the account's site is linked to its Google listing, so the phone goes
 * through the business details and is NOT written to the site (the linked site shows the listing's phone).
 */
export function contactSavePlan(before: ContactDraft, after: ContactForm, opts: { googlePhone: boolean; rules?: DraftRules }): ContactPlan {
  const rules: DraftRules = { ...opts.rules, locked: { ...opts.rules?.locked, ...(opts.googlePhone ? { phone: true } : {}) } };
  const site = contactChanges(before, draftFromForm(after), rules);
  let googlePhone: string | null = null;
  if (opts.googlePhone) {
    const p = formatIlPhone(after.phone);
    if (normalizeIlPhone(p) !== normalizeIlPhone(before.phone)) googlePhone = p;
  }
  return { site, googlePhone };
}

/** The site's contact details as the editor computes them (LandingViewer: contactDraft), from GET /api/landing/:slug. */
export function contactDraftFromPage(page: {
  phone_number?: string | null; external_link?: string | null; page_goal?: string | null;
  ai_content?: { contact?: { phone?: string; whatsapp?: string; email?: string; address?: string; business_hours?: string; cta_type?: string } } | null;
}): ContactDraft {
  const c = page.ai_content?.contact ?? {};
  const hasLink = !!(page.external_link && /^https?:\/\//i.test(page.external_link));
  const cta: CtaMethod = isCtaMethod(c.cta_type) ? c.cta_type
    : hasLink && (page.page_goal === 'donation' || page.page_goal === 'direct_sale') ? 'link' : 'whatsapp';
  return {
    phone: c.phone || page.phone_number || '',
    whatsapp: c.whatsapp ?? '',
    email: c.email ?? '',
    address: c.address ?? '',
    business_hours: c.business_hours ?? '',
    cta_type: cta,
  };
}

/** The main button's choices, in words (verb-free nouns, as on the editor's panel). */
export const CTA_LABEL: Record<CtaMethod, string> = { whatsapp: 'וואטסאפ', phone: 'שיחה', email: 'אימייל', link: 'קישור' };
