// Team access (README part 154): which account the DASHBOARD shows. null = the signed-in person's own account;
// an owner's email = that owner's account, where the person is a member ("editor").
//
// The choice lives in this browser only (localStorage). The server decides everything: it checks the
// membership on every request and refuses any route a member may not use (src/middleware/actingAccount.ts).
// The header goes on every page and promotion call the DASHBOARD makes (/api/landing/..., /api/seo/...), so
// a call a member may not make (the subscription, Google connect, the journey) is refused by the server and the
// screen simply shows nothing for it, instead of quietly showing the member's OWN data. The page editor never
// sends it (the server finds the page's owner itself), and nor do account, payment, team and sign-in calls
// (/api/users, /api/payments, /api/team), which always belong to the signed-in person.

const KEY = 'pagey_acting_account';
export const ACCOUNT_HEADER = 'X-Pagey-Account';
const EVENT = 'pagey:acting-account';

export function getActingAccount(): string | null {
  try {
    const v = window.localStorage.getItem(KEY);
    return v && /^[^\s@]+@[^\s@]+$/.test(v) ? v.toLowerCase() : null;
  } catch { return null; }
}

export function setActingAccount(owner: string | null): void {
  try {
    if (owner) window.localStorage.setItem(KEY, owner.toLowerCase());
    else window.localStorage.removeItem(KEY);
  } catch { /* private mode: the choice lasts for this page only */ }
  try { window.dispatchEvent(new Event(EVENT)); } catch { /* no window */ }
}

export function onActingAccountChange(cb: () => void): () => void {
  window.addEventListener(EVENT, cb);
  return () => window.removeEventListener(EVENT, cb);
}

/** The owner email to send with this call, or null. Exported for tests. */
export function accountHeaderFor(url: string, pathname: string, acting: string | null): string | null {
  if (!acting || !pathname.startsWith('/dashboard')) return null;
  let path = url;
  try { path = new URL(url, 'http://x').pathname; } catch { /* relative */ }
  if (!path.startsWith('/api/landing/') && !path.startsWith('/api/seo/')) return null;
  return acting;
}

export function applyAccountHeader(url: string, set: (name: string, value: string) => void): void {
  if (typeof window === 'undefined') return;
  const v = accountHeaderFor(url, window.location.pathname, getActingAccount());
  if (v) set(ACCOUNT_HEADER, v);
}

/**
 * Is the dashboard showing someone else's account (team access)? Screens use it to HIDE what only the owner
 * may do, with a short note instead (the server refuses those calls anyway). The Dashboard drops a stored
 * choice that is no longer valid before any promotion screen renders.
 */
export function isMemberView(): boolean {
  if (typeof window === 'undefined') return false;
  return getActingAccount() !== null && window.location.pathname.startsWith('/dashboard');
}

/** README part 181: what a member sees when the server refuses a call in the owner's account. */
export const MEMBER_DENIED = 'הפעולה הזו זמינה רק לבעלי החשבון.';

/** Did the server refuse this call because the person is a member, not the owner (403 no_account_access / owner_only)? */
export function isMemberDenied(status: number, body: unknown): boolean {
  if (status !== 403 || !body || typeof body !== 'object') return false;
  const code = (body as { code?: unknown }).code;
  return code === 'no_account_access' || code === 'owner_only';
}

/** The short notes shown where an owner-only button would be. */
export const OWNER_ONLY = {
  connectGoogle: 'רק בעלי החשבון יכולים לחבר את כרטיס העסק בגוגל או לנתק אותו.',
  createPage: 'רק בעלי החשבון יכולים ליצור דפים חדשים.',
  publishPage: 'רק בעלי החשבון יכולים לפרסם את הדף.',
  chooseBusiness: 'רק בעלי החשבון יכולים לבחור את העסק ולחבר אותו לחשבון.',
} as const;
