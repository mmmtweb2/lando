// README part 176: the two owner-only switches of one site, as the dashboard calls them.
//   POST /api/landing/:id/pause { paused }   "הסתרת האתר מלקוחות" / "החזרת האתר ללקוחות" (migration 067)
//   POST /api/landing/:id/business-page      GX-07 "זה האתר של העסק"
import { authFetch } from '../../../lib/api';

export type ActionResult<T> = ({ ok: true } & T) | { ok: false; error: string; code?: string };

async function post<T>(url: string, body?: unknown): Promise<ActionResult<T>> {
  try {
    const r = await authFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const b = await r.json().catch(() => ({})) as T & { error?: string; code?: string };
    if (!r.ok) return { ok: false, error: b.error ?? 'הפעולה לא הצליחה. נסו שוב.', code: b.code };
    return { ok: true, ...b };
  } catch { return { ok: false, error: 'הפעולה לא הצליחה. בדקו את החיבור לאינטרנט ונסו שוב.' }; }
}

export const setSitePaused = (id: string, paused: boolean) =>
  post<{ paused_at: string | null }>(`/api/landing/${encodeURIComponent(id)}/pause`, { paused });

export const setBusinessSite = (id: string) =>
  post<{ changed: boolean }>(`/api/landing/${encodeURIComponent(id)}/business-page`);
