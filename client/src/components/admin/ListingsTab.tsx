import { Fragment, useState } from 'react';
import { Card } from './adminUi';
import { day, useAdminData, type Fetcher } from './adminData';

// "רישום העסק במקומות נוספים" as a service (README part 170): every Google-promotion subscriber × every
// directory. Moshe registers the business by hand with the details shown here and marks the status;
// the owner sees the same status in the dashboard and gets the change reminder for what is נשלח/פעיל.

type Status = 'none' | 'sent' | 'active';
interface Directory { id: string; name: string; url: string; urlToVerify?: boolean }
interface Kit { name: string; address: string; phone: string; phoneIntl: string; website: string; hoursLine: string; hoursDays: string[]; shortDescription: string; categories: string[] }
interface Row {
  email: string; business: string; phone: string; approved: boolean; kit: Kit | null; noticeFields: string[];
  directories: Record<string, { status: Status; listingUrl: string | null; updatedAt: string | null; updatedBy: string | null }>;
}

const STATUS_HE: Record<Status, string> = { none: 'לא נרשם', sent: 'נשלח', active: 'פעיל' };
const STATUS_CLS: Record<Status, string> = { none: 'bg-white text-slate-500', sent: 'bg-amber-50 text-amber-800 border-amber-200', active: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
const NAP_HE: Record<string, string> = { name: 'שם', phone: 'טלפון', address: 'כתובת', hours: 'שעות', website: 'אתר' };

function kitText(k: Kit): string {
  return [
    `שם העסק: ${k.name}`, `כתובת: ${k.address}`, `טלפון: ${k.phone}${k.phoneIntl ? ` (${k.phoneIntl})` : ''}`, `אתר: ${k.website}`,
    `שעות: ${k.hoursLine}`, `תיאור קצר: ${k.shortDescription}`, `תחומים: ${k.categories.join(', ')}`,
  ].join('\n');
}

export default function ListingsTab({ adminFetch }: { adminFetch: Fetcher }) {
  const { data, error, reload } = useAdminData<{ rows: Row[]; directories: Directory[] }>(adminFetch, '/api/admin/seo/listings');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});

  async function save(email: string, directory: string, status: Status, listingUrl: string | null) {
    const key = `${email}|${directory}`;
    setBusy(key); setMsg('');
    try {
      const r = await adminFetch('/api/admin/seo/listings', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, directory, status, listingUrl: listingUrl ?? '' }),
      });
      const b = await r.json().catch(() => ({})) as { error?: string };
      if (!r.ok) setMsg(b.error ?? 'השמירה נכשלה.');
      reload();
    } catch { setMsg('השמירה נכשלה.'); } finally { setBusy(null); }
  }

  const dirs = data?.directories ?? [];
  const rows = data?.rows ?? [];
  const err = error && /מיגרציה/.test(error) ? 'חסרה מיגרציה 062 במסד הנתונים.' : error;
  const doneCount = (r: Row) => dirs.filter((d) => r.directories[d.id]?.status !== 'none').length;

  return (
    <Card title="רישום במקומות נוספים" sub="כל מנויי קידום בגוגל מול כל המקומות. נרשמים ידנית עם הפרטים של העסק, ומסמנים כאן. בעל העסק רואה את אותו מצב בדשבורד.">
      {err && !data ? <p className="px-5 py-4 text-sm text-slate-400">{err}</p> : rows.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-400">{data ? 'אין מנויים פעילים.' : 'טוען…'}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-4 py-2 text-right font-medium">עסק</th>
                {dirs.map((d) => (
                  <th key={d.id} className="px-2 py-2 text-right font-medium whitespace-nowrap">
                    <a href={d.url} target="_blank" rel="noopener noreferrer" className="hover:text-[#2E63F6]">{d.name}</a>
                    {d.urlToVerify && <span title="הקישור עדיין לא אומת" className="text-amber-600"> *</span>}
                  </th>
                ))}
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <Fragment key={r.email}>
                  <tr className="align-top">
                    <td className="px-4 py-2 min-w-[180px]">
                      <p className="font-medium text-slate-800">{r.business || '—'}</p>
                      <p className="text-xs text-slate-500" dir="ltr">{r.email}</p>
                      <p className="text-xs text-slate-500">
                        {doneCount(r)}/{dirs.length}{!r.approved && ' · פרטים לא אושרו'}
                        {r.noticeFields.length > 0 && <span className="text-amber-700"> · השתנו: {r.noticeFields.map((f) => NAP_HE[f] ?? f).join(', ')}</span>}
                      </p>
                    </td>
                    {dirs.map((d) => {
                      const cell = r.directories[d.id] ?? { status: 'none' as Status, listingUrl: null, updatedAt: null, updatedBy: null };
                      return (
                        <td key={d.id} className="px-2 py-2">
                          <select
                            aria-label={`${d.name} – ${r.business || r.email}`} value={cell.status} disabled={busy === `${r.email}|${d.id}`}
                            onChange={(e) => void save(r.email, d.id, e.target.value as Status, cell.listingUrl)}
                            className={`rounded-lg border px-2 py-1 text-xs ${STATUS_CLS[cell.status]}`}
                          >
                            {(Object.keys(STATUS_HE) as Status[]).map((s) => <option key={s} value={s}>{STATUS_HE[s]}</option>)}
                          </select>
                          {cell.updatedAt && <p className="mt-1 text-[11px] text-slate-400">{day(cell.updatedAt)}</p>}
                        </td>
                      );
                    })}
                    <td className="px-2 py-2">
                      <button type="button" onClick={() => setOpen(open === r.email ? null : r.email)} aria-expanded={open === r.email}
                        className="rounded-lg border border-slate-200 px-3 py-1 text-xs text-slate-600">{open === r.email ? 'סגירה' : 'פרטים'}</button>
                    </td>
                  </tr>
                  {open === r.email && (
                    <tr>
                      <td colSpan={dirs.length + 2} className="bg-slate-50 px-4 py-3">
                        {r.kit ? (
                          <div className="flex flex-col gap-3">
                            <pre className="whitespace-pre-wrap rounded-lg bg-white p-3 text-xs text-slate-700 border border-slate-200">{kitText(r.kit)}</pre>
                            <button type="button" onClick={() => void navigator.clipboard?.writeText(kitText(r.kit!)).catch(() => undefined)}
                              className="self-start rounded-lg bg-[#2E63F6] px-3 py-1.5 text-xs font-medium text-white">העתקת כל הפרטים</button>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {dirs.map((d) => {
                                const cell = r.directories[d.id];
                                const k = `${r.email}|${d.id}`;
                                const v = urls[k] ?? cell?.listingUrl ?? '';
                                return (
                                  <label key={d.id} className="flex items-center gap-2 text-xs text-slate-600">
                                    <span className="w-28 shrink-0">{d.name}</span>
                                    <input dir="ltr" value={v} placeholder="https://" onChange={(e) => setUrls({ ...urls, [k]: e.target.value })}
                                      className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1" />
                                    <button type="button" disabled={busy === k || v === (cell?.listingUrl ?? '')}
                                      onClick={() => void save(r.email, d.id, cell?.status === 'none' || !cell ? 'sent' : cell.status, v)}
                                      className="rounded-lg border border-slate-200 px-2 py-1 disabled:opacity-40">שמירה</button>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        ) : <p className="text-xs text-slate-500">עוד לא נקראו פרטי העסק מגוגל.</p>}
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {dirs.some((d) => d.urlToVerify) && <p className="px-5 py-2 text-xs text-slate-400 border-t border-slate-100">* הקישור הוא לעמוד הראשי של האתר ועדיין לא אומת כעמוד ההרשמה (src/config/listingsDirectories.ts).</p>}
      {msg && <p role="alert" className="px-5 py-2 text-sm text-red-600">{msg}</p>}
    </Card>
  );
}
