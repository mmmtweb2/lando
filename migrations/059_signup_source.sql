-- 059: marketing funnel source + owner failure alerts (README part 161).
--
--   user_profiles.signup_source  first-touch source of the account (utm_source of the first visit, "referral"
--                                for a ?ref= link, the referring site, or "direct"). Written once, by the
--                                server, right after sign-up (POST /api/users/auth). NULL = unknown (accounts
--                                from before this migration). The admin funnel shows NULL as "לא ידוע".
--   admin_alerts                 one row per alert sent to the owner when something failed for a customer
--                                (post not published, review reply failed, Google disconnected, payment /
--                                renewal problem, page publish failed, server error spike). Also the dedupe
--                                memory across restarts: one alert per (customer, kind) per 24 hours.
--
-- Security: RLS ENABLE + FORCE with zero policies (backend service role only). Safe to re-run; no existing
-- rows are changed. The code works before this runs (source = "לא ידוע", alerts deduped in memory only).

ALTER TABLE user_profiles ADD COLUMN IF NOT EXISTS signup_source TEXT;
ALTER TABLE user_profiles DROP CONSTRAINT IF EXISTS user_profiles_signup_source_check;
ALTER TABLE user_profiles ADD CONSTRAINT user_profiles_signup_source_check
  CHECK (signup_source IS NULL OR char_length(signup_source) BETWEEN 1 AND 60);

CREATE TABLE IF NOT EXISTS admin_alerts (
  id          BIGSERIAL   PRIMARY KEY,
  kind        TEXT        NOT NULL,
  customer    TEXT        NOT NULL,
  dedupe_key  TEXT        NOT NULL,
  summary     TEXT        NOT NULL,
  detail      TEXT,
  emailed     BOOLEAN     NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_alerts_key_time ON admin_alerts (dedupe_key, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_alerts_time ON admin_alerts (created_at DESC);
ALTER TABLE admin_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_alerts FORCE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
