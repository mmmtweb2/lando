// The service breakdown (README part 173): GET /api/seo/truth/subservices, POST .../dismiss.
// Adding a confirmed sub-service is NOT here: it is saved as a service through the normal save path
// (PUT /api/seo/gbp/profile/services), like any edit of the list.
import { authFetch } from '../../../lib/api';
import { GENERIC_ERROR } from '../autopilotCopy';
import { sampleFlag } from './sample';

export interface SubOffered { name: string; parent: string; source: 'service' | 'description' | 'ai' }
export interface SubCandidate { key: string; name: string }
export interface SubservicesView { mainTopic: string; offered: SubOffered[]; candidates: SubCandidate[] }
export interface SubservicesApi { get(): Promise<SubservicesView>; dismiss(keys: string[]): Promise<SubservicesView> }

const str = (v: unknown) => (typeof v === 'string' ? v : '');
export function normalizeSubservices(raw: unknown): SubservicesView {
  const b = (raw ?? {}) as Record<string, unknown>;
  const list = <T,>(v: unknown, f: (o: Record<string, unknown>) => T | null): T[] => (Array.isArray(v) ? v.flatMap((x) => { const r = f((x ?? {}) as Record<string, unknown>); return r ? [r] : []; }) : []);
  return {
    mainTopic: str(b.mainTopic),
    offered: list(b.offered, (o) => (str(o.name) ? { name: str(o.name), parent: str(o.parent), source: (['service', 'description', 'ai'].includes(str(o.source)) ? o.source : 'description') as SubOffered['source'] } : null)).slice(0, 20),
    candidates: list(b.candidates, (o) => (str(o.key) && str(o.name) ? { key: str(o.key), name: str(o.name) } : null)).slice(0, 6),
  };
}

async function call(url: string, init?: RequestInit): Promise<SubservicesView> {
  let r: Response;
  try { r = await authFetch(url, init); } catch { throw new Error(GENERIC_ERROR); }
  const b = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (r.ok && b) return normalizeSubservices(b);
  throw new Error(typeof b?.error === 'string' ? b.error : GENERIC_ERROR);
}

export const serverSubservicesApi: SubservicesApi = {
  get: () => call('/api/seo/truth/subservices'),
  dismiss: (keys) => call('/api/seo/truth/subservices/dismiss', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys }) }),
};

/** Preview: the plumber, or `&biz=brows` the eyebrow studio. `&subs=none` nothing to ask. */
export function sampleSubservicesApi(): SubservicesApi {
  const brows = sampleFlag('biz') === 'brows';
  const s: SubservicesView = brows
    ? {
      mainTopic: 'עיצוב גבות',
      offered: [
        { name: 'הרמת גבות', parent: '', source: 'service' },
        { name: 'מיקרובליידינג', parent: 'עיצוב גבות', source: 'description' },
        { name: 'צביעת גבות בחינה', parent: 'עיצוב גבות', source: 'description' },
        { name: 'עיצוב גבות בשעווה', parent: 'עיצוב גבות', source: 'description' },
        { name: 'עיצוב גבות בחוט', parent: 'עיצוב גבות', source: 'description' },
      ],
      candidates: [{ key: 'powder', name: 'גבות פודר (איפור קבוע)' }, { key: 'sparse', name: 'טיפול לגבות דלילות' }, { key: 'men', name: 'עיצוב גבות לגברים' }],
    }
    : {
      mainTopic: 'אינסטלטור',
      offered: [{ name: 'פתיחת סתימות', parent: '', source: 'service' }, { name: 'החלפת דוד שמש', parent: '', source: 'service' }],
      candidates: [{ key: 'leaks', name: 'איתור ותיקון נזילות' }, { key: 'sewer', name: 'ניקוי קווי ביוב' }, { key: 'taps', name: 'החלפת ברזים וסוללות' }],
    };
  if (sampleFlag('subs') === 'none') s.candidates = [];
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const copy = () => JSON.parse(JSON.stringify(s)) as SubservicesView;
  return {
    get: async () => copy(),
    dismiss: async (keys) => { await wait(300); s.candidates = s.candidates.filter((k) => !keys.includes(k.key)); return copy(); },
  };
}
