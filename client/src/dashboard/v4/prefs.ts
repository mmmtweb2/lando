// Dashboard v4: what this person chose, remembered in this browser per account email.
// Storage can throw (private windows, blocked site data): then the default, and nothing breaks.
//
//   large – "תצוגה גדולה" (19px text, 56px targets) in הגדרות
//   old   – "לדשבורד הקודם": this person went back to the earlier dashboard (the fallback, per user)
//
// `?dash=v4` always opens the new dashboard and forgets "old"; `?dash=v3` (and v2 / v1) opens the earlier one.

const K = (name: string, email: string) => `pagey_v4_${name}:${email.toLowerCase()}`;

function read(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function write(key: string, v: string | null): void {
  try { if (v === null) window.localStorage.removeItem(key); else window.localStorage.setItem(key, v); } catch { /* this visit only */ }
}

export const readLarge = (email: string) => read(K('large', email)) === '1';
export const writeLarge = (email: string, on: boolean) => write(K('large', email), on ? '1' : null);

/** Is the new dashboard on for this person? The default is yes. */
export function v4Enabled(email: string, search: string = typeof window === 'undefined' ? '' : window.location.search): boolean {
  let dash: string | null = null;
  try { dash = new URLSearchParams(search).get('dash'); } catch { /* no query */ }
  if (dash === 'v4') { write(K('old', email), null); return true; }
  if (dash === 'v3' || dash === 'v2' || dash === 'v1') return false;
  return read(K('old', email)) !== '1';
}

/** "לדשבורד הקודם" (true) / "לדשבורד החדש" (false). The caller reloads the page. */
export function chooseOld(email: string, old: boolean): void {
  write(K('old', email), old ? '1' : null);
  // the earlier dashboards remember ?dash= under their own key; going back to the new one clears it
  if (!old) { try { window.localStorage.removeItem('pagey_dash'); } catch { /* fine */ } }
}
