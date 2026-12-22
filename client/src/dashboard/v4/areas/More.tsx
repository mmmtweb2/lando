import { useEffect, useState } from 'react';
import {
  Bot, CircleHelp, Inbox, LogOut, Mail, MessageCircle, Settings, Sparkles, Users, Wallet, Gift, Lightbulb, ArrowLeftRight, BookOpen,
  MonitorSmartphone, BellRing, Receipt, AtSign,
} from 'lucide-react';
import { authFetch } from '../../../lib/api';
import TeamAccessCard from '../../../components/TeamAccessCard';
import FeedbackBox from '../../FeedbackBox';
import WhatPromotes from '../../WhatPromotes';
import Automation from '../screens/Automation';
import ActivityFeed from '../../v3/autopilot/ActivityFeed';
import { PostHistory } from '../../v3/autopilot/NextPostCard';
import { useV4 } from '../DashboardV4';
import { row, shows } from '../ia';
import { MoreOptions, Row, Rows, Screen, SecH, Sheet, useToast } from '../ui';
import Inquiries from '../screens/Inquiries';
import { allEmailsOff, parseEmailPrefs, type EmailPrefItem } from '../me';
import { pauseLine } from '../replies';
import { leadCounts } from '../leads';
import { teamApi, TeamApiError } from '../../../lib/team';
import { getActingAccount } from '../../../lib/actingAccount';

// עוד (actions.md 2.5): six rows, and "עוד אפשרויות". Each row opens the EXISTING screen of the earlier
// dashboard (the automation choices, the activity log, the settings and billing cards, team access), so
// nothing that worked there stops working here.

const SUPPORT_WA = 'https://wa.me/16465358055';
const SUPPORT_MAIL = 'mailto:tirnoer.digital@gmail.com';

/**
 * "מיילים שתקבלו" (GX-02/GX-16, README part 175): GET/PUT /api/me/email-prefs. The switches, their order and their
 * words are the server's (src/services/emailPrefs.ts EMAIL_LABEL); a kind the server does not send right now
 * (available: false, e.g. the monthly summary while it is off) is not offered. Until the endpoint answers, the
 * row is not shown at all.
 */
function useEmailPrefs(enabled: boolean) {
  const [items, setItems] = useState<EmailPrefItem[] | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    authFetch('/api/me/email-prefs').then((r) => (r.ok ? r.json() : null)).then((b: unknown) => { if (live) setItems(parseEmailPrefs(b)); }).catch(() => undefined);
    return () => { live = false; };
  }, [enabled]);
  const put = async (body: Record<string, boolean>, optimistic: (l: EmailPrefItem[]) => EmailPrefItem[]): Promise<string | null> => {
    const before = items;
    setItems((l) => (l ? optimistic(l) : l));
    try {
      const r = await authFetch('/api/me/email-prefs', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const b = await r.json().catch(() => null) as { error?: string } | null;
      if (!r.ok) { setItems(before); return b?.error ?? 'השמירה נכשלה. נסו שוב.'; }
      const next = parseEmailPrefs(b);
      if (next) setItems(next);
      return null;
    } catch { setItems(before); return 'השמירה נכשלה. נסו שוב.'; }
  };
  return {
    items,
    save: (type: string, on: boolean) => put({ [type]: on }, (l) => l.map((i) => (i.type === type ? { ...i, on } : i))),
    setAll: (on: boolean) => put({ all: on }, (l) => l.map((i) => ({ ...i, on }))),
  };
}

function Switch({ label, on, onChange, desc }: { label: string; on: boolean; onChange: (v: boolean) => void; desc?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="v4-switchrow" onClick={() => onChange(!on)}>
      <span className="v4-grow"><span className="v4-t">{label}</span>{desc && <span className="v4-s">{desc}</span>}</span>
      <span className="v4-sw" aria-hidden />
    </button>
  );
}

/**
 * GX-17 (README part 175): a team member chooses, for themselves, to get this account's emails too (new inquiries,
 * reviews and posts that wait). GET /api/team/accounts `notifyEmails`, PUT /api/team/accounts/:owner/notify {on}.
 */
function MemberNotify() {
  const toast = useToast();
  const owner = getActingAccount();
  const [on, setOn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!owner) return;
    let live = true;
    teamApi.accounts().then((b) => { if (live) setOn(b.accounts.find((a) => a.ownerEmail === owner)?.notifyEmails === true); }).catch(() => undefined);
    return () => { live = false; };
  }, [owner]);
  if (!owner || on === null) return null;
  return (
    <section className="v4-card v4-pad v4-mt" aria-label="מיילים מהחשבון הזה" data-row="more.team">
      <Switch label="גם אני רוצה לקבל את המיילים של החשבון" desc="פניות חדשות, וביקורות ופוסטים שמחכים לאישור. רק אצלכם, בעלי החשבון ממשיכים לקבל אותם" on={on}
        onChange={async (nv) => {
          if (busy) return;
          setBusy(true); setOn(nv);
          try { await teamApi.setNotify(owner, nv); toast(nv ? 'תקבלו את המיילים של החשבון' : 'המיילים של החשבון לא יגיעו אליכם'); }
          catch (e) { setOn(!nv); toast(e instanceof TeamApiError ? e.message : 'השמירה נכשלה. נסו שוב.'); }
          finally { setBusy(false); }
        }} />
    </section>
  );
}

function Settings_() {
  const ctx = useV4();
  const { member, settingsScreen, large, setLarge, toOld, go } = ctx;
  const toast = useToast();
  // the link at the bottom of every email (PREFS_PAGE_URL: ?area=settings&emails=1) opens the switches
  const [emails, setEmails] = useState(() => { try { return new URLSearchParams(window.location.search).get('emails') === '1'; } catch { return false; } });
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
        {!member && ep.items && (
          <ul className="v4-card v4-rows"><Row id="more.emails" icon={BellRing} onClick={() => setEmails(true)} desc={ctx.me?.monthlyDigest ? `סיכום חודשי, ${row('more.emails').desc}` : undefined} /></ul>
        )}
        <div className="v4-legacy">{settingsScreen}</div>
        {/* README part 177: receipts are not in the product yet, and the login email is auth: both say "בקרוב", honestly */}
        {!member && (
          <Rows label="עוד בהגדרות">
            <Row id="more.receipts" icon={Receipt} disabled pill={{ tone: 'info', text: 'בקרוב' }} />
            <Row id="more.loginemail" icon={AtSign} disabled pill={{ tone: 'info', text: 'בקרוב' }} />
          </Rows>
        )}
        {/* README part 179: deleting the account is not a main-list action; it keeps its own confirmation dialog */}
        {!member && ctx.deleteAccount && <MoreOptions><div className="v4-legacy">{ctx.deleteAccount}</div></MoreOptions>}
      </div>
      <Sheet open={emails && !!ep.items} title={row('more.emails').label} onClose={() => setEmails(false)}>
        <p className="v4-lead">בחרו אילו מיילים יגיעו אליכם. הכנת התשובות והפוסטים ממשיכה גם בלי מיילים.</p>
        {ep.items && (
          <>
            <Switch label="בלי מיילים בכלל" desc="מכבה את כל המיילים שלמטה. הודעות על החשבון עצמו ימשיכו להגיע" on={allEmailsOff(ep.items)}
              onChange={async (off) => { const e = await ep.setAll(!off); toast(e ?? (off ? 'כל המיילים כבויים' : 'כל המיילים פועלים')); }} />
            <div role="group" aria-label="המיילים לפי סוג">
              {ep.items.filter((i) => i.available).map((i) => (
                <Switch key={i.type} label={i.label} on={i.on} onChange={async (nv) => { const e = await ep.save(i.type, nv); toast(e ?? 'נשמר'); }} />
              ))}
            </div>
          </>
        )}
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
  if (route.screen === 'automation' && seo) return <Automation seo={seo} />;
  if (route.screen === 'activity' && seo) {
    const n = seo.auto.numbers;
    return (
      <Screen title={row('more.activity').label} sub={row('more.activity').desc} {...back}>
        <div className="dv2 dv3 dv4 v4-legacy v4-stack" data-row="more.activity">
          {seo.auto.automation.status === 'ok' && seo.auto.automation.data.pausedAt && (
            <p className="v4-card v4-pad" role="status">{pauseLine(seo.auto.automation.data.pausedAt)} <a href="?area=automation" onClick={(e) => { e.preventDefault(); go({ tab: 'more', screen: 'automation' }); }}>החזרת Pagey לעבודה</a></p>
          )}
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
          {member ? (
            <>
              <p className="v4-lead">את מי שמנהל את החשבון קובעים בעלי החשבון.</p>
              <MemberNotify />
            </>
          ) : <TeamAccessCard />}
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
          {/* GX-23 (README part 175): the feedback form is open to both products */}
          <div className="v4-card v4-pad v4-feedback"><SecH>שליחת הערה לצוות</SecH><FeedbackBox page={`v4:${route.tab}`} /></div>
          <p className="v4-sub"><a href="/terms">תנאי שימוש</a> · <a href="/privacy">מדיניות פרטיות</a> · <a href="/accessibility">הצהרת נגישות</a></p>
        </div>
      </Screen>
    );
  }

  // the one definition of "new" (leads.ts), the same as the home and the inquiries screen
  const { week, fresh } = leadCounts(leads);
  const actWeek = seo?.auto.activity.status === 'ok' ? seo.auto.activity.data.filter((a) => Date.now() - new Date(a.createdAt).getTime() < 7 * 864e5).length : null;

  return (
    <div className="v4-more-area v4-narrow">
      <Rows>
        <Row id="more.inquiries" icon={Inbox} onClick={() => go({ tab: 'more', screen: 'inquiries' })}
          desc={leads ? `${week} השבוע${fresh ? ` · ${fresh} חדשות` : ''}` : undefined}
          pill={fresh ? { tone: 'info', text: fresh === 1 ? 'חדשה אחת' : `${fresh} חדשות` } : null} />
        {show('more.automation') && <Row id="more.automation" icon={Bot} onClick={() => go({ tab: 'more', screen: 'automation' })}
          pill={seo?.auto.automation.status === 'ok' && seo.auto.automation.data.pausedAt ? { tone: 'warn', text: 'Pagey מושהה' } : null} />}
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
