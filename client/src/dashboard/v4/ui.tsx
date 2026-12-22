import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronLeft, ExternalLink, PenLine, X, type LucideIcon } from 'lucide-react';
import { helpLabel, row as rowDef, type RowDef } from './ia';
import { bidiParts } from './bidi';

// Dashboard v4: the few building blocks every area uses (design-research/proto/index.html).
//   Row        – one action: icon, label, ONE visible description line, value / status, end sign (› ↗ ⤴)
//   Help       – the "?" bubble (second layer): tap to open, 44px, closes on X / outside / Escape, focus returns
//   Sheet      – bottom sheet on a phone, a side panel from 900px; a modal dialog with focus inside
//   useToast   – one short line at the bottom ("נשמר", "הקישור הועתק")
//   Bidi       – hours, phones, dates and other Latin-digit runs read left to right inside Hebrew (bidi.ts)

// ── numbers inside Hebrew ─────────────────────────────────────────────────────────────

/** Text with its number runs isolated left to right ("08:00–18:00", not "18:00–08:00"). Anything not a string passes through. */
export function bidi(text: ReactNode): ReactNode {
  if (typeof text !== 'string') return text;
  const parts = bidiParts(text);
  if (!parts.some((p) => p.ltr)) return text;
  return parts.map((p, i) => (p.ltr ? <bdi key={i} dir="ltr">{p.text}</bdi> : p.text));
}
export function Bidi({ children }: { children: ReactNode }) {
  return <>{bidi(children)}</>;
}

// ── toast ─────────────────────────────────────────────────────────────────────────────

const ToastCtx = createContext<(msg: string) => void>(() => undefined);
export const useToast = () => useContext(ToastCtx);

export function ToastHost({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState<string | null>(null);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = useCallback((m: string) => {
    setMsg(m);
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setMsg(null), 2800);
  }, []);
  useEffect(() => () => { if (t.current) clearTimeout(t.current); }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="v4-toast" role="status" aria-live="polite" data-on={msg ? 'true' : undefined}>{bidi(msg)}</div>
    </ToastCtx.Provider>
  );
}

// ── focus helpers ────────────────────────────────────────────────────────────────────

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type=hidden]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
function trapTab(e: KeyboardEvent, box: HTMLElement | null) {
  if (e.key !== 'Tab' || !box) return;
  const els = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null || x === document.activeElement);
  if (!els.length) return;
  const first = els[0], last = els[els.length - 1];
  if (e.shiftKey && (document.activeElement === first || !box.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

const wide = () => { try { return window.matchMedia('(min-width: 900px)').matches; } catch { return true; } };

// ── sheet ────────────────────────────────────────────────────────────────────────────

let openSheets = 0;

/**
 * A modal sheet. The page behind is inert while it is open; focus goes to the title, Tab stays inside, Escape, the
 * X (44px) and a tap outside close it, and focus returns to what opened it. `peek`: a shorter sheet on a phone.
 */
export function Sheet({ open, title, onClose, children, foot, peek = false, wideBody = false }: {
  open: boolean; title: string; onClose: () => void; children: ReactNode; foot?: ReactNode; peek?: boolean; wideBody?: boolean;
}) {
  const titleId = useId();
  const box = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLHeadingElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement as HTMLElement | null;
    const app = document.getElementById('v4-app');
    openSheets++;
    if (app) { app.inert = true; app.setAttribute('aria-hidden', 'true'); }
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    head.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close.current(); return; }
      trapTab(e, box.current);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      openSheets = Math.max(0, openSheets - 1);
      if (app && openSheets === 0) { app.inert = false; app.removeAttribute('aria-hidden'); }
      document.body.style.overflow = prev;
      const back = opener.current;
      if (back && document.contains(back)) back.focus({ preventScroll: true });
    };
  }, [open]);

  if (!open) return null;
  return createPortal(
    // data-solo: opened from the site editor (no html.v4-root there): sheets.css scales it to the same 17px base
    <div className="v4 v4-sheetwrap" dir="rtl" data-solo={document.documentElement.classList.contains('v4-root') ? undefined : ''}>
      <div className="v4-scrim" data-peek={peek ? 'true' : undefined} onClick={onClose} aria-hidden />
      <div ref={box} className="v4-sheet" data-peek={peek ? 'true' : undefined} data-wide={wideBody ? 'true' : undefined} role="dialog" aria-modal="true" aria-labelledby={titleId}>
        <div className="v4-sh-head">
          <h2 id={titleId} ref={head} tabIndex={-1}>{title}</h2>
          <button type="button" className="v4-x" aria-label="סגירה" onClick={onClose}><X size={24} aria-hidden /></button>
        </div>
        <div className="v4-sh-body">{children}</div>
        {foot && <div className="v4-sh-foot">{foot}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ── "?" bubble ───────────────────────────────────────────────────────────────────────

/** The second layer of explanation. A popover from 900px, a small sheet on a phone. At most one per row. */
export function Help({ r }: { r: RowDef }) {
  const [open, setOpen] = useState(false);
  const [asSheet, setAsSheet] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const id = useId();
  const label = helpLabel(r);

  useEffect(() => {
    if (!open || asSheet) return;
    pop.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.current?.focus(); } };
    const onDown = (e: PointerEvent) => {
      if (pop.current?.contains(e.target as Node) || btn.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [open, asSheet]);

  if (!r.help) return null;
  const toggle = () => { setAsSheet(!wide()); setOpen((o) => !o); };
  return (
    <span className="v4-help">
      <button ref={btn} type="button" className="v4-help-btn" aria-label={label} aria-expanded={open} aria-controls={open && !asSheet ? id : undefined} onClick={toggle}>
        <span aria-hidden>?</span>
      </button>
      {open && !asSheet && (
        <div ref={pop} id={id} className="v4-pop" role="dialog" aria-label={label} tabIndex={-1}>
          <p>{r.help}</p>
          <button type="button" className="v4-x v4-pop-x" aria-label="סגירת ההסבר" onClick={() => { setOpen(false); btn.current?.focus(); }}><X size={20} aria-hidden /></button>
        </div>
      )}
      {asSheet && <Sheet open={open} peek title={r.helpName ?? r.label} onClose={() => setOpen(false)}><p className="v4-lead">{r.help}</p></Sheet>}
    </span>
  );
}

// ── rows ─────────────────────────────────────────────────────────────────────────────

export type Tone = 'ok' | 'warn' | 'info' | 'bad';
export function Pill({ tone = 'ok', children }: { tone?: Tone; children: ReactNode }) {
  return <span className="v4-pill" data-tone={tone}>{bidi(children)}</span>;
}

interface RowProps {
  id: string;
  icon: LucideIcon;
  /** the current value next to the label ("3 שירותים", "א'-ה' 8:00-18:00") */
  value?: ReactNode;
  pill?: { tone?: Tone; text: string } | null;
  /** a sheet / screen / action */
  onClick?: () => void;
  /** a link: the editor (same tab) or out (new tab) */
  href?: string;
  external?: boolean;
  /** replaces the IA description (rare: a description that carries a live number) */
  desc?: ReactNode;
  label?: string;
  disabled?: boolean;
  /** a row that leads somewhere the user must notice (context rows) */
  strong?: boolean;
  /** an extra accessible name (e.g. the badge count) */
  ariaLabel?: string;
}

/** One row. The whole row is the target (≥ 68px); the "?" sits beside it, never inside the button. */
export function Row({ id, icon: Icon, value, pill, onClick, href, external, desc, label, disabled, strong, ariaLabel }: RowProps) {
  const r = rowDef(id);
  const sign = r.opens === 'editor' ? <PenLine size={20} aria-hidden /> : external ? <ExternalLink size={20} aria-hidden /> : <ChevronLeft size={20} aria-hidden />;
  const body = (
    <>
      <span className="v4-ic" aria-hidden><Icon size={22} /></span>
      <span className="v4-grow">
        <span className="v4-t">{bidi(label ?? r.label)}</span>
        <span className="v4-s">{bidi(desc ?? r.desc)}</span>
        {(value || pill) && <span className="v4-vline">{value && <span className="v4-v">{bidi(value)}</span>}{pill && <Pill tone={pill.tone}>{pill.text}</Pill>}</span>}
      </span>
      {!disabled && <span className="v4-chev">{sign}</span>}
      {external && <span className="sr-only"> (נפתח בלשונית חדשה)</span>}
    </>
  );
  return (
    <li className="v4-rw" data-row={r.id} data-strong={strong ? 'true' : undefined} data-disabled={disabled ? 'true' : undefined}>
      {disabled ? (
        <div className="v4-rw-main" aria-disabled="true">{body}</div>
      ) : href ? (
        <a className="v4-rw-main" href={href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined} aria-label={ariaLabel}>{body}</a>
      ) : (
        <button type="button" className="v4-rw-main" onClick={onClick} aria-label={ariaLabel}>{body}</button>
      )}
      <Help r={r} />
    </li>
  );
}

export function Rows({ children, label }: { children: ReactNode; label?: string }) {
  return <ul className="v4-card v4-rows" aria-label={label}>{children}</ul>;
}

/** "עוד אפשרויות ⌄": grouped rows, each with its description. Nothing is hidden, only lower. */
export function MoreOptions({ children, startOpen = false }: { children: ReactNode; startOpen?: boolean }) {
  const [open, setOpen] = useState(startOpen);
  const id = useId();
  return (
    <div className="v4-moreopts">
      <button type="button" className="v4-more" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        עוד אפשרויות <ChevronDown size={20} aria-hidden />
      </button>
      <div id={id} hidden={!open}>{children}</div>
    </div>
  );
}

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="v4-group" aria-label={title}>
      <h3 className="v4-group-h">{title}</h3>
      <ul className="v4-card v4-rows">{children}</ul>
    </section>
  );
}

/** A screen inside an area: its own heading (focused on arrival) and a way back. */
export function Screen({ title, sub, onBack, backLabel, children }: { title: string; sub?: string; onBack: () => void; backLabel: string; children: ReactNode }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => { h.current?.focus({ preventScroll: true }); }, [title]);
  return (
    <section className="v4-screen" aria-labelledby="v4-screen-h">
      <button type="button" className="v4-back" onClick={onBack}><ChevronLeft size={20} aria-hidden style={{ transform: 'scaleX(-1)' }} />{backLabel}</button>
      <h1 id="v4-screen-h" ref={h} tabIndex={-1} className="v4-h1">{title}</h1>
      {sub && <p className="v4-sub">{sub}</p>}
      <div className="v4-screen-body">{children}</div>
    </section>
  );
}

export function SecH({ children, id }: { children: ReactNode; id?: string }) {
  return <h2 className="v4-sec-h" id={id}>{children}</h2>;
}
