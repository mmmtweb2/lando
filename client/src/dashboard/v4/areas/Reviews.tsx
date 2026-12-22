import { useState } from 'react';
import { Bot, Code2, Link as LinkIcon, MessageCircle, MessageSquareText, Printer, RefreshCw, Star, Users, Globe, Megaphone } from 'lucide-react';
import ReviewDraftsCard from '../../../components/ReviewDraftsCard';
import ReviewRequestsCard, { NO_BUSINESS } from '../../../components/ReviewRequestsCard';
import ReviewMessageEditor from '../../../components/ReviewMessageEditor';
import { signPath } from '../../../lib/reviewSign';
import { useReviewMessage } from '../../../lib/useReviewMessage';
import ReviewKit from '../../v3/autopilot/ReviewKit';
import ReviewsEmbed from '../../v3/autopilot/ReviewsEmbed';
import ReviewCatchupCard from '../../v3/autopilot/ReviewCatchupCard';
import ActivityFeed from '../../v3/autopilot/ActivityFeed';
import { PageLinkSection } from '../../v3/autopilot/PageLinkSection';
import { isApproved } from '../../v3/autopilot/mode';
import { KIT, REVIEWS_AREA } from '../../v3/autopilotCopy';
import { useV4 } from '../DashboardV4';
import { row, shows } from '../ia';
import { editorHref } from '../routing';
import { MoreOptions, Row, Rows, Screen, SecH, Sheet, useToast } from '../ui';
import { useSavedBusiness } from '../parts';
import { useReviewStats } from '../stats';
import type { SeoData } from '../types';

// ביקורות (actions.md 2.4). The promotion product: what waits for approval first (the existing drafts card,
// in place), then the three ways to get more reviews, then the rest under "עוד אפשרויות". The pages-only
// account gets one row: what the promotion product does for reviews.

type SheetId = 'whatsapp' | 'nosign' | 'onsite' | 'embed' | 'requests' | 'message' | null;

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

export default function ReviewsArea() {
  const { seo, product, member, go, route, site } = useV4();
  const toast = useToast();
  const [sheet, setSheet] = useState<SheetId>(null);
  const [reload, setReload] = useState(0);
  const stats = useReviewStats(seo);
  const cardName = seo?.auto.truth.status === 'ok' ? seo.auto.truth.data?.card.name ?? null : null;
  const biz = useSavedBusiness(seo?.reviewsFetch, cardName);

  if (product === 'pages' || !seo) return <Offer />;
  const { auto } = seo;
  const card = auto.truth.status === 'ok' ? auto.truth.data?.card ?? null : null;
  const link = card?.reviewUrl?.trim() ?? '';
  const approved = isApproved(auto);

  if (route.screen === 'answered') {
    const replies = auto.activity.status === 'ok'
      ? { status: 'ok' as const, data: auto.activity.data.filter((a) => a.kind === 'reply_published') }
      : auto.activity;
    return (
      <Screen title={row('reviews.answered').label} sub={row('reviews.answered').desc} backLabel="חזרה לביקורות" onBack={() => go({ tab: 'reviews' })}>
        <div className="dv2 dv3 dv4 v4-legacy" data-row="reviews.answered"><ActivityFeed activity={replies} onRetry={auto.reload} onAutomation={() => go({ tab: 'more', screen: 'automation' })} /></div>
      </Screen>
    );
  }

  const copy = async () => {
    if (!link) { toast('הקישור לביקורת יופיע אחרי שהכרטיס בגוגל ייקרא.'); return; }
    try { await navigator.clipboard.writeText(link); toast('הקישור לביקורת הועתק'); } catch { toast('לא הצלחנו להעתיק. הקישור מופיע ב"שליחה בוואטסאפ".'); }
  };
  const signHref = biz.status === 'ok' && biz.id ? signPath(biz.id) : undefined;
  const show = (id: string) => shows(row(id), product, member);

  return (
    <div className="v4-reviews v4-narrow">
      {stats && <p className="v4-sub v4-headline"><bdi dir="ltr">{stats.rating.toLocaleString('he-IL', { maximumFractionDigits: 1 })}</bdi> ★ · {stats.count.toLocaleString('he-IL')} ביקורות בגוגל</p>}

      {/* contextual: old reviews without an answer (with a visible error and a retry when the check fails) */}
      {approved && (
        <div className="v4-ctx dv2 dv3 dv4 v4-legacy" data-row="reviews.ctx.catchup">
          <ReviewCatchupCard fetcher={seo.reviewsFetch} onDrafted={() => setReload((n) => n + 1)} onChooseBusiness={() => go({ tab: 'google', screen: 'connection' })} />
        </div>
      )}

      <SecH>{row('reviews.pending').label}{seo.pendingReplies > 0 ? ` (${seo.pendingReplies})` : ''}</SecH>
      <p className="v4-sub v4-desc">{row('reviews.pending').desc}</p>
      <div className="dv2 dv3 dv4 v4-legacy dv4-touch" data-row="reviews.pending">
        <ReviewDraftsCard
          fetcher={seo.reviewsFetch} reload={reload} title={REVIEWS_AREA.draftsTitle} emptyText={REVIEWS_AREA.draftsEmpty} hint={REVIEWS_AREA.draftsHint}
          onChange={() => seo.data.reload()}
        />
      </div>

      <SecH>לקבל עוד ביקורות</SecH>
      <Rows label="לקבל עוד ביקורות">
        <Row id="reviews.whatsapp" icon={MessageCircle} onClick={() => setSheet('whatsapp')} />
        {signHref ? <Row id="reviews.sign" icon={Printer} href={signHref} external /> : <Row id="reviews.sign" icon={Printer} onClick={() => setSheet('nosign')} />}
        <Row id="reviews.copylink" icon={LinkIcon} onClick={() => void copy()} />
        <Row id="reviews.answered" icon={MessageSquareText} onClick={() => go({ tab: 'reviews', screen: 'answered' })} />
        <Row id="reviews.how" icon={Bot} onClick={() => go({ tab: 'more', screen: 'automation' })} />
      </Rows>

      <MoreOptions>
        <ul className="v4-card v4-rows">
          <Row id="reviews.onsite" icon={Globe} onClick={() => setSheet('onsite')} desc={stats ? `${row('reviews.onsite').desc.split('.')[0]}. עכשיו: ${stats.count} ביקורות, דירוג ${stats.rating.toLocaleString('he-IL', { maximumFractionDigits: 1 })}` : undefined} />
          <Row id="reviews.embed" icon={Code2} onClick={() => setSheet('embed')} />
          <Row id="reviews.requests" icon={Users} onClick={() => setSheet('requests')} />
          {show('reviews.message') && <Row id="reviews.message" icon={Star} onClick={() => setSheet('message')} />}
        </ul>
      </MoreOptions>

      <Sheet open={sheet === 'whatsapp'} title="שליחה בוואטסאפ" onClose={() => setSheet(null)} wideBody>
        <div className="dv2 dv3 dv4 v4-legacy">
          <ReviewKit auto={auto} onBusiness={() => { setSheet(null); go({ tab: 'google' }); }} fetcher={seo.reviewsFetch}
            personal={<ReviewRequestsCard fetcher={seo.reviewsFetch} embedded={{ title: KIT.personalTitle, lead: KIT.personalLead, hasEditor: true }} />} />
        </div>
      </Sheet>
      <Sheet open={sheet === 'nosign'} title="שלט להדפסה" onClose={() => setSheet(null)}>
        <p className="v4-lead" role="status">{biz.status === 'loading' ? 'בודקים…' : NO_BUSINESS}</p>
        <button type="button" className="v4-btn v4-sec" onClick={biz.reload}><RefreshCw size={20} aria-hidden />בדיקה חוזרת</button>
      </Sheet>
      <Sheet open={sheet === 'onsite'} title={row('reviews.onsite').label} onClose={() => setSheet(null)}>
        <div className="dv2 dv3 dv4 v4-legacy"><PageLinkSection preview={seo.preview} /></div>
        {site && <p className="v4-sub v4-mt">להסתרת הביקורות מהאתר: <a href={editorHref(site.slug, 'sections')}>הסתרת חלקים באתר</a>.</p>}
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
    </div>
  );
}
