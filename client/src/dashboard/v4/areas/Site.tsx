import { useEffect, useState, type ReactElement } from 'react';
import {
  CircleOff, EyeOff, Eye, FileText, Globe, Image as ImageIcon, Images, Languages, LayoutList, Link2, List, MessageCircleQuestion, Palette, PenLine,
  Plus, RefreshCw, Search, Share2, Shapes, Tag, Trash2, Type, Wallet, Code2, Phone, Clock,
} from 'lucide-react';
import { shareUrl, publicPageLabel } from '../../../lib/pageUrl';
import { authFetch } from '../../../lib/api';
import { PageRefreshButton } from '../../../components/PageRefreshDialog';
import ExternalSiteCard from '../../../components/ExternalSiteCard';
import ContentPlanCard from '../../../components/ContentPlanCard';
import { IncludedCard, PhrasesBlock } from '../../v3/autopilot/SiteScreen';
import { Skeleton } from '../../ui';
import { useV4 } from '../DashboardV4';
import { COST, row, shows } from '../ia';
import { editorHref, type EditorFocus } from '../routing';
import { Group, Help, MoreOptions, Pill, Row, Rows, Screen, Sheet, useToast } from '../ui';
import { EditorPointer, ShareSite } from '../parts';
import type { V4Page } from '../types';
import ColorsSheet from '../sheets/ColorsSheet';
import ServicesSheet from '../sheets/ServicesSheet';
import SiteContactSheet from '../sheets/SiteContactSheet';
import { setBusinessSite, setSitePaused } from '../sheets/siteActions';
import { monthInquiries } from '../sheets/siteStats';
import { heroImageOf, useSitePage } from '../sheets/useSitePage';
import '../sheets/sheets.css';

const RENEWAL_NOTICE_DAYS = 30;
const daysUntil = (iso: string | null) => { if (!iso) return null; const ms = new Date(iso).getTime() - Date.now(); return Number.isNaN(ms) ? null : Math.ceil(ms / 86400000); };
const dateHe = (d: Date) => d.toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' });

export function siteStatus(p: V4Page | null): { text: string; tone: 'ok' | 'warn' | 'info' } {
  if (!p) return { text: 'עוד אין אתר', tone: 'info' };
  if (p.status === 'frozen') return { text: 'מוסתר מלקוחות', tone: 'warn' };
  // README part 176: the owner hid it for a while (the status stays 'published')
  if (p.paused_at) return { text: 'מוסתר מלקוחות', tone: 'warn' };
  if (p.status === 'published') return { text: 'פתוח ללקוחות', tone: 'ok' };
  return { text: 'עוד לא פורסם', tone: 'warn' };
}

type SheetId = 'share' | 'services' | 'texts' | 'phrases' | 'delete' | 'optout' | 'refresh' | 'colors' | 'contact' | 'hide' | 'linkbusiness' | null;

/** README part 176: ?sheet=contact|colors|services opens that sheet once (the editor's "שינוי בדשבורד" links here). */
const LINK_SHEETS: SheetId[] = ['contact', 'colors', 'services', 'share'];
function sheetFromUrl(): SheetId {
  try {
    const q = new URLSearchParams(window.location.search);
    const v = q.get('sheet') as SheetId;
    if (!v || !LINK_SHEETS.includes(v)) return null;
    q.delete('sheet');
    const s = q.toString();
    window.history.replaceState(window.history.state, '', window.location.pathname + (s ? `?${s}` : '') + window.location.hash);
    return v;
  } catch { return null; }
}

/**
 * README part 179: the head shows the site itself: its opening photo, cropped; else its logo; else the first letter.
 * The photo is read from the site (GET /api/landing/:slug); a photo that does not load falls back the same way.
 */
function SiteThumb({ site }: { site: V4Page }) {
  const { load } = useSitePage(site.slug);
  const [broken, setBroken] = useState<string | null>(null);
  const hero = load.status === 'ok' ? heroImageOf(load.page) : null;
  if (hero && broken !== hero) return <img className="v4-pv-thumb" data-kind="hero" src={hero} alt="" onError={() => setBroken(hero)} />;
  if (site.logo_url && broken !== site.logo_url) return <img className="v4-pv-thumb" data-kind="logo" src={site.logo_url} alt="" onError={() => setBroken(site.logo_url)} />;
  return <span className="v4-pv-thumb" data-kind="letter" aria-hidden>{site.business_name.charAt(0)}</span>;
}

/** GX-07: the confirmation, which first reads whether this site already is the business's site. */
function LinkBusinessBody({ site, onDone }: { site: V4Page; onDone: (msg: string) => void }) {
  const { load } = useSitePage(site.slug);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (load.status === 'loading') return <p className="v4-lead" role="status">בודקים…</p>;
  if (load.status === 'ok' && load.page.google?.linked) return <p className="v4-lead">זה כבר האתר של העסק: הביקורות מגוגל, הטלפון והשעות מהכרטיס מופיעים בו.</p>;
  return (
    <>
      <p className="v4-lead">מעכשיו האתר <strong>{site.business_name}</strong> יהיה האתר של העסק בגוגל:</p>
      <ul className="v4-list">
        <li>הביקורות מגוגל מופיעות בו, והטלפון, הכתובת והשעות מהכרטיס.</li>
        <li>תמונות עוברות בין האתר לכרטיס, ו"עדכון האתר לפי פרטי העסק" נפתח.</li>
        <li>האתר יוצע לכפתור "אתר" בכרטיס בגוגל. אתרים אחרים שלכם לא משתנים.</li>
      </ul>
      {error && <p className="v4f-err" role="alert">{error}</p>}
      <button type="button" className="v4-btn v4-pri" disabled={busy} data-linkbusiness-confirm
        onClick={async () => {
          setBusy(true); setError(null);
          const r = await setBusinessSite(site.id);
          setBusy(false);
          if (!r.ok) { setError(r.error); return; }
          onDone(r.changed ? 'זה עכשיו האתר של העסק. הפרטים מהכרטיס יופיעו בו תוך כמה דקות.' : 'זה כבר האתר של העסק.');
        }}>
        <Link2 size={20} aria-hidden />{busy ? 'מחברים…' : 'כן, זה האתר של העסק'}
      </button>
    </>
  );
}

/** GX-18: how many texts of the site's other languages are out of date (GET /api/landing/:id/translations). */
function useStaleTexts(pageId: string | null, preview: boolean): number | null {
  const [n, setN] = useState<number | null>(null);
  useEffect(() => {
    if (!pageId || preview) return;
    let live = true;
    authFetch(`/api/landing/${encodeURIComponent(pageId)}/translations`).then((r) => (r.ok ? r.json() : null))
      .then((b: { translations?: { stale_keys?: string[] }[] } | null) => {
        if (!live || !b?.translations?.length) return;
        setN(b.translations.reduce((s, t) => s + (t.stale_keys?.length ?? 0), 0));
      }).catch(() => undefined);
    return () => { live = false; };
  }, [pageId, preview]);
  return n;
}

/** "להשאיר": POST /api/landing/:id/keep restarts the deletion clock; the new date goes into the list. A sentence on failure. */
async function keepSite(id: string, patch?: (id: string, p: Partial<V4Page>) => void): Promise<string | null> {
  try {
    const r = await authFetch(`/api/landing/${encodeURIComponent(id)}/keep`, { method: 'POST' });
    const b = await r.json().catch(() => ({})) as { delete_at?: string | null; error?: string };
    if (!r.ok) return b.error ?? 'לא הצלחנו לשמור. נסו שוב.';
    patch?.(id, { delete_at: b.delete_at ?? null });
    return null;
  } catch { return 'לא הצלחנו לשמור. בדקו את החיבור לאינטרנט ונסו שוב.'; }
}

function SiteList() {
  const { pages, go } = useV4();
  return (
    <ul className="v4-card v4-rows" aria-label="האתרים שלכם" data-row="site.list">
      {pages.map((p) => {
        const st = siteStatus(p);
        return (
          <li key={p.id} className="v4-rw">
            <button type="button" className="v4-rw-main" onClick={() => go({ tab: 'site', site: p.id })}>
              <span className="v4-ic" aria-hidden>{p.business_name.charAt(0)}</span>
              <span className="v4-grow">
                <span className="v4-t">{p.business_name}</span>
                <span className="v4-s" dir="ltr">{publicPageLabel(p.slug, p.subdomain)}</span>
                {p.status === 'published' && <span className="v4-v">{(p.view_count ?? 0).toLocaleString('he-IL')} צפיות · {(p.cta_click_count ?? 0).toLocaleString('he-IL')} לחיצות</span>}
              </span>
              <Pill tone={st.tone}>{st.text}</Pill>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export default function SiteArea() {
  const ctx = useV4();
  const { site, seo, product, member, pages, go, route, includedPage } = ctx;
  const toast = useToast();
  const [sheet, setSheet] = useState<SheetId>(sheetFromUrl);
  const [deleting, setDeleting] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [keeping, setKeeping] = useState(false);
  const stale = useStaleTexts(site?.id ?? null, !!seo?.preview);
  const { auto } = seo ?? {};
  const { loadPhrases, phrases } = auto ?? {};
  useEffect(() => { if (sheet === 'phrases' && auto && phrases === null) loadPhrases?.(); }, [sheet, auto, phrases, loadPhrases]);

  // ── screens inside the area ──
  if (route.screen === 'external') {
    return <Screen title={row('site.external').label} sub={row('site.external').desc} backLabel="חזרה לאתר שלי" onBack={() => go({ tab: 'site' })}><div data-row="site.external"><ExternalSiteCard /></div></Screen>;
  }
  if (route.screen === 'contentkits') {
    return <Screen title={row('site.contentkits').label} sub={row('site.contentkits').desc} backLabel="חזרה לאתר שלי" onBack={() => go({ tab: 'site' })}><div data-row="site.contentkits" className="v4-legacy"><ContentPlanCard ownPageId={includedPage?.id ?? null} /></div></Screen>;
  }

  // several sites and none chosen: the list first (each opens the same actions)
  if (!site && pages.length > 1) {
    return (
      <>
        <p className="v4-sub">כל אתר פותח את אותה רשימת פעולות.</p>
        <SiteList />
        {!member && <a className="v4-btn v4-sec v4-auto v4-mt" href="/create"><Plus size={20} aria-hidden />{row('site.newsite').label}</a>}
      </>
    );
  }

  const show = (id: string) => shows(row(id), product, member);
  const isIncluded = !!site && site.id === includedPage?.id;
  const st = siteStatus(site);
  const ed = (focus?: EditorFocus) => (site ? editorHref(site.slug, focus) : undefined);
  const liveUrl = site ? (site.status === 'published' ? shareUrl(site.slug, site.subdomain) : `/p/${encodeURIComponent(site.slug)}`) : '';

  // ── contextual: only when relevant, at the top ──
  const ctxRows: ReactElement[] = [];
  // the promotion product's own site: create / publish (included in the subscription) / frozen, as the earlier screen did
  if (seo && (!site || (isIncluded && site.status !== 'published') || (!site && includedPage))) {
    ctxRows.push(
      <div key="incl" className="dv3-skin v4-incl" data-row={site ? (site.status === 'frozen' ? 'site.ctx.frozen' : 'site.ctx.publish') : 'site.ctx.create'}>
        <IncludedCard auto={seo.auto} page={site ? { id: site.id, slug: site.slug, status: site.status ?? 'draft', url: shareUrl(site.slug, site.subdomain) } : null}
          onBusiness={() => go({ tab: 'google', screen: 'approve' })} onPlan={() => go({ tab: 'more', screen: 'settings' })} />
        {!site && <div className="v4-help-inline"><Help r={row('site.ctx.create')} /></div>}
      </div>,
    );
  }
  if (!seo && !site && !member) {
    ctxRows.push(
      <Rows key="create"><Row id="site.ctx.create" icon={Plus} href="/create" label="יצירת אתר חדש" desc="Pagey כותב ומעצב אתר מתשובות קצרות שלכם" strong /></Rows>,
    );
  }
  if (site && site.status === 'draft' && !isIncluded) {
    // GX-06 (README part 175): the server's date (`delete_at` of GET /api/landing/my-pages). null = this site is
    // kept (an account with the promotion product): no date, no countdown. "להשאיר" restarts the clock
    // (POST /api/landing/:id/keep), and so does every save in the editor.
    const at = site.delete_at && Number.isFinite(Date.parse(site.delete_at)) ? new Date(site.delete_at) : null;
    const soon = !!at && at.getTime() - Date.now() < 10 * 86400000;
    ctxRows.push(
      <Rows key="draft">
        {at && (
          <Row id="site.ctx.draftclock" icon={Clock} strong={soon} disabled={keeping}
            onClick={async () => {
              setKeeping(true);
              const e = await keepSite(site.id, ctx.onPagePatched);
              setKeeping(false);
              toast(e ?? 'האתר נשאר. הספירה התחילה מחדש.');
            }}
            label={`עוד לא פורסם · יימחק ב-${dateHe(at)}`} desc={row('site.ctx.draftclock').desc}
            pill={{ tone: soon ? 'bad' : 'warn', text: keeping ? 'שומרים…' : 'להשאיר' }} />
        )}
        {/* publishing a page outside the subscription goes through credits or a payment: the owner's (README part 181) */}
        {!member && <Row id="site.ctx.publish" icon={Globe} href={ed()} label="פרסום האתר" desc="הפרסום נעשה מתוך האתר עצמו, מהיתרה שלכם או בתשלום" strong />}
      </Rows>,
    );
  }
  if (site && product === 'pages' && !member && (site.status === 'frozen' || (site.status === 'published' && !site.renewal_opt_out_at && (daysUntil(site.expires_at) ?? 999) <= RENEWAL_NOTICE_DAYS))) {
    const frozen = site.status === 'frozen';
    ctxRows.push(
      <Rows key="renew">
        <Row id="site.ctx.renew" icon={Wallet} strong onClick={() => ctx.onRenewPage(site.id)} disabled={ctx.renewingId === site.id}
          label={`${row('site.ctx.renew').label} · ₪${ctx.renewalPrice}`}
          desc={frozen ? 'האתר מוסתר מלקוחות. התוכן והפניות שמורים, והחידוש מחזיר אותו מיד' : `האתר יוסתר בעוד ${Math.max(0, daysUntil(site.expires_at) ?? 0)} ימים. תשלום חד-פעמי, בלי חיוב אוטומטי`} />
      </Rows>,
    );
  }

  // README part 176: the owner hid the site: the way back is the first thing on the screen
  if (site && site.paused_at && site.status !== 'frozen') {
    ctxRows.unshift(
      <Rows key="paused">
        <Row id="site.hide" icon={Eye} strong disabled={pausing} label="החזרת האתר ללקוחות" desc="האתר מוסתר מלקוחות. לקוחות רואים עכשיו &quot;האתר בהפסקה קצרה&quot; עם הטלפון שלכם"
          onClick={() => setSheet('hide')} />
      </Rows>,
    );
  }

  const togglePause = async () => {
    if (!site) return;
    setPausing(true);
    const r = await setSitePaused(site.id, !site.paused_at);
    setPausing(false);
    if (!r.ok) { toast(r.error); return; }
    ctx.onPagePatched?.(site.id, { paused_at: r.paused_at });
    setSheet(null);
    toast(r.paused_at ? 'האתר מוסתר מלקוחות. אפשר להחזיר אותו בכל רגע.' : 'האתר חזר ללקוחות.');
  };
  const monthLeads = site ? monthInquiries(ctx.leads, site.id) : 0;

  return (
    <div className="v4-site">
      {ctxRows.length > 0 && <div className="v4-ctx">{ctxRows}</div>}

      {site && (
        <div className="v4-page-grid">
          {/* the head: the site, its state, its numbers, and the three actions */}
          <div className="v4-card v4-pvwrap" data-row="site.header">
            <div className="v4-pvbar">
              <Pill tone={st.tone}>{st.text}</Pill>
              {site.status === 'published' && (
                <span className="v4-s" data-stats>{(site.view_count ?? 0).toLocaleString('he-IL')} צפיות · {monthLeads.toLocaleString('he-IL')} {monthLeads === 1 ? 'פנייה' : 'פניות'} החודש</span>
              )}
            </div>
            <div className={`v4-pv${site.paused_at ? ' v4-pv-paused' : ''}`} aria-label={`האתר ${site.business_name}`}>
              <div className="v4-pv-hero">
                <SiteThumb site={site} />
                <b>{site.business_name}</b>
                <span dir="ltr">{publicPageLabel(site.slug, site.subdomain)}</span>
              </div>
            </div>
            <a className="v4-btn v4-pri v4-mt" href={ed()} data-row="site.edit"><PenLine size={20} aria-hidden />{row('site.edit').label}</a>
            <p className="v4-sub v4-center">{row('site.edit').desc}</p>
            <div className="v4-row2">
              <a className="v4-btn v4-sec" href={liveUrl} target="_blank" rel="noopener noreferrer" data-row="site.view"><Eye size={20} aria-hidden />{site.status === 'published' ? row('site.view').label : 'צפייה באתר (עוד לא פורסם)'}<span className="sr-only"> (נפתח בלשונית חדשה)</span></a>
              <button type="button" className="v4-btn v4-sec" data-row="site.share" onClick={() => setSheet('share')}><Share2 size={20} aria-hidden />{row('site.share').label}</button>
            </div>
          </div>

          <div>
            <Rows label="מה משנים באתר">
              <Row id="site.colors" icon={Palette} onClick={() => setSheet('colors')} />
              <Row id="site.hero" icon={ImageIcon} href={ed('hero-image')} />
              <Row id="site.services" icon={List} onClick={() => setSheet('services')} />
              <Row id="site.texts" icon={Type} onClick={() => setSheet('texts')} />
              <Row id="site.gallery" icon={Images} href={ed('gallery')} />
              <Row id="site.contact" icon={Phone} onClick={() => setSheet('contact')} />
            </Rows>

            <MoreOptions>
              <Group title="עיצוב ותוכן">
                <Row id="site.logo" icon={Shapes} href={ed('logo')} />
                <Row id="site.faq" icon={MessageCircleQuestion} href={ed('faq')} />
                <Row id="site.sections" icon={LayoutList} href={ed('sections')} />
                <Row id="site.category" icon={Tag} href={ed('category')} />
                <Row id="site.languages" icon={Languages} href={ed('languages')} pill={stale ? { tone: 'warn', text: `${stale} טקסטים לא מעודכנים` } : null} />
                {site.card_refresh
                  ? <Row id="site.refresh" icon={RefreshCw} onClick={() => setSheet('refresh')} />
                  : <Row id="site.refresh" icon={RefreshCw} disabled desc="זמין לאתר שנוצר מפרטי העסק בגוגל" />}
              </Group>
              {product === 'seo' && (
                <Group title="חשיפה בגוגל">
                  <Row id="site.phrases" icon={Search} onClick={() => setSheet('phrases')} />
                  <Row id="site.external" icon={Code2} onClick={() => go({ tab: 'site', screen: 'external' })} />
                  <Row id="site.contentkits" icon={FileText} onClick={() => go({ tab: 'site', screen: 'contentkits' })} />
                </Group>
              )}
              <Group title="האתר והחשבון">
                {/* GX-07 (README part 176): an existing site becomes the business's site. With one site the account's
                    "included" guess may be that site without the server knowing it: the sheet reads the truth first. */}
                {show('site.linkbusiness') && (!isIncluded || pages.length === 1) && <Row id="site.linkbusiness" icon={Link2} onClick={() => setSheet('linkbusiness')} />}
                {show('site.newsite') && <Row id="site.newsite" icon={Plus} href="/create" />}
                {show('site.hide') && site.status !== 'frozen' && (
                  <Row id="site.hide" icon={site.paused_at ? Eye : EyeOff} onClick={() => setSheet('hide')}
                    label={site.paused_at ? 'החזרת האתר ללקוחות' : row('site.hide').label}
                    desc={site.paused_at ? 'האתר מוסתר עכשיו. לחיצה מחזירה אותו מיד' : row('site.hide').desc} />
                )}
                {show('site.optout') && site.status === 'published' && site.expires_at && (
                  <Row id="site.optout" icon={CircleOff} onClick={() => setSheet('optout')}
                    label={site.renewal_opt_out_at ? 'לחדש את האתר בכל זאת' : row('site.optout').label}
                    desc={site.renewal_opt_out_at ? 'בחרתם לא לחדש. אפשר לשנות בכל רגע' : row('site.optout').desc} />
                )}
                {show('site.whitelabel') && !ctx.plan?.whiteLabel && <Row id="site.whitelabel" icon={Wallet} onClick={() => go({ tab: 'more', screen: 'credits' })} />}
                {show('site.delete') && <Row id="site.delete" icon={Trash2} onClick={() => setSheet('delete')} />}
              </Group>
            </MoreOptions>
            {pages.length > 1 && <button type="button" className="v4-more" onClick={() => go({ tab: 'site', site: null })}>כל האתרים שלכם ({pages.length})</button>}
          </div>
        </div>
      )}

      {/* sheets */}
      <Sheet open={sheet === 'share'} title="שיתוף האתר" onClose={() => setSheet(null)}>{site && <ShareSite page={site} />}</Sheet>
      <ServicesSheet open={sheet === 'services'} onClose={() => setSheet(null)} site={site} seo={seo} />
      <ColorsSheet open={sheet === 'colors'} onClose={() => setSheet(null)} site={site} />
      <SiteContactSheet open={sheet === 'contact'} onClose={() => setSheet(null)} site={site} seo={seo} />
      <Sheet open={sheet === 'hide'} title={site?.paused_at ? 'להחזיר את האתר ללקוחות?' : 'להסתיר את האתר מלקוחות?'} onClose={() => setSheet(null)}
        foot={site && <button type="button" className="v4-btn v4-pri" disabled={pausing} onClick={() => void togglePause()} data-hide-confirm>
          {site.paused_at ? <><Eye size={20} aria-hidden />כן, להחזיר ללקוחות</> : <><EyeOff size={20} aria-hidden />כן, להסתיר מלקוחות</>}</button>}>
        {site?.paused_at
          ? <p className="v4-lead">האתר ייפתח שוב ללקוחות מיד, באותה כתובת, עם כל מה שהיה בו.</p>
          : (
            <>
              <p className="v4-lead">מי שייכנס לאתר יראה "האתר בהפסקה קצרה" עם הטלפון שלכם. האתר, הפניות והעמודים לחיפושים נשמרים, ואפשר להחזיר אותו בלחיצה.</p>
              <p className="v4-sub">זה לא ביטול ולא שינוי בתשלום: המנוי או החידוש ממשיכים כרגיל.</p>
            </>
          )}
      </Sheet>
      <Sheet open={sheet === 'linkbusiness'} title={row('site.linkbusiness').label} onClose={() => setSheet(null)}>
        {site && <LinkBusinessBody site={site} onDone={(m) => { toast(m); setSheet(null); ctx.onRetry(); }} />}
      </Sheet>
      <Sheet open={sheet === 'texts'} title="טקסטים" onClose={() => setSheet(null)}>
        <EditorPointer page={site} focus="texts" text="כותרות, אודות ושאלות נפוצות: לוחצים על טקסט באתר ומשנים אותו במקום." cta="עריכת הטקסטים באתר" />
        <h3 className="v4-sec-h">ש-Pagey ינסח בשבילכם</h3>
        <ul className="v4-list">
          <li><strong>ניסוח חדש לכותרת · {COST.headline}</strong><span>Pagey מציע כותרת חדשה במקום הקיימת.</span></li>
          <li><strong>ניסוח מחדש של כל האתר · {COST.fullRewrite}</strong><span>כל הטקסטים מוחלפים. תמונות, צבעים ופרטי קשר נשארים.</span></li>
        </ul>
        <p className="v4-sub">שני אלה נמצאים בעורך, ב"כלים". הקרדיטים יורדים רק אחרי שתאשרו.</p>
      </Sheet>
      <Sheet open={sheet === 'phrases'} title="עמודים לחיפושים בגוגל" onClose={() => setSheet(null)}>
        <div className="dv3-skin">
          <p className="v4-lead">{row('site.phrases').desc}.</p>
          {(!phrases || phrases.status === 'loading') && <Skeleton className="h-24 !rounded-[14px]" />}
          {phrases?.status === 'error' && <p role="alert" className="v4-lead">{phrases.error} <button type="button" className="v4-link" onClick={() => loadPhrases?.()}>ניסיון חוזר</button></p>}
          {phrases?.status === 'ok' && auto && <PhrasesBlock auto={auto} data={phrases.data} />}
        </div>
      </Sheet>
      <Sheet open={sheet === 'refresh'} title={row('site.refresh').label} onClose={() => setSheet(null)}>
        <p className="v4-lead">{row('site.refresh').help}</p>
        {site && <PageRefreshButton pageId={site.id} className="v4-btn v4-pri" onApplied={(r) => { toast(r.applied.length ? `עודכנו ${r.applied.length} חלקים באתר` : 'לא היה מה לעדכן'); setSheet(null); }} />}
      </Sheet>
      <Sheet open={sheet === 'optout'} title={site?.renewal_opt_out_at ? 'לחדש את האתר בכל זאת?' : 'לא לחדש את האתר?'} onClose={() => setSheet(null)}
        foot={site && <button type="button" className="v4-btn v4-pri" disabled={ctx.optOutBusyId === site.id} onClick={() => { ctx.onToggleOptOut(site.id, !site.renewal_opt_out_at); setSheet(null); }}>{site.renewal_opt_out_at ? 'כן, לחדש בכל זאת' : 'כן, לא לחדש'}</button>}>
        <p className="v4-lead">{site?.renewal_opt_out_at
          ? 'נשלח לכם שוב תזכורות לפני סוף השנה. החידוש עצמו אף פעם לא אוטומטי.'
          : `האתר יישאר פתוח ללקוחות עד ${site?.expires_at ? dateHe(new Date(site.expires_at)) : 'סוף השנה'} ועוד 7 ימים. אחר כך הוא יוסתר, והתוכן והפניות יישמרו 12 חודשים. אפשר לחדש עד אז.`}</p>
      </Sheet>
      <Sheet open={sheet === 'delete'} title="מחיקת האתר" onClose={() => setSheet(null)}
        foot={site && <button type="button" className="v4-btn v4-danger" disabled={deleting} onClick={() => { setDeleting(true); ctx.onDeletePage(site.id, site.business_name); setSheet(null); setDeleting(false); go({ tab: 'site', site: null }); }}><Trash2 size={20} aria-hidden />מחיקת האתר לצמיתות</button>}>
        <p className="v4-lead">האתר <strong>{site?.business_name}</strong> והפניות שהגיעו ממנו יימחקו. אי אפשר לבטל את זה.</p>
        <p className="v4-sub">אם אתם רק לא רוצים לחדש אותו, אפשר לבחור "לא לחדש את האתר", והתוכן יישמר.</p>
      </Sheet>
    </div>
  );
}
