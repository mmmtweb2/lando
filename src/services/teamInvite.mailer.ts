// The team-access invite email (README part 154). Hebrew, plural second person, one button. The link carries
// the one-time token; nothing else about the account is in it. Sent through Resend like Pagey's other mail.

import { Resend } from 'resend';
import { senderFooterHtml, senderFooterText } from './mailFooter';

const APP_URL = (process.env.PUBLIC_APP_URL || 'https://pagey.co.il').replace(/\/$/, '');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const inviteLink = (token: string): string => `${APP_URL}/team/accept?token=${encodeURIComponent(token)}`;

export function buildInviteEmail(p: { ownerEmail: string; business: string; memberEmail: string; token: string }): { subject: string; html: string; text: string } {
  const biz = p.business.trim();
  const what = biz ? `העסק ${biz}` : 'העסק';
  const subject = biz ? `הוזמנתם לנהל את ${biz} ב-Pagey` : 'הוזמנתם לנהל עסק ב-Pagey';
  const lines = [
    `${p.ownerEmail} הזמינו אתכם לנהל את ${what} ב-Pagey: את הקידום בגוגל ואת עריכת דפי הנחיתה.`,
    `כדי לאשר, היכנסו או הירשמו עם כתובת המייל הזו: ${p.memberEmail}`,
    'הקישור תקף ל-7 ימים ואפשר להשתמש בו פעם אחת.',
    'לא ציפיתם להזמנה? אפשר להתעלם מהמייל, ושום דבר לא ישתנה.',
  ];
  const link = inviteLink(p.token);
  const text = `${lines[0]}\n${lines[1]}\n\nלאישור ההזמנה: ${link}\n\n${lines[2]}\n${lines[3]}\n\n${senderFooterText()}`;
  const html = `<div dir="rtl" style="font-family:Heebo,Arial,sans-serif;max-width:520px;margin:0 auto;color:#1e293b;line-height:1.6">
  <h2 style="margin:0 0 8px;font-size:20px">${esc(subject)}</h2>
  <p style="margin:0 0 8px">${esc(lines[0])}</p>
  <p style="margin:0 0 20px">כדי לאשר, היכנסו או הירשמו עם כתובת המייל הזו: <strong dir="ltr">${esc(p.memberEmail)}</strong></p>
  <p style="margin:0 0 24px"><a href="${esc(link)}" style="background:#2E63F6;color:#fff;border-radius:8px;padding:10px 18px;text-decoration:none;font-weight:600;display:inline-block">לאישור ההזמנה</a></p>
  <p style="margin:0 0 8px;color:#475569;font-size:14px">${esc(lines[2])}<br>${esc(lines[3])}</p>
  ${senderFooterHtml()}
</div>`;
  return { subject, html, text };
}

export type InviteSender = (to: string, mail: { subject: string; html: string; text: string }) => Promise<void>;

const resendSender: InviteSender = async (to, m) => {
  if (!process.env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not set');
  const r = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: `Pagey <${process.env.RESEND_FROM_EMAIL ?? 'onboarding@resend.dev'}>`, to: [to], subject: m.subject, html: m.html, text: m.text,
  });
  if (r.error) throw new Error(r.error.message);
};

let sender: InviteSender = resendSender;
/** Tests replace the sender; production never calls this. */
export function setInviteSender(s: InviteSender | null): void { sender = s ?? resendSender; }

/** Returns whether the email went out. Never throws. */
export async function sendInviteEmail(p: { ownerEmail: string; business: string; memberEmail: string; token: string }): Promise<boolean> {
  try {
    await sender(p.memberEmail, buildInviteEmail(p));
    return true;
  } catch (e) {
    console.error('[TEAM] invite email failed:', e instanceof Error ? e.message.slice(0, 160) : 'unknown');
    return false;
  }
}
