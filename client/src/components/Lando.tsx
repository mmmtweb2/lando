// Lando — the brand mascot ("Pagey" in the UI). Used as the logo (LandoMark) and as a contextual
// companion (LandoBot) that reacts to what's happening: loading, error, success,
// asking a question, requesting info. Palette matches the system tokens.
// Redesign phase 1 (docs/redesign-pagey-assistant.md) added three moods in the same style:
// 'waving' (hello), 'pointing' (points at an action) and 'working' (busy for you, at a laptop),
// plus `badge="seo"` (a magnifying-glass badge: the same character as Pagey SEO, not a new one).
// Every animation is a CSS class that index.css switches off under prefers-reduced-motion.

export type LandoMood =
  | 'default'
  | 'question'
  | 'error'
  | 'request'
  | 'loading'
  | 'success'
  | 'waving'
  | 'pointing'
  | 'working';

export const LANDO_MOODS: LandoMood[] = ['default', 'question', 'error', 'request', 'loading', 'success', 'waving', 'pointing', 'working'];

/** Spoken name of each mood (aria-label), so a screen reader hears what the character does. */
const MOOD_LABEL: Record<LandoMood, string> = {
  default: 'Pagey',
  question: 'Pagey שואל',
  error: 'Pagey, משהו השתבש',
  request: 'Pagey מבקש פרטים',
  loading: 'Pagey עובד על זה',
  success: 'Pagey שמח, זה מוכן',
  waving: 'Pagey מנופף לשלום',
  pointing: 'Pagey מצביע על הפעולה הבאה',
  working: 'Pagey עובד בשבילכם',
};

const C = {
  navy: '#0E2148',
  screen: '#132A54',
  blue: '#2E63F6',
  shell: '#E9EEFB',
  glow: '#6FE7FF',
  warn: '#FF7A6B',
  ok: '#5AE6A8',
};

interface LandoBotProps {
  mood?: LandoMood;
  size?: number;
  className?: string;
  /** 'seo': the Pagey SEO variant — a small magnifying-glass badge on the head. */
  badge?: 'seo';
  /** Mirror the character (e.g. 'pointing' toward the other side). */
  flip?: boolean;
  /** Accessible name; defaults to the mood's label. Pass '' when the character is decorative. */
  label?: string;
}

export function LandoBot({ mood = 'default', size = 160, className = '', badge, flip = false, label }: LandoBotProps) {
  const chest = mood === 'error' ? C.warn : mood === 'success' || mood === 'waving' ? C.ok : C.glow;
  const name = label ?? (badge === 'seo' ? `${MOOD_LABEL[mood]} (Pagey SEO · קידום בגוגל)` : MOOD_LABEL[mood]);
  const decorative = name === '';
  const arms = mood === 'request' || mood === 'waving' || mood === 'pointing' || mood === 'working' ? mood : 'plain';
  return (
    <svg
      key={mood}
      viewBox="0 0 140 150"
      width={size}
      height={(size * 150) / 140}
      className={`${mood === 'error' ? 'lando-shake' : ''} ${className}`.trim()}
      style={{ overflow: 'visible', display: 'block', transform: flip ? 'scaleX(-1)' : undefined }}
      {...(decorative ? { 'aria-hidden': true, focusable: false } : { role: 'img', 'aria-label': name })}
    >
      <path d="M54 112 L44 128 M35 128 H53" stroke={C.navy} strokeWidth="5" strokeLinecap="round" fill="none" />
      <path d="M86 112 L96 128 M87 128 H105" stroke={C.navy} strokeWidth="5" strokeLinecap="round" fill="none" />

      {arms === 'request' && (
        <>
          <rect x="32" y="90" width="10" height="20" rx="5" fill={C.blue} />
          <path d="M94 96 Q114 96 120 86" stroke={C.blue} strokeWidth="9" strokeLinecap="round" fill="none" />
          <circle cx="122" cy="82" r="7" fill={C.blue} />
          <g className="lando-float">
            <rect x="113" y="50" width="18" height="22" rx="3" fill={C.shell} stroke={C.navy} strokeWidth="2.5" />
            <path d="M118 57 h8 M118 62 h8 M118 67 h5" stroke={C.navy} strokeWidth="2" strokeLinecap="round" />
          </g>
        </>
      )}
      {arms === 'plain' && (
        <>
          <rect x="32" y="90" width="10" height="20" rx="5" fill={C.blue} />
          <rect x="98" y="90" width="10" height="20" rx="5" fill={C.blue} />
        </>
      )}
      {arms === 'waving' && (
        <>
          <rect x="32" y="90" width="10" height="20" rx="5" fill={C.blue} />
          {/* raised arm, swinging from the shoulder */}
          <g className="lando-wave" style={{ transformOrigin: '96px 94px', transformBox: 'view-box' }}>
            <path d="M94 95 Q112 88 116 67" stroke={C.blue} strokeWidth="9" strokeLinecap="round" fill="none" />
            <circle cx="117" cy="61" r="7.5" fill={C.blue} />
            <path d="M127 52 q5 4 4 11 M132 45 q8 7 5 18" stroke={C.glow} strokeWidth="3" strokeLinecap="round" fill="none" />
          </g>
        </>
      )}
      {arms === 'pointing' && (
        <>
          <rect x="98" y="90" width="10" height="20" rx="5" fill={C.blue} />
          {/* arm stretched out to the side, a finger toward the action */}
          <path d="M48 97 Q34 97 24 91" stroke={C.blue} strokeWidth="9" strokeLinecap="round" fill="none" />
          <circle cx="21" cy="89" r="7" fill={C.blue} />
          <path d="M17 86 L9 81" stroke={C.blue} strokeWidth="5" strokeLinecap="round" />
          <g className="lando-nudge">
            <path d="M4 70 l-3 -3 M2 81 h-4 M4 92 l-3 3" stroke={C.glow} strokeWidth="3" strokeLinecap="round" />
          </g>
        </>
      )}

      <rect x="46" y="86" width="48" height="30" rx="12" fill={C.blue} />
      <circle cx="70" cy="101" r="5" fill={chest} className="lando-pulse" />

      {arms === 'working' && (
        <>
          {/* a laptop held in front of the body, lid facing us, arms reaching to the keys */}
          <path d="M44 100 Q36 108 42 116" stroke={C.blue} strokeWidth="9" strokeLinecap="round" fill="none" />
          <path d="M96 100 Q104 108 98 116" stroke={C.blue} strokeWidth="9" strokeLinecap="round" fill="none" />
          <rect x="40" y="92" width="60" height="26" rx="4" fill={C.shell} stroke={C.navy} strokeWidth="3" />
          <circle cx="70" cy="105" r="4.5" fill={C.glow} className="lando-pulse" />
          <path d="M32 118 H108 Q108 124 102 124 H38 Q32 124 32 118 Z" fill={C.navy} />
          {/* a small gear turning beside the head: busy, for you */}
          <g className="lando-spin" style={{ transformOrigin: '121px 24px', transformBox: 'view-box' }}>
            <circle cx="121" cy="24" r="6.5" fill="none" stroke={C.blue} strokeWidth="3.5" />
            <path d="M121 13 v4 M121 31 v4 M110 24 h4 M128 24 h4 M113.2 16.2 l2.8 2.8 M126 29 l2.8 2.8 M113.2 31.8 l2.8 -2.8 M126 19 l2.8 -2.8" stroke={C.blue} strokeWidth="3" strokeLinecap="round" />
          </g>
        </>
      )}

      {mood === 'error' ? (
        <>
          <path d="M70 28 Q70 16 60 14" stroke={C.navy} strokeWidth="4" strokeLinecap="round" fill="none" />
          <circle cx="57" cy="14" r="4.5" fill={C.warn} />
        </>
      ) : (
        <g transform={mood === 'question' ? 'rotate(16 70 28)' : undefined}>
          <line x1="70" y1="28" x2="70" y2="12" stroke={C.navy} strokeWidth="4" strokeLinecap="round" />
          {mood === 'success' ? (
            <path d="M70 3 L72.5 8.5 L78 11 L72.5 13.5 L70 19 L67.5 13.5 L62 11 L67.5 8.5 Z" fill={C.ok} />
          ) : (
            <circle cx="70" cy="9" r="4.5" fill={C.glow} className="lando-pulse" />
          )}
        </g>
      )}

      <rect x="24" y="44" width="8" height="18" rx="4" fill={C.blue} />
      <rect x="108" y="44" width="8" height="18" rx="4" fill={C.blue} />
      <rect x="32" y="26" width="76" height="56" rx="18" fill={C.shell} stroke={C.navy} strokeWidth="3" />
      <rect x="42" y="36" width="56" height="36" rx="10" fill={C.screen} />

      {mood === 'default' && (
        <>
          <circle cx="57" cy="51" r="5.5" fill={C.glow} />
          <circle cx="83" cy="51" r="5.5" fill={C.glow} />
          <path d="M61 61 Q70 67 79 61" stroke={C.glow} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </>
      )}
      {mood === 'question' && (
        <>
          <circle cx="57" cy="51" r="6.5" fill={C.glow} />
          <path d="M77 51 h12" stroke={C.glow} strokeWidth="4" strokeLinecap="round" />
          <circle cx="70" cy="63" r="3.5" stroke={C.glow} strokeWidth="3" fill="none" />
          <text x="112" y="30" fontSize="30" fontWeight="800" fill={C.blue} className="lando-bob">?</text>
        </>
      )}
      {mood === 'error' && (
        <>
          <path d="M50 47 L64 53" stroke={C.glow} strokeWidth="4" strokeLinecap="round" />
          <path d="M90 47 L76 53" stroke={C.glow} strokeWidth="4" strokeLinecap="round" />
          <path d="M61 66 Q70 59 79 66" stroke={C.glow} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </>
      )}
      {mood === 'request' && (
        <>
          <circle cx="57" cy="51" r="5.5" fill={C.glow} />
          <circle cx="83" cy="51" r="5.5" fill={C.glow} />
          <path d="M62 62 Q70 66 78 62" stroke={C.glow} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </>
      )}
      {mood === 'loading' && (
        <>
          <circle cx="56" cy="54" r="4.5" fill={C.glow} className="lando-blink" style={{ animationDelay: '0s' }} />
          <circle cx="70" cy="54" r="4.5" fill={C.glow} className="lando-blink" style={{ animationDelay: '.2s' }} />
          <circle cx="84" cy="54" r="4.5" fill={C.glow} className="lando-blink" style={{ animationDelay: '.4s' }} />
        </>
      )}
      {mood === 'success' && (
        <>
          <path d="M50 53 Q57 45 64 53" stroke={C.glow} strokeWidth="4" fill="none" strokeLinecap="round" />
          <path d="M76 53 Q83 45 90 53" stroke={C.glow} strokeWidth="4" fill="none" strokeLinecap="round" />
          <path d="M58 60 Q70 71 82 60" stroke={C.glow} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </>
      )}
      {mood === 'waving' && (
        <>
          {/* one eye open, one happy arc: a friendly hello */}
          <circle cx="57" cy="50" r="5.5" fill={C.glow} />
          <path d="M77 52 Q83 45 89 52" stroke={C.glow} strokeWidth="4" fill="none" strokeLinecap="round" />
          <path d="M58 59 Q70 70 82 59" stroke={C.glow} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </>
      )}
      {mood === 'pointing' && (
        <>
          {/* eyes glance toward the pointing hand */}
          <circle cx="53" cy="51" r="5.5" fill={C.glow} />
          <circle cx="79" cy="51" r="5.5" fill={C.glow} />
          <path d="M57 61 Q65 67 75 61" stroke={C.glow} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </>
      )}
      {mood === 'working' && (
        <>
          {/* focused: eyes down on the keys under a level brow, a small determined smile */}
          <path d="M50 46 h13 M77 46 h13" stroke={C.glow} strokeWidth="3" strokeLinecap="round" />
          <circle cx="57" cy="55" r="5" fill={C.glow} />
          <circle cx="83" cy="55" r="5" fill={C.glow} />
          <path d="M64 65 Q70 67.5 76 65" stroke={C.glow} strokeWidth="3.5" fill="none" strokeLinecap="round" />
        </>
      )}

      {badge === 'seo' && (
        <g>
          {/* Pagey SEO: a magnifying-glass badge on the head's corner */}
          <circle cx="30" cy="30" r="14" fill={C.blue} stroke="#fff" strokeWidth="3" />
          <circle cx="28" cy="28" r="5.5" fill="none" stroke="#fff" strokeWidth="3" />
          <path d="M32 32 L37 37" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}

interface LandoMarkProps {
  size?: number;
  className?: string;
  /** 'seo': the Pagey SEO mark — the same head with the magnifying-glass badge on its lower corner */
  badge?: 'seo';
}

// Head-only variant — logo mark / favicon.
export function LandoMark({ size = 48, className = '', badge }: LandoMarkProps) {
  const seo = badge === 'seo';
  return (
    <svg viewBox={seo ? '22 0 100 92' : '24 0 92 86'} width={size} height={size} className={className} style={{ display: 'block' }} role="img" aria-label={seo ? 'Pagey SEO' : 'Pagey'}>
      <line x1="70" y1="28" x2="70" y2="12" stroke={C.navy} strokeWidth="5" strokeLinecap="round" />
      <circle cx="70" cy="9" r="5" fill={C.glow} />
      <rect x="24" y="44" width="8" height="18" rx="4" fill={C.blue} />
      <rect x="108" y="44" width="8" height="18" rx="4" fill={C.blue} />
      <rect x="32" y="26" width="76" height="56" rx="18" fill={C.shell} stroke={C.navy} strokeWidth="3" />
      <rect x="42" y="36" width="56" height="36" rx="10" fill={C.screen} />
      <circle cx="57" cy="51" r="6" fill={C.glow} />
      <circle cx="83" cy="51" r="6" fill={C.glow} />
      <path d="M61 61 Q70 67 79 61" stroke={C.glow} strokeWidth="4" fill="none" strokeLinecap="round" />
      {seo && (
        <g>
          <circle cx="104" cy="74" r="15" fill={C.blue} stroke="#fff" strokeWidth="3.5" />
          <circle cx="102" cy="72" r="6" fill="none" stroke="#fff" strokeWidth="3.2" />
          <path d="M106.5 76.5 L112 82" stroke="#fff" strokeWidth="3.8" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}
