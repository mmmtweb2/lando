// README part 183: the page background follows the brand ("surface", ai_content.design_system.surface_color).
// The logo's own background (Stella: a black mark on blush) becomes the page background; presets and a colourful
// logo get a very light tint; text keeps AA on every shade; a page without a surface is unchanged.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  AA_CONTRAST, MONO_PALETTES, PAGE_TEXT, PRESET_PALETTES, contrastRatio, hexToRgb, rgbToHsl, surfaceFromBackground, surfaceShades, tintSurface, usableSurface,
} from '../src/shared/brandColors';
import { logoColorsOf } from '../src/controllers/editorTools.controller';
import { currentColors, withColors } from '../client/src/lib/siteColors';
import { buildPalette, contrast } from '../client/src/pages/landingV3/color';

const root = join(__dirname, '..');
const read = (f: string) => readFileSync(join(root, f), 'utf8');
let n = 0;
const t = (name: string, fn: () => void | Promise<void>) => Promise.resolve().then(fn).then(() => { n++; }, (e) => { console.error(`FAIL: ${name}`); throw e; });
const L = (hex: string) => rgbToHsl(hexToRgb(hex))[2];
const textOk = (sf: string) => {
  const s = surfaceShades(sf);
  for (const bg of [s.page, s.alt, s.card]) for (const fg of Object.values(s.text)) assert.ok(contrastRatio(fg, bg) >= AA_CONTRAST, `${fg} on ${bg}`);
};

async function main() {
  await t('client copy of brandColors is byte-identical', () => {
    assert.equal(read('client/src/lib/brandColors.ts'), read('src/shared/brandColors.ts'));
  });

  await t('Stella: the blush behind the black mark becomes the page background', async () => {
    const r = await logoColorsOf(readFileSync(join(root, 'scripts/fixtures/logo-mono-on-blush.jpg')));
    assert.equal(r.backgroundIsBrand, true);
    assert.equal(r.suggestion?.from, 'background');
    const sf = r.suggestion!.surface!;
    assert.ok(sf, 'a surface is suggested');
    assert.ok(contrastRatio(sf, r.background!) < 1.1, `the surface is the logo's own blush (${sf} vs ${r.background})`);
    textOk(sf);
    const s = surfaceShades(sf);
    assert.ok(L(s.alt) < L(s.page) && L(s.card) > L(s.page), 'alternate bands darker, cards lighter');
  });

  await t('a darker pale background is lightened until body text keeps AA', () => {
    const sf = surfaceFromBackground('#d8c3b0');
    assert.ok(L(sf) >= 0.88);
    assert.ok(contrastRatio(PAGE_TEXT.body, surfaceShades(sf).alt) >= AA_CONTRAST);
    textOk(sf);
  });

  await t('presets and mono pairs: a very light tint; text adjusted to AA', () => {
    for (const p of [...PRESET_PALETTES, ...MONO_PALETTES]) {
      const sf = tintSurface(p.primary, p.accent);
      assert.ok(sf, p.id);
      assert.ok(L(sf!) >= 0.95, `${p.id} ${sf}`);
      textOk(sf!);
    }
    assert.equal(tintSurface('#111111', '#333333'), null, 'black and grey: keep the default');
  });

  await t('a colourful logo gets a tint of its primary', async () => {
    const sharp = (await import('sharp')).default;
    const png = await sharp({ create: { width: 64, height: 64, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: { create: { width: 40, height: 40, channels: 4, background: { r: 200, g: 30, b: 60, alpha: 1 } } }, left: 12, top: 12 }])
      .png().toBuffer();
    const r = await logoColorsOf(png);
    assert.equal(r.suggestion?.from, 'logo');
    assert.ok(r.suggestion?.surface && L(r.suggestion.surface) >= 0.95);
  });

  await t('only a pale colour is drawn as a surface', () => {
    assert.equal(usableSurface('#ece5e5'), '#ece5e5');
    assert.equal(usableSurface('#1e3a8a'), null);
    assert.equal(usableSurface('nonsense'), null);
    assert.equal(usableSurface(undefined), null);
  });

  await t('stored in design_system.surface_color: set, unchanged, removed', () => {
    const content = { design_system: { primary_color: '#111111', font_style: 'serif' } };
    assert.equal(currentColors(content).surface, null, 'existing pages: no surface, no visual change');
    const a = withColors(content, { primary: '#111111', accent: '#a65f6b', surface: '#ece5e5' });
    assert.equal(a.design_system?.surface_color, '#ece5e5');
    assert.equal(currentColors(a).surface, '#ece5e5');
    const b = withColors(a, { primary: '#222222' });
    assert.equal(b.design_system?.surface_color, '#ece5e5', '"צבע אחר" leaves the background as it is');
    const c = withColors(a, { surface: null });
    assert.equal('surface_color' in (c.design_system ?? {}), false, 'back to the default');
    assert.equal(c.design_system?.font_style, 'serif');
  });

  await t('V3 ("פנקס"): the surface is the paper, accents readable on it', () => {
    const pal = buildPalette('#111111', '#a65f6b', undefined, '#ece5e5');
    assert.equal(pal.paper, '#ece5e5');
    assert.ok(contrast(pal.primaryInk, pal.paper) >= 4.5 && contrast(pal.accentInk, pal.paper) >= 4.5);
    assert.equal(buildPalette('#111111', '#a65f6b').paper, '#faf6ee', 'no surface: as before');
  });

  await t('wiring: the viewer, the editor panel and the dashboard sheet', () => {
    const v = read('client/src/pages/LandingViewer.tsx');
    assert.match(v, /usableSurface\(colorOverrides\.surface !== undefined \? colorOverrides\.surface : ds\?\.surface_color\)/);
    assert.match(v, /lp-sf/);
    assert.match(v, /surface: surface \?\? undefined/, 'V3 gets it');
    const d = read('client/src/components/DesignPanel.tsx');
    assert.match(d, /surface: tintSurface\(p\.primary, p\.accent\)/, 'presets');
    assert.match(d, /surface: logo\.data\.suggestion\.surface \?\? null/, 'logo apply');
    assert.match(d, /onColors\(\{ primary: e\.target\.value \}\)/, 'own colour: background untouched');
    const c = read('client/src/dashboard/v4/sheets/ColorsSheet.tsx');
    assert.match(c, /surface: pick\.surface/);
    assert.match(c, /surface=\{shown\.surface\}/, 'the preview shows the background');
  });

  console.log(`page surface: ${n} checks passed`);
}

main().catch((e) => { console.error(e); process.exit(1); });
