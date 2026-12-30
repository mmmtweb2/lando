// Latin digits inside Hebrew text (README part 174, review of the stage-1 screenshots).
//
// In a right-to-left line a run like "08:00–18:00" or "050-1234567" is reordered by the browser: the dash between
// two numbers is neutral, so the line shows "18:00–08:00". Each such run is isolated left-to-right
// (<bdi dir="ltr">, see Bidi in ui.tsx) so it reads as written. Pure: no React.

/**
 * A number run: digits with time / date / phone separators between them ("08:00–18:00", "22.12.2026", "+972 50-123-4567"),
 * and thousands separators ("1,840": README part 187, a comma only when three digits follow).
 */
const RUN = /\+?\d(?:[\d:./\-–—()\s]|,(?=\d{3}))*\d/g;

export interface BidiPart { text: string; ltr: boolean }

/** The text, cut into plain parts and number runs to isolate. A run of a single digit needs nothing. */
export function bidiParts(text: string): BidiPart[] {
  const out: BidiPart[] = [];
  let at = 0;
  for (const m of text.matchAll(RUN)) {
    // a trailing space caught between the number and the next word stays outside the run
    const run = m[0].replace(/\s+$/, '');
    const i = m.index ?? 0;
    if (i > at) out.push({ text: text.slice(at, i), ltr: false });
    out.push({ text: run, ltr: true });
    at = i + run.length;
  }
  if (at < text.length) out.push({ text: text.slice(at), ltr: false });
  return out;
}

/** True when the text has a run that a right-to-left line would reorder. */
export const needsIsolation = (text: string) => bidiParts(text).some((p) => p.ltr);
