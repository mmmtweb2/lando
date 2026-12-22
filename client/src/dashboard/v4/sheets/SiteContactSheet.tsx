// The dashboard's way into the one contact sheet (README part 176): it reads the site, and for an account whose
// site is linked to its Google listing it routes the phone and the hours through the business details (the
// listing's own save: Google and the site change together). Used by "האתר שלי" and by the home's shortcuts.
import { useCallback } from 'react';
import { readPageGoogle } from '../../../lib/pageGoogle';
import { useGbpProfile } from '../../v3/autopilot/useGbpProfile';
import { isApproved } from '../../v3/autopilot/mode';
import { GoogleFields } from '../parts';
import { useToast } from '../ui';
import type { SeoData, V4Page } from '../types';
import ContactSheet from './ContactSheet';
import { contactDraftFromPage } from './contactForm';
import { saveSiteContent, useSitePage } from './useSitePage';

/** a value in ai_content by its dotted path (contact.email) */
function setPath(obj: Record<string, unknown>, path: string, value: string): Record<string, unknown> {
  const [head, ...rest] = path.split('.');
  if (!rest.length) return { ...obj, [head]: value };
  const child = (obj[head] && typeof obj[head] === 'object' ? obj[head] : {}) as Record<string, unknown>;
  return { ...obj, [head]: setPath(child, rest.join('.'), value) };
}

function Inner({ site, seo, onClose }: { site: V4Page; seo: SeoData | null; onClose: () => void }) {
  const toast = useToast();
  const { load, set } = useSitePage(site.slug);
  const page = load.status === 'ok' ? load.page : null;
  const google = page ? readPageGoogle(page.google) : null;
  const linked = !!seo && isApproved(seo.auto) && !!page?.google?.linked;
  const profile = useGbpProfile(seo?.preview ?? false, linked);
  const prof = profile.profile.status === 'ok' ? profile.profile.data : null;
  const phones = (prof?.fields.phone?.ours ?? null) as string[] | null;

  const saveSite = useCallback(async (changes: Record<string, string>) => {
    if (!page) return { ok: false as const };
    let content = page.ai_content as Record<string, unknown>;
    for (const [k, v] of Object.entries(changes)) content = setPath(content, k, v);
    const r = await saveSiteContent(page.id, content);
    if (!r.ok) return { ok: false as const, error: r.error, fieldErrors: r.contactErrors };
    set({ ...page, ai_content: r.ai_content });
    return { ok: true as const };
  }, [page, set]);

  const googlePhone = linked && prof ? async (phone: string) => {
    const r = await profile.save('phone', [phone, ...(phones ?? []).slice(1)]);
    return r.ok ? null : r.message;
  } : null;

  const loading = load.status === 'loading' || (linked && profile.profile.status === 'loading');
  const loadError = load.status === 'error' ? load.error : null;
  const draft = page ? contactDraftFromPage(page) : null;
  // a linked site shows the listing's phone: the sheet starts from it
  const initial = draft ? { ...draft, phone: (phones?.[0] ?? google?.facts?.phone ?? '') || draft.phone } : null;
  const hasLink = !!(page?.external_link && /^https?:\/\//i.test(page.external_link));

  return (
    <ContactSheet
      open onClose={onClose}
      loading={loading || (!initial && !loadError)} loadError={loadError}
      initial={initial ?? { phone: '', whatsapp: '', email: '', address: '', business_hours: '', cta_type: 'whatsapp' }}
      hasLink={hasLink}
      saveSite={saveSite}
      googlePhone={googlePhone}
      locked={linked ? { address: google?.facts?.address || null, phone: !prof ? google?.facts?.phone || null : null } : undefined}
      lockedNote={<>הכתובת מגיעה מהכרטיס בגוגל, ומשנים אותה בגוגל עצמה (גוגל › "שם, כתובת וסוג העסק הראשי").</>}
      hoursSlot={linked && prof ? <GoogleFields state={profile} fields={['hours', 'specialHours']} pageSlug={site.slug} autoEdit={false} /> : undefined}
      onSaved={() => { toast('פרטי הקשר נשמרו'); onClose(); }}
    />
  );
}

/** "פרטי קשר והכפתור הראשי": the one sheet, from "האתר שלי" and from the home's "טלפון ווואטסאפ" / "שעות פתיחה". */
export default function SiteContactSheet({ open, onClose, site, seo }: { open: boolean; onClose: () => void; site: V4Page | null; seo: SeoData | null }) {
  if (!open) return null;
  if (!site) {
    return (
      <ContactSheet open onClose={onClose} loadError="עוד אין לכם אתר. אחרי שתיצרו אותו, משנים כאן את פרטי הקשר."
        initial={{ phone: '', whatsapp: '', email: '', address: '', business_hours: '', cta_type: 'whatsapp' }} hasLink={false} saveSite={async () => ({ ok: false })} />
    );
  }
  return <Inner site={site} seo={seo} onClose={onClose} />;
}
