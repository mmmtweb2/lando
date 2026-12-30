// The home's Pagey task card: "בוצע" / "תזכירו לי בעוד שבוע" per account and task (README part 187, migration 070),
// and what the review-link task needs to know to stay quiet when the owner already asks for reviews.
// When each task comes back is decided in one pure place: client/src/dashboard/v4/taskState.ts.

import { supabase } from '../config/supabase';

export const TASK_KEYS = ['send_review_link', 'reply_inquiry', 'approve_replies', 'approve_post', 'publish_draft', 'create_page'] as const;
export type TaskKey = (typeof TASK_KEYS)[number];
export const SIGNAL_VIA = ['copy', 'whatsapp', 'qr', 'sign', 'share'] as const;
export type SignalVia = (typeof SIGNAL_VIA)[number];
export const SNOOZE_DAYS = 7;

export const isTaskKey = (v: unknown): v is TaskKey => typeof v === 'string' && (TASK_KEYS as readonly string[]).includes(v);
export const isSignalVia = (v: unknown): v is SignalVia => typeof v === 'string' && (SIGNAL_VIA as readonly string[]).includes(v);

export class TaskStateError extends Error {
  constructor(public readonly code: 'not_migrated' | 'bad_request' | 'db', message?: string) { super(message ?? code); }
}
const wrap = (e: { code?: string; message: string }) => (e.code === '42P01' ? new TaskStateError('not_migrated') : new TaskStateError('db', e.message));

export interface TaskView { doneAt: string | null; doneSig: string | null; snoozedUntil: string | null }
export interface TasksView {
  /** false = migration 070 not run yet: the card shows no buttons */
  ready: boolean;
  tasks: Partial<Record<TaskKey, TaskView>>;
  /** what the review-link task reads (null = none / unknown) */
  reviewLink: { lastSharedAt: string | null; lastRequestAt: string | null; lastReviewAt: string | null };
}

interface Row { task_key: string; done_at: string | null; done_sig: string | null; snoozed_until: string | null; signal_at: string | null }
const view = (r: Row): TaskView => ({ doneAt: r.done_at, doneSig: r.done_sig, snoozedUntil: r.snoozed_until });

async function latest(table: string, col: string, email: string): Promise<string | null> {
  try {
    const { data, error } = await supabase.from(table).select(col).eq('owner_email', email).not(col, 'is', null).order(col, { ascending: false }).limit(1);
    if (error) return null;
    const v = ((data ?? []) as unknown as Record<string, unknown>[])[0]?.[col];
    return typeof v === 'string' ? v : null;
  } catch { return null; }
}
const maxIso = (...xs: (string | null)[]) => xs.filter((x): x is string => !!x).sort().pop() ?? null;

export async function getTasks(email: string): Promise<TasksView> {
  const [rows, sent, followup, review] = await Promise.all([
    supabase.from('account_task_state').select('task_key, done_at, done_sig, snoozed_until, signal_at').eq('owner_email', email),
    latest('review_requests', 'sent_at', email),
    latest('review_requests', 'followup_sent_at', email),
    latest('review_reply_drafts', 'review_created_at', email),
  ]);
  let ready = true;
  const tasks: TasksView['tasks'] = {};
  let shared: string | null = null;
  if (rows.error) {
    if (wrap(rows.error).code !== 'not_migrated') throw wrap(rows.error);
    ready = false;
  } else {
    for (const r of (rows.data ?? []) as Row[]) {
      if (!isTaskKey(r.task_key)) continue;
      tasks[r.task_key] = view(r);
      if (r.task_key === 'send_review_link') shared = r.signal_at;
    }
  }
  return { ready, tasks, reviewLink: { lastSharedAt: shared, lastRequestAt: maxIso(sent, followup), lastReviewAt: review } };
}

/** "בוצע" (done + what it was about), "תזכירו לי בעוד שבוע" (snooze 7 days), or "clear" (undo). */
export async function setTask(email: string, actor: string, key: unknown, action: unknown, sig: unknown, now = new Date()): Promise<TaskView> {
  if (!isTaskKey(key)) throw new TaskStateError('bad_request');
  if (action !== 'done' && action !== 'snooze' && action !== 'clear') throw new TaskStateError('bad_request');
  if (sig !== undefined && sig !== null && (typeof sig !== 'string' || sig.length > 200)) throw new TaskStateError('bad_request');
  const patch = action === 'done'
    ? { done_at: now.toISOString(), done_sig: (sig as string | null | undefined) ?? null, snoozed_until: null }
    : action === 'snooze'
      ? { snoozed_until: new Date(now.getTime() + SNOOZE_DAYS * 86400_000).toISOString() }
      : { done_at: null, done_sig: null, snoozed_until: null };
  const { data, error } = await supabase.from('account_task_state')
    .upsert({ owner_email: email, task_key: key, ...patch, updated_by: actor, updated_at: now.toISOString() }, { onConflict: 'owner_email,task_key' })
    .select('task_key, done_at, done_sig, snoozed_until, signal_at').single();
  if (error) throw wrap(error);
  return view(data as Row);
}

/** The review link was used outside the named-customer requests (copied, WhatsApp, QR, the printable sign). */
export async function signalReviewLink(email: string, actor: string, key: unknown, via: unknown, now = new Date()): Promise<string> {
  if (key !== 'send_review_link' || !isSignalVia(via)) throw new TaskStateError('bad_request');
  const at = now.toISOString();
  const { error } = await supabase.from('account_task_state')
    .upsert({ owner_email: email, task_key: key, signal_at: at, signal_via: via, updated_by: actor, updated_at: at }, { onConflict: 'owner_email,task_key' });
  if (error) throw wrap(error);
  return at;
}
