import { useEffect, useId, useState, type FormEvent } from 'react';
import { Loader2, Mail, UserMinus, Users } from 'lucide-react';
import { teamApi, TeamApiError, type TeamMember } from '../lib/team';

// "שיתוף גישה" in Settings (README part 154): the owner invites up to 5 people to manage the business
// dashboard and edit the landing pages with them, sees who has access, and removes access at once.

const STATUS: Record<string, { label: string; cls: string }> = {
  active: { label: 'פעיל', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  pending: { label: 'ממתין לאישור', cls: 'bg-amber-50 text-amber-900 border-amber-200' },
  expired: { label: 'ההזמנה פגה', cls: 'bg-slate-100 text-slate-700 border-slate-200' },
};

const fmt = (iso: string | null) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleDateString('he-IL'); } catch { return ''; }
};

export default function TeamAccessCard() {
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [limit, setLimit] = useState(5);
  const [ready, setReady] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const inputId = useId();
  const helpId = useId();

  async function load() {
    setLoadError(false);
    try {
      const r = await teamApi.members();
      setMembers(r.members);
      setLimit(r.limit);
      setReady(r.ready !== false);
    } catch { setLoadError(true); setMembers([]); }
  }
  useEffect(() => { void load(); }, []);

  async function invite(e: FormEvent) {
    e.preventDefault();
    const v = email.trim();
    if (!v) { setMsg({ text: 'הזינו כתובת מייל.', ok: false }); return; }
    setBusy('invite'); setMsg(null);
    try {
      const r = await teamApi.invite(v);
      setEmail('');
      setMsg(r.emailSent
        ? { text: `שלחנו הזמנה ל-${r.member.email}. הגישה תיפתח אחרי שיאשרו אותה.`, ok: true }
        : { text: 'ההזמנה נשמרה, אבל המייל לא נשלח. נסו "שליחה מחדש" בעוד כמה דקות.', ok: false });
      await load();
    } catch (err) {
      setMsg({ text: err instanceof TeamApiError ? err.message : 'משהו השתבש. נסו שוב.', ok: false });
    } finally { setBusy(null); }
  }

  async function resend(m: TeamMember) {
    setBusy(m.id); setMsg(null);
    try {
      const r = await teamApi.invite(m.email);
      setMsg(r.emailSent ? { text: `שלחנו הזמנה חדשה ל-${m.email}.`, ok: true } : { text: 'המייל לא נשלח. נסו שוב בעוד כמה דקות.', ok: false });
      await load();
    } catch (err) {
      setMsg({ text: err instanceof TeamApiError ? err.message : 'משהו השתבש. נסו שוב.', ok: false });
    } finally { setBusy(null); }
  }

  async function revoke(m: TeamMember) {
    if (!window.confirm(`להסיר את הגישה של ${m.email}? הגישה תיחסם מיד.`)) return;
    setBusy(m.id); setMsg(null);
    try {
      await teamApi.revoke(m.id);
      setMsg({ text: `הגישה של ${m.email} הוסרה.`, ok: true });
      await load();
    } catch (err) {
      setMsg({ text: err instanceof TeamApiError ? err.message : 'משהו השתבש. נסו שוב.', ok: false });
    } finally { setBusy(null); }
  }

  const count = members?.length ?? 0;
  const full = count >= limit;

  return (
    <section className="rounded-xl bg-white border border-slate-200 p-5" aria-labelledby="team-access-title">
      <div className="flex items-start gap-3">
        <span className="w-8 h-8 rounded-lg bg-[#2E63F6]/10 flex items-center justify-center flex-shrink-0" aria-hidden>
          <Users size={16} className="text-[#2E63F6]" />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="team-access-title" className="text-sm font-semibold text-slate-900">שיתוף גישה</h2>
          <p className="mt-1 text-sm text-slate-600 leading-relaxed">
            אפשר לתת לעד {limit} אנשים לנהל איתכם את הקידום בגוגל ולערוך את דפי הנחיתה.
            הם לא יראו את החיוב והתשלומים, ולא יוכלו למחוק דפים, לפרסם דפים בתשלום, לנתק את החיבור לגוגל או להזמין אחרים.
          </p>
        </div>
      </div>

      {!ready ? (
        <p className="mt-4 text-sm text-slate-600" role="status">שיתוף הגישה עוד לא זמין בחשבון. נסו שוב מאוחר יותר.</p>
      ) : (
        <>
          <form onSubmit={invite} className="mt-4 flex flex-col gap-2" noValidate>
            <label htmlFor={inputId} className="text-sm font-medium text-slate-800">המייל של מי שתרצו לשתף</label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id={inputId} type="email" dir="ltr" autoComplete="off" inputMode="email"
                value={email} onChange={(e) => setEmail(e.target.value)} disabled={full || busy !== null}
                aria-describedby={helpId} placeholder="name@example.com"
                className="flex-1 min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 text-sm text-slate-900 outline-none focus:border-[#2E63F6] focus:ring-2 focus:ring-[#2E63F6]/20 disabled:bg-slate-50"
              />
              <button type="submit" disabled={full || busy !== null}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#2E63F6] px-5 text-sm font-medium text-white hover:bg-[#1E4FD6] transition disabled:opacity-50">
                {busy === 'invite' ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Mail size={15} aria-hidden />}
                שליחת הזמנה
              </button>
            </div>
            <p id={helpId} className="text-xs text-slate-600">
              {full
                ? `הגעתם ל-${limit} אנשים. כדי להזמין מישהו אחר, הסירו קודם גישה של מישהו מהרשימה.`
                : 'נשלח מייל עם קישור לאישור, בתוקף ל-7 ימים. צריך להיכנס עם אותה כתובת מייל.'}
            </p>
          </form>

          {msg && (
            <p role={msg.ok ? 'status' : 'alert'} className={`mt-3 rounded-lg border px-3 py-2 text-sm ${msg.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-red-200 bg-red-50 text-red-700'}`}>
              {msg.text}
            </p>
          )}

          <div className="mt-5">
            <h3 className="text-sm font-semibold text-slate-900">
              מי יכול לנהל איתכם <span className="font-normal text-slate-600">({count} מתוך {limit})</span>
            </h3>
            {members === null ? (
              <p className="mt-2 text-sm text-slate-600" role="status" aria-busy="true">טוענים…</p>
            ) : loadError ? (
              <p className="mt-2 text-sm text-red-700" role="alert">לא הצלחנו לטעון את הרשימה. <button type="button" className="underline underline-offset-4 min-h-[44px]" onClick={() => void load()}>נסו שוב</button></p>
            ) : count === 0 ? (
              <p className="mt-2 text-sm text-slate-600">עוד לא שיתפתם גישה עם אף אחד.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-100 rounded-lg border border-slate-200">
                {members.map((m) => {
                  const st = STATUS[m.status === 'pending' && m.expired ? 'expired' : m.status];
                  return (
                    <li key={m.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900" dir="ltr" style={{ textAlign: 'right' }}>{m.email}</p>
                        <p className="text-xs text-slate-600">
                          {m.status === 'active' ? `הרשאת עריכה · מאז ${fmt(m.acceptedAt)}` : `הוזמנו ב-${fmt(m.invitedAt)}`}
                        </p>
                      </div>
                      <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${st.cls}`}>{st.label}</span>
                      <div className="flex items-center gap-1">
                        {m.status === 'pending' && (
                          <button type="button" onClick={() => void resend(m)} disabled={busy !== null}
                            className="min-h-[44px] rounded-lg px-3 text-sm font-medium text-[#1E4FD6] hover:bg-slate-50 disabled:opacity-50">
                            שליחה מחדש
                          </button>
                        )}
                        <button type="button" onClick={() => void revoke(m)} disabled={busy !== null}
                          aria-label={`הסרת גישה של ${m.email}`}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-50">
                          {busy === m.id ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <UserMinus size={14} aria-hidden />}
                          הסרת גישה
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
