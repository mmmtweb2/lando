// Run: npx tsx scripts/test-value-summary.ts
// README part 187: the home's value panel. The exact definitions (src/services/valueSummary.ts): the last 30 days in
// Israel time; site = forms + WhatsApp/call clicks; Google = call clicks + messages up to the last day Google sent;
// website clicks never in the headline; Google missing = said, never 0; a comparison only with complete data.
import assert from 'node:assert/strict';
import {
  addDays, googleFetchRange, googleThrough, jerDay, jerMidnight, siteWindows, summarize, type GoogleDaily,
} from '../src/services/valueSummary';
import { GbpError, fetchDailySeries, parseDaily, setReadRetryForTests } from '../src/services/gbpGoogle';
import {
  fmtDay, googleMissingLine, googleThroughLine, moreFromGoogle, previousLine, valueChips, valueHelp, type ValueSummary,
} from '../client/src/dashboard/v4/value';
import { bidiParts } from '../client/src/dashboard/v4/bidi';

// ── days and windows in Asia/Jerusalem ──
assert.equal(jerDay(new Date('2026-12-29T22:30:00Z')), '2026-12-30', '00:30 in Israel is already the next day');
assert.equal(jerDay(new Date('2026-12-29T21:59:00Z')), '2026-12-29');
assert.equal(jerMidnight('2026-12-30').toISOString(), '2026-12-29T22:00:00.000Z', 'winter: UTC+2');
assert.equal(jerMidnight('2026-07-01').toISOString(), '2026-06-30T21:00:00.000Z', 'summer: UTC+3');
assert.equal(jerMidnight('2026-03-27').toISOString(), '2026-03-26T22:00:00.000Z', 'the DST day starts at +2');
assert.equal(jerMidnight('2026-03-28').toISOString(), '2026-03-27T21:00:00.000Z', 'the day after starts at +3');
assert.equal(addDays('2026-03-01', -1), '2026-02-28');
assert.equal(addDays('2026-12-31', 1), '2027-01-01');

const NOW = new Date('2026-12-30T10:00:00Z');   // 12:00 in Israel
{
  const w = siteWindows(NOW);
  assert.equal(w.today, '2026-12-30');
  assert.equal(w.cur.firstDay, '2026-12-01', '30 days including today');
  assert.equal(w.cur.from.toISOString(), '2026-11-30T22:00:00.000Z', 'from 00:00 Israel time');
  assert.equal(w.cur.to.getTime(), NOW.getTime());
  assert.equal(w.prev.firstDay, '2026-11-01');
  assert.equal(w.prev.from.toISOString(), '2026-10-31T22:00:00.000Z');
  assert.equal(w.prev.to.toISOString(), '2026-11-30T10:00:00.000Z', 'the same clock time 30 days earlier');
  assert.equal(w.prev.to.getTime() - w.prev.from.getTime(), w.cur.to.getTime() - w.cur.from.getTime(), 'both windows have the same length');
  assert.ok(w.prev.to.getTime() <= w.cur.from.getTime(), 'the windows never overlap');
}
{
  // just after midnight in Israel (still the 30th in UTC): the window moves with Israel's day, not UTC's
  const w = siteWindows(new Date('2026-12-30T22:30:00Z'));
  assert.equal(w.today, '2026-12-31');
  assert.equal(w.cur.firstDay, '2026-12-02');
  assert.equal(w.cur.from.toISOString(), '2026-12-01T22:00:00.000Z');
}
assert.deepEqual(googleFetchRange(NOW), { from: '2026-11-01', to: '2026-12-29' }, 'Google: both windows, until yesterday');

// ── Google daily series ──
function daily(values: Record<string, Record<string, number>>, opts: { messages?: boolean } = {}): GoogleDaily {
  const requested = ['CALL_CLICKS', 'WEBSITE_CLICKS', 'BUSINESS_DIRECTION_REQUESTS', 'BUSINESS_IMPRESSIONS_MOBILE_SEARCH', 'BUSINESS_IMPRESSIONS_MOBILE_MAPS',
    ...(opts.messages === false ? [] : ['BUSINESS_CONVERSATIONS', 'BUSINESS_BOOKINGS'])];
  const metrics: Record<string, Record<string, number>> = {};
  for (const m of requested) metrics[m] = values[m] ?? {};
  return { metrics, requested, ...googleFetchRange(NOW) };
}
const everyDay = (from: string, to: string, v: number) => { const o: Record<string, number> = {}; for (let d = from; d <= to; d = addDays(d, 1)) o[d] = v; return o; };

// Google lags: data until the 27th, then zeros it reported for the 28th-29th (not real yet)
const lagged = daily({
  BUSINESS_IMPRESSIONS_MOBILE_SEARCH: { ...everyDay('2026-11-01', '2026-12-27', 10), '2026-12-28': 0, '2026-12-29': 0 },
  BUSINESS_IMPRESSIONS_MOBILE_MAPS: everyDay('2026-11-01', '2026-12-27', 5),
  CALL_CLICKS: { '2026-11-05': 2, '2026-12-03': 1, '2026-12-20': 2, '2026-12-27': 1, '2026-11-30': 9 },
  BUSINESS_CONVERSATIONS: { '2026-12-10': 2 },
  WEBSITE_CLICKS: { '2026-12-05': 40, '2026-11-10': 3 },
  BUSINESS_DIRECTION_REQUESTS: { '2026-12-06': 4 },
});
assert.equal(googleThrough(lagged), '2026-12-27', 'the last day Google sent a non-zero value');
assert.equal(googleThrough(daily({ CALL_CLICKS: { '2026-12-30': 5 } }), '2026-12-29'), null, 'today is never counted (capped at yesterday)');

const SITE = { cur: { forms: 3, whatsapp: 4, calls: 1 }, prev: { forms: 2, whatsapp: 1, calls: 1 }, liveSince: new Date('2026-06-01T00:00:00Z') };
{
  const v = summarize({ now: NOW, site: SITE, google: lagged });
  assert.ok(v.google.included);
  if (!v.google.included) throw new Error('unreachable');
  assert.equal(v.google.from, '2026-12-01'); assert.equal(v.google.through, '2026-12-27');
  assert.equal(v.google.calls, 4, 'only the days inside [period start, through]: 1 + 2 + 1 (not the 30.11)');
  assert.equal(v.google.messages, 2);
  assert.equal(v.google.website, 40, 'website clicks are reported...');
  assert.equal(v.total, 3 + 4 + 1 + 4 + 2, '...but never added to the headline (no double counting)');
  assert.equal(v.google.directions, 4);
  assert.equal(v.google.views, 27 * 15, 'views = search + maps impressions in the window');
  assert.deepEqual(v.period, { days: 30, from: '2026-12-01', to: '2026-12-30', tz: 'Asia/Jerusalem' });
  // previous: site [11-01, 11-30 at 12:00) and Google [11-01, 11-27]
  assert.deepEqual(v.previous, { total: 2 + 1 + 1 + 2, from: '2026-11-01', to: '2026-11-30' }, 'the 30.11 calls are past Google\'s matching window (through - 30)');
  // the client's chips always add up to the headline
  const chips = valueChips(v as ValueSummary);
  assert.equal(chips.reduce((n, c) => n + c.value, 0), v.total);
  assert.deepEqual(chips.map((c) => c.label), ['טפסים מהאתר', 'לחיצות על וואטסאפ וחיוג באתר', 'לחיצות על חיוג מגוגל', 'הודעות מגוגל']);
  assert.ok(!chips.some((c) => /שיחות/.test(c.label)), 'a click is never called a call');
  assert.equal(googleThroughLine(v as ValueSummary), 'נתוני גוגל עד 27 בדצמבר. גוגל מעדכנת באיחור של 2-3 ימים.');
  assert.match(moreFromGoogle(v as ValueSummary)!, /40 כניסות לאתר מגוגל · 4 בקשות הגעה · 405 צפיות בכרטיס/);
  assert.equal(googleMissingLine(v as ValueSummary), null);
  assert.match(valueHelp(v as ValueSummary), /כניסות לאתר מגוגל לא נספרות/);
}

// Google refused the messages metric: no messages chip, and the bubble says so (never a made-up 0)
{
  const v = summarize({ now: NOW, site: SITE, google: daily({ BUSINESS_IMPRESSIONS_MOBILE_SEARCH: everyDay('2026-11-01', '2026-12-28', 3), CALL_CLICKS: { '2026-12-10': 3 } }, { messages: false }) });
  if (!v.google.included) throw new Error('google expected');
  assert.equal(v.google.messages, null);
  assert.equal(v.total, 8 + 3);
  assert.ok(!valueChips(v as ValueSummary).some((c) => c.key === 'google.messages'));
  assert.match(valueHelp(v as ValueSummary), /לא מסרה את מספר ההודעות/);
}

// Google not connected / failed: site only, said in words, no comparison claimed for Google
for (const reason of ['not_connected', 'needs_reconnect', 'no_location', 'failed'] as const) {
  const v = summarize({ now: NOW, site: SITE, google: reason });
  assert.deepEqual(v.google, { included: false, reason });
  assert.equal(v.total, 8, `${reason}: the site only`);
  assert.equal(valueChips(v as ValueSummary).length, 2);
  assert.match(googleMissingLine(v as ValueSummary)!, /^המספר כולל רק את האתר\. הנתונים מגוגל לא כלולים: /);
  assert.equal(googleThroughLine(v as ValueSummary), null);
  assert.equal(moreFromGoogle(v as ValueSummary), null);
}
// pages-only: no Google sentence at all
{
  const v = summarize({ now: NOW, site: SITE, google: 'not_in_plan' });
  assert.equal(googleMissingLine(v as ValueSummary), null);
  assert.ok(!/גוגל/.test(valueHelp(v as ValueSummary)), 'a pages-only account hears nothing about Google');
  assert.deepEqual(v.previous, { total: 4, from: '2026-11-01', to: '2026-11-30' });
}
// Google sent nothing recent (through before the window): not included, "no_data"
{
  const v = summarize({ now: NOW, site: SITE, google: daily({ CALL_CLICKS: { '2026-11-10': 4 } }) });
  assert.deepEqual(v.google, { included: false, reason: 'no_data' });
  assert.equal(v.total, 8);
}
// no comparison: the site went live inside the earlier window
{
  const v = summarize({ now: NOW, site: { ...SITE, liveSince: new Date('2026-11-15T00:00:00Z') }, google: 'not_connected' });
  assert.equal(v.previous, null);
  assert.equal(previousLine(v as ValueSummary), null);
}
// no comparison: Google has no data for the earlier window
{
  const v = summarize({ now: NOW, site: SITE, google: daily({ BUSINESS_IMPRESSIONS_MOBILE_SEARCH: everyDay('2026-12-05', '2026-12-28', 3), CALL_CLICKS: { '2026-12-10': 1 } }) });
  assert.ok(v.google.included);
  assert.equal(v.previous, null, 'Google listing without data a month ago: no comparison');
}
// no site and no Google: nothing to show as a number
{
  const v = summarize({ now: NOW, site: null, google: 'not_connected' });
  assert.equal(v.total, 0); assert.equal(v.previous, null);
  assert.equal(valueChips(v as ValueSummary).length, 0);
  assert.match(googleMissingLine(v as ValueSummary)!, /^אין כאן עדיין מספרים/);
}
// liveSince exactly on the earlier window's first instant counts as complete
{
  const v = summarize({ now: NOW, site: { ...SITE, liveSince: siteWindows(NOW).prev.from }, google: 'not_in_plan' });
  assert.ok(v.previous);
}

// ── parsing Google's answer ──
{
  const resp = { multiDailyMetricTimeSeries: [{ dailyMetricTimeSeries: [
    { dailyMetric: 'CALL_CLICKS', timeSeries: { datedValues: [{ date: { year: 2026, month: 12, day: 1 }, value: '3' }, { date: { year: 2026, month: 12, day: 2 } }] } },
    { dailyMetric: 'SOMETHING_ELSE', timeSeries: { datedValues: [{ date: { year: 2026, month: 12, day: 1 }, value: '9' }] } },
  ] }] };
  const d = parseDaily(resp, ['CALL_CLICKS', 'WEBSITE_CLICKS']);
  assert.deepEqual(d.metrics, { CALL_CLICKS: { '2026-12-01': 3, '2026-12-02': 0 }, WEBSITE_CLICKS: {} });
}
void (async () => {
  setReadRetryForTests({ retries: 0 });
  const calls: string[] = [];
  const f = (async (url: string) => {
    calls.push(url);
    if (url.includes('BUSINESS_CONVERSATIONS')) return new Response(JSON.stringify({ error: { message: 'bad metric', status: 'INVALID_ARGUMENT' } }), { status: 400 });
    return new Response(JSON.stringify({ multiDailyMetricTimeSeries: [] }), { status: 200 });
  }) as typeof fetch;
  const d = await fetchDailySeries('tok', 'locations/123', '2026-11-01', '2026-12-29', f);
  assert.equal(calls.length, 2, 'a 400 on the optional metrics: asked again without them');
  assert.ok(!d.requested.includes('BUSINESS_CONVERSATIONS'), 'messages are then unknown, not 0');
  assert.match(calls[0], /dailyRange\.start_date\.month=11/);
  await assert.rejects(fetchDailySeries('tok', 'bad', '2026-11-01', '2026-12-29', f), GbpError);
  console.log('value summary: Google fetch checks passed');
})().catch((e) => { console.error(e); process.exit(1); });

// ── words ──
assert.equal(fmtDay('2026-12-27'), '27 בדצמבר');
assert.deepEqual(bidiParts('840 · 1,840 צפיות').filter((p) => p.ltr).map((p) => p.text), ['840', '1,840'], 'a thousands separator stays inside the number');
assert.deepEqual(bidiParts('שירות 2, 3').filter((p) => p.ltr).map((p) => p.text), [], 'a list comma is not a thousands separator');

console.log('value summary: all checks passed');
