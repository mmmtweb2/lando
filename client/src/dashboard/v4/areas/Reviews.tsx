import { useCallback, useEffect, useState } from 'react';
import { Bot, Code2, PenLine, Link as LinkIcon, MessageCircle, MessageSquareReply, MessageSquareText, Printer, RefreshCw, Star, Users, Globe, Megaphone } from 'lucide-react';
import ReviewRequestsCard, { NO_BUSINESS } from '../../../components/ReviewRequestsCard';
import ReviewMessageEditor from '../../../components/ReviewMessageEditor';
import ReplyVoiceEditor from '../../../components/ReplyVoiceEditor';
import { signPath } from '../../../lib/reviewSign';
import { useReviewMessage } from '../../../lib/useReviewMessage';
import ReviewKit from '../../v3/autopilot/ReviewKit';
import ReviewsEmbed from '../../v3/autopilot/ReviewsEmbed';
import { PageLinkSection } from '../../v3/autopilot/PageLinkSection';
import { isApproved } from '../../v3/autopilot/mode';
import { CATCHUP, KIT } from '../../v3/autopilotCopy';
import { relTime } from '../../v3/autopilot/format';
import { type CatchupStatus, loadCatchupStatus } from '../../v3/autopilot/catchupStatus';
import { useV4 } from '../DashboardV4';
import { MEMBER_DENIED, isMemberDenied } from '../../../lib/actingAccount';
import { row, shows } from '../ia';
import { editorHref } from '../routing';
import { MoreOptions, Row, Rows, Screen, SecH, Sheet, useToast } from '../ui';
import { useSavedBusiness } from '../parts';
import { useReviewStats } from '../stats';
import { noteReviewLinkUse } from '../useHome';
import PendingReplies, { Stars } from '../screens/PendingReplies';
import type { SeoData } from '../types';

// ביקורות (actions.md 2.4, README part 177). The promotion product: what waits for approval first (in v4's own
// list, with words that follow what can really be published), the old reviews without an answer as a context row,
// then the three ways to get more reviews, "ענינו לאחרונה" and "איך עונים לבד", and the rest under
// "עוד אפשרויות". The pages-only account gets one row: what the promotion product does for reviews.

type SheetId = 'whatsapp' | 'nosign' | 'onsite' | 'embed' | 'requests' | 'message' | 'signature' | null;

/** "שינוי נוסח ההודעה ללקוחות": the editor of the saved business's wording, open. */
function MessageSheet({ seo, businessId }: { seo: SeoData; businessId: string | null }) {
  const msg = useReviewMessage(businessId, seo.reviewsFetch);
  const card = seo.auto.truth.status === 'ok' ? seo.auto.truth.data?.card ?? null : null;
  const link = card?.reviewUrl?.trim() ?? '';
  if (!businessId || !card) return <p className="v4-lead" role="status">{NO_BUSINESS}</p>;
  return <div className="dv3-skin"><ReviewMessageEditor state={msg} business={card.name} link={link} skin="v3" startOpen /></div>;
}

function Offer() {
  const { go } = useV4();
  return (
    <>
      <p className="v4-sub">ביקורות בגוגל הן חלק מהקידום בגוגל, מנוי נפרד. האתר שלכם נשאר כמו שהוא.</p>
      <Rows><Row id="reviews.offer" icon={Megaphone} onClick={() => go({ tab: 'google', screen: 'promote' })} /></Rows>
    </>
  );
}


/**
 * "הכנת תשובות לביקורות ישנות": a context row only while there is something to prepare. A check that failed says
 * so with a retry (never vanishes as if there were nothing); no chosen listing says that, with the way to choose.
 */
function CatchupRow({ seo, onDrafted }: { seo: SeoData; onDrafted: () => void }) {
  const { go } = useV4();
  const toast = useToast();
  const [s, setS] = useState<CatchupStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const fetcher = seo.reviewsFetch;
  useEffect(() => {
    let live = true;
    // README part 180: one quiet retry after ~4s before the warning (Google's quota refuses for a moment).
    void loadCatchupStatus(fetcher, () => live).then((b) => { if (live) setS(b); });
    return () => { live = false; };
  }, [fetcher, tick]);
  if (!s) return null;
  if (s.denied) {
    return (
      <div className="v4-card v4-banner" data-row="reviews.ctx.catchup">
        <h2><MessageSquareReply size={20} aria-hidden />{row('reviews.ctx.catchup').label}</h2>
        <p>{MEMBER_DENIED}</p>
      </div>
    );
  }
  if (s.failed) {
    return (
      <div className="v4-card v4-banner" data-tone="warn" role="alert" data-row="reviews.ctx.catchup">
        <h2><MessageSquareReply size={20} aria-hidden />{row('reviews.ctx.catchup').label}</h2>
        <p>{CATCHUP.loadFailed}</p>
        <button type="button" className="v4-btn v4-sec v4-auto" onClick={() => { setS(null); setTick((t) => t + 1); }}><RefreshCw size={18} aria-hidden />ניסיון חוזר</button>
      </div>
    );
  }
  if (s.reason) {
    return <Rows><Row id="reviews.ctx.catchup" icon={MessageSquareReply} strong label="בחירת העסק בחשבון הגוגל" desc={s.reason === 'location_missing' ? 'העסק שבחרתם כבר לא מופיע בחשבון הגוגל המחובר' : 'החשבון מחובר, אבל עוד לא נבחר העסק'} onClick={() => go({ tab: 'google', screen: 'connection' })} /></Rows>;
  }
  if (!s.available || s.old <= 0) return null;
  const run = async () => {
    setBusy(true);
    try {
      const r = await fetcher('/api/seo/review-catchup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const b = await r.json().catch(() => ({})) as { drafted?: number; error?: string };
      if (!r.ok) { toast(isMemberDenied(r.status, b) ? MEMBER_DENIED : b.error ?? CATCHUP.failed); return; }
      toast(CATCHUP.done(b.drafted ?? 0));
      onDrafted();
      setTick((t) => t + 1);
    } catch { toast(CATCHUP.failed); } finally { setBusy(false); }
  };
  return (
    <Rows>
      <Row id="reviews.ctx.catchup" icon={MessageSquareReply} strong disabled={busy}
        value={s.old === 1 ? 'ביקורת אחת בלי תשובה' : `${s.old} ביקורות בלי תשובה`}
        desc={busy ? `${CATCHUP.busy} ${CATCHUP.busyHint}` : undefined} onClick={() => void run()} />
    </Rows>
  );
}

interface Recent { id: string; rating: number; reviewer: string | null; reply: string; auto: boolean; publishedAt: string }

/** "ענינו לאחרונה ›": the reviews we answered, newest first, with what we answered (GET /api/seo/review-drafts/recent). */
function Answered({ seo }: { seo: SeoData }) {
  const { go } = useV4();
  const [st, setSt] = useState<Recent[] | 'loading' | 'error'>('loading');
  const [tick, setTick] = useState(0);
  const fetcher = seo.reviewsFetch;
  useEffect(() => {
    let live = true;
    fetcher('/api/seo/review-drafts/recent').then((r) => { if (!r.ok) throw new Error('load'); return r.json(); })
      .then((b: { replies?: Recent[] }) => { if (live) setSt(b.replies ?? []); })
      .catch(() => { if (live) setSt('error'); });
    return () => { live = false; };
  }, [fetcher, tick]);
  const r = row('reviews.answered');
  return (
    <Screen title={r.label} sub={r.desc} backLabel="חזרה לביקורות" onBack={() => go({ tab: 'reviews' })}>
      <div data-row="reviews.answered" className="v4-stack">
        {st === 'loading' && <p className="v4-card v4-pad" role="status" aria-busy="true">טוען…</p>}
        {st === 'error' && (
          <div className="v4-card v4-banner" data-tone="warn" role="alert">
            <p>לא הצלחנו לטעון את התשובות. זה לא אומר שהן נעלמו.</p>
            <button type="button" className="v4-btn v4-sec v4-auto" onClick={() => { setSt('loading'); setTick((t) => t + 1); }}>ניסיון חוזר</button>
          </div>
        )}
        {Array.isArray(st) && st.length === 0 && <p className="v4-card v4-pad v4-empty">עוד לא עלתה מכאן תשובה לגוגל. תשובות שתאשרו, ותשובות התודה ש-Pagey שולח לבד, יופיעו כאן.</p>}
        {Array.isArray(st) && st.length > 0 && (
          <ul className="v4-card v4-rvlist">
            {st.map((x) => (
              <li key={x.id} className="v4-rv">
                <div className="v4-rv-top">
                  <span className="v4-t">{x.reviewer ?? 'לקוח'}</span>
                  <Stars n={x.rating} />
                  <span className="v4-s">{relTime(x.publishedAt)}</span>
                </div>
                <div className="v4-reply">
                  <span className="v4-k">{x.auto ? 'Pagey ענה לבד' : 'אישרתם ועלה לגוגל'}</span>
                  <p className="v4-msg">{x.reply}</p>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="v4-sub">את הביקורות עצמן רואים בכרטיס בגוגל. כאן מופיעות התשובות שעלו מ-Pagey.</p>
      </div>
    </Screen>
  );
}

export default function ReviewsArea() {
  const { seo, product, member, go, route, site } = useV4();
  const toast = useToast();
  const [sheet, setSheet] = useState<SheetId>(null);
  const [reload, setReload] = useState(0);
  const [waiting, setWaiting] = useState<number | null>(null);
  const stats = useReviewStats(seo);
  const cardName = seo?.auto.truth.status === 'ok' ? seo.auto.truth.data?.card.name ?? null : null;
  const biz = useSavedBusiness(seo?.reviewsFetch, cardName);
  const reloadData = seo?.data.reload;
  const onChange = useCallback(() => { reloadData?.(); }, [reloadData]);

  if (product === 'pages' || !seo) return <Offer />;
  const { auto } = seo;
  const card = auto.truth.status === 'ok' ? auto.truth.data?.card ?? null : null;
  const link = card?.reviewUrl?.trim() ?? '';
  const approved = isApproved(auto);

  if (route.screen === 'answered') return <Answered seo={seo} />;

  const copy = async () => {
    if (!link) { toast('הקישור לביקורת יופיע אחרי שהכרטיס בגוגל ייקרא.'); return; }
    try { await navigator.clipboard.writeText(link); noteReviewLinkUse('copy', seo.reviewsFetch); toast('הקישור לביקורת הועתק'); } catch { toast('לא הצלחנו להעתיק. הקישור מופיע ב"שליחה בוואטסאפ".'); }
  };
  const signHref = biz.status === 'ok' && biz.id ? signPath(biz.id) : undefined;
  const show = (id: string) => shows(row(id), product, member);
  const n = waiting ?? seo.pendingReplies;

  return (
    <div className="v4-reviews v4-narrow">
      {stats && <p className="v4-sub v4-headline"><bdi dir="ltr">{stats.rating.toLocaleString('he-IL', { maximumFractionDigits: 1 })}</bdi> ★ · {stats.count.toLocaleString('he-IL')} ביקורות בגוגל</p>}

      {/* contextual: old reviews without an answer (a visible error and a retry when the check fails) */}
      {approved && <div className="v4-ctx"><CatchupRow seo={seo} onDrafted={() => setReload((x) => x + 1)} /></div>}

      <SecH>{row('reviews.pending').label}{n > 0 ? ` (${n})` : ''}</SecH>
      <p className="v4-sub v4-desc">{row('reviews.pending').desc}</p>
      <PendingReplies seo={seo} reload={reload} onChange={onChange} onCount={setWaiting} />

      <SecH>לקבל עוד ביקורות</SecH>
      <Rows label="לקבל עוד ביקורות">
        <Row id="reviews.whatsapp" icon={MessageCircle} onClick={() => setSheet('whatsapp')} />
        {signHref ? <Row id="reviews.sign" icon={Printer} href={signHref} external /> : <Row id="reviews.sign" icon={Printer} onClick={() => setSheet('nosign')} />}
        <Row id="reviews.copylink" icon={LinkIcon} onClick={() => void copy()} />
      </Rows>
      <Rows>
        <Row id="reviews.answered" icon={MessageSquareText} onClick={() => go({ tab: 'reviews', screen: 'answered' })} />
        <Row id="reviews.how" icon={Bot} onClick={() => go({ tab: 'more', screen: 'automation' })} />
      </Rows>

      <MoreOptions>
        <ul className="v4-card v4-rows">
          <Row id="reviews.onsite" icon={Globe} onClick={() => setSheet('onsite')} desc={stats ? `${row('reviews.onsite').desc.split('.')[0]}. עכשיו: ${stats.count} ביקורות, דירוג ${stats.rating.toLocaleString('he-IL', { maximumFractionDigits: 1 })}` : undefined} />
          <Row id="reviews.embed" icon={Code2} onClick={() => setSheet('embed')} />
          <Row id="reviews.requests" icon={Users} onClick={() => setSheet('requests')} />
          {show('reviews.message') && <Row id="reviews.message" icon={Star} onClick={() => setSheet('message')} />}
          {show('reviews.signature') && <Row id="reviews.signature" icon={PenLine} onClick={() => setSheet('signature')} />}
        </ul>
      </MoreOptions>

      <Sheet open={sheet === 'whatsapp'} title="שליחה בוואטסאפ" onClose={() => setSheet(null)} wideBody>
        <p className="v4-lead">הודעה כללית עם קישור לכל מי שתרצו, או בקשה אישית ללקוח עם תזכורת אחת אחרי שבוע. ההודעה יוצאת מהוואטסאפ שלכם.</p>
        <div className="dv2 dv3 dv4 v4-legacy">
          <ReviewKit auto={auto} onBusiness={() => { setSheet(null); go({ tab: 'google' }); }} fetcher={seo.reviewsFetch} onShared={(via) => noteReviewLinkUse(via, seo.reviewsFetch)}
            personal={<ReviewRequestsCard fetcher={seo.reviewsFetch} embedded={{ title: KIT.personalTitle, lead: KIT.personalLead, hasEditor: true }} />} />
        </div>
      </Sheet>
      <Sheet open={sheet === 'nosign'} title="שלט להדפסה" onClose={() => setSheet(null)}>
        <p className="v4-lead" role="status">{biz.status === 'loading' ? 'בודקים…' : NO_BUSINESS}</p>
        <button type="button" className="v4-btn v4-sec" onClick={biz.reload}><RefreshCw size={20} aria-hidden />בדיקה חוזרת</button>
      </Sheet>
      <Sheet open={sheet === 'onsite'} title={row('reviews.onsite').label} onClose={() => setSheet(null)}>
        <div className="dv2 dv3 dv4 v4-legacy"><PageLinkSection preview={seo.preview} /></div>
        {site && <p className="v4-sub v4-mt">להסתרת הביקורות מהאתר: <a href={editorHref(site.slug, 'sections')}>הסתרת חלקים באתר</a>. להחזרה, אותו מקום.</p>}
      </Sheet>
      <Sheet open={sheet === 'embed'} title={row('reviews.embed').label} onClose={() => setSheet(null)}>
        <div className="dv2 dv3 dv4 v4-legacy"><ReviewsEmbed fetcher={seo.reviewsFetch} preview={seo.preview} open /></div>
      </Sheet>
      <Sheet open={sheet === 'requests'} title={row('reviews.requests').label} onClose={() => setSheet(null)}>
        <div className="dv2 dv3 dv4 v4-legacy"><ReviewRequestsCard fetcher={seo.reviewsFetch} embedded={{ title: KIT.personalTitle, lead: row('reviews.requests').desc, hasEditor: false }} /></div>
      </Sheet>
      <Sheet open={sheet === 'message'} title={row('reviews.message').label} onClose={() => setSheet(null)}>
        <MessageSheet seo={seo} businessId={biz.id} />
      </Sheet>
      <Sheet open={sheet === 'signature'} title={row('reviews.signature').label} onClose={() => setSheet(null)}>
        {biz.id ? <div className="dv3-skin"><ReplyVoiceEditor businessId={biz.id} fetcher={seo.reviewsFetch} /></div> : <p className="v4-lead" role="status">{NO_BUSINESS}</p>}
      </Sheet>
    </div>
  );
}
