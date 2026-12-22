import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useUser } from '../context/UserContext';
import { LandoBot } from './Lando';
import { authFetch } from '../lib/api';
import { trackEvent } from '../lib/analytics';
import { publicPageLabel } from '../lib/pageUrl';
import { CREDIT_COSTS } from '../config/credits';
import { isLowRes, LOW_RES_MESSAGE } from '../lib/landingImages';
import { COUNTED_FIELDS, INPUT_MESSAGES, PAGE_INPUT_LIMITS, fieldError, phoneKind, type FieldErrors, type PageInputField } from '../lib/pageInput';
import { Bidi } from './Bidi';
import {
  Building2,
  Phone,
  AlignLeft,
  Upload,
  Image,
  Sparkles,
  ChevronLeft,
  X,
  CheckCircle2,
  ExternalLink,
  FileText,
  Mail,
  Link2,
  Loader2,
  Quote,
  User,
  MapPin,
  Clock,
} from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────────────

type ImageSource = 'none' | 'upload' | 'stock' | 'ai';
type DesignStyle = '' | 'luxury' | 'vibrant' | 'minimal' | 'warm';
type PageGoal = 'lead_gen' | 'direct_sale' | 'donation' | 'registration';

interface FormState {
  page_goal: PageGoal | '';
  business_name: string;
  vibe: string;
  phone_number: string;
  design_style: DesignStyle;
  user_provided_text: string;
  email: string;
  address: string;
  business_hours: string;
  facebook_url: string;
  instagram_url: string;
  external_link: string;
  cta_type: 'whatsapp' | 'email' | 'phone' | 'link';
  enable_form: boolean;
  include_testimonials: boolean;
  // Optional real testimonial the owner types in themselves — when present,
  // the generator uses it verbatim instead of the usual placeholder quote
  // (see USE_PROVIDED_SPECIFICS_RULE in ai.service.ts). Never required.
  testimonial_quote: string;
  testimonial_author: string;
  logo: File | null;
  primary_color: string;
  secondary_color: string;
  auto_extract_colors: boolean;
  wants_images: boolean;
  image_source: ImageSource;
  user_images: File[];
}

interface LandingPageRecord {
  id: string;
  slug: string;
  business_name: string;
  /** Reserved at creation (readable name, e.g. cafe-dani); null if naming failed. */
  subdomain?: string | null;
  /** Quiet hints about uploaded photos (small, blurry, looks like a logo). The page was created anyway. */
  image_warnings?: Array<{ code: string; message: string; index?: number; fileName?: string }>;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const STEPS = ['מטרת הדף', 'פרטי העסק', 'פרטים מדויקים', 'לוגו', 'קשר ולינקים', 'תמונות'];

// Index of the optional AI-generated intake-interview step (see IntakeQuestionsStep).
const INTAKE_STEP = 2;

interface GoalLabels {
  businessName: string;
  businessNamePlaceholder: string;
  vibe: string;
  vibePlaceholder: string;
  userText: string;
  userTextPlaceholder: string;
  externalLinkLabel: string | null;
  externalLinkPlaceholder: string;
}

function getGoalLabels(goal: PageGoal | ''): GoalLabels {
  switch (goal) {
    case 'donation':
      return {
        businessName: 'שם העמותה *',
        businessNamePlaceholder: 'לדוגמה: "עמותת ידידים"',
        vibe: 'תחום / מטרת העמותה *',
        vibePlaceholder: 'לדוגמה: "עמותה לסיוע לילדים בסיכון"',
        userText: 'מידע על העמותה',
        userTextPlaceholder: 'ספרו על הפעילות, הייעוד, והאנשים שאתם עוזרים להם — המערכת תשתמש בזה כדי לכתוב את הדף',
        externalLinkLabel: 'קישור לדף תרומה (PayBox / bit / אחר)',
        externalLinkPlaceholder: 'https://paybox.co.il/...',
      };
    case 'direct_sale':
      return {
        businessName: 'שם המוצר / השירות *',
        businessNamePlaceholder: 'לדוגמה: "קורס צילום מקצועי"',
        vibe: 'קטגוריה / תיאור *',
        vibePlaceholder: 'לדוגמה: "קורס דיגיטלי לצילום נוף"',
        userText: 'תיאור המוצר ויתרונותיו',
        userTextPlaceholder: 'מה כולל המוצר? מה הייחוד שלו? מה הלקוח מקבל?',
        externalLinkLabel: 'קישור לדף תשלום / סליקה',
        externalLinkPlaceholder: 'https://...',
      };
    case 'registration':
      return {
        businessName: 'שם הקורס / האירוע *',
        businessNamePlaceholder: 'לדוגמה: "וובינר חינם: שיווק ברשתות חברתיות"',
        vibe: 'נושא הקורס / האירוע *',
        vibePlaceholder: 'לדוגמה: "קורס לתכנון כלכלי אישי"',
        userText: 'מידע על הקורס / האירוע',
        userTextPlaceholder: 'מה ילמדו המשתתפים? מי המרצה? מה המועד?',
        externalLinkLabel: null,
        externalLinkPlaceholder: '',
      };
    default:
      return {
        businessName: 'שם העסק *',
        businessNamePlaceholder: 'לדוגמה: "מאפיית הלחם של דני"',
        vibe: 'תחום / סגנון *',
        vibePlaceholder: 'לדוגמה: "מאפייה ביתית שמתמחה בלחמי שאור"',
        userText: 'טקסט שיווקי קיים או מידע נוסף על העסק',
        userTextPlaceholder: 'הדביקו כאן טקסטים מהאתר הישן, מסמכי שיווק, תיאור העסק, יתרונות — המערכת תשתמש בזה כבסיס לכתיבה',
        externalLinkLabel: null,
        externalLinkPlaceholder: '',
      };
  }
}

const PAGE_GOAL_OPTIONS: { value: PageGoal; label: string; desc: string; emoji: string }[] = [
  { value: 'lead_gen',      label: 'קבלת פניות מלקוחות',         emoji: '📩', desc: 'קבלת פניות ובקשות מלקוחות פוטנציאליים' },
  { value: 'direct_sale',   label: 'מכירת מוצר / שירות',        emoji: '🛒', desc: 'מכירה ישירה מהדף עם קריאה לפעולה ברורה' },
  { value: 'donation',      label: 'גיוס תרומות לעמותה',        emoji: '❤️', desc: 'עידוד תרומות למטרה חברתית או עמותה' },
  { value: 'registration',  label: 'הרשמה לקורס / וובינר',      emoji: '🎓', desc: 'הרשמת משתתפים לאירוע, קורס או הכשרה' },
];

const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** Photos in the wizard: the first (or the most suitable) opens the page, the others go to the gallery. Same cap as the server. */
const MAX_PHOTOS = 8;

// ─── Draft persistence (2026-10-06, part 35) ─────────────────────────────────
// The whole form lives in React state until the single POST at the end, so a
// closed tab / accidental refresh mid-wizard used to lose everything. Saved
// per user email in localStorage (never leaks across accounts on a shared
// browser) and expires after 7 days. File objects (logo, uploaded photos)
// cannot be serialized, so they are dropped — a restored 'upload' image
// source falls back to 'none' rather than pointing at files that are gone.
const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const draftKey = (email: string) => `pagey_wizard_draft_${email.trim().toLowerCase()}`;

interface SavedDraft {
  savedAt: number;
  step: number;
  form: Omit<FormState, 'logo' | 'user_images'>;
  intakeAnswers: Record<string, string>;
}

function loadDraft(email: string): SavedDraft | null {
  try {
    const raw = localStorage.getItem(draftKey(email));
    if (!raw) return null;
    const d = JSON.parse(raw) as SavedDraft;
    if (!d?.form || Date.now() - d.savedAt > DRAFT_TTL_MS) {
      localStorage.removeItem(draftKey(email));
      return null;
    }
    return d;
  } catch { return null; }
}

function clearDraft(email: string) {
  try { localStorage.removeItem(draftKey(email)); } catch { /* storage blocked — nothing to clear */ }
}

const DESIGN_STYLE_OPTIONS: { value: Exclude<DesignStyle, ''>; label: string; desc: string; emoji: string }[] = [
  { value: 'luxury',  label: 'יוקרתי ומאופק',   emoji: '✦', desc: 'כהה, אלגנטי, מרשים' },
  { value: 'vibrant', label: 'צבעוני ונועז',     emoji: '⚡', desc: 'אנרגטי, חי, בולט' },
  { value: 'minimal', label: 'נקי ומינימליסטי',  emoji: '○', desc: 'פשוט, לבן, מרווח' },
  { value: 'warm',    label: 'חמים ואורגני',     emoji: '☀', desc: 'נעים, אדמתי, קרוב' },
];

const IMAGE_OPTIONS: { value: ImageSource; label: string; desc: string; icon: React.ReactNode }[] = [
  { value: 'upload', label: 'העלאת תמונות שלי',           desc: 'העלו עד 6 תמונות מהמכשיר שלכם (3 הראשונות בכרטיסי השירותים, השאר בגלריה)', icon: <Upload size={20} /> },
  { value: 'stock',  label: 'תמונות אווירה ממאגר חינמי', desc: 'תמונות מקצועיות מ-Unsplash',     icon: <Image size={20} /> },
  // AI image generation is the one option here that costs the user something:
  // the backend deducts CREDIT_COSTS.CREATE_IMAGE_SET for the creation image
  // batch (AI_CREATE_IMAGE_COST in src/controllers/landing.controller.ts). Say
  // so BEFORE the click — this was previously a silent deduction.
  { value: 'ai',     label: `תמונות שנוצרות במיוחד לעסק (${CREDIT_COSTS.CREATE_IMAGE_SET} ✦)`,  desc: `המערכת יוצרת תמונות שמתאימות לעסק שלכם · משתמש ב-${CREDIT_COSTS.CREATE_IMAGE_SET} מהשינויים החכמים שלכם`,  icon: <Sparkles size={20} /> },
];

const PREVIEW_PALETTE: Record<string, { from: string; to: string }> = {
  luxury:  { from: '#1e3a5f', to: '#2d5282' },
  vibrant: { from: '#7c3aed', to: '#db2777' },
  minimal: { from: '#334155', to: '#475569' },
  warm:    { from: '#b45309', to: '#d97706' },
};

// ─── Animation ────────────────────────────────────────────────────────────────

const slideVariants = {
  enter: (dir: number) => ({ x: dir > 0 ? 48 : -48, opacity: 0 }),
  center: { x: 0, opacity: 1 },
  exit:  (dir: number) => ({ x: dir > 0 ? -48 : 48, opacity: 0 }),
};

const spring = { type: 'spring' as const, stiffness: 400, damping: 35 };
const fadeIn = { initial: { opacity: 0, y: 8 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.2 } };

// ─── Shared UI primitives ─────────────────────────────────────────────────────

function Step({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h2 className="text-xl font-semibold text-slate-800">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      <div className="flex flex-col gap-4">{children}</div>
    </div>
  );
}

function Field({ label, icon, children, htmlFor, error, hint, counter }: {
  label: string;
  icon?: React.ReactNode;
  children: React.ReactNode;
  /** The id of the input, so the label and the error belong to it. */
  htmlFor?: string;
  /** Shown under the field in red (README part 150). */
  error?: string | null;
  /** A quiet note under the field, shown when there is no error. */
  hint?: string | null;
  /** Live "n/max" for fields that allow long text. */
  counter?: { length: number; max: number } | null;
}) {
  const over = !!counter && counter.length > counter.max;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-slate-700 flex items-center gap-1.5">
        {icon && <span className="text-[#2E63F6]">{icon}</span>}
        {label}
      </label>
      {children}
      {(error || hint || counter) && (
        <div className="flex items-start justify-between gap-3">
          {error ? (
            <p id={htmlFor ? `${htmlFor}-error` : undefined} role="alert" className="text-xs leading-snug text-red-600">{withLtrRuns(error)}</p>
          ) : hint ? (
            <p className="text-xs leading-snug text-slate-500">{hint}</p>
          ) : <span />}
          {counter && (
            <span className={`shrink-0 text-[11px] tabular-nums ${over ? 'font-semibold text-red-600' : 'text-slate-400'}`} dir="ltr" aria-live="polite">
              {counter.length}/{counter.max}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * A Hebrew message with examples in it (050-1234567, https://facebook.com/x, info@x.co.il): each example is
 * isolated left-to-right and kept on one line, so the browser does not split or reorder it.
 */
function withLtrRuns(text: string): React.ReactNode {
  const parts = text.split(/(https?:\/\/\S+|\S+@\S+\.[a-z.]+|\d[\d-]*\d)/i);
  return parts.map((part, i) => (i % 2 === 1
    ? <bdi key={i} dir="ltr" className="whitespace-nowrap">{part}</bdi>
    : part));
}

const inputCls =
  'w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-800 placeholder-slate-400 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 transition';
/** The same input, marked invalid. */
const inputErrCls = inputCls
  .replace('border-slate-200', 'border-red-400')
  .replace('focus:border-indigo-400', 'focus:border-red-500')
  .replace('focus:ring-indigo-100', 'focus:ring-red-100');

// ─── Field rules (README part 150) ───────────────────────────────────────────
// The checks themselves live in lib/pageInput.ts, the same file the server uses (src/shared/pageInput.ts).

/** Which fields each step owns; an intake answer is "intake:<question>". */
const STEP_FIELDS: Record<number, readonly string[]> = {
  1: ['business_name', 'vibe', 'phone_number', 'design_style', 'user_provided_text'],
  4: ['external_link', 'email', 'address', 'business_hours', 'facebook_url', 'instagram_url', 'testimonial_quote', 'testimonial_author'],
};

const intakeKey = (q: string) => `intake:${q}`;

// ─── Toggle switch ────────────────────────────────────────────────────────────

function ToggleSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex items-center gap-3 w-full rounded-xl border-2 px-4 py-3 transition-colors text-right"
      style={{
        borderColor: checked ? '#2E63F6' : '#e2e8f0',
        backgroundColor: checked ? '#eef2ff' : '#ffffff',
      }}
    >
      <div
        className={`relative flex-shrink-0 w-11 h-6 rounded-full transition-colors duration-200 ${
          checked ? 'bg-[#2E63F6]' : 'bg-slate-200'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow-sm transition-transform duration-200 ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </div>
      <span className={`text-sm font-medium leading-snug ${checked ? 'text-indigo-700' : 'text-slate-600'}`}>
        {label}
      </span>
    </button>
  );
}

// ─── Progress bar ─────────────────────────────────────────────────────────────

function ProgressBar({ current, total }: { current: number; total: number }) {
  return (
    <div className="flex items-center gap-2 mb-8">
      {Array.from({ length: total }).map((_, i) => (
        <div key={i} className="flex-1 flex flex-col items-center gap-1.5">
          <div
            className={`h-1.5 w-full rounded-full transition-all duration-500 ${
              i < current ? 'bg-[#2E63F6]' : i === current ? 'bg-indigo-300' : 'bg-slate-200'
            }`}
          />
          <span className={`text-xs font-medium transition-colors ${
            i === current ? 'text-[#1E4FD6]' : i < current ? 'text-slate-500' : 'text-slate-300'
          }`}>
            {STEPS[i]}
          </span>
        </div>
      ))}
    </div>
  );
}

// ─── Design style picker ──────────────────────────────────────────────────────

function DesignStyleCards({
  value,
  onChange,
}: {
  value: DesignStyle;
  onChange: (v: Exclude<DesignStyle, ''>) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {DESIGN_STYLE_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`flex flex-col gap-1 rounded-xl border-2 px-3 py-2.5 text-right transition-all ${
            value === opt.value ? 'border-[#2E63F6] bg-indigo-50' : 'border-slate-200 bg-white hover:border-indigo-200'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <span className={`text-base ${value === opt.value ? 'text-[#2E63F6]' : 'text-slate-400'}`}>{opt.emoji}</span>
            <p className={`text-xs font-semibold leading-tight ${value === opt.value ? 'text-indigo-700' : 'text-slate-700'}`}>
              {opt.label}
            </p>
          </div>
          <p className="text-xs text-slate-400">{opt.desc}</p>
        </button>
      ))}
    </div>
  );
}

// ─── Page goal cards ─────────────────────────────────────────────────────────

function PageGoalCards({
  value,
  onChange,
}: {
  value: PageGoal | '';
  onChange: (v: PageGoal) => void;
}) {
  return (
    <div className="grid grid-cols-1 gap-3">
      {PAGE_GOAL_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          onClick={() => onChange(opt.value)}
          className={`flex items-center gap-4 rounded-2xl border-2 px-5 py-4 text-right transition-all ${
            value === opt.value
              ? 'border-[#2E63F6] bg-indigo-50 shadow-md'
              : 'border-slate-200 bg-white hover:border-indigo-200 hover:bg-slate-50'
          }`}
        >
          <span className="text-2xl flex-shrink-0">{opt.emoji}</span>
          <div className="flex flex-col gap-0.5 flex-1">
            <p className={`text-sm font-semibold leading-snug ${value === opt.value ? 'text-indigo-700' : 'text-slate-800'}`}>
              {opt.label}
            </p>
            <p className="text-xs text-slate-400 leading-snug">{opt.desc}</p>
          </div>
          <div className={`flex-shrink-0 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-colors ${
            value === opt.value ? 'border-[#2E63F6] bg-[#2E63F6]' : 'border-slate-300'
          }`}>
            {value === opt.value && (
              <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none">
                <path d="M2 6l3 3 5-5" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
          </div>
        </button>
      ))}
    </div>
  );
}

// ─── Brand color picker ───────────────────────────────────────────────────────

function ColorPickerRow({
  label,
  value,
  onChange,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (hex: string) => void;
  disabled?: boolean;
}) {
  const isValid = /^#[0-9a-fA-F]{6}$/.test(value);
  const swatchColor = isValid ? value : '#e2e8f0';

  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-semibold text-slate-500">{label}</span>
      <div className={`flex items-center gap-2 rounded-xl border px-2 py-1.5 transition ${
        disabled ? 'border-slate-100 bg-slate-50 opacity-50' : 'border-slate-200 bg-white'
      }`}>
        {/* Colour swatch — clicking opens the native picker via the hidden input */}
        <div className="relative flex-shrink-0 w-9 h-9">
          <div
            className="w-9 h-9 rounded-lg border border-slate-200 cursor-pointer"
            style={{ backgroundColor: swatchColor }}
          />
          <input
            type="color"
            value={isValid ? value : '#2E63F6'}
            onChange={(e) => onChange(e.target.value)}
            disabled={disabled}
            className="absolute inset-0 opacity-0 w-full h-full cursor-pointer disabled:cursor-not-allowed"
          />
        </div>
        {/* Hex text input */}
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={(e) => {
            if (e.target.value && !/^#[0-9a-fA-F]{6}$/.test(e.target.value)) {
              onChange('');
            }
          }}
          placeholder="#2E63F6"
          disabled={disabled}
          dir="ltr"
          maxLength={7}
          className="flex-1 text-sm font-mono text-slate-700 placeholder-slate-300 outline-none bg-transparent disabled:cursor-not-allowed"
        />
      </div>
    </div>
  );
}

function BrandColorSection({
  primaryColor,
  secondaryColor,
  autoExtract,
  hasLogo,
  onPrimaryChange,
  onSecondaryChange,
  onAutoExtractChange,
}: {
  primaryColor: string;
  secondaryColor: string;
  autoExtract: boolean;
  hasLogo: boolean;
  onPrimaryChange: (v: string) => void;
  onSecondaryChange: (v: string) => void;
  onAutoExtractChange: (v: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-3 pt-3 border-t border-slate-100">
      <p className="text-sm font-semibold text-slate-700">מיתוג וצבעים</p>

      {/* Auto-extract toggle */}
      <button
        type="button"
        role="switch"
        aria-checked={autoExtract}
        disabled={!hasLogo}
        onClick={() => hasLogo && onAutoExtractChange(!autoExtract)}
        className={`flex items-start gap-3 rounded-xl border-2 px-4 py-3 text-right transition-colors ${
          autoExtract
            ? 'border-[#2E63F6] bg-indigo-50'
            : hasLogo
            ? 'border-slate-200 bg-white hover:border-indigo-200'
            : 'border-slate-100 bg-slate-50 opacity-50 cursor-not-allowed'
        }`}
      >
        <div
          className={`relative flex-shrink-0 mt-0.5 w-10 h-5 rounded-full transition-colors duration-200 ${
            autoExtract ? 'bg-[#2E63F6]' : 'bg-slate-200'
          }`}
        >
          <span
            className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-transform duration-200 ${
              autoExtract ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </div>
        <div className="flex flex-col gap-0.5">
          <span className={`text-sm font-medium ${autoExtract ? 'text-indigo-700' : 'text-slate-700'}`}>
            שאב צבעים אוטומטית מהלוגו
          </span>
          <span className="text-xs text-slate-400">
            {hasLogo
              ? 'המערכת תזהה את צבעי המותג ישירות מהלוגו שהעליתם'
              : 'יש להעלות לוגו כדי לאפשר אפשרות זו'}
          </span>
        </div>
      </button>

      {/* Manual color pickers */}
      <div className={`grid grid-cols-2 gap-3 transition-opacity ${autoExtract ? 'opacity-40 pointer-events-none' : ''}`}>
        <ColorPickerRow
          label="צבע ראשי"
          value={primaryColor}
          onChange={onPrimaryChange}
          disabled={autoExtract}
        />
        <ColorPickerRow
          label="צבע משני"
          value={secondaryColor}
          onChange={onSecondaryChange}
          disabled={autoExtract}
        />
      </div>
      {autoExtract && (
        <p className="text-xs text-[#2E63F6] text-center -mt-1">
          הצבעים ייחלצו אוטומטית מהלוגו שהעליתם
        </p>
      )}
      {!autoExtract && !primaryColor && !secondaryColor && (
        <p className="text-xs text-slate-400 text-center -mt-1">
          השאירו ריק, והמערכת תבחר צבעים שמתאימים לעסק
        </p>
      )}
    </div>
  );
}

// ─── Logo upload ──────────────────────────────────────────────────────────────

function LogoUpload({ file, onChange }: { file: File | null; onChange: (f: File | null, err?: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const preview = file ? URL.createObjectURL(file) : null;

  function handleFile(picked: File | undefined) {
    if (!picked) return;
    if (picked.size > MAX_FILE_BYTES) {
      onChange(null, 'הקובץ גדול מדי — הגודל המקסימלי הוא 10MB');
      if (ref.current) ref.current.value = '';
      return;
    }
    onChange(picked);
  }

  return (
    <div
      onClick={() => !file && ref.current?.click()}
      className={`relative flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed p-6 text-center transition cursor-pointer ${
        file ? 'border-indigo-300 bg-indigo-50' : 'border-slate-200 hover:border-indigo-300 hover:bg-slate-50'
      }`}
    >
      <input ref={ref} type="file" accept="image/*" className="hidden"
        onChange={(e) => handleFile(e.target.files?.[0])} />
      {preview ? (
        <>
          <img src={preview} alt="לוגו" className="h-20 w-20 rounded-lg object-contain" />
          <button type="button"
            onClick={(e) => { e.stopPropagation(); onChange(null); if (ref.current) ref.current.value = ''; }}
            className="absolute top-2 left-2 rounded-full bg-white p-1 shadow text-slate-500 hover:text-red-500 transition">
            <X size={14} />
          </button>
          <p className="text-xs text-[#1E4FD6] font-medium">{file?.name}</p>
        </>
      ) : (
        <>
          <div className="rounded-full bg-slate-100 p-3 text-slate-400"><Upload size={20} /></div>
          <p className="text-sm text-slate-500"><span className="font-medium text-[#1E4FD6]">לחצו להעלאה</span></p>
          <p className="text-xs text-slate-400">PNG, JPG, WEBP עד 10MB</p>
        </>
      )}
    </div>
  );
}

// ─── Multi-image upload ───────────────────────────────────────────────────────

function UserImagesUpload({ files, onChange }: { files: File[]; onChange: (files: File[], err?: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  // Pick-time hint, never blocking: a photo whose short side is under 800px looks soft when it fills the screen.
  const [small, setSmall] = useState<Set<File>>(new Set());
  const checked = useRef<Set<File>>(new Set());
  useEffect(() => {
    files.forEach((f) => {
      if (checked.current.has(f)) return;
      checked.current.add(f);
      createImageBitmap(f).then((bmp) => {
        const low = isLowRes(bmp.width, bmp.height);
        bmp.close();
        if (low) setSmall((prev) => new Set(prev).add(f));
      }).catch(() => undefined);
    });
  }, [files]);
  const smallNow = files.filter((f) => small.has(f));

  function handlePick(list: FileList | null) {
    if (!list) return;
    const picked = Array.from(list);
    for (const f of picked) {
      if (f.size > MAX_FILE_BYTES) {
        onChange(files, `"${f.name}" גדול מדי — מקסימום 10MB לקובץ`);
        if (ref.current) ref.current.value = '';
        return;
      }
    }
    const combined = [...files, ...picked].slice(0, MAX_PHOTOS);
    onChange(combined);
    if (ref.current) ref.current.value = '';
  }

  return (
    <div className="flex flex-col gap-3">
      {files.length > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {files.map((f, i) => (
            <div key={i} className="relative aspect-square">
              <img src={URL.createObjectURL(f)} alt="" className="w-full h-full object-cover rounded-xl" />
              <button type="button" onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="absolute top-1 right-1 rounded-full bg-black/50 p-0.5 text-white hover:bg-black/70 transition">
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}
      {smallNow.length > 0 && (
        <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-900">
          {smallNow.length === 1 ? <>"<Bidi text={smallNow[0].name} />": </> : `${smallNow.length} תמונות: `}{LOW_RES_MESSAGE}
        </p>
      )}
      {files.length < MAX_PHOTOS && (
        <div onClick={() => ref.current?.click()}
          className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 p-4 text-center cursor-pointer hover:border-indigo-300 hover:bg-slate-50 transition">
          <input ref={ref} type="file" accept="image/*" multiple className="hidden"
            onChange={(e) => handlePick(e.target.files)} />
          <Upload size={16} className="text-slate-400" />
          <p className="text-xs text-slate-500">
            <span className="font-medium text-[#1E4FD6]">הוסיפו תמונות</span>{' '}({files.length}/{MAX_PHOTOS})
          </p>
        </div>
      )}
    </div>
  );
}

// ─── Image source cards ───────────────────────────────────────────────────────

function ImageSourceCards({ value, onChange }: { value: ImageSource; onChange: (v: ImageSource) => void }) {
  return (
    <div className="flex flex-col gap-2">
      {IMAGE_OPTIONS.map((opt) => (
        <button key={opt.value} type="button" onClick={() => onChange(opt.value)}
          className={`flex items-start gap-3 rounded-xl border-2 px-4 py-3 text-right transition-all ${
            value === opt.value ? 'border-[#2E63F6] bg-indigo-50' : 'border-slate-200 bg-white hover:border-indigo-200'
          }`}>
          <div className={`mt-0.5 rounded-lg p-1.5 flex-shrink-0 transition-colors ${
            value === opt.value ? 'bg-[#2E63F6] text-white' : 'bg-slate-100 text-slate-500'
          }`}>
            {opt.icon}
          </div>
          <div>
            <p className={`text-sm font-semibold ${value === opt.value ? 'text-indigo-700' : 'text-slate-700'}`}>{opt.label}</p>
            <p className="text-xs text-slate-500 mt-0.5">{opt.desc}</p>
          </div>
        </button>
      ))}
    </div>
  );
}

// ─── Idle skeleton preview ────────────────────────────────────────────────────

function IdleSkeletonPreview({ businessName, designStyle }: { businessName: string; designStyle: DesignStyle }) {
  const pal = PREVIEW_PALETTE[designStyle] ?? { from: '#2E63F6', to: '#6FE7FF' };
  const gradient = `linear-gradient(150deg, ${pal.from}, ${pal.to})`;
  const displayName = businessName.trim() || 'שם העסק שלכם';

  return (
    <div className="w-full h-full overflow-y-auto" dir="rtl">
      {/* Mini header */}
      <div className="sticky top-0 z-10 flex items-center justify-between px-4 py-2.5 bg-white/90 backdrop-blur-sm border-b border-slate-100">
        <Bidi text={displayName} className="text-xs font-bold text-slate-700 truncate max-w-[55%]" />
        <div
          className="rounded-lg px-3 py-1.5 text-[10px] font-semibold text-white"
          style={{ background: gradient }}
        >
          צור קשר
        </div>
      </div>

      {/* Hero section */}
      <div
        className="flex flex-col items-center justify-center px-5 py-10 text-center gap-3"
        style={{ background: gradient, minHeight: 200 }}
      >
        <div className="text-lg font-bold text-white leading-snug max-w-full [overflow-wrap:anywhere]"><Bidi text={displayName} /></div>
        <div className="text-xs text-white/75 max-w-[200px]">
          {designStyle ? DESIGN_STYLE_OPTIONS.find(o => o.value === designStyle)?.desc : 'מקצועיות ואיכות ללא פשרות'}
        </div>
        {/* WhatsApp button */}
        <div className="flex items-center gap-1.5 rounded-full bg-white/20 px-4 py-1.5 mt-1">
          <svg viewBox="0 0 24 24" className="w-3.5 h-3.5 fill-white"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>
          <span className="text-[10px] font-medium text-white">שלחו הודעה</span>
        </div>
      </div>

      {/* About section skeleton */}
      <div className="px-5 py-6 bg-white">
        <div className="h-3.5 rounded-full bg-slate-200 w-24 mb-3 animate-pulse" />
        <div className="space-y-2">
          <div className="h-2.5 rounded-full bg-slate-100 animate-pulse" />
          <div className="h-2.5 rounded-full bg-slate-100 w-4/5 animate-pulse" />
          <div className="h-2.5 rounded-full bg-slate-100 w-3/5 animate-pulse" />
        </div>
      </div>

      {/* Services section skeleton */}
      <div className="px-5 py-6 bg-slate-50">
        <div className="h-3.5 rounded-full bg-slate-200 w-28 mb-4 animate-pulse" />
        <div className="flex flex-col gap-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-xl bg-white p-3 shadow-sm flex gap-3 items-start">
              <div className="rounded-lg w-8 h-8 flex-shrink-0 animate-pulse" style={{ background: gradient, opacity: 0.25 }} />
              <div className="flex-1 space-y-1.5">
                <div className="h-2.5 rounded-full bg-slate-200 w-2/3 animate-pulse" />
                <div className="h-2 rounded-full bg-slate-100 animate-pulse" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Footer skeleton */}
      <div className="px-5 py-6" style={{ background: gradient }}>
        <div className="h-3 rounded-full bg-white/20 w-32 mx-auto mb-4 animate-pulse" />
        <div className="rounded-xl bg-white/15 py-3 text-center">
          <div className="h-2.5 rounded-full bg-white/30 w-24 mx-auto animate-pulse" />
        </div>
      </div>
    </div>
  );
}

// ─── Loading preview ──────────────────────────────────────────────────────────

const LOADING_PHASES = [
  'לומדים את תחום העסק שלכם...',
  'כותבים כותרות שמביאות פניות...',
  'בוחרים צבעים שמתאימים לעסק...',
  'מעצבים את חלקי הדף...',
  'מכינים אייקונים מותאמים...',
  'מרכיבים את הדף...',
];

function LoadingPreview({ designStyle }: { designStyle: DesignStyle }) {
  const pal = PREVIEW_PALETTE[designStyle] ?? { from: '#2E63F6', to: '#6FE7FF' };
  const gradient = `linear-gradient(150deg, ${pal.from}, ${pal.to})`;
  const [phaseIndex, setPhaseIndex] = useState(0);
  const [progress, setProgress] = useState(6);

  useEffect(() => {
    const id = setInterval(() => {
      // Advance phases but hold on the last one — never loop back to "analyzing".
      setPhaseIndex((prev) => Math.min(prev + 1, LOADING_PHASES.length - 1));
    }, 3500);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    // Simulated ease-out progress: quick at first, slowing toward ~93% where it
    // holds until the real result arrives and this component unmounts.
    const id = setInterval(() => {
      setProgress((p) => (p >= 93 ? p : p + Math.max(0.5, (93 - p) * 0.045)));
    }, 350);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-6 bg-white px-6">
      {/* Lando accompanies the build */}
      <div className="relative flex items-center justify-center">
        <div
          className="absolute w-24 h-24 rounded-full opacity-20 animate-ping motion-reduce:animate-none"
          style={{ background: gradient }}
        />
        <div className="relative z-10 lando-hover">
          <LandoBot mood="loading" size={112} />
        </div>
      </div>

      <div className="text-center space-y-1.5 min-h-[3rem] flex flex-col justify-center">
        <AnimatePresence mode="wait">
          <motion.p
            key={phaseIndex}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.35 }}
            className="text-base font-semibold text-slate-700"
          >
            {LOADING_PHASES[phaseIndex]}
          </motion.p>
        </AnimatePresence>
        <p className="text-xs text-slate-400">עוד כמה שניות…</p>
      </div>

      {/* Progress bar — gives a concrete "it's working" signal over the ~25s build */}
      <div className="w-full max-w-xs flex flex-col gap-1.5">
        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
          <div
            className="h-full rounded-full transition-[width] duration-300 ease-out"
            style={{ background: gradient, width: `${progress}%` }}
          />
        </div>
        <span className="text-[11px] font-medium text-slate-400 text-center">{Math.round(progress)}%</span>
      </div>

      {/* Bouncing dots */}
      <div className="flex gap-2">
        {[0, 1, 2].map((i) => (
          <motion.div
            key={i}
            className="w-2 h-2 rounded-full"
            style={{ background: pal.from }}
            animate={{ y: [0, -8, 0] }}
            transition={{ duration: 0.7, repeat: Infinity, delay: i * 0.15, ease: 'easeInOut' }}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Main Wizard ──────────────────────────────────────────────────────────────

export default function Wizard() {
  const { user, isAuthReady } = useUser();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  useEffect(() => {
    if (isAuthReady && !user) {
      navigate('/login', { replace: true });
    }
  }, [user, isAuthReady, navigate]);

  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(1);
  const [form, setForm] = useState<FormState>({
    page_goal: '',
    business_name: '',
    vibe: '',
    phone_number: '',
    design_style: '',
    user_provided_text: '',
    email: '',
    address: '',
    business_hours: '',
    facebook_url: '',
    instagram_url: '',
    external_link: '',
    cta_type: 'whatsapp',
    enable_form: false,
    include_testimonials: false,
    testimonial_quote: '',
    testimonial_author: '',
    logo: null,
    primary_color: '',
    secondary_color: '',
    auto_extract_colors: false,
    wants_images: false,
    image_source: 'none',
    user_images: [],
  });
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<LandingPageRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showGuidingQuestions, setShowGuidingQuestions] = useState(false);
  // README part 150: a field's error shows once the field was left (blur) or the step was submitted;
  // after that it follows the typing live. Errors the server sent back show until the field changes.
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const [serverErrors, setServerErrors] = useState<FieldErrors & Record<string, string>>({});
  // ── Optional AI intake interview (step 2) ───────────────────────────────────
  // Purely additive: questions are fetched only when the user actually reaches
  // the step, and every failure path leaves `intakeQuestions` empty, in which
  // case the step shows a "you can skip this" note and generation runs on
  // exactly the same input it used before this feature existed.
  const [intakeQuestions, setIntakeQuestions] = useState<string[]>([]);
  const [intakeAnswers, setIntakeAnswers] = useState<Record<string, string>>({});
  const [intakeLoading, setIntakeLoading] = useState(false);
  const intakeFetchedFor = useRef<string | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  // Tracks whether the user has EXPLICITLY picked a primary-CTA target
  // (step 4's four buttons). Needed so goal selection (step 0) can safely
  // default the CTA to the goal's own external link (donation/direct_sale)
  // without ever overriding a choice the user actually made.
  //
  // 2026-09-14 pre-launch audit: this hook used to live AFTER the
  // `if (!isAuthReady || !user) return null` early return below. On a
  // direct/hard navigation to /create (not via in-app SPA routing), the
  // component's first render happens before auth resolves — that render
  // calls fewer hooks (stops at the early return) than the next render once
  // auth is ready (which reaches this one) — a classic conditional-hooks
  // violation that crashed the whole page with React error #310 (a blank
  // screen, no error boundary). Moved here, above every early return, so
  // every render calls exactly the same hooks in the same order regardless
  // of auth timing.
  const ctaTypeTouchedRef = useRef(false);

  // Fires once, the first time this component actually renders for a real,
  // authenticated user (never for the pre-auth-resolved null renders) — see
  // migrations/022_funnel_events.sql / README part 34. Also above every early
  // return, same discipline as ctaTypeTouchedRef above.
  const wizardStartedRef = useRef(false);
  useEffect(() => {
    if (!isAuthReady || !user || wizardStartedRef.current) return;
    wizardStartedRef.current = true;
    trackEvent('wizard_started');
  }, [isAuthReady, user]);

  // Restore a saved draft once, when the user is known and the form is still
  // untouched; then autosave (debounced) on every change. `draftReadyRef`
  // blocks the autosave until the restore attempt has run, so the empty
  // initial form can never overwrite a saved draft.
  const draftReadyRef = useRef(false);
  useEffect(() => {
    if (!isAuthReady || !user || draftReadyRef.current) return;
    draftReadyRef.current = true;
    const d = loadDraft(user.email);
    if (!d) return;
    const restored = { ...d.form, logo: null, user_images: [] as File[] };
    if (restored.image_source === 'upload') {
      restored.image_source = 'none';
      restored.wants_images = false;
    }
    setForm((prev) => ({ ...prev, ...restored }));
    setStep(Math.min(Math.max(d.step, 0), STEPS.length - 1));
    setIntakeAnswers(d.intakeAnswers ?? {});
  }, [isAuthReady, user]);

  useEffect(() => {
    if (!user || !draftReadyRef.current || result) return;
    const t = setTimeout(() => {
      try {
        const { logo: _logo, user_images: _imgs, ...rest } = form;
        const draft: SavedDraft = { savedAt: Date.now(), step, form: rest, intakeAnswers };
        localStorage.setItem(draftKey(user.email), JSON.stringify(draft));
      } catch { /* storage full/blocked — draft saving is best-effort */ }
    }, 600);
    return () => clearTimeout(t);
  }, [form, step, intakeAnswers, user, result]);

  // ── Prefill from the business's Google card (?from=google&business=ID) ──────
  // Fetches the owner's own business details once, fills only the plain-text
  // fields the user can see and edit, and keeps a persistent "this is a draft
  // from approximate Google data" notice up before AND after creation. Nothing
  // is imported silently: no photos, no reviews; the page is created as a draft.
  const [prefillNotice, setPrefillNotice] = useState<string | null>(null);
  const [prefillError, setPrefillError] = useState<string | null>(null);
  const prefillStartedRef = useRef(false);
  const fromGoogleBusinessId = searchParams.get('from') === 'google' ? (searchParams.get('business') ?? '') : '';
  useEffect(() => {
    if (!fromGoogleBusinessId || !isAuthReady || !user || prefillStartedRef.current) return;
    if (!/^[0-9a-f-]{8,64}$/i.test(fromGoogleBusinessId)) return;
    prefillStartedRef.current = true;
    let cancelled = false;
    (async () => {
      try {
        const res = await authFetch(`/api/landing/prefill-from-google/${encodeURIComponent(fromGoogleBusinessId)}`);
        const body = (await res.json().catch(() => ({}))) as {
          prefill?: { business_name?: string; phone_number?: string; address?: string; business_hours?: string; category?: string; website?: string };
          notice?: string;
          error?: string;
        };
        if (cancelled) return;
        if (!res.ok || !body.prefill) {
          setPrefillError(body.error ?? 'לא הצלחנו למשוך את נתוני העסק מגוגל. אפשר למלא ידנית.');
          return;
        }
        const pf = body.prefill;
        // Google data wins over a stale saved draft for the fields it provides.
        setForm((prev) => ({
          ...prev,
          business_name: pf.business_name || prev.business_name,
          phone_number: pf.phone_number || prev.phone_number,
          address: pf.address || prev.address,
          business_hours: pf.business_hours || prev.business_hours,
          external_link: pf.website || prev.external_link,
          vibe: prev.vibe.trim() ? prev.vibe : (pf.category ?? ''),
        }));
        setPrefillNotice(body.notice ?? 'זו טיוטה שנוצרה מנתונים משוערים מגוגל. עבור עליה ותקן לפני פרסום.');
        trackEvent('landing_prefill_google');
      } catch {
        if (!cancelled) setPrefillError('לא הצלחנו למשוך את נתוני העסק מגוגל. אפשר למלא ידנית.');
      }
    })();
    return () => { cancelled = true; };
  }, [fromGoogleBusinessId, isAuthReady, user]);

  // A successfully created page ends the draft.
  useEffect(() => {
    if (result && user) clearDraft(user.email);
  }, [result, user]);

  useEffect(() => {
    if (!result) return;
    if (window.innerWidth >= 1024) return;
    const t = setTimeout(() => {
      previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 400);
    return () => clearTimeout(t);
  }, [result]);

  // On mobile the progress lives in the preview pane below the form — when
  // generation starts, scroll it into view so the user sees it working
  // (instead of staring at a disabled button).
  useEffect(() => {
    if (!loading) return;
    if (window.innerWidth >= 1024) return;
    const t = setTimeout(() => {
      previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 200);
    return () => clearTimeout(t);
  }, [loading]);

  // Fetch the follow-up questions lazily, the first time the user lands on the
  // intake step for a given business description. Never awaited by anything on
  // the submit path — if it is slow, fails, or is blocked by the browser, the
  // step simply stays empty and the user moves on.
  useEffect(() => {
    if (step !== INTAKE_STEP) return;
    const key = `${form.business_name.trim()}|${form.vibe.trim()}|${form.page_goal}`;
    if (!form.business_name.trim()) return;
    if (intakeFetchedFor.current === key) return;
    intakeFetchedFor.current = key;

    let cancelled = false;
    setIntakeLoading(true);
    authFetch('/api/landing/suggest-questions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        business_name: form.business_name.trim(),
        vibe: form.vibe.trim(),
        page_goal: form.page_goal || undefined,
      }),
    })
      .then((r) => (r.ok ? r.json() : { questions: [] }))
      .then((body: { questions?: string[] }) => {
        if (cancelled) return;
        setIntakeQuestions(Array.isArray(body.questions) ? body.questions.slice(0, 4) : []);
      })
      .catch(() => { if (!cancelled) setIntakeQuestions([]); })
      .finally(() => { if (!cancelled) setIntakeLoading(false); });

    return () => { cancelled = true; };
  }, [step, form.business_name, form.vibe, form.page_goal]);

  if (!isAuthReady || !user) return null;

  const uiMode: 'idle' | 'loading' | 'success' = result ? 'success' : loading ? 'loading' : 'idle';

  function update<K extends keyof FormState>(key: K, val: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: val }));
    if (serverErrors[key as string]) setServerErrors((prev) => { const n = { ...prev }; delete n[key as string]; return n; });
  }

  // ── Field checks (README part 150) ────────────────────────────────────────
  const linkFieldShown = (f: FormState) =>
    !!getGoalLabels(f.page_goal).externalLinkLabel || f.cta_type === 'link' || f.external_link.trim() !== '';

  /** Every current problem, keyed by field (or "intake:<question>"). Same rules as the server. */
  function errorsFor(f: FormState): Record<string, string> {
    const e: Record<string, string> = {};
    const put = (k: PageInputField & keyof FormState, required = false) => {
      const m = fieldError(k, f[k] as string, { required });
      if (m) e[k] = m;
    };
    put('business_name', true);
    put('vibe', true);
    put('phone_number', true);
    if (!f.design_style) e.design_style = 'בחרו סגנון עיצוב.';
    put('user_provided_text');
    intakeQuestions.forEach((q) => {
      const m = fieldError('intake_answer', intakeAnswers[q] ?? '');
      if (m) e[intakeKey(q)] = m;
    });
    if (linkFieldShown(f)) {
      put('external_link');
      if (f.cta_type === 'link' && !f.external_link.trim()) e.external_link = INPUT_MESSAGES.linkRequired;
    }
    put('email');
    put('address');
    put('business_hours');
    put('facebook_url');
    put('instagram_url');
    if (f.include_testimonials) {
      put('testimonial_quote');
      put('testimonial_author');
    }
    return e;
  }

  const stepKeys = (s: number): string[] => (s === INTAKE_STEP ? intakeQuestions.map(intakeKey) : [...(STEP_FIELDS[s] ?? [])]);
  const fieldId = (k: string) => (k.startsWith('intake:') ? `wf-intake-${intakeQuestions.indexOf(k.slice(7))}` : `wf-${k}`);
  const reveal = (keys: string[]) => setRevealed((prev) => { const n = new Set(prev); keys.forEach((k) => n.add(k)); return n; });
  const currentErrors = errorsFor(form);
  /** The error to show under a field right now, or null. */
  const errOf = (k: string): string | null =>
    revealed.has(k) || serverErrors[k] ? (currentErrors[k] ?? serverErrors[k] ?? null) : null;
  /** Props every checked input gets: id, invalid state, error link, reveal on blur. */
  const checkedProps = (k: string) => {
    const err = errOf(k);
    return {
      id: fieldId(k),
      'aria-invalid': err ? true : undefined,
      'aria-describedby': err ? `${fieldId(k)}-error` : undefined,
      onBlur: () => reveal([k]),
      className: err ? inputErrCls : inputCls,
    };
  };
  const counterOf = (k: PageInputField, value: string) =>
    COUNTED_FIELDS.has(k) ? { length: value.trim().length, max: PAGE_INPUT_LIMITS[k] } : null;

  // The step buttons keep the focus in the field on mousedown: otherwise the field's blur shows its error,
  // the error line pushes the button down before mouseup, and the click lands on nothing.
  const keepFocus = (e: React.MouseEvent) => e.preventDefault();

  /** Shows every problem of step `s` and focuses the first one. True when the step is clean. */
  function checkStep(s: number): boolean {
    const keys = stepKeys(s);
    const bad = keys.filter((k) => currentErrors[k]);
    if (!bad.length) return true;
    reveal(keys);
    setTimeout(() => document.getElementById(fieldId(bad[0]))?.focus(), 50);
    return false;
  }

  // A donation/direct_sale page collects an external link (donation/payment
  // page) but cta_type's hardcoded initial value is always 'whatsapp' — so
  // unless the user separately noticed and clicked "קישור חיצוני" on step 4,
  // the page's one real action button silently opened WhatsApp instead of
  // the link they filled in. Real bug reported by Moshe on a donation page.
  // Fix: whenever the goal changes and the user hasn't manually touched the
  // CTA-type selector, default it to whatever target that goal implies.
  function handleGoalChange(goal: PageGoal) {
    update('page_goal', goal);
    if (!ctaTypeTouchedRef.current) {
      const impliesExternalLink = goal === 'donation' || goal === 'direct_sale';
      update('cta_type', impliesExternalLink ? 'link' : 'whatsapp');
    }
  }

  function handleCtaTypeChange(v: FormState['cta_type']) {
    ctaTypeTouchedRef.current = true;
    update('cta_type', v);
  }

  function go(next: number) {
    if (next > step && !checkStep(step)) return;
    setError(null);
    setDir(next > step ? 1 : -1);
    setStep(next);
    if (next > step) trackEvent('wizard_step_reached', { step: next, label: STEPS[next] });
  }

  function setWantsImages(yes: boolean) {
    setForm((prev) => ({
      ...prev,
      wants_images: yes,
      image_source: yes ? (prev.image_source === 'none' ? 'stock' : prev.image_source) : 'none',
    }));
  }

  async function submit() {
    // The whole form, again, before anything is sent: jump back to the first step with a problem.
    const badStep = [1, INTAKE_STEP, 4].find((s) => stepKeys(s).some((k) => currentErrors[k]));
    if (badStep !== undefined) {
      reveal(stepKeys(badStep));
      setDir(-1);
      setStep(badStep);
      setError(INPUT_MESSAGES.summary);
      return;
    }
    setLoading(true);
    setError(null);
    if (!user) { setError('צריך להתחבר כדי ליצור דף'); setLoading(false); return; }
    try {
      // Resolve the effective image_source — if user toggled "wants images" but
      // form.image_source is still 'none', default to 'stock'.
      const effectiveImageSource: ImageSource =
        form.wants_images && form.image_source === 'none' ? 'stock' : form.image_source;

      console.log('[WIZARD] Submitting — image_source:', effectiveImageSource, '| wants_images:', form.wants_images);

      const fd = new FormData();
      fd.append('business_name', form.business_name);
      fd.append('phone_number', form.phone_number);
      fd.append('vibe', form.vibe);
      fd.append('image_source', effectiveImageSource);
      fd.append('design_style', form.design_style);
      if (form.page_goal) fd.append('page_goal', form.page_goal);
      fd.append('enable_form', String(form.enable_form));
      fd.append('include_testimonials', String(form.include_testimonials));
      if (form.include_testimonials) {
        if (form.testimonial_quote.trim())  fd.append('testimonial_quote', form.testimonial_quote.trim());
        if (form.testimonial_author.trim()) fd.append('testimonial_author', form.testimonial_author.trim());
      }
      fd.append('owner_email', user.email);
      // Merge the optional intake answers into the SAME free-text channel the
      // generator already reads (`user_provided_text`) rather than adding a new
      // data path — unanswered questions are dropped, and if the user skipped the
      // step entirely this is byte-for-byte what the wizard sent before.
      const answered = intakeQuestions
        .map((q) => [q, (intakeAnswers[q] ?? '').trim()] as const)
        .filter(([, a]) => a !== '');
      const enrichedText = [
        form.user_provided_text.trim(),
        answered.length
          ? ['פרטים נוספים שסופקו:', ...answered.map(([q, a]) => `- ${q} ${a}`)].join('\n')
          : '',
      ].filter(Boolean).join('\n\n');
      if (enrichedText) fd.append('user_provided_text', enrichedText);
      if (form.email.trim())          fd.append('email', form.email.trim());
      if (form.address.trim())        fd.append('address', form.address.trim());
      if (form.business_hours.trim()) fd.append('business_hours', form.business_hours.trim());
      if (form.facebook_url.trim())   fd.append('facebook_url', form.facebook_url.trim());
      if (form.instagram_url.trim())  fd.append('instagram_url', form.instagram_url.trim());
      if (form.external_link.trim())  fd.append('external_link', form.external_link.trim());
      fd.append('cta_type', form.cta_type);
      // Brand colors
      if (form.auto_extract_colors) {
        fd.append('auto_extract_colors', 'true');
      } else {
        if (/^#[0-9a-fA-F]{6}$/.test(form.primary_color))   fd.append('primary_color', form.primary_color);
        if (/^#[0-9a-fA-F]{6}$/.test(form.secondary_color)) fd.append('secondary_color', form.secondary_color);
      }
      if (form.logo) fd.append('logo', form.logo);
      if (effectiveImageSource === 'upload') {
        form.user_images.forEach((img) => fd.append('user_images', img));
      }

      const res = await authFetch('/api/landing', { method: 'POST', body: fd });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; field_errors?: Record<string, string> };
        // The server checks the same rules (and never trusts this page): show its errors under the fields.
        if (res.status === 400 && body.field_errors && Object.keys(body.field_errors).length) {
          const fe = body.field_errors;
          setServerErrors(fe);
          reveal(Object.keys(fe));
          const back = [1, 4].find((s) => (STEP_FIELDS[s] ?? []).some((k) => fe[k]));
          if (back !== undefined) { setDir(-1); setStep(back); }
          throw new Error(INPUT_MESSAGES.summary);
        }
        throw new Error(body.error ?? `שגיאה ${res.status}`);
      }
      setResult((await res.json()) as LandingPageRecord);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'שגיאה לא ידועה');
    } finally {
      setLoading(false);
    }
  }

  const goalLabels = getGoalLabels(form.page_goal);

  // Step 0 needs a choice. The other steps are checked when "הבא" is pressed (checkStep), so the button
  // stays clickable and pressing it shows what is missing instead of silently doing nothing.
  const canNext = step === 0 ? form.page_goal !== '' : true;
  const phoneKindNow = phoneKind(form.phone_number);
  const phoneHint = form.cta_type === 'whatsapp' && phoneKindNow && phoneKindNow !== 'mobile'
    ? 'הכפתור הראשי בדף פותח וואטסאפ. אם למספר הזה אין וואטסאפ, בחרו בשלב "קשר ולינקים" כפתור טלפון.'
    : null;

  const steps = [
    // ── Step 0: Page Goal ─────────────────────────────────────────────────────
    <Step key="step-goal" title="מה מטרת הדף?" subtitle="כך נתאים את הכותרות, הכפתורים וסגנון הכתיבה">
      <PageGoalCards value={form.page_goal} onChange={handleGoalChange} />
    </Step>,

    // ── Step 1: Core ──────────────────────────────────────────────────────────
    <Step key="step-core" title="ספרו לנו על העסק" subtitle="פרטי הבסיס שישמשו לבניית הדף">
      <Field label={goalLabels.businessName} icon={<Building2 size={15} />} htmlFor={fieldId('business_name')} error={errOf('business_name')}>
        <input {...checkedProps('business_name')} placeholder={goalLabels.businessNamePlaceholder}
          value={form.business_name} onChange={(e) => update('business_name', e.target.value)} autoFocus />
      </Field>
      <Field label={goalLabels.vibe} icon={<AlignLeft size={15} />} htmlFor={fieldId('vibe')} error={errOf('vibe')}>
        <input {...checkedProps('vibe')} placeholder={goalLabels.vibePlaceholder}
          value={form.vibe} onChange={(e) => update('vibe', e.target.value)} />
      </Field>
      <Field label="מספר וואטסאפ *" icon={<Phone size={15} />} htmlFor={fieldId('phone_number')} error={errOf('phone_number')} hint={phoneHint}>
        <input {...checkedProps('phone_number')} placeholder="050-1234567" type="tel" dir="ltr" inputMode="tel" autoComplete="tel"
          value={form.phone_number} onChange={(e) => update('phone_number', e.target.value)} />
      </Field>
      <Field label="סגנון עיצוב *" icon={<Sparkles size={15} />} error={errOf('design_style')}>
        <DesignStyleCards value={form.design_style} onChange={(v) => update('design_style', v)} />
      </Field>
      <Field label={goalLabels.userText} icon={<FileText size={15} />} htmlFor={fieldId('user_provided_text')}
        error={errOf('user_provided_text')} counter={counterOf('user_provided_text', form.user_provided_text)}>
        <textarea {...checkedProps('user_provided_text')} className={`${checkedProps('user_provided_text').className} resize-none`} rows={3}
          placeholder={goalLabels.userTextPlaceholder}
          value={form.user_provided_text}
          onChange={(e) => update('user_provided_text', e.target.value)} />
        <button
          type="button"
          onClick={() => setShowGuidingQuestions((v) => !v)}
          className="flex items-center gap-1.5 text-xs text-[#2E63F6] hover:text-indigo-700 transition self-start mt-0.5"
        >
          <Sparkles size={12} />
          {showGuidingQuestions ? 'סגור שאלות מנחות' : 'אין לכם טקסט? לחצו לשאלות מנחות'}
        </button>
        <AnimatePresence>
          {showGuidingQuestions && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: 'easeInOut' }}
              className="overflow-hidden"
            >
              <div className="flex flex-col gap-2.5 rounded-xl border border-indigo-100 bg-indigo-50/70 p-3.5 mt-1">
                <p className="text-xs font-semibold text-[#1E4FD6]">ענו על השאלות האלה בתיבה למעלה:</p>
                {[
                  'מה הלקוחות הכי אוהבים בשירות שלכם?',
                  'מה הבעיה הכי גדולה שאתם פותרים להם?',
                  'מה מייחד אתכם מהמתחרים?',
                ].map((q, i) => (
                  <div key={i} className="flex items-start gap-2">
                    <span className="flex-shrink-0 w-4 h-4 rounded-full bg-indigo-200 text-indigo-700 text-[10px] font-bold flex items-center justify-center mt-0.5">
                      {i + 1}
                    </span>
                    <span className="text-xs text-indigo-700 leading-snug">{q}</span>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Field>
    </Step>,

    // ── Step 2: Optional AI intake interview ──────────────────────────────────
    <Step
      key="step-intake"
      title="עוד כמה פרטים שיהפכו את הדף לשלכם"
      subtitle="שאלות קצרות שהתאמנו לעסק שלכם — כל תשובה הופכת למשפט מדויק בדף במקום לניסוח כללי. הכל אופציונלי, אפשר לדלג."
    >
      {intakeLoading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-slate-100 bg-slate-50 py-8 text-sm text-slate-500">
          <Loader2 size={16} className="animate-spin text-[#2E63F6]" />
          מכינים שאלות שמתאימות לעסק שלכם…
        </div>
      ) : intakeQuestions.length === 0 ? (
        <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-6 text-center">
          <p className="text-sm text-slate-500">לא הצלחנו להכין שאלות הפעם — אפשר פשוט להמשיך הלאה.</p>
        </div>
      ) : (
        <>
          {intakeQuestions.map((q) => (
            <Field key={q} label={q} icon={<Sparkles size={15} />} htmlFor={fieldId(intakeKey(q))}
              error={errOf(intakeKey(q))} counter={counterOf('intake_answer', intakeAnswers[q] ?? '')}>
              <input
                {...checkedProps(intakeKey(q))}
                placeholder="תשובה קצרה — אפשר להשאיר ריק"
                value={intakeAnswers[q] ?? ''}
                onChange={(e) => setIntakeAnswers((prev) => ({ ...prev, [q]: e.target.value }))}
              />
            </Field>
          ))}
          {/* README part 150: says exactly what the system does, no more. "לעולם לא ימציא נתונים" was a
              promise the generator could not keep (src/services/pageHonesty.ts). */}
          <p className="text-xs text-slate-500 leading-snug">
            עונים רק על מה שבטוחים בו. מספרים, מחירים, שנים, הסמכות ופרטי מוצר מופיעים בדף רק אם כתבתם אותם, ושאלות נפוצות נכתבות רק מתוך מה שמסרתם. את שאר הדף Pagey מנסח בלשון כללית, ולכן כדאי לקרוא אותו לפני הפרסום.
          </p>
        </>
      )}
    </Step>,

    // ── Step 3: Logo + Brand colors ───────────────────────────────────────────
    <Step key="step-logo" title="לוגו ומיתוג" subtitle="עיצוב חזותי לדף שלכם (הכל אופציונלי)">
      <LogoUpload
        file={form.logo}
        onChange={(f, err) => {
          update('logo', f);
          if (!f) update('auto_extract_colors', false);
          setError(err ?? null);
        }}
      />
      <BrandColorSection
        primaryColor={form.primary_color}
        secondaryColor={form.secondary_color}
        autoExtract={form.auto_extract_colors}
        hasLogo={!!form.logo}
        onPrimaryChange={(v) => update('primary_color', v)}
        onSecondaryChange={(v) => update('secondary_color', v)}
        onAutoExtractChange={(v) => update('auto_extract_colors', v)}
      />
    </Step>,

    // ── Step 4: Contact & Links ───────────────────────────────────────────────
    <Step key="step-contact" title="קשר ולינקים" subtitle="פרטי קשר ורשתות חברתיות (הכל אופציונלי)">
      <Field label="כפתור הפעולה הראשי בדף יפנה אל:" icon={<ExternalLink size={15} />}>
        <div className="grid grid-cols-2 gap-2">
          {([
            { v: 'whatsapp', label: 'וואטסאפ' },
            { v: 'phone', label: 'טלפון' },
            { v: 'email', label: 'אימייל' },
            { v: 'link', label: 'קישור חיצוני' },
          ] as { v: FormState['cta_type']; label: string }[]).map((o) => (
            <button key={o.v} type="button" onClick={() => handleCtaTypeChange(o.v)}
              className={`px-3 py-2 rounded-xl border text-sm font-medium transition ${form.cta_type === o.v ? 'border-[#2E63F6] bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>
              {o.label}
            </button>
          ))}
        </div>
      </Field>
      {/* Shown whenever the primary CTA points at a custom link — either because
          the chosen goal (donation/direct_sale) suggests one, or because the user
          explicitly picked "קישור חיצוני" as the CTA type above. Previously this
          was gated on the goal alone, so picking "קישור חיצוני" for any other goal
          (e.g. lead_gen) left no field to fill it in — a real dead-CTA bug. */}
      {linkFieldShown(form) && (
        <Field
          label={`${goalLabels.externalLinkLabel ?? 'קישור חיצוני'}${form.cta_type === 'link' ? ' *' : ''}`}
          icon={<ExternalLink size={15} />}
          htmlFor={fieldId('external_link')} error={errOf('external_link')}
        >
          <input {...checkedProps('external_link')} placeholder={goalLabels.externalLinkPlaceholder || 'https://...'} type="url" dir="ltr" inputMode="url"
            value={form.external_link} onChange={(e) => update('external_link', e.target.value)} />
        </Field>
      )}
      <Field label="כתובת אימייל" icon={<Mail size={15} />} htmlFor={fieldId('email')} error={errOf('email')}>
        <input {...checkedProps('email')} placeholder="info@mybusiness.co.il" type="email" dir="ltr" autoComplete="email"
          value={form.email} onChange={(e) => update('email', e.target.value)} />
      </Field>
      <Field label="כתובת (אופציונלי)" icon={<MapPin size={15} />} htmlFor={fieldId('address')} error={errOf('address')}>
        <input {...checkedProps('address')} placeholder="רחוב הרצל 12, תל אביב"
          value={form.address} onChange={(e) => update('address', e.target.value)} />
      </Field>
      <Field label="שעות פעילות (אופציונלי)" icon={<Clock size={15} />} htmlFor={fieldId('business_hours')}
        error={errOf('business_hours')} counter={form.business_hours.length > PAGE_INPUT_LIMITS.business_hours * 0.7 ? counterOf('business_hours', form.business_hours) : null}>
        <input {...checkedProps('business_hours')} placeholder="א'-ה' 9:00-19:00, ו' 9:00-14:00"
          value={form.business_hours} onChange={(e) => update('business_hours', e.target.value)} />
      </Field>
      <Field label="קישור לעמוד Facebook" icon={<Link2 size={15} />} htmlFor={fieldId('facebook_url')} error={errOf('facebook_url')}>
        <input {...checkedProps('facebook_url')} placeholder="https://facebook.com/mybusiness" type="url" dir="ltr" inputMode="url"
          value={form.facebook_url} onChange={(e) => update('facebook_url', e.target.value)} />
      </Field>
      <Field label="קישור לעמוד Instagram" icon={<Link2 size={15} />} htmlFor={fieldId('instagram_url')} error={errOf('instagram_url')}>
        <input {...checkedProps('instagram_url')} placeholder="https://instagram.com/mybusiness" type="url" dir="ltr" inputMode="url"
          value={form.instagram_url} onChange={(e) => update('instagram_url', e.target.value)} />
      </Field>
      <ToggleSwitch
        checked={form.enable_form}
        onChange={(v) => update('enable_form', v)}
        label="להוסיף לדף טופס פנייה מלקוחות"
      />
      <ToggleSwitch
        checked={form.include_testimonials}
        onChange={(v) => update('include_testimonials', v)}
        label="הוספת אזור המלצות מלקוחות"
      />
      {/* Optional real quote — genuinely optional: leaving these empty keeps the
          existing placeholder-quote behavior (hidden from real visitors until
          the owner edits it in later). Filled in, the AI uses it verbatim
          instead of generating a placeholder — see USE_PROVIDED_SPECIFICS_RULE. */}
      <AnimatePresence>
        {form.include_testimonials && (
          <motion.div key="testimonial-fields" {...fadeIn} className="flex flex-col gap-3">
            <Field label="ציטוט אמיתי מלקוח (אופציונלי)" icon={<Quote size={15} />} htmlFor={fieldId('testimonial_quote')}
              error={errOf('testimonial_quote')} counter={counterOf('testimonial_quote', form.testimonial_quote)}>
              <textarea {...checkedProps('testimonial_quote')} rows={2} placeholder="למשל: 'קיבלנו שירות מהיר ומקצועי, ממליצים בחום'"
                value={form.testimonial_quote} onChange={(e) => update('testimonial_quote', e.target.value)} />
            </Field>
            <Field label="שם הלקוח (אופציונלי)" icon={<User size={15} />} htmlFor={fieldId('testimonial_author')} error={errOf('testimonial_author')}>
              <input {...checkedProps('testimonial_author')} placeholder="לדוגמה: דנה כהן"
                value={form.testimonial_author} onChange={(e) => update('testimonial_author', e.target.value)} />
            </Field>
          </motion.div>
        )}
      </AnimatePresence>
    </Step>,

    // ── Step 5: Images ────────────────────────────────────────────────────────
    <Step key="step-images" title="תמונות" subtitle="האם תרצו לשלב תמונות בדף?">
      <div className="grid grid-cols-2 gap-2">
        {[
          { label: 'לא, תודה', value: false },
          { label: 'כן, בבקשה!', value: true },
        ].map((opt) => (
          <button key={String(opt.value)} type="button" onClick={() => setWantsImages(opt.value)}
            className={`rounded-xl border-2 py-3 text-sm font-medium transition ${
              form.wants_images === opt.value
                ? 'border-[#2E63F6] bg-indigo-50 text-indigo-700'
                : 'border-slate-200 text-slate-600 hover:border-indigo-200'
            }`}>
            {opt.label}
          </button>
        ))}
      </div>

      <AnimatePresence>
        {form.wants_images && (
          <motion.div key="image-opts" {...fadeIn} className="flex flex-col gap-3">
            <ImageSourceCards
              value={form.image_source === 'none' ? 'stock' : form.image_source}
              onChange={(v) => update('image_source', v)}
            />
            <AnimatePresence>
              {form.image_source === 'upload' && (
                <motion.div key="upload-area" {...fadeIn}>
                  <UserImagesUpload
                    files={form.user_images}
                    onChange={(files, err) => { update('user_images', files); setError(err ?? null); }}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </Step>,
  ];

  return (
    <div className="min-h-screen py-6 px-4" dir="rtl" style={{ background: 'var(--bg)' }}>
      <div className="max-w-6xl mx-auto">
        {/* Page header — Lando greets and reacts to what's happening */}
        <div className="flex flex-col items-center text-center mb-8">
          <div className="lando-hover">
            <LandoBot mood={result ? 'success' : error ? 'error' : 'request'} size={96} />
          </div>
          <h1 className="text-2xl font-extrabold mt-1" style={{ color: 'var(--navy)' }}>בואו נבנה את הדף שלכם</h1>
          <p className="text-sm mt-1" style={{ color: 'var(--muted)' }}>ספרו ל-Pagey על העסק — והוא בונה את השאר</p>
        </div>

        {(prefillNotice || prefillError) && (
          <div
            role="status"
            className={`mb-5 rounded-xl border px-4 py-3 text-sm leading-relaxed ${
              prefillNotice ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-slate-200 bg-slate-50 text-slate-600'
            }`}
          >
            {prefillNotice ?? prefillError}
            {prefillNotice && !result && (
              <span className="block mt-1 text-xs opacity-80">הפרטים מולאו מראש ואפשר לערוך כל שדה. הדף ייווצר כטיוטה ולא יתפרסם אוטומטית.</span>
            )}
            {prefillNotice && result && (
              <span className="block mt-1 text-xs opacity-80">הדף נוצר כטיוטה ועדיין לא מפורסם. בדקו אותו ותקנו לפני פרסום.</span>
            )}
          </div>
        )}

        {/* Two-column grid — RTL: first child = right (form), second child = left (preview) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 items-start">

          {/* ── Form column (right side in RTL) ─────────────────────────────── */}
          <div className="rounded-2xl bg-white shadow-lg shadow-slate-200/60 px-6 py-7">
            {result ? (
              /* Success state in form column */
              <motion.div
                initial={{ opacity: 0, scale: 0.95 }}
                animate={{ opacity: 1, scale: 1 }}
                className="flex flex-col items-center gap-6 py-8 text-center"
              >
                <motion.div
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: 'spring', stiffness: 300, delay: 0.15 }}
                  className="rounded-full bg-emerald-100 p-5 text-emerald-500"
                >
                  <CheckCircle2 size={40} />
                </motion.div>
                <div>
                  <h2 className="text-xl font-bold text-slate-800">הדף שלכם מוכן! 🎉</h2>
                  <p className="mt-2 text-sm text-slate-500">
                    הדף עבור <Bidi text={result.business_name} className="font-semibold text-slate-700" /> נוצר בהצלחה.
                  </p>
                </div>
                <Link
                  to={`/p/${result.slug}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 rounded-xl bg-[#2E63F6] px-6 py-3 text-sm font-semibold text-white shadow-md hover:bg-[#1E4FD6] transition"
                >
                  <ExternalLink size={16} />
                  פתח את הדף שלי
                </Link>
                <p className="text-xs text-slate-400 font-mono" dir="ltr">{publicPageLabel(result.slug, result.subdomain)}</p>
                {result.image_warnings && result.image_warnings.length > 0 && (
                  <div role="status" className="w-full rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-right text-xs leading-relaxed text-amber-900">
                    {result.image_warnings.slice(0, 3).map((w, i) => (
                      <p key={i}>{w.fileName ? <>"<Bidi text={w.fileName} />": </> : ''}{w.message}</p>
                    ))}
                    {result.image_warnings.length > 3 && <p>ועוד {result.image_warnings.length - 3} תמונות.</p>}
                    <p className="mt-1 text-amber-800">אפשר להחליף תמונה בכל רגע, בעריכת הדף.</p>
                  </div>
                )}
              </motion.div>
            ) : (
              <>
                <ProgressBar current={step} total={STEPS.length} />

                <div className="relative overflow-x-hidden" style={{ minHeight: 320 }}>
                  <AnimatePresence initial={false} custom={dir} mode="wait">
                    <motion.div key={step} custom={dir} variants={slideVariants}
                      initial="enter" animate="center" exit="exit" transition={spring}>
                      {steps[step]}
                    </motion.div>
                  </AnimatePresence>
                </div>

                {error && (
                  <p className="mt-4 text-xs text-red-500 text-center rounded-lg bg-red-50 px-3 py-2">
                    {error}
                  </p>
                )}

                <div className="mt-8 flex items-center justify-between gap-3">
                  {step > 0 ? (
                    <button onClick={() => go(step - 1)} onMouseDown={keepFocus}
                      className="flex items-center gap-1 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50 transition">
                      <ChevronLeft size={16} />חזרה
                    </button>
                  ) : <div />}

                  {step < STEPS.length - 1 ? (
                    <button onClick={() => go(step + 1)} onMouseDown={keepFocus} disabled={!canNext}
                      className="flex-1 rounded-xl bg-[#2E63F6] py-2.5 text-sm font-semibold text-white hover:bg-[#1E4FD6] disabled:opacity-40 disabled:cursor-not-allowed transition">
                      הבא
                    </button>
                  ) : (
                    <button onClick={submit} onMouseDown={keepFocus} disabled={loading}
                      className="flex-1 rounded-xl bg-[#2E63F6] py-2.5 text-sm font-semibold text-white hover:bg-[#1E4FD6] disabled:opacity-80 transition flex items-center justify-center gap-2">
                      {loading ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          בונה את הדף שלך…
                        </>
                      ) : 'צרו את הדף שלי ✦'}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          {/* ── Preview column (left side in RTL) ───────────────────────────── */}
          <div
            ref={previewRef}
            className="h-[62vh] lg:h-[calc(100vh-3.5rem)] lg:sticky lg:top-7 rounded-[2rem] overflow-hidden border-[12px] border-gray-900 shadow-2xl flex flex-col"
          >
            {/* Browser chrome bar */}
            <div className="bg-gray-900 h-7 flex items-center gap-2 px-3 flex-shrink-0">
              <div className="flex gap-1.5">
                <div className="w-2.5 h-2.5 rounded-full bg-red-400/80" />
                <div className="w-2.5 h-2.5 rounded-full bg-yellow-400/80" />
                <div className="w-2.5 h-2.5 rounded-full bg-green-400/80" />
              </div>
              <span className="flex-1 text-center text-gray-500 text-[11px] font-medium truncate">
                {uiMode === 'success' && result ? publicPageLabel(result.slug, result.subdomain) : 'תצוגה מקדימה בזמן אמת'}
              </span>
            </div>

            {/* Preview content area */}
            <div className="flex-1 relative overflow-hidden bg-white">
              <AnimatePresence mode="wait">
                {uiMode === 'idle' && (
                  <motion.div
                    key="idle"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={{ duration: 0.25 }}
                    className="absolute inset-0 overflow-hidden"
                  >
                    <IdleSkeletonPreview
                      businessName={form.business_name}
                      designStyle={form.design_style}
                    />
                  </motion.div>
                )}

                {uiMode === 'loading' && (
                  <motion.div
                    key="loading"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.3 }}
                    className="absolute inset-0"
                  >
                    <LoadingPreview designStyle={form.design_style} />
                  </motion.div>
                )}

                {uiMode === 'success' && result && (
                  <motion.div
                    key="success"
                    className="absolute inset-0"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ duration: 0.5, delay: 0.2 }}
                  >
                    <iframe
                      src={`/p/${result.slug}`}
                      className="w-full h-full border-0"
                      title="תצוגה מקדימה"
                    />
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

        </div>

      </div>
    </div>
  );
}
