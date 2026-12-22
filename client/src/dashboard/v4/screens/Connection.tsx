import { useCallback, useEffect, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, Link2Off, PlugZap, RefreshCw, Store, UserRoundCog } from 'lucide-react';
import { authFetch } from '../../../lib/api';
import { Notice } from '../../v3/autopilot/bits';
import { useV4 } from '../DashboardV4';
import { row } from '../ia';
import { Row, Rows, Screen, Sheet, useToast } from '../ui';
import { NoCardGuide, isManualTruth } from './NoCard';
import type { SeoData } from '../types';

// "החיבור לגוגל" (actions.md 2.3, README part 177): one row per choice, each saying what it does:
//   חיבור מחדש · החלפת הכרטיס · חיבור עם חשבון גוגל אחר · ניתוק (with a confirmation and its "?").
// Replaces the earlier screen's card (GbpCard) inside v4; the same endpoints (/api/seo/gbp/*). Connecting,
// choosing and disconnecting belong to the account owner; a team member reads the state only.

interface Loc { name: string; title: string }
type Stats =
  | { kind: 'ok'; title: string; locations: Loc[]; mismatch: { selectedId?: string; selected: string; connected: string } | null }
  | { kind: 'choose'; locations: Loc[]; noLocations: boolean; chosenMissing: boolean }
  | { kind: 'reconnect' } | { kind: 'quota' } | { kind: 'error' };

/** GX-12: one account works for one business; said where the connection is chosen. */
function OneBusinessNote() {
  const [n, setN] = useState(0);
  useEffect(() => {
    let live = true;
    authFetch('/api/seo/businesses').then((r) => (r.ok ? r.json() : { businesses: [] }))
      .then((b: { businesses?: unknown[] }) => { if (live) setN((b.businesses ?? []).length); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (n < 2) return null;
  return (
    <Notice kind="info">
      <strong>חשבון אחד = עסק אחד.</strong> הפוסטים, התשובות לביקורות והאתר עובדים לעסק שמחובר כאן. לעסק נוסף פותחים חשבון נפרד במייל אחר, ומוסיפים אתכם אליו ב"עוד › צוות".
    </Notice>
  );
}

export default function Connection({ seo }: { seo: SeoData }) {
  const { go, member } = useV4();
  const toast = useToast();
  const { auto } = seo;
  const gbp = auto.gbp;
  const connected = !!gbp?.connected && !gbp.needsReconnect;
  const manual = auto.truth.status === 'ok' && isManualTruth(auto.truth.data);
  const [stats, setStats] = useState<Stats | null>(null);
  const [busy, setBusy] = useState(false);
  const [sheet, setSheet] = useState<'switchbiz' | 'switchaccount' | 'disconnect' | 'nocard' | null>(null);

  const load = useCallback(async () => {
    if (seo.preview) { setStats({ kind: 'ok', title: auto.truth.status === 'ok' ? auto.truth.data?.card.name ?? '' : '', locations: [], mismatch: null }); return; }
    setStats(null);
    try {
      const r = await authFetch('/api/seo/gbp/stats');
      const b = await r.json().catch(() => ({})) as Record<string, any>;
      if (r.status === 409) setStats({ kind: 'reconnect' });
      else if (b.code === 'quota_pending') setStats({ kind: 'quota' });
      else if (!r.ok) setStats({ kind: 'error' });
      else if (b.needsChoice) setStats({ kind: 'choose', locations: b.locations ?? [], noLocations: b.noLocations === true || (b.locations ?? []).length === 0, chosenMissing: b.chosenMissing === true });
      else {
        const m = b.match?.status === 'mismatch' ? { selectedId: b.match.selected?.id, selected: b.match.selected?.name ?? '', connected: b.match.connected?.title ?? '' } : null;
        setStats({ kind: 'ok', title: b.location?.title ?? '', locations: b.locations ?? [], mismatch: m });
      }
    } catch { setStats({ kind: 'error' }); }
  }, [seo.preview, auto.truth]);
  useEffect(() => { if (connected) void load(); }, [connected, load]);

  const oauth = async (switchAccount: boolean) => {
    if (seo.preview) { toast('בתצוגה לדוגמה אין חיבור לגוגל.'); return; }
    setBusy(true);
    try {
      if (switchAccount) {
        const d = await authFetch('/api/seo/gbp/disconnect', { method: 'POST' });
        if (!d.ok) { toast('משהו השתבש. נסו שוב.'); return; }
      }
      const r = await authFetch(`/api/seo/gbp/oauth/start${switchAccount ? '?switch=1' : ''}`);
      const b = await r.json().catch(() => ({})) as { url?: string; error?: string };
      if (!r.ok || !b.url) { toast(b.error ?? 'משהו השתבש. נסו שוב.'); if (switchAccount) auto.reload(); return; }
      window.location.href = b.url;
    } catch { toast('משהו השתבש. נסו שוב.'); } finally { setBusy(false); }
  };
  const choose = async (name: string) => {
    setBusy(true);
    try {
      const r = await authFetch('/api/seo/gbp/location', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ location: name }) });
      const b = await r.json().catch(() => ({})) as { needsApproval?: boolean };
      if (!r.ok) { toast('משהו השתבש. נסו שוב.'); return; }
      setSheet(null);
      auto.reload(); void load();
      // GX-13: another listing after the approval: its details wait for approval again before anything is published
      if (b.needsApproval) { toast('הכרטיס הוחלף. עברו על הפרטים ואשרו שוב, ואז אמשיך לפרסם.'); go({ tab: 'google', screen: 'approve' }); }
      else toast('הכרטיס נבחר.');
    } catch { toast('משהו השתבש. נסו שוב.'); } finally { setBusy(false); }
  };
  const adopt = async (replaceId: string | undefined) => {
    setBusy(true);
    try {
      const r = await authFetch('/api/seo/gbp/use-connected', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(replaceId ? { replaceId } : {}) });
      const b = await r.json().catch(() => ({})) as { error?: string };
      if (!r.ok) { toast(b.error ?? 'משהו השתבש. נסו שוב.'); return; }
      window.dispatchEvent(new Event('seo-businesses-changed'));
      toast('עודכן.'); void load();
    } catch { toast('משהו השתבש. נסו שוב.'); } finally { setBusy(false); }
  };
  const disconnect = async () => {
    if (seo.preview) { setSheet(null); toast('בתצוגה לדוגמה אין חיבור לגוגל.'); return; }
    setBusy(true);
    try {
      const r = await authFetch('/api/seo/gbp/disconnect', { method: 'POST' });
      if (!r.ok) { toast('משהו השתבש. נסו שוב.'); return; }
      setSheet(null); toast('הכרטיס בגוגל נותק. הפרטים, האתר והפניות נשמרו.'); auto.reload();
    } catch { toast('משהו השתבש. נסו שוב.'); } finally { setBusy(false); }
  };

  const r = row('google.connection');
  const locs = stats && (stats.kind === 'ok' || stats.kind === 'choose') ? stats.locations : [];
  const state = !gbp ? 'בודקים…' : gbp.failed ? 'לא הצלחנו לבדוק את החיבור כרגע' : connected
    ? (stats?.kind === 'ok' && stats.title ? `מחובר לכרטיס: ${stats.title}` : 'מחובר')
    : gbp.connected && gbp.needsReconnect ? 'החיבור פג או בוטל' : manual ? 'עוד לא מחובר. פרטי העסק שכתבתם שמורים' : 'עוד לא מחובר';

  return (
    <Screen title={r.label} sub={r.desc} backLabel="חזרה לגוגל" onBack={() => go({ tab: 'google' })}>
      <div className="v4-stack" data-row="google.connection">
        <p className="v4-card v4-pad v4-iline" role="status">
          {connected ? <CheckCircle2 size={22} aria-hidden className="v4-okc" /> : <PlugZap size={22} aria-hidden />}
          <span className="v4-t">{state}</span>
        </p>
        <OneBusinessNote />
        {member && <p className="v4-lead">החיבור לגוגל נשאר אצל בעלי החשבון: חיבור, החלפה וניתוק.</p>}

        {!member && connected && stats?.kind === 'choose' && (
          <div className="v4-card v4-banner v4-col" data-tone="warn" role="alert">
            <h2>{stats.noLocations ? 'בחשבון הגוגל הזה אין כרטיס עסק' : stats.chosenMissing ? 'הכרטיס שבחרתם כבר לא מופיע בחשבון' : 'בחרו את העסק שלכם'}</h2>
            {stats.noLocations
              ? <p>אולי הכרטיס מנוהל מחשבון גוגל אחר, או שעוד לא נפתח. אפשר לחבר חשבון אחר, או לפתוח כרטיס.</p>
              : <ul className="v4-card v4-rows">{stats.locations.map((l) => (
                <li key={l.name} className="v4-rw"><button type="button" className="v4-rw-main" disabled={busy} onClick={() => void choose(l.name)}>
                  <span className="v4-ic" aria-hidden><Store size={22} /></span><span className="v4-grow"><span className="v4-t">{l.title || l.name}</span></span>
                </button></li>))}</ul>}
          </div>
        )}
        {!member && stats?.kind === 'ok' && stats.mismatch && (
          <div className="v4-card v4-banner v4-col" data-tone="warn" role="alert">
            <h2>הכרטיס שחובר הוא לא העסק שבחרתם</h2>
            <p>בחרתם את <b>{stats.mismatch.selected || 'העסק'}</b>, אבל חשבון הגוגל מנהל את <b>{stats.mismatch.connected || 'כרטיס אחר'}</b>. מה נכון?</p>
            <button type="button" className="v4-btn v4-pri v4-auto" disabled={busy} onClick={() => void adopt(stats.mismatch?.selectedId)}>
              {stats.mismatch.connected ? `העסק שלי הוא ${stats.mismatch.connected}` : 'הכרטיס המחובר הוא העסק שלי'}
            </button>
          </div>
        )}
        {stats?.kind === 'quota' && <p className="v4-card v4-pad">החשבון מחובר. חלק מהנתונים יופיעו כשגוגל תפתח לנו גישה מלאה. לא צריך לעשות כלום.</p>}
        {stats?.kind === 'error' && (
          <div className="v4-card v4-banner" data-tone="warn" role="alert">
            <p>לא הצלחנו לקרוא את הכרטיס מגוגל כרגע. זה בדרך כלל זמני.</p>
            <button type="button" className="v4-btn v4-sec v4-auto" onClick={() => void load()}><RefreshCw size={18} aria-hidden />ניסיון חוזר</button>
          </div>
        )}

        {!member && (
          <Rows label="החיבור">
            {(!connected || stats?.kind === 'reconnect') && (
              <Row id="google.conn.reconnect" icon={PlugZap} disabled={busy} onClick={() => void oauth(false)}
                label={gbp?.connected ? undefined : 'חיבור הכרטיס בגוגל'} desc={gbp?.connected ? undefined : 'מתחברים עם חשבון הגוגל שמנהל את הכרטיס. אפשר לנתק בכל רגע'} />
            )}
            {connected && locs.length > 1 && <Row id="google.conn.switchbiz" icon={ArrowLeftRight} onClick={() => setSheet('switchbiz')} />}
            {connected && <Row id="google.conn.switchaccount" icon={UserRoundCog} onClick={() => setSheet('switchaccount')} />}
            {(connected || gbp?.connected) && <Row id="google.conn.disconnect" icon={Link2Off} onClick={() => setSheet('disconnect')} />}
            {!connected && <Row id="google.nocard" icon={Store} onClick={() => setSheet('nocard')} />}
          </Rows>
        )}
        <p className="v4-sub">{r.help}</p>
      </div>

      <Sheet open={sheet === 'switchbiz'} title={row('google.conn.switchbiz').label} onClose={() => setSheet(null)}>
        <p className="v4-lead">בחרו את העסק שלכם. אם תבחרו עסק אחר מזה שאישרתם, תעברו על הפרטים ותאשרו שוב לפני שמשהו מתפרסם.</p>
        <ul className="v4-card v4-rows">{locs.map((l) => (
          <li key={l.name} className="v4-rw"><button type="button" className="v4-rw-main" disabled={busy} onClick={() => void choose(l.name)}>
            <span className="v4-ic" aria-hidden><Store size={22} /></span><span className="v4-grow"><span className="v4-t">{l.title || l.name}</span></span>
          </button></li>))}</ul>
      </Sheet>
      <Sheet open={sheet === 'switchaccount'} title={row('google.conn.switchaccount').label} onClose={() => setSheet(null)}
        foot={<div className="v4-btns"><button type="button" className="v4-btn v4-pri" disabled={busy} onClick={() => void oauth(true)}>ניתוק ומעבר לחשבון אחר</button><button type="button" className="v4-btn v4-sec" onClick={() => setSheet(null)}>ביטול</button></div>}>
        <p className="v4-lead">{row('google.conn.switchaccount').help}</p>
      </Sheet>
      <Sheet open={sheet === 'disconnect'} title="לנתק את הכרטיס בגוגל?" onClose={() => setSheet(null)}
        foot={<div className="v4-btns"><button type="button" className="v4-btn v4-danger" disabled={busy} onClick={() => void disconnect()}>כן, לנתק</button><button type="button" className="v4-btn v4-sec" onClick={() => setSheet(null)}>ביטול, להשאיר מחובר</button></div>}>
        <p className="v4-lead">{row('google.conn.disconnect').help}</p>
      </Sheet>
      <Sheet open={sheet === 'nocard'} title={row('google.nocard').label} onClose={() => setSheet(null)}>
        <NoCardGuide />
      </Sheet>
    </Screen>
  );
}
