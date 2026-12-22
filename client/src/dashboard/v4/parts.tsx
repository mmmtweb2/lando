import { useEffect, useState, type ReactNode } from 'react';
import { Copy, Download, MessageCircle, PenLine, Share2 } from 'lucide-react';
import { authFetch } from '../../lib/api';
import { shareUrl } from '../../lib/pageUrl';
import { FieldCard, PhotosSection, type Ctx as FieldCtx } from '../v3/autopilot/GoogleProfile';
import { useGbpProfile, type GbpProfileState } from '../v3/autopilot/useGbpProfile';
import { LoadError, Notice } from '../v3/autopilot/bits';
import NextPostCard, { PostHistory } from '../v3/autopilot/NextPostCard';
import CardSteps, { type CardNotice, type Step } from '../v3/autopilot/CardSteps';
import { isApproved } from '../v3/autopilot/mode';
import type { FieldKey, ProfileField } from '../v3/autopilot/profileTypes';
import type { TruthHours } from '../v3/autopilot/types';
import { Skeleton } from '../ui';
import { editorHref, type EditorFocus } from './routing';
import { useToast } from './ui';
import type { SeoData, V4Page } from './types';

// The sheet contents that more than one area opens (one action = one place; the home's shortcuts open the SAME
// sheet as the row in its area). Each wraps an existing editor of the earlier dashboard.

/** One or more fields of the Google listing, each with its own "שמירה" (GoogleProfile.tsx FieldCard). */
export function GoogleFields({ state, fields, pageSlug, autoEdit = true }: { state: GbpProfileState; fields: FieldKey[]; pageSlug: string | null; autoEdit?: boolean }) {
  const { profile } = state;
  if (profile.status === 'loading') return <div aria-busy="true" aria-label="טוען"><Skeleton className="h-40 !rounded-[18px]" /></div>;
  if (profile.status === 'error') return <LoadError text={profile.error} onRetry={state.reload} />;
  const p = profile.data;
  return (
    <div className="v4-fields dv3-skin">
      {!p.syncEnabled && <Notice kind="info">השינויים נשמרים כאן. בקרוב הם יעברו לגוגל לבד.</Notice>}
      {fields.map((k) => {
        const f = p.fields[k];
        if (!f) return null;
        if (k === 'attributes' && !p.attributeItems.length) return <p key={k} className="v4-lead">גוגל עוד לא הציעה פרטים כאלה לעסק שלכם.</p>;
        const ctx: FieldCtx = { items: p.attributeItems, holidays: p.holidays, hours: (p.fields.hours?.ours ?? []) as TruthHours[], pageSlug };
        return <FieldCard key={k} k={k} f={f as ProfileField<typeof k>} state={state} ctx={ctx} autoEdit={autoEdit && fields.length === 1} />;
      })}
    </div>
  );
}

/** The same fields, loading the listing by itself (the home's shortcuts). */
export function GoogleFieldsLoader({ seo, fields, pageSlug }: { seo: SeoData; fields: FieldKey[]; pageSlug: string | null }) {
  const state = useGbpProfile(seo.preview, true);
  if (!isApproved(seo.auto)) return <p className="v4-lead">אחרי שתאשרו את פרטי העסק, משנים את זה כאן, ומתעדכן גם בגוגל וגם באתר.</p>;
  return <GoogleFields state={state} fields={fields} pageSlug={pageSlug} />;
}

export function GooglePhotos({ state, pageSlug }: { state: GbpProfileState; pageSlug: string | null }) {
  if (state.profile.status !== 'ok') return <GoogleFields state={state} fields={[]} pageSlug={pageSlug} />;
  return <div className="dv3-skin"><PhotosSection state={state} syncEnabled={state.profile.data.syncEnabled} pageSlug={pageSlug} /></div>;
}

/** The next post: a peek and changes before it goes out (edit / publish now / skip), and the posts that went out. */
export function PostSheet({ seo, history = true, lead }: { seo: SeoData; history?: boolean; lead?: string }) {
  return (
    <div className="dv3-skin v4-post">
      {lead && <p className="v4-lead">{lead}</p>}
      <NextPostCard auto={seo.auto} approved={isApproved(seo.auto)} title="הפוסט הבא" />
      {history && <PostHistory auto={seo.auto} />}
    </div>
  );
}

/** "פרטים לכתיבת הפוסטים": the business details' second step (areas, the standing offer, notes). */
export function PostDetails({ seo }: { seo: SeoData }) {
  const { truth } = seo.auto;
  const [step, setStep] = useState<Step>(2);
  const [notice, setNotice] = useState<CardNotice>(null);
  if (truth.status === 'loading') return <Skeleton className="h-40 !rounded-[18px]" />;
  if (truth.status === 'error') return <LoadError text={truth.error} onRetry={seo.auto.reload} />;
  if (!truth.data) return <p className="v4-lead">הפרטים יופיעו כאן אחרי שהכרטיס בגוגל יחובר וייקרא.</p>;
  return (
    <div className="dv3-skin">
      <CardSteps key={seo.auto.truthVersion} truth={truth.data} auto={seo.auto} step={step} onStep={setStep} notice={notice} onNotice={setNotice} onSettings={() => undefined} />
    </div>
  );
}

/** A QR code drawn in the browser (the `qrcode` library, loaded on demand), with a PNG download. */
export function QrImage({ url, name }: { url: string; name: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    import('qrcode').then((QR) => QR.toDataURL(url, { width: 1024, margin: 2, errorCorrectionLevel: 'M' }))
      .then((d) => { if (live) setSrc(d); }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [url]);
  return (
    <div className="v4-qr">
      {src ? <img src={src} alt={`קוד לסריקה: ${name}`} width={160} height={160} /> : <span className="v4-sub">{failed ? 'לא הצלחנו ליצור את הקוד לסריקה' : 'יוצרים את הקוד…'}</span>}
      {src && <a className="v4-btn v4-sec v4-sm" href={src} download={`qr-${name.replace(/\s+/g, '-')}.png`}><Download size={18} aria-hidden />הורדת הקוד לסריקה</a>}
    </div>
  );
}

/** "שיתוף האתר": copy the link, send on WhatsApp, the QR code, and the phone's own share menu. */
export function ShareSite({ page }: { page: V4Page }) {
  const toast = useToast();
  const url = shareUrl(page.slug, page.subdomain);
  if (page.status !== 'published') return <p className="v4-lead">אפשר לשתף את האתר אחרי שהוא פורסם. עד אז הוא פתוח רק לכם.</p>;
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('הקישור הועתק'); } catch { toast('לא הצלחנו להעתיק. הקישור מופיע כאן למעלה.'); } };
  const canShare = typeof navigator !== 'undefined' && !!navigator.share;
  return (
    <div className="v4-share">
      <p className="v4-url" dir="ltr">{url.replace(/^https?:\/\//, '')}</p>
      <div className="v4-btns">
        <button type="button" className="v4-btn v4-pri" onClick={() => void copy()}><Copy size={20} aria-hidden />העתקת הקישור לאתר</button>
        <a className="v4-btn v4-sec" href={`https://wa.me/?text=${encodeURIComponent(`${page.business_name}: ${url}`)}`} target="_blank" rel="noopener noreferrer"><MessageCircle size={20} aria-hidden />שליחה בוואטסאפ<span className="sr-only"> (נפתח בלשונית חדשה)</span></a>
        {canShare && <button type="button" className="v4-btn v4-sec" onClick={() => { void navigator.share({ title: page.business_name, url }).catch(() => undefined); }}><Share2 size={20} aria-hidden />שיתוף</button>}
      </div>
      <h3 className="v4-sec-h">קוד לסריקה</h3>
      <p className="v4-sub">להדפסה על כרטיס ביקור או בחלון הראווה.</p>
      <QrImage url={url} name={page.business_name} />
    </div>
  );
}

/** A pages-only shortcut that edits the site itself (no Google listing): one line, one button to the editor. */
export function EditorPointer({ page, focus, text, cta }: { page: V4Page | null; focus: EditorFocus; text: string; cta: string }) {
  if (!page) return <p className="v4-lead">עוד אין לכם אתר. אחרי שתיצרו אותו, משנים את זה כאן.</p>;
  return (
    <div>
      <p className="v4-lead">{text}</p>
      <a className="v4-btn v4-pri" href={editorHref(page.slug, focus)}><PenLine size={20} aria-hidden />{cta}</a>
      <p className="v4-sub v4-mt">השינויים נשמרים רק כשתלחצו "שמירת השינויים" בעורך.</p>
    </div>
  );
}

/** The saved business the review tools hang on (the sign, the widget): id and name. */
export function useSavedBusiness(fetcher: (u: string) => Promise<Response> = authFetch, name: string | null = null): { status: 'loading' | 'none' | 'ok'; id: string | null; reload: () => void } {
  const [st, setSt] = useState<{ status: 'loading' | 'none' | 'ok'; id: string | null }>({ status: 'loading', id: null });
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    fetcher('/api/seo/businesses').then((r) => (r.ok ? r.json() : { businesses: [] }))
      .then((b: { businesses?: { id: string; name: string; google_place_id: string | null }[] }) => {
        if (!live) return;
        const list = (b.businesses ?? []).filter((x) => !!x.google_place_id);
        const norm = (s: string) => s.replace(/["'׳״`.,\-–\s]+/g, '').toLowerCase();
        const pick = (name ? list.find((x) => norm(x.name) === norm(name)) : undefined) ?? list[0];
        setSt(pick ? { status: 'ok', id: pick.id } : { status: 'none', id: null });
      })
      .catch(() => { if (live) setSt({ status: 'none', id: null }); });
    return () => { live = false; };
  }, [fetcher, name, tick]);
  return { ...st, reload: () => { setSt({ status: 'loading', id: null }); setTick((t) => t + 1); } };
}

export function Btns({ children }: { children: ReactNode }) { return <div className="v4-btns">{children}</div>; }
