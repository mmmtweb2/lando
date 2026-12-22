import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCheck, Clock, Copy, PenLine, Star, X } from 'lucide-react';
import { useV4 } from '../DashboardV4';
import { Row, Rows, useToast } from '../ui';
import { REPLY_WORDS, bulkLabel, pendingLead, replyActions } from '../replies';
import type { SeoData } from '../types';

// "מחכות לאישור שלכם" (actions.md 2.4, README part 177): every review with a reply Pagey prepared, first in the
// area. Approve · edit · no reply. The words follow what the server can do (`canPublish`, replies.ts): while
// replies cannot go up from here, the main button copies and nothing promises publishing.
// Replaces the earlier card (ReviewDraftsCard) inside v4; the same endpoints.

export interface Draft { id: string; rating: number; reviewer: string | null; createdAt: string; draft: string; reviewText: string | null; catchup?: boolean; bulk?: boolean }
interface Loaded { drafts: Draft[]; canPublish: boolean; queued: number }

export function Stars({ n }: { n: number }) {
  return (
    <span className="v4-stars" role="img" aria-label={`${n} כוכבים מתוך 5`}>
      {Array.from({ length: 5 }, (_, i) => <Star key={i} size={16} aria-hidden fill={i < n ? 'currentColor' : 'none'} data-off={i < n ? undefined : 'true'} />)}
    </span>
  );
}

function Item({ d, canPublish, paused, fetcher, onDone }: {
  d: Draft; canPublish: boolean; paused: boolean; fetcher: SeoData['reviewsFetch'];
  onDone: (id: string, msg: string, queued?: boolean) => void;
}) {
  const toast = useToast();
  const [text, setText] = useState(d.draft);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const a = replyActions({ canPublish, catchup: !!d.catchup, paused });
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { if (editing) area.current?.focus(); }, [editing]);

  const post = async (path: 'publish' | 'approve' | 'dismiss') => {
    setBusy(true); setErr('');
    try {
      const r = await fetcher(`/api/seo/review-drafts/${encodeURIComponent(d.id)}/${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(path === 'dismiss' ? {} : { text }),
      });
      const b = await r.json().catch(() => ({})) as { error?: string };
      if (!r.ok) { setErr(b.error ?? 'משהו השתבש. נסו שוב.'); return; }
      onDone(d.id, path === 'publish' ? REPLY_WORDS.published : path === 'approve' ? (paused ? REPLY_WORDS.approvedPaused : REPLY_WORDS.approved) : REPLY_WORDS.skipped, path === 'approve');
    } catch { setErr('משהו השתבש. בדקו את החיבור לאינטרנט ונסו שוב.'); } finally { setBusy(false); }
  };
  const primary = async () => {
    if (text.trim().length < 2) { setErr('התשובה ריקה.'); return; }
    if (a.primary === 'copy') {
      try { await navigator.clipboard.writeText(text); toast(REPLY_WORDS.copied); } catch { setErr('לא הצלחנו להעתיק. סמנו את הטקסט והעתיקו ידנית.'); setEditing(true); }
      return;
    }
    await post(a.primary);
  };
  const who = d.reviewer ?? 'לקוח';
  let when = '';
  try { when = new Date(d.createdAt).toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric', year: '2-digit' }); } catch { /* none */ }
  const id = `v4-rv-${d.id}`;
  return (
    <li className="v4-rv" aria-labelledby={id}>
      <div className="v4-rv-top">
        <span className="v4-t" id={id}>{who}</span>
        <Stars n={d.rating} />
        {when && <span className="v4-s"><bdi dir="ltr">{when}</bdi></span>}
      </div>
      {d.reviewText ? <p className="v4-rv-text">{d.reviewText}</p> : <p className="v4-s">הלקוח השאיר כוכבים בלי טקסט.</p>}
      <div className="v4-reply">
        <span className="v4-k">התשובה ש-Pagey הכין</span>
        {editing
          ? <label className="v4-field"><span className="sr-only">עריכת התשובה ל{who}</span><textarea ref={area} value={text} rows={4} maxLength={4000} onChange={(e) => setText(e.target.value)} /></label>
          : <p className="v4-msg">{text}</p>}
      </div>
      {a.hint && <p className="v4-s">{a.hint}</p>}
      {err && <p className="v4-err" role="alert">{err}</p>}
      <div className="v4-btns v4-rv-acts">
        <button type="button" className="v4-btn v4-pri v4-sm" disabled={busy} onClick={() => void primary()}>
          {a.primary === 'copy' ? <Copy size={18} aria-hidden /> : <CheckCheck size={18} aria-hidden />}{a.label}
        </button>
        <button type="button" className="v4-btn v4-sec v4-sm" aria-pressed={editing} onClick={() => setEditing((e) => !e)}>
          <PenLine size={18} aria-hidden />{editing ? 'סיום העריכה' : REPLY_WORDS.edit}
        </button>
        <button type="button" className="v4-btn v4-sec v4-sm" disabled={busy} onClick={() => void post('dismiss')}>
          <X size={18} aria-hidden />{REPLY_WORDS.skip}
        </button>
      </div>
    </li>
  );
}

/** The list, with the bulk approval of the positive ones as a context row above it. */
export default function PendingReplies({ seo, reload, onChange, onCount }: { seo: SeoData; reload: number; onChange: () => void; onCount?: (n: number) => void }) {
  const { go, member } = useV4();
  const toast = useToast();
  const [st, setSt] = useState<Loaded | 'loading' | 'error'>('loading');
  const [tick, setTick] = useState(0);
  const [bulkBusy, setBulkBusy] = useState(false);
  const fetcher = seo.reviewsFetch;
  const gbp = seo.auto.gbp;
  const connected = !!gbp && gbp.connected && !gbp.needsReconnect;
  const paused = seo.auto.automation.status === 'ok' && !!seo.auto.automation.data.pausedAt;

  useEffect(() => {
    let live = true;
    fetcher('/api/seo/review-drafts').then((r) => { if (!r.ok) throw new Error('load'); return r.json(); })
      .then((b: { drafts?: Draft[]; canPublish?: boolean; queued?: number }) => {
        if (!live) return;
        setSt({ drafts: b.drafts ?? [], canPublish: b.canPublish === true, queued: typeof b.queued === 'number' ? b.queued : 0 });
      })
      .catch(() => { if (live) setSt('error'); });
    return () => { live = false; };
  }, [fetcher, tick, reload]);
  useEffect(() => { if (typeof st === 'object') onCount?.(st.drafts.length); }, [st, onCount]);

  const done = useCallback((id: string, msg: string, queued?: boolean) => {
    setSt((s) => (typeof s === 'object' ? { ...s, drafts: s.drafts.filter((x) => x.id !== id), queued: s.queued + (queued ? 1 : 0) } : s));
    if (msg) toast(msg);
    onChange();
  }, [toast, onChange]);

  if (st === 'loading') return <p className="v4-card v4-pad" role="status" aria-busy="true">טוען את התשובות שמחכות…</p>;
  if (st === 'error') {
    return (
      <div className="v4-card v4-banner" data-tone="warn" role="alert" data-row="reviews.pending">
        <p>{REPLY_WORDS.loadFailed}</p>
        <button type="button" className="v4-btn v4-sec v4-auto" onClick={() => { setSt('loading'); setTick((t) => t + 1); }}>ניסיון חוזר</button>
      </div>
    );
  }
  const { drafts, canPublish, queued } = st;
  // the positive ones that can go up together: catch-up drafts the server marked `bulk`, and fresh 4-5 star drafts
  const positives = drafts.filter((d) => d.rating >= 4 && (d.catchup ? d.bulk : true));
  const bulk = bulkLabel(positives.length, canPublish);

  const approveAll = async () => {
    setBulkBusy(true);
    let ok = 0; let failed = false;
    try {
      const cu = positives.filter((d) => d.catchup);
      for (let i = 0; i < cu.length; i += 40) {
        const items = cu.slice(i, i + 40).map((d) => ({ id: d.id, text: d.draft }));
        const r = await fetcher('/api/seo/review-drafts/approve-positive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) });
        const b = await r.json().catch(() => ({})) as { queued?: number };
        if (!r.ok) { failed = true; break; }
        ok += b.queued ?? 0;
      }
      if (!failed) {
        for (const d of positives.filter((x) => !x.catchup)) {
          const r = await fetcher(`/api/seo/review-drafts/${encodeURIComponent(d.id)}/publish`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: d.draft }) });
          if (!r.ok) { failed = true; break; }
          ok++;
        }
      }
    } catch { failed = true; }
    setBulkBusy(false);
    toast(failed ? `אושרו ${ok}. חלק לא עבר, נסו שוב בעוד רגע.` : ok === 1 ? 'אישרתם תשובה אחת.' : `אישרתם ${ok} תשובות.`);
    setTick((t) => t + 1);
    onChange();
  };

  return (
    <div className="v4-stack" data-row="reviews.pending">
      {!canPublish && !connected && !member && (
        <Rows><Row id="reviews.ctx.copyonly" icon={Copy} strong onClick={() => go({ tab: 'google', screen: 'connection' })} /></Rows>
      )}
      {bulk && (
        <Rows><Row id="reviews.ctx.bulk" icon={CheckCheck} strong label={bulk} disabled={bulkBusy} onClick={() => void approveAll()} /></Rows>
      )}
      {drafts.length > 0 && <p className="v4-sub">{pendingLead(canPublish, connected)}</p>}
      {queued > 0 && (
        <p className="v4-card v4-pad v4-iline" role="status"><Clock size={18} aria-hidden />
          {queued === 1 ? 'תשובה אחת שאישרתם ממתינה ותעלה בקרוב.' : `${queued} תשובות שאישרתם ממתינות ויעלו בהדרגה.`}{paused ? ' Pagey מושהה, אז הן יעלו אחרי שתחזירו אותו.' : ''}
        </p>
      )}
      {drafts.length === 0
        ? <p className="v4-card v4-pad v4-empty">{REPLY_WORDS.empty}</p>
        : <ul className="v4-card v4-rvlist">{drafts.map((d) => <Item key={d.id} d={d} canPublish={canPublish} paused={paused} fetcher={fetcher} onDone={done} />)}</ul>}
    </div>
  );
}
