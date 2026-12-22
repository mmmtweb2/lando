// Run: npx tsx scripts/test-v4-site.ts
// Dashboard v4 stage 2, "האתר שלי" and the site editor (README part 176): the editor's deep links, hiding a site
// from customers (migration 067) and what a visitor then gets, "זה האתר של העסק" (GX-07) and its ownership checks,
// the one contact sheet's rules, the services list, the colours, and the search pages' look (GX-15).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EDITOR_FOCI, FOCUS_SECTION, dashboardReturnHref, isEditorFocus, parseEditorLink, withoutEditorLink } from '../client/src/dashboard/v4/editorLink';
import { editorHref } from '../client/src/dashboard/v4/routing';
import { PauseFailure, isMissingPauseColumn, isPausedRow, pausedBody, publicGate, setSitePaused, type PauseDeps } from '../src/services/sitePause.service';
import { BUSINESS_PAGE_ACTIVITY, BusinessPageFailure, setBusinessPage, type BusinessPageDeps } from '../src/services/businessPage.service';
import { inheritSiteDesign } from '../src/services/childDesign';
import { CONTACT_SHEET_MESSAGES, contactDraftFromPage, contactFormErrors, contactSavePlan, draftFromForm, formFromDraft } from '../client/src/dashboard/v4/sheets/contactForm';
import { CONTACT_MESSAGES } from '../client/src/lib/pageContact';
import { SERVICES_MAX, addService, cleanServices, moveService, removeService, servicesDraftError, servicesKey, servicesListError } from '../client/src/lib/servicesEdit';
import { validateContentEdit } from '../src/utils/pageEditInput';
import { currentColors, withColors, FALLBACK_PRIMARY } from '../client/src/lib/siteColors';
import { creditsInWords } from '../client/src/lib/creditWords';
import { monthInquiries } from '../client/src/dashboard/v4/sheets/siteStats';
import { isDesignV3 } from '../client/src/lib/designChoice';
import { EDITOR_ROUTES } from '../src/middleware/actingAccount';
import { ROWS, row, shows } from '../client/src/dashboard/v4/ia';

const root = join(__dirname, '..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const C = '33333333-3333-4333-8333-333333333333';

(async () => {
  // ── 1. the editor's deep links ───────────────────────────────────────────────────────────────────────────
  assert.deepEqual(parseEditorLink('?edit=1&focus=colors'), { edit: true, focus: 'colors' });
  assert.deepEqual(parseEditorLink('?edit=1'), { edit: true, focus: null });
  assert.deepEqual(parseEditorLink('?focus=contact'), { edit: true, focus: 'contact' }, 'a focus alone still opens the editor');
  assert.deepEqual(parseEditorLink('?edit=1&focus=nonsense'), { edit: true, focus: null }, 'an unknown tool is ignored, never an error');
  assert.deepEqual(parseEditorLink('?design=3'), { edit: false, focus: null });
  assert.deepEqual(parseEditorLink(''), { edit: false, focus: null });
  for (const f of ['colors', 'hero-image', 'services', 'contact', 'gallery', 'logo', 'faq', 'texts'] as const) {
    assert.ok(isEditorFocus(f), `${f} is a tool the dashboard links to`);
    const href = editorHref('maya brows', f);
    assert.equal(href, `/p/maya%20brows?edit=1&focus=${f}`);
    assert.deepEqual(parseEditorLink(href.slice(href.indexOf('?'))), { edit: true, focus: f }, `${f}: the link the dashboard writes is the link the editor reads`);
  }
  // every tool either opens a panel or scrolls to its part of the page (LandingViewer focusRunner)
  const viewer = read('client/src/pages/LandingViewer.tsx');
  for (const f of EDITOR_FOCI) {
    assert.ok(FOCUS_SECTION[f] || new RegExp(`case '${f}':`).test(viewer), `focus=${f} does something in the editor`);
  }
  assert.equal(withoutEditorLink('?edit=1&focus=colors&design=3'), '?design=3', 'the one-shot params are dropped, the rest stays');
  assert.equal(withoutEditorLink('?edit=1'), '');
  assert.equal(dashboardReturnHref({ id: A, parent_id: null }), `/dashboard?area=site&site=${A}`);
  assert.equal(dashboardReturnHref({ id: B, parent_id: A }), `/dashboard?area=site&site=${A}`, 'a search page goes back to its site');
  assert.equal(dashboardReturnHref(null), '/dashboard?area=site');
  // the dashboard opens the editor in the SAME tab (no target=_blank on editor links)
  for (const f of ['client/src/dashboard/v4/areas/Site.tsx', 'client/src/dashboard/v4/areas/Home.tsx']) {
    const src = read(f);
    assert.ok(!/editorHref\([^)]*\)[^>]*target="_blank"/.test(src), `${f}: editor links stay in the tab`);
  }
  // the editor: named tools, no icon-only round buttons, back to the dashboard, no WhatsApp button while editing
  assert.ok(viewer.includes("label: 'שמירת השינויים'") && viewer.includes("label: 'חזרה לדשבורד'") && viewer.includes("label: 'פרטי קשר'"));
  assert.ok(viewer.includes("label: 'צבעים'") && viewer.includes("label: 'לוגו'") && viewer.includes("label: 'סוג העסק'") && viewer.includes("label: 'שפות'"));
  assert.ok(viewer.includes('ניסוח חדש לכותרת (${creditsInWords(CREDIT_COSTS.TEXT_SECTION)})'));
  assert.ok(viewer.includes('ניסוח מחדש של כל האתר (${creditsInWords(CREDIT_COSTS.TEXT_FULL_PAGE)})'));
  assert.ok(!/✦/.test(viewer.slice(viewer.indexOf('const editorTools'), viewer.indexOf('async function polishService'))), 'credits in words, never ✦');
  assert.ok(!viewer.includes("🎨"), 'the round 🎨 button is gone');
  assert.ok(!/fixed top-20 right-\[/.test(viewer), 'no round tool buttons pinned under the header');
  assert.ok(viewer.includes('{!showFab || isEditingMode ? null'), 'the floating WhatsApp button hides in edit mode');
  assert.ok(!viewer.includes('<ContactEditPanel'), 'the editor opens the ONE contact sheet');
  assert.equal(creditsInWords(1), 'קרדיט אחד');
  assert.equal(creditsInWords(6), '6 קרדיטים');

  // ── 2. hiding a site (migration 067) ──────────────────────────────────────────────────────────────────────
  const pages: Record<string, { owner_email: string; parent_id: string | null; paused_at: string | null }> = {
    [A]: { owner_email: 'o@x.com', parent_id: null, paused_at: null },
    [B]: { owner_email: 'o@x.com', parent_id: A, paused_at: null },
    [C]: { owner_email: 'other@x.com', parent_id: null, paused_at: null },
  };
  let writes = 0;
  const pauseDeps = (migrated = true): PauseDeps => ({
    read: async (id) => (pages[id] ? { owner_email: pages[id].owner_email, parent_id: pages[id].parent_id } : null),
    write: async (id, at) => {
      if (!migrated) return 'not_migrated';
      writes++;
      if (at && pages[id].paused_at) return { at: pages[id].paused_at };
      pages[id].paused_at = at;
      return { at };
    },
  });
  const t1 = new Date('2026-12-22T10:00:00Z'), t2 = new Date('2026-12-23T10:00:00Z');
  assert.equal(await setSitePaused('o@x.com', A, true, t1, pauseDeps()), t1.toISOString());
  assert.equal(await setSitePaused('O@X.com ', A, true, t2, pauseDeps()), t1.toISOString(), 'hiding again keeps the first date (idempotent)');
  assert.equal(await setSitePaused('o@x.com', A, false, t2, pauseDeps()), null, 'brought back');
  const before = writes;
  await assert.rejects(setSitePaused('o@x.com', C, true, t1, pauseDeps()), (e: unknown) => e instanceof PauseFailure && e.code === 'not_found', "someone else's site is not found");
  await assert.rejects(setSitePaused('o@x.com', B, true, t1, pauseDeps()), (e: unknown) => e instanceof PauseFailure && e.code === 'child', 'a search page follows its site');
  await assert.rejects(setSitePaused('o@x.com', A, 'yes', t1, pauseDeps()), (e: unknown) => e instanceof PauseFailure && e.code === 'bad_request');
  await assert.rejects(setSitePaused('o@x.com', 'nope', true, t1, pauseDeps()), (e: unknown) => e instanceof PauseFailure && e.code === 'bad_request');
  assert.equal(writes, before, 'nothing is written for a refused request');
  await assert.rejects(setSitePaused('o@x.com', A, true, t1, pauseDeps(false)), (e: unknown) => e instanceof PauseFailure && e.code === 'not_migrated', 'before 067 it says so');
  assert.ok(isMissingPauseColumn({ code: '42703', message: 'column landing_pages.paused_at does not exist' }));
  assert.ok(isMissingPauseColumn({ message: "Could not find the 'paused_at' column of 'landing_pages' in the schema cache" }));
  assert.ok(!isMissingPauseColumn({ message: 'timeout' }));
  assert.ok(isPausedRow({ paused_at: t1.toISOString() }) && !isPausedRow({ paused_at: null }) && !isPausedRow({}), 'no column = never hidden');

  // what a visitor gets: the owner always sees the page; a draft is still "not found"; a frozen page keeps its notice
  const visitor = { privileged: false }, owner = { privileged: true };
  assert.equal(publicGate({ status: 'published', paused: false }, visitor), 'ok');
  assert.equal(publicGate({ status: 'published', paused: true }, visitor), 'paused');
  assert.equal(publicGate({ status: 'published', paused: true }, owner), 'ok', 'the owner sees what they hid');
  assert.equal(publicGate({ status: 'draft', paused: true }, visitor), 'not_found', 'a draft stays secret');
  assert.equal(publicGate({ status: 'frozen', paused: true }, visitor), 'frozen');
  assert.equal(publicGate({ status: null, paused: false }, visitor), 'ok', 'legacy rows without a status behave as before');
  const body = pausedBody({ business_name: 'מאיה', phone_number: '050-0000000', ai_content: { contact: { phone: '052-1234567' }, hero: { title: 'secret' } } });
  assert.deepEqual(Object.keys(body).sort(), ['business_name', 'error', 'paused', 'phone'], 'only the name and the phone');
  assert.equal(body.phone, '052-1234567', "the site's own call number first");
  assert.equal(pausedBody({ business_name: 'x', phone_number: '03-5555555', ai_content: {} }).phone, '03-5555555');
  assert.equal(pausedBody({ business_name: 'x', phone_number: '', ai_content: null }).phone, null);
  // the server respects it everywhere a visitor reaches the site
  const landing = read('src/controllers/landing.controller.ts');
  assert.match(landing, /publicGate\(\{ status: pageStatus, paused \}/);
  assert.match(landing, /gate === 'paused'[\s\S]{0,300}res\.status\(410\)\.json\(pausedBody/);
  assert.match(landing, /paused = !!\(await readPausedAt\(parentId\)\)/, 'a search page follows its site');
  assert.match(landing, /'paused_at',\n\] as const;/, 'paused_at is an internal field: never sent to visitors');
  assert.match(read('src/controllers/og.controller.ts'), /ogPaused/, 'no rich link preview of a hidden site');
  assert.match(read('src/controllers/sitemap.controller.ts'), /pausedIds\(\)/, 'a hidden site leaves the sitemap');
  assert.match(read('src/controllers/lead.controller.ts'), /readPausedAt\(leadParentId \?\? id\)/, 'a hidden site takes no inquiries');
  assert.match(viewer, /if \(body\.paused\) \{ setPausedInfo/, 'the visitor gets the friendly page');
  assert.match(viewer, /האתר בהפסקה קצרה/);
  // the migration: idempotent, RLS enabled and forced, no billing column touched
  const sql = read('migrations/067_site_pause.sql');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ/);
  assert.match(sql, /CREATE INDEX IF NOT EXISTS/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/);
  assert.ok(!/status|expires_at|credits|subscription/i.test(sql.split('\n').filter((l) => !l.startsWith('--')).join('\n')), 'the migration touches nothing else');

  // ── 3. "זה האתר של העסק" (GX-07) ──────────────────────────────────────────────────────────────────────────
  const recorded: string[] = [];
  const bizDeps = (o: Partial<{ current: string | null; claimed: string | null; promo: boolean }> = {}): BusinessPageDeps => ({
    page: async (id) => (pages[id] ? { owner_email: pages[id].owner_email, parent_id: pages[id].parent_id } : null),
    current: async () => o.current ?? null,
    claimed: async () => o.claimed ?? null,
    hasPromotion: async () => o.promo ?? true,
    record: async (_owner, id) => { recorded.push(id); return true; },
  });
  assert.deepEqual(await setBusinessPage('o@x.com', A, bizDeps()), { pageId: A, changed: true, previous: null });
  assert.deepEqual(recorded, [A]);
  assert.deepEqual(await setBusinessPage('o@x.com', A, bizDeps({ current: A })), { pageId: A, changed: false, previous: A }, 'idempotent');
  assert.equal(recorded.length, 1, 'nothing written when it already is the business site');
  const fail = async (id: string, deps: BusinessPageDeps, code: BusinessPageFailure['code'], msg: string, who = 'o@x.com') =>
    assert.rejects(setBusinessPage(who, id, deps), (e: unknown) => e instanceof BusinessPageFailure && e.code === code, msg);
  await fail(C, bizDeps(), 'not_found', "someone else's site: not found, and no hint it exists");
  await fail(A, bizDeps(), 'not_found', 'another account cannot claim it', 'evil@x.com');
  await fail('00000000-0000-4000-8000-000000000000', bizDeps(), 'not_found', 'no such site');
  await fail('not-a-uuid', bizDeps(), 'bad_request', 'bad id');
  await fail(B, bizDeps(), 'child', 'a search page cannot be the business site');
  await fail(A, bizDeps({ promo: false }), 'no_promotion', 'only with the promotion product');
  await fail(A, bizDeps({ claimed: C, current: C }), 'included', 'the included page is never moved (no billing change)');
  assert.deepEqual(await setBusinessPage('o@x.com', A, bizDeps({ claimed: A, current: B })), { pageId: A, changed: true, previous: B }, 'choosing the claimed page itself is fine');
  assert.equal(recorded.length, 2, 'refused requests write nothing');
  assert.equal(BUSINESS_PAGE_ACTIVITY.kind, 'business_page_set');
  const addon = read('src/services/seoPageAddon.service.ts');
  assert.match(addon, /\.in\('kind', \['page_created', 'business_page_set'\]\)/, 'businessPageId reads the owner\'s choice, newest first');
  // owner-only routes: requireAccountOwner, and a team member never reaches them
  const routes = read('src/routes/landing.routes.ts');
  // README part 181: a team member hides the site and links it to the listing too (requireOwnPage checks the membership)
  assert.match(routes, /router\.post\('\/:id\/pause', siteControlLimiter, requireAuth, requireOwnPage, postSitePause\)/);
  assert.match(routes, /router\.post\('\/:id\/business-page', siteControlLimiter, requireAuth, requireOwnPage, postBusinessPage\)/);
  assert.ok(EDITOR_ROUTES.has('POST /api/landing/:id/pause') && EDITOR_ROUTES.has('POST /api/landing/:id/business-page'), 'team members too');
  assert.ok(!row('site.hide').ownerOnly && !row('site.linkbusiness').ownerOnly && shows(row('site.hide'), 'pages', true));
  assert.ok(row('site.optout').ownerOnly && row('site.whitelabel').ownerOnly && !shows(row('site.optout'), 'pages', true), 'billing stays the owner\'s');
  assert.ok(row('site.hide').help && row('site.linkbusiness').help, 'both carry a "?"');
  assert.ok(!ROWS.some((r) => r.planned), 'nothing left only "planned" in the site area');

  // ── 4. the one contact sheet ──────────────────────────────────────────────────────────────────────────────
  const draft = { phone: '050-1234567', whatsapp: '', email: '', address: 'הרצל 1', business_hours: '', cta_type: 'whatsapp' as const };
  const f0 = formFromDraft(draft);
  assert.equal(f0.sameWhatsApp, true, 'no WhatsApp number of its own = "אותו מספר"');
  assert.equal(formFromDraft({ ...draft, whatsapp: '0501234567' }).sameWhatsApp, true, 'the same number written differently');
  assert.equal(formFromDraft({ ...draft, whatsapp: '052-7654321' }).sameWhatsApp, false);
  assert.deepEqual(contactFormErrors(f0), {});
  assert.equal(contactFormErrors({ ...f0, sameWhatsApp: false }).whatsapp, CONTACT_SHEET_MESSAGES.whatsappMissing, 'unchecked needs its own number');
  assert.ok(contactFormErrors({ ...f0, phone: '123' }).phone, 'a bad phone is refused');
  assert.ok(contactFormErrors({ ...f0, phone: '' }).phone, 'the phone is required');
  assert.equal(contactFormErrors({ ...f0, phone: '' }, { locked: { phone: true } }).phone, undefined, 'a phone from the listing is not checked here');
  assert.ok(contactFormErrors({ ...f0, email: 'not-an-email' }).email);
  assert.equal(contactFormErrors({ ...f0, cta_type: 'email' }).email, CONTACT_MESSAGES.emailForCta, 'the email button needs an email');
  assert.equal(contactFormErrors({ ...f0, cta_type: 'link' }).cta_type, CONTACT_MESSAGES.linkForCta, 'no link, no link button');
  assert.deepEqual(contactFormErrors({ ...f0, cta_type: 'link' }, { hasLink: true }), {});
  assert.equal(draftFromForm({ ...f0, whatsapp: '052-7654321', sameWhatsApp: true }).whatsapp, '', '"אותו מספר" stores nothing of its own');
  // a site of its own: every change is the site's
  const own = contactSavePlan(draft, { ...f0, phone: '0521112222', email: 'a@b.co' }, { googlePhone: false });
  assert.deepEqual(own, { site: { 'contact.phone': '052-1112222', 'contact.email': 'a@b.co' }, googlePhone: null });
  // Google-linked: the phone goes through the business details, never as a separate site value
  const linked = contactSavePlan(draft, { ...f0, phone: '0521112222', sameWhatsApp: false, whatsapp: '054-1112222' }, { googlePhone: true });
  assert.equal(linked.googlePhone, '052-1112222');
  assert.ok(!('contact.phone' in linked.site), 'the site does not store its own copy of the listing phone');
  assert.equal(linked.site['contact.whatsapp'], '054-1112222', 'WhatsApp is the site\'s');
  assert.equal(contactSavePlan(draft, f0, { googlePhone: true }).googlePhone, null, 'an unchanged phone is not sent to Google');
  assert.deepEqual(contactSavePlan(draft, f0, { googlePhone: false }).site, {}, 'nothing changed, nothing written');
  // the dashboard reads the site's values the way the editor does
  assert.deepEqual(contactDraftFromPage({ phone_number: '03-5555555', ai_content: { contact: { email: 'x@y.co', cta_type: 'phone' } } }),
    { phone: '03-5555555', whatsapp: '', email: 'x@y.co', address: '', business_hours: '', cta_type: 'phone' });
  assert.equal(contactDraftFromPage({ external_link: 'https://pay.example', page_goal: 'donation', ai_content: {} }).cta_type, 'link');
  assert.equal(contactDraftFromPage({ external_link: 'javascript:x', page_goal: 'donation', ai_content: {} }).cta_type, 'whatsapp');
  // one sheet: the site area, the home's shortcuts and the editor all open ContactSheet
  assert.match(read('client/src/dashboard/v4/areas/Site.tsx'), /<SiteContactSheet open=\{sheet === 'contact'\}/);
  assert.match(read('client/src/dashboard/v4/areas/Home.tsx'), /<SiteContactSheet open=\{sheet === 'phone' \|\| sheet === 'hours'\}/);
  assert.match(viewer, /<ContactSheet open=\{contactOpen\}/);

  // ── 5. services on the site ───────────────────────────────────────────────────────────────────────────────
  assert.equal(read('src/shared/servicesEdit.ts'), read('client/src/lib/servicesEdit.ts'), 'the client copy is byte for byte the server rule');
  const sv = (n: number) => Array.from({ length: n }, (_, i) => ({ title: `s${i}`, description: '' }));
  assert.equal(addService(sv(SERVICES_MAX)).length, SERVICES_MAX, 'full list: no add');
  assert.deepEqual(moveService(sv(3), 0, 1).map((s) => s.title), ['s1', 's0', 's2']);
  assert.deepEqual(moveService(sv(3), 0, -1).map((s) => s.title), ['s0', 's1', 's2'], 'edges stay');
  assert.deepEqual(removeService(sv(3), 1).map((s) => s.title), ['s0', 's2']);
  assert.deepEqual(cleanServices([{ title: ' a ', description: '' }, { title: '', description: '' }]), [{ title: 'a', description: '' }]);
  assert.ok(servicesDraftError([{ title: '', description: 'x' }]), 'a description needs a name');
  assert.equal(servicesKey({ services_or_benefits: [] }), 'services_or_benefits');
  assert.equal(servicesKey({ services: [] }), 'services');
  assert.equal(servicesListError(sv(SERVICES_MAX + 1), 3), `אפשר עד ${SERVICES_MAX} שירותים באתר.`);
  assert.equal(servicesListError(sv(15), 15), null, 'an older page with more keeps them while the list does not grow');
  assert.ok(validateContentEdit({ services_or_benefits: sv(3) }, { services_or_benefits: sv(SERVICES_MAX + 1) }).services_or_benefits, 'the server refuses a longer list');
  assert.deepEqual(validateContentEdit({ services_or_benefits: sv(3) }, { services_or_benefits: moveService(sv(3), 0, 1) }), {}, 'reorder is fine');
  assert.ok(validateContentEdit({ services: sv(1) }, { services: 'x' }).services, 'not a list');

  // ── 6. colours from the dashboard = the editor's colours ──────────────────────────────────────────────────
  const content = { design_system: { primary_color: '#112233', font_style: 'serif' }, color_palette: { secondary_accent: '#445566', surface_bg: '#fafafa' } };
  assert.deepEqual(currentColors(content), { primary: '#112233', accent: '#445566', surface: null });
  assert.deepEqual(currentColors({}), { primary: FALLBACK_PRIMARY, accent: FALLBACK_PRIMARY, surface: null });
  const next = withColors(content, { primary: '#1e3a8a', accent: '#f59e0b' });
  assert.equal(next.design_system?.primary_color, '#1e3a8a');
  assert.equal(next.design_system?.secondary_color, '#1e3a8a', 'one coherent primary');
  assert.equal(next.design_system?.accent_color, '#f59e0b');
  assert.equal(next.color_palette?.secondary_accent, '#f59e0b');
  assert.equal(next.design_system?.font_style, 'serif', 'everything else stays');
  assert.equal(next.color_palette?.surface_bg, '#fafafa');
  assert.equal(content.design_system.primary_color, '#112233', 'pure: the input is not changed');
  assert.match(viewer, /withColors\(/, 'the editor saves colours with the same helper');

  // ── 7. GX-15: search pages look like their site ───────────────────────────────────────────────────────────
  assert.equal(isDesignV3(null, { parent_id: A }), true);
  const child = { ai_content: { hero: { title: 'פתיחת סתימות בנס ציונה' }, design_system: { primary_color: '#000000' } }, logo_url: null };
  const parent = { ai_content: { hero: { title: 'דני' }, design_system: { primary_color: '#1e3a8a' }, color_palette: { secondary_accent: '#f59e0b' }, typography_pairing: 'luxury' }, logo_url: 'https://x/logo.png' };
  const seen = inheritSiteDesign(child, parent) as typeof child & { ai_content: Record<string, unknown> };
  assert.deepEqual(seen.ai_content.design_system, parent.ai_content.design_system);
  assert.deepEqual(seen.ai_content.color_palette, parent.ai_content.color_palette);
  assert.equal(seen.ai_content.typography_pairing, 'luxury');
  assert.deepEqual(seen.ai_content.hero, child.ai_content.hero, 'its own words stay its own');
  assert.equal(seen.logo_url, 'https://x/logo.png');
  assert.equal(inheritSiteDesign(child, null), child);

  // ── 8. the head's numbers: this month's inquiries of THIS site ───────────────────────────────────────────
  const now = new Date(2026, 11, 22, 12);
  const leads = [
    { landing_page_id: A, created_at: new Date(2026, 11, 3).toISOString() },
    { landing_page_id: A, created_at: new Date(2026, 10, 28).toISOString() },
    { landing_page_id: B, created_at: new Date(2026, 11, 5).toISOString() },
  ];
  assert.equal(monthInquiries(leads, A, now), 1);
  assert.equal(monthInquiries(null, A, now), 0);

  console.log('v4 site: ok');
})().catch((e) => { console.error(e); process.exit(1); });
