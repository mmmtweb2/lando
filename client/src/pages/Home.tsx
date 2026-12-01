import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  ArrowLeft, Check, ChevronDown, FileText, MessageCircle, PenLine, Search, ShieldCheck, Sparkles, Star,
} from 'lucide-react';
import { LandoBot } from '../components/Lando';
import { SiteFooter, SiteHeader, focusRing, type NavItem } from '../components/marketing/SiteChrome';
import CustomerRatings from '../components/ratings/CustomerRatings';
import { PRICING, fmt } from '../config/pricing';
import { OPERATOR } from '../config/operator';
import { getPublicConfig } from '../lib/publicConfig';
import { trackEvent } from '../lib/track';

// "/" — the short umbrella homepage (redesign phase 1, docs/redesign-pagey-assistant.md).
// Pagey is an AI assistant with two capabilities: Pagey (a landing page for the business) and
// Pagey SEO · קידום בגוגל (which includes the landing page). The full landing-page sales page moved to /pages.
// Copy rules: plural "אתם", Pagey speaks in first person about what it does, short sentences, a little
// humour (never next to money). No ranking promise, no invented numbers or testimonials.
// Every price comes from config/pricing.ts. No framer-motion here: this page is in the main bundle.

const NAVY = '#0E2148';
const BLUE = '#2E63F6';
const PAPER = '#F4F7FC';
const CYAN = '#6FE7FF';
const LEAF = '#0E7A55';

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

function SectionHead({ id, title, lead, center = false }: { id?: string; title: string; lead?: string; center?: boolean }) {
  return (
    <div className={`max-w-2xl ${center ? 'mx-auto text-center' : ''}`}>
      <h2 id={id} className="text-[1.75rem] font-black leading-tight tracking-tight sm:text-4xl" style={{ color: NAVY }}>{title}</h2>
      {lead && <p className="mt-3 text-lg leading-relaxed text-slate-600">{lead}</p>}
    </div>
  );
}

// ── 1. Hero ──
function Hero() {
  const toServices = () => {
    trackEvent('home_cta_click', { location: 'hero', target: 'services' });
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    document.getElementById('services')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };
  return (
    <section className="relative overflow-hidden px-4 pb-16 pt-10 sm:px-6 sm:pb-24 sm:pt-16" style={{ backgroundColor: PAPER }} aria-labelledby="home-title">
      <div aria-hidden className="pointer-events-none absolute inset-0 opacity-[0.5]"
        style={{ backgroundImage: 'radial-gradient(#C9D5F2 1px, transparent 1px)', backgroundSize: '22px 22px', maskImage: 'linear-gradient(to bottom, #000 30%, transparent)' }} />
      <div className="relative mx-auto grid max-w-6xl items-center gap-10 md:grid-cols-[1.25fr_1fr] md:gap-14">
        <div className="text-center md:text-right">
          {/* Phones: Pagey waves hello right above the headline (the big card is for wider screens). */}
          <div className="mb-5 flex items-end justify-center gap-2 md:hidden">
            <LandoBot mood="waving" size={82} className="lando-hover" />
            <p className="mb-8 rounded-2xl rounded-br-md px-3.5 py-2 text-sm font-bold text-white" style={{ backgroundColor: NAVY }}>היי, אני Pagey.</p>
          </div>
          <p className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-sm font-bold shadow-sm ring-1 ring-slate-200" style={{ color: BLUE }}>
            <Sparkles size={15} aria-hidden /> עוזר AI לעסקים קטנים
          </p>
          <h1 id="home-title" className="mt-5 text-[2.4rem] font-black leading-[1.08] tracking-tight sm:text-6xl" style={{ color: NAVY }}>
            העוזר שלכם לקידום העסק בדיגיטל
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-lg leading-relaxed text-slate-700 sm:text-xl md:mx-0">
            <strong className="font-extrabold" style={{ color: NAVY }}>Pagey</strong>{ESSENCE.slice('Pagey'.length)}
          </p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center md:justify-start">
            <Link to={AUDIT('home_hero')} onClick={() => trackEvent('home_cta_click', { location: 'hero', target: 'audit' })}
              className={`inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full px-7 text-base font-extrabold text-white shadow-lg shadow-blue-900/20 transition hover:-translate-y-0.5 hover:bg-[#1E4FD6] ${focusRing}`}
              style={{ backgroundColor: BLUE }}>
              בדיקה חינמית של העסק בגוגל <ArrowLeft size={18} aria-hidden />
            </Link>
            <button type="button" onClick={toServices}
              className={`inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-white px-7 text-base font-bold ring-1 ring-slate-300 transition hover:ring-[#0E2148] ${focusRing}`}
              style={{ color: NAVY }}>
              לבחירת שירות <ChevronDown size={18} aria-hidden />
            </button>
          </div>
          <p className="mt-4 text-sm text-slate-500">הבדיקה חינמית, לוקחת דקה ולא דורשת הרשמה.</p>
        </div>

        {/* Pagey says hello. Decorative chips name what it does; no numbers, nothing presented as a real business. */}
        <div className="relative mx-auto hidden w-full max-w-[380px] flex-col items-center md:flex">
          <div className="relative w-full rounded-[2rem] bg-white px-6 pb-6 pt-8 text-center shadow-xl shadow-slate-900/5 ring-1 ring-slate-200">
            <p className="relative mx-auto inline-block rounded-2xl rounded-bl-md px-4 py-2.5 text-base font-bold text-white" style={{ backgroundColor: NAVY }}>
              היי, אני Pagey. בואו נדאג שימצאו אתכם.
            </p>
            <div className="mt-4 flex justify-center">
              <div className="lando-hover"><LandoBot mood="waving" size={168} /></div>
            </div>
            <ul className="mt-5 grid gap-2 text-right text-sm font-bold" style={{ color: NAVY }}>
              {[
                { I: FileText, t: 'בונה לעסק דף נחיתה' },
                { I: PenLine, t: 'מפרסם בשבילכם בגוגל, כל שבוע' },
                { I: Star, t: 'עונה לביקורות בשמכם' },
              ].map(({ I, t }) => (
                <li key={t} className="flex items-center gap-3 rounded-xl px-3 py-2.5" style={{ backgroundColor: PAPER }}>
                  <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-white" style={{ color: BLUE }}><I size={16} aria-hidden /></span>
                  {t}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </section>
  );
}

// ── 2. Services ──
interface Service {
  key: 'seo' | 'pages';
  name: string;
  tag: string;
  need: string;
  gives: { t: string; strong?: boolean }[];
  fit: string;
  price: number;
  priceNote: string;
  to: string;
  cta: string;
}

function ServiceCard({ s }: { s: Service }) {
  const seo = s.key === 'seo';
  return (
    <article className="flex flex-col overflow-hidden rounded-[1.75rem] bg-white shadow-xl shadow-slate-900/5 ring-1 ring-slate-200" aria-labelledby={`svc-${s.key}`}>
      <div className="px-6 pb-5 pt-6 sm:px-8" style={{ backgroundColor: seo ? '#EEF3FF' : PAPER }}>
        <div className="flex items-center gap-4">
          <div className="flex-shrink-0"><LandoBot mood={seo ? 'working' : 'request'} badge={seo ? 'seo' : undefined} size={68} label="" /></div>
          <h3 id={`svc-${s.key}`} className="min-w-0 text-2xl font-black leading-tight" style={{ color: NAVY }}>
            {s.name} <span className="block text-lg font-extrabold sm:inline" style={{ color: BLUE }}><span className="hidden sm:inline">· </span>{s.tag}</span>
          </h3>
        </div>
        <p className="mt-4 text-[17px] font-bold leading-snug" style={{ color: NAVY }}>{s.need}</p>
      </div>

      <div className="flex flex-1 flex-col px-6 pb-7 pt-6 sm:px-8">
        <p className="text-sm font-black text-slate-500">מה מקבלים</p>
        <ul className="mt-3 space-y-2.5">
          {s.gives.map((g) => (
            <li key={g.t} className={`flex items-start gap-2.5 ${g.strong ? 'rounded-xl px-3 py-2 font-bold' : ''}`}
              style={g.strong ? { backgroundColor: '#E8F6EF', color: '#0B5B40' } : undefined}>
              <Check size={18} className="mt-0.5 flex-shrink-0" style={{ color: LEAF }} aria-hidden />
              <span className={g.strong ? '' : 'text-slate-700'}>{g.t}</span>
            </li>
          ))}
        </ul>

        <div className="mt-5 rounded-xl border-r-4 bg-slate-50 px-4 py-3" style={{ borderColor: BLUE }}>
          <p className="text-sm font-black" style={{ color: NAVY }}>מה מתאים לכם?</p>
          <p className="mt-0.5 text-[15px] leading-relaxed text-slate-700">{s.fit}</p>
        </div>

        <div className="mt-auto pt-6">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-4xl font-black tracking-tight" style={{ color: NAVY }}>{fmt(s.price)}<span className="mx-1.5 inline-block text-2xl">₪</span></span>
            <span className="text-sm font-bold text-slate-600">{s.priceNote}</span>
          </p>
          <Link to={s.to} onClick={() => { trackEvent('home_service_click', { service: s.key }); if (seo) trackEvent('home_seo_click', { location: 'home_card' }); }}
            className={`mt-4 inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-full px-6 text-base font-extrabold transition hover:-translate-y-0.5 ${focusRing} ${seo ? 'text-white hover:bg-[#1E4FD6]' : 'bg-white ring-2 hover:bg-[#EEF3FF]'}`}
            style={seo ? { backgroundColor: BLUE } : { color: BLUE, ['--tw-ring-color' as string]: BLUE }}>
            {s.cta} <ArrowLeft size={18} aria-hidden />
          </Link>
        </div>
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
      need: 'בשביל שלקוחות ימצאו אתכם בגוגל ויפנו אליכם.',
      gives: [
        { t: 'פוסט חדש בכרטיס העסק בגוגל, כל שבוע' },
        { t: 'תשובות לביקורות. לביקורת שלילית: טיוטה לאישור שלכם' },
        { t: 'כרטיס גוגל מעודכן: שעות, חגים, אתר ותמונות' },
        { t: 'סיכום חודשי: מה עשיתי ואיך הגיעו הפניות' },
        { t: 'דף נחיתה לעסק, כלול במנוי', strong: true },
      ],
      fit: 'מתאים לכם אם הלקוחות שלכם מחפשים בגוגל, ואין לכם זמן לטפל בכרטיס העסק כל שבוע.',
      price: PRICING.seoSubscription.monthly,
      priceNote: 'לחודש, כולל מע"מ. ביטול מתי שרוצים',
      to: '/seo',
      cta: 'לפרטים על הקידום בגוגל',
    },
    {
      key: 'pages',
      name: 'Pagey',
      tag: 'דף נחיתה לעסק',
      need: 'בשביל דף מקצועי אחד, מהר: למודעות, לוואטסאפ ולביו באינסטגרם.',
      gives: [
        { t: 'דף מוכן בדקה בערך, בלי ידע טכני' },
        { t: 'אני כותב את התוכן ובוחר עיצוב ותמונות' },
        { t: 'טופס פנייה: כל פנייה מגיעה אליכם' },
        { t: 'כתובת משלכם, לשיתוף בכל מקום' },
        { t: 'בונים בחינם, משלמים רק כשמפרסמים' },
      ],
      fit: 'מתאים לכם אם אתם צריכים דף אחד מסודר לשתף עם לקוחות, בלי מנוי.',
      price: PRICING.singlePage.price,
      priceNote: 'לדף, תשלום אחד שכולל שנה באוויר',
      to: '/pages',
      cta: 'לפרטים על דף לעסק',
    },
  ];
  return (
    <section id="services" className="scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24" aria-labelledby="services-title">
      <div className="mx-auto max-w-6xl">
        <SectionHead id="services-title" center title="במה Pagey יכול לעזור?" lead="שני שירותים. בוחרים לפי מה שהעסק צריך עכשיו." />
        <div className="mt-12 grid gap-6 md:grid-cols-2 lg:gap-8">
          {services.map((s) => <ServiceCard key={s.key} s={s} />)}
        </div>
      </div>
    </section>
  );
}

// ── 3. How it works ──
function How() {
  const steps = [
    { mood: 'question' as const, t: 'מספרים לי על העסק', d: 'שם, תחום, אזור וכמה מילים. אם יש לכם כרטיס בגוגל, מחברים אותו פעם אחת.' },
    { mood: 'working' as const, t: 'אני בונה ומקדם', d: 'אני בונה לעסק דף נחיתה. ובמנוי Pagey SEO · קידום בגוגל, אני גם מפרסם בשבילכם כל שבוע.' },
    { mood: 'success' as const, t: 'אתם מקבלים פניות', d: 'לקוח מתקשר, שולח וואטסאפ או ממלא טופס, והפנייה מגיעה ישר אליכם.' },
  ];
  return (
    <section id="how" className="scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24" style={{ backgroundColor: PAPER }} aria-labelledby="how-title">
      <div className="mx-auto max-w-6xl">
        <SectionHead id="how-title" center title="איך זה עובד" lead="שלושה צעדים. הקפה שלכם אפילו לא יספיק להתקרר." />
        <ol className="relative mt-12 grid gap-5 md:grid-cols-3 md:gap-6">
          <span aria-hidden className="absolute right-[16%] left-[16%] top-[70px] hidden border-t-2 border-dashed border-[#C6D2F2] md:block" />
          {steps.map((s, i) => (
            <li key={s.t} className="relative flex items-start gap-4 rounded-3xl bg-white p-5 ring-1 ring-slate-200 md:flex-col md:items-center md:p-7 md:text-center">
              <div className="flex h-[96px] w-[88px] flex-shrink-0 items-center justify-center md:h-[110px] md:w-auto">
                <LandoBot mood={s.mood} size={84} label="" />
              </div>
              <div>
                <p className="text-sm font-black" style={{ color: BLUE }}>שלב {i + 1}</p>
                <h3 className="mt-1 text-xl font-black" style={{ color: NAVY }}>{s.t}</h3>
                <p className="mt-2 leading-relaxed text-slate-600">{s.d}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

// ── 4. Who does what (marketing version of the dashboard summary card, dashboard/intro/cards.ts) ──
const YOU = ['מאשרים את פרטי העסק, פעם אחת', 'שולחים ללקוחות קישור לביקורת', 'חוזרים מהר לכל פנייה'];
const ME = [
  'כותב ומפרסם פוסט חדש בגוגל, כל שבוע',
  'עונה לביקורות. לביקורת שלילית אני מכין טיוטה, והיא יוצאת רק באישור שלכם',
  'שומר על כרטיס גוגל מעודכן ומחובר לדף',
  'בונה ומעדכן את דף הנחיתה של העסק',
  'שולח סיכום חודשי במייל',
];

function Split() {
  return (
    <section id="split" className="px-4 py-16 sm:px-6 sm:py-24" aria-labelledby="split-title">
      <div className="mx-auto max-w-6xl">
        <SectionHead id="split-title" title="מה אני עושה ומה אתם עושים" lead="החלק שלכם קצר, ורובו בהתחלה. את השאר אני עושה כל שבוע, גם כשאתם עסוקים." />
        <div className="mt-10 grid overflow-hidden rounded-3xl ring-1 ring-slate-200 md:grid-cols-[2fr_3fr]">
          <div className="bg-white p-6 sm:p-8">
            <h3 className="text-xl font-black" style={{ color: NAVY }}>אתם: 3 דברים</h3>
            <ul className="mt-6 space-y-4">
              {YOU.map((t) => (
                <li key={t} className="flex items-start gap-3 text-slate-700">
                  <span className="mt-1.5 h-2.5 w-2.5 flex-shrink-0 rounded-full ring-2 ring-slate-400" aria-hidden />{t}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative p-6 text-white sm:p-8" style={{ backgroundColor: NAVY }}>
            <div className="flex items-center justify-between gap-4">
              <h3 className="text-xl font-black">אני: כל השאר</h3>
              <span className="flex-shrink-0 rounded-2xl bg-white p-1.5"><LandoBot mood="working" badge="seo" size={52} label="" /></span>
            </div>
            <ul className="mt-5 grid gap-4 sm:grid-cols-2">
              {ME.map((t) => (
                <li key={t} className="flex items-start gap-3 text-blue-50">
                  <Check size={18} className="mt-0.5 flex-shrink-0" style={{ color: CYAN }} aria-hidden />{t}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <p className="mt-4 text-sm leading-relaxed text-slate-600">
          זה מה שקורה במנוי Pagey SEO · קידום בגוגל. בדף לעסק בלבד: אני בונה את הדף, ואתם משתפים את הקישור ומקבלים את הפניות.
        </p>
      </div>
    </section>
  );
}

// ── 5. Fair and transparent ──
function Fair() {
  const items = [
    { t: 'בלי הבטחת מקום ראשון', d: 'אף אחד לא יכול להבטיח מקום בגוגל, ואני לא מבטיח. אני דואג שהכרטיס יהיה מלא, פעיל ועונה ללקוחות.' },
    { t: 'בלי ביקורות מזויפות', d: 'ביקורת כותב רק לקוח אמיתי. אני עוזר לכם לבקש אותה, ועונה לה בשמכם.' },
    { t: 'רק מה שאישרתם', d: 'כל מה שמתפרסם בשמכם מבוסס על פרטי העסק שאישרתם, ואפשר לעצור כל דבר.' },
    { t: 'ביטול והחזר לפי התנאים', d: 'במנוי Pagey SEO · קידום בגוגל: ביטול תוך 14 יום מהתשלום הראשון מזכה בהחזר מלא. בדף לעסק: משלמים רק כשמפרסמים, בלי חיוב אוטומטי.' },
  ];
  return (
    <section id="fair" className="px-4 py-16 sm:px-6 sm:py-24" style={{ backgroundColor: PAPER }} aria-labelledby="fair-title">
      <div className="mx-auto max-w-6xl">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl bg-white ring-1 ring-slate-200" style={{ color: LEAF }}><ShieldCheck size={26} aria-hidden /></span>
          <SectionHead id="fair-title" title="הוגן ושקוף" lead="ככה אני עובד, בלי אותיות קטנות." />
        </div>
        <ul className="mt-10 grid gap-4 sm:grid-cols-2">
          {items.map((i) => (
            <li key={i.t} className="rounded-2xl bg-white p-5 ring-1 ring-slate-200 sm:p-6">
              <h3 className="flex items-center gap-2 text-lg font-black" style={{ color: NAVY }}><Check size={19} style={{ color: LEAF }} aria-hidden />{i.t}</h3>
              <p className="mt-2 leading-relaxed text-slate-600">{i.d}</p>
            </li>
          ))}
        </ul>
        <p className="mt-5 text-sm text-slate-600">
          הפרטים המלאים ב<Link to="/terms" className={`font-bold underline underline-offset-4 ${focusRing}`} style={{ color: BLUE }}>תנאי השימוש</Link>.
        </p>
      </div>
    </section>
  );
}

// ── 6. FAQ + closing CTA ──
const FAQ = [
  { id: 'diff', q: 'מה ההבדל בין Pagey ל-Pagey SEO (קידום בגוגל)?', a: 'Pagey בונה לעסק דף נחיתה. Pagey SEO · קידום בגוגל מטפל בשבילכם בכרטיס העסק בגוגל כל שבוע, ודף הנחיתה כלול בו.' },
  { id: 'price', q: 'כמה זה עולה?', a: `Pagey SEO · קידום בגוגל: ${fmt(PRICING.seoSubscription.monthly)} ₪ לחודש, או ${fmt(PRICING.seoSubscription.annual)} ₪ לשנה. דף לעסק: ${fmt(PRICING.singlePage.price)} ₪ לדף, תשלום אחד שכולל שנה באוויר. כל המחירים כוללים מע"מ.` },
  { id: 'rank', q: 'תבטיחו לנו מקום ראשון בגוגל?', a: 'לא. אף אחד לא יכול להבטיח את זה. אני דואג שהכרטיס שלכם יהיה מלא, פעיל ועונה ללקוחות.' },
  { id: 'tech', q: 'צריך ידע טכני או הרבה זמן?', a: 'לא. מספרים לי על העסק ומאשרים פעם אחת. את העבודה השוטפת אני עושה, ואם נתקעתם יש לנו וואטסאפ.' },
  { id: 'start', q: 'איפה כדאי להתחיל?', a: 'בבדיקה החינמית: כותבים שם עסק ועיר, ותוך דקה רואים מה חסר בכרטיס שלכם בגוגל. משם קל יותר להחליט.' },
];

function Faq() {
  return (
    <section id="faq" className="scroll-mt-20 px-4 py-16 sm:px-6 sm:py-24" aria-labelledby="faq-title">
      <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[1fr_2fr]">
        <SectionHead id="faq-title" title="שאלות נפוצות" lead="תשובות קצרות. בלי מילים גדולות." />
        <div className="divide-y divide-slate-200 border-y border-slate-200">
          {FAQ.map((f) => (
            <details key={f.id} className="group py-1" onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) trackEvent('home_faq_open', { question_id: f.id }); }}>
              <summary className={`flex min-h-[56px] cursor-pointer list-none items-center justify-between gap-3 rounded-lg py-3 text-lg font-bold [&::-webkit-details-marker]:hidden ${focusRing}`} style={{ color: NAVY }}>
                <span>{f.q}</span>
                <ChevronDown size={20} className="flex-shrink-0 transition group-open:rotate-180" aria-hidden />
              </summary>
              <p className="pb-5 leading-relaxed text-slate-600">{f.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

function Closing() {
  const [wa, setWa] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getPublicConfig().then((c) => { if (alive) setWa(c?.concierge ? (c.concierge.replace(/\D/g, '') || null) : null); });
    return () => { alive = false; };
  }, []);
  return (
    <section className="px-4 pb-16 sm:px-6 sm:pb-24" aria-labelledby="closing-title">
      <div className="relative mx-auto max-w-6xl overflow-hidden rounded-[2rem] px-6 py-10 sm:px-12 sm:py-14" style={{ backgroundColor: NAVY }}>
        <div aria-hidden className="pointer-events-none absolute -left-16 -top-20 h-64 w-64 rounded-full" style={{ background: 'radial-gradient(circle, rgba(111,231,255,.22), transparent 70%)' }} />
        <div className="relative flex flex-col gap-8 md:flex-row md:items-center md:justify-between">
          <div className="max-w-xl">
            <h2 id="closing-title" className="text-[1.75rem] font-black leading-tight text-white sm:text-4xl">רוצים לראות מה רואים כשמחפשים אתכם?</h2>
            <p className="mt-3 flex items-center gap-2 text-lg text-blue-100"><Search size={17} aria-hidden /> בדיקה חינמית, דקה, בלי הרשמה.</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="flex-shrink-0 rounded-2xl bg-white p-1.5"><LandoBot mood="pointing" size={66} label="" /></span>
            <Link to={AUDIT('home_footer')} onClick={() => trackEvent('home_cta_click', { location: 'closing', target: 'audit' })}
              className={`inline-flex min-h-[52px] items-center justify-center gap-2 rounded-full bg-white px-6 text-base font-extrabold transition hover:-translate-y-0.5 hover:bg-blue-50 sm:px-7 ${focusRing}`}
              style={{ color: NAVY }}>
              בדיקה חינמית של העסק בגוגל <ArrowLeft size={18} aria-hidden />
            </Link>
          </div>
        </div>
        <div className="relative mt-8 flex flex-wrap gap-x-6 gap-y-1 border-t border-white/15 pt-5 text-sm">
          <Link to="/seo" onClick={() => trackEvent('home_seo_click', { location: 'closing' })} className={`inline-flex min-h-[44px] items-center gap-1.5 font-bold text-blue-100 hover:text-white ${focusRing}`}>
            Pagey SEO · קידום בגוגל <ArrowLeft size={15} aria-hidden />
          </Link>
          <Link to="/pages" onClick={() => trackEvent('home_service_click', { service: 'pages', location: 'closing' })} className={`inline-flex min-h-[44px] items-center gap-1.5 font-bold text-blue-100 hover:text-white ${focusRing}`}>
            Pagey · דף נחיתה לעסק <ArrowLeft size={15} aria-hidden />
          </Link>
          {/* The number comes from CONCIERGE_WHATSAPP (server config); none configured: the email instead. */}
          <a href={wa ? `https://wa.me/${wa}` : `mailto:${OPERATOR.email}`} target={wa ? '_blank' : undefined} rel={wa ? 'noopener noreferrer' : undefined}
            onClick={() => trackEvent('Concierge_Clicked', { location: 'home' })}
            className={`inline-flex min-h-[44px] items-center gap-1.5 font-bold text-blue-100 hover:text-white ${focusRing}`}>
            <MessageCircle size={15} aria-hidden /> שאלה? כתבו לנו{wa ? ' בוואטסאפ' : ''}
          </a>
        </div>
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
        <Split />
        <Fair />
        {/* Real customers' ratings; renders nothing until 3 are approved. */}
        <CustomerRatings product="seo" />
        <Faq />
        <Closing />
      </main>
      <SiteFooter onNav={navTrack} />
    </div>
  );
}
