// The preview's reviews area: the calls the reviews cards make, answered from memory. Same shapes as
// the server's answers; nothing leaves the browser. `&sample=approved` has one reply waiting,
// `&sample=quiet` has none.
import { checkTemplate } from '../../../lib/reviewTemplate';
import { sampleVariant } from './sample';

interface Item { id: string; first_name: string; phone: string; status: 'new' | 'sent' | 'reviewed'; next: 'send' | 'wait' | 'followup' | 'done'; waitDays: number }

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export function sampleReviewsFetcher(): (input: string, init?: RequestInit) => Promise<Response> {
  let drafts = sampleVariant() === 'approved' ? [{
    id: 'sample-draft', rating: 2, reviewer: 'יוסי מ׳', createdAt: new Date(Date.now() - 62 * 3_600_000).toISOString(),
    reviewText: 'הגיע באיחור של שעה, ולא עדכנו אותי מראש. העבודה עצמה הייתה בסדר.',
    draft: 'יוסי, תודה שכתבת לנו. צר לנו על האיחור ועל כך שלא עדכנו מראש. נשמח לשמוע ממך בטלפון 052-555-0142 כדי להבין מה קרה.',
  }] : [];
  let items: Item[] = [
    { id: 'sample-r1', first_name: 'מיכל', phone: '972525550187', status: 'sent', next: 'wait', waitDays: 4 },
    { id: 'sample-r0', first_name: 'דוד', phone: '972545550121', status: 'new', next: 'send', waitDays: 0 },
  ];
  let services = ['תיקון נזילות', 'פתיחת סתימות', 'החלפת דוד שמש'];
  let reviewMessage: string | null = null;
  const body = (init?: RequestInit): Record<string, unknown> => {
    try { return JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>; } catch { return {}; }
  };

  return async (input, init) => {
    const method = (init?.method ?? 'GET').toUpperCase();
    const path = input.split('?')[0];
    if (path === '/api/seo/review-drafts') return json({ drafts, canPublish: false });
    // README part 177: "ענינו לאחרונה"
    if (path === '/api/seo/review-drafts/recent') {
      const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
      return json({ replies: [
        { id: 'sample-a1', rating: 5, reviewer: 'רונית', reply: 'רונית, תודה רבה על המילים החמות! שמחנו לעזור, ונשמח לראות אותך שוב.', auto: true, publishedAt: ago(20), reviewedAt: ago(30) },
        { id: 'sample-a2', rating: 4, reviewer: 'משה', reply: 'משה, תודה שכתבת לנו. שמחים שהתיקון עבר בזמן, ותמיד אפשר להתקשר אם משהו עולה.', auto: false, publishedAt: ago(70), reviewedAt: ago(90) },
        { id: 'sample-a3', rating: 5, reviewer: null, reply: 'תודה רבה על הביקורת! שמחנו לעזור.', auto: true, publishedAt: ago(200), reviewedAt: ago(210) },
      ] });
    }
    const draft = /^\/api\/seo\/review-drafts\/([^/]+)\/(publish|dismiss)$/.exec(path);
    if (draft) { drafts = drafts.filter((d) => d.id !== draft[1]); return json({ ok: true }); }
    if (path === '/api/seo/businesses') return json({ businesses: [{ id: 'sample-business', name: 'אינסטלציה אבי כהן', google_place_id: 'sample-place' }] });
    if (path.endsWith('/review-message')) {
      // README part 172: the preview keeps the owner's wording in memory only.
      if (method === 'PUT') {
        const raw = body(init).message;
        if (raw === null || raw === undefined || raw === '') { reviewMessage = null; return json({ message: null, appendedLink: false }); }
        const c = checkTemplate(raw);
        if (!c.ok) return json({ error: c.error, code: 'invalid' }, 400);
        reviewMessage = c.text;
        return json({ message: c.text, appendedLink: c.appendedLink });
      }
      return json({ message: reviewMessage });
    }
    // README part 174: a card with old reviews (`&catchup=failed` shows the visible error state instead)
    if (path === '/api/seo/review-catchup' && method === 'GET') {
      let f: string | null = null;
      try { f = new URLSearchParams(window.location.search).get('catchup'); } catch { /* none */ }
      return f === 'failed' ? json({ available: false, count: 0, old: 0, failed: true }) : json({ available: true, count: 0, old: 12 });
    }
    if (path.endsWith('/services')) {
      if (method === 'PUT') { const list = body(init).services; if (Array.isArray(list)) services = list.map(String).slice(0, 8); }
      return json({ services });
    }
    if (path === '/api/seo/review-requests') {
      if (method === 'POST') {
        const b = body(init);
        const digits = String(b.phone ?? '').replace(/\D/g, '');
        if (!/^0?5\d{8}$/.test(digits)) return json({ error: 'מספר הנייד לא תקין.' }, 400);
        items = [{ id: `sample-r${items.length + 1}`, first_name: String(b.name ?? '').trim(), phone: `972${digits.replace(/^0/, '')}`, status: 'new', next: 'send', waitDays: 0 }, ...items];
      }
      return json({ items });
    }
    const one = /^\/api\/seo\/review-requests\/([^/]+)(?:\/(sent|reviewed))?$/.exec(path);
    if (one) {
      if (method === 'DELETE') items = items.filter((i) => i.id !== one[1]);
      else items = items.map((i) => (i.id !== one[1] ? i : one[2] === 'reviewed'
        ? { ...i, status: 'reviewed', next: 'done' }
        : i.next === 'followup' ? { ...i, next: 'done' } : { ...i, status: 'sent', next: 'wait', waitDays: 7 }));
      return json({ ok: true });
    }
    return json({ error: 'בתצוגה לדוגמה הפעולה הזאת לא זמינה.' }, 404);
  };
}
