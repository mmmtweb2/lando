# Redesign: Pagey as an AI assistant — phase 1 (marketing pages) and phase 2 (dashboard)

Branch: `redesign/pagey-assistant` (long-lived; a preview site is deployed from it). Phase 2 (the dashboard) is at the end of this file.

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

---

# Phase 2: Pagey in the dashboard (README part 159)

Same voice and honesty rules as phase 1. The character speaks in the first person about what it did, and only about
what is in the data the dashboard already loaded. No live AI. Humour only where nothing is wrong (never near money
or errors).

## Brand in the dashboard frame (`dashboard/shell/DashboardShell.tsx`, `components/Lando.tsx`)
- A promotion account (promotion only, or both products): "Pagey SEO · קידום בגוגל" with the head mark wearing the
  magnifier badge (`LandoMark badge="seo"`, new). A pages-only account: "Pagey". While the account loads: "Pagey".
- On the phone bar only "Pagey SEO" shows; the bar already names the area's group ("קידום בגוגל").

## "פתק מ-Pagey" (`dashboard/pagey/note.ts`, `PageyNote.tsx`)
- `buildPageyNote(input)` is pure. Input = what the screens loaded: the activity log, automation choices, posts,
  drafts waiting, the Google connection, the inquiries, review requests this month (promotion); pages and leads
  (pages only); and whether the viewer is a team member.
- **What I did** = the last 7 days of activity records, at most 3 lines (posts published, review replies published,
  reply drafts, the card synced, photos, a page built, the next post written, and a failed post said plainly).
  An unknown kind, an old record, a future or broken date: not claimed. Activity that did not load: nothing claimed
  ("לא הצלחתי לטעון…").
- **One thing left**, most urgent first: reconnect Google → automation switched off by the owner → reply drafts to
  approve → a post waiting for approval → new inquiries this week → no review link sent this month. Pages only:
  new leads this week → publish the draft.
- **States and moods**: new (waving; or working right after the approval) · attention (pointing) · done (success) ·
  quiet (working) · paused (question; by the owner, or not switched on on our side, where there is nothing to ask) ·
  error (question). Loading or failed details/pages = no note (the screen shows its own skeleton or error).
- **Team members** (README part 154) never get an owner-only action (connect Google, create or publish a page): the
  note says that the account owner does it, with no button.
- **Where**: the promotion home (automatic product: approved and before approval; above the hero), and the pages-only
  home ("הדפים שלי"). A pages-only account without pages gets the empty state instead (one hello, one button).
- A button shows only where the screen gave it a handler: before approval the card below it already has "לפרטי
  העסק", so the note has no second button.
- "הסתרה עד השבוע הבא" (X, 44px): hidden until next Sunday, per account, `pagey_note:<email>` in localStorage
  (try/catch; unreadable storage = the note shows).

## Intro cards (`dashboard/intro/*`)
- The first card of every deck is Pagey saying hello: "היי, אני Pagey" + a first-person line about the first screen,
  waving, with the same "אתם / אנחנו" lines. Exact decks and card ids unchanged.
- Pagey replaces the drawing on "פרטי העסק" (pointing) and "מה מתפרסם לבד" (working); the badge on promotion decks.
- `INTRO_VERSION = 3`: everyone sees the new deck once; closed hints stay closed.

## Hints, empty states, loading and errors
- `AreaHint`: the small Pagey (40px, 34px on phones) and the line in a speech bubble; "הבנתי" unchanged.
- `PageyEmpty` (character + one sentence + one action) on: reviews (no drafts waiting → "לשליחת קישור לביקורת"),
  inquiries/leads (`LeadsTable`, both products), the activity screen, "הדפים שלכם" (content), and the pages list.
  Members get no "create a page" action.
- `PageyStatus`: the dashboard's first-load spinner (loading mood) and its "could not load" box (error mood).
  Skeletons elsewhere stay as they are.

## Accessibility and performance
- Every character in the dashboard is decorative (`label=""` → `aria-hidden`); the text carries the meaning.
  Fixed sizes (40-64px; 104-118px on intro cards), never over content. Motion = the existing `lando-*` classes, off
  under `prefers-reduced-motion`. Buttons ≥ 44px. No new dependencies, no migration, nothing in payments or auth.

## PM decisions applied (2.12.2026)
- **No double message on the promotion home:** while the note is on screen, "מה מחכה לכם" leaves out the item the
  note already asks for (reconnect / replies / post) and the calm "אין שום דבר שמחכה לכם" line; with nothing else
  left the card is not shown. Hide the note and the card is back in full (`useNoteHidden`, `Waiting noteAsk`).
- **Paused banner:** when the owner switched off both posts and replies (`ownerPaused`), the home banner keeps its
  layout but says "Pagey בהפסקה" / "לא מתפרסם כלום עד שתפעילו מחדש." with a still grey dot instead of the pulse.
- **The older promotion home** (no automatic product) gets the note too, at the top of its month view. It has no
  activity log and nothing is published by itself, so the note claims nothing done and only names the one thing left
  (reconnect, ready review replies, a new inquiry, or a review link this month), or says nothing is urgent.
