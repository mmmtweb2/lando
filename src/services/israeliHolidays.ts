// Israeli holidays on which most businesses close, for the "add as closed" suggestion next to the
// special hours of the Google listing (docs/gbp-sync-spec.md, phase A). Pure, no I/O.
//
// A suggestion only: nothing here is ever saved or sent to Google by itself. The owner adds a day,
// can edit it, and saves.
//
// The dates are Gregorian days on which the holiday itself falls in Israel (one day of Sukkot, one of
// Pesach, no second days as in the diaspora), computed from the Hebrew calendar and checked against
// the published calendar. Hanukkah and Purim are deliberately absent: they are not closure days.
// Independence Day follows the Knesset rule: when 5 Iyar falls on Friday or Saturday it moves to the
// Thursday before, and when it falls on Monday it moves to Tuesday (so 2028 is 2 May).
// The table ends at the end of 2028: after that there are no suggestions until it is extended
// (README part 139).

export interface Holiday { id: string; name: string; date: string }

/** The first day of the year each table row belongs to, for the "table ends" check. */
export const HOLIDAYS_TABLE_FROM = '2026-01-01';
export const HOLIDAYS_TABLE_TO = '2028-12-31';

const H = (id: string, name: string, date: string): Holiday => ({ id, name, date });

export const HOLIDAYS: readonly Holiday[] = [
  // 5786 / 5787
  H('pesach', 'פסח', '2026-04-02'),
  H('pesach7', 'שביעי של פסח', '2026-04-08'),
  H('independence', 'יום העצמאות', '2026-04-22'),
  H('shavuot', 'שבועות', '2026-05-22'),
  H('rosh1', 'ראש השנה', '2026-09-12'),
  H('rosh2', 'ראש השנה (יום שני)', '2026-09-13'),
  H('yomkippur', 'יום כיפור', '2026-09-21'),
  H('sukkot', 'סוכות', '2026-09-26'),
  H('simchat', 'שמחת תורה', '2026-10-03'),
  // 5787 / 5788
  H('pesach', 'פסח', '2027-04-22'),
  H('pesach7', 'שביעי של פסח', '2027-04-28'),
  H('independence', 'יום העצמאות', '2027-05-12'),
  H('shavuot', 'שבועות', '2027-06-11'),
  H('rosh1', 'ראש השנה', '2027-10-02'),
  H('rosh2', 'ראש השנה (יום שני)', '2027-10-03'),
  H('yomkippur', 'יום כיפור', '2027-10-11'),
  H('sukkot', 'סוכות', '2027-10-16'),
  H('simchat', 'שמחת תורה', '2027-10-23'),
  // 5788 / 5789
  H('pesach', 'פסח', '2028-04-11'),
  H('pesach7', 'שביעי של פסח', '2028-04-17'),
  H('independence', 'יום העצמאות', '2028-05-02'),
  H('shavuot', 'שבועות', '2028-05-31'),
  H('rosh1', 'ראש השנה', '2028-09-21'),
  H('rosh2', 'ראש השנה (יום שני)', '2028-09-22'),
  H('yomkippur', 'יום כיפור', '2028-09-30'),
  H('sukkot', 'סוכות', '2028-10-05'),
  H('simchat', 'שמחת תורה', '2028-10-12'),
];

/** How far ahead the suggestions look. */
export const HOLIDAY_WINDOW_DAYS = 120;

export interface HolidaySuggestion { id: string; name: string; date: string }

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * The holidays from `now` (today included) up to `days` days ahead, in date order, leaving out days
 * the owner already has in their special hours (`existing`: YYYY-MM-DD).
 */
export function suggestHolidays(now: Date, existing: readonly string[] = [], days = HOLIDAY_WINDOW_DAYS): HolidaySuggestion[] {
  const from = dayOf(now);
  const to = dayOf(new Date(now.getTime() + days * 86_400_000));
  const have = new Set(existing);
  return HOLIDAYS
    .filter((h) => h.date >= from && h.date <= to && !have.has(h.date))
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((h) => ({ id: `${h.id}-${h.date}`, name: h.name, date: h.date }));
}

// ── Quiet hours on yom tov (README part 162) ────────────────────────────────
// Automatic posts and replies already hold back on Shabbat and at night (gbpPosts.quietNow). The same
// courtesy applies to the festival days on which work is forbidden: Rosh Hashana (both days), Yom
// Kippur, the first day of Sukkot, Shemini Atzeret/Simchat Torah, the first and seventh days of Pesach
// and Shavuot. Independence Day is in the table above but is not yom tov, so it is not quiet.
// The holiday itself is quiet until 21:00 (like Saturday; the night rule covers the rest), and its eve
// is quiet from 16:00 (like Friday afternoon). Outside 2026-2028 nothing is quiet because of a holiday.

export const YOM_TOV_IDS: readonly string[] = ['rosh1', 'rosh2', 'yomkippur', 'sukkot', 'simchat', 'pesach', 'pesach7', 'shavuot'];
const YOM_TOV_DATES: ReadonlySet<string> = new Set(HOLIDAYS.filter((h) => YOM_TOV_IDS.includes(h.id)).map((h) => h.date));
export const YOM_TOV_EVE_FROM_HOUR = 16;
export const YOM_TOV_UNTIL_HOUR = 21;

/** The calendar day (YYYY-MM-DD) and hour in Israel, whatever the server's clock zone is. */
export function israelDayHour(d: Date): { day: string; hour: number } {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' }).formatToParts(d);
  const get = (t: string) => p.find((x) => x.type === t)?.value ?? '';
  return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour') || 12) };
}

const nextDay = (day: string): string => new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

/** True on a yom tov (until 21:00 Israel time) and on its eve from 16:00. Pure. */
export function holidayQuietNow(d: Date): boolean {
  const { day, hour } = israelDayHour(d);
  if (YOM_TOV_DATES.has(day) && hour < YOM_TOV_UNTIL_HOUR) return true;
  return hour >= YOM_TOV_EVE_FROM_HOUR && YOM_TOV_DATES.has(nextDay(day));
}
