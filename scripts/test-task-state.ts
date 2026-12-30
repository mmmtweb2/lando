// Run: npx tsx scripts/test-task-state.ts   (imports client ES modules)
// README part 187: the Pagey task card's "בוצע" / "תזכירו לי בעוד שבוע", when each task comes back, and the smarter
// "send a review link" reminder (quiet when a request, a link use or a new review happened in the last 14 days).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DAY_MS, MARKABLE, applyMark, isMarkable, markToast, reviewLinkDue, taskHidden, taskSig, type TasksState,
} from '../client/src/dashboard/v4/taskState';
import { buildPageyNote, type PromoNoteInput } from '../client/src/dashboard/pagey/note';
import { TASK_KEYS, TaskStateError, isSignalVia, setTask, signalReviewLink } from '../src/services/taskState.service';
import { accountHeaderFor } from '../client/src/lib/actingAccount';

const NOW = new Date('2026-12-30T10:00:00Z');
const ago = (d: number) => new Date(NOW.getTime() - d * DAY_MS).toISOString();
const ahead = (d: number) => new Date(NOW.getTime() + d * DAY_MS).toISOString();
const E = (p: Partial<{ doneAt: string | null; doneSig: string | null; snoozedUntil: string | null }>) => ({ doneAt: null, doneSig: null, snoozedUntil: null, ...p });

// the client's and the server's lists of tasks that may be marked are the same
assert.deepEqual([...MARKABLE].sort(), [...TASK_KEYS].sort());
for (const k of ['reconnect', 'resume', 'finish_setup']) assert.equal(isMarkable(k), false, `${k}: a real block, never hidden by a click`);
const sql = readFileSync(join(__dirname, '..', 'migrations/070_account_task_state.sql'), 'utf8');
for (const k of TASK_KEYS) assert.ok(sql.includes(`'${k}'`), `migration 070 allows ${k}`);
assert.match(sql, /ALTER TABLE account_task_state ENABLE ROW LEVEL SECURITY;/);
assert.match(sql, /ALTER TABLE account_task_state FORCE ROW LEVEL SECURITY;/);
assert.ok(!/CREATE POLICY/i.test(sql), 'no policies: backend service role only');

// ── the review-link reminder ──
const none = { lastSharedAt: null, lastRequestAt: null, lastReviewAt: null };
assert.equal(reviewLinkDue(none, NOW), true, 'nothing at all in 14 days: due');
assert.equal(reviewLinkDue({ ...none, lastSharedAt: ago(3) }, NOW), false, 'the link was copied / sent / the sign opened 3 days ago');
assert.equal(reviewLinkDue({ ...none, lastRequestAt: ago(13.9) }, NOW), false, 'a request to a customer this fortnight');
assert.equal(reviewLinkDue({ ...none, lastReviewAt: ago(1) }, NOW), false, 'a new review arrived yesterday: the owner is asking already');
assert.equal(reviewLinkDue({ lastSharedAt: ago(15), lastRequestAt: ago(20), lastReviewAt: ago(30) }, NOW), true, 'all older than 14 days: due again');
assert.equal(reviewLinkDue({ ...none, lastSharedAt: 'nonsense' }, NOW), true);

// ── when a marked task comes back ──
assert.equal(taskHidden('send_review_link', E({ snoozedUntil: ahead(2) }), null, NOW), true, 'snoozed');
assert.equal(taskHidden('send_review_link', E({ snoozedUntil: ago(0.01) }), null, NOW), false, 'the snooze ran out');
assert.equal(taskHidden('send_review_link', E({ doneAt: ago(29) }), null, NOW), true, 'done: a month of quiet');
assert.equal(taskHidden('send_review_link', E({ doneAt: ago(31) }), null, NOW), false, 'after 30 days the nudge may come back');
assert.equal(taskHidden('send_review_link', undefined, null, NOW), false);
// inquiries: done hides until a NEW one arrives
assert.equal(taskHidden('reply_inquiry', E({ doneAt: ago(1) }), ago(2), NOW), true, 'the same inquiries');
assert.equal(taskHidden('reply_inquiry', E({ doneAt: ago(1) }), ago(0.5), NOW), false, 'an inquiry after the click shows at once');
assert.equal(taskHidden('reply_inquiry', E({ snoozedUntil: ahead(6) }), ago(0.1), NOW), false, 'a new inquiry breaks the snooze too');
assert.equal(taskHidden('reply_inquiry', E({ snoozedUntil: ahead(6) }), ago(3), NOW), true, 'an older inquiry stays snoozed');
// replies / post: the same instance stays hidden, a different one shows
assert.equal(taskHidden('approve_replies', E({ doneAt: ago(1), doneSig: '2' }), '2', NOW), true);
assert.equal(taskHidden('approve_replies', E({ doneAt: ago(1), doneSig: '2' }), '3', NOW), false, 'a new reply waits');
assert.equal(taskHidden('approve_post', E({ doneAt: ago(1), doneSig: 'p1' }), 'p2', NOW), false, 'the next post');
assert.equal(taskSig('reply_inquiry', { newestNewLead: ago(1) }), ago(1));
assert.equal(taskSig('approve_replies', { pendingReplies: 4 }), '4');
assert.equal(taskSig('send_review_link', {}), null);
// optimistic update and the toast say the same rule
const empty: TasksState = { ready: true, tasks: {}, reviewLink: none };
const snoozed = applyMark(empty, 'send_review_link', 'snooze', null, NOW);
assert.equal(snoozed.tasks.send_review_link!.snoozedUntil, ahead(7));
assert.equal(taskHidden('send_review_link', snoozed.tasks.send_review_link, null, NOW), true);
const done = applyMark(snoozed, 'send_review_link', 'done', null, NOW);
assert.deepEqual(done.tasks.send_review_link, { doneAt: NOW.toISOString(), doneSig: null, snoozedUntil: null });
assert.equal(markToast('send_review_link', 'snooze'), 'אזכיר לכם שוב בעוד שבוע.');
assert.match(markToast('reply_inquiry', 'done'), /פנייה חדשה/);

// ── the note: a marked task gives way to the next one ──
const base: PromoNoteInput = {
  product: 'promo', now: NOW, member: false, details: { approvedAt: ago(60) },
  activity: [], activityFailed: false, automation: { live: true, postsMode: 'auto', repliesMode: 'auto_positive' }, posts: [],
  pendingReplies: 0, gbp: { enabled: true, connected: true, needsReconnect: false } as PromoNoteInput['gbp'], leads: [], reviewRequestsThisMonth: 0,
};
assert.equal(buildPageyNote({ ...base })!.ask?.id, 'send_review_link', 'without the new facts: the older month rule');
assert.equal(buildPageyNote({ ...base, reviewLinkDue: false })!.ask, null, 'the link was used lately: no reminder, even with 0 requests this month');
assert.equal(buildPageyNote({ ...base, reviewRequestsThisMonth: 3, reviewLinkDue: true })!.ask?.id, 'send_review_link', 'the 14-day rule decides when given');
assert.equal(buildPageyNote({ ...base, skip: (id) => id === 'send_review_link' })!.ask, null, 'snoozed: nothing else waits');
{
  const leads = [{ created_at: ago(0.2), contacted_at: null }];
  const n = buildPageyNote({ ...base, leads, pendingReplies: 1, skip: (id) => id === 'approve_replies' })!;
  assert.equal(n.ask?.id, 'reply_inquiry', 'the replies were marked: the inquiry is next');
  const lost = buildPageyNote({ ...base, gbp: { enabled: true, connected: false, needsReconnect: true } as PromoNoteInput['gbp'], skip: () => true })!;
  assert.equal(lost.ask?.id, 'reconnect', 'a broken connection can never be skipped');
}
assert.equal(buildPageyNote({ product: 'pages', now: NOW, member: false, failed: false, pages: [], leads: [], skip: (id) => id === 'create_page' })!.ask, null);
assert.equal(buildPageyNote({ product: 'pages', now: NOW, member: false, failed: false, pages: [{ status: 'published' }], leads: [{ created_at: ago(1) }], skip: () => false })!.ask?.id, 'reply_inquiry');
assert.ok(!/החודש עוד לא נשלח/.test(JSON.stringify(buildPageyNote({ ...base, reviewLinkDue: true }))), 'the ask claims nothing it did not check');

// ── the server refuses anything else (before touching the database) ──
void (async () => {
  await assert.rejects(setTask('o@x.com', 'o@x.com', 'reconnect', 'done', null), (e: unknown) => e instanceof TaskStateError && e.code === 'bad_request');
  await assert.rejects(setTask('o@x.com', 'o@x.com', 'send_review_link', 'delete', null), TaskStateError);
  await assert.rejects(setTask('o@x.com', 'o@x.com', 'reply_inquiry', 'done', 'x'.repeat(201)), TaskStateError);
  await assert.rejects(signalReviewLink('o@x.com', 'o@x.com', 'reply_inquiry', 'copy'), TaskStateError);
  await assert.rejects(signalReviewLink('o@x.com', 'o@x.com', 'send_review_link', 'email'), TaskStateError);
  assert.ok(isSignalVia('sign') && !isSignalVia('sms'));
  console.log('task state: server checks passed');
})().catch((e) => { console.error(e); process.exit(1); });

// ── the review link's uses are recorded where they happen ──
const src = (f: string) => readFileSync(join(__dirname, '..', f), 'utf8');
assert.match(src('client/src/dashboard/v4/areas/Reviews.tsx'), /noteReviewLinkUse\('copy', seo\.reviewsFetch\)/);
assert.match(src('client/src/dashboard/v4/areas/Reviews.tsx'), /onShared=\{\(via\) => noteReviewLinkUse\(via, seo\.reviewsFetch\)\}/);
const kit = src('client/src/dashboard/v3/autopilot/ReviewKit.tsx');
for (const via of ["'copy'", "'qr'", "'whatsapp'"]) assert.ok(kit.includes(`onShared?.(${via})`), `ReviewKit reports ${via}`);
assert.match(src('client/src/pages/ReviewSign.tsx'), /noteReviewLinkUse\('sign'\)/);
// the account header goes with the new account routes (a member works on the owner's home), not with personal ones
for (const p of ['/api/me/value-summary', '/api/me/tasks', '/api/me/tasks/send_review_link', '/api/me/tasks/send_review_link/signal'])
  assert.equal(accountHeaderFor(p, '/dashboard', 'owner@x.com'), 'owner@x.com', p);
assert.equal(accountHeaderFor('/api/me/email-prefs', '/dashboard', 'owner@x.com'), null, 'email settings stay personal');

console.log('task state: all checks passed');
