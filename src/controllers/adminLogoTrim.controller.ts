import type { Request, Response } from 'express';
import { supabase } from '../config/supabase';
import { trimLogo } from '../services/logoTrim';
import { processAndSave } from '../services/image.service';
import { readLogo } from './editorTools.controller';

export interface LogoTrimRow {
  id: string;
  slug: string | null;
  result: 'trimmed' | 'would_trim' | 'no_margin' | 'unreadable' | 'failed';
  before?: [number, number];
  after?: [number, number];
  layers?: string[];
  logo_url?: string;
}

export interface LogoTrimDeps {
  pages(limit: number, afterId: string | null): Promise<Array<{ id: string; slug: string | null; logo_url: string }>>;
  read(url: string): Promise<Buffer | null>;
  save(buf: Buffer): Promise<string>;
  setLogo(id: string, url: string): Promise<void>;
}

/** The backfill itself (pure over its deps, for the tests). The old logo file is left in storage as it was. */
export async function trimExistingLogos(opts: { dryRun: boolean; limit: number; afterId: string | null }, deps: LogoTrimDeps): Promise<LogoTrimRow[]> {
  const rows: LogoTrimRow[] = [];
  for (const p of await deps.pages(opts.limit, opts.afterId)) {
    const base = { id: p.id, slug: p.slug };
    try {
      const buf = await deps.read(p.logo_url);
      if (!buf) { rows.push({ ...base, result: 'unreadable' }); continue; }
      const t = await trimLogo(buf);
      if (!t.trimmed) { rows.push({ ...base, result: 'no_margin', before: t.before }); continue; }
      const info = { before: t.before, after: t.after, layers: t.layers };
      if (opts.dryRun) { rows.push({ ...base, result: 'would_trim', ...info }); continue; }
      const url = await deps.save(t.buffer);
      await deps.setLogo(p.id, url);
      rows.push({ ...base, result: 'trimmed', ...info, logo_url: url });
    } catch (e) {
      console.error('[ADMIN] logo trim failed', p.id, e instanceof Error ? e.message : e);
      rows.push({ ...base, result: 'failed' });
    }
  }
  return rows;
}

const realDeps: LogoTrimDeps = {
  async pages(limit, afterId) {
    let q = supabase.from('landing_pages').select('id, slug, logo_url').not('logo_url', 'is', null).order('id').limit(limit);
    if (afterId) q = q.gt('id', afterId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return (data ?? []) as Array<{ id: string; slug: string | null; logo_url: string }>;
  },
  read: (url) => readLogo(url),
  save: (buf) => processAndSave(buf, 300, 'logo'),
  async setLogo(id, url) {
    const { error } = await supabase.from('landing_pages').update({ logo_url: url }).eq('id', id);
    if (error) throw new Error(error.message);
  },
};

/**
 * POST /api/admin/logos/trim { dryRun?: boolean = true, limit?: 1..200 = 50, afterId?: string } (README part 182).
 * One-off for logos uploaded before the upload started cutting flat margins: reports (dry run, the default)
 * or cuts them. Only logos in our own storage or data URLs are read. Safe to repeat: a cut logo has no margin
 * left. Page through with afterId = the last row's id.
 */
export async function adminTrimLogos(req: Request, res: Response): Promise<void> {
  const b = (req.body ?? {}) as { dryRun?: unknown; limit?: unknown; afterId?: unknown };
  const dryRun = b.dryRun !== false;
  const limit = Math.min(Math.max(Number.isInteger(b.limit) ? Number(b.limit) : 50, 1), 200);
  const afterId = typeof b.afterId === 'string' && b.afterId.length <= 64 ? b.afterId : null;
  try {
    const rows = await trimExistingLogos({ dryRun, limit, afterId }, realDeps);
    const count = (r: LogoTrimRow['result']) => rows.filter((x) => x.result === r).length;
    res.json({
      dryRun, checked: rows.length, trimmed: count('trimmed'), wouldTrim: count('would_trim'), noMargin: count('no_margin'),
      unreadable: count('unreadable'), failed: count('failed'), lastId: rows[rows.length - 1]?.id ?? null, rows,
    });
  } catch (e) {
    console.error('[ADMIN] logo trim failed:', e instanceof Error ? e.message : e);
    res.status(500).json({ error: 'שגיאה פנימית.' });
  }
}
