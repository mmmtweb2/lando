// Admin "התראות" (README part 161): the last 50 failure alerts sent to the owner (one per customer and kind
// per 24 hours). Read-only.
import { Card, State } from './adminUi';
import { useAdminData, type Fetcher } from './adminData';

interface AlertRow { kind: string; customer: string; summary: string; detail: string | null; emailed: boolean; created_at: string }
interface Alerts { alerts: AlertRow[]; notMigrated: boolean }

const TONE: Record<string, string> = {
  payment_failed: 'bg-red-50 text-red-700', payment_mismatch: 'bg-red-50 text-red-700', renewal_failed: 'bg-red-50 text-red-700',
  google_disconnected: 'bg-amber-50 text-amber-800', post_failed: 'bg-amber-50 text-amber-800', review_reply_failed: 'bg-amber-50 text-amber-800',
  page_publish_failed: 'bg-amber-50 text-amber-800', server_errors: 'bg-slate-800 text-white', ai_key_failed: 'bg-red-100 text-red-800',
};
const when = (iso: string) => new Date(iso).toLocaleString('he-IL', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });

export default function AlertsTab({ adminFetch }: { adminFetch: Fetcher }) {
  const { data, error, loading, reload } = useAdminData<Alerts>(adminFetch, '/api/admin/alerts');
  if (!data) return <State loading={loading} error={error} retry={reload} />;
  return (
    <Card title="התראות על תקלות אצל לקוחות" sub="50 האחרונות. על כל לקוח וסוג תקלה נשלח מייל אחד לכל היותר ב-24 שעות."
      right={<button type="button" onClick={reload} className="text-xs text-[#2E63F6] underline whitespace-nowrap">רענון</button>}>
      {data.notMigrated && (
        <p className="mx-5 mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">מיגרציה 059 עוד לא רצה: מוצגות רק ההתראות מאז שהשרת עלה, וההגבלה ל-24 שעות נשמרת רק בזיכרון.</p>
      )}
      {data.alerts.length === 0 ? <p className="px-5 py-6 text-sm text-slate-400">אין התראות. הכול עובד.</p> : (
        <ul className="divide-y divide-slate-50">
          {data.alerts.map((a, i) => (
            <li key={`${a.created_at}-${i}`} className="px-5 py-3 flex flex-col gap-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className={`text-xs font-medium rounded-full px-2 py-0.5 ${TONE[a.kind] ?? 'bg-slate-100 text-slate-700'}`}>{a.summary}</span>
                <span className="text-sm text-slate-700 min-w-0 truncate" dir="ltr">{a.customer === 'system' ? 'כללי' : a.customer}</span>
                <span className="ms-auto text-xs text-slate-400 tabular-nums whitespace-nowrap">{when(a.created_at)}</span>
              </div>
              {a.detail && <p className="text-xs text-slate-500" dir="rtl">{a.detail}</p>}
              <p className="text-[11px] text-slate-400">{a.emailed ? 'נשלח במייל' : 'נרשם בלבד (מייל לא הוגדר או כבוי)'}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
