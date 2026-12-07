import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, Clock, Star } from 'lucide-react';
import { authFetch } from '../lib/api';

// Reviews that waited 5+ days for an answer, each with a draft reply. While Google's API access is
// not approved (the server says `canPublish: false`) the card is copy-and-paste only and never
// promises publishing. When the server reports that publishing works, nothing is sent unless the
// owner presses the publish button on that card; the text sent is exactly what is in the box.
//
// Catch-up drafts (README part 164, `catchup`) are approved instead: the approved text joins a queue
// and goes up to Google gradually (a few a day, never at night or on Shabbat). The 4-5 star ones the
// server marks `bulk` can be approved together; a 1-3 star or foreign-language one only on its own.

export interface Draft { id: string; rating: number; reviewer: string | null; createdAt: string; draft: string; reviewText: string | null; catchup?: boolean; bulk?: boolean }

const CATCHUP = {
  approve: 'אישור',
  approved: 'אישרתם. התשובה תעלה לגוגל בהדרגה.',
  approveAll: (n: number) => `אישור כל התשובות החיוביות (${n})`,
  hint: 'הכנו תשובה לכל ביקורת. כשתלחצו "אישור" היא תעלה לגוגל בהדרגה, בדיוק בנוסח שבתיבה.',
  approvedAll: (n: number) => (n === 1 ? 'אישרתם תשובה אחת. היא תעלה לגוגל בהדרגה.' : `אישרתם ${n} תשובות. הן יעלו לגוגל בהדרגה.`),
  allHint: 'קראו ותקנו מה שצריך לפני האישור. לביקורות של 1-3 כוכבים ולביקורות בשפה אחרת מאשרים כל תשובה בנפרד.',
  queued: (n: number) => (n === 1 ? 'תשובה אחת ממתינה לפרסום ותעלה בקרוב' : `${n} ממתינות לפרסום, יעלו בהדרגה`),
  queuedWhy: 'עד 5 ביום, לא בלילה, בשבת ובחגים.',
};
type Fetcher = typeof authFetch;

interface Props {
  onChange?: () => void;
  /** the preview passes its in-memory sample instead of the server */
  fetcher?: Fetcher;
  /** the automatic product's reviews area: its own heading, and a calm line instead of hiding when nothing waits */
  title?: string;
  emptyText?: string;
  /** drawn instead of the calm line when nothing waits (redesign phase 2: Pagey's empty state) */
  empty?: ReactNode;
  /** the line under the heading, when the default ("unanswered for a few days") does not describe the product */
  hint?: string;
  /** bumped by the parent to load the list again (after the catch-up prepared new drafts) */
  reload?: number;
}

function Row({ d, canPublish, onDone, fetcher, onText }: { d: Draft; canPublish: boolean; onDone: (id: string, msg: string, queued?: boolean) => void; fetcher: Fetcher; onText?: (id: string, text: string) => void }) {
  const [text, setTextState] = useState(d.draft);
  const setText = (t: string) => { setTextState(t); onText?.(d.id, t); };
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [copied, setCopied] = useState(false);

  async function act(path: 'publish' | 'dismiss' | 'approve') {
    setBusy(true); setErr('');
    try {
      const r = await fetcher(`/api/seo/review-drafts/${encodeURIComponent(d.id)}/${path}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(path === 'dismiss' ? {} : { text }),
      });
      const body = await r.json().catch(() => ({})) as { error?: string };
      if (!r.ok) { setErr(body.error ?? 'משהו השתבש. נסו שוב.'); return; }
      onDone(d.id, path === 'publish' ? 'התשובה פורסמה בגוגל.' : path === 'approve' ? CATCHUP.approved : '', path === 'approve');
    } catch { setErr('משהו השתבש. נסו שוב.'); } finally { setBusy(false); }
  }

  return (
    <li className="rounded-lg border border-slate-200 p-4 flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-medium text-slate-800">{d.reviewer ?? 'לקוח/ה'}</span>
        <span className="flex items-center gap-1.5">
          <span className="flex items-center gap-0.5 text-amber-500" aria-hidden>
            {Array.from({ length: 5 }, (_, i) => <Star key={i} size={14} fill={i < d.rating ? 'currentColor' : 'none'} className={i < d.rating ? '' : 'text-slate-300'} />)}
          </span>
          <span className="text-xs font-medium text-slate-600">{d.rating} מתוך 5</span>
        </span>
      </div>
      {d.reviewText && <p className="rounded-md bg-slate-50 px-3 py-2 text-sm text-slate-700">{d.reviewText}</p>}
      <label className="text-xs text-slate-500">טיוטת תשובה (אפשר לערוך)
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={4000}
          className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800" />
      </label>
      {err && <p role="alert" className="text-sm text-red-600">{err}</p>}
      {!canPublish && !d.catchup && <p className="text-xs text-slate-500">אחרי ההעתקה, הדביקו את התשובה כתגובה לביקורת בכרטיס העסק שלכם בגוגל.</p>}
      {copied && <p role="status" className="sr-only">התשובה הועתקה</p>}
      <div className="flex flex-wrap gap-2">
        {d.catchup && (
          <button type="button" disabled={busy || text.trim().length < 2} onClick={() => void act('approve')}
            className="min-h-[40px] rounded-lg bg-[#2E63F6] px-5 text-sm font-medium text-white disabled:opacity-50">{CATCHUP.approve}</button>
        )}
        {!d.catchup && canPublish && (
          <button type="button" disabled={busy || text.trim().length < 2} onClick={() => void act('publish')}
            className="min-h-[40px] rounded-lg bg-[#2E63F6] px-4 text-sm font-medium text-white disabled:opacity-50">פרסום התשובה בגוגל</button>
        )}
        <button type="button" onClick={() => { void navigator.clipboard?.writeText(text).then(() => setCopied(true)).catch(() => undefined); }}
          className={canPublish || d.catchup
            ? 'min-h-[40px] rounded-lg border border-slate-200 px-4 text-sm text-slate-700'
            : 'min-h-[40px] rounded-lg bg-[#2E63F6] px-4 text-sm font-medium text-white'}>{copied ? 'הועתק' : 'העתקת התשובה'}</button>
        <button type="button" disabled={busy} onClick={() => void act('dismiss')}
          className="min-h-[40px] rounded-lg px-3 text-sm text-slate-500 hover:text-slate-800 disabled:opacity-50">דילוג</button>
      </div>
    </li>
  );
}

export default function ReviewDraftsCard({ onChange, fetcher = authFetch, title, emptyText, hint, empty, reload = 0 }: Props = {}) {
  const [drafts, setDrafts] = useState<Draft[] | null>(null);
  const [note, setNote] = useState('');
  const [canPublish, setCanPublish] = useState(false);
  const [queued, setQueued] = useState(0);
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [allBusy, setAllBusy] = useState(false);
  const [allErr, setAllErr] = useState('');
  /** the text in each box now (the owner may have edited it): what "approve all" sends */
  const texts = useRef(new Map<string, string>());
  useEffect(() => {
    let live = true;
    fetcher('/api/seo/review-drafts').then((r) => { if (!r.ok) throw new Error('load'); return r.json(); })
      .then((b: { drafts?: Draft[]; canPublish?: boolean; queued?: number }) => {
        if (!live) return;
        setFailed(false); setCanPublish(b.canPublish === true); setQueued(typeof b.queued === 'number' ? b.queued : 0);
        texts.current = new Map((b.drafts ?? []).map((d) => [d.id, d.draft]));
        setDrafts(b.drafts ?? []);
      })
      .catch(() => { if (live) { setFailed(true); setDrafts([]); } });
    return () => { live = false; };
  }, [fetcher, tick, reload]);
  const always = emptyText !== undefined;
  if (!always && (!drafts || (drafts.length === 0 && !note && !queued))) return null;
  const list = drafts ?? [];
  const bulk = list.filter((d) => d.catchup && d.bulk && d.rating >= 4);

  async function approveAll() {
    setAllBusy(true); setAllErr('');
    let done = 0;
    try {
      // in parts: the request body stays small however many drafts wait
      for (let i = 0; i < bulk.length; i += 40) {
        const items = bulk.slice(i, i + 40).map((d) => ({ id: d.id, text: texts.current.get(d.id) ?? d.draft }));
        const r = await fetcher('/api/seo/review-drafts/approve-positive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items }) });
        const b = await r.json().catch(() => ({})) as { queued?: number; error?: string };
        if (!r.ok) { setAllErr(b.error ?? 'משהו השתבש. נסו שוב.'); break; }
        done += b.queued ?? 0;
      }
      if (done) setNote(CATCHUP.approvedAll(done));
    } catch { setAllErr('משהו השתבש. נסו שוב.'); } finally {
      setAllBusy(false);
      setTick((n) => n + 1);
      onChange?.();
    }
  }
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col gap-4">
      <div>
        <h3 className="text-base font-semibold text-slate-900">{title ?? 'ביקורות שמחכות לתשובה'}</h3>
        {(!always || list.length > 0) && (
          <p className="mt-1 text-sm text-slate-500">
            {list.some((d) => d.catchup) ? CATCHUP.hint : hint ?? (canPublish
              ? 'הכנו טיוטה לכל ביקורת שלא נענתה כמה ימים. התשובה נשלחת לגוגל רק כשאתם לוחצים על "פרסום", בדיוק בנוסח שבתיבה.'
              : 'הכנו טיוטה לכל ביקורת שלא נענתה כמה ימים. אפשר לערוך אותה, להעתיק ולהדביק בכרטיס העסק שלכם בגוגל.')}
          </p>
        )}
      </div>
      {note && <p role="status" className="text-sm text-emerald-700">{note}</p>}
      {queued > 0 && (
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700">
          <Clock size={16} aria-hidden className="flex-none text-[#2E63F6]" />
          <span className="font-medium">{CATCHUP.queued(queued)}</span>
          <span className="text-slate-500">{CATCHUP.queuedWhy}</span>
        </p>
      )}
      {bulk.length > 1 && (
        <div className="flex flex-col gap-2 rounded-lg border border-[#C9D3EA] bg-[#F5F8FF] p-4">
          <button type="button" disabled={allBusy} onClick={() => void approveAll()}
            className="min-h-[44px] self-start rounded-lg bg-[#2E63F6] px-5 text-sm font-semibold text-white disabled:opacity-50">{CATCHUP.approveAll(bulk.length)}</button>
          <p className="text-xs leading-relaxed text-slate-600">{CATCHUP.allHint}</p>
          {allErr && <p role="alert" className="text-sm text-red-600">{allErr}</p>}
        </div>
      )}
      {always && drafts === null && <p role="status" className="text-sm text-slate-500">טוען…</p>}
      {always && drafts !== null && failed && (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm text-red-700">
          <span>לא הצלחנו לטעון את התשובות שמחכות.</span>
          <button type="button" onClick={() => { setDrafts(null); setTick((n) => n + 1); }}
            className="min-h-[44px] rounded-lg border border-slate-200 px-4 text-sm text-slate-700">ניסיון חוזר</button>
        </div>
      )}
      {always && drafts !== null && !failed && list.length === 0 && empty}
      {always && drafts !== null && !failed && list.length === 0 && !empty && (
        <p className="flex items-center gap-2 text-sm text-slate-600">
          <span aria-hidden className="inline-flex h-6 w-6 flex-none items-center justify-center rounded-full bg-emerald-50 text-emerald-700"><Check size={14} strokeWidth={3} /></span>
          {emptyText}
        </p>
      )}
      {list.length > 0 && (
        <ul className="flex flex-col gap-3">
          {list.map((d) => <Row key={d.id} d={d} canPublish={canPublish} fetcher={fetcher} onText={(id, t) => texts.current.set(id, t)}
            onDone={(id, msg, q) => { setDrafts((cur) => (cur ?? []).filter((x) => x.id !== id)); if (q) setQueued((n) => n + 1); if (msg) setNote(msg); onChange?.(); }} />)}
        </ul>
      )}
    </div>
  );
}
