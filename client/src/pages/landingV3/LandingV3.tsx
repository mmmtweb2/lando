// Design V3 ("Pinkas"): an open, editorial page — no cards inside sheets inside stripes. One folio
// (number + title + hairline) per section, services as a price-list, a single inked band for the
// process, a closing colour block. Motion is a thin layer that switches off in edit mode and for
// visitors who ask for reduced motion. Rendered by LandingViewer when `designV3` is on.
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, ComponentType, ReactNode } from 'react';
import { Camera, ChevronLeft, ChevronRight, MapPin, Palette, Phone, Plus, Sparkles, X } from 'lucide-react';
import { buildPalette } from './color';
import { groupWords, keepTogether } from '../../lib/keepTogether';
import { Bidi } from '../../components/Bidi';
import { ContactEditButton, TeamSection, beforeAfterHasContent, renderBeforeAfter, renderPracticalGuide, teamHasContent, type Kit } from './HealthSections';
import type { SectionKey, TeamMember } from '../../config/pageCategory';
import { altFor, aspectOf, buildSrcSet, focalPosition, intrinsicSize, planGallery, planHero, type ImgMeta, type MetaMap } from '../../lib/landingImages';
import type { PageStrings } from '../../i18n/pageStrings';
import { LIST_SHOWN, isFolded, placeLine } from '../../lib/pageCalm';
import { FaqItemTools, FaqListTools, type FaqEditApi } from '../../components/FaqEditTools';
import './landingV3.css';

// ── What LandingViewer hands over (kept structural so there is no import cycle) ──
type TextComp = ComponentType<{
  as?: string; value: string; onCommit: (t: string) => void; isEditing: boolean;
  className?: string; style?: CSSProperties; placeholder?: string;
}>;
type ImageComp = ComponentType<{
  src?: string | null; primaryColor: string; secondaryColor: string; logoUrl?: string | null;
  className?: string; style?: CSSProperties; isEditingMode: boolean; canEdit: boolean;
  onEditClick: () => void; darken?: boolean; collapseEmpty?: boolean;
  sizes?: string; priority?: boolean; lazy?: boolean;
}>;
type SectionWrapComp = ComponentType<{
  children: ReactNode; isEditing: boolean; isHidden: boolean; label: string; onToggleHide: () => void;
  /** README part 176: where an editor deep link (focus=services|faq|gallery|texts) scrolls to: data-v3-sec */
  anchor?: string;
}>;

export interface V3Ctx {
  businessName: string;
  logoUrl: string | null;
  phone: string;
  email: string;
  address: string;
  hours: string;
  /** The regions the business serves, from the business card (README part 143); '' when the page is not linked. */
  areas: string;
  facebookUrl: string | null;
  instagramUrl: string | null;
  hero: { title: string; subtitle: string; cta: string };
  about: { heading: string; content: string } | null;
  aboutImage: string | null;
  /** alt text, sizes and focal point per photo URL (README part 140); empty for photos stored before it */
  imageInfo: MetaMap;
  /** AI-generated pictures carry no information of their own: alt="" */
  decorativeImages: boolean;
  services: Array<{ id?: string; title: string; description: string }>;
  serviceImages: Array<string | null>;
  galleryUrls: string[];
  heroImageUrl: string | null;
  process: Array<{ step_number?: number; title: string; description: string }>;
  testimonials: Array<{ quote: string; author: string; role: string }>;
  faq: Array<{ question: string; answer: string }>;
  badges: string[];
  /** Page template (README part 141): 'health' draws the clinic template, every other category draws 'general'. */
  template: 'general' | 'health';
  /** Body sections of this page's category, in order (config/pageCategory.ts). */
  order: SectionKey[];
  team: TeamMember[];
  teamHeading: string;
  /** Languages spoken at the business; the health template shows "מדברים ...". */
  spokenLanguages: string[];
  practical: { parking?: string; accessibility?: string };
  /** The business's Google reviews (README part 143), drawn in the reviews section. The page is complete without it. */
  reviewsSlot: ReactNode | null;
  /** Practical details that come from the business card (Google), not from the page: not editable here. */
  cardFacts: string[];
  /** Editor only: "photos from the Google listing" next to "add a photo" in the gallery (null when the page is not linked). */
  galleryExtra: ReactNode | null;
  headings: { services: string; process: string; testimonials: string; faq: string };
  closing: { headline: string; subline: string; waMessage: string | null };
  // palette / type
  primary: string; secondary: string; accent: string; bgTint?: string;
  /** README part 183: the owner's background tint; when set it IS the paper. */
  surface?: string;
  headingFont: string; bodyFont: string;
  vibe: 'luxury' | 'playful' | 'warm' | 'corporate' | 'tech';
  // behaviour
  isEditing: boolean; canEdit: boolean; reduceMotion: boolean; topPad: number;
  ctaHref: string; ctaIcon: ReactNode; isWhatsApp: boolean;
  serviceHref: (title: string) => string;
  onCta: (href: string) => void;
  getEdit: (path: string, fallback: string) => string;
  setEdit: (path: string, value: string) => void;
  openImageModal: (slot: string) => void;
  removeGalleryImage: (i: number) => void;
  isHidden: (ids: string[]) => boolean;
  toggleHidden: (ids: string[]) => void;
  maxGallery: number;
  EditableText: TextComp; EditableImage: ImageComp; SectionWrap: SectionWrapComp;
  headerExtra: ReactNode;
  leadForm: ReactNode;
  /** per-page terms + accessibility statement (legal, in the owner's name) and the Pagey credit line (null when white-label) */
  legal: ReactNode;
  credit: ReactNode;
  waIcon: ReactNode;
  /** Page language (README part 142): its direction, its fixed words, and the switch between languages (null = one language). */
  lang: string;
  dir: 'rtl' | 'ltr';
  t: PageStrings;
  langSwitch: ReactNode;
  /** Editor only (README part 166): opens the "פרטי קשר" panel; null for visitors and outside edit mode. */
  editContact?: (() => void) | null;
  /** Editor only (README part 171): add / delete / reorder questions and "עוד 3 שאלות"; null for visitors. */
  faqEdit?: FaqEditApi | null;
  /** Editor only (README part 176): the yellow named tags on the page; null for visitors and outside edit mode. */
  editTags?: { colors: (() => void) | null; polishServices: (() => void) | null } | null;
}

const d = (n: number): CSSProperties => ({ ['--d' as string]: `${n.toFixed(2)}s` } as CSSProperties);

// DIALS: what makes a barber, a clinic and a caterer look different with the same skeleton.
const DIALS = {
  luxury:    { imgR: '2px',  plateR: '2px',                 pill: '2px',  leaders: false },
  corporate: { imgR: '8px',  plateR: '8px',                 pill: '8px',  leaders: false },
  tech:      { imgR: '12px', plateR: '14px',                pill: '10px', leaders: false },
  warm:      { imgR: '18px', plateR: '999px 999px 18px 18px', pill: '999px', leaders: true },
  playful:   { imgR: '28px', plateR: '40px 40px 90px 40px', pill: '999px', leaders: true },
} as const;

// ── small pieces ──────────────────────────────────────────────────────────────

function Words({ text, base = 0, hlLast = false }: { text: string; base?: number; hlLast?: boolean }) {
  // Units, not raw words: "בת ים" and short words like "של" never break apart (fix 01.12).
  const words = groupWords(text);
  return (
    <>
      {words.map((w, i) => {
        const node = (
          <span className="w"><span className="wi" style={d(base + i * 0.09)}>{w}</span></span>
        );
        const last = i === words.length - 1;
        return (
          <Fragment key={i}>
            {hlLast && last ? (
              <span className="hl">{node}
                <svg viewBox="0 0 240 14" preserveAspectRatio="none" aria-hidden="true"><path pathLength={1} d="M3 9C40 3 80 12 120 7s80-4 117 2" /></svg>
              </span>
            ) : node}
            {!last && ' '}
          </Fragment>
        );
      })}
    </>
  );
}

function Count({ pre, num, suf, motion }: { pre: string; num: string; suf: string; motion: boolean }) {
  const target = parseFloat(num.replace(/,/g, ''));
  const comma = num.includes(',');
  const [v, setV] = useState(motion ? 0 : target);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!motion || !ref.current || !isFinite(target)) { setV(target); return; }
    let raf = 0;
    const io = new IntersectionObserver((es) => {
      if (!es[0].isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (now: number) => {
        const k = Math.min(1, (now - t0) / 1500);
        setV(Math.round(target * (1 - Math.pow(1 - k, 3))));
        if (k < 1) raf = requestAnimationFrame(tick);
      };
      setTimeout(() => { raf = requestAnimationFrame(tick); }, 250);
    }, { threshold: 0.3 });
    io.observe(ref.current);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, [motion, target]);
  return <span ref={ref} dir="ltr" style={{ display: 'inline-block' }}>{pre}{comma ? v.toLocaleString('en-US') : v}{suf}</span>;
}

function parseFact(label: string): { pre: string; num: string; suf: string; rest: string } | null {
  const m = label.match(/^(\D*?)(\d[\d,.]*)(\S*)\s*(.*)$/);
  if (!m || !m[4] || parseFloat(m[2].replace(/,/g, '')) <= 0) return null;
  return { pre: m[1].trim(), num: m[2], suf: m[3], rest: m[4] };
}

function Typing({ text, motion, label }: { text: string; motion: boolean; label: string }) {
  const [phase, setPhase] = useState<'idle' | 'pre' | 'pop'>(motion ? 'idle' : 'pop');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!motion || !ref.current) return;
    let t: ReturnType<typeof setTimeout>;
    const io = new IntersectionObserver((es) => {
      if (!es[0].isIntersecting) return;
      io.disconnect();
      setPhase('pre');
      t = setTimeout(() => setPhase('pop'), 1100);
    }, { threshold: 0.4 });
    io.observe(ref.current);
    return () => { io.disconnect(); clearTimeout(t); };
  }, [motion]);
  return (
    <div ref={ref} className={`msg ${phase === 'pre' ? 'pre' : ''} ${phase === 'pop' ? 'pop' : ''}`} style={phase === 'idle' ? { opacity: 0 } : undefined}>
      <small>{label}</small>
      <span className="dots"><b /><b /><b /></span>
      <p>{text}</p>
    </div>
  );
}

function FaqItem({ q, a, open, edit, motion, hide = false, tools = null }: { q: ReactNode; a: ReactNode; open: boolean; edit: boolean; motion: boolean; hide?: boolean; tools?: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const pRef = useRef<HTMLDivElement>(null);
  function toggle(e: React.MouseEvent) {
    if (edit) return;
    e.preventDefault();
    const det = ref.current, p = pRef.current;
    if (!det || !p) return;
    if (!motion || !p.animate) { det.open = !det.open; return; }
    if (!det.open) {
      det.open = true;
      p.animate([{ height: '0px', opacity: 0 }, { height: `${p.offsetHeight}px`, opacity: 1 }], { duration: 380, easing: 'cubic-bezier(.2,.7,.2,1)' });
    } else {
      p.animate([{ height: `${p.offsetHeight}px`, opacity: 1 }, { height: '0px', opacity: 0 }], { duration: 280, easing: 'ease' })
        .onfinish = () => { det.open = false; };
    }
  }
  return (
    <details ref={ref} open={open || edit} data-rv="" hidden={hide || undefined}>
      <summary onClick={toggle}>{q}<i /></summary>
      <div ref={pRef} className="ans">{a}</div>
      {tools}
    </details>
  );
}

/** One photo: its smaller copy for phones, reserved space, focal point, lazy below the fold. */
function Photo({ src, info, alt, sizes, lazy = true, className, style }: {
  src: string; info?: ImgMeta; alt: string; sizes?: string; lazy?: boolean; className?: string; style?: CSSProperties;
}) {
  const srcSet = sizes ? buildSrcSet(src, info) : undefined;
  return (
    <img className={className} src={src} srcSet={srcSet} sizes={srcSet ? sizes : undefined} {...intrinsicSize(info)} alt={alt}
      loading={lazy ? 'lazy' : undefined} decoding="async" style={{ objectPosition: focalPosition(info), ...style }} />
  );
}

/** The opening image: the phone gets the portrait crop, a wide screen the 1600px picture (or its 640px copy). */
function HeroPicture({ src, info, alt }: { src: string; info?: ImgMeta; alt: string }) {
  return (
    <picture>
      {info?.pm && <source media="(max-width: 859px)" srcSet={info.pm} width={info.pw} height={info.ph} />}
      <img src={src} srcSet={buildSrcSet(src, info)} sizes="100vw" {...intrinsicSize(info)} alt={alt}
        fetchPriority="high" decoding="async" />
    </picture>
  );
}

// ── main ──────────────────────────────────────────────────────────────────────

export default function LandingV3({ ctx }: { ctx: V3Ctx }) {
  const c = ctx;
  const { EditableText: ET, EditableImage: EI, SectionWrap: SW } = c;
  const motion = !c.reduceMotion && !c.isEditing;
  const rootRef = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [moreSvc, setMoreSvc] = useState(false);
  const [moreFaq, setMoreFaq] = useState(false);
  const dial = DIALS[c.vibe] ?? DIALS.corporate;
  const pal = useMemo(() => buildPalette(c.primary, c.accent, c.bgTint, c.surface), [c.primary, c.accent, c.bgTint, c.surface]);

  const rootStyle = {
    '--paper': pal.paper, '--ink': pal.ink, '--primary': pal.primary, '--primary-ink': pal.primaryInk,
    '--accent': pal.accent, '--accent-ink': pal.accentInk, '--on-accent': pal.onAccent, '--hi': pal.hi,
    '--rule': pal.rule, '--muted': pal.muted, '--band-accent': pal.bandAccent,
    // README part 156: Heebo, Assistant and Frank Ruhl Libre have no Cyrillic. Rubik (already loaded) does, so
    // Russian letters fall back to it instead of the browser's default serif; Hebrew and Latin are unchanged.
    '--head': `${c.headingFont}, "Rubik", system-ui, sans-serif`, '--body': `${c.bodyFont}, "Rubik", system-ui, sans-serif`,
    '--img-r': dial.imgR, '--plate-r': dial.plateR, '--pill': dial.pill, '--img-f': 'none',
    '--toppad': `${c.topPad}px`, '--cut': '34px',
  } as CSSProperties;

  // reveal-on-scroll (adds `in` to [data-rv]/[data-io] elements once visible)
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    if (!motion) { root.querySelectorAll('[data-rv],[data-io]').forEach((el) => el.classList.add('in')); return; }
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { threshold: 0.18, rootMargin: '0px 0px -6% 0px' });
    root.querySelectorAll('[data-rv]:not(.in),[data-io]:not(.in)').forEach((el) => io.observe(el));
    return () => io.disconnect();
  });

  useEffect(() => {
    if (!motion) { setReady(true); return; }   // eslint-disable-line react-hooks/set-state-in-effect -- motion is off in edit mode: show everything at once
    const r = requestAnimationFrame(() => requestAnimationFrame(() => setReady(true)));
    return () => cancelAnimationFrame(r);
  }, [motion]);

  // scroll progress line (CSS variable, no re-render)
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !motion) return;
    let tick = false;
    const on = () => {
      if (tick) return;
      tick = true;
      requestAnimationFrame(() => {
        const max = document.documentElement.scrollHeight - innerHeight;
        root.style.setProperty('--p', String(max > 0 ? Math.min(1, scrollY / max) : 0));
        tick = false;
      });
    };
    addEventListener('scroll', on, { passive: true });
    on();
    return () => removeEventListener('scroll', on);
  }, [motion]);

  // ── data shaping ──
  const placeholder = (q: string) => q.includes('הכנס כאן') || q.includes('ציטוט אמיתי');
  const testimonials = c.canEdit ? c.testimonials : c.testimonials.filter((t) => !placeholder(t.quote));
  const health = c.template === 'health';
  const facts = (health ? [] : c.badges).map(parseFact).filter((f): f is NonNullable<ReturnType<typeof parseFact>> => !!f).slice(0, 3);
  // README part 163: the round rotating "sticker" (one word badge on the opening) and the moving strip of
  // services under it are gone: they competed with the headline and the button, and the strip repeated the
  // services list. The number facts (years, customers) stay: they are the opening's one row of proof.
  const infoOf = (src: string | null | undefined): ImgMeta | undefined => (src ? c.imageInfo[src] : undefined);
  const altOf = (src: string) => (infoOf(src)?.alt || c.lang === 'he' ? altFor(infoOf(src), c.businessName, c.decorativeImages) : (c.decorativeImages ? '' : c.t.altFallback(c.businessName)));
  // The opening photo. A logo-looking file is never the hero: it is shown contained in the gallery instead.
  const heroIsLogo = !!c.heroImageUrl && !!infoOf(c.heroImageUrl)?.logo;
  const photoHero = !!c.heroImageUrl && !heroIsLogo;
  const heroInfo = infoOf(c.heroImageUrl);
  const heroLayout = planHero(heroInfo);
  const filledGallery = [
    ...(heroIsLogo && c.heroImageUrl ? [{ src: c.heroImageUrl, i: -1 }] : []),
    ...c.galleryUrls.map((src, i) => ({ src, i })).filter((x) => !!x.src),
  ];
  const nextFree = (() => { for (let i = 0; i < c.maxGallery; i++) if (!c.galleryUrls[i]) return i; return -1; })();
  const gallery = planGallery(filledGallery.map((x) => aspectOf(infoOf(x.src))));
  const cta = (href: string) => ({ href, target: '_blank' as const, rel: 'noopener noreferrer', onClick: () => c.onCta(href) });

  // section numbering (only visible sections count)
  let no = 0;
  const nextNo = () => String(++no).padStart(2, '0');
  const folio = (n: string, title: ReactNode) => (
    <header className="folio" data-io=""><span className="no">{n}</span><h2>{typeof title === 'string' ? keepTogether(title) : title}</h2><i className="rule" /></header>
  );

  // about: first sentence is the statement, the rest is body copy (edit mode edits the whole text)
  const aboutText = c.about ? c.getEdit('about.content', c.about.content) : '';
  const cut = aboutText.search(/[.!?](\s|$)/);
  const statement = !c.isEditing && cut > 8 && cut < aboutText.length - 1 ? aboutText.slice(0, cut + 1) : '';
  const aboutRest = statement ? aboutText.slice(statement.length).trim() : aboutText;
  const stWords = statement.replace(/[.!?]$/, '').split(' ');
  const stLast = stWords.pop() ?? '';

  const sec = (ids: string[], label: string, node: ReactNode, anchor?: string) => (
    <SW isEditing={c.isEditing} isHidden={c.isHidden(ids)} label={label} onToggleHide={() => c.toggleHidden(ids)} anchor={anchor}>{node}</SW>
  );
  const secA = (anchor: string, ids: string[], label: string, node: ReactNode) => sec(ids, label, node, anchor);
  // README part 176: the yellow named tags (the approved prototype), only in edit mode
  const tags = c.isEditing && c.canEdit ? c.editTags ?? null : null;

  // The body sections are drawn in the order the page's category asks for (config/pageCategory.ts); a thunk that is
  // not in the order is never called, so the numbering of the folios always follows what is on the page.
  const kit: Kit = { c, nextNo, folio, sec, d };
  const ordered = (m: Partial<Record<SectionKey, () => ReactNode>>) =>
    c.order.map((k) => <Fragment key={k}>{m[k]?.()}</Fragment>);

  const heroTitle = c.getEdit('hero.title', c.hero.title);
  const subtitle = c.getEdit('hero.subtitle', c.hero.subtitle);
  const ctaText = c.getEdit('hero.primary_cta_text', c.hero.cta);

  // README part 163: the opening says what + where + one way to reach the business.
  const place = placeLine(c.address, c.areas, `${heroTitle} ${subtitle}`);
  // The phone number next to the button only when it is a SECOND way in (the button opens WhatsApp / mail / a
  // link); when the button itself dials, the number beside it was the same action twice.
  const ctaDials = c.ctaHref.startsWith('tel:');
  const Chevron = c.dir === 'rtl' ? ChevronLeft : ChevronRight;
  const folded = (n: number, i: number, open: boolean) => isFolded(n, i, open, c.isEditing);
  const moreToggle = (n: number, open: boolean, set: (v: boolean) => void) => (
    !c.isEditing && folded(n, LIST_SHOWN, false) ? (
      <button type="button" className="more-btn" aria-expanded={open} onClick={() => set(!open)}>
        {open ? c.t.showLess : c.t.showMore(n - LIST_SHOWN)}
      </button>
    ) : null
  );
  const heroCtas = (
    <div className="act">
      {place && <p className="where"><MapPin aria-hidden="true" /><span dir="auto">{place}</span></p>}
      <div className="cta-row">
        <a className="btn" {...cta(c.ctaHref)}>{c.ctaIcon}{ctaText}</a>
        {c.phone && !ctaDials && (health && c.isWhatsApp
          ? <a className="btn ghost" href={`tel:${c.phone}`} onClick={() => c.onCta(`tel:${c.phone}`)}><Phone /> {c.t.call} <span dir="ltr">{c.phone}</span></a>
          : <a className="tel" href={`tel:${c.phone}`} onClick={() => c.onCta(`tel:${c.phone}`)}><Phone aria-hidden="true" /> <span dir="ltr">{c.phone}</span></a>)}
      </div>
    </div>
  );

  return (
    <div ref={rootRef} className={`lp3 ${motion ? 'm' : ''}${health ? ' q' : ''}`} dir={c.dir} lang={c.lang} style={rootStyle}>
      {/* header: one thin line */}
      {/* README part 163: on a phone the floating button (LandingViewer: shown whenever ctaHref !== '#') is the one
          always-there action, so the header keeps only the name; a wide screen keeps the header button. */}
      <header className={`top${c.langSwitch ? ' has-lsw' : ''}${c.ctaHref !== '#' ? ' has-fab' : ''}`}>
        <div className="wrap">
          <div className="brand">
            {c.logoUrl && <img src={c.logoUrl} alt={c.businessName} />}
            <b><Bidi text={c.businessName} /></b>
          </div>
          {c.headerExtra}
          {c.langSwitch}
          <a className="btn sm top-cta" {...cta(c.ctaHref)}>{ctaText}</a>
        </div>
        {motion && <i className="prog" />}
      </header>

      <main id="page-content" tabIndex={-1}>
        {/* hero: with a photo, the photo IS the opening (full width on a phone, wide on a desktop) and the
            headline sits on it under a scrim; without one, a typographic poster */}
        {photoHero ? (
          <>
            <section className={`hero hp ${heroLayout} ${ready ? 'go' : ''}`}>
              <div className="hp-fig" data-pm={heroInfo?.pm ? '' : undefined} style={{ ['--fp' as string]: focalPosition(heroInfo) } as CSSProperties}>
                <HeroPicture src={c.heroImageUrl as string} info={heroInfo} alt={altOf(c.heroImageUrl as string)} />
              </div>
              <div className="hp-scrim" aria-hidden="true" />
              <div className="wrap hp-in">
                <div className="copy">
                  {c.isEditing ? (
                    <ET as="h1" value={heroTitle} onCommit={(v) => c.setEdit('hero.title', v)} isEditing />
                  ) : (
                    <h1><Words text={heroTitle} base={0.1} hlLast={!health} /></h1>
                  )}
                  <div className="sub">
                    {(subtitle || c.isEditing) && (c.isEditing
                      ? <ET as="p" className="lead" value={subtitle} onCommit={(v) => c.setEdit('hero.subtitle', v)} isEditing />
                      : <p className="lead">{keepTogether(subtitle)}</p>)}
                    {heroCtas}
                  </div>
                </div>
              </div>
              {tags && (
                <div className="ed-tags">
                  <button type="button" className="ed-tag" onClick={() => c.openImageModal('hero')} data-tag="hero-image"><Camera size={18} aria-hidden /> החלפת תמונה</button>
                  {tags.colors && <button type="button" className="ed-tag" onClick={tags.colors} data-tag="colors"><Palette size={18} aria-hidden /> צבעים</button>}
                </div>
              )}
            </section>
            {facts.length > 0 && (
              <div className="wrap">
                <dl className="facts hp-facts" data-io="">
                  {facts.map((f, i) => (
                    <div key={i} style={d(i * 0.12)}><dt><Count pre={f.pre} num={f.num} suf={f.suf} motion={motion} /></dt><dd>{f.rest}</dd></div>
                  ))}
                </dl>
              </div>
            )}
          </>
        ) : (
          <section className={`hero wrap ${ready ? 'go' : ''}`}>
            <div className="copy">
              {c.isEditing ? (
                <ET as="h1" value={heroTitle} onCommit={(v) => c.setEdit('hero.title', v)} isEditing />
              ) : (
                <h1><Words text={heroTitle} base={0.1} hlLast={!health} /></h1>
              )}
              <div className="sub">
                {(subtitle || c.isEditing) && (c.isEditing
                  ? <ET as="p" className="lead" value={subtitle} onCommit={(v) => c.setEdit('hero.subtitle', v)} isEditing />
                  : <p className="lead">{keepTogether(subtitle)}</p>)}
                {heroCtas}
              </div>
              {c.isEditing && c.canEdit && (
                <button type="button" className="tile-add hero-add" onClick={() => c.openImageModal('hero')}>
                  <Camera size={18} /> הוספת תמונה ראשית
                </button>
              )}
              {tags?.colors && <button type="button" className="ed-tag" onClick={tags.colors} data-tag="colors"><Palette size={18} aria-hidden /> צבעים</button>}
            </div>
            {facts.length > 0 && (
              <dl className="facts" data-io="">
                {facts.map((f, i) => (
                  <div key={i} style={d(i * 0.12)}><dt><Count pre={f.pre} num={f.num} suf={f.suf} motion={motion} /></dt><dd>{f.rest}</dd></div>
                ))}
              </dl>
            )}
          </section>
        )}

        {ordered({
        // about: a big statement + body copy
        about: () => c.about && (c.about.content || c.isEditing) && secA('about', ['about'], 'קצת עלינו', (
          <section className="wrap about"><div className="sec" style={{ '--pad': '56px' } as CSSProperties}>
            {folio(nextNo(), c.getEdit('about.heading', c.about.heading || c.t.aboutFallback))}
            <div>
              {statement && (
                <p className="statement" data-io="">{stWords.join(' ')} <em>{stLast}</em>.</p>
              )}
              {c.isEditing ? (
                <ET as="p" className="rest" value={aboutText} onCommit={(v) => c.setEdit('about.content', v)} isEditing />
              ) : (
                aboutRest && <div className="cols" data-rv=""><p className="rest">{aboutRest}</p></div>
              )}
              {c.aboutImage && <figure className="about-fig" data-rv=""><Photo src={c.aboutImage} info={infoOf(c.aboutImage)} alt={altOf(c.aboutImage)} sizes="(min-width: 860px) 360px, 100vw" /></figure>}
            </div>
          </div></section>
        )),

        // services: a price-list, not cards
        services: () => c.services.length > 0 && secA('services', ['services_bento', 'services_grid'], 'שירותים', (
          <section className={`wrap ${dial.leaders ? 'leaders' : ''}`}><div className="sec">
            {folio(nextNo(), c.headings.services)}
            <div>
            {tags?.polishServices && <p className="ed-tag-row"><button type="button" className="ed-tag" onClick={tags.polishServices} data-tag="polish-services"><Sparkles size={18} aria-hidden /> לשפר ניסוח</button></p>}
            <ol className="rows">
              {c.services.map((s, i) => {
                const title = c.getEdit(`services.${i}.title`, s.title);
                const desc = c.getEdit(`services.${i}.description`, s.description);
                const img = c.serviceImages[i];
                // README part 163: no running number per row (the section already has one), and on a phone a quiet
                // arrow instead of repeating "ask about it on WhatsApp" on every row; the whole row stays the link.
                const inner = (
                  <>
                    <div className="body">
                      {c.isEditing
                        ? <ET as="h3" value={title} onCommit={(v) => c.setEdit(`services.${i}.title`, v)} isEditing />
                        : <h3>{title}</h3>}
                      {c.isEditing
                        ? <ET as="p" value={desc} onCommit={(v) => c.setEdit(`services.${i}.description`, v)} isEditing />
                        : <p>{desc}</p>}
                      {(img || c.isEditing) && (
                        <div className={img ? 'thumb-box' : 'thumb-edit'}>
                          <EI collapseEmpty src={img} primaryColor={c.primary} secondaryColor={c.secondary} logoUrl={c.logoUrl}
                            className="thumb" sizes="64px" lazy isEditingMode={c.isEditing} canEdit={c.canEdit} onEditClick={() => c.openImageModal(`service_${i}`)} />
                        </div>
                      )}
                    </div>
                    {!c.isEditing && (
                      <span className="go">
                        <span className="go-t">{c.isWhatsApp ? c.t.askOnWhatsApp : c.hero.cta}</span>
                        <Chevron className="chev" aria-hidden="true" />
                      </span>
                    )}
                  </>
                );
                const href = c.serviceHref(title);
                return (
                  <li key={s.id ?? i} data-rv="" style={d(Math.min(i, LIST_SHOWN) * 0.09)} hidden={folded(c.services.length, i, moreSvc) || undefined}>
                    {c.isEditing
                      ? <div className="row">{inner}</div>
                      : <a className="row" href={href} target="_blank" rel="noopener noreferrer" onClick={() => c.onCta(href)}>{inner}</a>}
                  </li>
                );
              })}
            </ol>
            {moreToggle(c.services.length, moreSvc, setMoreSvc)}
            </div>
          </div></section>
        )),

        // gallery: the owner's other photos. The layout follows how many there are and whether they are
        // portrait or landscape; it is made of whole rows, so it never ends with a gap (see planGallery)
        gallery: () => (filledGallery.length > 0 || c.canEdit && c.isEditing) && secA('gallery', ['gallery'], 'גלריה', (
          <section className="wrap"><div className="sec" style={{ '--padD': '72px', '--pad': '56px' } as CSSProperties}>
            {folio(nextNo(), c.isEditing
              ? <ET as="span" value={c.getEdit('gallery.heading', c.t.gallery)} onCommit={(v) => c.setEdit('gallery.heading', v)} isEditing />
              : c.getEdit('gallery.heading', c.t.gallery))}
            <div className="gal-wrap">
              {filledGallery.length > 0 && (
                <div className={`gal ${gallery.kind} ${gallery.box ?? ''}`} data-io="">
                  {filledGallery.map((x, k) => {
                    const t = gallery.tiles[k];
                    const info = infoOf(x.src);
                    return (
                      <figure key={`${x.i}-${x.src}`} className={`gt ${info?.logo ? 'is-logo' : ''}`}
                        style={{ ['--mc' as string]: t.m.c, ['--mr' as string]: t.m.r, ['--dc' as string]: t.d.c, ['--dr' as string]: t.d.r, ...d(k * 0.1) } as CSSProperties}>
                        <Photo src={x.src} info={info} alt={altOf(x.src)} sizes={t.sizes} />
                        {c.isEditing && c.canEdit && x.i >= 0 && (
                          <>
                            <button type="button" className="rm" aria-label="הסר תמונה" onClick={() => c.removeGalleryImage(x.i)}><X size={16} /></button>
                            <button type="button" className="chg" onClick={() => c.openImageModal(`gallery_${x.i}`)}><Camera size={14} /> שנה</button>
                          </>
                        )}
                      </figure>
                    );
                  })}
                </div>
              )}
              {c.isEditing && c.canEdit && nextFree >= 0 && (
                <button type="button" className="tile-add" onClick={() => c.openImageModal(`gallery_${nextFree}`)}>
                  <Plus size={22} /> הוסף תמונה לגלריה
                </button>
              )}
              {c.isEditing && c.canEdit && c.galleryExtra}
            </div>
          </div></section>
        )),

        // process: the one inked band (the health template's "first visit")
        process: () => c.process.length > 0 && sec(['process_timeline', 'process_horizontal'], 'תהליך', (
          <section className="band slant"><div className="wrap"><div className="sec nobor" style={{ '--pad': '40px' } as CSSProperties}>
            {folio(nextNo(), c.headings.process)}
            <ol className="steps">
              {c.process.map((s, i) => (
                <li key={i} data-io="" style={d(i * 0.14)}>
                  <span className="big">{s.step_number ?? i + 1}</span>
                  <div>
                    {c.isEditing
                      ? <ET as="h3" value={c.getEdit(`process_steps.${i}.title`, s.title)} onCommit={(v) => c.setEdit(`process_steps.${i}.title`, v)} isEditing />
                      : <h3>{s.title}</h3>}
                    {c.isEditing
                      ? <ET as="p" value={c.getEdit(`process_steps.${i}.description`, s.description)} onCommit={(v) => c.setEdit(`process_steps.${i}.description`, v)} isEditing />
                      : <p>{s.description}</p>}
                  </div>
                </li>
              ))}
            </ol>
          </div></div></section>
        )),

        // testimonials: one big quote, the rest as quiet rows (+ the hook for live reviews)
        testimonials: () => (testimonials.length > 0 || !!c.reviewsSlot) && sec(['testimonials_grid'], 'המלצות', (
          <section className="wrap"><div className="sec" style={{ '--pad': '56px' } as CSSProperties}>
            {folio(nextNo(), c.headings.testimonials)}
            {testimonials.length > 0 && <div className="qwrap">
              {testimonials.slice(0, 1).map((t, i) => (
                <figure className="qbig" key={i} data-io="">
                  <div className="qm" aria-hidden="true">”</div>
                  <blockquote>
                    {c.isEditing
                      ? <ET as="span" value={c.getEdit(`testimonials.${i}.quote`, t.quote)} onCommit={(v) => c.setEdit(`testimonials.${i}.quote`, v)} isEditing />
                      : t.quote}
                  </blockquote>
                  <figcaption>
                    {c.isEditing
                      ? <ET as="span" value={c.getEdit(`testimonials.${i}.author`, t.author)} onCommit={(v) => c.setEdit(`testimonials.${i}.author`, v)} isEditing />
                      : <b>{t.author}</b>}
                    {t.role ? <> · {c.isEditing
                      ? <ET as="span" value={c.getEdit(`testimonials.${i}.role`, t.role)} onCommit={(v) => c.setEdit(`testimonials.${i}.role`, v)} isEditing />
                      : t.role}</> : null}
                  </figcaption>
                </figure>
              ))}
              {testimonials.length > 1 && (
                <div className="qsmall">
                  {testimonials.slice(1).map((t, k) => {
                    const i = k + 1;
                    return (
                      <figure key={i} data-rv="" style={d(k * 0.09)}>
                        <blockquote>
                          {c.isEditing
                            ? <ET as="span" value={c.getEdit(`testimonials.${i}.quote`, t.quote)} onCommit={(v) => c.setEdit(`testimonials.${i}.quote`, v)} isEditing />
                            : t.quote}
                        </blockquote>
                        <figcaption>
                          {c.isEditing
                            ? <ET as="span" value={c.getEdit(`testimonials.${i}.author`, t.author)} onCommit={(v) => c.setEdit(`testimonials.${i}.author`, v)} isEditing />
                            : <b>{t.author}</b>}
                          {t.role ? <> · {t.role}</> : null}
                        </figcaption>
                      </figure>
                    );
                  })}
                </div>
              )}
            </div>}
            {c.reviewsSlot && <div className="gr-slot">{c.reviewsSlot}</div>}
          </div></section>
        )),

        // faq: hairlines only
        faq: () => (c.faq.length > 0 || !!c.faqEdit) && secA('faq', ['faq_accordion'], 'שאלות נפוצות', (
          <section className="wrap faq"><div className="sec" style={{ '--pad': '56px' } as CSSProperties}>
            {folio(nextNo(), c.headings.faq)}
            <div>
              {c.faq.map((f, i) => (
                <FaqItem key={i} open={false} edit={c.isEditing} motion={motion} hide={folded(c.faq.length, i, moreFaq)}
                  q={c.isEditing
                    ? <ET as="span" value={c.getEdit(`faq.${i}.question`, f.question)} onCommit={(v) => c.setEdit(`faq.${i}.question`, v)} isEditing placeholder="כתבו כאן את השאלה" />
                    : f.question}
                  a={c.isEditing
                    ? <ET as="p" value={c.getEdit(`faq.${i}.answer`, f.answer)} onCommit={(v) => c.setEdit(`faq.${i}.answer`, v)} isEditing placeholder="וכאן את התשובה" />
                    : <p>{f.answer}</p>}
                  tools={c.faqEdit ? <FaqItemTools api={c.faqEdit} i={i} /> : null} />
              ))}
              {moreToggle(c.faq.length, moreFaq, setMoreFaq)}
              {c.faqEdit && <FaqListTools api={c.faqEdit} />}
            </div>
          </div></section>
        )),

        // visit: big address + two links, no map iframe (the health template's practical guide)
        visit: () => health ? renderPracticalGuide(kit) : (c.address || c.hours || c.areas) && (
          <section className="wrap visit"><div className="sec" style={{ '--pad': '56px' } as CSSProperties}>
            {folio(nextNo(), c.t.visit)}
            <div className="cols">
              <div>
                {c.address && <p className="addr" data-rv="" dir="auto">{c.address}</p>}
                {c.hours && <p className="hours" data-rv="" style={{ whiteSpace: 'pre-line' }}>{c.hours}</p>}
                {/* README part 143: what the Google listing states (service area, accessibility, parking) */}
                {c.areas && <p className="hours" data-rv=""><b>{c.t.guide.areas}:</b> <span dir="auto">{c.areas}</span></p>}
                {c.cardFacts.includes('accessibility') && <p className="hours" data-rv=""><b>{c.t.guide.accessibility}:</b> {c.practical.accessibility}</p>}
                {c.cardFacts.includes('parking') && <p className="hours" data-rv=""><b>{c.t.guide.parking}:</b> {c.practical.parking}</p>}
                {c.editContact && <ContactEditButton onClick={c.editContact} />}
              </div>
              {c.address && (
                <div className="links">
                  <a data-rv="" href={`https://waze.com/ul?q=${encodeURIComponent(c.address)}&navigate=yes`} target="_blank" rel="noopener noreferrer">{c.t.waze}</a>
                  <a data-rv="" style={d(0.09)} href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.address)}`} target="_blank" rel="noopener noreferrer">Google Maps</a>
                </div>
              )}
            </div>
          </div></section>
        ),

        // health only: the doctor and team, and the before/after photos (switched off until the owner turns it on)
        team: () => health && teamHasContent(c) && <TeamSection kit={kit} no={nextNo()} />,
        before_after: () => health && beforeAfterHasContent(c) && renderBeforeAfter(kit),
        })}

        {c.leadForm && <div className="wrap lead-wrap">{c.leadForm}</div>}

        {/* closing: one colour block */}
        <section className="close"><div className="wrap inner">
          <div>
            <h2 data-io="">{motion ? <Words text={c.closing.headline} /> : c.closing.headline}</h2>
            {c.closing.subline && <p style={{ marginTop: 14, maxWidth: 420 }}>{c.closing.subline}</p>}
          </div>
          <div>
            {c.closing.waMessage && <Typing text={c.closing.waMessage} motion={motion} label={c.t.waPreview} />}
            <a className="btn on-accent" {...cta(c.ctaHref)}>{c.ctaIcon}{ctaText}</a>
          </div>
        </div></section>
      </main>

      <footer className="foot"><div className="wrap">
        <span><b><Bidi text={c.businessName} /></b>{c.phone ? <> · <span dir="ltr">{c.phone}</span></> : null}{c.email ? <> · <a href={`mailto:${c.email}`} dir="ltr">{c.email}</a></> : null}</span>
        <span className="soc">
          {c.facebookUrl && <a href={c.facebookUrl} target="_blank" rel="noopener noreferrer">Facebook</a>}
          {c.instagramUrl && <a href={c.instagramUrl} target="_blank" rel="noopener noreferrer">Instagram</a>}
        </span>
        {c.editContact && <ContactEditButton onClick={c.editContact} />}
      </div></footer>
      {c.legal}
      {c.credit}
    </div>
  );
}
