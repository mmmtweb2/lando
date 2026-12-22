// README part 176 (dashboard v4 stage 2, "האתר שלי"): two owner-only switches on one site.
//   POST /api/landing/:id/pause          { paused: boolean }  "הסתרת האתר מלקוחות" / "החזרת האתר ללקוחות" (migration 067)
//   POST /api/landing/:id/business-page                       GX-07 "זה האתר של העסק"
// Both: requireAuth + requireOwnPage + requireAccountOwner (a team member gets 403 owner_only before this runs).
// Neither touches billing, credits, publishing or the included page's claim.
import type { Request, Response } from 'express';
import { serverError } from '../utils/httpErrors';
import { PauseFailure, setSitePaused } from '../services/sitePause.service';
import { BusinessPageFailure, setBusinessPage } from '../services/businessPage.service';
import { forgetPageGoogle } from '../services/pageGoogle.service';

const PAUSE_STATUS: Record<PauseFailure['code'], number> = { bad_request: 400, not_found: 404, child: 400, not_migrated: 503 };
const BUSINESS_STATUS: Record<BusinessPageFailure['code'], number> = { bad_request: 400, not_found: 404, child: 400, no_promotion: 403, included: 409 };

export async function postSitePause(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try {
    const at = await setSitePaused(email, req.params.id, (req.body as { paused?: unknown } | undefined)?.paused, new Date());
    res.json({ ok: true, paused_at: at });
  } catch (e) {
    if (e instanceof PauseFailure) { res.status(PAUSE_STATUS[e.code]).json({ error: e.message, code: e.code }); return; }
    serverError(res, e, '[SITE_PAUSE]');
  }
}

export async function postBusinessPage(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try {
    const r = await setBusinessPage(email, req.params.id);
    // the Google block of both sites is cached for a few minutes: the change shows on the next read
    if (r.changed) { forgetPageGoogle(r.pageId); if (r.previous) forgetPageGoogle(r.previous); }
    res.json({ ok: true, pageId: r.pageId, changed: r.changed });
  } catch (e) {
    if (e instanceof BusinessPageFailure) { res.status(BUSINESS_STATUS[e.code]).json({ error: e.message, code: e.code }); return; }
    serverError(res, e, '[BUSINESS_PAGE]');
  }
}
