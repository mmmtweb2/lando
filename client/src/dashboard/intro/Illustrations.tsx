import type { ReactElement } from 'react';
import type { CardId } from './intro';

// One big, simple picture per card. Inline SVG, brand colours, no text inside (the card says it once, in words).
// Decorative: the title and the sentence carry the meaning, so every picture is aria-hidden.

const NAVY = '#0E2148';
const BLUE = '#2E63F6';
const PANEL = '#E9EEFB';
const LINE = '#C9D5F2';
const STAR = '#FFB020';
const MINT = '#2FBF84';
const CORAL = '#FF6B5A';

function Star({ x, y, r = 9, fill = STAR }: { x: number; y: number; r?: number; fill?: string }) {
  const pts = Array.from({ length: 10 }, (_, i) => {
    const a = (Math.PI / 5) * i - Math.PI / 2;
    const rr = i % 2 === 0 ? r : r * 0.45;
    return `${(x + rr * Math.cos(a)).toFixed(1)},${(y + rr * Math.sin(a)).toFixed(1)}`;
  }).join(' ');
  return <polygon points={pts} fill={fill} />;
}

function Check({ x, y, r = 11 }: { x: number; y: number; r?: number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={r} fill={MINT} />
      <path d={`M${x - r * 0.42} ${y + r * 0.02} l${r * 0.3} ${r * 0.3} l${r * 0.55} -${r * 0.6}`} fill="none" stroke="#fff" strokeWidth={r * 0.26} strokeLinecap="round" strokeLinejoin="round" />
    </g>
  );
}

const shadow = (id: string) => (
  <filter id={id} x="-20%" y="-20%" width="140%" height="150%">
    <feDropShadow dx="0" dy="6" stdDeviation="7" floodColor={NAVY} floodOpacity="0.14" />
  </filter>
);

/** "הכרטיס שלכם בגוגל": a search box, and the business card that comes up under it */
function Profile() {
  return (
    <>
      <defs>{shadow('s-profile')}</defs>
      <rect x="34" y="14" width="172" height="30" rx="15" fill="#fff" filter="url(#s-profile)" />
      <circle cx="186" cy="29" r="6.5" fill="none" stroke={BLUE} strokeWidth="3" />
      <path d="M181 34 l-5 5" stroke={BLUE} strokeWidth="3" strokeLinecap="round" />
      <rect x="66" y="25" width="96" height="8" rx="4" fill={LINE} />
      <rect x="34" y="56" width="172" height="92" rx="16" fill="#fff" filter="url(#s-profile)" />
      <path d="M180 66c-8 0-13 6-13 13 0 9 13 21 13 21s13-12 13-21c0-7-5-13-13-13z" fill={BLUE} />
      <circle cx="180" cy="79" r="4.5" fill="#fff" />
      <rect x="86" y="70" width="72" height="10" rx="5" fill={NAVY} />
      {[150, 136, 122, 108, 94].map((x) => <Star key={x} x={x} y={95} r={7.5} />)}
      <rect x="60" y="110" width="98" height="6" rx="3" fill={LINE} />
      <rect x="48" y="126" width="54" height="14" rx="7" fill={BLUE} />
      <rect x="108" y="126" width="54" height="14" rx="7" fill={PANEL} />
    </>
  );
}

/** "אנחנו עובדים בשבילכם": a week on the calendar, with the work already done */
function Work() {
  return (
    <>
      <defs>{shadow('s-work')}</defs>
      <rect x="58" y="16" width="148" height="122" rx="16" fill="#fff" filter="url(#s-work)" />
      <path d="M58 32a16 16 0 0 1 16-16h116a16 16 0 0 1 16 16v10H58z" fill={BLUE} />
      <rect x="84" y="8" width="8" height="18" rx="4" fill={NAVY} />
      <rect x="172" y="8" width="8" height="18" rx="4" fill={NAVY} />
      {[0, 1, 2].map((row) => [0, 1, 2, 3].map((col) => {
        const x = 182 - col * 32;
        const y = 66 + row * 26;
        if (row > 0 && col === 3) return null;   // under the post card
        const done = (row === 0 && col < 4) || (row === 1 && col < 2);
        const today = row === 1 && col === 2;
        return done
          ? <Check key={`${row}-${col}`} x={x} y={y} r={9.5} />
          : <circle key={`${row}-${col}`} cx={x} cy={y} r={today ? 9.5 : 5} fill={today ? 'none' : PANEL} stroke={today ? BLUE : 'none'} strokeWidth="3" />;
      }))}
      <g filter="url(#s-work)">
        <rect x="22" y="92" width="74" height="56" rx="12" fill="#fff" />
      </g>
      <rect x="32" y="102" width="54" height="22" rx="6" fill={PANEL} />
      <circle cx="74" cy="110" r="4" fill={STAR} />
      <path d="M36 122l13-11 9 7 7-5 17 9z" fill={LINE} />
      <rect x="32" y="132" width="40" height="6" rx="3" fill={NAVY} />
    </>
  );
}

/** "ביקורות חדשות": a link goes out, five stars come back */
function Reviews() {
  return (
    <>
      <defs>{shadow('s-reviews')}</defs>
      <rect x="120" y="8" width="84" height="146" rx="18" fill={NAVY} filter="url(#s-reviews)" />
      <rect x="127" y="18" width="70" height="126" rx="11" fill="#fff" />
      <rect x="150" y="12" width="24" height="3" rx="1.5" fill="#3A4F7A" />
      <circle cx="162" cy="44" r="12" fill={PANEL} />
      <circle cx="162" cy="40" r="4.5" fill={BLUE} />
      <path d="M154 51a8 8 0 0 1 16 0z" fill={BLUE} />
      {[186, 174, 162, 150, 138].map((x) => <Star key={x} x={x} y={74} r={6.5} />)}
      <rect x="136" y="88" width="52" height="5" rx="2.5" fill={LINE} />
      <rect x="140" y="98" width="44" height="5" rx="2.5" fill={LINE} />
      <rect x="136" y="116" width="52" height="16" rx="8" fill={BLUE} />
      <g filter="url(#s-reviews)">
        <rect x="18" y="60" width="86" height="40" rx="20" fill="#fff" />
      </g>
      <g fill="none" stroke={BLUE} strokeWidth="4" strokeLinecap="round">
        <path d="M44 80h-4a8 8 0 0 1 0-16h4" transform="translate(0 8)" />
        <path d="M54 72h4a8 8 0 0 1 0 16h-4" />
        <path d="M43 80h12" />
      </g>
      <rect x="70" y="76" width="24" height="8" rx="4" fill={LINE} />
      <path d="M104 80c6 0 8-1 12-4" stroke={BLUE} strokeWidth="3" strokeLinecap="round" strokeDasharray="1 7" fill="none" />
      <path d="M110 72l7 4-5 6" stroke={BLUE} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
}

/** "פניות מלקוחות": messages arrive, and an envelope with a new one waiting */
function Inquiries() {
  return (
    <>
      <defs>{shadow('s-inq')}</defs>
      <g filter="url(#s-inq)">
        <path d="M118 18h80a12 12 0 0 1 12 12v24a12 12 0 0 1-12 12h-62l-14 12v-12h-4a12 12 0 0 1-12-12V30a12 12 0 0 1 12-12z" fill="#fff" />
      </g>
      <circle cx="190" cy="42" r="11" fill={MINT} />
      <path d="M185 38.5c0 6 3.5 9.5 9.5 9.5l1.6-2.6-3-1.6-1.3 1.2c-1.8-.7-3.2-2.1-3.9-3.9l1.2-1.3-1.6-3z" fill="#fff" />
      <rect x="124" y="32" width="54" height="7" rx="3.5" fill={NAVY} />
      <rect x="124" y="45" width="40" height="6" rx="3" fill={LINE} />
      <g filter="url(#s-inq)">
        <path d="M60 52h70a12 12 0 0 1 12 12v20a12 12 0 0 1-12 12H78l-12 10V96h-6a12 12 0 0 1-12-12V64a12 12 0 0 1 12-12z" transform="translate(-26 4)" fill="#fff" />
      </g>
      <rect x="44" y="68" width="60" height="7" rx="3.5" fill={NAVY} />
      <rect x="58" y="81" width="46" height="6" rx="3" fill={LINE} />
      <g filter="url(#s-inq)">
        <rect x="112" y="98" width="88" height="56" rx="10" fill={BLUE} />
      </g>
      <path d="M114 102l42 30 42-30" fill="none" stroke="#fff" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
      <circle cx="198" cy="100" r="11" fill={CORAL} stroke="#fff" strokeWidth="3" />
      <text x="198" y="104.5" textAnchor="middle" fontSize="13" fontWeight="800" fill="#fff" fontFamily="Heebo, system-ui, sans-serif">1</text>
    </>
  );
}

/** "דף הנחיתה שלכם": a page, a heading in an edit box, the pointer on it */
function Page() {
  return (
    <>
      <defs>{shadow('s-page')}</defs>
      <rect x="30" y="10" width="180" height="140" rx="16" fill="#fff" filter="url(#s-page)" />
      <path d="M30 26a16 16 0 0 1 16-16h148a16 16 0 0 1 16 16v4H30z" fill={PANEL} />
      {[194, 182, 170].map((x) => <circle key={x} cx={x} cy="20" r="3.5" fill={LINE} />)}
      <rect x="44" y="40" width="152" height="40" rx="10" fill={PANEL} />
      <rect x="52" y="48" width="136" height="24" rx="6" fill="#fff" stroke={BLUE} strokeWidth="2.5" strokeDasharray="6 4" />
      <rect x="96" y="54" width="84" height="12" rx="6" fill={NAVY} />
      <rect x="90" y="51" width="3" height="18" rx="1.5" fill={BLUE} />
      <rect x="84" y="92" width="112" height="7" rx="3.5" fill={LINE} />
      <rect x="104" y="106" width="92" height="7" rx="3.5" fill={LINE} />
      <rect x="128" y="124" width="68" height="16" rx="8" fill={BLUE} />
      <path d="M70 66l0 46 11-10 8 18 8-4-8-17 15-1z" fill="#fff" stroke={NAVY} strokeWidth="3.5" strokeLinejoin="round" />
    </>
  );
}

const ART: Record<CardId, () => ReactElement> = { profile: Profile, work: Work, reviews: Reviews, inquiries: Inquiries, page: Page };

export default function IntroArt({ id }: { id: CardId }) {
  const Art = ART[id];
  return (
    <svg viewBox="0 0 240 160" className="intro-art" aria-hidden focusable="false">
      <Art />
    </svg>
  );
}
