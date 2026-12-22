// The site's own list of services (README part 176, the "שירותים באתר" sheet): how many, and the add / remove /
// reorder steps. Pure (no imports, no DOM, no Node) and copied byte for byte to client/src/lib/servicesEdit.ts;
// scripts/test-v4-site.ts fails if the two differ. The server checks the same cap on save
// (src/utils/pageEditInput.ts), because a request can always skip the sheet.

export interface SiteService { id?: string; title: string; description: string; [k: string]: unknown }

/** Most services a site may list (a page with more already keeps them, as long as the list does not grow). */
export const SERVICES_MAX = 12;

export const SERVICES_MESSAGES = {
  tooMany: `אפשר עד ${SERVICES_MAX} שירותים באתר.`,
  badShape: 'רשימת השירותים לא תקינה.',
  noTitle: 'לכל שירות צריך שם.',
} as const;

/** Which key the page keeps its services under (v2 pages: services_or_benefits, older ones: services). */
export function servicesKey(content: { services_or_benefits?: unknown; services?: unknown } | null | undefined): 'services_or_benefits' | 'services' {
  if (content && Array.isArray(content.services_or_benefits)) return 'services_or_benefits';
  if (content && Array.isArray(content.services)) return 'services';
  return 'services_or_benefits';
}

/** A blank service at the end. Unchanged when the list is full. */
export function addService(list: SiteService[], item: SiteService = { title: '', description: '' }): SiteService[] {
  return list.length >= SERVICES_MAX ? list : [...list, item];
}

export function removeService(list: SiteService[], i: number): SiteService[] {
  return i < 0 || i >= list.length ? list : list.filter((_, k) => k !== i);
}

/** Moves one service up (-1) or down (+1); unchanged at the edges. */
export function moveService(list: SiteService[], i: number, dir: -1 | 1): SiteService[] {
  const j = i + dir;
  if (i < 0 || i >= list.length || j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** The list as it will be saved: trimmed texts, blank rows (no title and no description) dropped. */
export function cleanServices(list: SiteService[]): SiteService[] {
  return list
    .map((s) => ({ ...s, title: (s.title ?? '').trim(), description: (s.description ?? '').trim() }))
    .filter((s) => s.title || s.description);
}

/** What the sheet shows before "שמירה": null = fine. A service with a description needs a name. */
export function servicesDraftError(list: SiteService[]): string | null {
  if (list.length > SERVICES_MAX) return SERVICES_MESSAGES.tooMany;
  if (cleanServices(list).some((s) => !s.title)) return SERVICES_MESSAGES.noTitle;
  return null;
}

/** The server's check of a changed list: an array of objects, and not longer than the cap (or than it was). */
export function servicesListError(next: unknown, prevLength: number): string | null {
  if (!Array.isArray(next) || next.some((s) => !s || typeof s !== 'object' || Array.isArray(s))) return SERVICES_MESSAGES.badShape;
  if (next.length > Math.max(SERVICES_MAX, prevLength)) return SERVICES_MESSAGES.tooMany;
  return null;
}
