import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useParams, Link, useLocation, useNavigate } from 'react-router-dom';
import { CREDIT_URL, shareUrl, subdomainPageSlug } from '../lib/pageUrl';
import { isDesignV3 } from '../lib/designChoice';
import { PRICING, perPage } from '../config/pricing';
import { Helmet } from 'react-helmet-async';
import { motion, AnimatePresence, useScroll, useSpring, useReducedMotion, useTransform, useInView } from 'framer-motion';
import { Loader2, MapPin, Mail, Phone, Pencil, Check, ChevronDown, ExternalLink as ExternalLinkIcon, Camera, Upload, Sparkles, EyeOff, Eye, LayoutDashboard, Clock, Share2, Star, Zap, Gem, Award, Target, Layers, Compass, ChevronLeft, X, Plus, Tag, ImagePlus, MoreHorizontal, Palette } from 'lucide-react';
import { useUser } from '../context/UserContext';
import WalletBadge from '../components/WalletBadge';
import { authFetch } from '../lib/api';
import { trackEvent } from '../lib/analytics';
import { CREDIT_COSTS } from '../config/credits';
import { LandoMark } from '../components/Lando';
import PageLegalFooter from '../components/PageLegalFooter';
import RefundAck from '../components/RefundAck';
import CouponField, { type CouponQuote } from '../components/CouponField';
import { safeHttpUrl } from '../lib/safeUrl';
import { buildPageTitle, isolate } from '../lib/pageText';
import { Bidi } from '../components/Bidi';
import ImageEditor from '../components/ImageEditor';
import type { V3Ctx } from './landingV3/LandingV3';
import { LangMenu, LanguagePanel, type PageTranslation } from './landingV3/PageLanguages';
import { pageStrings } from '../i18n/pageStrings';
import {
  SOURCE_LANG, TRANSLATION_LANGS, applyTranslation, decideRedirect, editPathToKeys, langDir, langPath, parseLangPath,
  readLangChoice, rememberAutoRedirect, rememberLangChoice, translatedAlts, type LangCode,
} from '../i18n/landingLanguages';
import {
  CATEGORY_NAMES, IMPLEMENTED_CATEGORIES, SPOKEN_LANGUAGES_DEFAULT, normalizeCategory, parseLanguages, sectionOrderFor, hiddenByDefaultFor, templateFor,
  type CategoryId, type TeamMember,
} from '../config/pageCategory';
import { readImgMeta, promoteLegacyHero, altFor, buildSrcSet, focalPosition, intrinsicSize, type ImgMeta, type MetaMap } from '../lib/landingImages';
import { REVIEWS_SECTION_ID, practicalDetails, readPageGoogle } from '../lib/pageGoogle';
import { GoogleReviews } from './landingV3/GoogleReviews';
import { GooglePhotosPicker, serverGooglePhotos } from './landingV3/GooglePhotosPicker';
import { PageRefreshButton } from '../components/PageRefreshDialog';
import { REFRESH, type RefreshApplied } from '../lib/pageRefresh';
import { includedPageCopy, type BillingAccess } from '../lib/billingState';
import ContactEditPanel from '../components/ContactEditPanel';
import DesignPanel, { type LogoColors } from '../components/DesignPanel';
import { FaqItemTools, FaqListTools, type FaqEditApi } from '../components/FaqEditTools';
import { addFaq, cleanFaq, moveFaq, removeFaq, type FaqItem } from '../lib/faqEdit';
import type { SaveOutcome } from '../components/ContactEditPanel';
import { buildWhatsAppUrl, contactErrorsFromServer, contactLinks, isContactEditPath, isCtaMethod, type ContactDraft, type ContactErrors } from '../lib/pageContact';

// Design V3 ("Pinkas") lives in its own chunk, loaded only for pages that use it.
const LandingV3 = React.lazy(() => import('./landingV3/LandingV3'));

// ─── Types ────────────────────────────────────────────────────────────────────

type ThemeVibe = 'luxury' | 'playful' | 'warm' | 'corporate' | 'tech';
type FontStyle = 'sans' | 'serif' | 'rounded';
type StructuralLayout = 'bento' | 'editorial' | 'split' | 'classic';

interface ServiceItem {
  id: string;
  title: string;
  description: string;
  service_image_prompt?: string;  // v2 — cinematic landscape photo
  service_icon_keyword?: string;  // v2 — English keyword for 3D icon generation
  icon_prompt?: string;           // v1 compat
}

// Supports both v1 (old DB rows) and v2 (new rows) — all fields optional
interface AiContent {
  // v2
  page_strategy?: {
    detected_goal?: string;
    target_audience_emotion?: string;
    structural_layout?: StructuralLayout;
  };
  hero?: {
    title?: string;
    subtitle?: string;         // v2
    slogan?: string;           // v1 compat
    primary_cta_text?: string; // v2
    hero_image_prompt?: string;
  };
  about?: { heading?: string; content?: string };
  services_or_benefits?: ServiceItem[]; // v2
  services?: ServiceItem[];             // v1 compat
  contact?: {
    phone?: string;
    email?: string;
    address?: string;
    business_hours?: string;   // free text, shown verbatim in the "visit us" section
    cta_text?: string;         // v1 compat
    whatsapp_message?: string;
    cta_type?: string;         // user-chosen CTA target: whatsapp|email|phone|link
    whatsapp?: string;         // README part 166: the WhatsApp number when it is not the phone ('' = same as phone)
  };
  // v2
  design_system?: {
    primary_color?: string;
    secondary_color?: string;
    accent_color?: string;
    bg_light_tint?: string;
    font_style?: FontStyle;
    image_keywords?: string[];
  };
  // v1 compat
  design_hints?: {
    primary_color?: string;
    secondary_color?: string;
    accent_color?: string;
    theme_vibe?: ThemeVibe;
    font_style?: FontStyle;
    bg_style?: { type?: 'gradient' | 'solid'; colors?: string[] };
    image_keywords?: string[];
    structural_layout?: StructuralLayout;
  };
  // long-form sections (v2+)
  benefits?: Array<{ title: string; description: string }>;
  faq?: Array<{ question: string; answer: string }>;
  process_steps?: Array<{ step_number: number; title: string; description: string }>;
  testimonials?: Array<{ quote: string; author: string; role: string }>;
  cta_banner_subline?: string;
  typography_pairing?: 'luxury' | 'tech' | 'modern_clean';
  color_palette?: { primary: string; secondary_accent: string; surface_bg: string };
  layout_composition?: string[];
  design_tokens?: {
    image_treatment?: string;
    background_effect?: string;
  };
  hidden_sections?: string[];
  // Category templates (README part 141). The health template's doctor and team, languages line and practical lines.
  team?: TeamMember[];
  team_heading?: string;
  spoken_languages?: string[];
  practical_info?: { parking?: string; accessibility?: string };
  // v2 — generative SEO + trust
  seo_title?: string;
  seo_description?: string;
  trust_badges?: Array<{ label: string }>;
  // per-section heading/kicker overrides (part 16)
  services_heading?: string;
  services_kicker?: string;
  benefits_heading?: string;
  benefits_kicker?: string;
  process_heading?: string;
  process_kicker?: string;
  testimonials_heading?: string;
  testimonials_kicker?: string;
  faq_heading?: string;
  faq_kicker?: string;
}

// v2 AI image storage shape (stored as JSON in user_images column)
interface AiImageStore {
  hero_image_url: string | null;
  icon_urls: string[];
  gallery_urls?: string[];
  about_image_url?: string;
  img_meta?: Record<string, ImgMeta>;
}

/** Array-store gallery photos start after hero, about and the 6 service slots (see src/services/imageSlots.ts). */
const GALLERY_ARRAY_OFFSET = 8;
const MAX_GALLERY_IMAGES = 12;

/** What the stored JSON knows about each photo (alt text, sizes, focal point), by the photo's URL. EditableImage reads it, so every look gets alt text and the focal point without changing its call sites. */
const ImageInfoCtx = React.createContext<{ meta: MetaMap; business: string; decorative: boolean }>({ meta: {}, business: '', decorative: false });

interface LandingPage {
  canonical_url?: string; // server-computed indexed URL (/b/...)
  parent_id?: string | null; // set on a child (SEO) page
  id: string;
  subdomain?: string | null;
  slug: string;
  business_name: string;
  phone_number: string;
  logo_url: string | null;
  user_images: string | null;
  /** 'upload' | 'stock' | 'ai' | 'none' */
  image_source?: string | null;
  ai_content: AiContent;
  facebook_url: string | null;
  instagram_url: string | null;
  enable_form: boolean;
  design_style?: string | null;
  isOwner?: boolean;
  /** Team access (README part 154): 'editor' = a member of the owner's account; edits, never publishes. */
  accessRole?: 'owner' | 'editor';
  status?: 'draft' | 'published' | null;
  created_at?: string | null;
  published_at?: string | null;
  expires_at?: string | null;
  page_goal?: string | null;
  external_link?: string | null;
  whiteLabel?: boolean;
  /** Page category (migration 053). Missing or null = a page from before categories = the general template. */
  category?: string | null;
  category_source?: 'auto' | 'manual' | null;
  /** Page languages (README part 142): visitors get the published ones; the owner every one, with what is out of date. */
  translations?: PageTranslation[];
  /** Owner only: false = migration 054 has not run, the languages feature is hidden. */
  translations_ready?: boolean;
  /** README part 143: the business card's practical details and the Google reviews (the business's own page, listing connected). */
  google?: unknown;
  /** README part 146, owner only: a business card stands behind the page ("עדכון הדף לפי פרטי העסק"). */
  card_refresh?: boolean;
}

// Snapshot of the caller's page-publish balance + usage, fetched fresh from
// /api/users/plan right before showing the publish-confirmation modal below.
// (Since 2026-09-01 there are no subscription plans — publishing a page spends
// one page credit from a balance that never expires. See src/config/billing.ts.)
interface AccountStatus {
  tier: 'free' | 'paid';
  label: string;
  /** Page-publish balance. Publishing this page costs exactly 1. */
  pageCredits: number;
  pageCreditsTotal: number;
  activePages: number;
  monthlyCreate: number;
  createdThisPeriod: number;
  whiteLabel: boolean;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function sanitizeHex(color?: string): string {
  return color && /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#4f46e5';
}

function textOnColor(hex: string): string {
  const c = hex.replace('#', '');
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55 ? '#1e293b' : '#ffffff';
}

// ─── Theme engine ─────────────────────────────────────────────────────────────

interface ThemeConfig {
  cardRadius: string;
  badgeRadius: string;
  cardBase: string;
  fallbackBg: string;
}

function getTheme(vibe?: ThemeVibe): ThemeConfig {
  switch (vibe) {
    case 'luxury':  return { cardRadius: 'rounded-none', badgeRadius: 'rounded-sm',   cardBase: 'border border-stone-200 shadow-none', fallbackBg: 'bg-stone-50' };
    case 'warm':    return { cardRadius: 'rounded-3xl',  badgeRadius: 'rounded-2xl',  cardBase: 'border border-amber-100 shadow-md',   fallbackBg: 'bg-amber-50' };
    case 'playful': return { cardRadius: 'rounded-3xl',  badgeRadius: 'rounded-full', cardBase: 'border-2 border-[#E4EAFB] shadow-md', fallbackBg: 'bg-[#EEF1FB]' };
    case 'tech':    return { cardRadius: 'rounded-lg',   badgeRadius: 'rounded-md',   cardBase: 'border border-slate-200',              fallbackBg: 'bg-slate-50' };
    default:        return { cardRadius: 'rounded-xl',   badgeRadius: 'rounded-xl',   cardBase: 'border border-slate-100 shadow-sm',   fallbackBg: 'bg-gray-50' };
  }
}

const DESIGN_STYLE_VIBE: Record<string, ThemeVibe> = {
  luxury: 'luxury',
  vibrant: 'playful',
  minimal: 'corporate',
  warm: 'warm',
};

// ─── Framer Motion variant sets ───────────────────────────────────────────────

const EASE_EXPO: [number, number, number, number] = [0.25, 1, 0.5, 1];
const EASE_SMOOTH: [number, number, number, number] = [0.16, 1, 0.3, 1];

const V = {
  bento: {
    container: { hidden: {}, visible: { transition: { staggerChildren: 0.08, delayChildren: 0.05 } } },
    cell:      { hidden: { opacity: 0, scale: 0.93 }, visible: { opacity: 1, scale: 1, transition: { duration: 0.48, ease: EASE_EXPO } } },
  },
  editorial: {
    title: { hidden: { opacity: 0, y: 60 },       visible: { opacity: 1, y: 0, transition: { duration: 1.0, ease: EASE_SMOOTH } } },
    image: { hidden: { opacity: 0, scale: 1.04 }, visible: { opacity: 1, scale: 1, transition: { duration: 1.2, ease: EASE_SMOOTH } } },
    body:  { hidden: { opacity: 0, y: 40 },       visible: { opacity: 1, y: 0, transition: { duration: 0.85, ease: 'easeOut' as const } } },
  },
  split: {
    right: { hidden: { opacity: 0, x: 56 },  visible: { opacity: 1, x: 0, transition: { duration: 0.65, ease: 'easeOut' as const } } },
    left:  { hidden: { opacity: 0, x: -56 }, visible: { opacity: 1, x: 0, transition: { duration: 0.65, ease: 'easeOut' as const } } },
  },
  classic: {
    container: { hidden: {}, visible: { transition: { staggerChildren: 0.1 } } },
    item:      { hidden: { opacity: 0, y: 26 }, visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: 'easeOut' as const } } },
  },
};

const VIEW = { viewport: { once: true, margin: '-80px' } } as const;

// Pages created on/after this instant default to the v2 design. Set to the
// epoch so v2 applies to every existing page too (decided 2026-11-03: no paying
// users yet). Raise it to a date to grandfather older pages on the classic look.
const DESIGN_V2_FROM = Date.parse('1970-01-01T00:00:00Z');

// ── Design v2 ("?design=2") helpers ─────────────────────────────────────────
// Neutral, business-agnostic icons for service/process cards (the AI content
// carries no per-item icon, and a wrong-meaning icon is worse than a generic
// one) — they replace the numbered badges.
const NEUTRAL_ICONS = [Sparkles, Star, Zap, Gem, Award, Target, Layers, Compass];
function neutralIcon(i: number, size = 26) {
  const Icon = NEUTRAL_ICONS[i % NEUTRAL_ICONS.length];
  return <Icon size={size} strokeWidth={1.8} />;
}

// Animated counter: shows the final number until it scrolls into view, then
// counts up from 0. The number is always taken from the page's own text.
function CountUp({ to, reduce }: { to: number; reduce: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, margin: '-60px' });
  const [v, setV] = useState(to);
  useEffect(() => {
    if (!inView || reduce) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (t: number) => {
      const pr = Math.min(1, (t - t0) / 1600);
      setV(Math.round(to * (1 - Math.pow(1 - pr, 3))));
      if (pr < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, to, reduce]);
  return <span ref={ref} className="tabular-nums">{v.toLocaleString('en-US')}</span>;
}

// Splits "ניסיון של 12 שנה" → before / 12 / after. Skips phone-like or huge numbers.
function parseStat(text: string): { before: string; n: number; after: string } | null {
  const m = /(\d{1,3}(?:,\d{3})+|\d+)/.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  if (!Number.isFinite(n) || m[1].replace(/,/g, '').length > 6) return null;
  return { before: text.slice(0, m.index), n, after: text.slice(m.index + m[1].length) };
}

// Thin reading-progress bar glued under the fixed header.
function ScrollProgress({ color }: { color: string }) {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, { stiffness: 140, damping: 28, mass: 0.3 });
  return (
    <motion.div aria-hidden className="fixed top-16 inset-x-0 h-[3px] z-[49] origin-right pointer-events-none"
      style={{ scaleX, backgroundColor: color }} />
  );
}

// ─── WhatsApp SVG icon ────────────────────────────────────────────────────────

function WhatsAppIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z" />
    </svg>
  );
}

// lucide-react (this project's version) ships no brand/logo icons, same
// reason WhatsAppIcon above is hand-rolled — these two replace a generic
// Globe icon that was previously (wrongly) shown for both Facebook and
// Instagram links (reported bug: social links show a "website" icon).
function FacebookIcon({ size = 18, style }: { size?: number; style?: React.CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" style={style} aria-hidden>
      <path d="M22 12.06C22 6.505 17.523 2 12 2S2 6.505 2 12.06c0 5.02 3.657 9.184 8.438 9.94v-7.03H7.898v-2.91h2.54V9.845c0-2.522 1.492-3.915 3.777-3.915 1.094 0 2.238.197 2.238.197v2.476h-1.26c-1.243 0-1.63.775-1.63 1.57v1.888h2.773l-.443 2.91h-2.33V22c4.78-.756 8.437-4.92 8.437-9.94z" />
    </svg>
  );
}

function InstagramIcon({ size = 18, style }: { size?: number; style?: React.CSSProperties }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={style} aria-hidden>
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
    </svg>
  );
}

// ─── Image cell (graceful fallback when no image) ─────────────────────────────

function ImgCell({ src, className = '', style, alt = '' }: { src?: string; className?: string; style?: React.CSSProperties; alt?: string }) {
  if (src) return <img src={src} alt={alt} className={`object-cover ${className}`} style={style} />;
  return (
    <div className={`flex items-center justify-center bg-gradient-to-br from-slate-100 to-slate-200 ${className}`} style={style}>
      <svg viewBox="0 0 80 80" className="w-14 h-14 opacity-20" fill="#64748b">
        <rect x="8" y="8" width="64" height="64" rx="8" />
        <circle cx="28" cy="30" r="8" fill="#ffffff" />
        <path d="M8 55 L28 38 L44 52 L58 40 L72 55 Z" fill="#ffffff" />
      </svg>
    </div>
  );
}

// ─── Brand pattern placeholder (shown when no image URL is available) ────────

function BrandPatternPlaceholder({
  primaryColor,
  secondaryColor,
  logoUrl,
  className = '',
  style,
}: {
  primaryColor: string;
  secondaryColor: string;
  logoUrl?: string | null;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className={`overflow-hidden ${/\babsolute\b/.test(className) ? '' : 'relative'} ${className}`}
      style={{
        background: `linear-gradient(145deg, ${primaryColor}12 0%, ${secondaryColor}1e 60%, ${primaryColor}08 100%)`,
        ...style,
      }}
    >
      {/* Soft radial glows */}
      <div className="absolute inset-0 pointer-events-none" style={{
        background: `radial-gradient(ellipse at 20% 80%, ${primaryColor}20 0%, transparent 50%), radial-gradient(ellipse at 80% 20%, ${secondaryColor}24 0%, transparent 50%)`,
      }} />
      {/* Decorative circle top-right */}
      <div className="absolute -top-1/3 -right-1/4 w-3/4 aspect-square rounded-full pointer-events-none" style={{
        background: `radial-gradient(circle, ${primaryColor}16 0%, transparent 70%)`,
      }} />
      {/* Decorative circle bottom-left */}
      <div className="absolute -bottom-1/4 -left-1/4 w-1/2 aspect-square rounded-full pointer-events-none" style={{
        background: `radial-gradient(circle, ${secondaryColor}16 0%, transparent 70%)`,
      }} />
      {/* Subtle diagonal stripe texture */}
      <div className="absolute inset-0 pointer-events-none" style={{
        opacity: 0.035,
        backgroundImage: `repeating-linear-gradient(45deg, ${primaryColor} 0px, ${primaryColor} 1px, transparent 1px, transparent 20px)`,
      }} />
      {/* Frosted inner highlight */}
      <div className="absolute inset-3 rounded-xl pointer-events-none" style={{
        border: '1px solid rgba(255,255,255,0.22)',
        background: 'linear-gradient(135deg, rgba(255,255,255,0.10) 0%, rgba(255,255,255,0.03) 100%)',
      }} />
      {/* Logo watermark */}
      {logoUrl && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
          <img src={logoUrl} alt="" className="w-16 h-16 object-contain" style={{ opacity: 0.12 }} />
        </div>
      )}
    </div>
  );
}

// ─── Editable image — hover effects + camera button when in edit mode ────────

function EditableImage({
  src,
  primaryColor,
  secondaryColor,
  logoUrl,
  className = '',
  style,
  isEditingMode,
  canEdit,
  onEditClick,
  darken = false,
  collapseEmpty = false,
  sizes,
  priority = false,
  lazy = false,
}: {
  src?: string | null;
  primaryColor: string;
  secondaryColor: string;
  logoUrl?: string | null;
  className?: string;
  style?: React.CSSProperties;
  isEditingMode: boolean;
  canEdit: boolean;
  onEditClick: () => void;
  darken?: boolean;
  /** Optional slots (service/portfolio photos): with no image, take NO space on the public page,
      and show only a slim "add image" strip in edit mode. Reserving a big placeholder for a photo
      that does not exist reads as a broken gap (reported: one uploaded photo left empty areas). */
  collapseEmpty?: boolean;
  /** The `sizes` of the picture on screen. Without it the photo is served as one file, exactly as before part 140. */
  sizes?: string;
  /** Above the fold (the opening image): no fade-in, loaded first. */
  priority?: boolean;
  /** Below the fold: loaded when it gets close, decoded off the main thread. */
  lazy?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const editable = isEditingMode && canEdit;
  const { meta, business, decorative } = React.useContext(ImageInfoCtx);
  const info: ImgMeta | undefined = src ? meta[src] : undefined;
  const srcSet = sizes ? buildSrcSet(src ?? '', info) : undefined;
  const imgProps = {
    alt: altFor(info, business, decorative),
    ...intrinsicSize(info),
    srcSet,
    sizes: srcSet ? sizes : undefined,
    loading: priority ? ('eager' as const) : lazy ? ('lazy' as const) : undefined,
    decoding: lazy && !priority ? ('async' as const) : undefined,
    fetchPriority: priority ? ('high' as const) : undefined,
  };
  const objectPosition = focalPosition(info);

  if (!src && collapseEmpty) {
    if (!editable) return null;
    return (
      <button
        type="button"
        onClick={onEditClick}
        className="w-full h-14 flex items-center justify-center gap-2 border-2 border-dashed rounded-xl text-xs font-bold transition hover:bg-black/5"
        style={{ borderColor: `${primaryColor}66`, color: primaryColor }}
      >
        <Camera size={14} /> הוסף תמונה
      </button>
    );
  }

  return (
    <div
      className={`overflow-hidden ${/\babsolute\b/.test(className) ? '' : 'relative'} ${className}`}
      style={style}
      onMouseEnter={() => editable && setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {src ? (
        <>
          <motion.img
            key={src}
            src={src}
            {...imgProps}
            initial={priority ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4 }}
            className={`w-full h-full ${info?.logo ? 'object-contain' : 'object-cover'}`}
            style={{ objectPosition, transform: hovered && editable ? 'scale(1.04)' : 'scale(1)', transition: 'transform 0.5s cubic-bezier(0.25,1,0.5,1)' }}
          />
          {darken && <div className="absolute inset-0 bg-black/55" />}
        </>
      ) : (
        <BrandPatternPlaceholder
          primaryColor={primaryColor}
          secondaryColor={secondaryColor}
          logoUrl={logoUrl}
          className="w-full h-full"
        />
      )}

      {editable && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: hovered ? 1 : 0 }}
            transition={{ duration: 0.2 }}
            className="absolute inset-0 z-20 pointer-events-none"
            style={{ backgroundColor: `${primaryColor}55` }}
          />
          <button
            onClick={onEditClick}
            className="absolute top-3 right-3 z-30 flex items-center gap-1.5 px-3 py-2 rounded-full text-white text-xs font-bold shadow-lg backdrop-blur-sm transition-colors duration-200"
            style={{ backgroundColor: hovered ? `${primaryColor}ee` : 'rgba(0,0,0,0.55)' }}
          >
            <Camera size={13} />
            שנה תמונה
          </button>
        </>
      )}
    </div>
  );
}

// ─── Image selector modal — upload or AI regenerate ───────────────────────────

function ImageSelectorModal({
  isOpen,
  pageId,
  slot,
  initialPrompt,
  currentSrc,
  credits,
  primaryColor,
  onClose,
  onImageUpdated,
}: {
  isOpen: boolean;
  pageId: string;
  slot: string;
  initialPrompt: string;
  /** The image currently in this slot (enables the editor); null when the slot is empty. */
  currentSrc?: string | null;
  credits: number;
  primaryColor: string;
  onClose: () => void;
  onImageUpdated: (url: string, userImages: string, warnings?: Array<{ message: string }>) => void;
}) {
  const [step, setStep] = useState<'choose' | 'ai-prompt' | 'edit'>('choose');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [promptText, setPromptText] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setStep('choose');
      setBusy(false);
      setError(null);
      setPromptText(initialPrompt);
    }
  }, [isOpen, initialPrompt]);

  async function uploadFile(file: File) {
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('image', file);
      fd.append('slot', slot);
      const r = await authFetch(`/api/landing/${pageId}/update-image-upload`, { method: 'POST', body: fd });
      if (!r.ok) {
        const body = await r.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? 'שגיאה בהעלאת התמונה');
      }
      // A small, blurry or logo-looking photo is accepted; the server's warning is shown quietly after the editor closes.
      const data = await r.json() as { url: string; user_images: string; warnings?: Array<{ message: string }> };
      onImageUpdated(data.url, data.user_images, data.warnings);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה בהעלאת התמונה');
      throw err;
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try { await uploadFile(file); } catch { /* error is shown in the modal */ }
  }

  async function handleAiRegenerate() {
    if (!promptText.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await authFetch(`/api/landing/${pageId}/regenerate-image-ai`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slot, prompt: promptText.trim() }),
      });
      if (!r.ok) {
        const body = await r.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? 'שגיאה ביצירת תמונה');
      }
      const data = await r.json() as { url: string; user_images: string };
      onImageUpdated(data.url, data.user_images);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה ביצירת תמונה');
    } finally {
      setBusy(false);
    }
  }

  // Regenerate ALL images as one coherent set. The backend rebuilds hero +
  // service icons from the stored prompts in the same style, one fal.ai call
  // per image — hence CREDIT_COSTS.IMAGE_FULL_SET (4 images x the single-image
  // price), not a flat fee.
  async function handleFullSet() {
    if (busy || credits < CREDIT_COSTS.IMAGE_FULL_SET) return;
    // It costs real credits AND replaces EVERY image on the page (hero + all
    // service images) — including images the user uploaded themselves. Confirm
    // the cost and the consequence before spending.
    const confirmed = window.confirm(
      `יצירת סט תמונות מלא תנכה ${CREDIT_COSTS.IMAGE_FULL_SET} קרדיטים (יתרה נוכחית: ${credits}) ותחליף את כל התמונות בדף, כולל תמונות שהעליתם. להמשיך?`,
    );
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    try {
      const r = await authFetch(`/api/landing/${pageId}/regenerate-image-ai`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isFullSet: true }),
      });
      if (!r.ok) {
        const body = await r.json().catch(() => ({})) as { error?: string };
        throw new Error(body.error ?? 'שגיאה ביצירת הסט');
      }
      const data = await r.json() as { url: string; user_images: string };
      onImageUpdated(data.url, data.user_images);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה ביצירת הסט');
    } finally {
      setBusy(false);
    }
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
          onClick={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}
        >
          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.97 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="relative w-full max-w-sm rounded-3xl bg-white shadow-2xl overflow-hidden"
            dir="rtl"
          >
            <div className="h-1.5 w-full" style={{ backgroundColor: primaryColor }} />

            <div className="p-6 flex flex-col gap-5">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-extrabold text-slate-900">
                  {step === 'ai-prompt' ? 'יצירת תמונה עם AI' : step === 'edit' ? 'עריכת התמונה' : 'שינוי תמונה'}
                </h3>
                {!busy && (
                  <button
                    onClick={step === 'ai-prompt' || step === 'edit' ? () => setStep('choose') : onClose}
                    className="w-8 h-8 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 transition text-lg leading-none"
                  >
                    {step === 'ai-prompt' || step === 'edit' ? '←' : '×'}
                  </button>
                )}
              </div>

              {step === 'edit' && currentSrc ? (
                <ImageEditor
                  src={currentSrc}
                  defaultRatio="4:3"
                  primaryColor={primaryColor}
                  onCancel={() => setStep('choose')}
                  onSave={async (file) => { await uploadFile(file); }}
                />
              ) : step === 'choose' ? (
                <div className="flex flex-col gap-3">
                  <button
                    disabled={busy}
                    onClick={() => fileInputRef.current?.click()}
                    className="flex items-center gap-4 p-4 rounded-2xl border-2 border-slate-200 hover:border-slate-300 bg-slate-50 hover:bg-slate-100 transition text-right disabled:opacity-50"
                  >
                    <div className="w-12 h-12 rounded-xl bg-white flex items-center justify-center shadow-sm flex-shrink-0">
                      <Upload size={22} className="text-slate-500" />
                    </div>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-bold text-slate-800 text-sm">העלאת תמונה</span>
                      <span className="text-xs text-slate-500 leading-tight">JPG, PNG עד 10MB</span>
                    </div>
                  </button>

                  {currentSrc && (
                    <button
                      disabled={busy}
                      onClick={() => setStep('edit')}
                      className="flex items-center gap-4 p-4 rounded-2xl border-2 border-slate-200 hover:border-slate-300 bg-slate-50 hover:bg-slate-100 transition text-right"
                    >
                      <div className="w-12 h-12 rounded-xl bg-white flex items-center justify-center shadow-sm flex-shrink-0">
                        <Pencil size={20} className="text-slate-500" />
                      </div>
                      <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="font-bold text-slate-800 text-sm">עריכת התמונה הנוכחית</span>
                        <span className="text-xs text-slate-500 leading-tight">סיבוב, זום, הזזה והיפוך. בחינם</span>
                      </div>
                    </button>
                  )}

                  <button
                    disabled={busy || credits < CREDIT_COSTS.IMAGE_SINGLE}
                    onClick={() => setStep('ai-prompt')}
                    className="flex items-center gap-4 p-4 rounded-2xl border-2 transition text-right disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{
                      borderColor: credits >= CREDIT_COSTS.IMAGE_SINGLE ? primaryColor : '#e2e8f0',
                      backgroundColor: credits >= CREDIT_COSTS.IMAGE_SINGLE ? `${primaryColor}08` : undefined,
                    }}
                  >
                    <div className="w-12 h-12 rounded-xl flex items-center justify-center shadow-sm flex-shrink-0"
                      style={{ backgroundColor: credits >= CREDIT_COSTS.IMAGE_SINGLE ? primaryColor : '#e2e8f0' }}>
                      <Sparkles size={22} color={credits >= CREDIT_COSTS.IMAGE_SINGLE ? '#fff' : '#94a3b8'} />
                    </div>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-bold text-slate-800 text-sm">{`יצירה עם AI (${CREDIT_COSTS.IMAGE_SINGLE} ✦)`}</span>
                      <span className="text-xs leading-tight" style={{ color: credits >= CREDIT_COSTS.IMAGE_SINGLE ? primaryColor : '#94a3b8' }}>
                        {credits >= CREDIT_COSTS.IMAGE_SINGLE ? `${credits} קרדיטים זמינים` : `דרושים ${CREDIT_COSTS.IMAGE_SINGLE} קרדיטים`}
                      </span>
                    </div>
                  </button>

                  <button
                    disabled={busy || credits < CREDIT_COSTS.IMAGE_FULL_SET}
                    onClick={handleFullSet}
                    title="יצירה מחדש של כל התמונות בסגנון אחיד"
                    className="flex items-center gap-4 p-4 rounded-2xl border-2 transition text-right disabled:opacity-50 disabled:cursor-not-allowed"
                    style={{
                      borderColor: credits >= CREDIT_COSTS.IMAGE_FULL_SET ? primaryColor : '#e2e8f0',
                      backgroundColor: credits >= CREDIT_COSTS.IMAGE_FULL_SET ? `${primaryColor}08` : undefined,
                    }}
                  >
                    <div className="w-12 h-12 rounded-xl flex items-center justify-center shadow-sm flex-shrink-0"
                      style={{ backgroundColor: credits >= CREDIT_COSTS.IMAGE_FULL_SET ? primaryColor : '#e2e8f0' }}>
                      <Sparkles size={22} color={credits >= CREDIT_COSTS.IMAGE_FULL_SET ? '#fff' : '#94a3b8'} />
                    </div>
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="font-bold text-slate-800 text-sm">{`צור סט תמונות מלא (${CREDIT_COSTS.IMAGE_FULL_SET} ✦)`}</span>
                      <span className="text-xs leading-tight" style={{ color: credits >= CREDIT_COSTS.IMAGE_FULL_SET ? primaryColor : '#94a3b8' }}>
                        {credits >= CREDIT_COSTS.IMAGE_FULL_SET ? 'יוצר את כל התמונות בסגנון אחיד' : `דרושים ${CREDIT_COSTS.IMAGE_FULL_SET} קרדיטים`}
                      </span>
                    </div>
                  </button>
                </div>
              ) : busy ? (
                <div className="flex flex-col items-center gap-4 py-6">
                  <motion.div
                    animate={{ opacity: [0.5, 1, 0.5] }}
                    transition={{ duration: 1.5, repeat: Infinity, ease: 'easeInOut' }}
                    className="w-16 h-16 rounded-2xl flex items-center justify-center"
                    style={{ backgroundColor: `${primaryColor}15` }}
                  >
                    <Sparkles size={32} style={{ color: primaryColor }} />
                  </motion.div>
                  <p className="text-sm font-semibold text-slate-700">מייצר תמונה...</p>
                  <p className="text-xs text-slate-400 text-center leading-relaxed">זה עשוי לקחת מספר שניות</p>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <label className="text-sm font-semibold text-slate-700">תאר את התמונה הרצויה</label>
                    <textarea
                      rows={4}
                      value={promptText}
                      onChange={(e) => setPromptText(e.target.value)}
                      placeholder="לדוגמה: תמונת לנדסקייפ מקצועית של מטבח מודרני..."
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none focus:ring-2 transition resize-none"
                      style={{ '--tw-ring-color': primaryColor } as React.CSSProperties}
                      dir="rtl"
                    />
                  </div>
                  <button
                    onClick={handleAiRegenerate}
                    disabled={!promptText.trim()}
                    className="w-full py-3 rounded-xl text-sm font-bold transition active:scale-95 disabled:opacity-50 flex items-center justify-center gap-2"
                    style={{ backgroundColor: primaryColor, color: textOnColor(primaryColor) }}
                  >
                    <Sparkles size={16} />
                    צור תמונה
                  </button>
                </div>
              )}

              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 text-center">
                  {error}
                </div>
              )}
            </div>

            <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleFileSelected} />
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── Section editor wrapper — hide/show toggle in edit mode ──────────────────

function SectionEditorWrapper({
  children,
  isEditing,
  isHidden,
  label,
  onToggleHide,
}: {
  children: React.ReactNode;
  isEditing: boolean;
  isHidden: boolean;
  label: string;
  onToggleHide: () => void;
}) {
  if (!isEditing && isHidden) return null;

  if (isHidden) {
    return (
      <div className="mx-4 my-1 px-5 py-3 flex items-center justify-between rounded-xl border-2 border-dashed border-slate-200 bg-slate-50/80">
        <span className="text-sm text-slate-400">
          מוסתר: <span className="font-semibold text-slate-500">{label}</span>
        </span>
        <button
          onClick={onToggleHide}
          className="flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-600 transition shadow-sm"
        >
          <Eye size={13} />
          הצג
        </button>
      </div>
    );
  }

  return (
    <div className="relative group/section">
      {children}
      {isEditing && (
        <button
          onClick={onToggleHide}
          title="הסתר סקציה"
          className="absolute top-3 left-3 z-[25] opacity-100 md:opacity-0 md:group-hover/section:opacity-100 transition-all duration-150 flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/45 hover:bg-red-500 text-white text-xs font-bold shadow-lg backdrop-blur-sm"
        >
          <EyeOff size={12} />
          הסתר
        </button>
      )}
    </div>
  );
}

// ─── Editable text — renders plain when not editing, contentEditable when editing ─

function EditableText({
  as: Tag = 'span',
  value,
  onCommit,
  isEditing,
  className = '',
  style,
  placeholder,
}: {
  as?: string;
  value: string;
  onCommit: (text: string) => void;
  isEditing: boolean;
  className?: string;
  style?: React.CSSProperties;
  /** Shown in an empty field while editing (README part 171: a new FAQ question). */
  placeholder?: string;
}) {
  const elRef = useRef<HTMLElement>(null);

  // Sync text content when entering edit mode AND when `value` changes externally
  // (e.g. after an AI rewrite). Skip while THIS field is focused so active typing
  // isn't reset on every keystroke.
  useLayoutEffect(() => {
    if (isEditing && elRef.current && document.activeElement !== elRef.current) {
      elRef.current.textContent = value;
    }
  }, [isEditing, value]);

  if (!isEditing) {
    const Static = Tag as React.ElementType;
    return <Static className={className} style={style}>{value}</Static>;
  }

  return React.createElement(Tag as string, {
    ref: elRef,
    className,
    style: {
      ...style,
      cursor: 'text',
      outline: 'none',
      boxShadow: 'inset 0 0 0 2px rgba(148,163,184,0.45)',
      borderRadius: '4px',
      minWidth: '2ch',
    },
    contentEditable: true,
    suppressContentEditableWarning: true,
    'data-ph': placeholder,
    onFocus: (e: React.FocusEvent<HTMLElement>) => {
      e.currentTarget.style.boxShadow = 'inset 0 0 0 2px rgb(99,102,241)';
    },
    onBlur: (e: React.FocusEvent<HTMLElement>) => {
      e.currentTarget.style.boxShadow = 'inset 0 0 0 2px rgba(148,163,184,0.45)';
      const text = (e.currentTarget.textContent ?? '').trim();
      onCommit(text);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); (e.currentTarget as HTMLElement).blur(); }
      if (e.key === 'Escape') (e.currentTarget as HTMLElement).blur();
    },
  });
}

// ─── AccentedHeroTitle — last word of hero title in accent color (view mode only) ─

function AccentedHeroTitle({
  value,
  onCommit,
  isEditing,
  className = '',
  style,
  accentColor,
}: {
  value: string;
  onCommit: (text: string) => void;
  isEditing: boolean;
  className?: string;
  style?: React.CSSProperties;
  accentColor: string;
}) {
  if (isEditing) {
    return <EditableText as="h1" value={value} onCommit={onCommit} isEditing={isEditing} className={className} style={style} />;
  }
  const words = value.split(' ');
  const lastWord = words.pop();
  const rest = words.join(' ');
  return (
    <h1 className={className} style={style}>
      {rest && <>{rest} </>}
      <span style={{ color: accentColor }}>{lastWord}</span>
    </h1>
  );
}

// ─── applyEdits — merge flat edit paths back into a deep AiContent clone ─────

function applyEdits(content: AiContent, changes: Record<string, string>): AiContent {
  const next = JSON.parse(JSON.stringify(content)) as AiContent;
  for (const [path, value] of Object.entries(changes)) {
    // Special case: "services.N.field" applies to whichever array exists
    if (path.startsWith('services.')) {
      const parts = path.split('.');
      const idx = parseInt(parts[1], 10);
      const field = parts[2] as 'title' | 'description';
      const arr = next.services_or_benefits ?? next.services;
      if (arr && arr[idx]) arr[idx][field] = value;
      continue;
    }
    if (path.startsWith('testimonials.')) {
      const parts = path.split('.');
      const idx = parseInt(parts[1], 10);
      const field = parts[2] as 'quote' | 'author' | 'role';
      if (next.testimonials?.[idx]) next.testimonials[idx][field] = value;
      continue;
    }
    if (path.startsWith('faq.')) {
      const parts = path.split('.');
      const idx = parseInt(parts[1], 10);
      const field = parts[2] as 'question' | 'answer';
      if (next.faq?.[idx]) next.faq[idx][field] = value;
      continue;
    }
    if (path.startsWith('benefits.')) {
      const parts = path.split('.');
      const idx = parseInt(parts[1], 10);
      const field = parts[2] as 'title' | 'description';
      if (next.benefits?.[idx]) next.benefits[idx][field] = value;
      continue;
    }
    if (path.startsWith('process_steps.')) {
      const parts = path.split('.');
      const idx = parseInt(parts[1], 10);
      const field = parts[2] as 'title' | 'description';
      if (next.process_steps?.[idx]) next.process_steps[idx][field] = value;
      continue;
    }
    // Health template: the languages line is typed as text ("עברית, צרפתית ואנגלית") and stored as a list
    if (path === 'spoken_languages') {
      const list = parseLanguages(value);
      next.spoken_languages = list.length ? list : [...SPOKEN_LANGUAGES_DEFAULT];
      continue;
    }
    // Health template: team.N.field creates the person (and the list) when the owner adds one
    if (path.startsWith('team.')) {
      const [, rawIdx, field] = path.split('.');
      const idx = parseInt(rawIdx, 10);
      if (!Number.isInteger(idx) || idx < 0 || idx > 7 || !field) continue;
      const arr: TeamMember[] = Array.isArray(next.team) ? next.team : [];
      while (arr.length <= idx) arr.push({ name: '', role: '', credentials: '', experience: '' });
      (arr[idx] as unknown as Record<string, string>)[field] = value;
      next.team = arr;
      continue;
    }
    // Generic dot-path write
    const parts = path.split('.');
    let obj = next as Record<string, unknown>;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!obj[parts[i]] || typeof obj[parts[i]] !== 'object') obj[parts[i]] = {};
      obj = obj[parts[i]] as Record<string, unknown>;
    }
    obj[parts[parts.length - 1]] = value;
  }
  return next;
}

function designParamNow(): string | null {
  return typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('design') : null;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function LandingViewer({ slugOverride }: { slugOverride?: string } = {}) {
  const { slug: routeSlug } = useParams<{ slug: string }>();
  const slug = slugOverride ?? routeSlug;
  const { user } = useUser();
  const location = useLocation();
  const navigate = useNavigate();
  // The page language this address asks for (/p/<slug>/fr, /b/<sub>/fr, /fr on the page's subdomain).
  const { lang: urlLang, base: langBase } = parseLangPath(location.pathname, !!subdomainPageSlug());
  const [page, setPage] = useState<LandingPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [leadName, setLeadName] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadMessage, setLeadMessage] = useState('');
  const [leadSent, setLeadSent] = useState(false);
  const [leadSubmitting, setLeadSubmitting] = useState(false);
  const [leadError, setLeadError] = useState<string | null>(null);

  // ── Inline editor state ──────────────────────────────────────────────────
  const [isEditingMode, setIsEditingMode] = useState(false);
  // "?edit=1" (the "עריכת הדף" link in the Google-promotion dashboard) opens the owner straight in edit mode.
  const editOnOpen = useRef(typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('edit') === '1');
  useEffect(() => {
    if (!editOnOpen.current || !page) return;
    editOnOpen.current = false;
    if (page.isOwner || sessionStorage.getItem('admin_authed') === 'true') setIsEditingMode(true);
  }, [page]);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  // A quiet, never blocking hint after a photo upload (small / blurry / looks like a logo).
  const [imageNote, setImageNote] = useState<string | null>(null);
  // README part 146: the line shown after "עדכון הדף לפי פרטי העסק" replaced texts.
  const [refreshNote, setRefreshNote] = useState<string | null>(null);
  useEffect(() => {
    if (!refreshNote) return;
    const t = setTimeout(() => setRefreshNote(null), 12000);
    return () => clearTimeout(t);
  }, [refreshNote]);
  // README part 143: the editor's picker of the Google listing's photos
  const [googlePickOpen, setGooglePickOpen] = useState(false);
  const googlePhotosApi = useMemo(() => serverGooglePhotos(page?.id ?? ''), [page?.id]);
  useEffect(() => {
    if (!imageNote) return;
    const t = setTimeout(() => setImageNote(null), 14000);
    return () => clearTimeout(t);
  }, [imageNote]);

  // ── Checkout / paywall state ─────────────────────────────────────────────
  // 'loadingPlan' — fetching a fresh balance snapshot before deciding what to show.
  // 'confirm'     — the balance covers this publish; explicit user confirmation required before it fires.
  // 'modal'       — no page credits (or the balance couldn't be read); explains + falls back to the paid SUMIT flow.
  // 'paying'      — the publish/payment call is in flight.
  // 'done'        — published; confirmation shown to the user.
  // ('limitReached' is gone with the subscription model — there is no live-page
  //  slot ceiling to hit any more, only a balance that is either positive or not.)
  const [checkoutStatus, setCheckoutStatus] =
    useState<'idle' | 'loadingPlan' | 'confirm' | 'confirmPaying' | 'included' | 'includedPublishing' | 'modal' | 'paying' | 'done'>('idle');
  // True when the page went live as the one included in the Google-promotion product (no charge, no credit).
  const [publishedIncluded, setPublishedIncluded] = useState(false);
  // How the account holds the product (paying / access given by hand / canceled until…), so the publish
  // dialog of the included page says the same thing as the plan page and settings (README part 151).
  const [includedAccess, setIncludedAccess] = useState<BillingAccess | null>(null);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  // Copy-link feedback for the publish-success modal's share nudge.
  const [linkCopied, setLinkCopied] = useState(false);

  // Required pre-payment acknowledgment that the transaction is not
  // cancellable (חוק הגנת הצרכן s.14ג(ד)(3) — see legal/refundPolicy.ts).
  // The pay button stays disabled until this is true; it resets whenever the
  // checkout modal is re-opened, so a previous session can never pre-tick it.
  const [refundAck, setRefundAck] = useState(false);
  // Applied coupon for the paid-publish flow. A PREVIEW only (see CouponField):
  // the price shown here is recomputed and re-authorised server-side when the
  // code is passed to /api/payments/start below.
  const [publishCoupon, setPublishCoupon] =
    useState<{ code: string; quotes: Record<string, CouponQuote> } | null>(null);
  // Balance snapshot fetched fresh each time the publish flow opens, so the
  // numbers shown in the confirmation modal are never stale.
  const [planStatus, setPlanStatus] = useState<AccountStatus | null>(null);

  // ── Wallet credits ────────────────────────────────────────────────────────
  const [credits, setCredits] = useState<number>(0);
  const [creditsRefreshKey, setCreditsRefreshKey] = useState<number>(0);
  const [rewriteStatus, setRewriteStatus] = useState<'idle' | 'rewriting'>('idle');
  const [colorOverrides, setColorOverrides] = useState<{ primary?: string; accent?: string }>({});
  // Starts closed: this panel used to render permanently at a fixed
  // top/left position and had no close control, which collided with the
  // draft banner's publish button occupying the same corner (bug report,
  // 2026-09-02) and never went away, even after "שמור שינויים". Now it is
  // an explicit open/close toggle, moved to the opposite side of the
  // screen from the publish button, and closes itself on save.
  const [paletteOpen, setPaletteOpen] = useState(false);
  // The quiet category selector (README part 141): detected category + "שינוי", only in edit mode.
  const [catOpen, setCatOpen] = useState(false);
  // README part 160: on a phone the bottom edit bar keeps "שמור שינויים" visible; the less-used tools sit in "עוד".
  const [moreOpen, setMoreOpen] = useState(false);
  const moreBtnRef = useRef<HTMLButtonElement>(null);
  const moreSheetRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!moreOpen) return;
    moreSheetRef.current?.querySelector<HTMLElement>('a, button')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setMoreOpen(false); moreBtnRef.current?.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [moreOpen]);
  useEffect(() => { if (!isEditingMode) setMoreOpen(false); }, [isEditingMode]);
  // README part 166: the "פרטי קשר" panel, and the errors the server answered a contact change with.
  const [contactOpen, setContactOpen] = useState(false);
  const [contactErrors, setContactErrors] = useState<ContactErrors>({});
  useEffect(() => { if (!isEditingMode) { setContactOpen(false); setContactErrors({}); } }, [isEditingMode]);
  const [catChoosing, setCatChoosing] = useState(false);
  const [catBusy, setCatBusy] = useState(false);
  const [catError, setCatError] = useState<string | null>(null);
  const [catOffer, setCatOffer] = useState(false);
  const [logoOpen, setLogoOpen] = useState(false);
  // README part 171: "צבעים מהלוגו" opens the design panel and asks for the logo's colours right away.
  const [designFromLogo, setDesignFromLogo] = useState(false);
  // README part 171: the FAQ after an add / delete / reorder / AI suggestion, until "שמור שינויים" (null = unchanged).
  const [faqDraft, setFaqDraft] = useState<FaqItem[] | null>(null);
  const [faqBusy, setFaqBusy] = useState(false);
  const [faqNote, setFaqNote] = useState<FaqEditApi['note']>(null);
  useEffect(() => { if (!isEditingMode) { setFaqDraft(null); setFaqNote(null); setPaletteOpen(false); } }, [isEditingMode]);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  // ── FAQ accordion open index ──────────────────────────────────────────────
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  // ── Inline image editor state ─────────────────────────────────────────────
  const [imageModalSlot, setImageModalSlot] = useState<string | null>(null);
  const [imageModalPrompt, setImageModalPrompt] = useState('');

  // ── Section visibility (hidden_sections synced from page.ai_content) ──────
  const [hiddenSections, setHiddenSections] = useState<string[]>([]);

  // Set when the API answers 410 Gone — the page exists but is frozen (expired,
  // unrenewed). Drives the friendly offline screen instead of the 404 screen.
  const [frozenBusiness, setFrozenBusiness] = useState<string | null>(null);

  useEffect(() => {
    if (!slug) return;
    authFetch(`/api/landing/${slug}`)
      .then(async (r) => {
        if (r.status === 404) throw new Error('הדף לא נמצא');
        // 410 Gone = the page expired and was frozen (see getLandingPage). It is
        // NOT deleted, and the visitor is very likely a real lead who followed a
        // link the business handed out. Say the page is temporarily unavailable
        // and name the business, so they call instead of assuming it closed —
        // a bare "not found" would lose that lead for the customer twice over.
        if (r.status === 410) {
          const body = await r.json().catch(() => ({})) as { business_name?: string | null };
          setFrozenBusiness(body.business_name ?? '');
          throw new Error('__frozen__');
        }
        if (!r.ok) throw new Error('שגיאה בטעינת הדף');
        return r.json() as Promise<LandingPage>;
      })
      .then((p) => { if (p) setPage(p as LandingPage); })
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }, [slug]);

  useEffect(() => {
    if (page) setHiddenSections(page.ai_content.hidden_sections ?? []);
  }, [page]);

  // Edits typed in one language's view never leak into another's.
  useEffect(() => { setEdits({}); }, [urlLang]);

  // First visit to the bare Hebrew address: a visitor whose browser prefers French/English/Russian goes to that
  // published language, once. A choice made with the switch always wins. Never bots, never the owner.
  const redirectCheckedRef = useRef(false);
  useEffect(() => {
    if (!page || redirectCheckedRef.current) return;
    redirectCheckedRef.current = true;
    const published = (page.translations ?? []).filter((t) => t.status === 'published').map((t) => t.lang);
    if (!published.length || !isDesignV3(designParamNow(), page)) return;
    const { choice, auto } = readLangChoice(page.slug);
    const target = decideRedirect({
      urlLang, navigatorLanguages: navigator.languages ?? [navigator.language], userAgent: navigator.userAgent,
      published, explicitChoice: choice, alreadyRedirected: auto,
      isOwner: !!page.isOwner || sessionStorage.getItem('admin_authed') === 'true',
    });
    if (!target) return;
    if (!choice) rememberAutoRedirect(page.slug, target);
    navigate(langPath(langBase, target) + window.location.search, { replace: true });
  }, [page, urlLang, langBase, navigate]);

  // Minimal v1 page-view analytics (see migrations/019_page_analytics.sql).
  // Only real visitors count — never the owner's own edit-mode views, which
  // would otherwise drown out actual traffic every time they check their
  // page. Fire-and-forget: never awaited, errors swallowed silently, and
  // must never affect rendering or block anything the visitor is doing.
  const viewTrackedRef = useRef(false);
  useEffect(() => {
    if (!page || !page.slug) return;
    if (page.isOwner) return; // owner viewing/editing their own page — don't count
    if (page.status !== 'published') return; // draft/frozen previews aren't real traffic
    if (viewTrackedRef.current) return;
    viewTrackedRef.current = true;
    fetch(`/api/landing/${page.slug}/track-view`, { method: 'POST' }).catch(() => {});
  }, [page]);

  // ── Design v2 flag + scroll state (hooks — must stay above early returns) ──
  // Default: v2 for pages created on/after DESIGN_V2_FROM (new pages), the
  // classic design for older pages. ?design=2 / ?design=1 force either way.
  // Child (SEO/autopilot) pages are never switched by default.
  const designParam = designParamNow();
  const designV2 = designParam === '2'
    || (designParam !== '1'
      && !!page && !page.parent_id
      && (!page.created_at || Date.parse(page.created_at) >= DESIGN_V2_FROM));
  // "Pinkas" (v3) is the DEFAULT for every regular page (decided 2026-11-10, same
  // no-paying-users rationale as v2). ?design=1 / ?design=2 are the opt-outs to
  // the classic / v2 looks; ?design=3 still forces it. Child (SEO/autopilot)
  // pages stay on their previous look unless ?design=3 is passed.
  const designV3 = isDesignV3(designParam, page);
  const reduceMotion = useReducedMotion();
  const [scrolled, setScrolled] = useState(false);
  const { scrollY } = useScroll();
  const heroImgY = useTransform(scrollY, [0, 800], [0, 140]);
  const heroTxtY = useTransform(scrollY, [0, 600], [0, -70]);
  const heroTxtOpacity = useTransform(scrollY, [0, 520], [1, 0]);
  useEffect(() => {
    if (!designV2) return;
    const on = () => setScrolled(window.scrollY > 24);
    on();
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [designV2]);

  if (loading) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50">
      <Loader2 size={36} className="animate-spin text-[#2E63F6]" />
      <p className="text-sm text-slate-500" dir="rtl">טוען את הדף...</p>
    </div>
  );

  // Frozen page — a real business whose page simply lapsed. No "create a page"
  // upsell here: this visitor came looking for that business, not for Pagey.
  if (frozenBusiness !== null) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center" dir="rtl">
      <p className="text-5xl">🌙</p>
      <h1 className="text-xl font-bold text-slate-700">
        {frozenBusiness ? `הדף של ${frozenBusiness} אינו זמין כרגע` : 'הדף אינו זמין כרגע'}
      </h1>
      <p className="max-w-md text-sm leading-relaxed text-slate-500">
        תוקף הדף פג והוא ירד מהאוויר באופן זמני. אם הגעתם לכאן דרך קישור שקיבלתם,
        מומלץ ליצור קשר ישירות עם בעל העסק.
      </p>
      <p className="mt-2 text-xs text-slate-400">
        בעלי הדף? התחברו לחשבון שלכם כדי לחדש אותו ולהחזירו לאוויר.
      </p>
      <Link to="/dashboard" className="mt-1 text-sm font-semibold text-[#2E63F6] hover:underline">
        ← לאזור האישי
      </Link>
    </div>
  );

  if (error || !page) return (
    <div className="min-h-screen flex flex-col items-center justify-center gap-4 bg-slate-50 p-6 text-center" dir="rtl">
      <p className="text-5xl">😕</p>
      <h1 className="text-xl font-bold text-slate-700">{error ?? 'הדף לא נמצא'}</h1>
      <Link to="/create" className="mt-2 text-sm text-[#2E63F6] hover:underline">← צור דף חדש</Link>
    </div>
  );

  // ── Page language (README part 142) ─────────────────────────────────────
  // Only the V3 look is multilingual; classic/v2 pages and child pages stay Hebrew. A visitor sees published
  // languages; the owner also sees drafts. A language the page does not have shows the Hebrew page.
  const isOwnerView = !!page.isOwner || sessionStorage.getItem('admin_authed') === 'true';
  const multilingual = designV3 && !page.parent_id;
  const allTranslations: PageTranslation[] = multilingual ? (page.translations ?? []) : [];
  const visibleTranslations = allTranslations.filter((t) => t.status === 'published' || isOwnerView);
  const activeTr = urlLang !== SOURCE_LANG ? visibleTranslations.find((t) => t.lang === urlLang) ?? null : null;
  const viewLang: LangCode = activeTr ? urlLang : SOURCE_LANG;
  const viewDir = langDir(viewLang);
  const T = pageStrings(viewLang);
  const switchLangs = [SOURCE_LANG, ...TRANSLATION_LANGS.filter((l) => visibleTranslations.some((t) => t.lang === l))];

  const { phone_number, logo_url, user_images, enable_form, design_style, whiteLabel } = page;
  // In another language the name is shown the way the translation renders it (Hebrew names transliterated, decision 23.11).
  const business_name = (activeTr?.content.business_name ?? '').trim() || page.business_name;
  // Contact details are never translated (README part 166): pending changes from the "פרטי קשר" panel show at
  // once, in every language view, before they are saved.
  const contactPending = Object.fromEntries(Object.entries(edits).filter(([k]) => isContactEditPath(k)));
  const translatedContent: AiContent = activeTr ? applyTranslation(page.ai_content, activeTr.content) : page.ai_content;
  const ai_content: AiContent = Object.keys(contactPending).length ? applyEdits(translatedContent, contactPending) : translatedContent;
  const sourceContact = (Object.keys(contactPending).length ? applyEdits(page.ai_content, contactPending) : page.ai_content).contact ?? {};
  // Owner-typed links become an <a href> on a public page: only absolute http(s) URLs may render
  // (a stored `javascript:` href would run script in the visitor's browser).
  const facebook_url = safeHttpUrl(page.facebook_url);
  const instagram_url = safeHttpUrl(page.instagram_url);
  // README part 143: the business's own page, linked to its Google listing, states the business card's practical
  // details (Google or our dashboard change them, the page follows) and shows the Google reviews. Design V3 only.
  const pageGoogle = designV3 ? readPageGoogle(page.google) : null;
  const cardPractical = practicalDetails({
    phone: ai_content.contact?.phone || phone_number || '',
    address: ai_content.contact?.address ?? '',
    hours: ai_content.contact?.business_hours ?? '',
    areas: '',
    parking: ai_content.practical_info?.parking ?? '',
    accessibility: ai_content.practical_info?.accessibility ?? '',
  }, pageGoogle?.facts, viewLang, T);
  const externalLink = safeHttpUrl(page.external_link);
  // README part 166: what the "פרטי קשר" panel starts from, and what the Google card holds (read-only there).
  const contactDraft: ContactDraft = {
    phone: sourceContact.phone || phone_number || '',
    whatsapp: sourceContact.whatsapp ?? '',
    email: sourceContact.email ?? '',
    address: sourceContact.address ?? '',
    business_hours: sourceContact.business_hours ?? '',
    cta_type: isCtaMethod(sourceContact.cta_type) ? sourceContact.cta_type
      : externalLink && (page.page_goal === 'donation' || page.page_goal === 'direct_sale') ? 'link' : 'whatsapp',
  };
  const cardHe = pageGoogle?.facts ? practicalDetails({ phone: '', address: '', hours: '', areas: '', parking: '', accessibility: '' }, pageGoogle.facts, SOURCE_LANG, pageStrings(SOURCE_LANG)) : null;
  const contactCard = {
    phone: cardHe?.fromCard.includes('phone') ? cardHe.phone : null,
    address: cardHe?.fromCard.includes('address') ? cardHe.address : null,
    business_hours: cardHe?.fromCard.includes('hours') ? cardHe.hours : null,
  };

  async function handleLogoFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || logoBusy) return;
    setLogoBusy(true);
    setLogoError(null);
    try {
      const fd = new FormData();
      fd.append('image', file);
      const r = await authFetch(`/api/landing/${page!.id}/update-logo`, { method: 'POST', body: fd });
      const body = await r.json().catch(() => ({})) as { logo_url?: string | null; error?: string };
      if (!r.ok) throw new Error(body.error ?? 'שגיאה בהעלאת הלוגו');
      setPage((prev) => (prev ? { ...prev, logo_url: body.logo_url ?? null } : prev));
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'שגיאה בהעלאת הלוגו');
    } finally {
      setLogoBusy(false);
      if (logoInputRef.current) logoInputRef.current.value = '';
    }
  }

  async function handleLogoRemove() {
    if (logoBusy) return;
    setLogoBusy(true);
    setLogoError(null);
    try {
      const r = await authFetch(`/api/landing/${page!.id}/logo`, { method: 'DELETE' });
      if (!r.ok) throw new Error('שגיאה בהסרת הלוגו');
      setPage((prev) => (prev ? { ...prev, logo_url: null } : prev));
    } catch (err) {
      setLogoError(err instanceof Error ? err.message : 'שגיאה בהסרת הלוגו');
    } finally {
      setLogoBusy(false);
    }
  }

  const canEdit =
    !!page.isOwner ||
    sessionStorage.getItem('admin_authed') === 'true';

  // status === 'draft' means explicitly drafted; null/undefined = legacy rows (treat as published)
  const isDraft = page.status === 'draft';
  // Extra top padding when the draft banner is visible
  const layoutPt = isDraft ? 'pt-28' : 'pt-16';

  // ── Inline editor helpers ────────────────────────────────────────────────
  const getEdit = (path: string, fallback: string): string =>
    edits[path] !== undefined ? edits[path] : fallback;

  const setEdit = (path: string, value: string) =>
    setEdits((prev) => ({ ...prev, [path]: value }));

  // ── README part 171: FAQ add / delete / reorder / "עוד 3 שאלות" (pending until "שמור שינויים") ──
  // The list as the owner sees it now: the changed list (or the stored one) with the typed edits on top.
  const faqNow = (): FaqItem[] => (faqDraft ?? page.ai_content?.faq ?? []).map((f, i) => ({
    question: edits[`faq.${i}.question`] ?? f.question,
    answer: edits[`faq.${i}.answer`] ?? f.answer,
  }));
  // A change to the list folds the typed edits into it first (they are keyed by position, which changes).
  const changeFaq = (fn: (list: FaqItem[]) => FaqItem[]) => {
    const next = fn(faqNow());
    setEdits((prev) => Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith('faq.'))));
    setFaqDraft(next);
    setFaqNote(null);
  };
  async function moreFaq() {
    if (!page || faqBusy) return;
    setFaqBusy(true);
    setFaqNote(null);
    try {
      const existing = cleanFaq(faqNow());
      const r = await authFetch(`/api/landing/${page.id}/faq-more`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ existing, cost: CREDIT_COSTS.TEXT_SECTION }),
      });
      const b = await r.json().catch(() => ({})) as { faq?: FaqItem[]; credits?: number; error?: string };
      if (!r.ok || !b.faq) throw new Error(b.error ?? 'הכתיבה נכשלה. נסו שוב.');
      const added = b.faq;
      changeFaq((list) => added.reduce((l, f) => addFaq(l, f), list));
      setFaqNote({ kind: 'ok', text: `נוספו ${added.length} שאלות בסוף הרשימה. קראו אותן, תקנו אם צריך, ושמרו.` });
      if (typeof b.credits === 'number') setCredits(b.credits);
      setCreditsRefreshKey((k) => k + 1);
    } catch (e) {
      setFaqNote({ kind: 'error', text: e instanceof Error ? e.message : 'הכתיבה נכשלה. נסו שוב.' });
    } finally {
      setFaqBusy(false);
    }
  }
  const faqList = faqDraft ?? page.ai_content?.faq ?? [];
  const faqEdit: FaqEditApi | null = isEditingMode && canEdit && !activeTr ? {
    count: faqList.length,
    add: () => changeFaq((l) => addFaq(l)),
    remove: (i) => changeFaq((l) => removeFaq(l, i)),
    move: (i, dir) => changeFaq((l) => moveFaq(l, i, dir)),
    more: () => { void moreFaq(); },
    busy: faqBusy,
    note: faqNote,
    cost: CREDIT_COSTS.TEXT_SECTION,
  } : null;

  // ── README part 171: the logo's colours, read on the server (no cross-origin canvas) ──
  async function loadLogoColors(): Promise<LogoColors> {
    const r = await authFetch(`/api/landing/${page!.id}/logo-colors`, { method: 'POST' });
    const b = await r.json().catch(() => ({})) as Partial<LogoColors> & { error?: string };
    if (!r.ok || !b.suggestion || !b.colors) throw new Error(b.error ?? 'לא הצלחנו לקרוא את הלוגו.');
    return { colors: b.colors, suggestion: b.suggestion };
  }
  const openDesign = (fromLogo = false) => {
    setDesignFromLogo(fromLogo);
    setPaletteOpen(true);
    setLogoOpen(false);
    setCatOpen(false);
    setMoreOpen(false);
  };

  // Opens the publish flow from a "Publish" click. Always fetches a FRESH balance
  // snapshot first (never trusts stale state) so the confirmation the user sees
  // reflects their actual page-credit balance at this exact moment, then routes
  // to the right screen — never straight to a charge or a silent publish.
  async function openPublishFlow() {
    setRefundAck(false);
    if (!page) return;
    setCheckoutStatus('loadingPlan');
    setCheckoutError(null);
    // The Google-promotion product includes one published page. If this page is covered by it,
    // there is nothing to pay and no credit to spend: say so, and never show a price.
    try {
      const inc = await authFetch(`/api/landing/${page.id}/included`);
      if (inc.ok && ((await inc.json()) as { included?: boolean }).included) {
        setCheckoutStatus('included');
        // Not awaited: the dialog opens at once with neutral words, then names the exact state.
        void authFetch('/api/seo/subscription').then(r => (r.ok ? r.json() : null))
          .then((b: { access?: BillingAccess } | null) => setIncludedAccess(b?.access ?? null)).catch(() => undefined);
        return;
      }
    } catch { /* could not tell: continue to the normal flow, which re-checks on the server before any charge */ }
    try {
      const r = await authFetch('/api/users/plan');
      if (!r.ok) throw new Error('balance fetch failed');
      const data = await r.json() as { status: AccountStatus };
      setPlanStatus(data.status);
      if (data.status.pageCredits > 0) {
        // Covered by the page-publish balance — show the explicit confirmation
        // screen; nothing is published until the user confirms.
        setCheckoutStatus('confirm');
      } else {
        // No page credits — explain why a charge is coming, then the existing
        // paid SUMIT flow below (still requires its own explicit click).
        setCheckoutStatus('modal');
      }
    } catch {
      // Couldn't read the balance — fail safe into the existing paid flow.
      // checkout() below still re-checks the balance server-side before any
      // charge, so a bundle holder is never charged even if this fetch failed.
      setPlanStatus(null);
      setCheckoutStatus('modal');
    }
  }

  // Fires only after the user explicitly clicks "Confirm & publish" on the
  // balance confirmation screen. Publishes against the balance (no charge); on a
  // race (the last page credit spent in another tab between opening the modal
  // and this click) it re-routes to the paid explanation instead of ever
  // redirecting straight to payment without a fresh confirmation step.
  async function confirmBalancePublish() {
    if (!page) return;
    setCheckoutStatus('confirmPaying');
    setCheckoutError(null);
    try {
      const planRes = await authFetch(`/api/landing/${page.id}/publish`, { method: 'POST' });
      if (planRes.ok) {
        setPage((prev) => (prev ? { ...prev, status: 'published' } : prev));
        setCheckoutStatus('done');
        return;
      }
      if (planRes.status !== 402) {
        const b = await planRes.json().catch(() => ({})) as { error?: string };
        throw new Error(b.error ?? 'הפרסום נכשל. נסו שוב.');
      }
      setCheckoutError('יתרת הדפים שלך התרוקנה בינתיים, ולכן הפרסום אינו מכוסה ללא תשלום.');
      setCheckoutStatus('modal');
    } catch (e) {
      setCheckoutError(e instanceof Error ? e.message : 'הפרסום נכשל. נסו שוב.');
      setCheckoutStatus('confirm');
    }
  }

  // "Publish" on the included-page screen. The server decides again; if the page is no longer
  // covered (the slot was used in another tab), it answers 402 and we show the normal explanation.
  async function publishIncluded() {
    if (!page) return;
    setCheckoutStatus('includedPublishing');
    setCheckoutError(null);
    try {
      const r = await authFetch(`/api/landing/${page.id}/publish`, { method: 'POST' });
      if (r.ok) {
        setPublishedIncluded(true);
        setPage((prev) => (prev ? { ...prev, status: 'published' } : prev));
        setCheckoutStatus('done');
        return;
      }
      if (r.status !== 402) {
        const b = await r.json().catch(() => ({})) as { error?: string };
        throw new Error(b.error ?? 'הפרסום נכשל. נסו שוב.');
      }
      setCheckoutError('הדף הכלול בקידום בגוגל כבר נוצל לדף אחר, ולכן הפרסום של הדף הזה אינו כלול.');
      setCheckoutStatus('modal');
    } catch (e) {
      setCheckoutError(e instanceof Error ? e.message : 'הפרסום נכשל. נסו שוב.');
      setCheckoutStatus('included');
    }
  }

  async function checkout() {
    if (!page) return;
    // The cancellation-exclusion acknowledgment gates the charge itself, not
    // just the button: no payment starts without it.
    if (!refundAck) return;
    trackEvent('checkout_started', { pageId: page.id });
    setCheckoutStatus('paying');
    setCheckoutError(null);
    try {
      // Safety net: even from the paid-flow modal, try the balance-publish path
      // first in case page credits appeared since this modal opened (e.g. a
      // bundle bought in another tab) — a bundle holder is never charged twice.
      const planRes = await authFetch(`/api/landing/${page.id}/publish`, { method: 'POST' });
      if (planRes.ok) {
        setPage((prev) => (prev ? { ...prev, status: 'published' } : prev));
        setCheckoutStatus('done');
        return;
      }
      if (planRes.status !== 402) {
        const b = await planRes.json().catch(() => ({})) as { error?: string };
        throw new Error(b.error ?? 'הפרסום נכשל. נסו שוב.');
      }
      // 402 → no page credits. Fall through to the per-page SUMIT payment.

      // Per-page SUMIT payment (existing flow). We get back a
      // secure redirect URL; publishing happens server-side after verification,
      // so we never handle card data ourselves.
      const r = await authFetch('/api/payments/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ purpose: 'publish', reference: page.id, couponCode: publishCoupon?.code, refundAck }),
      });
      if (!r.ok) {
        const b = await r.json().catch(() => ({})) as { error?: string };
        throw new Error(b.error ?? 'פתיחת התשלום נכשלה. נסו שוב.');
      }
      const data = await r.json() as { redirectUrl: string };
      window.location.href = data.redirectUrl;
    } catch (e) {
      setCheckoutError(e instanceof Error ? e.message : 'פתיחת התשלום נכשלה. נסו שוב.');
      setCheckoutStatus('modal');
    }
  }

  /** The previewed price for THIS page under the applied coupon, if any.
   *  Keyed by page id because CouponField quotes one price per reference. */
  const publishQuote = (page && publishCoupon) ? (publishCoupon.quotes[page.id] ?? null) : null;

  async function removeGalleryImage(i: number) {
    if (!page) return;
    try {
      const r = await authFetch(`/api/landing/${page.id}/image/gallery_${i}`, { method: 'DELETE' });
      if (!r.ok) throw new Error('remove failed');
      const d = (await r.json()) as { user_images: string };
      setPage((prev) => prev ? { ...prev, user_images: d.user_images } : prev);
    } catch {
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 2500);
    }
  }

  function openImageModal(slot: string) {
    let prompt = '';
    if (slot === 'hero') {
      prompt = ai_content.hero?.hero_image_prompt ?? `${business_name} - תמונה ראשית מקצועית`;
    } else if (slot.startsWith('gallery_')) {
      prompt = `${business_name} - תמונה מקצועית לגלריה`;
    } else {
      const idx = parseInt(slot.replace('service_', ''), 10);
      const svc = (ai_content.services_or_benefits ?? ai_content.services ?? [])[idx];
      prompt = svc?.service_image_prompt ?? svc?.icon_prompt ?? `${svc?.title ?? ''} - תמונה מקצועית`;
    }
    setImageModalPrompt(prompt);
    setImageModalSlot(slot);
  }

  function handleImageUpdated(url: string, userImages: string, warnings?: Array<{ message: string }>) {
    void url;
    setImageNote(warnings?.[0]?.message ?? null);
    setPage((prev) => prev ? { ...prev, user_images: userImages } : prev);
    setCreditsRefreshKey((k) => k + 1);
    // Image changes are already persisted by the modal's own API call — there
    // is no separate "שמור שינויים" step for them. Show the same "✓ נשמר!"
    // confirmation the text/color save flow shows, so the user gets feedback
    // instead of wondering why the (correctly still-disabled) Save button
    // didn't do anything.
    setSaveStatus('saved');
    setTimeout(() => setSaveStatus('idle'), 2500);
  }

  /**
   * Saves every pending edit. `extra`: edits applied together with the pending ones (the contact panel's
   * changes, README part 168), kept pending if the save fails. `keepEditing`: stay in edit mode afterwards.
   * Resolves with the outcome, so a caller can show its own saving/saved/error state.
   */
  async function save(extra?: Record<string, string>, opts: { keepEditing?: boolean } = {}): Promise<SaveOutcome> {
    if (!page) return { ok: false };
    const pending = extra ? { ...edits, ...extra } : edits;
    const keepPending = () => { if (extra && Object.keys(extra).length) setEdits((prev) => ({ ...prev, ...extra })); };
    // Images, sections, languages and colours already applied are saved on the spot: with nothing
    // pending, the button just confirms (fix 01.12: it used to stay disabled and confuse owners).
    if (Object.keys(pending).length === 0 && !colorOverrides.primary && !colorOverrides.accent && !faqDraft) {
      setSaveStatus('saved');
      setTimeout(() => setSaveStatus('idle'), 2500);
      return { ok: true };
    }
    setSaveStatus('saving');
    // Contact details are never translated (README part 166): in a language's view they still go to the page itself.
    const contactEdits = Object.fromEntries(Object.entries(pending).filter(([k]) => isContactEditPath(k)));
    const textEdits = Object.fromEntries(Object.entries(pending).filter(([k]) => !isContactEditPath(k)));
    // In a language's view the typed texts belong to that language (they become the owner's own wording).
    if (activeTr && Object.keys(textEdits).length) {
      const changes: Record<string, string> = {};
      for (const [path, value] of Object.entries(textEdits)) Object.assign(changes, editPathToKeys(path, value, page.ai_content));
      try {
        const r = await authFetch(`/api/landing/${page.id}/translations/${activeTr.lang}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ changes }),
        });
        if (!r.ok) throw new Error('save failed');
        const d = await r.json() as { translations: PageTranslation[] };
        setPage((prev) => prev ? { ...prev, translations: d.translations } : prev);
        setEdits(contactEdits);
        if (!colorOverrides.primary && !colorOverrides.accent && !faqDraft && !Object.keys(contactEdits).length) {
          setSaveStatus('saved');
          if (!opts.keepEditing) setIsEditingMode(false);
          setTimeout(() => setSaveStatus('idle'), 2500);
          return { ok: true };
        }
      } catch {
        keepPending();
        setSaveStatus('error');
        setTimeout(() => setSaveStatus('idle'), 3000);
        return { ok: false };
      }
    }
    // README part 171: a changed FAQ list (added / deleted / reordered) is the base the typed edits apply to.
    const base = faqDraft && !activeTr ? { ...page.ai_content, faq: faqDraft } : page.ai_content;
    const updated = applyEdits(base, activeTr ? contactEdits : pending);
    if (faqDraft && !activeTr) updated.faq = cleanFaq(updated.faq ?? []);
    // Merge global palette edits (primary drives both primary+secondary for coherence).
    if (colorOverrides.primary) {
      updated.design_system = { ...updated.design_system, primary_color: colorOverrides.primary, secondary_color: colorOverrides.primary };
    }
    if (colorOverrides.accent) {
      updated.design_system = { ...updated.design_system, accent_color: colorOverrides.accent };
      updated.color_palette = {
        primary: updated.color_palette?.primary ?? primary,
        secondary_accent: colorOverrides.accent,
        surface_bg: updated.color_palette?.surface_bg ?? '#ffffff',
      };
    }
    let fieldErrors: ContactErrors | undefined;
    try {
      const r = await authFetch(`/api/landing/${page.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ai_content: updated }),
      });
      if (r.status === 400) {
        // README part 166: a contact detail the server refused reopens the panel with the reason under the field.
        const b = await r.json().catch(() => ({})) as { field_errors?: Record<string, string> };
        const ce = contactErrorsFromServer(b.field_errors);
        if (Object.keys(ce).length) {
          fieldErrors = ce;
          setContactErrors(ce);
          setContactOpen(true);
        }
        throw new Error('save refused');
      }
      if (!r.ok) throw new Error('save failed');
      const data = await r.json() as Pick<LandingPage, 'ai_content'>;
      setPage((prev) => prev ? { ...prev, ai_content: data.ai_content } : prev);
      setEdits({});
      setContactErrors({});
      setColorOverrides({});
      setFaqDraft(null);
      setFaqNote(null);
      setPaletteOpen(false);
      setSaveStatus('saved');
      // Auto-exit edit mode on a successful save — previously it stayed open
      // indefinitely with no automatic way back to the normal page view.
      if (!opts.keepEditing) setIsEditingMode(false);
      setTimeout(() => setSaveStatus('idle'), 2500);
      return { ok: true };
    } catch {
      keepPending();
      setSaveStatus('error');
      setTimeout(() => setSaveStatus('idle'), 3000);
      return { ok: false, fieldErrors };
    }
  }

  // AI rewrite: scope 'hero' = the main heading (CREDIT_COSTS.TEXT_SECTION),
  // 'all' = the whole page (CREDIT_COSTS.TEXT_FULL_PAGE — a much larger,
  // two-call generation, priced accordingly).
  async function handleRewrite(scope: 'hero' | 'all') {
    if (!page || !user?.email || rewriteStatus === 'rewriting') return;
    // A full-page rewrite is the most expensive AND the most destructive AI
    // action in the editor, and it replaces every section's text
    // with freshly generated copy (any manual wording is lost). Nothing should
    // spend that on a single stray click — say the price and the consequence
    // out loud first, the way the publish flow does before a charge.
    if (scope === 'all') {
      const confirmed = window.confirm(
        `כתיבה מחדש של כל הדף תנכה ${CREDIT_COSTS.TEXT_FULL_PAGE} קרדיטים (יתרה נוכחית: ${credits}) ותחליף את כל הטקסטים בדף בתוכן חדש שנוצר על ידי ה-AI. שינויים שכתבתם ידנית יידרסו. להמשיך?`,
      );
      if (!confirmed) return;
    }
    setRewriteStatus('rewriting');
    try {
      const r = await authFetch(`/api/landing/${page.id}/regenerate-text`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // No `email` field: the server charges the page's owner, resolved from
        // the page row itself, never from a client-supplied identifier.
        body: JSON.stringify({
          sectionName: scope === 'all' ? 'all' : 'hero',
          // Display price only — the server derives the real charge from the
          // scope and rejects a mismatch (a stale client is refused, never
          // charged a price it did not show the user).
          cost: scope === 'all' ? CREDIT_COSTS.TEXT_FULL_PAGE : CREDIT_COSTS.TEXT_SECTION,
        }),
      });
      if (!r.ok) {
        const b = await r.json().catch(() => ({})) as { error?: string };
        throw new Error(b.error ?? 'שגיאה בכתיבה מחדש');
      }
      const data = await r.json() as { ai_content: AiContent; credits: number };
      setPage((prev) => (prev ? { ...prev, ai_content: data.ai_content } : prev));
      setCredits(data.credits);
      setCreditsRefreshKey((k) => k + 1);
    } catch (e) {
      window.alert(e instanceof Error ? e.message : 'שגיאה בכתיבה מחדש');
    } finally {
      setRewriteStatus('idle');
    }
  }

  // Changing the category re-orders the sections and marks the choice as manual (so it is never re-detected).
  // The text is NOT rewritten here: the panel offers that next (it costs credits, and replaces the page's wording).
  async function changeCategory(next: CategoryId) {
    if (!page || catBusy || next === normalizeCategory(page.category)) return;
    setCatBusy(true);
    setCatError(null);
    try {
      const r = await authFetch(`/api/landing/${page.id}/category`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: next }),
      });
      if (!r.ok) {
        const b = await r.json().catch(() => ({})) as { error?: string };
        throw new Error(b.error ?? 'שינוי הקטגוריה נכשל. נסו שוב.');
      }
      const d = await r.json() as { category: string; category_source: 'manual'; ai_content: AiContent };
      setPage((prev) => (prev ? { ...prev, category: d.category, category_source: d.category_source, ai_content: d.ai_content } : prev));
      setCatChoosing(false);
      setCatOffer(true);
    } catch (e) {
      setCatError(e instanceof Error ? e.message : 'שינוי הקטגוריה נכשל. נסו שוב.');
    } finally {
      setCatBusy(false);
    }
  }

  // README part 146: the ticked sections were saved on the server. The page shows them now; the other languages
  // turn "not updated" by themselves (source hashes), so their list is read again for the language panel.
  async function afterRefresh(r: RefreshApplied) {
    const hadLangs = !!page?.translations?.length;
    setPage((prev) => (prev ? {
      ...prev,
      ai_content: r.ai_content as AiContent,
      ...(r.category ? { category: r.category, category_source: r.category_source ?? 'auto' } : {}),
    } : prev));
    setEdits({});
    setRefreshNote(REFRESH.done(r.applied.length) + (hadLangs ? `\n${REFRESH.doneLangs}` : ''));
    if (!hadLangs || !page) return;
    try {
      const t = await authFetch(`/api/landing/${page.id}/translations`);
      const b = await t.json().catch(() => ({})) as { translations?: PageTranslation[] };
      if (t.ok && b.translations) setPage((prev) => (prev ? { ...prev, translations: b.translations } : prev));
    } catch { /* the panel shows the old counts until the next load */ }
  }

  async function toggleSectionVisibility(blockId: string) {
    if (!page) return;
    const newHidden = hiddenSections.includes(blockId)
      ? hiddenSections.filter((id) => id !== blockId)
      : [...hiddenSections, blockId];
    setHiddenSections(newHidden);
    setPage((prev) => prev ? { ...prev, ai_content: { ...prev.ai_content, hidden_sections: newHidden } } : prev);
    void authFetch(`/api/landing/${page.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ai_content: { ...page.ai_content, hidden_sections: newHidden } }),
    });
  }

  // ── Parse user_images: detect v1 (string[]) vs v2 ({ hero_image_url, icon_urls }) ──
  let heroImageUrl: string | null = null;
  let iconUrls: string[] = [];
  let legacyImages: string[] = []; // v1: upload/stock array

  const parsedImages = (() => {
    if (!user_images) return null;
    try { return JSON.parse(user_images); } catch { return null; }
  })();

  const imgMeta: MetaMap = readImgMeta(parsedImages);
  if (activeTr) {
    for (const [url, alt] of Object.entries(translatedAlts(activeTr.content))) if (imgMeta[url]) imgMeta[url] = { ...imgMeta[url], alt };
  }

  if (Array.isArray(parsedImages)) {
    // v1: upload or stock — array of landscape URLs. An upload page written before the hero-first change
    // has no hero and its photos in the service cards: the first of them opens the page now.
    const arr: string[] = page.image_source === 'upload' ? promoteLegacyHero(parsedImages) : parsedImages;
    legacyImages = arr;
    heroImageUrl = arr[0] || null;
    iconUrls = arr.slice(2, 5);
  } else if (parsedImages && typeof parsedImages === 'object') {
    // v2: AI-generated structured store (and, since part 140, uploads: hero + gallery + img_meta)
    const store = parsedImages as AiImageStore;
    heroImageUrl = store.hero_image_url ?? null;
    iconUrls = store.icon_urls ?? [];
    if (store.about_image_url) legacyImages = ['', store.about_image_url];
  }

  const isAiFormat = !Array.isArray(parsedImages) && parsedImages !== null;

  // Extra photos the owner added; shown in their own gallery section (never in the service cards).
  const galleryUrls: string[] = Array.isArray(parsedImages)
    ? parsedImages.slice(GALLERY_ARRAY_OFFSET).map((x: unknown) => (typeof x === 'string' ? x : ''))
    : (parsedImages && typeof parsedImages === 'object' && Array.isArray((parsedImages as AiImageStore).gallery_urls))
      ? (parsedImages as AiImageStore).gallery_urls!.map((x) => x || '')
      : [];

  // Whether there is at least one real service image to show — used to force
  // a no-imagery services layout (iconlist) instead of reserving large fixed-
  // height image slots that would render near-blank (see resolveServicesVariant).
  const serviceImageSource = isAiFormat ? iconUrls : legacyImages.slice(2, 5);
  const hasServiceImages = serviceImageSource.some(Boolean);

  // ── Derive palette & layout (supports v1 design_hints and v2 design_system) ──
  const ds    = ai_content.design_system;
  const hints = ai_content.design_hints;

  const primary   = sanitizeHex(colorOverrides.primary ?? ds?.primary_color   ?? hints?.primary_color);
  const secondary = sanitizeHex(colorOverrides.primary ?? ds?.secondary_color ?? hints?.secondary_color);
  const accent    = sanitizeHex(colorOverrides.accent  ?? ds?.accent_color    ?? hints?.accent_color);
  const onPrimary = textOnColor(primary);

  const fontRaw  = ds?.font_style ?? hints?.font_style;
  const fontClass = fontRaw === 'serif' ? 'font-serif' : 'font-sans';

  const structural: StructuralLayout =
    ai_content.page_strategy?.structural_layout ??
    hints?.structural_layout ??
    'classic';

  const vibe: ThemeVibe =
    hints?.theme_vibe ??
    DESIGN_STYLE_VIBE[design_style ?? ''] ??
    'corporate';

  const theme = getTheme(vibe);

  // Design token–driven card style: glassmorphism (default) vs flat clean
  const cardGlass = ai_content.design_tokens?.background_effect === 'clean'
    ? 'bg-white border border-slate-100 shadow-sm'
    : 'bg-white/80 md:backdrop-blur-md border border-white/60 shadow-lg';

  // Design token derived variables
  const backgroundEffect = ai_content.design_tokens?.background_effect ?? 'glassmorphism';
  const imageTreatment   = ai_content.design_tokens?.image_treatment   ?? 'rounded';

  // image_treatment → border-radius applied to content image containers
  const imgTreatmentStyle: React.CSSProperties =
    imageTreatment === 'sharp_edges' || imageTreatment === 'full_bleed'
      ? { borderRadius: 0 }
      : imageTreatment === 'organic_blob'
      ? { borderRadius: '60% 40% 55% 45% / 55% 45% 55% 45%', overflow: 'hidden' }
      : {};

  // Section background: v2 uses a single bg_light_tint; v1 uses bg_style gradient
  const bgLightTint = ds?.bg_light_tint;
  const bgColors    = (hints?.bg_style?.colors ?? []).map(sanitizeHex);

  // Alternating section backgrounds create distinct "zones" as you scroll.
  // For v2 pages (single light tint) we alternate white ↔ tint instead of using
  // the same tint for every band — otherwise the whole page reads as one flat surface.
  let sectionBg: React.CSSProperties | undefined = bgLightTint
    ? { backgroundColor: '#ffffff' }
    : bgColors.length >= 2
      ? { backgroundImage: `linear-gradient(135deg, ${bgColors[0]}, ${bgColors[1]})` }
      : bgColors.length === 1
        ? { backgroundColor: bgColors[0] }
        : { backgroundColor: '#ffffff' };

  let sectionBgAlt: React.CSSProperties | undefined = bgLightTint
    ? { backgroundColor: bgLightTint }
    : bgColors.length >= 2
      ? { backgroundImage: `linear-gradient(135deg, ${bgColors[1]}, ${bgColors[0]})` }
      : { backgroundColor: '#f1f5f9' };

  // background_effect: 'textured' → layer a subtle dot grid over every section bg
  if (backgroundEffect === 'textured') {
    const dotLayer = `radial-gradient(circle, ${primary}20 1px, transparent 0)`;
    const addDots = (bg?: React.CSSProperties): React.CSSProperties => {
      const base = bg ?? { backgroundColor: '#f8fafc' };
      const existingImage = base.backgroundImage ?? 'none';
      return { ...base, backgroundImage: `${dotLayer}, ${existingImage}`, backgroundSize: '22px 22px, auto' };
    };
    sectionBg = addDots(sectionBg);
    sectionBgAlt = addDots(sectionBgAlt);
  }

  const isDark = !bgLightTint && bgColors[0] ? textOnColor(bgColors[0]) === '#ffffff' : false;
  const clrHead  = isDark ? '#f1f5f9' : '#1e293b';
  const clrBody  = isDark ? '#cbd5e1' : '#475569';
  const clrMuted = isDark ? '#94a3b8' : '#64748b';

  const typographyPairing = ai_content.typography_pairing ?? 'modern_clean';
  const FONT_PAIRS = {
    luxury:       { heading: '"Frank Ruhl Libre"', body: '"Assistant"' },
    tech:         { heading: '"Heebo"',             body: '"Heebo"' },
    modern_clean: { heading: '"Rubik"',             body: '"Heebo"' },
  } as const;
  const { heading: headingFont, body: bodyFont } = FONT_PAIRS[typographyPairing];
  const secondaryAccent = sanitizeHex(
    colorOverrides.accent ?? ai_content.color_palette?.secondary_accent ?? ds?.accent_color ?? hints?.accent_color
  );

  // Unify services list: v2 = services_or_benefits, v1 = services
  const services = ai_content.services_or_benefits ?? ai_content.services ?? [];
  // Page category (README part 141): which template is drawn. Missing/unknown/not-yet-built = the general template.
  const pageTemplate = templateFor(page.category);
  const isHealth = pageTemplate === 'health';
  const pageOrder = sectionOrderFor(page.category);
  // Sections a category starts with switched OFF (health: before/after) stay hidden until the owner switches them
  // on, which stores '<id>:on' in hidden_sections (so the default needs no data written to old pages).
  const offByDefault = hiddenByDefaultFor(page.category);
  const sectionHidden = (id: string) => hiddenSections.includes(id) || (offByDefault.includes(id as never) && !hiddenSections.includes(`${id}:on`));

  // CTA text: v2 primary_cta_text, v1 contact.cta_text
  const ctaText = ai_content.hero?.primary_cta_text ?? ai_content.contact?.cta_text ?? T.ctaDefault;

  // Hero tagline: v2 subtitle, v1 slogan
  const heroTagline = ai_content.hero?.subtitle ?? ai_content.hero?.slogan;

  const heroBg = vibe === 'tech'
    ? `linear-gradient(135deg, ${primary} 0%, ${secondary} 100%)`
    : `linear-gradient(150deg, ${primary} 0%, ${secondary}cc 100%)`;

  // White hero text only reads if BOTH gradient ends are dark; otherwise (light
  // palette) the gradient has light regions and white text vanishes — use dark text.
  const heroOnGradient =
    textOnColor(primary) === '#ffffff' && textOnColor(secondary) === '#ffffff' ? '#ffffff' : '#1e293b';
  const heroCtaOverride = {
    color: heroOnGradient,
    background: heroOnGradient === '#ffffff' ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.06)',
    border: `2px solid ${heroOnGradient === '#ffffff' ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.2)'}`,
  };

  const techCard = vibe === 'tech'
    ? { boxShadow: `0 4px 24px ${primary}22`, backgroundImage: `linear-gradient(135deg, #ffffff, ${primary}0a)` }
    : undefined;

  const phone = ai_content.contact?.phone || phone_number;
  const ctaEmail = ai_content.contact?.email || '';
  // README part 166: the WhatsApp number may differ from the number to call (empty = the same).
  const waNumber = ai_content.contact?.whatsapp || phone;
  // The owner's chosen WhatsApp text is never overridden. Only a CHILD (SEO) page gets
  // a suffix naming the page, so the owner can see which page produced the inquiry.
  // In another page language the opening message is that language's (translated, or the default in it).
  const waBaseMessage = ai_content.contact?.whatsapp_message ?? T.waDefault(business_name);
  const waMessage = page.parent_id
    ? `${waBaseMessage}${T.waChildSuffix(ai_content.hero?.title || business_name)}`
    : waBaseMessage;

  // Primary CTA target chosen by the user (whatsapp/email/phone/link), cascading to whatever contact method
  // the business actually provided instead of ever producing a dead wa.me/tel: link (lib/pageContact.ts).
  // WhatsApp opens contact.whatsapp (else the phone); a call dials the phone (the Google card's on a linked page).
  // useExternalLink: the main button is not WhatsApp (brand colour). showFab: false only when nothing usable exists.
  const { waUrl, primaryCtaHref, useExternalLink, showFab } = contactLinks({
    phone, callPhone: cardPractical.phone || phone, whatsapp: ai_content.contact?.whatsapp, email: ctaEmail,
    externalLink, ctaType: ai_content.contact?.cta_type, pageGoal: page.page_goal, waMessage,
  });
  // README part 163: the floating button shows what it does: a phone for a call, an envelope for mail, the
  // "opens a link" arrow only for a real link (a phone page used to show the link arrow).
  const fabIcon = (size: number) =>
    primaryCtaHref.startsWith('tel:') ? <Phone size={size} />
    : primaryCtaHref.startsWith('mailto:') ? <Mail size={size} />
    : <ExternalLinkIcon size={size} />;

  // Minimal v1 CTA-click analytics (see migrations/019_page_analytics.sql).
  // Fire-and-forget alongside the CTA's own href navigation (`target="_blank"`,
  // so nothing here needs to block/await/preventDefault it) — never counted
  // for the owner's own edit-mode clicks, same reasoning as the view tracker.
  //
  // Every CTA click is logged as a lead_event (migration 026; the server also bumps
  // the page's cta_click_count) via sendBeacon, so it survives the navigation and
  // never delays opening WhatsApp / the dialer / the mail app:
  //   wa.me → whatsapp · tel: → call · mailto: → email · anything else → link
  // Duplicates are suppressed HERE, per visitor (sessionStorage, per page + type,
  // 5 minutes) — the server deliberately stores every click it receives. Storage
  // access is wrapped in try/catch; when it is blocked the event is sent normally.
  const EVENT_DEDUPE_MS = 5 * 60 * 1000;
  function shouldSendEvent(slug: string, type: string): boolean {
    try {
      const key = `pagey_ev_${slug}_${type}`;
      const last = Number(window.sessionStorage.getItem(key) ?? 0);
      if (last && Date.now() - last < EVENT_DEDUPE_MS) return false;
      window.sessionStorage.setItem(key, String(Date.now()));
    } catch { /* storage blocked — send normally */ }
    return true;
  }

  function sendLeadEvent(slug: string, type: 'whatsapp' | 'call' | 'email' | 'link') {
    if (!shouldSendEvent(slug, type)) return;
    const url = `/api/landing/${slug}/event`;
    const body = JSON.stringify({ event_type: type, source_url: window.location.href, referrer: document.referrer || null });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(url, new Blob([body], { type: 'application/json' }))) return;
    } catch { /* fall through to fetch */ }
    fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
  }

  // Never counted for the owner's own edit-mode clicks, same reasoning as the view tracker.
  function handleCtaClick(href: string = primaryCtaHref) {
    if (canEdit) return;
    if (!page || !page.slug || page.status !== 'published') return;
    const slug = page.slug;
    if (href.startsWith('https://wa.me/')) sendLeadEvent(slug, 'whatsapp');
    else if (href.startsWith('tel:')) sendLeadEvent(slug, 'call');
    else if (href.startsWith('mailto:')) sendLeadEvent(slug, 'email');
    else sendLeadEvent(slug, 'link');
  }

  const btnR = vibe === 'luxury' ? '2px' : vibe === 'tech' ? '8px' : '14px';

  const divider = <div className="w-12 h-1 mx-auto mt-3" style={{ backgroundImage: `linear-gradient(to right, ${primary}, ${accent})`, borderRadius: '4px' }} />;

  // Small uppercase eyebrow label above a section heading — adds a step of
  // typographic hierarchy (kicker → heading → divider) matching the pattern
  // already used in the bento services block, applied consistently across
  // the other content sections for a more polished, editorial feel.
  function sectionKicker(label: string) {
    return (
      <p className="text-xs font-black tracking-[0.25em] uppercase mb-3" style={{ color: primary }}>
        {label}
      </p>
    );
  }

  // The icon says what the button really does (after the cascade, README part 166), not only what was chosen.
  const ctaIcon =
    primaryCtaHref.startsWith('https://wa.me/') ? <WhatsAppIcon size={20} />
    : primaryCtaHref.startsWith('mailto:') ? <Mail size={20} />
    : primaryCtaHref.startsWith('tel:') ? <Phone size={20} />
    : <ExternalLinkIcon size={20} />;

  function ghostCta(extra?: React.CSSProperties) {
    return (
      <a href={primaryCtaHref} target="_blank" rel="noopener noreferrer" onClick={() => handleCtaClick()}
        className="inline-flex items-center gap-2.5 px-7 py-3.5 font-bold shadow-lg transition active:scale-95"
        style={{ borderRadius: btnR, background: onPrimary === '#ffffff' ? 'rgba(255,255,255,0.15)' : 'rgba(0,0,0,0.08)', border: `2px solid ${onPrimary === '#ffffff' ? 'rgba(255,255,255,0.45)' : 'rgba(0,0,0,0.2)'}`, color: onPrimary, ...extra }}>
        {ctaIcon}{ctaText}
      </a>
    );
  }

  function solidCta(extra?: React.CSSProperties) {
    return (
      <a href={primaryCtaHref} target="_blank" rel="noopener noreferrer" onClick={() => handleCtaClick()}
        className="inline-flex items-center gap-2.5 px-7 py-3.5 font-bold shadow-lg transition active:scale-95"
        style={{ borderRadius: btnR, backgroundColor: primary, color: textOnColor(primary), ...extra }}>
        {ctaIcon}{ctaText}
      </a>
    );
  }

  function serviceCards(svcImages: string[] = []) {
    return services.map((s, i) => (
      <motion.div key={s.id} variants={V.classic.item}
        className={`group ${theme.cardRadius} ${cardGlass} flex flex-col overflow-hidden transition-[translate,box-shadow] duration-300 hover:-translate-y-2 hover:shadow-2xl`}
        style={techCard}>
        <EditableImage collapseEmpty src={svcImages[i]} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
          className="w-full h-56 md:h-64" style={imgTreatmentStyle} isEditingMode={isEditingMode} canEdit={!!canEdit}
          onEditClick={() => openImageModal(`service_${i}`)} />
        <div className="flex flex-col gap-3 p-6 pt-4">
          <div className={`w-11 h-11 ${theme.badgeRadius} flex items-center justify-center text-lg font-bold transition-transform duration-300 group-hover:scale-110 group-hover:rotate-6`}
            style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})`, color: '#fff' }}>
            {s.id}
          </div>
          <EditableText as="h3" className="font-bold text-slate-800"
            value={getEdit(`services.${i}.title`, s.title)}
            onCommit={(v) => setEdit(`services.${i}.title`, v)}
            isEditing={isEditingMode} />
          <EditableText as="p" className="text-sm leading-relaxed" style={{ color: clrMuted }}
            value={getEdit(`services.${i}.description`, s.description)}
            onCommit={(v) => setEdit(`services.${i}.description`, v)}
            isEditing={isEditingMode} />
        </div>
      </motion.div>
    ));
  }

  // ══════════════════════════════════════════════════════════════════════════
  // LAYOUT 1 — BENTO
  // ══════════════════════════════════════════════════════════════════════════

  function renderBento() {
    return (
      <>
      <motion.div className={`${layoutPt} p-3 sm:p-4 flex flex-col gap-3`}
        variants={V.bento.container} initial="hidden" animate="visible">

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Cell A: hero copy — 2 cols wide */}
          <motion.div variants={V.bento.cell}
            className="md:col-span-2 rounded-2xl p-8 sm:p-10 flex flex-col justify-center gap-4 min-h-64"
            style={{ background: heroBg, color: onPrimary }}>
            <div className="flex items-center gap-3">
              {logo_url && <img src={logo_url} alt={business_name} className="h-9 w-9 rounded-xl object-contain" style={{ background: 'rgba(255,255,255,0.2)', padding: '4px' }} />}
              <span className="text-xs font-semibold tracking-[0.2em] uppercase opacity-70"><Bidi text={business_name} /></span>
            </div>
            <EditableText as="h1" className="text-3xl sm:text-4xl font-extrabold leading-tight tracking-tight"
              value={getEdit('hero.title', ai_content.hero?.title ?? business_name)}
              onCommit={(v) => setEdit('hero.title', v)}
              isEditing={isEditingMode} />
            {(heroTagline || isEditingMode) && (
              <EditableText as="p" className="text-base leading-relaxed opacity-85 max-w-md"
                value={getEdit('hero.subtitle', heroTagline ?? '')}
                onCommit={(v) => setEdit('hero.subtitle', v)}
                isEditing={isEditingMode} />
            )}
            {ghostCta()}
          </motion.div>

          {/* Cell B: hero image — spans 2 rows */}
          <motion.div variants={V.bento.cell} className="md:row-span-2 rounded-2xl overflow-hidden min-h-56">
            <EditableImage src={heroImageUrl} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
              className="w-full h-full min-h-56" isEditingMode={isEditingMode} canEdit={!!canEdit}
              onEditClick={() => openImageModal('hero')} />
          </motion.div>

          {/* Cell C: about text */}
          <motion.div variants={V.bento.cell} className="rounded-2xl p-6 flex flex-col justify-center gap-2"
            style={sectionBg ?? { backgroundColor: '#f8fafc' }}>
            <EditableText as="h2" className="font-bold" style={{ color: clrHead }}
              value={getEdit('about.heading', ai_content.about?.heading ?? 'קצת עלינו')}
              onCommit={(v) => setEdit('about.heading', v)}
              isEditing={isEditingMode} />
            <div className="w-8 h-0.5 rounded" style={{ backgroundImage: `linear-gradient(to right, ${primary}, ${accent})` }} />
            <EditableText as="p" style={{ color: clrBody, display: isEditingMode ? undefined : '-webkit-box', WebkitLineClamp: isEditingMode ? undefined : 5, WebkitBoxOrient: isEditingMode ? undefined : 'vertical', overflow: isEditingMode ? undefined : 'hidden', fontSize: '0.875rem', lineHeight: '1.625' } as React.CSSProperties}
              value={getEdit('about.content', ai_content.about?.content ?? '')}
              onCommit={(v) => setEdit('about.content', v)}
              isEditing={isEditingMode} />
          </motion.div>

          {/* Cell D: images[1] circle (legacy) or branded accent */}
          <motion.div variants={V.bento.cell} className="rounded-2xl min-h-40 flex items-center justify-center p-4"
            style={{ backgroundImage: `linear-gradient(135deg, ${primary}10, ${accent}18)` }}>
            {legacyImages[1] && (
              <img src={legacyImages[1]} alt={business_name} className="w-40 h-40 rounded-full object-cover shadow-xl" />
            )}
          </motion.div>
        </div>

        {/* Services row */}
        {services.length > 0 && (
          <motion.div variants={V.bento.cell} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {services.map((s, i) => (
              <div key={s.id} className={`${theme.cardRadius} bg-white/80 md:backdrop-blur-sm border border-white/60 shadow-md flex flex-col overflow-hidden transition-[translate,box-shadow] duration-300 hover:-translate-y-1.5 hover:shadow-xl`} style={techCard}>
                <EditableImage collapseEmpty src={isAiFormat ? iconUrls[i] : legacyImages[i + 2]}
                  primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
                  className="w-full h-48" isEditingMode={isEditingMode} canEdit={!!canEdit}
                  onEditClick={() => openImageModal(`service_${i}`)} />
                <div className="flex flex-col gap-2 p-5">
                  <div className={`w-8 h-8 ${theme.badgeRadius} flex items-center justify-center text-sm font-bold`}
                    style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})`, color: '#fff' }}>
                    {i + 1}
                  </div>
                  <EditableText as="h3" className="font-bold text-slate-800 text-sm"
                    value={getEdit(`services.${i}.title`, s.title)}
                    onCommit={(v) => setEdit(`services.${i}.title`, v)}
                    isEditing={isEditingMode} />
                  <EditableText as="p" className="text-xs leading-relaxed" style={{ color: clrMuted }}
                    value={getEdit(`services.${i}.description`, s.description)}
                    onCommit={(v) => setEdit(`services.${i}.description`, v)}
                    isEditing={isEditingMode} />
                </div>
              </div>
            ))}
          </motion.div>
        )}
      </motion.div>
      {renderExtendedSections()}
    </>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // LAYOUT 2 — EDITORIAL
  // ══════════════════════════════════════════════════════════════════════════

  function renderEditorial() {
    return (
      <div className={layoutPt}>
        {/* Hero: copy 2/5 + image 3/5 */}
        <section className="grid grid-cols-1 lg:grid-cols-5 min-h-[90vh]">
          <motion.div className="lg:col-span-2 flex flex-col justify-center px-8 sm:px-14 py-20 bg-white order-last lg:order-first"
            variants={V.editorial.title} initial="hidden" animate="visible">
            {logo_url && (
              <img src={logo_url} alt={business_name} className="h-12 w-12 object-contain mb-8"
                style={{ borderRadius: vibe === 'luxury' ? '2px' : '10px', filter: 'drop-shadow(0 2px 8px rgba(0,0,0,0.12))' }} />
            )}
            <p className="text-xs font-black tracking-[0.3em] uppercase mb-4" style={{ color: primary }}><Bidi text={business_name} /></p>
            <EditableText as="h1" className="text-5xl sm:text-6xl font-black leading-[1.05] tracking-tight mb-6 text-slate-900"
              value={getEdit('hero.title', ai_content.hero?.title ?? business_name)}
              onCommit={(v) => setEdit('hero.title', v)}
              isEditing={isEditingMode} />
            {(heroTagline || isEditingMode) && (
              <EditableText as="p" className="text-lg text-slate-500 leading-relaxed mb-8 max-w-sm"
                value={getEdit('hero.subtitle', heroTagline ?? '')}
                onCommit={(v) => setEdit('hero.subtitle', v)}
                isEditing={isEditingMode} />
            )}
            {solidCta()}
          </motion.div>

          <motion.div className="lg:col-span-3 relative min-h-72 lg:min-h-0"
            variants={V.editorial.image} initial="hidden" animate="visible">
            <EditableImage src={heroImageUrl} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
              className="absolute inset-0 w-full h-full" isEditingMode={isEditingMode} canEdit={!!canEdit}
              onEditClick={() => openImageModal('hero')} />
            <div className="absolute top-0 bottom-0 left-0 w-1.5 z-10" style={{ backgroundColor: primary }} />
          </motion.div>
        </section>

        {/* About: large centred paragraph + circle image */}
        {(ai_content.about?.content || isEditingMode) && (
          <motion.section className="px-6 py-24 max-w-3xl mx-auto text-center"
            variants={V.editorial.body} initial="hidden" whileInView="visible" {...VIEW}>
            <EditableText as="p" className="text-xs font-black tracking-[0.3em] uppercase mb-3" style={{ color: accent }}
              value={getEdit('about.heading', ai_content.about?.heading ?? 'קצת עלינו')}
              onCommit={(v) => setEdit('about.heading', v)}
              isEditing={isEditingMode} />
            <div className="w-10 h-px mx-auto mb-8" style={{ backgroundColor: accent }} />
            <EditableText as="p" className="text-2xl sm:text-3xl font-medium text-slate-800 leading-[1.55]"
              value={getEdit('about.content', ai_content.about?.content ?? '')}
              onCommit={(v) => setEdit('about.content', v)}
              isEditing={isEditingMode} />
            {legacyImages[1] && (
              <div className="mt-12">
                <img src={legacyImages[1]} alt={business_name} className="w-64 h-64 rounded-full object-cover mx-auto shadow-xl" />
              </div>
            )}
          </motion.section>
        )}

        {/* Services: numbered editorial list with optional icon images */}
        {services.length > 0 && (
          <motion.section className="px-6 py-20" style={sectionBg ?? { backgroundColor: '#fafafa' }}
            variants={V.editorial.body} initial="hidden" whileInView="visible" {...VIEW}>
            <div className="max-w-4xl mx-auto">
              <p className="text-xs font-black tracking-[0.3em] uppercase text-center mb-12" style={{ color: primary }}>
                השירותים שלנו
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-8 items-stretch">
                {services.map((s, i) => {
                  const img = isAiFormat ? iconUrls[i] : legacyImages[i + 2];
                  return (
                    <motion.div key={s.id}
                      initial={{ opacity: 0, y: 40 }}
                      whileInView={{ opacity: 1, y: 0 }}
                      viewport={{ once: true, margin: '-80px' }}
                      transition={{ duration: 0.6, delay: i * 0.14, ease: EASE_SMOOTH }}
                      className={`h-full flex flex-col gap-3 ${theme.cardRadius} overflow-hidden bg-white/80 md:backdrop-blur-sm border border-white/60 shadow-md transition-[translate,box-shadow] duration-300 hover:-translate-y-2 hover:shadow-2xl`}>
                      <EditableImage collapseEmpty src={img} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
                        className="w-full h-56 md:h-64"
                        isEditingMode={isEditingMode} canEdit={!!canEdit}
                        onEditClick={() => openImageModal(`service_${i}`)} />
                      <div className="flex flex-col gap-3 p-5">
                        <span className="font-black tabular-nums text-5xl" style={{ color: `${primary}22` }}>
                          {String(i + 1).padStart(2, '0')}
                        </span>
                        <div className="w-8 h-px" style={{ backgroundColor: primary }} />
                        <EditableText as="h3" className="font-bold text-slate-800"
                          value={getEdit(`services.${i}.title`, s.title)}
                          onCommit={(v) => setEdit(`services.${i}.title`, v)}
                          isEditing={isEditingMode} />
                        <EditableText as="p" className="text-sm leading-relaxed text-slate-500"
                          value={getEdit(`services.${i}.description`, s.description)}
                          onCommit={(v) => setEdit(`services.${i}.description`, v)}
                          isEditing={isEditingMode} />
                      </div>
                    </motion.div>
                  );
                })}
              </div>
            </div>
          </motion.section>
        )}
        {renderExtendedSections()}
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // LAYOUT 3 — SPLIT
  // ══════════════════════════════════════════════════════════════════════════

  function renderSplit() {
    return (
      <div className={layoutPt}>
        {/* Hero: image left / text right */}
        <section className="grid grid-cols-1 lg:grid-cols-2 min-h-[85vh] overflow-hidden">
          <motion.div className="relative min-h-72 lg:min-h-0"
            variants={V.split.left} initial="hidden" animate="visible">
            <EditableImage src={heroImageUrl} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
              className="absolute inset-0 w-full h-full" isEditingMode={isEditingMode} canEdit={!!canEdit}
              onEditClick={() => openImageModal('hero')} />
          </motion.div>

          <motion.div className="flex flex-col justify-center gap-5 px-8 sm:px-14 py-16 order-first lg:order-last"
            style={{ background: heroBg, color: onPrimary }}
            variants={V.split.right} initial="hidden" animate="visible">
            {logo_url && (
              <img src={logo_url} alt={business_name} className="h-14 w-14 object-contain self-end"
                style={{ borderRadius: '10px', background: 'rgba(255,255,255,0.2)', padding: '6px' }} />
            )}
            <p className="text-xs font-semibold tracking-[0.2em] uppercase opacity-70"><Bidi text={business_name} /></p>
            <EditableText as="h1" className="text-4xl sm:text-5xl font-extrabold leading-tight tracking-tight"
              value={getEdit('hero.title', ai_content.hero?.title ?? business_name)}
              onCommit={(v) => setEdit('hero.title', v)}
              isEditing={isEditingMode} />
            {(heroTagline || isEditingMode) && (
              <EditableText as="p" className="text-lg leading-relaxed opacity-85 max-w-sm"
                value={getEdit('hero.subtitle', heroTagline ?? '')}
                onCommit={(v) => setEdit('hero.subtitle', v)}
                isEditing={isEditingMode} />
            )}
            {ghostCta()}
          </motion.div>
        </section>

        {/* About: floats over hero with slight overlap */}
        {(ai_content.about?.content || isEditingMode) && (
          <section className="grid grid-cols-1 lg:grid-cols-2 overflow-hidden relative z-10 -mt-12 rounded-t-2xl" style={sectionBg}>
            <motion.div className="flex flex-col justify-center gap-4 px-8 sm:px-14 py-16"
              variants={V.split.right} initial="hidden" whileInView="visible" {...VIEW}>
              <EditableText as="h2" className="text-2xl font-bold" style={{ color: clrHead }}
                value={getEdit('about.heading', ai_content.about?.heading ?? 'קצת עלינו')}
                onCommit={(v) => setEdit('about.heading', v)}
                isEditing={isEditingMode} />
              <div className="w-10 h-1 rounded" style={{ backgroundImage: `linear-gradient(to right, ${primary}, ${accent})` }} />
              <EditableText as="p" className="text-lg leading-relaxed" style={{ color: clrBody }}
                value={getEdit('about.content', ai_content.about?.content ?? '')}
                onCommit={(v) => setEdit('about.content', v)}
                isEditing={isEditingMode} />
            </motion.div>

            <motion.div className="relative min-h-64 lg:min-h-0"
              variants={V.split.left} initial="hidden" whileInView="visible" {...VIEW}>
              {legacyImages[1]
                ? <ImgCell src={legacyImages[1]} alt={business_name} className="absolute inset-0 w-full h-full" />
                : <div className="absolute inset-0"
                    style={{ backgroundImage: `linear-gradient(135deg, ${primary}15, ${accent}20)` }} />
              }
            </motion.div>
          </section>
        )}

        {/* Services */}
        {services.length > 0 && (
          <motion.section className={`${theme.fallbackBg} px-6 py-16`} style={sectionBgAlt}
            variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
            <div className="max-w-4xl mx-auto">
              <motion.div variants={V.classic.item} className="text-center mb-12">
                <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>השירותים שלנו</h2>
                {divider}
              </motion.div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                {serviceCards(
                  isAiFormat ? iconUrls : legacyImages.slice(2, 5),
                )}
              </div>
            </div>
          </motion.section>
        )}
        {renderExtendedSections()}
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // LAYOUT 4 — CLASSIC
  // ══════════════════════════════════════════════════════════════════════════

  function renderClassic() {
    return (
      <div className={layoutPt}>
        {/* Hero: full-bleed image with dark overlay, or gradient fallback */}
        <motion.section className="relative flex flex-col items-center justify-center text-center px-6 min-h-[85vh] overflow-hidden"
          variants={V.classic.container} initial="hidden" animate="visible">
          {heroImageUrl || (isEditingMode && !!canEdit)
            ? <EditableImage src={heroImageUrl} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
                className="absolute inset-0 w-full h-full" darken={!!heroImageUrl}
                isEditingMode={isEditingMode} canEdit={!!canEdit}
                onEditClick={() => openImageModal('hero')} />
            : <div className="absolute inset-0" style={{ background: heroBg }} />
          }
          <div className="absolute inset-0 pointer-events-none"
            style={{ background: 'radial-gradient(ellipse at 50% 0%, rgba(255,255,255,0.08) 0%, transparent 60%)' }} />

          <motion.div variants={V.classic.item} className="relative z-10 flex flex-col items-center gap-5 max-w-xl mx-auto py-20"
            style={{ color: heroImageUrl ? '#ffffff' : onPrimary }}>
            {logo_url && (
              <img src={logo_url} alt={business_name} className="h-24 w-24 object-contain shadow-xl"
                style={{ borderRadius: vibe === 'luxury' ? '4px' : '16px', background: 'rgba(255,255,255,0.2)', padding: '8px' }} />
            )}
            <p className="text-xs font-semibold tracking-[0.2em] uppercase opacity-70"><Bidi text={business_name} /></p>
            <EditableText as="h1" className="text-4xl sm:text-5xl font-extrabold leading-tight tracking-tight drop-shadow-lg"
              value={getEdit('hero.title', ai_content.hero?.title ?? business_name)}
              onCommit={(v) => setEdit('hero.title', v)}
              isEditing={isEditingMode} />
            {(heroTagline || isEditingMode) && (
              <EditableText as="p" className="text-lg sm:text-xl leading-relaxed max-w-sm opacity-85 drop-shadow"
                value={getEdit('hero.subtitle', heroTagline ?? '')}
                onCommit={(v) => setEdit('hero.subtitle', v)}
                isEditing={isEditingMode} />
            )}
            {heroImageUrl
              ? ghostCta({ color: '#ffffff', background: 'rgba(255,255,255,0.15)', border: '2px solid rgba(255,255,255,0.45)' })
              : ghostCta()
            }
          </motion.div>
        </motion.section>

        {/* About — floats over hero with negative margin + rounded top */}
        {(ai_content.about?.content || isEditingMode) && (
          <motion.section className={`${theme.fallbackBg} relative z-10 -mt-16 rounded-t-3xl px-6 pt-24 pb-16`} style={sectionBg}
            variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
            <motion.div variants={V.classic.item} className="max-w-2xl mx-auto text-center">
              <EditableText as="h2" className="text-2xl font-bold mb-1" style={{ color: clrHead }}
                value={getEdit('about.heading', ai_content.about?.heading ?? 'קצת עלינו')}
                onCommit={(v) => setEdit('about.heading', v)}
                isEditing={isEditingMode} />
              {divider}
              <EditableText as="p" className="leading-relaxed text-lg mt-6" style={{ color: clrBody }}
                value={getEdit('about.content', ai_content.about?.content ?? '')}
                onCommit={(v) => setEdit('about.content', v)}
                isEditing={isEditingMode} />
              {legacyImages[1] && (
                <div className="mt-10">
                  <img src={legacyImages[1]} alt={business_name} className="w-64 h-64 rounded-full object-cover mx-auto shadow-xl" />
                </div>
              )}
            </motion.div>
          </motion.section>
        )}

        {/* Services */}
        {services.length > 0 && (
          <motion.section className={`${theme.fallbackBg} px-6 py-16`} style={sectionBgAlt}
            variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
            <div className="max-w-4xl mx-auto">
              <motion.div variants={V.classic.item} className="text-center mb-14">
                <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>השירותים שלנו</h2>
                {divider}
              </motion.div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
                {serviceCards(
                  isAiFormat ? iconUrls : legacyImages.slice(2, 5),
                )}
              </div>
            </div>
          </motion.section>
        )}
        {renderExtendedSections()}
      </div>
    );
  }

  // ══════════════════════════════════════════════════════════════════════════
  // SHARED LONG-FORM SECTIONS
  // ══════════════════════════════════════════════════════════════════════════

  function renderBenefits() {
    const benefits = ai_content.benefits ?? [];
    if (!benefits.length) return null;
    return (
      <section className="relative overflow-hidden px-6 py-20" style={sectionBg ?? { backgroundColor: '#f8fafc' }}>
        {/* Ambient glow orbs */}
        <div className="absolute -top-40 -right-24 w-[480px] h-[480px] rounded-full blur-3xl opacity-20 pointer-events-none"
          style={{ backgroundColor: primary }} />
        <div className="absolute -bottom-40 -left-24 w-[400px] h-[400px] rounded-full blur-3xl opacity-15 pointer-events-none"
          style={{ backgroundColor: secondary }} />

        <div className="relative max-w-4xl mx-auto">
          <motion.div className="text-center mb-14"
            initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.6, ease: EASE_SMOOTH }}>
            {sectionKicker(ai_content.benefits_kicker || 'היתרונות שלנו')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.benefits_heading || 'למה לבחור בנו'}</h2>
            {divider}
          </motion.div>

          {/* Asymmetric grid: first card is full-width horizontal feature card */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            {benefits.map((b, i) => (
              <motion.div key={i}
                initial={{ opacity: 0, y: 28, scale: 0.97 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true, margin: '-80px' }}
                transition={{ duration: 0.55, delay: i * 0.1, ease: EASE_EXPO }}
                className={`
                  ${i === 0 ? 'sm:col-span-2 flex-row items-start' : 'flex-col'}
                  flex gap-5 p-6 ${theme.cardRadius}
                  bg-white/80 md:backdrop-blur-md border border-white/60 shadow-lg
                  hover:-translate-y-1.5 hover:shadow-2xl transition-[translate,box-shadow] duration-300
                `}
                style={techCard}>
                <div className={`${i === 0 ? 'w-14 h-14 rounded-2xl' : 'w-10 h-10 rounded-xl'} flex-shrink-0 flex items-center justify-center mt-0.5`}
                  style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})` }}>
                  <Check size={i === 0 ? 22 : 18} color="#fff" />
                </div>
                <div className="flex flex-col gap-1.5 min-w-0">
                  <EditableText as="h3" className={`font-bold text-slate-800 leading-tight ${i === 0 ? 'text-lg' : ''}`}
                    value={getEdit(`benefits.${i}.title`, b.title)}
                    onCommit={(v) => setEdit(`benefits.${i}.title`, v)}
                    isEditing={isEditingMode} />
                  <EditableText as="p" className="text-sm leading-relaxed" style={{ color: clrMuted }}
                    value={getEdit(`benefits.${i}.description`, b.description)}
                    onCommit={(v) => setEdit(`benefits.${i}.description`, v)}
                    isEditing={isEditingMode} />
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  function renderProcessBlock(isAlt: boolean) {
    const steps = ai_content.process_steps ?? [];
    if (!steps.length) return null;
    if (designV2) return renderProcessCardsV2(isAlt);
    const variant = resolveProcessVariant(steps.length);
    if (variant === 'timeline') return renderProcessTimelineBlock(isAlt);
    return renderProcessHorizontalBlock(isAlt);
  }

  function renderProcessHorizontalBlock(isAlt: boolean) {
    const steps = ai_content.process_steps ?? [];
    if (!steps.length) return null;
    const bg = isAlt ? sectionBgAlt : sectionBg;
    return (
      <section className="relative overflow-hidden px-6 py-20" style={bg ?? { backgroundColor: '#ffffff' }}>
        {/* Ambient glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[600px] h-[300px] rounded-full blur-3xl opacity-10 pointer-events-none"
          style={{ backgroundColor: primary }} />

        <div className="relative max-w-4xl mx-auto">
          <motion.div className="text-center mb-16"
            initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.6, ease: EASE_SMOOTH }}>
            {sectionKicker(ai_content.process_kicker || 'התהליך שלנו')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.process_heading || 'איך זה עובד'}</h2>
            {divider}
          </motion.div>

          <div className="relative">
            {steps.length > 1 && (
              <div className="hidden sm:block absolute top-7 left-1/6 right-1/6 h-px pointer-events-none"
                style={{ backgroundImage: `linear-gradient(to right, ${accent}50, ${primary}70, ${accent}50)` }} />
            )}
            <div className="relative z-10 flex flex-col sm:flex-row gap-10 sm:gap-0 items-start justify-around">
              {steps.map((step, i) => (
                <motion.div key={step.step_number ?? i}
                  initial={{ opacity: 0, y: 32 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '-80px' }}
                  transition={{ duration: 0.55, delay: i * 0.14, ease: EASE_EXPO }}
                  className="flex flex-col items-center text-center gap-3 flex-1 px-4">
                  <div className="w-16 h-16 rounded-full flex items-center justify-center text-xl font-black shadow-xl ring-4 ring-white transition-transform duration-300 hover:scale-110"
                    style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})`, color: '#fff' }}>
                    {step.step_number ?? i + 1}
                  </div>
                  <EditableText as="h3" className="font-bold text-slate-800"
                    value={getEdit(`process_steps.${i}.title`, step.title)}
                    onCommit={(v) => setEdit(`process_steps.${i}.title`, v)}
                    isEditing={isEditingMode} />
                  <EditableText as="p" className="text-sm text-slate-500 leading-relaxed max-w-[200px]"
                    value={getEdit(`process_steps.${i}.description`, step.description)}
                    onCommit={(v) => setEdit(`process_steps.${i}.description`, v)}
                    isEditing={isEditingMode} />
                </motion.div>
              ))}
            </div>
          </div>
        </div>
      </section>
    );
  }

  function renderTestimonials() {
    const isPlaceholder = (quote: string) => quote.includes('הכנס כאן') || quote.includes('ציטוט אמיתי');
    // Real visitors must never see the unfilled-placeholder quote the AI ships
    // when the owner hasn't provided a real testimonial yet — only the owner,
    // in edit mode, gets the "add a real quote" prompt card for it.
    const testimonials = canEdit
      ? (ai_content.testimonials ?? [])
      : (ai_content.testimonials ?? []).filter((t) => !isPlaceholder(t.quote));
    if (!testimonials.length) return null;
    const variant = resolveTestimonialsVariant(testimonials.length);
    if (variant === 'spotlight') return renderTestimonialsSpotlightBlock(testimonials);
    return renderTestimonialsGridBlock(testimonials);
  }

  function renderTestimonialsGridBlock(testimonials: NonNullable<typeof ai_content.testimonials>) {
    const isPlaceholder = (quote: string) => quote.includes('הכנס כאן') || quote.includes('ציטוט אמיתי');
    return (
      <section className="relative overflow-hidden px-6 py-20"
        style={sectionBgAlt ?? { backgroundColor: '#f8fafc' }}>
        {/* Ambient glow */}
        <div className="absolute -top-32 -left-32 w-[450px] h-[450px] rounded-full blur-3xl opacity-15 pointer-events-none"
          style={{ backgroundColor: accent }} />
        <div className="absolute -bottom-32 -right-32 w-[380px] h-[380px] rounded-full blur-3xl opacity-12 pointer-events-none"
          style={{ backgroundColor: primary }} />

        <div className="relative max-w-3xl mx-auto">
          <motion.div className="text-center mb-14"
            initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.6, ease: EASE_SMOOTH }}>
            {sectionKicker(ai_content.testimonials_kicker || 'לקוחות מספרים')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.testimonials_heading || 'מה לקוחות אומרים'}</h2>
            {divider}
          </motion.div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            {testimonials.map((t, i) => {
              const isPholder = isPlaceholder(t.quote);
              return (
                <motion.div key={i}
                  initial={{ opacity: 0, y: 24, scale: 0.97 }}
                  whileInView={{ opacity: 1, y: 0, scale: 1 }}
                  viewport={{ once: true, margin: '-80px' }}
                  transition={{ duration: 0.5, delay: i * 0.1, ease: EASE_EXPO }}
                  className={`relative flex flex-col gap-3 rounded-2xl p-6 transition-[translate,box-shadow] duration-300 hover:-translate-y-1.5 ${
                    isPholder
                      ? 'border-2 border-dashed border-amber-300 bg-amber-50'
                      : 'bg-white/80 md:backdrop-blur-md border border-white/60 shadow-lg hover:shadow-2xl'
                  }`}>
                  {isPholder && canEdit && (
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-100 rounded-lg px-2.5 py-1.5 self-start">
                      <Pencil size={11} />הוסף ציטוט אמיתי
                    </div>
                  )}
                  <div className="text-5xl leading-none font-black" style={{ color: `${primary}30` }}>"</div>
                  <EditableText as="p" className={`text-sm leading-relaxed flex-1 ${isPholder ? 'text-amber-700 italic' : 'text-slate-600'}`}
                    value={getEdit(`testimonials.${i}.quote`, t.quote)}
                    onCommit={(v) => setEdit(`testimonials.${i}.quote`, v)}
                    isEditing={isEditingMode} />
                  <div className="border-t border-slate-100 pt-3 flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
                      style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})`, color: '#fff' }}>
                      {t.author.charAt(0)}
                    </div>
                    <div>
                      <EditableText as="p" className="font-bold text-slate-800 text-sm leading-tight"
                        value={getEdit(`testimonials.${i}.author`, t.author)}
                        onCommit={(v) => setEdit(`testimonials.${i}.author`, v)}
                        isEditing={isEditingMode} />
                      <EditableText as="p" className="text-xs text-slate-400"
                        value={getEdit(`testimonials.${i}.role`, t.role)}
                        onCommit={(v) => setEdit(`testimonials.${i}.role`, v)}
                        isEditing={isEditingMode} />
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>
    );
  }

  // Single large pull-quote — a genuine structural alternative to the card
  // grid above (resolveTestimonialsVariant picks this for a lone testimonial
  // or a luxury vibe, where one confident quote reads better than a grid).
  // The featured quote is chosen deterministically via the shared per-page
  // hash rather than always the first, and any remaining testimonials are
  // listed underneath as compact rows so no real content is dropped.
  function renderTestimonialsSpotlightBlock(testimonials: NonNullable<typeof ai_content.testimonials>) {
    const isPlaceholder = (quote: string) => quote.includes('הכנס כאן') || quote.includes('ציטוט אמיתי');
    const featuredIdx = pageVariantSeed() % testimonials.length;
    const featured = testimonials[featuredIdx];
    const rest = testimonials.filter((_, i) => i !== featuredIdx);
    const featuredIsPholder = isPlaceholder(featured.quote);
    return (
      <section className="relative overflow-hidden px-6 py-24"
        style={sectionBgAlt ?? { backgroundColor: '#f8fafc' }}>
        <div className="absolute -top-32 -left-32 w-[450px] h-[450px] rounded-full blur-3xl opacity-15 pointer-events-none"
          style={{ backgroundColor: accent }} />
        <div className="absolute -bottom-32 -right-32 w-[380px] h-[380px] rounded-full blur-3xl opacity-12 pointer-events-none"
          style={{ backgroundColor: primary }} />

        <div className="relative max-w-2xl mx-auto">
          <motion.div className="text-center mb-12"
            initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.6, ease: EASE_SMOOTH }}>
            {sectionKicker(ai_content.testimonials_kicker || 'לקוחות מספרים')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.testimonials_heading || 'מה לקוחות אומרים'}</h2>
            {divider}
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 28, scale: 0.98 }} whileInView={{ opacity: 1, y: 0, scale: 1 }}
            viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.6, ease: EASE_EXPO }}
            className={`relative flex flex-col items-center text-center gap-6 rounded-3xl p-10 sm:p-14 ${
              featuredIsPholder
                ? 'border-2 border-dashed border-amber-300 bg-amber-50'
                : 'bg-white/80 md:backdrop-blur-md border border-white/60 shadow-xl'
            }`}>
            {featuredIsPholder && canEdit && (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 bg-amber-100 rounded-lg px-2.5 py-1.5">
                <Pencil size={11} />הוסף ציטוט אמיתי
              </div>
            )}
            <div className="text-7xl leading-none font-black" style={{ color: `${primary}30` }}>"</div>
            <EditableText as="p" className={`text-xl sm:text-2xl leading-relaxed font-medium max-w-xl ${featuredIsPholder ? 'text-amber-700 italic' : 'text-slate-700'}`}
              value={getEdit(`testimonials.${featuredIdx}.quote`, featured.quote)}
              onCommit={(v) => setEdit(`testimonials.${featuredIdx}.quote`, v)}
              isEditing={isEditingMode} />
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0"
                style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})`, color: '#fff' }}>
                {featured.author.charAt(0)}
              </div>
              <div className="text-right">
                <EditableText as="p" className="font-bold text-slate-800 text-sm leading-tight"
                  value={getEdit(`testimonials.${featuredIdx}.author`, featured.author)}
                  onCommit={(v) => setEdit(`testimonials.${featuredIdx}.author`, v)}
                  isEditing={isEditingMode} />
                <EditableText as="p" className="text-xs text-slate-400"
                  value={getEdit(`testimonials.${featuredIdx}.role`, featured.role)}
                  onCommit={(v) => setEdit(`testimonials.${featuredIdx}.role`, v)}
                  isEditing={isEditingMode} />
              </div>
            </div>
          </motion.div>

          {rest.length > 0 && (
            <div className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-4">
              {rest.map((t, i) => (
                <div key={i} className="flex items-center gap-3 rounded-xl bg-white/60 border border-white/60 px-4 py-3">
                  <div className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0"
                    style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})`, color: '#fff' }}>
                    {t.author.charAt(0)}
                  </div>
                  <p className="text-xs text-slate-500 leading-snug line-clamp-2">{t.quote}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }
  function renderFaq() {
    const faq = faqList;
    if (!faq.length && !faqEdit) return null;
    return (
      <motion.section className="px-6 py-16" style={sectionBg ?? { backgroundColor: '#f8fafc' }}
        variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
        <div className="max-w-2xl mx-auto">
          <motion.div variants={V.classic.item} className="text-center mb-12">
            {sectionKicker(ai_content.faq_kicker || 'עזרה ותשובות')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.faq_heading || 'שאלות נפוצות'}</h2>
            {divider}
          </motion.div>
          <div className="flex flex-col gap-2">
            {faq.map((item, i) => (
              <motion.div key={i} variants={V.classic.item}
                className={`${theme.cardRadius} overflow-hidden border border-slate-200 bg-white/90 md:backdrop-blur-sm transition-[translate,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-md`}>
                {isEditingMode ? (
                  <div className="p-5 flex flex-col gap-2">
                    <EditableText as="p" className="font-semibold text-slate-800 text-sm"
                      value={getEdit(`faq.${i}.question`, item.question)}
                      onCommit={(v) => setEdit(`faq.${i}.question`, v)}
                      isEditing={true} placeholder="כתבו כאן את השאלה" />
                    <EditableText as="p" className="text-sm text-slate-500 leading-relaxed"
                      value={getEdit(`faq.${i}.answer`, item.answer)}
                      onCommit={(v) => setEdit(`faq.${i}.answer`, v)}
                      isEditing={true} placeholder="וכאן את התשובה" />
                    {faqEdit && <FaqItemTools api={faqEdit} i={i} />}
                  </div>
                ) : (
                  <>
                    <button onClick={() => setOpenFaq(openFaq === i ? null : i)}
                      className="w-full flex items-center justify-between gap-4 px-5 py-4 text-right">
                      <span className="font-semibold text-slate-800 text-sm leading-snug">
                        {getEdit(`faq.${i}.question`, item.question)}
                      </span>
                      <ChevronDown size={18} className="flex-shrink-0 transition-transform duration-300"
                        style={{ color: primary, transform: openFaq === i ? 'rotate(180deg)' : 'rotate(0deg)' }} />
                    </button>
                    <AnimatePresence>
                      {openFaq === i && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: 'auto', opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.25, ease: 'easeInOut' }}
                          className="overflow-hidden">
                          <div className="px-5 pb-5 border-t border-slate-100">
                            <p className="text-sm text-slate-500 leading-relaxed pt-4">
                              {getEdit(`faq.${i}.answer`, item.answer)}
                            </p>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </>
                )}
              </motion.div>
            ))}
          </div>
          {faqEdit && <FaqListTools api={faqEdit} />}
        </div>
      </motion.section>
    );
  }

  // ── Visit us: address / hours / map ─────────────────────────────────────
  // Deliberately NOT part of the AI-driven block-composition engine below —
  // this is a fixed, always-appended trust section for local businesses
  // (bakeries, salons, clinics — the walk-in segment), independent of
  // layout_composition/hidden_sections/render-time variant logic (those are
  // out of scope here, see README part 16). Renders only what the business
  // actually provided (NO_FABRICATION_RULE): address text is shown verbatim,
  // business hours are free text copied verbatim (never parsed/reformatted),
  // and the map only appears when there is a real address to key it off of.
  // Hides entirely when neither field is present, same pattern as renderFaq.
  function renderVisitUsSection() {
    const address = ai_content.contact?.address;
    const hours = ai_content.contact?.business_hours;
    if (!address && !hours) return null;

    const mapSrc = address
      ? `https://www.google.com/maps?q=${encodeURIComponent(address)}&output=embed`
      : null;

    return (
      <motion.section className="px-6 py-16 bg-white"
        variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
        <div className="max-w-4xl mx-auto">
          <motion.div variants={V.classic.item} className="text-center mb-10">
            {sectionKicker('מידע לביקור')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>בואו לבקר אותנו</h2>
            {divider}
          </motion.div>
          <div className={`grid ${mapSrc ? 'md:grid-cols-2' : ''} gap-6 items-stretch`}>
            <motion.div variants={V.classic.item}
              className={`flex flex-col gap-5 justify-center ${theme.cardRadius} border border-slate-200 bg-slate-50/60 p-6 sm:p-8`}>
              {address && (
                <div className="flex items-start gap-3">
                  <MapPin size={20} className="flex-shrink-0 mt-0.5" style={{ color: primary }} />
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">כתובת</p>
                    <p className="text-slate-700 font-medium">{address}</p>
                  </div>
                </div>
              )}
              {hours && (
                <div className="flex items-start gap-3">
                  <Clock size={20} className="flex-shrink-0 mt-0.5" style={{ color: primary }} />
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-400 mb-1">שעות פעילות</p>
                    <p className="text-slate-700 font-medium whitespace-pre-line">{hours}</p>
                  </div>
                </div>
              )}
            </motion.div>
            {mapSrc && (
              <motion.div variants={V.classic.item}
                className={`overflow-hidden ${theme.cardRadius} border border-slate-200 shadow-sm min-h-[220px]`}>
                <iframe
                  src={mapSrc}
                  title={`מפה — ${business_name}`}
                  width="100%"
                  height="100%"
                  style={{ border: 0, minHeight: '260px', width: '100%' }}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                />
              </motion.div>
            )}
          </div>
        </div>
      </motion.section>
    );
  }

  function renderExtendedSections() {
    return (
      <>
        {renderBenefits()}
        {renderProcessHorizontalBlock(false)}
        {renderTestimonials()}
        {renderFaq()}
      </>
    );
  }

  // Legacy layout functions superseded by the composition engine
  void [renderBento, renderEditorial, renderSplit, renderClassic, renderExtendedSections];

  // ── Composition-driven layout engine ─────────────────────────────────────

  function getFallbackComposition(): string[] {
    const comp: string[] = [];
    if (structural === 'split' || structural === 'editorial') comp.push('hero_split');
    else comp.push('hero_center');
    if (structural === 'bento' || structural === 'editorial') comp.push('services_bento');
    else comp.push('services_grid');
    if (ai_content.benefits?.length) comp.push('benefits_list');
    if (ai_content.process_steps?.length) comp.push('process_horizontal');
    if (ai_content.testimonials?.length) comp.push('testimonials_grid');
    if (faqList.length || faqEdit) comp.push('faq_accordion');
    comp.push('cta_banner');
    return comp;
  }

  // ── Structural layout variance (orthogonal to the color "vibe" system) ────
  // The composition engine above picks WHICH blocks appear (hero_center vs.
  // hero_split, services_grid vs. services_bento) but every business ended up
  // rendering visually the same shape, just recolored — this is the actual
  // "generic template" complaint. These resolvers pick genuinely different
  // COMPOSITIONS at render time, driven by real signals (does a real hero
  // image exist, how many service/benefit items are there, which design_style
  // vibe was chosen) rather than by color alone. A stable per-page hash (not
  // Math.random) alternates the split-hero image side deterministically, so
  // pages don't all mirror each other identically but re-renders stay stable.

  function pageVariantSeed(): number {
    const s = `${page?.id || ''}::${business_name || ''}`;
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  }

  type HeroVariant = 'center' | 'split' | 'fullbleed';

  function resolveHeroVariant(): HeroVariant {
    // Never fake an image-heavy composition when there's no real hero image —
    // 'center' already degrades gracefully to a gradient background for this case.
    if (!heroImageUrl) return 'center';
    if (vibe === 'luxury') return 'fullbleed';  // editorial, immersive — full-bleed photography
    if (vibe === 'corporate') return 'center';  // minimal design_style — clean, no-clutter focused card
    return 'split';                             // warm/playful/tech — image beside copy
  }

  // v2 hero: used on the classic macro layout only, never in edit mode (the
  // editor needs the EditableImage slot of the legacy hero), never fullbleed.
  function heroV2On() {
    if (!designV2 || isEditingMode || structural !== 'classic') return false;
    const first = (ai_content.layout_composition ?? getFallbackComposition())[0];
    return (first === 'hero_center' || first === 'hero_split') && resolveHeroVariant() !== 'fullbleed';
  }

  function renderHeroV2Block() {
    const rm = !!reduceMotion;
    const up = (d: number) => rm ? {} : {
      initial: { opacity: 0, y: 28 }, animate: { opacity: 1, y: 0 },
      transition: { duration: 0.8, delay: d, ease: EASE_SMOOTH },
    };
    const dark = heroOnGradient === '#ffffff';
    return (
      <section className={`relative flex flex-col items-center justify-center text-center px-6 min-h-[92vh] overflow-hidden pb-28 ${layoutPt}`}
        style={{ background: heroBg, color: heroOnGradient }}>
        {heroImageUrl && (
          <motion.img src={heroImageUrl} alt="" aria-hidden
            className="absolute inset-x-0 -top-36 w-full h-[calc(100%+9rem)] object-cover pointer-events-none"
            style={{ opacity: 0.32, mixBlendMode: 'luminosity', y: rm ? 0 : heroImgY }}
            initial={rm ? false : { scale: 1.14 }} animate={{ scale: 1 }}
            transition={{ duration: 2.6, ease: EASE_SMOOTH }} />
        )}
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: 'radial-gradient(ellipse at 50% 0%, rgba(255,255,255,0.14) 0%, transparent 60%), linear-gradient(to bottom, transparent 55%, rgba(0,0,0,0.22))' }} />
        <div className="lando-blob absolute -top-24 -right-24 w-[420px] h-[420px] rounded-full blur-3xl opacity-30 pointer-events-none"
          style={{ backgroundColor: accent }} />
        <div className="lando-blob absolute -bottom-32 -left-24 w-[380px] h-[380px] rounded-full blur-3xl opacity-25 pointer-events-none"
          style={{ backgroundColor: secondary, animationDelay: '-9s' }} />
        <div className="absolute inset-0 opacity-[0.10] pointer-events-none"
          style={{ backgroundImage: 'radial-gradient(currentColor 1px, transparent 1px)', backgroundSize: '26px 26px' }} />

        <motion.div className="relative z-10 flex flex-col items-center gap-6 max-w-3xl mx-auto py-16"
          style={rm ? undefined : { y: heroTxtY, opacity: heroTxtOpacity }}>
          {logo_url && (
            <motion.img src={logo_url} alt={business_name} {...up(0.05)}
              className="h-20 w-20 object-contain shadow-xl"
              style={{ borderRadius: vibe === 'luxury' ? '4px' : '20px', background: 'rgba(255,255,255,0.22)', padding: '8px', backdropFilter: 'blur(6px)' }} />
          )}
          <motion.p {...up(0.12)} className="text-xs font-semibold tracking-[0.28em] uppercase opacity-75"><Bidi text={business_name} /></motion.p>
          <motion.div {...up(0.2)}>
            <AccentedHeroTitle
              className="text-5xl sm:text-6xl lg:text-7xl font-black leading-[1.05] tracking-tight drop-shadow-lg"
              value={getEdit('hero.title', ai_content.hero?.title ?? business_name)}
              onCommit={(v) => setEdit('hero.title', v)}
              isEditing={false}
              accentColor={secondaryAccent} />
          </motion.div>
          {heroTagline && (
            <motion.p {...up(0.32)} className="text-lg sm:text-2xl leading-relaxed max-w-xl opacity-90 drop-shadow">
              {getEdit('hero.subtitle', heroTagline)}
            </motion.p>
          )}
          <motion.a {...up(0.45)} href={primaryCtaHref} target="_blank" rel="noopener noreferrer"
            onClick={() => handleCtaClick()}
            whileHover={rm ? undefined : { scale: 1.05 }} whileTap={rm ? undefined : { scale: 0.97 }}
            className="mt-2 inline-flex items-center gap-3 px-9 py-4 text-lg font-extrabold rounded-full"
            style={{
              backgroundColor: dark ? '#ffffff' : primary,
              color: dark ? primary : onPrimary,
              boxShadow: '0 18px 40px -12px rgba(0,0,0,0.45)',
            }}>
            {ctaIcon}{ctaText}
          </motion.a>
        </motion.div>
        <ChevronDown aria-hidden size={30} className="absolute bottom-8 inset-x-0 mx-auto animate-bounce motion-reduce:animate-none opacity-70" />
      </section>
    );
  }

  function renderHeroBlock() {
    const variant = resolveHeroVariant();
    if (heroV2On()) return renderHeroV2Block();
    if (variant === 'fullbleed') return renderHeroFullBleedBlock();
    if (variant === 'split') return renderHeroSplitBlock(pageVariantSeed() % 2 === 0);
    return renderHeroCenterBlock();
  }

  type ServicesVariant = 'grid' | 'bento' | 'rows' | 'iconlist';

  function resolveServicesVariant(): ServicesVariant {
    const n = services.length;
    if (!n) return 'grid';
    // No service images at all (image_source: 'none', or generation/upload
    // simply produced none) — every other variant reserves a large fixed-
    // height image slot per card that would otherwise render as a near-blank
    // placeholder (BrandPatternPlaceholder's gradients sit at ~5-15% opacity
    // by design, meant to be a backdrop peeking around a real photo, not to
    // fill h-56..h-80 alone). iconlist needs no images at all — reported bug:
    // "huge gaps in the services area when creating a page without images".
    if (!hasServiceImages) return 'iconlist';
    // Minimal/corporate vibe with a longer list: a clean scannable list beats
    // heavy imagery — and it needs no images at all, so it's fully safe when
    // no service photos were generated/uploaded.
    if (vibe === 'corporate' && n >= 4) return 'iconlist';
    // A short list (2-3 items) reads well as alternating editorial rows —
    // each item gets real room instead of being squeezed into a narrow card.
    if (n <= 3) return 'rows';
    // Richer vibes keep the existing asymmetric bento treatment for mid/long lists.
    if (vibe === 'luxury' || vibe === 'warm') return 'bento';
    return 'grid';
  }

  type AboutVariant = 'centered' | 'split';

  function resolveAboutVariant(): AboutVariant {
    // The side-by-side composition needs a real about image — without one,
    // 'centered' already degrades gracefully (heading + paragraph, no photo).
    const aboutImage = legacyImages[1];
    if (!aboutImage) return 'centered';
    // Minimal/corporate reads cleanest as plain centered copy — no imagery flex.
    if (vibe === 'corporate') return 'centered';
    // Other vibes: an image exists, so let the shared per-page hash decide —
    // keeps a batch of same-vibe pages from all picking the same shape.
    return pageVariantSeed() % 3 === 0 ? 'centered' : 'split';
  }

  type TestimonialsVariant = 'grid' | 'spotlight';

  function resolveTestimonialsVariant(count: number): TestimonialsVariant {
    // A single real testimonial reads awkward as a lonely grid cell —
    // give it the room a spotlight quote deserves instead.
    if (count <= 1) return 'spotlight';
    // Luxury/premium vibe: one large editorial quote beats a card grid.
    if (vibe === 'luxury') return 'spotlight';
    return 'grid';
  }

  type ProcessVariant = 'timeline' | 'horizontal';

  function resolveProcessVariant(stepCount: number): ProcessVariant {
    // A couple of steps read fine side by side — no need for a long vertical rail.
    if (stepCount <= 2) return 'horizontal';
    if (vibe === 'corporate' || vibe === 'tech') return 'timeline';
    if (vibe === 'luxury') return 'horizontal';
    // warm/playful with a longer list: let the shared per-page hash decide.
    return pageVariantSeed() % 2 === 0 ? 'timeline' : 'horizontal';
  }

  function renderServicesCardsV2(isAlt: boolean) {
    if (!services.length) return null;
    const bg = isAlt ? sectionBgAlt : sectionBg;
    const n = services.length;
    const cols = n === 4 ? 'lg:grid-cols-4' : n === 2 ? '' : 'lg:grid-cols-3';
    // Photos go on the cards only when EVERY service has one. With just some (e.g. one uploaded
    // photo), the cards without a photo stretch to the tall one's height and look like a broken
    // gap. In that case the cards stay compact and the photos that exist are shown in their own
    // band under the cards (so an uploaded image is never silently dropped).
    const imgFor = (i: number) => serviceImageSource[i] || null;
    const allHaveImages = services.every((_, i) => !!imgFor(i));
    const loose = services.map((_, i) => ({ i, src: imgFor(i) })).filter((x) => !!x.src);
    const canAdd = isEditingMode && !!canEdit;
    const firstEmpty = services.findIndex((_, i) => !imgFor(i));
    const bandItems = [
      ...loose.map((x) => ({ i: x.i, src: x.src as string | null })),
      ...(canAdd && firstEmpty >= 0 ? [{ i: firstEmpty, src: null as string | null }] : []),
    ];
    return (
      <motion.section className="px-6 py-24" style={bg ?? { backgroundColor: '#fafafa' }}
        variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
        <div className="max-w-6xl mx-auto">
          <motion.div variants={V.classic.item} className="text-center mb-14">
            {sectionKicker(ai_content.services_kicker || 'השירותים שלנו')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.services_heading || 'מה אנחנו מציעים'}</h2>
            {divider}
          </motion.div>
          <div className={`grid grid-cols-1 sm:grid-cols-2 ${cols} gap-6 ${n === 1 ? 'max-w-xl mx-auto' : ''}`}>
            {services.map((s, i) => {
              const img = allHaveImages ? imgFor(i) : null;
              return (
                <motion.div key={s.id ?? i} variants={V.classic.item}
                  className={`group relative overflow-hidden ${theme.cardRadius} bg-white flex flex-col gap-4 p-7 border shadow-sm transition-[translate,box-shadow] duration-300 hover:-translate-y-2 hover:shadow-2xl cursor-default`}
                  style={{ borderColor: `${primary}1f` }}>
                  <div className="absolute top-0 inset-x-0 h-1 origin-right scale-x-0 transition-transform duration-500 group-hover:scale-x-100"
                    style={{ backgroundImage: `linear-gradient(to left, ${primary}, ${accent})` }} />
                  {allHaveImages && (
                    <EditableImage collapseEmpty src={img} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
                      className="w-[calc(100%+3.5rem)] -mx-7 -mt-7 h-44" style={imgTreatmentStyle}
                      isEditingMode={isEditingMode} canEdit={!!canEdit}
                      onEditClick={() => openImageModal(`service_${i}`)} />
                  )}
                  <div className={`w-14 h-14 ${theme.badgeRadius} flex items-center justify-center text-white shadow-lg transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6`}
                    style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})` }}>
                    {neutralIcon(i)}
                  </div>
                  <EditableText as="h3" className="font-extrabold text-xl text-slate-800 leading-snug"
                    value={getEdit(`services.${i}.title`, s.title)}
                    onCommit={(v) => setEdit(`services.${i}.title`, v)}
                    isEditing={isEditingMode} />
                  <EditableText as="p" className="text-[15px] leading-relaxed" style={{ color: clrMuted }}
                    value={getEdit(`services.${i}.description`, s.description)}
                    onCommit={(v) => setEdit(`services.${i}.description`, v)}
                    isEditing={isEditingMode} />
                </motion.div>
              );
            })}
          </div>
          {!allHaveImages && bandItems.length > 0 && (
            <div className={`mt-8 grid gap-4 mx-auto ${bandItems.length === 1 ? 'grid-cols-1 max-w-xl' : bandItems.length === 2 ? 'grid-cols-1 sm:grid-cols-2 max-w-3xl' : 'grid-cols-1 sm:grid-cols-3'}`}>
              {bandItems.map((x) => (
                <motion.div key={x.i} variants={V.classic.item} className={`overflow-hidden ${theme.cardRadius} shadow-md`} style={imgTreatmentStyle}>
                  <EditableImage collapseEmpty src={x.src} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
                    className="w-full aspect-[4/3]" style={imgTreatmentStyle}
                    isEditingMode={isEditingMode} canEdit={!!canEdit}
                    onEditClick={() => openImageModal(`service_${x.i}`)} />
                </motion.div>
              ))}
            </div>
          )}
        </div>
      </motion.section>
    );
  }

  function renderProcessCardsV2(isAlt: boolean) {
    const steps = ai_content.process_steps ?? [];
    if (!steps.length) return null;
    const bg = isAlt ? sectionBgAlt : sectionBg;
    const n = steps.length;
    const singleRow = n <= 4;
    const cols = n === 1 ? 'max-w-md mx-auto' : n === 2 ? 'sm:grid-cols-2 max-w-3xl mx-auto'
      : n === 4 ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-2 lg:grid-cols-3';
    return (
      <motion.section className="relative overflow-hidden px-6 py-24" style={bg ?? { backgroundColor: '#ffffff' }}
        variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
        <div className="max-w-6xl mx-auto">
          <motion.div variants={V.classic.item} className="text-center mb-14">
            {sectionKicker(ai_content.process_kicker || 'התהליך שלנו')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.process_heading || 'איך זה עובד'}</h2>
            {divider}
          </motion.div>
          <div className={`grid grid-cols-1 gap-6 lg:gap-10 ${cols}`}>
            {steps.map((step, i) => (
              <motion.div key={step.step_number ?? i} variants={V.classic.item} className="relative">
                <div className={`group relative overflow-hidden h-full ${theme.cardRadius} bg-white p-7 border shadow-sm transition-[translate,box-shadow] duration-300 hover:-translate-y-2 hover:shadow-xl flex flex-col gap-4`}
                  style={{ borderColor: `${primary}1f` }}>
                  <span aria-hidden className="absolute -top-3 left-4 text-8xl font-black leading-none select-none pointer-events-none"
                    style={{ color: primary, opacity: 0.07 }}>
                    {String(step.step_number ?? i + 1).padStart(2, '0')}
                  </span>
                  <div className={`relative w-14 h-14 ${theme.badgeRadius} flex items-center justify-center text-white shadow-lg transition-transform duration-300 group-hover:scale-110 group-hover:rotate-6`}
                    style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})` }}>
                    {neutralIcon(i + 2)}
                  </div>
                  <EditableText as="h3" className="relative font-extrabold text-lg text-slate-800 leading-snug"
                    value={getEdit(`process_steps.${i}.title`, step.title)}
                    onCommit={(v) => setEdit(`process_steps.${i}.title`, v)}
                    isEditing={isEditingMode} />
                  <EditableText as="p" className="relative text-[15px] leading-relaxed" style={{ color: clrMuted }}
                    value={getEdit(`process_steps.${i}.description`, step.description)}
                    onCommit={(v) => setEdit(`process_steps.${i}.description`, v)}
                    isEditing={isEditingMode} />
                </div>
                {singleRow && i < n - 1 && (
                  <div aria-hidden className="hidden lg:flex absolute top-1/2 -left-8 -translate-y-1/2 w-8 h-8 rounded-full items-center justify-center bg-white shadow-md z-10"
                    style={{ color: primary }}>
                    <ChevronLeft size={18} />
                  </div>
                )}
              </motion.div>
            ))}
          </div>
        </div>
      </motion.section>
    );
  }

  function renderServicesBlock(isAlt: boolean) {
    if (designV2) return renderServicesCardsV2(isAlt);
    const variant = resolveServicesVariant();
    if (variant === 'bento') return renderServicesBentoBlock(isAlt);
    if (variant === 'rows') return renderServicesRowsBlock(isAlt);
    if (variant === 'iconlist') return renderServicesIconListBlock(isAlt);
    return renderServicesGridBlock(isAlt);
  }

  function renderHeroCenterBlock() {
    return (
      <motion.section
        className={`relative flex flex-col items-center justify-center text-center px-6 min-h-[85vh] overflow-hidden ${layoutPt}`}
        variants={V.classic.container} initial="hidden" animate="visible">
        {heroImageUrl || (isEditingMode && !!canEdit)
          ? <EditableImage src={heroImageUrl} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
              className="absolute inset-0 w-full h-full" darken={!!heroImageUrl}
              isEditingMode={isEditingMode} canEdit={!!canEdit}
              onEditClick={() => openImageModal('hero')} />
          : <div className="absolute inset-0" style={{ background: heroBg }} />
        }
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: 'radial-gradient(ellipse at 50% 0%, rgba(255,255,255,0.08) 0%, transparent 60%)' }} />
        <motion.div variants={V.classic.item} className="relative z-10 flex flex-col items-center gap-5 max-w-xl mx-auto my-16 py-12 px-8 rounded-3xl"
          style={{
            color: heroImageUrl ? '#ffffff' : heroOnGradient,
            background: heroImageUrl ? 'rgba(15,23,42,0.55)' : undefined,
            backdropFilter: heroImageUrl ? 'blur(3px)' : undefined,
            WebkitBackdropFilter: heroImageUrl ? 'blur(3px)' : undefined,
            boxShadow: heroImageUrl ? '0 20px 60px rgba(0,0,0,0.35)' : undefined,
          }}>
          {logo_url && (
            <img src={logo_url} alt={business_name} className="h-24 w-24 object-contain shadow-xl"
              style={{ borderRadius: vibe === 'luxury' ? '4px' : '16px', background: 'rgba(255,255,255,0.2)', padding: '8px' }} />
          )}
          <p className="text-xs font-semibold tracking-[0.2em] uppercase opacity-70"><Bidi text={business_name} /></p>
          <AccentedHeroTitle
            className="text-4xl sm:text-5xl font-extrabold leading-tight tracking-tight drop-shadow-lg"
            value={getEdit('hero.title', ai_content.hero?.title ?? business_name)}
            onCommit={(v) => setEdit('hero.title', v)}
            isEditing={isEditingMode}
            accentColor={secondaryAccent} />
          {(heroTagline || isEditingMode) && (
            <EditableText as="p" className="text-lg sm:text-xl leading-relaxed max-w-sm opacity-85 drop-shadow"
              value={getEdit('hero.subtitle', heroTagline ?? '')}
              onCommit={(v) => setEdit('hero.subtitle', v)}
              isEditing={isEditingMode} />
          )}
          {heroImageUrl
            ? ghostCta({ color: '#ffffff', background: 'rgba(255,255,255,0.15)', border: '2px solid rgba(255,255,255,0.45)' })
            : ghostCta(heroCtaOverride)
          }
        </motion.div>
      </motion.section>
    );
  }

  function renderHeroSplitBlock(imageOnRight: boolean = true) {
    // Mobile always stacks text-above-image regardless of side; only the
    // desktop (lg) side flips, via a per-page deterministic hash — so a
    // restaurant and a law firm chosen with the same vibe don't visually mirror
    // each other's hero every time.
    const imageOrderClass = imageOnRight ? '' : 'lg:order-last';
    const textOrderClass = imageOnRight ? 'order-first lg:order-last' : 'order-first';
    return (
      <section className={`grid grid-cols-1 lg:grid-cols-2 min-h-[85vh] overflow-hidden ${layoutPt}`}>
        <motion.div className={`relative min-h-72 lg:min-h-0 ${imageOrderClass}`}
          variants={V.split.left} initial="hidden" animate="visible">
          <EditableImage src={heroImageUrl} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
            className="absolute inset-0 w-full h-full" isEditingMode={isEditingMode} canEdit={!!canEdit}
            onEditClick={() => openImageModal('hero')} />
        </motion.div>
        <motion.div className={`flex flex-col justify-center gap-5 px-8 sm:px-14 py-16 ${textOrderClass}`}
          style={{ background: heroBg, color: heroOnGradient }}
          variants={V.split.right} initial="hidden" animate="visible">
          {logo_url && (
            <img src={logo_url} alt={business_name} className="h-14 w-14 object-contain self-end"
              style={{ borderRadius: '10px', background: 'rgba(255,255,255,0.2)', padding: '6px' }} />
          )}
          <p className="text-xs font-semibold tracking-[0.2em] uppercase opacity-70"><Bidi text={business_name} /></p>
          <AccentedHeroTitle
            className="text-4xl sm:text-5xl font-extrabold leading-tight tracking-tight"
            value={getEdit('hero.title', ai_content.hero?.title ?? business_name)}
            onCommit={(v) => setEdit('hero.title', v)}
            isEditing={isEditingMode}
            accentColor={secondaryAccent} />
          {(heroTagline || isEditingMode) && (
            <EditableText as="p" className="text-lg leading-relaxed opacity-85 max-w-sm"
              value={getEdit('hero.subtitle', heroTagline ?? '')}
              onCommit={(v) => setEdit('hero.subtitle', v)}
              isEditing={isEditingMode} />
          )}
          {ghostCta(heroCtaOverride)}
        </motion.div>
      </section>
    );
  }

  // Full-bleed editorial hero: image fills the whole viewport with the copy
  // bottom-anchored over a dark gradient, instead of centered in a glass card.
  // Distinct in silhouette from both renderHeroCenterBlock (centered card) and
  // renderHeroSplitBlock (two even columns) — used for the 'luxury' vibe.
  // Only ever chosen (see resolveHeroVariant) when a real hero image exists.
  function renderHeroFullBleedBlock() {
    return (
      <motion.section
        className={`relative flex flex-col justify-end px-6 sm:px-16 pb-16 sm:pb-20 min-h-[92vh] overflow-hidden ${layoutPt}`}
        variants={V.editorial.image} initial="hidden" animate="visible">
        <EditableImage src={heroImageUrl} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
          className="absolute inset-0 w-full h-full" darken
          isEditingMode={isEditingMode} canEdit={!!canEdit}
          onEditClick={() => openImageModal('hero')} />
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: 'linear-gradient(to top, rgba(10,10,10,0.85) 0%, rgba(10,10,10,0.25) 45%, transparent 75%)' }} />
        <motion.div variants={V.editorial.body} className="relative z-10 flex flex-col items-start gap-4 max-w-2xl text-white">
          {logo_url && (
            <img src={logo_url} alt={business_name} className="h-14 w-14 object-contain"
              style={{ borderRadius: '4px', background: 'rgba(255,255,255,0.15)', padding: '6px' }} />
          )}
          <p className="text-xs font-semibold tracking-[0.3em] uppercase opacity-80"><Bidi text={business_name} /></p>
          <AccentedHeroTitle
            className="text-4xl sm:text-6xl font-extrabold leading-[1.05] tracking-tight drop-shadow-lg"
            value={getEdit('hero.title', ai_content.hero?.title ?? business_name)}
            onCommit={(v) => setEdit('hero.title', v)}
            isEditing={isEditingMode}
            accentColor={secondaryAccent} />
          {(heroTagline || isEditingMode) && (
            <EditableText as="p" className="text-lg sm:text-xl leading-relaxed max-w-lg opacity-90 drop-shadow"
              value={getEdit('hero.subtitle', heroTagline ?? '')}
              onCommit={(v) => setEdit('hero.subtitle', v)}
              isEditing={isEditingMode} />
          )}
          {ghostCta({ color: '#ffffff', background: 'rgba(255,255,255,0.15)', border: '2px solid rgba(255,255,255,0.45)' })}
        </motion.div>
      </motion.section>
    );
  }

  function renderAboutSection(isAlt: boolean) {
    if (!ai_content.about?.content && !isEditingMode) return null;
    const variant = resolveAboutVariant();
    if (variant === 'split') return renderAboutSplitBlock(isAlt);
    return renderAboutCenteredBlock(isAlt);
  }

  function renderAboutCenteredBlock(isAlt: boolean) {
    const bg = isAlt ? sectionBgAlt : sectionBg;
    return (
      <motion.section className={`${theme.fallbackBg} relative z-10 -mt-16 rounded-t-3xl px-6 pt-24 pb-16`} style={bg}
        variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
        <motion.div variants={V.classic.item} className="max-w-2xl mx-auto text-center">
          <EditableText as="h2" className="text-3xl sm:text-4xl font-extrabold tracking-tight mb-1" style={{ color: clrHead }}
            value={getEdit('about.heading', ai_content.about?.heading ?? 'קצת עלינו')}
            onCommit={(v) => setEdit('about.heading', v)}
            isEditing={isEditingMode} />
          {divider}
          <EditableText as="p" className="leading-relaxed text-lg mt-6" style={{ color: clrBody }}
            value={getEdit('about.content', ai_content.about?.content ?? '')}
            onCommit={(v) => setEdit('about.content', v)}
            isEditing={isEditingMode} />
          {legacyImages[1] && (
            <div className="mt-10">
              <img src={legacyImages[1]} alt={business_name} className="w-64 h-64 rounded-full object-cover mx-auto shadow-xl" />
            </div>
          )}
        </motion.div>
      </motion.section>
    );
  }

  // Side-by-side text+image composition — a genuine structural alternative to
  // the centered block above, only ever chosen (resolveAboutVariant) when a
  // real about image exists. Mirrors the hero split block's side-flip pattern
  // (mobile always stacks image-above-text; only desktop flips, via the same
  // shared per-page hash so pages don't all mirror each other identically).
  function renderAboutSplitBlock(isAlt: boolean) {
    const bg = isAlt ? sectionBgAlt : sectionBg;
    const imageOnRight = (pageVariantSeed() >> 3) % 2 === 0;
    const imageOrderClass = imageOnRight ? '' : 'lg:order-last';
    return (
      <motion.section className={`${theme.fallbackBg} relative z-10 -mt-16 rounded-t-3xl overflow-hidden`} style={bg}
        variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
        <div className="grid grid-cols-1 lg:grid-cols-2 items-center gap-10 lg:gap-0 pt-24 pb-16 px-6 lg:px-0">
          <motion.div className={`${imageOrderClass} lg:px-10`} variants={V.split.left}>
            <img src={legacyImages[1]} alt={business_name}
              className={`w-full h-72 sm:h-96 object-cover ${theme.cardRadius} shadow-xl`}
              style={imgTreatmentStyle} />
          </motion.div>
          <motion.div variants={V.split.right} className="max-w-lg mx-auto lg:px-10 text-center lg:text-right">
            <EditableText as="h2" className="text-3xl sm:text-4xl font-extrabold tracking-tight mb-1" style={{ color: clrHead }}
              value={getEdit('about.heading', ai_content.about?.heading ?? 'קצת עלינו')}
              onCommit={(v) => setEdit('about.heading', v)}
              isEditing={isEditingMode} />
            <div className="w-12 h-1 mt-3 mx-auto lg:mx-0" style={{ backgroundImage: `linear-gradient(to right, ${primary}, ${accent})`, borderRadius: '4px' }} />
            <EditableText as="p" className="leading-relaxed text-lg mt-6" style={{ color: clrBody }}
              value={getEdit('about.content', ai_content.about?.content ?? '')}
              onCommit={(v) => setEdit('about.content', v)}
              isEditing={isEditingMode} />
          </motion.div>
        </div>
      </motion.section>
    );
  }

  function renderServicesGridBlock(isAlt: boolean) {
    if (!services.length) return null;
    const bg = isAlt ? sectionBgAlt : sectionBg;
    return (
      <motion.section className={`${theme.fallbackBg} px-6 py-16`} style={bg ?? { backgroundColor: '#f8fafc' }}
        variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
        <div className="max-w-4xl mx-auto">
          <motion.div variants={V.classic.item} className="text-center mb-14">
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.services_heading || 'השירותים שלנו'}</h2>
            {divider}
          </motion.div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
            {serviceCards(isAiFormat ? iconUrls : legacyImages.slice(2, 5))}
          </div>
        </div>
      </motion.section>
    );
  }

  function renderServicesBentoBlock(isAlt: boolean) {
    if (!services.length) return null;
    const bg = isAlt ? sectionBgAlt : sectionBg;
    return (
      <motion.section className="px-6 py-20" style={bg ?? { backgroundColor: '#fafafa' }}
        variants={V.editorial.body} initial="hidden" whileInView="visible" {...VIEW}>
        <div className="max-w-4xl mx-auto">
          <p className="text-xs font-black tracking-[0.3em] uppercase text-center mb-12" style={{ color: primary }}>
            {ai_content.services_kicker || 'השירותים שלנו'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-8 items-end">
            {services.map((s, i) => {
              const img = isAiFormat ? iconUrls[i] : legacyImages[i + 2];
              return (
                <motion.div key={s.id}
                  initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, margin: '-80px' }}
                  transition={{ duration: 0.6, delay: i * 0.14, ease: EASE_SMOOTH }}
                  className={`flex flex-col gap-3 ${theme.cardRadius} overflow-hidden bg-white/80 md:backdrop-blur-sm border border-white/60 transition-[translate,box-shadow] duration-300 hover:-translate-y-2 hover:shadow-2xl ${i === 0 ? 'shadow-xl' : 'shadow-md'}`}>
                  <EditableImage collapseEmpty src={img} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
                    className={`w-full ${i === 0 ? 'h-72 md:h-80' : 'h-52 md:h-60'}`}
                    style={imgTreatmentStyle}
                    isEditingMode={isEditingMode} canEdit={!!canEdit}
                    onEditClick={() => openImageModal(`service_${i}`)} />
                  <div className="flex flex-col gap-3 p-5">
                    <span className="font-black tabular-nums text-5xl"
                      style={{ color: `${primary}22` }}>
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div className="w-8 h-px" style={{ backgroundColor: primary }} />
                    <EditableText as="h3" className={`font-bold text-slate-800 ${i === 0 ? 'text-lg' : ''}`}
                      value={getEdit(`services.${i}.title`, s.title)}
                      onCommit={(v) => setEdit(`services.${i}.title`, v)}
                      isEditing={isEditingMode} />
                    <EditableText as="p" className="text-sm leading-relaxed text-slate-500"
                      value={getEdit(`services.${i}.description`, s.description)}
                      onCommit={(v) => setEdit(`services.${i}.description`, v)}
                      isEditing={isEditingMode} />
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </motion.section>
    );
  }

  // Alternating image+text rows — extends the bento pattern's asymmetric,
  // per-item-count-driven idea to a short list (2-3 items), where a uniform
  // 3-col grid or bento block would squeeze each item too narrow to breathe.
  function renderServicesRowsBlock(isAlt: boolean) {
    if (!services.length) return null;
    const bg = isAlt ? sectionBgAlt : sectionBg;
    return (
      <motion.section className="px-6 py-20" style={bg ?? { backgroundColor: '#fafafa' }}
        variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
        <div className="max-w-4xl mx-auto flex flex-col gap-3">
          <motion.div variants={V.classic.item} className="text-center mb-6">
            {sectionKicker(ai_content.services_kicker || 'השירותים שלנו')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.services_heading || 'מה אנחנו מציעים'}</h2>
            {divider}
          </motion.div>
          <div className="flex flex-col gap-14 sm:gap-20 mt-8">
            {services.map((s, i) => {
              const img = isAiFormat ? iconUrls[i] : legacyImages[i + 2];
              const reversed = i % 2 === 1;
              const hasImg = !!img || (isEditingMode && !!canEdit);
              return (
                <motion.div key={s.id} variants={V.classic.item}
                  className={`group grid grid-cols-1 gap-8 items-center ${hasImg ? 'lg:grid-cols-2' : 'max-w-2xl mx-auto w-full'}`}>
                  {hasImg && (
                  <div className={`${theme.cardRadius} overflow-hidden ${img ? 'min-h-56 lg:min-h-72' : ''} ${reversed ? 'lg:order-last' : ''}`}
                    style={imgTreatmentStyle}>
                    <EditableImage collapseEmpty src={img} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
                      className={`w-full h-full ${img ? 'min-h-56 lg:min-h-72' : ''}`} style={imgTreatmentStyle}
                      isEditingMode={isEditingMode} canEdit={!!canEdit}
                      onEditClick={() => openImageModal(`service_${i}`)} />
                  </div>
                  )}
                  <div className={`flex flex-col gap-3 ${reversed ? 'lg:order-first' : ''}`}>
                    <div className={`w-11 h-11 ${theme.badgeRadius} flex items-center justify-center text-lg font-bold transition-transform duration-300 group-hover:scale-110 group-hover:rotate-6`}
                      style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})`, color: '#fff' }}>
                      {i + 1}
                    </div>
                    <EditableText as="h3" className="text-xl sm:text-2xl font-bold text-slate-800"
                      value={getEdit(`services.${i}.title`, s.title)}
                      onCommit={(v) => setEdit(`services.${i}.title`, v)}
                      isEditing={isEditingMode} />
                    <EditableText as="p" className="leading-relaxed" style={{ color: clrMuted }}
                      value={getEdit(`services.${i}.description`, s.description)}
                      onCommit={(v) => setEdit(`services.${i}.description`, v)}
                      isEditing={isEditingMode} />
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </motion.section>
    );
  }

  // Clean scannable icon-list — no imagery dependency at all, so it degrades
  // perfectly when no service photos exist. Reads as "minimal", matching the
  // corporate/minimal vibe rather than forcing heavy imagery on a long list.
  function renderServicesIconListBlock(isAlt: boolean) {
    if (!services.length) return null;
    const bg = isAlt ? sectionBgAlt : sectionBg;
    return (
      <motion.section className="px-6 py-20" style={bg ?? { backgroundColor: '#fafafa' }}
        variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
        <div className="max-w-3xl mx-auto">
          <motion.div variants={V.classic.item} className="text-center mb-14">
            {sectionKicker(ai_content.services_kicker || 'השירותים שלנו')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.services_heading || 'מה אנחנו מציעים'}</h2>
            {divider}
          </motion.div>
          <div className="flex flex-col divide-y" style={{ borderColor: `${primary}1a` }}>
            {services.map((s, i) => (
              <motion.div key={s.id} variants={V.classic.item}
                whileHover={{ x: -6 }}
                transition={{ type: 'spring', stiffness: 300, damping: 22 }}
                className="group flex items-start gap-5 py-6 cursor-default">
                <motion.div
                  whileHover={{ scale: 1.12, rotate: -6, backgroundColor: primary, color: textOnColor(primary) }}
                  transition={{ type: 'spring', stiffness: 300, damping: 15 }}
                  className={`w-10 h-10 flex-shrink-0 ${theme.badgeRadius} flex items-center justify-center text-sm font-bold`}
                  style={{ border: `2px solid ${primary}`, color: primary, backgroundColor: 'transparent' }}>
                  {i + 1}
                </motion.div>
                <div className="flex flex-col gap-1.5 min-w-0">
                  <EditableText as="h3" className="font-bold text-lg text-slate-800"
                    value={getEdit(`services.${i}.title`, s.title)}
                    onCommit={(v) => setEdit(`services.${i}.title`, v)}
                    isEditing={isEditingMode} />
                  <EditableText as="p" className="text-sm leading-relaxed" style={{ color: clrMuted }}
                    value={getEdit(`services.${i}.description`, s.description)}
                    onCommit={(v) => setEdit(`services.${i}.description`, v)}
                    isEditing={isEditingMode} />
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </motion.section>
    );
  }

  function renderBenefitsCardsBlock(isAlt: boolean) {
    const benefits = ai_content.benefits ?? [];
    if (!benefits.length) return null;
    const bg = isAlt ? sectionBgAlt : sectionBg;
    return (
      <section className="relative overflow-hidden px-6 py-20" style={bg ?? { backgroundColor: '#f8fafc' }}>
        <div className="absolute -top-40 -right-24 w-[480px] h-[480px] rounded-full blur-3xl opacity-20 pointer-events-none"
          style={{ backgroundColor: primary }} />
        <div className="relative max-w-4xl mx-auto">
          <motion.div className="text-center mb-14"
            initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.6, ease: EASE_SMOOTH }}>
            {sectionKicker(ai_content.benefits_kicker || 'היתרונות שלנו')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.benefits_heading || 'למה לבחור בנו'}</h2>
            {divider}
          </motion.div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {benefits.map((b, i) => (
              <motion.div key={i}
                initial={{ opacity: 0, y: 28, scale: 0.97 }}
                whileInView={{ opacity: 1, y: 0, scale: 1 }}
                viewport={{ once: true, margin: '-80px' }}
                transition={{ duration: 0.55, delay: i * 0.1, ease: EASE_EXPO }}
                className={`flex flex-col gap-4 p-6 ${theme.cardRadius} bg-white/80 md:backdrop-blur-md border border-white/60 shadow-lg hover:-translate-y-1.5 hover:shadow-2xl transition-[translate,box-shadow] duration-300`}>
                <div className="w-11 h-11 rounded-xl flex items-center justify-center flex-shrink-0"
                  style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})` }}>
                  <Check size={18} color="#fff" />
                </div>
                {(() => {
                  const st = designV2 && !isEditingMode ? parseStat(getEdit(`benefits.${i}.title`, b.title)) : null;
                  return st ? (
                    <h3 className="font-extrabold text-2xl text-slate-800 leading-tight">
                      {st.before}
                      <span className="text-4xl font-black" style={{ color: primary }}>
                        <CountUp to={st.n} reduce={!!reduceMotion} />
                      </span>
                      {st.after}
                    </h3>
                  ) : (
                    <EditableText as="h3" className="font-bold text-slate-800 leading-tight"
                      value={getEdit(`benefits.${i}.title`, b.title)}
                      onCommit={(v) => setEdit(`benefits.${i}.title`, v)}
                      isEditing={isEditingMode} />
                  );
                })()}
                <EditableText as="p" className="text-sm leading-relaxed" style={{ color: clrMuted }}
                  value={getEdit(`benefits.${i}.description`, b.description)}
                  onCommit={(v) => setEdit(`benefits.${i}.description`, v)}
                  isEditing={isEditingMode} />
              </motion.div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  function renderProcessTimelineBlock(isAlt: boolean) {
    const steps = ai_content.process_steps ?? [];
    if (!steps.length) return null;
    const bg = isAlt ? sectionBgAlt : sectionBg;
    return (
      <section className="relative overflow-hidden px-6 py-20" style={bg ?? { backgroundColor: '#ffffff' }}>
        <div className="absolute top-0 right-1/2 w-[500px] h-[300px] rounded-full blur-3xl opacity-10 pointer-events-none"
          style={{ backgroundColor: secondary }} />
        <div className="relative max-w-2xl mx-auto">
          <motion.div className="text-center mb-16"
            initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.6, ease: EASE_SMOOTH }}>
            {sectionKicker(ai_content.process_kicker || 'התהליך שלנו')}
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>{ai_content.process_heading || 'איך זה עובד'}</h2>
            {divider}
          </motion.div>
          <div className="relative flex flex-col gap-0">
            {steps.map((step, i) => (
              <motion.div key={step.step_number ?? i}
                initial={{ opacity: 0, x: 32 }} whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, margin: '-60px' }}
                transition={{ duration: 0.5, delay: i * 0.12, ease: EASE_SMOOTH }}
                className="flex gap-6 pb-10 last:pb-0 relative">
                {i < steps.length - 1 && (
                  <div className="absolute right-7 top-14 bottom-0 w-px pointer-events-none"
                    style={{ backgroundImage: `linear-gradient(to bottom, ${primary}60, ${primary}10)` }} />
                )}
                <div className="flex-shrink-0 w-14 h-14 rounded-full flex items-center justify-center text-base font-black shadow-lg ring-4 ring-white z-10"
                  style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})`, color: '#fff' }}>
                  {step.step_number ?? i + 1}
                </div>
                <div className="flex flex-col gap-1.5 pt-3 min-w-0">
                  <EditableText as="h3" className="font-bold text-slate-800 leading-tight"
                    value={getEdit(`process_steps.${i}.title`, step.title)}
                    onCommit={(v) => setEdit(`process_steps.${i}.title`, v)}
                    isEditing={isEditingMode} />
                  <EditableText as="p" className="text-sm text-slate-500 leading-relaxed"
                    value={getEdit(`process_steps.${i}.description`, step.description)}
                    onCommit={(v) => setEdit(`process_steps.${i}.description`, v)}
                    isEditing={isEditingMode} />
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  function renderCtaBannerBlock() {
    const ctaHeadline = `מוכנים להתחיל עם ${isolate(business_name)}?`;
    const ctaSubline = ai_content.cta_banner_subline || heroTagline || `נשמח לענות על כל שאלה ולעזור לכם להתחיל`;
    return (
      <section className="relative overflow-hidden px-6 py-28" style={{ background: heroBg }}>
        {/* Radial glow top */}
        <div className="absolute inset-0 pointer-events-none"
          style={{ background: 'radial-gradient(ellipse at 50% 0%, rgba(255,255,255,0.14) 0%, transparent 55%)' }} />
        {/* Bottom depth shadow */}
        <div className="absolute bottom-0 left-0 right-0 h-40 pointer-events-none"
          style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.13), transparent)' }} />

        <div className="relative max-w-2xl mx-auto text-center">
          <motion.div className="flex flex-col items-center gap-7"
            initial={{ opacity: 0, y: 32 }} whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.7, ease: EASE_SMOOTH }}>

            {/* Trust badges */}
            {(ai_content.trust_badges && ai_content.trust_badges.length > 0) ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {ai_content.trust_badges.map((badge, i) => (
                  <div key={i} className="flex items-center gap-2 px-4 py-2 rounded-full"
                    style={{ background: 'rgba(255,255,255,0.16)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.28)' }}>
                    <svg viewBox="0 0 20 20" fill="currentColor" width="13" height="13"
                      style={{ color: onPrimary, opacity: 0.9 }} aria-hidden>
                      <path fillRule="evenodd" d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                    </svg>
                    <span className="text-xs font-bold tracking-wide" style={{ color: onPrimary, opacity: 0.9 }}>
                      {badge.label}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-2 px-4 py-2 rounded-full"
                style={{ background: 'rgba(255,255,255,0.16)', backdropFilter: 'blur(8px)', border: '1px solid rgba(255,255,255,0.28)' }}>
                <svg viewBox="0 0 20 20" fill="currentColor" width="13" height="13"
                  style={{ color: onPrimary, opacity: 0.9 }} aria-hidden>
                  <path fillRule="evenodd" d="M2.166 4.999A11.954 11.954 0 0010 1.944 11.954 11.954 0 0017.834 5c.11.65.166 1.32.166 2.001 0 5.225-3.34 9.67-8 11.317C5.34 16.67 2 12.225 2 7c0-.682.057-1.35.166-2.001zm11.541 3.708a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
                </svg>
                <span className="text-xs font-bold tracking-wide" style={{ color: onPrimary, opacity: 0.9 }}>
                  מענה אישי ומהיר · שירות אמין ומקצועי
                </span>
              </div>
            )}

            <h2 className="text-4xl sm:text-5xl font-black tracking-tight leading-tight" style={{ color: onPrimary }}>
              {ctaHeadline}
            </h2>

            <p className="text-base sm:text-lg leading-relaxed max-w-md opacity-90" style={{ color: onPrimary }}>
              {ctaSubline}
            </p>

            {/* Prominent white button */}
            <motion.a
              href={primaryCtaHref} target="_blank" rel="noopener noreferrer" onClick={() => handleCtaClick()}
              whileHover={{ scale: 1.04, y: -2 }} whileTap={{ scale: 0.97 }}
              className="inline-flex items-center gap-3 px-10 py-4 font-extrabold text-lg transition-shadow"
              style={{
                borderRadius: btnR,
                backgroundColor: '#ffffff',
                color: primary,
                boxShadow: '0 8px 32px rgba(0,0,0,0.22), 0 2px 8px rgba(0,0,0,0.12)',
              }}>
              {ctaIcon}{ctaText}
            </motion.a>

            {/* Micro trust line — niche-neutral so it fits any business (shop, clinic, agency…) */}
            <p className="text-xs opacity-60 tracking-wide" style={{ color: onPrimary }}>
              מענה אישי ומהיר · שירות אמין ומקצועי
            </p>
          </motion.div>
        </div>
      </section>
    );
  }

  // Disabled from AI selection (page-quality fix, 2026-09): this block's rows
  // ("מענה אישי ומהיר", "מחיר שקוף ללא הפתעות", "ניסיון מוכח בתחום") and its
  // unnamed "אחרים" (competitors) column are hardcoded, unverifiable claims —
  // a NO_FABRICATION_RULE violation. ai.service.ts no longer offers
  // "comparison_table" as a selectable block, so this renderer is currently
  // unreachable for newly-generated pages. Left in place (not deleted) in case
  // it's revisited with real, AI-personalized content later.
  function renderComparisonTableBlock(isAlt: boolean) {
    const bg = isAlt ? sectionBgAlt : sectionBg;
    const rows: Array<{ feature: string; us: boolean; them: boolean }> = [
      { feature: 'מענה אישי ומהיר', us: true, them: false },
      { feature: 'מחיר שקוף ללא הפתעות', us: true, them: false },
      { feature: 'ניסיון מוכח בתחום', us: true, them: true },
    ];
    return (
      <section className={`${theme.fallbackBg} relative overflow-hidden px-6 py-20`} style={bg ?? { backgroundColor: '#f8fafc' }}>
        <div className="absolute -top-32 -right-24 w-[400px] h-[400px] rounded-full blur-3xl opacity-10 pointer-events-none"
          style={{ backgroundColor: primary }} />
        <div className="relative max-w-3xl mx-auto">
          <motion.div className="text-center mb-14"
            initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.6, ease: EASE_SMOOTH }}>
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}>למה אנחנו?</h2>
            {divider}
          </motion.div>
          <motion.div
            initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.6, ease: EASE_EXPO }}
            className={`overflow-hidden ${theme.cardRadius} border border-slate-200 bg-white/90 backdrop-blur-sm shadow-lg`}>
            {/* Table header */}
            <div className="grid grid-cols-[1fr_auto_auto] gap-0">
              <div className="px-6 py-4 bg-slate-50 border-b border-slate-200">
                <span className="text-xs font-black tracking-[0.15em] uppercase text-slate-400">השוואה</span>
              </div>
              <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 text-center border-r border-slate-200 min-w-[100px]"
                style={{ backgroundColor: `${primary}12` }}>
                <span className="text-xs font-black tracking-wide" style={{ color: primary }}>אצלנו</span>
              </div>
              <div className="px-6 py-4 bg-slate-50 border-b border-slate-200 text-center min-w-[100px]">
                <span className="text-xs font-black tracking-wide text-slate-400">אחרים</span>
              </div>
            </div>
            {/* Rows */}
            {rows.map((row, i) => (
              <motion.div key={i}
                initial={{ opacity: 0, x: 16 }} whileInView={{ opacity: 1, x: 0 }}
                viewport={{ once: true, margin: '-40px' }}
                transition={{ duration: 0.4, delay: i * 0.08, ease: EASE_SMOOTH }}
                className={`grid grid-cols-[1fr_auto_auto] gap-0 ${i < rows.length - 1 ? 'border-b border-slate-100' : ''}`}>
                <div className="px-6 py-4 flex items-center">
                  <EditableText as="span" className="text-sm font-semibold text-slate-700"
                    value={getEdit(`comparison_table.${i}.feature`, row.feature)}
                    onCommit={(v) => setEdit(`comparison_table.${i}.feature`, v)}
                    isEditing={isEditingMode} />
                </div>
                <div className="px-6 py-4 flex items-center justify-center border-r border-slate-100 min-w-[100px]"
                  style={{ backgroundColor: `${primary}06` }}>
                  {row.us ? (
                    <div className="w-7 h-7 rounded-full flex items-center justify-center"
                      style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})` }}>
                      <Check size={14} color="#fff" strokeWidth={3} />
                    </div>
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center">
                      <span className="text-slate-300 font-black text-base leading-none">✕</span>
                    </div>
                  )}
                </div>
                <div className="px-6 py-4 flex items-center justify-center min-w-[100px]">
                  {row.them ? (
                    <div className="w-7 h-7 rounded-full flex items-center justify-center"
                      style={{ backgroundImage: `linear-gradient(135deg, ${primary}, ${accent})` }}>
                      <Check size={14} color="#fff" strokeWidth={3} />
                    </div>
                  ) : (
                    <div className="w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center">
                      <span className="text-slate-300 font-black text-base leading-none">✕</span>
                    </div>
                  )}
                </div>
              </motion.div>
            ))}
          </motion.div>
        </div>
      </section>
    );
  }

  /** A clean gallery for the extra photos (up to 6). Public: only when there is at least one photo. */
  function renderGallerySection(isAlt: boolean) {
    const bg = isAlt ? sectionBgAlt : sectionBg;
    const canAdd = isEditingMode && !!canEdit;
    const filled = galleryUrls.map((src, i) => ({ i, src })).filter((x) => !!x.src);
    if (!filled.length && !canAdd) return null;
    const nextFree = (() => {
      for (let i = 0; i < MAX_GALLERY_IMAGES; i++) if (!galleryUrls[i]) return i;
      return -1;
    })();
    const tiles: { i: number; src: string | null }[] = [
      ...filled,
      ...(canAdd && nextFree >= 0 ? [{ i: nextFree, src: null }] : []),
    ];
    return (
      <motion.section className="px-6 py-20" style={bg ?? { backgroundColor: '#ffffff' }}
        variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
        <div className="max-w-5xl mx-auto">
          <motion.div variants={V.classic.item} className="text-center mb-12">
            <EditableText as="h2" className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}
              value={getEdit('gallery.heading', 'גלריה')}
              onCommit={(v) => setEdit('gallery.heading', v)}
              isEditing={isEditingMode} />
            {divider}
          </motion.div>
          <div className={`grid gap-3 sm:gap-4 mx-auto ${tiles.length === 1 ? 'grid-cols-1 max-w-xl' : 'grid-cols-2 sm:grid-cols-3'}`}>
            {tiles.map((x) => (
              <motion.div key={x.i} variants={V.classic.item}
                className={`relative overflow-hidden ${theme.cardRadius} ${x.src ? 'shadow-md' : ''}`}
                style={x.src ? imgTreatmentStyle : undefined}>
                {x.src ? (
                  <EditableImage src={x.src} primaryColor={primary} secondaryColor={secondary} logoUrl={logo_url}
                    className="w-full aspect-[4/3]" style={imgTreatmentStyle}
                    isEditingMode={isEditingMode} canEdit={!!canEdit}
                    onEditClick={() => openImageModal(`gallery_${x.i}`)} />
                ) : (
                  <button type="button" onClick={() => openImageModal(`gallery_${x.i}`)}
                    className="w-full aspect-[4/3] flex flex-col items-center justify-center gap-2 border-2 border-dashed text-sm font-bold transition hover:bg-black/5"
                    style={{ borderColor: `${primary}66`, color: primary, borderRadius: 'inherit' }}>
                    <Plus size={22} /> הוסף תמונה לגלריה
                  </button>
                )}
                {x.src && canAdd && (
                  <button type="button" aria-label="הסר תמונה" onClick={() => { void removeGalleryImage(x.i); }}
                    className="absolute top-2 left-2 z-10 w-8 h-8 rounded-full bg-white/95 text-slate-700 shadow flex items-center justify-center hover:bg-red-50 hover:text-red-600 transition">
                    <X size={16} />
                  </button>
                )}
              </motion.div>
            ))}
          </div>
        </div>
      </motion.section>
    );
  }

  function renderPortfolioGridBlock(isAlt: boolean) {
    const bg = isAlt ? sectionBgAlt : sectionBg;
    const allImages = [...iconUrls, ...legacyImages.slice(0, GALLERY_ARRAY_OFFSET)].filter(Boolean);
    const gridImages = allImages.slice(0, 6);
    const displayCount = Math.max(gridImages.length, isEditingMode ? 4 : 0);
    if (!displayCount && !isEditingMode) return null;
    return (
      <section className={`${theme.fallbackBg} relative overflow-hidden px-6 py-20`} style={bg ?? { backgroundColor: '#ffffff' }}>
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[500px] h-[260px] rounded-full blur-3xl opacity-10 pointer-events-none"
          style={{ backgroundColor: secondary }} />
        <div className="relative max-w-4xl mx-auto">
          <motion.div className="text-center mb-14"
            initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }} transition={{ duration: 0.6, ease: EASE_SMOOTH }}>
            <EditableText as="h2" className="text-3xl sm:text-4xl font-black tracking-tight" style={{ color: clrHead }}
              value={getEdit('portfolio.heading', 'תיק עבודות')}
              onCommit={(v) => setEdit('portfolio.heading', v)}
              isEditing={isEditingMode} />
            {divider}
          </motion.div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
            {Array.from({ length: Math.max(displayCount, 4) }).map((_, i) => {
              const src = gridImages[i];
              return (
                <motion.div key={i}
                  initial={{ opacity: 0, scale: 0.96 }} whileInView={{ opacity: 1, scale: 1 }}
                  viewport={{ once: true, margin: '-60px' }}
                  transition={{ duration: 0.5, delay: i * 0.07, ease: EASE_EXPO }}
                  className={`relative overflow-hidden ${theme.cardRadius} ${i === 0 ? 'col-span-2 row-span-2 aspect-square sm:aspect-[4/3]' : 'aspect-square'} bg-slate-100 shadow-md hover:-translate-y-1 hover:shadow-xl transition-[translate,box-shadow] duration-300`}>
                  <EditableImage
                    src={src}
                    primaryColor={primary}
                    secondaryColor={secondary}
                    logoUrl={logo_url}
                    className="absolute inset-0 w-full h-full"
                    style={imgTreatmentStyle}
                    isEditingMode={isEditingMode}
                    canEdit={!!canEdit}
                    onEditClick={() => openImageModal(`portfolio_${i}`)}
                  />
                </motion.div>
              );
            })}
          </div>
        </div>
      </section>
    );
  }

  const blockMap: Record<string, (isAlt: boolean) => React.ReactNode> = {
    // Both hero block ids dispatch through renderHeroBlock, which picks the
    // actual variant (center / split / fullbleed) from design_style + whether
    // a real hero image exists — see resolveHeroVariant above. Likewise both
    // services block ids dispatch through renderServicesBlock (grid / bento /
    // rows / iconlist), picked by item count + design_style — see
    // resolveServicesVariant. Both process block ids likewise dispatch through
    // renderProcessBlock (timeline / horizontal — see resolveProcessVariant),
    // and 'about'/'testimonials_grid' apply the same real-signal override
    // internally (resolveAboutVariant / resolveTestimonialsVariant) even
    // though they only have one AI-visible block id. This overrides the AI's
    // structural_layout/layout_composition guess with a render-time decision
    // driven by real, checkable signals, which is what actually varies the
    // page's SHAPE rather than just its color.
    'hero_center':        () => renderHeroBlock(),
    'hero_split':         () => renderHeroBlock(),
    'services_bento':     (isAlt) => renderServicesBlock(isAlt),
    'services_grid':      (isAlt) => renderServicesBlock(isAlt),
    'benefits_list':      () => renderBenefits(),
    'benefits_cards':     (isAlt) => renderBenefitsCardsBlock(isAlt),
    'process_timeline':   (isAlt) => renderProcessBlock(isAlt),
    'process_horizontal': (isAlt) => renderProcessBlock(isAlt),
    'testimonials_grid':  () => renderTestimonials(),
    'faq_accordion':      () => renderFaq(),
    'cta_banner':         () => renderCtaBannerBlock(),
    'comparison_table':   (isAlt) => renderComparisonTableBlock(isAlt),
    'portfolio_grid':     (isAlt) => renderPortfolioGridBlock(isAlt),
  };

  // ── Dispatch to correct layout ────────────────────────────────────────────

  const BLOCK_LABELS: Record<string, string> = {
    'services_bento': 'שירותים', 'services_grid': 'שירותים',
    'benefits_list': 'יתרונות', 'benefits_cards': 'יתרונות',
    'process_timeline': 'תהליך', 'process_horizontal': 'תהליך',
    'testimonials_grid': 'המלצות', 'faq_accordion': 'שאלות נפוצות',
    'cta_banner': 'קריאה לפעולה', 'about': 'קצת עלינו',
    'comparison_table': 'השוואת מתחרים', 'portfolio_grid': 'תיק עבודות', 'gallery': 'גלריה',
  };

  function renderLayout() {
    if (!ai_content.layout_composition) {
      console.error('[Generative UI] missing layout_composition in ai_content — falling back to static composition. Check AI service output.');
    }
    const VALID_BLOCKS = new Set(['hero_center', 'hero_split', 'services_bento', 'services_grid', 'benefits_list', 'benefits_cards', 'process_timeline', 'process_horizontal', 'testimonials_grid', 'faq_accordion', 'cta_banner', 'comparison_table', 'portfolio_grid']);
    const composition = ai_content.layout_composition ?? getFallbackComposition();
    const nodes: React.ReactNode[] = [];
    let sectionIdx = 0;

    for (const blockId of composition) {
      if (!VALID_BLOCKS.has(blockId)) continue;
      const isHero = blockId === 'hero_center' || blockId === 'hero_split';
      const isAlt = sectionIdx % 2 !== 0;
      const isHidden = hiddenSections.includes(blockId);

      const node = blockMap[blockId]?.(isAlt);
      if (node != null) {
        if (isHero) {
          // Hero blocks are never hideable
          nodes.push(<React.Fragment key={`${blockId}-${sectionIdx}`}>{node}</React.Fragment>);
        } else {
          nodes.push(
            <SectionEditorWrapper
              key={`${blockId}-${sectionIdx}`}
              isEditing={isEditingMode}
              isHidden={isHidden}
              label={BLOCK_LABELS[blockId] ?? blockId}
              onToggleHide={() => toggleSectionVisibility(blockId)}
            >
              {node}
            </SectionEditorWrapper>
          );
        }
      }

      if (isHero && (ai_content.about?.content || isEditingMode)) {
        sectionIdx++;
        const aboutHidden = hiddenSections.includes('about');
        const aboutNode = renderAboutSection(sectionIdx % 2 !== 0);
        if (aboutNode) {
          nodes.push(
            <SectionEditorWrapper
              key={`about-${sectionIdx}`}
              isEditing={isEditingMode}
              isHidden={aboutHidden}
              label={BLOCK_LABELS['about']}
              onToggleHide={() => toggleSectionVisibility('about')}
            >
              {aboutNode}
            </SectionEditorWrapper>
          );
        }
      }

      // The owner's extra photos get their own gallery section right after the services.
      if (blockId === 'services_bento' || blockId === 'services_grid') {
        sectionIdx++;
        const galleryNode = renderGallerySection(sectionIdx % 2 !== 0);
        if (galleryNode) {
          nodes.push(
            <SectionEditorWrapper
              key={`gallery-${sectionIdx}`}
              isEditing={isEditingMode}
              isHidden={hiddenSections.includes('gallery')}
              label={BLOCK_LABELS['gallery']}
              onToggleHide={() => toggleSectionVisibility('gallery')}
            >
              {galleryNode}
            </SectionEditorWrapper>
          );
        }
      }

      sectionIdx++;
    }

    // ── Macro-layout wrapper ────────────────────────────────────────────────
    const macroLayout = structural; // already computed from page_strategy → hints → 'classic'

    if (macroLayout === 'split') {
      return (
        <div className="lg:grid lg:grid-cols-2 items-start relative">
          <div className="lg:sticky lg:top-16 lg:h-[calc(100vh-4rem)] overflow-hidden">
            {nodes[0]}
          </div>
          {/* lg:pt-16 — the fixed site header (h-16) is compensated for on the
              left column by the hero block's own layoutPt, but this right
              column starts at the top of its own grid track (a CSS grid
              column's start is independent of the other column's height), so
              without this it began at y=0 and its first ~64px rendered behind
              the fixed header. Only needed at lg: — below that breakpoint this
              layout stacks into normal document flow, where the hero's own
              padding already pushes this column down correctly. */}
          <div className="flex flex-col lg:pt-16">
            {nodes.slice(1)}
          </div>
        </div>
      );
    }

    if (macroLayout === 'bento') {
      return (
        <div className="bg-slate-50 px-4 py-8 sm:py-12 flex flex-col gap-6 sm:gap-10">
          {nodes.map((node, i) => (
            <div key={i} className="max-w-6xl mx-auto w-full rounded-3xl overflow-hidden shadow-sm border border-slate-200/60">
              {node}
            </div>
          ))}
        </div>
      );
    }

    if (macroLayout === 'editorial') {
      return (
        <div className="bg-white flex flex-col gap-20 sm:gap-32 py-16 sm:py-24 editorial-macro">
          <style>{`.editorial-macro section { box-shadow: none !important; } .editorial-macro .shadow-lg, .editorial-macro .shadow-xl, .editorial-macro .shadow-2xl { --tw-shadow: 0 0 #0000; box-shadow: var(--tw-shadow); }`}</style>
          {nodes}
        </div>
      );
    }

    // classic (default)
    if (designV2 && !isEditingMode) {
      // v2: every section after the hero slides up over the previous one with
      // a rounded top edge — a layered, smooth-scroll "sheet" feel.
      return (
        <div className="flex flex-col">
          {nodes.map((node, i) => i === 0 ? node : (
            <motion.div key={i}
              className="relative -mt-10 rounded-t-[2.5rem] overflow-hidden shadow-[0_-18px_40px_-22px_rgba(15,23,42,0.4)]"
              style={{ zIndex: i }}
              initial={reduceMotion ? false : { opacity: 0, y: 48 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.05 }}
              transition={{ duration: 0.7, ease: EASE_SMOOTH }}>
              {node}
            </motion.div>
          ))}
        </div>
      );
    }
    return <div className="flex flex-col">{nodes}</div>;
  }

  // ── Shared lead form ──────────────────────────────────────────────────────
  async function handleLeadSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (isDraft || leadSubmitting) return;
    if (!page) return;

    setLeadSubmitting(true);
    setLeadError(null);
    try {
      const res = await fetch(`/api/landing/${page.id}/lead`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: leadName.trim(),
          phone: leadPhone.trim(),
          email: leadEmail.trim() || undefined,
          message: leadMessage.trim() || undefined,
          ...(viewLang !== SOURCE_LANG ? { lang: viewLang } : {}),
        }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({})) as { error?: string };
        // The server's messages are Hebrew; another page language gets its own words by the kind of failure.
        if (viewLang !== SOURCE_LANG) {
          throw new Error(res.status === 400 ? T.lead.errInvalid : res.status === 403 ? T.lead.errClosed : res.status === 429 ? T.lead.errTooMany : T.lead.errGeneric);
        }
        throw new Error(body.error ?? `שגיאה ${res.status}`);
      }
      setLeadSent(true);
      setLeadName('');
      setLeadPhone('');
      setLeadEmail('');
      setLeadMessage('');
    } catch (err) {
      setLeadError(err instanceof Error && err.message ? err.message : T.lead.errGeneric);
    } finally {
      setLeadSubmitting(false);
    }
  }

  // Shown under every lead form (privacy audit 16.11): who gets the details and that they are optional.
  const leadPrivacyNote = T.lead.privacy(isolate(business_name));

  function renderLeadForm(v3 = false) {
    // Design V3 (Pinkas): same state and submit handler, drawn in the page's paper and ink (landingV3.css).
    if (v3) {
      return (
        <section className="lp3-lead" aria-labelledby="lp3-lead-h" data-rv="">
          <p className="lp3-lead-kick">{T.lead.kicker}</p>
          <h2 id="lp3-lead-h">{T.lead.heading}</h2>
          {leadSent ? (
            <div className="lp3-lead-sent" role="status">
              <span aria-hidden>✓</span>
              <div>
                <p><b>{T.lead.sentTitle}</b></p>
                <p>{T.lead.sentBody}</p>
              </div>
            </div>
          ) : (
            <>
              {isDraft && <p className="lp3-lead-note" role="status">{T.lead.draftNote}</p>}
              <form onSubmit={handleLeadSubmit} className="lp3-lead-form">
                {[
                  { id: 'name', label: T.lead.name, type: 'text', value: leadName, set: setLeadName, placeholder: T.lead.namePh, dir: 'auto' as const, required: true, ac: 'name' },
                  { id: 'phone', label: T.lead.phone, type: 'tel', value: leadPhone, set: setLeadPhone, placeholder: '050-0000000', dir: 'ltr' as const, required: true, ac: 'tel' },
                  { id: 'email', label: T.lead.email, type: 'email', value: leadEmail, set: setLeadEmail, placeholder: 'you@example.com', dir: 'ltr' as const, required: false, ac: 'email' },
                ].map((f) => (
                  <div key={f.id} className="lp3-field">
                    <label htmlFor={`lp3-${f.id}`}>{f.label}</label>
                    <input id={`lp3-${f.id}`} type={f.type} required={f.required} value={f.value} onChange={(e) => f.set(e.target.value)}
                      placeholder={f.placeholder} dir={f.dir} autoComplete={f.ac} disabled={leadSubmitting} />
                  </div>
                ))}
                <div className="lp3-field">
                  <label htmlFor="lp3-msg">{T.lead.message}</label>
                  <textarea id="lp3-msg" rows={3} value={leadMessage} onChange={(e) => setLeadMessage(e.target.value)}
                    placeholder={T.lead.messagePh} dir="auto" disabled={leadSubmitting} />
                </div>
                {leadError && <p className="lp3-lead-err" role="alert">{leadError}</p>}
                <button type="submit" className="lp3-submit" disabled={isDraft || leadSubmitting}>{leadSubmitting ? T.lead.sending : T.lead.submit}</button>
                <p className="lp3-lead-privacy" style={{ fontSize: 13, opacity: 0.75, marginTop: 8 }}>{leadPrivacyNote}</p>
              </form>
            </>
          )}
        </section>
      );
    }
    return (
      <motion.section className="px-6 py-16" style={sectionBgAlt ?? { backgroundColor: '#f8fafc' }}
        variants={V.classic.container} initial="hidden" whileInView="visible" {...VIEW}>
        <div className="max-w-md mx-auto">
          <motion.div variants={V.classic.item} className="text-center mb-8">
            <h2 className="text-2xl font-bold" style={{ color: clrHead }}>השאירו פרטים</h2>
            {divider}
            <p className="mt-3 text-sm" style={{ color: clrBody }}>ניצור איתכם קשר בהקדם</p>
          </motion.div>

          {leadSent ? (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="flex flex-col items-center gap-3 py-10 text-center"
            >
              <div className="w-16 h-16 rounded-full flex items-center justify-center text-3xl shadow-md"
                style={{ backgroundColor: primary, color: textOnColor(primary) }}>✓</div>
              <p className="text-xl font-bold" style={{ color: clrHead }}>פרטיך התקבלו בהצלחה!</p>
              <p className="text-sm" style={{ color: clrBody }}>ניצור איתך קשר בהקדם האפשרי.</p>
            </motion.div>
          ) : (
            <>
              {isDraft && (
                <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-700 text-center font-medium">
                  הדף עדיין בטיוטה — לא ניתן לשלוח פניות דרך הטופס עד לפרסום הדף
                </div>
              )}
              <form onSubmit={handleLeadSubmit} className="flex flex-col gap-4">
                {[
                  { label: 'שם מלא *', type: 'text',  value: leadName,  set: setLeadName,  placeholder: 'ישראל ישראלי',  dir: 'rtl' as const, required: true  },
                  { label: 'טלפון *',  type: 'tel',   value: leadPhone, set: setLeadPhone, placeholder: '050-0000000',    dir: 'ltr' as const, required: true  },
                  { label: 'אימייל',   type: 'email', value: leadEmail, set: setLeadEmail, placeholder: 'you@example.com', dir: 'ltr' as const, required: false },
                ].map(({ label, type, value, set, placeholder, dir, required }) => (
                  <div key={label} className="flex flex-col gap-1.5">
                    <label className="text-sm font-medium" style={{ color: clrHead }}>{label}</label>
                    <input
                      type={type}
                      required={required}
                      value={value}
                      onChange={(e) => set(e.target.value)}
                      placeholder={placeholder}
                      dir={dir}
                      disabled={leadSubmitting}
                      className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none focus:ring-2 transition disabled:opacity-60"
                      style={{ '--tw-ring-color': primary } as React.CSSProperties}
                    />
                  </div>
                ))}
                <div className="flex flex-col gap-1.5">
                  <label className="text-sm font-medium" style={{ color: clrHead }}>הודעה (אופציונלי)</label>
                  <textarea
                    rows={3}
                    value={leadMessage}
                    onChange={(e) => setLeadMessage(e.target.value)}
                    placeholder="ספרו לנו איך נוכל לעזור..."
                    disabled={leadSubmitting}
                    className="w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 outline-none focus:ring-2 transition resize-none disabled:opacity-60"
                    style={{ '--tw-ring-color': primary } as React.CSSProperties}
                  />
                </div>

                {leadError && (
                  <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 text-center">
                    {leadError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={isDraft || leadSubmitting}
                  className="w-full py-3.5 text-base font-bold rounded-xl transition active:scale-95 shadow-md mt-1 disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                  style={{ backgroundColor: primary, color: textOnColor(primary) }}
                >
                  {leadSubmitting ? (
                    <>
                      <svg className="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
                        <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
                        <path d="M12 2a10 10 0 0110 10" strokeLinecap="round" />
                      </svg>
                      שולח...
                    </>
                  ) : 'שליחה'}
                </button>
                <p className="text-xs text-slate-500 leading-relaxed mt-2">{leadPrivacyNote}</p>
              </form>
            </>
          )}
        </div>
      </motion.section>
    );
  }

  // ── Design V3 hand-over: everything LandingV3 needs, nothing more ──────────
  function buildV3Ctx(): V3Ctx {
    const heroSubtitle = heroTagline ?? '';
    // README part 143: Google reviews (the section's quiet switch is REVIEWS_SECTION_ID in hidden_sections)
    const googleReviews = pageGoogle?.reviews ?? null;
    const reviewsHidden = sectionHidden(REVIEWS_SECTION_ID);
    const realReviewsShown = !!googleReviews && !reviewsHidden;
    const typedTestimonials = (ai_content.testimonials ?? []).some((t) => t.quote && !t.quote.includes('הכנס כאן') && !t.quote.includes('ציטוט אמיתי'));
    return {
      businessName: business_name,
      logoUrl: logo_url,
      // the number to call: the business card's when the page is linked (WhatsApp keeps the page's own number)
      phone: cardPractical.phone || phone,
      email: ctaEmail,
      address: cardPractical.address,
      hours: cardPractical.hours,
      areas: cardPractical.areas,
      facebookUrl: facebook_url,
      instagramUrl: instagram_url,
      hero: { title: ai_content.hero?.title ?? business_name, subtitle: heroSubtitle, cta: ctaText },
      about: ai_content.about ? { heading: ai_content.about.heading ?? '', content: ai_content.about.content ?? '' } : null,
      aboutImage: legacyImages[1] || null,
      imageInfo: imgMeta,
      decorativeImages: page!.image_source === 'ai',
      services: services.map((sv) => ({ id: sv.id, title: sv.title, description: sv.description })),
      serviceImages: services.map((_, i) => serviceImageSource[i] || null),
      galleryUrls,
      heroImageUrl,
      process: ai_content.process_steps ?? [],
      // real Google reviews replace the typed testimonials, never mixed with them (README part 143)
      testimonials: realReviewsShown ? [] : ai_content.testimonials ?? [],
      faq: faqList,
      faqEdit,
      badges: (ai_content.trust_badges ?? []).map((b) => b.label),
      template: isHealth ? 'health' : 'general',
      order: pageOrder,
      team: ai_content.team ?? [],
      teamHeading: T.health.team,
      spokenLanguages: ai_content.spoken_languages?.length ? ai_content.spoken_languages : SPOKEN_LANGUAGES_DEFAULT,
      practical: { ...(ai_content.practical_info ?? {}), parking: cardPractical.parking, accessibility: cardPractical.accessibility },
      cardFacts: cardPractical.fromCard,
      reviewsSlot: googleReviews && (!reviewsHidden || (isEditingMode && !!canEdit)) ? (
        <SectionEditorWrapper isEditing={isEditingMode && !!canEdit} isHidden={reviewsHidden} label={T.reviews.fromGoogle}
          onToggleHide={() => { void toggleSectionVisibility(REVIEWS_SECTION_ID); }}>
          <GoogleReviews reviews={googleReviews} t={T}
            editNote={isEditingMode && canEdit && typedTestimonials ? 'הביקורות מגוגל מוצגות במקום ההמלצות שכתבתם. כדי להציג את ההמלצות שלכם, הסתירו את הביקורות מגוגל.' : null} />
        </SectionEditorWrapper>
      ) : null,
      galleryExtra: pageGoogle?.linked && canEdit ? (
        <button type="button" className="gpick-open" onClick={() => setGooglePickOpen(true)}>
          <ImagePlus size={18} aria-hidden /> תמונות מהכרטיס בגוגל
        </button>
      ) : null,
      headings: isHealth ? {
        services: T.health.services,
        process: T.health.process,
        testimonials: T.health.testimonials,
        faq: T.health.faq,
      } : {
        services: ai_content.services_heading || T.headings.services,
        process: ai_content.process_heading || T.headings.process,
        testimonials: ai_content.testimonials_heading || T.headings.testimonials,
        faq: ai_content.faq_heading || T.headings.faq,
      },
      closing: {
        headline: isHealth ? T.closingHealth : T.closingGeneral(isolate(business_name)),
        subline: ai_content.cta_banner_subline || '',
        waMessage: !useExternalLink && waUrl ? waMessage : null,
      },
      primary, secondary, accent, bgTint: bgLightTint,
      headingFont, bodyFont, vibe,
      isEditing: isEditingMode && !!canEdit, canEdit: !!canEdit,
      reduceMotion: !!reduceMotion, topPad: isDraft ? 112 : 64,
      ctaHref: primaryCtaHref, ctaIcon, isWhatsApp: !useExternalLink,
      serviceHref: (title: string) => {
        const u = buildWhatsAppUrl(waNumber, T.waService(title));
        return !useExternalLink && u ? u : primaryCtaHref;
      },
      onCta: (href: string) => handleCtaClick(href),
      editContact: isEditingMode && canEdit ? () => setContactOpen(true) : null,
      getEdit, setEdit,
      openImageModal,
      removeGalleryImage: (i: number) => { void removeGalleryImage(i); },
      isHidden: (ids: string[]) => ids.some((id) => sectionHidden(id)),
      toggleHidden: (ids: string[]) => {
        const off = ids.find((id) => offByDefault.includes(id as never));
        if (off) { void toggleSectionVisibility(`${off}:on`); return; }
        const hiddenNow = ids.find((id) => hiddenSections.includes(id));
        const inComposition = (ai_content.layout_composition ?? []).find((id) => ids.includes(id));
        void toggleSectionVisibility(hiddenNow ?? inComposition ?? ids[0]);
      },
      maxGallery: MAX_GALLERY_IMAGES,
      EditableText, EditableImage, SectionWrap: SectionEditorWrapper,
      headerExtra: canEdit && user?.email
        ? <WalletBadge email={user.email} refreshKey={creditsRefreshKey} onLoad={setCredits} />
        : null,
      leadForm: enable_form ? renderLeadForm(true) : null,
      legal: (
        <PageLegalFooter
          variant="v3"
          lang={viewLang}
          businessName={business_name}
          phone={ai_content.contact?.phone || phone_number || undefined}
          email={ai_content.contact?.email || undefined}
          address={ai_content.contact?.address || undefined}
          accent={accent}
          extraBottomPad={whiteLabel && toolbarVisible}
        />
      ),
      credit: whiteLabel ? null : (
        <div className={`lp3-credit${toolbarVisible ? ' pad' : ''}`}>
          <a href={CREDIT_URL} lang={viewLang}><LandoMark size={16} /> {T.credit}</a>
        </div>
      ),
      waIcon: <WhatsAppIcon size={20} />,
      lang: viewLang,
      dir: viewDir,
      t: T,
      langSwitch: switchLangs.length > 1 ? (
        <LangMenu current={viewLang} langs={switchLangs} base={langBase} label={T.langNavLabel}
          drafts={visibleTranslations.filter((t) => t.status === 'draft').map((t) => t.lang)}
          onPick={(l, href) => { rememberLangChoice(page!.slug, l); navigate(href + window.location.search); window.scrollTo(0, 0); }} />
      ) : null,
    };
  }

  // ─────────────────────────────────────────────────────────────────────────
  const ogDescription =
    heroTagline ||
    ai_content.about?.content?.slice(0, 150) ||
    'דף נחיתה מקצועי';

  // JSON-LD (LocalBusiness + FAQPage) is emitted by the server only
  // (og.controller.ts) — emitting it here too would duplicate it.

  const toolbarVisible = !!canEdit;
  const fabBottom = toolbarVisible ? 'bottom-20' : 'bottom-6';

  // README part 150: the tab title as ONE string (src/shared/pageText.ts, the same rule as the server shell).
  // It used to be `{title}{suffix}`: react-helmet-async hands React 19 an array, React renders an EMPTY
  // <title>, and the published page had no name in the tab.
  const pageTitle = buildPageTitle({
    seoTitle: ai_content.seo_title,
    businessName: business_name,
    descriptor: ai_content.services_heading,
    lang: viewLang,
    whiteLabel: !!whiteLabel,
  });

  return (
    <ImageInfoCtx.Provider value={{ meta: imgMeta, business: business_name, decorative: page.image_source === 'ai' }}>
    <div dir="rtl" className={`lp-root min-h-screen bg-white ${fontClass}`} style={{ fontFamily: `${bodyFont}, system-ui, sans-serif` }}>
      {/* README part 150: keyboard and screen-reader visitors jump past the header straight to the content. */}
      <a href="#page-content" className="lp-skip" dir={viewDir}>{T.skipToContent}</a>
      <Helmet>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link href="https://fonts.googleapis.com/css2?family=Frank+Ruhl+Libre:wght@400;500;700;900&family=Assistant:wght@300;400;600;700&family=Heebo:wght@300;400;500;700;800;900&family=Rubik:wght@300;400;500;700;800&display=swap" rel="stylesheet" />
        <style>{`.lp-root h1,.lp-root h2,.lp-root h3{font-family:${headingFont},system-ui,sans-serif}.lp-skip{position:fixed;top:8px;inset-inline-start:8px;z-index:200;padding:10px 16px;border-radius:10px;background:#fff;color:#0f172a;font-weight:700;font-size:15px;box-shadow:0 4px 18px rgba(15,23,42,.25);outline:3px solid #2563eb;outline-offset:2px;transform:translateY(-160%);transition:transform .15s}.lp-skip:focus,.lp-skip:focus-visible{transform:none}#page-content:focus{outline:none}`}</style>
        {/* White-label is a PAID perk (the 10-page bundle's bonus, previously
            the agency plan's): when it's on, the "| Pagey" suffix
            must be gone here too. The server-rendered <title> in
            og.controller.ts already respected whiteLabel, but this Helmet tag
            overwrote it in the browser, so paying agency customers still saw
            "| Pagey" in the tab — the perk was sold and only half-delivered.
            (Two independent passes today hit this same bug — logic below is
            the merged, equivalent fix.) */}
        <title>{pageTitle}</title>
        <html lang={viewLang} dir={viewDir} />
        <link rel="canonical" href={langPath(page.canonical_url ?? shareUrl(page.slug, page.subdomain), viewLang)} />
        <meta name="robots" content={isDraft ? 'noindex,nofollow' : 'index,follow'} />
        <meta name="description" content={ai_content.seo_description ?? ogDescription} />
        <meta property="og:title" content={(ai_content.seo_title || business_name || 'דף נחיתה')} />
        <meta property="og:description" content={ai_content.seo_description ?? ogDescription} />
        <meta property="og:type" content="website" />
        {heroImageUrl && <meta property="og:image" content={heroImageUrl} />}
        <meta property="og:locale" content={({ fr: 'fr_FR', en: 'en_US', ru: 'ru_RU' } as Record<string, string>)[viewLang] ?? 'he_IL'} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={(ai_content.seo_title || business_name || 'דף נחיתה')} />
        <meta name="twitter:description" content={ai_content.seo_description ?? ogDescription} />
        {heroImageUrl && <meta name="twitter:image" content={heroImageUrl} />}
      </Helmet>

      {!designV3 && (
      <header className={`fixed top-0 inset-x-0 z-50 h-16 transition-all duration-300 ${
        designV2 && heroV2On() && !scrolled
          ? 'bg-transparent border-b border-transparent'
          : 'backdrop-blur-md bg-white/80 border-b border-slate-100/60 shadow-sm'}`}>
        <div className="max-w-5xl mx-auto h-full flex items-center justify-between px-4">
          <a href={primaryCtaHref} target="_blank" rel="noopener noreferrer" onClick={() => handleCtaClick()}
            className="text-sm font-semibold px-4 py-2 transition hover:opacity-90 active:scale-95"
            style={designV2 && heroV2On() && !scrolled
              ? { backgroundColor: 'rgba(255,255,255,0.18)', color: heroOnGradient, border: `1px solid ${heroOnGradient}55`, borderRadius: '999px', backdropFilter: 'blur(6px)' }
              : { backgroundColor: primary, color: onPrimary, borderRadius: designV2 ? '999px' : vibe === 'luxury' ? '4px' : '10px' }}>
            {ctaText}
          </a>
          {canEdit && user?.email && (
            <WalletBadge
              email={user.email}
              refreshKey={creditsRefreshKey}
              onLoad={setCredits}
            />
          )}
          <div className="flex items-center gap-2.5 min-w-0">
            {logo_url && <img src={logo_url} alt={business_name} className="h-8 w-8 rounded-lg object-contain flex-shrink-0" />}
            <span className="font-bold text-slate-800 text-sm truncate transition-colors duration-300"
              style={designV2 && heroV2On() && !scrolled ? { color: heroOnGradient } : undefined}><Bidi text={business_name} /></span>
          </div>
        </div>
      </header>
      )}

      {/* Draft banner — visible to all visitors when page is in draft.
          The copy must stay TRUE: a draft page is served by the public,
          unauthenticated GET /api/landing/:slug, so anyone holding the link
          sees the full page. What a draft cannot do is receive submissions —
          the lead endpoint rejects them server-side (lead.controller.ts). */}
      {isDraft && (
        <div className="fixed top-16 inset-x-0 z-40 flex items-center justify-between gap-3 px-4 py-2.5 bg-amber-50 border-b border-amber-200 shadow-sm">
          <div className="flex items-center gap-2 text-sm text-amber-800 font-medium min-w-0">
            <svg viewBox="0 0 20 20" fill="currentColor" className="w-4 h-4 flex-shrink-0 text-amber-500" aria-hidden>
              <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
            </svg>
            <span className="truncate">הדף במצב טיוטה: גלוי לכל מי שיש לו הקישור, אך לא ניתן לשלוח דרכו פניות עד לפרסום</span>
          </div>
          {canEdit && page.accessRole === 'editor' && (
            <span className="flex-shrink-0 text-xs font-medium text-amber-900">רק בעלי החשבון יכולים לפרסם את הדף</span>
          )}
          {canEdit && page.accessRole !== 'editor' && (
            <button
              onClick={openPublishFlow}
              className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-white transition active:scale-95 shadow-sm whitespace-nowrap"
              style={{ backgroundColor: '#f59e0b' }}>
              שחרר דף לאוויר ←
            </button>
          )}
        </div>
      )}

      {designV3 ? (
        <React.Suspense fallback={<div className="min-h-screen" style={{ backgroundColor: '#faf6ee' }} />}>
          <LandingV3 ctx={buildV3Ctx()} />
        </React.Suspense>
      ) : (
      <>
      <main id="page-content" tabIndex={-1}>
      {/* Dynamic layout body */}
      {renderLayout()}

      {/* Lead capture form */}
      {enable_form && renderLeadForm()}

      {/* Visit us: address / hours / map — a fixed trust section, independent
          of the AI block-composition engine (see renderVisitUsSection). */}
      {renderVisitUsSection()}
      </main>

      {/* Contact footer */}
      <footer className="bg-slate-900 text-white px-6 py-16">
        <div className="max-w-md mx-auto flex flex-col items-center gap-6 text-center">
          <h2 className="text-xl font-bold">בואו נדבר</h2>
          <div className="w-10 h-0.5" style={{ backgroundImage: `linear-gradient(to right, ${primary}, ${accent})` }} />
          <div className="flex flex-col gap-3 w-full text-sm">
            {(ai_content.contact?.phone || phone_number) && (
              <div className="flex items-center justify-center gap-2 text-slate-300">
                <Phone size={15} className="flex-shrink-0" style={{ color: accent }} />
                <span dir="ltr">{ai_content.contact?.phone || phone_number}</span>
              </div>
            )}
            {ai_content.contact?.email && (
              <div className="flex items-center justify-center gap-2 text-slate-300">
                <Mail size={15} className="flex-shrink-0" style={{ color: accent }} />
                <a href={`mailto:${ai_content.contact.email}`} className="hover:text-white transition" dir="ltr">
                  {ai_content.contact.email}
                </a>
              </div>
            )}
          </div>

          {(facebook_url || instagram_url) && (
            <div className="flex items-center gap-4">
              {facebook_url && (
                <a href={facebook_url} target="_blank" rel="noopener noreferrer"
                  className="flex items-center justify-center w-10 h-10 rounded-full bg-slate-700 hover:bg-slate-600 transition" aria-label="Facebook">
                  <FacebookIcon size={18} style={{ color: accent }} />
                </a>
              )}
              {instagram_url && (
                <a href={instagram_url} target="_blank" rel="noopener noreferrer"
                  className="flex items-center justify-center w-10 h-10 rounded-full bg-slate-700 hover:bg-slate-600 transition" aria-label="Instagram">
                  <InstagramIcon size={18} style={{ color: accent }} />
                </a>
              )}
            </div>
          )}

          <a href={primaryCtaHref} target="_blank" rel="noopener noreferrer" onClick={() => handleCtaClick()}
            className="flex items-center gap-3 w-full max-w-xs justify-center py-4 text-white font-bold shadow-lg transition active:scale-95 mt-2"
            style={{ backgroundColor: useExternalLink ? primary : '#25D366', borderRadius: '16px' }}>
            {ctaIcon}{ctaText}
          </a>
        </div>
      </footer>
      </>
      )}

      {!designV3 && (<>
      {/* Per-page terms of use + accessibility statement, in the page owner's
          own name. Accessibility duties attach to the business that owns the
          page, not to Pagey — see components/PageLegalFooter.tsx. */}
      <PageLegalFooter
        businessName={business_name}
        phone={ai_content.contact?.phone || phone_number || undefined}
        email={ai_content.contact?.email || undefined}
        address={ai_content.contact?.address || undefined}
        accent={accent}
        extraBottomPad={whiteLabel && toolbarVisible}
      />

      {/* Viral credit line — hidden for owners who paid for white-label (the 10-page bundle) */}
      {!whiteLabel && (
        <div className={`bg-white py-4 text-center ${toolbarVisible ? 'pb-20' : ''}`}>
          <a href={CREDIT_URL} className="inline-flex items-center gap-1.5 text-xs text-gray-400 hover:text-gray-700 transition-colors">
            <LandoMark size={16} />
            נוצר באמצעות Pagey
          </a>
        </div>
      )}
      </>)}

      {designV2 && !designV3 && <ScrollProgress color={primary} />}

      {/* Primary CTA FAB — WhatsApp or external link */}
      {!showFab ? null : designV2 ? (
        <motion.a href={primaryCtaHref} target="_blank" rel="noopener noreferrer" onClick={() => handleCtaClick()}
          aria-label={useExternalLink ? ctaText : T.waFabLabel}
          initial={reduceMotion ? false : { scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 18, delay: 1.2 }}
          whileHover={reduceMotion ? undefined : { scale: 1.06 }} whileTap={reduceMotion ? undefined : { scale: 0.95 }}
          className={`fixed ${fabBottom} ${viewDir === 'ltr' ? 'right-6' : 'left-6'} z-50 flex items-center justify-center gap-2.5 h-14 w-14 sm:w-auto sm:px-6 rounded-full text-white font-bold text-sm`}
          style={{ backgroundColor: useExternalLink ? primary : '#25D366', boxShadow: '0 14px 34px -8px rgba(0,0,0,0.4)' }}>
          <span className="absolute inset-0 rounded-full animate-ping motion-reduce:animate-none opacity-25 pointer-events-none"
            style={{ backgroundColor: useExternalLink ? primary : '#4ade80' }} />
          <span className="relative hidden sm:inline">{useExternalLink ? ctaText : T.waFab}</span>
          <span className="relative">{useExternalLink ? fabIcon(22) : <WhatsAppIcon size={26} />}</span>
        </motion.a>
      ) : (
      <a href={primaryCtaHref} target="_blank" rel="noopener noreferrer" onClick={() => handleCtaClick()}
        aria-label={useExternalLink ? ctaText : T.waFabLabel}
        className={`fixed ${fabBottom} ${viewDir === 'ltr' ? 'right-6' : 'left-6'} z-50 flex items-center justify-center w-14 h-14 rounded-full text-white shadow-xl transition-all duration-300`}
        style={{ backgroundColor: useExternalLink ? primary : '#25D366' }}>
        <span className="absolute inset-0 rounded-full animate-ping motion-reduce:animate-none opacity-30"
          style={{ backgroundColor: useExternalLink ? primary : '#4ade80' }} />
        {useExternalLink ? fabIcon(24) : <WhatsAppIcon size={26} />}
      </a>
      )}

      {/* Secondary WhatsApp FAB — only shown on external-link pages as a contact fallback, and only when a real WhatsApp number exists */}
      {useExternalLink && waUrl && (
        <a href={waUrl} target="_blank" rel="noopener noreferrer" onClick={() => handleCtaClick(waUrl)}
          aria-label="פתח שיחת WhatsApp"
          className={`fixed ${designV2 ? (toolbarVisible ? 'bottom-36' : 'bottom-24') : fabBottom} ${designV2 ? 'left-6' : 'left-24'} z-50 flex items-center justify-center w-12 h-12 rounded-full text-white shadow-lg transition-all duration-300`}
          style={{ backgroundColor: '#25D366' }}>
          <WhatsAppIcon size={22} />
        </a>
      )}

      {/* ── Checkout modal ──────────────────────────────────────────────────── */}
      {(checkoutStatus === 'modal' || checkoutStatus === 'paying') && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
          <div className="relative w-full max-w-md max-h-[92vh] rounded-2xl bg-white shadow-2xl overflow-hidden flex flex-col" dir="rtl">

            {/* Close — a direct child of the non-scrolling outer box (not the
                scrollable content below), so it stays reachable even when the
                form is long enough to scroll on a short mobile viewport. */}
            {checkoutStatus !== 'paying' && (
              <button
                onClick={() => setCheckoutStatus('idle')}
                className="absolute top-4 left-4 z-10 w-10 h-10 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 transition text-xl leading-none"
                aria-label="סגור">×</button>
            )}

            {/* Scrollable body — the pay button used to be able to overflow
                below the viewport on mobile with nothing scrollable to reach
                it (this div previously had no height cap or scroll of its
                own). Now the whole form scrolls inside a capped-height box. */}
            <div className="overflow-y-auto">
              {/* Coloured top strip */}
              <div className="h-1.5 w-full" style={{ backgroundImage: `linear-gradient(to left, ${primary}, ${accent})` }} />

              <div className="p-7 flex flex-col gap-5">
                {/* Header */}
              <div className="text-center pt-1">
                <div className="text-3xl mb-2">🔒</div>
                <h2 className="text-xl font-extrabold text-slate-900">שחרור דף לאוויר</h2>
                <p className="text-sm text-slate-500 mt-1">הדף שלך מוכן — השלם תשלום כדי לפרסם</p>
              </div>

              {/* Why a charge — the page-publish balance was checked and is
                  empty, shown BEFORE the price so the user isn't surprised. */}
              <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 text-center leading-relaxed">
                {planStatus
                  ? `יתרת הדפים שלך לפרסום היא 0, ולכן פרסום הדף הזה עולה ₪${PRICING.singlePage.price}.`
                  : 'לא הצלחנו לקרוא את יתרת הדפים שלך, ולכן נדרש תשלום חד־פעמי על הדף הזה.'}
              </div>

              {/* Price summary */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-700">שחרור דף נחיתה לשנה</span>
                  {publishQuote ? (
                    <span className="text-left">
                      <span className="text-sm text-slate-400 line-through">₪{PRICING.singlePage.price}</span>{' '}
                      <span className="text-xl font-extrabold text-emerald-600">₪{publishQuote.finalAmount}</span>
                    </span>
                  ) : (
                    <span className="text-xl font-extrabold text-slate-900">₪{PRICING.singlePage.price}</span>
                  )}
                </div>
                <div className="border-t border-slate-200 pt-2.5 flex flex-col gap-1.5 text-sm text-slate-600">
                  {[
                    'פרסום מיידי — גלוי לציבור',
                    'טפסי יצירת קשר פעילים',
                    'תוקף לשנה מלאה',
                    '10 קרדיטי AI במתנה',
                  ].map((item) => (
                    <div key={item} className="flex items-center gap-2">
                      <span className="text-emerald-500 font-bold text-base leading-none">✓</span>
                      {item}
                    </div>
                  ))}
                </div>
              </div>

              {/* Cheaper-per-page alternative, stated honestly BEFORE payment
                  rather than after: a bundle is a better deal from the 5th page
                  on, and hiding that would be selling the expensive option to
                  someone we know we could serve for less. */}
              <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 text-center leading-relaxed">
                מפרסמים כמה דפים? <Link to="/dashboard?bundles=1" className="font-semibold text-[#2E63F6] hover:underline">חבילת דפים</Link> מוזילה את המחיר לדף ל־₪{perPage('bundle5')} ({PRICING.bundle5.pages} דפים) או ₪{perPage('bundle10')} ({PRICING.bundle10.pages} דפים).
              </div>

              {/* Secure redirect notice — card details are entered on SUMIT's
                  secure page, never here (PCI-safe). */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex items-start gap-3">
                <span className="text-xl leading-none mt-0.5">🔐</span>
                <p className="text-sm text-slate-600 leading-relaxed">
                  התשלום מתבצע בעמוד המאובטח של <span className="font-semibold">סאמיט</span>. נעביר אותך לשם להזנת פרטי הכרטיס, וחשבונית מס תישלח אליך אוטומטית.
                </p>
              </div>

              {/* Coupon — optional, and purely a price preview until startPayment
                  re-validates it server-side. */}
              <CouponField purpose="publish" references={[page.id]} onChange={setPublishCoupon} />

              {/* Cancellation disclosure + required acknowledgment. Must stay
                  ABOVE the pay button and must gate it — see RefundAck. */}
              <RefundAck variant="publish" checked={refundAck} onChange={setRefundAck} />

              {/* Error message — surfaces a failed publish instead of silently closing */}
              {checkoutError && (
                <div className="w-full rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 text-center">
                  {checkoutError}
                </div>
              )}

              {/* Pay CTA */}
              <button
                onClick={checkout}
                disabled={checkoutStatus === 'paying' || !refundAck}
                className="w-full py-4 rounded-xl text-base font-extrabold text-white transition active:scale-95 disabled:opacity-80 disabled:cursor-not-allowed flex items-center justify-center gap-2.5 shadow-lg"
                style={{ backgroundColor: (checkoutStatus === 'paying' || !refundAck) ? '#94a3b8' : primary }}>
                {checkoutStatus === 'paying' ? (
                  <>
                    <svg className="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
                      <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
                      <path d="M12 2a10 10 0 0110 10" strokeLinecap="round" />
                    </svg>
                    מעביר לתשלום מאובטח...
                  </>
                ) : `המשך לתשלום מאובטח — ${publishQuote ? publishQuote.finalAmount : PRICING.singlePage.price} ש״ח`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Plan lookup — brief spinner while we fetch a fresh plan snapshot ──── */}
      {checkoutStatus === 'loadingPlan' && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
          <div className="w-full max-w-xs rounded-2xl bg-white shadow-2xl p-8 flex flex-col items-center gap-3" dir="rtl">
            <svg className="animate-spin w-7 h-7 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
              <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
              <path d="M12 2a10 10 0 0110 10" strokeLinecap="round" />
            </svg>
            <p className="text-sm text-slate-500">בודקים את המסלול שלך...</p>
          </div>
        </div>
      )}

      {/* ── Plan-covered publish confirmation ───────────────────────────────────
          Shown when a fresh /api/users/plan check found an active plan with a
          free live-page slot. Nothing publishes until the user explicitly
          clicks the confirm button below — no silent balance spend. ──────── */}
      {(checkoutStatus === 'confirm' || checkoutStatus === 'confirmPaying') && planStatus && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
          <div className="relative w-full max-w-md max-h-[92vh] rounded-2xl bg-white shadow-2xl overflow-hidden flex flex-col" dir="rtl">
            {/* Close — direct child of the non-scrolling outer box, same fix
                pattern already applied to the publish checkout modal (2026-09-14
                pre-launch audit: this modal had the identical overflow-hidden
                + no-height-cap bug that made the pay button unreachable on
                short mobile viewports). */}
            {checkoutStatus !== 'confirmPaying' && (
              <button
                onClick={() => setCheckoutStatus('idle')}
                className="absolute top-4 left-4 z-10 w-10 h-10 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 transition text-xl leading-none"
                aria-label="סגור">×</button>
            )}
            <div className="overflow-y-auto">
              <div className="h-1.5 w-full" style={{ backgroundImage: `linear-gradient(to left, ${primary}, ${accent})` }} />
              <div className="p-7 flex flex-col gap-5">

              <div className="text-center pt-1">
                <div className="text-3xl mb-2">✅</div>
                <h2 className="text-xl font-extrabold text-slate-900">שחרור דף לאוויר — כלול ביתרה שלך</h2>
                <p className="text-sm text-slate-500 mt-1">אין תשלום נוסף — הפרסום ינוכה מיתרת הדפים שרכשת</p>
              </div>

              {/* Plan balance — exactly what will happen, in plain numbers */}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 flex flex-col gap-2.5 text-sm">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-700">יתרת דפים לפרסום</span>
                  <span className="font-extrabold text-slate-900">{planStatus.pageCredits}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-600">הפרסום הזה ינכה</span>
                  <span className="font-semibold text-slate-800">דף אחד</span>
                </div>
                <div className="border-t border-slate-200 pt-2.5 flex items-center justify-between">
                  <span className="text-slate-600">יישארו לך לאחר הפרסום</span>
                  <span className="font-bold text-emerald-600">
                    {planStatus.pageCredits - 1} דפים לפרסום
                  </span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-sm text-slate-600 leading-relaxed text-center">
                פרסום הדף ינכה דף אחד מיתרת הדפים שרכשת — יישארו לך {planStatus.pageCredits - 1} דפים לפרסום.
                היתרה אינה פגה ואינה מתחדשת חודשית: מה שרכשתם נשאר עד שתשתמשו בו.
              </div>

              {checkoutError && (
                <div className="w-full rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-600 text-center">
                  {checkoutError}
                </div>
              )}

              <div className="flex flex-col gap-2.5">
                <button
                  onClick={confirmBalancePublish}
                  disabled={checkoutStatus === 'confirmPaying'}
                  className="w-full py-4 rounded-xl text-base font-extrabold text-white transition active:scale-95 disabled:opacity-80 flex items-center justify-center gap-2.5 shadow-lg"
                  style={{ backgroundColor: checkoutStatus === 'confirmPaying' ? '#94a3b8' : primary }}>
                  {checkoutStatus === 'confirmPaying' ? (
                    <>
                      <svg className="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden>
                        <circle cx="12" cy="12" r="10" strokeOpacity="0.25" />
                        <path d="M12 2a10 10 0 0110 10" strokeLinecap="round" />
                      </svg>
                      מפרסמים את הדף...
                    </>
                  ) : 'אשר ופרסם עכשיו'}
                </button>
                {checkoutStatus !== 'confirmPaying' && (
                  <button
                    onClick={() => setCheckoutStatus('idle')}
                    className="w-full py-2.5 rounded-xl text-sm font-semibold text-slate-500 hover:bg-slate-50 transition">
                    ביטול
                  </button>
                )}
              </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Publish — the page is the one included in the Google-promotion product:
          no price, no credit; one explicit click publishes it. ──────────────── */}
      {(checkoutStatus === 'included' || checkoutStatus === 'includedPublishing') && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="included-publish-title">
          <div className="relative w-full max-w-sm max-h-[92vh] rounded-2xl bg-white shadow-2xl overflow-hidden flex flex-col" dir="rtl">
            {checkoutStatus !== 'includedPublishing' && (
              <button
                onClick={() => setCheckoutStatus('idle')}
                className="absolute top-4 left-4 z-10 w-10 h-10 flex items-center justify-center rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 transition text-xl leading-none"
                aria-label="סגור">×</button>
            )}
            <div className="h-1.5 w-full bg-emerald-500 shrink-0" />
            <div className="p-7 flex flex-col gap-4 overflow-y-auto">
              <h2 id="included-publish-title" className="text-xl font-extrabold text-slate-900 pl-10">{includedPageCopy(includedAccess).title}</h2>
              <p className="text-sm text-slate-600 leading-relaxed">{includedPageCopy(includedAccess).line}</p>
              <p className="text-sm text-slate-500 leading-relaxed">{includedPageCopy(includedAccess).after}</p>
              {checkoutError && <p className="text-sm text-red-600" role="alert">{checkoutError}</p>}
              <button
                onClick={publishIncluded}
                disabled={checkoutStatus === 'includedPublishing'}
                className="w-full min-h-[48px] rounded-xl text-white font-bold text-base transition disabled:cursor-not-allowed"
                style={{ backgroundColor: checkoutStatus === 'includedPublishing' ? '#94a3b8' : primary }}>
                {checkoutStatus === 'includedPublishing' ? 'מפרסמים…' : 'פרסמו את הדף'}
              </button>
              {checkoutStatus !== 'includedPublishing' && (
                <button onClick={() => setCheckoutStatus('idle')} className="w-full min-h-[44px] text-sm text-slate-500 hover:text-slate-700">לא עכשיו</button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Publish success — explicit confirmation instead of the modal just
          silently disappearing once the page's status flips to 'published'. */}
      {checkoutStatus === 'done' && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
          <div className="relative w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden" dir="rtl">
            <div className="h-1.5 w-full bg-emerald-500" />
            <div className="p-7 flex flex-col items-center gap-4 text-center">
              <div className="text-4xl">🎉</div>
              <h2 className="text-xl font-extrabold text-slate-900">הדף פורסם בהצלחה!</h2>
              <p className="text-sm text-slate-500">
                {publishedIncluded
                  ? includedPageCopy(includedAccess).success
                  : planStatus && planStatus.pageCredits > 0
                  ? `נוכה דף אחד מיתרת הדפים שלך — נשארו ${planStatus.pageCredits - 1}. הדף כעת גלוי לציבור.`
                  : 'הדף כעת גלוי לציבור.'}
              </p>
              <div className="w-full flex flex-col gap-2.5">
                <button
                  onClick={async () => {
                    const url = shareUrl(page.slug, page.subdomain);
                    // Native share sheet when available (WhatsApp, Messages,
                    // etc. — this is exactly the moment a business owner wants
                    // to send the fresh link to someone), clipboard as the
                    // fallback everywhere else.
                    if (navigator.share) {
                      try {
                        await navigator.share({ title: business_name, url });
                        return;
                      } catch { /* cancelled or unsupported mid-call — fall through to copy */ }
                    }
                    try {
                      await navigator.clipboard.writeText(url);
                      setLinkCopied(true);
                      setTimeout(() => setLinkCopied(false), 2000);
                    } catch { /* clipboard unavailable — ignore, link is shown in the address bar too */ }
                  }}
                  className="w-full py-2.5 rounded-xl text-sm font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition active:scale-95 flex items-center justify-center gap-2">
                  <Share2 size={15} />
                  {linkCopied ? 'הקישור הועתק! ✓' : 'שיתוף הדף'}
                </button>
                <Link
                  to="/dashboard?area=inquiries" reloadDocument
                  className="w-full py-2.5 rounded-xl text-sm font-semibold border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 transition active:scale-95 text-center">
                  צפייה בלידים
                </Link>
                <button
                  onClick={() => setCheckoutStatus('idle')}
                  className="w-full py-3 rounded-xl text-sm font-extrabold transition active:scale-95 shadow-lg"
                  style={{ backgroundColor: primary, color: onPrimary }}>
                  מעולה
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── Photos from the Google listing (README part 143) ───────────────── */}
      {googlePickOpen && pageGoogle?.linked && canEdit && (
        <GooglePhotosPicker api={googlePhotosApi} primaryColor={primary} onClose={() => setGooglePickOpen(false)}
          onAdded={(userImages, _added, warning) => {
            setGooglePickOpen(false);
            setImageNote(warning);
            setPage((prev) => (prev ? { ...prev, user_images: userImages } : prev));
            setSaveStatus('saved');
            setTimeout(() => setSaveStatus('idle'), 2500);
          }} />
      )}

      {/* ── Image selector modal ────────────────────────────────────────────── */}
      <ImageSelectorModal
        isOpen={imageModalSlot !== null}
        pageId={page.id}
        slot={imageModalSlot ?? ''}
        initialPrompt={imageModalPrompt}
        currentSrc={(() => {
          const sl = imageModalSlot ?? '';
          if (sl === 'hero') return heroImageUrl;
          if (sl.startsWith('service_')) {
            const i = parseInt(sl.slice(8), 10);
            return (isAiFormat ? iconUrls[i] : legacyImages[i + 2]) || null;
          }
          if (sl.startsWith('gallery_')) return galleryUrls[parseInt(sl.slice(8), 10)] || null;
          return null;
        })()}
        credits={credits}
        primaryColor={primary}
        onClose={() => setImageModalSlot(null)}
        onImageUpdated={handleImageUpdated}
      />

      {/* ── Edit toolbar — shown only to page owner / admin ─────────────────── */}
      {/* README part 160: on a phone (below sm) "שמור שינויים" is always on screen and fills the free width;
          "לאזור אישי" and the AI rewrites move into the "עוד" sheet. sm and up: the full bar as before. */}
      {toolbarVisible && (
        <div data-edit-toolbar className="fixed bottom-0 inset-x-0 z-50 flex items-center justify-between gap-2 px-3 sm:px-5 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] sm:py-3 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_24px_rgba(0,0,0,0.08)]">
          <div className="flex items-center gap-2 flex-shrink-0">
            <Link
              to="/dashboard"
              className={`${isEditingMode ? 'hidden sm:flex' : 'flex'} min-h-[44px] items-center gap-2 px-4 rounded-xl text-sm font-semibold bg-slate-900 text-white hover:bg-slate-800 transition active:scale-95`}>
              <LayoutDashboard size={15} aria-hidden />
              לאזור אישי
            </Link>
            <button
              onClick={() => {
                if (isEditingMode) { setEdits({}); setFaqDraft(null); }
                setIsEditingMode((v) => !v);
              }}
              className="flex min-h-[44px] items-center gap-2 px-3 sm:px-4 rounded-xl text-sm font-semibold transition active:scale-95"
              style={{
                backgroundColor: isEditingMode ? '#f1f5f9' : primary,
                color: isEditingMode ? '#475569' : textOnColor(primary),
              }}>
              <Pencil size={15} aria-hidden />
              {isEditingMode ? <><span className="sm:hidden">ביטול</span><span className="hidden sm:inline">ביטול עריכה</span></> : 'עריכת דף'}
            </button>
            {isEditingMode && (
              <button
                ref={moreBtnRef}
                type="button"
                onClick={() => setMoreOpen((v) => !v)}
                aria-haspopup="dialog"
                aria-expanded={moreOpen}
                aria-controls="edit-more-sheet"
                className="sm:hidden flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 px-3 rounded-xl text-sm font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition active:scale-95">
                <MoreHorizontal size={17} aria-hidden />
                עוד
              </button>
            )}
          </div>

          {isEditingMode && (
            <div className="flex flex-1 sm:flex-none items-center justify-end gap-3 min-w-0">
              {/* AI rewrite buttons. Not in another language's view: they rewrite the Hebrew. Phones: in "עוד". */}
              <div className={`hidden ${activeTr ? '' : 'sm:flex'} items-center gap-2 flex-shrink-0`}>
                <button
                  onClick={() => handleRewrite('hero')}
                  disabled={rewriteStatus === 'rewriting'}
                  title="כתיבה מחדש של הכותרת הראשית"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed transition">
                  <Sparkles size={12} />
                  {rewriteStatus === 'rewriting' ? 'כותב...' : `כתיבה מחדש לכותרת (${CREDIT_COSTS.TEXT_SECTION} ✦)`}
                </button>
                <button
                  onClick={() => handleRewrite('all')}
                  disabled={rewriteStatus === 'rewriting'}
                  title="כתיבה מחדש של כל תוכן הדף"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed transition">
                  <Sparkles size={12} />
                  {rewriteStatus === 'rewriting' ? 'כותב...' : `כתיבה מחדש הכל (${CREDIT_COSTS.TEXT_FULL_PAGE} ✦)`}
                </button>
              </div>
              {/* README part 171: colours (ready, from the logo, own) and the opening image. Phones: in "עוד". */}
              <button type="button" onClick={() => openDesign(false)} data-design-open
                className="hidden sm:flex flex-shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition">
                <Palette size={12} aria-hidden />
                עיצוב וצבעים
              </button>
              <button type="button" onClick={() => openDesign(true)} data-logo-colors-open
                className="hidden lg:flex flex-shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition">
                <Camera size={12} aria-hidden />
                צבעים מהלוגו
              </button>
              {/* README part 166: phone, WhatsApp, email, address, hours and the main button. Phones: in "עוד". */}
              <button type="button" onClick={() => setContactOpen(true)} data-contact-open
                className="hidden sm:flex flex-shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition">
                <Phone size={12} aria-hidden />
                פרטי קשר
              </button>
              {/* README part 146: new texts from the business card, after a section-by-section review. Hebrew view only. */}
              {page.card_refresh && canEdit && !activeTr && (
                <PageRefreshButton
                  pageId={page.id}
                  short
                  blockedReason={Object.keys(edits).length || faqDraft ? REFRESH.saveFirst : null}
                  className="hidden sm:flex flex-shrink-0 items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed transition"
                  onApplied={(r) => void afterRefresh(r)}
                />
              )}
              {saveStatus === 'saved' && (
                <span className="hidden sm:inline text-sm font-semibold text-emerald-600 flex-shrink-0">✓ נשמר!</span>
              )}
              {saveStatus === 'error' && (
                <span className="hidden sm:inline text-sm font-semibold text-red-500 flex-shrink-0">שגיאה בשמירה</span>
              )}
              <span className="sr-only" role="status" aria-live="polite">
                {saveStatus === 'saved' ? 'נשמר' : saveStatus === 'error' ? 'שגיאה בשמירה' : ''}
              </span>
              <button
                onClick={() => void save()}
                disabled={saveStatus === 'saving'}
                className="flex flex-1 sm:flex-none min-w-0 min-h-[44px] items-center justify-center gap-2 px-4 sm:px-5 rounded-xl text-sm font-bold whitespace-nowrap transition active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed"
                style={{
                  backgroundColor: saveStatus === 'saving' ? '#94a3b8' : '#16a34a',
                  color: '#fff',
                }}>
                {saveStatus === 'saving' ? 'שומר...' : (
                  <>
                    <span className="sm:hidden">{saveStatus === 'saved' ? '✓ נשמר' : saveStatus === 'error' ? 'לא נשמר. שוב' : 'שמור שינויים'}</span>
                    <span className="hidden sm:inline">שמור שינויים</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Phone "עוד" sheet: the tools that do not fit next to "שמור שינויים". */}
      {toolbarVisible && isEditingMode && moreOpen && (
        <>
          <div className="sm:hidden fixed inset-0 z-[60] bg-slate-900/30" aria-hidden onClick={() => setMoreOpen(false)} />
          <div ref={moreSheetRef} id="edit-more-sheet" data-more-sheet role="dialog" aria-modal="true" aria-label="עוד כלים" dir="rtl"
            className="sm:hidden fixed inset-x-0 bottom-0 z-[61] rounded-t-3xl bg-white px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-8px_32px_rgba(0,0,0,0.15)]">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-bold text-slate-800">עוד כלים</p>
              <button type="button" onClick={() => { setMoreOpen(false); moreBtnRef.current?.focus(); }} aria-label="סגירה"
                className="flex h-11 w-11 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"><X size={18} aria-hidden /></button>
            </div>
            <div className="flex flex-col gap-2">
              <button type="button" data-contact-open
                onClick={() => { setMoreOpen(false); setContactOpen(true); }}
                className="flex min-h-[48px] items-center gap-3 rounded-xl bg-slate-50 px-4 text-right text-sm font-semibold text-slate-700 hover:bg-slate-100">
                <Phone size={16} aria-hidden />
                פרטי קשר
              </button>
              <button type="button" data-design-open
                onClick={() => openDesign(false)}
                className="flex min-h-[48px] items-center gap-3 rounded-xl bg-slate-50 px-4 text-right text-sm font-semibold text-slate-700 hover:bg-slate-100">
                <Palette size={16} aria-hidden />
                עיצוב וצבעים
              </button>
              <button type="button" data-logo-colors-open
                onClick={() => openDesign(true)}
                className="flex min-h-[48px] items-center gap-3 rounded-xl bg-slate-50 px-4 text-right text-sm font-semibold text-slate-700 hover:bg-slate-100">
                <Camera size={16} aria-hidden />
                צבעים מהלוגו
              </button>
              {!activeTr && (
                <>
                  <button type="button" disabled={rewriteStatus === 'rewriting'}
                    onClick={() => { setMoreOpen(false); void handleRewrite('hero'); }}
                    className="flex min-h-[48px] items-center gap-3 rounded-xl bg-slate-50 px-4 text-right text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                    <Sparkles size={16} aria-hidden />
                    {rewriteStatus === 'rewriting' ? 'כותב...' : `כתיבה מחדש לכותרת (${CREDIT_COSTS.TEXT_SECTION} ✦)`}
                  </button>
                  <button type="button" disabled={rewriteStatus === 'rewriting'}
                    onClick={() => { setMoreOpen(false); void handleRewrite('all'); }}
                    className="flex min-h-[48px] items-center gap-3 rounded-xl bg-slate-50 px-4 text-right text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
                    <Sparkles size={16} aria-hidden />
                    {rewriteStatus === 'rewriting' ? 'כותב...' : `כתיבה מחדש של כל הדף (${CREDIT_COSTS.TEXT_FULL_PAGE} ✦)`}
                  </button>
                </>
              )}
              <Link to="/dashboard"
                className="flex min-h-[48px] items-center gap-3 rounded-xl bg-slate-50 px-4 text-sm font-semibold text-slate-700 hover:bg-slate-100">
                <LayoutDashboard size={16} aria-hidden />
                לאזור אישי
              </Link>
            </div>
          </div>
        </>
      )}

      {/* README part 166: the "פרטי קשר" panel. Values are the source page's (never a translation). */}
      {toolbarVisible && isEditingMode && contactOpen && (
        <ContactEditPanel
          initial={contactDraft}
          card={contactCard}
          hasLink={!!externalLink}
          serverErrors={contactErrors}
          otherLanguage={!!activeTr}
          onClose={() => setContactOpen(false)}
          onSave={(changes) => save(changes, { keepEditing: true })}
          onSaved={() => { setContactErrors({}); setContactOpen(false); }}
          otherPending={Object.keys(edits).some((k) => !isContactEditPath(k)) || !!colorOverrides.primary || !!colorOverrides.accent || !!faqDraft}
        />
      )}

      {/* Global palette editor — owner only, in edit mode.
          Right side + a real open/close toggle, on purpose: the publish
          button lives in the draft banner's top-left corner, and this panel
          used to sit fixed on top of it (same corner, higher z-index) with no
          way to dismiss it. Right side + closed-by-default fixes both. */}
      {isEditingMode && (
        <>
          <button
            onClick={() => { if (paletteOpen) setPaletteOpen(false); else openDesign(false); }}
            title="עיצוב וצבעים"
            aria-label="פתיחת עיצוב וצבעים"
            aria-expanded={paletteOpen}
            className="fixed top-20 right-4 z-50 w-11 h-11 rounded-full bg-white/95 backdrop-blur-md border border-slate-200 shadow-lg flex items-center justify-center text-lg hover:scale-105 transition"
          >
            🎨
          </button>
          {paletteOpen && (
            <DesignPanel
              key={designFromLogo ? 'logo' : 'design'}
              primary={primary}
              accent={secondaryAccent}
              logoUrl={logo_url}
              pending={!!colorOverrides.primary || !!colorOverrides.accent}
              startWithLogo={designFromLogo && !!logo_url}
              onColors={(c) => setColorOverrides((prev) => ({ ...prev, ...c }))}
              onClose={() => { setPaletteOpen(false); setDesignFromLogo(false); }}
              onReplaceHero={() => { setPaletteOpen(false); openImageModal('hero'); }}
              onOpenLogo={() => { setPaletteOpen(false); setLogoOpen(true); }}
              loadLogoColors={loadLogoColors}
            />
          )}
          <button
            onClick={() => { setLogoOpen((v) => !v); setPaletteOpen(false); }}
            title="לוגו"
            aria-label="פתיחת עורך הלוגו"
            className="fixed top-20 right-[4.25rem] z-50 w-11 h-11 rounded-full bg-white/95 backdrop-blur-md border border-slate-200 shadow-lg flex items-center justify-center text-slate-600 hover:scale-105 transition"
          >
            <Camera size={18} />
          </button>
          {logoOpen && (
            <div className="fixed top-[4.75rem] right-4 z-50 w-56 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-xl p-4 flex flex-col gap-3" dir="rtl">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-700">לוגו העסק</p>
                <button onClick={() => setLogoOpen(false)} aria-label="סגירה" className="w-5 h-5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 text-xs leading-none">×</button>
              </div>
              {logo_url ? (
                <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <img src={logo_url} alt="הלוגו הנוכחי" className="max-h-16 max-w-full object-contain" />
                </div>
              ) : (
                <p className="text-xs text-slate-500 leading-snug">עדיין אין לוגו בדף. אפשר להעלות אחד עכשיו.</p>
              )}
              <input ref={logoInputRef} type="file" accept="image/*" className="hidden" onChange={handleLogoFile} />
              <button
                onClick={() => logoInputRef.current?.click()}
                disabled={logoBusy}
                className="flex items-center justify-center gap-2 rounded-xl py-2 text-xs font-bold text-white disabled:opacity-60"
                style={{ backgroundColor: primary }}
              >
                {logoBusy ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                {logo_url ? 'החלפת לוגו' : 'העלאת לוגו'}
              </button>
              {logo_url && (
                <button type="button" onClick={() => openDesign(true)} data-logo-colors-open
                  className="flex items-center justify-center gap-2 rounded-xl border border-slate-800 py-2 text-xs font-bold text-slate-800 hover:bg-slate-50">
                  <Palette size={13} aria-hidden /> צבעים מהלוגו
                </button>
              )}
              {logo_url && (
                <button
                  onClick={handleLogoRemove}
                  disabled={logoBusy}
                  className="rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-60"
                >
                  הסרת הלוגו
                </button>
              )}
              {logoError && <p className="text-[11px] text-red-500 leading-tight">{logoError}</p>}
              <p className="text-[11px] text-slate-400 leading-tight">נשמר מיד, בלי צורך ב"שמור שינויים". מומלץ PNG שקוף.</p>
            </div>
          )}
          {/* README part 146 on a phone: the bottom bar has no room, so the button sits with the other round tools. */}
          {page.card_refresh && canEdit && !activeTr && (
            <PageRefreshButton
              pageId={page.id}
              iconOnly
              blockedReason={Object.keys(edits).length || faqDraft ? REFRESH.saveFirst : null}
              className={`sm:hidden fixed top-20 ${multilingual ? 'right-[14rem]' : 'right-[10.75rem]'} z-50 w-11 h-11 rounded-full bg-white/95 backdrop-blur-md border border-slate-200 shadow-lg flex items-center justify-center text-slate-600 disabled:opacity-50 transition`}
              onApplied={(r) => void afterRefresh(r)}
            />
          )}
          {/* Quiet category selector: shows what the page was detected as, with "שינוי". Never part of page creation. */}
          <button
            onClick={() => { setCatOpen((v) => !v); setPaletteOpen(false); setLogoOpen(false); }}
            title="קטגוריית הדף"
            aria-label="פתיחת קטגוריית הדף"
            className="fixed top-20 right-[7.5rem] z-50 w-11 h-11 rounded-full bg-white/95 backdrop-blur-md border border-slate-200 shadow-lg flex items-center justify-center text-slate-600 hover:scale-105 transition"
          >
            <Tag size={18} />
          </button>
          {catOpen && (
            <div className="fixed top-[4.75rem] right-4 z-50 w-64 rounded-2xl bg-white/95 backdrop-blur-md border border-slate-200 shadow-xl p-4 flex flex-col gap-3" dir="rtl">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-700">קטגוריית הדף</p>
                <button onClick={() => setCatOpen(false)} aria-label="סגירה" className="w-5 h-5 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 text-xs leading-none">×</button>
              </div>
              <p className="text-sm text-slate-600 leading-snug">
                הדף בנוי כ<b className="text-slate-800">{CATEGORY_NAMES[normalizeCategory(page.category)]}</b>
                {page.category_source === 'manual' ? '' : ' (זוהה לפי תיאור העסק)'}.
              </p>
              {!catChoosing ? (
                <button onClick={() => { setCatChoosing(true); setCatOffer(false); }}
                  className="self-start text-xs font-bold text-slate-600 underline underline-offset-4 hover:text-slate-800">שינוי</button>
              ) : (
                <div className="flex flex-col gap-1.5" role="radiogroup" aria-label="בחירת קטגוריה">
                  {IMPLEMENTED_CATEGORIES.map((id) => (
                    <button key={id} role="radio" aria-checked={normalizeCategory(page.category) === id} disabled={catBusy}
                      onClick={() => { void changeCategory(id); }}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2 text-sm font-semibold transition disabled:opacity-60 ${normalizeCategory(page.category) === id ? 'border-slate-800 bg-slate-50 text-slate-800' : 'border-slate-200 text-slate-600 hover:bg-slate-50'}`}>
                      {CATEGORY_NAMES[id]}
                      {normalizeCategory(page.category) === id && <Check size={14} />}
                    </button>
                  ))}
                </div>
              )}
              {catError && <p className="text-[11px] text-red-500 leading-tight">{catError}</p>}
              {catOffer && (
                <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3">
                  <p className="text-xs text-slate-600 leading-snug">סדר הסעיפים בדף עודכן. הטקסטים נשארו כפי שהיו. אפשר לכתוב אותם מחדש בנימה שמתאימה לקטגוריה.</p>
                  <button onClick={() => { setCatOffer(false); setCatOpen(false); void handleRewrite('all'); }}
                    disabled={rewriteStatus === 'rewriting'}
                    className="rounded-lg bg-slate-800 py-2 text-xs font-bold text-white disabled:opacity-60">
                    כתיבה מחדש ({CREDIT_COSTS.TEXT_FULL_PAGE} ✦)
                  </button>
                  <button onClick={() => setCatOffer(false)} className="text-xs font-semibold text-slate-500 hover:text-slate-700">לא עכשיו</button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {canEdit && multilingual && (
        <LanguagePanel
          pageId={page.id}
          ready={!!page.translations_ready}
          translations={allTranslations}
          current={viewLang}
          isHealth={isHealth}
          editing={isEditingMode}
          onChange={(t) => setPage((prev) => prev ? { ...prev, translations: t } : prev)}
          onGo={(l) => { navigate(langPath(langBase, l) + window.location.search); window.scrollTo(0, 0); }}
        />
      )}

      {refreshNote && (
        <div role="status" aria-live="polite"
          className="fixed inset-x-3 bottom-24 z-[60] mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-snug text-emerald-900 shadow-lg" dir="rtl">
          <span className="flex-1 whitespace-pre-line">{refreshNote}</span>
          <button type="button" aria-label="סגירה" onClick={() => setRefreshNote(null)}
            className="flex-shrink-0 rounded-full p-1 text-emerald-700 hover:bg-emerald-100"><X size={16} /></button>
        </div>
      )}

      {imageNote && (
        <div role="status" aria-live="polite"
          className="fixed inset-x-3 bottom-24 z-[60] mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-snug text-amber-900 shadow-lg">
          <span className="flex-1">{imageNote}</span>
          <button type="button" aria-label="סגירה" onClick={() => setImageNote(null)}
            className="flex-shrink-0 rounded-full p-1 text-amber-700 hover:bg-amber-100"><X size={16} /></button>
        </div>
      )}
    </div>
    </ImageInfoCtx.Provider>
  );
}
