// README part 187: the home's value panel (GET /api/me/value-summary) and the task card's state (GET/PUT
// /api/me/tasks). The preview (?preview=ongoing) answers from memory and saves nothing.
import { useCallback, useEffect, useRef, useState } from 'react';
import { authFetch } from '../../lib/api';
import { sampleValue, type ValueSummary } from './value';
import { applyMark, type TaskKey, type TasksState } from './taskState';

const flag = (name: string) => { try { return new URLSearchParams(window.location.search).get(name); } catch { return null; } };

export type ValueState = { status: 'loading' } | { status: 'error' } | { status: 'ok'; data: ValueSummary };

export function useValueSummary(preview: boolean): { value: ValueState; reload: () => void } {
  const [value, setValue] = useState<ValueState>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    if (preview) { setValue({ status: 'ok', data: sampleValue(flag('value')) }); return () => { live = false; }; }
    setValue({ status: 'loading' });
    authFetch('/api/me/value-summary').then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const b = await r.json() as ValueSummary;
      if (live) setValue(b && typeof b.total === 'number' ? { status: 'ok', data: b } : { status: 'error' });
    }).catch(() => { if (live) setValue({ status: 'error' }); });
    return () => { live = false; };
  }, [preview, tick]);
  return { value, reload: useCallback(() => setTick((t) => t + 1), []) };
}

const EMPTY: TasksState = { ready: false, tasks: {}, reviewLink: { lastSharedAt: null, lastRequestAt: null, lastReviewAt: null } };

/** null = still loading or failed (then the card falls back to the older rules and shows no buttons). */
export function useTaskState(preview: boolean): {
  tasks: TasksState | null;
  mark: (id: TaskKey, action: 'done' | 'snooze', sig: string | null) => Promise<string | null>;
} {
  const [tasks, setTasksRaw] = useState<TasksState | null>(null);
  const cur = useRef<TasksState | null>(null);
  const setTasks = useCallback((v: TasksState | null) => { cur.current = v; setTasksRaw(v); }, []);
  useEffect(() => {
    let live = true;
    if (preview) { setTasks({ ...EMPTY, ready: true }); return () => { live = false; }; }
    authFetch('/api/me/tasks').then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const b = await r.json() as TasksState;
      if (live) setTasks({ ...EMPTY, ...b, reviewLink: { ...EMPTY.reviewLink, ...(b.reviewLink ?? {}) } });
    }).catch(() => { if (live) setTasks(null); });
    return () => { live = false; };
  }, [preview, setTasks]);

  const mark = useCallback(async (id: TaskKey, action: 'done' | 'snooze', sig: string | null): Promise<string | null> => {
    const before = cur.current;
    if (before) setTasks(applyMark(before, id, action, sig));
    if (preview) return null;
    try {
      const r = await authFetch(`/api/me/tasks/${encodeURIComponent(id)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action, sig }),
      });
      if (r.ok) return null;
      const b = await r.json().catch(() => ({})) as { error?: string };
      setTasks(before);
      return b.error ?? 'השמירה נכשלה. נסו שוב.';
    } catch {
      setTasks(before);
      return 'השמירה נכשלה. בדקו את החיבור לאינטרנט ונסו שוב.';
    }
  }, [preview, setTasks]);
  return { tasks, mark };
}

/**
 * The review link was used (copied, WhatsApp, code, the printable sign): the review-link task stays quiet for 14
 * days. Fire and forget: a failure only means the reminder may show once more.
 */
export function noteReviewLinkUse(via: 'copy' | 'whatsapp' | 'qr' | 'sign' | 'share', fetcher: (u: string, i?: RequestInit) => Promise<Response> = authFetch): void {
  try {
    void fetcher('/api/me/tasks/send_review_link/signal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ via }) }).catch(() => undefined);
  } catch { /* never breaks the click */ }
}
