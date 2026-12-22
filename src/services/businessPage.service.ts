// GX-07 "זה האתר של העסק" (README part 176): an existing site of the account becomes THE business's site.
//
// seoPageAddon.businessPageId decides which site is the business's own (the Google reviews on it, the card's phone
// and hours, photos both ways, the site in the card's "אתר" button, "עדכון האתר לפי פרטי העסק"). Until now it
// knew only the included page that was claimed, or a page created from the card ("צרו לי דף"), so a site made in
// the wizard, or before the account took the promotion product, never became the business's site.
//
// The owner's choice is recorded the same way a page created from the card is: one line in the activity log
// (kind 'business_page_set', ref 'page:<id>'), which businessPageId reads newest first next to 'page_created'.
// No migration, no billing change: the included page's claim (which page is published free under the
// subscription) is never moved. When a claimed included page exists, IT is the business's site, and choosing
// another one is refused with an explanation instead of silently doing nothing.
//
// Idempotent: choosing the site that already is the business's site changes nothing and answers changed=false.

import { supabase } from '../config/supabase';
import { businessPageId, getClaim } from './seoPageAddon.service';
import { hasProduct } from './entitlements.service';

export class BusinessPageFailure extends Error {
  constructor(public code: 'bad_request' | 'not_found' | 'child' | 'no_promotion' | 'included', message: string) { super(message); }
}

export interface BusinessPageDeps {
  page: (id: string) => Promise<{ owner_email: string | null; parent_id: string | null } | null>;
  /** seoPageAddon.businessPageId */
  current: (owner: string) => Promise<string | null>;
  /** the included page the account claimed, when it still exists and is the account's (null = none) */
  claimed: (owner: string) => Promise<string | null>;
  hasPromotion: (owner: string) => Promise<boolean>;
  /** writes the choice (newest wins); false = it could not be written */
  record: (owner: string, pageId: string) => Promise<boolean>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const BUSINESS_PAGE_ACTIVITY = { kind: 'business_page_set', title: 'חיברתי את האתר לכרטיס בגוגל', detail: 'מעכשיו הביקורות מגוגל, הטלפון והשעות מהכרטיס מופיעים באתר הזה.' } as const;

export async function setBusinessPage(owner: string, pageId: string, deps: BusinessPageDeps = realBusinessPageDeps): Promise<{ pageId: string; changed: boolean; previous: string | null }> {
  const me = owner.trim().toLowerCase();
  if (!UUID.test(pageId)) throw new BusinessPageFailure('bad_request', 'בקשה לא תקינה.');
  const page = await deps.page(pageId);
  // someone else's site is "not found": no hint that the id exists
  if (!page || (page.owner_email ?? '').toLowerCase() !== me) throw new BusinessPageFailure('not_found', 'האתר לא נמצא.');
  if (page.parent_id) throw new BusinessPageFailure('child', 'עמוד לחיפוש לא יכול להיות האתר של העסק. בחרו את האתר עצמו.');
  if (!(await deps.hasPromotion(me))) throw new BusinessPageFailure('no_promotion', 'האפשרות הזו שייכת לקידום בגוגל.');
  const previous = await deps.current(me);
  if (previous === pageId) return { pageId, changed: false, previous };
  const claimed = await deps.claimed(me);
  if (claimed && claimed !== pageId) {
    throw new BusinessPageFailure('included', 'האתר שכלול במנוי הוא האתר של העסק. אפשר לערוך אותו, או לכתוב לנו ונחליף.');
  }
  if (!(await deps.record(me, pageId))) throw new Error('business page choice not written');
  return { pageId, changed: true, previous };
}

export const realBusinessPageDeps: BusinessPageDeps = {
  page: async (id) => {
    const { data } = await supabase.from('landing_pages').select('owner_email, parent_id').eq('id', id).maybeSingle();
    return (data as { owner_email: string | null; parent_id: string | null } | null) ?? null;
  },
  current: (owner) => businessPageId(owner),
  claimed: async (owner) => {
    const c = await getClaim(owner);
    if (!c) return null;
    const { data } = await supabase.from('landing_pages').select('id, owner_email, parent_id').eq('id', c.page_id).maybeSingle();
    const p = data as { owner_email: string | null; parent_id: string | null } | null;
    return p && (p.owner_email ?? '').toLowerCase() === owner && !p.parent_id ? c.page_id : null;
  },
  hasPromotion: (owner) => hasProduct(owner, 'seo_autopilot'),
  record: async (owner, pageId) => {
    const ref = `page:${pageId}`;
    // the unique index (owner, kind, ref) keeps one line per site: an earlier choice of the same site is replaced
    // so it becomes the newest again (businessPageId reads newest first)
    await supabase.from('seo_activity').delete().eq('owner_email', owner).eq('kind', BUSINESS_PAGE_ACTIVITY.kind).eq('ref', ref);
    const { error } = await supabase.from('seo_activity').insert({
      owner_email: owner, kind: BUSINESS_PAGE_ACTIVITY.kind, title: BUSINESS_PAGE_ACTIVITY.title, detail: BUSINESS_PAGE_ACTIVITY.detail, ref,
    });
    if (error) { console.error('[BUSINESS_PAGE] record failed:', error.message.slice(0, 160)); return false; }
    return true;
  },
};
