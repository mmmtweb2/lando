// Page colours in the editor (README part 171): preset palettes, "colours from the logo", and a contrast check.
// This file is pure (no imports, no DOM, no Node) and is copied byte for byte to client/src/lib/brandColors.ts;
// scripts/test-editor-colors-faq.ts fails if the two differ.
//
// The page's colour model is two colours: `primary` (headings, buttons, the opening) and `accent` (highlights).
// White text sits on the primary colour (buttons), and the primary colour is used as text on a light page, so
// the primary colour must reach WCAG AA (4.5:1) against white. The accent colour is made readable by the
// template itself (landingV3/color.ts ensureContrast), so it is never adjusted here.

export type RGB = [number, number, number];

/** WCAG AA for normal text. */
export const AA_CONTRAST = 4.5;

/** "#abc" / "abc" / "#aabbcc" → "#aabbcc" (lower case); null when it is not a colour. */
export function normalizeHex(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  let h = v.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(h)) h = h.split('').map((x) => x + x).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return `#${h.toLowerCase()}`;
}

export function hexToRgb(hex: string): RGB {
  const h = (normalizeHex(hex) ?? '#000000').slice(1);
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export function rgbToHex([r, g, b]: RGB): string {
  const x = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${x(r)}${x(g)}${x(b)}`;
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** True when white text on this colour (and this colour as text on a white page) is hard to read. */
export function primaryTooLight(hex: string): boolean {
  return contrastRatio(hex, '#ffffff') < AA_CONTRAST;
}

/** The same hue, darkened just enough for white text on it to reach AA. Unchanged when it already does. */
export function readablePrimary(hex: string): string {
  const c = normalizeHex(hex) ?? '#1e293b';
  if (!primaryTooLight(c)) return c;
  const [r, g, b] = hexToRgb(c);
  for (let t = 0.05; t <= 1.0001; t += 0.05) {
    const d = rgbToHex([r * (1 - t), g * (1 - t), b * (1 - t)]);
    if (!primaryTooLight(d)) return d;
  }
  return '#000000';
}

/** Hue 0-360, saturation and lightness 0-1. */
export function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h *= 60;
  return [h, s, l];
}

export interface PresetPalette { id: string; name: string; primary: string; accent: string }

/** Six ready palettes. Every primary reaches AA against white (checked by the test). */
export const PRESET_PALETTES: readonly PresetPalette[] = [
  { id: 'sea', name: 'ים', primary: '#1e3a8a', accent: '#f59e0b' },
  { id: 'forest', name: 'יער', primary: '#166534', accent: '#ca8a04' },
  { id: 'wine', name: 'יין', primary: '#7f1d1d', accent: '#d97706' },
  { id: 'violet', name: 'סגול', primary: '#5b21b6', accent: '#db2777' },
  { id: 'graphite', name: 'גרפיט', primary: '#1f2937', accent: '#0ea5e9' },
  { id: 'clay', name: 'אדמה', primary: '#9a3412', accent: '#0f766e' },
];

const dist = (a: RGB, b: RGB) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * The logo's brand colours, most used first, from a small RGBA copy of the logo (e.g. 64x64).
 * Transparent pixels, the white or near-white background and greys are left out; a dark grey or black
 * (logo text) is used only when the logo has fewer colours than asked for. Colours closer than a
 * visible step are merged. [] for a logo with no usable colour (white on transparent).
 */
export function extractLogoColors(rgba: ArrayLike<number>, max = 3): string[] {
  const buckets = new Map<number, { n: number; r: number; g: number; b: number }>();
  let opaque = 0;
  for (let o = 0; o + 3 < rgba.length; o += 4) {
    if (rgba[o + 3] < 128) continue;
    opaque++;
    const r = rgba[o], g = rgba[o + 1], b = rgba[o + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const k = buckets.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
    k.n++; k.r += r; k.g += g; k.b += b;
    buckets.set(key, k);
  }
  if (!opaque) return [];
  // A colour must cover 3% of the logo (drops the blended edges between two colours). A gradient logo spreads
  // over many small shades: then the floor drops to 0.5%.
  const big = [...buckets.values()].filter((k) => k.n >= opaque * 0.03);
  const usable = (k: { n: number; r: number; g: number; b: number }) => {
    const [, s, l] = rgbToHsl([k.r / k.n, k.g / k.n, k.b / k.n]);
    return s >= 0.15 && l <= 0.9 && l >= 0.06;
  };
  const floor = big.some(usable) ? 0.03 : 0.005;
  const colours = [...buckets.values()]
    .filter((k) => k.n >= opaque * floor)
    .map((k) => ({ n: k.n, rgb: [k.r / k.n, k.g / k.n, k.b / k.n] as RGB }))
    .sort((a, b) => b.n - a.n);

  const chromatic: typeof colours = [];
  const dark: typeof colours = [];
  for (const c of colours) {
    const [, s, l] = rgbToHsl(c.rgb);
    if (l > 0.9 || l < 0.06) { if (l < 0.06) dark.push(c); continue; }
    if (s < 0.15) { if (l < 0.4) dark.push(c); continue; }
    chromatic.push(c);
  }
  // Merge near-identical shades (anti-aliased edges) into the bigger one.
  const picked: Array<{ n: number; rgb: RGB }> = [];
  for (const c of chromatic) {
    const near = picked.find((p) => dist(p.rgb, c.rgb) < 64);
    if (near) near.n += c.n;
    else picked.push({ ...c });
  }
  picked.sort((a, b) => b.n - a.n);
  const out = picked.slice(0, max).map((p) => rgbToHex(p.rgb));
  if (out.length < max && dark.length) {
    const d = dark.sort((a, b) => b.n - a.n)[0];
    out.push(rgbToHex(d.rgb));
  }
  return out;
}

/**
 * Primary + accent from the logo's colours. The primary is the one of the first two with the better
 * contrast against white (navy + orange → navy, orange), darkened when it is still too light.
 * null when the logo gave no colour.
 */
export function paletteFromLogo(colors: string[]): { primary: string; accent: string; adjusted: boolean } | null {
  const list = colors.map(normalizeHex).filter((c): c is string => !!c);
  if (!list.length) return null;
  const [a, b] = list;
  let main = a, other = b;
  if (b && contrastRatio(b, '#ffffff') > contrastRatio(a, '#ffffff')) { main = b; other = a; }
  const primary = readablePrimary(main);
  const accent = other ?? (primary !== main ? main : rgbToHex(hexToRgb(main).map((v) => v + (255 - v) * 0.35) as RGB));
  return { primary, accent, adjusted: primary !== main };
}

// ── README part 182: the logo's flat background ("surface") and monochrome logos ───────────────────────────
// A logo like "black S + name on a blush square" used to give only black (the blush is light and pale, so it
// was dropped as background) and then a dull grey accent made from the black. The background a logo sits on
// is part of the brand when it has a hue, so it is read here and used for the accent.

/**
 * The flat colour the logo sits on: the one colour that (nearly) the whole outer edge of the picture has.
 * null when the edge is transparent or not one flat colour (a photo, a gradient, a logo that touches the edge).
 */
export function logoBackground(rgba: ArrayLike<number>, width: number, height: number): string | null {
  if (width < 3 || height < 3 || rgba.length < width * height * 4) return null;
  const edge: RGB[] = [];
  let transparent = 0, total = 0;
  const take = (x: number, y: number) => {
    const o = (y * width + x) * 4;
    total++;
    if (rgba[o + 3] < 200) { transparent++; return; }
    edge.push([rgba[o], rgba[o + 1], rgba[o + 2]]);
  };
  for (let x = 0; x < width; x++) { take(x, 0); take(x, height - 1); }
  for (let y = 1; y < height - 1; y++) { take(0, y); take(width - 1, y); }
  if (edge.length < total * 0.9) return null;
  // The most common shade on the edge, then the average of everything close to it.
  const buckets = new Map<number, RGB[]>();
  for (const p of edge) {
    const key = ((p[0] >> 4) << 8) | ((p[1] >> 4) << 4) | (p[2] >> 4);
    const list = buckets.get(key) ?? [];
    list.push(p);
    buckets.set(key, list);
  }
  const top = [...buckets.values()].sort((a, b) => b.length - a.length)[0];
  const seed: RGB = [0, 1, 2].map((i) => top.reduce((s, p) => s + p[i], 0) / top.length) as RGB;
  const near = edge.filter((p) => dist(p, seed) <= 30);
  if (near.length < total * 0.9) return null;
  return rgbToHex([0, 1, 2].map((i) => near.reduce((s, p) => s + p[i], 0) / near.length) as RGB);
}

/** True when a (light, pale) colour still has a visible hue: blush, cream, mint. False for white and greys. */
export function hasHue(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  const [, s, l] = rgbToHsl([r, g, b]);
  return Math.max(r, g, b) - Math.min(r, g, b) >= 6 && s >= 0.04 && l <= 0.97 && l >= 0.08;
}

/** A logo colour is "a colour" (not black, white or grey). */
const isChromatic = (hex: string) => { const [, s, l] = rgbToHsl(hexToRgb(hex)); return s >= 0.15 && l >= 0.06 && l <= 0.9; };

/** Hue/saturation/lightness → hex. */
export function hslToHex(h: number, s: number, l: number): string {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return rgbToHex([f(0) * 255, f(8) * 255, f(4) * 255]);
}

/**
 * A pale background tint (blush) made deep enough to be a colour on its own (dusty rose): the same hue, a
 * gentle saturation, darkened until white text on it reaches AA, so it works for buttons and as text.
 */
export function deepenTint(hex: string): string {
  const [h, s] = rgbToHsl(hexToRgb(hex));
  const sat = Math.min(0.38, Math.max(0.25, s * 1.8));
  for (let l = 0.62; l >= 0.15; l -= 0.01) {
    const c = hslToHex(h, sat, l);
    if (!primaryTooLight(c)) return c;
  }
  return hslToHex(h, sat, 0.15);
}

/** Ready pairs for a black (or grey) logo with nothing else to take a colour from. Accents only, no greys. */
export const MONO_PALETTES: readonly PresetPalette[] = [
  { id: 'mono-gold', name: 'שחור וזהב', primary: '#111111', accent: '#a8823c' },
  { id: 'mono-rose', name: 'שחור וורוד עתיק', primary: '#111111', accent: '#a65f6b' },
  { id: 'mono-sage', name: 'שחור ומרווה', primary: '#111111', accent: '#4f7a57' },
];

export interface LogoPalette {
  primary: string;
  accent: string;
  /** The primary was darkened to be readable. */
  adjusted: boolean;
  /** 'logo': from the logo's own colours; 'background': the accent comes from the logo's background tint;
   *  'mono': a black logo with nothing to take a colour from, the accent is the first of `options`. */
  from: 'logo' | 'background' | 'mono';
  /** README part 183: the page background ("surface") that goes with this pair: the logo's own background
   *  tint when it is a brand colour, otherwise a very light tint of the pair. Absent: keep the page's default. */
  surface?: string;
}

export interface LogoAnalysis {
  /** The colours of the logo itself (most used first), as extractLogoColors gives them. */
  colors: string[];
  /** The flat background the logo sits on, when there is one (may be white). */
  background: string | null;
  /** The background has a hue and counts as a brand colour. */
  backgroundIsBrand: boolean;
  /** The logo itself is black/grey only. */
  monochrome: boolean;
  suggestion: LogoPalette | null;
  /** For a monochrome logo: ready pairs that go with it (black + gold / dusty rose / sage). */
  options: PresetPalette[];
}

/**
 * Everything "colours from the logo" needs, from a small RGBA copy of the logo (e.g. 64x64) and its size.
 * A colourful logo gives exactly what extractLogoColors + paletteFromLogo gave before.
 */
export function analyzeLogo(rgba: ArrayLike<number>, width: number, height: number, max = 3): LogoAnalysis {
  const background = logoBackground(rgba, width, height);
  // The background's own shade (a blush square around a black mark) is not a mark colour, even when it is a
  // touch darker than our "near white" line: drop anything close to it.
  // Only a pale background (a tint behind the mark); a strong one, like a navy square, IS the brand colour.
  const paleBg = !!background && rgbToHsl(hexToRgb(background))[2] >= 0.8;
  const colors = extractLogoColors(rgba, max + 1)
    .filter((c) => !paleBg || dist(hexToRgb(c), hexToRgb(background!)) >= 40)
    .slice(0, max);
  const backgroundIsBrand = !!background && hasHue(background);
  const monochrome = !colors.some(isChromatic);
  const none: LogoAnalysis = { colors, background, backgroundIsBrand, monochrome, suggestion: null, options: [] };
  if (!monochrome) {
    const p = paletteFromLogo(colors);
    return { ...none, suggestion: p && withSurface({ ...p, from: 'logo' }) };
  }
  // The mark: the darkest of the logo's own colours (black text), or near-black when it gave none.
  const mark = [...colors].sort((a, b) => contrastRatio(b, '#ffffff') - contrastRatio(a, '#ffffff'))[0] ?? null;
  if (backgroundIsBrand) {
    const accent = deepenTint(background!);
    const surface = surfaceFromBackground(background!);
    if (!mark) return { ...none, suggestion: { primary: accent, accent: background!, adjusted: false, from: 'background', surface } };
    const primary = readablePrimary(mark);
    return { ...none, suggestion: { primary, accent, adjusted: primary !== mark, from: 'background', surface } };
  }
  if (!mark) return none; // white on transparent: nothing to go on
  const primary = readablePrimary(mark);
  const options = MONO_PALETTES.map((p) => ({ ...p, primary }));
  return { ...none, options, suggestion: withSurface({ primary, accent: options[0].accent, adjusted: primary !== mark, from: 'mono' }) };
}

const withSurface = (p: LogoPalette): LogoPalette => {
  const surface = tintSurface(p.primary, p.accent);
  return surface ? { ...p, surface } : p;
};

// ── README part 183: the page's background tint ("surface") ────────────────────────────────────────
// Stored in ai_content.design_system.surface_color (no migration). The page paints its background with it and
// derives the alternate bands, the cards and the scrolled header from it; text colours are checked against the
// darker band so body text keeps AA. A page without one looks exactly as before.

/** t = 0 → a, t = 1 → b. */
export function mixHex(a: string, b: string, t: number): string {
  const A = hexToRgb(a), B = hexToRgb(b);
  return rgbToHex([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}

/** The text colours a light page normally uses (heading, body, muted). */
export const PAGE_TEXT = { head: '#1e293b', body: '#475569', muted: '#64748b' } as const;
/** The lightest a surface may be dark: anything darker is not a page background and is ignored. */
export const SURFACE_MIN_LIGHTNESS = 0.82;

/** A usable surface colour (a pale #rrggbb), or null: what the page draws only when it is safe to. */
export function usableSurface(v: unknown): string | null {
  const c = normalizeHex(v);
  if (!c) return null;
  return rgbToHsl(hexToRgb(c))[2] >= SURFACE_MIN_LIGHTNESS ? c : null;
}

/** `fg` moved toward black until it reads at AA on `bg`. */
function readableOn(fg: string, bg: string): string {
  if (contrastRatio(fg, bg) >= AA_CONTRAST) return fg;
  for (let t = 0.1; t <= 1.0001; t += 0.1) {
    const c = mixHex(fg, '#000000', t);
    if (contrastRatio(c, bg) >= AA_CONTRAST) return c;
  }
  return '#000000';
}

export interface SurfaceShades {
  /** The page background and the plain bands. */
  page: string;
  /** The alternate bands: a touch darker, same hue. */
  alt: string;
  /** Cards and panels on the bands: a touch lighter. */
  card: string;
  /** Heading / body / muted text, each AA on the darker band (and so on the page and the cards). */
  text: { head: string; body: string; muted: string };
}

/** The shades a page draws from one surface colour. */
export function surfaceShades(surface: string): SurfaceShades {
  const page = normalizeHex(surface) ?? '#ffffff';
  const [h, s, l] = rgbToHsl(hexToRgb(page));
  const alt = hslToHex(h, s, Math.max(0, l - 0.035));
  const card = mixHex(page, '#ffffff', 0.6);
  return {
    page, alt, card,
    text: { head: readableOn(PAGE_TEXT.head, alt), body: readableOn(PAGE_TEXT.body, alt), muted: readableOn(PAGE_TEXT.muted, alt) },
  };
}

/**
 * A logo's pale background (blush, cream) as the page's surface: the same colour when it is light enough,
 * otherwise lightened toward white until it is, so the bands and text stay readable.
 */
export function surfaceFromBackground(hex: string): string {
  const c = normalizeHex(hex) ?? '#ffffff';
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const m = mixHex(c, '#ffffff', t);
    if (rgbToHsl(hexToRgb(m))[2] >= 0.88 && contrastRatio(PAGE_TEXT.body, surfaceShades(m).alt) >= AA_CONTRAST) return m;
  }
  return '#ffffff';
}

/**
 * A very light tint of a pair (presets, a colourful logo): the primary's hue, or the accent's when the primary
 * is black or grey. null when neither has a hue (keep the page's default background).
 */
export function tintSurface(primary: string, accent?: string): string | null {
  const pick = [primary, accent].map((c) => normalizeHex(c)).find((c): c is string => !!c && isChromatic(c));
  if (!pick) return null;
  const [h, s] = rgbToHsl(hexToRgb(pick));
  return hslToHex(h, Math.min(0.5, Math.max(0.2, s * 0.6)), 0.965);
}
