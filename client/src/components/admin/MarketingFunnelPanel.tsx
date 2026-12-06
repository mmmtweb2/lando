// Marketing funnel (README part 161): free audit -> sign-up -> Google connected -> paid -> active after 30
// days, for the last 8 weeks, by week and by first-touch source, plus the latest 20 sign-ups.
import { Card, State } from './adminUi';
import { pctText, useAdminData, type Fetcher } from './adminData';

type StepKey = 'audit_started' | 'audit_completed' | 'signed_up' | 'connected' | 'paid' | 'active30';
type Row = Record<StepKey, number> & { key: string };
interface Funnel {
  weeks: string[]; since: string; sourceCaptured: boolean;
  steps: { key: StepKey; label: string; n: number; conv: number | null; note?: string }[];
  byWeek: Row[]; bySource: Row[];
  latest: { email: string; signedUpAt: string; source: string; step: StepKey; stepLabel: string; didAudit: boolean }[];
}

const COLS: { key: StepKey; label: string }[] = [
  { key: 'audit_started', label: 'התחילו בדיקה' }, { key: 'audit_completed', label: 'סיימו בדיקה' }, { key: 'signed_up', label: 'נרשמו' },
  { key: 'connected', label: 'חיברו גוגל' }, { key: 'paid', label: 'שילמו' }, { key: 'active30', label: 'פעילים 30+' },
];
const STEP_TONE: Record<StepKey, string> = {
  audit_started: 'bg-slate-100 text-slate-600', audit_completed: 'bg-slate-100 text-slate-600', signed_up: 'bg-slate-100 text-slate-700',
  connected: 'bg-sky-50 text-sky-700', paid: 'bg-emerald-50 text-emerald-700', active30: 'bg-emerald-600 text-white',
};

const ddmm = (iso: string) => { const [, m, d] = iso.split('-'); return `${Number(d)}.${Number(m)}`; };
const SOURCE_HE: Record<string, string> = { direct: 'ישיר', referral: 'חבר מביא חבר', whatsapp: 'וואטסאפ', facebook: 'פייסבוק', instagram: 'אינסטגרם', google: 'גוגל', prospect: 'פנייה יזומה' };
const sourceText = (s: string) => SOURCE_HE[s] ? `${SOURCE_HE[s]}` : s;

function CountsTable({ rows, first, label }: { rows: Row[]; first: (r: Row) => string; label: string }) {
  if (!rows.length) return <p className="px-5 py-4 text-sm text-slate-400">אין עדיין נתונים.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm min-w-[560px]">
        <thead><tr className="text-xs text-slate-400 text-right">
          <th className="px-5 py-2 font-medium">{label}</th>
          {COLS.map((c) => <th key={c.key} className="px-3 py-2 font-medium whitespace-nowrap">{c.label}</th>)}
          <th className="px-3 py-2 font-medium whitespace-nowrap">נרשם ← שילם</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-50">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="px-5 py-2 text-slate-700 whitespace-nowrap" dir="auto">{first(r)}</td>
              {COLS.map((c) => <td key={c.key} className={`px-3 py-2 tabular-nums ${r[c.key] ? 'text-slate-800' : 'text-slate-300'}`}>{r[c.key]}</td>)}
              <td className="px-3 py-2 text-slate-500 tabular-nums">{r.signed_up ? pctText(Math.round((r.paid / r.signed_up) * 1000) / 10) : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function MarketingFunnelPanel({ adminFetch }: { adminFetch: Fetcher }) {
  const { data, error, loading, reload } = useAdminData<Funnel>(adminFetch, '/api/admin/marketing-funnel');
  if (!data) return <State loading={loading} error={error} retry={reload} />;
  const max = Math.max(1, ...data.steps.map((s) => s.n));
  return (
    <div className="flex flex-col gap-6">
      <Card title="משפך שיווק: מהבדיקה החינמית ועד לקוח פעיל" sub={`8 השבועות האחרונים (מ-${ddmm(data.since)}). האחוז הוא המרה מהשלב הקודם.`}>
        {!data.sourceCaptured && (
          <p className="mx-5 mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">מקור ההרשמה יישמר אחרי שתרוץ מיגרציה 059. עד אז, נרשמים בלי מקור מוצגים כ"לא ידוע".</p>
        )}
        <ol className="px-5 py-4 flex flex-col gap-3.5">
          {data.steps.map((s, i) => (
            <li key={s.key}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="text-slate-700"><span className="text-slate-400 tabular-nums">{i + 1}.</span> {s.label}</span>
                <span className="text-slate-500 whitespace-nowrap"><b className="text-slate-800 tabular-nums">{s.n}</b>{i > 0 && <> · <span className="tabular-nums">{pctText(s.conv)}</span></>}</span>
              </div>
              <div className="mt-1 h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-[#2E63F6]" style={{ width: `${Math.max(s.n ? 2 : 0, Math.round((s.n / max) * 100))}%` }} /></div>
              {s.note && <p className="mt-1 text-xs text-slate-400">{s.note}</p>}
            </li>
          ))}
        </ol>
      </Card>

      <Card title="לפי שבוע" sub="בדיקות: לפי שבוע הבדיקה. שאר השלבים: לפי שבוע ההרשמה (שבוע מתחיל ביום ראשון).">
        <CountsTable rows={data.byWeek} label="שבוע" first={(r) => (r.key === data.weeks[0] ? `${ddmm(r.key)} (השבוע)` : ddmm(r.key))} />
      </Card>

      <Card title="לפי מקור" sub="המקור של הביקור הראשון: utm_source, קישור חבר, האתר שהפנה, או ישיר.">
        <CountsTable rows={data.bySource} label="מקור" first={(r) => sourceText(r.key)} />
      </Card>

      <Card title="20 הנרשמים האחרונים" sub="המייל מוסתר חלקית. השלב הוא הרחוק ביותר שהחשבון הגיע אליו.">
        {data.latest.length === 0 ? <p className="px-5 py-4 text-sm text-slate-400">עוד אין נרשמים.</p> : (
          <ul className="divide-y divide-slate-50">
            {data.latest.map((u) => (
              <li key={`${u.email}-${u.signedUpAt}`} className="px-5 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className="font-medium text-slate-700 min-w-0 truncate" dir="ltr">{u.email}</span>
                <span className="text-xs text-slate-400 tabular-nums">{new Date(u.signedUpAt).toLocaleDateString('he-IL')}</span>
                <span className="text-xs rounded-full bg-slate-50 border border-slate-100 px-2 py-0.5 text-slate-600" dir="auto">{sourceText(u.source)}</span>
                {u.didAudit && <span className="text-xs text-slate-400">עשה בדיקה</span>}
                <span className={`ms-auto text-xs rounded-full px-2 py-0.5 ${STEP_TONE[u.step]}`}>{u.stepLabel}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
