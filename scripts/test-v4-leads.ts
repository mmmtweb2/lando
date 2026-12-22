// Run: npx tsx scripts/test-v4-leads.ts   (imports client ES modules)
// README part 179: ONE definition of a "new" inquiry for the home's Pagey task, the home's inquiries card, the עוד
// row and the inquiries screen: not marked "חזרתי ללקוח" and within the last 7 days. A click on the site's WhatsApp /
// phone button without contact details is an inquiry under the same rule. Also the home greeting.
import assert from 'node:assert/strict';
import { NEW_LEAD_MS, inLeadWeek, isAnonymousLead, isNewLead, leadCounts } from '../client/src/dashboard/v4/leads';
import { buildPageyNote, type PromoNoteInput } from '../client/src/dashboard/pagey/note';
import { taskCopy } from '../client/src/dashboard/v4/task';
import { homeGreeting, ownerFirstName } from '../client/src/dashboard/v4/greeting';

const NOW = new Date(2026, 11, 22, 12, 0, 0);
const ago = (days: number) => new Date(NOW.getTime() - days * 24 * 3600e3).toISOString();

// ── the rule ──
assert.equal(isNewLead({ created_at: ago(1) }, NOW), true, 'this week, unmarked: new');
assert.equal(isNewLead({ created_at: ago(1), contacted_at: null }, NOW), true);
assert.equal(isNewLead({ created_at: ago(1), contacted_at: ago(0.5) }, NOW), false, 'marked "חזרתי ללקוח": not new');
assert.equal(isNewLead({ created_at: ago(8) }, NOW), false, 'older than a week, unmarked: not new');
assert.equal(isNewLead({ created_at: new Date(NOW.getTime() - NEW_LEAD_MS + 1000).toISOString() }, NOW), true, 'just inside the week');
assert.equal(isNewLead({ created_at: 'not a date' }, NOW), false);
assert.equal(inLeadWeek({ created_at: ago(8) }, NOW), false);

// an anonymous click (no phone, no email) is an inquiry, under the same rule
const click = { created_at: ago(2), phone: null, email: null };
assert.equal(isAnonymousLead(click), true);
assert.equal(isNewLead(click, NOW), true);
assert.equal(isNewLead({ ...click, contacted_at: ago(1) }, NOW), false, 'a click marked "טופל" is not new');
assert.equal(isAnonymousLead({ created_at: ago(1), phone: '0501234567' }), false);
assert.equal(isAnonymousLead({ created_at: ago(1), email: 'a@b.co' }), false);

// ── the counts every screen shows ──
const leads = [
  { created_at: ago(1) },                              // new
  { created_at: ago(2), contacted_at: ago(1) },        // this week, handled
  { ...click },                                        // new (a click)
  { created_at: ago(10) },                             // old, unmarked: not "this week", not new
  { created_at: ago(20), contacted_at: ago(19) },
];
assert.deepEqual(leadCounts(leads, NOW), { week: 3, fresh: 2 });
assert.deepEqual(leadCounts(null, NOW), { week: 0, fresh: 0 });
assert.equal(leads.filter((l) => isNewLead(l, NOW)).length, leadCounts(leads, NOW).fresh, 'the "רק חדשות" filter and the count agree');

// ── the home's task uses the same count (the bug: "3 לקוחות חדשים" next to "0 חדשות") ──
const promo = (o: Partial<PromoNoteInput> = {}): PromoNoteInput => ({
  product: 'promo', now: NOW, member: false, details: { approvedAt: ago(60) }, activity: [], activityFailed: false,
  automation: { live: true, postsMode: 'auto', repliesMode: 'auto_positive' }, posts: [], pendingReplies: 0,
  gbp: { enabled: true, connected: true, needsReconnect: false }, leads: [], reviewRequestsThisMonth: 3, ...o,
});
const allHandled = [{ created_at: ago(1), contacted_at: ago(0.5) }, { created_at: ago(2), contacted_at: ago(1) }, { created_at: ago(3), contacted_at: ago(2) }];
assert.notEqual(buildPageyNote(promo({ leads: allHandled }))!.ask?.id, 'reply_inquiry', 'all three handled: the task does not say they are new');
const note = buildPageyNote(promo({ leads }))!;
assert.equal(note.ask?.id, 'reply_inquiry');
assert.equal(taskCopy(note, { newLeads: leadCounts(leads, NOW).fresh }).title, '2 לקוחות חדשים פנו אליכם');
assert.equal(buildPageyNote({ product: 'pages', now: NOW, member: false, failed: false, pages: [{ status: 'published' }], leads: allHandled })!.ask, null, 'pages product: handled inquiries wait for nothing');
assert.equal(buildPageyNote(promo({ legacy: true, leads: allHandled } as Partial<PromoNoteInput>))!.ask?.id === 'reply_inquiry', false, 'the older screens use the same rule');

// ── the greeting ──
assert.equal(homeGreeting(ownerFirstName({ full_name: 'משה כהן' })), 'שלום, משה');
assert.equal(ownerFirstName({ first_name: 'Dana', full_name: 'Something Else' }), 'Dana');
assert.equal(ownerFirstName({ given_name: 'יעל' }), 'יעל');
assert.equal(ownerFirstName({ name: 'owner@example.com' }), null, 'an email is not a name');
assert.equal(ownerFirstName({}), null);
assert.equal(ownerFirstName(null), null);
assert.equal(homeGreeting(null), 'שלום!');

console.log('v4 leads checks passed');
