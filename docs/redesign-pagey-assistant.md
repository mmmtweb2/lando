# Redesign: Pagey as an AI assistant — phase 1 (marketing pages)

Branch: `redesign/pagey-assistant` (long-lived; a preview site is deployed from it). Phase 2 (dashboard) comes later.

## Approved spec (2.12.2026)

**Essence (shown on the homepage):**
"Pagey הוא עוזר AI שעוזר לעסקים קטנים לנצל את ה-AI כדי לקדם את העסק: ביעילות, במהירות, בקלות ובמחיר טוב."

Two capabilities:
- **Pagey** — a landing page for the business.
- **Pagey SEO** — Google promotion, which also includes a landing page. Next to "SEO" we always write "קידום בגוגל".

**Voice:** professional, warm, a little humour (light, never in money or error messages); short sentences; plural "אתם";
Pagey speaks in first person when it describes what it does ("אני בונה…", "אני מפרסם בשבילכם…"). AI is named openly
in the essence and main headings; elsewhere we talk about results. Honesty rules stay: no ranking promise, no fake
reviews, no invented numbers or testimonials.

**Character:** the existing mascot (`client/src/components/Lando.tsx`, `LandoBot`) with three new moods in the same
style — `waving` (hello), `pointing` (points at an action), `working` (busy for you, at a laptop, a small gear turning) —
and a Pagey SEO variant (`badge="seo"`: a magnifying-glass badge on the head; same character, not a new one).
Small fixed sizes, never covering content, animation off under `prefers-reduced-motion`, a proper `aria-label`
(or `label=""` = decorative, `aria-hidden`).

**Pages:**
- `/` — new short umbrella homepage: hero (waving Pagey, "העוזר שלכם לקידום העסק בדיגיטל", the essence, CTA
  "בדיקה חינמית של העסק בגוגל" → `/audit`, secondary "לבחירת שירות" scrolls) · "במה Pagey יכול לעזור?" (two equal cards:
  what each gives and which need it answers, a "מה מתאים לכם?" line, the price from `PRICING`; no "best value" badge) ·
  "איך זה עובד" (3 steps with the character) · "מה אני עושה ומה אתם עושים" (marketing version of the dashboard summary
  card, `client/src/dashboard/intro/cards.ts`) · fairness/trust + `CustomerRatings` (renders only with 3+ approved) ·
  5 FAQs · closing CTA. Top nav: "דף לעסק" (/pages), "קידום בגוגל" (/seo), "בדיקה חינמית" (/audit), "כניסה".
- `/pages` — the former homepage content (`MarketingLanding.tsx`), refreshed to the new voice and character; pricing,
  FAQs and tracking events kept; a line that Pagey SEO includes a page, with a link.
- `/seo` — `SeoLanding.tsx` refreshed: the character as "עובד בשבילכם", the included landing page stated up front, same
  honesty rules, tracking events and pricing source.

**Out of scope:** emails, reports, WhatsApp, customer-generated pages, signup/payment flows, dashboard (phase 2).

## What was done

### Character (`client/src/components/Lando.tsx`, `client/src/index.css`)
- New moods `waving`, `pointing`, `working`; `LANDO_MOODS` lists all 9.
- New props: `badge="seo"`, `flip` (mirror), `label` (accessible name; default per mood, `''` = decorative).
- New CSS animations `lando-wave`, `lando-nudge`, `lando-spin`, all switched off under `prefers-reduced-motion`.
- On navy backgrounds the character sits on a small white tile (its navy outline would disappear otherwise).

### Shared site chrome (`client/src/components/marketing/SiteChrome.tsx`)
`SiteHeader` (sticky; nav "דף לעסק / קידום בגוגל / בדיקה חינמית" + "כניסה"; active page marked with `aria-current`;
phone menu with 48px rows; optional page CTA) and `SiteFooter`. Used on `/`, `/pages` and `/seo`. An `onNav` callback
lets each page keep its own tracking events.

### `/` (`client/src/pages/Home.tsx`, main bundle)
New page as specified. No framer-motion (CSS only), so framer-motion left the main bundle (it now loads with `/pages`).
Every price from `PRICING` (`seoSubscription.monthly/annual`, `singlePage.price`). Old homepage anchors keep working:
`/#pricing` and `/#examples` → `/pages#…`, `/#google` → `/seo`. New events: `home_page_view`, `home_nav_click`,
`home_cta_click`, `home_service_click`, `home_faq_open`; `home_seo_click` is still fired for every link to `/seo`.
On phones the big hero card is replaced by a compact "waving Pagey + hello" above the headline.

### `/pages` (`client/src/pages/MarketingLanding.tsx`, now a lazy chunk)
Shared header (CTA "צרו דף בחינם") and footer; first-person copy ("ספרו לי על העסק", "אני בונה", "אני כותב…");
`working` Pagey next to the demo (and above the headline on phones); the SEO band named "Pagey SEO · קידום בגוגל";
a pricing-card line linking to Pagey SEO ("כולל דף נחיתה"); a FAQ "יש לי כבר מנוי Pagey SEO. צריך לקנות דף?";
`CustomerRatings product="pages"` (renders nothing until 3 approved). Helmet: title, description, canonical
`https://pagey.co.il/pages`. Old `#how/#pricing/#faq` anchors scroll on arrival. Pricing, bundles and all tracking unchanged.

### `/seo` (`client/src/pages/SeoLanding.tsx`)
Shared header/footer; hero introduces "Pagey SEO · קידום בגוגל — העוזר שעובד בשבילכם בגוגל, כל שבוע" with the
`working` + SEO-badge character; first-person copy ("אני מפרסם בשבילכם…", "מה אתם עושים, מה אני עושה", "קידום הוגן:
אני לא מבטיח…"); new band "וגם דף נחיתה לעסק — כלול במנוי, בלי תוספת תשלום" (→ `/pages`); plan card titled
"Pagey SEO · קידום בגוגל". Prices now come from `PRICING.seoSubscription` (they were typed in the file); the file is
now covered by `scripts/test-pricing-sync.ts`. All "המחשה" labels, tracking events and the FAQ JSON-LD kept.
New events: `seo_nav_click`, `seo_page_included_click`.

### Routes, server meta, sitemap
- `client/src/App.tsx`: `/` → `Home`; new `/pages` → `MarketingLanding` (lazy; on a customer's page subdomain `/pages` is a 404).
- `src/app.ts`: `/pages` is a known SPA route (200, not 404).
- `src/services/spaMeta.ts`: `/` has the new umbrella title/description; new `/pages` entry (title, description, OG,
  canonical); `/seo` synced with the page's Helmet title.
- `client/index.html`: default title/description/OG/Twitter = the umbrella homepage.
- `src/controllers/sitemap.controller.ts`: `/pages` added.
- Customer pages' "נוצר באמצעות Pagey" credit still links to `/` (out of scope).

### Tests
- `scripts/test-spa-meta.ts`: `/pages` known, home is the umbrella page and matches `index.html`, `/seo` title has
  "Pagey SEO" with "קידום".
- `scripts/test-pricing-sync.ts`: also scans `Home.tsx` and `SeoLanding.tsx` for hand-typed prices.

## Open points for Moshe
- The homepage "אני" list says "שולח סיכום חודשי במייל" (same as the dashboard summary card); the monthly email is
  off by default (`MONTHLY_DIGEST_ENABLED`) — make sure it is on in production.
- Ratings on `/`: only the Pagey SEO ratings block is shown (two blocks would repeat the same heading).
- The 390px hero on `/` shows a compact waving Pagey instead of the large card with the three "what I do" chips.
