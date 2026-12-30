// Which account a request acts on (team access, README part 154; migration 058).
//
// Every signed-in request has an ACTOR (the person whose Supabase token it carries) and an ACCOUNT (whose
// data it reads and writes). They are the same person unless a member is working inside an owner's account:
//
//   • the dashboard sends `X-Pagey-Account: <owner email>` (client/src/lib/api.ts) on its own data calls;
//   • the page editor sends nothing: requireOwnPage finds the page's owner and checks the membership itself.
//
// requireAuth calls resolveActingAccount() once, and from then on `req.authEmail` IS the account email,
// so every controller that already keys its data by req.authEmail (pages, businesses, the business card,
// automation, posts, reviews, the Google listing, entitlements) works on the owner's data without its own
// change. `req.actorEmail` keeps the real person, for the audit log and the owner-only checks.
//
// DEFAULT DENY: a member reaches only the routes in EDITOR_ROUTES below. Any other route asked for with
// the header answers 403, whatever it is (billing, account deletion, member management, coupons, admin,
// and every route added later until someone adds it here on purpose). The owner-only routes ALSO carry
// requireAccountOwner, so they stay owner-only even if this list is edited by mistake.
//
// README part 181 (the owner's decision): a member may do everything in the account EXCEPT billing and
// payments (subscription, credits, coupons, renewal), deleting the account, managing the team, the personal
// email settings, and admin. That includes pages (create, publish, keep, hide, delete) and the Google
// connection; the OAuth state then names both the account and the member, and the callback re-checks the
// membership (controllers/gbp.controller.ts).

import type { NextFunction, Request, Response } from 'express';
import { audit, isActiveMember, normEmail, type MemberRole } from '../services/teamAccess.service';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** The signed-in person. Equals authEmail unless a member acts inside an owner's account. */
      actorEmail?: string;
      /** 'owner' on the caller's own account; 'editor' when acting as a member of another account. */
      accountRole?: 'owner' | MemberRole;
    }
  }
}

export const ACCOUNT_HEADER = 'x-pagey-account';

/**
 * What a member ("editor") may do inside an owner's account: manage the business dashboard and edit pages.
 * Keys are `METHOD <mount path><route path>`, exactly as Express matched the route, so a new route is
 * never on this list by accident (no prefixes, no patterns).
 */
export const EDITOR_ROUTES: ReadonlySet<string> = new Set([
  // ── pages: list, leads, editing (never create, publish, renew, delete) ──
  'GET /api/landing/my-pages',
  'GET /api/landing/my-leads',
  'POST /api/landing/leads/:kind/:id/contacted',   // README part 174: "חזרתי ללקוח" (a member answers customers too)
  'PATCH /api/landing/:id',
  'PATCH /api/landing/:id/category',
  'POST /api/landing/:id/regenerate-text',
  'POST /api/landing/:id/use-ai-edit',
  'POST /api/landing/:id/update-image-upload',
  'POST /api/landing/:id/update-logo',
  'DELETE /api/landing/:id/logo',
  'DELETE /api/landing/:id/image/:slot',
  'POST /api/landing/:id/regenerate-image-ai',
  'GET /api/landing/:id/translations',
  'POST /api/landing/:id/translations',
  'PATCH /api/landing/:id/translations/:lang',
  'POST /api/landing/:id/translations/:lang/refresh',
  'POST /api/landing/:id/translations/:lang/publish',
  'DELETE /api/landing/:id/translations/:lang',
  'GET /api/landing/:id/google-photos',
  'POST /api/landing/:id/google-photos',
  'POST /api/landing/:id/refresh-from-card',
  'POST /api/landing/:id/refresh-from-card/apply',
  // README part 181: the whole page lifecycle and the editor helpers (never the renewal opt-out: billing)
  'POST /api/landing',
  'POST /api/landing/suggest-questions',
  'GET /api/landing/prefill-from-google/:businessId',
  'GET /api/landing/:id/included',
  'POST /api/landing/:id/keep',
  'POST /api/landing/:id/publish',
  'POST /api/landing/:id/pause',
  'POST /api/landing/:id/business-page',
  'POST /api/landing/:id/logo-colors',
  'POST /api/landing/:id/faq-more',
  'DELETE /api/landing/:id',
  // ── other directories (README part 170) ──
  'GET /api/seo/listings',
  'PUT /api/seo/listings/:directory',
  'POST /api/seo/listings/notice/dismiss',
  // ── the business dashboard (Google promotion) ──
  'GET /api/seo/places/:placeId/audit',
  'POST /api/seo/feedback',
  'GET /api/seo/review-requests',
  'POST /api/seo/review-requests',
  'POST /api/seo/review-requests/:id/sent',
  'POST /api/seo/review-requests/:id/reviewed',
  'DELETE /api/seo/review-requests/:id',
  'GET /api/seo/review-drafts',
  'POST /api/seo/review-drafts/:id/publish',
  'POST /api/seo/review-drafts/:id/dismiss',
  'GET /api/seo/businesses/:id/services',
  'PUT /api/seo/businesses/:id/services',
  'GET /api/seo/businesses',
  'POST /api/seo/phrases/suggest',
  'GET /api/seo/businesses/:id/plan',
  'PUT /api/seo/businesses/:id/plan',
  'POST /api/seo/businesses/:id/content-kits',
  'DELETE /api/seo/businesses/:id/content-kits/:kitId',
  'PUT /api/seo/businesses/:id/landing-page',
  'GET /api/seo/businesses/:id/child-pages',
  'GET /api/seo/premium',
  'GET /api/seo/setup',
  'PUT /api/seo/setup/:key',
  'GET /api/seo/gbp/status',
  'GET /api/seo/gbp/stats',
  'GET /api/seo/truth',
  'PUT /api/seo/truth',
  'POST /api/seo/truth/sync',
  'POST /api/seo/truth/approve',
  'GET /api/seo/truth/phrases',
  'GET /api/seo/automation',
  'PUT /api/seo/automation',
  'GET /api/seo/posts',
  'PUT /api/seo/posts/:id',
  'POST /api/seo/posts/:id/publish',
  'POST /api/seo/posts/:id/skip',
  'GET /api/seo/activity',
  'GET /api/seo/gbp/profile',
  'POST /api/seo/gbp/profile/website-from-page',
  'PUT /api/seo/gbp/profile/:field',
  'POST /api/seo/gbp/profile/:field/resolve',
  'POST /api/seo/gbp/profile/:field/polish',
  'GET /api/seo/gbp/photos',
  'POST /api/seo/gbp/photos',
  'DELETE /api/seo/gbp/photos/:id',
  'GET /api/seo/gbp/page-link',
  'POST /api/seo/gbp/page-link/photos',
  // ── day-to-day routes added after part 154 (README part 181) ──
  'GET /api/seo/review-catchup',                   // part 180: "בדיקת ביקורות" row in the reviews area
  'POST /api/seo/review-catchup',
  'GET /api/seo/review-drafts/recent',
  'POST /api/seo/review-drafts/:id/approve',
  'POST /api/seo/review-drafts/approve-positive',
  'GET /api/seo/businesses/:id/review-message',
  'PUT /api/seo/businesses/:id/review-message',
  'GET /api/seo/businesses/:id/reply-voice',       // part 184: how replies to reviews are signed
  'PUT /api/seo/businesses/:id/reply-voice',
  'GET /api/seo/gbp/categories',                   // part 169: additional Google categories
  'POST /api/seo/gbp/categories',
  'DELETE /api/seo/gbp/categories/:id',
  'GET /api/seo/truth/subservices',                // part 173: the service breakdown
  'POST /api/seo/truth/subservices/dismiss',
  'POST /api/seo/truth/phrases',                   // a search page under the existing landing page
  'POST /api/seo/posts/promo',                     // part 177: a post about a promotion or news
  'POST /api/seo/posts/promo/draft',
  'POST /api/seo/truth/manual',
  'POST /api/seo/truth/landing',
  // ── README part 181: setup, saved businesses, search pages, the Google connection ──
  'GET /api/seo/journey',
  'POST /api/seo/journey/start',
  'PUT /api/seo/journey/business',
  'PUT /api/seo/journey/profile-pending',
  'POST /api/seo/journey/setup-complete',
  'POST /api/seo/journey/activate',
  'POST /api/seo/journey/event',
  'POST /api/seo/places/autocomplete',
  'POST /api/seo/businesses',
  'DELETE /api/seo/businesses/:id',
  'POST /api/seo/businesses/:id/child-pages',
  'DELETE /api/seo/businesses/:id/child-pages/:pageId',
  'GET /api/seo/gbp/oauth/start',                  // the callback is public: it trusts the signed state only
  'POST /api/seo/gbp/disconnect',
  'PUT /api/seo/gbp/location',
  'POST /api/seo/gbp/use-connected',
  // ── the account's status (read only). Email settings stay personal: /api/me/email-prefs is not here. ──
  'GET /api/me/status',
  // README part 187: the home's value panel and the task card's state (the account's home, not personal settings)
  'GET /api/me/value-summary',
  'GET /api/me/tasks',
  'PUT /api/me/tasks/:key',
  'POST /api/me/tasks/:key/signal',
]);

/** The matched route as `METHOD /mount/path`, or null outside a route (router.use middleware). */
export function routeKey(req: Request): string | null {
  const path = (req.route as { path?: unknown } | undefined)?.path;
  if (typeof path !== 'string') return null;
  return `${req.method.toUpperCase()} ${req.baseUrl}${path === '/' ? '' : path}`;
}

export const isEditorRoute = (req: Request): boolean => {
  const k = routeKey(req);
  return k !== null && EDITOR_ROUTES.has(k);
};

export interface ActingAccount { actorEmail: string; accountEmail: string; role: 'owner' | MemberRole }

/** The request's actor/account/role after requireAuth (and requireOwnPage) ran. */
export function actingAccount(req: Request): ActingAccount {
  const account = req.authEmail ?? '';
  return { actorEmail: req.actorEmail ?? account, accountEmail: account, role: req.accountRole ?? 'owner' };
}

/** Act as `owner` for this request (a verified membership only). */
export function actAsMember(req: Request, res: Response, actor: string, owner: string): void {
  req.actorEmail = actor;
  req.authEmail = owner;
  req.accountRole = 'editor';
  // Audit every change a member makes inside the owner's account (page edits, automation settings, ...).
  if (req.method !== 'GET' && req.method !== 'HEAD' && !res.locals.teamAuditHooked) {
    res.locals.teamAuditHooked = true;
    res.on('finish', () => {
      if (res.statusCode < 400 && req.accountRole === 'editor' && req.actorEmail && req.authEmail) {
        void audit(req.authEmail, req.actorEmail, routeKey(req) ?? `${req.method} ${req.baseUrl}`, typeof req.params?.id === 'string' ? req.params.id : null);
      }
    });
  }
}

export function actAsSelf(req: Request, actor: string): void {
  req.actorEmail = actor;
  req.authEmail = actor;
  req.accountRole = 'owner';
}

/**
 * The central decision. Called by requireAuth with the verified actor email.
 *   no header / own email  -> the actor's own account (owner)
 *   header = owner X       -> X's account (editor), only if the route is on EDITOR_ROUTES AND the actor is an
 *                             ACTIVE member of X right now. Otherwise null: the caller answers 403.
 */
export async function resolveActingAccount(req: Request, actorRaw: string): Promise<ActingAccount | null> {
  const actor = normEmail(actorRaw);
  const raw = req.headers[ACCOUNT_HEADER];
  const asked = normEmail(Array.isArray(raw) ? raw[0] : raw);
  if (!asked || asked === actor) return { actorEmail: actor, accountEmail: actor, role: 'owner' };
  if (!isEditorRoute(req)) return null;
  const role = await isActiveMember(asked, actor);
  if (!role) return null;
  return { actorEmail: actor, accountEmail: asked, role };
}

/** Owner-only routes: billing, account deletion, member management, coupons, Google connect/disconnect. */
export function requireAccountOwner(req: Request, res: Response, next: NextFunction): void {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  if ((req.actorEmail && req.actorEmail !== req.authEmail) || (req.accountRole && req.accountRole !== 'owner')) {
    res.status(403).json({ error: 'רק בעלי החשבון יכולים לבצע את הפעולה הזו.', code: 'owner_only' });
    return;
  }
  next();
}
