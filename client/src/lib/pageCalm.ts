// README part 163 ("calmer and clearer"): small rules the landing page (design V3) uses to say less, better.
// Pure functions, so scripts/test-page-calm.ts can check them without a browser.

/** A list longer than LIST_CAP shows its first LIST_SHOWN items and a "show N more" button; a list of up to
 *  LIST_CAP items is shown whole (never "show 1 more" for a list that almost fits). */
export const LIST_CAP = 6;
export const LIST_SHOWN = 5;

/** Is item i of a list of n folded away (until the visitor asks for the rest)? The owner in edit mode sees all. */
export function isFolded(n: number, i: number, expanded: boolean, editing: boolean): boolean {
  return !editing && !expanded && n > LIST_CAP && i >= LIST_SHOWN;
}

/** Where the business is, in a few words, for the line under the opening. Areas served win over the town of the
 *  address. '' when the headline or the line under it already say it, or when nothing short is known. */
export function placeLine(address: string, areas: string, said: string): string {
  const parts = (s: string) => s.split(/[,،]/).map((x) => x.trim()).filter(Boolean);
  let place = '';
  const areaList = parts(areas);
  if (areaList.length) place = areaList.slice(0, 3).join(', ');
  else {
    const a = parts(address).filter((x) => !/^(ישראל|israel|israël|израиль)$/i.test(x) && !/^\d+$/.test(x));
    place = (a.length > 1 ? a[a.length - 1] : a[0] ?? '').replace(/\s+\d{5,7}$/, '').trim();
  }
  if (!place || place.length > 40) return '';
  const norm = (s: string) => s.replace(/["'״׳\-–—]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  // a plain "contains", so "ברחובות" / "בבת ים" in the headline count as saying "רחובות" / "בת ים"
  return norm(said).includes(norm(place)) ? '' : place;
}
