// The page editor's "פרטי קשר" panel (README part 166): the call number, a separate WhatsApp number, email,
// address, opening hours and what the main button does. A sheet from the bottom on a phone, a side panel on a
// wide screen. "שמירה" (README part 168) saves at once: the changes go with every other pending edit of the page
// in one save (PATCH /api/landing/:id, checked again there), with saving / saved / error shown on the button.
// A field the server refuses keeps the panel open with the reason under the field; the changes stay pending.
//
// A page linked to the Google business card (README part 143) shows the card's phone, address and hours: here
// they are read-only, with a way to the dashboard where the card is edited.
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, Lock, Mail, Phone, ExternalLink, X } from 'lucide-react';
import {
  contactChanges, contactDraftErrors, type ContactDraft, type ContactErrors, type ContactKey, type CtaMethod, type DraftRules,
} from '../lib/pageContact';
import { PAGE_INPUT_LIMITS } from '../lib/pageInput';

export const CARD_NOTE = 'מגיע מהכרטיס בגוגל, משנים אותו בדשבורד';
export const CARD_DASHBOARD_HREF = '/dashboard?area=business';
/** How long "נשמר" stays on the button before the panel closes. */
export const SAVED_CLOSE_MS = 1200;

/** What the editor's save answered: ok, or not, with the contact fields the server refused. */
export type SaveOutcome = { ok: true } | { ok: false; fieldErrors?: ContactErrors };

interface Props {
  /** The source page's values (never a translation), with pending edits already applied. */
  initial: ContactDraft;
  /** Values that come from the Google card, shown read-only (null = the page's own, editable). */
  card: { phone: string | null; address: string | null; business_hours: string | null };
  hasLink: boolean;
  /** Errors the server answered with on the last save. */
  serverErrors?: ContactErrors;
  /** The page is shown in another language: contact details are the same in every language. */
  otherLanguage?: boolean;
  /** Saves these changes together with every other pending edit of the page. */
  onSave: (changes: Record<string, string>) => Promise<SaveOutcome>;
  /** Called a moment after a successful save (the panel shows "נשמר" first). */
  onSaved: () => void;
  onClose: () => void;
  /** Other edits are waiting in the editor: the save takes them too (a short note says so). */
  otherPending?: boolean;
}

function WhatsAppGlyph() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden className="flex-shrink-0">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.2-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.3-.2-.5-.3Z" />
    </svg>
  );
}

export default function ContactEditPanel({ initial, card, hasLink, serverErrors, otherLanguage, onSave, onSaved, onClose, otherPending }: Props) {
  const [draft, setDraft] = useState<ContactDraft>(initial);
  const [errors, setErrors] = useState<ContactErrors>(serverErrors ?? {});
  const [tried, setTried] = useState(!!serverErrors && Object.keys(serverErrors).length > 0);
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const closeTimer = useRef<number | null>(null);
  useEffect(() => () => { if (closeTimer.current) window.clearTimeout(closeTimer.current); }, []);
  const firstRef = useRef<HTMLElement | null>(null);
  const busyRef = useRef(false);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const rules: DraftRules = {
    locked: { phone: !!card.phone, address: !!card.address, business_hours: !!card.business_hours },
    hasLink,
  };

  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    firstRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busyRef.current) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const set = (k: ContactKey, v: string) => {
    const next = { ...draft, [k]: v } as ContactDraft;
    setDraft(next);
    // after the first try, errors follow the typing (a fixed field loses its error at once)
    if (tried) setErrors(contactDraftErrors(next, rules));
  };

  const focusField = (k: string) => panelRef.current?.querySelector<HTMLElement>(`[data-field="${k}"]`)?.focus();

  async function apply() {
    if (busyRef.current || status === 'saved') return;
    const e = contactDraftErrors(draft, rules);
    setTried(true);
    setErrors(e);
    if (Object.keys(e).length) { setStatus('idle'); focusField(Object.keys(e)[0]); return; }
    busyRef.current = true;
    setStatus('saving');
    let out: SaveOutcome;
    try { out = await onSave(contactChanges(initial, draft, rules)); } catch { out = { ok: false }; }
    busyRef.current = false;
    if (out.ok) {
      setStatus('saved');
      closeTimer.current = window.setTimeout(onSaved, SAVED_CLOSE_MS);
      return;
    }
    setStatus('error');
    const fe = out.fieldErrors ?? {};
    if (Object.keys(fe).length) { setErrors(fe); focusField(Object.keys(fe)[0]); }
  }

  const err = (k: ContactKey) => errors[k] ? <p id={`ce-${k}-err`} className="mt-1 text-xs font-semibold text-red-600">{errors[k]}</p> : null;
  const inputCls = (k: ContactKey) =>
    `w-full min-h-[44px] rounded-xl border px-3 py-2 text-sm text-slate-900 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500 ${errors[k] ? 'border-red-400' : 'border-slate-300'}`;
  const field = (k: ContactKey, label: string, opts: { type?: string; dir?: 'ltr' | 'auto'; placeholder?: string; hint?: ReactNode; multiline?: boolean; max?: number; inputMode?: 'tel' | 'email' | 'text'; autoComplete?: string }) => {
    const describedBy = [errors[k] ? `ce-${k}-err` : '', opts.hint ? `ce-${k}-hint` : ''].filter(Boolean).join(' ') || undefined;
    const common = {
      id: `ce-${k}`, 'data-field': k, value: draft[k], dir: opts.dir ?? 'auto', placeholder: opts.placeholder,
      'aria-invalid': !!errors[k], 'aria-describedby': describedBy, maxLength: opts.max,
      className: inputCls(k),
    };
    return (
      <div>
        <label htmlFor={`ce-${k}`} className="mb-1 block text-sm font-semibold text-slate-800">{label}</label>
        {opts.multiline
          ? <textarea {...common} rows={3} onChange={(e) => set(k, e.target.value)} />
          : <input {...common} type={opts.type ?? 'text'} inputMode={opts.inputMode} autoComplete={opts.autoComplete}
              ref={k === 'phone' || (k === 'whatsapp' && card.phone) ? (el) => { if (!firstRef.current) firstRef.current = el; } : undefined}
              onChange={(e) => set(k, e.target.value)} />}
        {opts.hint && <p id={`ce-${k}-hint`} className="mt-1 text-xs text-slate-500">{opts.hint}</p>}
        {err(k)}
      </div>
    );
  };
  const locked = (label: string, value: string, multiline = false) => (
    <div>
      <p className="mb-1 text-sm font-semibold text-slate-800">{label}</p>
      <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm text-slate-700">
        <Lock size={14} className="mt-0.5 flex-shrink-0 text-slate-400" aria-hidden />
        <span dir="auto" style={multiline ? { whiteSpace: 'pre-line' } : undefined}>{value}</span>
      </div>
      <p className="mt-1 text-xs text-slate-500">
        {CARD_NOTE}{' · '}
        <Link to={CARD_DASHBOARD_HREF} className="font-semibold text-blue-700 underline underline-offset-2">לפרטי העסק בדשבורד</Link>
      </p>
    </div>
  );

  const ctaOptions: Array<{ id: CtaMethod; label: string; icon: ReactNode }> = [
    { id: 'whatsapp', label: 'וואטסאפ', icon: <WhatsAppGlyph /> },
    { id: 'phone', label: 'שיחה', icon: <Phone size={16} aria-hidden /> },
    { id: 'email', label: 'אימייל', icon: <Mail size={16} aria-hidden /> },
    ...(hasLink || draft.cta_type === 'link' ? [{ id: 'link' as const, label: 'קישור', icon: <ExternalLink size={16} aria-hidden /> }] : []),
  ];
  // The number WhatsApp opens when its own field is empty: the page's own phone (also on a linked page).
  const waFallback = draft.phone.trim();

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-slate-900/40" aria-hidden onClick={onClose} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby="ce-title" dir="rtl" lang="he" data-contact-panel
        className="fixed z-[71] inset-x-0 bottom-0 max-h-[92vh] rounded-t-3xl sm:inset-x-auto sm:bottom-auto sm:top-0 sm:right-0 sm:h-full sm:max-h-none sm:w-[420px] sm:rounded-none sm:rounded-l-3xl bg-white shadow-2xl flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 pt-4 pb-3">
          <div>
            <h2 id="ce-title" className="text-lg font-bold text-slate-900">פרטי קשר</h2>
            <p className="text-xs text-slate-500">איך לקוחות מגיעים אליכם מהדף</p>
          </div>
          <button type="button" onClick={onClose} aria-label="סגירה"
            className="flex h-11 w-11 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"><X size={18} aria-hidden /></button>
        </div>

        <form className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4" noValidate onSubmit={(e) => { e.preventDefault(); void apply(); }}>
          {otherLanguage && (
            <p className="rounded-xl bg-blue-50 px-3 py-2 text-xs text-blue-900">פרטי הקשר זהים בכל השפות של הדף. מה שתשנו כאן ישתנה בכולן.</p>
          )}
          {card.phone
            ? locked('טלפון לשיחות', card.phone)
            : field('phone', 'טלפון לשיחות', { type: 'tel', dir: 'ltr', inputMode: 'tel', autoComplete: 'tel', placeholder: '050-1234567', max: PAGE_INPUT_LIMITS.phone_number + 10 })}
          {field('whatsapp', 'מספר וואטסאפ (לא חובה)', {
            type: 'tel', dir: 'ltr', inputMode: 'tel', placeholder: waFallback || '050-1234567', max: PAGE_INPUT_LIMITS.phone_number + 10,
            hint: waFallback ? <>השאירו ריק אם הוואטסאפ באותו מספר (<span dir="ltr">{waFallback}</span>).</> : 'השאירו ריק אם הוואטסאפ באותו מספר כמו הטלפון.',
          })}
          {field('email', 'אימייל', { type: 'email', dir: 'ltr', inputMode: 'email', autoComplete: 'email', placeholder: 'info@mybusiness.co.il', max: PAGE_INPUT_LIMITS.email })}
          {card.address
            ? locked('כתובת', card.address)
            : field('address', 'כתובת', { placeholder: 'רחוב הרצל 10, תל אביב', max: PAGE_INPUT_LIMITS.address, autoComplete: 'street-address' })}
          {card.business_hours
            ? locked('שעות פעילות', card.business_hours, true)
            : field('business_hours', 'שעות פעילות', { multiline: true, placeholder: 'א׳-ה׳ 09:00-18:00', max: PAGE_INPUT_LIMITS.business_hours })}

          <fieldset>
            <legend className="mb-1 text-sm font-semibold text-slate-800">מה הכפתור הראשי עושה</legend>
            <div role="radiogroup" aria-describedby={errors.cta_type ? 'ce-cta_type-err' : undefined} className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ctaOptions.map((o) => {
                const on = draft.cta_type === o.id;
                return (
                  <button key={o.id} type="button" role="radio" aria-checked={on} data-field={on ? 'cta_type' : undefined}
                    onClick={() => set('cta_type', o.id)}
                    className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2 text-sm font-semibold transition ${on ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
                    {o.icon}{o.label}
                  </button>
                );
              })}
            </div>
            {err('cta_type')}
            <p className="mt-1 text-xs text-slate-500">את הטקסט שעל הכפתור משנים בלחיצה עליו בדף.</p>
          </fieldset>
          <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
        </form>

        <div className="border-t border-slate-100 px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div role="status" aria-live="polite" className="mb-2 min-h-[1rem] text-xs">
            {status === 'error' && (
              <p className="font-semibold text-red-600">
                {Object.keys(errors).length ? 'לא נשמר: תקנו את השדות המסומנים ונסו שוב.' : 'לא הצלחנו לשמור. בדקו את החיבור ונסו שוב.'}
              </p>
            )}
            {status === 'saved' && <p className="font-semibold text-emerald-700">פרטי הקשר נשמרו בדף.</p>}
            {(status === 'idle' || status === 'saving') && otherPending && <p className="text-slate-500">השמירה תשמור גם את השינויים האחרים שעשיתם בדף.</p>}
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={() => void apply()} disabled={status === 'saving' || status === 'saved'} aria-busy={status === 'saving'} data-contact-save={status}
              className={`flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-white transition active:scale-95 disabled:active:scale-100 ${status === 'saved' ? 'bg-emerald-600' : 'bg-slate-900 hover:bg-slate-800 disabled:opacity-80'}`}>
              {status === 'saving' && <><Loader2 size={16} className="animate-spin" aria-hidden />שומרים...</>}
              {status === 'saved' && <><Check size={16} aria-hidden />נשמר</>}
              {status === 'error' && 'נסו לשמור שוב'}
              {status === 'idle' && 'שמירה'}
            </button>
            <button type="button" onClick={onClose} disabled={status === 'saving'}
              className="min-h-[48px] rounded-xl bg-slate-100 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-200 disabled:opacity-60">
              {status === 'saved' ? 'סגירה' : 'ביטול'}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
