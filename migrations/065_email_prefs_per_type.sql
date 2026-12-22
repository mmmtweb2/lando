-- 065: one switch per kind of customer email, and team members who ask to get the account's emails
-- (README part 175, gaps GX-02 / GX-06 / GX-17).
--
-- seo_email_prefs (migration 036, 049) held two switches: monthly_digest, whose unsubscribe link promised
-- "סיכומים והתראות" and so stopped every alert too, and draft_reminders. Now every optional email has
-- its own column. The link at the bottom of an email turns off only its kind; work (drafts, posts,
-- replies) never depends on any of these.
--
--   review_waiting, gbp_disconnected, listings_reminder, setup_reminder
--       NULLABLE on purpose. NULL = "never chosen": the code then follows monthly_digest, exactly as
--       before this migration, so a customer who already clicked the old link keeps getting nothing.
--       No UPDATE is needed and re-running changes no row.
--   drafts_expiring
--       the warning 7 days before an unpublished site is deleted. New, default on. (It used to hide
--       behind draft_reminders; now a draft is never deleted without this warning being sent, unless
--       the owner turned THIS switch off, and the dashboard shows the date either way.)
--
--   subscription_ending
--       the emails 7 days before and on the day the subscription or the beta ends. New, default on.
--
--   account_members.notify_emails
--       an active team member who asked to get the account's lead and "waiting for you" emails too.
--       Default off; set by the member for themselves (PUT /api/team/accounts/:owner/notify).
--
-- Security unchanged: RLS ENABLE + FORCE, zero policies on both tables (backend service role only).
-- Re-runnable; no existing rows change. The code works before this runs (falls back to the old switch).

ALTER TABLE seo_email_prefs ADD COLUMN IF NOT EXISTS review_waiting    BOOLEAN;
ALTER TABLE seo_email_prefs ADD COLUMN IF NOT EXISTS gbp_disconnected  BOOLEAN;
ALTER TABLE seo_email_prefs ADD COLUMN IF NOT EXISTS listings_reminder BOOLEAN;
ALTER TABLE seo_email_prefs ADD COLUMN IF NOT EXISTS setup_reminder    BOOLEAN;
ALTER TABLE seo_email_prefs ADD COLUMN IF NOT EXISTS drafts_expiring   BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE seo_email_prefs ADD COLUMN IF NOT EXISTS subscription_ending BOOLEAN NOT NULL DEFAULT true;
-- 049 may not have run everywhere: the draft switch is read with the others.
ALTER TABLE seo_email_prefs ADD COLUMN IF NOT EXISTS draft_reminders   BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE seo_email_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE seo_email_prefs FORCE ROW LEVEL SECURITY;

ALTER TABLE account_members ADD COLUMN IF NOT EXISTS notify_emails BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE account_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_members FORCE ROW LEVEL SECURITY;

-- PostgREST caches the columns; ask it to reload so the new ones are usable right away.
NOTIFY pgrst, 'reload schema';
