// "קטגוריות נוספות בגוגל" in "הכרטיס שלכם בגוגל" (README part 169). Up to 5 relevant suggestions, each with
// one line of why and a checkbox "אנחנו באמת עושים את זה". Only what the owner ticks goes to Google; the
// primary category is shown and never changed; a category we added can be removed here.
import { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Lock, Plus, X } from 'lucide-react';
import { Skeleton } from '../../ui';
import { LoadError, Notice } from './bits';
import { CATS } from './categoriesCopy';
import { CategoriesError, sampleCategoriesApi, serverCategoriesApi, type CategoriesView, type CategoryItem } from './categoriesApi';
import { GENERIC_ERROR } from '../autopilotCopy';

/**
 * These mean "not for this account / not switched on yet". README part 174 (GX-20): the card says why, in one line,
 * instead of disappearing (the business without a main category is the one that most needs to know).
 */
const HIDE = new Set(['not_migrated', 'not_connected', 'not_found', 'no_category', 'product_required']);
const WHY: Record<string, string> = {
  no_category: 'קודם צריך סוג עסק ראשי בכרטיס בגוגל. אותו קובעים בגוגל עצמה, ואחרי זה אפשר להוסיף כאן סוגים נוספים.',
  not_connected: 'סוגי עסק נוספים מוסיפים אחרי שהכרטיס בגוגל מחובר.',
  not_found: 'סוגי עסק נוספים מוסיפים אחרי שהכרטיס בגוגל מחובר.',
  not_migrated: 'האפשרות הזו עוד לא פתוחה בחשבון שלכם. היא תופיע כאן כשתיפתח.',
  product_required: 'האפשרות הזו היא חלק מהקידום בגוגל.',
};

type State = { status: 'loading' } | { status: 'hidden'; code: string } | { status: 'error'; error: string } | { status: 'ok'; data: CategoriesView };
type Note = { kind: 'ok' | 'error' | 'info'; text: string } | null;

function Current({ item, canEdit, onRemove }: { item: CategoryItem; canEdit: boolean; onRemove: (name: string) => Promise<void> }) {
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <li className="dv3-p-chip dv3-c-chip" data-ours={item.ours ? 'yes' : 'no'} data-confirm={confirm ? 'yes' : undefined}>
      <span>{item.displayName}</span>
      {item.ours && <small className="dv3-c-ours">{CATS.addedByUs}</small>}
      {item.ours && canEdit && !confirm && (
        <button type="button" className="dv3-p-chip-x" aria-label={CATS.removeLabel(item.displayName)} onClick={() => setConfirm(true)}><X size={16} aria-hidden /></button>
      )}
      {confirm && (
        <span className="dv3-c-confirm" role="group" aria-label={CATS.removeConfirm}>
          <span>{CATS.removeConfirm}</span>
          <button type="button" className="dv3-btn dv3-a-small dv3-p-danger" disabled={busy} onClick={async () => { setBusy(true); await onRemove(item.name); setBusy(false); setConfirm(false); }}>{CATS.removeYes}</button>
          <button type="button" className="dv3-btn dv3-btn-ghost dv3-a-small" disabled={busy} onClick={() => setConfirm(false)}>{CATS.removeNo}</button>
        </span>
      )}
    </li>
  );
}

export function SecondaryCategories({ preview }: { preview: boolean }) {
  const api = useMemo(() => (preview ? sampleCategoriesApi() : serverCategoriesApi), [preview]);
  const headId = useId();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    setState({ status: 'loading' });
    api.get().then(
      (data) => alive && setState({ status: 'ok', data }),
      (e: unknown) => {
        if (!alive) return;
        if (e instanceof CategoriesError && e.code && HIDE.has(e.code)) setState({ status: 'hidden', code: e.code });
        else setState({ status: 'error', error: e instanceof Error ? e.message : GENERIC_ERROR });
      },
    );
    return () => { alive = false; };
  }, [api, tick]);

  const failNote = (e: unknown): Note => (e instanceof CategoriesError && e.code === 'quota'
    ? { kind: 'info', text: CATS.quota }
    : { kind: 'error', text: e instanceof Error ? e.message : GENERIC_ERROR });

  const add = useCallback(async () => {
    if (!picked.length) { setNote({ kind: 'info', text: CATS.pickFirst }); return; }
    setBusy(true); setNote(null);
    try {
      const data = await api.add(picked);
      setState({ status: 'ok', data });
      setNote({ kind: 'ok', text: CATS.added(picked.length) });
      setPicked([]);
    } catch (e) { setNote(failNote(e)); }   // the ticks stay: on "Google busy" the owner just presses again
    setBusy(false);
  }, [api, picked]);

  const remove = useCallback(async (name: string) => {
    setNote(null);
    try { setState({ status: 'ok', data: await api.remove(name) }); setNote({ kind: 'ok', text: CATS.removed }); } catch (e) { setNote(failNote(e)); }
  }, [api]);

  if (state.status === 'hidden') {
    return (
      <section className="dv4-card" aria-labelledby={headId}>
        <div className="dv4-card-head"><h3 id={headId}>{CATS.title}</h3></div>
        <p className="dv3-a-hint" role="status">{WHY[state.code] ?? WHY.not_migrated}</p>
      </section>
    );
  }
  if (state.status === 'loading') return <section className="dv4-card" aria-busy="true" aria-label={CATS.title}><Skeleton className="h-28 !rounded-[14px]" /></section>;
  if (state.status === 'error') return <section className="dv4-card" aria-label={CATS.title}><LoadError text={`${CATS.loadError} ${state.error}`} onRetry={() => setTick((t) => t + 1)} /></section>;

  const d = state.data;
  const full = d.current.length >= d.max;
  const toggle = (n: string) => setPicked((l) => (l.includes(n) ? l.filter((x) => x !== n) : [...l, n]));
  const room = Math.max(0, d.max - d.current.length);

  return (
    <section className="dv4-card dv3-c" aria-labelledby={headId}>
      <div className="dv4-card-head">
        <h3 id={headId}>{CATS.title}</h3>
        <span className="dv3-c-count">{CATS.count(d.current.length, d.max)}</span>
      </div>
      <p className="dv3-a-hint">{CATS.intro}</p>

      <div className="dv3-c-primary">
        <Lock size={16} aria-hidden />
        <span>{CATS.primaryLabel}:</span>
        <strong>{d.primary.displayName}</strong>
        <small>({CATS.primaryNote})</small>
      </div>

      <div className="dv3-c-block">
        <h4>{CATS.currentLabel}</h4>
        {d.current.length
          ? <ul className="dv3-p-chips">{d.current.map((c) => <Current key={c.name} item={c} canEdit={d.syncEnabled} onRemove={remove} />)}</ul>
          : <p className="dv3-p-empty">{CATS.noCurrent}</p>}
      </div>

      <div className="dv3-c-block">
        <h4>{CATS.suggestTitle}</h4>
        {full ? <p className="dv3-p-empty">{CATS.full(d.max)}</p> : !d.suggestions.length ? <p className="dv3-p-empty">{CATS.none}</p> : (
          <>
            <p className="dv3-a-hint">{CATS.suggestHint}</p>
            <ul className="dv3-c-list">
              {d.suggestions.map((s) => {
                const on = picked.includes(s.name);
                const blocked = !on && picked.length >= room;
                return (
                  <li key={s.name} className="dv3-c-item" data-on={on ? 'yes' : 'no'}>
                    <div className="dv3-c-text">
                      <strong>{s.displayName}</strong>
                      <span>{s.reason}</span>
                    </div>
                    <label className="dv3-p-check dv3-c-check">
                      <input type="checkbox" checked={on} disabled={!d.syncEnabled || busy || blocked} onChange={() => toggle(s.name)} />
                      <span>{CATS.doesIt}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
            {d.syncEnabled ? (
              <div className="dv3-p-actions">
                <button type="button" className="dv3-btn dv3-a-small" disabled={busy || !picked.length} onClick={() => void add()}>
                  <Plus size={16} aria-hidden /> {busy ? CATS.adding : CATS.add(picked.length)}
                </button>
              </div>
            ) : <Notice kind="info">{CATS.syncOff}</Notice>}
          </>
        )}
      </div>
      <div aria-live="polite" className="dv3-a-live">{note && <Notice kind={note.kind}>{note.text}</Notice>}</div>
    </section>
  );
}
