-- 061: additional ("secondary") Google categories for Pagey SEO subscribers (README part 169).
--
-- One row per account. Two jobs:
--   1. A 7-day cache of the competitor lookup (one Places Text Search per business per week). Only our
--      own derived counts are kept ({ total, counts: { "categories/gcid:x": n } }), never Places content.
--      Also the Hebrew names Google gave for the category ids (categories:batchGet).
--   2. Which additional categories WE added after the owner approved them (`added`), so the owner can
--      remove exactly those, and which ones the owner removed (`removed`), so they are not suggested again.
--
--   location_name      the listing the cache was made for ("locations/…"); another listing = no cache
--   primary_category   the primary category the cache was made for; it changed = no cache
--   competitors        { total: int, counts: { gcid: int } } or NULL (lookup not made / failed)
--   names              { gcid: Hebrew display name }
--   fetched_at         when the competitor lookup ran (cache is fresh for 7 days)
--   added              [{ name, at }]  categories we wrote to Google after the owner approved each one
--   removed            [name]          categories the owner removed after we added them
--
-- The primary category is never written by Pagey. Security: RLS ENABLE + FORCE, zero policies (backend
-- service role only). Safe to re-run; no rows change. The code works before this runs: the card in
-- "הכרטיס בגוגל" stays hidden.

CREATE TABLE IF NOT EXISTS gbp_category_suggestions (
  owner_email      TEXT        PRIMARY KEY REFERENCES user_profiles(email) ON DELETE CASCADE ON UPDATE CASCADE,
  location_name    TEXT,
  primary_category TEXT,
  competitors      JSONB,
  names            JSONB       NOT NULL DEFAULT '{}'::jsonb,
  fetched_at       TIMESTAMPTZ,
  added            JSONB       NOT NULL DEFAULT '[]'::jsonb,
  removed          JSONB       NOT NULL DEFAULT '[]'::jsonb,
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE gbp_category_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE gbp_category_suggestions FORCE ROW LEVEL SECURITY;

-- PostgREST caches the table list; ask it to reload so the table is usable right away.
NOTIFY pgrst, 'reload schema';
