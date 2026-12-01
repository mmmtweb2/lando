import express, { Router } from 'express';
import { authUser, purchaseCredits, getCredits, getPlan, deleteAccount } from '../controllers/user.controller';
import { rateLimit } from '../middleware/rateLimit';
import { requireAuth } from '../middleware/auth.middleware';
import { requireAccountOwner } from '../middleware/actingAccount';
import { draftUnsubscribeApply, draftUnsubscribePage } from '../controllers/digest.controller';

const router = Router();

// Payment/checkout endpoint — cap attempts per client.
const purchaseLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 20,
  message: 'יותר מדי ניסיונות רכישה. נסו שוב מאוחר יותר.',
});

router.post('/auth', requireAuth, authUser);
router.get('/credits', requireAuth, requireAccountOwner, getCredits);
router.get('/plan', requireAuth, requireAccountOwner, getPlan);
router.post('/credits/purchase', purchaseLimiter, requireAuth, requireAccountOwner, purchaseCredits);
// Owner-only (team access, README part 154): a member can never reach billing or delete an account.
router.delete('/me', requireAuth, requireAccountOwner, deleteAccount);

// One-click unsubscribe from draft reminder emails. Public by nature (a signed token, no login).
const unsubLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, message: 'יותר מדי בקשות.' });
router.get('/email/drafts/unsubscribe', unsubLimiter, draftUnsubscribePage);
router.post('/email/drafts/unsubscribe', unsubLimiter, express.urlencoded({ extended: false, limit: '2kb' }), draftUnsubscribeApply);

export default router;
