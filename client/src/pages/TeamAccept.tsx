import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { CheckCircle, Loader2, Users } from 'lucide-react';
import { LandoMark } from '../components/Lando';
import { useAuth } from '../context/AuthContext';
import { setActingAccount } from '../lib/actingAccount';
import { accountLabel, forgetInviteToken, recallInviteToken, rememberInviteToken, teamApi, TeamApiError, type InviteInfo } from '../lib/team';

// /team/accept?token=... (README part 154): the link in the invite email. The invitee signs in or signs up with
// the invited email, sees who invited them, and accepts. The token is kept in this browser through sign-in
// (the login page returns to a plain path), and forgotten once used.

type State =
  | { kind: 'loading' }
  | { kind: 'signin' }
  | { kind: 'ready'; info: InviteInfo }
  | { kind: 'accepting'; info: InviteInfo }
  | { kind: 'done'; info: InviteInfo }
  | { kind: 'error'; text: string; mismatch?: string };

function tokenFromUrl(): string | null {
  try {
    const t = new URLSearchParams(window.location.search).get('token');
    return t && /^[A-Za-z0-9_-]{43}$/.test(t) ? t : null;
  } catch { return null; }
}

export default function TeamAccept() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  const [token] = useState<string | null>(() => {
    const t = tokenFromUrl();
    if (t) { rememberInviteToken(t); return t; }
    return recallInviteToken();
  });
  const [state, setState] = useState<State>({ kind: 'loading' });

  // The token stays out of the address bar (and out of anything that reads it later).
  useEffect(() => {
    if (tokenFromUrl()) window.history.replaceState(null, '', '/team/accept');
  }, []);

  useEffect(() => {
    if (loading) return;
    if (!token) { setState({ kind: 'error', text: 'לא מצאנו הזמנה בקישור. פתחו שוב את הקישור מהמייל.' }); return; }
    if (!user) { setState({ kind: 'signin' }); return; }
    let alive = true;
    teamApi.preview(token)
      .then((info) => { if (alive) setState({ kind: 'ready', info }); })
      .catch((e) => {
        if (!alive) return;
        if (e instanceof TeamApiError && e.code !== 'email_mismatch') forgetInviteToken();
        setState({ kind: 'error', text: e instanceof TeamApiError ? e.message : 'משהו השתבש. נסו שוב.', mismatch: e instanceof TeamApiError ? e.invitedEmail : undefined });
      });
    return () => { alive = false; };
  }, [loading, user, token]);

  async function accept(info: InviteInfo) {
    if (!token) return;
    setState({ kind: 'accepting', info });
    try {
      const done = await teamApi.accept(token);
      forgetInviteToken();
      setActingAccount(done.ownerEmail);
      setState({ kind: 'done', info: done });
    } catch (e) {
      setState({ kind: 'error', text: e instanceof TeamApiError ? e.message : 'משהו השתבש. נסו שוב.', mismatch: e instanceof TeamApiError ? e.invitedEmail : undefined });
    }
  }

  async function switchUser() {
    await logout();
    navigate('/login?next=/team/accept');
  }

  const card = 'w-full max-w-md rounded-2xl bg-white border border-slate-200 shadow-sm p-6 sm:p-8 flex flex-col gap-4';
  const primary = 'inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#2E63F6] px-5 text-base font-semibold text-white hover:bg-[#1E4FD6] transition disabled:opacity-60';
  const secondary = 'inline-flex min-h-[48px] w-full items-center justify-center rounded-xl border border-slate-300 bg-white px-5 text-base font-medium text-slate-800 hover:bg-slate-50 transition';

  return (
    <div className="min-h-screen bg-[#EEF1FB] flex flex-col items-center px-4 py-10 sm:py-16" dir="rtl">
      <Link to="/" className="mb-8 inline-flex items-center gap-2 text-[#0E2148]" aria-label="Pagey, לעמוד הבית">
        <LandoMark size={32} /><span className="text-2xl font-extrabold tracking-tight">Pagey</span>
      </Link>
      <main className={card} aria-live="polite">
        <span className="w-12 h-12 rounded-xl bg-[#2E63F6]/10 flex items-center justify-center" aria-hidden>
          {state.kind === 'done' ? <CheckCircle size={24} className="text-emerald-600" /> : <Users size={24} className="text-[#2E63F6]" />}
        </span>

        {state.kind === 'loading' && (
          <p className="flex items-center gap-2 text-slate-700" role="status"><Loader2 size={18} className="animate-spin" aria-hidden /> בודקים את ההזמנה…</p>
        )}

        {state.kind === 'signin' && (
          <>
            <h1 className="text-2xl font-extrabold text-slate-900">הוזמנתם לנהל עסק <span className="whitespace-nowrap">ב-Pagey</span></h1>
            <p className="text-slate-700 leading-relaxed">
              כדי לאשר את ההזמנה, היכנסו או הירשמו עם <strong>כתובת המייל שאליה נשלחה ההזמנה</strong>. אחרי הכניסה תחזרו לכאן.
            </p>
            <Link to="/login?next=/team/accept" className={primary}>כניסה</Link>
            <Link to="/login?next=/team/accept&mode=signup" className={secondary}>הרשמה</Link>
          </>
        )}

        {(state.kind === 'ready' || state.kind === 'accepting') && (
          <>
            <h1 className="text-2xl font-extrabold text-slate-900">הוזמנתם לנהל את {state.info.business || 'העסק'}</h1>
            <p className="text-slate-700 leading-relaxed">
              <span dir="ltr">{state.info.ownerEmail}</span> מזמינים אתכם לנהל את <strong>{accountLabel(state.info)}</strong>:
            </p>
            <ul className="flex flex-col gap-1.5 text-slate-700 text-sm leading-relaxed list-disc pr-5">
              <li>לנהל את הקידום בגוגל: פרטי העסק, פוסטים, ביקורות ומה מתפרסם לבד.</li>
              <li>לערוך את דפי הנחיתה.</li>
              <li>בלי גישה לחיוב ולתשלומים, בלי מחיקת דפים ובלי ניתוק החיבור לגוגל.</li>
            </ul>
            <p className="text-sm text-slate-600">אתם מחוברים בתור <span dir="ltr">{user?.email}</span>.</p>
            <button type="button" className={primary} disabled={state.kind === 'accepting'} onClick={() => void accept(state.info)}>
              {state.kind === 'accepting' && <Loader2 size={18} className="animate-spin" aria-hidden />}
              אישור ההזמנה
            </button>
            <Link to="/dashboard" className={secondary}>לא עכשיו</Link>
          </>
        )}

        {state.kind === 'done' && (
          <>
            <h1 className="text-2xl font-extrabold text-slate-900">יש לכם גישה</h1>
            <p className="text-slate-700 leading-relaxed">
              מעכשיו אפשר לנהל את <strong>{accountLabel(state.info)}</strong>. בדשבורד, בחלק העליון, בוחרים איזה חשבון מוצג: החשבון שלכם או החשבון המשותף.
            </p>
            <button type="button" className={primary} onClick={() => window.location.assign('/dashboard')}>לדשבורד</button>
          </>
        )}

        {state.kind === 'error' && (
          <>
            <h1 className="text-2xl font-extrabold text-slate-900">לא הצלחנו לאשר את ההזמנה</h1>
            <p className="text-slate-700 leading-relaxed" role="alert">{state.text}</p>
            {state.mismatch && (
              <>
                <p className="text-sm text-slate-600">
                  ההזמנה נשלחה ל-<span dir="ltr">{state.mismatch}</span>, ואתם מחוברים בתור <span dir="ltr">{user?.email}</span>.
                </p>
                <button type="button" className={primary} onClick={() => void switchUser()}>כניסה עם כתובת אחרת</button>
              </>
            )}
            <Link to="/dashboard" className={secondary}>לדשבורד</Link>
          </>
        )}
      </main>
    </div>
  );
}
