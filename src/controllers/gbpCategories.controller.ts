import type { Request, Response } from 'express';
import { CategoryError, addCategories, getCategories, removeCategory } from '../services/gbpCategories.service';

// Additional Google categories (README part 169). Every route is behind requireAuth +
// requireProduct('seo_autopilot') (routes/seo.routes.ts). Writes reach Google only with GBP_WRITEBACK_ENABLED.

const ERR: Record<CategoryError['code'], [number, string]> = {
  not_found: [404, 'עוד לא קראנו את פרטי העסק. חברו את כרטיס העסק שלכם בגוגל.'],
  not_connected: [409, 'צריך לחבר מחדש את כרטיס העסק שלכם בגוגל.'],
  not_migrated: [503, 'החלק הזה עדיין לא הופעל.'],
  sync_off: [409, 'העברה אוטומטית לגוגל עדיין כבויה. קטגוריות יתווספו כשהיא תופעל.'],
  no_category: [409, 'לכרטיס שלכם בגוגל עוד אין קטגוריה ראשית.'],
  google_rejected: [422, 'גוגל לא קיבלה את השינוי.'],
  // 429 after the retries: "later", not a failure. The screen keeps the choice and offers to try again.
  quota: [503, 'גוגל עמוסה כרגע. הבחירה שלכם נשמרה במסך, נסו שוב בעוד דקה.'],
  google: [502, 'לא הצלחנו לעדכן את גוגל. נסו שוב בעוד כמה דקות.'],
  invalid: [400, 'הקטגוריה לא תקינה. רעננו את המסך.'],
  cap: [409, 'בגוגל אפשר עד 9 קטגוריות נוספות. הסירו אחת לפני שמוסיפים.'],
  not_suggested: [409, 'ההצעות התעדכנו. רעננו את המסך ונסו שוב.'],
  not_confirmed: [400, 'סמנו "אנחנו באמת עושים את זה" ליד כל קטגוריה שמוסיפים.'],
  primary: [400, 'את הקטגוריה הראשית אנחנו לא משנים.'],
  not_ours: [409, 'אפשר להסיר כאן רק קטגוריה שהוספנו דרך Pagey. את השאר משנים בגוגל.'],
  nothing: [400, 'לא נבחרה קטגוריה.'],
};

function fail(res: Response, e: unknown): void {
  if (e instanceof CategoryError) {
    const [status, msg] = ERR[e.code];
    if (e.code === 'quota') res.setHeader('Retry-After', '60');
    res.status(status).json({ error: e.code === 'google_rejected' && e.detail ? `${msg} ${e.detail}` : msg, code: e.code, ...(e.code === 'google_rejected' && e.detail ? { googleMessage: e.detail } : {}) });
    return;
  }
  console.error('[GBP-CATEGORIES]', e instanceof Error ? `${e.name}: ${e.message.slice(0, 200)}` : 'unknown');
  res.status(500).json({ error: 'משהו השתבש. נסו שוב.' });
}

const needAuth = (res: Response) => { res.status(401).json({ error: 'נדרשת התחברות.' }); };

/** GET /api/seo/gbp/categories */
export async function getView(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) return needAuth(res);
  try { res.json(await getCategories(req.authEmail)); } catch (e) { fail(res, e); }
}

/** POST /api/seo/gbp/categories {add: [{name, doesIt: true}]} */
export async function postAdd(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) return needAuth(res);
  try { res.json(await addCategories(req.authEmail, req.body ?? null)); } catch (e) { fail(res, e); }
}

/** DELETE /api/seo/gbp/categories/:id  (id = "gcid:…") */
export async function deleteOne(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) return needAuth(res);
  try { res.json(await removeCategory(req.authEmail, `categories/${String(req.params.id ?? '')}`)); } catch (e) { fail(res, e); }
}
