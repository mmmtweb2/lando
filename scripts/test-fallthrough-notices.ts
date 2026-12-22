// Run: npx tsx scripts/test-fallthrough-notices.ts
// README part 175: the account's own state changes are told (GX-04 approve again, GX-05 ends soon/ended,
// GX-14 activated), and a draft is never deleted without a 7-day warning (GX-06).
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'node:assert/strict';
import {
  buildActivatedEmail, buildEndedEmail, buildEndsSoonEmail, buildReconsentEmail, entitlementView, needsConsentOf,
  sendActivatedEmail, sweepAccountNotices, type Mail, type NoticeDeps,
} from '../src/services/accountNotices';
import { DRAFT_DELETE_DAYS, draftDeleteAt } from '../src/services/draftCleanup.service';

const NOW = new Date('2026-12-22T10:00:00Z');
const DAY = 86_400_000;
const at = (days: number) => new Date(NOW.getTime() + days * DAY).toISOString();

(async () => {
  // ── GX-05: what the customer is told about their access ──
  assert.deepEqual(entitlementView(null, null, NOW), { state: 'none', endsAt: null, kind: null });
  assert.deepEqual(entitlementView({ status: 'pending', current_period_end: null, source: 'sumit' }, null, NOW).state, 'none', 'an unpaid checkout never had it');
  assert.deepEqual(entitlementView({ status: 'active', current_period_end: null, source: 'manual' }, null, NOW), { state: 'active', endsAt: null, kind: 'beta' });
  assert.deepEqual(entitlementView({ status: 'active', current_period_end: at(5), source: 'manual' }, null, NOW), { state: 'ending', endsAt: at(5), kind: 'beta' });
  const monthly = { status: 'active', current_period_end: at(20), cancel_at_period_end: false, cycle: 'month' };
  assert.equal(entitlementView({ status: 'active', current_period_end: at(20), source: 'sumit' }, monthly, NOW).state, 'active', 'a monthly plan renews by itself');
  assert.equal(entitlementView({ status: 'active', current_period_end: at(20), source: 'sumit' }, { ...monthly, cancel_at_period_end: true }, NOW).state, 'ending', 'canceled: ends at the period end');
  assert.equal(entitlementView({ status: 'active', current_period_end: at(20), source: 'sumit' }, { ...monthly, cycle: 'year' }, NOW).state, 'ending', 'annual never renews by itself');
  assert.deepEqual(entitlementView({ status: 'canceled', current_period_end: at(-1), source: 'sumit' }, null, NOW), { state: 'ended', endsAt: at(-1), kind: 'paid' });
  assert.equal(entitlementView({ status: 'past_due', current_period_end: at(-2), source: 'sumit' }, monthly, NOW).endsAt, at(5), 'past due: ends with the grace window');

  // ── the emails: plural, glossary, honest ──
  const soon = buildEndsSoonEmail({ endsAt: at(7), kind: 'paid' });
  const soonBeta = buildEndsSoonEmail({ endsAt: at(7), kind: 'beta' });
  const ended = buildEndedEmail({ kind: 'beta' });
  const again = buildReconsentEmail('קפה <נעמי>');
  const active = buildActivatedEmail({ endsAt: at(90) });
  assert.match(soon.text, /לא מתחדש לבד ולא יתבצע חיוב/);
  assert.ok(soon.html.includes('חידוש המנוי') && soonBeta.html.includes('בחירת מנוי'), 'actions.md section 6: buttons');
  for (const m of [soon, soonBeta, ended]) assert.ok(/מה נשמר/.test(m.text) && /\/seo-plan/.test(m.text), 'what is kept and how to come back');
  assert.ok(again.html.includes('&lt;נעמי&gt;') && !again.html.includes('<נעמי>'), 'escaped');
  assert.match(again.text, /עד שתאשרו, לא יתפרסם שום דבר בשמכם/);
  assert.ok(again.text.includes('area=home&step=approve'), 'deep link to the approval');
  assert.match(active.subject, /החשבון פעיל/);
  assert.ok(active.text.includes('step=connect'));
  assert.match(buildActivatedEmail({ endsAt: null }).text, /בלי תאריך סיום/);
  for (const m of [soon, soonBeta, ended, again, active] as Mail[]) {
    for (const bad of ['שלך', ' לך ', 'דף נחיתה', 'GBP', 'טיוטה', 'לייב', 'באוויר']) assert.ok(!m.text.includes(bad), `${m.subject}: ${bad}`);
    assert.ok(m.text.includes('בחירת המיילים שתקבלו'));
  }

  // ── GX-04 ──
  assert.equal(needsConsentOf('2026-10-01', null), true);
  assert.equal(needsConsentOf('2026-10-01', '2026-10-01'), false);
  assert.equal(needsConsentOf(null, null), false, 'never approved: the normal setup asks');

  // ── the sweep: windows, once each, a failure is retried ──
  process.env.RESEND_API_KEY = 're_fake';
  const claimed = new Set<string>(); const sent: Array<{ to: string; subject: string }> = []; let fail = false;
  const deps: NoticeDeps = {
    accounts: async () => [
      { email: 'soon@x.co', product: { status: 'active', current_period_end: at(6), source: 'manual' }, sub: null },
      { email: 'later@x.co', product: { status: 'active', current_period_end: at(20), source: 'manual' }, sub: null },
      { email: 'renews@x.co', product: { status: 'active', current_period_end: at(3), source: 'sumit' }, sub: { status: 'active', current_period_end: at(3), cancel_at_period_end: false, cycle: 'month' } },
      { email: 'ended@x.co', product: { status: 'canceled', current_period_end: at(-1), source: 'sumit' }, sub: null },
      { email: 'oldend@x.co', product: { status: 'canceled', current_period_end: at(-40), source: 'sumit' }, sub: null },
      { email: 'pastdue@x.co', product: { status: 'past_due', current_period_end: at(-2), source: 'sumit' }, sub: { status: 'past_due', current_period_end: at(-2), cycle: 'month' } },
    ],
    needsConsent: async () => [{ email: 'back@x.co', connectedAt: '2026-12-20T00:00:00Z', business: 'קפה' }],
    send: async (to, m) => { if (fail) throw new Error('down'); sent.push({ to, subject: m.subject }); },
    claims: {
      claim: async (e, k) => (claimed.has(`${e}|${k}`) ? false : (claimed.add(`${e}|${k}`), true)),
      release: async (e, k) => { claimed.delete(`${e}|${k}`); },
    },
  };
  fail = true;
  const r0 = await sweepAccountNotices(NOW, deps);
  assert.equal(r0.failed, 3); assert.equal(claimed.size, 0, 'failed sends release their claims');
  fail = false;
  const r1 = await sweepAccountNotices(NOW, deps);
  assert.deepEqual(r1, { endsSoon: 1, ended: 1, reconsent: 1, failed: 0 });
  assert.deepEqual(sent.map((s) => s.to).sort(), ['back@x.co', 'ended@x.co', 'soon@x.co'], 'not: 20 days away, renewing, ended long ago, past due (payment flow)');
  const r2 = await sweepAccountNotices(new Date(NOW.getTime() + 6 * 3_600_000), deps);
  assert.deepEqual(r2, { endsSoon: 0, ended: 0, reconsent: 0, failed: 0 }, 'each once');
  // Its own switch (subscription_ending): turned off = no "ends" email; "approve again" is a service message.
  claimed.clear(); sent.length = 0;
  const off = await sweepAccountNotices(NOW, { ...deps, wanting: async (emails) => emails.filter((e) => e !== 'soon@x.co') });
  assert.deepEqual([off.endsSoon, off.ended, off.reconsent], [0, 1, 1]);
  process.env.DIGEST_SECRET = 'secret';
  const withLink = buildEndsSoonEmail({ endsAt: at(7), kind: 'paid' }, 'https://api.test/u?type=subscription_ending');
  assert.ok(withLink.html.includes('הפסקת המיילים האלה') && withLink.unsub, 'one-click link for this kind');
  delete process.env.RESEND_API_KEY;
  assert.deepEqual(await sweepAccountNotices(NOW, deps), { endsSoon: 0, ended: 0, reconsent: 0, failed: 0 }, 'no mail provider: nothing');

  // ── GX-14: once per grant ──
  process.env.RESEND_API_KEY = 're_fake';
  assert.equal(await sendActivatedEmail('new@x.co', at(90), deps), true);
  assert.equal(await sendActivatedEmail('new@x.co', at(90), deps), false, 'not twice for the same grant');
  delete process.env.RESEND_API_KEY;

  // ── GX-06: the date a draft will be deleted ──
  const clock = (d: number) => new Date(NOW.getTime() - d * DAY).toISOString();
  assert.equal(draftDeleteAt({ status: 'published', draft_clock_at: clock(50) }, NOW), null);
  assert.equal(draftDeleteAt({ status: 'draft', draft_clock_at: clock(50) }, NOW, true), null, 'promotion customers keep their drafts');
  assert.equal(draftDeleteAt({ status: 'draft', draft_clock_at: clock(3) }, NOW), new Date(NOW.getTime() + (DRAFT_DELETE_DAYS - 3) * DAY).toISOString(), 'young draft: day 37');
  assert.equal(draftDeleteAt({ status: 'draft', draft_clock_at: clock(60) }, NOW), at(7), 'late (former subscriber): 7 days from the warning that is now due');
  assert.equal(draftDeleteAt({ status: 'draft', draft_clock_at: clock(60), draft_warning_30d_at: clock(2) }, NOW), at(5), 'warned 2 days ago: 5 days left');

  console.log('fallthrough notices checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
