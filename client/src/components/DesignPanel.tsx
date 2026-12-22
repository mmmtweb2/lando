// README part 171: "עיצוב וצבעים" in the page editor. Ready palettes, "צבעים מהלוגו" (the server reads the
// page's logo and suggests 2-3 colours), the owner's own colours with a readability check, and shortcuts to
// replace the opening image and the logo (the same tools as on the page itself, not new ones).
// Colours are a pending change, saved with "שמור שינויים", like every other text edit.
import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, Check, ImageIcon, Loader2, Palette, X } from 'lucide-react';
import { PRESET_PALETTES, contrastRatio, normalizeHex, primaryTooLight, readablePrimary, tintSurface, AA_CONTRAST } from '../lib/brandColors';
import { foundSwatches, monoNote, type LogoColors } from '../lib/logoColors';

export type { LogoColors } from '../lib/logoColors';

type LogoState =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; data: LogoColors }
  | { kind: 'error'; text: string };

export default function DesignPanel({
  primary, accent, surface = null, logoUrl, pending, startWithLogo, onColors, onClose, onReplaceHero, onOpenLogo, loadLogoColors,
}: {
  primary: string;
  accent: string;
  /** README part 183: the page's background tint now (null = the look's own default). */
  surface?: string | null;
  logoUrl: string | null;
  /** Colours changed and not saved yet. */
  pending: boolean;
  /** Opened from "צבעים מהלוגו": ask for the logo's colours right away. */
  startWithLogo: boolean;
  /** surface: a new background tint, null = back to the default, absent = unchanged (the own-colour pickers). */
  onColors: (c: { primary?: string; accent?: string; surface?: string | null }) => void;
  onClose: () => void;
  onReplaceHero: () => void;
  onOpenLogo: () => void;
  loadLogoColors: () => Promise<LogoColors>;
}) {
  const [logo, setLogo] = useState<LogoState>({ kind: 'idle' });
  const ref = useRef<HTMLDivElement>(null);

  async function fromLogo() {
    if (!logoUrl || logo.kind === 'loading') return;
    setLogo({ kind: 'loading' });
    try {
      setLogo({ kind: 'ready', data: await loadLogoColors() });
    } catch (e) {
      setLogo({ kind: 'error', text: e instanceof Error ? e.message : 'לא הצלחנו לקרוא את הלוגו.' });
    }
  }

  useEffect(() => { if (startWithLogo) void fromLogo(); /* once, on open */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('button')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const tooLight = primaryTooLight(primary);
  const ratio = contrastRatio(primary, '#ffffff');
  const isCurrent = (p: string, a: string) => normalizeHex(p) === normalizeHex(primary) && normalizeHex(a) === normalizeHex(accent);

  return (
    // README part 176: a panel like every other editor tool (bottom sheet on a phone, side panel from 640px,
    // editorTools.css), with a 44px close. Not modal: the page behind changes colour live.
    <div ref={ref} role="dialog" aria-label="צבעים" dir="rtl" data-design-panel data-editor-panel className="ed-panel">
      <div className="ed-panel-head">
        <h2 className="flex items-center gap-2"><Palette size={20} aria-hidden /> צבעים</h2>
        <button type="button" onClick={onClose} aria-label="סגירה" className="ed-x"><X size={22} aria-hidden /></button>
      </div>
      <div className="ed-panel-body text-slate-700">

      {/* Colours from the logo */}
      <section className="flex flex-col gap-2">
        <button type="button" onClick={() => (logoUrl ? void fromLogo() : onOpenLogo())} disabled={logo.kind === 'loading'} data-logo-colors
          className="flex min-h-[44px] items-center justify-center gap-2 rounded-xl border-2 border-slate-800 px-3 text-[16px] font-bold text-slate-800 hover:bg-slate-50 disabled:opacity-60">
          {logo.kind === 'loading' ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Camera size={15} aria-hidden />}
          {logo.kind === 'loading' ? 'קוראים את הלוגו...' : 'צבעים מהלוגו'}
        </button>
        {!logoUrl && <p className="text-[15px] text-slate-500 leading-snug">עדיין אין לוגו בדף. לחיצה תפתח את העלאת הלוגו, ואחר כך אפשר לקחת ממנו צבעים.</p>}
        {logo.kind === 'error' && <p role="alert" className="text-[15px] text-red-600 leading-snug">{logo.text}</p>}
        {logo.kind === 'ready' && (
          <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3" data-logo-suggestion>
            <p className="text-[15px] font-semibold text-slate-600">הצבעים שמצאנו בלוגו:</p>
            <div className="flex flex-wrap items-start gap-2">
              {foundSwatches(logo.data).map((sw) => (
                <span key={sw.color} className="flex flex-col items-center gap-0.5 text-[13px] text-slate-500" data-found-swatch={sw.label ?? 'logo'}>
                  <span className="h-8 w-8 rounded-lg border border-slate-300" style={{ backgroundColor: sw.color }} title={sw.color} aria-label={sw.label ? `צבע הרקע של הלוגו ${sw.color}` : `צבע ${sw.color}`} />
                  {sw.label}
                </span>
              ))}
            </div>
            {monoNote(logo.data) && <p className="text-[14px] text-slate-600 leading-snug" data-mono-note>{monoNote(logo.data)}</p>}
            <div className="flex items-center gap-3 text-[15px] text-slate-600">
              <span className="flex items-center gap-1.5"><span className="h-5 w-5 rounded-md border border-slate-200" style={{ backgroundColor: logo.data.suggestion.primary }} /> ראשי</span>
              <span className="flex items-center gap-1.5"><span className="h-5 w-5 rounded-md border border-slate-200" style={{ backgroundColor: logo.data.suggestion.accent }} /> הדגשה</span>
              {logo.data.suggestion.surface && (
                <span className="flex items-center gap-1.5" data-suggest-surface><span className="h-5 w-5 rounded-md border border-slate-300" style={{ backgroundColor: logo.data.suggestion.surface }} /> רקע</span>
              )}
            </div>
            {logo.data.suggestion.from === 'background' && logo.data.suggestion.surface && (
              <p className="text-[14px] text-slate-600 leading-snug">גם הרקעים של האתר יקבלו את גוון הרקע של הלוגו.</p>
            )}
            {!!logo.data.options?.length && (
              <div className="grid grid-cols-3 gap-2" data-mono-options>
                {logo.data.options.map((o) => (
                  <button key={o.id} type="button" onClick={() => { onColors({ primary: o.primary, accent: o.accent, surface: logo.data.suggestion.from === 'background' ? logo.data.suggestion.surface ?? null : tintSurface(o.primary, o.accent) }); setLogo({ kind: 'idle' }); }}
                    className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white p-2 text-[13px] font-semibold hover:bg-slate-50">
                    <span className="flex h-6 w-full overflow-hidden rounded-md"><span className="flex-[2]" style={{ backgroundColor: o.primary }} /><span className="flex-1" style={{ backgroundColor: o.accent }} /></span>
                    {o.name}
                  </button>
                ))}
              </div>
            )}
            {logo.data.suggestion.adjusted && <p className="text-[14px] text-slate-500 leading-snug">הכהינו מעט את הצבע הראשי כדי שטקסט לבן עליו יהיה קריא.</p>}
            <div className="flex gap-2">
              <button type="button" data-logo-apply
                onClick={() => { onColors({ primary: logo.data.suggestion.primary, accent: logo.data.suggestion.accent, surface: logo.data.suggestion.surface ?? null }); setLogo({ kind: 'idle' }); }}
                className="flex-1 min-h-[40px] rounded-lg bg-slate-900 text-[16px] font-bold text-white hover:bg-slate-800">החלה</button>
              <button type="button" onClick={() => setLogo({ kind: 'idle' })}
                className="min-h-[40px] rounded-lg px-3 text-[16px] font-semibold text-slate-500 hover:bg-slate-100">לא עכשיו</button>
            </div>
          </div>
        )}
      </section>

      {/* Ready palettes */}
      <section className="flex flex-col gap-2">
        <p className="text-[15px] font-bold text-slate-600">צבעים מוכנים</p>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="צבעים מוכנים">
          {PRESET_PALETTES.map((p) => {
            const on = isCurrent(p.primary, p.accent);
            return (
              <button key={p.id} type="button" role="radio" aria-checked={on} onClick={() => onColors({ primary: p.primary, accent: p.accent, surface: tintSurface(p.primary, p.accent) })}
                style={{ backgroundColor: tintSurface(p.primary, p.accent) ?? undefined }}
                className={`flex flex-col items-center gap-1 rounded-xl border p-2 text-[14px] font-semibold transition ${on ? 'border-slate-800' : 'border-slate-200 hover:brightness-95'}`}>
                <span className="relative flex h-7 w-full overflow-hidden rounded-md">
                  <span className="flex-[2]" style={{ backgroundColor: p.primary }} />
                  <span className="flex-1" style={{ backgroundColor: p.accent }} />
                  {on && <Check size={14} className="absolute inset-0 m-auto text-white" aria-hidden />}
                </span>
                {p.name}
              </button>
            );
          })}
        </div>
      </section>

      {/* README part 183: the page's background tint, chosen with the colours above */}
      <section className="flex items-center justify-between gap-2 text-[15px]" data-surface-row>
        <span className="flex items-center gap-2 font-bold text-slate-600">
          <span className="h-6 w-6 rounded-md border border-slate-300" style={{ backgroundColor: surface ?? '#ffffff' }} aria-hidden />
          רקע האתר: {surface ? 'בגוון הצבעים' : 'רגיל'}
        </span>
        {surface && (
          <button type="button" onClick={() => onColors({ surface: null })} data-surface-reset
            className="min-h-[40px] rounded-lg px-3 font-semibold text-slate-600 hover:bg-slate-100">רקע רגיל</button>
        )}
      </section>

      {/* The owner's own colours */}
      <section className="flex flex-col gap-2">
        <p className="text-[15px] font-bold text-slate-600">צבע משלכם</p>
        <label className="flex items-center justify-between text-[16px]">
          ראשי
          <input type="color" value={primary} onChange={(e) => onColors({ primary: e.target.value })}
            className="w-10 h-10 rounded-lg cursor-pointer border border-slate-200 bg-transparent" />
        </label>
        <label className="flex items-center justify-between text-[16px]">
          הדגשה
          <input type="color" value={accent} onChange={(e) => onColors({ accent: e.target.value })}
            className="w-10 h-10 rounded-lg cursor-pointer border border-slate-200 bg-transparent" />
        </label>
        {tooLight && (
          <div role="alert" className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[15px] leading-snug text-amber-900" data-contrast-warning>
            <p className="flex items-start gap-1.5"><AlertTriangle size={14} className="mt-0.5 flex-shrink-0" aria-hidden />
              הצבע הראשי בהיר מדי: טקסט לבן עליו וכותרות בצבע הזה יהיו קשים לקריאה ({ratio.toFixed(1)}:1, צריך לפחות {AA_CONTRAST}:1).</p>
            <button type="button" onClick={() => onColors({ primary: readablePrimary(primary) })}
              className="self-start rounded-lg bg-amber-900 px-3 py-1.5 font-bold text-white">התאמה אוטומטית</button>
          </div>
        )}
      </section>

      {/* Images: the same tools as on the page */}
      <section className="flex flex-col gap-2">
        <p className="text-[15px] font-bold text-slate-600">תמונות</p>
        <button type="button" onClick={onReplaceHero} data-replace-hero
          className="flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-50 px-3 text-[16px] font-semibold hover:bg-slate-100">
          <ImageIcon size={15} aria-hidden /> החלפת התמונה הראשית
        </button>
        <button type="button" onClick={onOpenLogo}
          className="flex min-h-[44px] items-center gap-2 rounded-xl bg-slate-50 px-3 text-[16px] font-semibold hover:bg-slate-100">
          <Camera size={15} aria-hidden /> {logoUrl ? 'החלפת הלוגו' : 'העלאת לוגו'}
        </button>
      </section>

      <p className="text-[14px] text-slate-400 leading-tight">
        {pending ? 'הצבעים החדשים כבר באתר. הם יישמרו עם "שמירת השינויים".' : 'צבעים נשמרים עם "שמירת השינויים". תמונות ולוגו נשמרים מיד.'}
      </p>
      </div>
    </div>
  );
}
