-- 068: "הפסקה זמנית של Pagey" (README part 177, dashboard v4 stage 3).
--
-- One column: when the owner paused everything Pagey publishes by itself (the weekly post, the automatic thank-you
-- replies, the approved catch-up replies that go up gradually). NULL = not paused. Nothing is deleted while paused:
-- posts and reply drafts are still prepared and wait for the owner; the sweeps publish nothing until the owner
-- resumes. The owner's own explicit "פרסום עכשיו" still works (that is not automatic publishing).
--
-- Named 068 because a parallel stage may add 067. Safe to re-run; no rows change.
-- Security: RLS ENABLE + FORCE stays as in 048 (zero policies, backend service role only). Repeated here so the
-- table is locked even on a database where 048 ran before FORCE was added.
-- The code works before this runs: reading treats every account as not paused, and pausing answers
-- "האפשרות תיפתח בקרוב" instead of pretending it saved.

ALTER TABLE seo_automation ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ;

ALTER TABLE seo_automation ENABLE ROW LEVEL SECURITY;
ALTER TABLE seo_automation FORCE ROW LEVEL SECURITY;

-- PostgREST caches the columns; ask it to reload so the column is usable right away.
NOTIFY pgrst, 'reload schema';
