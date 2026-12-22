// env.ts must be the first import so dotenv.config() runs before any other
// module reads process.env at initialization time.
import './env';

import app from './app';
import { supabase } from './config/supabase';
import { startRenewalSweep } from './services/renewal.service';
import { startSubscriptionSweep } from './services/seoSubscription.service';
import { startDigestSweep } from './services/digest.service';
import { startSetupReminderSweep } from './services/setupReminder.service';
import { startReviewAlertSweep } from './services/reviewAlerts.service';
import { startPostsSweep } from './services/gbpPosts.service';
import { startReplySweep } from './services/autoReplies.service';
import { startQueueSweep } from './services/reviewCatchup.service';
import { startHealthAlertSweep } from './services/adminHealth.service';
import { warnIfAuditSaltMissing } from './services/auditLeads.service';
import { startAuditLeadPurge } from './services/auditLeads.service';
import { startProfileSweep } from './services/gbpSync.service';
import { startAccountNoticesSweep } from './services/accountNotices';
import { warnIfGbpAllowList } from './config/gbp';

const PORT = process.env.PORT ?? 3000;

async function start() {
  warnIfAuditSaltMissing();
  warnIfGbpAllowList();
  app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  const { error } = await supabase.from('landing_pages').select('*', { count: 'exact', head: true });
  if (error) {
    console.warn('DB warning:', error.message);
  } else {
    console.log('Database connection established');
  }

  // Annual page-renewal lifecycle: reminder emails, freeze after the grace
  // period, hard delete after the frozen-retention window. There is no cron in
  // this deployment, so the sweep is an interval owned by the web process —
  // see src/services/renewal.service.ts for why 6h and why that is safe.
  startRenewalSweep();
  // Monthly SEO subscription housekeeping (period ends, grace window). No-op without migration 030.
  startSubscriptionSweep();
  // Monthly summary email to customers. No-op unless MONTHLY_DIGEST_ENABLED=true (+ DIGEST_SECRET).
  startDigestSweep();
  // One reminder email to a customer who stopped mid-setup. No-op unless SETUP_REMINDER_ENABLED=true (+ DIGEST_SECRET).
  startSetupReminderSweep();
  startReviewAlertSweep();
  // The automatic product: weekly Google posts and replies to reviews. No-op unless AUTOPILOT_ENABLED=true.
  startPostsSweep();
  startReplySweep();
  startQueueSweep();
  startHealthAlertSweep();
  // Weekly re-read of each connected Google listing (docs/gbp-sync-spec.md). No-op unless AUTOPILOT_ENABLED=true.
  startProfileSweep();
  // Service emails about the account (README part 175): the product ends in 7 days / ended, approve again after coming back.
  startAccountNoticesSweep();
  // Free-check leads are kept for 30 days (privacy policy).
  startAuditLeadPurge();
}

start().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
