// The owner's own wording for the review-request message (README part 172).
// ONE set of rules, used twice: the dashboard editor checks the text as it is typed, and the server
// checks it again before saving (PUT /api/seo/businesses/:id/review-message). This file is pure (no
// imports, no DOM, no Node) and is copied byte for byte to client/src/lib/reviewTemplate.ts;
// scripts/test-review-template.ts fails if the two differ.
//
// Google's review policy: no incentive of any kind (discount, gift, raffle) and no asking only happy
// customers ("only if you were satisfied", "5 stars"). The printed sign (README part 167) follows the
// same words: INCENTIVE_RE and GATING_RE are what scripts/test-review-sign.ts checks it with.

export const TOKEN_LINK = '{קישור}';
export const TOKEN_BUSINESS = '{שם העסק}';
export const TOKEN_CUSTOMER = '{שם הלקוח}';
export const TEMPLATE_TOKENS = [TOKEN_LINK, TOKEN_BUSINESS, TOKEN_CUSTOMER] as const;
export const MAX_TEMPLATE_LEN = 500;

/** What the editor shows before the owner changed anything: our own first request, as tokens. */
export const DEFAULT_TEMPLATE = `היי ${TOKEN_CUSTOMER}, תודה שבחרת ב${TOKEN_BUSINESS}! נשמח מאוד אם תכתבו לנו ביקורת קצרה בגוגל, זה לוקח דקה: ${TOKEN_LINK}`;

export const INCENTIVE_RE = /(הנחה|מתנה|פרס|הגרלה|קופון|זיכוי|בתמורה|מבצע|שובר|\b(discount|gift|coupon|voucher|prize|raffle|reward)s?\b)/i;
export const GATING_RE = /(רק אם|אם הייתם מרוצים|אם הייתם מרוצות|אם אהבתם|אם נהניתם|[5٥]\s*כוכבים|חמישה כוכבים|חמש כוכבים|⭐{2,})/;
const URL_RE = /(https?:\/\/|www\.|wa\.me|\b[a-z0-9-]+\.(com|co\.il|org\.il|net|org|io|me|ly|il|info|biz|app|site|link)\b)/i;

export type TemplateErrorCode = 'empty' | 'too_long' | 'url' | 'bad_token' | 'incentive' | 'gating';
export const TEMPLATE_ERRORS: Record<TemplateErrorCode, string> = {
  empty: 'כתבו את נוסח ההודעה.',
  too_long: `ההודעה ארוכה מדי: עד ${MAX_TEMPLATE_LEN} תווים.`,
  url: 'בלי קישורים נוספים: הקישור לכתיבת ביקורת נכנס במקום {קישור}.',
  bad_token: 'אפשר להשתמש רק ב-{קישור}, {שם העסק} ו-{שם הלקוח}.',
  incentive: 'גוגל אוסרת להציע משהו בתמורה לביקורת (הנחה, מתנה, הגרלה וכו\'). הורידו את זה מההודעה.',
  gating: 'גוגל אוסרת לבקש ביקורת רק מלקוחות מרוצים או לבקש מספר כוכבים. בקשו מכל לקוח באותה צורה.',
};

export type TemplateCheck =
  | { ok: true; text: string; appendedLink: boolean }
  | { ok: false; code: TemplateErrorCode; error: string };

/** Trims, drops control and direction characters (keeps line breaks), at most one empty line in a row. */
export function cleanTemplate(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ')
    .split('\n').map((l) => l.replace(/[ \t]+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * The owner's text, checked. Without {קישור} the link is added at the end (appendedLink: the editor says so).
 * The 500 characters count the tokens as written.
 */
export function checkTemplate(raw: unknown): TemplateCheck {
  const fail = (code: TemplateErrorCode): TemplateCheck => ({ ok: false, code, error: TEMPLATE_ERRORS[code] });
  if (typeof raw !== 'string') return fail('empty');
  let text = cleanTemplate(raw);
  if (!text) return fail('empty');
  const tokens = text.match(/\{[^{}]*\}/g) ?? [];
  if (tokens.some((t) => !(TEMPLATE_TOKENS as readonly string[]).includes(t)) || /[{}]/.test(text.replace(/\{[^{}]*\}/g, ''))) return fail('bad_token');
  const plain = text.split(TOKEN_LINK).join(' ').split(TOKEN_BUSINESS).join(' ').split(TOKEN_CUSTOMER).join(' ');
  if (URL_RE.test(plain)) return fail('url');
  if (INCENTIVE_RE.test(plain)) return fail('incentive');
  if (GATING_RE.test(plain)) return fail('gating');
  let appendedLink = false;
  if (!text.includes(TOKEN_LINK)) { text = `${text} ${TOKEN_LINK}`; appendedLink = true; }
  if (text.length > MAX_TEMPLATE_LEN) return fail('too_long');
  return { ok: true, text, appendedLink };
}

/**
 * The message itself. No customer name (the message forwarded to anyone): the name token goes away with
 * the space before it, so "היי {שם הלקוח}, תודה" becomes "היי, תודה".
 */
export function renderTemplate(tpl: string, v: { link: string; business: string; customer?: string | null }): string {
  const name = v.customer?.trim() ?? '';
  let out = tpl;
  if (!name) out = out.replace(/[ \t]*\{שם הלקוח\}/g, '').replace(/^[ \t]+/gm, '').replace(/[ \t]+([,.!?])/g, '$1');
  // One pass: what is put in (a business name with "{קישור}" or "$&" in it) is never read again.
  out = out.replace(/\{(קישור|שם העסק|שם הלקוח)\}/g, (_m, k: string) => (k === 'קישור' ? v.link : k === 'שם העסק' ? v.business.trim() : name));
  return out.trim();
}
