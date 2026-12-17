// The page editor's "פרטי קשר" panel and a separate WhatsApp number (README part 166). Pure: no network,
// no database. Run: npx tsx scripts/test-contact-edit.ts
import assert from 'assert';
import { CTA_TYPE_ERROR, validateContentEdit } from '../src/utils/pageEditInput';
import { INPUT_MESSAGES } from '../src/shared/pageInput';
import { flattenTranslatable } from '../src/services/landingLanguages';
import type { AiContent } from '../src/services/ai.service';
import {
  CONTACT_MESSAGES, buildWhatsAppUrl, contactChanges, contactDraftErrors, contactErrorsFromServer, contactLinks, formatIlPhone,
  isContactEditPath, telHref, type ContactDraft,
} from '../client/src/lib/pageContact';

let passed = 0;
const t = (name: string, fn: () => void) => { fn(); passed++; void name; };

// ── Server: contact.whatsapp has the phone's rules ──────────────────────────────
const PAGE = { hero: { title: 'כותרת' }, contact: { phone: '050-1234567', email: 'a@b.co.il', cta_type: 'whatsapp' } };
const withContact = (c: Record<string, string>) => ({ ...PAGE, contact: { ...PAGE.contact, ...c } });

t('a valid WhatsApp number is accepted', () => {
  assert.deepEqual(validateContentEdit(PAGE, withContact({ whatsapp: '052-7654321' })), {});
  assert.deepEqual(validateContentEdit(PAGE, withContact({ whatsapp: '+972 52 765 4321' })), {});
});
t('an invalid WhatsApp number is refused with the phone message', () => {
  assert.equal(validateContentEdit(PAGE, withContact({ whatsapp: 'abc' }))['contact.whatsapp'], INPUT_MESSAGES.phone);
  assert.equal(validateContentEdit(PAGE, withContact({ whatsapp: '+1 212 555 0100' }))['contact.whatsapp'], INPUT_MESSAGES.phone, 'a foreign number');
  assert.equal(validateContentEdit(PAGE, withContact({ whatsapp: '050-123' }))['contact.whatsapp'], INPUT_MESSAGES.phone, 'too short');
});
t('an emptied WhatsApp number is fine (= the phone)', () => {
  const stored = withContact({ whatsapp: '052-7654321' });
  assert.deepEqual(validateContentEdit(stored, withContact({ whatsapp: '' })), {});
});
t('an old stored bad WhatsApp value does not block other edits', () => {
  const stored = withContact({ whatsapp: 'not a number' });
  assert.deepEqual(validateContentEdit(stored, { ...stored, hero: { title: 'חדש' } }), {});
});
t('cta_type must be one the page understands', () => {
  assert.deepEqual(validateContentEdit(PAGE, withContact({ cta_type: 'phone' })), {});
  assert.deepEqual(validateContentEdit(PAGE, withContact({ cta_type: 'email' })), {});
  assert.equal(validateContentEdit(PAGE, withContact({ cta_type: 'fax' }))['contact.cta_type'], CTA_TYPE_ERROR);
  assert.deepEqual(validateContentEdit(PAGE, withContact({ cta_type: '' })), {}, 'empty = the default');
});

// ── Links: call and WhatsApp on separate numbers ────────────────────────────────
const MSG = 'שלום';
t('separate numbers: wa.me opens the WhatsApp number, tel: dials the phone', () => {
  const l = contactLinks({ phone: '03-1234567', whatsapp: '052-7654321', waMessage: MSG, ctaType: 'whatsapp' });
  assert.equal(l.waNumber, '052-7654321');
  assert.ok(l.waUrl?.startsWith('https://wa.me/972527654321?text='), l.waUrl ?? '');
  assert.equal(l.callHref, 'tel:03-1234567');
  assert.equal(l.primaryCtaHref, l.waUrl);
  assert.equal(l.useExternalLink, false);
  assert.equal(l.showFab, true);
  const call = contactLinks({ phone: '03-1234567', whatsapp: '052-7654321', waMessage: MSG, ctaType: 'phone' });
  assert.equal(call.primaryCtaHref, 'tel:03-1234567', 'the call button dials the phone, not the WhatsApp number');
  assert.equal(call.useExternalLink, true);
  assert.ok(call.waUrl?.includes('972527654321'), 'WhatsApp is still there as the second way in');
});
t('no WhatsApp number: WhatsApp opens the phone (every page before part 166)', () => {
  const l = contactLinks({ phone: '050-1234567', waMessage: MSG });
  assert.ok(l.waUrl?.startsWith('https://wa.me/972501234567'));
  assert.equal(l.ctaMethod, 'whatsapp');
});
t('the Google card number is dialled, WhatsApp keeps the page number', () => {
  const l = contactLinks({ phone: '050-1234567', callPhone: '03-7777777', waMessage: MSG, ctaType: 'phone' });
  assert.equal(l.primaryCtaHref, 'tel:03-7777777');
  assert.ok(l.waUrl?.includes('972501234567'));
});
t('a WhatsApp-only page works and never has a dead tel:', () => {
  for (const ctaType of ['whatsapp', 'phone', undefined]) {
    const l = contactLinks({ phone: '', whatsapp: '052-7654321', waMessage: MSG, ctaType });
    assert.equal(l.callHref, null, 'no tel: without a phone');
    assert.ok(l.primaryCtaHref.startsWith('https://wa.me/972527654321'), `${ctaType}: ${l.primaryCtaHref}`);
    assert.equal(l.useExternalLink, false, 'the WhatsApp button keeps its green');
    assert.equal(l.showFab, true);
  }
});
t('the cascade: chosen method missing → what exists', () => {
  assert.equal(contactLinks({ phone: '', waMessage: MSG, ctaType: 'email', email: 'x@y.co.il' }).primaryCtaHref, 'mailto:x@y.co.il');
  assert.equal(contactLinks({ phone: '', waMessage: MSG, ctaType: 'whatsapp', email: 'x@y.co.il' }).primaryCtaHref, 'mailto:x@y.co.il');
  assert.equal(contactLinks({ phone: '', waMessage: MSG, ctaType: 'link', externalLink: 'https://shop.co.il/' }).primaryCtaHref, 'https://shop.co.il/');
  assert.ok(contactLinks({ phone: '050-1234567', waMessage: MSG, ctaType: 'link' }).primaryCtaHref.startsWith('https://wa.me/'), 'link chosen but none: WhatsApp');
  const none = contactLinks({ phone: '', waMessage: MSG });
  assert.equal(none.primaryCtaHref, '#');
  assert.equal(none.showFab, false, 'nothing usable = no floating button');
  assert.equal(contactLinks({ phone: '', waMessage: MSG, externalLink: 'https://give.org.il/', pageGoal: 'donation' }).ctaMethod, 'link', 'the old donation default');
  assert.equal(contactLinks({ phone: '050-1234567', waMessage: MSG, ctaType: 'nonsense' }).ctaMethod, 'whatsapp', 'an unknown stored value falls back');
});
t('helpers', () => {
  assert.equal(telHref('  '), null);
  assert.equal(telHref('---'), null);
  assert.equal(buildWhatsAppUrl('', MSG), null);
  assert.ok(buildWhatsAppUrl('+972-52-765-4321', MSG)?.startsWith('https://wa.me/972527654321'));
  assert.equal(formatIlPhone('0527654321'), '052-7654321');
  assert.equal(formatIlPhone('+972 3 123 4567'), '03-1234567');
  assert.equal(formatIlPhone('1700123456'), '1-700-123-456');
  assert.equal(formatIlPhone(' 077-1234567 '), '077-1234567');
  assert.equal(formatIlPhone('abc'), 'abc', 'not a number: as typed (the error says why)');
});

// ── The panel's rules and what it writes ────────────────────────────────────────
const D: ContactDraft = { phone: '050-1234567', whatsapp: '', email: '', address: 'הרצל 1, חיפה', business_hours: 'א׳-ה׳ 9-18', cta_type: 'whatsapp' };
t('the panel uses the wizard rules', () => {
  assert.deepEqual(contactDraftErrors(D), {});
  assert.equal(contactDraftErrors({ ...D, phone: '' }).phone, INPUT_MESSAGES.required, 'the phone is required');
  assert.equal(contactDraftErrors({ ...D, phone: '12' }).phone, INPUT_MESSAGES.phone);
  assert.equal(contactDraftErrors({ ...D, whatsapp: 'x' }).whatsapp, INPUT_MESSAGES.phone);
  assert.equal(contactDraftErrors({ ...D, email: 'a@' }).email, INPUT_MESSAGES.email);
  assert.equal(contactDraftErrors({ ...D, address: 'א\nב' }).address, INPUT_MESSAGES.oneLine);
  assert.ok(contactDraftErrors({ ...D, business_hours: 'x'.repeat(501) }).business_hours);
  assert.equal(contactDraftErrors({ ...D, cta_type: 'email' }).email, CONTACT_MESSAGES.emailForCta, 'email button needs an email');
  assert.equal(contactDraftErrors({ ...D, cta_type: 'link' }).cta_type, CONTACT_MESSAGES.linkForCta, 'no link on the page');
  assert.deepEqual(contactDraftErrors({ ...D, cta_type: 'link' }, { hasLink: true }), {});
});
t('card fields are not checked (read-only)', () => {
  const locked = { locked: { phone: true, address: true, business_hours: true } };
  assert.deepEqual(contactDraftErrors({ ...D, phone: '', address: 'א\nב' }, locked), {});
});
t('only what changed is written; phones in the readable form', () => {
  assert.deepEqual(contactChanges(D, D), {});
  assert.deepEqual(contactChanges(D, { ...D, whatsapp: '0527654321', cta_type: 'phone' }), { 'contact.whatsapp': '052-7654321', 'contact.cta_type': 'phone' });
  assert.deepEqual(contactChanges(D, { ...D, phone: '+972 3 123 4567' }), { 'contact.phone': '03-1234567' });
  assert.deepEqual(contactChanges(D, { ...D, whatsapp: '050 123 4567' }), {}, 'WhatsApp = the phone is stored empty');
  assert.deepEqual(contactChanges({ ...D, whatsapp: '052-7654321' }, { ...D, whatsapp: '' }), { 'contact.whatsapp': '' }, 'emptied');
});
t('card fields are never written from the panel', () => {
  const locked = { locked: { phone: true, address: true, business_hours: true } };
  assert.deepEqual(contactChanges(D, { ...D, phone: '03-9999999', address: 'אחר', business_hours: 'אחר', email: 'a@b.co.il' }, locked), { 'contact.email': 'a@b.co.il' });
});
t("the panel's changes pass the server check", () => {
  const stored = { ...PAGE, contact: { ...D } };
  const ch = contactChanges(D, { ...D, whatsapp: '0527654321', email: 'info@biz.co.il', cta_type: 'email' });
  const next = { ...stored, contact: { ...stored.contact } as Record<string, string> };
  for (const [k, v] of Object.entries(ch)) next.contact[k.slice('contact.'.length)] = v;
  assert.deepEqual(validateContentEdit(stored, next), {});
});
t('server errors map back to the panel fields', () => {
  assert.deepEqual(contactErrorsFromServer({ 'contact.whatsapp': 'x', 'hero.title': 'y', 'contact.cta_type': 'z' }), { whatsapp: 'x', cta_type: 'z' });
  assert.deepEqual(contactErrorsFromServer(undefined), {});
});

// ── Translations: contact values come from the source page ──────────────────────
t('phone, WhatsApp, email, address and the button choice are never sent for translation', () => {
  const flat = flattenTranslatable({ hero: { title: 'x' }, contact: { phone: '050-1234567', whatsapp: '052-7654321', email: 'a@b.co.il', address: 'הרצל 1', cta_type: 'phone' } } as unknown as AiContent);
  for (const k of ['contact.phone', 'contact.whatsapp', 'contact.email', 'contact.address', 'contact.cta_type']) assert.ok(!(k in flat), k);
  assert.ok(isContactEditPath('contact.whatsapp') && isContactEditPath('contact.cta_type') && !isContactEditPath('contact.whatsapp_message'));
});

console.log(`test-contact-edit: ${passed} checks passed`);
