import type { Request, Response } from 'express';
import { isDirectoryId } from '../config/listingsDirectories';
import { cleanListingUrl, isListingStatus } from '../services/listings';
import { ListingsError, adminListings, dismissNotice, getListings, setListing } from '../services/listings.service';

// "רישום העסק במקומות נוספים" (README part 170): the owner's kit and checklist, and the admin table.
// Owner routes: requireAuth + requireProduct (routes/seo.routes.ts). Admin routes: routes/admin.routes.ts.

const EMAIL = /^[^\s@]{1,100}@[^\s@]{1,150}\.[^\s@]{2,30}$/;

function fail(res: Response, e: unknown): void {
  if (e instanceof ListingsError && e.code === 'not_migrated') { res.status(503).json({ error: 'החלק הזה עדיין לא הופעל.', code: 'not_migrated' }); return; }
  console.error('[LISTINGS]', e instanceof Error ? e.message.slice(0, 200) : 'unknown');
  res.status(500).json({ error: 'משהו השתבש. נסו שוב.' });
}

/** Validates {status, listingUrl}; answers 400 itself and returns null when bad. */
function readBody(req: Request, res: Response): { status: 'none' | 'sent' | 'active'; url: string } | null {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const url = cleanListingUrl(b.listingUrl);
  if (!isListingStatus(b.status) || url === null) {
    res.status(400).json({ error: url === null ? 'הקישור צריך להתחיל ב-https://.' : 'בקשה לא תקינה.', code: 'bad_input' });
    return null;
  }
  return { status: b.status, url };
}

/** GET /api/seo/listings */
export async function getMine(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try { res.json(await getListings(req.authEmail)); } catch (e) { fail(res, e); }
}

/** PUT /api/seo/listings/:directory {status, listingUrl?} */
export async function putMine(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  if (!isDirectoryId(req.params.directory)) { res.status(400).json({ error: 'בקשה לא תקינה.', code: 'bad_input' }); return; }
  const body = readBody(req, res);
  if (!body) return;
  try { res.json({ directory: await setListing(req.authEmail, req.params.directory, body.status, body.url, req.actorEmail ?? req.authEmail) }); } catch (e) { fail(res, e); }
}

/** POST /api/seo/listings/notice/dismiss */
export async function dismissMine(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try { await dismissNotice(req.authEmail); res.json({ ok: true }); } catch (e) { fail(res, e); }
}

/** GET /api/admin/seo/listings — every subscriber × every directory. */
export async function adminGet(_req: Request, res: Response): Promise<void> {
  try { res.json(await adminListings()); } catch (e) { fail(res, e); }
}

/** PUT /api/admin/seo/listings {email, directory, status, listingUrl?} — Moshe marks it, as a service. */
export async function adminPut(req: Request, res: Response): Promise<void> {
  const b = (req.body ?? {}) as Record<string, unknown>;
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  if (!EMAIL.test(email) || !isDirectoryId(b.directory)) { res.status(400).json({ error: 'בקשה לא תקינה.', code: 'bad_input' }); return; }
  const body = readBody(req, res);
  if (!body) return;
  try { res.json({ directory: await setListing(email, b.directory, body.status, body.url, `admin:${req.authEmail ?? ''}`) }); } catch (e) { fail(res, e); }
}
