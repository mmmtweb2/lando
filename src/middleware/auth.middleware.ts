import { Request, Response, NextFunction } from 'express';
import { supabase } from '../config/supabase';
import { actAsMember, actAsSelf, isEditorRoute, resolveActingAccount } from './actingAccount';
import { isActiveMember } from '../services/teamAccess.service';

// Augment Express.Request with the verified identity we attach below.
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      authEmail?: string;
      /** The Supabase Auth user id (uuid) — needed only where an operation must
       *  reach the Auth Admin API directly (e.g. deleting the auth user itself
       *  on account deletion), since everything else in this app keys by email. */
      authUserId?: string;
      isAdmin?: boolean;
    }
  }
}

function extractBearer(req: Request): string {
  const header = req.headers.authorization ?? '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

/**
 * Verifies the Supabase access token sent in `Authorization: Bearer <token>`.
 * On success attaches `req.authEmail` (lowercased). Rejects with 401 otherwise.
 *
 * This is the real identity check: the token is validated against Supabase, so
 * unlike an email in the request body it cannot be spoofed by the caller.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: 'נדרשת התחברות.' });
    return;
  }
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user?.email) {
    res.status(401).json({ error: 'ההתחברות פגה. התחברו מחדש.' });
    return;
  }
  const actor = data.user.email.toLowerCase();
  req.authUserId = data.user.id;
  // Team access (README part 154): which account this request acts on. Default deny: a request for another
  // account is refused unless the route is a member route AND the membership is active right now.
  const acting = await resolveActingAccount(req, actor);
  if (!acting) {
    res.status(403).json({ error: 'אין לכם גישה לפעולה הזו בחשבון הזה.', code: 'no_account_access' });
    return;
  }
  if (acting.role === 'owner') actAsSelf(req, actor);
  else actAsMember(req, res, actor, acting.accountEmail);
  next();
}

/**
 * Like requireAuth, but never rejects: if a valid bearer token is present it
 * attaches req.authEmail, otherwise it just calls next() with no identity set.
 * Use this on PUBLIC routes that want to know "is the caller logged in as X"
 * (e.g. to compute an isOwner flag) without requiring login to view the page.
 */
export async function optionalAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  const token = extractBearer(req);
  if (token) {
    const { data, error } = await supabase.auth.getUser(token);
    if (!error && data.user?.email) {
      req.authEmail = data.user.email.toLowerCase();
    }
  }
  next();
}

/**
 * Requires the authenticated user to be an admin (user_profiles.is_admin = true).
 * Must run after requireAuth.
 */
export async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.authEmail) {
    res.status(401).json({ error: 'נדרשת התחברות.' });
    return;
  }
  // The real person, never the account a member is acting in (an admin owner's member is not an admin).
  if (req.accountRole === 'editor' || (req.actorEmail && req.actorEmail !== req.authEmail)) {
    res.status(403).json({ error: 'גישת מנהל בלבד.' });
    return;
  }
  const { data } = await supabase
    .from('user_profiles')
    .select('is_admin')
    .eq('email', req.authEmail)
    .single();
  if (!data?.is_admin) {
    res.status(403).json({ error: 'גישת מנהל בלבד.' });
    return;
  }
  req.isAdmin = true;
  next();
}

/**
 * Requires the authenticated user to OWN the landing page referenced by :id, to be an ACTIVE member of the
 * page owner's account on a member route (team access, README part 154), or to be an admin. Must run after
 * requireAuth. Returns 404 if the page does not exist, 403 otherwise.
 *
 * After it, req.authEmail is the page owner's account for a member (so credits, limits and the rest key by the
 * owner, as for the owner), and req.actorEmail is the member. Admin and owner checks use the REAL person.
 */
export async function requireOwnPage(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (!req.authEmail) {
    res.status(401).json({ error: 'נדרשת התחברות.' });
    return;
  }
  const actor = req.actorEmail ?? req.authEmail;
  const { id } = req.params;
  const { data: page, error } = await supabase
    .from('landing_pages')
    .select('owner_email')
    .eq('id', id)
    .single();

  if (error || !page) {
    res.status(404).json({ error: 'הדף לא נמצא.' });
    return;
  }

  const owner = ((page as { owner_email?: string | null }).owner_email ?? '').toLowerCase();
  if (owner && owner === actor) {
    actAsSelf(req, actor);
    next();
    return;
  }

  // A member of the page owner's account, on a route members may use (default deny: publish, delete,
  // renewal and the included-page check are not on it).
  if (owner && isEditorRoute(req) && (await isActiveMember(owner, actor))) {
    actAsMember(req, res, actor, owner);
    next();
    return;
  }

  // Fall back to admin override: the real person's own profile.
  const { data: prof } = await supabase
    .from('user_profiles')
    .select('is_admin')
    .eq('email', actor)
    .single();
  if (prof?.is_admin) {
    actAsSelf(req, actor);
    req.isAdmin = true;
    next();
    return;
  }

  res.status(403).json({ error: 'אין לך הרשאה לפעול על דף זה.' });
}
