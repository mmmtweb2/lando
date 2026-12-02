import { useEffect, useId, useRef, useState, type TouchEvent } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, ChevronLeft, ChevronRight } from 'lucide-react';
import type { AreaId } from '../shell/areas';
import { useReducedMotion } from 'framer-motion';
import IntroArt from './Illustrations';
import { LandoBot } from '../../components/Lando';
import { INTRO_UI, keyDelta, stepCard, swipeDelta } from './intro';
import type { AreaCard, IntroCard, SummaryCard } from './cards';
import './intro.css';

// The first-visit cards (README parts 155 and 157): a modal dialog, one card at a time.
// Escape = "דלגו". Arrow keys and a swipe move between cards. Focus stays inside and returns where it was.

interface Props {
  cards: IntroCard[];
  onClose: () => void;
  /** the last card's one action ("בואו נתחיל"): to the next setup step, or the home */
  onStart: () => void;
  /** "לפתיחת המסך": closes the deck and opens that area */
  onOpen?: (area: AreaId) => void;
  /** a promotion account: Pagey wears the Pagey SEO badge */
  seo?: boolean;
}

function YouWe({ card }: { card: AreaCard }) {
  if (!card.you && !card.we) return null;
  return (
    <dl className="intro-split">
      {card.you && <div data-who="you"><dt>{INTRO_UI.you}</dt><dd>{card.you}</dd></div>}
      {card.we && <div data-who="we"><dt>{INTRO_UI.we}</dt><dd>{card.we}</dd></div>}
    </dl>
  );
}

function Summary({ card, titleId, lineId }: { card: SummaryCard; titleId: string; lineId: string }) {
  return (
    <>
      <h2 id={titleId} className="intro-title">{card.title}</h2>
      <div id={lineId} className="intro-sum">
        <section data-who="you">
          <h3>{card.youTitle}</h3>
          <ol>{card.you.map((t, k) => <li key={t}><span aria-hidden>{k + 1}</span>{t}</li>)}</ol>
        </section>
        <section data-who="we">
          <h3>{card.weTitle}</h3>
          <ul>{card.we.map((t) => <li key={t}><span aria-hidden><Check size={14} strokeWidth={3} /></span>{t}</li>)}</ul>
        </section>
      </div>
    </>
  );
}

export default function IntroDeck({ cards: given, onClose, onStart, onOpen, seo = false }: Props) {
  // the cards are fixed for as long as the deck is open, even if the account's menu changes behind it
  const [cards] = useState(given);
  const [i, setI] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const reduce = useReducedMotion();
  const boxRef = useRef<HTMLDivElement>(null);
  const mainRef = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const titleId = useId();
  const lineId = useId();
  const n = cards.length;
  const card = cards[Math.min(i, n - 1)];
  const last = i >= n - 1;

  const move = (delta: number) => {
    if (!delta) return;
    const next = stepCard(i, delta, n);
    if (next === i) return;
    setDir(delta > 0 ? 1 : -1);
    setI(next);
  };

  // Opened: focus goes to the main button; closed: back to wherever it was (the "איך זה עובד?" link).
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    mainRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      if (before && document.contains(before)) before.focus({ preventScroll: true });
    };
  }, []);

  // Back on the first card, "הקודם" is gone: focus moves to the main button instead of being lost.
  useEffect(() => {
    const a = document.activeElement;
    if (i === 0 && (!a || a === document.body || !boxRef.current?.contains(a))) mainRef.current?.focus();
  }, [i]);
  // The focus ring shows once the keyboard is used (it starts on the main button, which a mouse user does not need to see).
  const [kbd, setKbd] = useState(false);

  // The keyboard: Escape skips, arrows move, Tab stays inside the dialog.
  const latest = useRef({ move, onClose });
  latest.current = { move, onClose };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      setKbd(true);
      if (e.key === 'Escape') { e.preventDefault(); latest.current.onClose(); return; }
      const d = keyDelta(e.key);
      if (d) { e.preventDefault(); latest.current.move(d); return; }
      if (e.key !== 'Tab') return;
      const els = boxRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]):not([tabindex="-1"])');
      if (!els || els.length === 0) return;
      const first = els[0], lastEl = els[els.length - 1];
      if (!boxRef.current?.contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); lastEl.focus(); }
      else if (!e.shiftKey && document.activeElement === lastEl) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const onTouchStart = (e: TouchEvent) => { const t = e.touches[0]; touch.current = { x: t.clientX, y: t.clientY }; };
  const onTouchEnd = (e: TouchEvent) => {
    const s = touch.current; touch.current = null;
    if (!s) return;
    const t = e.changedTouches[0];
    move(swipeDelta(t.clientX - s.x, t.clientY - s.y));
  };

  return createPortal(
    <div className="intro-wrap" dir="rtl">
      <div className="intro-backdrop" onClick={onClose} aria-hidden />
      <div
        ref={boxRef} className="intro-box" data-kbd={kbd ? 'true' : undefined} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={lineId}
        aria-roledescription="הסבר" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}
      >
        <div className="intro-top">
          <span className="intro-count" aria-hidden>{INTRO_UI.position(i, n)}</span>
          <button type="button" className="intro-skip" onClick={onClose}>{INTRO_UI.skip}</button>
        </div>

        <div className="intro-stage" data-reduce={reduce ? 'true' : undefined}>
          <div key={card.id} className="intro-card" data-dir={dir}>
            {card.kind === 'summary' ? <Summary card={card} titleId={titleId} lineId={lineId} /> : (
              <>
                {/* Pagey himself where he reads better than a drawing (redesign phase 2); decorative either way */}
                <div className="intro-pic" data-bot={card.mood ? 'true' : undefined}>
                  {card.mood
                    ? <span className="intro-bot" aria-hidden><LandoBot mood={card.mood} size={118} label="" badge={seo ? 'seo' : undefined} /></span>
                    : <IntroArt id={card.art} />}
                </div>
                <h2 id={titleId} className="intro-title">{card.title}</h2>
                <p id={lineId} className="intro-line">{card.line}</p>
                <YouWe card={card} />
                {onOpen && (
                  <button type="button" className="intro-open" onClick={() => onOpen(card.area)}>
                    {INTRO_UI.open}<ArrowLeft size={16} aria-hidden />
                  </button>
                )}
              </>
            )}
          </div>
        </div>
        <p className="sr-only" aria-live="polite">{`${card.title}. ${INTRO_UI.position(i, n)}`}</p>

        {n > 1 && (
          <div className="intro-dots" aria-hidden>
            {cards.map((c, k) => <span key={c.id} data-on={k === i ? 'true' : undefined} />)}
          </div>
        )}

        <div className="intro-actions">
          {i > 0 && (
            <button type="button" className="intro-prev" onClick={() => move(-1)}>
              <ChevronRight size={20} aria-hidden />{INTRO_UI.prev}
            </button>
          )}
          <button ref={mainRef} type="button" className="intro-main" onClick={() => (last ? onStart() : move(1))}>
            {last ? INTRO_UI.start : <>{INTRO_UI.next}<ChevronLeft size={22} aria-hidden /></>}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
