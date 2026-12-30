import { useEffect, useId, useState, type ReactNode } from 'react';
import { Check, Copy, MessageCircle, QrCode } from 'lucide-react';
import QrModal from '../../../components/QrModal';
import ReviewMessageEditor from '../../../components/ReviewMessageEditor';
import { authFetch } from '../../../lib/api';
import { openMessageFor, waShare } from '../../../lib/reviewRequestMsg';
import { useReviewMessage } from '../../../lib/useReviewMessage';
import { Skeleton } from '../../ui';
import { KIT } from '../autopilotCopy';
import { LoadError } from './bits';
import type { Autopilot } from './useAutopilot';

// "בקשו ביקורות": the three ready things an owner needs to ask a customer for a review. The link is
// Google's own (truth.card.reviewUrl, read from the listing). We give the tools; only the owner can ask.
// `personal` is the kit's second part: the request to one customer by name and phone (ReviewRequestsCard,
// embedded), which used to be a card of its own further down the screen.

function CopyButton({ text, label, onCopied }: { text: string; label: string; onCopied?: () => void }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      onCopied?.();
      setDone(true);
      setTimeout(() => setDone(false), 1800);
    } catch { /* clipboard blocked: the text is visible and can be selected */ }
  };
  return (
    <button type="button" className="dv3-btn dv3-btn-ghost dv3-a-small" onClick={() => void copy()}>
      {done ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
      <span aria-live="polite">{done ? KIT.copied : label}</span>
    </button>
  );
}

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
const norm = (s: string) => s.replace(/["'׳״`.,\-–\s]+/g, '').toLowerCase();

/**
 * Which saved business the kit's message belongs to (README part 172: the owner's wording is kept per
 * business): the one with the card's name, otherwise the first with a Google place. null = none saved.
 */
function useKitBusiness(fetcher: Fetcher, name: string | null): string | null {
  const [list, setList] = useState<{ id: string; name: string; google_place_id: string | null }[]>([]);
  useEffect(() => {
    let live = true;
    fetcher('/api/seo/businesses').then((r) => (r.ok ? r.json() : { businesses: [] }))
      .then((b: { businesses?: { id: string; name: string; google_place_id: string | null }[] }) => { if (live) setList((b.businesses ?? []).filter((x) => !!x.google_place_id)); })
      .catch(() => { if (live) setList([]); });
    return () => { live = false; };
  }, [fetcher]);
  if (!list.length) return null;
  return (name ? list.find((b) => norm(b.name) === norm(name)) : undefined)?.id ?? list[0].id;
}

/** onShared (README part 187): the link or the message was copied, sent in WhatsApp or shown as a code. */
export default function ReviewKit({ auto, onBusiness, personal, fetcher = authFetch, onShared }: {
  auto: Autopilot; onBusiness: () => void; personal?: ReactNode; fetcher?: Fetcher; onShared?: (via: 'copy' | 'whatsapp' | 'qr') => void;
}) {
  const linkId = useId();
  const msgId = useId();
  const [qr, setQr] = useState(false);
  const { truth } = auto;
  const card = truth.status === 'ok' ? truth.data?.card ?? null : null;
  const link = card?.reviewUrl?.trim() ?? '';
  const businessId = useKitBusiness(fetcher, card?.name ?? null);
  const msg = useReviewMessage(businessId, fetcher);
  const text = card && link ? openMessageFor(msg.message, card.name, link) : '';

  return (
    <section className="dv4-card dv4-kit" aria-labelledby="dv4-kit">
      <div className="dv4-card-head"><h3 id="dv4-kit">{KIT.title}</h3></div>
      <p className="dv4-lead">{KIT.why}</p>
      {truth.status === 'loading' && <div aria-busy="true" aria-label="טוען"><Skeleton className="h-24 !rounded-[16px]" /></div>}
      {truth.status === 'error' && <LoadError text={KIT.error} onRetry={auto.reload} />}
      {truth.status === 'ok' && !link && (
        <p className="dv4-quiet">
          {KIT.noLink} <button type="button" className="dv3-a-inlinelink" onClick={onBusiness}>{KIT.toBusiness}</button>
        </p>
      )}
      {truth.status === 'ok' && link && (
        <>
          <h4 className="dv4-kit-sub">{KIT.readyTitle}</h4>
          <div className="dv4-kit-grid">
            <div className="dv4-kit-part">
              <label htmlFor={linkId}>{KIT.linkLabel}</label>
              <input id={linkId} className="dv3-a-input" readOnly dir="ltr" value={link} onFocus={(e) => e.currentTarget.select()} />
              <div className="dv4-kit-actions">
                <CopyButton text={link} label={KIT.copyLink} onCopied={() => onShared?.('copy')} />
                <button type="button" className="dv3-btn dv3-btn-ghost dv3-a-small" onClick={() => { setQr(true); onShared?.('qr'); }}><QrCode size={16} aria-hidden />{KIT.qr}</button>
              </div>
            </div>
            <div className="dv4-kit-part">
              <label htmlFor={msgId}>{KIT.msgLabel}</label>
              <textarea id={msgId} className="dv3-a-input" readOnly rows={4} value={text} onFocus={(e) => e.currentTarget.select()} />
              <div className="dv4-kit-actions">
                <a className="dv3-btn dv3-a-small" href={waShare(text)} target="_blank" rel="noopener noreferrer" onClick={() => onShared?.('whatsapp')}>
                  <MessageCircle size={16} aria-hidden />{KIT.send}<span className="sr-only"> {KIT.newTab}</span>
                </a>
                <CopyButton text={text} label={KIT.copyMsg} onCopied={() => onShared?.('copy')} />
              </div>
              {businessId && card && <ReviewMessageEditor state={msg} business={card.name} link={link} skin="v3" />}
            </div>
          </div>
          <p className="dv4-fine">{KIT.fair}</p>
          {qr && <QrModal url={link} title={KIT.qrTitle(card?.name ?? '')} onClose={() => setQr(false)} />}
        </>
      )}
      {truth.status === 'ok' && personal}
    </section>
  );
}
