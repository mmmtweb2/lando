-- 060: catching up on old reviews (README part 164). A business that joined Pagey SEO can ask, once,
-- for replies to its unanswered Google reviews of the last 12 months. Every reply is a draft the owner
-- approves; approved replies wait in a queue and go up gradually (shared daily cap with the automatic
-- thank-yous, never at quiet times). Three columns on review_reply_drafts (migration 038), no new table:
--
--   catchup    the draft was made by the catch-up (approving it queues it instead of publishing at once)
--   bulk_ok    the draft may be approved together with others: 4-5 stars, Hebrew or stars only.
--              1-3 star and foreign-language drafts are always approved one by one.
--   queued_at  when the owner approved it; status 'queued' until it is published
--
-- The unique (owner_email, review_id) key from 038 keeps it idempotent: a review is handled once, ever.
-- Security: RLS ENABLE + FORCE, zero policies (backend service role only). Safe to re-run; no rows change.
-- The code works before this runs: the catch-up card stays hidden and the drafts list is as before.

ALTER TABLE review_reply_drafts ADD COLUMN IF NOT EXISTS catchup   BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE review_reply_drafts ADD COLUMN IF NOT EXISTS bulk_ok   BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE review_reply_drafts ADD COLUMN IF NOT EXISTS queued_at TIMESTAMPTZ;
ALTER TABLE review_reply_drafts DROP CONSTRAINT IF EXISTS review_reply_drafts_status_check;
ALTER TABLE review_reply_drafts ADD CONSTRAINT review_reply_drafts_status_check
  CHECK (status IN ('pending', 'queued', 'published', 'dismissed'));
CREATE INDEX IF NOT EXISTS idx_review_reply_drafts_queued ON review_reply_drafts (queued_at) WHERE status = 'queued';
ALTER TABLE review_reply_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_reply_drafts FORCE ROW LEVEL SECURITY;
