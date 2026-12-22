// ─────────────────────────────────────────────────────────────────────────────
// draft.mailer.ts — reminder / final-warning emails for abandoned drafts.
// Same transport and visual language as renewal.mailer.ts. Best-effort: a mail
// failure is logged and swallowed, the sweep never stalls on the provider.
// ─────────────────────────────────────────────────────────────────────────────

import { Resend } from 'resend';
import { senderFooterHtml } from './mailFooter';

const APP_URL = (process.env.PUBLIC_APP_URL || 'https://pagey.co.il').replace(/\/$/, '');

export type DraftReminderKind = 'day1' | 'day7' | 'day30';

export interface DraftReminderParams {
  kind: DraftReminderKind;
  to: string;
  businessName: string;
  /** One-click unsubscribe from THIS kind of draft email (emailPrefs.ts); null when DIGEST_SECRET is unset. */
  unsubUrl?: string | null;
  /** day30: the day the draft will be deleted (shown in the email). */
  deleteOn?: string;
}

const dateHe = (iso: string) => new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', day: 'numeric', month: 'long' }).format(new Date(iso));

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Plural and in the glossary's words (actions.md section 5): "האתר", "עוד לא פורסם", buttons as verb + object.
function copyFor(kind: DraftReminderKind, businessName: string, deleteOn?: string) {
  const name = escapeHtml(businessName);
  switch (kind) {
    case 'day1':
      return {
        subject: `האתר של ${businessName} מוכן ומחכה לכם`,
        emoji: '✨',
        headline: 'האתר שלכם מוכן, נשאר רק לפרסם',
        lead: `יצרתם אתר ל<strong>${name}</strong>, והוא עוד לא פורסם.`,
        body: 'האתר שמור בחשבון שלכם. אפשר להיכנס, לשנות מה שרוצים ולפרסם אותו בכמה לחיצות, ואז לקוחות יכולים להתחיל לפנות אליכם.',
        cta: 'פרסום האתר',
        accent: '#6366f1',
      };
    case 'day7':
      return {
        subject: `האתר של ${businessName} עוד לא פורסם`,
        emoji: '⏳',
        headline: 'האתר שלכם עדיין מחכה',
        lead: `עבר שבוע מאז שיצרתם את האתר של <strong>${name}</strong>, והוא עוד לא פורסם.`,
        body: 'האתר שמור אצלנו, ואפשר לפרסם אותו בכל רגע. אתר שלא פורסם נמחק אחרי כחמישה שבועות, ותמיד נשלחת אזהרה שבוע לפני.',
        cta: 'פרסום האתר',
        accent: '#f59e0b',
      };
    case 'day30':
    default:
      return {
        subject: `האתר של ${businessName} יימחק בעוד 7 ימים`,
        emoji: '🚨',
        headline: 'האתר יימחק בעוד 7 ימים',
        lead: `האתר של <strong>${name}</strong> לא פורסם כבר חודש.`,
        body: `${deleteOn ? `ב-${escapeHtml(dateHe(deleteOn))}` : 'בעוד 7 ימים'}, אם האתר לא יפורסם, הוא <strong>יימחק לצמיתות</strong> ולא נוכל לשחזר אותו. אם הוא עדיין רלוונטי, אפשר לפרסם אותו, או ללחוץ "השארת האתר" בדשבורד.`,
        cta: 'פרסום האתר',
        accent: '#dc2626',
      };
  }
}

export function buildEmailHtml(p: DraftReminderParams): { subject: string; html: string } {
  const c = copyFor(p.kind, p.businessName, p.deleteOn);
  const url = `${APP_URL}/dashboard`;

  const html = `<!DOCTYPE html>
<html dir="rtl" lang="he">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background:#f1f5f9;direction:rtl;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px;background:#f1f5f9;">
  <tr><td align="center">
    <table width="540" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.07);">
      <tr>
        <td style="background:linear-gradient(135deg,${c.accent} 0%,#8b5cf6 100%);padding:28px 32px;">
          <p style="margin:0;color:rgba(255,255,255,0.65);font-size:11px;letter-spacing:2px;text-transform:uppercase;">Pagey</p>
          <h1 style="margin:8px 0 4px;color:#fff;font-size:22px;font-weight:800;">${c.emoji} ${escapeHtml(c.headline)}</h1>
          <p style="margin:0;color:rgba(255,255,255,0.85);font-size:14px;">${c.lead}</p>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px 8px;">
          <p style="margin:0 0 18px;color:#475569;font-size:15px;line-height:1.7;">${c.body}</p>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 32px 28px;text-align:center;">
          <a href="${escapeHtml(url)}"
             style="display:inline-block;background:${c.accent};color:#fff;font-size:15px;font-weight:700;padding:14px 32px;border-radius:12px;text-decoration:none;">
            ${escapeHtml(c.cta)}
          </a>
        </td>
      </tr>
      <tr>
        <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 32px;">
          ${senderFooterHtml({ reason: `קיבלתם את ההודעה כי יצרתם ב-Pagey אתר ל-${p.businessName} שעוד לא פורסם.`, unsubUrl: p.unsubUrl })}
        </td>
      </tr>
    </table>
  </td></tr>
</table>
</body>
</html>`;

  return { subject: c.subject, html };
}

/** Send one draft email. Returns true only if Resend accepted it. Never throws. */
export async function sendDraftReminder(p: DraftReminderParams): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn('[DRAFT MAIL] RESEND_API_KEY not set — skipping', { kind: p.kind });
    return false;
  }
  const { subject, html } = buildEmailHtml(p);
  try {
    const resend = new Resend(apiKey);
    const r = await resend.emails.send({
      from: `Pagey <${process.env.RESEND_FROM_EMAIL ?? 'onboarding@resend.dev'}>`,
      to: [p.to],
      subject,
      html,
      ...(p.unsubUrl ? { headers: { 'List-Unsubscribe': `<${p.unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {}),
    });
    // Resend reports a refused send in `error` rather than throwing. README part 175: the deletion waits for a
    // warning that really went out, so a refused one must count as not sent.
    if (r?.error) throw new Error(r.error.message);
    console.log('[DRAFT MAIL] sent', { kind: p.kind, to: p.to });
    return true;
  } catch (err) {
    console.error('[DRAFT MAIL] send failed', { kind: p.kind, to: p.to, err });
    return false;
  }
}
