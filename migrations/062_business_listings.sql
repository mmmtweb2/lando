-- 062: "רישום העסק במקומות נוספים" (README part 170). The owner (or Moshe, as a service) lists the business
-- in other directories (Waze, Apple Maps, Bing Places, Facebook, B144, דפי זהב) with the same details as in
-- Google. Nothing is automated: these tables only remember what was done, and the change reminder.
--
--   business_listings         one row per (account, directory): לא נרשם / נשלח / פעיל and the listing's
--                             URL. The directory ids live in src/config/listingsDirectories.ts (not a CHECK,
--                             so a new directory needs no migration). No row = לא נרשם.
--   business_listings_notice  one row per account: which details changed (name/phone/address/hours/website)
--                             while some directory was נשלח/פעיל. Shown on the dashboard until dismissed.
--                             emailed_at / emailed_key keep the reminder email to one per change (and at
--                             most one a day).
--
-- Security: RLS ENABLE + FORCE, zero policies on both tables (backend service role only).
-- Safe to re-run; no existing rows change. The code works before this runs: the listings screen says the
-- part is not switched on yet, and no reminder is sent.

CREATE TABLE IF NOT EXISTS business_listings (
  owner_email  TEXT        NOT NULL REFERENCES user_profiles(email) ON DELETE CASCADE ON UPDATE CASCADE,
  directory    TEXT        NOT NULL,
  status       TEXT        NOT NULL DEFAULT 'none',
  listing_url  TEXT,
  updated_by   TEXT,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_email, directory)
);
ALTER TABLE business_listings DROP CONSTRAINT IF EXISTS business_listings_status_check;
ALTER TABLE business_listings ADD CONSTRAINT business_listings_status_check CHECK (status IN ('none', 'sent', 'active'));
ALTER TABLE business_listings DROP CONSTRAINT IF EXISTS business_listings_directory_check;
ALTER TABLE business_listings ADD CONSTRAINT business_listings_directory_check CHECK (directory ~ '^[a-z0-9_]{2,40}$');
ALTER TABLE business_listings DROP CONSTRAINT IF EXISTS business_listings_url_check;
ALTER TABLE business_listings ADD CONSTRAINT business_listings_url_check CHECK (listing_url IS NULL OR (length(listing_url) <= 500 AND listing_url ~* '^https?://'));
ALTER TABLE business_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_listings FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS business_listings_notice (
  owner_email  TEXT        PRIMARY KEY REFERENCES user_profiles(email) ON DELETE CASCADE ON UPDATE CASCADE,
  fields       TEXT[]      NOT NULL DEFAULT '{}',
  changed_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  dismissed_at TIMESTAMPTZ,
  emailed_at   TIMESTAMPTZ,
  emailed_key  TEXT
);
ALTER TABLE business_listings_notice ENABLE ROW LEVEL SECURITY;
ALTER TABLE business_listings_notice FORCE ROW LEVEL SECURITY;
