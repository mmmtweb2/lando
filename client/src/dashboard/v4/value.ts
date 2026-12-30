// The home's value panel (README part 187): the words for GET /api/me/value-summary. Pure: no React, so
// scripts/test-value-summary.ts checks that the chips always add up to the headline and that nothing is made up.
// The definitions themselves live on the server (src/services/valueSummary.ts); this file only says them.

export type GoogleReason = 'not_in_plan' | 'not_connected' | 'needs_reconnect' | 'no_location' | 'failed' | 'no_data';

export interface ValueSummary {
  period: { days: number; from: string; to: string; tz: string };
  site: { included: true; forms: number; clicks: number; whatsapp: number; calls: number } | { included: false; reason: 'no_site' };
  google:
    | { included: true; from: string; through: string; calls: number; messages: number | null; bookings: number | null; website: number; directions: number; views: number }
    | { included: false; reason: GoogleReason };
  total: number;
  previous: { total: number; from: string; to: string } | null;
}

const n = (x: number) => x.toLocaleString('he-IL');

/** 'YYYY-MM-DD' -> "27 בדצמבר" (a calendar day: no time zone shift). */
export function fmtDay(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  try { return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', timeZone: 'UTC' }); } catch { return day; }
}

export interface Chip { key: string; label: string; value: number; source: 'site' | 'google' }

/** The breakdown under the headline. Their sum is ALWAYS the headline (only included parts, only counted metrics). */
export function valueChips(v: ValueSummary): Chip[] {
  const out: Chip[] = [];
  if (v.site.included) {
    out.push({ key: 'site.forms', label: 'טפסים מהאתר', value: v.site.forms, source: 'site' });
    out.push({ key: 'site.clicks', label: 'לחיצות על וואטסאפ וחיוג באתר', value: v.site.clicks, source: 'site' });
  }
  if (v.google.included) {
    out.push({ key: 'google.calls', label: 'לחיצות על חיוג מגוגל', value: v.google.calls, source: 'google' });
    if (v.google.messages !== null) out.push({ key: 'google.messages', label: 'הודעות מגוגל', value: v.google.messages, source: 'google' });
  }
  return out;
}

/** "עוד מגוגל": what Google reports that is NOT an inquiry here (never added to the headline). null = nothing to say. */
export function moreFromGoogle(v: ValueSummary): string | null {
  if (!v.google.included) return null;
  const g = v.google;
  const parts = [
    `${n(g.website)} כניסות לאתר מגוגל`,
    `${n(g.directions)} בקשות הגעה`,
    ...(g.bookings ? [`${n(g.bookings)} הזמנות דרך גוגל`] : []),
    `${n(g.views)} צפיות בכרטיס`,
  ];
  return parts.join(' · ');
}

/** Why Google is not in the number. null = Google is included, or this account has no Google part (pages only). */
export function googleMissingLine(v: ValueSummary): string | null {
  if (v.google.included || v.google.reason === 'not_in_plan') return null;
  const why: Record<Exclude<GoogleReason, 'not_in_plan'>, string> = {
    not_connected: 'הכרטיס בגוגל עוד לא מחובר',
    needs_reconnect: 'החיבור לכרטיס בגוגל נותק',
    no_location: 'עוד לא נבחר העסק בחשבון הגוגל',
    failed: 'גוגל לא ענתה לנו כרגע. ננסה שוב בהמשך',
    no_data: 'גוגל עוד לא שלחה נתונים לימים האלה',
  };
  const what = v.site.included ? 'המספר כולל רק את האתר' : 'אין כאן עדיין מספרים';
  return `${what}. הנתונים מגוגל לא כלולים: ${why[v.google.reason]}.`;
}

/** "נתוני גוגל עד 27 בדצמבר": the last day Google actually sent. */
export function googleThroughLine(v: ValueSummary): string | null {
  if (!v.google.included) return null;
  return `נתוני גוגל עד ${fmtDay(v.google.through)}. גוגל מעדכנת באיחור של 2-3 ימים.`;
}

export function periodLine(v: ValueSummary): string {
  return `מ-${fmtDay(v.period.from)} עד היום`;
}

/** The earlier 30 days, only when the server found complete data for them. */
export function previousLine(v: ValueSummary): string | null {
  if (!v.previous) return null;
  return `ב-30 הימים שלפני כן: ${n(v.previous.total)}`;
}

/** The "?" bubble: exactly what is counted, for THIS account (no Google sentence for a pages-only account). */
export function valueHelp(v: ValueSummary): string {
  const s: string[] = ['30 הימים האחרונים, לפי שעון ישראל.'];
  if (v.site.included) s.push('מהאתר: טפסים שנשלחו עם פרטי קשר, ולחיצות על כפתורי הוואטסאפ והחיוג. לחיצה היא לא בהכרח שיחה.');
  if (v.google.included) {
    s.push(`מגוגל: לחיצות על "חיוג"${v.google.messages !== null ? ' והודעות' : ''} מהכרטיס, לפי הדוח של גוגל.`);
    if (v.google.messages === null) s.push('גוגל לא מסרה את מספר ההודעות, ולכן הן לא נספרות.');
    s.push('כניסות לאתר מגוגל לא נספרות במספר, כדי שאותו לקוח לא ייספר פעמיים.');
  } else if (v.google.reason !== 'not_in_plan') {
    s.push('הנתונים מגוגל לא כלולים כרגע.');
  }
  s.push('לא מוסיפים הערכות: רק מה שנרשם.');
  return s.join(' ');
}

/** A sample for the preview (?preview=ongoing). `&value=nogoogle` shows Google not connected. */
export function sampleValue(flag: string | null, now: Date = new Date()): ValueSummary {
  const day = (d: number) => { const t = new Date(now.getTime() - d * 86400e3); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
  const period = { days: 30, from: day(29), to: day(0), tz: 'Asia/Jerusalem' };
  const site = { included: true as const, forms: 4, clicks: 7, whatsapp: 5, calls: 2 };
  if (flag === 'nogoogle') return { period, site, google: { included: false, reason: 'not_connected' }, total: 11, previous: null };
  return {
    period, site,
    google: { included: true, from: period.from, through: day(3), calls: 6, messages: null, bookings: null, website: 23, directions: 9, views: 1840 },
    total: 17, previous: { total: 12, from: day(59), to: day(30) },
  };
}
