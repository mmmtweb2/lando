import { useCallback, useEffect, useState } from 'react';
import { Copy, Check, MessageCircle, QrCode, Eye } from 'lucide-react';
import { authFetch } from '../lib/api';
import { RoleTag } from './RoleTag';
import { Link } from 'react-router-dom';
import { signPath } from '../lib/reviewSign';
import { openMessageFor, reviewsWidget, waShare } from '../lib/reviewRequestMsg';
import { useReviewMessage } from '../lib/useReviewMessage';

// Stage 6.2 — get more Google reviews and show them.
//   • The review link only needs the saved place_id (no Google content involved).
//   • The widget is an <iframe> served by us (/w/reviews/:id). It reads the reviews live
//     from Google on every view: Places terms do not allow us to store or cache them.

interface Saved { id: string; name: string; google_place_id: string | null }

const reviewUrl = (placeId: string) =>
  `https://search.google.com/local/writereview?placeid=${encodeURIComponent(placeId)}`;

function CopyBtn({ text, label }: { text: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1800);
        } catch { /* clipboard blocked: the text is visible and selectable */ }
      }}
      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
    >
      {done ? <Check size={14} /> : <Copy size={14} />}
      {done ? 'הועתק' : label}
    </button>
  );
}

function BusinessReviews({ b }: { b: Saved }) {
  const [preview, setPreview] = useState(false);
  const placeId = b.google_place_id!;
  const link = reviewUrl(placeId);
  const { src: widgetSrc, snippet } = reviewsWidget(b.id);
  // README part 172: the owner's own wording when saved (edited in the review-requests card below).
  const msg = useReviewMessage(b.id);
  const wa = waShare(openMessageFor(msg.message, b.name, link));

  return (
    <div className="rounded-lg border border-slate-200 p-4 flex flex-col gap-4">
      <div className="font-semibold text-slate-900">{b.name}</div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
          <RoleTag who="you" /> לשלוח ללקוחות קישור לכתיבת ביקורת
        </div>
        <input
          readOnly
          dir="ltr"
          value={link}
          onFocus={e => e.currentTarget.select()}
          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600"
        />
        <div className="flex flex-wrap gap-2">
          <CopyBtn text={link} label="העתקת הקישור" />
          <a
            href={wa}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <MessageCircle size={14} /> שליחה בוואטסאפ
          </a>
          <Link
            to={signPath(b.id)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <QrCode size={14} /> שלט להדפסה עם קוד QR
          </Link>
        </div>
        <p className="text-xs text-slate-500">
          כדאי לבקש ביקורת מכל לקוח, לא רק ממי שהיה מרוצה: גוגל אוסרת לסנן את מי שמבקשים ממנו.
        </p>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-slate-800">
          <RoleTag who="we" /> הצגת ביקורות באתר שלכם
        </div>
        <p className="text-xs text-slate-500">
          הדביקו את הקוד באתר, במקום שבו תרצו להציג ביקורות. הביקורות נטענות מגוגל בכל צפייה
          (עד 5, לפי הבחירה של גוגל), וכל אחת מקושרת לביקורת המקורית.
        </p>
        <textarea
          readOnly
          dir="ltr"
          rows={3}
          value={snippet}
          onFocus={e => e.currentTarget.select()}
          className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600"
        />
        <div className="flex flex-wrap gap-2">
          <CopyBtn text={snippet} label="העתקת קוד ההטמעה" />
          <button
            type="button"
            onClick={() => setPreview(p => !p)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Eye size={14} /> {preview ? 'הסתרת תצוגה' : 'תצוגה מקדימה'}
          </button>
        </div>
        {preview && (
          <iframe
            src={widgetSrc}
            title="תצוגה מקדימה של הביקורות באתר"
            className="w-full rounded-lg border border-slate-200"
            style={{ height: 560, maxWidth: 640 }}
          />
        )}
      </div>

    </div>
  );
}

export default function ReviewsCard() {
  const [list, setList] = useState<Saved[] | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await authFetch('/api/seo/businesses');
      if (!r.ok) { setList([]); return; }
      const body = await r.json().catch(() => ({}));
      setList((body.businesses ?? []).filter((b: Saved) => !!b.google_place_id));
    } catch { setList([]); }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener('seo-businesses-changed', load);
    return () => window.removeEventListener('seo-businesses-changed', load);
  }, [load]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-col gap-4">
      <div>
        <h3 className="text-base font-semibold text-slate-900">ביקורות בגוגל</h3>
        <p className="mt-1 text-sm text-slate-500">
          ביקורות עוזרות ללקוחות חדשים להחליט למי לפנות. אנחנו נותנים לכם את הכלים, ואתם מבקשים מהלקוחות.
        </p>
      </div>
      {list === null ? null : list.length === 0 ? (
        <p className="text-sm text-slate-500">
          חברו קודם את העסק שלכם בבדיקה למעלה ("זה העסק שלי, חברו אותו"), ואז יופיעו כאן קישור לביקורת וקוד להצגת הביקורות באתר.
        </p>
      ) : (
        list.map(b => <BusinessReviews key={b.id} b={b} />)
      )}
    </div>
  );
}
