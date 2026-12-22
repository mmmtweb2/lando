// GX-15 (README part 176): a search page ("עמוד לחיפוש", parent_id set) looks like the site it belongs to.
//
// A search page is created as a copy of its site's content (seoChildPage.buildChildContent), so its colours, fonts
// and logo were frozen on the day it was written: change the site's colours and the search pages kept the old ones.
// At read time the page now takes its site's CURRENT look (like it already takes the site's status): colours,
// fonts, design tokens and the logo. Its own words (hero, about, FAQ, meta) stay its own. Pure, no database.

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);

/** The design keys of ai_content that belong to the site, never to one search page. */
export const SITE_DESIGN_KEYS = ['design_system', 'design_hints', 'color_palette', 'design_tokens', 'typography_pairing'] as const;

export function inheritSiteDesign<T extends { ai_content?: unknown; logo_url?: string | null }>(child: T, parent: { ai_content?: unknown; logo_url?: string | null } | null | undefined): T {
  if (!parent || !isObj(parent.ai_content) || !isObj(child.ai_content)) return child;
  const content: Json = { ...child.ai_content };
  for (const k of SITE_DESIGN_KEYS) {
    if (parent.ai_content[k] !== undefined) content[k] = parent.ai_content[k];
  }
  return { ...child, ai_content: content, logo_url: parent.logo_url ?? child.logo_url ?? null };
}
