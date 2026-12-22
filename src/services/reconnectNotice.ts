// "The Google connection stopped working" email (audit 16.11). Without it a customer whose Google
// connection expired or was revoked silently dropped out of the automatic product: no posts, no
// replies, and nobody told them.
//
//   • Sent ONCE per break: gbpStore.markNeedsReconnect calls it only when the connection moved from
//     active to needs_reconnect (a reconnect makes it active again, so a later break mails again).
//   • Only to an account that has the product and did not turn THIS email off (seo_email_prefs.
//     gbp_disconnected, README part 175; the monthly-summary switch no longer stops it), with its own
//     one-click link. Needs DIGEST_SECRET and RESEND_API_KEY, like the other customer emails.
//   • Best effort: a failed send is logged, never thrown into the Google call that found the break.

import { supabase } from '../config/supabase';
import { entitledAccounts, prefsFooter, sendCustomerMail, typeUnsubUrl, wants } from './emailPrefs';

const APP_URL = (process.env.PUBLIC_APP_URL || 'https://pagey.co.il').replace(/\/$/, '');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const reconnectNoticeEnabled = (): boolean => !!process.env.DIGEST_SECRET && !!process.env.RESEND_API_KEY;

/** Straight to the Google connection in the dashboard (actions.md section 6). */
export const RECONNECT_URL = `${APP_URL}/dashboard?area=profile&reconnect=1`;

export function buildReconnectEmail(business: string, unsub: string | null): { subject: string; html: string; text: string } {
  const biz = business.trim() || 'העסק שלכם';
  const subject = `החיבור לכרטיס של ${biz} בגוגל נותק`;
  const line = 'גוגל הפסיקה לאשר לי גישה לכרטיס שלכם בגוגל. זה קורה לפעמים אחרי שינוי סיסמה, הסרת הרשאה או זמן ארוך בלי חיבור.';
  const body = 'עד שתחברו את הכרטיס מחדש אני לא יכול לפרסם פוסטים ולענות לביקורות בשבילכם. החיבור מחדש לוקח דקה.';
  const cta = 'חיבור הכרטיס בגוגל מחדש';
  const foot = prefsFooter('קיבלתם את המייל כי חיברתם את הכרטיס בגוגל ל-Pagey.', unsub);
  const text = `${line}\n${body}\n\n${cta}: ${RECONNECT_URL}\n\n${foot.text}`;
  const html = `<div dir="rtl" style="font-family:Heebo,Arial,sans-serif;max-width:520px;margin:0 auto;color:#1e293b;line-height:1.6">
  <h2 style="margin:0 0 8px;font-size:20px">${esc(subject)}</h2>
  <p style="margin:0 0 8px">${esc(line)}</p>
  <p style="margin:0 0 20px">${esc(body)}</p>
  <p style="margin:0 0 24px"><a href="${esc(RECONNECT_URL)}" style="background:#2E63F6;color:#fff;border-radius:8px;padding:10px 18px;text-decoration:none;font-weight:600;display:inline-block">${esc(cta)}</a></p>
  ${foot.html}
</div>`;
  return { subject, html, text };
}

export interface NoticeDeps {
  /** Holds the product and wants this email. */
  wanted(email: string): Promise<boolean>;
  business(email: string): Promise<string>;
  send(to: string, mail: { subject: string; html: string; text: string; unsub: string | null }): Promise<void>;
}

const realDeps: NoticeDeps = {
  async wanted(email) { return (await entitledAccounts()).includes(email) && wants(email, 'gbp_disconnected'); },
  async business(email) {
    const { data } = await supabase.from('business_truth').select('card').eq('owner_email', email).maybeSingle();
    const name = (data as { card?: { name?: unknown } } | null)?.card?.name;
    return typeof name === 'string' ? name : '';
  },
  send: (to, m) => sendCustomerMail({ to, ...m }),
};

/** Tells the customer once that their Google connection broke. Never throws. Returns whether a mail went out. */
export async function sendReconnectNotice(email: string, deps: NoticeDeps = realDeps): Promise<boolean> {
  if (!reconnectNoticeEnabled()) return false;
  try {
    if (!(await deps.wanted(email))) return false;
    const unsub = typeUnsubUrl(email, 'gbp_disconnected');
    await deps.send(email, { ...buildReconnectEmail(await deps.business(email), unsub), unsub });
    return true;
  } catch (e) {
    console.error('[GBP] reconnect notice failed:', e instanceof Error ? e.message.slice(0, 160) : 'unknown');
    return false;
  }
}
