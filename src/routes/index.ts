import { Router } from 'express';
import healthRouter from './health.routes';
import landingRouter from './landing.routes';
import adminRouter from './admin.routes';
import userRouter from './user.routes';
import paymentRouter from './payment.routes';
import siteRouter from './site.routes';
import seoRouter from './seo.routes';
import publicAuditRouter from './publicAudit.routes';
import ratingsRouter from './ratings.routes';
import teamRouter from './team.routes';
import meRouter from './me.routes';

const router = Router();

router.use('/health', healthRouter);
router.use('/landing', landingRouter);
router.use('/admin', adminRouter);
router.use('/users', userRouter);
router.use('/payments', paymentRouter);
router.use('/site', siteRouter);
router.use('/seo', seoRouter);
router.use('/public', publicAuditRouter);
router.use('/ratings', ratingsRouter);
router.use('/team', teamRouter);
router.use('/me', meRouter);

export default router;
