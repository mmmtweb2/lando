// The home's value panel (README part 187): how many people reached out, total and by source. Pure: no network,
// no database, so scripts/test-value-summary.ts checks every rule here.
//
// THE DEFINITIONS (the panel and its "?" bubble say exactly this):
//   period        the last 30 days in Israel time: from 00:00 (Asia/Jerusalem) of the day 29 days ago until now.
//   site          forms = contact forms sent from the account's Pagey sites (rows in `leads`, real contact details);
//                 clicks = clicks on the sites' WhatsApp and call buttons (`lead_events` whatsapp | call, smoke tests
//                 excluded), plus the same clicks reported by the tracking code on the owner's own website.
//                 Email clicks and outside links are NOT counted. A click is a click: it is never called a call.
//   google        Business Profile Performance API, daily values, the listing's own calendar days.
//                 calls = CALL_CLICKS ("לחיצות על חיוג מגוגל"), messages = BUSINESS_CONVERSATIONS (null when Google
//                 refused the metric). Outside the headline: WEBSITE_CLICKS, BUSINESS_DIRECTION_REQUESTS,
//                 BUSINESS_BOOKINGS (when Google sent it), and impressions (search + maps) as "צפיות בכרטיס".
//                 Google's numbers lag 2-3 days. `through` = the LAST DAY GOOGLE SENT A NON-ZERO VALUE for any metric
//                 (impressions are almost never 0 on a live listing). The Google part covers [period start, through]
//                 only, and the panel says "נתוני גוגל עד <through>". Nothing is estimated or filled in.
//   headline      site forms + site clicks + Google call clicks + Google messages, only from the parts that are
//                 included. Website clicks from Google are NOT in it (that visit may be the same person who then sent
//                 the form or clicked WhatsApp on the site), so nobody is counted twice by us.
//   previous      the same windows moved back exactly 30 days, shown only when every included part has complete
//                 data for it: the site was live for the whole earlier window, and Google sent data for it.
//                 Otherwise null: no comparison at all.

export const VALUE_TZ = 'Asia/Jerusalem';
export const VALUE_DAYS = 30;
/** How far back the Google request reaches: the current window and the previous one. */
export const GOOGLE_FETCH_DAYS = VALUE_DAYS * 2;

// ── days in Israel time ──────────────────────────────────────────────────────────

const pad = (n: number) => String(n).padStart(2, '0');

/** The calendar day (YYYY-MM-DD) of an instant, in Israel. */
export function jerDay(d: Date): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: VALUE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return `${g('year')}-${g('month')}-${g('day')}`;
}

/** day + n calendar days. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

function offsetMinutes(at: Date): number {
  const off = new Intl.DateTimeFormat('en-US', { timeZone: VALUE_TZ, timeZoneName: 'longOffset' }).formatToParts(at).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+02:00';
  const mm = /GMT([+-])(\d{2}):(\d{2})/.exec(off);
  return mm ? (mm[1] === '-' ? -1 : 1) * (Number(mm[2]) * 60 + Number(mm[3])) : 120;
}

/** The UTC instant of 00:00 in Israel on `day` (DST-safe: the offset is the one in force at that midnight). */
export function jerMidnight(day: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  let t = guess - offsetMinutes(new Date(guess)) * 60_000;
  t = guess - offsetMinutes(new Date(t)) * 60_000;
  return new Date(t);
}

export interface Window { from: Date; to: Date; firstDay: string; lastDay: string }
export interface SiteWindows { today: string; cur: Window; prev: Window }

/**
 * The site's two windows. cur = [00:00 of today-29, now]. prev = the same, 30 calendar days earlier: from 00:00 of
 * today-59 until the same clock time on today-30 (so both have the same length, a fair comparison).
 */
export function siteWindows(now: Date): SiteWindows {
  const today = jerDay(now);
  const first = addDays(today, -(VALUE_DAYS - 1));
  const sinceMidnight = now.getTime() - jerMidnight(today).getTime();
  const prevFirst = addDays(first, -VALUE_DAYS);
  const prevLast = addDays(today, -VALUE_DAYS);
  return {
    today,
    cur: { from: jerMidnight(first), to: now, firstDay: first, lastDay: today },
    prev: { from: jerMidnight(prevFirst), to: new Date(jerMidnight(prevLast).getTime() + sinceMidnight), firstDay: prevFirst, lastDay: prevLast },
  };
}

/** The Google request's range: from the previous window's first day until yesterday. */
export function googleFetchRange(now: Date): { from: string; to: string } {
  const today = jerDay(now);
  return { from: addDays(today, -(GOOGLE_FETCH_DAYS - 1)), to: addDays(today, -1) };
}

// ── Google ───────────────────────────────────────────────────────────────────────

export interface GoogleDaily { metrics: Record<string, Record<string, number>>; requested: string[]; from: string; to: string }

/** The last day Google sent a non-zero value for any metric, not after `cap`. null = no data at all. */
export function googleThrough(g: GoogleDaily, cap: string = g.to): string | null {
  let last: string | null = null;
  for (const series of Object.values(g.metrics)) {
    for (const [day, v] of Object.entries(series)) if (v > 0 && day <= cap && (!last || day > last)) last = day;
  }
  return last;
}

function sum(series: Record<string, number> | undefined, from: string, to: string): number {
  let n = 0;
  for (const [day, v] of Object.entries(series ?? {})) if (day >= from && day <= to) n += v;
  return n;
}
const IMPRESSIONS = ['BUSINESS_IMPRESSIONS_DESKTOP_MAPS', 'BUSINESS_IMPRESSIONS_DESKTOP_SEARCH', 'BUSINESS_IMPRESSIONS_MOBILE_MAPS', 'BUSINESS_IMPRESSIONS_MOBILE_SEARCH'];

export interface GooglePart {
  included: true;
  /** first and last day counted (the listing's calendar days) */
  from: string; through: string;
  calls: number;
  /** null = Google did not give this metric (it is then not in the headline, and the bubble says so) */
  messages: number | null;
  bookings: number | null;
  website: number; directions: number; views: number;
}
export type GoogleReason = 'not_in_plan' | 'not_connected' | 'needs_reconnect' | 'no_location' | 'failed' | 'no_data';
export interface GoogleMissing { included: false; reason: GoogleReason }

function googleIn(g: GoogleDaily, from: string, to: string): Omit<GooglePart, 'included' | 'from' | 'through'> {
  const has = (m: string) => g.requested.includes(m);
  return {
    calls: sum(g.metrics.CALL_CLICKS, from, to),
    messages: has('BUSINESS_CONVERSATIONS') ? sum(g.metrics.BUSINESS_CONVERSATIONS, from, to) : null,
    bookings: has('BUSINESS_BOOKINGS') ? sum(g.metrics.BUSINESS_BOOKINGS, from, to) : null,
    website: sum(g.metrics.WEBSITE_CLICKS, from, to),
    directions: sum(g.metrics.BUSINESS_DIRECTION_REQUESTS, from, to),
    views: IMPRESSIONS.reduce((n, m) => n + sum(g.metrics[m], from, to), 0),
  };
}

// ── the summary ──────────────────────────────────────────────────────────────────

export interface SiteCounts { forms: number; whatsapp: number; calls: number }
export interface SitePart { included: true; forms: number; clicks: number; whatsapp: number; calls: number }
export interface SiteMissing { included: false; reason: 'no_site' }

export interface ValueSummary {
  period: { days: number; from: string; to: string; tz: string };
  site: SitePart | SiteMissing;
  google: GooglePart | GoogleMissing;
  /** the headline: only from the included parts */
  total: number;
  /** the same windows 30 days earlier; null = not complete for every included part (no comparison) */
  previous: { total: number; from: string; to: string } | null;
}

export interface SummaryInput {
  now: Date;
  /** null = the account has no live site and no tracked website (the site part is left out) */
  site: { cur: SiteCounts; prev: SiteCounts; liveSince: Date | null } | null;
  google: GoogleDaily | GoogleReason;
}

const siteTotal = (c: SiteCounts) => c.forms + c.whatsapp + c.calls;

export function summarize(i: SummaryInput): ValueSummary {
  const w = siteWindows(i.now);
  const period = { days: VALUE_DAYS, from: w.cur.firstDay, to: w.today, tz: VALUE_TZ };

  const site: SitePart | SiteMissing = i.site
    ? { included: true, forms: i.site.cur.forms, clicks: i.site.cur.whatsapp + i.site.cur.calls, whatsapp: i.site.cur.whatsapp, calls: i.site.cur.calls }
    : { included: false, reason: 'no_site' };

  let google: GooglePart | GoogleMissing;
  let gPrev: number | null = null;
  if (typeof i.google === 'string') {
    google = { included: false, reason: i.google };
  } else {
    const through = googleThrough(i.google, addDays(w.today, -1));
    if (!through || through < w.cur.firstDay) {
      google = { included: false, reason: 'no_data' };
    } else {
      google = { included: true, from: w.cur.firstDay, through, ...googleIn(i.google, w.cur.firstDay, through) };
      // the previous Google window: the same days moved back 30, inside what was fetched, with data Google sent
      const pFrom = addDays(w.cur.firstDay, -VALUE_DAYS), pTo = addDays(through, -VALUE_DAYS);
      if (pFrom >= i.google.from) {
        const p = googleIn(i.google, pFrom, pTo);
        const anyData = Object.values(i.google.metrics).some((s) => Object.entries(s).some(([d, v]) => v > 0 && d >= pFrom && d <= pTo));
        if (anyData) gPrev = p.calls + (google.messages === null ? 0 : p.messages ?? 0);
      }
    }
  }

  const gNow = google.included ? google.calls + (google.messages ?? 0) : 0;
  const total = (site.included ? site.forms + site.clicks : 0) + gNow;

  let previous: ValueSummary['previous'] = null;
  const anyPart = site.included || google.included;
  const siteOk = !site.included || (!!i.site?.liveSince && i.site.liveSince.getTime() <= w.prev.from.getTime());
  const googleOk = !google.included || gPrev !== null;
  if (anyPart && siteOk && googleOk) {
    previous = {
      total: (site.included && i.site ? siteTotal(i.site.prev) : 0) + (google.included ? gPrev ?? 0 : 0),
      from: w.prev.firstDay, to: w.prev.lastDay,
    };
  }
  return { period, site, google, total, previous };
}
