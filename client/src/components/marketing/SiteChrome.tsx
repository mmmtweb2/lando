import { useEffect, useId, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { LandoMark } from '../Lando';
import { OPERATOR } from '../../config/operator';

// The marketing site's shared top bar and footer (redesign phase 1, docs/redesign-pagey-assistant.md):
// the same nav on "/", "/pages" and "/seo". Hebrew RTL, 44px targets, visible focus rings.

export type NavItem = 'pages' | 'seo' | 'audit' | 'login';

export const NAV: { id: NavItem; to: string; label: string }[] = [
  { id: 'pages', to: '/pages', label: 'דף לעסק' },
  { id: 'seo', to: '/seo', label: 'קידום בגוגל' },
  { id: 'audit', to: '/audit', label: 'בדיקה חינמית' },
];

export const focusRing = 'focus:outline-none focus-visible:ring-4 focus-visible:ring-[#2E63F6]/35';

interface HeaderProps {
  /** A page-specific primary button at the end of the bar (e.g. "צרו דף בחינם" on /pages). */
  cta?: { to: string; label: string; onClick?: () => void };
  /** Called on every nav click, so a page can keep its own tracking events. */
  onNav?: (item: NavItem, where: 'nav' | 'menu') => void;
}

export function SiteHeader({ cta, onNav }: HeaderProps) {
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const menuId = useId();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useEffect(() => { setOpen(false); }, [pathname]);

  const isActive = (to: string) => pathname === to;

  return (
    <header className={`sticky top-0 z-50 border-b bg-white/90 backdrop-blur transition-shadow ${scrolled || open ? 'border-slate-200 shadow-sm' : 'border-transparent'}`}>
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link to="/" className={`flex min-h-[44px] items-center gap-2 rounded-lg ${focusRing}`} aria-label="Pagey, לעמוד הבית">
          <LandoMark size={32} />
          <span className="text-lg font-black tracking-tight text-[#0E2148]">Pagey</span>
        </Link>

        <nav className="hidden items-center gap-1 md:flex" aria-label="ראשי">
          {NAV.map((n) => (
            <Link key={n.id} to={n.to} onClick={() => onNav?.(n.id, 'nav')}
              aria-current={isActive(n.to) ? 'page' : undefined}
              className={`inline-flex min-h-[44px] items-center rounded-full px-4 text-[15px] font-bold transition ${focusRing} ${isActive(n.to) ? 'bg-[#EEF3FF] text-[#2E63F6]' : 'text-slate-600 hover:text-[#0E2148]'}`}>
              {n.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2">
          <Link to="/login" onClick={() => onNav?.('login', 'nav')}
            className={`hidden min-h-[44px] items-center rounded-full px-4 text-[15px] font-bold text-[#0E2148] ring-1 ring-slate-300 transition hover:ring-[#0E2148] sm:inline-flex ${focusRing}`}>
            כניסה
          </Link>
          {cta && (
            <Link to={cta.to} onClick={cta.onClick}
              className={`inline-flex min-h-[44px] items-center rounded-full bg-[#2E63F6] px-4 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#1E4FD6] sm:px-5 ${focusRing}`}>
              {cta.label}
            </Link>
          )}
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={menuId}
            aria-label={open ? 'סגירת התפריט' : 'פתיחת התפריט'}
            className={`inline-flex h-11 w-11 items-center justify-center rounded-full text-[#0E2148] hover:bg-slate-100 md:hidden ${focusRing}`}>
            {open ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}
          </button>
        </div>
      </div>

      {open && (
        <nav id={menuId} className="border-t border-slate-100 bg-white px-4 pb-4 pt-2 md:hidden" aria-label="תפריט">
          {[...NAV, { id: 'login' as const, to: '/login', label: 'כניסה' }].map((n) => (
            <Link key={n.id} to={n.to} onClick={() => { onNav?.(n.id, 'menu'); setOpen(false); }}
              aria-current={isActive(n.to) ? 'page' : undefined}
              className={`flex min-h-[48px] items-center rounded-xl px-3 text-base font-bold ${focusRing} ${isActive(n.to) ? 'bg-[#EEF3FF] text-[#2E63F6]' : 'text-[#0E2148]'}`}>
              {n.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}

export function SiteFooter({ onNav }: { onNav?: (item: NavItem, where: 'footer') => void }) {
  const link = `inline-flex min-h-[44px] items-center rounded hover:text-[#2E63F6] ${focusRing}`;
  return (
    <footer className="border-t border-slate-200 bg-white px-4 py-10 sm:px-6">
      <div className="mx-auto grid max-w-6xl gap-8 md:grid-cols-[1.2fr_1fr_1fr]">
        <div>
          <Link to="/" className={`inline-flex items-center gap-2 rounded-lg ${focusRing}`} aria-label="Pagey, לעמוד הבית">
            <LandoMark size={28} />
            <span className="text-lg font-black text-[#0E2148]">Pagey</span>
          </Link>
          <p className="mt-3 max-w-xs text-sm leading-relaxed text-slate-600">העוזר שלכם לקידום העסק בדיגיטל: דף נחיתה לעסק, וקידום בגוגל.</p>
          <a href={`mailto:${OPERATOR.email}`} className={`mt-2 text-sm font-semibold text-[#2E63F6] ${link}`}><span dir="ltr">{OPERATOR.email}</span></a>
        </div>
        <nav aria-label="שירותים">
          <p className="text-sm font-black text-[#0E2148]">שירותים</p>
          <ul className="mt-2 text-sm text-slate-600">
            <li><Link to="/pages" onClick={() => onNav?.('pages', 'footer')} className={link}>Pagey · דף נחיתה לעסק</Link></li>
            <li><Link to="/seo" onClick={() => onNav?.('seo', 'footer')} className={link}>Pagey SEO · קידום בגוגל</Link></li>
            <li><Link to="/audit" onClick={() => onNav?.('audit', 'footer')} className={link}>בדיקה חינמית של העסק בגוגל</Link></li>
            <li><Link to="/login" onClick={() => onNav?.('login', 'footer')} className={link}>כניסה</Link></li>
          </ul>
        </nav>
        <nav aria-label="מידע">
          <p className="text-sm font-black text-[#0E2148]">מידע</p>
          <ul className="mt-2 text-sm text-slate-600">
            <li><Link to="/terms" className={link}>תנאי שימוש</Link></li>
            <li><Link to="/privacy" className={link}>מדיניות פרטיות</Link></li>
            <li><Link to="/accessibility" className={link}>הצהרת נגישות</Link></li>
          </ul>
        </nav>
      </div>
      <p className="mx-auto mt-8 max-w-6xl text-xs text-slate-500">© {new Date().getFullYear()} Pagey · דפי נחיתה וקידום העסק בגוגל, לעסקים בישראל</p>
    </footer>
  );
}
