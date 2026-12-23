import { randomBytes } from 'crypto';
import { isActiveMember } from '../services/teamAccess.service';
import { Request, Response } from 'express';
import { supabase } from '../config/supabase';
import { generateAiContent, regenerateSectionText, checkBusinessCoherence, suggestIntakeQuestions, type AiContent } from '../services/ai.service';
import { processAndSave, processAndSaveLogo, generateAndOptimizeFalImage } from '../services/image.service';
import { checkAndDeductCredits, refundCredits } from '../services/credits.service';
import { CREDIT_COSTS } from '../config/credits';
import { ensureUserProfile, type MinimalProfile } from '../services/profile.service';
import {
  canPublishFromBalance, consumeMonthlyCreate, consumePageCredit, getAccountStatus, refundPageCredit,
} from '../services/billing.service';
import { getSubscription, pageAccessFor } from '../services/seoSubscription.service';
import { canUseAddon, claimAddonPage, reconcileAddonPage, releaseAddonClaim, type AddonAccess } from '../services/seoPageAddon.service';
import { grantReferralBonusOnFirstPublish } from '../services/referral.service';
import { trackPageView, trackPageCtaClick } from '../services/analytics.service';
import { logFunnelEvent } from '../services/funnel.service';
import { draftDeleteAt, keepDraft, touchDraft } from '../services/draftCleanup.service';
import { hasProduct } from '../services/entitlements.service';
import { assignSubdomain, canonicalUrl } from '../services/subdomain.service';
import { deleteLeadsForPageTree } from '../services/pageTree.service';
import { getExternalLeads } from '../services/externalLeads.service';
import { FollowupFailure, followupKey, followupKindOf, followupsFor, markContacted } from '../services/leadFollowups.service';
import { isLeadEventType, recordLeadEvent, SMOKE_SOURCE } from '../services/leadEvents.service';
import { optionalHttpUrl } from '../utils/safeUrl';
import { INPUT_MESSAGES, validatePageInput, type PageInputDraft } from '../shared/pageInput';
import { editErrorBody, inputErrorBody, validateContentEdit } from '../utils/pageEditInput';
import { serverError } from '../utils/httpErrors';
import { isPausedRow, pausedBody, publicGate, readPausedAt } from '../services/sitePause.service';
import { inheritSiteDesign } from '../services/childDesign';
import { loadTranslations, ownerTranslations, publicTranslations } from '../services/landingTranslations.service';
import { isMissingTranslationsTable } from '../services/landingLanguages';
import { applyImageSlot, clearImageSlot, parseSlot, keepOwnerExtras, type AiStore, type ImageStore } from '../services/imageSlots';
import { processPhoto, processUploadedPhotos, type ImageWarning } from '../services/landingImages';
import { defaultHiddenSections, detectCategory, isCategoryId, isMissingCategoryColumn, normalizeCategory, templateFor, withCategoryColumns } from '../services/pageCategory';
import { carryOverOwnerData } from '../services/healthCopy';
import { buildRegenImagePrompt, buildServiceImagePrompt, businessTextOf, categoryForImages, type ImagePromptInput } from '../services/aiImagePrompt';
import { googleBlockForPage, onPagePhotosAdded } from '../services/pageGoogle.service';
import { cardForPage, refreshablePageIds } from '../services/pageRefresh.service';
import { reportFailure } from '../services/alerts';

export async function getAllLandingPages(_req: Request, res: Response): Promise<void> {
  const { data, error } = await supabase
    .from('landing_pages')
    .select(
      'id, slug, business_name, created_at, image_source, logo_url, enable_form, status, ' +
      'owner_email, expires_at, renewal_reminder_30_at, renewal_reminder_7_at, renewal_reminder_0_at',
    )
    .order('created_at', { ascending: false });

  if (error) {
    serverError(res, error, '[LANDING]');
    return;
  }

  res.json(data);
}

export async function getMyPages(req: Request, res: Response): Promise<void> {
  // Identity comes from the verified token (requireAuth), not a spoofable query param.
  const email = req.authEmail;
  if (!email) {
    res.status(401).json({ error: 'נדרשת התחברות.' });
    return;
  }

  const BASE = 'id, slug, subdomain, business_name, created_at, logo_url, image_source, status, published_at, expires_at, frozen_at, renewal_count, view_count, cta_click_count, draft_clock_at, draft_warning_30d_at';
  const mine = (cols: string) => supabase
    .from('landing_pages')
    .select(cols)
    .eq('owner_email', email)
    .is('parent_id', null) // child SEO pages are not listed as pages of their own
    .order('created_at', { ascending: false });
  // renewal_opt_out_at comes with migration 051; before it the list is read without it.
  // paused_at comes with migration 067 (README part 176): before it the list is read without it (= nothing hidden).
  let { data, error } = await mine(`${BASE}, renewal_opt_out_at, paused_at`);
  if (error && /paused_at/.test(error.message)) ({ data, error } = await mine(`${BASE}, renewal_opt_out_at`));
  if (error && /renewal_opt_out_at/.test(error.message)) ({ data, error } = await mine(BASE));

  if (error) {
    serverError(res, error, '[LANDING]');
    return;
  }

  // README part 146: the page that has a business card behind it gets "עדכון הדף לפי פרטי העסק" in its card.
  const rows = (data ?? []) as unknown as Array<{ id: string; status: string; draft_clock_at?: string | null; draft_warning_30d_at?: string | null }>;
  const refreshable = new Set(await refreshablePageIds(email, rows.map((r) => r.id)));
  // README part 175 (GX-06): when an unpublished page will be deleted, so the list can count down and offer "השארת האתר".
  const now = new Date();
  const promo = rows.some((r) => r.status === 'draft') ? await hasProduct(email, 'seo_autopilot').catch(() => true) : false;
  res.json(rows.map(({ draft_clock_at, draft_warning_30d_at, ...r }) => ({
    ...r,
    ...(refreshable.has(r.id) ? { card_refresh: true } : {}),
    delete_at: draftDeleteAt({ status: r.status, draft_clock_at, draft_warning_30d_at }, now, promo),
  })));
}

/** POST /api/landing/:id/keep — "השארת האתר": restarts the deletion clock of an unpublished page. */
export async function keepDraftPage(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try {
    const deleteAt = await keepDraft(email, req.params.id);
    if (deleteAt === null) { res.status(404).json({ error: 'האתר לא נמצא, או שכבר פורסם.', code: 'not_found' }); return; }
    res.json({ ok: true, delete_at: deleteAt });
  } catch (e) { serverError(res, e, '[LANDING]'); }
}

// Leads for all pages owned by the authenticated user. Routed through the backend
// (service-role) so the browser never needs direct DB access to the leads table.
// ── Leads feed (SEO sprint 1, stage 5) ───────────────────────────────────────
// One feed of every inquiry across all the user's pages, children included:
// contact-form leads (`leads`) + WhatsApp / call / email clicks (`lead_events`).
// 'link' events (external links: donation, purchase) are NOT inquiries — they are
// only counted, in their own card. Smoke-test events (source_url = 'smoke-test')
// are excluded here, from the feed AND from every count.
const FEED_LIMIT = 500;
const NOT_SMOKE = `source_url.is.null,source_url.neq.${SMOKE_SOURCE}`;

type FeedKind = 'form' | 'whatsapp' | 'call' | 'email';

/** UTC instant of 00:00 on the 1st of the current calendar month in Israel time. */
function israelMonthStart(now: Date): Date {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit' }).formatToParts(now);
  const y = Number(parts.find((p) => p.type === 'year')?.value);
  const m = Number(parts.find((p) => p.type === 'month')?.value);
  const guess = new Date(Date.UTC(y, m - 1, 1, 0, 0, 0));
  const off = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', timeZoneName: 'longOffset' })
    .formatToParts(guess).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+02:00';
  const mm = /GMT([+-])(\d{2}):(\d{2})/.exec(off);
  const minutes = mm ? (mm[1] === '-' ? -1 : 1) * (Number(mm[2]) * 60 + Number(mm[3])) : 120;
  return new Date(guess.getTime() - minutes * 60_000);
}

export async function getMyLeads(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) {
    res.status(401).json({ error: 'נדרשת התחברות.' });
    return;
  }

  const { data: pages, error: pagesErr } = await supabase
    .from('landing_pages')
    .select('id, slug, business_name, parent_id, hero_title:ai_content->hero->>title')
    .eq('owner_email', email);
  if (pagesErr) {
    serverError(res, pagesErr, '[LANDING]');
    return;
  }

  type PageInfo = { id: string; slug: string; business_name: string | null; parent_id: string | null; hero_title: string | null };
  const pageMap = new Map<string, PageInfo>(((pages ?? []) as unknown as PageInfo[]).map((p) => [p.id, p]));
  const ids = [...pageMap.keys()];
  const emptySummary = { month_total: 0, month_whatsapp: 0, month_call: 0, month_form: 0, month_email: 0, month_link: 0 };

  const monthStart = israelMonthStart(new Date()).toISOString();
  // Inquiries from the customer's own (non-Pagey) website, reported by the tracking snippet.
  // Never throws: without them the feed below is exactly what it always was.
  // README part 174: "חזרתי ללקוח" marks (migration 066). Never throws; before the migration there are none.
  const [ext, marks] = await Promise.all([getExternalLeads(email, monthStart), followupsFor(email)]);
  const withMarks = <T extends { id: string; kind: string }>(list: T[]) =>
    list.map((i) => ({ ...i, contacted_at: marks.get(followupKey(followupKindOf(i.kind), i.id)) ?? null }));
  if (ids.length === 0) {
    if (ext.items.length === 0) { res.json({ items: [], summary: emptySummary }); return; }
    res.json({
      items: withMarks(ext.items.slice(0, FEED_LIMIT)),
      summary: {
        ...emptySummary,
        month_total: ext.month.whatsapp + ext.month.call + ext.month.email,
        month_whatsapp: ext.month.whatsapp, month_call: ext.month.call, month_email: ext.month.email,
      },
    });
    return;
  }

  const countEvents = (type: string) =>
    supabase.from('lead_events').select('id', { count: 'exact', head: true })
      .in('landing_page_id', ids).eq('event_type', type).gte('created_at', monthStart).or(NOT_SMOKE);

  const [formsRes, eventsRes, cForm, cWa, cCall, cEmail, cLink] = await Promise.all([
    // leads.lang (migration 054): the language the visitor wrote in. Read without it before the migration.
    (async () => {
      const q = (cols: string) => supabase.from('leads')
        .select(cols).in('landing_page_id', ids).order('created_at', { ascending: false }).limit(FEED_LIMIT);
      const first = await q('id, name, phone, email, message, created_at, landing_page_id, lang');
      return first.error && isMissingTranslationsTable(first.error) ? q('id, name, phone, email, message, created_at, landing_page_id') : first;
    })(),
    supabase.from('lead_events')
      .select('id, event_type, created_at, landing_page_id')
      .in('landing_page_id', ids).in('event_type', ['whatsapp', 'call', 'email']).or(NOT_SMOKE)
      .order('created_at', { ascending: false }).limit(FEED_LIMIT),
    supabase.from('leads').select('id', { count: 'exact', head: true }).in('landing_page_id', ids).gte('created_at', monthStart),
    countEvents('whatsapp'), countEvents('call'), countEvents('email'), countEvents('link'),
  ]);

  const failed = [formsRes, eventsRes, cForm, cWa, cCall, cEmail, cLink].find((r) => r.error);
  if (failed?.error) {
    serverError(res, failed.error, '[LANDING]');
    return;
  }

  const pageName = (id: string) => {
    const p = pageMap.get(id);
    if (!p) return null;
    return p.parent_id ? (p.hero_title || p.business_name) : p.business_name;
  };

  const items = [
    ...((formsRes.data ?? []) as unknown as { id: string; name: string; phone: string; email: string | null; message: string | null; created_at: string; landing_page_id: string; lang?: string | null }[])
      .map((l) => ({ ...l, lang: l.lang ?? null, kind: 'form' as FeedKind })),
    ...((eventsRes.data ?? []) as { id: string; event_type: string; created_at: string; landing_page_id: string }[])
      .map((e) => ({ id: e.id, kind: e.event_type as FeedKind, created_at: e.created_at, landing_page_id: e.landing_page_id, name: null, phone: null, email: null, message: null })),
  ]
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    .slice(0, FEED_LIMIT)
    .map((i) => ({ ...i, page_name: pageName(i.landing_page_id), page_slug: pageMap.get(i.landing_page_id)?.slug ?? null }));
  const allItems = ext.items.length
    ? [...items, ...ext.items].sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).slice(0, FEED_LIMIT)
    : items;

  const month_form = cForm.count ?? 0;
  const month_whatsapp = (cWa.count ?? 0) + ext.month.whatsapp;
  const month_call = (cCall.count ?? 0) + ext.month.call;
  const month_email = (cEmail.count ?? 0) + ext.month.email;
  res.json({
    items: withMarks(allItems),
    summary: {
      month_total: month_form + month_whatsapp + month_call + month_email, // 'link' is not an inquiry
      month_whatsapp, month_call, month_form, month_email,
      month_link: cLink.count ?? 0,
    },
  });
}

/**
 * POST /api/landing/leads/:kind/:id/contacted {contacted: boolean} — "חזרתי ללקוח" (README part 174).
 * `kind` is form | event; the record must belong to the account. The owner, or a team member (EDITOR_ROUTES).
 */
export async function setLeadContacted(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try {
    const at = await markContacted(email, req.actorEmail ?? email, req.params.kind, req.params.id, (req.body ?? {}).contacted);
    res.json({ ok: true, contacted_at: at });
  } catch (e) {
    if (e instanceof FollowupFailure) {
      const MSG: Record<string, [number, string]> = {
        bad_request: [400, 'בקשה לא תקינה.'],
        not_found: [404, 'לא מצאנו את הפנייה הזו בחשבון.'],
        not_migrated: [503, 'הסימון "חזרתי ללקוח" עוד לא פתוח. נסו שוב מאוחר יותר.'],
      };
      const [status, error] = MSG[e.code] ?? [500, 'השמירה נכשלה. נסו שוב.'];
      res.status(status).json({ error, code: e.code });
      return;
    }
    serverError(res, e as Error, '[LEAD-FOLLOWUPS]');
  }
}

export async function updateLandingPage(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { ai_content } = req.body as { ai_content?: unknown };

  if (!ai_content) {
    res.status(400).json({ error: 'ai_content is required' });
    return;
  }

  // README part 150: what the owner CHANGED is checked with the wizard's rules (a changed phone must be a
  // valid Israeli number, ...); what was already stored is not, so an older page can always be saved.
  const { data: stored, error: readErr } = await supabase
    .from('landing_pages')
    .select('ai_content')
    .eq('id', id)
    .maybeSingle();
  if (readErr) {
    serverError(res, readErr, '[LANDING]');
    return;
  }
  const editErrors = validateContentEdit((stored as { ai_content?: unknown } | null)?.ai_content ?? null, ai_content);
  if (Object.keys(editErrors).length) {
    res.status(400).json(editErrorBody(editErrors));
    return;
  }

  const { data, error } = await supabase
    .from('landing_pages')
    .update({ ai_content })
    .eq('id', id)
    .select('id, slug, business_name, ai_content')
    .single();

  if (error) {
    serverError(res, error, '[LANDING]');
    return;
  }

  touchDraft(id);
  res.json(data);
}

export async function deleteLandingPage(req: Request, res: Response): Promise<void> {
  const { id } = req.params;

  // Leads FIRST — `leads_landing_page_id_fkey` has no ON DELETE clause
  // (NO ACTION, see 006_consolidate_schema.sql), so deleting a page that
  // still has leads raises a foreign-key violation. This mirrors the ordering
  // renewal.service.ts's hardDeleteFrozenPages already uses — found while
  // auditing this path 2026-09-14: this admin delete button had NEVER deleted
  // leads first, so deleting any page that had ever received a real lead
  // through its contact form would 500 instead of deleting it.
  // deleteLeadsForPageTree also removes the leads of any child pages (the
  // parent_id cascade would otherwise be blocked by their leads).
  const leadsError = await deleteLeadsForPageTree(id);

  if (leadsError) {
    res.status(500).json({ error: leadsError });
    return;
  }

  const { error } = await supabase
    .from('landing_pages')
    .delete()
    .eq('id', id);

  if (error) {
    serverError(res, error, '[LANDING]');
    return;
  }

  res.status(204).send();
}

/**
 * Internal lifecycle and metrics columns of a page: the owner's dashboard data, not part of the page.
 * A public visitor gets the page without them (security audit 16.11: the public read used to return
 * every column but owner_email, exposing view counts, expiry and reminder dates to anyone).
 */
const INTERNAL_PAGE_FIELDS = [
  'view_count', 'cta_click_count', 'published_at', 'expires_at', 'frozen_at', 'renewed_at', 'renewal_count',
  'renewal_reminder_30_at', 'renewal_reminder_7_at', 'renewal_reminder_0_at', 'frozen_reminder_6mo_at', 'frozen_reminder_11mo_at',
  'draft_clock_at', 'draft_reminder_1d_at', 'draft_reminder_7d_at', 'draft_warning_30d_at',
  'paused_at',
] as const;

export function publicPageFields(row: Record<string, unknown>, privileged: boolean): Record<string, unknown> {
  const { owner_email: _owner, ...rest } = row;
  if (privileged) return rest;
  for (const k of INTERNAL_PAGE_FIELDS) delete rest[k];
  return rest;
}

export async function getLandingPage(req: Request, res: Response): Promise<void> {
  const { slug } = req.params;

  const { data, error } = await supabase
    .from('landing_pages')
    .select('*')
    .eq('slug', slug)
    .single();

  if (error || !data) {
    res.status(404).json({ error: 'Landing page not found' });
    return;
  }

  const ownerEmail = (data as { owner_email?: string | null }).owner_email ?? null;

  // Deliver the white-label perk: hide the "Made with Pagey" badge on the public
  // page when the owner has it. Since 2026-09-01 this is a permanent flag on the
  // profile, granted by the 10-page bundle (previously: derived from an active
  // agency subscription, which could silently lapse).
  let whiteLabel = false;
  if (ownerEmail) {
    try {
      const status = await getAccountStatus(ownerEmail);
      whiteLabel = status.whiteLabel;
    } catch (e) {
      console.error('getLandingPage: failed to resolve whiteLabel status', e);
    }
  }

  // This is a PUBLIC, unauthenticated endpoint — any visitor to a published
  // page hits it. owner_email must never be sent in the response (it was
  // previously leaked via `...data`, readable by any visitor via devtools).
  // isOwner (computed from the caller's own verified identity, via
  // optionalAuth on the route) replaces the old client-side
  // `user.email === page.owner_email` comparison, which needed owner_email
  // on the client to work.
  const isAccountOwner = !!(req.authEmail && ownerEmail && req.authEmail === ownerEmail.toLowerCase());
  // Team access (README part 154): an ACTIVE member of the owner's account edits the page like the owner
  // (accessRole 'editor': the editor hides publishing; the server refuses publish/delete for members anyway).
  const isMember = !isAccountOwner && !!(req.authEmail && ownerEmail) && !!(await isActiveMember(ownerEmail!, req.authEmail!));
  const isOwner = isAccountOwner || isMember;
  const accessRole: 'owner' | 'editor' | undefined = isAccountOwner ? 'owner' : isMember ? 'editor' : undefined;

  // Draft pages are pre-payment/pre-publish — Moshe's explicit decision is that
  // only the owner (or an admin) should be able to view one at all, not "visible
  // to anyone with the link, minus the lead form" as it was before. A random
  // visitor hitting a draft slug now gets exactly the 404 they'd get for a slug
  // that doesn't exist — no signal that a page exists but isn't published yet.
  //
  // 'frozen' is the same lockdown with a different public answer. A frozen page
  // is a PAYING CUSTOMER'S LAPSED ASSET, not a work-in-progress secret: the page
  // was publicly live under this exact slug for a year, so there is nothing left
  // to hide, and its old links are still being clicked by real people. Those
  // visitors get 410 Gone with a short explanation instead of a bare 404 — a
  // dead-end 404 tells a customer's would-be lead nothing, while "this page is
  // temporarily offline" tells them to phone the business instead of assuming it
  // closed. 410 (not 404) also tells search engines the URL is intentionally
  // gone, which is the truth and is reversible if the owner renews.
  //
  // The owner and admins still get the full page, so the owner can see exactly
  // what they are renewing.
  // A child (SEO) page inherits status from its parent at read time — it has no
  // lifecycle of its own (see migration 025). An orphan is treated as not found.
  const parentId = (data as { parent_id?: string | null }).parent_id ?? null;
  let parentSubdomain: string | null = null;
  let pageStatus = (data as { status?: string | null }).status ?? null;
  // README part 176: "הסתרת האתר מלקוחות" (migration 067). A search page follows its site, like its status.
  let paused = isPausedRow(data as { paused_at?: unknown });
  // GX-15: the site a search page belongs to, for its current look (colours, fonts, logo) and its Google block
  type ParentRow = { id: string; owner_email: string | null; parent_id: string | null; ai_content: unknown; logo_url: string | null };
  let parentRow: ParentRow | null = null;
  if (parentId) {
    const { data: parent } = await supabase
      .from('landing_pages')
      .select('id, status, subdomain, owner_email, parent_id, ai_content, logo_url')
      .eq('id', parentId)
      .maybeSingle();
    if (!parent) {
      res.status(404).json({ error: 'Landing page not found' });
      return;
    }
    pageStatus = (parent as { status?: string | null }).status ?? null;
    parentSubdomain = (parent as { subdomain?: string | null }).subdomain ?? null;
    parentRow = parent as unknown as ParentRow;
    paused = !!(await readPausedAt(parentId));
  }
  const gate = publicGate({ status: pageStatus, paused }, { privileged: isOwner });
  if (gate !== 'ok') {
    let isAdminViewer = false;
    if (req.authEmail) {
      const { data: prof } = await supabase
        .from('user_profiles')
        .select('is_admin')
        .eq('email', req.authEmail)
        .single();
      isAdminViewer = !!prof?.is_admin;
    }
    if (!isAdminViewer) {
      if (gate === 'paused') {
        // The owner hid the site for a while ("האתר בהפסקה קצרה"): the business's name and phone, nothing else.
        // 410 like a frozen page (the SPA shows a friendly screen; the body's `paused` tells the two apart).
        res.status(410).json(pausedBody(data as { business_name?: string | null; phone_number?: string | null; ai_content?: unknown }));
        return;
      }
      if (pageStatus === 'frozen') {
        // Deliberately minimal: the business name (already public for a year)
        // so the message can name the business, and nothing else. No owner
        // email, no content, no expiry date — a lapsed page must not become a
        // scraping endpoint for the customer's details.
        res.status(410).json({
          frozen: true,
          business_name: (data as { business_name?: string | null }).business_name ?? null,
          error: 'הדף אינו זמין כרגע. ניתן ליצור קשר עם בעל העסק לחידושו.',
        });
        return;
      }
      res.status(404).json({ error: 'Landing page not found' });
      return;
    }
  }

  const canonical_url = canonicalUrl(
    {
      slug: (data as { slug: string }).slug,
      subdomain: (data as { subdomain?: string | null }).subdomain,
      sub_slug: (data as { sub_slug?: string | null }).sub_slug,
    },
    parentSubdomain,
  );
  // For a child, `status` is the parent's (what the client branches on).
  // The owner sees their own lifecycle fields; anyone else gets the page only.
  // GX-15: a search page takes its site's current colours, fonts and logo (its own words stay its own)
  const viewRow = parentRow ? inheritSiteDesign(data as { ai_content?: unknown; logo_url?: string | null }, parentRow) : data;
  const publicData = publicPageFields(viewRow as Record<string, unknown>, isOwner);
  // Page languages (README part 142): visitors get the published ones, the owner every one with what is out
  // of date. Top pages only. Without migration 054 there are none and nothing else changes.
  let translations: unknown[] = [];
  let translations_ready = false;
  if (!parentId) {
    const t = await loadTranslations((data as { id: string }).id);
    translations_ready = t.ready;
    translations = isOwner
      ? ownerTranslations(t.rows, { ...(data as { ai_content: AiContent }).ai_content, business_name: (data as { business_name?: string }).business_name ?? '' } as AiContent, (data as { user_images?: unknown }).user_images)
      : publicTranslations(t.rows);
  }
  // The business's Google listing (README part 143): the card's practical details and the Google reviews, for the
  // business's own page when its listing is connected. Never fails the page.
  // GX-15: a search page of the business's site shows the same card details and reviews as the site.
  const google = parentId
    ? (parentRow ? await googleBlockForPage(parentRow, false) : null)
    : await googleBlockForPage(data as { id: string; owner_email?: string | null; parent_id?: string | null; ai_content?: unknown }, isOwner);
  // README part 146: the owner's editor offers "עדכון הדף לפי פרטי העסק" when a business card stands behind the page.
  const card_refresh = isOwner && !parentId ? !!(await cardForPage(data as { id: string; owner_email?: string | null; parent_id?: string | null })) : false;
  res.json({ ...publicData, status: pageStatus, canonical_url, whiteLabel, isOwner, ...(accessRole ? { accessRole } : {}), translations, ...(isOwner ? { translations_ready } : {}), ...(google ? { google } : {}), ...(card_refresh ? { card_refresh } : {}) });
}

/**
 * POST /api/landing/:slug/track-view
 * POST /api/landing/:slug/track-cta-click
 *
 * Public, unauthenticated, fire-and-forget analytics counters (v1 — see
 * migrations/019_page_analytics.sql for the full reasoning). Real visitors
 * hit these, not logged-in users, so there is no auth here — only rate
 * limiting (see landing.routes.ts). Always respond 200 regardless of outcome:
 * an unknown slug, a non-published page, or a DB hiccup must never surface as
 * a visible error to a visitor, and a 404 here would leak slug-existence to
 * anyone probing. The actual increment is best-effort and never awaited by
 * anything the visitor is waiting on beyond this request itself.
 */
export async function trackView(req: Request, res: Response): Promise<void> {
  const { slug } = req.params;
  res.status(204).send();
  if (slug) {
    trackPageView(slug).catch((e) => console.error('[ANALYTICS] trackPageView failed:', e));
  }
}

/**
 * POST /api/landing/:slug/event  { event_type: 'whatsapp' | 'call' | 'email' | 'link', source_url?, referrer? }
 * Public, fire-and-forget (sendBeacon) — records a lead_events row and bumps the
 * CTA counter. Invalid event_type is a 400; everything else answers 204 whatever
 * the outcome (no signal about slug existence or publish state).
 */
export async function trackLeadEvent(req: Request, res: Response): Promise<void> {
  const { slug } = req.params;
  const body = (req.body ?? {}) as { event_type?: unknown; source_url?: unknown; referrer?: unknown };
  if (!isLeadEventType(body.event_type)) {
    res.status(400).json({ error: 'event_type must be whatsapp, call, email or link' });
    return;
  }
  res.status(204).send();
  if (slug) {
    recordLeadEvent(slug, body.event_type, body.source_url, body.referrer)
      .catch((e) => console.error('[LEAD_EVENTS] recordLeadEvent failed:', e));
  }
}

export async function trackCtaClick(req: Request, res: Response): Promise<void> {
  const { slug } = req.params;
  res.status(204).send();
  if (slug) {
    trackPageCtaClick(slug).catch((e) => console.error('[ANALYTICS] trackPageCtaClick failed:', e));
  }
}

// Credit cost of the AI image batch generated during page CREATION (hero +
// up to 3 service images). Same real work as a full-set regeneration in
// regenerateImageAi, priced at half of it as a deliberate one-time acquisition
// discount — the full reasoning for every number lives in src/config/credits.ts.
const AI_CREATE_IMAGE_COST = CREDIT_COSTS.CREATE_IMAGE_SET;

const VALID_IMAGE_SOURCES = ['none', 'upload', 'stock', 'ai'] as const;
type ImageSource = (typeof VALID_IMAGE_SOURCES)[number];

function generateSlug(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(randomBytes(7))
    .map((b) => chars[b % 36])
    .join('');
}

/**
 * POST /api/landing/suggest-questions
 *
 * Optional intake step of the creation wizard: given what the owner already typed
 * (business name + niche/vibe + page goal), returns 3-4 tiny, niche-specific
 * follow-up questions. Their answers are appended by the client to
 * `user_provided_text`, so the generator gets REAL specifics instead of the
 * safe-but-generic language NO_FABRICATION_RULE otherwise forces.
 *
 * Deliberately best-effort: it never 500s and never blocks page creation — a
 * failure just returns an empty list and the wizard skips the step, leaving the
 * existing generation flow byte-for-byte unchanged.
 */
export async function suggestQuestions(req: Request, res: Response): Promise<void> {
  try {
    const { business_name, vibe, page_goal } = req.body as {
      business_name?: string;
      vibe?: string;
      page_goal?: string;
    };

    if (!business_name || !business_name.trim()) {
      res.status(400).json({ error: 'business_name is required' });
      return;
    }

    const questions = await suggestIntakeQuestions({
      business_name: business_name.trim().slice(0, 200),
      vibe: vibe?.trim().slice(0, 500),
      page_goal: page_goal?.trim().slice(0, 50),
    });

    res.json({ questions });
  } catch (err) {
    console.error('[LANDING] suggestQuestions failed — returning empty list:', err);
    res.json({ questions: [] });
  }
}

export async function createLandingPage(req: Request, res: Response): Promise<void> {
  // Deliberately NO logging of req.body / req.files: the body carries the visitor's phone,
  // email, address and free text, and the files are raw uploads. Keep only non-PII facts.
  console.log('[LANDING] createLandingPage request', {
    authenticated: !!req.authEmail,
    image_source: (req.body as { image_source?: unknown } | undefined)?.image_source ?? 'none',
  });

  try {
    const files = req.files as {
      logo?: Express.Multer.File[];
      user_images?: Express.Multer.File[];
    };

    const {
      business_name,
      phone_number,
      vibe,
      image_source = 'none',
      email,
      address,
      business_hours,
      about_business,
      user_provided_text,
      design_style,
      facebook_url,
      instagram_url,
      enable_form,
      owner_email,
      page_goal,
      external_link,
      cta_type,
      primary_color,
      secondary_color,
      auto_extract_colors,
      include_testimonials,
      testimonial_quote,
      testimonial_author,
      google_category,
    } = req.body as {
      business_name?: string;
      phone_number?: string;
      vibe?: string;
      image_source?: ImageSource;
      email?: string;
      address?: string;
      business_hours?: string;
      about_business?: string;
      user_provided_text?: string;
      design_style?: string;
      facebook_url?: string;
      instagram_url?: string;
      enable_form?: string;
      owner_email?: string;
      page_goal?: string;
      external_link?: string;
      cta_type?: string;
      primary_color?: string;
      secondary_color?: string;
      auto_extract_colors?: string;
      include_testimonials?: string;
      testimonial_quote?: string;
      testimonial_author?: string;
      google_category?: string;
    };

    // README part 150: the same rules the wizard shows field by field (src/shared/pageInput.ts) —
    // an Israeli phone, a real email, a facebook.com / instagram.com page, an http(s) link, and a
    // length limit per field. Checked BEFORE any credit or AI cost is spent; 400 with every field's
    // error, so the wizard can show each one under its field. Never trusts the client.
    const checked = validatePageInput(req.body as PageInputDraft, { combinedUserText: true });
    if (!checked.ok) {
      res.status(400).json(inputErrorBody(checked.errors));
      return;
    }

    // Owner-supplied links end up as <a href> on a PUBLIC page (and in JSON-LD). Only absolute
    // http(s) URLs are accepted — a `javascript:`/`data:` value would be stored XSS. The shared rules
    // above already enforce it; safeUrl stays as the second, independent gate.
    const fbUrl = optionalHttpUrl(facebook_url);
    const igUrl = optionalHttpUrl(instagram_url);
    const extUrl = optionalHttpUrl(external_link);
    if (!fbUrl.ok || !igUrl.ok || !extUrl.ok) {
      const field = !fbUrl.ok ? 'facebook_url' : !igUrl.ok ? 'instagram_url' : 'external_link';
      res.status(400).json(inputErrorBody({ [field]: INPUT_MESSAGES[field] }));
      return;
    }
    // Required by the check above; narrowed here for the type checker.
    if (!business_name || !phone_number || !vibe) {
      res.status(400).json(inputErrorBody({ business_name: INPUT_MESSAGES.required }));
      return;
    }

    console.log('[LANDING] image_source received:', image_source);
    console.log('[LANDING] owner_email present:', !!owner_email);

    if (!VALID_IMAGE_SOURCES.includes(image_source as ImageSource)) {
      res.status(400).json({ error: `image_source must be one of: ${VALID_IMAGE_SOURCES.join(', ')}` });
      return;
    }

    // Coherence gate — reject obvious gibberish BEFORE spending credits or AI cost.
    const coherent = await checkBusinessCoherence(business_name, user_provided_text || about_business);
    if (!coherent) {
      console.log('[LANDING] Coherence gate BLOCKED — input is not a real business');
      res.status(422).json({ error: 'לא הצלחנו להבין את תיאור העסק. נסו לתאר את העסק בצורה ברורה ומפורטת יותר.' });
      return;
    }

    // Monthly page-creation cap — free tier 5/month, page-bundle buyers 60/month
    // (admins are never capped; see src/config/billing.ts for the reasoning).
    // Blocks BEFORE any AI cost is spent.
    if (req.authEmail) {
      try {
        await consumeMonthlyCreate(req.authEmail);
      } catch (e) {
        if (e instanceof Error && e.message === 'monthly_create_limit') {
          res.status(429).json({ error: 'הגעת למכסת יצירת הדפים החודשית של החשבון החינמי שלך. המכסה מתחדשת בתחילת החודש הבא, או שדרגו לחבילת דפים לקבלת מכסה מורחבת.' });
          return;
        }
        if (e instanceof Error && e.message === 'creation_allowance_limit') {
          res.status(429).json({ error: 'הגעת למכסת היצירות הכלולה בחבילת הדפים שרכשתם. רכשו דף נוסף או חבילה נוספת כדי להמשיך ליצור.' });
          return;
        }
        throw e;
      }
    }

    // Safe null coercion — undefined is rejected by pg; explicit null is required
    const safeEmail = email || null;
    const safeAddress = address || null;
    const safeBusinessHours = business_hours || null;
    const safeAbout = about_business || null;
    const safeUserText = user_provided_text || null;
    const safeDesignStyle   = design_style   || null;
    const safeFacebookUrl   = fbUrl.value;
    const safeInstagramUrl  = igUrl.value;
    const safeEnableForm    = enable_form === 'true';
    // Owner is the AUTHENTICATED user (verified token), never the spoofable body field.
    const safeOwnerEmail     = req.authEmail ?? (owner_email ? owner_email.trim().toLowerCase() : null);
    const safeExternalLink   = extUrl.value;
    const safePageGoal       = page_goal || null;
    const safeCtaType        = ['whatsapp', 'email', 'phone', 'link'].includes(cta_type ?? '') ? cta_type! : 'whatsapp';
    const safeAutoExtract         = auto_extract_colors === 'true';
    const safeIncludeTestimonials = include_testimonials === 'true';
    // Optional real testimonial the owner typed in the wizard — only meaningful
    // when the testimonials section is actually being included.
    const safeTestimonialQuote  = safeIncludeTestimonials ? (testimonial_quote?.trim() || undefined) : undefined;
    const safeTestimonialAuthor = safeIncludeTestimonials ? (testimonial_author?.trim() || undefined) : undefined;
    const safePrimaryColor   = /^#[0-9a-fA-F]{6}$/.test(primary_color ?? '') ? primary_color : undefined;
    const safeSecondaryColor = /^#[0-9a-fA-F]{6}$/.test(secondary_color ?? '') ? secondary_color : undefined;

    // ── AI image credit gate ───────────────────────────────────────────────
    if (image_source === 'ai') {
      console.log('[LANDING] AI image requested — checking credit gate');

      if (!safeOwnerEmail) {
        console.log('[LANDING] Credit gate BLOCKED — no owner_email');
        res.status(403).json({ error: 'Must be logged in to use AI image generation' });
        return;
      }

      let profile: MinimalProfile;
      try {
        profile = await ensureUserProfile(safeOwnerEmail);
      } catch (e) {
        console.error('[LANDING] Credit gate — profile load/create failed:', e);
        res.status(500).json({ error: 'Could not load or create user profile' });
        return;
      }

      if (!profile.is_admin && (profile.credits ?? 0) < AI_CREATE_IMAGE_COST) {
        console.log('[LANDING] Credit gate BLOCKED — insufficient credits:', profile.credits);
        res.status(403).json({
          error: 'אין מספיק קרדיטים ליצירת תמונות AI. ניתן לטעון קרדיטים באזור האישי, או ליצור את הדף עם תמונות מהמאגר החינמי.',
        });
        return;
      }

      console.log('[LANDING] Credit gate PASSED — is_admin:', profile.is_admin, '| credits:', profile.credits);
    }

    try {
      // 1. Logo — always processed immediately, independent of image_source
      const logo_url = files?.logo?.[0]
        ? await processAndSaveLogo(files.logo[0].buffer)
        : null;

      // 2. Uploaded user images via sharp — resolved before the AI call
      // The hero is the best of the uploads; every photo gets a small copy, a focal point and an alt text.
      let uploadedStore: AiStore | null = null;
      let imageWarnings: ImageWarning[] = [];
      if (image_source === 'upload' && files?.user_images?.length) {
        const up = await processUploadedPhotos(
          files.user_images.map((f) => ({ buffer: f.buffer, name: f.originalname })),
          { businessName: business_name },
        );
        uploadedStore = up.store;
        imageWarnings = up.warnings;
      }

      // Generate a unique slug, retrying on the rare random collision.
      let slug = generateSlug();
      for (let attempt = 0; attempt < 5; attempt++) {
        const { data: clash } = await supabase
          .from('landing_pages')
          .select('id')
          .eq('slug', slug)
          .maybeSingle();
        if (!clash) break;
        slug = generateSlug();
      }

      // 3. AI content — 2-step prompt chain (copywriter → mapping)
      // Page category: chosen by the machine from what the owner wrote (and the Google category text when there is
      // one), never asked. Unsure = 'general', which builds the page exactly as before.
      const detected = detectCategory({
        description: [vibe, safeAbout, safeUserText].filter(Boolean).join('\n'),
        googleCategory: typeof google_category === 'string' ? google_category.slice(0, 120) : null,
        businessName: business_name,
      });
      console.log('[LANDING] category detected:', detected.id, detected.confidence);
      const aiInput: Parameters<typeof generateAiContent>[0] = {
        category: detected.id,
        cta_type: safeCtaType,
        business_name,
        phone_number,
        email: safeEmail ?? undefined,
        address: safeAddress ?? undefined,
        business_hours: safeBusinessHours ?? undefined,
        vibe,
        design_style: safeDesignStyle ?? undefined,
        image_source,
        about_business: safeAbout ?? undefined,
        user_provided_text: safeUserText ?? undefined,
        page_goal: page_goal || undefined,
        primary_color: safePrimaryColor,
        secondary_color: safeSecondaryColor,
        auto_extract_colors: safeAutoExtract,
        include_testimonials: safeIncludeTestimonials,
        testimonial_quote: safeTestimonialQuote,
        testimonial_author: safeTestimonialAuthor,
      };
      // Pass raw logo buffer for vision-based color extraction when requested
      if (safeAutoExtract && files?.logo?.[0]) {
        aiInput.logo_base64 = files.logo[0].buffer.toString('base64');
        aiInput.logo_media_type = files.logo[0].mimetype;
      }
      const ai_content = await generateAiContent(aiInput);

      // Coherence gate: if the AI couldn't make sense of the business input,
      // don't burn image-generation cost — ask the user to clarify instead.
      if (ai_content.page_strategy?.detected_goal === 'UNCLEAR_INPUT') {
        res.status(422).json({ error: 'לא הצלחנו להבין את תיאור העסק. נסו לתאר אותו בצורה ברורה ומפורטת יותר.' });
        return;
      }

      // Persist the user-chosen CTA target inside ai_content so the viewer renders the right button.
      ai_content.contact = { ...(ai_content.contact ?? {}), cta_type: safeCtaType };

      // serializedImages holds the final JSON written to user_images column.
      // AI format: { hero_image_url, icon_urls } — decoded by LandingViewer as object.
      // Upload/Stock format: string[]              — decoded by LandingViewer as array.
      let serializedImages: string | null = null;

      // 4a. AI images — targeted parallel generation using prompts from ai_content
      if (image_source === 'ai') {
        const heroPrompt = ai_content.hero?.hero_image_prompt;
        const serviceItems = ai_content.services_or_benefits ?? [];
        const primaryColorHex = ai_content.design_system?.primary_color ?? '#4f46e5';
        const imageStyle = ai_content.design_tokens?.image_style;
        const serviceImagePrompts = serviceItems
          .slice(0, Math.min(serviceItems.length, 3))
          .map((s) => buildServiceImagePrompt(s.service_icon_keyword ?? s.title, imageStyle, primaryColorHex));

        console.log('[LANDING] Fal.ai batch — hero prompt:', !!heroPrompt, '| service prompts:', serviceImagePrompts.length);

        // Run all in parallel; individual failures don't abort the batch
        const settled = await Promise.allSettled([
          heroPrompt ? generateAndOptimizeFalImage(heroPrompt, 'landscape_4_3', 1600, 'ai-hero') : Promise.resolve(null),
          ...serviceImagePrompts.map((p) => generateAndOptimizeFalImage(p, 'landscape_4_3', 800, 'ai-service')),
        ]);

        const heroResult = settled[0];
        const iconResults = settled.slice(1);

        const hero_image_url =
          heroResult.status === 'fulfilled' ? heroResult.value : null;
        // Keep one slot per service (aligned to the service cards). A failed
        // image becomes '' so the remaining images don't shift into the wrong card.
        const icon_urls = iconResults.map((r) =>
          r.status === 'fulfilled' ? (r.value ?? '') : '',
        );

        // Log any failures for debugging
        settled.forEach((r, i) => {
          if (r.status === 'rejected') {
            console.error(`[LANDING] Fal.ai slot ${i} failed:`, r.reason);
          }
        });

        console.log('[LANDING] Fal.ai done — hero:', !!hero_image_url, '| service images:', icon_urls.length);

        // Only persist an image store if at least one image actually came back —
        // `icon_urls.length > 0` was true even when every slot had failed and
        // held '', which both stored an all-empty store and charged for it.
        const producedAnyImage = Boolean(hero_image_url) || icon_urls.some(Boolean);
        if (producedAnyImage) {
          serializedImages = JSON.stringify({ hero_image_url, icon_urls });
        }

        // Charge the creation image batch (flat AI_CREATE_IMAGE_COST, regardless
        // of how many images came back) — but only if we produced something.
        //
        // This used to write `credits: Math.max(0, aiUserProfile.credits - 1)`
        // from the profile read taken BEFORE the (slow) AI calls. That stale
        // read-then-write could silently RESTORE credits the user had spent in
        // parallel (read 10 → user spends 8 elsewhere → this writes 9, a +7
        // mint). checkAndDeductCredits does the same deduction atomically
        // against the current balance (`.gte()` guard) and never writes back a
        // stale value. Admins are exempt inside that helper.
        if (producedAnyImage && safeOwnerEmail) {
          try {
            await checkAndDeductCredits(safeOwnerEmail, AI_CREATE_IMAGE_COST);
          } catch (deductErr) {
            // Balance was drained in parallel between the gate and here. The
            // page is still created (the AI spend already happened); log it
            // rather than failing the request and losing the generated page.
            console.error('[LANDING] image-batch credit deduction failed:', deductErr);
          }
        }
      }

      // 4b. Stock images from Unsplash (supports both v1 image_keywords and v2 field)
      if (image_source === 'stock') {
        const stockUrls: string[] = [];
        const imageKeywords =
          ai_content.design_system?.image_keywords ??
          ai_content.design_hints?.image_keywords ??
          [vibe, 'business', 'professional'];

        console.log('[LANDING] Unsplash keywords:', imageKeywords);

        for (const keyword of imageKeywords.slice(0, 3)) {
          try {
            const response = await fetch(
              `https://api.unsplash.com/search/photos?query=${encodeURIComponent(keyword)}&client_id=${process.env.UNSPLASH_API_KEY}&per_page=1&orientation=landscape`,
            );
            if (!response.ok) {
              console.error(`Unsplash error for "${keyword}":`, response.status, await response.text());
            } else {
              const data = await response.json() as { results?: { urls: { regular: string } }[] };
              if (data.results?.[0]) stockUrls.push(data.results[0].urls.regular);
            }
          } catch (fetchErr) {
            console.error(`Unsplash network error for "${keyword}":`, fetchErr);
          }
        }

        // Reserve slots [0]=hero and [1]=decorative (both empty → clean gradient
        // hero, no random decorative image); the stock images fill the 3 service cards.
        if (stockUrls.length > 0) serializedImages = JSON.stringify(['', '', ...stockUrls]);
      }

      // 4c. User-uploaded images
      if (image_source === 'upload' && uploadedStore?.hero_image_url) {
        // Object shape (hero + gallery + per-photo info), see imageSlots.ts: the best photo opens the page.
        serializedImages = JSON.stringify(uploadedStore);
      }

      console.log('[LANDING] serializedImages length:', serializedImages?.length ?? 0);

      const landingRow = {
          slug,
          business_name,
          phone_number,
          email: safeEmail,
          address: safeAddress,
          business_hours: safeBusinessHours,
          about_business: safeAbout,
          image_source,
          ai_content,
          logo_url: logo_url ?? null,
          user_images: serializedImages,
          user_provided_text: safeUserText,
          design_style: safeDesignStyle,
          facebook_url: safeFacebookUrl,
          instagram_url: safeInstagramUrl,
          enable_form: safeEnableForm,
          owner_email: safeOwnerEmail,
          page_goal: safePageGoal,
          external_link: safeExternalLink,
          status: 'draft',
      };
      // category / category_source come with migration 053. Before it has run, the insert is repeated without
      // them (the page is then simply a general page) instead of failing the creation.
      const inserted = await withCategoryColumns(
        (extra) => supabase.from('landing_pages').insert({ ...landingRow, ...extra }).select().single(),
        detected.id,
        'auto',
      );
      const { data, error } = inserted;

      if (error) {
        console.error('=== SUPABASE INSERT ERROR ===', error);
        serverError(res, error, '[LANDING]');
        return;
      }

      logFunnelEvent('page_created', { userEmail: safeOwnerEmail, meta: { pageId: (data as { id?: string })?.id, imageSource: image_source } });

      // NOTE (2026-08-31, payment-enforcement audit): page creation used to grant
      // the owner +10 credits unconditionally, on EVERY page created. Creation
      // itself is not metered (only later regeneration is), and free-tier page
      // creation was at the time uncapped (`monthlyCreate: 0`; the free tier is
      // now capped at 5/month, see src/config/billing.ts), so that grant was a
      // net-positive, scriptable credit mint against real AI spend: create a
      // draft in a loop, collect 10 credits each time.
      // The grant is removed rather than reduced — ANY positive per-page grant
      // is net-positive while creation is uncapped and unmetered. The editing
      // allowance it was meant to provide already exists elsewhere and is
      // bounded: new profiles start with a real credit grant
      // (migrations/011_credit_repricing.sql: 24), referrals grant +5, a page
      // bundle grants a one-time AI-credit top-up, and packs can be purchased.
      // No user-visible gate was added or changed by this — the pre-existing
      // credit checks are untouched.

      // Reserve the readable subdomain (cafe-dani.pagey.co.il) NOW, not only at
      // publish: the wizard success screen and dashboard show the page's address
      // from the first minute, and a random /p/<slug> there looked like the old
      // product. Bounded (AI naming has a 3.5s timeout, then transliteration) and
      // best-effort — failure leaves the draft on /p/<slug>; publish retries.
      try {
        const created = data as { id?: string; business_name?: string | null };
        if (created?.id) {
          const sub = await assignSubdomain(created.id, created.business_name ?? business_name ?? null);
          if (sub) (data as Record<string, unknown>).subdomain = sub;
        }
      } catch (e) {
        console.error('[LANDING] subdomain at creation failed (non-fatal)', e);
      }

      res.status(201).json(imageWarnings.length ? { ...(data as Record<string, unknown>), image_warnings: imageWarnings } : data);
    } catch (error) {
      console.error('=== CRITICAL ERROR ===', error);
      res.status(500).json({
        error: 'Internal Server Error',
        details: error instanceof Error ? error.message : String(error),
      });
    }
  } catch (error) {
    // Catches any failure in body parsing / validation above the inner try
    console.error('=== CRITICAL ERROR ===', error);
    res.status(500).json({
      error: 'Internal Server Error',
      details: error instanceof Error ? error.message : String(error),
    });
  }
}

export interface PublishedPage {
  id: string;
  slug: string;
  status: string;
  published_at: string;
  expires_at: string;
  subdomain?: string | null;
}

/**
 * Marks a page published for one year. Shared by the (legacy mock) publish
 * endpoint and the real SUMIT payment-return handler. Returns null on failure.
 */
export async function publishPageById(id: string): Promise<PublishedPage | null> {
  const now = new Date();
  const expiresAt = new Date(now);
  expiresAt.setFullYear(expiresAt.getFullYear() + 1);

  const { data, error } = await supabase
    .from('landing_pages')
    .update({
      status: 'published',
      published_at: now.toISOString(),
      expires_at: expiresAt.toISOString(),
    })
    .eq('id', id)
    .select('id, slug, status, published_at, expires_at, owner_email')
    .single();

  if (error || !data) {
    console.error('[PUBLISH] update failed:', error?.message);
    return null;
  }

  // Readable subdomain (cafe-dani.pagey.co.il). Awaited (bounded: the AI naming
  // call has a 3.5s timeout and falls back to transliteration) so the response
  // can already carry it; best-effort — a failure leaves the page at /p/<slug>
  // and the periodic backfill retries.
  try {
    const bn = await supabase.from('landing_pages').select('business_name').eq('id', id).single();
    const sub = await assignSubdomain(id, (bn.data as { business_name?: string | null } | null)?.business_name ?? null);
    if (sub) (data as Record<string, unknown>).subdomain = sub;
  } catch (e) {
    console.error('[PUBLISH] subdomain assignment failed (non-fatal)', e);
  }

  // Referral bonus (see referral.service.ts): fires on the owner's first
  // published page, not at signup — closes the self-referral credit-mint loop
  // that used to grant +5/+5 on signup alone, no usage required. This is the
  // one choke point every publish passes through (balance-covered or a paid
  // 250₪ publish), so it is the natural hook. Best-effort and fire-and-forget
  // on purpose: a referral-bonus hiccup must never fail or delay a publish
  // that has otherwise already succeeded.
  const ownerEmail = (data as PublishedPage & { owner_email?: string | null }).owner_email;
  if (ownerEmail) {
    grantReferralBonusOnFirstPublish(ownerEmail).catch((err) => {
      console.error('[PUBLISH] referral bonus grant threw', { id, error: err instanceof Error ? err.message : err });
    });
    logFunnelEvent('page_published', { userEmail: ownerEmail, meta: { pageId: id } });
    // The business's own page becomes the website in its Google listing (docs/gbp-sync-spec.md).
    // Fire-and-forget: never fails or delays a publish; onPagePublished never throws.
    void import('../services/gbpSync.service').then((m) => m.onPagePublished(ownerEmail, id)).catch(() => undefined);
  }

  return data as PublishedPage;
}

/**
 * Publish a page by spending ONE page credit from the owner's balance.
 *
 * The single place that turns a page-publish balance into a live page — used
 * both by the free publish endpoint below and by the SUMIT return handler after
 * a 250₪ single-page purchase, so there is exactly one ordering of
 * "take the credit, then publish, and give it back if publishing failed".
 *
 * Returns a `reason` instead of throwing so each caller can phrase its own
 * response. `already_published` costs nothing: re-publishing a live page must
 * never burn a second credit (under the old slot model this was harmless, under
 * a balance model it would silently charge the customer again).
 */
export async function publishPageWithCredit(
  email: string,
  id: string,
): Promise<{ ok: boolean; page: PublishedPage | null; reason?: string }> {
  const { data: existing } = await supabase
    .from('landing_pages')
    .select('id, slug, status, published_at, expires_at')
    .eq('id', id)
    .single();
  if (!existing) return { ok: false, page: null, reason: 'not_found' };
  if ((existing as { status?: string }).status === 'published') {
    return { ok: true, page: existing as PublishedPage, reason: 'already_published' };
  }
  // A FROZEN page must never be brought back through the publish path. It would
  // work — the page would go live again — but it would spend a page credit
  // (250₪ of value) on something the customer is entitled to buy for 99₪, and
  // would reset published_at as if the page were new. Restoring a frozen page is
  // a RENEWAL: purpose 'renew' → grantRenewal, which charges 99₪ and touches no
  // balance. Refuse here and point the caller at that flow.
  if ((existing as { status?: string }).status === 'frozen') {
    return { ok: false, page: null, reason: 'frozen_needs_renewal' };
  }

  if (!(await consumePageCredit(email))) {
    // Either the balance is empty, or it emptied between the caller's check and
    // here. Publish nothing — the caller falls back to the paid flow.
    return { ok: false, page: null, reason: 'no_page_credits' };
  }

  const page = await publishPageById(id);
  if (!page) {
    // Never keep a credit for a page that did not go live.
    await refundPageCredit(email);
    void reportFailure({ kind: 'page_publish_failed', customer: email, detail: `דף ${id} לא עלה לאוויר; הקרדיט הוחזר` });
    return { ok: false, page: null, reason: 'publish_failed' };
  }
  return { ok: true, page };
}

/**
 * Would publishing `id` now be covered by the Google-promotion product (no charge, no credit)?
 * Returns the access it is covered by, or null. The ONE place that decides it: the publish itself
 * and the question the page's publish dialog asks before showing a price both come here.
 */
export async function includedPageAccess(email: string, id: string): Promise<AddonAccess | null> {
  const access = await pageAccessFor(email);
  if (!(await canUseAddon(email, id, access))) return null;
  const { data: existing } = await supabase.from('landing_pages').select('status, owner_email, parent_id').eq('id', id).maybeSingle();
  const row = existing as { status?: string; owner_email?: string | null; parent_id?: string | null } | null;
  if (!row || row.parent_id || (row.owner_email ?? '').trim().toLowerCase() !== email.trim().toLowerCase()) return null;
  if (row.status === 'published') return null;       // already live: nothing to spend, the normal path says so
  if (row.status === 'frozen') return null;          // brought back by reconcile when the subscription is active
  return access;
}

/**
 * POST /api/landing/:id/renewal-opt-out { optOut: boolean } — "don't renew this page" (or undo it).
 * Renewal is never automatic; this only stops the reminders. Owner only (requireOwnPage).
 */
export async function renewalOptOut(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  const optOut = (req.body as { optOut?: unknown } | undefined)?.optOut;
  if (typeof optOut !== 'boolean') { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try {
    const { setRenewalOptOut } = await import('../services/renewal.service');
    const r = await setRenewalOptOut(email, req.params.id, optOut);
    if (!r.ok && r.reason === 'not_migrated') { res.status(503).json({ error: 'האפשרות תיפתח בקרוב.', code: 'not_migrated' }); return; }
    if (!r.ok) { res.status(404).json({ error: 'הדף לא נמצא.' }); return; }
    res.json({ ok: true, optOut });
  } catch (e) { serverError(res, e, '[LANDING]'); }
}

/** GET /api/landing/:id/included — does the promotion product cover publishing this page? Never fails the dialog. */
export async function getIncludedPublish(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try { res.json({ included: !!(await includedPageAccess(email, req.params.id)) }); } catch (e) {
    console.error('[PUBLISH] included check failed:', e instanceof Error ? e.message : e);
    res.json({ included: false });
  }
}

/**
 * Publishes `id` as the account's included page (a "with page" plan, subscription active, slot unused
 * or already this page). Returns the published page, or null when this path does not apply (the
 * caller then continues with the credit flow). The slot is claimed BEFORE publishing so two parallel
 * requests cannot both get a free page, and released again if the publish failed.
 */
export async function publishIncludedPage(email: string, id: string): Promise<PublishedPage | null> {
  try {
    // Every account that holds the Google-promotion product gets one published page with it
    // (12.11.2026): a paying subscription, or an account set up by hand. Access is read from the
    // same place that decides access to the product itself.
    const access = await includedPageAccess(email, id);
    if (!access) return null;
    const sub = await getSubscription(email).catch(() => null);
    if (!(await claimAddonPage(email, id, sub?.id ?? null))) return null;
    const page = await publishPageById(id);
    if (!page) {
      await releaseAddonClaim(email, id);
      void reportFailure({ kind: 'page_publish_failed', customer: email, detail: `דף ${id} (כלול במנוי) לא עלה לאוויר` });
      return null;
    }
    await reconcileAddonPage(email, access);           // expires_at = end of the paid period
    return page;
  } catch (e) {
    console.error('[PUBLISH] included-page path failed, falling back to the credit flow:', e instanceof Error ? e.message : e);
    return null;
  }
}

// Balance-aware publish. If the caller holds at least one page credit, the page
// is published immediately at no extra charge and the balance drops by one.
// Otherwise we return 402 { needsPayment:true } and the client falls back to the
// per-page (250₪) SUMIT checkout. Ownership is already enforced by requireOwnPage.
export async function publishLandingPage(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }

  // A "with page" promotion plan includes ONE published page while the subscription is active: that
  // page is published without spending a page credit (billing-spec §1). Anything else falls through
  // to the normal balance / per-page payment below.
  const included = await publishIncludedPage(email, id);
  if (included) { res.json({ ...included, coveredBySubscription: true }); return; }

  const { covered } = await canPublishFromBalance(email);
  if (!covered) {
    res.status(402).json({
      needsPayment: true,
      reason: 'no_page_credits',
      error: 'אין לך יתרת דפים לפרסום. אפשר לשלם על הדף הזה בנפרד, או לרכוש חבילת דפים ולחסוך.',
    });
    return;
  }

  const { ok, page, reason } = await publishPageWithCredit(email, id);
  if (!ok || !page) {
    if (reason === 'frozen_needs_renewal') {
      res.status(409).json({
        needsRenewal: true,
        reason: 'frozen_needs_renewal',
        error: 'הדף פג תוקף וירד מהאוויר. כדי להחזירו לאוויר יש לחדש אותו — ₪99 לשנה.',
      });
      return;
    }
    if (reason === 'no_page_credits') {
      res.status(402).json({
        needsPayment: true,
        reason: 'no_page_credits',
        error: 'אין לך יתרת דפים לפרסום. אפשר לשלם על הדף הזה בנפרד, או לרכוש חבילת דפים ולחסוך.',
      });
      return;
    }
    res.status(500).json({ error: 'Publish failed' });
    return;
  }
  res.json({ ...page, coveredByBalance: true });
}

// ─── Inline image editing helpers ────────────────────────────────────────────

export async function updateImageUpload(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { slot } = req.body as { slot?: string };
  const file = (req as Request & { file?: Express.Multer.File }).file;

  if (!file || !slot?.trim()) {
    res.status(400).json({ error: 'image file and slot are required' });
    return;
  }
  const parsed = parseSlot(slot);
  if (!parsed) {
    res.status(400).json({ error: 'מיקום התמונה לא תקין.' });
    return;
  }

  const { data: page, error: fetchErr } = await supabase
    .from('landing_pages')
    .select('user_images, business_name, image_source')
    .eq('id', id)
    .single();

  if (fetchErr || !page) {
    res.status(404).json({ error: 'Page not found' });
    return;
  }

  // Two sizes, a focal point and an alt text per photo; a small, blurry or logo-looking file is accepted
  // and comes back as a warning, never as a refusal.
  let processed: Awaited<ReturnType<typeof processPhoto>>;
  try {
    processed = await processPhoto(file.buffer, {
      role: parsed.kind === 'hero' ? 'hero' : 'photo',
      businessName: (page as { business_name?: string | null }).business_name ?? '',
    });
  } catch {
    res.status(400).json({ error: 'לא הצלחנו לקרוא את התמונה. נסו קובץ אחר (JPG, PNG או WebP).' });
    return;
  }
  const url = processed.url;

  const current: ImageStore | null = (() => {
    try { return JSON.parse(page.user_images ?? 'null') as ImageStore; }
    catch { return null; }
  })();

  const promote = (page as { image_source?: string | null }).image_source === 'upload';
  const updated = applyImageSlot(current, parsed, url, processed.meta, promote);
  const serialized = JSON.stringify(updated);

  const { error } = await supabase
    .from('landing_pages')
    .update({ user_images: serialized })
    .eq('id', id);

  if (error) { serverError(res, error, '[LANDING]'); return; }

  touchDraft(id);
  // A new photo of the business's own page goes to its Google listing too, when the owner's setting says so (README part 143).
  void onPagePhotosAdded(id, [url]);
  res.json({ url, user_images: serialized, warnings: processed.warning ? [processed.warning] : [] });
}

/**
 * Remove one service or gallery photo (owner/admin only, see requireOwnPage on the route). The hero
 * cannot be removed, only replaced. Free.
 */
export async function removeImage(req: Request, res: Response): Promise<void> {
  const { id, slot } = req.params;
  const parsed = parseSlot(slot);
  if (!parsed || parsed.kind === 'hero') {
    res.status(400).json({ error: 'מיקום התמונה לא תקין.' });
    return;
  }

  const { data: page, error: fetchErr } = await supabase
    .from('landing_pages')
    .select('user_images')
    .eq('id', id)
    .single();
  if (fetchErr || !page) { res.status(404).json({ error: 'Page not found' }); return; }

  const current: ImageStore | null = (() => {
    try { return JSON.parse(page.user_images ?? 'null') as ImageStore; }
    catch { return null; }
  })();

  const serialized = JSON.stringify(clearImageSlot(current, parsed));
  const { error } = await supabase.from('landing_pages').update({ user_images: serialized }).eq('id', id);
  if (error) { serverError(res, error, '[LANDING]'); return; }

  touchDraft(id);
  res.json({ user_images: serialized });
}

/**
 * Replace the page's logo (owner/admin only, see requireOwnPage on the route). Same processing as
 * the logo uploaded in the wizard (flat margin cut away, webp, max 300px wide, alpha kept; README part 182). Free: no AI is involved.
 */
export async function updateLogo(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const file = (req as Request & { file?: Express.Multer.File }).file;
  if (!file) {
    res.status(400).json({ error: 'לא נבחר קובץ.' });
    return;
  }
  let url: string;
  try {
    url = await processAndSaveLogo(file.buffer);
  } catch {
    res.status(400).json({ error: 'לא הצלחנו לקרוא את הקובץ. נסו תמונה אחרת (JPG, PNG או WebP).' });
    return;
  }
  const { error } = await supabase.from('landing_pages').update({ logo_url: url }).eq('id', id);
  if (error) { serverError(res, error, '[LANDING]'); return; }
  touchDraft(id);
  res.json({ logo_url: url });
}

/** Remove the page's logo (the page then renders without one). Owner/admin only. */
export async function removeLogo(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { error } = await supabase.from('landing_pages').update({ logo_url: null }).eq('id', id);
  if (error) { serverError(res, error, '[LANDING]'); return; }
  touchDraft(id);
  res.json({ logo_url: null });
}

export async function regenerateImageAi(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { slot, prompt, isFullSet } = req.body as {
    slot?: string;
    prompt?: string;
    isFullSet?: boolean;
  };

  const fullSet = isFullSet === true;
  // A full set is hero + up to 3 service images = 4 fal.ai calls, so it is
  // priced as 4x a single regeneration rather than a flat fee (see
  // src/config/credits.ts).
  const cost = fullSet ? CREDIT_COSTS.IMAGE_FULL_SET : CREDIT_COSTS.IMAGE_SINGLE;

  // The prompt is optional (README part 186): the server builds the English image prompt from the page's
  // business type and the slot; what the owner typed is only a hint.
  if (!fullSet && !slot?.trim()) {
    res.status(400).json({ error: 'slot is required for single-image regeneration' });
    return;
  }
  if (prompt !== undefined && prompt !== null && typeof prompt !== 'string') {
    res.status(400).json({ error: 'prompt must be text' });
    return;
  }
  // An unknown slot used to be charged and then change nothing — reject it before any credit moves.
  const parsedSlot = fullSet ? null : parseSlot(slot);
  if (!fullSet && !parsedSlot) {
    res.status(400).json({ error: 'מיקום התמונה לא תקין.' });
    return;
  }

  // category comes with migration 053; before it has run the page is read without it (= detected from the text).
  const IMG_COLS = 'owner_email, user_images, ai_content, business_name, about_business, user_provided_text, design_style';
  const readForImage = (cols: string) => supabase.from('landing_pages').select(cols).eq('id', id).single();
  let { data: pageRow, error: fetchErr } = await readForImage(`${IMG_COLS}, category`);
  if (fetchErr && isMissingCategoryColumn(fetchErr)) ({ data: pageRow, error: fetchErr } = await readForImage(IMG_COLS));
  const page = pageRow as unknown as Record<string, any> | null;

  if (fetchErr || !page) { res.status(404).json({ error: 'Page not found' }); return; }

  // What the image prompts are built from: the business's own text and its category.
  const businessText = businessTextOf(page);
  const imgCategory = categoryForImages(page.category, businessText, page.business_name);

  const ownerEmail = (page as { owner_email?: string | null }).owner_email;
  if (!ownerEmail) {
    res.status(403).json({ error: 'Page has no owner — cannot deduct credits' });
    return;
  }

  let newCredits: number;
  try {
    newCredits = await checkAndDeductCredits(ownerEmail, cost);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Credit check failed';
    res.status(402).json({ error: msg });
    return;
  }

  const current: ImageStore | null = (() => {
    try { return JSON.parse((page as { user_images?: string | null }).user_images ?? 'null') as ImageStore; }
    catch { return null; }
  })();

  try {
    let serialized: string;
    let firstUrl: string | null = null;

    if (fullSet) {
      // Regenerate every image using prompts stored in ai_content
      const content = (page as { ai_content?: AiContent }).ai_content ?? {};
      const heroPrompt = content.hero?.hero_image_prompt;
      const serviceItems = content.services_or_benefits ?? content.services ?? [];
      const primaryColorHex = content.design_system?.primary_color ?? '#4f46e5';

      const imageStyle = content.design_tokens?.image_style;
      // Every prompt goes through the same builder as a single image (README part 186): a stored English prompt
      // is kept as the subject, a missing or non-English one is rebuilt for this kind of business.
      const base = { category: imgCategory, businessText, imageStyle, primaryColorHex } satisfies Partial<ImagePromptInput>;
      const [heroBuilt, ...serviceBuilt] = await Promise.all([
        buildRegenImagePrompt({ ...base, slot: 'hero', storedPrompt: heroPrompt }),
        ...serviceItems.slice(0, 3).map((s) => buildRegenImagePrompt({
          ...base, slot: 'service', storedPrompt: s.service_icon_keyword ?? s.title, serviceTitle: s.title,
        })),
      ]);
      const servicePrompts = serviceBuilt.map((b) => b.prompt);

      console.log(`[regenerateImageAi] Full set — niche: ${heroBuilt.niche}, hero: ${heroBuilt.source}, services: ${servicePrompts.length}`);

      const settled = await Promise.allSettled([
        generateAndOptimizeFalImage(heroBuilt.prompt, 'landscape_4_3', 1600, 'ai-hero'),
        ...servicePrompts.map((p) => generateAndOptimizeFalImage(p, 'landscape_4_3', 800, 'ai-service')),
      ]);

      settled.forEach((r, i) => {
        if (r.status === 'rejected') console.error(`[regenerateImageAi] Slot ${i} failed:`, r.reason);
      });

      const heroResult = settled[0];
      firstUrl = heroResult.status === 'fulfilled' ? heroResult.value : null;
      const iconUrls = settled.slice(1).map((r) =>
        r.status === 'fulfilled' ? (r.value ?? '') : '',
      );

      // If the whole batch failed there is nothing to show and nothing was
      // delivered — refund the charge and leave the existing images alone.
      // Previously this wrote an all-empty store, so a user could pay 4
      // credits and have their existing images DELETED in exchange.
      if (!firstUrl && !iconUrls.some(Boolean)) {
        await refundCredits(ownerEmail, cost);
        res.status(502).json({ error: 'יצירת התמונות נכשלה. הקרדיטים לא נוצלו והוחזרו ליתרה.' });
        return;
      }

      // Photos the owner added to the gallery are theirs — a regenerated set must not drop them
      // (nor their alt text, sizes and the about photo).
      serialized = JSON.stringify(keepOwnerExtras(current, {
        hero_image_url: firstUrl,
        icon_urls: iconUrls,
      } satisfies AiStore));
    } else {
      // Single slot regeneration. The English Flux prompt is ALWAYS built here (README part 186), from the
      // business type and the slot; the owner's text (any language) is an optional hint. Service images keep
      // the set's style template (photo or 3D icon, palette colour) so swapping one doesn't break coherence.
      const slotKind = parsedSlot!.kind;
      const pageContent = (page as { ai_content?: AiContent }).ai_content;
      const primaryColorHex = pageContent?.design_system?.primary_color ?? '#4f46e5';
      const svcIdx = parsedSlot!.kind === 'service' ? parsedSlot!.index : -1;
      const svc = svcIdx >= 0 ? (pageContent?.services_or_benefits ?? pageContent?.services ?? [])[svcIdx] : undefined;
      const stored = slotKind === 'hero' ? pageContent?.hero?.hero_image_prompt
        : slotKind === 'service' ? (svc?.service_icon_keyword ?? svc?.service_image_prompt ?? svc?.title)
        : undefined;
      const built = await buildRegenImagePrompt({
        slot: slotKind, category: imgCategory, businessText,
        ownerHint: typeof prompt === 'string' ? prompt : null,
        storedPrompt: stored, serviceTitle: svc?.title,
        imageStyle: pageContent?.design_tokens?.image_style, primaryColorHex,
      });
      console.log(`[regenerateImageAi] ${slotKind} — niche: ${built.niche}, subject: ${built.source}${built.rebuilt ? ' (rebuilt: food check)' : ''}`);
      const finalPrompt = built.prompt;
      const singleMaxWidth = slotKind === 'service' ? 800 : slotKind === 'gallery' ? 1200 : 1600;
      const url = await generateAndOptimizeFalImage(
        finalPrompt, 'landscape_4_3', singleMaxWidth, slotKind === 'service' ? 'ai-service' : 'ai-hero',
      );
      firstUrl = url;
      const updatedStore = applyImageSlot(current, parsedSlot!, url);
      serialized = JSON.stringify(updatedStore);
    }

    const { error: saveErr } = await supabase
      .from('landing_pages')
      .update({ user_images: serialized })
      .eq('id', id);

    if (saveErr) {
      // Generated but not persisted — the user got nothing. Refund, and don't
      // leak the raw DB error to the client (see README convention #4).
      console.error('[regenerateImageAi] save failed:', saveErr.message);
      await refundCredits(ownerEmail, cost);
      res.status(500).json({ error: 'שמירת התמונה נכשלה. הקרדיטים לא נוצלו והוחזרו ליתרה.' });
      return;
    }

    touchDraft(id);
    res.json({ url: firstUrl, user_images: serialized, credits: newCredits });
  } catch (err) {
    // The charge already happened (credits are deducted before the generation
    // starts, so the AI spend is always covered). Nothing was delivered here,
    // so give the credits back rather than silently keeping them.
    console.error('[regenerateImageAi] Image generation failed:', err);
    await refundCredits(ownerEmail, cost);
    res.status(500).json({ error: 'יצירת התמונה נכשלה. הקרדיטים לא נוצלו והוחזרו ליתרה.' });
  }
}

// ─── Text regeneration (single section or full page) ─────────────────────────

export async function regenerateText(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const { sectionName, userPrompt, cost } = req.body as {
    sectionName?: string;
    userPrompt?: string;
    cost?: number;
  };

  if (!sectionName?.trim()) {
    res.status(400).json({ error: 'sectionName is required' });
    return;
  }

  // The price is derived from the requested SCOPE on the server, never taken
  // from the request body — a client-supplied price is a client-supplied money
  // decision (README convention #3). A full-page rewrite runs the whole
  // two-call generation pipeline; a single section is one small call.
  const isFullPage = sectionName.trim() === 'all';
  const parsedCost = isFullPage ? CREDIT_COSTS.TEXT_FULL_PAGE : CREDIT_COSTS.TEXT_SECTION;

  // `cost` is still accepted, but only as the price the CLIENT displayed to the
  // user. If it disagrees with the real price, the UI is stale — refuse rather
  // than silently charging a number the user was never shown.
  if (typeof cost === 'number' && Math.round(cost) !== parsedCost) {
    res.status(409).json({
      error: 'המחיר בעמוד אינו מעודכן. יש לרענן את הדף ולנסות שוב.',
    });
    return;
  }

  const REGEN_COLS = 'id, owner_email, business_name, about_business, user_provided_text, design_style, page_goal, phone_number, address, ai_content';
  const readForRegen = (cols: string) => supabase.from('landing_pages').select(cols).eq('id', id).single();
  // category comes with migration 053; before it has run the page is read without it (= a general page).
  let { data: pageRow, error: fetchErr } = await readForRegen(`${REGEN_COLS}, category`);
  if (fetchErr && isMissingCategoryColumn(fetchErr)) ({ data: pageRow, error: fetchErr } = await readForRegen(REGEN_COLS));
  const page = pageRow as unknown as Record<string, any> | null;

  if (fetchErr || !page) {
    res.status(404).json({ error: 'Page not found' });
    return;
  }

  // Charge the page's OWNER, resolved from the page row itself. This used to
  // take the account to charge from req.body.email (checked for equality with
  // the owner, so not directly exploitable, but it trusted a client-supplied
  // identifier for a money-adjacent decision — see README convention #3).
  // Access is already enforced upstream by requireAuth + requireOwnPage.
  const ownerEmail = (page.owner_email as string | null | undefined)?.trim().toLowerCase();
  if (!ownerEmail) {
    res.status(403).json({ error: 'Page has no owner — cannot deduct credits' });
    return;
  }

  let newCredits: number;
  try {
    newCredits = await checkAndDeductCredits(ownerEmail, parsedCost);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Credit check failed';
    res.status(402).json({ error: msg });
    return;
  }

  const currentContent = page.ai_content as AiContent;

  try {
    let updatedContent: AiContent;

    if (isFullPage) {
      // Full page rewrite — reconstruct GenerateInput from stored fields
      const vibeProxy = [page.about_business, page.design_style, page.business_name]
        .filter(Boolean)
        .join(', ');

      const category = templateFor(page.category);
      updatedContent = await generateAiContent({
        business_name: page.business_name as string,
        phone_number: (page.phone_number as string | undefined) ?? '',
        address: (page.address as string | undefined) ?? currentContent.contact?.address ?? undefined,
        vibe: vibeProxy,
        design_style: page.design_style ?? undefined,
        about_business: page.about_business ?? undefined,
        user_provided_text: page.user_provided_text ?? undefined,
        page_goal: page.page_goal ?? undefined,
        image_source: 'none',
        category,
        cta_type: currentContent.contact?.cta_type,
      });
      // What the owner entered or switched survives the rewrite (doctor and team, languages, hidden sections, contact method).
      updatedContent = carryOverOwnerData(currentContent, updatedContent, defaultHiddenSections(category));
    } else {
      // Single section rewrite
      const businessContext = {
        business_name: page.business_name as string,
        vibe: page.about_business ?? page.design_style ?? undefined,
        page_goal: page.page_goal ?? undefined,
        category: page.category as string | null | undefined,
      };

      const rewritten = await regenerateSectionText(
        sectionName,
        getSectionData(currentContent, sectionName),
        businessContext,
        userPrompt,
      );

      updatedContent = mergeSectionIntoContent(currentContent, sectionName, rewritten);
    }

    const { data: saved, error: saveErr } = await supabase
      .from('landing_pages')
      .update({ ai_content: updatedContent })
      .eq('id', id)
      .select('id, ai_content')
      .single();

    if (saveErr || !saved) {
      console.error('[regenerateText] save failed:', saveErr?.message);
      await refundCredits(ownerEmail, parsedCost);
      res.status(500).json({ error: 'שמירת הטקסט נכשלה. הקרדיטים לא נוצלו והוחזרו ליתרה.' });
      return;
    }

    touchDraft(id);
    res.json({ ai_content: (saved as { ai_content: AiContent }).ai_content, credits: newCredits });
  } catch (err) {
    // Charged up-front; nothing was delivered — give the credits back.
    console.error('[regenerateText] AI call failed:', err);
    await refundCredits(ownerEmail, parsedCost);
    res.status(500).json({ error: 'הכתיבה מחדש נכשלה. הקרדיטים לא נוצלו והוחזרו ליתרה.' });
  }
}

// Extracts the relevant slice of ai_content for the given sectionName
function getSectionData(content: AiContent, sectionName: string): unknown {
  if (sectionName === 'hero') return content.hero ?? {};
  if (sectionName === 'about') return content.about ?? {};
  if (sectionName.startsWith('services.')) {
    const idx = parseInt(sectionName.split('.')[1], 10);
    return (content.services_or_benefits ?? content.services ?? [])[idx] ?? {};
  }
  return {};
}

// Deep-merges the rewritten section back into a copy of ai_content
function mergeSectionIntoContent(content: AiContent, sectionName: string, rewritten: unknown): AiContent {
  const next = { ...content } as AiContent;
  if (sectionName === 'hero') {
    next.hero = { ...content.hero, ...(rewritten as AiContent['hero']) };
    return next;
  }
  if (sectionName === 'about') {
    next.about = { ...content.about, ...(rewritten as AiContent['about']) };
    return next;
  }
  if (sectionName.startsWith('services.')) {
    const idx = parseInt(sectionName.split('.')[1], 10);
    const arr = [...(content.services_or_benefits ?? content.services ?? [])];
    if (arr[idx]) {
      arr[idx] = { ...arr[idx], ...(rewritten as typeof arr[0]) };
    }
    next.services_or_benefits = arr;
    return next;
  }
  return next;
}

// ─── Page category (README part 141) ──────────────────────────────────────────

/**
 * PATCH /api/landing/:id/category  { category }
 * The owner's quiet change of a page's category (from the editor). Re-orders the sections and sets
 * category_source = 'manual', so nothing ever re-detects it. The text is NOT rewritten here: the editor
 * offers that separately (it costs credits). Switching to a template that starts some sections switched off
 * (health: before/after) adds them to hidden_sections; nothing the owner already hid is shown again.
 */
export async function updatePageCategory(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  const category = (req.body as { category?: unknown } | undefined)?.category;
  if (!isCategoryId(category)) { res.status(400).json({ error: 'קטגוריה לא תקינה.' }); return; }

  const { data: row, error: readErr } = await supabase.from('landing_pages').select('id, ai_content').eq('id', id).single();
  if (readErr || !row) { res.status(404).json({ error: 'הדף לא נמצא.' }); return; }
  const content = ((row as { ai_content?: AiContent }).ai_content ?? {}) as AiContent;
  const hidden = [...new Set([...(content.hidden_sections ?? []), ...defaultHiddenSections(category)])];
  const nextContent: AiContent = hidden.length ? { ...content, hidden_sections: hidden } : content;

  const { error } = await supabase
    .from('landing_pages')
    .update({ category, category_source: 'manual', ai_content: nextContent })
    .eq('id', id);
  if (error) {
    if (isMissingCategoryColumn(error)) {
      res.status(503).json({ error: 'שינוי הקטגוריה ייפתח בקרוב.', code: 'not_migrated' });
      return;
    }
    serverError(res, error, '[LANDING]');
    return;
  }
  touchDraft(id);
  res.json({ category: normalizeCategory(category), category_source: 'manual', ai_content: nextContent });
}

// ─── Legacy credit endpoint (deprecated — column dropped) ────────────────────

export async function useAiEdit(_req: Request, res: Response): Promise<void> {
  res.status(410).json({ error: 'This endpoint is deprecated. Use the unified credits system.' });
}
