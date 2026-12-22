// Dashboard v4, stage 2 (README part 176): the editor's deep links, both ways. Pure: no React, no DOM.
//
//   /p/<slug>?edit=1&focus=<tool>   a dashboard row or a home shortcut opens the editor in the SAME tab, straight at
//                                   the tool (routing.ts editorHref writes these; LandingViewer reads them here)
//   /dashboard?area=site&site=<id>  "חזרה לדשבורד" from the editor lands back on "האתר שלי", on the same site
//
// An unknown focus is ignored (the editor opens normally), never an error: old links and typos keep working.

import type { EditorFocus } from './routing';

export const EDITOR_FOCI: readonly EditorFocus[] = [
  'colors', 'hero-image', 'gallery', 'google-photos', 'contact', 'logo', 'category', 'languages', 'sections', 'texts', 'faq', 'services', 'refresh',
];

export const isEditorFocus = (v: unknown): v is EditorFocus => typeof v === 'string' && (EDITOR_FOCI as readonly string[]).includes(v);

export interface EditorLink { edit: boolean; focus: EditorFocus | null }

/** What the editor's address asks for. `focus` without `edit=1` still opens the editor (the dashboard always sends both). */
export function parseEditorLink(search: string): EditorLink {
  let q: URLSearchParams;
  try { q = new URLSearchParams(search); } catch { return { edit: false, focus: null }; }
  const raw = q.get('focus');
  const focus = isEditorFocus(raw) ? raw : null;
  return { edit: q.get('edit') === '1' || !!focus, focus };
}

/** The address without the one-shot `edit` / `focus` (written back once the editor opened, so a reload does not reopen a panel). */
export function withoutEditorLink(search: string): string {
  const q = new URLSearchParams(search);
  q.delete('edit');
  q.delete('focus');
  const s = q.toString();
  return s ? `?${s}` : '';
}

/** Where the tool's section is drawn in the page (data-v3-sec on the section, LandingV3). */
export const FOCUS_SECTION: Partial<Record<EditorFocus, string>> = {
  services: 'services', faq: 'faq', gallery: 'gallery', 'google-photos': 'gallery', texts: 'about', sections: 'about',
};

/** "חזרה לדשבורד": back to "האתר שלי", on this site (a search page goes back to its site). */
export function dashboardReturnHref(page: { id?: string | null; parent_id?: string | null } | null | undefined): string {
  const id = page?.parent_id || page?.id || null;
  return id ? `/dashboard?area=site&site=${encodeURIComponent(id)}` : '/dashboard?area=site';
}
