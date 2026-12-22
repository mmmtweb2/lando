import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Grid2x2, House, Globe, Star, type LucideIcon } from 'lucide-react';
import { LandoMark } from '../../components/Lando';
import { authFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { LeadsSummary } from '../../components/LeadsTable';
import { useSeoOverview } from '../useSeoOverview';
import { useAutopilot } from '../v3/autopilot/useAutopilot';
import { homeMode } from '../v3/autopilot/mode';
import { sampleFlag, sampleItems, samplePendingReplies, sampleSummary } from '../v3/autopilot/sample';
import { sampleReviewsFetcher } from '../v3/autopilot/sampleReviews';
import { clearFinish, readFinish, writeFinish } from '../v3/autopilot/finishFlag';
import { TABS, TAB_TITLE, type Product, type TabId } from './ia';
import { HOME, queryFor, routeFromQuery, sameRoute, type Route } from './routing';
import { chooseOld, readLarge, writeLarge } from './prefs';
import { ToastHost } from './ui';
import { parseMeStatus, type MeStatus } from './me';
import { homeGreeting, ownerFirstName } from './greeting';
import type { SeoData, V4Ctx, V4Lead, V4Page, V4Props } from './types';
import HomeArea from './areas/Home';
import SiteArea from './areas/Site';
import GoogleArea from './areas/Google';
import ReviewsArea from './areas/Reviews';
import MoreArea from './areas/More';
import '../v3/dashboard-v3.css';
import '../v3/dashboard-v3-autopilot.css';
import '../v3/dashboard-v4.css';
import '../v3/autopilot/listings.css';
import '../pagey/pagey.css';
import './v4.css';

// Dashboard v4, stage 1 (README part 174): five areas, the same skeleton for both products
// (design-research/proto/index.html, actions/actions.md). A bottom bar on a phone, a sidebar from 900px.
// Everything the areas edit is the EXISTING screens and cards, opened from rows; this file only holds the frame,
// the URL, the shared data (the inquiries, the promotion product's data) and the person's view choices.

const Ctx = createContext<V4Ctx | null>(null);
export function useV4(): V4Ctx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useV4 outside DashboardV4');
  return c;
}

const ICON: Record<TabId, LucideIcon> = { home: House, site: Globe, google: GoogleIcon as unknown as LucideIcon, reviews: Star, more: Grid2x2 };

function GoogleIcon({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      <path d="M20 12.2c0-.6 0-1.1-.1-1.7H12v3.3h4.5a3.9 3.9 0 0 1-1.7 2.5M12 20.5a8.5 8.5 0 1 1 5.6-14.9" />
    </svg>
  );
}

const preview = () => { try { return new URLSearchParams(window.location.search).get('preview') === 'ongoing'; } catch { return false; } };

/** The URL is the one source of truth for which area and screen show; back and refresh work. */
function useRoute(): [Route, (r: Route) => void, (r: Route) => void] {
  const [route, setRoute] = useState<Route>(() => routeFromQuery(window.location.search));
  useEffect(() => {
    const onPop = () => setRoute(routeFromQuery(window.location.search));
    window.addEventListener('popstate', onPop);
    // an old deep link (?leads=1, ?area=business) is written once in the canonical form
    try {
      const next = window.location.pathname + queryFor(window.location.search, routeFromQuery(window.location.search)) + window.location.hash;
      window.history.replaceState(window.history.state, '', next);
    } catch { /* the address keeps its old form; the screen is right */ }
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const go = useCallback((r: Route) => {
    setRoute((cur) => (sameRoute(cur, r) ? cur : r));
    try {
      const next = window.location.pathname + queryFor(window.location.search, r) + window.location.hash;
      if (next !== window.location.pathname + window.location.search + window.location.hash) window.history.pushState({}, '', next);
    } catch { /* state still changes */ }
    try { window.scrollTo({ top: 0 }); } catch { /* old browsers */ }
  }, []);
  const replace = useCallback((r: Route) => {
    setRoute(r);
    try { window.history.replaceState(window.history.state, '', window.location.pathname + queryFor(window.location.search, r) + window.location.hash); } catch { /* fine */ }
  }, []);
  return [route, go, replace];
}

/** The inquiries, with the "חזרתי ללקוח" marks. The preview shows the sample and saves nothing. */
function useLeads(isPreview: boolean) {
  const [leads, setLeads] = useState<V4Lead[] | null>(null);
  const [summary, setSummary] = useState<LeadsSummary | null>(null);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    if (isPreview) {
      const items = sampleItems().map((l, i) => ({ ...l, contacted_at: i > 1 ? new Date().toISOString() : null }));
      setLeads(items); setSummary(sampleSummary()); setFailed(false);
      return () => { live = false; };
    }
    authFetch('/api/landing/my-leads').then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const b = await r.json() as { items?: V4Lead[]; summary?: LeadsSummary };
      if (!live) return;
      setLeads(b.items ?? []); setSummary(b.summary ?? null); setFailed(false);
    }).catch(() => { if (live) { setFailed(true); setLeads((x) => x ?? []); } });
    return () => { live = false; };
  }, [isPreview, tick]);
  const set = useCallback(async (lead: V4Lead, contacted: boolean): Promise<string | null> => {
    const kind = lead.kind === 'form' ? 'form' : 'event';
    const mark = (at: string | null) => setLeads((l) => (l ?? []).map((x) => (x.id === lead.id && x.kind === lead.kind ? { ...x, contacted_at: at } : x)));
    if (isPreview) { mark(contacted ? new Date().toISOString() : null); return null; }
    try {
      const r = await authFetch(`/api/landing/leads/${kind}/${encodeURIComponent(lead.id)}/contacted`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ contacted }),
      });
      const b = await r.json().catch(() => ({})) as { contacted_at?: string | null; error?: string };
      if (!r.ok) return b.error ?? 'השמירה נכשלה. נסו שוב.';
      mark(b.contacted_at ?? null);
      return null;
    } catch { return 'השמירה נכשלה. בדקו את החיבור לאינטרנט ונסו שוב.'; }
  }, [isPreview]);
  return { leads, summary, failed, reload: () => setTick((t) => t + 1), set };
}

/** GET /api/me/status (README part 175): the account's end date, consent, Google connect and monthly summary. null = unknown. */
function useMeStatus(enabled: boolean) {
  const [me, setMe] = useState<MeStatus | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    authFetch('/api/me/status').then((r) => (r.ok ? r.json() : null)).then((b: unknown) => { if (live) setMe(parseMeStatus(b)); }).catch(() => undefined);
    return () => { live = false; };
  }, [enabled, tick]);
  return { me, reload: useCallback(() => setTick((t) => t + 1), []) };
}

/** The promotion product's data, loaded once (the same hooks the earlier dashboard uses). */
function SeoLoader({ base }: { base: Omit<V4Ctx, 'seo'> }) {
  const isPreview = preview();
  const data = useSeoOverview();
  const auto = useAutopilot(isPreview);
  const reviewsFetch = useMemo(() => (isPreview ? sampleReviewsFetcher() : authFetch), [isPreview]);
  const hmode = homeMode(auto);
  // The short setup's last screen ("from here we work") shows right after the approval, until "לבית".
  const [finishing, setFinishing] = useState<boolean>(() => (isPreview ? sampleFlag('setup') === '3' : readFinish(base.email)));
  const [seen, setSeen] = useState(hmode);
  if (hmode !== seen) {
    setSeen(hmode);
    // a card typed in by hand (GX-08, README part 177) is not "from here we work": nothing is published until Google is connected
    const manual = auto.truth.status === 'ok' && auto.truth.data?.card.source === 'manual';
    if (seen === 'pending' && hmode === 'approved' && !manual) { setFinishing(true); if (!isPreview) writeFinish(base.email); }
  }
  const endFinishing = useCallback(() => { setFinishing(false); if (!isPreview) clearFinish(base.email); }, [isPreview, base.email]);
  // The automatic product is not open for this account (switched off on our side): the earlier dashboard, as before.
  // A status that could not be read is NOT that (README part 174, GX-10): the home says so and offers a retry.
  const { onLegacy } = base;
  // An account kept out of Google connect on purpose (connectBlocked, README part 175: GET /api/seo/gbp/status or
  // /api/me/status) is told so on the new home, never switched to the earlier dashboard in silence.
  const blocked = auto.gbp?.connectBlocked === true || base.me?.connectBlocked === true;
  useEffect(() => { if (hmode === 'legacy' && !blocked) onLegacy(); }, [hmode, blocked, onLegacy]);

  const seo: SeoData = {
    data, auto, hmode, preview: isPreview, reviewsFetch, finishing: hmode === 'approved' && finishing, endFinishing,
    pendingReplies: isPreview ? samplePendingReplies() : data.pendingReplies ?? 0,
  };
  return <Frame ctx={{ ...base, seo }} />;
}

const TAB_LABEL: Record<TabId, string> = Object.fromEntries(TABS.map((t) => [t.id, t.label])) as Record<TabId, string>;

function Frame({ ctx }: { ctx: V4Ctx }) {
  const { user } = useAuth();
  const { route, go, seo, product } = ctx;
  const h1 = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  // another area: focus moves to its heading (not on the first load)
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!route.screen) h1.current?.focus({ preventScroll: true });
  }, [route.tab, route.screen]);

  // GX-11: back from Google in the middle of the setup → the setup's next step on the home, not an old screen
  const settingUp = !!seo && seo.hmode === 'pending';
  const { replace } = ctx;
  useEffect(() => {
    let gbp = false;
    try { gbp = new URLSearchParams(window.location.search).has('gbp'); } catch { /* none */ }
    if (settingUp && gbp && route.tab === 'google') replace({ ...HOME });
  }, [settingUp, route.tab, replace]);

  const badge = seo && seo.pendingReplies > 0 ? seo.pendingReplies : 0;
  const biz = (seo?.auto.truth.status === 'ok' ? seo.auto.truth.data?.card.name : null) || ctx.site?.business_name || ctx.pages[0]?.business_name || '';
  const navHref = (t: TabId) => window.location.pathname + queryFor(window.location.search, { tab: t, screen: null, site: null });
  // README part 179: the owner's first name, else "שלום!" (the business name is already in the header)
  const title = route.tab === 'home' ? homeGreeting(ownerFirstName(user?.user_metadata)) : route.tab === 'site' && ctx.pages.length > 1 && !ctx.site ? 'האתרים שלי' : TAB_TITLE[route.tab];

  return (
    <Ctx.Provider value={ctx}>
      <div className="v4" dir="rtl" data-product={product} data-large={ctx.large ? 'true' : undefined}>
        <a href="#v4-main" className="v4-skip">דילוג לתוכן</a>
        <div id="v4-app">
          <header className="v4-top">
            <span className="v4-av" aria-hidden><LandoMark size={30} badge={product === 'seo' ? 'seo' : undefined} /></span>
            <span className="v4-biz">{biz}</span>
            {ctx.switcher && <span className="v4-switch">{ctx.switcher}</span>}
          </header>
          <nav className="v4-nav" aria-label="ניווט ראשי">
            <span className="v4-brand" aria-hidden><LandoMark size={34} badge={product === 'seo' ? 'seo' : undefined} />Pagey</span>
            {TABS.map(({ id }) => {
              const Icon = ICON[id];
              return (
                <a key={id} href={navHref(id)} aria-current={route.tab === id ? 'page' : undefined}
                  onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go({ tab: id, screen: null }); }}>
                  <Icon size={22} aria-hidden />
                  <span>{TAB_LABEL[id]}</span>
                  {id === 'reviews' && badge > 0 && <span className="v4-badge"><span className="sr-only">{badge === 1 ? 'תשובה אחת מחכה לאישור,' : `${badge} תשובות מחכות לאישור,`}</span><span aria-hidden>{badge}</span></span>}
                </a>
              );
            })}
          </nav>
          <main id="v4-main" className="v4-main" tabIndex={-1}>
            {ctx.memberNote}
            {ctx.dataError && (
              <div className="v4-card v4-banner" data-tone="warn" role="alert">
                <p>לא הצלחתי לטעון את האתרים והפניות. זה לא אומר שהם נעלמו, כנראה תקלת רשת זמנית.</p>
                <button type="button" className="v4-btn v4-sec v4-auto" onClick={ctx.onRetry}>ניסיון חוזר</button>
              </div>
            )}
            {!route.screen && <h1 ref={h1} tabIndex={-1} className="v4-h1">{title}</h1>}
            {route.tab === 'home' && <HomeArea />}
            {route.tab === 'site' && <SiteArea />}
            {route.tab === 'google' && <GoogleArea />}
            {route.tab === 'reviews' && <ReviewsArea />}
            {route.tab === 'more' && <MoreArea />}
            <footer className="v4-foot">
              <a href="/terms">תנאי שימוש</a><a href="/privacy">מדיניות פרטיות</a><a href="/accessibility">הצהרת נגישות</a>
            </footer>
          </main>
        </div>
        {ctx.overlays}
      </div>
    </Ctx.Provider>
  );
}

export default function DashboardV4(props: V4Props) {
  const { email, kind, pages, includedPage } = props;
  const product: Product = kind === 'pages' ? 'pages' : 'seo';
  const [route, goRaw, replace] = useRoute();
  const leads = useLeads(preview());
  // /api/me/* never carries the team header: a member would read their OWN account, so they skip it
  const me = useMeStatus(!props.member);
  const [large, setLargeState] = useState(() => readLarge(email));
  const setLarge = useCallback((on: boolean) => { setLargeState(on); writeLarge(email, on); }, [email]);
  // Default sizes on the page itself (17px / 19px in "תצוגה גדולה"): the cards this dashboard reuses size in rem.
  useEffect(() => {
    const el = document.documentElement;
    el.classList.add('v4-root');
    el.classList.toggle('v4-lg', large);
    return () => { el.classList.remove('v4-root', 'v4-lg'); };
  }, [large]);

  const go: V4Ctx['go'] = useCallback((r) => goRaw({ tab: r.tab, screen: r.screen ?? null, site: r.site !== undefined ? r.site : (r.tab === 'site' ? route.site : null) }), [goRaw, route.site]);
  const site: V4Page | null = pages.find((p) => p.id === route.site)
    ?? (pages.length === 1 ? pages[0] : null)
    ?? (route.site ? null : pages.find((p) => p.id === includedPage?.id) ?? null);

  const base: Omit<V4Ctx, 'seo'> = {
    ...props, product, route, go, replace,
    leads: leads.leads, leadsSummary: leads.summary, leadsFailed: leads.failed, reloadLeads: leads.reload, setLeadContacted: leads.set,
    site, large, setLarge, me: me.me, reloadMe: me.reload,
    toOld: () => { chooseOld(email, true); window.location.assign('/dashboard?area=settings'); },
  };
  return (
    <ToastHost>
      {product === 'seo' ? <SeoLoader base={base} /> : <Frame ctx={{ ...base, seo: null }} />}
    </ToastHost>
  );
}
