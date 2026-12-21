-- 064: the service breakdown cache per business (README part 173).
--
-- One row per account:
--   facts_hash   sha256 (32 hex) of the facts the breakdown was made from (category, services, description,
--                notes). Another hash = the facts changed = the breakdown is made again on the next read.
--   breakdown    { version, field, mainTopic, umbrellas, offered: [{ key, name, parent, evidence, source,
--                described }], candidates: [{ key, name }], via }. Derived from the owner's own card only.
--   dismissed    [candidate key]: "לא אצלנו" answers, kept across fact changes so they are not asked again.
--
-- Security: RLS ENABLE + FORCE, zero policies (backend service role only). Safe to re-run; no rows change.
-- The code works before this runs: the breakdown is kept in memory only and "לא אצלנו" is not remembered.

CREATE TABLE IF NOT EXISTS service_breakdowns (
  owner_email  TEXT        PRIMARY KEY REFERENCES user_profiles(email) ON DELETE CASCADE ON UPDATE CASCADE,
  facts_hash   TEXT        NOT NULL,
  breakdown    JSONB       NOT NULL DEFAULT '{}'::jsonb,
  dismissed    JSONB       NOT NULL DEFAULT '[]'::jsonb,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE service_breakdowns ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_breakdowns FORCE ROW LEVEL SECURITY;

-- PostgREST caches the table list; ask it to reload so the table is usable right away.
NOTIFY pgrst, 'reload schema';
