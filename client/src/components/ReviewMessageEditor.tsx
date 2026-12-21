import { useId, useRef, useState } from 'react';
import { PenLine } from 'lucide-react';
import { DEFAULT_TEMPLATE, MAX_TEMPLATE_LEN, TOKEN_BUSINESS, TOKEN_CUSTOMER, TOKEN_LINK, checkTemplate, renderTemplate } from '../lib/reviewTemplate';
import type { ReviewMessageState } from '../lib/useReviewMessage';

// "הנוסח שלכם" (README part 172): the owner writes the review request once, in their own words, and every
// button that sends or copies it uses that text. The rules are checked here as they type and again on the
// server (src/shared/reviewTemplate.ts): {קישור} must be in it (or we add it at the end), up to 500
// characters, no other links, nothing in return for a review and no asking only happy customers.

const COPY = {
  open: 'עריכת נוסח ההודעה',
  custom: 'ההודעה נשלחת בנוסח שלכם.',
  title: 'הנוסח שלכם להודעה',
  lead: 'כתבו פעם אחת איך אתם מבקשים ביקורת. הנוסח נשמר וישמש בכל כפתור וואטסאפ והעתקה.',
  tokens: 'הוספה להודעה:',
  tokenLabel: { [TOKEN_LINK]: 'הקישור לביקורת', [TOKEN_BUSINESS]: 'שם העסק', [TOKEN_CUSTOMER]: 'שם הלקוח' } as Record<string, string>,
  noName: 'בהודעה הכללית (בלי שם) {שם הלקוח} פשוט יורד.',
  appended: 'לא כתבתם {קישור}, אז נוסיף את הקישור לביקורת בסוף ההודעה.',
  preview: 'כך זה ייראה:',
  rules: 'כללי גוגל: לא מציעים שום דבר בתמורה לביקורת, ומבקשים מכל לקוח, לא רק ממי שהיה מרוצה.',
  save: 'שמירה',
  saving: 'שומרים…',
  cancel: 'ביטול',
  reset: 'חזרה לנוסח המקורי',
  saved: 'נשמר. מעכשיו ההודעה יוצאת בנוסח שלכם.',
  savedAppended: 'נשמר. הוספנו את הקישור לביקורת בסוף ההודעה.',
  resetDone: 'חזרנו לנוסח המקורי.',
  notMigrated: 'שמירת נוסח אישי עוד לא הופעלה. בינתיים ההודעה יוצאת בנוסח הרגיל.',
  sampleName: 'דנה',
};

const SKIN = {
  v3: { btn: 'dv3-btn dv3-a-small', ghost: 'dv3-btn dv3-btn-ghost dv3-a-small', link: 'dv3-a-inlinelink', box: 'dv4-msg-editor', input: 'dv3-a-input' },
  plain: {
    btn: 'min-h-[40px] rounded-lg bg-slate-900 px-4 text-sm font-medium text-white disabled:opacity-50',
    ghost: 'min-h-[40px] rounded-lg border border-slate-200 px-4 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50',
    link: 'inline-flex min-h-[40px] items-center gap-1 text-sm font-medium text-slate-700 underline',
    box: 'rounded-lg border border-slate-200 bg-slate-50 p-3',
    input: 'block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800',
  },
};

export default function ReviewMessageEditor({ state, business, link, skin = 'plain', startOpen = false }: {
  state: ReviewMessageState; business: string; link: string; skin?: 'v3' | 'plain'; startOpen?: boolean;
}) {
  const s = SKIN[skin];
  const id = useId();
  const area = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(startOpen);
  const [text, setText] = useState(state.message ?? DEFAULT_TEMPLATE);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');

  const check = checkTemplate(text);
  const preview = check.ok ? renderTemplate(check.text, { link, business, customer: COPY.sampleName }) : '';

  function begin() { setText(state.message ?? DEFAULT_TEMPLATE); setErr(''); setNote(''); setOpen(true); }
  function insert(token: string) {
    const el = area.current;
    const at = el ? el.selectionStart : text.length;
    const end = el ? el.selectionEnd : text.length;
    const next = (text.slice(0, at) + token + text.slice(end)).slice(0, MAX_TEMPLATE_LEN + 50);
    setText(next);
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(at + token.length, at + token.length); } });
  }
  async function save() {
    if (!check.ok) { setErr(check.error); return; }
    setBusy(true); setErr('');
    const r = await state.save(check.text);
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    setNote(r.appendedLink ? COPY.savedAppended : COPY.saved); setOpen(false);
  }
  async function reset() {
    setErr('');
    if (!state.message) { setText(DEFAULT_TEMPLATE); return; }
    setBusy(true);
    const r = await state.save(null);
    setBusy(false);
    if (!r.ok) { setErr(r.error); return; }
    setText(DEFAULT_TEMPLATE); setNote(COPY.resetDone); setOpen(false);
  }

  if (!state.loaded) return null;
  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <button type="button" className={`${s.link} inline-flex items-center gap-1`} onClick={begin}><PenLine size={15} aria-hidden /> {COPY.open}</button>
        {state.message && !note && <span className="text-xs text-slate-500">{COPY.custom}</span>}
        {note && <span role="status" className="text-xs text-emerald-700">{note}</span>}
      </div>
    );
  }
  return (
    <div className={`${s.box} flex flex-col gap-2`} role="group" aria-labelledby={`${id}-t`}>
      <h5 id={`${id}-t`} className="text-sm font-semibold text-slate-900">{COPY.title}</h5>
      <p className="text-xs text-slate-600">{COPY.lead}</p>
      {!state.canSave && <p role="alert" className="text-xs text-amber-800">{COPY.notMigrated}</p>}
      <label htmlFor={`${id}-a`} className="sr-only">{COPY.title}</label>
      <textarea
        id={`${id}-a`} ref={area} className={s.input} rows={5} dir="rtl" value={text} maxLength={MAX_TEMPLATE_LEN + 50}
        onChange={(e) => { setText(e.target.value); setErr(''); }} aria-describedby={`${id}-h`} aria-invalid={!check.ok}
      />
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
        <span>{COPY.tokens}</span>
        {[TOKEN_LINK, TOKEN_BUSINESS, TOKEN_CUSTOMER].map((t) => (
          <button key={t} type="button" onClick={() => insert(t)}
            className="min-h-[32px] rounded-full border border-slate-300 bg-white px-2.5 text-xs text-slate-700 hover:bg-slate-100">
            {COPY.tokenLabel[t]} <span dir="rtl" className="text-slate-400">{t}</span>
          </button>
        ))}
        <span className={`ms-auto tabular-nums ${text.length > MAX_TEMPLATE_LEN ? 'text-red-600' : ''}`} aria-live="polite">{text.length}/{MAX_TEMPLATE_LEN}</span>
      </div>
      <div id={`${id}-h`} className="flex flex-col gap-1 text-xs">
        {!check.ok && text.trim() && <p role="alert" className="text-red-700">{check.error}</p>}
        {check.ok && check.appendedLink && <p className="text-amber-800">{COPY.appended}</p>}
        <p className="text-slate-500">{COPY.rules} {COPY.noName}</p>
      </div>
      {preview && (
        <div className="rounded-lg bg-white p-2.5 text-xs text-slate-700 ring-1 ring-slate-200">
          <span className="font-medium text-slate-500">{COPY.preview}</span>
          <p className="mt-1 whitespace-pre-wrap break-words">{preview}</p>
        </div>
      )}
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={s.btn} disabled={busy || !check.ok || !state.canSave} onClick={() => void save()}>{busy ? COPY.saving : COPY.save}</button>
        <button type="button" className={s.ghost} disabled={busy} onClick={() => { setOpen(false); setErr(''); }}>{COPY.cancel}</button>
        <button type="button" className={s.ghost} disabled={busy || (!state.message && text === DEFAULT_TEMPLATE)} onClick={() => void reset()}>{COPY.reset}</button>
      </div>
    </div>
  );
}
