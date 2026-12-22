// "אתם מציעים גם את אלה?" under the services in "הכרטיס שלכם בגוגל" (README part 173). Shows what we read in
// the owner's details (the concrete sub-services: the phrase pages and the FAQ are written about these), and
// asks about the ones businesses in the field commonly offer. Nothing is assumed: a candidate becomes a service
// only when the owner ticks "אנחנו עושים את זה" and presses add (the normal save of the services list);
// "לא אצלנו" hides it for good.
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { Notice } from './bits';
import { SUBS } from './subservicesCopy';
import { sampleSubservicesApi, serverSubservicesApi, type SubservicesView } from './subservicesApi';
import { GENERIC_ERROR } from '../autopilotCopy';

const MAX_SERVICES = 20;
const key = (s: string) => s.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/[\s"'׳״,.-]+/g, '').toLowerCase();

export function SubServicesAsk({ preview, services, canAdd, onAdd }: {
  preview: boolean;
  /** the services list as it is now (a candidate already in it is not asked about) */
  services: string[];
  canAdd: boolean;
  /** saves the list with these names added; returns an error sentence or null */
  onAdd: (names: string[]) => Promise<string | null>;
}) {
  const api = useMemo(() => (preview ? sampleSubservicesApi() : serverSubservicesApi), [preview]);
  const headId = useId();
  const [view, setView] = useState<SubservicesView | null>(null);
  // README part 174 (GX-22): a failed read is one quiet line with a retry, not a silent gap
  const [failed, setFailed] = useState(false);
  const [tick, setTick] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ kind: 'ok' | 'error' | 'info'; text: string } | null>(null);
  const listKey = services.map(key).join('|');

  useEffect(() => {
    let alive = true;
    api.get().then((v) => { if (alive) { setView(v); setFailed(false); } }, () => { if (alive) { setView(null); setFailed(true); } });
    return () => { alive = false; };
  }, [api, listKey, tick]);

  const have = useMemo(() => new Set(services.map(key)), [services]);
  const candidates = (view?.candidates ?? []).filter((c) => !have.has(key(c.name)));
  const offered = view?.offered ?? [];

  const add = useCallback(async () => {
    const names = candidates.filter((c) => picked.includes(c.key)).map((c) => c.name.replace(/\s*\([^)]*\)\s*/g, ' ').trim());
    if (!names.length) { setNote({ kind: 'info', text: SUBS.pickFirst }); return; }
    if (services.length + names.length > MAX_SERVICES) { setNote({ kind: 'info', text: SUBS.full }); return; }
    setBusy(true); setNote(null);
    const err = await onAdd(names);
    setBusy(false);
    if (err) { setNote({ kind: 'error', text: err }); return; }
    setPicked([]);
    setNote({ kind: 'ok', text: SUBS.added(names.length) });
  }, [candidates, picked, services.length, onAdd]);

  const dismiss = useCallback(async (k: string) => {
    setNote(null);
    try { setView(await api.dismiss([k])); setPicked((l) => l.filter((x) => x !== k)); setNote({ kind: 'info', text: SUBS.hidden }); } catch (e) {
      setNote({ kind: 'error', text: e instanceof Error ? e.message : GENERIC_ERROR });
    }
  }, [api]);

  if (failed) {
    return (
      <p className="dv3-a-hint dv3-sub-failed" role="status">
        {SUBS.failed} <button type="button" className="dv3-a-inlinelink" onClick={() => setTick((t) => t + 1)}>{SUBS.retry}</button>
      </p>
    );
  }
  if (!view || (!offered.length && !candidates.length && !note)) return null;
  const toggle = (k: string) => setPicked((l) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]));

  return (
    <div className="dv3-sub" role="group" aria-labelledby={candidates.length ? headId : undefined} aria-label={candidates.length ? undefined : SUBS.readTitle}>
      {offered.length > 0 && (
        <div className="dv3-sub-read">
          <h4>{SUBS.readTitle}</h4>
          <ul className="dv3-p-chips">
            {offered.map((o) => <li key={o.name} className="dv3-p-chip dv3-sub-chip"><Check size={14} aria-hidden /><span>{o.name}</span></li>)}
          </ul>
          <p className="dv3-a-hint">{SUBS.readHint}</p>
        </div>
      )}
      {candidates.length > 0 && (
        <div className="dv3-sub-ask">
          <h4 id={headId}>{SUBS.title}</h4>
          <p className="dv3-a-hint">{SUBS.intro}</p>
          <ul className="dv3-c-list">
            {candidates.map((c) => {
              const on = picked.includes(c.key);
              return (
                <li key={c.key} className="dv3-c-item" data-on={on ? 'yes' : 'no'}>
                  <div className="dv3-c-text"><strong>{c.name}</strong></div>
                  <div className="dv3-sub-acts">
                    <label className="dv3-p-check dv3-c-check">
                      <input type="checkbox" checked={on} disabled={!canAdd || busy} onChange={() => toggle(c.key)} />
                      <span>{SUBS.doesIt}</span>
                    </label>
                    <button type="button" className="dv3-linkbtn dv3-sub-no" disabled={busy} aria-label={SUBS.notUsLabel(c.name)} onClick={() => void dismiss(c.key)}>
                      <X size={14} aria-hidden /> {SUBS.notUs}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
          {canAdd && (
            <div className="dv3-p-actions">
              <button type="button" className="dv3-btn dv3-a-small" disabled={busy || !picked.length} onClick={() => void add()}>
                <Plus size={16} aria-hidden /> {busy ? SUBS.adding : SUBS.add(picked.length)}
              </button>
            </div>
          )}
        </div>
      )}
      <div aria-live="polite" className="dv3-a-live">{note && <Notice kind={note.kind}>{note.text}</Notice>}</div>
    </div>
  );
}
