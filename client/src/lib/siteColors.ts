// A site's two brand colours (README parts 171 and 176): where they are stored in ai_content, and how a change is
// written. One place for the editor's "שמירת השינויים" and the dashboard's "צבעים" sheet, so both write the same
// keys: the primary drives design_system.primary_color AND secondary_color (one coherent colour), the accent goes
// to design_system.accent_color and color_palette.secondary_accent. Pure: no React, no DOM.

export const FALLBACK_PRIMARY = '#4f46e5';

const hex = (c: unknown): string | null => (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c) ? c : null);

interface ColorContent {
  design_system?: { primary_color?: string; secondary_color?: string; accent_color?: string; surface_color?: string; [k: string]: unknown };
  design_hints?: { primary_color?: string; accent_color?: string; [k: string]: unknown };
  color_palette?: { primary?: string; secondary_accent?: string; surface_bg?: string; [k: string]: unknown };
  [k: string]: unknown;
}

/** The colours the page draws with now (LandingViewer's own fallbacks, in the same order). */
export function currentColors(content: ColorContent | null | undefined): { primary: string; accent: string; surface: string | null } {
  const ds = content?.design_system;
  const hints = content?.design_hints;
  const primary = hex(ds?.primary_color) ?? hex(hints?.primary_color) ?? FALLBACK_PRIMARY;
  const accent = hex(content?.color_palette?.secondary_accent) ?? hex(ds?.accent_color) ?? hex(hints?.accent_color) ?? FALLBACK_PRIMARY;
  // README part 183: the page's background tint, when the owner applied one (null = the look's own default).
  const surface = hex(ds?.surface_color);
  return { primary, accent, surface };
}

/** ai_content with new colours written where the page reads them. Colours that are not given stay as they are. */
export function withColors<T extends ColorContent>(content: T, c: { primary?: string; accent?: string; surface?: string | null }, fallbackPrimary = currentColors(content).primary): T {
  const next = { ...content } as T;
  // README part 183: the background tint goes with the pair it was chosen with. undefined = leave it, null = remove it.
  if (c.surface !== undefined) {
    const { surface_color: _old, ...rest } = next.design_system ?? {};
    void _old;
    next.design_system = c.surface && hex(c.surface) ? { ...rest, surface_color: c.surface } : rest;
  }
  if (c.primary) next.design_system = { ...next.design_system, primary_color: c.primary, secondary_color: c.primary };
  if (c.accent) {
    next.design_system = { ...next.design_system, accent_color: c.accent };
    next.color_palette = {
      ...next.color_palette,
      primary: next.color_palette?.primary ?? fallbackPrimary,
      secondary_accent: c.accent,
      surface_bg: next.color_palette?.surface_bg ?? '#ffffff',
    };
  }
  return next;
}
