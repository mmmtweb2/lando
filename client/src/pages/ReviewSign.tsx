import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Loader2, Printer } from 'lucide-react';
import { authFetch } from '../lib/api';
import { noteReviewLinkUse } from '../dashboard/v4/useHome';
import { reviewUrl } from '../lib/reviewRequestMsg';
import { CARDS_PER_SHEET, SIGN, displayUrl, nameSizePt, pickLogo, signFooter, type SignVariant } from '../lib/reviewSign';

// README part 167: a printable sign that asks customers for a Google review, with a QR to the business's
// "write a review" link. Opened from the review-requests card (ReviewRequestsCard). Members of the account
// may open and print it too: the calls below carry the account header (lib/actingAccount) like the dashboard.
// "Save as PDF" is the browser's own print dialog; there is no PDF library.

interface Business { id: string; name: string; google_place_id: string | null }
interface Loaded { business: Business | null; logo: string | null }

function Stars({ size }: { size: string }) {
  return (
    <div className="flex justify-center gap-[1.5mm]" aria-hidden="true">
      {Array.from({ length: 5 }, (_, i) => (
        <svg key={i} viewBox="0 0 24 24" style={{ width: size, height: size }}>
          <path d="M12 2.2l2.9 6.3 6.9.7-5.2 4.6 1.5 6.8L12 17.1 5.9 20.6l1.5-6.8L2.2 9.2l6.9-.7z"
            fill="#F5B301" stroke="#1F2937" strokeWidth="1.1" strokeLinejoin="round" />
        </svg>
      ))}
    </div>
  );
}

function Brand({ name, logo, variant }: { name: string; logo: string | null; variant: SignVariant }) {
  const [broken, setBroken] = useState(false);
  if (logo && !broken) {
    return (
      <img src={logo} alt={name} onError={() => setBroken(true)}
        className="mx-auto block object-contain"
        style={variant === 'cards' ? { maxHeight: '16mm', maxWidth: '60mm' } : { maxHeight: '34mm', maxWidth: '120mm' }} />
    );
  }
  return (
    <div className="font-extrabold leading-tight text-black" style={{ fontSize: `${nameSizePt(name, variant)}pt` }}>{name}</div>
  );
}

function CounterSign({ name, logo, qr, url }: { name: string; logo: string | null; qr: string; url: string }) {
  return (
    <div className="review-sign-sheet flex flex-col items-center text-center" style={{ padding: '16mm 18mm 12mm' }}>
      <div style={{ minHeight: '22mm' }} className="flex w-full items-end justify-center"><Brand name={name} logo={logo} variant="counter" /></div>
      <div className="mt-[7mm] h-[1.2mm] w-[28mm] rounded-full bg-[#2E63F6]" aria-hidden="true" />
      <h1 className="mt-[8mm] font-extrabold leading-tight text-black" style={{ fontSize: '30pt' }}>{SIGN.headline}</h1>
      <p className="mt-[4mm] font-medium text-[#1F2937]" style={{ fontSize: '16pt' }}>{SIGN.lead}</p>
      <div className="mt-[8mm]"><Stars size="11mm" /></div>
      <div className="mt-[7mm] rounded-[5mm] border-[0.6mm] border-black bg-white p-[6mm]">
        <img src={qr} alt="קוד QR לכתיבת ביקורת בגוגל" style={{ width: '106mm', height: '106mm' }} className="block" />
      </div>
      <p className="mt-[4mm] text-[#374151]" style={{ fontSize: '8.5pt' }}>{SIGN.fallback}</p>
      <p dir="ltr" className="mt-[1mm] max-w-[150mm] break-all font-mono text-[#374151]" style={{ fontSize: '8pt' }}>{displayUrl(url)}</p>
      <div className="mt-auto pt-[6mm] font-bold text-black" style={{ fontSize: '18pt' }}>{signFooter(name)}</div>
      <div className="mt-[3mm] text-[#9CA3AF]" style={{ fontSize: '6.5pt' }}>{SIGN.pagey}</div>
    </div>
  );
}

function Card({ name, logo, qr }: { name: string; logo: string | null; qr: string }) {
  return (
    <div className="review-sign-card flex flex-col items-center text-center" style={{ padding: '8mm 8mm 6mm' }}>
      <div style={{ minHeight: '14mm' }} className="flex w-full items-end justify-center"><Brand name={name} logo={logo} variant="cards" /></div>
      <div className="mt-[4mm] font-extrabold leading-tight text-black" style={{ fontSize: '14pt' }}>{SIGN.cardHeadline}</div>
      <div className="mt-[3mm]"><Stars size="6mm" /></div>
      <img src={qr} alt="קוד QR לכתיבת ביקורת בגוגל" style={{ width: '66mm', height: '66mm' }} className="mt-[4mm] block" />
      <div className="mt-[4mm] font-medium text-[#1F2937]" style={{ fontSize: '10pt' }}>{SIGN.cardLead}</div>
      <div className="mt-auto font-bold text-black" style={{ fontSize: '11pt' }}>{signFooter(name)}</div>
    </div>
  );
}

function CardsSheet({ name, logo, qr }: { name: string; logo: string | null; qr: string }) {
  return (
    <div className="review-sign-sheet review-sign-cards">
      {Array.from({ length: CARDS_PER_SHEET }, (_, i) => <Card key={i} name={name} logo={logo} qr={qr} />)}
    </div>
  );
}

function Toggle({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`min-h-[40px] rounded-lg border px-4 text-sm font-medium ${on ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'}`}>
      {children}
    </button>
  );
}

export default function ReviewSign() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const wanted = params.get('b');
  const [data, setData] = useState<Loaded | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [variant, setVariant] = useState<SignVariant>('counter');
  const [withLogo, setWithLogo] = useState(true);
  // On a narrow screen the A4 sheet is shown smaller (zoom), never reflowed: what you see is what prints.
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const fit = () => setZoom(Math.min(1, (window.innerWidth - 32) / 794));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  useEffect(() => {
    let off = false;
    (async () => {
      let business: Business | null = null;
      try {
        const r = await authFetch('/api/seo/businesses');
        const body = r.ok ? await r.json() as { businesses?: Business[] } : {};
        const list = (body.businesses ?? []).filter((x) => !!x.google_place_id);
        business = list.find((x) => x.id === wanted) ?? list[0] ?? null;
      } catch { /* shown as "not connected" */ }
      let logo: string | null = null;
      if (business) {
        try {
          const r = await authFetch('/api/landing/my-pages');
          const pages = r.ok ? await r.json() : [];
          logo = pickLogo(Array.isArray(pages) ? pages : [], business.name);
        } catch { /* no logo: the name is the heading */ }
      }
      if (!off) setData({ business, logo });
    })();
    return () => { off = true; };
  }, [wanted]);

  const url = data?.business?.google_place_id ? reviewUrl(data.business.google_place_id) : null;
  useEffect(() => {
    if (!url) return;
    let off = false;
    import('qrcode')
      .then((QR) => QR.toString(url, { type: 'svg', margin: 0, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }))
      .then((svg) => { if (!off) setQr(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`); })
      .catch(() => { if (!off) setQr(''); });
    return () => { off = true; };
  }, [url]);

  // README part 187: the sign was opened with a real link: the home's "send a review link" reminder rests for 14 days.
  useEffect(() => { if (url) noteReviewLinkUse('sign'); }, [url]);

  useEffect(() => {
    const prev = document.title;
    document.title = data?.business ? `שלט ביקורות – ${data.business.name}` : 'שלט ביקורות';
    return () => { document.title = prev; };
  }, [data]);

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate('/dashboard'));

  if (!data) {
    return <div className="flex min-h-screen items-center justify-center bg-slate-100"><Loader2 size={28} className="animate-spin text-slate-500" /></div>;
  }

  if (!data.business || !url) {
    return (
      <div dir="rtl" className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
        <div className="max-w-md rounded-xl border border-slate-200 bg-white p-6 text-slate-700">
          <h1 className="text-lg font-bold text-slate-900">אין עדיין קישור לביקורות</h1>
          <p className="mt-2 text-sm leading-relaxed">
            השלט מוביל את הלקוחות ישר לכתיבת ביקורת על העסק שלכם בגוגל. כדי להכין אותו צריך קודם לחבר את העסק בלוח הבקרה,
            ואז הכפתור "שלט להדפסה עם קוד QR" יופיע בכרטיס בקשות הביקורת.
          </p>
          <Link to="/dashboard" className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-900 px-4 text-sm font-medium text-white">
            <ArrowRight size={15} /> חזרה ללוח הבקרה
          </Link>
        </div>
      </div>
    );
  }

  const name = data.business.name;
  const logo = withLogo ? data.logo : null;

  return (
    <div dir="rtl" className="review-sign-page min-h-screen bg-slate-200 print:bg-white">
      <style>{PRINT_CSS}</style>
      <div className="review-sign-ui sticky top-0 z-10 border-b border-slate-300 bg-white/95 backdrop-blur print:hidden">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-3 px-4 py-3">
          <button type="button" onClick={back} className="inline-flex min-h-[40px] items-center gap-1 rounded-lg px-2 text-sm text-slate-600 hover:text-slate-900">
            <ArrowRight size={16} /> חזרה
          </button>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="סוג השלט">
            <Toggle on={variant === 'counter'} onClick={() => setVariant('counter')}>לדלפק</Toggle>
            <Toggle on={variant === 'cards'} onClick={() => setVariant('cards')}>כרטיסים</Toggle>
          </div>
          {data.logo && (
            <label className="inline-flex min-h-[40px] cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={withLogo} onChange={(e) => setWithLogo(e.target.checked)} className="h-4 w-4" />
              עם הלוגו
            </label>
          )}
          <div className="ms-auto flex items-center gap-2">
            <button type="button" onClick={() => window.print()} disabled={!qr}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-[#2E63F6] px-4 text-sm font-semibold text-white hover:bg-[#1E4FD6] disabled:opacity-50">
              <Printer size={16} /> הדפסה
            </button>
            <button type="button" onClick={() => window.print()} disabled={!qr}
              className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              הורדה כ-PDF
            </button>
          </div>
        </div>
        <p className="mx-auto max-w-5xl px-4 pb-3 text-xs text-slate-500">
          {variant === 'counter'
            ? 'שלט בגודל A4 לדלפק, לקיר או לחלון. מדפיסים גם על A5: בחלון ההדפסה בוחרים גודל נייר A5 והשלט מוקטן.'
            : '4 כרטיסים בגודל A6 על דף A4. גוזרים לפי הקווים ומוסרים ללקוחות.'}
          {' '}להורדה כ-PDF: לוחצים "הורדה כ-PDF" ובחלון ההדפסה בוחרים ביעד "שמירה כ-PDF".
        </p>
      </div>
      <div className="review-sign-stage flex justify-center px-4 py-8 print:p-0">
        {qr === '' ? (
          <p className="text-sm text-red-600">יצירת קוד ה-QR נכשלה. רעננו את העמוד ונסו שוב.</p>
        ) : !qr ? (
          <Loader2 size={28} className="animate-spin text-slate-500" />
        ) : (
          <div className="review-sign-zoom shrink-0" style={{ zoom }}>
            {variant === 'counter' ? <CounterSign name={name} logo={logo} qr={qr} url={url} /> : <CardsSheet name={name} logo={logo} qr={qr} />}
          </div>
        )}
      </div>
    </div>
  );
}

// The sheet is exactly A4 at mm sizes, on screen and on paper. In print the page has no margin and the
// sheet is a hair shorter than A4, so it never spills onto a second page. Colours print as shown.
const PRINT_CSS = `
.review-sign-sheet { flex-shrink: 0; width: 210mm; height: 296mm; overflow: hidden; background: #fff; color: #000;
  box-shadow: 0 10px 30px rgba(15,23,42,.18); font-family: 'Heebo', system-ui, sans-serif;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.review-sign-cards { display: grid; grid-template-columns: 105mm 105mm; grid-template-rows: 148mm 148mm; }
.review-sign-card { border: 0.3mm dashed #9CA3AF; overflow: hidden; }
@page { size: A4 portrait; margin: 0; }
@media print {
  html, body { background: #fff !important; margin: 0 !important; }
  body > *:not(#root) { display: none !important; }
  .review-sign-ui { display: none !important; }
  .review-sign-zoom { zoom: 1 !important; }
  .review-sign-sheet { box-shadow: none; break-inside: avoid; page-break-after: avoid; }
}
`;
