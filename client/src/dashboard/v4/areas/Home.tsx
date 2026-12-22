import { useEffect, useMemo, useState } from 'react';
import { Bell, Check, ChevronLeft, Clock, Globe, Image as ImageIcon, Inbox, List, Palette, Printer, RefreshCw, Share2, Sparkles, Phone, PlugZap } from 'lucide-react';
import { LandoBot } from '../../../components/Lando';
import { authFetch } from '../../../lib/api';
import RatingAsk from '../../../components/ratings/RatingAsk';
import PastDueBanner from '../../PastDueBanner';
import { buildPageyNote, type NoteActionId, type PageyNote } from '../../pagey/note';
import ShortSetup from '../../v3/autopilot/ShortSetup';
import { setupStep, isApproved } from '../../v3/autopilot/mode';
import { useWebsiteSuggestion } from '../../v3/autopilot/useGbpProfile';
import { ListingsHomeNotice } from '../../v3/autopilot/ListingsScreen';
import { LoadError } from '../../v3/autopilot/bits';
import { HOME as HOME_COPY } from '../../v3/autopilotCopy';
import { relTime } from '../../v3/autopilot/format';
import { NO_BUSINESS } from '../../../components/ReviewRequestsCard';
import { signPath } from '../../../lib/reviewSign';
import { Skeleton } from '../../ui';
import { useV4 } from '../DashboardV4';
import { row, shows } from '../ia';
import { editorHref } from '../routing';
import { Help, Pill, Sheet, useToast } from '../ui';
import { EditorPointer, GoogleFieldsLoader, PostSheet, ShareSite, useSavedBusiness } from '../parts';
import { useReviewStats } from '../stats';
import type { V4Lead } from '../types';

const WEEK = 7 * 24 * 3600e3;
const inWeek = (iso: string) => { const t = new Date(iso).getTime(); return Number.isFinite(t) && Date.now() - t < WEEK; };

/** A lead's name, or how it came in (a click has no name). */
export function leadName(l: V4Lead): string {
  if (l.name) return l.name;
  return { whatsapp: 'פנייה בוואטסאפ', call: 'שיחת טלפון', email: 'פנייה במייל', form: 'פנייה בטופס' }[l.kind];
}
export function leadLine(l: V4Lead): string {
  if (l.message) return `"${l.message.length > 60 ? `${l.message.slice(0, 60)}…` : l.message}"`;
  return { whatsapp: 'לחצו על וואטסאפ באתר', call: 'לחצו על חיוג באתר', email: 'לחצו על מייל באתר', form: 'מילאו טופס באתר' }[l.kind];
}

type Sheets = 'services' | 'phone' | 'hours' | 'share' | 'post' | 'nosign' | null;

/** The task card (H-01): one sentence and ONE primary action, from buildPageyNote. Pagey speaks in the first person. */
function Task({ note, onAct, override }: { note: PageyNote | null; onAct: (id: NoteActionId) => void; override?: { title: string; text: string; cta: string; busy?: boolean; onClick: () => void } | null }) {
  if (override) {
    return (
      <section className="v4-task" aria-labelledby="v4-task-h" data-row="home.ctx.consent">
        <div className="v4-task-bot" aria-hidden><LandoBot mood="pointing" size={62} label="" /></div>
        <p className="v4-eyebrow"><Bell size={16} aria-hidden />דבר אחד מחכה לכם</p>
        <h2 id="v4-task-h">{override.title}</h2>
        <p>{override.text}</p>
        <button type="button" className="v4-btn v4-pri" disabled={override.busy} onClick={override.onClick}>{override.cta}<ChevronLeft size={20} aria-hidden /></button>
      </section>
    );
  }
  if (!note) return null;
  const ask = note.ask;
  const done = !ask;
  return (
    <section className="v4-task" data-done={done ? 'true' : undefined} aria-labelledby="v4-task-h" data-row="home.task">
      <div className="v4-task-bot" aria-hidden><LandoBot mood={note.mood} size={62} label="" /></div>
      <p className="v4-eyebrow">{done ? <Check size={16} aria-hidden /> : <Bell size={16} aria-hidden />}{done ? 'הכול מטופל' : 'דבר אחד מחכה לכם'}</p>
      <h2 id="v4-task-h">{ask ? ask.text : note.tail ?? note.lead}</h2>
      {note.done.length > 0 && (
        <ul className="v4-task-done" aria-label="מה עשיתי בשבוע האחרון">{note.done.map((t) => <li key={t}>{t}</li>)}</ul>
      )}
      {ask && note.tail && <p>{note.tail}</p>}
      {!ask && note.done.length === 0 && note.lead !== (note.tail ?? note.lead) && <p>{note.lead}</p>}
      {ask && <button type="button" className="v4-btn v4-pri" onClick={() => onAct(ask.id)}>{ask.cta}<ChevronLeft size={20} aria-hidden /></button>}
    </section>
  );
}

/**
 * GX-05: the promotion subscription (or the access given by hand) ended, or is about to: what is kept, and how to
 * come back. Reads GET /api/seo/subscription defensively: `entitlement {state, endsAt}` (the server change of
 * README part 174) or the older `access {state, endedAt}`; when neither is there, nothing shows.
 */
type Ent = { state?: string; endsAt?: string | null; endedAt?: string | null } | undefined;
function EndedBanner() {
  const [st, setSt] = useState<{ ended: boolean; at: string } | null>(null);
  useEffect(() => {
    let live = true;
    authFetch('/api/seo/subscription').then((r) => (r.ok ? r.json() : null))
      .then((b: { entitlement?: Ent; access?: Ent } | null) => {
        if (!live || !b) return;
        const e = b.entitlement ?? b.access;
        const at = e?.endsAt ?? e?.endedAt ?? null;
        if (!e || !at) return;
        const past = new Date(at).getTime() <= Date.now();
        if (e.state === 'ended' || e.state === 'none' || (past && e.state !== 'active')) setSt({ ended: true, at });
        else if (e.state === 'ending' || e.state === 'canceled') setSt({ ended: false, at });
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (!st) return null;
  const r = row('home.ctx.ended');
  let when = '';
  try { when = new Date(st.at).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { /* no date */ }
  return (
    <section className="v4-card v4-banner" data-tone="warn" aria-labelledby="v4-ended" data-row="home.ctx.ended">
      <h2 id="v4-ended">{st.ended ? `${r.label}${when ? ` ב-${when}` : ''}` : `המנוי לקידום בגוגל יסתיים${when ? ` ב-${when}` : ' בקרוב'}`}</h2>
      {st.ended
        ? <p>האתר, הפניות ופרטי העסק נשמרו. הפוסטים והתשובות לביקורות בגוגל הפסיקו, והחיבור לכרטיס בגוגל נותק.</p>
        : <p>עד אז הכול ממשיך כרגיל. אחרי זה הפוסטים והתשובות לביקורות ייעצרו, והאתר, הפניות ופרטי העסק יישמרו.</p>}
      <p>{st.ended ? 'כדי להחזיר: בוחרים מסלול, ומחברים שוב את הכרטיס בגוגל. הפרטים שאישרתם כבר שמורים.' : 'כדי להמשיך בלי הפסקה, חדשו את המנוי.'}</p>
      <a className="v4-btn v4-pri v4-auto" href="/seo-plan">חידוש המנוי לקידום</a>
    </section>
  );
}

export default function HomeArea() {
  const ctx = useV4();
  const { seo, product, member, go, site, leads, pages } = ctx;
  const toast = useToast();
  const [sheet, setSheet] = useState<Sheets>(null);
  const [consentBusy, setConsentBusy] = useState(false);
  const auto = seo?.auto ?? null;
  const approved = !!auto && isApproved(auto);
  const lost = !!auto?.gbp && auto.gbp.enabled && (auto.gbp.needsReconnect || !auto.gbp.connected);
  const website = useWebsiteSuggestion(seo?.preview ?? false, approved && !lost && !member);
  const reviews = useReviewStats(seo);
  const biz = useSavedBusiness(seo?.reviewsFetch ?? authFetch, auto?.truth.status === 'ok' ? auto.truth.data?.card.name ?? null : null);

  const weekLeads = useMemo(() => (leads ?? []).filter((l) => inWeek(l.created_at)), [leads]);
  const fresh = weekLeads.filter((l) => !l.contacted_at).length;

  // ── the promotion product: its setup comes first, on the home (README part 149) ──
  if (seo) {
    const { hmode } = seo;
    // GX-10: the Google status could not be read: say so with a retry, never fall back to an old setup
    if (auto?.gbp?.failed && auto.truth.status === 'ok' && auto.truth.data === null) {
      const r = row('home.ctx.gbperror');
      return (
        <section className="v4-card v4-banner" data-tone="warn" role="alert" data-row="home.ctx.gbperror">
          <h2><PlugZap size={22} aria-hidden />{r.label}</h2>
          <p>{r.desc}. נסו שוב בעוד רגע.</p>
          <button type="button" className="v4-btn v4-pri v4-auto" onClick={auto.reload}><RefreshCw size={20} aria-hidden />ניסיון חוזר</button>
        </section>
      );
    }
    if (hmode === 'legacy' && auto?.gbp?.excluded) {
      return (
        <section className="v4-card v4-banner" data-tone="info" role="status" data-row="home.ctx.gbperror">
          <h2><PlugZap size={22} aria-hidden />החיבור האוטומטי לגוגל עוד לא פתוח בחשבון שלכם</h2>
          <p>זה לא תקלה, ושום דבר לא נמחק. בינתיים הכלים לקידום בגוגל נמצאים בדשבורד הקודם, ונעדכן אתכם כשהחיבור ייפתח.</p>
          <button type="button" className="v4-btn v4-pri v4-auto" onClick={ctx.onLegacy}>מעבר לדשבורד הקודם</button>
        </section>
      );
    }
    if (hmode === 'loading') return <div aria-busy="true" aria-label="טוען" className="v4-stack"><Skeleton className="h-40 !rounded-[20px]" /><Skeleton className="h-24 !rounded-[18px]" /></div>;
    if (hmode === 'error') return <LoadError text={HOME_COPY.loadError} onRetry={() => { seo.data.reload(); seo.auto.reload(); }} />;
    if (hmode === 'pending' || seo.finishing) {
      return (
        <div className="dv2 dv3 dv4 v4-setup" data-row="home.setup">
          <ShortSetup
            auto={seo.auto} step={setupStep(seo.auto, seo.finishing)} page={ctx.includedPage}
            onHome={() => { seo.endFinishing(); go({ tab: 'home' }); }}
            onSettings={() => go({ tab: 'more', screen: 'automation' })} onBusiness={() => go({ tab: 'google', screen: 'approve' })} onPlan={() => go({ tab: 'more', screen: 'settings' })}
          />
        </div>
      );
    }
  }

  // ── the note: the one thing that waits ──
  const ok = <T,>(l: { status: string; data?: T } | undefined) => (l && l.status === 'ok' ? (l as { data: T }).data : null);
  const note = seo && auto
    ? buildPageyNote({
      product: 'promo', now: new Date(), member,
      details: seo.hmode === 'approved' ? { approvedAt: auto.truth.status === 'ok' ? auto.truth.data?.approvedAt ?? '' : '' } : 'loading',
      activity: ok(auto.activity), activityFailed: auto.activity.status === 'error',
      automation: ok(auto.automation), posts: ok(auto.posts),
      pendingReplies: seo.pendingReplies, gbp: auto.gbp, leads: leads ?? null,
      reviewRequestsThisMonth: seo.data.input.hasBusiness ? seo.data.requestsSent : null,
    })
    : buildPageyNote({ product: 'pages', now: new Date(), member, failed: ctx.dataError, pages, leads: leads ?? [] });
  const act = (id: NoteActionId) => {
    if (id === 'reconnect') go({ tab: 'google', screen: 'connection' });
    else if (id === 'resume') go({ tab: 'more', screen: 'automation' });
    else if (id === 'approve_replies' || id === 'send_review_link') go({ tab: 'reviews' });
    else if (id === 'approve_post') setSheet('post');
    else if (id === 'reply_inquiry') go({ tab: 'more', screen: 'inquiries' });
    else if (id === 'create_page') window.location.assign('/create');
    else if (id === 'publish_draft') { const d = pages.find((p) => p.status === 'draft'); if (d) go({ tab: 'site', site: d.id }); }
    else if (id === 'finish_setup') go({ tab: 'home' });
  };
  // GX-04: the details are approved, but the consent to publish in the owner's name was cleared (a subscription
  // ended and came back): one approval brings Pagey back to work.
  const automation = ok(auto?.automation);
  const noConsent = !!seo && approved && !!automation && !member && ((automation as { needsConsent?: boolean }).needsConsent ?? (automation.live && !automation.consentAt));
  const consent = noConsent ? {
    title: 'אשרו שוב שנפרסם בשמכם', text: 'הפרטים שלכם מאושרים, אבל הפרסום בשמכם נעצר כשהמנוי הסתיים. אישור אחד, ואני חוזר לפרסם פוסטים ולענות לביקורות.',
    cta: 'אישור הפרסום בשמכם', busy: consentBusy,
    onClick: async () => { setConsentBusy(true); const e = await auto!.approve(); setConsentBusy(false); toast(e ?? 'תודה. חזרתי לעבוד בשבילכם.'); if (!e) auto!.reload(); },
  } : null;

  // ── status chips ──
  const siteState = !site ? { text: pages.length > 1 ? `${pages.length} אתרים` : 'עוד אין אתר', tone: 'info' as const }
    : site.status === 'published' ? { text: 'פתוח ללקוחות', tone: 'ok' as const }
      : site.status === 'frozen' ? { text: 'מוסתר מלקוחות', tone: 'warn' as const } : { text: 'עוד לא פורסם', tone: 'warn' as const };
  const views = pages.filter((p) => p.status === 'published').reduce((s, p) => s + (p.view_count ?? 0), 0);
  const gState = !auto?.gbp ? { text: 'בודקים…', tone: 'info' as const } : auto.gbp.failed ? { text: 'לא נבדק', tone: 'warn' as const } : lost ? { text: 'צריך חיבור', tone: 'warn' as const } : { text: 'תקין', tone: 'ok' as const };

  // ── shortcuts: the same sheet / editor as the row in its area ──
  const ed = (focus: Parameters<typeof editorHref>[1]) => (site ? editorHref(site.slug, focus) : null);
  const R = (id: string) => row(id);
  const short: { id: string; icon: typeof Palette; href?: string | null; onClick?: () => void; external?: boolean }[] = [
    { id: 'home.colors', icon: Palette, href: ed('colors'), onClick: () => go({ tab: 'site' }) },
    { id: 'home.hero', icon: ImageIcon, href: ed('hero-image'), onClick: () => go({ tab: 'site' }) },
    { id: 'home.services', icon: List, onClick: () => setSheet('services') },
    { id: 'home.phone', icon: Phone, onClick: () => setSheet('phone') },
    { id: 'home.hours', icon: Clock, onClick: () => setSheet('hours') },
    product === 'seo'
      ? { id: 'home.sign', icon: Printer, href: biz.status === 'ok' && biz.id ? signPath(biz.id) : null, onClick: () => setSheet('nosign'), external: true }
      : { id: 'home.share', icon: Share2, onClick: () => setSheet('share') },
  ];

  const activityWeek = (ok(auto?.activity) ?? []).filter((a) => inWeek(a.createdAt));
  const doneKinds = [...new Set(activityWeek.map((a) => (a.kind.startsWith('post') ? 'פוסט בגוגל' : a.kind.startsWith('reply') ? 'תשובה לביקורת' : a.kind.startsWith('photo') ? 'תמונות' : a.kind.startsWith('card') ? 'פרטי הכרטיס' : 'בדיקת האתר')))];

  const inq = row('home.inquiries');
  return (
    <div className="v4-home">
      {/* contextual rows: only when relevant, above everything else */}
      <div className="v4-ctx">
        {seo && !member && seo.data.input.subscriptionStatus === 'past_due' && (
          <div data-row="home.ctx.pastdue"><PastDueBanner onDetails={() => go({ tab: 'more', screen: 'settings' })} className="v4-card v4-banner v4-pastdue" buttonClass="v4-btn v4-pri v4-auto" /></div>
        )}
        {!member && <EndedBanner />}
        {website.suggestion && (
          <ul className="v4-card v4-rows">
            <li className="v4-rw" data-row="home.ctx.website" data-strong="true">
              <button type="button" className="v4-rw-main" onClick={async () => { const e = await website.accept(); toast(e ?? 'האתר מ-Pagey נוסף לכפתור "אתר" בכרטיס בגוגל.'); }}>
                <span className="v4-ic" aria-hidden><Globe size={22} /></span>
                <span className="v4-grow"><span className="v4-t">{R('home.ctx.website').label}</span><span className="v4-s">{R('home.ctx.website').desc}</span></span>
                <span className="v4-chev"><ChevronLeft size={20} aria-hidden /></span>
              </button>
              <Help r={R('home.ctx.website')} />
            </li>
          </ul>
        )}
        {seo && <div data-row="home.ctx.listings"><ListingsHomeNotice onOpen={() => go({ tab: 'google', screen: 'listings' })} /></div>}
        {!member && <div data-row="home.ctx.rating"><RatingAsk /></div>}
      </div>

      <div className="v4-home-grid">
        <div>
          <Task note={note} onAct={act} override={consent} />
          <div className="v4-status" data-pages={product === 'pages' ? 'true' : undefined} data-row="home.status">
            {product === 'seo' && (
              <a className="v4-card v4-st" href="?area=google" onClick={(e) => { e.preventDefault(); go({ tab: 'google' }); }}>
                <span className="v4-k">גוגל</span><Pill tone={gState.tone}>{gState.text}</Pill>
              </a>
            )}
            <a className="v4-card v4-st" href="?area=site" onClick={(e) => { e.preventDefault(); go({ tab: 'site' }); }}>
              <span className="v4-k">האתר</span><Pill tone={siteState.tone}>{siteState.text}</Pill>
              {product === 'pages' && views > 0 && <span className="v4-s">{views.toLocaleString('he-IL')} צפיות</span>}
            </a>
            {product === 'seo' ? (
              <a className="v4-card v4-st" href="?area=reviews" onClick={(e) => { e.preventDefault(); go({ tab: 'reviews' }); }}>
                <span className="v4-k">ביקורות</span>
                {seo!.pendingReplies > 0 ? <Pill tone="warn">{seo!.pendingReplies} מחכות</Pill>
                  : reviews ? <span className="v4-v"><bdi>{reviews.rating.toLocaleString('he-IL', { maximumFractionDigits: 1 })}</bdi> ★<span className="v4-s"> · {reviews.count} ביקורות</span></span>
                    : <Pill tone="ok">אין מחכות</Pill>}
              </a>
            ) : (
              <a className="v4-card v4-st" href="?area=inquiries" onClick={(e) => { e.preventDefault(); go({ tab: 'more', screen: 'inquiries' }); }}>
                <span className="v4-k">פניות החודש</span><span className="v4-v">{ctx.leadsSummary?.month_total ?? 0}</span>
              </a>
            )}
          </div>

          {/* H-13: the number leads to the list behind it */}
          <div className="v4-card v4-inq" data-row="home.inquiries">
            <div className="v4-inq-head">
              <button type="button" className="v4-inq-main" onClick={() => go({ tab: 'more', screen: 'inquiries' })}
                aria-label={`${weekLeads.length ? `${weekLeads.length} ${inq.label}` : 'השבוע עוד לא פנו אליכם'}${fresh ? `, ${fresh} חדשות` : ''}. לרשימת הפניות`}>
                <span className="v4-ic" aria-hidden><Inbox size={22} /></span>
                <span className="v4-grow">
                  <span className="v4-t v4-big">{weekLeads.length ? `${weekLeads.length === 1 ? 'לקוח אחד פנה' : `${weekLeads.length} לקוחות פנו`} אליכם השבוע` : 'השבוע עוד לא פנו אליכם'}</span>
                  <span className="v4-s">{fresh > 0 && <span className="v4-new v4-new-inline">{fresh === 1 ? 'חדשה אחת' : `${fresh} חדשות`}</span>}{weekLeads.length ? inq.desc : 'כל הפניות, ואיך חוזרים אליהן'}</span>
                </span>
                <span className="v4-chev"><ChevronLeft size={20} aria-hidden /></span>
              </button>
              <Help r={inq} />
            </div>
            {weekLeads.slice(0, 2).map((l) => (
              <div key={`${l.kind}-${l.id}`} className="v4-inq-row">
                <span className="v4-dot" aria-hidden>{leadName(l).charAt(0)}</span>
                <span className="v4-grow"><span className="v4-t">{leadName(l)}</span><span className="v4-s">{leadLine(l)} · {relTime(l.created_at)}</span></span>
              </div>
            ))}
            {ctx.leadsFailed && <p className="v4-sub" role="status">לא הצלחנו לטעון את הפניות כרגע.</p>}
          </div>
        </div>

        <div>
          <h2 className="v4-sec-h">לשנות לבד, בלחיצה</h2>
          <ul className="v4-short">
            {short.filter((s) => shows(R(s.id), product, member)).map((s) => {
              const r = R(s.id);
              const inner = <><span className="v4-ic" aria-hidden><s.icon size={22} /></span><span>{r.label}</span></>;
              return (
                <li key={s.id} data-row={s.id}>
                  {s.href
                    ? <a className="v4-card v4-sc" href={s.href} target={s.external ? '_blank' : undefined} rel={s.external ? 'noopener noreferrer' : undefined} aria-describedby={`${s.id}-d`}>{inner}{s.external && <span className="sr-only"> (נפתח בלשונית חדשה)</span>}</a>
                    : <button type="button" className="v4-card v4-sc" onClick={s.onClick} aria-describedby={`${s.id}-d`}>{inner}</button>}
                  <span id={`${s.id}-d`} className="sr-only">{r.desc}</span>
                </li>
              );
            })}
          </ul>
          {product === 'seo' && (
            <ul className="v4-card v4-rows v4-mt" data-row="home.done">
              <li className="v4-rw">
                <button type="button" className="v4-rw-main" onClick={() => go({ tab: 'more', screen: 'activity' })}>
                  <span className="v4-ic" aria-hidden><Sparkles size={22} /></span>
                  <span className="v4-grow">
                    <span className="v4-t">{activityWeek.length ? `${R('home.done').label} ${activityWeek.length === 1 ? 'דבר אחד' : `${activityWeek.length} דברים`}` : 'השבוע עוד לא נרשמו פעולות שלי'}</span>
                    <span className="v4-s">{doneKinds.length ? doneKinds.join(', ') : 'כל מה ש-Pagey עשה, מהחדש לישן'}</span>
                  </span>
                  <span className="v4-chev"><ChevronLeft size={20} aria-hidden /></span>
                </button>
              </li>
            </ul>
          )}
        </div>
      </div>

      {/* the shortcuts' sheets: the same content as the rows in גוגל / האתר שלי */}
      <Sheet open={sheet === 'services'} title="שירותים" onClose={() => setSheet(null)}>
        {seo ? <GoogleFieldsLoader seo={seo} fields={['services']} pageSlug={site?.slug ?? null} />
          : <EditorPointer page={site} focus="services" text="השירותים מופיעים באתר. לוחצים על שירות באתר ומשנים את הטקסט." cta="עריכת השירותים באתר" />}
      </Sheet>
      <Sheet open={sheet === 'phone'} title="טלפון ווואטסאפ" onClose={() => setSheet(null)}>
        {seo ? (
          <>
            <GoogleFieldsLoader seo={seo} fields={['phone']} pageSlug={site?.slug ?? null} />
            {site && <p className="v4-sub v4-mt">מספר הוואטסאפ ולאן מוביל הכפתור הגדול באתר: <a href={editorHref(site.slug, 'contact')}>פרטי הקשר באתר</a>.</p>}
          </>
        ) : <EditorPointer page={site} focus="contact" text="הטלפון, הוואטסאפ והמייל שלקוחות רואים באתר." cta="עריכת פרטי הקשר באתר" />}
      </Sheet>
      <Sheet open={sheet === 'hours'} title="שעות פתיחה" onClose={() => setSheet(null)}>
        {seo ? <GoogleFieldsLoader seo={seo} fields={['hours', 'specialHours']} pageSlug={site?.slug ?? null} />
          : <EditorPointer page={site} focus="contact" text="שעות הפתיחה שמופיעות באתר נערכות בפרטי הקשר." cta="עריכת שעות הפתיחה באתר" />}
      </Sheet>
      <Sheet open={sheet === 'share'} title="שיתוף האתר" onClose={() => setSheet(null)}>
        {site ? <ShareSite page={site} /> : <p className="v4-lead">בחרו אתר באזור "האתר שלי", ומשם משתפים אותו.</p>}
      </Sheet>
      <Sheet open={sheet === 'post'} title="הפוסט הבא" onClose={() => setSheet(null)}>
        {seo && <PostSheet seo={seo} history={false} />}
      </Sheet>
      <Sheet open={sheet === 'nosign'} title="שלט ביקורות" onClose={() => setSheet(null)}>
        <p className="v4-lead" role="status">{biz.status === 'loading' ? 'בודקים…' : NO_BUSINESS}</p>
        <button type="button" className="v4-btn v4-sec" onClick={biz.reload}><RefreshCw size={20} aria-hidden />בדיקה חוזרת</button>
      </Sheet>
    </div>
  );
}
