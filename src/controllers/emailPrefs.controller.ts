import type { Request, Response } from 'express';
import {
  EMAIL_LABEL, EMAIL_TYPES, EmailPrefsError, type EmailPrefs, type EmailType, PREFS_PAGE_URL, allOff, getPrefs, isEmailType, setPrefs, verifyTypeUnsub,
} from '../services/emailPrefs';
import { digestEnabled, setDigestPref } from '../services/digest.service';
import { reminderEnabled } from '../services/setupReminder.service';
import { getEntitlementView, needsConsentOf, noticesEnabled } from '../services/accountNotices';
import { gbpAllowedFor, gbpConnectEnabled } from '../config/gbp';
import { supabase } from '../config/supabase';
import { getAutomation, missingTable } from '../services/automation.service';

// "מיילים שתקבלו" (README part 175, gap GX-02): one switch per kind of email.
//   GET  /api/me/email-prefs                 the switches, with labels and whether each kind is sent at all now
//   PUT  /api/me/email-prefs {type: bool…}   change some; {all:false} turns every one off
//   GET  /api/me/email-prefs/unsubscribe?type=&t=   public page behind the link in an email (changes nothing)
//   POST /api/me/email-prefs/unsubscribe?type=&t=   turns off that kind (all=1 in the form: every kind);
//                                                   also mail clients' one-click unsubscribe

/** Whether the server sends this kind at all right now (a switch for a kind that is off for everyone is shown greyed). */
function available(t: EmailType): boolean {
  if (t === 'monthly_digest') return digestEnabled();
  if (t === 'setup_reminder') return reminderEnabled();
  if (t === 'subscription_ending') return noticesEnabled();
  return true;
}

export function prefsView(p: EmailPrefs) {
  return {
    prefs: p,
    items: EMAIL_TYPES.map((t) => ({ type: t, label: EMAIL_LABEL[t], on: p[t], available: available(t) })),
    monthlyDigest: digestEnabled(),
  };
}

const notMigrated = (res: Response) => res.status(503).json({ error: 'האפשרות תיפתח בקרוב.', code: 'not_migrated' });

export async function getEmailPrefs(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try { res.json(prefsView(await getPrefs(email))); } catch (e) {
    console.error('[EMAIL-PREFS] read failed:', e instanceof Error ? e.message : e);
    res.status(500).json({ error: 'שגיאה פנימית.' });
  }
}

export async function putEmailPrefs(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const patch: Partial<EmailPrefs> = {};
  if (typeof body.all === 'boolean') Object.assign(patch, body.all ? Object.fromEntries(EMAIL_TYPES.map((t) => [t, true])) : allOff());
  for (const [k, v] of Object.entries(body)) {
    if (k === 'all') continue;
    if (!isEmailType(k) || typeof v !== 'boolean') { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
    patch[k] = v;
  }
  if (!Object.keys(patch).length) { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try { res.json(prefsView(await setPrefs(email, patch))); } catch (e) {
    if (e instanceof EmailPrefsError && e.code === 'not_migrated') { notMigrated(res); return; }
    console.error('[EMAIL-PREFS] save failed:', e instanceof Error ? e.message : e);
    res.status(500).json({ error: 'שגיאה פנימית.' });
  }
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const page = (title: string, body: string) => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title>
<style>body{font-family:Heebo,Arial,sans-serif;background:#f8fafc;color:#1e293b;display:flex;justify-content:center;padding:48px 16px}main{max-width:420px;background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:28px;text-align:center}button{background:#2E63F6;color:#fff;border:0;border-radius:8px;padding:12px 20px;font-size:16px;font-weight:600;cursor:pointer;margin:4px}button.ghost{background:#fff;color:#2E63F6;border:1px solid #cbd5e1}a{color:#2E63F6}</style></head><body><main>${body}</main></body></html>`;
const bad = (res: Response) => res.status(400).send(page('קישור לא תקין', '<h2>הקישור לא תקין</h2><p>אפשר לבחור את המיילים מהדשבורד, בהגדרות.</p>'));

/** GET — a confirm page: mail scanners open links, so nothing changes here. */
export function unsubscribeTypePage(req: Request, res: Response): void {
  res.setHeader('Cache-Control', 'no-store');
  const type = req.query.type, t = typeof req.query.t === 'string' ? req.query.t : '';
  if (!verifyTypeUnsub(t, type) || !isEmailType(type)) { bad(res); return; }
  const action = `/api/me/email-prefs/unsubscribe?type=${encodeURIComponent(type)}&t=${encodeURIComponent(t)}`;
  res.send(page('הפסקת המיילים', `<h2>להפסיק לקבל מיילים מהסוג הזה?</h2><p>${esc(EMAIL_LABEL[type])}</p>
<form method="post" action="${action}"><button type="submit">הפסקת המיילים האלה</button></form>
<form method="post" action="${action}"><input type="hidden" name="all" value="1"><button type="submit" class="ghost">הפסקת כל המיילים</button></form>
<p style="font-size:14px;color:#64748b">העבודה על העסק שלכם ממשיכה כרגיל. אפשר לשנות את הבחירה בכל רגע ב<a href="${esc(PREFS_PAGE_URL)}">בחירת המיילים שתקבלו</a>.</p>`));
}

/** POST — the buttons above, and mail clients' one-click unsubscribe (List-Unsubscribe-Post). */
export async function unsubscribeTypeApply(req: Request, res: Response): Promise<void> {
  const type = req.query.type;
  const email = verifyTypeUnsub(typeof req.query.t === 'string' ? req.query.t : '', type);
  if (!email || !isEmailType(type)) { bad(res); return; }
  const all = (req.body as { all?: unknown } | undefined)?.all === '1';
  try {
    try { await setPrefs(email, all ? allOff() : { [type]: false }); } catch (e) {
      // Before migration 065 only the old single switch exists: it stops the summary and the alerts together.
      if (e instanceof EmailPrefsError && e.code === 'not_migrated') await setDigestPref(email, false); else throw e;
    }
    const what = all ? 'לא נשלח אליכם עוד אף מייל מהסוגים שאפשר לבחור.' : `לא נשלח אליכם עוד: ${EMAIL_LABEL[type]}.`;
    res.send(page('בוצע', `<h2>בוצע</h2><p>${esc(what)}</p><p>העבודה על העסק שלכם ממשיכה כרגיל.</p><p><a href="${esc(PREFS_PAGE_URL)}">בחירת המיילים שתקבלו</a></p>`));
  } catch (e) {
    console.error('[EMAIL-PREFS] unsubscribe failed:', e instanceof Error ? e.message : e);
    res.status(503).send(page('שגיאה', '<h2>לא הצלחנו לעדכן כרגע</h2><p>נסו שוב בעוד כמה דקות.</p>'));
  }
}

/**
 * GET /api/me/status (README part 175): what the screens need to tell the customer about the account itself.
 *   entitlement   { state: none|active|ending|ended, endsAt, kind: beta|paid|null }   (GX-05)
 *   needsConsent  approved details, but the consent to publish was cleared when the product ended (GX-04)
 *   connectBlocked  Google connect is on, but GBP_CONNECT_ALLOWED_EMAILS leaves this account out
 *   monthlyDigest   the monthly summary email is sent at all (MONTHLY_DIGEST_ENABLED): promise it only then (GX-16)
 * Readable without the product (an ended customer must see that it ended). Read-only.
 */
export async function getMyStatus(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  try {
    const [entitlement, truth, auto] = await Promise.all([
      getEntitlementView(email),
      supabase.from('business_truth').select('approved_at, card').eq('owner_email', email).maybeSingle(),
      getAutomation(email).catch(() => null),
    ]);
    if (truth.error && !missingTable(truth.error.message, truth.error.code)) throw new Error(truth.error.message);
    // A card the owner typed in by hand (GX-08, README part 177) has no Google listing yet: nothing to consent to.
    const t = truth.data as { approved_at: string | null; card?: { source?: string } | null } | null;
    const approvedAt = t?.card?.source === 'manual' ? null : t?.approved_at ?? null;
    res.json({
      entitlement,
      needsConsent: auto ? needsConsentOf(approvedAt, auto.consentAt) : false,
      connectBlocked: gbpConnectEnabled() && !gbpAllowedFor(email),
      monthlyDigest: digestEnabled(),
    });
  } catch (e) {
    console.error('[ME] status failed:', e instanceof Error ? e.message : e);
    res.status(500).json({ error: 'שגיאה פנימית.' });
  }
}
