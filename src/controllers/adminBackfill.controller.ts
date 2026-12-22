import type { Request, Response } from 'express';
import { supabase } from '../config/supabase';
import { accessFor } from '../services/reviewAlerts.service';
import { listLocations } from '../services/gbpGoogle';
import { addBusiness, listBusinesses } from '../services/seoBusinesses.service';
import { entitledAccounts } from '../services/emailPrefs';
import { type BackfillDeps, backfillBusinesses } from '../services/locationChange';

const realDeps: BackfillDeps = {
  async candidates() {
    const { data, error } = await supabase.from('gbp_connections').select('email, location_name').eq('status', 'active').not('location_name', 'is', null).limit(2000);
    if (error) throw new Error(error.message);
    const entitled = new Set(await entitledAccounts());
    return ((data ?? []) as { email: string; location_name: string }[]).filter((r) => entitled.has(r.email));
  },
  businesses: (email) => listBusinesses(email),
  async location(email, name) {
    const access = await accessFor(email);
    if (!access) return null;
    return (await listLocations(access)).find((l) => l.name === name) ?? null;
  },
  add: (email, b) => addBusiness(email, b),
};

/**
 * POST /api/admin/seo/backfill-businesses { dryRun?: boolean = true, limit?: 1..200 = 50 } (README part 175, GX-01).
 * One-off: gives every connected subscriber without a saved business the row the review tools need, from the
 * connected Google location. Dry run by default (reports what it would do). Safe to repeat. One Google read per account.
 */
export async function adminBackfillBusinesses(req: Request, res: Response): Promise<void> {
  const b = (req.body ?? {}) as { dryRun?: unknown; limit?: unknown };
  const dryRun = b.dryRun !== false;
  const limit = Math.min(Math.max(Number.isInteger(b.limit) ? Number(b.limit) : 50, 1), 200);
  try {
    const rows = await backfillBusinesses({ dryRun, limit }, realDeps);
    const count = (r: string) => rows.filter((x) => x.result === r).length;
    res.json({ dryRun, checked: rows.length, created: count('created'), hasBusiness: count('has_business'), noPlaceId: count('no_place_id'), notConnected: count('not_connected'), failed: count('failed'), rows });
  } catch (e) {
    console.error('[ADMIN] backfill failed:', e instanceof Error ? e.message : e);
    res.status(500).json({ error: 'שגיאה פנימית.' });
  }
}
