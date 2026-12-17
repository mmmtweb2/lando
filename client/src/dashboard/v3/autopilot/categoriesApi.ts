// "קטגוריות נוספות בגוגל" (README part 169): GET/POST /api/seo/gbp/categories, DELETE /api/seo/gbp/categories/:id.
// Like profileApi.ts: one interface, the server and the preview's in-memory sample.
import { authFetch } from '../../../lib/api';
import { GENERIC_ERROR } from '../autopilotCopy';
import { CATS } from './categoriesCopy';
import { sampleFlag } from './sample';

export interface CategorySuggestion { name: string; displayName: string; reason: string }
export interface CategoryItem { name: string; displayName: string; ours: boolean }
export interface CategoriesView {
  syncEnabled: boolean;
  primary: { name: string; displayName: string };
  current: CategoryItem[];
  suggestions: CategorySuggestion[];
  max: number;
}
/** `quota`: Google is busy, try again in a minute (not a failure). `hidden`: the part is not switched on yet. */
export class CategoriesError extends Error {
  readonly code: string | null;
  constructor(message: string, code: string | null = null) { super(message); this.code = code; }
}
export interface CategoriesApi {
  get(): Promise<CategoriesView>;
  add(names: string[]): Promise<CategoriesView>;
  remove(name: string): Promise<CategoriesView>;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
const GCID = /^categories\/gcid:[a-z0-9_]+$/;
const HEBREW = /[֐-׿]/;

export function normalizeCategories(raw: unknown): CategoriesView {
  const b = (raw ?? {}) as Record<string, unknown>;
  const p = (b.primary ?? {}) as Record<string, unknown>;
  const list = <T,>(v: unknown, f: (o: Record<string, unknown>) => T | null): T[] => (Array.isArray(v) ? v.flatMap((x) => { const r = f((x ?? {}) as Record<string, unknown>); return r ? [r] : []; }) : []);
  return {
    syncEnabled: b.syncEnabled === true,
    primary: { name: str(p.name), displayName: str(p.displayName) },
    current: list(b.current, (o) => (GCID.test(str(o.name)) ? { name: str(o.name), displayName: str(o.displayName) || str(o.name), ours: o.ours === true } : null)),
    suggestions: list(b.suggestions, (o) => (GCID.test(str(o.name)) && str(o.displayName) ? { name: str(o.name), displayName: str(o.displayName), reason: str(o.reason) } : null)).slice(0, 5),
    max: Number.isInteger(b.max) ? (b.max as number) : 9,
  };
}

async function call(url: string, init?: RequestInit): Promise<CategoriesView> {
  let r: Response;
  try { r = await authFetch(url, init); } catch { throw new CategoriesError(GENERIC_ERROR); }
  const b = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (r.ok && b) return normalizeCategories(b);
  const code = typeof b?.code === 'string' ? b.code : null;
  if (code === 'quota' || r.status === 429) throw new CategoriesError(CATS.quota, 'quota');
  throw new CategoriesError(typeof b?.error === 'string' && HEBREW.test(b.error) ? b.error : GENERIC_ERROR, code);
}

export const serverCategoriesApi: CategoriesApi = {
  get: () => call('/api/seo/gbp/categories'),
  // Every category carries the owner's explicit "אנחנו באמת עושים את זה" (the server refuses one without it).
  add: (names) => call('/api/seo/gbp/categories', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ add: names.map((name) => ({ name, doesIt: true })) }) }),
  remove: (name) => call(`/api/seo/gbp/categories/${encodeURIComponent(name.replace(/^categories\//, ''))}`, { method: 'DELETE' }),
};

/** Preview: `&cats=none` no suggestions, `&cats=full` 9 already, `&cats=quota` Google busy on the first add. */
export function sampleCategoriesApi(): CategoriesApi {
  const v = sampleFlag('cats');
  const off = sampleFlag('profile') === 'off';
  const c = (id: string) => `categories/gcid:${id}`;
  const all: CategorySuggestion[] = [
    { name: c('drainage_service'), displayName: 'שירות ניקוז', reason: '2 מתוך 3 המתחרים המובילים באזור רשומים גם בקטגוריה הזו' },
    { name: c('water_heater_installation_service'), displayName: 'שירות התקנת דודי מים', reason: 'מתאים לשירות "החלפת דוד שמש" שמופיע אצלכם' },
    { name: c('water_damage_restoration_service'), displayName: 'שירות שיקום נזקי מים', reason: 'מתאים לשירות "איתור נזילות" שמופיע אצלכם' },
  ];
  const s: CategoriesView = {
    syncEnabled: !off,
    primary: { name: c('plumber'), displayName: 'אינסטלטור' },
    current: v === 'full'
      ? ['gas_installation_service', 'bathroom_remodeler', 'septic_system_service', 'drainage_service', 'water_heater_installation_service', 'water_damage_restoration_service', 'solar_hot_water_system_supplier', 'handyman', 'contractor']
        .map((id, i) => ({ name: c(id), displayName: ['שירות התקנת גז', 'שיפוץ חדרי רחצה', 'שירות בורות ספיגה', 'שירות ניקוז', 'שירות התקנת דודי מים', 'שירות שיקום נזקי מים', 'ספק דודי שמש', 'הנדימן', 'קבלן'][i], ours: i > 6 }))
      : [{ name: c('gas_installation_service'), displayName: 'שירות התקנת גז', ours: false }, { name: c('bathroom_remodeler'), displayName: 'שיפוץ חדרי רחצה', ours: true }],
    suggestions: v === 'none' || v === 'full' ? [] : all,
    max: 9,
  };
  let busy = v === 'quota';
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const copy = () => JSON.parse(JSON.stringify(s)) as CategoriesView;
  return {
    get: async () => copy(),
    add: async (names) => {
      await wait(500);
      if (busy) { busy = false; throw new CategoriesError(CATS.quota, 'quota'); }
      for (const n of names) {
        const sug = s.suggestions.find((x) => x.name === n);
        if (sug && s.current.length < s.max) s.current.push({ name: n, displayName: sug.displayName, ours: true });
      }
      s.suggestions = s.suggestions.filter((x) => !names.includes(x.name));
      return copy();
    },
    remove: async (name) => { await wait(400); s.current = s.current.filter((x) => x.name !== name || !x.ours); return copy(); },
  };
}
