// Run: npx tsx scripts/test-setup-reminder.ts
// README part 175 (GX-09): the setup reminder follows the AUTOMATIC setup (connect → approve → site).
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'node:assert/strict';
import {
  CLAIM_PREFIX, STALL_MAX_MS, STALL_MIN_MS, buildReminder, isDue, reminderEnabled, stageOf, stepUrl, sweepReminders,
  type Mail, type Progress, type SweepDeps,
} from '../src/services/setupReminder.service';
import { verifyTypeUnsub } from '../src/services/emailPrefs';

(async () => {
  const now = new Date('2026-11-10T09:00:00Z');
  const ago = (ms: number) => new Date(now.getTime() - ms);
  const H = 3600_000;
  const base: Progress = { stage: 'approve', lastProgressAt: ago(72 * H), premium: false };

  // 1. the stage comes from the automatic setup's own facts
  const f = { connected: true, hasLocation: true, needsReconnect: false, approved: true, hasPage: true };
  assert.equal(stageOf({ ...f, connected: false, hasLocation: false }), 'connect', 'paid, not connected');
  assert.equal(stageOf({ ...f, hasLocation: false }), 'connect', 'connected, no business chosen');
  assert.equal(stageOf({ ...f, approved: false }), 'approve', 'connected, details not approved');
  assert.equal(stageOf({ ...f, hasPage: false }), 'site', 'approved, no website yet');
  assert.equal(stageOf(f), null, 'finished');
  assert.equal(stageOf({ ...f, needsReconnect: true, approved: false }), null, 'a broken connection gets the reconnect email instead');

  // 2. due only after 48h of silence, and not for old accounts (flag switched on late)
  assert.equal(isDue({ ...base, lastProgressAt: ago(47 * H) }, now), false);
  assert.equal(isDue({ ...base, lastProgressAt: ago(STALL_MIN_MS) }, now), true);
  assert.equal(isDue({ ...base, lastProgressAt: ago(STALL_MAX_MS) }, now), true);
  assert.equal(isDue({ ...base, lastProgressAt: ago(STALL_MAX_MS + H) }, now), false);
  assert.equal(isDue({ ...base, lastProgressAt: null }, now), false, 'unknown activity: never remind');
  assert.equal(isDue({ ...base, premium: true }, now), false, 'manual premium is handled personally');
  assert.equal(isDue({ ...base, stage: null }, now), false, 'finished setup');

  // 3. the email: the stage, minutes, deep link, its own unsubscribe link, plural, no promises
  const mail = buildReminder('approve', 'https://x.test/unsub?t=1');
  assert.match(mail.subject, /אישור פרטי העסק/);
  assert.match(mail.text, /3 דקות/);
  assert.ok(mail.text.includes(stepUrl('approve')) && stepUrl('approve').endsWith('/dashboard?area=home&step=approve'), 'deep link to the step');
  assert.match(mail.text, /unsub\?t=1/);
  assert.match(mail.html, /המשך ההקמה/);
  assert.match(mail.html, /בחירת המיילים שתקבלו/);
  assert.match(buildReminder('connect', null).text, /עוד לא מחובר/);
  assert.match(buildReminder('site', null).text, /האתר/);
  for (const m of [mail, buildReminder('connect', null), buildReminder('site', null)]) {
    for (const bad of ['מובטח', 'מבטיח', 'ראשון בגוגל', 'דירוג', 'שלך', 'לך ', 'דף נחיתה', 'GBP']) assert.ok(!m.text.includes(bad), bad);
  }

  // 4. the flag: off by default, needs DIGEST_SECRET too; mail needs the provider key
  delete process.env.SETUP_REMINDER_ENABLED; delete process.env.DIGEST_SECRET;
  assert.equal(reminderEnabled(), false);
  process.env.SETUP_REMINDER_ENABLED = 'true';
  assert.equal(reminderEnabled(), false, 'no secret, no unsubscribe link, no email');
  process.env.DIGEST_SECRET = 'test-secret'; process.env.RESEND_API_KEY = 're_fake';
  assert.equal(reminderEnabled(), true);

  // 5. sweep with fakes
  const claimed = new Set<string>(); const sent: Mail[] = []; let failNext = false;
  const accounts: Record<string, Progress> = {
    'due@x.co': base,
    'connect@x.co': { ...base, stage: 'connect' },
    'fresh@x.co': { ...base, lastProgressAt: ago(5 * H) },
    'premium@x.co': { ...base, premium: true },
    'old@x.co': { ...base, lastProgressAt: ago(30 * 24 * H) },
    'done@x.co': { ...base, stage: null },
  };
  const deps: SweepDeps = {
    recipients: async () => Object.keys(accounts),
    progress: async (e) => accounts[e],
    claims: {
      claim: async (e, k) => (claimed.has(`${e}|${k}`) ? false : (claimed.add(`${e}|${k}`), true)),
      release: async (e, k) => { claimed.delete(`${e}|${k}`); },
    },
    send: async (m) => { if (failNext) throw new Error('boom'); sent.push(m); },
  };
  let r = await sweepReminders(now, deps);
  assert.deepEqual(r, { sent: 2, skipped: 4, failed: 0 });
  assert.deepEqual(sent.map((m) => m.to), ['due@x.co', 'connect@x.co']);
  assert.equal(verifyTypeUnsub(new URL(sent[0].unsub!).searchParams.get('t'), 'setup_reminder'), 'due@x.co', 'its own one-kind link');
  assert.deepEqual([...claimed].sort(), ['connect@x.co|setup-reminder:connect', 'due@x.co|setup-reminder:approve']);

  // 6. a second sweep never mails the same stage again; the NEXT stage is a new reminder
  r = await sweepReminders(new Date(now.getTime() + 6 * H), deps);
  assert.equal(r.sent, 0);
  accounts['due@x.co'] = { ...base, stage: 'site' };
  r = await sweepReminders(now, deps);
  assert.equal(r.sent, 1, 'one reminder per stage');
  assert.match(sent[sent.length - 1].subject, /יצירת האתר/);

  // 7. a failed send releases the claim so the next sweep retries
  claimed.clear(); sent.length = 0; failNext = true;
  r = await sweepReminders(now, deps);
  assert.deepEqual([r.sent, r.failed], [0, 2]);
  assert.equal(claimed.size, 0, 'claim released after a failed send');
  failNext = false;
  r = await sweepReminders(now, deps);
  assert.equal(r.sent, 2);

  // 8. flag off: nothing is read or sent
  process.env.SETUP_REMINDER_ENABLED = 'false'; claimed.clear(); sent.length = 0;
  let touched = false;
  r = await sweepReminders(now, { ...deps, recipients: async () => { touched = true; return ['due@x.co']; } });
  assert.deepEqual(r, { sent: 0, skipped: 0, failed: 0 });
  assert.equal(touched, false);
  assert.equal(CLAIM_PREFIX, 'setup-reminder');

  console.log('setup reminder checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
