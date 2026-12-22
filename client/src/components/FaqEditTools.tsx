// README part 171: editing the FAQ in the page editor (both designs). Add a question, delete, move up/down,
// and "הוסיפו לי עוד 3 שאלות" (the AI writes from the page's approved facts only). Every change is pending
// until "שמור שינויים"; the list rules live in lib/faqEdit.ts.
import { ArrowDown, ArrowUp, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { FAQ_AI_BATCH, FAQ_MAX } from '../lib/faqEdit';

export interface FaqEditApi {
  count: number;
  add: () => void;
  remove: (i: number) => void;
  move: (i: number, dir: -1 | 1) => void;
  more: () => void;
  busy: boolean;
  /** What happened last ("נוספו 3 שאלות..."), or why it could not. */
  note: { kind: 'ok' | 'error'; text: string } | null;
  cost: number;
}

const iconBtn = 'inline-flex h-9 min-w-[36px] items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed';

/** Up / down / delete for one question. */
export function FaqItemTools({ api, i }: { api: FaqEditApi; i: number }) {
  return (
    <div className="faq-item-tools flex items-center gap-1.5 pb-3" dir="rtl" data-faq-tools>
      <button type="button" className={iconBtn} onClick={() => api.move(i, -1)} disabled={i === 0} aria-label={`העברת שאלה ${i + 1} למעלה`} title="למעלה">
        <ArrowUp size={14} aria-hidden />
      </button>
      <button type="button" className={iconBtn} onClick={() => api.move(i, 1)} disabled={i >= api.count - 1} aria-label={`העברת שאלה ${i + 1} למטה`} title="למטה">
        <ArrowDown size={14} aria-hidden />
      </button>
      <button type="button" className={`${iconBtn} text-red-600`} onClick={() => api.remove(i)} aria-label={`מחיקת שאלה ${i + 1}`}>
        <Trash2 size={14} aria-hidden /> מחיקה
      </button>
    </div>
  );
}

/** Under the list: add one, ask the AI for more, how many are left. */
export function FaqListTools({ api }: { api: FaqEditApi }) {
  const full = api.count >= FAQ_MAX;
  const batch = Math.min(FAQ_AI_BATCH, FAQ_MAX - api.count);
  return (
    <div className="faq-list-tools mt-4 flex flex-col gap-2 rounded-2xl border border-dashed border-slate-300 bg-white/80 p-3 text-slate-700" dir="rtl" data-faq-list-tools>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={api.add} disabled={full || api.busy}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-900 px-4 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-50">
          <Plus size={15} aria-hidden /> הוספת שאלה
        </button>
        <button type="button" onClick={api.more} disabled={full || api.busy} data-faq-more
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-100 px-4 text-sm font-bold text-slate-800 hover:bg-slate-200 disabled:opacity-50">
          {api.busy ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Sparkles size={15} aria-hidden />}
          {api.busy ? 'כותבים...' : `הוסיפו לי עוד ${batch || FAQ_AI_BATCH} שאלות (${api.cost} ✦)`}
        </button>
        <span className="text-xs text-slate-500">{api.count} מתוך {FAQ_MAX} שאלות</span>
      </div>
      <p className="text-xs leading-snug text-slate-500">
        {full ? `הגעתם ל-${FAQ_MAX} שאלות. כדי להוסיף, מחקו שאלה אחרת.` : 'ה-AI כותב רק ממה שכתבתם על העסק ומהשירותים בדף, בלי מחירים ובלי הבטחות. בדקו את התשובות לפני השמירה.'}
      </p>
      {api.note && (
        <p role="status" className={`text-xs font-semibold leading-snug ${api.note.kind === 'ok' ? 'text-emerald-700' : 'text-red-600'}`}>{api.note.text}</p>
      )}
    </div>
  );
}
