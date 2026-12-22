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
