import { useState, type ReactNode } from 'react';
import { ArrowLeft, Check, ChevronLeft, FileCheck, Globe, Link2Off, MessageSquare, type LucideIcon } from 'lucide-react';
import type { LeadFeedItem, LeadsSummary } from '../../../components/LeadsTable';
import { Skeleton } from '../../ui';
import { CARD, HOME } from '../autopilotCopy';
import { ActivityLines } from './ActivityFeed';
import NextPostCard from './NextPostCard';
import { LoadError, Notice } from './bits';
import { WEBSITE } from './profileCopy';
import { useWebsiteSuggestion } from './useGbpProfile';
import './dashboard-v3-profile.css';
import { shortDate } from './format';
import { autoAvailable, isApproved } from './mode';
import { ownerPaused, type NoteActionId } from '../../pagey/note';
import { homeNumbers, last30, type HomeNumbers } from './numbers';
import { sampleFlag } from './sample';
import type { Autopilot } from './useAutopilot';

// The promotion home (docs/dashboard-v4-spec.md, part B). Four things and nothing else:
//   1. we are working for you, since when, and one number for one period (numbers.ts)
//   2. what waits for you (only what truly needs the owner; otherwise one calm line)
//   3. the next post, compact
//   4. what we did and what came in, in one block
// Until the business details are approved the home is ONE step, and nothing competes with it.

/** The first step, alone: approve the business details so we can start. */
export function FirstStep({ auto, onOpen }: { auto: Autopilot; onOpen: () => void }) {
  if (!autoAvailable(auto)) return null;
  const { truth } = auto;
  if (truth.status === 'loading') return <Skeleton className="h-56 !rounded-[24px]" />;
  if (truth.status === 'error') return <LoadError text={CARD.loadError} onRetry={auto.reload} />;
  if (truth.data?.approvedAt) return null;
  return (
    <section className="dv4-first" aria-labelledby="dv4-first">
      <h2 id="dv4-first">{CARD.rowTitle}</h2>
      <p>{truth.data !== null ? HOME.firstBody : HOME.firstBodyBefore}</p>
      <div className="dv4-first-foot">
        <button type="button" className="dv3-btn" onClick={onOpen}>{CARD.cta} <ArrowLeft size={18} aria-hidden /></button>
        <span>{HOME.firstTime}. {HOME.firstNote}</span>
      </div>
    </section>
  );
}

/** We are working, since when, and the month's one number. */
export function HomeHero({ auto, numbers }: { auto: Autopilot; numbers: HomeNumbers }) {
  const at = auto.truth.status === 'ok' ? auto.truth.data?.approvedAt ?? null : null;
  // Publishing switched off by the owner: the banner must not say "we are working for you" (same layout).
  const paused = ownerPaused(auto.automation.status === 'ok' ? auto.automation.data : null);
  return (
    <section className="dv4-hero" data-paused={paused ? 'true' : undefined} aria-labelledby="dv4-hero">
      <div className="dv4-hero-text">
        <h2 id="dv4-hero"><span className="dv4-pulse" aria-hidden />{paused ? HOME.heroPaused : HOME.heroTitle}</h2>
        {paused ? <p>{HOME.heroPausedSub}</p> : at && <p>{HOME.heroSince(shortDate(at))}</p>}
        {numbers.impressions !== null && <p>{HOME.heroSeen(numbers.impressions)}</p>}
      </div>
      <p className="dv4-hero-num">
        <strong className="tabular-nums">{numbers.total}</strong>
        <span>{numbers.totalLabel}</span>
      </p>
    </section>
  );
}

/** Scrolls to the next post and puts the focus on its heading ("מה מחכה לכם", and the note's "לאישור הפוסט"). */
export function toPost() {
  const el = document.getElementById('dv3-post');
  if (!el) return;
  let reduce = false;
  try { reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { /* keep the default */ }
  el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
  el.focus({ preventScroll: true });
}

interface WaitingProps {
  /**
   * "פתק מ-Pagey" is on screen (redesign phase 2): its one ask ('none' = it asks nothing). The list then leaves out
   * that same item and the calm "nothing waits" line, and hides itself when nothing else is left. null = no note.
   */
  noteAsk?: NoteActionId | 'none' | null;
  auto: Autopilot;
  /** review reply drafts that wait for approval */
  pendingReplies: number;
  onReviews: () => void;
  onProfile: () => void;
}

/** "מה מחכה לכם": only what cannot move without the owner. Otherwise one calm line. */
export function Waiting({ auto, pendingReplies, onReviews, onProfile, noteAsk = null }: WaitingProps) {
  const a = auto.automation.status === 'ok' ? auto.automation.data : null;
  const posts = auto.posts.status === 'ok' ? auto.posts.data : [];
  const postWaits = !!a && a.live && a.postsMode === 'approve' && posts.some((p) => p.status === 'scheduled');
  const lost = !!auto.gbp && auto.gbp.enabled && (auto.gbp.needsReconnect || !auto.gbp.connected);
  // Our published page could be the website on the Google listing (docs/gbp-sync-spec.md).
  const site = useWebsiteSuggestion(auto.preview, isApproved(auto) && !lost);
  const [siteBusy, setSiteBusy] = useState(false);
  const [siteNote, setSiteNote] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const acceptSite = async () => {
    setSiteBusy(true);
    const e = await site.accept();
    setSiteBusy(false);
    setSiteNote(e ? { kind: 'error', text: e } : { kind: 'ok', text: WEBSITE.done });
  };
  const items: { key: string; Icon: LucideIcon; title: string; sub: ReactNode; cta: string; onClick: () => void; busy?: boolean }[] = [];
  if (site.suggestion) {
    const s = site.suggestion;
    items.push({ key: 'website', Icon: Globe, title: WEBSITE.title, sub: s.current ? <>{WEBSITE.subReplaceBefore}:<span dir="ltr" className="dv4-url">{s.current}</span>{WEBSITE.subReplaceAfter}</> : WEBSITE.subNone, cta: WEBSITE.cta, onClick: () => void acceptSite(), busy: siteBusy });
  }
  if (lost) items.push({ key: 'gbp', Icon: Link2Off, title: HOME.reconnect, sub: HOME.reconnectSub, cta: HOME.reconnectCta, onClick: onProfile });
  if (pendingReplies > 0) items.push({ key: 'replies', Icon: MessageSquare, title: HOME.replies(pendingReplies), sub: HOME.repliesSub, cta: HOME.repliesCta, onClick: onReviews });
  if (postWaits) items.push({ key: 'post', Icon: FileCheck, title: HOME.post, sub: HOME.postSub, cta: HOME.postCta, onClick: toPost });

  // what the note already says is not said twice
  const SAME: Partial<Record<NoteActionId, string>> = { reconnect: 'gbp', approve_replies: 'replies', approve_post: 'post' };
  const dup = noteAsk && noteAsk !== 'none' ? SAME[noteAsk] : undefined;
  if (dup) items.splice(0, items.length, ...items.filter((i) => i.key !== dup));
  const noteEl = siteNote && <div aria-live="polite"><Notice kind={siteNote.kind}>{siteNote.text}</Notice></div>;
  if (items.length === 0 && noteAsk) return noteEl || null;
  if (items.length === 0) {
    return (
      <>
      {noteEl}
      <p className="dv4-calm" role="status">
        <span className="dv4-calm-mark" aria-hidden><Check size={14} strokeWidth={3} /></span>
        <span><strong>{HOME.nothing}.</strong> {HOME.nothingSub}</span>
      </p>
      </>
    );
  }
  return (
    <section className="dv4-card dv4-waiting" aria-labelledby="dv3-waiting">
      <div className="dv4-card-head"><h3 id="dv3-waiting">{HOME.waitingTitle}</h3></div>
      <ul>
        {items.map(({ key, Icon, title, sub, cta, onClick, busy }) => (
          <li key={key}>
            <span className="dv4-icon" aria-hidden><Icon size={20} /></span>
            <div className="dv4-waiting-text"><strong>{title}</strong><small>{sub}</small></div>
            <button type="button" className="dv3-btn dv3-a-small" disabled={busy} onClick={onClick}>{cta} <ChevronLeft size={16} aria-hidden /></button>
          </li>
        ))}
      </ul>
      {noteEl}
    </section>
  );
}

/** "מה עשינו ומה זה הביא": our last three actions next to what came in this month. */
export function Results({ auto, numbers, onAll }: { auto: Autopilot; numbers: HomeNumbers; onAll: () => void }) {
  return (
    <section className="dv4-card dv4-results" aria-labelledby="dv4-results">
      <div className="dv4-card-head"><h3 id="dv4-results">{HOME.resultsTitle}</h3></div>
      <div className="dv4-results-grid">
        <div>
          <h4>{HOME.resultsDid}</h4>
          <ActivityLines activity={auto.activity} limit={3} onRetry={auto.reload} empty={HOME.resultsEmpty} />
        </div>
        <div>
          <h4>{HOME.resultsGot}</h4>
          {numbers.groups.map((g) => (
            <div key={g.key} className="dv4-numgroup">
              <p className="dv4-period">{g.label}</p>
              <dl className="dv4-nums">
                {g.tiles.map(({ key, label, value, Icon }) => (
                  <div key={key}>
                    <dt><Icon size={16} aria-hidden />{label}</dt>
                    <dd className="tabular-nums">{value}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
          <p className="dv4-fine">{numbers.note}</p>
          {auto.numbersFailed && <p className="dv4-fine" role="status">{HOME.numbersFailed}</p>}
        </div>
      </div>
      <button type="button" className="dv4-more" onClick={onAll}>{HOME.resultsAll} <ChevronLeft size={16} aria-hidden /></button>
    </section>
  );
}

interface HomeProps extends WaitingProps {
  summary: LeadsSummary;
  /** the inquiries list: the 30-day counts are made from it */
  items: LeadFeedItem[];
  onActivity: () => void;
  onExtras: () => void;
  onRefresh: () => void;
}

export function AutoHome({ auto, summary, items, pendingReplies, onReviews, onProfile, onActivity, onExtras, onRefresh, noteAsk = null }: HomeProps) {
  // `&numbers=split` (preview only): as if the list were cut before it reaches 30 days back
  const own = auto.preview && sampleFlag('numbers') === 'split' ? null : last30(items);
  const numbers = homeNumbers(summary, own, auto.numbers);
  return (
    <>
      <HomeHero auto={auto} numbers={numbers} />
      <Waiting auto={auto} pendingReplies={pendingReplies} onReviews={onReviews} onProfile={onProfile} noteAsk={noteAsk} />
      <NextPostCard auto={auto} approved={isApproved(auto)} />
      <Results auto={auto} numbers={numbers} onAll={onActivity} />
      <div className="dv4-homefoot">
        <button type="button" className="dv3-linkbtn" onClick={onExtras}>{HOME.extrasLink}</button>
        <button type="button" className="dv3-linkbtn" onClick={onRefresh}>{HOME.refresh}</button>
      </div>
    </>
  );
}
