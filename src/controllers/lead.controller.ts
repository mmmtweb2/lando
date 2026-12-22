import { Request, Response } from 'express';
import { Resend } from 'resend';
import { supabase } from '../config/supabase';
import { readPausedAt } from '../services/sitePause.service';
import { notifiedMembers } from '../services/emailPrefs';
import { validateLeadInput } from '../utils/leadInput';
import { releasePageLead, takePageLead } from '../services/pageLeadGuard';
import { LANGUAGES, isMissingTranslationsTable, isTranslationLang, type LangCode } from '../services/landingLanguages';
import { translateLeadMessageToHebrew } from '../services/landingTranslations.service';

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// ─── Email template ───────────────────────────────────────────────────────────

function waLink(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, '');
  const intl = digits.startsWith('972') ? digits : `972${digits.replace(/^0/, '')}`;
  return `https://wa.me/${intl}`;
}

export function buildEmailHtml(p: {
  businessName: string;
  name: string;
  phone: string;
  email: string | null;
  message: string | null;
  /** Set when the visitor wrote from a page in another language (README part 142). */
  lang?: LangCode | null;
  /** Hebrew translation of the message; null = translation failed (the original is sent with a note). */
  messageHe?: string | null;
}): string {
  const row = (label: string, value: string, ltr = false) => `
    <tr>
      <td style="padding:0 0 10px;">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="background:#f8fafc;border-radius:10px;padding:13px 16px;">
              <p style="margin:0;color:#94a3b8;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:1px;">${label}</p>
              <p style="margin:5px 0 0;color:#1e293b;font-size:15px;font-weight:600;${ltr ? 'direction:ltr;text-align:right;' : ''}">${value}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>`;

  return `<!DOCTYPE html>
<html dir="rtl" lang="he">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;font-family:Arial,Helvetica,sans-serif;background:#f1f5f9;direction:rtl;">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:40px 16px;background:#f1f5f9;">
  <tr><td align="center">
    <table width="540" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 24px rgba(0,0,0,0.07);">

      <tr>
        <td style="background:linear-gradient(135deg,#6366f1 0%,#8b5cf6 100%);padding:28px 32px;">
          <p style="margin:0;color:rgba(255,255,255,0.65);font-size:11px;letter-spacing:2px;text-transform:uppercase;">Pagey</p>
          <h1 style="margin:8px 0 4px;color:#fff;font-size:22px;font-weight:800;">🎉 ליד חדש!</h1>
          <p style="margin:0;color:rgba(255,255,255,0.85);font-size:14px;">פנייה חדשה התקבלה מדף הנחיתה של <strong>${escapeHtml(p.businessName)}</strong></p>
        </td>
      </tr>

      <tr>
        <td style="padding:28px 32px 8px;">
          <p style="margin:0 0 18px;color:#64748b;font-size:14px;">להלן פרטי הפונה — חזרו אליהם בהקדם:</p>
          <table width="100%" cellpadding="0" cellspacing="0">
            ${row('שם מלא', escapeHtml(p.name))}
            ${row('טלפון', escapeHtml(p.phone), true)}
            ${p.email ? row('אימייל', escapeHtml(p.email), true) : ''}
            ${p.lang ? row('שפת הפנייה', `הפונה כתב/ה מהדף ב${escapeHtml(LANGUAGES[p.lang].heName)}`) : ''}
            ${p.message ? row(p.lang ? `ההודעה (במקור, ב${escapeHtml(LANGUAGES[p.lang].heName)})` : 'הודעה', `<span dir="auto">${escapeHtml(p.message)}</span>`) : ''}
            ${p.message && p.lang ? row('ההודעה בעברית', p.messageHe ? escapeHtml(p.messageHe) : 'לא הצלחנו לתרגם את ההודעה הפעם. ההודעה המקורית מופיעה למעלה.') : ''}
          </table>
        </td>
      </tr>

      <tr>
        <td style="padding:0 32px 28px;text-align:center;">
          <a href="${waLink(p.phone)}"
             style="display:inline-block;background:#25D366;color:#fff;font-size:14px;font-weight:700;padding:13px 28px;border-radius:12px;text-decoration:none;">
            💬 פתחו שיחת WhatsApp
          </a>
        </td>
      </tr>

      <tr>
        <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:14px 32px;">
          <p style="margin:0;color:#94a3b8;font-size:12px;text-align:center;">
            מופעל על ידי Pagey · דף הנחיתה של ${escapeHtml(p.businessName)}
          </p>
        </td>
      </tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;
}

// ─── Handler ──────────────────────────────────────────────────────────────────

export async function submitLead(req: Request, res: Response): Promise<void> {
  const { id } = req.params;

  // Public + unauthenticated: type-check and length-bound every field before touching the DB.
  const v = validateLeadInput(req.body);
  if (!v.ok) {
    res.status(400).json({ error: v.error });
    return;
  }
  const { name: safeName, phone: safePhone, email: safeEmail, message: safeMessage } = v.value;
  // The page language the visitor wrote from (fr / en). Anything else = Hebrew = null.
  const rawLang = (req.body as { lang?: unknown }).lang;
  const leadLang: LangCode | null = isTranslationLang(rawLang) ? rawLang : null;

  // 1. Load the page FIRST and enforce that it is actually published.
  //
  // This endpoint is public and unauthenticated. Until now the only thing
  // stopping a visitor from submitting the form on a DRAFT page was the
  // client-side `disabled` attribute in LandingViewer.tsx — anyone could
  // re-enable the button in devtools, or POST here directly, and the lead was
  // stored and emailed exactly as if the page were live. A draft page is an
  // unpaid page, so accepting leads on it also gave away the paid product.
  // The rule is now enforced server-side: only a published page accepts leads.
  const { data: page, error: pageErr } = await supabase
    .from('landing_pages')
    .select('owner_email, business_name, page_goal, status, enable_form, parent_id')
    .eq('id', id)
    .single();

  if (pageErr || !page) {
    res.status(404).json({ error: 'הדף לא נמצא.' });
    return;
  }

  // A FROZEN page is covered by the same rule and needs no extra branch — it is
  // not 'published', so it stops here. Only the wording changes: telling the
  // owner of a lapsed page that it is "still a draft" would be simply false.
  // A child (SEO) page has no lifecycle of its own: its status is its parent's.
  let leadPageStatus = (page as { status?: string }).status;
  const leadParentId = (page as { parent_id?: string | null }).parent_id;
  if (leadParentId) {
    const { data: parentRow } = await supabase
      .from('landing_pages')
      .select('status')
      .eq('id', leadParentId)
      .maybeSingle();
    leadPageStatus = (parentRow as { status?: string } | null)?.status;
  }
  // README part 176: a hidden site ("האתר בהפסקה קצרה") does not take inquiries either; its search pages follow it
  if (leadPageStatus === 'published' && await readPausedAt(leadParentId ?? id)) {
    res.status(403).json({ error: 'האתר בהפסקה קצרה ואינו מקבל פניות כרגע.' });
    return;
  }
  if (leadPageStatus !== 'published') {
    res.status(403).json({
      error: leadPageStatus === 'frozen'
        ? 'הדף אינו פעיל כרגע ואינו מקבל פניות.'
        : 'הדף עדיין בטיוטה ואינו מקבל פניות. לאחר פרסום הדף ניתן יהיה לשלוח דרכו הודעות.',
    });
    return;
  }

  // Same principle for the owner's own switch: the client only renders the
  // lead form when enable_form is on, so a submission arriving for a page with
  // the form turned off did not come from the form. Honour the owner's setting
  // server-side too.
  if (!(page as { enable_form?: boolean }).enable_form) {
    res.status(403).json({ error: 'טופס הפניות אינו פעיל בדף זה.' });
    return;
  }

  // Daily caps (per page + global), taken only now that the lead is about to be stored — a
  // request for a missing/draft page must not use up the budget. See services/pageLeadGuard.ts.
  const taken = takePageLead(id);
  if (taken !== 'ok') {
    res.status(429).json({
      error: taken === 'page_cap'
        ? 'הדף קיבל היום מספר חריג של פניות. נסו שוב מחר או צרו קשר בוואטסאפ.'
        : 'המערכת עמוסה כרגע בפניות. נסו שוב מאוחר יותר.',
    });
    return;
  }

  // 2. Persist lead
  const baseRow: Record<string, unknown> = { landing_page_id: id, name: safeName, phone: safePhone, email: safeEmail, message: safeMessage };
  let { data: lead, error: insertErr } = await supabase
    .from('leads')
    .insert(leadLang ? { ...baseRow, lang: leadLang } : baseRow)
    .select('id')
    .single();
  // Before migration 054 there is no leads.lang: store the lead without it (the email still says the language).
  if (insertErr && leadLang && isMissingTranslationsTable(insertErr)) {
    ({ data: lead, error: insertErr } = await supabase.from('leads').insert(baseRow).select('id').single());
  }

  if (insertErr) {
    releasePageLead(id);
    console.error('[LEAD] insert error:', insertErr.message);
    res.status(500).json({ error: 'שליחת הפנייה נכשלה. נסו שוב מאוחר יותר.' });
    return;
  }

  // 3. Send email notification (fire-and-forget — never fail the response)
  if (page?.owner_email) {
    const apiKey = process.env.RESEND_API_KEY;
    if (apiKey) {
      try {
        const messageHe = leadLang && safeMessage ? await translateLeadMessageToHebrew(safeMessage, leadLang) : null;
        const resend = new Resend(apiKey);
        const mail = {
          from: `Pagey <${process.env.RESEND_FROM_EMAIL ?? 'onboarding@resend.dev'}>`,
          subject: leadLang
            ? `ליד חדש (${LANGUAGES[leadLang].heName}) התקבל מדף הנחיתה של ${page.business_name}!`
            : `ליד חדש התקבל מדף הנחיתה של ${page.business_name}!`,
          html: buildEmailHtml({
            businessName: page.business_name as string,
            name: safeName,
            phone: safePhone,
            email: safeEmail,
            message: safeMessage,
            lang: leadLang,
            messageHe,
          }),
        };
        await resend.emails.send({ ...mail, to: [page.owner_email] });
        // README part 175 (GX-17): team members who asked for the account's emails get their own copy.
        for (const m of await notifiedMembers(page.owner_email)) {
          await resend.emails.send({ ...mail, to: [m] }).catch((err) => console.error('[LEAD] member copy failed:', err instanceof Error ? err.message : err));
        }
        console.log('[LEAD] Email sent', { lead_id: (lead as { id: string }).id });
      } catch (emailErr) {
        console.error('[LEAD] Email send failed (lead still saved):', emailErr);
      }
    } else {
      console.warn('[LEAD] RESEND_API_KEY not set — skipping email');
    }
  }

  res.status(201).json({ success: true, lead_id: (lead as { id: string }).id });
}
