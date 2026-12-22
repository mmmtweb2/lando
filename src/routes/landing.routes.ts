import { Router } from 'express';
import { createLandingPage, getLandingPage, deleteLandingPage, getMyPages, keepDraftPage, getMyLeads, setLeadContacted, updateLandingPage, publishLandingPage, getIncludedPublish, renewalOptOut, useAiEdit, updateImageUpload, regenerateImageAi, regenerateText, updatePageCategory, suggestQuestions, trackView, trackCtaClick, trackLeadEvent, updateLogo, removeLogo, removeImage } from '../controllers/landing.controller';
import { submitLead } from '../controllers/lead.controller';
import { handleUpload, handleSingleImageUpload } from '../middleware/upload.middleware';
import { rateLimit } from '../middleware/rateLimit';
import { rejectOversizeBody } from '../middleware/bodyLimit';
import { LEAD_MAX_BODY_BYTES } from '../utils/leadInput';
import { requireAuth, requireOwnPage, optionalAuth } from '../middleware/auth.middleware';
import { requireAccountOwner } from '../middleware/actingAccount';
import { prefillFromGoogle } from '../controllers/landingPrefill.controller';
import { addTranslation, editTranslation, listTranslations, publishTranslation, refreshTranslation, removeTranslation } from '../controllers/landingTranslation.controller';
import { getGooglePhotos, postGooglePhotos } from '../controllers/pageGoogle.controller';
import { postRefreshApply, postRefreshPreview } from '../controllers/pageRefresh.controller';
import { postLogoColors, postMoreFaq } from '../controllers/editorTools.controller';
import { postBusinessPage, postSitePause } from '../controllers/siteControls.controller';

const router = Router();

// Creating/regenerating a page calls the AI (real $ per request) → keep it tight.
const aiLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 30,
  message: 'ביצעתם הרבה פעולות AI בזמן קצר. נסו שוב בעוד שעה.',
});
// Lead submission is public and unauthenticated → protect against spam floods.
const leadLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 15,
  message: 'יותר מדי שליחות בזמן קצר. נסו שוב מאוחר יותר.',
});

// Second, tighter per-IP bucket keyed by IP + PAGE: one visitor/bot cannot mail-bomb a single
// business's inbox even while staying under the per-IP bucket above.
const leadPageLimiter = rateLimit({
  windowMs: 10 * 60 * 1000, // 10 minutes
  max: 5,
  key: (req) => `${req.ip || req.socket.remoteAddress || 'unknown'}|${req.params.id}`,
  message: 'שלחתם כבר כמה פניות לדף הזה. נסו שוב מאוחר יותר.',
});

// Optional wizard intake step — one cheap Haiku call, its own (looser) budget so
// it can never eat into the page-generation allowance above.
const suggestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 60,
  message: 'יותר מדי בקשות בזמן קצר. נסו שוב מאוחר יותר.',
});

// Public page-view read (GET /:slug) — legitimate traffic can be bursty (a
// shared link, a business's own refreshing dashboard tab), so this is
// deliberately generous compared to the write-side limiters above; it exists
// only to stop a scripted flood from hammering the DB on every hit.
const pageViewLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 120,
  message: 'יותר מדי בקשות בזמן קצר. נסו שוב בעוד רגע.',
});


// Public analytics counters (view/CTA-click) — real, unauthenticated visitor
// traffic, so no requireAuth, but these are WRITES (unlike the page-read GET
// above), and a write endpoint is a much cheaper target for someone trying to
// inflate a page's numbers than a read is. Tighter than pageViewLimiter's
// 120/min for that reason, but still generous enough that a real page with a
// legitimate traffic spike (a WhatsApp broadcast, a Facebook ad) never gets
// throttled — a genuine visitor only ever fires one view + at most a handful
// of CTA clicks per session.
const trackLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 40,
  message: 'יותר מדי בקשות בזמן קצר. נסו שוב בעוד רגע.',
});

router.post('/', requireAuth, aiLimiter, handleUpload, createLandingPage);
router.post('/suggest-questions', requireAuth, suggestLimiter, suggestQuestions); // must be before /:slug-style params
router.get('/my-pages', requireAuth, getMyPages);   // must be before /:slug
router.get('/my-leads', requireAuth, getMyLeads);   // must be before /:slug
// README part 174: "חזרתי ללקוח" on one inquiry (the owner, and a team member: actingAccount EDITOR_ROUTES)
const followupLimiter = rateLimit({ windowMs: 60 * 1000, max: 60, message: 'יותר מדי בקשות בזמן קצר. נסו שוב בעוד רגע.' });
router.post('/leads/:kind/:id/contacted', followupLimiter, requireAuth, setLeadContacted);
// Wizard prefill from a connected Google business (task #16). Burst limit here, per-account daily cap in the service.
const prefillLimiter = rateLimit({ windowMs: 60 * 1000, max: 10, message: 'יותר מדי בקשות. נסו שוב בעוד דקה.' });
router.get('/prefill-from-google/:businessId', prefillLimiter, requireAuth, prefillFromGoogle); // before /:slug
router.get('/:slug', pageViewLimiter, optionalAuth, getLandingPage);  // public read; optionalAuth lets it compute isOwner

// Public, unauthenticated, fire-and-forget analytics (v1 — see
// migrations/019_page_analytics.sql). Must come before /:id-style routes
// below only matters for path-shape collisions, which these don't have
// (POST /:slug/track-view vs POST /:id/publish etc. — different literal
// suffixes so ordering here is not load-bearing, but kept next to the other
// public :slug route for readability).
router.post('/:slug/track-view', trackLimiter, trackView);
router.post('/:slug/track-cta-click', trackLimiter, trackCtaClick);
router.post('/:slug/event', trackLimiter, trackLeadEvent); // WhatsApp / call click → lead_events (migration 026)

// ── Destructive / owner-only actions ──────────────────────────────────────────
// Team access (README part 154): requireOwnPage also lets an ACTIVE member of the page owner's account through,
// but only on the member routes (middleware/actingAccount.ts EDITOR_ROUTES). Publishing, renewal, the
// included-page check and deletion are not on that list and also carry requireAccountOwner.
// requireAuth verifies the caller's identity from a real Supabase token;
// requireOwnPage confirms they own the page (or are an admin). This closes the
// hole where anyone with a page ID could edit/publish/delete/deface it.
router.get('/:id/included', requireAuth, requireOwnPage, requireAccountOwner, getIncludedPublish);
router.post('/:id/renewal-opt-out', requireAuth, requireOwnPage, requireAccountOwner, renewalOptOut);
// "השארת האתר" (README part 175): an unpublished page about to be deleted is kept for another cycle.
router.post('/:id/keep', requireAuth, requireOwnPage, requireAccountOwner, keepDraftPage);
router.post('/:id/publish', requireAuth, requireOwnPage, requireAccountOwner, publishLandingPage);
// README part 176: hide the site from customers / bring it back (migration 067), and GX-07 "זה האתר של העסק".
// Owner-only, not billing: nothing is charged, renewed or published.
const siteControlLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, message: 'יותר מדי בקשות. נסו שוב בעוד דקה.' });
router.post('/:id/pause', siteControlLimiter, requireAuth, requireOwnPage, requireAccountOwner, postSitePause);
router.post('/:id/business-page', siteControlLimiter, requireAuth, requireOwnPage, requireAccountOwner, postBusinessPage);
router.patch('/:id/category', requireAuth, requireOwnPage, updatePageCategory);
router.post('/:id/regenerate-text', requireAuth, requireOwnPage, aiLimiter, regenerateText);
// README part 171: editor suggestions (nothing is saved until "שמור שינויים"). Logo colours are free; more FAQ costs like a section rewrite.
const logoColorsLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, message: 'יותר מדי בקשות. נסו שוב בעוד דקה.' });
router.post('/:id/logo-colors', requireAuth, requireOwnPage, logoColorsLimiter, postLogoColors);
router.post('/:id/faq-more', requireAuth, requireOwnPage, aiLimiter, postMoreFaq);
router.post('/:id/use-ai-edit', requireAuth, requireOwnPage, aiLimiter, useAiEdit);
router.post('/:id/update-image-upload', requireAuth, requireOwnPage, handleSingleImageUpload, updateImageUpload);
router.post('/:id/update-logo', requireAuth, requireOwnPage, handleSingleImageUpload, updateLogo);
router.delete('/:id/logo', requireAuth, requireOwnPage, removeLogo);
router.delete('/:id/image/:slot', requireAuth, requireOwnPage, removeImage);
router.post('/:id/regenerate-image-ai', requireAuth, requireOwnPage, aiLimiter, regenerateImageAi);
// Page languages (README part 142). Translating calls the model: same hourly budget as the other AI actions.
router.get('/:id/translations', requireAuth, requireOwnPage, listTranslations);
router.post('/:id/translations', requireAuth, requireOwnPage, aiLimiter, addTranslation);
router.patch('/:id/translations/:lang', requireAuth, requireOwnPage, editTranslation);
router.post('/:id/translations/:lang/refresh', requireAuth, requireOwnPage, aiLimiter, refreshTranslation);
router.post('/:id/translations/:lang/publish', requireAuth, requireOwnPage, publishTranslation);
router.delete('/:id/translations/:lang', requireAuth, requireOwnPage, removeTranslation);
// Photos from the business's Google listing into the page gallery (README part 143). Each import fetches and
// processes photos: same hourly budget as the other heavy editor actions.
const googlePhotosLimiter = rateLimit({ windowMs: 60 * 1000, max: 20, message: 'יותר מדי בקשות. נסו שוב בעוד דקה.' });
router.get('/:id/google-photos', googlePhotosLimiter, requireAuth, requireOwnPage, getGooglePhotos);
router.post('/:id/google-photos', aiLimiter, requireAuth, requireOwnPage, postGooglePhotos);
// "עדכון הדף לפי פרטי העסק" (README part 146): a burst limit here; 3 a day per page and the timeouts in the service.
const refreshLimiter = rateLimit({ windowMs: 60 * 1000, max: 6, message: 'יותר מדי בקשות. נסו שוב בעוד דקה.' });
router.post('/:id/refresh-from-card', refreshLimiter, requireAuth, requireOwnPage, postRefreshPreview);
router.post('/:id/refresh-from-card/apply', refreshLimiter, requireAuth, requireOwnPage, postRefreshApply);
router.patch('/:id', requireAuth, requireOwnPage, updateLandingPage);
router.delete('/:id', requireAuth, requireOwnPage, requireAccountOwner, deleteLandingPage);

// Public, unauthenticated (visitor submitting the contact form) — rate-limited.
router.post('/:id/lead', leadLimiter, rejectOversizeBody(LEAD_MAX_BODY_BYTES), leadPageLimiter, submitLead);

export default router;
