import { useEffect, useState } from 'react';
import { MessageSquareReply } from 'lucide-react';
import { authFetch } from '../../../lib/api';
import { CATCHUP } from '../autopilotCopy';

// "עונים על ביקורות ישנות" (README part 164): shown only while the business has unanswered reviews
// older than the regular window (up to 12 months). One press prepares a draft for each; nothing is
// published here. The drafts appear in the list below, where the owner approves them.

type Fetcher = typeof authFetch;
interface Status { available: boolean; count: number; old: number; reason?: 'no_location' | 'location_missing'; failed?: boolean }

export default function ReviewCatchupCard({ fetcher = authFetch, onDrafted, onChooseBusiness }: { fetcher?: Fetcher; onDrafted: () => void; onChooseBusiness?: () => void }) {
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [done, setDone] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    // README part 174: a check that failed (network, server, Google) shows a visible error with a retry,
    // instead of the card vanishing as if there were nothing to answer.
    const failed: Status = { available: false, count: 0, old: 0, failed: true };
    fetcher('/api/seo/review-catchup').then((r) => (r.ok ? r.json() : failed))
      .then((b: Status | null) => { if (live) setS(b ?? failed); })
      .catch(() => { if (live) setS(failed); });
    return () => { live = false; };
  }, [fetcher, tick]);

  async function run() {
    setBusy(true); setErr(''); setDone('');
    try {
      const r = await fetcher('/api/seo/review-catchup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const b = await r.json().catch(() => ({})) as { drafted?: number; left?: number; error?: string };
      if (!r.ok) { setErr(b.error ?? CATCHUP.failed); return; }
      setDone(CATCHUP.done(b.drafted ?? 0));
      onDrafted();
      setTick((n) => n + 1);
    } catch { setErr(CATCHUP.failed); } finally { setBusy(false); }
  }

  const show = !!s?.available && s.old > 0;
  if (s?.failed && !done) {
    return (
      <section className="dv4-card dv4-catchup" aria-labelledby="dv4-catchup">
        <div className="dv4-card-head">
          <h3 id="dv4-catchup"><span className="dv4-icon" aria-hidden><MessageSquareReply size={20} /></span>{CATCHUP.title}</h3>
        </div>
        <p className="dv4-lead" role="status">{CATCHUP.loadFailed}</p>
        <div><button type="button" className="dv3-btn dv3-btn-ghost" onClick={() => { setS(null); setTick((n) => n + 1); }}>{CATCHUP.retry}</button></div>
      </section>
    );
  }
  // README part 172: Google is connected but no business is chosen (or the chosen one is gone): say so.
  if (!show && !done && s?.reason && onChooseBusiness) {
    return (
      <section className="dv4-card dv4-catchup" aria-labelledby="dv4-catchup">
        <div className="dv4-card-head">
          <h3 id="dv4-catchup"><span className="dv4-icon" aria-hidden><MessageSquareReply size={20} /></span>{CATCHUP.title}</h3>
        </div>
        <p className="dv4-lead">{s.reason === 'location_missing' ? CATCHUP.locationMissing : CATCHUP.noLocation}</p>
        <div><button type="button" className="dv3-btn" onClick={onChooseBusiness}>{CATCHUP.chooseBusiness}</button></div>
      </section>
    );
  }
  if (!show && !done) return null;
  return (
    <section className="dv4-card dv4-catchup" aria-labelledby="dv4-catchup">
      <div className="dv4-card-head">
        <h3 id="dv4-catchup"><span className="dv4-icon" aria-hidden><MessageSquareReply size={20} /></span>{CATCHUP.title}</h3>
      </div>
      {show && s && (
        <>
          <p className="dv4-catchup-count">{CATCHUP.count(s.count)}</p>
          <p className="dv4-lead">{CATCHUP.how}</p>
        </>
      )}
      {done && <p role="status" className="dv4-catchup-done">{done}</p>}
      {err && <p role="alert" className="dv4-catchup-err">{err}</p>}
      {show && (
        <div>
          <button type="button" className="dv3-btn" disabled={busy} onClick={() => void run()} aria-busy={busy}>
            {busy ? CATCHUP.busy : CATCHUP.cta}
          </button>
          {busy && <p className="dv4-fine" role="status">{CATCHUP.busyHint}</p>}
        </div>
      )}
    </section>
  );
}
