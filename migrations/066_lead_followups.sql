-- 066: "חזרתי ללקוח" on an inquiry (README part 174, dashboard v4 stage 1).
--
-- One row per inquiry the owner marked as handled. An inquiry is one of three sources, so the row names its
-- source instead of adding a column to each table:
--   lead_kind = 'form'   → leads.id          (a contact-form inquiry on a Pagey page)
--   lead_kind = 'event'  → lead_events.id    (a WhatsApp / call / email click, on a Pagey page or on the
--                                             customer's own site through the tracking snippet)
-- owner_email is the account (team access: the owner's email, never the member's), so the dashboard reads one
-- account's marks with one query. Deleting the account removes its marks (FK cascade). An inquiry that is
-- deleted later (a draft page cleaned up after 37 days) leaves a harmless orphan row: nothing reads it alone.
--
-- Security: RLS ENABLE + FORCE, zero policies (backend service role only). Safe to re-run; no rows change.
-- The code works before this runs: the list shows without the marks, and "חזרתי ללקוח" answers with a clear
-- error instead of pretending to save.

CREATE TABLE IF NOT EXISTS lead_followups (
  owner_email   TEXT        NOT NULL REFERENCES user_profiles(email) ON DELETE CASCADE ON UPDATE CASCADE,
  lead_kind     TEXT        NOT NULL CHECK (lead_kind IN ('form', 'event')),
  lead_id       UUID        NOT NULL,
  contacted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- who pressed it (the owner, or a team member working in the owner's account)
  marked_by     TEXT,
  PRIMARY KEY (owner_email, lead_kind, lead_id)
);

CREATE INDEX IF NOT EXISTS idx_lead_followups_owner ON lead_followups (owner_email, contacted_at DESC);

ALTER TABLE lead_followups ENABLE ROW LEVEL SECURITY;
ALTER TABLE lead_followups FORCE ROW LEVEL SECURITY;

-- PostgREST caches the table list; ask it to reload so the table is usable right away.
NOTIFY pgrst, 'reload schema';
