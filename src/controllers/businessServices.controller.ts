import type { Request, Response } from 'express';
import { ReplyVoiceError, getReplyVoice, setReplyVoice } from '../services/replyVoice.service';
import { ReviewMessageError, ServicesError, getReviewMessage, getServices, setReviewMessage, setServices } from '../services/businessServices.service';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function fail(res: Response, e: unknown): void {
  if (e instanceof ServicesError) {
    const m: Record<string, [number, string]> = {
      bad_input: [400, 'עד 8 שירותים, כל אחד עד 40 תווים, בלי קישורים.'],
      not_found: [404, 'לא נמצא.'],
      not_migrated: [503, 'רשימת השירותים עדיין לא הופעלה.'],
    };
    const x = m[e.code];
    if (x) { res.status(x[0]).json({ error: x[1], code: e.code === 'not_migrated' ? 'services_not_migrated' : e.code }); return; }
  }
  console.error('[SERVICES] failed:', e instanceof Error ? e.message : e);
  res.status(500).json({ error: 'שגיאה פנימית.' });
}

/** GET /api/seo/businesses/:id/services */
export async function getBusinessServices(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  if (!UUID.test(req.params.id)) { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try { res.json({ services: await getServices(req.authEmail, req.params.id) }); } catch (e) { fail(res, e); }
}

/** PUT /api/seo/businesses/:id/services {services: string[]} */
export async function putBusinessServices(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  if (!UUID.test(req.params.id)) { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try { res.json({ services: await setServices(req.authEmail, req.params.id, (req.body ?? {}).services) }); } catch (e) { fail(res, e); }
}

// ── The owner's review-request wording (README part 172) ──

function messageFail(res: Response, e: unknown): void {
  if (e instanceof ReviewMessageError) {
    if (e.code === 'invalid') { res.status(400).json({ error: e.hebrew || 'הנוסח לא תקין.', code: 'invalid' }); return; }
    if (e.code === 'not_found') { res.status(404).json({ error: 'לא נמצא.', code: 'not_found' }); return; }
    res.status(503).json({ error: 'שמירת נוסח אישי עדיין לא הופעלה.', code: 'message_not_migrated' }); return;
  }
  console.error('[REVIEW-MESSAGE] failed:', e instanceof Error ? e.message : e);
  res.status(500).json({ error: 'שגיאה פנימית.' });
}

/** GET /api/seo/businesses/:id/review-message -> { message: string | null } (null = our default text) */
export async function getBusinessReviewMessage(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  if (!UUID.test(req.params.id)) { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try { res.json({ message: await getReviewMessage(req.authEmail, req.params.id) }); } catch (e) { messageFail(res, e); }
}

/** PUT /api/seo/businesses/:id/review-message {message: string | null} -> { message, appendedLink } */
export async function putBusinessReviewMessage(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  if (!UUID.test(req.params.id)) { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try { res.json(await setReviewMessage(req.authEmail, req.params.id, (req.body ?? {}).message)); } catch (e) { messageFail(res, e); }
}

// ── How replies to reviews are signed (README part 184) ──

function voiceFail(res: Response, e: unknown): void {
  if (e instanceof ReplyVoiceError) {
    if (e.code === 'invalid') { res.status(400).json({ error: e.hebrew || 'ההגדרה לא תקינה.', code: 'invalid' }); return; }
    if (e.code === 'not_found') { res.status(404).json({ error: 'לא נמצא.', code: 'not_found' }); return; }
    res.status(503).json({ error: 'שמירת החתימה עדיין לא הופעלה.', code: 'voice_not_migrated' }); return;
  }
  console.error('[REPLY-VOICE] failed:', e instanceof Error ? e.message : e);
  res.status(500).json({ error: 'שגיאה פנימית.' });
}

/** GET /api/seo/businesses/:id/reply-voice -> { signature, voice, inferred: {voice, formality} | null, name, canSave } */
export async function getBusinessReplyVoice(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  if (!UUID.test(req.params.id)) { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try { res.json(await getReplyVoice(req.authEmail, req.params.id)); } catch (e) { voiceFail(res, e); }
}

/** PUT /api/seo/businesses/:id/reply-voice { signature: string | null, voice: 'solo' | 'team' | null } */
export async function putBusinessReplyVoice(req: Request, res: Response): Promise<void> {
  if (!req.authEmail) { res.status(401).json({ error: 'נדרשת התחברות.' }); return; }
  if (!UUID.test(req.params.id)) { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try { res.json(await setReplyVoice(req.authEmail, req.params.id, req.body)); } catch (e) { voiceFail(res, e); }
}
