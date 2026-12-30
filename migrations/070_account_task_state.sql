-- 070: the home's Pagey task card remembers "בוצע" and "תזכירו לי בעוד שבוע" per account and task (README part 187).
--
--   owner_email    the ACCOUNT (a team member's click is saved on the owner's account; updated_by keeps who)
--   task_key       the task's id (send_review_link, reply_inquiry, approve_replies, approve_post, publish_draft, create_page)
--   done_at        "בוצע": when. Each task decides when it comes back (client/src/dashboard/v4/taskState.ts)
--   done_sig       what the task was about when it was marked (e.g. the newest inquiry's time), so the same
--                  instance stays hidden and a NEW one shows again
--   snoozed_until  "תזכירו לי בעוד שבוע": hidden until then (the server sets now + 7 days)
--   signal_at      send_review_link only: the last time the review link was copied, sent in WhatsApp, shown as a
--   signal_via     QR or the printable sign was opened. Requests sent to a named customer are already in review_requests.
--
-- Security: RLS ENABLE + FORCE with zero policies (backend service role only), like every table here.
-- Re-runnable; nothing else changes. The code works before this runs: the buttons are simply not shown, and the
-- review-link task still uses the review requests and the new reviews it can see.

CREATE TABLE IF NOT EXISTS account_task_state (
  owner_email   TEXT        NOT NULL REFERENCES user_profiles(email) ON DELETE CASCADE ON UPDATE CASCADE,
  task_key      TEXT        NOT NULL,
  done_at       TIMESTAMPTZ,
  done_sig      TEXT,
  snoozed_until TIMESTAMPTZ,
  signal_at     TIMESTAMPTZ,
  signal_via    TEXT,
  updated_by    TEXT,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_email, task_key)
);

ALTER TABLE account_task_state DROP CONSTRAINT IF EXISTS account_task_state_key_check;
ALTER TABLE account_task_state ADD CONSTRAINT account_task_state_key_check
  CHECK (task_key IN ('send_review_link', 'reply_inquiry', 'approve_replies', 'approve_post', 'publish_draft', 'create_page'));
ALTER TABLE account_task_state DROP CONSTRAINT IF EXISTS account_task_state_sig_len;
ALTER TABLE account_task_state ADD CONSTRAINT account_task_state_sig_len CHECK (done_sig IS NULL OR char_length(done_sig) <= 200);
ALTER TABLE account_task_state DROP CONSTRAINT IF EXISTS account_task_state_via_check;
ALTER TABLE account_task_state ADD CONSTRAINT account_task_state_via_check
  CHECK (signal_via IS NULL OR signal_via IN ('copy', 'whatsapp', 'qr', 'sign', 'share'));

ALTER TABLE account_task_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_task_state FORCE ROW LEVEL SECURITY;

NOTIFY pgrst, 'reload schema';
