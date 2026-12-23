-- 069: how replies to Google reviews are signed and worded, per business (README part 184).
-- A one-woman studio got replies signed "צוות <business>". Now:
--   reply_signature           the owner's signature (1-40 characters). NULL = the business's name.
--   reply_voice               the owner's choice: 'solo' (one person) | 'team'. NULL = not chosen (the inferred style is used).
--   reply_voice_inferred      what Pagey inferred from the name and category ('solo' | 'team'); never overrides reply_voice.
--   reply_formality_inferred  'personal' (warm, short) | 'formal' (polite, fuller).
--   reply_inferred_at         when it was inferred (once per business).
-- review_reply_drafts.signature_fixed_at: when POST /api/admin/reviews/fix-signatures replaced the sign-off on Google.
--
-- Security: both tables already have RLS ENABLE + FORCE with zero policies (backend service role only);
-- repeated here so the migration is safe on its own. Safe to re-run; no existing rows change.
-- The code works before this runs: the word-list guess is used, nothing is saved, and the setting says saving is not on yet.

ALTER TABLE seo_businesses ADD COLUMN IF NOT EXISTS reply_signature          TEXT;
ALTER TABLE seo_businesses ADD COLUMN IF NOT EXISTS reply_voice              TEXT;
ALTER TABLE seo_businesses ADD COLUMN IF NOT EXISTS reply_voice_inferred     TEXT;
ALTER TABLE seo_businesses ADD COLUMN IF NOT EXISTS reply_formality_inferred TEXT;
ALTER TABLE seo_businesses ADD COLUMN IF NOT EXISTS reply_inferred_at        TIMESTAMPTZ;

ALTER TABLE seo_businesses DROP CONSTRAINT IF EXISTS seo_businesses_reply_signature_len;
ALTER TABLE seo_businesses ADD CONSTRAINT seo_businesses_reply_signature_len
  CHECK (reply_signature IS NULL OR char_length(reply_signature) BETWEEN 1 AND 40);
ALTER TABLE seo_businesses DROP CONSTRAINT IF EXISTS seo_businesses_reply_voice_check;
ALTER TABLE seo_businesses ADD CONSTRAINT seo_businesses_reply_voice_check
  CHECK (reply_voice IS NULL OR reply_voice IN ('solo', 'team'));
ALTER TABLE seo_businesses DROP CONSTRAINT IF EXISTS seo_businesses_reply_voice_inferred_check;
ALTER TABLE seo_businesses ADD CONSTRAINT seo_businesses_reply_voice_inferred_check
  CHECK (reply_voice_inferred IS NULL OR reply_voice_inferred IN ('solo', 'team'));
ALTER TABLE seo_businesses DROP CONSTRAINT IF EXISTS seo_businesses_reply_formality_inferred_check;
ALTER TABLE seo_businesses ADD CONSTRAINT seo_businesses_reply_formality_inferred_check
  CHECK (reply_formality_inferred IS NULL OR reply_formality_inferred IN ('personal', 'formal'));

ALTER TABLE review_reply_drafts ADD COLUMN IF NOT EXISTS signature_fixed_at TIMESTAMPTZ;

ALTER TABLE seo_businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE seo_businesses FORCE ROW LEVEL SECURITY;
ALTER TABLE review_reply_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE review_reply_drafts FORCE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
