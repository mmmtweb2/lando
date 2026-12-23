import type { Request, Response } from 'express';
import { FixError, runSignatureFix } from '../services/replySignatureFix.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * POST /api/admin/reviews/fix-signatures { dryRun?: boolean = true, businessId?: uuid, limit?: 1..500 = 50 } (README part 184).
 * Replies Pagey published signed "צוות <business>" get the business's own sign-off on Google. Dry run by default:
 * it lists what it would change (items[].before / after) and why the rest are left alone (skipped).
 */
export async function adminFixSignatures(req: Request, res: Response): Promise<void> {
  const b = (req.body ?? {}) as { dryRun?: unknown; businessId?: unknown; limit?: unknown };
  const dryRun = b.dryRun !== false;
  if (b.businessId !== undefined && (typeof b.businessId !== 'string' || !UUID.test(b.businessId))) { res.status(400).json({ error: 'businessId לא תקין.' }); return; }
  const limit = Math.min(Math.max(Number.isInteger(b.limit) ? Number(b.limit) : 50, 1), 500);
  try {
    res.json(await runSignatureFix({ dryRun, businessId: b.businessId as string | undefined, limit }));
  } catch (e) {
    if (e instanceof FixError) { res.status(409).json({ error: 'עכשיו זמן שקט (לילה/שבת/חג): לא מפרסמים. אפשר להריץ בדיקה (dryRun).', code: e.code }); return; }
    console.error('[ADMIN] fix-signatures failed:', e instanceof Error ? e.message : e);
    res.status(500).json({ error: 'שגיאה פנימית.' });
  }
}
