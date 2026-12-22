// "חזרתי ללקוח" (README part 174, migration 066): the owner marks an inquiry as handled, so the dashboard can
// say how many are still new. Stored per account in lead_followups; the inquiry itself is never changed.
//
// An inquiry is one of two kinds of record:
//   form  – leads.id        (a contact form on one of the account's pages)
//   event – lead_events.id  (a WhatsApp / call / email click on one of the account's pages, or on the account's
//                            own site through the tracking snippet: lead_events.business_id)
// A mark is accepted only for a record that belongs to the account. Before migration 066 runs, reads return no
// marks and a write answers `not_migrated` (the screen says so, it never pretends to have saved).

import { supabase } from '../config/supabase';

export type FollowupKind = 'form' | 'event';
export type FollowupError = 'not_found' | 'not_migrated' | 'bad_request';

export class FollowupFailure extends Error {
  constructor(public code: FollowupError) { super(code); }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The feed's kinds (form / whatsapp / call / email) to the stored kind. */
export const followupKindOf = (feedKind: string): FollowupKind => (feedKind === 'form' ? 'form' : 'event');
export const followupKey = (kind: FollowupKind, id: string) => `${kind}:${id}`;

export function isMissingFollowupsTable(e: { code?: string; message?: string } | null | undefined): boolean {
  if (!e) return false;
  if (e.code === '42P01' || e.code === 'PGRST205') return true;
  return /lead_followups/.test(e.message ?? '') && /does not exist|schema cache|could not find/i.test(e.message ?? '');
}

export interface FollowupDeps {
  /** the account's marks; null = the table is not there yet */
  list(email: string): Promise<{ kind: FollowupKind; id: string; at: string }[] | null>;
  /** does this record belong to the account? */
  owns(email: string, kind: FollowupKind, id: string): Promise<boolean>;
  /** false = the table is not there yet */
  set(email: string, kind: FollowupKind, id: string, by: string, at: string): Promise<boolean>;
  clear(email: string, kind: FollowupKind, id: string): Promise<boolean>;
}

export const realDeps: FollowupDeps = {
  async list(email) {
    const { data, error } = await supabase.from('lead_followups').select('lead_kind, lead_id, contacted_at').eq('owner_email', email).limit(2000);
    if (error) { if (isMissingFollowupsTable(error)) return null; throw new Error(error.message); }
    return ((data ?? []) as { lead_kind: FollowupKind; lead_id: string; contacted_at: string }[]).map((r) => ({ kind: r.lead_kind, id: r.lead_id, at: r.contacted_at }));
  },
  async owns(email, kind, id) {
    const pages = await supabase.from('landing_pages').select('id').eq('owner_email', email);
    if (pages.error) throw new Error(pages.error.message);
    const pageIds = ((pages.data ?? []) as { id: string }[]).map((p) => p.id);
    if (kind === 'form') {
      if (!pageIds.length) return false;
      const r = await supabase.from('leads').select('id').eq('id', id).in('landing_page_id', pageIds).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      return !!r.data;
    }
    if (pageIds.length) {
      const r = await supabase.from('lead_events').select('id').eq('id', id).in('landing_page_id', pageIds).maybeSingle();
      if (r.error) throw new Error(r.error.message);
      if (r.data) return true;
    }
    const biz = await supabase.from('seo_businesses').select('id').eq('owner_email', email);
    if (biz.error) return false;
    const bizIds = ((biz.data ?? []) as { id: string }[]).map((b) => b.id);
    if (!bizIds.length) return false;
    const r = await supabase.from('lead_events').select('id').eq('id', id).in('business_id', bizIds).maybeSingle();
    if (r.error) return false;
    return !!r.data;
  },
  async set(email, kind, id, by, at) {
    const { error } = await supabase.from('lead_followups')
      .upsert({ owner_email: email, lead_kind: kind, lead_id: id, contacted_at: at, marked_by: by }, { onConflict: 'owner_email,lead_kind,lead_id' });
    if (error) { if (isMissingFollowupsTable(error)) return false; throw new Error(error.message); }
    return true;
  },
  async clear(email, kind, id) {
    const { error } = await supabase.from('lead_followups').delete().eq('owner_email', email).eq('lead_kind', kind).eq('lead_id', id);
    if (error) { if (isMissingFollowupsTable(error)) return false; throw new Error(error.message); }
    return true;
  },
};

/** The account's marks by `${kind}:${id}`. Never throws: without them the list is just the list. */
export async function followupsFor(email: string, deps: FollowupDeps = realDeps): Promise<Map<string, string>> {
  try {
    const rows = await deps.list(email);
    return new Map((rows ?? []).map((r) => [followupKey(r.kind, r.id), r.at]));
  } catch (e) {
    console.error('[LEAD-FOLLOWUPS] read failed:', e instanceof Error ? e.message.slice(0, 120) : 'unknown');
    return new Map();
  }
}

/** Marks (or unmarks) one inquiry. Returns the stored time, or null after an unmark. */
export async function markContacted(
  email: string, actor: string, kind: unknown, id: unknown, contacted: unknown, now = new Date(), deps: FollowupDeps = realDeps,
): Promise<string | null> {
  if ((kind !== 'form' && kind !== 'event') || typeof id !== 'string' || !UUID.test(id) || typeof contacted !== 'boolean') {
    throw new FollowupFailure('bad_request');
  }
  if (!(await deps.owns(email, kind, id))) throw new FollowupFailure('not_found');
  if (!contacted) {
    if (!(await deps.clear(email, kind, id))) throw new FollowupFailure('not_migrated');
    return null;
  }
  const at = now.toISOString();
  if (!(await deps.set(email, kind, id, actor, at))) throw new FollowupFailure('not_migrated');
  return at;
}
