import { useCallback, useEffect, useState } from 'react';
import { authFetch } from './api';

// The owner's own review-request wording of one business (README part 172). null = our default text.
// Every place that shows the message (the kit, the personal requests, the v2 reviews card) uses this hook;
// a save in one of them tells the others through a window event, so they never show two different texts.

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
const EVENT = 'review-message-changed';
interface Changed { businessId: string; message: string | null }

export interface ReviewMessageState {
  /** the saved text with its tokens, or null for the default */
  message: string | null;
  loaded: boolean;
  /** false before migration 063 (the server said saving is not switched on yet) */
  canSave: boolean;
  save(text: string | null): Promise<{ ok: true; appendedLink: boolean } | { ok: false; error: string }>;
}

export function useReviewMessage(businessId: string | null, fetcher: Fetcher = authFetch): ReviewMessageState {
  const [message, setMessage] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [canSave, setCanSave] = useState(true);

  useEffect(() => {
    if (!businessId) { setMessage(null); setLoaded(true); return; }
    let live = true;
    setLoaded(false);
    fetcher(`/api/seo/businesses/${encodeURIComponent(businessId)}/review-message`)
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { message?: unknown } | null) => { if (live) { setMessage(typeof b?.message === 'string' && b.message ? b.message : null); setLoaded(true); } })
      .catch(() => { if (live) { setMessage(null); setLoaded(true); } });
    const on = (e: Event) => {
      const d = (e as CustomEvent<Changed>).detail;
      if (d?.businessId === businessId) setMessage(d.message);
    };
    window.addEventListener(EVENT, on);
    return () => { live = false; window.removeEventListener(EVENT, on); };
  }, [businessId, fetcher]);

  const save = useCallback(async (text: string | null) => {
    if (!businessId) return { ok: false as const, error: 'משהו השתבש. נסו שוב.' };
    try {
      const r = await fetcher(`/api/seo/businesses/${encodeURIComponent(businessId)}/review-message`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }),
      });
      const b = await r.json().catch(() => ({})) as { message?: string | null; appendedLink?: boolean; error?: string; code?: string };
      if (!r.ok) {
        if (b.code === 'message_not_migrated') setCanSave(false);
        return { ok: false as const, error: b.error ?? 'משהו השתבש. נסו שוב.' };
      }
      const saved = typeof b.message === 'string' && b.message ? b.message : null;
      setMessage(saved);
      window.dispatchEvent(new CustomEvent<Changed>(EVENT, { detail: { businessId, message: saved } }));
      return { ok: true as const, appendedLink: b.appendedLink === true };
    } catch { return { ok: false as const, error: 'משהו השתבש. נסו שוב.' }; }
  }, [businessId, fetcher]);

  return { message, loaded, canSave, save };
}
