// The ONE contact sheet (README part 176, GX / M5): phone, WhatsApp (optional, "אותו מספר לוואטסאפ" by default),
// email, address, opening hours and what the main button does. Used from "האתר שלי" › "פרטי קשר והכפתור הראשי",
// from the home's "טלפון ווואטסאפ" and "שעות פתיחה" shortcuts, and by the site editor's "פרטי קשר" tool (the
// editor passes its own save, so the change joins its other pending edits). The Google area (stage 3) may open it
// too: it is exported from here.
//
// For an account whose site is linked to its Google listing, the phone is saved through the business details
// (the listing and the site change together, README part 143), the hours have the listing's own editor inside the
// sheet, and the address is shown read-only (Google does not let Pagey change it). Everything else is the site's.
// The rules are contactForm.ts (the editor's own checks; the server checks again).
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, ExternalLink, Loader2, Lock, Mail, MessageCircle, Phone } from 'lucide-react';
import { type ContactDraft, type ContactErrors, type CtaMethod } from '../../../lib/pageContact';
import { PAGE_INPUT_LIMITS } from '../../../lib/pageInput';
import { Sheet } from '../ui';
import { CTA_LABEL, contactFormErrors, contactSavePlan, formFromDraft, type ContactForm } from './contactForm';
import './sheets.css';

export type ContactSaveResult = { ok: true } | { ok: false; error?: string; fieldErrors?: ContactErrors };

export interface ContactSheetProps {
  open: boolean;
  onClose: () => void;
  /** the site's values (in the editor: with its pending edits applied) */
  initial: ContactDraft;
  /** the site has an external link: "קישור" may be the main button */
  hasLink: boolean;
  /** writes the site's changes ({ 'contact.email': … }) */
  saveSite: (changes: Record<string, string>) => Promise<ContactSaveResult>;
  /** Google-linked: the phone goes to the listing (and from it to the site); answers null = saved, or a sentence */
  googlePhone?: ((phone: string) => Promise<string | null>) | null;
  /** values that come from the listing and are not changed here (read-only, with where they change) */
  locked?: { address?: string | null; business_hours?: string | null; phone?: string | null };
  lockedNote?: ReactNode;
  /** the listing's own hours editor, shown in place of the hours field (dashboard, Google-linked) */
  hoursSlot?: ReactNode;
  /** called after "נשמר" was shown */
  onSaved?: () => void;
  /** the editor: other edits wait, and one save takes them too */
  otherPending?: boolean;
  /** the editor shows another language: contact details are the same in every language */
  otherLanguage?: boolean;
  /** busy state while the site's data loads (dashboard) */
  loading?: boolean;
  loadError?: string | null;
}

const SAVED_MS = 1100;

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div className="v4f-field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && <p id={`${id}-hint`} className="v4f-hint">{hint}</p>}
      {error && <p id={`${id}-err`} className="v4f-err">{error}</p>}
    </div>
  );
}

function Locked({ label, value, note }: { label: string; value: string; note: ReactNode }) {
  return (
    <div className="v4f-field">
      <p className="v4f-label">{label}</p>
      <div className="v4f-locked"><Lock size={16} aria-hidden /><span dir="auto">{value}</span></div>
      <p className="v4f-hint">{note}</p>
    </div>
  );
}

function Form(p: ContactSheetProps & { status: 'idle' | 'saving' | 'saved' | 'error'; setStatus: (s: 'idle' | 'saving' | 'saved' | 'error') => void; formId: string }) {
  const uid = useId();
  const id = (k: string) => `${uid}-${k}`;
  const [form, setForm] = useState<ContactForm>(() => formFromDraft(p.initial));
  const [errors, setErrors] = useState<ContactErrors>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current) window.clearTimeout(timer.current); }, []);
  const locked = { phone: !!p.locked?.phone && !p.googlePhone, address: !!p.locked?.address, business_hours: !!p.locked?.business_hours || !!p.hoursSlot };
  const rules = { locked, hasLink: p.hasLink };

  const set = <K extends keyof ContactForm>(k: K, v: ContactForm[K]) => {
    const next = { ...form, [k]: v };
    setForm(next);
    if (tried) setErrors(contactFormErrors(next, rules));
  };
  const focusFirst = (e: ContactErrors) => {
    const k = Object.keys(e)[0];
    if (k) box.current?.querySelector<HTMLElement>(`[data-field="${k}"]`)?.focus();
  };

  async function submit() {
    if (p.status === 'saving' || p.status === 'saved') return;
    setTried(true); setGeneral(null);
    const e = contactFormErrors(form, rules);
    setErrors(e);
    if (Object.keys(e).length) { focusFirst(e); return; }
    const plan = contactSavePlan(p.initial, form, { googlePhone: !!p.googlePhone, rules });
    if (!plan.googlePhone && !Object.keys(plan.site).length) { p.setStatus('saved'); timer.current = window.setTimeout(() => p.onSaved?.(), SAVED_MS); return; }
    p.setStatus('saving');
    if (plan.googlePhone && p.googlePhone) {
      const err = await p.googlePhone(plan.googlePhone);
      if (err) { p.setStatus('error'); const fe = { phone: err }; setErrors(fe); focusFirst(fe); return; }
    }
    if (Object.keys(plan.site).length) {
      let r: ContactSaveResult;
      try { r = await p.saveSite(plan.site); } catch { r = { ok: false }; }
      if (!r.ok) {
        p.setStatus('error');
        const fe = r.fieldErrors ?? {};
        setErrors(fe);
        setGeneral(Object.keys(fe).length ? 'לא נשמר: תקנו את השדות המסומנים ונסו שוב.' : (r.error ?? 'לא הצלחנו לשמור. בדקו את החיבור ונסו שוב.'));
        focusFirst(fe);
        return;
      }
    }
    p.setStatus('saved');
    timer.current = window.setTimeout(() => p.onSaved?.(), SAVED_MS);
  }

  const input = (k: keyof ContactDraft, o: { type?: string; ltr?: boolean; inputMode?: 'tel' | 'email' | 'text'; autoComplete?: string; placeholder?: string; max?: number; multiline?: boolean; hint?: boolean }) => {
    const describedBy = [errors[k] ? `${id(k)}-err` : '', o.hint ? `${id(k)}-hint` : ''].filter(Boolean).join(' ') || undefined;
    const common = {
      id: id(k), 'data-field': k, value: form[k] as string, dir: o.ltr ? 'ltr' : 'auto', placeholder: o.placeholder, maxLength: o.max,
      'aria-invalid': !!errors[k], 'aria-describedby': describedBy, className: 'v4f-input',
    };
    return o.multiline
      ? <textarea {...common} rows={3} onChange={(e) => set(k, e.target.value)} />
      : <input {...common} type={o.type ?? 'text'} inputMode={o.inputMode} autoComplete={o.autoComplete} onChange={(e) => set(k, e.target.value)} />;
  };

  const ctas: { id: CtaMethod; icon: ReactNode }[] = [
    { id: 'whatsapp', icon: <MessageCircle size={18} aria-hidden /> },
    { id: 'phone', icon: <Phone size={18} aria-hidden /> },
    { id: 'email', icon: <Mail size={18} aria-hidden /> },
    ...(p.hasLink || form.cta_type === 'link' ? [{ id: 'link' as const, icon: <ExternalLink size={18} aria-hidden /> }] : []),
  ];

  return (
    <form id={p.formId} ref={box} className="v4f" noValidate onSubmit={(e) => { e.preventDefault(); void submit(); }} data-sheet="contact">
      {p.otherLanguage && <p className="v4-card v4-banner" data-tone="info">פרטי הקשר זהים בכל השפות של האתר. מה שתשנו כאן ישתנה בכולן.</p>}
      {p.locked?.phone && !p.googlePhone
        ? <Locked label="טלפון" value={p.locked.phone} note={p.lockedNote} />
        : (
          <Field id={id('phone')} label="טלפון" error={errors.phone}>
            {input('phone', { type: 'tel', ltr: true, inputMode: 'tel', autoComplete: 'tel', placeholder: '050-1234567', max: PAGE_INPUT_LIMITS.phone_number + 10 })}
          </Field>
        )}
      <label className="v4f-check">
        <input type="checkbox" checked={form.sameWhatsApp} onChange={(e) => set('sameWhatsApp', e.target.checked)} />
        <span>אותו מספר לוואטסאפ</span>
      </label>
      {!form.sameWhatsApp && (
        <Field id={id('whatsapp')} label="וואטסאפ" error={errors.whatsapp}>
          {input('whatsapp', { type: 'tel', ltr: true, inputMode: 'tel', placeholder: '050-1234567', max: PAGE_INPUT_LIMITS.phone_number + 10 })}
        </Field>
      )}
      {p.googlePhone && <p className="v4f-ok"><Check size={18} aria-hidden />הטלפון מתעדכן גם בכרטיס בגוגל וגם באתר. הוואטסאפ והכפתור הראשי הם של האתר.</p>}
      <Field id={id('email')} label="אימייל (לא חובה)" error={errors.email}>
        {input('email', { type: 'email', ltr: true, inputMode: 'email', autoComplete: 'email', placeholder: 'info@mybusiness.co.il', max: PAGE_INPUT_LIMITS.email })}
      </Field>
      {p.locked?.address
        ? <Locked label="כתובת" value={p.locked.address} note={p.lockedNote} />
        : (
          <Field id={id('address')} label="כתובת (לא חובה)" error={errors.address}>
            {input('address', { placeholder: 'רחוב הרצל 10, תל אביב', max: PAGE_INPUT_LIMITS.address, autoComplete: 'street-address' })}
          </Field>
        )}
      {p.hoursSlot ? (
        <div className="v4f-field" data-hours-slot>
          <p className="v4f-hint">לשעות יש שמירה משלהן, והן מתעדכנות גם בגוגל וגם באתר.</p>
          {p.hoursSlot}
        </div>
      ) : p.locked?.business_hours
        ? <Locked label="שעות פתיחה" value={p.locked.business_hours} note={p.lockedNote} />
        : (
          <Field id={id('business_hours')} label="שעות פתיחה (לא חובה)" error={errors.business_hours}>
            {input('business_hours', { multiline: true, placeholder: 'א׳-ה׳ 09:00-18:00', max: PAGE_INPUT_LIMITS.business_hours })}
          </Field>
        )}
      <fieldset className="v4f-field v4f-cta">
        <legend className="v4f-label">הכפתור הראשי באתר</legend>
        <div role="radiogroup" aria-describedby={errors.cta_type ? `${id('cta')}-err` : `${id('cta')}-hint`} className="v4f-seg">
          {ctas.map((o) => {
            const on = form.cta_type === o.id;
            return (
              <button key={o.id} type="button" role="radio" aria-checked={on} data-field={on ? 'cta_type' : undefined} onClick={() => set('cta_type', o.id)}>
                {o.icon}{CTA_LABEL[o.id]}
              </button>
            );
          })}
        </div>
        <p id={`${id('cta')}-hint`} className="v4f-hint">רוב העסקים בוחרים וואטסאפ או שיחה. את הטקסט על הכפתור משנים בלחיצה עליו באתר.</p>
        {errors.cta_type && <p id={`${id('cta')}-err`} className="v4f-err">{errors.cta_type}</p>}
      </fieldset>
      <div role="status" aria-live="polite" className="v4f-status">
        {general && <span className="v4f-err">{general}</span>}
        {p.status === 'saved' && <span className="v4f-ok-t">נשמר.</span>}
        {(p.status === 'idle' || p.status === 'saving') && p.otherPending && <span className="v4f-hint">השמירה תשמור גם את השינויים האחרים שעשיתם באתר.</span>}
      </div>
    </form>
  );
}

export default function ContactSheet(p: ContactSheetProps) {
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const formId = useId();
  useEffect(() => { if (p.open) setStatus('idle'); }, [p.open]);
  const foot = !p.loading && !p.loadError ? (
    <button type="submit" form={formId} className="v4-btn v4-pri" disabled={status === 'saving' || status === 'saved'} aria-busy={status === 'saving'} data-contact-save={status}>
      {status === 'saving' && <><Loader2 size={20} className="v4-spin" aria-hidden />שומרים…</>}
      {status === 'saved' && <><Check size={20} aria-hidden />נשמר</>}
      {status === 'error' && 'שמירה שוב'}
      {status === 'idle' && 'שמירה'}
    </button>
  ) : undefined;
  return (
    <Sheet open={p.open} title="פרטי קשר והכפתור הראשי" onClose={p.onClose} foot={foot}>
      {p.loading ? <p className="v4-lead" role="status">טוענים את פרטי הקשר…</p>
        : p.loadError ? <p className="v4-lead" role="alert">{p.loadError}</p>
          : <Form {...p} status={status} setStatus={setStatus} formId={formId} />}
    </Sheet>
  );
}
