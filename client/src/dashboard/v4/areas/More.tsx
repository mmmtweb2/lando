import { useEffect, useState } from 'react';
import {
  Bot, CircleHelp, Inbox, LogOut, Mail, MessageCircle, Settings, Sparkles, Users, Wallet, Gift, Lightbulb, ArrowLeftRight, BookOpen,
  MonitorSmartphone, BellRing,
} from 'lucide-react';
import { authFetch } from '../../../lib/api';
import TeamAccessCard from '../../../components/TeamAccessCard';
import FeedbackBox from '../../FeedbackBox';
import WhatPromotes from '../../WhatPromotes';
import AutomationScreen from '../../v3/autopilot/AutomationScreen';
import ActivityFeed from '../../v3/autopilot/ActivityFeed';
import { PostHistory } from '../../v3/autopilot/NextPostCard';
import { useV4 } from '../DashboardV4';
import { row, shows } from '../ia';
import { MoreOptions, Row, Rows, Screen, SecH, Sheet, useToast } from '../ui';
import Inquiries from '../screens/Inquiries';

// עוד (actions.md 2.5): six rows, and "עוד אפשרויות". Each row opens the EXISTING screen of the earlier
// dashboard (the automation choices, the activity log, the settings and billing cards, team access), so
// nothing that worked there stops working here.

const SUPPORT_WA = 'https://wa.me/16465358055';
const SUPPORT_MAIL = 'mailto:tirnoer.digital@gmail.com';

/**
 * "מיילים שתקבלו" (GX-02/GX-16): GET/PUT /api/me/email-prefs, added by the server in parallel.
 * Until that endpoint answers, the row is not shown at all (null = unknown / not there).
 */
type Prefs = Record<string, boolean>;
const PREF_LABEL: Record<string, string> = {
  monthly_digest: 'סיכום חודשי',
  review_alerts: 'ביקורת שמחכה לתשובה',
  lead_alerts: 'פנייה חדשה מלקוח',
  setup_reminders: 'תזכורת להשלמת ההקמה',
  connection_alerts: 'החיבור לגוגל נותק',
  listings_reminders: 'עדכון הפרטים במקומות נוספים',
  renewal_reminders: 'חידוש האתר',
  draft_reminders: 'אתר שעוד לא פורסם',
};
function useEmailPrefs(enabled: boolean): { prefs: Prefs | null; save: (k: string, v: boolean) => Promise<string | null> } {
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    authFetch('/api/me/email-prefs').then((r) => (r.ok ? r.json() : null)).then((b: unknown) => {
      if (!live || !b || typeof b !== 'object') return;
      const src = ((b as { prefs?: unknown }).prefs ?? b) as Record<string, unknown>;
      const out: Prefs = {};
      for (const [k, v] of Object.entries(src)) if (typeof v === 'boolean') out[k] = v;
      if (Object.keys(out).length) setPrefs(out);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [enabled]);
  const save = async (k: string, v: boolean) => {
    const before = prefs;
    setPrefs((p) => (p ? { ...p, [k]: v } : p));
    try {
      const r = await authFetch('/api/me/email-prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [k]: v }) });
      if (!r.ok) throw new Error();
      return null;
    } catch { setPrefs(before); return 'השמירה נכשלה. נסו שוב.'; }
  };
  return { prefs, save };
}

function Switch({ label, on, onChange, desc }: { label: string; on: boolean; onChange: (v: boolean) => void; desc?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="v4-switchrow" onClick={() => onChange(!on)}>
      <span className="v4-grow"><span className="v4-t">{label}</span>{desc && <span className="v4-s">{desc}</span>}</span>
      <span className="v4-sw" aria-hidden />
    </button>
  );
}

function Settings_() {
  const ctx = useV4();
  const { member, settingsScreen, large, setLarge, toOld, go } = ctx;
  const toast = useToast();
  const [emails, setEmails] = useState(false);
  const ep = useEmailPrefs(!member);
  const r = row('more.settings');
  return (
    <Screen title={r.label} sub={member ? 'אתם עובדים בחשבון של מישהו אחר.' : r.desc} backLabel="חזרה לעוד" onBack={() => go({ tab: 'more' })}>
      <div data-row="more.settings" className="v4-stack">
        <section className="v4-card v4-pad" aria-labelledby="v4-view-h">
          <h2 id="v4-view-h" className="v4-sec-h v4-mt0">תצוגה</h2>
          <Switch label="תצוגה גדולה" desc="טקסט וכפתורים גדולים יותר בכל הדשבורד" on={large} onChange={(v) => { setLarge(v); toast(v ? 'התצוגה הגדולה הופעלה' : 'חזרנו לתצוגה הרגילה'); }} />
          <button type="button" className="v4-switchrow" onClick={toOld}>
            <span className="v4-grow"><span className="v4-t">לדשבורד הקודם</span><span className="v4-s">אפשר לחזור לדשבורד החדש בכל רגע, מההגדרות שם</span></span>
            <MonitorSmartphone size={22} aria-hidden />
          </button>
        </section>
        {!member && ep.prefs && (
          <ul className="v4-card v4-rows"><Row id="more.emails" icon={BellRing} onClick={() => setEmails(true)} /></ul>
        )}
        <div className="v4-legacy">{settingsScreen}</div>
      </div>
      <Sheet open={emails} title={row('more.emails').label} onClose={() => setEmails(false)}>
        <p className="v4-lead">{row('more.emails').desc}. הכנת התשובות והפוסטים ממשיכה גם בלי מיילים.</p>
        {ep.prefs && Object.entries(ep.prefs).map(([k, v]) => (
          <Switch key={k} label={PREF_LABEL[k] ?? k} on={v} onChange={async (nv) => { const e = await ep.save(k, nv); toast(e ?? 'נשמר'); }} />
        ))}
      </Sheet>
    </Screen>
  );
}

export default function MoreArea() {
  const ctx = useV4();
  const { seo, product, member, go, route, leads, email } = ctx;
  const [sheet, setSheet] = useState<'referral' | 'whatpromotes' | 'switch' | null>(null);
  const back = { backLabel: 'חזרה לעוד', onBack: () => go({ tab: 'more' }) };
  const show = (id: string) => shows(row(id), product, member);

  if (route.screen === 'inquiries') return <Inquiries />;
  if (route.screen === 'settings') return <Settings_ />;
  if (route.screen === 'automation' && seo) {
    return (
      <Screen title={row('more.automation').label} sub={row('more.automation').desc} {...back}>
        <div className="dv2 dv3 dv4 v4-legacy" data-row="more.automation"><AutomationScreen auto={seo.auto} onCard={() => go({ tab: 'google' })} /></div>
      </Screen>
    );
  }
  if (route.screen === 'activity' && seo) {
    const n = seo.auto.numbers;
    return (
      <Screen title={row('more.activity').label} sub={row('more.activity').desc} {...back}>
        <div className="dv2 dv3 dv4 v4-legacy v4-stack" data-row="more.activity">
          {/* GX-21: Google's numbers are said, or said to be unavailable, never silently missing */}
          {n && <p className="v4-card v4-pad">ב-30 הימים האחרונים, דרך הכרטיס בגוגל: <strong>{n.calls}</strong> שיחות · <strong>{n.directions}</strong> בקשות הגעה · <strong>{(n.impressions ?? 0).toLocaleString('he-IL')}</strong> צפיות.</p>}
          {!n && seo.auto.numbersFailed && <p className="v4-card v4-pad" role="status">המספרים מגוגל (שיחות והגעה) לא זמינים כרגע. גוגל מעדכנת אותם באיחור של כמה ימים. נסו שוב מחר.</p>}
          <ActivityFeed activity={seo.auto.activity} onRetry={seo.auto.reload} onAutomation={() => go({ tab: 'more', screen: 'automation' })} />
          <PostHistory auto={seo.auto} />
        </div>
      </Screen>
    );
  }
  if (route.screen === 'credits') {
    return <Screen title={row('more.credits').label} sub={row('more.credits').desc} {...back}><div className="v4-legacy" data-row="more.credits">{ctx.creditsScreen}</div></Screen>;
  }
  if (route.screen === 'team') {
    return (
      <Screen title={row('more.team').label} sub={row('more.team').desc} {...back}>
        <div className="v4-legacy" data-row="more.team">
          {member ? <p className="v4-lead">את מי שמנהל את החשבון קובעים בעלי החשבון.</p> : <TeamAccessCard />}
          <p className="v4-sub v4-mt">{row('more.team').help}</p>
        </div>
      </Screen>
    );
  }
  if (route.screen === 'help') {
    return (
      <Screen title={row('more.help').label} sub={row('more.help').desc} {...back}>
        <div data-row="more.help" className="v4-stack">
          <Rows>
            <li className="v4-rw"><button type="button" className="v4-rw-main" onClick={ctx.onIntro}>
              <span className="v4-ic" aria-hidden><BookOpen size={22} /></span>
              <span className="v4-grow"><span className="v4-t">איך זה עובד</span><span className="v4-s">סיור של דקה, כרטיס אחרי כרטיס</span></span>
            </button></li>
            <li className="v4-rw"><a className="v4-rw-main" href={SUPPORT_WA} target="_blank" rel="noopener noreferrer">
              <span className="v4-ic" aria-hidden><MessageCircle size={22} /></span>
              <span className="v4-grow"><span className="v4-t">וואטסאפ אלינו</span><span className="v4-s">עונים בשעות העבודה, בדרך כלל באותו יום</span></span>
              <span className="sr-only"> (נפתח בלשונית חדשה)</span>
            </a></li>
            <li className="v4-rw"><a className="v4-rw-main" href={SUPPORT_MAIL}>
              <span className="v4-ic" aria-hidden><Mail size={22} /></span>
              <span className="v4-grow"><span className="v4-t">מייל אלינו</span><span className="v4-s" dir="ltr">tirnoer.digital@gmail.com</span></span>
            </a></li>
          </Rows>
          {/* GX-23: the feedback form works for the promotion product's accounts; everyone else writes on WhatsApp or by email */}
          {product === 'seo'
            ? <div className="v4-card v4-pad v4-feedback"><SecH>שליחת הערה לצוות</SecH><FeedbackBox page={`v4:${route.tab}`} /></div>
            : <p className="v4-sub">הערה או רעיון? כתבו לנו בוואטסאפ או במייל. כל הודעה מגיעה אלינו.</p>}
          <p className="v4-sub"><a href="/terms">תנאי שימוש</a> · <a href="/privacy">מדיניות פרטיות</a> · <a href="/accessibility">הצהרת נגישות</a></p>
        </div>
      </Screen>
    );
  }

  const fresh = (leads ?? []).filter((l) => !l.contacted_at).length;
  const week = (leads ?? []).filter((l) => Date.now() - new Date(l.created_at).getTime() < 7 * 864e5).length;
  const actWeek = seo?.auto.activity.status === 'ok' ? seo.auto.activity.data.filter((a) => Date.now() - new Date(a.createdAt).getTime() < 7 * 864e5).length : null;

  return (
    <div className="v4-more-area v4-narrow">
      <Rows>
        <Row id="more.inquiries" icon={Inbox} onClick={() => go({ tab: 'more', screen: 'inquiries' })}
          desc={leads ? `${week} השבוע${fresh ? ` · ${fresh} חדשות` : ''}` : undefined}
          pill={fresh ? { tone: 'info', text: fresh === 1 ? 'חדשה אחת' : `${fresh} חדשות` } : null} />
        {show('more.automation') && <Row id="more.automation" icon={Bot} onClick={() => go({ tab: 'more', screen: 'automation' })} />}
        {show('more.activity') && <Row id="more.activity" icon={Sparkles} onClick={() => go({ tab: 'more', screen: 'activity' })} desc={actWeek ? `השבוע: ${actWeek === 1 ? 'דבר אחד' : `${actWeek} דברים`}` : undefined} />}
        <Row id="more.settings" icon={Settings} onClick={() => go({ tab: 'more', screen: 'settings' })} desc={ctx.large ? `${row('more.settings').desc} · תצוגה גדולה פעילה` : undefined} />
        {show('more.credits') && <Row id="more.credits" icon={Wallet} onClick={() => go({ tab: 'more', screen: 'credits' })} />}
        <Row id="more.team" icon={Users} onClick={() => go({ tab: 'more', screen: 'team' })} />
        <Row id="more.help" icon={CircleHelp} onClick={() => go({ tab: 'more', screen: 'help' })} />
      </Rows>

      <MoreOptions>
        <ul className="v4-card v4-rows">
          {show('more.referral') && ctx.referral && <Row id="more.referral" icon={Gift} onClick={() => setSheet('referral')} />}
          {show('more.whatpromotes') && <Row id="more.whatpromotes" icon={Lightbulb} onClick={() => setSheet('whatpromotes')} />}
          {ctx.switcher && <Row id="more.switch" icon={ArrowLeftRight} onClick={() => setSheet('switch')} />}
          <Row id="more.logout" icon={LogOut} onClick={ctx.onLogout} />
        </ul>
      </MoreOptions>

      <Sheet open={sheet === 'referral'} title={row('more.referral').label} onClose={() => setSheet(null)}><div className="v4-legacy">{ctx.referral}</div></Sheet>
      <Sheet open={sheet === 'whatpromotes'} title={row('more.whatpromotes').label} onClose={() => setSheet(null)}><div className="dv2 v4-legacy"><WhatPromotes email={email} /></div></Sheet>
      <Sheet open={sheet === 'switch'} title={row('more.switch').label} onClose={() => setSheet(null)}>
        <p className="v4-lead">{row('more.switch').desc}.</p>
        <div className="v4-legacy">{ctx.switcher}</div>
      </Sheet>
    </div>
  );
}
