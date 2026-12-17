import { useCallback, useEffect, useId, useState } from 'react';
import { Check, Copy, ExternalLink, MapPin } from 'lucide-react';
import { Skeleton } from '../../ui';
import { ViewShell } from '../Views';
import { LoadError, Notice, SampleBanner } from './bits';
import { LISTINGS, NAP_HE, joinNames, STATUS_HE, STATUS_ORDER } from './listingsCopy';
import { ListingsApiError, listingsApi, type ListingDirectory, type ListingKit, type Listings, type ListingStatus, type ListingsNotice as NoticeData } from './listingsApi';

// "רישום העסק במקומות נוספים" (README part 170): the approved details ready to copy, and a checklist of
// directories with their status. Nothing is sent anywhere by us: the owner registers by hand.

type Load = { status: 'loading' } | { status: 'error'; error: string; notReady: boolean } | { status: 'ok'; data: Listings };

export function useListings(enabled = true) {
  const [state, setState] = useState<Load>({ status: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    setState({ status: 'loading' });
    listingsApi.get().then(
      (data) => alive && setState({ status: 'ok', data }),
      (e) => alive && setState({ status: 'error', error: e instanceof Error ? e.message : '', notReady: e instanceof ListingsApiError && e.code === 'not_migrated' }),
    );
    return () => { alive = false; };
  }, [enabled, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  const patchDir = useCallback((d: ListingDirectory) => setState((s) => (s.status === 'ok'
    ? { status: 'ok', data: { ...s.data, directories: s.data.directories.map((x) => (x.id === d.id ? { ...x, ...d } : x)) } } : s)), []);
  const hideNotice = useCallback(() => setState((s) => (s.status === 'ok' ? { status: 'ok', data: { ...s.data, notice: null } } : s)), []);
  return { state, reload, patchDir, hideNotice };
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1800);
    } catch { /* clipboard blocked: the text is visible and can be selected */ }
  };
  return (
    <button type="button" className="dv3-btn dv3-btn-ghost dv3-a-small dv5-copy" onClick={() => void copy()} aria-label={`${LISTINGS.copy}: ${label}`}>
      {done ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />}
      <span aria-live="polite">{done ? LISTINGS.copied : LISTINGS.copy}</span>
    </button>
  );
}

/** One field of the kit: label, the value as it will be pasted, a copy button. */
function KitRow({ label, value, ltr = false, multiline = false }: { label: string; value: string; ltr?: boolean; multiline?: boolean }) {
  return (
    <div className="dv5-row">
      <dt>{label}</dt>
      <dd>
        {value ? (
          <>
            <span className={multiline ? 'dv5-val dv5-multi' : 'dv5-val'} dir={ltr ? 'ltr' : undefined}>{value}</span>
            <CopyButton text={value} label={label} />
          </>
        ) : <span className="dv5-missing">{LISTINGS.missing}</span>}
      </dd>
    </div>
  );
}

function Kit({ kit, approved, onBusiness }: { kit: ListingKit; approved: boolean; onBusiness: () => void }) {
  const F = LISTINGS.fields;
  const media = [...(kit.logoUrl ? [{ url: kit.logoUrl, label: LISTINGS.logo }] : []), ...kit.photoUrls.map((url, i) => ({ url, label: LISTINGS.photo(i + 1) }))];
  return (
    <section className="dv4-card dv5-kit" aria-labelledby="dv5-kit-title">
      <div className="dv4-card-head"><h3 id="dv5-kit-title">{LISTINGS.kitTitle}</h3></div>
      <p className="dv4-lead">{LISTINGS.kitLead}</p>
      {!approved && (
        <p className="dv4-quiet">{LISTINGS.kitNotApproved} <button type="button" className="dv3-a-inlinelink" onClick={onBusiness}>{LISTINGS.toBusiness}</button></p>
      )}
      <dl className="dv5-rows">
        <KitRow label={F.name} value={kit.name} />
        <KitRow label={F.address} value={kit.address} />
        <KitRow label={F.phone} value={kit.phone} ltr />
        {kit.phoneIntl && <KitRow label={F.phoneIntl} value={kit.phoneIntl} ltr />}
        <KitRow label={F.website} value={kit.website} ltr />
        <KitRow label={F.hoursLine} value={kit.hoursLine} />
        {kit.hoursDays.length > 0 && <KitRow label={F.hoursDays} value={kit.hoursDays.join('\n')} multiline />}
        <KitRow label={F.shortDescription} value={kit.shortDescription} />
        <KitRow label={F.categories} value={kit.categories.join(', ')} />
        <div className="dv5-row">
          <dt>{F.media}</dt>
          <dd>
            {media.length ? (
              <div className="dv5-media">
                <ul>
                  {media.map((m) => (
                    <li key={m.url}><a href={m.url} target="_blank" rel="noopener noreferrer" download>{m.label}<ExternalLink size={14} aria-hidden /></a></li>
                  ))}
                </ul>
                <small>{LISTINGS.mediaHint}</small>
              </div>
            ) : <span className="dv5-missing">{LISTINGS.noMedia}</span>}
          </dd>
        </div>
      </dl>
    </section>
  );
}

function DirectoryItem({ d, index, onSaved }: { d: ListingDirectory; index: number; onSaved: (d: ListingDirectory) => void }) {
  const urlId = useId();
  const [url, setUrl] = useState(d.listingUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const save = async (status: ListingStatus, listingUrl: string) => {
    if (listingUrl && !/^https?:\/\/\S+$/i.test(listingUrl.trim())) { setMsg({ kind: 'error', text: LISTINGS.urlBad }); return; }
    setBusy(true); setMsg(null);
    try {
      onSaved(await listingsApi.set(d.id, status, listingUrl.trim()));
      setMsg({ kind: 'ok', text: LISTINGS.saved });
    } catch (e) {
      setMsg({ kind: 'error', text: e instanceof Error ? e.message : '' });
    } finally { setBusy(false); }
  };

  return (
    <li className={`dv5-dir dv5-dir-${d.status}`}>
      <div className="dv5-dir-head">
        <span className="dv5-num" aria-hidden>{index + 1}</span>
        <h4>{d.name}</h4>
        <span className={`dv5-pill dv5-pill-${d.status}`}>{STATUS_HE[d.status]}</span>
      </div>
      <p className="dv5-why">{d.why}</p>
      <dl className="dv5-meta">
        <div><dt>{LISTINGS.time}</dt><dd>{d.time}</dd></div>
        <div><dt>{LISTINGS.verify}</dt><dd>{d.verify}</dd></div>
      </dl>
      {d.note && <p className="dv4-quiet">{d.note}</p>}
      <div className="dv5-dir-actions">
        <a className="dv3-btn dv5-open" href={d.url} target="_blank" rel="noopener noreferrer">
          {LISTINGS.open(d.name)}<ExternalLink size={16} aria-hidden />
        </a>
        <div className="dv5-seg" role="radiogroup" aria-label={LISTINGS.statusLabel(d.name)}>
          {STATUS_ORDER.map((s) => (
            <button
              key={s} type="button" role="radio" aria-checked={d.status === s} disabled={busy}
              className={d.status === s ? 'is-on' : ''} onClick={() => { if (s !== d.status) void save(s, url); }}
            >{STATUS_HE[s]}</button>
          ))}
        </div>
      </div>
      {d.status !== 'none' && (
        <form className="dv5-url" onSubmit={(e) => { e.preventDefault(); void save(d.status, url); }}>
          <label htmlFor={urlId}>{LISTINGS.urlLabel}</label>
          <div>
            <input id={urlId} className="dv3-a-input" dir="ltr" inputMode="url" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} maxLength={500} />
            <button type="submit" className="dv3-btn dv3-btn-ghost dv3-a-small" disabled={busy || url.trim() === (d.listingUrl ?? '')}>{LISTINGS.urlSave}</button>
          </div>
        </form>
      )}
      {msg && <Notice kind={msg.kind}>{msg.text}</Notice>}
    </li>
  );
}

/** The change reminder: shown on the home and at the top of the screen until the owner dismisses it. */
export function ListingsNoticeCard({ notice, onOpen, onDismissed }: { notice: NoticeData; onOpen?: () => void; onDismissed: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const names = joinNames(notice.targets.map((t) => t.name));
  const dismiss = async () => {
    setBusy(true); setErr(null);
    try { await listingsApi.dismiss(); onDismissed(); } catch (e) { setErr(e instanceof Error ? e.message : ''); } finally { setBusy(false); }
  };
  return (
    <section className="dv4-card dv5-notice" aria-labelledby="dv5-notice-title" role="status">
      <div className="dv4-card-head"><h3 id="dv5-notice-title"><MapPin size={20} aria-hidden />{LISTINGS.noticeLead(names)}</h3></div>
      <p className="dv4-quiet">{LISTINGS.noticeChanged(notice.fields.map((f) => NAP_HE[f]).join(', '))}</p>
      <ul className="dv5-notice-links">
        {notice.targets.map((t) => (
          <li key={t.id}><a href={t.url} target="_blank" rel="noopener noreferrer">{t.name}<ExternalLink size={14} aria-hidden /></a></li>
        ))}
      </ul>
      <div className="dv5-dir-actions">
        {onOpen && <button type="button" className="dv3-btn" onClick={onOpen}>{LISTINGS.noticeOpen}</button>}
        <button type="button" className="dv3-btn dv3-btn-ghost" disabled={busy} onClick={() => void dismiss()}>{LISTINGS.noticeDismiss}</button>
      </div>
      {err && <Notice kind="error">{err}</Notice>}
    </section>
  );
}

/** On the home: loads by itself and shows only when there is something to update. */
export function ListingsHomeNotice({ onOpen }: { onOpen: () => void }) {
  const { state, hideNotice } = useListings(true);
  if (state.status !== 'ok' || !state.data.notice) return null;
  return <ListingsNoticeCard notice={state.data.notice} onOpen={onOpen} onDismissed={hideNotice} />;
}

/** On the business screen: the way in. */
export function ListingsEntryCard({ onOpen }: { onOpen: () => void }) {
  return (
    <section className="dv4-card dv5-entry" aria-labelledby="dv5-entry-title">
      <div className="dv4-card-head"><h3 id="dv5-entry-title"><MapPin size={20} aria-hidden />{LISTINGS.entryTitle}</h3></div>
      <p className="dv4-quiet">{LISTINGS.entryText}</p>
      <div><button type="button" className="dv3-btn dv3-btn-ghost" onClick={onOpen}>{LISTINGS.entryCta}</button></div>
    </section>
  );
}

export default function ListingsScreen({ preview, onBusiness }: { preview: boolean; onBusiness: () => void }) {
  // The preview (sample data) asks the server too: an account that cannot have the list gets a note instead.
  const { state, reload, patchDir, hideNotice } = useListings(true);
  let body;
  if (preview && state.status === 'error') body = <><SampleBanner /><p className="dv4-quiet">{LISTINGS.preview}</p></>;
  else if (state.status === 'loading') {
    body = <div className="flex flex-col gap-4" aria-busy="true" aria-label="טוען"><Skeleton className="h-72 !rounded-[20px]" /><Skeleton className="h-96 !rounded-[20px]" /></div>;
  } else if (state.status === 'error') {
    body = state.notReady ? <div className="dv3-block"><p>{LISTINGS.notReady}</p></div> : <LoadError text={state.error} onRetry={reload} />;
  } else {
    const { kit, approved, directories, notice } = state.data;
    const done = directories.filter((d) => d.status !== 'none').length;
    body = (
      <>
        {notice && <ListingsNoticeCard notice={notice} onDismissed={hideNotice} />}
        {kit ? <Kit kit={kit} approved={approved} onBusiness={onBusiness} /> : (
          <section className="dv4-card"><p className="dv4-quiet">{LISTINGS.kitEmpty} <button type="button" className="dv3-a-inlinelink" onClick={onBusiness}>{LISTINGS.toBusiness}</button></p></section>
        )}
        <section className="dv4-card dv5-list" aria-labelledby="dv5-list-title">
          <div className="dv4-card-head">
            <h3 id="dv5-list-title">{LISTINGS.listTitle}</h3>
            <span className="dv5-count">{LISTINGS.doneCount(done, directories.length)}</span>
          </div>
          <p className="dv4-lead">{LISTINGS.listLead}</p>
          <ol className="dv5-dirs">
            {directories.map((d, i) => <DirectoryItem key={d.id} d={d} index={i} onSaved={patchDir} />)}
          </ol>
        </section>
      </>
    );
  }
  return (
    <ViewShell title={LISTINGS.title} hint={LISTINGS.hint} back={{ label: LISTINGS.back, onClick: onBusiness }}>
      {body}
    </ViewShell>
  );
}
