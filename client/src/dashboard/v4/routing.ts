// Dashboard v4: where a URL lands. Pure: no React, no network.
//
// `?area=` stays the one URL parameter, so every existing deep link keeps working: the five tabs are new values
// (home, site, google, reviews, more), the screens inside a tab are values too (inquiries, settings, listings…),
// and every old area name of the earlier dashboards is mapped to its new place below. The older one-shot links
// (?leads=1, ?renew=<id>, ?bundles=1, ?upgrade=1, ?screen=card|automation, ?gbp=<result>) land as before.
// `?site=<page id>` picks one site in an account with several.

import type { TabId } from './ia';

export type ScreenId =
  | 'inquiries' | 'automation' | 'activity' | 'settings' | 'credits' | 'team' | 'help'
  | 'listings' | 'competitors' | 'connection' | 'approve' | 'promote'
  | 'answered'
  | 'external' | 'contentkits';

export interface Route { tab: TabId; screen: ScreenId | null; site: string | null }

export const SCREEN_TAB: Record<ScreenId, TabId> = {
  inquiries: 'more', automation: 'more', activity: 'more', settings: 'more', credits: 'more', team: 'more', help: 'more',
  listings: 'google', competitors: 'google', connection: 'google', approve: 'google', promote: 'google',
  answered: 'reviews',
  external: 'site', contentkits: 'site',
};

const TABS: readonly TabId[] = ['home', 'site', 'google', 'reviews', 'more'];

/**
 * Every area name the earlier dashboards used (shell/areas.ts AreaId, and `plan`), and where it lives now.
 * The emails link to ?area=reviews, ?area=listings, ?area=inquiries, ?area=connection (README part 174).
 */
export const LEGACY_AREA: Record<string, { tab: TabId; screen?: ScreenId }> = {
  home: { tab: 'home' }, setup: { tab: 'home' },
  reviews: { tab: 'reviews' },
  site: { tab: 'site' }, pages: { tab: 'site' }, content: { tab: 'site' },
  business: { tab: 'google' }, profile: { tab: 'google', screen: 'connection' }, listings: { tab: 'google', screen: 'listings' },
  promote: { tab: 'google', screen: 'promote' },
  automation: { tab: 'more', screen: 'automation' }, activity: { tab: 'more', screen: 'activity' },
  extras: { tab: 'more' }, more: { tab: 'more' }, progress: { tab: 'more' },
  inquiries: { tab: 'more', screen: 'inquiries' }, leads: { tab: 'more', screen: 'inquiries' },
  settings: { tab: 'more', screen: 'settings' }, plan: { tab: 'more', screen: 'settings' },
  credits: { tab: 'more', screen: 'credits' },
};

export const HOME: Route = { tab: 'home', screen: null, site: null };

/** The route a query string asks for. Unknown values land on the home, never on an error. */
export function routeFromQuery(search: string): Route {
  let q: URLSearchParams;
  try { q = new URLSearchParams(search); } catch { return HOME; }
  const site = q.get('site') || null;
  const a = q.get('area');
  if (a) {
    if ((TABS as readonly string[]).includes(a)) return { tab: a as TabId, screen: null, site };
    if (a in SCREEN_TAB) return { tab: SCREEN_TAB[a as ScreenId], screen: a as ScreenId, site };
    const old = LEGACY_AREA[a];
    if (old) return { tab: old.tab, screen: old.screen ?? null, site };
  }
  if (q.get('leads') === '1') return { tab: 'more', screen: 'inquiries', site };
  if (q.get('renew')) return { tab: 'site', screen: null, site: q.get('renew') };
  if (q.get('bundles') === '1' || q.get('upgrade') === '1') return { tab: 'more', screen: 'credits', site };
  const screen = q.get('screen');
  if (screen === 'card') return { tab: 'google', screen: null, site };
  if (screen === 'automation') return { tab: 'more', screen: 'automation', site };
  if (q.has('gbp')) return { tab: 'google', screen: 'connection', site };
  return { tab: 'home', screen: null, site };
}

/** The `?area=` value of a route (null = the home, which needs none). */
export const areaValue = (r: Route): string | null => r.screen ?? (r.tab === 'home' ? null : r.tab);

/** The query string for a route; one-shot deep-link params are dropped, everything else (?preview=, ?dash=…) stays. */
export function queryFor(search: string, r: Route): string {
  const q = new URLSearchParams(search);
  for (const k of ['leads', 'screen', 'renew']) q.delete(k);
  const a = areaValue(r);
  if (a) q.set('area', a); else q.delete('area');
  if (r.site) q.set('site', r.site); else q.delete('site');
  const s = q.toString();
  return s ? `?${s}` : '';
}

export const sameRoute = (a: Route, b: Route) => a.tab === b.tab && a.screen === b.screen && a.site === b.site;

/** The editor, in the same tab, opened straight at one tool (LandingViewer reads `focus`). */
export type EditorFocus = 'colors' | 'hero-image' | 'gallery' | 'google-photos' | 'contact' | 'logo' | 'category' | 'languages' | 'sections' | 'texts' | 'faq' | 'services' | 'refresh';
export const editorHref = (slug: string, focus?: EditorFocus) =>
  `/p/${encodeURIComponent(slug)}?edit=1${focus ? `&focus=${focus}` : ''}`;
