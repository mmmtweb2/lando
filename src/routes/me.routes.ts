// The signed-in person's own settings (README part 175). Not on the team allow-list (middleware/actingAccount.ts):
// a request made inside someone else's account is refused, so a member never changes the owner's emails.
// Exceptions, on purpose (EDITOR_ROUTES): /status, and the home's /value-summary and /tasks (README part 187).
import express, { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware';
import { rateLimit } from '../middleware/rateLimit';
import { getEmailPrefs, getMyStatus, putEmailPrefs, unsubscribeTypeApply, unsubscribeTypePage } from '../controllers/emailPrefs.controller';
import { getTaskState, getValueSummary, postTaskSignal, putTaskState } from '../controllers/meHome.controller';

const router = Router();

const prefsLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, message: 'יותר מדי בקשות. נסו שוב בעוד דקה.' });
router.get('/email-prefs', prefsLimiter, requireAuth, getEmailPrefs);
router.put('/email-prefs', prefsLimiter, requireAuth, putEmailPrefs);
router.get('/status', prefsLimiter, requireAuth, getMyStatus);

// README part 187: the home's value panel and the task card's "בוצע" / "תזכירו לי בעוד שבוע". The account's, not the
// person's: they are member routes (EDITOR_ROUTES), with the account header like /status.
const homeLimiter = rateLimit({ windowMs: 60 * 1000, max: 40, message: 'יותר מדי בקשות. נסו שוב בעוד דקה.' });
router.get('/value-summary', homeLimiter, requireAuth, getValueSummary);
router.get('/tasks', homeLimiter, requireAuth, getTaskState);
router.put('/tasks/:key', homeLimiter, requireAuth, putTaskState);
router.post('/tasks/:key/signal', homeLimiter, requireAuth, postTaskSignal);

// The link at the bottom of every customer email: public by nature (a signed token, no login). GET only shows buttons.
const unsubLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, message: 'יותר מדי בקשות.' });
router.get('/email-prefs/unsubscribe', unsubLimiter, unsubscribeTypePage);
router.post('/email-prefs/unsubscribe', unsubLimiter, express.urlencoded({ extended: false, limit: '2kb' }), unsubscribeTypeApply);

export default router;
