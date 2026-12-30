// The home's value panel and the Pagey task card's state (README part 187). Both act on the ACCOUNT
// (req.authEmail), so a team member sees and changes the owner's home (EDITOR_ROUTES, middleware/actingAccount.ts).
import type { Request, Response } from 'express';
import { valueSummary } from '../services/valueSummary.service';
import { TaskStateError, getTasks, setTask, signalReviewLink } from '../services/taskState.service';

const needAuth = (res: Response) => res.status(401).json({ error: 'נדרשת התחברות.' });

/** GET /api/me/value-summary — the last 30 days: site + Google, exactly as defined in services/valueSummary.ts. */
export async function getValueSummary(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { needAuth(res); return; }
  try {
    res.set('Cache-Control', 'private, no-store');
    res.json(await valueSummary(email));
  } catch (e) {
    console.error('[VALUE] summary failed:', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
    res.status(500).json({ error: 'לא הצלחנו לחשב את המספרים כרגע.' });
  }
}

function taskFail(res: Response, e: unknown): void {
  if (e instanceof TaskStateError) {
    if (e.code === 'bad_request') { res.status(400).json({ error: 'בקשה לא תקינה.', code: 'bad_request' }); return; }
    if (e.code === 'not_migrated') { res.status(503).json({ error: 'האפשרות הזו עוד לא פתוחה. נסו שוב מאוחר יותר.', code: 'not_migrated' }); return; }
  }
  console.error('[TASKS]', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
  res.status(500).json({ error: 'השמירה נכשלה. נסו שוב.' });
}

/** GET /api/me/tasks */
export async function getTaskState(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { needAuth(res); return; }
  try { res.json(await getTasks(email)); } catch (e) { taskFail(res, e); }
}

/** PUT /api/me/tasks/:key {action: 'done' | 'snooze' | 'clear', sig?} */
export async function putTaskState(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { needAuth(res); return; }
  const b = (req.body ?? {}) as { action?: unknown; sig?: unknown };
  try { res.json({ ok: true, task: await setTask(email, req.actorEmail ?? email, req.params.key, b.action, b.sig) }); } catch (e) { taskFail(res, e); }
}

/** POST /api/me/tasks/:key/signal {via} — send_review_link only: the link was copied / sent / shown / printed. */
export async function postTaskSignal(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { needAuth(res); return; }
  try { res.json({ ok: true, at: await signalReviewLink(email, req.actorEmail ?? email, req.params.key, (req.body ?? {}).via) }); } catch (e) { taskFail(res, e); }
}
