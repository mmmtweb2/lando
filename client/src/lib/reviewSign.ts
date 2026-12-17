// The printable "ask for a review" sign (README part 167): its texts and small pure helpers.
// No React here, so scripts/test-review-sign.ts checks them directly.
//
// Wording rules (Google's review policy): no incentive of any kind (discount, gift, raffle) and no
// "only if you were happy" gating. The sign asks every customer the same way.

export type SignVariant = 'counter' | 'cards';

export const SIGN = {
  headline: 'נהניתם? נשמח לביקורת קצרה בגוגל',
  lead: 'סרקו את הקוד עם המצלמה, זה לוקח פחות מדקה',
  cardHeadline: 'נשמח לביקורת קצרה בגוגל',
  cardLead: 'סרקו עם המצלמה, פחות מדקה',
  fallback: 'אין מצלמה? אפשר גם להקליד:',
  pagey: 'נוצר ב-Pagey',
} as const;

/** How many cut-out cards fit on one A4 sheet (2 × 2, A6 each). */
export const CARDS_PER_SHEET = 4;

export const signFooter = (business: string) => `בתודה, ${business.trim()}`;

/** The dashboard route of the sign for one business. */
export const signPath = (businessId: string) => `/dashboard/review-sign?b=${encodeURIComponent(businessId)}`;

/** The review link as printed under the QR: no protocol, so it is shorter to type. */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

/** Heading size (pt) for the business name, so a long name still fits on one or two lines. */
export function nameSizePt(name: string, variant: SignVariant): number {
  const n = [...name.trim()].length;
  if (variant === 'cards') return n <= 16 ? 17 : n <= 28 ? 14 : 12;
  return n <= 14 ? 34 : n <= 24 ? 28 : n <= 36 ? 22 : 18;
}

interface PageLike { business_name?: string | null; logo_url?: string | null; status?: string | null }

const norm = (s: string) => s.replace(/["'׳״`.,\-–\s]+/g, '').toLowerCase();

/**
 * The logo for the sign: from the account's landing page of the same business. A page whose name
 * matches wins; otherwise, when the account has logos on one business name only, that one.
 * null = no logo (the business name is the heading).
 */
export function pickLogo(pages: PageLike[], business: string): string | null {
  const withLogo = pages.filter((p) => typeof p.logo_url === 'string' && /^https?:\/\//.test(p.logo_url) && p.status !== 'frozen');
  if (withLogo.length === 0) return null;
  const want = norm(business);
  const same = withLogo.find((p) => p.business_name && norm(p.business_name) === want);
  if (same) return same.logo_url!;
  const names = new Set(withLogo.map((p) => norm(p.business_name ?? '')));
  return names.size === 1 ? withLogo[0].logo_url! : null;
}
