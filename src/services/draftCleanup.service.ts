// ─────────────────────────────────────────────────────────────────────────────
// draftCleanup.service.ts — abandoned-draft lifecycle (migration 023).
//
//   day 1   reminder   |  day 7   reminder
//   day 30  final warning ("deleted in 7 days")
//   day 37  delete the draft (leads first — FK has no cascade — then the page)
//
// Never without a warning (gap GX-06, README part 175): a draft is deleted only when its final warning
// was stamped at least 7 days earlier. The warning EMAIL goes out unless the owner turned off that one
// kind (seo_email_prefs.drafts_expiring); turning off the publish reminders (draft_reminders) no longer
// hides it. When the email could not be sent the stamp is rolled back, so the deletion waits. The
// dashboard shows the date either way (`delete_at` in GET /api/landing/my-pages, draftDeleteAt below).
// A draft found already 37+ days old (a former subscriber's) gets its warning now and is deleted 7 days later,
// never in the same sweep.
//
// Measured from `draft_clock_at`. Only rows with status = 'draft' are touched;
// every write is a compare-and-swap, so a page published mid-sweep is never
// emailed or deleted. Called from the same 6h sweep timer as the renewal
// lifecycle (startRenewalSweep).
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from '../config/supabase';
import { deleteLeadsForPageTree } from './pageTree.service';
import { sendDraftReminder, DraftReminderKind } from './draft.mailer';
import { draftUnsubUrl } from './draftOptOut';
import { isEntitled } from './entitlements.service';
import { type EmailType, typeUnsubUrl, wanting } from './emailPrefs';

/**
 * Accounts that have the Google-promotion product. Their drafts are never reminded about or deleted
 * here: their one-click page (and the search-phrase pages under it) is part of the subscription, and a
 * "your draft will be deleted" mail contradicts "we do everything for you" (audit 16.11).
 * Null when it cannot be read: the sweep then does nothing rather than risk a subscriber's page.
 */
export async function promotionAccounts(now: Date): Promise<Set<string> | null> {
  const { data, error } = await supabase.from('user_products').select('email, status, current_period_end').eq('product', 'seo_autopilot');
  if (error) { console.error('[DRAFTS] product read failed, skipping this sweep:', error.message); return null; }
  return new Set(((data ?? []) as { email: string; status: string; current_period_end: string | null }[])
    .filter((r) => isEntitled(r, now)).map((r) => r.email.trim().toLowerCase()));
}
const isPromo = (promo: Set<string>, owner: string | null) => !!owner && promo.has(owner.trim().toLowerCase());

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH_LIMIT = 200;

export const DRAFT_DELETE_DAYS = 37;
export const DRAFT_WARNING_DAYS = 30;
/** The least time between the final warning and the deletion. */
export const WARNING_NOTICE_DAYS = 7;

/**
 * When this draft will be deleted, as far as we can tell now: never before 37 days on its clock, and never
 * before 7 days after its final warning (which goes out at day 30 at the earliest, or now when it is late).
 * Null for a published page, or for an account that holds the promotion product (its drafts are kept).
 */
export function draftDeleteAt(row: { status: string; draft_clock_at?: string | null; draft_warning_30d_at?: string | null; parent_id?: string | null }, now: Date, promo = false): string | null {
  if (row.status !== 'draft' || promo || row.parent_id) return null;
  const clock = row.draft_clock_at ? Date.parse(row.draft_clock_at) : NaN;
  if (!Number.isFinite(clock)) return null;
  const warned = row.draft_warning_30d_at ? Date.parse(row.draft_warning_30d_at) : NaN;
  const warnAt = Number.isFinite(warned) ? warned : Math.max(now.getTime(), clock + DRAFT_WARNING_DAYS * DAY_MS);
  return new Date(Math.max(warnAt + WARNING_NOTICE_DAYS * DAY_MS, clock + DRAFT_DELETE_DAYS * DAY_MS)).toISOString();
}

/** Which switch each email obeys: the publish nudges, or the deletion warning. */
const prefOf = (kind: DraftReminderKind): EmailType => (kind === 'day30' ? 'drafts_expiring' : 'draft_reminders');

/** MOST URGENT FIRST: sending one marks every less-urgent stage handled too. */
const STAGES: { kind: DraftReminderKind; days: number; column: string }[] = [
  { kind: 'day30', days: 30, column: 'draft_warning_30d_at' },
  { kind: 'day7',  days: 7,  column: 'draft_reminder_7d_at' },
  { kind: 'day1',  days: 1,  column: 'draft_reminder_1d_at' },
];

interface DraftRow {
  id: string;
  business_name: string | null;
  owner_email: string | null;
  draft_reminder_1d_at: string | null;
  draft_reminder_7d_at: string | null;
  draft_warning_30d_at: string | null;
}

export async function sendDueDraftReminders(now: Date, promo: Set<string> = new Set()): Promise<number> {
  let sent = 0;

  for (let i = 0; i < STAGES.length; i++) {
    const { kind, days, column } = STAGES[i];
    const lessUrgent = STAGES.slice(i + 1).map((s) => s.column);
    const threshold = new Date(now.getTime() - days * DAY_MS);

    const { data, error } = await supabase
      .from('landing_pages')
      .select('id, business_name, owner_email, draft_reminder_1d_at, draft_reminder_7d_at, draft_warning_30d_at')
      .eq('status', 'draft')
      .is('parent_id', null)
      .is(column, null)
      .lte('draft_clock_at', threshold.toISOString())
      .limit(BATCH_LIMIT);

    if (error) {
      console.error(`[DRAFTS] reminder query failed (${kind}):`, error.message);
      continue;
    }

    const rows = (data ?? []) as DraftRow[];
    // Owners who turned this kind of email off: their stages are still marked below (so they are not
    // reconsidered every sweep), but nothing is sent. For the final warning the dashboard still shows the date.
    const owners = [...new Set(rows.map((r) => r.owner_email).filter((e): e is string => !!e))];
    const want = new Set(await wanting(owners, prefOf(kind)));

    for (const row of rows) {
      if (isPromo(promo, row.owner_email)) continue;
      const stamp = new Date().toISOString();
      const marks: Record<string, string> = { [column]: stamp };
      for (const c of lessUrgent) {
        if (!(row as unknown as Record<string, string | null>)[c]) marks[c] = stamp;
      }

      // Claim atomically; only the pass that flips NULL → timestamp sends.
      const { data: claimed, error: claimErr } = await supabase
        .from('landing_pages')
        .update(marks)
        .eq('id', row.id)
        .eq('status', 'draft')
        .is(column, null)
        .select('id')
        .maybeSingle();

      if (claimErr) {
        console.error(`[DRAFTS] claim failed (${kind}) for ${row.id}:`, claimErr.message);
        continue;
      }
      if (!claimed || !row.owner_email) continue;
      if (!want.has(row.owner_email)) continue;

      const deleteOn = kind === 'day30' ? new Date(Math.max(now.getTime(), Date.parse(stamp)) + WARNING_NOTICE_DAYS * DAY_MS) : undefined;
      const ok = await sendDraftReminder({
        kind,
        to: row.owner_email,
        businessName: row.business_name ?? 'העסק שלכם',
        unsubUrl: typeUnsubUrl(row.owner_email, prefOf(kind)) ?? draftUnsubUrl(row.owner_email),
        ...(deleteOn ? { deleteOn: deleteOn.toISOString() } : {}),
      });
      if (ok) sent++;
      else if (kind === 'day30') {
        // No warning reached the owner: take the stamp back, so the deletion waits for a warning that does.
        await supabase.from('landing_pages').update({ draft_warning_30d_at: null }).eq('id', row.id).eq('status', 'draft').eq('draft_warning_30d_at', stamp);
      }
    }
  }

  return sent;
}

async function deleteAbandonedDrafts(now: Date, promo: Set<string>): Promise<number> {
  const cutoff = new Date(now.getTime() - DRAFT_DELETE_DAYS * DAY_MS);

  // Only drafts whose final warning is at least 7 days old (GX-06): never deleted in the sweep that warned.
  const warnedBefore = new Date(now.getTime() - WARNING_NOTICE_DAYS * DAY_MS);
  const { data, error } = await supabase
    .from('landing_pages')
    .select('id, slug, owner_email')
    .eq('status', 'draft')
    .is('parent_id', null)
    .lte('draft_clock_at', cutoff.toISOString())
    .not('draft_warning_30d_at', 'is', null)
    .lte('draft_warning_30d_at', warnedBefore.toISOString())
    .limit(BATCH_LIMIT);

  if (error) {
    console.error('[DRAFTS] delete query failed:', error.message);
    return 0;
  }

  let deleted = 0;
  for (const row of (data ?? []) as { id: string; slug: string; owner_email: string | null }[]) {
    if (isPromo(promo, row.owner_email)) continue;
    // Leads first — leads_landing_page_id_fkey has no ON DELETE clause.
    const leadsErr = await deleteLeadsForPageTree(row.id);
    if (leadsErr) {
      console.error('[DRAFTS] leads delete failed — draft kept, retry next sweep', { id: row.id, error: leadsErr });
      continue;
    }

    // Page second, still guarded on 'draft' so a just-published page survives.
    const { data: gone, error: pageErr } = await supabase
      .from('landing_pages')
      .delete()
      .eq('id', row.id)
      .eq('status', 'draft')
      .select('id')
      .maybeSingle();

    if (pageErr) {
      console.error('[DRAFTS] page delete failed', { id: row.id, error: pageErr.message });
      continue;
    }
    if (!gone) continue; // published in the meantime — nothing deleted

    deleted++;
    console.warn('[DRAFTS] deleted abandoned draft', { id: row.id, slug: row.slug });
  }

  return deleted;
}

export async function runDraftSweep(now = new Date()): Promise<{ reminded: number; deleted: number }> {
  const promo = await promotionAccounts(now);
  if (!promo) return { reminded: 0, deleted: 0 };
  const reminded = await sendDueDraftReminders(now, promo);
  const deleted = await deleteAbandonedDrafts(now, promo);
  if (reminded || deleted) console.log('[DRAFTS] draft sweep done', { reminded, deleted });
  return { reminded, deleted };
}

/**
 * "השארת האתר": the owner asks to keep a draft that is about to be deleted. Restarts its clock (and the
 * reminders), like an edit does. Owner-scoped. Returns the new deletion date, or null when not found / not a draft.
 */
export async function keepDraft(email: string, id: string, now = new Date()): Promise<string | null> {
  const clock = now.toISOString();
  const { data, error } = await supabase.from('landing_pages')
    .update({ draft_clock_at: clock, draft_reminder_1d_at: null, draft_reminder_7d_at: null, draft_warning_30d_at: null })
    .eq('id', id).eq('owner_email', email).eq('status', 'draft').is('parent_id', null).select('id').maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) return null;
  return draftDeleteAt({ status: 'draft', draft_clock_at: clock, draft_warning_30d_at: null }, now);
}

/**
 * The owner is actively working on a draft — restart its abandonment clock and
 * clear the reminder marks so the day-1/7/30 sequence starts over. Guarded on
 * status = 'draft' (a no-op for published pages). Best-effort, never throws.
 */
export function touchDraft(id: string | undefined): void {
  if (!id) return;
  void (async () => {
    try {
      await supabase
        .from('landing_pages')
        .update({
          draft_clock_at: new Date().toISOString(),
          draft_reminder_1d_at: null,
          draft_reminder_7d_at: null,
          draft_warning_30d_at: null,
        })
        .eq('id', id)
        .eq('status', 'draft');
    } catch (err) {
      console.error('[DRAFTS] touchDraft failed', { id, err });
    }
  })();
}
