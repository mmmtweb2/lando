// ONE definition of a "new" inquiry, shared by the home's Pagey task, the home's inquiries card, the עוד row and
// the inquiries screen (README part 179). Pure: no React, so the note (pagey/note.ts) and the tests use it too.
//
// New = not marked "חזרתי ללקוח" (contacted_at empty) AND came in within the last 7 days. A click on the site's
// WhatsApp / phone button without contact details is an inquiry too, under the same rule (it can be marked
// "טופל"). Older unmarked inquiries stay in the list, but are no longer "new".

export const NEW_LEAD_MS = 7 * 24 * 3600e3;

export interface LeadLike { created_at: string; contacted_at?: string | null; phone?: string | null; email?: string | null }

/** came in within the last 7 days (the "השבוע" count) */
export function inLeadWeek(l: Pick<LeadLike, 'created_at'>, now: Date = new Date()): boolean {
  const t = new Date(l.created_at).getTime();
  return Number.isFinite(t) && t <= now.getTime() + 60e3 && now.getTime() - t < NEW_LEAD_MS;
}

/** within the last 7 days and not marked "חזרתי ללקוח" */
export function isNewLead(l: LeadLike, now: Date = new Date()): boolean {
  return !l.contacted_at && inLeadWeek(l, now);
}

/** a click event with no way back (no phone, no email): marked "טופל" instead of "חזרתי ללקוח" */
export function isAnonymousLead(l: LeadLike): boolean {
  return !l.phone && !l.email;
}

/** the counts every screen shows: inquiries this week, and the new ones among them */
export function leadCounts(leads: readonly LeadLike[] | null | undefined, now: Date = new Date()): { week: number; fresh: number } {
  let week = 0;
  let fresh = 0;
  for (const l of leads ?? []) {
    if (!inLeadWeek(l, now)) continue;
    week += 1;
    if (!l.contacted_at) fresh += 1;
  }
  return { week, fresh };
}
