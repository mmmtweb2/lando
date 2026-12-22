// "שירותים באתר" (README part 176): add, remove and reorder the site's services, and "שיפור הניסוח" for one service.
// One source with Google: an account whose business details are approved edits ONE list here (the listing's
// services, with the listing's own "שיפור הניסוח"), and the site is written from it. Any other site edits its own
// list, saved with the editor's save (PATCH /api/landing/:id, cap checked again on the server), and "שיפור הניסוח"
// is the editor's section rewrite (POST /api/landing/:id/regenerate-text, services.<i>, קרדיט אחד, refunded when
// nothing came back). The rewrite is saved at once, so the sheet offers "החזרת הנוסח הקודם" right after it.
import { useState } from 'react';
import { ArrowDown, ArrowUp, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { authFetch } from '../../../lib/api';
import { CREDIT_COSTS } from '../../../config/credits';
import { creditsInWords } from '../../../lib/creditWords';
import {
  SERVICES_MAX, addService, cleanServices, moveService, removeService, servicesDraftError, servicesKey, type SiteService,
} from '../../../lib/servicesEdit';
import { useGbpProfile } from '../../v3/autopilot/useGbpProfile';
import { isApproved } from '../../v3/autopilot/mode';
import { GoogleFields } from '../parts';
import { editorHref } from '../routing';
import { Sheet, useToast } from '../ui';
import { saveSiteContent, useSitePage, type SitePageData } from './useSitePage';
import type { SeoData, V4Page } from '../types';
import './sheets.css';

const COST = CREDIT_COSTS.TEXT_SECTION;

function servicesOf(page: SitePageData): SiteService[] {
  const list = page.ai_content?.[servicesKey(page.ai_content)];
  return Array.isArray(list) ? list.map((s: SiteService) => ({ ...s, title: String(s?.title ?? ''), description: String(s?.description ?? '') })) : [];
}

function SiteList({ site, onClose }: { site: V4Page; onClose: () => void }) {
  const toast = useToast();
  const { load, set } = useSitePage(site.slug);
  const [list, setList] = useState<SiteService[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [polishing, setPolishing] = useState<number | null>(null);
  const [polished, setPolished] = useState<{ i: number; before: SiteService } | null>(null);
  if (load.status === 'loading') return <p className="v4-lead" role="status">טוענים את השירותים…</p>;
  if (load.status === 'error') return <p className="v4-lead" role="alert">{load.error}</p>;
  const page = load.page;
  const saved = servicesOf(page);
  const cur = list ?? saved;
  const dirty = list !== null && JSON.stringify(cleanServices(list)) !== JSON.stringify(cleanServices(saved));
  const key = servicesKey(page.ai_content);

  const edit = (i: number, patch: Partial<SiteService>) => setList(cur.map((s, k) => (k === i ? { ...s, ...patch } : s)));

  async function save() {
    const e = servicesDraftError(cur);
    if (e) { setError(e); return; }
    setSaving(true); setError(null);
    const r = await saveSiteContent(page.id, { ...page.ai_content, [key]: cleanServices(cur) });
    setSaving(false);
    if (!r.ok) { setError(r.fieldErrors?.[key] ?? r.error); return; }
    set({ ...page, ai_content: r.ai_content });
    setList(null);
    toast('השירותים נשמרו באתר');
    onClose();
  }

  async function polish(i: number) {
    if (dirty || polishing !== null) return;
    setPolishing(i); setError(null); setPolished(null);
    try {
      const r = await authFetch(`/api/landing/${encodeURIComponent(page.id)}/regenerate-text`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sectionName: `services.${i}`, cost: COST }),
      });
      const b = await r.json().catch(() => ({})) as { ai_content?: SitePageData['ai_content']; error?: string };
      if (!r.ok || !b.ai_content) { setError(b.error ?? 'שיפור הניסוח לא הצליח. הקרדיט לא ירד.'); return; }
      setPolished({ i, before: saved[i] });
      set({ ...page, ai_content: b.ai_content });
    } catch { setError('שיפור הניסוח לא הצליח. בדקו את החיבור לאינטרנט ונסו שוב.'); }
    finally { setPolishing(null); }
  }

  async function undo() {
    if (!polished) return;
    const next = saved.map((s, k) => (k === polished.i ? polished.before : s));
    const r = await saveSiteContent(page.id, { ...page.ai_content, [key]: next });
    if (!r.ok) { setError(r.error); return; }
    set({ ...page, ai_content: r.ai_content });
    setPolished(null);
    toast('הנוסח הקודם חזר');
  }

  return (
    <div data-sheet="services">
      <p className="v4-lead">מה שתשמרו כאן מופיע באתר, באותו סדר.</p>
      <ol className="v4-svc">
        {cur.map((s, i) => {
          const name = s.title || `שירות ${i + 1}`;
          return (
            <li key={i} className="v4-card v4-svc-row">
              <label className="v4f-label" htmlFor={`svc-t-${i}`}>שם השירות</label>
              <input id={`svc-t-${i}`} className="v4f-input" value={s.title} maxLength={120} onChange={(e) => edit(i, { title: e.target.value })} dir="auto" />
              <label className="v4f-label" htmlFor={`svc-d-${i}`}>תיאור קצר</label>
              <textarea id={`svc-d-${i}`} className="v4f-input" rows={2} value={s.description} maxLength={600} onChange={(e) => edit(i, { description: e.target.value })} dir="auto" />
              {polished?.i === i && (
                <div className="v4-svc-was" role="status">
                  <p><b>היה:</b> {polished.before.title}{polished.before.description ? ` · ${polished.before.description}` : ''}</p>
                  <button type="button" className="v4-btn v4-sec v4-sm" onClick={() => void undo()}>החזרת הנוסח הקודם</button>
                </div>
              )}
              <div className="v4-svc-acts">
                <button type="button" className="v4-btn v4-sec v4-sm" disabled={dirty || polishing !== null || !s.title.trim()} onClick={() => void polish(i)}
                  aria-label={`שיפור הניסוח של ${name}, ${creditsInWords(COST)}`}>
                  {polishing === i ? <Loader2 size={18} className="v4-spin" aria-hidden /> : <Sparkles size={18} aria-hidden />}
                  {polishing === i ? 'מנסחים…' : `שיפור הניסוח · ${creditsInWords(COST)}`}
                </button>
                <span className="v4-svc-move">
                  <button type="button" className="v4-icon-btn" disabled={i === 0} onClick={() => setList(moveService(cur, i, -1))} aria-label={`הזזת ${name} למעלה`}><ArrowUp size={20} aria-hidden /></button>
                  <button type="button" className="v4-icon-btn" disabled={i === cur.length - 1} onClick={() => setList(moveService(cur, i, 1))} aria-label={`הזזת ${name} למטה`}><ArrowDown size={20} aria-hidden /></button>
                  <button type="button" className="v4-icon-btn" onClick={() => setList(removeService(cur, i))} aria-label={`הסרת ${name}`}><Trash2 size={20} aria-hidden /></button>
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      {cur.length === 0 && <p className="v4-sub">באתר עוד אין שירותים.</p>}
      <button type="button" className="v4-btn v4-sec v4-mt" disabled={cur.length >= SERVICES_MAX} onClick={() => setList(addService(cur))}>
        <Plus size={20} aria-hidden />הוספת שירות
      </button>
      {cur.length >= SERVICES_MAX && <p className="v4-sub">אפשר עד {SERVICES_MAX} שירותים באתר.</p>}
      {dirty && <p className="v4-sub v4-mt">שיפור הניסוח נפתח אחרי שתשמרו את השינויים.</p>}
      <p className="v4-sub v4-mt">את התמונות של השירותים מחליפים <a href={editorHref(site.slug, 'services')}>בעריכה ישר על האתר</a>.</p>
      {error && <p className="v4f-err" role="alert">{error}</p>}
      <div className="v4-sh-foot-in">
        <button type="button" className="v4-btn v4-pri" disabled={saving} onClick={() => (dirty ? void save() : onClose())} data-services-save>
          {saving ? <><Loader2 size={20} className="v4-spin" aria-hidden />שומרים…</> : dirty ? 'שמירה' : 'סגירה'}
        </button>
      </div>
    </div>
  );
}

function GoogleList({ seo, site }: { seo: SeoData; site: V4Page | null }) {
  const profile = useGbpProfile(seo.preview, true);
  return (
    <>
      <p className="v4-lead">רשימה אחת: מה שתשמרו כאן מתעדכן בכרטיס בגוגל, וממנה נכתבים השירותים באתר. "שיפור הניסוח" כלול, עד 3 ביום.</p>
      <GoogleFields state={profile} fields={['services']} pageSlug={site?.slug ?? null} />
      {site && <p className="v4-sub v4-mt">הטקסט והתמונה של כל שירות באתר: <a href={editorHref(site.slug, 'services')}>עריכה ישר על האתר</a>.</p>}
    </>
  );
}

/** "שירותים באתר": the same sheet from "האתר שלי" and from the home's "שירותים" shortcut. */
export default function ServicesSheet({ open, onClose, site, seo }: { open: boolean; onClose: () => void; site: V4Page | null; seo: SeoData | null }) {
  const google = !!seo && isApproved(seo.auto);
  return (
    <Sheet open={open} title="שירותים באתר" onClose={onClose}>
      {google ? <GoogleList seo={seo!} site={site} />
        : site ? <SiteList site={site} onClose={onClose} />
          : <p className="v4-lead">עוד אין לכם אתר. אחרי שתיצרו אותו, משנים כאן את השירותים.</p>}
    </Sheet>
  );
}
