// "הוסיפו לי עוד 3 שאלות" in the page editor (README part 171).
//
// The AI writes up to 3 more questions and answers for a page's FAQ. It sees ONLY the page's approved facts:
// what the owner wrote about the business, the services on the page, the contact details and hours, and the
// approved business card ("כרטיס האמת", when there is one). It never sees the page's marketing copy, so it
// cannot repeat an embellishment. What comes back is checked in code, not only asked for in the prompt:
// a number that is not in the facts, a price, a mixed-alphabet word, or a question the page already has
// drops the item. The result is a suggestion: the editor adds it as an unsaved change.

import { NO_FABRICATION_RULE, parseJsonLoose } from './ai.service';
import { FAQ_MIN_OWNER_TEXT, SPELLING_RULE, hasMixedScript } from './pageHonesty';
import { FAQ_AI_BATCH, FAQ_MAX, isDuplicateQuestion, type FaqItem } from '../shared/faqEdit';
import { bannedIn } from './phraseQuality';

export interface FaqFacts {
  businessName: string;
  /** The owner's own words (about_business, user_provided_text). */
  ownerText?: string;
  services?: Array<{ title?: string; description?: string }>;
  phone?: string;
  address?: string;
  hours?: string;
  /** The approved business card as text (businessTruth.factsText), '' when there is none or it is not approved. */
  cardFacts?: string;
}

const QUESTION_MAX = 200;
const ANSWER_MAX = 600;

/**
 * The facts from a stored page row: the owner's own text, the services on the page, contact and hours.
 * NOT the page's headline, about text, benefits or FAQ answers: those are written copy, not facts.
 */
export function factsFromPage(page: Record<string, any>, cardFacts = ''): FaqFacts {
  // README part 183: a stored row is not trusted to hold strings (a number phone, an object, null): one odd
  // value used to throw inside the prompt builder and answer 500.
  const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');
  const content = (page.ai_content && typeof page.ai_content === 'object' ? page.ai_content : {}) as Record<string, any>;
  const contact = (content.contact && typeof content.contact === 'object' ? content.contact : {}) as Record<string, unknown>;
  const services = (content.services_or_benefits ?? content.services ?? []) as unknown[];
  return {
    businessName: str(page.business_name),
    ownerText: [page.about_business, page.user_provided_text].filter((s) => typeof s === 'string' && s.trim()).join('\n'),
    services: (Array.isArray(services) ? services : []).map((s) => {
      const o = (s ?? {}) as Record<string, unknown>;
      return { title: typeof o.title === 'string' ? o.title : '', description: typeof o.description === 'string' ? o.description : '' };
    }),
    phone: str(contact.phone) || str(page.phone_number),
    address: str(contact.address) || str(page.address),
    hours: str(contact.business_hours),
    cardFacts: str(cardFacts),
  };
}

/** The facts as one block: the only thing the writer may state. */
export function factsBlock(f: FaqFacts): string {
  const services = (f.services ?? [])
    .map((s) => [s.title?.trim(), s.description?.trim()].filter(Boolean).join(': '))
    .filter(Boolean);
  return [
    `שם העסק: ${f.businessName}`,
    f.ownerText?.trim() && `מה בעל העסק כתב על העסק:\n${f.ownerText.trim()}`,
    services.length && `השירותים בדף:\n${services.map((s) => `- ${s}`).join('\n')}`,
    f.address?.trim() && `כתובת: ${f.address.trim()}`,
    f.hours?.trim() && `שעות פעילות: ${f.hours.trim()}`,
    f.phone?.trim() && `טלפון: ${f.phone.trim()}`,
    f.cardFacts?.trim() && `כרטיס העסק המאושר:\n${f.cardFacts.trim()}`,
  ].filter(Boolean).join('\n\n');
}

/** Enough to answer real questions from: the owner's own text or the approved card, as in the first draft's FAQ gate. */
export function enoughFacts(f: FaqFacts): boolean {
  const own = `${f.ownerText ?? ''}\n${f.cardFacts ?? ''}`.trim();
  const services = (f.services ?? []).filter((s) => (s.description ?? '').trim().length > 20).length;
  return own.length >= FAQ_MIN_OWNER_TEXT || (own.length >= 60 && services >= 2);
}

/** How many to ask for: FAQ_AI_BATCH, or fewer when the list is nearly full. */
export const moreFaqCount = (existing: FaqItem[]): number => Math.max(0, Math.min(FAQ_AI_BATCH, FAQ_MAX - existing.length));

export function buildMoreFaqPrompt(facts: FaqFacts, existing: FaqItem[], count: number): { system: string; user: string } {
  const system = `You write extra FAQ items (Hebrew) for a small business's landing page.

${NO_FABRICATION_RULE}

FAQ RULES (CRITICAL):
- Write exactly ${count} NEW question-and-answer pairs that a real customer of this business would ask.
- Every answer states ONLY what the FACTS block says. If the facts do not answer a question, do not ask it.
- No prices, discounts, durations, guarantees, policies, delivery times or availability unless the FACTS state them word for word.
- No promises ("הכי טוב", "מובטח", "תמיד"), no superlatives, no invented numbers.
- No filler that fits any business ("צוות מנוסה", "שירות מקצועי ואיכותי", "שביעות רצון", "יחס אישי") and no "why choose us" question.
- Do not repeat or rephrase a question from the EXISTING list.
- Question: up to 12 Hebrew words. Answer: up to 30 Hebrew words, plain and calm. Address the reader in plural (אתם).
- If fewer than ${count} questions can be answered truthfully from the facts, return fewer.

${SPELLING_RULE}

Return ONLY JSON: {"faq":[{"question":"...","answer":"..."}]}`;
  const user = [
    'FACTS (the only source you may use):',
    factsBlock(facts),
    '',
    'EXISTING questions on the page (do not repeat them):',
    existing.length ? existing.map((f) => `- ${f.question}`).join('\n') : '(none)',
    '',
    `Write ${count} new items. Return ONLY the JSON.`,
  ].join('\n');
  return { system, user };
}

const digitsIn = (s: string): string[] => s.match(/\d+(?:[.,]\d+)?/g) ?? [];
const PRICE = /₪|ש"ח|ש״ח|שקל|\bnis\b/i;

/**
 * The AI's answer, checked: trimmed, capped, at most `count`, no duplicate of the page or of each other,
 * no number or price the facts do not state, no mixed-alphabet word.
 */
export function cleanMoreFaq(raw: unknown, existing: FaqItem[], facts: FaqFacts, count: number): FaqItem[] {
  const list = Array.isArray(raw) ? raw : (raw && typeof raw === 'object' && Array.isArray((raw as { faq?: unknown }).faq) ? (raw as { faq: unknown[] }).faq : []);
  const factText = factsBlock(facts);
  const factCompact = factText.replace(/[-\s]/g, '');
  const out: FaqItem[] = [];
  for (const item of list) {
    if (out.length >= count) break;
    if (!item || typeof item !== 'object') continue;
    const question = String((item as FaqItem).question ?? '').trim().replace(/\s+/g, ' ');
    const answer = String((item as FaqItem).answer ?? '').trim().replace(/\s+/g, ' ');
    if (!question || !answer || question.length > QUESTION_MAX || answer.length > ANSWER_MAX) continue;
    const text = `${question} ${answer}`;
    if (hasMixedScript(text)) continue;
    // README part 178: a filler answer ("צוות מנוסה ומקצועי", "שביעות רצון") is not an answer
    if (bannedIn(text, factText).length) continue;
    if (PRICE.test(text) && !PRICE.test(factText)) continue;
    if (digitsIn(text).some((d) => !factText.includes(d) && !factCompact.includes(d))) continue;
    if (isDuplicateQuestion(question, existing) || isDuplicateQuestion(question, out)) continue;
    out.push({ question, answer });
  }
  return out;
}

export type ModelCall = (system: string, user: string) => Promise<string>;

/** Writes the extra items. `call` is the model (injected, so tests never reach the network). */
export async function writeMoreFaq(facts: FaqFacts, existing: FaqItem[], call: ModelCall): Promise<FaqItem[]> {
  const count = moreFaqCount(existing);
  if (!count) return [];
  const { system, user } = buildMoreFaqPrompt(facts, existing, count);
  const raw = await call(system, user);
  let parsed: unknown;
  try { parsed = parseJsonLoose(raw); } catch { parsed = null; }
  return cleanMoreFaq(parsed, existing, facts, count);
}
