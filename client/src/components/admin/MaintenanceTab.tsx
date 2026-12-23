import { useState, type ReactNode } from 'react';
import { Card } from './adminUi';
import type { Fetcher } from './adminData';

// "כלי תחזוקה" (README part 185): the one-off admin maintenance endpoints, as buttons instead of DevTools.
// Every tool runs a dry run first ("בדיקה"), shows what it would change, and only then enables the real run,
// which is sent with exactly the same parameters as the dry run that was shown.

type Json = Record<string, unknown>;

interface Tool<R> {
  id: string;
  title: string;
  explain: string;
  path: string;
  maxLimit: number;
  /** Supports afterId paging (the response carries lastId). */
  paging?: boolean;
  /** Has an optional businessId filter. */
  businessId?: boolean;
  /** How many items the real run would change, from the dry run. */
  pending(r: R): number;
  counts(r: R): { label: string; value: number; tone?: 'good' | 'warn' | 'bad' }[];
  note?(r: R): string | null;
  table(r: R): ReactNode;
  confirm(n: number): string;
  /** For paging: the last id of this page, and how many rows it had. */
  page?(r: R): { lastId: string | null; rows: number };
}

// ── Response shapes (see the controllers) ─────────────────────────────────────

type SkipReason = 'other_location' | 'team_voice' | 'no_pattern' | 'no_live_reply' | 'edited';
interface SigResult {
  dryRun: boolean; accounts: number; checked: number; toFix: number; fixed: number; failed: number; stoppedOn429: boolean;
  skipped: Record<SkipReason, number>; notConnected: number;
  items: { id: string; email: string; action: 'fix' | 'skip'; reason?: SkipReason; before: string; after?: string; result?: 'fixed' | 'failed' }[];
}
interface LogoResult {
  dryRun: boolean; checked: number; trimmed: number; wouldTrim: number; noMargin: number; unreadable: number; failed: number; lastId: string | null;
  rows: { id: string; slug: string | null; result: 'trimmed' | 'would_trim' | 'no_margin' | 'unreadable' | 'failed'; before?: [number, number]; after?: [number, number] }[];
}
interface BackfillResult {
  dryRun: boolean; checked: number; created: number; hasBusiness: number; noPlaceId: number; notConnected: number; failed: number;
  rows: { email: string; result: 'created' | 'has_business' | 'no_place_id' | 'not_connected' | 'failed' }[];
}

const SKIP_HE: Record<SkipReason, string> = {
  other_location: 'מיקום אחר מהמחובר', team_voice: 'העסק חותם כצוות', no_pattern: 'אין חתימת "צוות" בסוף',
  no_live_reply: 'אין תשובה בגוגל כרגע', edited: 'הבעלים ערכו בגוגל',
};
const size = (s?: [number, number]) => (s ? `${s[0]}×${s[1]}` : '—');

const Th = ({ children }: { children: ReactNode }) => <th className="px-4 py-2 text-right font-medium">{children}</th>;
function Pill({ tone, children }: { tone: 'good' | 'warn' | 'bad' | 'muted'; children: ReactNode }) {
  const cls = { good: 'bg-emerald-50 text-emerald-800', warn: 'bg-amber-50 text-amber-800', bad: 'bg-red-50 text-red-700', muted: 'bg-slate-100 text-slate-600' }[tone];
  return <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${cls}`}>{children}</span>;
}
function Table({ head, children, empty }: { head: string[]; children: ReactNode[]; empty: string }) {
  if (children.length === 0) return <p className="px-5 py-4 text-sm text-slate-400">{empty}</p>;
  return (
    <div className="max-h-[480px] overflow-auto border-t border-slate-100">
      <table className="min-w-full text-sm">
        <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500"><tr>{head.map((h) => <Th key={h}>{h}</Th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{children}</tbody>
      </table>
    </div>
  );
}

// ── The tools ─────────────────────────────────────────────────────────────────

const SIGNATURES: Tool<SigResult> = {
  id: 'signatures', path: '/api/admin/reviews/fix-signatures', maxLimit: 500, businessId: true,
  title: 'תיקון חתימות בתשובות לביקורות',
  explain: 'תשובות שפרסמנו בגוגל וחתומות "צוות <שם העסק>" אצל עסק של אדם אחד מקבלות את החתימה האישית שלו. תשובה שהבעלים ערכו לא נוגעים בה.',
  pending: (r) => r.toFix,
  counts: (r) => [
    { label: 'חשבונות', value: r.accounts },
    { label: 'תשובות שנבדקו', value: r.checked },
    r.dryRun ? { label: 'יתוקנו', value: r.toFix, tone: 'warn' } : { label: 'תוקנו', value: r.fixed, tone: 'good' },
    { label: 'לא משתנות', value: Object.values(r.skipped).reduce((a, b) => a + b, 0) },
    { label: 'חיבור לגוגל לא עובד', value: r.notConnected, tone: r.notConnected ? 'warn' : undefined },
    { label: 'נכשלו', value: r.failed, tone: r.failed ? 'bad' : undefined },
  ],
  note: (r) => (r.stoppedOn429 ? 'גוגל ביקש להאט (429), אז עצרנו באמצע. אפשר להריץ שוב בעוד כמה דקות: מה שכבר תוקן לא ייגע שוב.' : null),
  table: (r) => {
    const items = [...r.items].sort((a, b) => (a.action === b.action ? 0 : a.action === 'fix' ? -1 : 1));
    return (
      <Table head={['חשבון', 'מה יקרה', 'לפני', 'אחרי']} empty="לא נמצאו תשובות עם חתימת צוות.">
        {items.map((it) => (
          <tr key={it.id} className={`align-top ${it.action === 'skip' ? 'text-slate-400' : ''}`}>
            <td className="px-4 py-2 text-xs" dir="ltr">{it.email}</td>
            <td className="px-4 py-2">
              {it.action === 'skip' ? <Pill tone="muted">לא משתנה: {SKIP_HE[it.reason!] ?? it.reason}</Pill>
                : it.result === 'fixed' ? <Pill tone="good">תוקן</Pill>
                : it.result === 'failed' ? <Pill tone="bad">נכשל</Pill>
                : <Pill tone="warn">יתוקן</Pill>}
            </td>
            <td className="min-w-[220px] max-w-[360px] whitespace-pre-wrap break-words px-4 py-2">{it.before}</td>
            <td className="min-w-[220px] max-w-[360px] whitespace-pre-wrap break-words px-4 py-2">{it.action === 'fix' ? <span className="text-slate-900">{it.after}</span> : '—'}</td>
          </tr>
        ))}
      </Table>
    );
  },
  confirm: (n) => `${n} תשובות לביקורות יתעדכנו בגוגל עכשיו: החתימה "צוות <שם העסק>" תוחלף בחתימה של בעל העסק. לקוחות יראו את התשובה המעודכנת מיד.`,
};

const LOGOS: Tool<LogoResult> = {
  id: 'logos', path: '/api/admin/logos/trim', maxLimit: 200, paging: true,
  title: 'חיתוך מסגרת מלוגואים קיימים',
  explain: 'לוגואים שהועלו לפני שההעלאה חתכה שוליים ריקים: חותכים את המסגרת כדי שהלוגו ייראה בגודל הנכון בדף. הקובץ הישן נשאר באחסון.',
  pending: (r) => r.wouldTrim,
  counts: (r) => [
    { label: 'דפים שנבדקו', value: r.checked },
    r.dryRun ? { label: 'ייחתכו', value: r.wouldTrim, tone: 'warn' } : { label: 'נחתכו', value: r.trimmed, tone: 'good' },
    { label: 'בלי מסגרת', value: r.noMargin },
    { label: 'לא נקראו', value: r.unreadable, tone: r.unreadable ? 'warn' : undefined },
    { label: 'נכשלו', value: r.failed, tone: r.failed ? 'bad' : undefined },
  ],
  table: (r) => (
    <Table head={['דף', 'מה יקרה', 'גודל עכשיו', 'גודל אחרי']} empty="אין בעמוד הזה דפים עם לוגו.">
      {r.rows.map((x) => (
        <tr key={x.id} className={x.result === 'no_margin' ? 'text-slate-400' : ''}>
          <td className="px-4 py-2" dir="ltr">{x.slug ? <a href={`/p/${x.slug}`} target="_blank" rel="noopener noreferrer" className="text-[#2E63F6] hover:underline">{x.slug}</a> : x.id.slice(0, 8)}</td>
          <td className="px-4 py-2">
            {x.result === 'would_trim' ? <Pill tone="warn">ייחתך</Pill> : x.result === 'trimmed' ? <Pill tone="good">נחתך</Pill>
              : x.result === 'no_margin' ? <Pill tone="muted">אין מסגרת, לא משתנה</Pill> : x.result === 'unreadable' ? <Pill tone="warn">לא הצלחנו לקרוא את הקובץ</Pill>
              : <Pill tone="bad">נכשל</Pill>}
          </td>
          <td className="px-4 py-2 tabular-nums" dir="ltr">{size(x.before)}</td>
          <td className="px-4 py-2 tabular-nums" dir="ltr">{x.after ? size(x.after) : '—'}</td>
        </tr>
      ))}
    </Table>
  ),
  confirm: (n) => `${n} לוגואים בדפים שבעמוד הזה יוחלפו בגרסה חתוכה, והדפים יציגו אותה מיד. הקובץ הישן נשאר באחסון, אבל אין כפתור שמחזיר אותו.`,
  page: (r) => ({ lastId: r.lastId, rows: r.checked }),
};

const BACKFILL_HE: Record<BackfillResult['rows'][number]['result'], [string, 'good' | 'warn' | 'bad' | 'muted']> = {
  created: ['', 'warn'], has_business: ['יש כבר עסק, לא משתנה', 'muted'], no_place_id: ['למיקום בגוגל אין מזהה', 'warn'],
  not_connected: ['החיבור לגוגל לא עובד', 'warn'], failed: ['נכשל', 'bad'],
};
const BACKFILL: Tool<BackfillResult> = {
  id: 'backfill', path: '/api/admin/seo/backfill-businesses', maxLimit: 200,
  title: 'השלמת רשומות עסקים',
  explain: 'מנויים שחיברו את גוגל אבל אין להם עסק שמור, ולכן חסרים להם כלי הביקורות: יוצרים להם את העסק מהמיקום המחובר בגוגל.',
  pending: (r) => r.created,
  counts: (r) => [
    { label: 'חשבונות שנבדקו', value: r.checked },
    { label: r.dryRun ? 'ייווצר עסק' : 'נוצר עסק', value: r.created, tone: r.dryRun ? 'warn' : 'good' },
    { label: 'יש כבר עסק', value: r.hasBusiness },
    { label: 'חיבור לא עובד', value: r.notConnected, tone: r.notConnected ? 'warn' : undefined },
    { label: 'בלי מזהה מקום', value: r.noPlaceId, tone: r.noPlaceId ? 'warn' : undefined },
    { label: 'נכשלו', value: r.failed, tone: r.failed ? 'bad' : undefined },
  ],
  table: (r) => (
    <Table head={['חשבון', 'מה יקרה']} empty="אין מנויים מחוברים שצריך לבדוק.">
      {r.rows.map((x) => {
        const [label, tone] = BACKFILL_HE[x.result];
        return (
          <tr key={x.email} className={x.result === 'has_business' ? 'text-slate-400' : ''}>
            <td className="px-4 py-2 text-xs" dir="ltr">{x.email}</td>
            <td className="px-4 py-2"><Pill tone={tone}>{x.result === 'created' ? (r.dryRun ? 'ייווצר עסק' : 'נוצר עסק') : label}</Pill></td>
          </tr>
        );
      })}
    </Table>
  ),
  confirm: (n) => `ייווצרו ${n} רשומות עסק חדשות, אחת לכל מנוי ברשימה, מהמיקום שהוא חיבר בגוגל. אין מחיקה אוטומטית של רשומה שנוצרה.`,
};

// ── Errors ────────────────────────────────────────────────────────────────────

function friendlyError(status: number, body: Json, real: boolean): string {
  if (status === 409) return 'עכשיו לילה, שבת או חג, ובזמנים האלה לא מפרסמים בגוגל. הבדיקה עובדת גם עכשיו, ואת הביצוע אפשר להריץ אחר כך.';
  if (status === 429) return typeof body.error === 'string' ? body.error : 'יותר מדי בקשות. נסו שוב בעוד דקה.';
  if (status === 400) return typeof body.error === 'string' ? body.error : 'אחד הפרטים לא תקין.';
  if (status === 401 || status === 403) return 'אין הרשאה. ייתכן שצריך להתחבר מחדש או להזין שוב את סיסמת הניהול.';
  if (status >= 500) return real ? 'משהו השתבש בשרת באמצע הביצוע. ייתכן שחלק מהשינויים כבר נשמרו: כדאי להריץ בדיקה שוב ולראות מה נשאר.' : 'משהו השתבש בשרת. שום דבר לא השתנה. נסו שוב בעוד רגע.';
  return 'הבקשה נכשלה.';
}

// ── One card ──────────────────────────────────────────────────────────────────

const btn = 'min-h-[48px] rounded-xl px-5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40';
const Spinner = () => (
  <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
    <path d="M12 2v4M12 18v4M4.93 4.93l2.83 2.83M16.24 16.24l2.83 2.83M2 12h4M18 12h4M4.93 19.07l2.83-2.83M16.24 7.76l2.83-2.83" />
  </svg>
);

function ToolCard<R extends { dryRun: boolean }>({ tool, adminFetch }: { tool: Tool<R>; adminFetch: Fetcher }) {
  const [limit, setLimit] = useState(50);
  const [businessId, setBusinessId] = useState('');
  const [busy, setBusy] = useState<'dry' | 'more' | 'real' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<R | null>(null);
  /** The exact body of the dry run on screen; the real run repeats it with dryRun: false. */
  const [lastBody, setLastBody] = useState<Json | null>(null);
  const [pageNo, setPageNo] = useState(1);
  const [confirming, setConfirming] = useState(false);

  const reset = () => { setResult(null); setLastBody(null); setError(null); setPageNo(1); };

  async function post(body: Json, real: boolean): Promise<R | null> {
    try {
      const r = await adminFetch(tool.path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const b = await r.json().catch(() => ({})) as Json;
      if (!r.ok) { setError(friendlyError(r.status, b, real)); return null; }
      return b as unknown as R;
    } catch {
      setError(real ? 'אין חיבור לשרת. ייתכן שחלק מהשינויים נשמרו: כדאי להריץ בדיקה שוב.' : 'אין חיבור לשרת. בדקו את האינטרנט ונסו שוב.');
      return null;
    }
  }

  async function dryRun(afterId: string | null) {
    const id = businessId.trim();
    if (tool.businessId && id && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) { setError('מזהה העסק לא נראה תקין (צריך להיות UUID).'); return; }
    const body: Json = { dryRun: true, limit };
    if (tool.businessId && id) body.businessId = id;
    if (tool.paging && afterId) body.afterId = afterId;
    setBusy(afterId ? 'more' : 'dry'); setError(null);
    const r = await post(body, false);
    setBusy(null);
    if (r) { setResult(r); setLastBody(body); setPageNo(afterId ? pageNo + 1 : 1); }
  }

  async function runReal() {
    if (!lastBody) return;
    setConfirming(false); setBusy('real'); setError(null);
    const r = await post({ ...lastBody, dryRun: false }, true);
    setBusy(null);
    if (r) setResult(r); // a real result: the confirm stays off until a new dry run
  }

  const n = result && result.dryRun ? tool.pending(result) : 0;
  const pg = result && tool.page ? tool.page(result) : null;
  const hasMore = !!(pg && pg.lastId && pg.rows >= limit);
  const note = result && tool.note ? tool.note(result) : null;
  const limits = [50, 100, 200, 500].filter((x) => x <= tool.maxLimit);

  return (
    <Card title={tool.title} sub={tool.explain}>
      <div className="flex flex-col gap-4 px-5 py-4">
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-xs text-slate-500">
            כמה בכל פעם
            <select value={limit} disabled={!!busy} onChange={(e) => { setLimit(Number(e.target.value)); reset(); }}
              className="min-h-[48px] rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-800">
              {limits.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </label>
          {tool.businessId && (
            <label className="flex flex-col gap-1 text-xs text-slate-500">
              רק עסק אחד (מזהה, לא חובה)
              <input value={businessId} disabled={!!busy} onChange={(e) => { setBusinessId(e.target.value); reset(); }} dir="ltr" placeholder="כל העסקים"
                className="min-h-[48px] w-[300px] max-w-full rounded-xl border border-slate-200 px-3 text-sm text-slate-800 placeholder:text-right" />
            </label>
          )}
          <button type="button" disabled={!!busy} onClick={() => dryRun(null)}
            className={`${btn} inline-flex items-center gap-2 border border-[#2E63F6] bg-white text-[#2E63F6] hover:bg-[#EEF2FE]`}>
            {busy === 'dry' && <Spinner />}בדיקה (לא משנה כלום)
          </button>
          <button type="button" disabled={!!busy || !result || !result.dryRun || n === 0} onClick={() => setConfirming(true)}
            title={!result ? 'קודם מריצים בדיקה' : undefined}
            className={`${btn} inline-flex items-center gap-2 bg-red-600 text-white hover:bg-red-700`}>
            {busy === 'real' && <Spinner />}לבצע את השינויים ({n})
          </button>
        </div>

        {busy && <p className="text-sm text-slate-500" role="status">{busy === 'real' ? 'מבצעים את השינויים… זה יכול לקחת כמה דקות, לא לסגור את הדף.' : 'בודקים… (קורא מגוגל ומהאחסון, יכול לקחת קצת זמן)'}</p>}
        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">{error}</p>}

        {result && (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-semibold text-slate-700">
              {result.dryRun ? 'תוצאת הבדיקה (עוד לא השתנה כלום)' : 'בוצע. זה מה שהשתנה:'}
              {tool.paging && pageNo > 1 && <span className="font-normal text-slate-500"> · עמוד {pageNo}</span>}
            </p>
            <div className="flex flex-wrap gap-2">
              {tool.counts(result).map((c) => (
                <div key={c.label} className={`min-w-[96px] rounded-xl border px-3 py-2 ${c.tone === 'warn' ? 'border-amber-200 bg-amber-50' : c.tone === 'good' ? 'border-emerald-200 bg-emerald-50' : c.tone === 'bad' ? 'border-red-200 bg-red-50' : 'border-slate-100 bg-slate-50'}`}>
                  <p className="text-xl font-bold text-slate-800 tabular-nums">{c.value}</p>
                  <p className="text-xs text-slate-500">{c.label}</p>
                </div>
              ))}
            </div>
            {note && <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800">{note}</p>}
            {result.dryRun && n === 0 && <p className="text-sm text-emerald-700">אין כאן מה לשנות.</p>}
          </div>
        )}
      </div>
      {result && tool.table(result)}
      {result && tool.paging && hasMore && (
        <div className="border-t border-slate-100 px-5 py-3">
          <button type="button" disabled={!!busy} onClick={() => dryRun(pg!.lastId)}
            className={`${btn} inline-flex items-center gap-2 border border-slate-200 bg-white text-slate-700 hover:bg-slate-50`}>
            {busy === 'more' && <Spinner />}להמשיך לעוד {limit}
          </button>
          <span className="mr-3 text-xs text-slate-500">בודק את הדפים הבאים (בדיקה בלבד). כפתור הביצוע חל רק על העמוד שמוצג.</span>
        </div>
      )}

      {confirming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" dir="rtl" role="dialog" aria-modal="true" aria-labelledby={`confirm-${tool.id}`}>
          <div className="flex w-full max-w-md flex-col gap-4 rounded-2xl bg-white p-6 shadow-2xl">
            <h3 id={`confirm-${tool.id}`} className="font-bold text-slate-800">{tool.title}: לבצע {n} שינויים?</h3>
            <p className="text-sm text-slate-600">{tool.confirm(n)}</p>
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700">אי אפשר לבטל את זה אוטומטית. החזרה רק בעבודה ידנית.</p>
            <p className="text-xs text-slate-500">הביצוע רץ עם אותן הגדרות של הבדיקה. אם משהו השתנה מאז, המספר בפועל יכול להיות קצת שונה.</p>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => setConfirming(false)} className={`${btn} border border-slate-200 text-slate-600 hover:bg-slate-50`}>ביטול</button>
              <button type="button" onClick={runReal} className={`${btn} bg-red-600 text-white hover:bg-red-700`}>כן, לבצע ({n})</button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

export default function MaintenanceTab({ adminFetch }: { adminFetch: Fetcher }) {
  return (
    <div className="flex flex-col gap-6">
      <p className="text-sm text-slate-500">פעולות חד פעמיות לתיקון נתונים ישנים. כל כלי מתחיל בבדיקה שלא משנה כלום ומראה מה יקרה. רק אחרי בדיקה אפשר לבצע.</p>
      <ToolCard tool={SIGNATURES} adminFetch={adminFetch} />
      <ToolCard tool={LOGOS} adminFetch={adminFetch} />
      <ToolCard tool={BACKFILL} adminFetch={adminFetch} />
    </div>
  );
}
