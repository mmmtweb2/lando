// "צבעים" from the dashboard (README part 176): the ready palettes and "מהלוגו", with a live mini-preview of the
// site, saved with the editor's own save (PATCH /api/landing/:id). "צבע אחר…" opens the editor at focus=colors
// (the own-colour pickers and the readability check live there). The palettes, the logo's colours and the
// readability rule are the editor's (lib/brandColors.ts, POST /api/landing/:id/logo-colors), not new ones.
import { useState } from 'react';
import { AlertTriangle, Check, Image as ImageIcon, Loader2, Palette } from 'lucide-react';
import { authFetch } from '../../../lib/api';
import { PRESET_PALETTES, normalizeHex, primaryTooLight, readablePrimary, surfaceShades, tintSurface, usableSurface } from '../../../lib/brandColors';
import { currentColors, withColors } from '../../../lib/siteColors';
import { foundSwatches, monoNote, type LogoColors } from '../../../lib/logoColors';
import { editorHref } from '../routing';
import { Sheet, useToast } from '../ui';
import { heroImageOf, saveSiteContent, useSitePage, type SitePageData } from './useSitePage';
import type { V4Page } from '../types';
import './sheets.css';

// surface: the site's background tint that goes with the pair (README part 183); null = the default background.
type Pick2 = { primary: string; accent: string; name: string; surface: string | null };
type LogoState = { kind: 'idle' } | { kind: 'loading' } | { kind: 'error'; text: string } | { kind: 'ready'; pick: Pick2; data: LogoColors };

const onColor = (hex: string) => {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55 ? '#0F172A' : '#ffffff';
};
const same = (a: Pick2 | null, p: string, x: string) => !!a && normalizeHex(a.primary) === normalizeHex(p) && normalizeHex(a.accent) === normalizeHex(x);

/** A small picture of the site in the chosen colours: the opening, the main button and the services list. */
export function SitePreview({ page, primary, accent, surface = null }: { page: SitePageData; primary: string; accent: string; surface?: string | null }) {
  const sf = usableSurface(surface);
  const shades = sf ? surfaceShades(sf) : null;
  const hero = heroImageOf(page);
  const title = String(page.ai_content?.hero?.title ?? page.business_name);
  const cta = String(page.ai_content?.hero?.primary_cta_text ?? page.ai_content?.contact?.cta_text ?? 'קביעת תור בוואטסאפ');
  const services = ((page.ai_content?.services_or_benefits ?? page.ai_content?.services ?? []) as { title?: string }[]).slice(0, 3);
  return (
    <div className="v4-mini" aria-label="תצוגה מקדימה של האתר בצבעים שבחרתם" role="img" style={{ ['--mp' as string]: primary, ['--ma' as string]: accent, ...(shades ? { ['--ms' as string]: shades.page, ['--ms-alt' as string]: shades.alt, color: shades.text.head } : {}) }}>
      <div className="v4-mini-top">
        {page.logo_url ? <img src={page.logo_url} alt="" /> : <span aria-hidden>{page.business_name.charAt(0)}</span>}
        <b>{page.business_name}</b>
      </div>
      <div className="v4-mini-hero" style={hero ? { backgroundImage: `linear-gradient(0deg, rgba(0,0,0,.55), rgba(0,0,0,.15)), url("${hero}")` } : { background: `linear-gradient(135deg, ${primary}, ${primary}cc)` }}>
        <p>{title}</p>
        <span className="v4-mini-cta" style={{ background: primary, color: onColor(primary) }}>{cta}</span>
      </div>
      {services.length > 0 && (
        <ul className="v4-mini-svc">
          {services.map((s, i) => <li key={i}><i style={{ background: accent }} aria-hidden />{s.title}</li>)}
        </ul>
      )}
    </div>
  );
}

function Body({ site, onClose }: { site: V4Page; onClose: () => void }) {
  const toast = useToast();
  const { load, set } = useSitePage(site.slug);
  const [pick, setPick] = useState<Pick2 | null>(null);
  const [logo, setLogo] = useState<LogoState>({ kind: 'idle' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (load.status === 'loading') return <p className="v4-lead" role="status">טוענים את האתר…</p>;
  if (load.status === 'error') return <p className="v4-lead" role="alert">{load.error}</p>;
  const page = load.page;
  const now = currentColors(page.ai_content);
  const shown: Pick2 = pick ?? { ...now, name: '' };
  const tooLight = primaryTooLight(shown.primary);

  async function fromLogo() {
    if (!page.logo_url || logo.kind === 'loading') return;
    setLogo({ kind: 'loading' });
    try {
      const r = await authFetch(`/api/landing/${encodeURIComponent(page.id)}/logo-colors`, { method: 'POST' });
      const b = await r.json().catch(() => ({})) as Partial<LogoColors> & { error?: string };
      if (!r.ok || !b.suggestion) throw new Error(b.error ?? 'לא הצלחנו לקרוא את הלוגו.');
      const p: Pick2 = { primary: b.suggestion.primary, accent: b.suggestion.accent, name: 'מהלוגו', surface: b.suggestion.surface ?? null };
      setLogo({ kind: 'ready', pick: p, data: { ...b, colors: b.colors ?? [], suggestion: b.suggestion } });
      setPick(p);
    } catch (e) { setLogo({ kind: 'error', text: e instanceof Error ? e.message : 'לא הצלחנו לקרוא את הלוגו.' }); }
  }

  async function save() {
    if (!pick) { onClose(); return; }
    setSaving(true); setError(null);
    const r = await saveSiteContent(page.id, withColors(page.ai_content, { primary: pick.primary, accent: pick.accent, surface: pick.surface }, now.primary));
    setSaving(false);
    if (!r.ok) { setError(r.error); return; }
    set({ ...page, ai_content: r.ai_content });
    toast(pick.surface ? 'הצבעים והרקע נשמרו. כך לקוחות רואים את האתר עכשיו.' : 'הצבעים נשמרו. כך לקוחות רואים את האתר עכשיו.');
    onClose();
  }

  const logoPick = logo.kind === 'ready' ? logo.pick : null;
  return (
    <div className="v4-colors" data-sheet="colors">
      <p className="v4-lead">בחרו ערכה וראו את האתר משתנה. שום דבר לא נשמר עד "שמירה".</p>
      <SitePreview page={page} primary={shown.primary} accent={shown.accent} surface={shown.surface} />
      <div className="v4-swatches" role="radiogroup" aria-label="ערכות צבעים">
        {PRESET_PALETTES.map((p) => {
          const on = same(pick, p.primary, p.accent) || (!pick && same({ ...now, name: '' }, p.primary, p.accent));
          const sf = tintSurface(p.primary, p.accent);
          return (
            <button key={p.id} type="button" role="radio" aria-checked={on} className="v4-swatch" onClick={() => setPick({ primary: p.primary, accent: p.accent, name: p.name, surface: sf })}>
              <span className="v4-dots" aria-hidden><i style={{ background: p.primary }} /><i style={{ background: p.accent }} />{sf && <i className="v4-dot-sf" style={{ background: sf }} />}</span>
              <span>{p.name}</span>
              {on && <Check size={18} className="v4-swatch-on" aria-hidden />}
            </button>
          );
        })}
        <button type="button" role="radio" aria-checked={!!logoPick && same(pick, logoPick.primary, logoPick.accent)} className="v4-swatch" data-logo-colors
          disabled={!page.logo_url || logo.kind === 'loading'} onClick={() => void fromLogo()} aria-describedby={!page.logo_url ? 'v4-nologo' : undefined}>
          {logoPick
            ? <span className="v4-dots" aria-hidden><i style={{ background: logoPick.primary }} /><i style={{ background: logoPick.accent }} />{logoPick.surface && <i className="v4-dot-sf" style={{ background: logoPick.surface }} />}</span>
            : <span className="v4-dots" aria-hidden>{logo.kind === 'loading' ? <Loader2 size={20} className="v4-spin" /> : <ImageIcon size={20} />}</span>}
          <span>{logo.kind === 'loading' ? 'קוראים את הלוגו…' : 'מהלוגו'}</span>
        </button>
      </div>
      {!page.logo_url && <p id="v4-nologo" className="v4-sub">באתר עוד אין לוגו. <a href={editorHref(site.slug, 'logo')}>העלאת לוגו בעורך</a>, ואז אפשר לקחת ממנו צבעים.</p>}
      {logo.kind === 'error' && <p className="v4-sub" role="alert">{logo.text}</p>}
      {logo.kind === 'ready' && (
        <div className="v4-card v4-found" data-logo-found>
          <p className="v4-found-title">הצבעים שמצאנו בלוגו</p>
          <div className="v4-found-row">
            {foundSwatches(logo.data).map((sw) => (
              <span key={sw.color} className="v4-found-sw" data-found-swatch={sw.label ?? 'logo'}>
                <i style={{ background: sw.color }} aria-label={sw.label ? `צבע הרקע של הלוגו ${sw.color}` : `צבע ${sw.color}`} role="img" />
                {sw.label && <small>{sw.label}</small>}
              </span>
            ))}
          </div>
          {monoNote(logo.data) && <p className="v4-sub" data-mono-note>{monoNote(logo.data)}</p>}
          {logo.data.suggestion.from === 'background' && logo.data.suggestion.surface && <p className="v4-sub" data-surface-note>גם הרקעים של האתר יקבלו את גוון הרקע של הלוגו.</p>}
          {!!logo.data.options?.length && (
            <div className="v4-swatches" role="radiogroup" aria-label="זוגות צבעים ללוגו בשחור" data-mono-options>
              {logo.data.options.map((o) => (
                <button key={o.id} type="button" role="radio" aria-checked={same(pick, o.primary, o.accent)} className="v4-swatch" onClick={() => setPick({ primary: o.primary, accent: o.accent, name: o.name, surface: tintSurface(o.primary, o.accent) })}>
                  <span className="v4-dots" aria-hidden><i style={{ background: o.primary }} /><i style={{ background: o.accent }} /><i className="v4-dot-sf" style={{ background: tintSurface(o.primary, o.accent) ?? '#ffffff' }} /></span>
                  <span>{o.name}</span>
                  {same(pick, o.primary, o.accent) && <Check size={18} className="v4-swatch-on" aria-hidden />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      {tooLight && (
        <div className="v4-card v4-banner" data-tone="warn" role="alert">
          <p><AlertTriangle size={18} aria-hidden /> הצבע הראשי בהיר מדי: טקסט לבן עליו יהיה קשה לקריאה.</p>
          <button type="button" className="v4-btn v4-sec v4-auto" onClick={() => setPick({ ...shown, primary: readablePrimary(shown.primary) })}>התאמה אוטומטית</button>
        </div>
      )}
      <a className="v4-btn v4-sec v4-mt" href={editorHref(site.slug, 'colors')}><Palette size={20} aria-hidden />צבע אחר…</a>
      <p className="v4-sub v4-mt">"צבע אחר" פותח את העורך באותה לשונית, עם בחירת צבע חופשית.</p>
      {error && <p className="v4-sub" role="alert">{error}</p>}
      <div className="v4-sh-foot v4-sh-foot-in">
        <button type="button" className="v4-btn v4-pri" disabled={saving} onClick={() => void save()} data-colors-save>
          {saving ? <><Loader2 size={20} className="v4-spin" aria-hidden />שומרים…</> : pick ? 'שמירה' : 'סגירה'}
        </button>
      </div>
    </div>
  );
}

/** The "צבעים" sheet: the same one from the home's shortcut and from "האתר שלי". */
export default function ColorsSheet({ open, onClose, site }: { open: boolean; onClose: () => void; site: V4Page | null }) {
  return (
    <Sheet open={open} title="צבעי האתר" onClose={onClose}>
      {site ? <Body site={site} onClose={onClose} /> : <p className="v4-lead">עוד אין לכם אתר. אחרי שתיצרו אותו, בוחרים כאן את הצבעים.</p>}
    </Sheet>
  );
}
