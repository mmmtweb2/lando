import { useEffect, useId, useState } from 'react';
import { type Formality, type ReplyVoice, MAX_SIGNATURE_LEN, checkSignature, sampleReply } from '../lib/replyVoice';

// "איך לחתום על התשובות" (README part 184): the signature at the end of every reply to a Google review, and
// whether the replies speak as one person or as a team. Nothing chosen = the style Pagey inferred from the
// business (shown as "זיהינו סגנון אישי/רשמי"). Saved by PUT /api/seo/businesses/:id/reply-voice.

type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;
interface View { signature: string | null; voice: ReplyVoice | null; inferred: { voice: ReplyVoice; formality: Formality } | null; name: string; canSave: boolean }

export const VOICE_COPY = {
  title: 'איך לחתום על התשובות',
  lead: 'כך ייחתמו התשובות ש-Pagey כותב לביקורות בגוגל: בשם אדם אחד או בשם צוות, ועם איזה שם בסוף.',
  inferred: (v: View['inferred']) => !v ? '' : v.voice === 'team'
    ? `זיהינו סגנון ${v.formality === 'formal' ? 'רשמי' : 'אישי'} בשם צוות. אפשר לשנות כאן.`
    : `זיהינו סגנון ${v.formality === 'formal' ? 'רשמי' : 'אישי'} בשם אדם אחד, בלי "צוות". אפשר לשנות כאן.`,
  voice: 'בשם מי התשובות',
  auto: 'כמו שזיהינו',
  solo: 'אדם אחד',
  team: 'צוות',
  sig: 'החתימה בסוף התשובה',
  sigHint: 'למשל: סטלה, ד"ר לאה טפירו, צוות המרפאה. השאירו ריק והתשובה תיחתם בשם העסק.',
  preview: 'כך תיראה תשובה לביקורת של 5 כוכבים:',
  save: 'שמירה',
  saving: 'שומרים…',
  saved: 'נשמר. מהתשובה הבאה זו החתימה.',
  failed: 'משהו השתבש. נסו שוב.',
  loadFailed: 'לא הצלחנו לטעון את ההגדרה. נסו שוב מאוחר יותר.',
  notMigrated: 'שמירת החתימה עוד לא הופעלה. בינתיים התשובות נחתמות בשם העסק, בלי "צוות" אם לא זיהינו צוות.',
};

export default function ReplyVoiceEditor({ businessId, fetcher }: { businessId: string; fetcher: Fetcher }) {
  const id = useId();
  const [view, setView] = useState<View | 'loading' | 'error'>('loading');
  const [voice, setVoice] = useState<ReplyVoice | null>(null);
  const [sig, setSig] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    fetcher(`/api/seo/businesses/${encodeURIComponent(businessId)}/reply-voice`)
      .then((r) => { if (!r.ok) throw new Error('load'); return r.json(); })
      .then((b: View) => { if (!live) return; setView(b); setVoice(b.voice); setSig(b.signature ?? ''); })
      .catch(() => { if (live) setView('error'); });
    return () => { live = false; };
  }, [businessId, fetcher]);

  if (view === 'loading') return <p role="status" aria-busy="true" className="text-sm text-slate-500">טוען…</p>;
  if (view === 'error') return <p role="alert" className="text-sm text-amber-800">{VOICE_COPY.loadFailed}</p>;

  const check = checkSignature(sig);
  const settings = { signature: check.ok ? check.value : null, voice, inferredVoice: view.inferred?.voice ?? null, formality: view.inferred?.formality ?? null };
  const preview = sampleReply(view.name, settings);

  async function save() {
    if (!check.ok) { setMsg({ ok: false, text: check.error }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await fetcher(`/api/seo/businesses/${encodeURIComponent(businessId)}/reply-voice`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ signature: check.value, voice }),
      });
      const b = await r.json().catch(() => ({})) as { error?: string; code?: string };
      if (!r.ok) {
        if (b.code === 'voice_not_migrated' && view !== 'loading' && view !== 'error') setView({ ...view, canSave: false });
        setMsg({ ok: false, text: b.error ?? VOICE_COPY.failed }); return;
      }
      setMsg({ ok: true, text: VOICE_COPY.saved });
    } catch { setMsg({ ok: false, text: VOICE_COPY.failed }); } finally { setBusy(false); }
  }

  const opts: [ReplyVoice | null, string][] = [[null, VOICE_COPY.auto], ['solo', VOICE_COPY.solo], ['team', VOICE_COPY.team]];
  return (
    <div className="dv4-msg-editor flex flex-col gap-3" role="group" aria-labelledby={`${id}-t`} data-row="reviews.signature">
      <h5 id={`${id}-t`} className="text-sm font-semibold text-slate-900">{VOICE_COPY.title}</h5>
      <p className="text-xs text-slate-600">{VOICE_COPY.lead}</p>
      {view.inferred && <p className="text-xs text-slate-700" role="note">{VOICE_COPY.inferred(view.inferred)}</p>}
      {!view.canSave && <p role="alert" className="text-xs text-amber-800">{VOICE_COPY.notMigrated}</p>}
      <fieldset className="flex flex-wrap gap-2">
        <legend className="mb-1 text-xs font-medium text-slate-700">{VOICE_COPY.voice}</legend>
        {opts.map(([v, label]) => (
          <label key={label} className="inline-flex min-h-[40px] cursor-pointer items-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 text-sm">
            <input type="radio" name={`${id}-v`} checked={voice === v} onChange={() => { setVoice(v); setMsg(null); }} />
            {label}
          </label>
        ))}
      </fieldset>
      <label htmlFor={`${id}-s`} className="text-xs font-medium text-slate-700">{VOICE_COPY.sig}</label>
      <input id={`${id}-s`} className="dv3-a-input block w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm" dir="rtl"
        value={sig} maxLength={MAX_SIGNATURE_LEN + 10} placeholder={view.name} aria-describedby={`${id}-h`} aria-invalid={!check.ok}
        onChange={(e) => { setSig(e.target.value); setMsg(null); }} />
      <p id={`${id}-h`} className="text-xs text-slate-500">{check.ok ? VOICE_COPY.sigHint : <span role="alert" className="text-red-700">{check.error}</span>}</p>
      <div className="rounded-lg bg-white p-2.5 text-xs text-slate-700 ring-1 ring-slate-200" aria-live="polite">
        <span className="font-medium text-slate-500">{VOICE_COPY.preview}</span>
        <p className="mt-1 whitespace-pre-wrap break-words">{preview}</p>
      </div>
      {msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? 'text-emerald-700' : 'text-red-600'}`}>{msg.text}</p>}
      <div><button type="button" className="dv3-btn dv3-a-small" disabled={busy || !check.ok || !view.canSave} onClick={() => void save()}>{busy ? VOICE_COPY.saving : VOICE_COPY.save}</button></div>
    </div>
  );
}
