import { useState } from 'react';
import { CheckCheck, PenLine, Send, Sparkles } from 'lucide-react';
import { authFetch } from '../../../lib/api';
import { MEMBER_DENIED, isMemberDenied } from '../../../lib/actingAccount';
import { useV4 } from '../DashboardV4';
import { row } from '../ia';
import { useToast } from '../ui';
import type { SeoData } from '../types';

// "פוסט על מבצע או חדשה" (actions.md 2.3, new; README part 177): the owner writes ONE line about what is new,
// Pagey drafts the post around it (POST /api/seo/posts/promo/draft; the server's post guard keeps only facts:
// a deal, price or date appears only when the owner wrote it), and the owner reads, changes and approves
// (POST /api/seo/posts/promo). Approved, it goes out at the next round, or now with "פרסום הפוסט עכשיו".

export const PROMO_MAX = 120;

export default function PromoPost({ seo }: { seo: SeoData }) {
  const { go } = useV4();
  const toast = useToast();
  const [line, setLine] = useState('');
  const [text, setText] = useState('');
  const [step, setStep] = useState<'line' | 'draft' | 'saved'>('line');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [postId, setPostId] = useState<string | null>(null);
  const gbp = seo.auto.gbp;
  const connected = !!gbp?.connected && !gbp.needsReconnect;
  const paused = seo.auto.automation.status === 'ok' && !!seo.auto.automation.data.pausedAt;

  if (!connected && !seo.preview) {
    return (
      <div className="v4-stack">
        <p className="v4-lead">כדי לפרסם פוסט בכרטיס בגוגל, הכרטיס צריך להיות מחובר.</p>
        <button type="button" className="v4-btn v4-pri" onClick={() => go({ tab: 'google', screen: 'connection' })}>חיבור הכרטיס בגוגל</button>
      </div>
    );
  }

  const call = async <T,>(path: string, body: unknown): Promise<T | null> => {
    setBusy(true); setErr('');
    try {
      const r = await authFetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const b = await r.json().catch(() => ({})) as T & { error?: string };
      if (!r.ok) { setErr(isMemberDenied(r.status, b) ? MEMBER_DENIED : b.error ?? 'משהו השתבש. נסו שוב.'); return null; }
      return b;
    } catch { setErr('משהו השתבש. בדקו את החיבור לאינטרנט ונסו שוב.'); return null; } finally { setBusy(false); }
  };
  const draft = async () => {
    const l = line.trim();
    if (l.length < 4) { setErr('כתבו בשורה מה חדש, למשל: "מבצע: 20% הנחה על ניקוי מזגנים עד סוף החודש".'); return; }
    if (seo.preview) {
      const name = seo.auto.truth.status === 'ok' ? seo.auto.truth.data?.card.name ?? '' : '';
      setText(`חדש אצל ${name}: ${l.replace(/[.\s]+$/, '')}. מוזמנים להתקשר, ונשמח לענות על כל שאלה.`); setStep('draft'); return;
    }
    const b = await call<{ text: string }>('/api/seo/posts/promo/draft', { line: l });
    if (b?.text) { setText(b.text); setStep('draft'); }
  };
  const approve = async () => {
    if (seo.preview) { setStep('saved'); toast('בתצוגה לדוגמה שום דבר לא נשמר.'); return; }
    const b = await call<{ post: { id: string } }>('/api/seo/posts/promo', { text });
    if (b?.post) { setPostId(b.post.id); setStep('saved'); seo.auto.reload(); }
  };
  const now = async () => {
    if (!postId) return;
    setBusy(true);
    const e = await seo.auto.publishPost(postId);
    setBusy(false);
    toast(e ?? 'הפוסט פורסם בכרטיס בגוגל.');
  };

  return (
    <div className="v4-stack" data-row="google.newpost">
      {step === 'line' && (
        <>
          <p className="v4-lead">כתבו בשורה אחת מה חדש: מבצע, שירות חדש, שעות מיוחדות. Pagey ינסח מזה פוסט, ואתם תקראו ותאשרו.</p>
          <label className="v4-field">מה חדש אצלכם?
            <input value={line} maxLength={PROMO_MAX} onChange={(e) => setLine(e.target.value)} aria-describedby="v4-promo-c" placeholder="למשל: 20% הנחה על ניקוי מזגנים עד סוף החודש" />
          </label>
          <p className="v4-s" id="v4-promo-c"><bdi dir="ltr">{line.length}/{PROMO_MAX}</bdi> · {row('google.newpost').help}</p>
          {err && <p className="v4-err" role="alert">{err}</p>}
          <button type="button" className="v4-btn v4-pri" disabled={busy} aria-busy={busy} onClick={() => void draft()}><Sparkles size={20} aria-hidden />{busy ? 'Pagey כותב…' : 'כתיבת הפוסט'}</button>
        </>
      )}
      {step === 'draft' && (
        <>
          <p className="v4-lead">זה הפוסט ש-Pagey כתב. אפשר לשנות כל מילה. הוא לא עולה לגוגל לפני שתאשרו.</p>
          <label className="v4-field">הפוסט
            <textarea value={text} rows={7} maxLength={1500} onChange={(e) => setText(e.target.value)} />
          </label>
          {err && <p className="v4-err" role="alert">{err}</p>}
          <div className="v4-btns">
            <button type="button" className="v4-btn v4-pri" disabled={busy || text.trim().length < 20} onClick={() => void approve()}><CheckCheck size={20} aria-hidden />אישור הפוסט</button>
            <button type="button" className="v4-btn v4-sec" disabled={busy} onClick={() => { setStep('line'); setErr(''); }}><PenLine size={20} aria-hidden />שינוי השורה</button>
          </div>
        </>
      )}
      {step === 'saved' && (
        <>
          <p className="v4-card v4-pad" role="status">
            {paused ? 'הפוסט אושר. Pagey מושהה, אז הוא יתפרסם אחרי שתחזירו אותו לעבודה, או עכשיו בלחיצה.' : 'הפוסט אושר. הוא יתפרסם בכרטיס בגוגל בסבב הבא, תוך כמה שעות.'}
          </p>
          {postId && <button type="button" className="v4-btn v4-sec" disabled={busy} onClick={() => void now()}><Send size={20} aria-hidden />פרסום הפוסט עכשיו</button>}
        </>
      )}
    </div>
  );
}
