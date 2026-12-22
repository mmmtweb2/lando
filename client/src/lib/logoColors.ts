// What "colours from the logo" shows (README part 182), shared by the editor's DesignPanel and the dashboard's ColorsSheet.
import { normalizeHex } from './brandColors';

/** POST /api/landing/:id/logo-colors (README part 171, background and monochrome logos: part 182). */
export interface LogoColors {
  colors: string[];
  /** The flat colour the logo sits on (may be white), shown as "רקע". */
  background?: string | null;
  /** The background has a hue and is part of the brand (blush, cream). */
  backgroundIsBrand?: boolean;
  /** The logo itself is black or grey only. */
  monochrome?: boolean;
  suggestion: { primary: string; accent: string; adjusted: boolean; from?: 'logo' | 'background' | 'mono'; surface?: string };
  /** A black logo with nothing to take a colour from: ready pairs that go with it. */
  options?: Array<{ id: string; name: string; primary: string; accent: string }>;
}

/** The swatches to show under "הצבעים שמצאנו בלוגו": the logo's own colours, then its background tint ("רקע"). */
export function foundSwatches(d: LogoColors): Array<{ color: string; label: string | null }> {
  const out = d.colors.map((c) => ({ color: c, label: null as string | null }));
  if (d.background && d.backgroundIsBrand && !d.colors.some((c) => normalizeHex(c) === normalizeHex(d.background))) {
    out.push({ color: d.background, label: 'רקע' });
  }
  return out;
}

/** One sentence that explains the suggestion for a black logo; null for a colourful one. */
export function monoNote(d: LogoColors): string | null {
  if (!d.monochrome) return null;
  if (d.suggestion.from === 'background') return 'הלוגו שלכם בשחור, אז הצענו צבע משלים שמתאים לו, מתוך גוון הרקע של הלוגו.';
  return 'הלוגו שלכם בשחור, אז הצענו צבע משלים שמתאים לו. אפשר גם לבחור אחד מהזוגות כאן.';
}
