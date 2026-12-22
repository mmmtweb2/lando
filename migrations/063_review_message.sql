-- 063: the owner's own wording for the review-request message (README part 172).
-- One fixed text per business, next to the business's list of services (migration 037). NULL = our
-- default text. The text keeps its tokens ({קישור}, {שם העסק}, {שם הלקוח}); the dashboard fills them in
-- when the message is sent. The server checks the text before saving (src/shared/reviewTemplate.ts):
-- at most 500 characters, no other links, no incentive and no "only happy customers" wording.
--
-- Security: the table already has RLS ENABLE + FORCE with zero policies (backend service role only);
-- repeated here so the migration is safe on its own. Safe to re-run; no existing rows change.
-- The code works before this runs: the editor says saving is not switched on yet, and the default text is used.

CREATE TABLE IF NOT EXISTS seo_business_services (
  business_id UUID        PRIMARY KEY REFERENCES seo_businesses(id) ON DELETE CASCADE,
  services    JSONB       NOT NULL DEFAULT '[]'::jsonb,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE seo_business_services ADD COLUMN IF NOT EXISTS review_message TEXT;
ALTER TABLE seo_business_services DROP CONSTRAINT IF EXISTS seo_business_services_review_message_len;
ALTER TABLE seo_business_services ADD CONSTRAINT seo_business_services_review_message_len
  CHECK (review_message IS NULL OR char_length(review_message) BETWEEN 1 AND 600);

ALTER TABLE seo_business_services ENABLE ROW LEVEL SECURITY;
ALTER TABLE seo_business_services FORCE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
