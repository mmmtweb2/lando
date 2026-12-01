-- 058: team access (README part 154). An account owner shares the business dashboard and page editing
-- with up to 5 other people ("editor"). Billing, account deletion, member management, coupons and the
-- Google connect/disconnect stay with the owner (src/middleware/actingAccount.ts).
--
--   account_members  one row per invite. pending -> active (the invitee accepted with the SAME email)
--                    -> revoked (the owner removed access; immediate). The invite token is stored only as a
--                    SHA-256 hash, is valid 7 days from invited_at, and is cleared when used or revoked.
--   account_audit    who actually did what when a member acts inside an owner's account (page edits,
--                    automation settings, every other change a member makes), plus invite/accept/revoke.
--
-- Deleting the owner's profile removes their members and audit rows (FK cascade). A deleted member's rows
-- are removed by the account deletion code (member_email is not a foreign key: an invitee may not have
-- an account yet).
-- Security: RLS ENABLE + FORCE with zero policies on both tables (backend service role only).
-- Safe to re-run; no existing rows are changed.

CREATE TABLE IF NOT EXISTS account_members (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_email       TEXT        NOT NULL REFERENCES user_profiles(email) ON DELETE CASCADE ON UPDATE CASCADE,
  member_email      TEXT        NOT NULL,
  role              TEXT        NOT NULL DEFAULT 'editor',
  status            TEXT        NOT NULL DEFAULT 'pending',
  invite_token_hash TEXT,
  invited_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  accepted_at       TIMESTAMPTZ,
  revoked_at        TIMESTAMPTZ
);

ALTER TABLE account_members DROP CONSTRAINT IF EXISTS account_members_role_check;
ALTER TABLE account_members ADD CONSTRAINT account_members_role_check CHECK (role IN ('editor'));
ALTER TABLE account_members DROP CONSTRAINT IF EXISTS account_members_status_check;
ALTER TABLE account_members ADD CONSTRAINT account_members_status_check CHECK (status IN ('pending', 'active', 'revoked'));
ALTER TABLE account_members DROP CONSTRAINT IF EXISTS account_members_email_lower_check;
ALTER TABLE account_members ADD CONSTRAINT account_members_email_lower_check
  CHECK (member_email = lower(member_email) AND member_email <> '' AND member_email <> lower(owner_email));

-- One live invite/membership per (owner, member); a revoked row does not block a new invite.
CREATE UNIQUE INDEX IF NOT EXISTS uq_account_members_live
  ON account_members (owner_email, member_email) WHERE status <> 'revoked';
CREATE UNIQUE INDEX IF NOT EXISTS uq_account_members_token
  ON account_members (invite_token_hash) WHERE invite_token_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_account_members_member ON account_members (member_email, status);

-- At most 5 live (pending or active) members per owner. The server checks first and answers in Hebrew;
-- this is the backstop against two invites sent at the same moment.
CREATE OR REPLACE FUNCTION account_members_limit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status <> 'revoked' AND (
    SELECT count(*) FROM account_members
     WHERE owner_email = NEW.owner_email AND status <> 'revoked' AND id <> NEW.id
  ) >= 5 THEN
    RAISE EXCEPTION 'account_members_limit' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_account_members_limit ON account_members;
CREATE TRIGGER trg_account_members_limit BEFORE INSERT ON account_members
  FOR EACH ROW EXECUTE FUNCTION account_members_limit();

ALTER TABLE account_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_members FORCE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS account_audit (
  id            BIGSERIAL   PRIMARY KEY,
  account_email TEXT        NOT NULL REFERENCES user_profiles(email) ON DELETE CASCADE ON UPDATE CASCADE,
  actor_email   TEXT        NOT NULL,
  action        TEXT        NOT NULL,
  target        TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_account_audit_account_time ON account_audit (account_email, created_at DESC);
ALTER TABLE account_audit ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_audit FORCE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
