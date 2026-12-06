// First-touch marketing source (README part 161). Remembered in this browser on the visitor's FIRST page
// view and sent once with the sign-up (POST /api/users/auth -> user_profiles.signup_source), so the admin
// funnel can say which channel brought each account: utm_source ("prospect", "whatsapp"…), "referral" for
// a ?ref= link, the referring site, or "direct". Nothing personal is stored. Never throws.

const KEY = 'pagey_first_touch';
const SAFE = /^[\p{L}\p{N} ._+\-%]{1,60}$/u;

function read(): string | null { try { return window.localStorage.getItem(KEY); } catch { return null; } }

/** The source this URL + referrer point to. Exported for tests. */
export function sourceFrom(search: string, referrer: string, ownHost: string): string {
  const q = new URLSearchParams(search);
  const utm = (q.get('utm_source') ?? '').trim();
  if (utm && SAFE.test(utm)) return utm.toLowerCase().slice(0, 60);
  if (q.get('ref')) return 'referral';
  try {
    const host = referrer ? new URL(referrer).hostname.toLowerCase() : '';
    if (host && host !== ownHost.toLowerCase() && !host.endsWith(`.${ownHost.toLowerCase()}`) && SAFE.test(host)) return host.slice(0, 60);
  } catch { /* not a URL */ }
  return 'direct';
}

/** Call on every page view; only the first one in this browser is kept. */
export function captureFirstTouch(): void {
  try {
    if (read()) return;
    window.localStorage.setItem(KEY, sourceFrom(window.location.search, document.referrer, window.location.hostname));
  } catch { /* storage blocked: the account's source stays unknown */ }
}

/** What to send with the sign-up. */
export function firstTouchSource(): string | null {
  const v = read();
  return v && SAFE.test(v) ? v : null;
}
