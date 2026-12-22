// Run: npx tsx scripts/test-pagey-note.ts   (imports client ES modules)
// README part 159 (redesign phase 2): "פתק מ-Pagey" on the dashboard home. Every state of the note, for a promotion
// account and a pages-only account; the one thing left (most urgent first); team members never get an owner-only
// action; and above all: the note never claims work that is not in the data.
import assert from 'node:assert/strict';
import {
  MAX_DONE, NOTE_TITLE, WEEK_MS, buildPageyNote, doneLines, ownerPaused, weekKey,
  type PagesNoteInput, type PageyNote, type PromoNoteInput,
} from '../client/src/dashboard/pagey/note';
import type { Activity } from '../client/src/dashboard/v3/autopilot/types';

const NOW = new Date(2026, 11, 2, 12, 0, 0);   // Wednesday 2.12.2026, local time
const ago = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
let n = 0;
const act = (kind: string, days = 1): Activity => ({ id: `a${++n}`, kind, title: kind, detail: null, createdAt: ago(days) });

const promo = (o: Partial<PromoNoteInput> = {}): PromoNoteInput => ({
  product: 'promo', now: NOW, member: false,
  details: { approvedAt: ago(60) },
  activity: [], activityFailed: false,
  automation: { live: true, postsMode: 'auto', repliesMode: 'auto_positive' },
  posts: [], pendingReplies: 0,
  gbp: { enabled: true, connected: true, needsReconnect: false },
  leads: [], reviewRequestsThisMonth: 3,
  ...o,
});
const pages = (o: Partial<PagesNoteInput> = {}): PagesNoteInput => ({
  product: 'pages', now: NOW, member: false, failed: false,
  pages: [{ status: 'published', view_count: 120, cta_click_count: 9 }], leads: [],
  ...o,
});
const text = (note: PageyNote | null) => (note ? [note.lead, ...note.done, note.ask?.text ?? '', note.ask?.cta ?? '', note.tail ?? ''].join(' ') : '');
const CLAIMS = /פרסמתי|עניתי|הכנתי|עדכנתי|הוספתי|בניתי|כתבתי|הביא|הביאו/;
const OWNER_ONLY = new Set(['reconnect', 'create_page', 'publish_draft']);

// ── the activity lines: only what is in the records, only the last 7 days ──
assert.deepEqual(doneLines([], NOW), [], 'no records, no lines');
assert.deepEqual(doneLines([act('post_published', 8), act('reply_published', 30)], NOW), [], 'older than 7 days: not "this week"');
assert.deepEqual(doneLines([act('post_published', 0.5)], NOW), ['פרסמתי פוסט חדש בכרטיס שלכם בגוגל.']);
assert.deepEqual(doneLines([act('post_published'), act('post_published', 2)], NOW), ['פרסמתי 2 פוסטים בכרטיס שלכם בגוגל.']);
assert.equal(doneLines([{ ...act('post_published'), createdAt: new Date(NOW.getTime() + WEEK_MS).toISOString() }], NOW).length, 0, 'a date in the future is not work done');
assert.equal(doneLines([{ ...act('post_published'), createdAt: 'not a date' }], NOW).length, 0, 'a broken date is not work done');
assert.deepEqual(doneLines([act('card_synced'), act('card_field_synced')], NOW), ['עדכנתי את פרטי הכרטיס שלכם בגוגל.'], 'one sync line');
assert.deepEqual(doneLines([act('reply_published'), act('reply_published'), act('reply_published')], NOW), ['פרסמתי בגוגל 3 תשובות לביקורות.']);
assert.deepEqual(doneLines([act('reply_drafted')], NOW), ['הכנתי תשובה לביקורת, והיא מחכה לכם.']);
assert.deepEqual(doneLines([act('photo_added'), act('photo_to_page')], NOW), ['הוספתי 2 תמונות חדשות.']);
assert.deepEqual(doneLines([act('post_planned')], NOW), ['כתבתי את הפוסט הבא, והוא מתוזמן.']);
assert.deepEqual(doneLines([act('post_failed')], NOW), ['פוסט אחד לא עלה לגוגל. הפרטים במסך הפעולות.'], 'a failure is said plainly, never as work done');
assert.deepEqual(doneLines([act('something_new')], NOW), [], 'an unknown kind is not claimed');
const many = [act('post_published'), act('reply_published'), act('reply_drafted'), act('card_synced'), act('photo_added'), act('page_created')];
assert.equal(doneLines(many, NOW).length, MAX_DONE, `at most ${MAX_DONE} lines`);
assert.equal(doneLines(many, NOW)[0], 'פרסמתי פוסט חדש בכרטיס שלכם בגוגל.', 'posts first');
// every kind that produces a claim needs a record of that kind
for (const kind of ['post_published', 'reply_published', 'reply_drafted', 'card_synced', 'photo_added', 'page_created', 'post_planned']) {
  assert.equal(doneLines([act(kind)], NOW).length, 1, `${kind}: one line`);
}

// ── promotion: loading and failed details = no note (the home shows its own skeleton / error) ──
assert.equal(buildPageyNote(promo({ details: 'loading' })), null);
assert.equal(buildPageyNote(promo({ details: 'error' })), null);

// ── promotion: a new account, before the approval ──
{
  const nt = buildPageyNote(promo({ details: 'pending', activity: null }))!;
  assert.equal(nt.state, 'new');
  assert.equal(nt.mood, 'waving');
  assert.match(nt.lead, /^היי, אני Pagey/);
  assert.deepEqual(nt.done, [], 'nothing done yet, nothing claimed');
  assert.equal(nt.ask?.id, 'finish_setup');
  assert.match(nt.ask!.text, /פרטי העסק/);
  const notConnected = buildPageyNote(promo({ details: 'pending', gbp: { enabled: true, connected: false, needsReconnect: false } }))!;
  assert.match(notConnected.ask!.text, /לחבר/);
  const memberNc = buildPageyNote(promo({ details: 'pending', member: true, gbp: { enabled: true, connected: false, needsReconnect: false } }))!;
  assert.equal(memberNc.ask, null, 'a member cannot connect Google: no action');
  assert.match(memberNc.tail!, /בעלי החשבון/);
  assert.ok(!CLAIMS.test(text(nt)) && !CLAIMS.test(text(memberNc)), 'the hello claims nothing');
}

// ── promotion: approved this week, nothing done yet ──
{
  const nt = buildPageyNote(promo({ details: { approvedAt: ago(1) }, reviewRequestsThisMonth: 2 }))!;
  assert.equal(nt.state, 'new');
  assert.equal(nt.mood, 'working');
  assert.deepEqual(nt.done, []);
  assert.ok(!CLAIMS.test(nt.lead), `"started" says only that it started: ${nt.lead}`);
}

// ── promotion: work done, nothing waits ──
{
  const nt = buildPageyNote(promo({ activity: [act('post_published'), act('reply_published'), act('card_synced')] }))!;
  assert.equal(nt.state, 'done');
  assert.equal(nt.mood, 'success');
  assert.equal(nt.done.length, 3);
  assert.equal(nt.ask, null);
  assert.ok(nt.tail);
}

// ── promotion: a quiet week (no records in the last 7 days) ──
{
  const nt = buildPageyNote(promo({ activity: [act('post_published', 10)] }))!;
  assert.equal(nt.state, 'quiet');
  assert.deepEqual(nt.done, [], 'a post from 10 days ago is not "this week"');
  assert.ok(!CLAIMS.test(text(nt)), `a quiet week claims nothing: ${text(nt)}`);
  assert.equal(nt.mood, 'working');
  const sched = buildPageyNote(promo({ posts: [{ status: 'scheduled', expectedAt: null, publishAfter: ago(-2) }] }))!;
  assert.match(sched.tail!, /מתוזמן/, 'a scheduled post is said only when there is one');
  assert.ok(!/מתוזמן/.test(buildPageyNote(promo())!.tail ?? ''), 'no scheduled post: not said');
}

// ── promotion: the one thing left, most urgent first ──
{
  const base = { activity: [act('post_published')] };
  const lost = { gbp: { enabled: true, connected: true, needsReconnect: true } };
  const all = promo({
    ...base, ...lost, pendingReplies: 2,
    automation: { live: true, postsMode: 'approve', repliesMode: 'approve' }, posts: [{ status: 'scheduled', expectedAt: null, publishAfter: ago(-1) }],
    leads: [{ created_at: ago(1) }], reviewRequestsThisMonth: 0,
  });
  assert.equal(buildPageyNote(all)!.ask?.id, 'reconnect', 'a lost connection comes first');
  assert.equal(buildPageyNote({ ...all, gbp: { enabled: true, connected: true, needsReconnect: false } })!.ask?.id, 'approve_replies');
  assert.equal(buildPageyNote({ ...all, gbp: null, pendingReplies: 0 })!.ask?.id, 'approve_post');
  assert.equal(buildPageyNote({ ...all, gbp: null, pendingReplies: 0, posts: [] })!.ask?.id, 'reply_inquiry');
  assert.equal(buildPageyNote({ ...all, gbp: null, pendingReplies: 0, posts: [], leads: [{ created_at: ago(9) }] })!.ask?.id, 'send_review_link', 'an old inquiry is not new');
  assert.equal(buildPageyNote({ ...all, gbp: null, pendingReplies: 0, posts: [], leads: [], reviewRequestsThisMonth: 4 })!.ask, null, 'nothing left');
  assert.equal(buildPageyNote({ ...all, gbp: null, pendingReplies: 0, posts: [], leads: [], reviewRequestsThisMonth: null })!.ask, null, 'unknown review requests: no nudge');
  assert.equal(buildPageyNote({ ...all, gbp: null, pendingReplies: null, posts: [], leads: null, reviewRequestsThisMonth: 4 })!.ask, null, 'unknown counts: no ask');
  const one = buildPageyNote(promo({ ...base, pendingReplies: 1 }))!;
  assert.equal(one.mood, 'pointing');
  assert.equal(one.state, 'attention');
  assert.match(one.ask!.text, /תשובה לביקורת/);
  assert.match(buildPageyNote(promo({ ...base, pendingReplies: 4 }))!.ask!.text, /4 תשובות/);
  // the Google disconnection: disabled on the server = not "lost"
  assert.equal(buildPageyNote(promo({ gbp: { enabled: false, connected: false, needsReconnect: false } }))!.ask, null);
}

// ── promotion: paused ──
{
  const owner = buildPageyNote(promo({ automation: { live: true, postsMode: 'off', repliesMode: 'off' }, activity: [act('post_published')] }))!;
  assert.equal(owner.state, 'paused');
  assert.equal(owner.mood, 'question');
  assert.equal(owner.ask?.id, 'resume');
  assert.deepEqual(owner.done, ['פרסמתי פוסט חדש בכרטיס שלכם בגוגל.'], 'real records still count');
  const ownerNothing = buildPageyNote(promo({ automation: { live: true, postsMode: 'off', repliesMode: 'off' } }))!;
  assert.ok(!CLAIMS.test(text(ownerNothing)));
  assert.equal(ownerNothing.ask?.id, 'resume', 'not a review nudge while paused');
  const notOpen = buildPageyNote(promo({ automation: { live: false, postsMode: 'auto', repliesMode: 'auto_positive' }, reviewRequestsThisMonth: 0 }))!;
  assert.equal(notOpen.state, 'paused');
  assert.match(notOpen.lead, /עוד לא פרסמתי/, 'switched off on our side: says so, claims nothing');
  assert.equal(notOpen.ask, null, 'not the owner\'s to switch on, and no review nudge');
  // only one of the two off is not a pause
  assert.notEqual(buildPageyNote(promo({ automation: { live: true, postsMode: 'off', repliesMode: 'auto_positive' } }))!.state, 'paused');
}

// ── promotion: the activity failed to load ──
{
  const nt = buildPageyNote(promo({ activity: null, activityFailed: true, pendingReplies: 1 }))!;
  assert.equal(nt.state, 'error');
  assert.equal(nt.mood, 'question');
  assert.deepEqual(nt.done, [], 'nothing claimed when the list did not load');
  assert.ok(!CLAIMS.test(nt.lead));
  assert.ok(!/😀|חח|:\)/.test(nt.lead), 'no jokes in an error');
  assert.equal(nt.ask?.id, 'approve_replies', 'what is known still helps');
  // activity still loading (null, not failed): no claim either
  const loading = buildPageyNote(promo({ activity: null }))!;
  assert.deepEqual(loading.done, []);
  assert.ok(!CLAIMS.test(text(loading)));
}

// ── promotion: a team member never gets an owner-only action ──
{
  const lost = buildPageyNote(promo({ member: true, gbp: { enabled: true, connected: false, needsReconnect: true }, pendingReplies: 3 }))!;
  assert.equal(lost.ask, null, 'reconnecting is the owner\'s');
  assert.match(lost.tail!, /רק בעלי החשבון/);
  assert.equal(lost.mood, 'question');
  const ok = buildPageyNote(promo({ member: true, pendingReplies: 3 }))!;
  assert.equal(ok.ask?.id, 'approve_replies', 'approving drafts is allowed to a member');
}

// ── the older promotion screens (no automatic product): only the one thing left, nothing claimed ──
{
  const legacy = (o: Partial<PromoNoteInput> = {}) => promo({ legacy: true, details: { approvedAt: '' }, activity: null, automation: null, posts: null, ...o });
  // even if records were passed, the older screens have no activity log: nothing is claimed
  const withRecords = buildPageyNote(legacy({ activity: [act('post_published')] }))!;
  assert.deepEqual(withRecords.done, [], 'legacy: never "what I did"');
  assert.equal(buildPageyNote(legacy({ pendingReplies: 2 }))!.ask?.id, 'approve_replies');
  assert.equal(buildPageyNote(legacy({ leads: [{ created_at: ago(1) }] }))!.ask?.id, 'reply_inquiry');
  assert.equal(buildPageyNote(legacy({ reviewRequestsThisMonth: 0 }))!.ask?.id, 'send_review_link');
  assert.equal(buildPageyNote(legacy({ gbp: { enabled: true, connected: false, needsReconnect: true } }))!.ask?.id, 'reconnect');
  const lm = buildPageyNote(legacy({ member: true, gbp: { enabled: true, connected: false, needsReconnect: true } }))!;
  assert.equal(lm.ask, null, 'legacy member: no reconnect');
  assert.match(lm.tail!, /בעלי החשבון/);
  const calm = buildPageyNote(legacy())!;
  assert.equal(calm.state, 'quiet');
  assert.equal(calm.ask, null);
  for (const nt of [withRecords, calm, buildPageyNote(legacy({ pendingReplies: 1 }))!]) {
    assert.ok(!CLAIMS.test(text(nt)) && !/פרסם/.test(text(nt)), `legacy claims nothing and promises no publishing: ${text(nt)}`);
  }
}

// ── "paused by the owner" (also drives the home banner's paused variant) ──
assert.equal(ownerPaused({ live: true, postsMode: 'off', repliesMode: 'off' }), true);
assert.equal(ownerPaused({ live: true, postsMode: 'off', repliesMode: 'approve' }), false);
assert.equal(ownerPaused({ live: false, postsMode: 'off', repliesMode: 'off' }), false, 'switched off on our side is not the owner pause');
assert.equal(ownerPaused(null), false);

// ── pages only ──
assert.equal(buildPageyNote(pages({ failed: true })), null, 'failed to load: no note (the screen shows its own error)');
{
  const fresh = buildPageyNote(pages({ pages: [] }))!;
  assert.equal(fresh.state, 'new');
  assert.equal(fresh.mood, 'waving');
  assert.equal(fresh.ask?.id, 'create_page');
  assert.ok(!CLAIMS.test(text(fresh)));
  const member = buildPageyNote(pages({ pages: [], member: true }))!;
  assert.equal(member.ask, null, 'a member does not create pages');
  assert.match(member.tail!, /בעלי החשבון/);

  const live = buildPageyNote(pages())!;
  assert.equal(live.state, 'done');
  assert.equal(live.mood, 'success');
  assert.equal(live.done.length, 1);
  assert.match(live.done[0], /פתוח ללקוחות/);
  assert.match(live.done[0], /120 צפיות/, 'the counters come from the page');
  assert.equal(live.ask, null);
  const noViews = buildPageyNote(pages({ pages: [{ status: 'published', view_count: 0, cta_click_count: 0 }] }))!;
  assert.ok(!/צפיות/.test(noViews.done[0]), 'no views: no numbers');

  const lead = buildPageyNote(pages({ leads: [{ created_at: ago(2) }, { created_at: ago(20) }] }))!;
  assert.equal(lead.state, 'attention');
  assert.equal(lead.mood, 'pointing');
  assert.equal(lead.ask?.id, 'reply_inquiry');
  assert.match(lead.done[0], /הביא לכם פנייה בשבוע/, 'only the inquiry from this week');
  const oldLead = buildPageyNote(pages({ leads: [{ created_at: ago(20) }] }))!;
  assert.equal(oldLead.ask, null);
  assert.ok(!/פני/.test(oldLead.done.join(' ')));

  const draft = buildPageyNote(pages({ pages: [{ status: 'draft' }] }))!;
  assert.equal(draft.ask?.id, 'publish_draft');
  assert.deepEqual(draft.done, [], 'a draft is not "live"');
  const draftMember = buildPageyNote(pages({ pages: [{ status: 'draft' }], member: true }))!;
  assert.equal(draftMember.ask, null, 'publishing is the owner\'s');
  assert.match(draftMember.tail!, /בעלי החשבון/);
  const frozen = buildPageyNote(pages({ pages: [{ status: 'frozen' }] }))!;
  assert.equal(frozen.state, 'quiet');
  assert.ok(!CLAIMS.test(text(frozen)));
}

// ── across every state: members never see an owner-only action; plural; no joke near money or errors ──
const MEMBER_CASES: PageyNote[] = [];
for (const member of [false, true]) {
  const cases = [
    promo({ member, details: 'pending' }), promo({ member, details: 'pending', gbp: { enabled: true, connected: false, needsReconnect: false } }),
    promo({ member, gbp: { enabled: true, connected: false, needsReconnect: true } }), promo({ member, pendingReplies: 2 }),
    promo({ member, automation: { live: true, postsMode: 'off', repliesMode: 'off' } }), promo({ member, activity: null, activityFailed: true }),
    pages({ member, pages: [] }), pages({ member, pages: [{ status: 'draft' }] }), pages({ member }), pages({ member, leads: [{ created_at: ago(1) }] }),
  ];
  for (const c of cases) {
    const nt = buildPageyNote(c);
    if (!nt) continue;
    if (member) { MEMBER_CASES.push(nt); assert.ok(!nt.ask || !OWNER_ONLY.has(nt.ask.id), `member got an owner-only action: ${nt.ask?.id}`); }
    const t = text(nt);
    assert.ok(!/(?:^|\s)אתה(?:\s|$)|שלך(?:\s|$|\.)|תלחץ/.test(t), `plural second person: ${t}`);
    assert.ok(nt.done.length <= MAX_DONE);
    if (nt.state === 'error') assert.ok(!/רגוע|חדשה\.$/.test(t), 'no humour in an error');
  }
}
assert.ok(MEMBER_CASES.length >= 8);
assert.equal(NOTE_TITLE, 'פתק מ-Pagey');

// ── "הסתרה עד השבוע הבא": the week starts on Sunday ──
assert.equal(weekKey(new Date(2026, 11, 2, 12)), '2026-11-29', 'Wednesday 2.12 belongs to the week of Sunday 29.11');
assert.equal(weekKey(new Date(2026, 10, 29, 0, 5)), '2026-11-29', 'Sunday is its own week');
assert.equal(weekKey(new Date(2026, 11, 5, 23, 59)), '2026-11-29', 'Saturday night: same week');
assert.equal(weekKey(new Date(2026, 11, 6, 0, 1)), '2026-12-06', 'next Sunday: a new week, the note comes back');
assert.equal(weekKey(new Date(2027, 0, 1)), '2026-12-27', 'across the year');

console.log('pagey note: all checks passed');
