// Run: npx tsx scripts/test-listings-kit.ts
// "רישום העסק במקומות נוספים" (README part 170): formatting, the short description, change detection,
// which directories get the reminder, and the reminder's notice/email rules.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { emptyCard, type TruthCard } from '../src/services/businessTruth';
import { LISTING_DIRECTORIES, isDirectoryId } from '../src/config/listingsDirectories';
import {
  buildKit, buildReminderEmail, changedNap, cleanListingUrl, hoursOneLine, hoursPerDay, mergeFields, pagePhotos,
  phoneIntl, phoneLocal, reminderKey, remindTargets, shortDescription,
} from '../src/services/listings';
import { type ChangeDeps, onCardChanged } from '../src/services/listings.service';

const card = (over: Partial<TruthCard> = {}): TruthCard => ({
  ...emptyCard(),
  name: 'קפה נעמי', phone: '050-123-4567', address: 'הרצל 10, חיפה', website: 'https://naomi.pagey.co.il/',
  category: 'בית קפה', categories: ['מאפייה', 'בית קפה', 'קייטרינג', 'חנות'],
  description: 'בית קפה שכונתי עם מאפים טריים כל בוקר. אנחנו אופים במקום. יש גם ארוחות בוקר, קפה מיוחד ופינה לילדים, ואפשר להזמין מגשי אירוח לאירועים קטנים וגדולים בכל האזור, מחיפה ועד הקריות, בתיאום מראש של יום לפחות.',
  hours: [
    ...(['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY'] as const).map((day) => ({ day, open: '08:00', close: '18:00' })),
    { day: 'FRIDAY', open: '07:00', close: '13:00' },
  ],
  ...over,
});

// ── directories config ──
assert.deepEqual(LISTING_DIRECTORIES.map((d) => d.id), ['waze', 'apple', 'bing', 'facebook', 'b144', 'dapei_zahav'], 'the checklist order');
for (const d of LISTING_DIRECTORIES) {
  assert.ok(/^https:\/\/[^\s]+$/.test(d.url), `${d.id}: https link`);
  assert.ok(d.why && d.time && d.verify, `${d.id}: why, time, verify`);
}
assert.ok(LISTING_DIRECTORIES.find((d) => d.id === 'bing')!.note!.includes('לייבא'), 'Bing: import from Google');
assert.ok(isDirectoryId('waze') && !isDirectoryId('yelp') && !isDirectoryId(undefined));
const cfg = readFileSync(join(__dirname, '../src/config/listingsDirectories.ts'), 'utf8');
for (const d of LISTING_DIRECTORIES.filter((x) => x.urlToVerify)) assert.ok(cfg.includes(`TODO(Moshe): confirm the free "add your business" page of`), `${d.id}: unverified link has a TODO`);

// ── phone ──
assert.equal(phoneLocal('050-123-4567'), '050-1234567');
assert.equal(phoneLocal('+972 3 123 4567'), '03-1234567');
assert.equal(phoneLocal('072-2345678'), '072-2345678');
assert.equal(phoneLocal(' 1-700-123-456 '), '1-700-123-456', 'not normalisable: as typed');
assert.equal(phoneIntl('050-123-4567'), '+972501234567');
assert.equal(phoneIntl('04-8123456'), '+97248123456');
assert.equal(phoneIntl('1-700-123-456'), '');

// ── hours ──
const c = card();
assert.equal(hoursOneLine(c.hours), 'ראשון-חמישי 08:00-18:00 · שישי 07:00-13:00 · שבת סגור');
assert.deepEqual(hoursPerDay(c.hours), ['ראשון: 08:00-18:00', 'שני: 08:00-18:00', 'שלישי: 08:00-18:00', 'רביעי: 08:00-18:00', 'חמישי: 08:00-18:00', 'שישי: 07:00-13:00', 'שבת: סגור']);
assert.equal(hoursOneLine([]), '');
assert.deepEqual(hoursPerDay([]), []);
assert.equal(hoursOneLine([{ day: 'MONDAY', open: '16:00', close: '19:00' }, { day: 'MONDAY', open: '09:00', close: '13:00' }]),
  'ראשון סגור · שני 09:00-13:00, 16:00-19:00 · שלישי-שבת סגור', 'split day, sorted; neighbours with the same hours joined');
assert.equal(hoursOneLine(['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'].map((day) => ({ day: day as 'SUNDAY', open: '00:00', close: '24:00' }))), 'ראשון-שבת 24 שעות');

// ── short description ──
const sd = shortDescription(c.description);
assert.equal(sd, 'בית קפה שכונתי עם מאפים טריים כל בוקר. אנחנו אופים במקום.', 'whole sentences that fit');
assert.ok(sd.length <= 160);
assert.equal(shortDescription('  קצר   ומדויק.  '), 'קצר ומדויק.', 'short text: as is, spaces collapsed');
const long = `${'מילה '.repeat(60)}סוף.`;
const cut = shortDescription(long);
assert.ok(cut.length <= 160 && cut.endsWith('…') && !cut.includes('  '), 'one long sentence: cut at a space with …');
assert.ok(!/\s…$/.test(cut));
assert.equal(shortDescription(''), '');
assert.equal(shortDescription('א'.repeat(200)).length, 160, 'no space at all: hard cut');
assert.equal(shortDescription(c.description), shortDescription(c.description), 'deterministic');

// ── kit ──
const kit = buildKit(c, { pageUrl: 'https://pagey.co.il/p/naomi', logoUrl: 'https://cdn.x/logo.png', photoUrls: ['https://cdn.x/a.jpg', 'javascript:alert(1)', 'https://cdn.x/a.jpg'] });
assert.equal(kit.name, 'קפה נעמי');
assert.equal(kit.phone, '050-1234567');
assert.equal(kit.phoneIntl, '+972501234567');
assert.equal(kit.website, 'https://naomi.pagey.co.il/', 'the website Google shows comes first');
assert.equal(buildKit(card({ website: '' }), { pageUrl: 'https://pagey.co.il/p/naomi' }).website, 'https://pagey.co.il/p/naomi', 'no website: the landing page');
assert.deepEqual(kit.categories, ['בית קפה', 'מאפייה', 'קייטרינג'], 'main + additional, no repeats, at most 3');
assert.equal(kit.logoUrl, 'https://cdn.x/logo.png');
assert.deepEqual(kit.photoUrls, ['https://cdn.x/a.jpg'], 'only http(s), no repeats');
assert.equal(buildKit(c, { logoUrl: 'data:x' }).logoUrl, null);
assert.deepEqual(pagePhotos({ hero_image_url: 'https://h/1.jpg', icon_urls: ['https://h/2.jpg', null] }), ['https://h/1.jpg', 'https://h/2.jpg']);
assert.deepEqual(pagePhotos('["https://h/1.jpg"]'), ['https://h/1.jpg']);
assert.deepEqual(pagePhotos('not json'), []);

// ── change detection ──
assert.deepEqual(changedNap(c, c), []);
assert.deepEqual(changedNap(null, c), [], 'first save: nothing to remind');
assert.deepEqual(changedNap(c, card({ phone: '0501234567' })), [], 'same phone written differently');
assert.deepEqual(changedNap(c, card({ website: 'https://NAOMI.pagey.co.il' })), [], 'same website (case, trailing slash)');
assert.deepEqual(changedNap(c, card({ name: ' קפה  נעמי ' })), [], 'spaces only');
assert.deepEqual(changedNap(c, card({ phone: '052-9999999', description: 'אחר', notes: 'x' })), ['phone'], 'description/notes are not NAP');
assert.deepEqual(changedNap(c, card({ hours: [...c.hours, { day: 'SATURDAY', open: '20:00', close: '23:00' }] })), ['hours']);
assert.deepEqual(changedNap(c, card({ hours: [...c.hours].reverse() })), [], 'same hours in another order');
assert.deepEqual(changedNap(c, card({ name: 'קפה נעמי החדש', address: 'הרצל 12, חיפה', website: 'https://new.example' })), ['name', 'address', 'website']);
assert.deepEqual(mergeFields(['website', 'phone'], ['name', 'phone']), ['name', 'phone', 'website'], 'merged, fixed order');

// ── who gets reminded ──
assert.deepEqual(remindTargets([]), []);
assert.deepEqual(remindTargets([{ directory: 'waze', status: 'none', listingUrl: null }]), []);
const t = remindTargets([
  { directory: 'facebook', status: 'active', listingUrl: 'https://facebook.com/naomi' },
  { directory: 'b144', status: 'none', listingUrl: null },
  { directory: 'waze', status: 'sent', listingUrl: null },
]);
assert.deepEqual(t.map((x) => x.id), ['waze', 'facebook'], 'sent + active, checklist order');
assert.equal(t[1].listingUrl, 'https://facebook.com/naomi');

// ── listing URL input ──
assert.equal(cleanListingUrl(undefined), '');
assert.equal(cleanListingUrl('  '), '');
assert.equal(cleanListingUrl('https://x.co/a'), 'https://x.co/a');
assert.equal(cleanListingUrl('javascript:alert(1)'), null);
assert.equal(cleanListingUrl(`https://x.co/${'a'.repeat(600)}`), null);

// ── email ──
const changedKit = buildKit(card({ phone: '052-9999999' }));
const mail = buildReminderEmail('קפה <נעמי>', ['phone'], changedKit, t, 'https://pagey.co.il/dashboard?area=listings', { html: '<p>F</p>', text: 'F' });
assert.ok(mail.subject.includes('Waze,\u200F עמוד עסקי בפייסבוק'));
assert.ok(mail.text.includes('עדכנתם את גוגל. כדאי לעדכן גם ב: Waze,\u200F עמוד עסקי בפייסבוק.'));
assert.ok(mail.text.includes('טלפון: 052-9999999'), 'the new value');
assert.ok(mail.text.includes('https://facebook.com/naomi'), 'the listing link when the owner saved one');
assert.ok(mail.text.includes(LISTING_DIRECTORIES[0].url), 'else the directory link');
assert.ok(mail.html.includes('dir="rtl"') && !mail.html.includes('<נעמי>'), 'escaped');
assert.ok(/אתם|עדכנתם/.test(mail.text) && !/עדכנת /.test(mail.text), 'plural address');

// ── onCardChanged: notice + one email ──
type N = Parameters<ChangeDeps['saveNotice']>[0];
function deps(state: { statuses: Parameters<typeof remindTargets>[0]; notice: N | null; canEmail?: boolean; sendFails?: boolean }) {
  const sent: string[] = [];
  const d: ChangeDeps = {
    statuses: async () => state.statuses,
    notice: async () => state.notice,
    saveNotice: async (row) => { state.notice = row; },
    extras: async () => ({ pageUrl: null, logoUrl: null, photoUrls: [] }),
    canEmail: async () => state.canEmail !== false,
    unsubUrl: () => 'https://x/unsub',
    send: async (_to, m) => { if (state.sendFails) throw new Error('down'); sent.push(m.subject); },
  };
  return { d, sent, state };
}

(async () => {
  const now = new Date('2026-12-17T10:00:00Z');
  const later = (h: number) => new Date(now.getTime() + h * 3_600_000);
  const next = card({ phone: '052-9999999' });

  let s = deps({ statuses: [], notice: null });
  assert.equal(await onCardChanged('a@x.co', c, next, now, s.d), 'no_targets', 'nothing listed yet: nothing to remind');
  assert.equal(s.state.notice, null);

  s = deps({ statuses: [{ directory: 'waze', status: 'sent', listingUrl: null }], notice: null });
  assert.equal(await onCardChanged('a@x.co', c, card({ description: 'x' }), now, s.d), 'no_change', 'description only');
  assert.equal(await onCardChanged('a@x.co', c, next, now, s.d), 'emailed');
  assert.deepEqual(s.state.notice!.fields, ['phone']);
  assert.equal(s.sent.length, 1);
  assert.equal(await onCardChanged('a@x.co', c, next, later(1), s.d), 'noticed', 'same values again: no second email');
  assert.equal(await onCardChanged('a@x.co', next, card({ phone: '052-9999999', name: 'חדש' }), later(2), s.d), 'noticed', 'another change the same day: notice only');
  assert.deepEqual(s.state.notice!.fields, ['name', 'phone'], 'the notice collects every change');
  assert.equal(s.sent.length, 1);
  assert.equal(await onCardChanged('a@x.co', next, card({ phone: '052-1111111' }), later(30), s.d), 'emailed', 'a day later, new values: one more email');
  assert.equal(s.sent.length, 2);

  // dismissed notice: starts fresh
  s.state.notice = { ...s.state.notice!, dismissed_at: later(31).toISOString() };
  await onCardChanged('a@x.co', c, card({ address: 'אחר' }), later(60), s.d);
  assert.deepEqual(s.state.notice!.fields, ['address'], 'after dismiss only the new change');
  assert.equal(s.state.notice!.dismissed_at, null);

  // unsubscribed / mail off: notice only
  s = deps({ statuses: [{ directory: 'apple', status: 'active', listingUrl: null }], notice: null, canEmail: false });
  assert.equal(await onCardChanged('a@x.co', c, next, now, s.d), 'noticed');
  assert.equal(s.sent.length, 0);
  assert.equal(s.state.notice!.emailed_at, null);

  // the send fails: notice saved, email can be tried at the next change
  s = deps({ statuses: [{ directory: 'apple', status: 'active', listingUrl: null }], notice: null, sendFails: true });
  assert.equal(await onCardChanged('a@x.co', c, next, now, s.d), 'noticed');
  assert.equal(s.state.notice!.emailed_key, null);

  // never throws
  const broken: ChangeDeps = { ...s.d, statuses: async () => { throw new Error('db down'); } };
  const origErr = console.error; console.error = () => undefined;
  assert.equal(await onCardChanged('a@x.co', c, next, now, broken), 'failed');
  console.error = origErr;

  assert.equal(reminderKey(['phone'], changedKit), 'phone=052-9999999');
  console.log('listings kit checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
