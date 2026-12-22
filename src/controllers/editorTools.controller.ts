// Page editor tools of README part 171: "צבעים מהלוגו" and "הוסיפו לי עוד 3 שאלות".
// Both are behind requireAuth + requireOwnPage (src/routes/landing.routes.ts) and change nothing on the page:
// they return a suggestion that the editor applies as an unsaved change, saved with "שמור שינויים".
import { Request, Response } from 'express';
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
import { GENERIC_SERVER_ERROR, serverError } from '../utils/httpErrors';
import { AI_FAILED_MESSAGE, aiClient, classifyAiError, type AiFailure } from '../services/aiErrors';

export { AI_BUSY_MESSAGE, AI_DOWN_MESSAGE, AI_KEY_MESSAGE, classifyAiError } from '../services/aiErrors';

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

// README part 183: 2000 tokens (900 could cut 3 Hebrew items short), and the SDK's own retries off: the handler
// retries an overloaded model once itself, so a failure is logged with its reason and never retried twice over.
export const FAQ_MODEL = 'claude-sonnet-4-6';
export const FAQ_MAX_TOKENS = 2000;
const claude: ModelCall = async (system, user) => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return '{"faq":[]}';
  const r = await aiClient({ apiKey, maxRetries: 0, timeout: 60_000 }).messages.create({
    model: FAQ_MODEL, max_tokens: FAQ_MAX_TOKENS, system, messages: [{ role: 'user', content: user }],
  });
  if (r.stop_reason === 'max_tokens') console.warn('[FAQ-MORE] model: answer cut at max_tokens', FAQ_MAX_TOKENS);
  const block = r.content.find((c) => c.type === 'text');
  return block && block.type === 'text' ? block.text : '';
};

/** The FAQ the editor holds now (may include unsaved changes): only for counting and not repeating. */
function existingFrom(body: unknown): FaqItem[] | null {
  const list = (body as { existing?: unknown } | null)?.existing ?? [];
  if (faqListError(list, FAQ_MAX) || !Array.isArray(list) || list.length > FAQ_MAX) return null;
  return (list as FaqItem[]).map((f) => ({ question: String(f?.question ?? '').slice(0, 300), answer: String(f?.answer ?? '').slice(0, 1000) }));
}

/** Everything handleMoreFaq reaches outside itself, injectable so the tests never touch the network or the database. */
export interface MoreFaqDeps {
  call: ModelCall;
  loadPage: (id: string) => Promise<Record<string, any> | null>;
  cardFacts: (owner: string) => Promise<string>;
  charge: (owner: string, price: number) => Promise<number>;
  refund: (owner: string, price: number) => Promise<void>;
  /** Wait before the single retry of an overloaded model. */
  retryDelayMs: number;
  log: (line: string) => void;
}

export const defaultMoreFaqDeps: MoreFaqDeps = {
  call: claude,
  loadPage: async (id) => {
    const { data, error } = await supabase.from('landing_pages')
      .select('owner_email, business_name, about_business, user_provided_text, phone_number, address, ai_content')
      .eq('id', id).single();
    if (error && error.code !== 'PGRST116') throw new Error(`landing_pages: ${error.message}`);
    return (data as Record<string, any> | null) ?? null;
  },
  cardFacts: async (owner) => {
    const truth = await getTruth(owner);
    return truth?.approvedAt ? factsText(truth.card) : '';
  },
  charge: checkAndDeductCredits,
  refund: refundCredits,
  retryDelayMs: 2000,
  log: (line) => console.error(line),
};

const errLine = (err: unknown): string => {
  const name = err instanceof Error ? err.constructor.name : typeof err;
  return `${name}: ${err instanceof Error ? err.message : String(err)}`.slice(0, 400);
};

/**
 * POST /api/landing/:id/faq-more { existing, cost } → { faq: FaqItem[], credits }.
 * Priced like a single-section rewrite (CREDIT_COSTS.TEXT_SECTION, derived here, never from the body),
 * refunded when nothing usable came back. The PAGE OWNER's credits are charged and refunded, also when a team
 * member does it from the owner's account (requireOwnPage lets a member in; the owner comes from the page row).
 *
 * README part 183: fully wrapped. Every failure answers JSON with a Hebrew message and logs ONE line:
 * `[FAQ-MORE] <step>: <error class/status/message>`. An Anthropic failure (overloaded, rate limit, key or
 * credit balance) answers 503 with a friendly message; an overloaded model is retried once.
 */
export async function handleMoreFaq(req: Request, res: Response, deps: Partial<MoreFaqDeps> | ModelCall = {}): Promise<void> {
  const d: MoreFaqDeps = { ...defaultMoreFaqDeps, ...(typeof deps === 'function' ? { call: deps } : deps) };
  let step = 'input';
  let charged: { owner: string; price: number } | null = null;
  let wasCharged = false;
  const refundOnce = async () => {
    if (!charged) return;
    const c = charged; charged = null;
    try { await d.refund(c.owner, c.price); } catch (err) { d.log(`[FAQ-MORE] refund: ${errLine(err)}`); }
  };
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as { existing?: unknown; cost?: unknown };
    const existing = existingFrom(body);
    if (!existing) { res.status(400).json({ error: FAQ_MESSAGES.badShape, code: 'bad_input' }); return; }
    if (!moreFaqCount(existing)) { res.status(400).json({ error: FAQ_MESSAGES.tooMany, code: 'faq_full' }); return; }
    const price = CREDIT_COSTS.TEXT_SECTION;
    if (typeof body.cost === 'number' && Math.round(body.cost) !== price) {
      res.status(409).json({ error: 'המחיר בעמוד אינו מעודכן. יש לרענן את הדף ולנסות שוב.' });
      return;
    }

    step = 'page';
    const page = await d.loadPage(String(req.params.id));
    if (!page) { res.status(404).json({ error: 'הדף לא נמצא.' }); return; }
    const owner = (typeof page.owner_email === 'string' ? page.owner_email : '').trim().toLowerCase();
    if (!owner) { res.status(403).json({ error: 'לדף אין בעלים.' }); return; }

    step = 'card';
    let cardFacts = '';
    try { cardFacts = await d.cardFacts(owner); } catch (err) { d.log(`[FAQ-MORE] card (ignored): ${errLine(err)}`); }
    step = 'facts';
    const facts = factsFromPage(page, cardFacts);
    if (!enoughFacts(facts)) {
      res.status(422).json({
        error: 'אין לנו מספיק פרטים על העסק כדי לכתוב שאלות בלי להמציא. הוסיפו שאלה בעצמכם, או כתבו עוד על העסק בכרטיס העסק.',
        code: 'not_enough_facts',
      });
      return;
    }

    step = 'charge';
    let credits: number;
    try { credits = await d.charge(owner, price); } catch (err) {
      if (err instanceof Error && /insufficient credits/i.test(err.message)) {
        res.status(402).json({ error: `אין מספיק קרדיטים בחשבון (נדרשים ${price}). אפשר להוסיף קרדיטים ולנסות שוב.`, code: 'no_credits' });
        return;
      }
      throw err;
    }
    charged = { owner, price };
    wasCharged = true;

    step = 'model';
    let faq: FaqItem[];
    try {
      faq = await writeMoreFaq(facts, existing, d.call);
    } catch (err) {
      const first = classifyAiError(err);
      if (!first.retry) throw Object.assign(new Error(first.reason), { aiFailure: first });
      d.log(`[FAQ-MORE] model (retrying once): ${first.reason}`);
      await new Promise((r) => setTimeout(r, d.retryDelayMs));
      try { faq = await writeMoreFaq(facts, existing, d.call); } catch (err2) {
        throw Object.assign(new Error(classifyAiError(err2).reason), { aiFailure: classifyAiError(err2) });
      }
    }
    step = 'result';
    if (!faq.length) {
      await refundOnce();
      res.status(422).json({ error: 'לא מצאנו עוד שאלות שאפשר לענות עליהן רק מהפרטים שלכם. הקרדיטים לא נוצלו.', code: 'nothing_new' });
      return;
    }
    charged = null;
    res.json({ faq, credits });
  } catch (err) {
    const ai = (err as { aiFailure?: AiFailure } | null)?.aiFailure;
    d.log(`[FAQ-MORE] ${step}: ${ai ? ai.reason : errLine(err)}`);
    await refundOnce();
    if (res.headersSent) return;
    if (ai) { res.status(ai.status).json({ error: ai.message, code: ai.status === 503 ? 'ai_unavailable' : 'ai_failed' }); return; }
    // After the charge the owner is told the credits came back; before it nothing was taken.
    res.status(500).json({ error: wasCharged ? AI_FAILED_MESSAGE : GENERIC_SERVER_ERROR, code: 'server_error' });
  }
}

/** The route handler (Express passes `next` as a third argument, so the model is bound here). */
export const postMoreFaq = (req: Request, res: Response): Promise<void> => handleMoreFaq(req, res, defaultMoreFaqDeps);
