// README part 182: "colours from the logo" for a black logo on a blush square, and the flat margin cut off
// logos on upload. Synthetic RGBA for the rules, plus one real logo (scripts/fixtures/logo-mono-on-blush.jpg: a black
// mark and name on a blush square, photographed with a white frame around it).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  AA_CONTRAST, MONO_PALETTES, analyzeLogo, contrastRatio, deepenTint, hasHue, hexToRgb, logoBackground, paletteFromLogo, extractLogoColors, rgbToHsl,
} from '../src/shared/brandColors';
import { findLogoTrim, trimLogo } from '../src/services/logoTrim';
import { trimExistingLogos } from '../src/controllers/adminLogoTrim.controller';
import { logoColorsOf } from '../src/controllers/editorTools.controller';
import { foundSwatches, monoNote } from '../client/src/lib/logoColors';

const root = join(__dirname, '..');
let n = 0;
const t = (name: string, fn: () => void | Promise<void>) => Promise.resolve().then(fn).then(() => { n++; }, (e) => { console.error(`FAIL: ${name}`); throw e; });

type Px = [number, number, number, number];
/** A w x h picture: `bg` everywhere, `paint(x, y)` where it returns a pixel. */
function pic(w: number, h: number, bg: Px, paint: (x: number, y: number) => Px | null = () => null): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(paint(x, y) ?? bg, (y * w + x) * 4);
  return out;
}
const BLUSH: Px = [235, 227, 227, 255];
const BLACK: Px = [3, 2, 2, 255];
const CLEAR: Px = [0, 0, 0, 0];
const WHITE: Px = [255, 255, 255, 255];
/** A black "S" block and a line of "text" in the middle. */
const mark = (w: number, h: number, ink: Px = BLACK) => (x: number, y: number): Px | null =>
  (x > w * 0.4 && x < w * 0.6 && y > h * 0.3 && y < h * 0.6) || (x > w * 0.3 && x < w * 0.7 && y > h * 0.66 && y < h * 0.7) ? ink : null;
const near = (a: string, b: string) => contrastRatio(a, b) < 1.15;
const hue = (c: string) => rgbToHsl(hexToRgb(c))[0];

async function main() {
  await t('client copy of brandColors is byte-identical', () => {
    assert.equal(readFileSync(join(root, 'client/src/lib/brandColors.ts'), 'utf8'), readFileSync(join(root, 'src/shared/brandColors.ts'), 'utf8'));
  });

  // ── colours ─────────────────────────────────────────────────────────────
  await t('black mark on a blush square: blush is the background and the accent is a deeper rose, not grey', () => {
    const a = analyzeLogo(pic(64, 64, BLUSH, mark(64, 64)), 64, 64);
    assert.ok(a.background && near(a.background, '#ebe3e3'), `background ${a.background}`);
    assert.equal(a.backgroundIsBrand, true);
    assert.equal(a.monochrome, true);
    assert.equal(a.suggestion!.from, 'background');
    assert.ok(contrastRatio(a.suggestion!.primary, '#ffffff') > 15, 'primary is the black mark');
    const acc = a.suggestion!.accent;
    const [, s] = rgbToHsl(hexToRgb(acc));
    assert.ok(s >= 0.2, `accent has colour (s=${s.toFixed(2)}), not grey: ${acc}`);
    assert.ok(hue(acc) < 20 || hue(acc) > 340, `accent keeps the blush hue: ${acc}`);
    assert.ok(contrastRatio(acc, '#ffffff') >= AA_CONTRAST, 'accent works for buttons and text');
    assert.deepEqual(a.options, []);
  });
  await t('black on transparent (or white): monochrome, black primary, ready pairs instead of grey', () => {
    for (const bg of [CLEAR, WHITE]) {
      const a = analyzeLogo(pic(64, 64, bg, mark(64, 64)), 64, 64);
      assert.equal(a.backgroundIsBrand, false);
      assert.equal(a.monochrome, true);
      assert.equal(a.suggestion!.from, 'mono');
      assert.ok(contrastRatio(a.suggestion!.primary, '#ffffff') > 15);
      assert.equal(a.options.length, 3);
      assert.deepEqual(a.options.map((o) => o.id), MONO_PALETTES.map((p) => p.id));
      for (const o of a.options) {
        assert.equal(o.primary, a.suggestion!.primary);
        assert.ok(rgbToHsl(hexToRgb(o.accent))[1] >= 0.2, `${o.name} accent is a colour`);
      }
      assert.equal(a.suggestion!.accent, a.options[0].accent);
    }
    assert.equal(logoBackground(pic(64, 64, CLEAR, mark(64, 64)), 64, 64), null, 'a transparent edge is no background');
  });
  await t('a colourful logo gives exactly what it gave before', () => {
    const navyOrange = pic(64, 64, WHITE, (x, y) => (x < 32 && y > 10 && y < 54 ? [30, 58, 138, 255] : x >= 40 && y > 20 && y < 44 ? [245, 158, 11, 255] : null));
    const a = analyzeLogo(navyOrange, 64, 64);
    const before = paletteFromLogo(extractLogoColors(navyOrange, 3))!;
    assert.equal(a.monochrome, false);
    assert.equal(a.suggestion!.from, 'logo');
    assert.equal(a.suggestion!.primary, before.primary);
    assert.equal(a.suggestion!.accent, before.accent);
    assert.ok(near(a.suggestion!.primary, '#1e3a8a') && near(a.suggestion!.accent, '#f59e0b'));
    // white letters on a navy square: navy is still the colour
    const square = analyzeLogo(pic(64, 64, [30, 58, 138, 255], mark(64, 64, WHITE)), 64, 64);
    assert.equal(square.suggestion!.from, 'logo');
    assert.ok(near(square.suggestion!.primary, '#1e3a8a'));
  });
  await t('a gradient logo: no flat background, still gives colours', () => {
    const g = pic(64, 64, WHITE, (x, y) => [200 - x * 2, 40 + y * 2, 120, 255]);
    const a = analyzeLogo(g, 64, 64);
    assert.equal(a.background, null);
    assert.equal(a.monochrome, false);
    assert.ok(a.colors.length >= 1 && a.suggestion);
  });
  await t('white on transparent still gives nothing', () => {
    const a = analyzeLogo(pic(64, 64, CLEAR, (x, y) => (x > 20 && x < 40 && y > 20 && y < 40 ? WHITE : null)), 64, 64);
    assert.equal(a.suggestion, null);
  });
  await t('hue: blush and cream count, white and greys do not', () => {
    assert.equal(hasHue('#ebe3e3'), true);
    assert.equal(hasHue('#f5ecd7'), true);
    for (const c of ['#ffffff', '#f9fafb', '#f9fafc', '#e5e5e5', '#808080', '#111111']) assert.equal(hasHue(c), false, c);
    const d = deepenTint('#ebe3e3');
    assert.ok(contrastRatio(d, '#ffffff') >= AA_CONTRAST && rgbToHsl(hexToRgb(d))[1] >= 0.25);
  });
  await t('what the panels show: the background as "רקע", and one line for a black logo', () => {
    const d = { colors: ['#030202'], background: '#ebe3e3', backgroundIsBrand: true, monochrome: true,
      suggestion: { primary: '#030202', accent: '#a86060', adjusted: false, from: 'background' as const }, options: [] };
    assert.deepEqual(foundSwatches(d), [{ color: '#030202', label: null }, { color: '#ebe3e3', label: 'רקע' }]);
    assert.match(monoNote(d)!, /^הלוגו שלכם בשחור, אז הצענו צבע משלים שמתאים לו/);
    assert.deepEqual(foundSwatches({ ...d, backgroundIsBrand: false }), [{ color: '#030202', label: null }], 'a white background is not a brand colour');
    assert.equal(monoNote({ ...d, monochrome: false }), null);
  });

  // ── trimming ────────────────────────────────────────────────────────────
  await t('trim: a flat margin is cut, layer by layer, keeping a little of the innermost colour', () => {
    // 200x200 white frame, a blush square 40..160, the mark in its middle
    const W = 200;
    const px = pic(W, W, WHITE, (x, y) => {
      if (x < 40 || x >= 160 || y < 40 || y >= 160) return null;
      return (x > 90 && x < 110 && y > 80 && y < 120) ? BLACK : BLUSH;
    });
    const r = findLogoTrim(px, W, W);
    assert.deepEqual(r.layers.length, 2, `two layers: ${r.layers}`);
    assert.ok(near(r.layers[0], '#ffffff') && near(r.layers[1], '#ebe3e3'));
    const b = r.box!;
    assert.ok(b.left >= 40 && b.top >= 40 && b.left + b.width <= 160 && b.top + b.height <= 160, 'never back into the white frame');
    assert.ok(b.left < 91 && b.left + b.width > 110 && b.top < 81 && b.top + b.height > 120, 'the mark is kept whole');
    assert.ok(b.left < 90, 'with a margin');
  });
  await t('trim: transparent margin is cut; a logo touching its edges or a gradient is left alone', () => {
    const r = findLogoTrim(pic(100, 100, CLEAR, (x, y) => (x > 30 && x < 70 && y > 40 && y < 60 ? BLACK : null)), 100, 100);
    assert.deepEqual(r.layers, ['transparent']);
    assert.ok(r.box!.width < 50 && r.box!.height < 30);
    assert.equal(findLogoTrim(pic(100, 100, BLUSH, (x) => (x < 50 ? BLACK : null)), 100, 100).box, null, 'not a uniform edge');
    assert.equal(findLogoTrim(pic(100, 100, WHITE, (x, y) => [x * 2, y * 2, 100, 255]), 100, 100).box, null, 'gradient');
    assert.equal(findLogoTrim(pic(100, 100, BLUSH, (x, y) => (x > 1 && x < 98 && y > 1 && y < 98 && (x + y) % 7 === 0 ? BLACK : null)), 100, 100).box, null, 'nothing worth cutting');
  });
  await t('trim: a stray speck at the side (a scrollbar in a screenshot) does not stop the cut', () => {
    const px = pic(200, 200, WHITE, (x, y) => (x >= 4 && x < 8 && y > 150 && y < 190 ? [200, 200, 200, 255] : x > 60 && x < 140 && y > 60 && y < 140 ? BLACK : null));
    const b = findLogoTrim(px, 200, 200).box!;
    assert.ok(b.left > 50, `left ${b.left}`);
    assert.ok(b.top + b.height < 150, 'rows measured inside the kept columns');
  });
  await t('trimLogo keeps transparency (PNG out) and returns the input untouched when there is nothing to cut', async () => {
    const png = await sharp(Buffer.from(pic(120, 120, CLEAR, (x, y) => (x > 40 && x < 80 && y > 50 && y < 70 ? BLACK : null))), { raw: { width: 120, height: 120, channels: 4 } }).png().toBuffer();
    const r = await trimLogo(png);
    assert.equal(r.trimmed, true);
    const meta = await sharp(r.buffer).metadata();
    assert.equal(meta.hasAlpha, true);
    assert.ok(meta.width! < 50);
    const full = await sharp(Buffer.from(pic(50, 50, WHITE, (x) => (x < 25 ? BLACK : null))), { raw: { width: 50, height: 50, channels: 4 } }).png().toBuffer();
    const same = await trimLogo(full);
    assert.equal(same.trimmed, false);
    assert.equal(same.buffer, full);
  });

  // ── the real logo ───────────────────────────────────────────────────────
  await t('fixture (mono mark on blush, synthetic): trimmed to the blush square around the mark; black + dusty rose, blush shown as "רקע"', async () => {
    const buf = readFileSync(join(__dirname, 'fixtures/logo-mono-on-blush.jpg'));
    const tr = await trimLogo(buf);
    assert.equal(tr.trimmed, true);
    assert.equal(tr.layers.length, 2, `white frame then blush: ${tr.layers}`);
    assert.ok(hasHue(tr.layers[1]) && !hasHue(tr.layers[0]));
    assert.ok(tr.after[0] < tr.before[0] * 0.6 && tr.after[1] < tr.before[1] * 0.6, `cut to the mark: ${tr.after}`);
    const a = await logoColorsOf(buf);
    assert.ok(a.background && hasHue(a.background) && near(a.background, '#ebe3e3'), `blush background ${a.background}`);
    assert.equal(a.monochrome, true);
    assert.equal(a.suggestion!.from, 'background');
    assert.ok(contrastRatio(a.suggestion!.primary, '#ffffff') > 15, `black primary ${a.suggestion!.primary}`);
    assert.ok(rgbToHsl(hexToRgb(a.suggestion!.accent))[1] >= 0.2, `rose accent ${a.suggestion!.accent}`);
    assert.ok(contrastRatio(a.suggestion!.accent, '#ffffff') >= AA_CONTRAST);
    assert.deepEqual(foundSwatches(a).map((s) => s.label), [null, 'רקע']);
  });

  // ── admin backfill ──────────────────────────────────────────────────────
  await t('admin backfill: dry run changes nothing; a real run saves and points the page at the cut logo', async () => {
    const buf = readFileSync(join(__dirname, 'fixtures/logo-mono-on-blush.jpg'));
    const plain = await sharp(Buffer.from(pic(40, 40, WHITE, (x) => (x < 20 ? BLACK : null))), { raw: { width: 40, height: 40, channels: 4 } }).png().toBuffer();
    const saved: string[] = [], set: Array<[string, string]> = [];
    const deps = {
      pages: async () => [{ id: 'a', slug: 'stella', logo_url: 'u1' }, { id: 'b', slug: 'plain', logo_url: 'u2' }, { id: 'c', slug: 'gone', logo_url: 'u3' }],
      read: async (u: string) => (u === 'u1' ? buf : u === 'u2' ? plain : null),
      save: async () => { saved.push('x'); return 'https://new/logo.webp'; },
      setLogo: async (id: string, url: string) => { set.push([id, url]); },
    };
    const dry = await trimExistingLogos({ dryRun: true, limit: 50, afterId: null }, deps);
    assert.deepEqual(dry.map((r) => r.result), ['would_trim', 'no_margin', 'unreadable']);
    assert.equal(saved.length + set.length, 0);
    const real = await trimExistingLogos({ dryRun: false, limit: 50, afterId: null }, deps);
    assert.deepEqual(real.map((r) => r.result), ['trimmed', 'no_margin', 'unreadable']);
    assert.deepEqual(set, [['a', 'https://new/logo.webp']]);
  });

  // ── wiring ──────────────────────────────────────────────────────────────
  await t('uploads trim; the admin route exists; the page header keeps the logo on a phone', () => {
    const lc = readFileSync(join(root, 'src/controllers/landing.controller.ts'), 'utf8');
    assert.equal((lc.match(/processAndSaveLogo\(/g) ?? []).length, 2, 'wizard + update-logo');
    assert.ok(!/processAndSave\([^)]*'logo'\)/.test(lc));
    assert.ok(readFileSync(join(root, 'src/routes/admin.routes.ts'), 'utf8').includes("router.post('/logos/trim', adminTrimLogos)"));
    const css = readFileSync(join(root, 'client/src/pages/landingV3/landingV3.css'), 'utf8');
    assert.ok(!/\.brand img\{display:none\}/.test(css), 'v3 no longer hides the logo on a phone');
    assert.match(css, /\.lp3 \.top \.brand img\{height:40px;width:auto;min-width:40px;max-width:120px;[^}]*flex:none/);
    const lv = readFileSync(join(root, 'client/src/pages/LandingViewer.tsx'), 'utf8');
    assert.match(lv, /data-page-logo className="h-10 w-auto min-w-\[2\.5rem\][^"]*flex-shrink-0/);
    assert.ok(!/className="h-(8|9|12|14|20|24) w-(8|9|12|14|20|24) [^"]*object-contain/.test(lv), 'no square logo boxes left');
  });

  console.log(`logo fix: ${n} checks passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });
