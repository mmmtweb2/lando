// The site itself, as the editor reads it (GET /api/landing/:slug; the owner and team members get the whole page),
// for the dashboard sheets that change it without opening the editor: "צבעים", "פרטי קשר", "שירותים באתר"
// (README part 176). Saving is the editor's own save (PATCH /api/landing/:id, checked again on the server).
import { useCallback, useEffect, useState } from 'react';
import { authFetch } from '../../../lib/api';
import { contactErrorsFromServer, type ContactErrors } from '../../../lib/pageContact';

export interface SitePageData {
  id: string;
  slug: string;
  business_name: string;
  logo_url: string | null;
  phone_number?: string | null;
  external_link?: string | null;
  page_goal?: string | null;
  status?: string | null;
  parent_id?: string | null;
  paused_at?: string | null;
  user_images?: unknown;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ai_content: Record<string, any>;
  /** README part 143: the Google listing's block; `linked` (owner only) = this site is the business's site */
  google?: { linked?: boolean; facts?: unknown } | null;
}

export type SiteLoad = { status: 'loading' } | { status: 'error'; error: string } | { status: 'ok'; page: SitePageData };

export function useSitePage(slug: string | null): { load: SiteLoad; reload: () => void; set: (p: SitePageData) => void } {
  const [load, setLoad] = useState<SiteLoad>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!slug) { setLoad({ status: 'error', error: 'עוד אין לכם אתר.' }); return; }
    let live = true;
    setLoad({ status: 'loading' });
    authFetch(`/api/landing/${encodeURIComponent(slug)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const p = await r.json() as SitePageData;
        if (live) setLoad(p && p.ai_content ? { status: 'ok', page: p } : { status: 'error', error: 'לא הצלחנו לקרוא את האתר. נסו שוב.' });
      })
      .catch(() => { if (live) setLoad({ status: 'error', error: 'לא הצלחנו לקרוא את האתר. בדקו את החיבור לאינטרנט ונסו שוב.' }); });
    return () => { live = false; };
  }, [slug, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const set = useCallback((page: SitePageData) => setLoad({ status: 'ok', page }), []);
  return { load, reload, set };
}

export type SaveResult = { ok: true; ai_content: SitePageData['ai_content'] } | { ok: false; error: string; contactErrors?: ContactErrors; fieldErrors?: Record<string, string> };

/** The editor's save: the whole ai_content (PATCH /api/landing/:id). A field the server refuses comes back by name. */
export async function saveSiteContent(id: string, aiContent: SitePageData['ai_content']): Promise<SaveResult> {
  try {
    const r = await authFetch(`/api/landing/${encodeURIComponent(id)}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ai_content: aiContent }),
    });
    const b = await r.json().catch(() => ({})) as { ai_content?: SitePageData['ai_content']; error?: string; field_errors?: Record<string, string> };
    if (r.ok && b.ai_content) return { ok: true, ai_content: b.ai_content };
    return { ok: false, error: b.error ?? 'השמירה לא הצליחה. נסו שוב.', contactErrors: contactErrorsFromServer(b.field_errors), fieldErrors: b.field_errors };
  } catch { return { ok: false, error: 'השמירה לא הצליחה. בדקו את החיבור לאינטרנט ונסו שוב.' }; }
}

/** The opening photo the site shows (user_images: v2 { hero_image_url }, v1 [hero, …]). */
export function heroImageOf(page: Pick<SitePageData, 'user_images'>): string | null {
  let v: unknown = page.user_images;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch { return null; } }
  if (Array.isArray(v)) return typeof v[0] === 'string' && v[0] ? v[0] : null;
  if (v && typeof v === 'object') { const h = (v as { hero_image_url?: unknown }).hero_image_url; return typeof h === 'string' && h ? h : null; }
  return null;
}
