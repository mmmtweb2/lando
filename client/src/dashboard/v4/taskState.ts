// The Pagey task card's "בוצע" and "תזכירו לי בעוד שבוע" (README part 187, migration 070). Pure: no React, so
// scripts/test-task-state.ts checks every rule. The server only stores the clicks; WHEN a task comes back is here.
//
//   send_review_link   a recurring nudge. Shows only when, in the last 14 days, no review request was sent to a
//                      customer, the review link was not copied / sent in WhatsApp / shown as a code / printed as a
//                      sign, and no new review arrived on Google. "בוצע" hides it for 30 days.
//   reply_inquiry      "בוצע" hides it until an inquiry arrives AFTER the click (a new one shows again).
//   approve_replies    "בוצע" hides it while the number of replies waiting is the same as when it was clicked.
//   approve_post       "בוצע" hides it while the same post waits.
//   publish_draft,
//   create_page        "בוצע" hides it for 30 days.
//   any of them        "תזכירו לי בעוד שבוע" hides it for 7 days (a new inquiry still shows at once).
//   reconnect, resume, finish_setup: no buttons. They are real blocks the system checks live, and disappear by
//   themselves once fixed; hiding them would hide a broken Google connection.

import type { NoteActionId } from '../pagey/note';

export const MARKABLE = ['send_review_link', 'reply_inquiry', 'approve_replies', 'approve_post', 'publish_draft', 'create_page'] as const;
export type TaskKey = (typeof MARKABLE)[number];
export const isMarkable = (id: NoteActionId | string): id is TaskKey => (MARKABLE as readonly string[]).includes(id);

export const DAY_MS = 86400e3;
export const REVIEW_QUIET_DAYS = 14;
export const DONE_RECUR_DAYS = 30;
export const SNOOZE_DAYS = 7;

export interface TaskEntry { doneAt: string | null; doneSig: string | null; snoozedUntil: string | null }
export interface ReviewLinkFacts { lastSharedAt: string | null; lastRequestAt: string | null; lastReviewAt: string | null }
export interface TasksState { ready: boolean; tasks: Partial<Record<TaskKey, TaskEntry>>; reviewLink: ReviewLinkFacts }

const t = (iso: string | null | undefined) => { if (!iso) return NaN; const v = new Date(iso).getTime(); return Number.isFinite(v) ? v : NaN; };

/** Is the review-link nudge due? Any request, link use or new review in the last 14 days = not due. */
export function reviewLinkDue(f: ReviewLinkFacts, now: Date = new Date()): boolean {
  const since = now.getTime() - REVIEW_QUIET_DAYS * DAY_MS;
  return ![f.lastSharedAt, f.lastRequestAt, f.lastReviewAt].some((x) => t(x) >= since);
}

/** What the task is about right now, so "בוצע" covers THIS instance only. */
export interface SigInput {
  /** the newest inquiry that is still new (ISO), if any */
  newestNewLead?: string | null;
  pendingReplies?: number | null;
  /** the post that waits for approval (its id or its date) */
  waitingPost?: string | null;
}
export function taskSig(id: TaskKey, s: SigInput): string | null {
  if (id === 'reply_inquiry') return s.newestNewLead ?? null;
  if (id === 'approve_replies') return s.pendingReplies == null ? null : String(s.pendingReplies);
  if (id === 'approve_post') return s.waitingPost ?? null;
  return null;
}

/** Is this task hidden by the owner's "בוצע" / "תזכירו לי בעוד שבוע"? `sig` = taskSig() now. */
export function taskHidden(id: TaskKey, e: TaskEntry | undefined, sig: string | null, now: Date = new Date()): boolean {
  if (!e) return false;
  const nowMs = now.getTime();
  const until = t(e.snoozedUntil);
  if (until > nowMs) {
    // an inquiry that arrived after "remind me" is news: it shows at once
    if (id === 'reply_inquiry' && t(sig) > until - SNOOZE_DAYS * DAY_MS) return false;
    return true;
  }
  const done = t(e.doneAt);
  if (!Number.isFinite(done)) return false;
  switch (id) {
    case 'reply_inquiry': return !(t(sig) > done);
    case 'approve_replies':
    case 'approve_post': return sig !== null && sig === e.doneSig;
    default: return nowMs - done < DONE_RECUR_DAYS * DAY_MS;
  }
}

/** The toast after a click: says honestly when the task comes back. */
export function markToast(id: TaskKey, action: 'done' | 'snooze'): string {
  if (action === 'snooze') return 'אזכיר לכם שוב בעוד שבוע.';
  if (id === 'reply_inquiry') return 'סימנתי. כשתגיע פנייה חדשה, אגיד לכם.';
  if (id === 'approve_replies') return 'סימנתי. כשתגיע תשובה חדשה לאישור, אגיד לכם.';
  if (id === 'approve_post') return 'סימנתי. כשהפוסט הבא יחכה לאישור, אגיד לכם.';
  if (id === 'send_review_link') return 'מעולה. אזכיר שוב בעוד חודש, אם לא תשלחו קישור לפני כן.';
  return 'סימנתי. אזכיר שוב בעוד חודש.';
}

/** The state after a click, before the server answers (optimistic). */
export function applyMark(s: TasksState, id: TaskKey, action: 'done' | 'snooze', sig: string | null, now: Date = new Date()): TasksState {
  const prev = s.tasks[id] ?? { doneAt: null, doneSig: null, snoozedUntil: null };
  const next: TaskEntry = action === 'done'
    ? { doneAt: now.toISOString(), doneSig: sig, snoozedUntil: null }
    : { ...prev, snoozedUntil: new Date(now.getTime() + SNOOZE_DAYS * DAY_MS).toISOString() };
  return { ...s, tasks: { ...s.tasks, [id]: next } };
}
