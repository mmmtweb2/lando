// Page editor tools of README part 171: "צבעים מהלוגו" and "הוסיפו לי עוד 3 שאלות".
// Both are behind requireAuth + requireOwnPage (src/routes/landing.routes.ts) and change nothing on the page:
// they return a suggestion that the editor applies as an unsaved change, saved with "שמור שינויים".
import { Request, Response } from 'express';
import Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';
import { supabase } from '../config/supabase';
import { ASSETS_BUCKET } from '../services/storage.service';
import { analyzeLogo } from '../shared/brandColors';
import { trimLogo } from '../services/logoTrim';
import { FAQ_MAX, FAQ_MESSAGES, faqListError, type FaqItem } from '../shared/faqEdit';
import { enoughFacts, factsFromPage, moreFaqCount, writeMoreFaq, type ModelCall } from '../services/faqMore';
import { checkAndDeductCredits, refundCredits } from '../services/credits.service';
import { CREDIT_COSTS } from '../config/credits';
import { getTruth } from '../services/businessTruth.service';
import { factsText } from '../services/businessTruth';
import { serverError } from '../utils/httpErrors';

const LOGO_MAX_BYTES = 5 * 1024 * 1024;

/**
 * Where a logo's bytes can be read from WITHOUT fetching an arbitrary URL: a data: URL, or an object in our
 * own storage bucket (read through the storage client). null for anything else (no SSRF surface).
 */
export function logoSource(url: string, supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '', bucket = ASSETS_BUCKET):
  { kind: 'data'; base64: string } | { kind: 'storage'; path: string } | null {
  const m = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=]+)$/i.exec(url);
  if (m) return { kind: 'data', base64: m[1] };
  let u: URL, base: URL;
  try { u = new URL(url); base = new URL(supabaseUrl); } catch { return null; }
  if (u.host !== base.host) return null;
  const prefix = `/storage/v1/object/public/${bucket}/`;
  if (!u.pathname.startsWith(prefix)) return null;
  const path = decodeURIComponent(u.pathname.slice(prefix.length));
  if (!path || path.includes('..')) return null;
  return { kind: 'storage', path };
}

export async function readLogo(url: string): Promise<Buffer | null> {
  const src = logoSource(url);
  if (!src) return null;
  if (src.kind === 'data') {
    const buf = Buffer.from(src.base64, 'base64');
    return buf.length && buf.length <= LOGO_MAX_BYTES ? buf : null;
  }
  const { data, error } = await supabase.storage.from(ASSETS_BUCKET).download(src.path);
  if (error || !data) return null;
  const buf = Buffer.from(await data.arrayBuffer());
  return buf.length <= LOGO_MAX_BYTES ? buf : null;
}

/**
 * POST /api/landing/:id/logo-colors → { colors: ['#..'], background: '#..' | null, backgroundIsBrand, monochrome,
 * suggestion: { primary, accent, adjusted, from }, options: [{ id, name, primary, accent }] } (README part 182).
 * The logo is read after its flat margin is cut away (logoTrim), so a logo photographed on a white page still
 * gives the blush square it sits on as its background.
 */
export async function postLogoColors(req: Request, res: Response): Promise<void> {
  const { data: page, error } = await supabase.from('landing_pages').select('logo_url').eq('id', req.params.id).single();
  if (error || !page) { res.status(404).json({ error: 'הדף לא נמצא.' }); return; }
  const logoUrl = (page as { logo_url?: string | null }).logo_url;
  if (!logoUrl) { res.status(422).json({ error: 'עדיין אין לוגו בדף. העלו לוגו ונסו שוב.', code: 'no_logo' }); return; }
  try {
    const buf = await readLogo(logoUrl);
    if (!buf) { res.status(422).json({ error: 'לא הצלחנו לקרוא את הלוגו. העלו אותו מחדש ונסו שוב.', code: 'unreadable' }); return; }
    const result = await logoColorsOf(buf);
    if (!result.suggestion) { res.status(422).json({ error: 'לא מצאנו צבעים בלוגו (הוא לבן או שקוף). בחרו צבעים מוכנים.', code: 'no_colors' }); return; }
    res.json(result);
  } catch (err) {
    serverError(res, err, '[LOGO-COLORS]');
  }
}

/** The logo's colours from its bytes (exported for the tests). */
export async function logoColorsOf(buf: Buffer) {
  const trimmed = await trimLogo(buf);
  const { data, info } = await sharp(trimmed.buffer, { failOn: 'none' }).resize({ width: 64, height: 64, fit: 'inside' })
    .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return analyzeLogo(new Uint8Array(data), info.width, info.height, 3);
}

const claude: ModelCall = async (system, user) => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return '{"faq":[]}';
  const r = await new Anthropic({ apiKey }).messages.create({
    model: 'claude-sonnet-4-6', max_tokens: 900, system, messages: [{ role: 'user', content: user }],
  });
  return r.content[0]?.type === 'text' ? r.content[0].text : '';
};

/** The FAQ the editor holds now (may include unsaved changes): only for counting and not repeating. */
function existingFrom(body: unknown): FaqItem[] | null {
  const list = (body as { existing?: unknown } | null)?.existing ?? [];
  if (faqListError(list, FAQ_MAX) || !Array.isArray(list) || list.length > FAQ_MAX) return null;
  return (list as FaqItem[]).map((f) => ({ question: f.question.slice(0, 300), answer: f.answer.slice(0, 1000) }));
}

/**
 * POST /api/landing/:id/faq-more { existing, cost } → { faq: FaqItem[], credits }.
 * Priced like a single-section rewrite (CREDIT_COSTS.TEXT_SECTION, derived here, never from the body),
 * refunded when nothing usable came back.
 */
export async function handleMoreFaq(req: Request, res: Response, call: ModelCall): Promise<void> {
  const existing = existingFrom(req.body);
  if (!existing) { res.status(400).json({ error: FAQ_MESSAGES.badShape, code: 'bad_input' }); return; }
  if (!moreFaqCount(existing)) { res.status(400).json({ error: FAQ_MESSAGES.tooMany, code: 'faq_full' }); return; }
  const price = CREDIT_COSTS.TEXT_SECTION;
  const shown = (req.body as { cost?: unknown }).cost;
  if (typeof shown === 'number' && Math.round(shown) !== price) {
    res.status(409).json({ error: 'המחיר בעמוד אינו מעודכן. יש לרענן את הדף ולנסות שוב.' });
    return;
  }

  const { data: row, error } = await supabase.from('landing_pages')
    .select('owner_email, business_name, about_business, user_provided_text, phone_number, address, ai_content')
    .eq('id', req.params.id).single();
  if (error || !row) { res.status(404).json({ error: 'הדף לא נמצא.' }); return; }
  const page = row as Record<string, any>;
  const owner = (page.owner_email as string | null | undefined)?.trim().toLowerCase();
  if (!owner) { res.status(403).json({ error: 'לדף אין בעלים.' }); return; }

  let cardFacts = '';
  try {
    const truth = await getTruth(owner);
    if (truth?.approvedAt) cardFacts = factsText(truth.card);
  } catch { /* no card: the page's own facts are enough */ }
  const facts = factsFromPage(page, cardFacts);
  if (!enoughFacts(facts)) {
    res.status(422).json({
      error: 'אין לנו מספיק פרטים על העסק כדי לכתוב שאלות בלי להמציא. הוסיפו שאלה בעצמכם, או כתבו עוד על העסק בכרטיס העסק.',
      code: 'not_enough_facts',
    });
    return;
  }

  let credits: number;
  try { credits = await checkAndDeductCredits(owner, price); } catch (err) {
    res.status(402).json({ error: err instanceof Error ? err.message : 'אין מספיק קרדיטים.' });
    return;
  }
  try {
    const faq = await writeMoreFaq(facts, existing, call);
    if (!faq.length) {
      await refundCredits(owner, price);
      res.status(422).json({ error: 'לא מצאנו עוד שאלות שאפשר לענות עליהן רק מהפרטים שלכם. הקרדיטים לא נוצלו.', code: 'nothing_new' });
      return;
    }
    res.json({ faq, credits });
  } catch (err) {
    console.error('[FAQ-MORE] AI call failed:', err);
    await refundCredits(owner, price);
    res.status(500).json({ error: 'הכתיבה נכשלה. הקרדיטים לא נוצלו והוחזרו ליתרה.' });
  }
}

/** The route handler (Express passes `next` as a third argument, so the model is bound here). */
export const postMoreFaq = (req: Request, res: Response): Promise<void> => handleMoreFaq(req, res, claude);
