import { useMemo, useState } from 'react';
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
import { bidi, Help, Pill, Sheet, useToast } from '../ui';
import { PostSheet, ShareSite, useSavedBusiness } from '../parts';
import { useReviewStats } from '../stats';
import { NoCardRows, isManualTruth } from '../screens/NoCard';
import { endNotice, type Entitlement } from '../me';
import { taskCopy } from '../task';
import { inLeadWeek, isNewLead, leadCounts } from '../leads';
import { isMarkable, markToast, reviewLinkDue, taskHidden, taskSig, type SigInput, type TaskKey } from '../taskState';
import { useTaskState, useValueSummary, type ValueState } from '../useHome';
import { googleMissingLine, googleThroughLine, moreFromGoogle, periodLine, previousLine, valueChips, valueHelp } from '../value';
import type { V4Lead } from '../types';
import ColorsSheet from '../sheets/ColorsSheet';
import ServicesSheet from '../sheets/ServicesSheet';
import SiteContactSheet from '../sheets/SiteContactSheet';

const WEEK = 7 * 24 * 3600e3;
const inWeek = (iso: string) => { const t = new Date(iso).getTime(); return Number.isFinite(t) && Date.now() - t < WEEK; };

/** A lead's name, or how it came in (a click has no name). */
export function leadName(l: V4Lead): string {
  if (l.name) return l.name;
  return { whatsapp: 'לחיצה על וואטסאפ', call: 'לחיצה על חיוג', email: 'לחיצה על מייל', form: 'פנייה בטופס' }[l.kind];
}
export function leadLine(l: V4Lead): string {
  if (l.message) return `"${l.message.length > 60 ? `${l.message.slice(0, 60)}…` : l.message}"`;
  return { whatsapp: 'לחצו על וואטסאפ באתר', call: 'לחצו על חיוג באתר', email: 'לחצו על מייל באתר', form: 'מילאו טופס באתר' }[l.kind];
}

type Sheets = 'services' | 'phone' | 'hours' | 'share' | 'post' | 'nosign' | 'colors' | null;

/**
 * The task card (H-01): ONE headline and ONE short line about the thing that waits, and ONE primary action.
 * What Pagey did this week is never listed here: it is the "השבוע עשיתי בשבילכם" row (task.ts).
 */
function Task({ note, onAct, override, counts, onMark }: {
  note: PageyNote | null; onAct: (id: NoteActionId) => void; counts: { pendingReplies: number; newLeads: number };
  override?: { title: string; text: string; cta: string; busy?: boolean; onClick: () => void } | null;
  /** README part 187: "בוצע" / "תזכירו לי בעוד שבוע" (only for tasks that may be marked, once the state loaded) */
  onMark?: ((id: TaskKey, action: 'done' | 'snooze') => void) | null;
}) {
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
  const c = taskCopy(note, counts);
  return (
    <section className="v4-task" data-done={done ? 'true' : undefined} aria-labelledby="v4-task-h" data-row="home.task">
      <div className="v4-task-bot" aria-hidden><LandoBot mood={note.mood} size={62} label="" /></div>
      <p className="v4-eyebrow">{done ? <Check size={16} aria-hidden /> : <Bell size={16} aria-hidden />}{done ? 'הכול מטופל' : 'דבר אחד מחכה לכם'}</p>
      <h2 id="v4-task-h">{bidi(c.title)}</h2>
      {c.line && <p>{bidi(c.line)}</p>}
      {ask && <button type="button" className="v4-btn v4-pri" onClick={() => onAct(ask.id)}>{ask.cta}<ChevronLeft size={20} aria-hidden /></button>}
      {ask && onMark && isMarkable(ask.id) && (
        <div className="v4-task-marks">
          <button type="button" className="v4-btn v4-sec v4-sm" onClick={() => onMark(ask.id as TaskKey, 'done')}><Check size={18} aria-hidden />בוצע</button>
          <button type="button" className="v4-btn v4-sec v4-sm" onClick={() => onMark(ask.id as TaskKey, 'snooze')}><Clock size={18} aria-hidden />תזכירו לי בעוד שבוע</button>
        </div>
      )}
    </section>
  );
}

/**
 * README part 187: "פניות ב-30 הימים האחרונים": the site's forms and button clicks, and Google's call clicks and
 * messages, each with its own chip (the chips always add up to the number). Google missing or failed = said in words,
 * never a 0. The words and the rules: value.ts (client) and src/services/valueSummary.ts (server).
 */
function ValuePanel({ value, onRetry, onConnect }: { value: ValueState; onRetry: () => void; onConnect: (() => void) | null }) {
  const r = row('home.value');
  if (value.status === 'loading') return <div className="v4-card v4-value" aria-busy="true" aria-label="טוען את מספר הפניות"><Skeleton className="h-24 !rounded-[14px]" /></div>;
  if (value.status === 'error') {
    return (
      <section className="v4-card v4-value" aria-labelledby="v4-value-h" data-row="home.value">
        <h2 id="v4-value-h" className="v4-value-h">{r.label}</h2>
        <p className="v4-s" role="status">לא הצלחנו לחשב את המספרים כרגע. זה לא אומר שלא פנו אליכם.</p>
        <button type="button" className="v4-btn v4-sec v4-sm v4-auto" onClick={onRetry}><RefreshCw size={18} aria-hidden />ניסיון חוזר</button>
      </section>
    );
  }
  const v = value.data;
  const chips = valueChips(v);
  const missing = googleMissingLine(v);
  const through = googleThroughLine(v);
  const more = moreFromGoogle(v);
  const prev = previousLine(v);
  const reason = v.google.included ? null : v.google.reason;
  const canConnect = !!onConnect && (reason === 'not_connected' || reason === 'needs_reconnect' || reason === 'no_location');
  const empty = !v.site.included && !v.google.included;
  return (
    <section className="v4-card v4-value" aria-labelledby="v4-value-h" data-row="home.value">
      <div className="v4-value-top">
        <h2 id="v4-value-h" className="v4-value-h">{r.label}</h2>
        <Help r={{ ...r, help: valueHelp(v) }} />
      </div>
      {!empty && <p className="v4-value-num">{v.total.toLocaleString('he-IL')}</p>}
      <p className="v4-s">{bidi(periodLine(v))}</p>
      {chips.length > 0 && (
        <ul className="v4-chips" aria-label="לפי מקור">
          {chips.map((c) => (
            <li key={c.key} className="v4-chip" data-source={c.source}><span className="v4-chip-n">{c.value.toLocaleString('he-IL')}</span><span>{c.label}</span></li>
          ))}
        </ul>
      )}
      {through && <p className="v4-value-note">{bidi(through)}</p>}
      {more && <p className="v4-value-more"><b>עוד מגוגל:</b> {bidi(more)}</p>}
      {missing && <p className="v4-value-warn" role="note">{missing}</p>}
      {missing && canConnect && <button type="button" className="v4-btn v4-sec v4-sm v4-auto" onClick={onConnect!}><PlugZap size={18} aria-hidden />{reason === 'needs_reconnect' ? 'חיבור הכרטיס בגוגל מחדש' : 'חיבור הכרטיס בגוגל'}</button>}
      {prev && <p className="v4-value-prev">{bidi(prev)}</p>}
    </section>
  );
}

/**
 * GX-05: the promotion product ended, or ends within ENDING_NOTICE_DAYS: what is kept, and how to come back.
 * From GET /api/me/status `entitlement {state, endsAt, kind}` (README part 175); unknown = nothing shows.
 */
function EndedBanner({ entitlement }: { entitlement: Entitlement | null }) {
  const st = endNotice(entitlement);
  if (!st) return null;
  const r = row('home.ctx.ended');
  let when = '';
  try { if (st.at) when = new Date(st.at).toLocaleDateString('he-IL', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { /* no date */ }
  const what = st.beta ? 'תקופת הניסיון של הקידום בגוגל' : 'המנוי לקידום בגוגל';
  const title = st.ended
    ? (st.beta ? `${what} הסתיימה` : r.label) + (when ? ` ב-${when}` : '')
    : `${what} ${st.beta ? 'תסתיים' : 'יסתיים'}${when ? ` ב-${when}` : ' בקרוב'}`;
  return (
    <section className="v4-card v4-banner" data-tone="warn" aria-labelledby="v4-ended" data-row="home.ctx.ended">
      <h2 id="v4-ended">{title}</h2>
      {st.ended
        ? <p>האתר, הפניות ופרטי העסק נשמרו. הפוסטים והתשובות לביקורות בגוגל הפסיקו, והחיבור לכרטיס בגוגל נותק.</p>
        : <p>עד אז הכול ממשיך כרגיל. אחרי זה הפוסטים והתשובות לביקורות ייעצרו, והאתר, הפניות ופרטי העסק יישמרו.</p>}
      <p>{st.ended ? 'כדי להחזיר: בוחרים מסלול, ומחברים שוב את הכרטיס בגוגל. הפרטים שאישרתם כבר שמורים.' : st.beta ? 'כדי להמשיך בלי הפסקה, בחרו מסלול.' : 'כדי להמשיך בלי הפסקה, חדשו את המנוי.'}</p>
      <a className="v4-btn v4-pri v4-auto" href="/seo-plan">{st.beta && !st.ended ? 'בחירת מסלול' : 'חידוש המנוי לקידום'}</a>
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
  const website = useWebsiteSuggestion(seo?.preview ?? false, approved && !lost);
  const reviews = useReviewStats(seo);
  const biz = useSavedBusiness(seo?.reviewsFetch ?? authFetch, auto?.truth.status === 'ok' ? auto.truth.data?.card.name ?? null : null);
  // README part 187: the value panel and the task card's "בוצע" / "תזכירו לי בעוד שבוע"
  const value = useValueSummary(!!seo?.preview);
  const taskState = useTaskState(!!seo?.preview);

  // the one definition of "new" (leads.ts): the task, this card, the עוד row and the inquiries screen agree
  const weekLeads = useMemo(() => (leads ?? []).filter((l) => inLeadWeek(l)), [leads]);
  const { fresh } = leadCounts(leads);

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
    // connectBlocked (README part 175): Google connect is closed for this account on purpose. Said here, in the new
    // dashboard; the earlier one stays one tap away (DashboardV4 does not switch to it by itself).
    if (hmode === 'legacy' && (auto?.gbp?.connectBlocked || ctx.me?.connectBlocked)) {
      const r = row('home.ctx.blocked');
      return (
        <section className="v4-card v4-banner v4-col" data-tone="info" role="status" data-row="home.ctx.blocked">
          <h2><PlugZap size={22} aria-hidden />{r.label}</h2>
          <p>{r.desc}. בינתיים הכלים לקידום בגוגל נמצאים בדשבורד הקודם, ונעדכן אתכם כשהחיבור ייפתח.</p>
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
            auto={seo.auto} step={setupStep(seo.auto, seo.finishing)} page={ctx.includedPage} monthlyDigest={ctx.me ? ctx.me.monthlyDigest : undefined}
            onHome={() => { seo.endFinishing(); go({ tab: 'home' }); }}
            onSettings={() => go({ tab: 'more', screen: 'automation' })} onBusiness={() => go({ tab: 'google', screen: 'approve' })} onPlan={() => go({ tab: 'more', screen: 'settings' })}
          />
          {/* GX-08 (README part 177): no Google listing yet: a short guide, and the details by hand meanwhile */}
          {!seo.finishing && setupStep(seo.auto, false) === 1 && <NoCardRows seo={seo} />}
        </div>
      );
    }
  }

  // ── the note: the one thing that waits ──
  const ok = <T,>(l: { status: string; data?: T } | undefined) => (l && l.status === 'ok' ? (l as { data: T }).data : null);
  // README part 187: a task the owner marked gives way to the next one; each task's "instance" (taskState.ts)
  const ts = taskState.tasks;
  const newestNew = (leads ?? []).filter((l) => isNewLead(l)).map((l) => l.created_at).sort().pop() ?? null;
  const waiting = auto?.automation.status === 'ok' && auto.automation.data?.postsMode === 'approve'
    ? (ok(auto.posts) ?? []).find((p) => p.status === 'scheduled') ?? null : null;
  const sigIn: SigInput = { newestNewLead: newestNew, pendingReplies: seo?.pendingReplies ?? null, waitingPost: waiting ? waiting.id : null };
  const skip = (id: NoteActionId) => !!ts?.ready && isMarkable(id) && taskHidden(id, ts.tasks[id], taskSig(id, sigIn));
  const linkDue = ts && seo ? (seo.data.input.hasBusiness ? reviewLinkDue(ts.reviewLink) : false) : undefined;
  const note = seo && auto
    ? buildPageyNote({
      product: 'promo', now: new Date(), member,
      details: seo.hmode === 'approved' ? { approvedAt: auto.truth.status === 'ok' ? auto.truth.data?.approvedAt ?? '' : '' } : 'loading',
      activity: ok(auto.activity), activityFailed: auto.activity.status === 'error',
      automation: ok(auto.automation), posts: ok(auto.posts),
      pendingReplies: seo.pendingReplies, gbp: auto.gbp, leads: leads ?? null,
      reviewRequestsThisMonth: seo.data.input.hasBusiness ? seo.data.requestsSent : null,
      reviewLinkDue: linkDue, skip,
    })
    : buildPageyNote({ product: 'pages', now: new Date(), member, failed: ctx.dataError, pages, leads: leads ?? [], skip });
  const onMark = ts?.ready ? async (id: TaskKey, action: 'done' | 'snooze') => {
    const e = await taskState.mark(id, action, taskSig(id, sigIn));
    toast(e ?? markToast(id, action));
  } : null;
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
  // ended and came back): GET /api/seo/truth or /api/me/status `needsConsent`. The button is the existing consent
  // flow (POST /api/seo/truth/approve), which restores it; the server never does that by itself.
  const noConsent = !!seo && approved && !member && (auto!.needsConsent || ctx.me?.needsConsent === true);
  const consent = noConsent ? {
    title: 'אשרו שוב שנפרסם בשמכם', text: 'הפרטים שלכם מאושרים, אבל הפרסום בשמכם נעצר כשהמנוי הסתיים. אישור אחד, ואני חוזר לפרסם פוסטים ולענות לביקורות.',
    cta: 'אישור הפרסום בשמכם', busy: consentBusy,
    onClick: async () => { setConsentBusy(true); const e = await auto!.approve(); setConsentBusy(false); toast(e ?? 'תודה. חזרתי לעבוד בשבילכם.'); if (!e) ctx.reloadMe(); },
  } : null;

  // GX-08 (README part 177): details typed in by hand, no listing yet: the one thing left is connecting it (never "נותק")
  const manual = !!seo && approved && auto!.truth.status === 'ok' && isManualTruth(auto!.truth.data);
  const manualTask = manual ? {
    title: 'חיבור הכרטיס בגוגל', text: 'פרטי העסק שמורים, ואפשר ליצור את האתר כבר עכשיו. אחרי שתפתחו ותחברו את הכרטיס בגוגל, אתחיל לפרסם פוסטים ולענות לביקורות.',
    cta: 'חיבור הכרטיס בגוגל', onClick: () => go({ tab: 'google' }),
  } : null;

  // the task card shows the inquiries (no override above it): the card below then lists them without a headline
  const inqTask = !consent && !manualTask && note?.ask?.id === 'reply_inquiry';

  // ── status chips ──
  const siteState = !site ? { text: pages.length > 1 ? `${pages.length} אתרים` : 'עוד אין אתר', tone: 'info' as const }
    : site.paused_at && site.status !== 'frozen' ? { text: 'מוסתר מלקוחות', tone: 'warn' as const }
    : site.status === 'published' ? { text: 'פתוח ללקוחות', tone: 'ok' as const }
      : site.status === 'frozen' ? { text: 'מוסתר מלקוחות', tone: 'warn' as const } : { text: 'עוד לא פורסם', tone: 'warn' as const };
  const views = pages.filter((p) => p.status === 'published').reduce((s, p) => s + (p.view_count ?? 0), 0);
  const gState = manual ? { text: 'עוד לא מחובר', tone: 'warn' as const } : !auto?.gbp ? { text: 'בודקים…', tone: 'info' as const } : auto.gbp.failed ? { text: 'לא נבדק', tone: 'warn' as const } : lost ? { text: 'צריך חיבור', tone: 'warn' as const } : { text: 'תקין', tone: 'ok' as const };

  // ── shortcuts: the same sheet / editor as the row in its area ──
  const ed = (focus: Parameters<typeof editorHref>[1]) => (site ? editorHref(site.slug, focus) : null);
  const R = (id: string) => row(id);
  const short: { id: string; icon: typeof Palette; href?: string | null; onClick?: () => void; external?: boolean }[] = [
    // README part 176: the same "צבעים" sheet as the row in "האתר שלי" (no editor, no new tab)
    { id: 'home.colors', icon: Palette, onClick: () => (site ? setSheet('colors') : go({ tab: 'site' })) },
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
        {!member && <EndedBanner entitlement={ctx.me?.entitlement ?? null} />}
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
          <Task note={note} onAct={act} override={consent ?? manualTask} counts={{ pendingReplies: seo?.pendingReplies ?? 0, newLeads: fresh }} onMark={onMark} />
          <ValuePanel value={value.value} onRetry={value.reload} onConnect={product === 'seo' ? () => go({ tab: 'google', screen: 'connection' }) : null} />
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
                  : reviews ? <span className="v4-v"><bdi dir="ltr">{reviews.rating.toLocaleString('he-IL', { maximumFractionDigits: 1 })}</bdi> ★<span className="v4-s"> · {reviews.count} ביקורות</span></span>
                    : <Pill tone="ok">אין מחכות</Pill>}
              </a>
            ) : null}
          </div>

          {/* H-13: the number leads to the list behind it. README part 179: when the task above is already about the
              inquiries, the card does not repeat its count: only the latest ones, and the way to the list */}
          <div className="v4-card v4-inq" data-row="home.inquiries" data-compact={inqTask ? 'true' : undefined}>
            {inqTask ? (
              <div className="v4-inq-head">
                <h2 className="v4-inq-mini">הפניות האחרונות</h2>
                <button type="button" className="v4-linkbtn" onClick={() => go({ tab: 'more', screen: 'inquiries' })}>לכל הפניות<ChevronLeft size={18} aria-hidden /></button>
              </div>
            ) : (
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
            )}
            {weekLeads.slice(0, inqTask ? 3 : 2).map((l) => (
              <div key={`${l.kind}-${l.id}`} className="v4-inq-row">
                <span className="v4-dot" aria-hidden>{leadName(l).charAt(0)}</span>
                <span className="v4-grow">
                  <span className="v4-t">{bidi(leadName(l))}{inqTask && isNewLead(l) && <span className="v4-new">חדשה</span>}</span>
                  <span className="v4-s">{bidi(`${leadLine(l)} · ${relTime(l.created_at)}`)}</span>
                </span>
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
      {/* README part 176: the one services sheet and the one contact sheet, the same as in "האתר שלי" */}
      <ServicesSheet open={sheet === 'services'} onClose={() => setSheet(null)} site={site} seo={seo} />
      <SiteContactSheet open={sheet === 'phone' || sheet === 'hours'} onClose={() => setSheet(null)} site={site} seo={seo} />
      <ColorsSheet open={sheet === 'colors'} onClose={() => setSheet(null)} site={site} />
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
