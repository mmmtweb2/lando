// README part 182: a logo with a lot of empty, flat margin around it (a square photo of a logo on a page,
// a screenshot with a white frame around a blush square) became a speck at header size. On upload the flat
// margin is cut away, layer by layer (white frame → blush square → the mark), leaving a small margin in the
// innermost colour, so the logo keeps its own background but fills its box. Transparency is kept.
// Only a uniform margin is cut: a logo whose edge is not one flat colour is left exactly as it was.
import sharp from 'sharp';

export interface Box { left: number; top: number; width: number; height: number }
export interface TrimResult {
  /** The part to keep, in the analysed picture's pixels. null: nothing to cut. */
  box: Box | null;
  /** The flat colours cut away, outermost first ('transparent' for a transparent margin). */
  layers: string[];
}

const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** The edge colour of a region when (nearly) all of its edge is that one colour, else null. */
function edgeColour(px: ArrayLike<number>, w: number, b: Box): { rgba: [number, number, number, number]; transparent: boolean } | null {
  const pts: number[] = [];
  const add = (x: number, y: number) => pts.push((y * w + x) * 4);
  for (let x = b.left; x < b.left + b.width; x++) { add(x, b.top); add(x, b.top + b.height - 1); }
  for (let y = b.top + 1; y < b.top + b.height - 1; y++) { add(b.left, y); add(b.left + b.width - 1, y); }
  const clear = pts.filter((o) => px[o + 3] < 32).length;
  if (clear >= pts.length * 0.9) return { rgba: [0, 0, 0, 0], transparent: true };
  const solid = pts.filter((o) => px[o + 3] >= 224);
  if (solid.length < pts.length * 0.9) return null;
  const buckets = new Map<number, number[]>();
  for (const o of solid) {
    const k = ((px[o] >> 4) << 8) | ((px[o + 1] >> 4) << 4) | (px[o + 2] >> 4);
    const l = buckets.get(k) ?? [];
    l.push(o);
    buckets.set(k, l);
  }
  const top = [...buckets.values()].sort((a, c) => c.length - a.length)[0];
  const avg = (list: number[], i: number) => list.reduce((s, o) => s + px[o + i], 0) / list.length;
  const seed = [avg(top, 0), avg(top, 1), avg(top, 2)];
  const near = solid.filter((o) => Math.hypot(px[o] - seed[0], px[o + 1] - seed[1], px[o + 2] - seed[2]) <= TOL);
  if (near.length < pts.length * 0.9) return null;
  return { rgba: [avg(near, 0), avg(near, 1), avg(near, 2), 255], transparent: false };
}

/** How far a pixel may be from the margin colour and still count as margin (JPEG noise, soft shading). */
const TOL = 30;

/**
 * The runs of "content" along one axis, joined across small gaps; the runs that carry almost nothing
 * (a stray scrollbar or speck at the side) are dropped. Returns [first, last] index, or null.
 */
function span(counts: number[], minCount: number): [number, number] | null {
  const n = counts.length;
  const gap = Math.max(2, Math.round(n * 0.02));
  const runs: Array<{ a: number; b: number; mass: number }> = [];
  for (let i = 0; i < n; i++) {
    if (counts[i] < minCount) continue;
    const last = runs[runs.length - 1];
    if (last && i - last.b <= gap) { last.b = i; last.mass += counts[i]; }
    else runs.push({ a: i, b: i, mass: counts[i] });
  }
  if (!runs.length) return null;
  const total = runs.reduce((s, r) => s + r.mass, 0);
  const kept = runs.filter((r) => r.mass >= total * 0.03);
  return [kept[0].a, kept[kept.length - 1].b];
}

/** One layer: the box inside `b` that holds everything that is not the margin colour. */
function innerBox(px: ArrayLike<number>, w: number, b: Box, bg: { rgba: number[]; transparent: boolean }): Box | null {
  const differs = (o: number) => bg.transparent
    ? px[o + 3] >= 32
    : px[o + 3] < 224 || Math.hypot(px[o] - bg.rgba[0], px[o + 1] - bg.rgba[1], px[o + 2] - bg.rgba[2]) > TOL;
  let x0 = b.left, x1 = b.left + b.width - 1, y0 = b.top, y1 = b.top + b.height - 1;
  // Columns first, then rows only inside those columns (so a speck at the side does not stretch the rows), twice.
  for (let pass = 0; pass < 2; pass++) {
    const cols = new Array(x1 - x0 + 1).fill(0);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (differs((y * w + x) * 4)) cols[x - x0]++;
    const cx = span(cols, 2);
    if (!cx) return null;
    const nx0 = x0 + cx[0], nx1 = x0 + cx[1];
    const rows = new Array(y1 - y0 + 1).fill(0);
    for (let y = y0; y <= y1; y++) for (let x = nx0; x <= nx1; x++) if (differs((y * w + x) * 4)) rows[y - y0]++;
    const cy = span(rows, 2);
    if (!cy) return null;
    x0 = nx0; x1 = nx1; y1 = y0 + cy[1]; y0 = y0 + cy[0];
  }
  return { left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
}

/**
 * Where to cut a logo (RGBA, width x height). Peels up to three flat margins (a white frame, then the
 * blush square inside it), then adds back a small margin of the innermost colour (4% of the logo's size;
 * 2% when it is transparent), never past the layer it came from. box null: nothing worth cutting.
 */
export function findLogoTrim(px: ArrayLike<number>, w: number, h: number): TrimResult {
  const full: Box = { left: 0, top: 0, width: w, height: h };
  if (w < 8 || h < 8 || px.length < w * h * 4) return { box: null, layers: [] };
  let outer = full, inner: Box | null = null, transparent = false;
  const layers: string[] = [];
  for (let i = 0; i < 3; i++) {
    const region = inner ?? full;
    const bg = edgeColour(px, w, region);
    if (!bg) break;
    const next = innerBox(px, w, region, bg);
    if (!next) break;
    // A cut of a pixel or two (anti-aliasing) is not a margin.
    if (next.width >= region.width - 2 && next.height >= region.height - 2) break;
    layers.push(bg.transparent ? 'transparent' : hex(bg.rgba[0], bg.rgba[1], bg.rgba[2]));
    transparent = bg.transparent;
    outer = region;
    inner = next;
  }
  if (!inner) return { box: null, layers: [] };
  const pad = Math.round(Math.max(inner.width, inner.height) * (transparent ? 0.02 : 0.04));
  const left = Math.max(outer.left, inner.left - pad), top = Math.max(outer.top, inner.top - pad);
  const right = Math.min(outer.left + outer.width, inner.left + inner.width + pad);
  const bottom = Math.min(outer.top + outer.height, inner.top + inner.height + pad);
  const box = { left, top, width: right - left, height: bottom - top };
  // Not worth a new file when it keeps nearly everything.
  if (box.width * box.height >= w * h * 0.92) return { box: null, layers };
  return { box, layers };
}

/** The longest side the margin is looked for at (the cut is then made on the full-size picture). */
const ANALYSE = 400;

/**
 * The logo with its flat margin cut away, as a PNG (alpha kept), oriented by EXIF. `trimmed` false: the
 * picture had no flat margin and `buffer` is the original bytes, untouched.
 */
export async function trimLogo(input: Buffer): Promise<{ buffer: Buffer; trimmed: boolean; layers: string[]; before: [number, number]; after: [number, number] }> {
  const rotated = sharp(input, { failOn: 'none' }).rotate();
  const { data: full, info: fi } = await rotated.clone().ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const scale = Math.min(1, ANALYSE / Math.max(fi.width, fi.height));
  const sw = Math.max(1, Math.round(fi.width * scale)), sh = Math.max(1, Math.round(fi.height * scale));
  const small = scale === 1 ? full
    : await sharp(full, { raw: { width: fi.width, height: fi.height, channels: 4 } }).resize(sw, sh, { fit: 'fill' }).raw().toBuffer();
  const { box, layers } = findLogoTrim(small, sw, sh);
  const before: [number, number] = [fi.width, fi.height];
  if (!box) return { buffer: input, trimmed: false, layers, before, after: before };
  const left = Math.max(0, Math.floor(box.left / scale)), top = Math.max(0, Math.floor(box.top / scale));
  const width = Math.min(fi.width - left, Math.ceil(box.width / scale)), height = Math.min(fi.height - top, Math.ceil(box.height / scale));
  const buffer = await sharp(full, { raw: { width: fi.width, height: fi.height, channels: 4 } })
    .extract({ left, top, width, height }).png().toBuffer();
  return { buffer, trimmed: true, layers, before, after: [width, height] };
}
