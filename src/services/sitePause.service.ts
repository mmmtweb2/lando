// "הסתרת האתר מלקוחות" / "החזרת האתר ללקוחות" (README part 176, migration 067).
//
// A pause is the owner's own choice to take a site off the air for a while. It is NOT a status and NOT a billing
// event: `landing_pages.paused_at` is set or cleared, and nothing else moves (status, expiry, renewal, the included
// page's claim, credits). What changes is what a visitor gets: `publicGate` says so for the public read, and the
// link preview, the sitemap and the contact form follow it. Search pages under a site follow their parent.
//
// Pure decisions + a small deps object, so scripts/test-v4-site.ts pins them without a database.

import { supabase } from '../config/supabase';

export type PageGate = 'ok' | 'not_found' | 'frozen' | 'paused';

/**
 * What a visitor of a page gets. `status` and `paused` are the EFFECTIVE ones (a child page's are its parent's).
 * The owner, a team member and an admin always get the page (they edit it, and they see what they hide).
 */
export function publicGate(page: { status: string | null; paused: boolean }, viewer: { privileged: boolean }): PageGate {
  if (viewer.privileged) return 'ok';
  if (page.status === 'draft') return 'not_found';
  if (page.status === 'frozen') return 'frozen';
  if (page.paused) return 'paused';
  return 'ok';
}

/** A row is paused when paused_at holds a date (before migration 067 the field is missing = never paused). */
export const isPausedRow = (row: { paused_at?: unknown } | null | undefined): boolean =>
  !!row && typeof row.paused_at === 'string' && row.paused_at.length > 0;

/** The "האתר בהפסקה קצרה" answer: the business's name and phone only (public already), nothing else of the page. */
export function pausedBody(row: { business_name?: string | null; phone_number?: string | null; ai_content?: unknown }): { paused: true; business_name: string | null; phone: string | null; error: string } {
  const content = (row.ai_content && typeof row.ai_content === 'object' ? row.ai_content : {}) as { contact?: { phone?: unknown } };
  const fromContent = typeof content.contact?.phone === 'string' ? content.contact.phone.trim() : '';
  const phone = fromContent || (row.phone_number ?? '').trim() || null;
  return {
    paused: true,
    business_name: row.business_name ?? null,
    phone: phone && /\d/.test(phone) ? phone.slice(0, 30) : null,
    error: 'האתר בהפסקה קצרה.',
  };
}

/** Before migration 067 the column does not exist (Postgres 42703, or PostgREST's schema-cache message). */
export function isMissingPauseColumn(e: { code?: string; message?: string } | null | undefined): boolean {
  if (!e) return false;
  return e.code === '42703' || (/paused_at/.test(e.message ?? '') && /does not exist|schema cache|column/i.test(e.message ?? ''));
}

export class PauseFailure extends Error {
  constructor(public code: 'not_found' | 'bad_request' | 'not_migrated' | 'child', message: string) { super(message); }
}

export interface PauseDeps {
  /** the page's owner and parent (null = no such page) */
  read: (id: string) => Promise<{ owner_email: string | null; parent_id: string | null } | null>;
  /** writes paused_at (a hidden site keeps its first date) and answers the stored value; 'not_migrated' before migration 067 */
  write: (id: string, at: string | null) => Promise<{ at: string | null } | 'not_migrated'>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Hides (paused=true) or brings back (paused=false) the account's own site. Idempotent: hiding a hidden site keeps
 * its first date. `owner` is the account the caller acts for (routes: requireOwnPage + requireAccountOwner).
 * Returns the stored paused_at (null = open to customers).
 */
export async function setSitePaused(owner: string, pageId: string, paused: unknown, now: Date, deps: PauseDeps = realPauseDeps): Promise<string | null> {
  if (typeof paused !== 'boolean' || !UUID.test(pageId)) throw new PauseFailure('bad_request', 'בקשה לא תקינה.');
  const page = await deps.read(pageId);
  if (!page || (page.owner_email ?? '').toLowerCase() !== owner.trim().toLowerCase()) throw new PauseFailure('not_found', 'האתר לא נמצא.');
  if (page.parent_id) throw new PauseFailure('child', 'אפשר להסתיר רק את האתר כולו. העמודים לחיפושים מוסתרים איתו.');
  const r = await deps.write(pageId, paused ? now.toISOString() : null);
  if (r === 'not_migrated') throw new PauseFailure('not_migrated', 'האפשרות להסתיר את האתר תיפתח בקרוב.');
  return r.at;
}

export const realPauseDeps: PauseDeps = {
  read: async (id) => {
    const { data } = await supabase.from('landing_pages').select('owner_email, parent_id').eq('id', id).maybeSingle();
    return (data as { owner_email: string | null; parent_id: string | null } | null) ?? null;
  },
  write: async (id, at) => {
    // keep the first date when it is already hidden (idempotent), clear it when it comes back
    if (at) {
      const { data: cur, error: readErr } = await supabase.from('landing_pages').select('paused_at').eq('id', id).maybeSingle();
      if (readErr) { if (isMissingPauseColumn(readErr)) return 'not_migrated'; throw new Error(readErr.message); }
      if (isPausedRow(cur as { paused_at?: unknown } | null)) return { at: (cur as { paused_at: string }).paused_at };
    }
    const { error } = await supabase.from('landing_pages').update({ paused_at: at }).eq('id', id);
    if (error) { if (isMissingPauseColumn(error)) return 'not_migrated'; throw new Error(error.message); }
    return { at };
  },
};

/** paused_at of one page, tolerant: before migration 067 (or on any read error) a page is not paused. */
export async function readPausedAt(id: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.from('landing_pages').select('paused_at').eq('id', id).maybeSingle();
    if (error) return null;
    const v = (data as { paused_at?: unknown } | null)?.paused_at;
    return typeof v === 'string' ? v : null;
  } catch { return null; }
}

/** Every hidden site's id (the sitemap leaves them and their search pages out). Few rows; empty before migration 067. */
export async function pausedIds(): Promise<Set<string>> {
  try {
    const { data, error } = await supabase.from('landing_pages').select('id').not('paused_at', 'is', null).limit(5000);
    if (error) return new Set();
    return new Set(((data ?? []) as { id: string }[]).map((r) => r.id));
  } catch { return new Set(); }
}
