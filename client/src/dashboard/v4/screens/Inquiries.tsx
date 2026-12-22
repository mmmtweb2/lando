import { useMemo, useState } from 'react';
import { Check, Code2, Download, Mail, MessageCircle, Phone, RefreshCw, Inbox } from 'lucide-react';
import { exportToCSV, toWhatsAppHref } from '../../../components/LeadsTable';
import { relTime } from '../../v3/autopilot/format';
import { useV4 } from '../DashboardV4';
import { row } from '../ia';
import { Help, MoreOptions, Pill, Row, Screen } from '../ui';
import { bidi, useToast } from '../ui';
import { leadLine, leadName } from '../areas/Home';
import { isAnonymousLead, isNewLead, leadCounts } from '../leads';
import type { V4Lead } from '../types';

// עוד › פניות (actions.md 2.5): every inquiry with the three ways back (call, WhatsApp, email) and
// "חזרתי ללקוח", saved on the server (POST /api/landing/leads/:kind/:id/contacted, migration 066).
// Reached from the home's "X לקוחות פנו אליכם השבוע ›" and from עוד.

const HOW: Record<V4Lead['kind'], string> = { form: 'טופס באתר', whatsapp: 'וואטסאפ', call: 'שיחה', email: 'מייל' };

function LeadRow({ l }: { l: V4Lead }) {
  const { setLeadContacted } = useV4();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const name = leadName(l);
  const done = !!l.contacted_at;
  const fresh = isNewLead(l);
  // a click on the site's WhatsApp / phone button carries no number: there is no one to call back, only "טופל"
  const anon = isAnonymousLead(l);
  const toggle = async () => {
    setBusy(true);
    const e = await setLeadContacted(l, !done);
    setBusy(false);
    toast(e ?? (done ? 'הסימון הוסר' : anon ? 'סומן: טופל' : 'סומן: חזרתם ללקוח'));
  };
  let when = '';
  try { when = new Date(l.created_at).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem' }); } catch { /* no date */ }
  return (
    <li className="v4-lead-row" data-done={done ? 'true' : undefined}>
      <div className="v4-lead-top">
        <span className="v4-dot" aria-hidden>{name.charAt(0)}</span>
        <span className="v4-grow">
          <span className="v4-t">{bidi(name)}{fresh && <span className="v4-new">חדשה</span>}</span>
          <span className="v4-s">{HOW[l.kind]} · <time dateTime={l.created_at} title={when}>{relTime(l.created_at)}</time>{l.page_name ? bidi(` · ${l.page_name}`) : ''}</span>
          {l.message && <span className="v4-msg">{bidi(leadLine(l))}</span>}
          {!l.phone && !l.email && <span className="v4-s">{leadLine(l)}. גוגל והאתר לא מעבירים את המספר בלחיצה כזו.</span>}
        </span>
      </div>
      <div className="v4-lead-acts">
        {l.phone && <a className="v4-btn v4-sec v4-sm" href={`tel:${l.phone.replace(/[^\d+]/g, '')}`}><Phone size={18} aria-hidden />חיוג<span className="sr-only"> ל{name}</span></a>}
        {l.phone && (
          <a className="v4-btn v4-sec v4-sm" href={toWhatsAppHref(l.phone)} target="_blank" rel="noopener noreferrer" aria-label={`וואטסאפ ל${name} (נפתח בלשונית חדשה)`}>
            <MessageCircle size={18} aria-hidden />וואטסאפ
          </a>
        )}
        {l.email && <a className="v4-btn v4-sec v4-sm" href={`mailto:${l.email}`}><Mail size={18} aria-hidden />מייל<span className="sr-only"> ל{name}</span></a>}
        {/* unmarked: an outline button that says what it does; marked: a green state, and a tap undoes it */}
        <button type="button" className="v4-btn v4-sm v4-done" aria-pressed={done} disabled={busy} onClick={() => void toggle()}>
          {done
            ? <>{anon ? 'טופל' : 'חזרתם ללקוח'}<Check size={18} aria-hidden /><span className="v4-undo">ביטול</span></>
            : anon ? 'סימון כטופל' : 'סימון: חזרתי ללקוח'}
        </button>
      </div>
    </li>
  );
}

export default function Inquiries() {
  const { leads, leadsSummary, leadsFailed, reloadLeads, go, product, site, member } = useV4();
  const [only, setOnly] = useState<'all' | 'new'>('all');
  const r = row('more.inquiries');
  const list = useMemo(() => (leads ?? []).filter((l) => only === 'all' || isNewLead(l)), [leads, only]);
  // the one definition of "new" (leads.ts), the same as the home and the עוד row
  const { week, fresh } = leadCounts(leads);

  return (
    <Screen title={r.label} sub={r.desc} backLabel="חזרה לעוד" onBack={() => go({ tab: 'more' })}>
      <div data-row="more.inquiries" className="v4-inqs">
        <div className="v4-inq-sum">
          <p><strong>{week}</strong> השבוע · <strong>{leadsSummary?.month_total ?? 0}</strong> החודש · <strong>{fresh}</strong> חדשות</p>
          <Help r={r} />
        </div>
        {(leads?.length ?? 0) > 0 && (
          <div className="v4-seg" role="group" aria-label="אילו פניות להציג">
            <button type="button" aria-pressed={only === 'all'} onClick={() => setOnly('all')}>כל הפניות</button>
            <button type="button" aria-pressed={only === 'new'} onClick={() => setOnly('new')}>רק חדשות ({fresh})</button>
          </div>
        )}
        {leadsFailed && (
          <div className="v4-card v4-banner" data-tone="warn" role="alert">
            <p>לא הצלחנו לטעון את הפניות כרגע. הן לא נמחקו.</p>
            <button type="button" className="v4-btn v4-sec v4-auto" onClick={reloadLeads}><RefreshCw size={20} aria-hidden />ניסיון חוזר</button>
          </div>
        )}
        {leads === null && !leadsFailed && <p className="v4-sub" aria-busy="true">טוען את הפניות…</p>}
        {leads && leads.length === 0 && !leadsFailed && (
          <div className="v4-card v4-empty">
            <Inbox size={28} aria-hidden />
            <p className="v4-t">עוד לא פנו אליכם</p>
            <p className="v4-s">כשלקוח יתקשר, ישלח וואטסאפ או ימלא טופס באתר, הוא יופיע כאן.</p>
            {site?.status === 'published' && <button type="button" className="v4-btn v4-sec v4-auto" onClick={() => go({ tab: 'site' })}>שיתוף האתר</button>}
          </div>
        )}
        {list.length > 0 && <ul className="v4-card v4-leads" aria-label="הפניות">{list.map((l) => <LeadRow key={`${l.kind}-${l.id}`} l={l} />)}</ul>}
        {leads && leads.length > 0 && only === 'new' && list.length === 0 && <p className="v4-sub v4-center">אין פניות חדשות. חזרתם לכל מי שפנה השבוע.</p>}

        <MoreOptions>
          <ul className="v4-card v4-rows">
            <li className="v4-rw">
              <button type="button" className="v4-rw-main" disabled={!leads?.length} onClick={() => leads && exportToCSV(leads)}>
                <span className="v4-ic" aria-hidden><Download size={22} /></span>
                <span className="v4-grow"><span className="v4-t">הורדת הרשימה לאקסל</span><span className="v4-s">כל הפניות, עם שם, טלפון, מתי ומאיזה אתר</span></span>
              </button>
            </li>
            {product === 'seo' && !member && <Row id="site.external" icon={Code2} onClick={() => go({ tab: 'site', screen: 'external' })} />}
          </ul>
          {fresh > 0 && <p className="v4-sub v4-mt"><Pill tone="info">{fresh} חדשות</Pill> פנייה נחשבת "חדשה" שבוע מרגע שהגיעה, או עד שתסמנו "חזרתי ללקוח".</p>}
        </MoreOptions>
      </div>
    </Screen>
  );
}
