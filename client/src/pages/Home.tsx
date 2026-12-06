import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ArrowLeft, Check, ChevronDown, MessageCircle } from 'lucide-react';
import { LandoBot } from '../components/Lando';
import { SiteFooter, SiteHeader, focusRing, type NavItem } from '../components/marketing/SiteChrome';
import CustomerRatings from '../components/ratings/CustomerRatings';
import { PRICING, fmt } from '../config/pricing';
import { OPERATOR } from '../config/operator';
import { getPublicConfig } from '../lib/publicConfig';
import { trackEvent } from '../lib/track';

// "/" — the short umbrella homepage (redesign phase 1, docs/redesign-pagey-assistant.md; decluttered in README part 160).
// Goal: in 5 seconds a visitor knows who Pagey is and picks ONE path (Google promotion or a landing page), or tries
// the free check. One idea per section, few words, plain Hebrew for non-technical owners. The details (who does
// what, FAQ, refunds) live on /seo and /pages.
// Copy rules: plural "אתם", Pagey speaks in first person, short sentences. No ranking promise, no invented numbers
// or testimonials. Every price comes from config/pricing.ts. No framer-motion here: this page is in the main bundle.

const NAVY = '#0E2148';
const BLUE = '#2E63F6';
const PAPER = '#F4F7FC';
const LEAF = '#0E7A55';

/** The approved essence (spec 2.12.2026). The hero shows a shorter, concrete version of it (README part 160). */
export const ESSENCE = 'Pagey הוא עוזר AI שעוזר לעסקים קטנים לנצל את ה-AI כדי לקדם את העסק: ביעילות, במהירות, בקלות ובמחיר טוב.';

const AUDIT = (campaign: string) => `/audit?utm_source=home&utm_medium=cta&utm_campaign=${campaign}`;

// Old homepage anchors that now live on another page (the landing-page content moved to /pages).
const MOVED_ANCHORS: Record<string, string> = {
  '#pricing': '/pages#pricing',
  '#examples': '/pages#examples',
  '#google': '/seo',
};

function navTrack(item: NavItem, where: string) {
  trackEvent('home_nav_click', { item, location: where });
  if (item === 'seo') trackEvent('home_seo_click', { location: where });
}

function AuditButton({ campaign, location, light = false }: { campaign: string; location: string; light?: boolean }) {
  return (
    <Link to={AUDIT(campaign)} onClick={() => trackEvent('home_cta_click', { location, target: 'audit' })}
      className={`inline-flex min-h-[54px] items-center justify-center gap-2 rounded-full px-7 text-base font-extrabold transition hover:-translate-y-0.5 ${focusRing} ${light ? 'bg-white hover:bg-blue-50' : 'text-white shadow-lg shadow-blue-900/20 hover:bg-[#1E4FD6]'}`}
      style={light ? { color: NAVY } : { backgroundColor: BLUE }}>
      בדיקה חינמית של העסק בגוגל <ArrowLeft size={18} aria-hidden />
    </Link>
  );
}

// ── 1. Hero: who Pagey is, in one sentence ──
function Hero() {
  const toServices = () => {
    trackEvent('home_cta_click', { location: 'hero', target: 'services' });
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('services')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };
  return (
    <section className="px-5 pb-20 pt-12 sm:px-6 sm:pb-28 sm:pt-20" style={{ backgroundColor: PAPER }} aria-labelledby="home-title">
      <div className="mx-auto grid max-w-5xl items-center gap-10 md:grid-cols-[1.4fr_1fr] md:gap-16">
        <div className="text-center md:text-right">
          <div className="mb-6 flex justify-center md:hidden">
            <LandoBot mood="waving" size={84} className="lando-hover" />
          </div>
          <h1 id="home-title" className="text-[2.35rem] font-black leading-[1.1] tracking-tight sm:text-6xl" style={{ color: NAVY }}>
            העוזר שלכם לקידום העסק בדיגיטל
          </h1>
          <p className="mx-auto mt-6 max-w-lg text-lg leading-relaxed text-slate-700 sm:text-xl md:mx-0">
            <strong className="font-extrabold" style={{ color: NAVY }}>Pagey</strong> הוא עוזר AI שעושה בשבילכם את העבודה בגוגל ובונה לעסק דף אינטרנט.
          </p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:justify-center md:justify-start">
            <AuditButton campaign="home_hero" location="hero" />
            <button type="button" onClick={toServices}
              className={`inline-flex min-h-[54px] items-center justify-center gap-2 rounded-full bg-white px-7 text-base font-bold ring-1 ring-slate-300 transition hover:ring-[#0E2148] ${focusRing}`}
              style={{ color: NAVY }}>
              לבחירת שירות <ChevronDown size={18} aria-hidden />
            </button>
          </div>
          <p className="mt-4 text-sm text-slate-500">הבדיקה חינמית, לוקחת דקה, בלי הרשמה.</p>
        </div>

        <div className="hidden flex-col items-center md:flex">
          <p className="rounded-2xl rounded-bl-md px-4 py-2.5 text-base font-bold text-white" style={{ backgroundColor: NAVY }}>
            היי, אני Pagey.
          </p>
          <div className="lando-hover mt-3"><LandoBot mood="waving" size={190} /></div>
        </div>
      </div>
    </section>
  );
}

// ── 2. Two paths ──
interface Service {
  key: 'seo' | 'pages';
  name: string;
  tag: string;
  need: string;
  gives: { t: string; strong?: boolean }[];
  price: number;
  per: string;
  priceNote: string;
  to: string;
  cta: string;
}

function ServiceCard({ s }: { s: Service }) {
  const seo = s.key === 'seo';
  return (
    <article className="flex flex-col rounded-[1.75rem] bg-white p-7 shadow-xl shadow-slate-900/5 ring-1 ring-slate-200 sm:p-9" aria-labelledby={`svc-${s.key}`}>
      <div className="flex items-center gap-4">
        <div className="flex-shrink-0"><LandoBot mood={seo ? 'working' : 'request'} badge={seo ? 'seo' : undefined} size={60} label="" /></div>
        <h3 id={`svc-${s.key}`} className="min-w-0 text-2xl font-black leading-tight" style={{ color: NAVY }}>
          {s.tag}
          <span className="mt-0.5 block text-base font-bold text-slate-500">{s.name}</span>
        </h3>
      </div>
      <p className="mt-6 text-lg font-bold leading-snug" style={{ color: NAVY }}>{s.need}</p>

      <ul className="mt-5 space-y-3">
        {s.gives.map((g) => (
          <li key={g.t} className={`flex items-start gap-2.5 ${g.strong ? 'font-bold' : 'text-slate-700'}`} style={g.strong ? { color: '#0B5B40' } : undefined}>
            <Check size={19} className="mt-0.5 flex-shrink-0" style={{ color: LEAF }} aria-hidden />
            <span>{g.t}</span>
          </li>
        ))}
      </ul>

      <div className="mt-auto pt-8">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-4xl font-black tracking-tight" style={{ color: NAVY }}>{fmt(s.price)}<span className="mx-1 text-2xl">₪</span></span>
          <span className="text-lg font-extrabold" style={{ color: NAVY }}>{s.per}</span>
          <span className="text-sm text-slate-500">{s.priceNote}</span>
        </p>
        <Link to={s.to} onClick={() => { trackEvent('home_service_click', { service: s.key }); if (seo) trackEvent('home_seo_click', { location: 'home_card' }); }}
          className={`mt-5 inline-flex min-h-[52px] w-full items-center justify-center gap-2 rounded-full px-6 text-base font-extrabold transition hover:-translate-y-0.5 ${focusRing} ${seo ? 'text-white hover:bg-[#1E4FD6]' : 'bg-white ring-2 hover:bg-[#EEF3FF]'}`}
          style={seo ? { backgroundColor: BLUE } : { color: BLUE, ['--tw-ring-color' as string]: BLUE }}>
          {s.cta} <ArrowLeft size={18} aria-hidden />
        </Link>
      </div>
    </article>
  );
}

function Services() {
  const services: Service[] = [
    {
      key: 'seo',
      name: 'Pagey SEO',
      tag: 'קידום בגוגל',
      need: 'שלקוחות ימצאו אתכם בגוגל ויתקשרו.',
      gives: [
        { t: 'פוסט חדש בגוגל, כל שבוע' },
        { t: 'תשובות ללקוחות שכתבו ביקורת' },
        { t: 'דף אינטרנט לעסק כלול במחיר', strong: true },
      ],
      price: PRICING.seoSubscription.monthly,
      per: 'לחודש',
      priceNote: 'כולל מע"מ. ביטול מתי שרוצים',
      to: '/seo',
      cta: 'לפרטים על הקידום בגוגל',
    },
    {
      key: 'pages',
      name: 'Pagey',
      tag: 'דף אינטרנט לעסק',
      need: 'דף אחד מסודר לעסק, לשלוח ללקוחות בוואטסאפ.',
      gives: [
        { t: 'מוכן תוך דקה, בלי ידע טכני' },
        { t: 'הטקסט והתמונות מוכנים בשבילכם' },
        { t: 'בונים בחינם, משלמים רק כשמפרסמים' },
      ],
      price: PRICING.singlePage.price,
      per: 'פעם אחת',
      priceNote: 'כולל מע"מ. הדף באוויר שנה שלמה',
      to: '/pages',
      cta: 'לפרטים על דף לעסק',
    },
  ];
  return (
    <section id="services" className="scroll-mt-20 px-5 py-20 sm:px-6 sm:py-28" aria-labelledby="services-title">
      <div className="mx-auto max-w-5xl">
        <h2 id="services-title" className="text-center text-[1.9rem] font-black leading-tight tracking-tight sm:text-4xl" style={{ color: NAVY }}>מה אתם צריכים?</h2>
        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:gap-8">
          {services.map((s) => <ServiceCard key={s.key} s={s} />)}
        </div>
      </div>
    </section>
  );
}

// ── 3. How it works: 3 steps, one line each ──
function How() {
  const steps = [
    { t: 'מספרים לי על העסק', d: 'שם, תחום ואזור. זה הכול.' },
    { t: 'אני עושה את העבודה', d: 'בונה את הדף, ובקידום גם מפרסם כל שבוע.' },
    { t: 'לקוחות פונים אליכם', d: 'בטלפון, בוואטסאפ או בטופס. ישר אליכם.' },
  ];
  return (
    <section id="how" className="scroll-mt-20 px-5 py-20 sm:px-6 sm:py-28" style={{ backgroundColor: PAPER }} aria-labelledby="how-title">
      <div className="mx-auto max-w-5xl">
        <h2 id="how-title" className="text-center text-[1.9rem] font-black leading-tight tracking-tight sm:text-4xl" style={{ color: NAVY }}>איך זה עובד</h2>
        <ol className="mt-12 grid gap-8 md:grid-cols-3 md:gap-10">
          {steps.map((s, i) => (
            <li key={s.t} className="flex items-start gap-4 md:flex-col md:items-center md:text-center">
              <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-full text-xl font-black text-white" style={{ backgroundColor: BLUE }} aria-hidden>{i + 1}</span>
              <div>
                <h3 className="text-xl font-black" style={{ color: NAVY }}><span className="sr-only">שלב {i + 1}: </span>{s.t}</h3>
                <p className="mt-1.5 text-lg leading-relaxed text-slate-600">{s.d}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ── 4. Trust, in one line ──
function Trust() {
  const items = ['מתפרסם רק על סמך פרטים שאישרתם', 'אפשר לעצור בכל רגע', 'ביטול המנוי מתי שרוצים'];
  return (
    <section className="px-5 py-14 sm:px-6 sm:py-16" aria-label="איך אני עובד">
      <ul className="mx-auto flex max-w-5xl flex-col items-center gap-x-10 gap-y-3 text-center sm:flex-row sm:flex-wrap sm:justify-center">
        {items.map((t) => (
          <li key={t} className="flex items-center gap-2 text-base font-bold text-slate-700">
            <Check size={18} className="flex-shrink-0" style={{ color: LEAF }} aria-hidden />{t}
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── 5. Closing CTA ──
function Closing() {
  const [wa, setWa] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getPublicConfig().then((c) => { if (alive) setWa(c?.concierge ? (c.concierge.replace(/\D/g, '') || null) : null); });
    return () => { alive = false; };
  }, []);
  return (
    <section className="px-5 pb-20 sm:px-6 sm:pb-28" aria-labelledby="closing-title">
      <div className="mx-auto flex max-w-5xl flex-col items-center rounded-[2rem] px-6 py-12 text-center sm:px-12 sm:py-16" style={{ backgroundColor: NAVY }}>
        <span className="rounded-2xl bg-white p-1.5"><LandoBot mood="pointing" size={64} label="" /></span>
        <h2 id="closing-title" className="mt-6 text-[1.75rem] font-black leading-tight text-white sm:text-4xl">לא בטוחים מה מתאים לכם?</h2>
        <p className="mt-3 text-lg text-blue-100">תתחילו מבדיקה חינמית. תוך דקה תראו מה חסר לכם בגוגל.</p>
        <div className="mt-8"><AuditButton campaign="home_footer" location="closing" light /></div>
        {/* The number comes from CONCIERGE_WHATSAPP (server config); none configured: the email instead. */}
        <a href={wa ? `https://wa.me/${wa}` : `mailto:${OPERATOR.email}`} target={wa ? '_blank' : undefined} rel={wa ? 'noopener noreferrer' : undefined}
          onClick={() => trackEvent('Concierge_Clicked', { location: 'home' })}
          className={`mt-5 inline-flex min-h-[44px] items-center gap-2 font-bold text-blue-100 underline-offset-4 hover:text-white hover:underline ${focusRing}`}>
          <MessageCircle size={17} aria-hidden /> שאלה? כתבו לנו{wa ? ' בוואטסאפ' : ''}
        </a>
      </div>
    </section>
  );
}

export default function Home() {
  const { hash } = useLocation();
  const navigate = useNavigate();

  // Old links to the former homepage's sections keep working: they now live on /pages or /seo.
  useEffect(() => {
    const target = MOVED_ANCHORS[hash];
    if (target) navigate(target, { replace: true });
  }, [hash, navigate]);

  useEffect(() => { trackEvent('home_page_view'); }, []);

  return (
    <div dir="rtl" className="min-h-screen bg-white font-sans text-slate-800">
      <Helmet>
        <title>Pagey — העוזר שלכם לקידום העסק בדיגיטל</title>
        <link rel="canonical" href="https://pagey.co.il/" />
      </Helmet>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:right-4 focus:top-4 focus:z-[60] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2 focus:font-bold focus:shadow">דילוג לתוכן</a>
      <SiteHeader onNav={navTrack} />
      <main id="main">
        <Hero />
        <Services />
        <How />
        <Trust />
        {/* Real customers' ratings; renders nothing until 3 are approved. */}
        <CustomerRatings product="seo" />
        <Closing />
      </main>
      <SiteFooter onNav={navTrack} />
    </div>
  );
}
