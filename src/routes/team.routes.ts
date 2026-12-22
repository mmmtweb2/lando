// Team access (README part 154). Every route here is for the signed-in person's OWN account: none is on the
// member allow-list (middleware/actingAccount.ts), so a request carrying the shared-account header is refused
// by requireAuth, and the owner side also carries requireAccountOwner explicitly.
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware';
import { requireAccountOwner } from '../middleware/actingAccount';
import { rateLimit } from '../middleware/rateLimit';
import { deleteMember, getAccounts, getMembers, postAccept, postMember, postPreview, putNotify } from '../controllers/team.controller';

const router = Router();

const teamLimiter = rateLimit({ windowMs: 60 * 1000, max: 30, message: 'יותר מדי בקשות. נסו שוב בעוד דקה.' });
// Each invite sends an email: a tight hourly budget per account.
const inviteLimiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 15, message: 'שלחתם הרבה הזמנות בזמן קצר. נסו שוב בעוד שעה.', key: (req) => `team-invite:${req.authEmail ?? req.ip}` });
// Tokens are 256-bit random, but guessing is still not free.
const tokenLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, message: 'יותר מדי ניסיונות. נסו שוב בעוד כמה דקות.' });

router.get('/members', teamLimiter, requireAuth, requireAccountOwner, getMembers);
router.post('/members', teamLimiter, requireAuth, requireAccountOwner, inviteLimiter, postMember);
router.delete('/members/:id', teamLimiter, requireAuth, requireAccountOwner, deleteMember);
router.post('/invite/preview', tokenLimiter, requireAuth, postPreview);
router.post('/invite/accept', tokenLimiter, requireAuth, postAccept);
router.get('/accounts', teamLimiter, requireAuth, getAccounts);
// README part 175 (GX-17): the member chooses, for themselves, to get that account's emails too.
router.put('/accounts/:owner/notify', teamLimiter, requireAuth, putNotify);

export default router;
