# Pagey — Engineering README

Pagey (formerly "Lando" / "Tirnoer Digital") is a live, production, Hebrew-first (RTL) SaaS at **pagey.co.il** that auto-generates AI landing pages for Israeli small businesses. This file is the single entry point for any agent joining work on this repo — read this before exploring the codebase; it should save you from re-deriving what's already known.

**Read this file first. Update it before you finish your task**, in the relevant section below. Keep entries short — this file is meant to be read whole, cheaply, not skimmed for the one paragraph that matters.

## Stack

- **Backend**: `src/` — Express + TypeScript (`npm run dev` / `build` / `start`), Postgres via Supabase, `pg` for raw queries.
- **Frontend**: `client/` — React 19 + TypeScript + Vite + Tailwind v4, react-router-dom v7, framer-motion, react-helmet-async. Separate `client/package.json` — build with `cd client && npm run build`.
- **Auth/DB**: Supabase (Postgres + Auth). RLS is enforced on `user_profiles`, `landing_pages`, `leads`, `payments` (see `migrations/007_security_rls_lockdown.sql`, `008_payments_table.sql`).
- **AI text**: Anthropic API (`src/services/ai.service.ts`) — falls back to mock content if `ANTHROPIC_API_KEY` is unset. Prompts include an explicit, itemized anti-fabrication rule (`NO_FABRICATION_RULE`, added 2026-08-31) forbidding invented stats/clients/awards/testimonials — applies to page generation AND the "regenerate this section" AI-edit flow.
- **AI images**: fal.ai (`FAL_KEY`). Stock fallback: Unsplash.
- **Email**: Resend (`src/services/*`, `RESEND_API_KEY`). Lead-notification HTML escapes all visitor-submitted fields (fixed 2026-08-31 — was an HTML-injection vector).
- **Payments**: SUMIT (Israeli provider) — the **real, verified** checkout path is `src/controllers/payment.controller.ts` + `src/services/summit.service.ts` (server-side webhook verification, idempotent), covering both one-off credit packs and the `freelancer`/`agency` yearly plans (`src/config/plans.ts`). There is a separate **mock** checkout (`purchaseCredits` in `user.controller.ts`) used for local/dev testing only — hard-disabled when `NODE_ENV=production` and requires real auth (fixed 2026-08-31).
- **Plans**: `free` / `freelancer` / `agency` (`src/config/plans.ts`). `agency` includes `whiteLabel: true` — this is now actually delivered on the public page (badge + title suffix hidden, fixed 2026-08-31; previously sold but never implemented).
- **Migrations**: plain numbered SQL files in `migrations/`, run manually/via deploy — no migration framework. Read the filenames in order; several are clearly bug-driven patches (e.g. `007_security_rls_lockdown.sql`), which is useful signal for what's broken before.
- **Deploy**: Docker (`Dockerfile`), Node 22 (needed for native WebSocket / Supabase realtime — see `git log` for the docker fix commits).
- **Post-deploy smoke test**: `smoke-test.mjs` at repo root (`node smoke-test.mjs [baseUrl]`). Checks: old-brand-string leaks ("Tirnoer"/"Tirnoer Digital"), dead `localhost` links, empty `<title>`, `robots.txt`/`sitemap.xml` correctness, homepage meta description + `og:title`/`og:image`, malformed `wa.me/` WhatsApp numbers, missing `<img alt>`. **Before reporting a bug in any of these categories, read this file — it may already be guarded.**
- **Known environment quirk**: `cd client && npm run build` currently fails inside the sandboxed dev VM used for this work (`rolldown`/vite native binding missing for `linux-arm64-gnu` — an artifact of `node_modules` being installed for a different architecture than that VM). `npx tsc -b --noEmit` is the reliable correctness check in that environment and was kept clean throughout. Verify a real build in your normal local/CI/Docker environment before deploying — not yet confirmed there.

## Working conventions (read before touching code)

1. **This is a live production app with real users and real money (SUMIT).** Treat every change as a deploy candidate, not a sandbox experiment. No destructive commands, no direct edits to `main`.
2. **Branch per workstream**, name `fix/<slug>` or `feat/<slug>`. Commit locally; **do not push** without explicit sign-off from Moshe (product owner) — payments/auth/security changes especially. Work as of 2026-08-31 lives on branch `dev` (not yet merged to `main`/pushed).
3. **Auth pattern**: never trust `req.body.email` (or any client-supplied identifier) for identity — use `req.authEmail`, set by `requireAuth` (`src/middleware/auth.middleware.ts`) after verifying the Supabase bearer token. `requireOwnPage` additionally checks page ownership or admin. `optionalAuth` (added 2026-08-31) is for public routes that want to *optionally* know the caller's identity (e.g. to compute an `isOwner` flag) without requiring login. Follow this pattern for any new route — this bit the codebase twice (the credits-purchase exploit, and a second unauthenticated-profile-disclosure bug on `POST /api/users/auth`, both fixed 2026-08-31).
4. **Error responses**: return `{ error: message }` (or `{ error, details }`), never `error.stack` or a raw DB error message, to API clients — even on public/unauthenticated routes (`submitLead` was leaking raw Postgres errors until 2026-08-31).
5. **Public endpoints and PII**: don't `select('*')`-and-spread a DB row into a public JSON response without checking every column — `landing_pages.owner_email` was being leaked this way to any visitor on `GET /api/landing/:slug` until 2026-08-31 (now stripped; ownership is exposed as a server-computed `isOwner` boolean instead).
6. **User-submitted content going into HTML** (emails, any future SSR) must be escaped — the lead-notification email was interpolating visitor-submitted fields unescaped until 2026-08-31.
7. **RLS**: any new table needs an explicit RLS policy — check `migrations/007_security_rls_lockdown.sql` for the pattern used on existing tables.
8. **Client-side caches must be re-validated against the current auth identity, not just checked for existence.** `UserContext`'s localStorage-cached profile was reused across different logged-in accounts on a shared browser until 2026-08-31 (`App.tsx`'s `SyncAuth` now compares the cached profile's email to the current Supabase session's email before trusting it).
9. **Before you build a feature**, grep for it — this codebase has had rebrands and leftover legacy code. Don't assume a file that looks relevant is live/current; check what's actually routed/imported. (`ClientPortal.tsx`/`/portal` was exactly this — deleted 2026-08-31, see Fixed.)
10. **Language**: user-facing strings are Hebrew, RTL (`dir="rtl"`). Match this in new UI/error messages.
11. **Content generation and fabrication risk**: the product's core value is AI-written page copy for real businesses. Never let a prompt change relax the no-fabrication guarantee (see `NO_FABRICATION_RULE` in `ai.service.ts`) — no invented stats, client names, dates, awards, or testimonials, ever, even to make copy sound "richer."
12. **Token/cost discipline**: don't re-read the whole repo — this README + targeted `grep`/`Read` of the specific files you're touching is enough for almost every task. Use the Backlog below as ground truth for known issues instead of re-auditing from scratch. For genuinely parallel work by multiple agents, use `git worktree` off `dev` (see e.g. commit history around 2026-08-31) rather than multiple agents editing the same working copy concurrently — symlink `node_modules` (root + `client/`) and `.env` into each worktree rather than reinstalling.

## Backlog

Legend: 🔴 critical · 🟠 high · 🟡 medium · ⚪ missing feature (not a bug)

### Fixed (2026-08-31)
- 🔴 Free-credit exploit (`POST /api/users/credits/purchase`, no auth, trusted client email) — now requires `requireAuth`, uses `req.authEmail`, mock-payment path 403s in production.
- 🔴 Unauthenticated profile disclosure (`POST /api/users/auth`, no auth at all, returned any user's `affiliate_code`/`credits`/`earned_coupons`/referral info given just their email) — now requires `requireAuth`, identity comes only from the verified session.
- 🟠 Stack traces leaked to API clients on `createLandingPage` 500s.
- 🟠 Raw DB error text leaked to anonymous callers on lead-submission failure.
- 🟠 HTML-injection via unescaped visitor-submitted fields in lead-notification emails.
- 🟠 `owner_email` PII leaked to every visitor via the public `GET /api/landing/:slug` — replaced with a server-computed `isOwner` boolean (new `optionalAuth` middleware).
- 🟠 Shared-browser identity confusion: cached `UserContext` profile (localStorage) was reused across different logged-in Supabase accounts without re-validation.
- 🟠 `/portal` legacy route deleted (`ClientPortal.tsx` removed) — unreachable from any nav, ran its own broken pre-Supabase auth/logout logic. Product decision by Moshe.
- 🟠 Custom image upload in the edit modal always 401'd (plain `fetch` instead of `authFetch`) — now fixed.
- 🟠 Agency plan's white-label perk was sold (purchase flow worked end-to-end) but never delivered — "נוצר באמצעות Pagey" badge and `| Pagey` title suffix are now actually hidden for white-label owners.
- 🟡 Primary CTA button/FAB could point at a dead `wa.me`/`tel:` link when the chosen contact method's field was empty — now falls back across whatever contact info the business actually provided.
- 🟠 **`/api/user/plan` 404 on every dashboard load** — typo'd URL (singular `user`, route is mounted plural `/api/users/plan`); the plan card silently never rendered for anyone. Found via a user-reported console log, not the earlier audit passes. Fixed.
- Dashboard sidebar nav ("הדפǙם שלי"/"לידים"/"הגדרות") is now wired to the app's real tab-switching state (was fully decorative). Added a "הגדרות" (Settings) section consolidating plan/credits/billing UI — serves as the "dedicated billing settings page" ask, as a dashboard section rather than a new route.
- Added a full forgot/reset-password flow (`ResetPassword.tsx`, Supabase `resetPasswordForEmail`/`updateUser`). **Needs Moshe to check the Supabase dashboard**: Auth → URL Configuration must allowlist `https://pagey.co.il/reset-password` (+ local dev origin), and the "Reset Password" email template is worth a look.
- AI generation prompts: extracted and strengthened the anti-fabrication rule (now itemized, forceful, applied to page-generation AND the "regenerate this section" AI-edit path, which previously had no such guardrail at all). Added a consistent typographic "kicker" label above section headings across design-style variants (small visual polish pass).

### Open — backend
- 🔴 **Plan-upgrade DB write fails: `pages_created_period` column not found in schema cache** — `activatePlan()` (`src/services/plan.service.ts`) fails with `Could not find the 'pages_created_period' column of 'user_profiles' in the schema cache` (a PostgREST error, not an app-code bug). The column IS defined correctly in `migrations/009_plans.sql` and `plan.service.ts`'s code is correct. Confirmed via real payment-return logs (2026-08-31): SUMIT verification succeeds, but the following Supabase `.update()` inside `activatePlan()` fails at this step, so `payments.status` stays `needs_review` and the user's plan never updates even though they were charged. Root cause is DB-state/infra on whichever Supabase project the running `.env` points to — either (a) migration `009_plans.sql` was never actually executed against that project (re-run it), or (b) the column exists but PostgREST's schema cache is stale (Supabase dashboard → Settings → API → "Reload schema cache", or run `NOTIFY pgrst, 'reload schema';` in the SQL editor). No DB/dashboard access from this session — needs Moshe to check directly. Once fixed, the payments stuck in `needs_review` can be completed via the admin "Re-verify" tool (`AdminDashboard.tsx` → Payments Needing Review) rather than force-activate, since SUMIT verification itself already succeeded for them.
- 🟡 **`DATABASE_URL` / `src/config/db.ts` (`pg.Pool`) is dead code** — nothing in `src/` imports it (confirmed via grep). The app talks to the DB exclusively through `@supabase/supabase-js` (`NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY`, i.e. PostgREST). Having an unused, real-looking DB connection string in `.env` is a live confusion risk (already caused one this session — see Agent log part 5) and worth either wiring it in for a real purpose or deleting `db.ts` + the env var entirely.
- 🟡 Race condition on monthly page-creation cap (`src/services/plan.service.ts:116-131`, `consumeMonthlyCreate`) — reads-then-writes without an atomic guard, unlike `credits.service.ts`'s `checkAndDeductCredits` (`.gte()`). Low impact (off-by-one), same bug class already fixed elsewhere.
- 🟡 `leadLimiter` (public lead-submission rate limit) is per-IP only, not per-page — a determined multi-IP flood against one specific business's page isn't scoped out. Low severity, basic anti-spam is still in place.
- 🟡 Lead form's phone field has no format validation server- or client-side beyond `required` — garbage input silently creates unreachable leads.
- ⚪ `og.controller.ts`: `seo_description`/`hero.subtitle` OG-description fallbacks aren't length-capped the way `about.content`'s is — an unusually long AI description could produce an oversized `og:description`. Minor SEO nit.

### Open — frontend
- 🟠 **No mobile navigation on the dashboard at all** (not just "unwired") — the sidebar is `hidden lg:flex` with zero mobile equivalent (no hamburger/drawer); a mobile user can currently reach only logout. Now more visible/worth prioritizing since the sidebar itself got real content (Settings section) behind it. Needs a real (if modest) implementation, not a one-line fix — flagged for the next pass rather than done ad hoc.
- 🟡 No catch-all `*` route in `client/src/App.tsx` — unmatched URLs render a blank page instead of a proper 404.
- 🟡 Several silent `.catch(() => setX([]))` patterns and one unused-error catch in `AdminDashboard.tsx:166` hide real failures from users/devs.
- 🟡 Failed data fetches on the dashboard (`fetchData()`) fail silently to empty/absent states indistinguishable from "new account, nothing here yet" — no visible error or retry. (The specific `/api/user/plan` case — a URL typo, should've been `/api/users/plan` — was the actual root cause of the plan card silently never appearing; fixed 2026-08-31, see Fixed. The broader "fetch failures are invisible to the user" pattern is still open.)
- 🟡 Low-contrast secondary text (`text-slate-400` on light backgrounds, ~2.8:1) used for real body/pricing copy, not just captions, on the marketing homepage (`MarketingLanding.tsx`) — under WCAG AA's 4.5:1.
- 🟡 ESLint (pre-existing, not newly introduced): `Dashboard.tsx` and `LandingViewer.tsx` set state synchronously inside a couple of `useEffect`s (`react-hooks/set-state-in-effect` — a performance/correctness smell, not a live bug). The `LandingViewer.tsx` "unused `prompt` assignment" flagged in an earlier pass turned out to be a harmless redundant initializer (`let prompt = '';` always overwritten by both branches below it), not incomplete logic — confirmed, not a bug.
- 🟡 FAQ accordion buttons on the marketing homepage lack `aria-expanded`/`aria-controls`.
- ⚪ Marketing homepage's "Examples" showcase section is wired up but currently ships empty (`SHOWCASE = []`, `MarketingLanding.tsx`) — the homepage has zero social-proof examples live. Needs real published-page slugs added, or the section removed.

### Fixed (2026-08-31, part 3 — user-reported bugs + deep product asks)
- 🟠 **Real payment-verification bug, not just display**: a customer (Moshe) paid for a plan upgrade via real SUMIT and got "review" instead of activation. Root cause: `paymentReturn`'s SUMIT-PaymentID extraction only matched a short list of guessed exact query-param names (the code's own old comment admitted this was unconfirmed against a real terminal) — a real payment came back with a param name that didn't match any of them, so verification failed closed (correct fail-safe, but with no recovery path). Fixed: case/separator-insensitive param matching, `getPayment()`'s fetch wrapped in try/catch (was unguarded — a network hiccup could throw out of the handler instead of failing closed), and specific-reason logging. **Still needs**: the actual production log line (search `[PAYMENT RETURN]`) to confirm the exact param SUMIT sent and close this out with certainty — ask Moshe for server/hosting logs from the incident time.
- New: admin-only "Payments Needing Review" tool (`GET/POST /api/admin/payments...`, a section on `/admin`) — lists payments stuck at `needs_review`, with Re-verify (re-run SUMIT verification) and Force-activate (manual override after confirming the charge yourself) actions. Didn't exist before; the only previous recovery path was hand-editing the DB. Use this to resolve Moshe's specific stuck plan-upgrade payment once confirmed.
- 🟠 Fixed `/api/user/plan` (typo, singular) → `/api/users/plan` — every dashboard load 404'd fetching plan status, so the plan card silently never rendered. Found via a user-reported browser console log, not an audit pass.
- Dashboard now has real mobile navigation — a hamburger button opens a slide-in drawer (RTL-correct, slides from the right) with the same nav items/tab-state as the desktop sidebar. Previously mobile users could only reach logout.
- **Generic-template complaint addressed** (not exhaustively — see Open below): diagnosis found the page-generation system already has more structure than it looked like from outside — `ai_content.layout_composition` (per-page block sequence, e.g. `hero_split`/`services_bento`/...) drives a 13-block rendering engine in `LandingViewer.tsx`, it's not one fixed skeleton. The real gap was narrower: each block TYPE only ever had one physical composition regardless of business/vibe — e.g. `hero_split` always put the image on the same side, `services_grid`/`services_bento` were both grid-shaped with no row/list alternative. Added render-time variant selection (input-driven — vibe, real image presence, item count, a stable per-page hash — never random): a `fullbleed` hero variant for luxury-vibe pages, a `center` variant when there's no real hero image, alternating image-side for `split`; an `iconlist` services variant for image-light/corporate pages, a `rows` variant for short (≤3) lists. Applies immediately to already-generated pages too (render-time, not generation-time).

### Open — product depth (from the template-diversity diagnosis, next round)
- ⚪ Testimonials and process-step blocks are still single-shape (`renderTestimonials`, `renderProcessTimelineBlock`) — same "one composition per block type" gap the hero/services fix just addressed, not yet extended there.
- ⚪ No `page_goal`-driven page ARCHITECTURE — e.g. a `donation`/`direct_sale` page could skip the services grid entirely for a focused hero+pricing/comparison layout instead of reusing the generic block sequence with just a swapped CTA. Bigger change, needs a product call on which goals deserve a distinct shape.
- ⚪ The new hero/services variant logic lives in `LandingViewer.tsx` (render-time) — it doesn't yet feed back into `ai_content.layout_composition` itself (`ai.service.ts`, generation-time), so the AI's own block-sequence choice still doesn't know about `page_goal`/`design_style` the way the new render-time variants do.

### Missing basic features (⚪ product scope)
- No duplicate/clone-a-landing-page action.
- No analytics/page-views dashboard (only lead capture exists).

## Strategic roadmap (TPM deep-dive + CEO brainstorm, 2026-08-31)

A dedicated "technical PM" agent did a fresh deep-dive (not a bug audit — the Backlog above already covers that) into product/business leverage, then the CEO pushed back on sequencing before this went to Moshe. Full reasoning lives in that session's transcript; this is the durable summary so future work doesn't re-derive it.

**Two live money/trust bugs, greenlit by CEO, no product decision needed — do these first whenever backend work resumes:**
- 🔴 Free-tier page creation grants `+10` credits per page (`landing.controller.ts` ~line 494) with **zero** cost metering on creation itself (image/AI cost is only deducted on later regeneration) and `monthlyCreate: 0` for free plan means creation is uncapped. Net effect: an uncapped, scriptable credit-mint against real AI spend. Fix: zero out or cap the per-page grant — pure backend change, not user-visible, no policy question.
- 🔴 `activatePlan()` (`plan.service.ts`) always sets `plan_expires_at = now + 1 year` on any activation, including a mid-cycle upgrade — silently forfeits whatever time was left on the prior period. Every upgrade path is affected, not an edge case. Fix: extend from existing `plan_expires_at` when still active, don't blind-reset.
- 🔴 The draft-page banner (`LandingViewer.tsx` ~line 2694) claims "לא גלוי לציבור" but `GET /api/landing/:slug` is unauthenticated and serves full draft content (hero, contact info, WhatsApp CTA) to anyone with the link — only the lead-capture form is disabled. The banner text is simply false. One-line copy fix, fully independent of the product question below.

**Needs Moshe's decision before code:**
- How much a draft page should actually do for an anonymous visitor (today: everything except the lead form) — a scope/monetization call, separate from the banner-honesty fix above.
- Whether free-tier page *creation* should additionally get a hard monthly cap (separate from the credit-mint fix, which is pure math and ships regardless).
- Page renewal: `expires_at` is set on publish but never enforced anywhere (no cron, no emails, no renewal payment purpose) — the marketing page promises "חידוש שנתי 99₪" but nothing in the code implements it. Needs a decision on renewal price/grace-period policy before building.
- Plan shape: the free→paid gap (249₪/page vs 1,490₪/year) only pays off past ~6 pages, meaning the paid tiers are effectively reseller (freelancer/agency) products, not solo-business products — worth Moshe deciding whether to add a lower-friction entry (monthly option, trial) and whether marketing should say so explicitly.

**Other ranked ideas (not urgent, logged for later reference — see full list in session transcript if picked up again):** JSON-LD LocalBusiness schema + generated sitemap + canonical (near-free SEO, held pending the funnel work below since search isn't yet a proven channel); white-label Helmet title bug (agency perk silently overridden client-side); AI intake needs a richer wizard interview to produce specific (not generic-safe) copy — the real fix for "feels templated," not more layout variants; page-view/CTA-click tracking (blocks a real renewal conversation, since WhatsApp-CTA pages show 0 leads even when working); billing history in the dashboard; anonymous wizard funnel (defer until free-tier cost caps ship, to avoid inviting abuse). Explicitly deprioritized: A/B testing layout variants (traffic per page is too low to reach significance — build view tracking first, test in aggregate across all pages instead), full multi-language i18n (architecture is Hebrew/RTL/Israeli-payments throughout, not a locale flag).

## Payment enforcement & trust hardening (2026-08-31, part 7)

Moshe approved the full strategic roadmap above and additionally asked for a comprehensive payment-enforcement audit-and-fix across the whole project, plus decided drafts must not accept any visitor submissions. Ran 3 parallel worktree agents off `dev`; merged cleanly (one trivial conflict — two agents independently found and fixed the same white-label-title bug, kept the equivalent logic + added the SEO agent's canonical/robots tags). `tsc -b --noEmit` clean on the fully integrated tree, merged into `main`.

**Payment/credit enforcement (flagship task) — fixed:**
- Removed the unbounded free-tier credit mint (+10 credits per page creation, unmetered) entirely — no user-visible feature depended on it.
- Found and fixed a **second, worse** credit mint in the same code path: a stale-read-then-write on the AI-image batch charge could restore credits spent concurrently elsewhere.
- Proration fixed: upgrading/renewing now carries forward any remaining time on the existing `plan_expires_at` instead of blindly resetting to +1 year. Policy: always +1 year from whichever is later — existing expiry (if still future) or now. Documented in code; Dashboard now tells the customer this before payment.
- **Most serious find**: `/api/payments/return` didn't bind a SUMIT PaymentID to the specific payment row being settled — a real paid transaction's ID could be replayed against a second pending purchase to grant it for free. Fixed with an ownership check + `migrations/010_payments_idempotency.sql` (a partial unique index). **Run and confirmed successful by Moshe** — no uniqueness violation, meaning no double-grant ever actually happened; the payments data is clean.
- Fixed a read-then-act race on the payment-return handler that could double-grant on concurrent/duplicate returns (now claims the row atomically via a `processing` status first).
- Fixed: no refund when paid-for AI regeneration work failed (credits taken, nothing delivered, and a failed full-image-set regen could wipe existing images with an empty result).
- Fixed: several other read-then-write credit races (referral bonuses, credit-pack purchases) that could lose or duplicate grants under concurrency.
- Fixed: `regenerateText` trusted a client-supplied email for a money decision (same class of bug as the free-credit exploit fixed earlier today) — now derives owner from the page row.
- Added pre-spend transparency: full-page AI rewrite and full image-set regen (irreversible, credit-costing) now confirm cost + consequence before firing; the Wizard's AI-image option now states its cost up front instead of deducting silently.
- Draft pages: lead submission is now rejected server-side (was client-UI-only before), and the draft banner no longer lies about visibility — it now says what's actually true (visible to anyone with the link, submissions blocked until published).

**Found but deliberately NOT fixed — needs Moshe's decision:**
- Creation-time AI images cost 1 credit; regenerating the same set later costs 4 — a 4:1 pricing inconsistency against real fal.ai spend.
- Referral bonus (+5/+5) is itself a mint vector (self-referral with throwaway emails).
- `expires_at` still isn't enforced anywhere (ties into the renewal-system decision already logged above) — an expired page keeps serving AND frees up its plan slot.
- How much of a draft page anonymous visitors should see (banner is now honest and submissions are blocked; the "should everything else be visible" scope question is still open, same as logged above).
- A page that fails generation (`UNCLEAR_INPUT`) still burns a monthly-create slot for plan holders — a fix exists but adds a second race surface, flagged rather than shipped.

**SEO + quick wins — all shipped:** JSON-LD `LocalBusiness` structured data (published pages only, no fabricated fields), a real generated `/sitemap.xml` (was static, one URL), canonical URL + `robots` meta (noindex on drafts), the white-label title leak (see above), and hiding the AI's unfilled testimonials placeholder from real visitors instead of showing them the raw "add a real quote" instruction text.

**AI intake interview — shipped:** new optional wizard step (after the business-description step) that generates 3-4 short, business-specific follow-up questions via a cheap Haiku call (mock fallback when no API key), fully skippable, answers feed into the existing free-text channel into the generation prompt. Added a companion prompt rule (`NO_FABRICATION_RULE` itself untouched) telling the model to use a provided specific verbatim instead of falling back to vague language when one exists. New wizard step means the progress bar now shows 6 steps instead of 5 — worth a quick mobile-width visual check next time someone's in `Wizard.tsx`.

Still not pushed to GitHub (main is ahead locally) or deployed. Both migrations (009, 010) are confirmed run against production Supabase.

## Open dilemmas — decisions + research (2026-08-31, part 8)

Moshe made calls on the remaining open items from the strategic roadmap, and asked for research on the rest. Two direct fixes shipped, one repricing agent shipped code, three research briefs delivered (no code) — full findings live in that session's transcript, this is the durable summary.

**Shipped:**
- Draft pages are now 404 for anyone but the owner/admin (`GET /api/landing/:slug`), and the OG-preview shell also refuses to leak draft content into link previews. Previously: fully visible to anyone with the link, only the lead form was blocked.
- Free-tier accounts now have a real monthly page-creation cap (5/month) — closes the abuse surface that survived the credit-mint fix (uncapped creation was still possible, just no longer profitable). Fixed a related bug: the cap function only ever applied to an *active paid* plan, so setting a free-tier number alone would have done nothing; free (and any lapsed paid plan) now correctly falls back to the free tier's own cap.
- **Credit repricing** (new `src/config/credits.ts` / `client/src/config/credits.ts`): costs now track real relative cost — text-section edit 1, full-page text rewrite 6, single image 2, full image set 8, create-time AI images 4 (a deliberate acquisition discount vs. the true 8, documented as the one intentional deviation). Starting grant raised 10→24 (= 1 full image regen + 2 full text rewrites + a small bonus, per Moshe's formula). **New migration `011_credit_repricing.sql` needs to run in Supabase, same as 009/010.** Flagged for Moshe: paid-plan `monthlyCredits` (freelancer 30, agency 150) weren't changed, but now buy ~4x less than before under the new prices — worth revisiting alongside the pricing-tier decision below.

**Renewal system — recommendations delivered, not yet built:**
- Retention window: **12 months from freeze, then hard-delete**, recommended after actually measuring the data footprint — a page is ~10-30KB of text plus a handful of ~10KB images, storage cost is negligible either way; the real driver is data-hygiene (Israeli privacy law), not bytes. **Prerequisite found**: images are external URLs (fal.ai/Unsplash) or container-local disk (`public/uploads/`, not a persistent volume per the `Dockerfile`) — a 12-month restore promise needs images moved to durable storage (Supabase Storage) first, or restored pages will have broken images. This is itself a live bug today (uploads likely don't survive a redeploy).
- SUMIT standing-order (הוראת קבע) auto-renewal: confirmed feasible via SUMIT's own docs (create/update/cancel API, recurring hosted-payment-page params, card vaulting) — same hosted-redirect architecture Pagey already uses, no new payment integration needed. Not fully verified field-by-field (public docs incomplete/gated). 4 things to check in the SUMIT merchant dashboard before building: whether recurring is enabled/priced on Pagey's plan, the actual recurring-endpoint field docs, how Pagey learns a renewal succeeded/failed (webhook vs. poll), and whether each auto-charge issues its own tax invoice. Israeli consumer-recurring-billing compliance (עסקה מתמשכת, cardholder cancellation rights) flagged as needing a lawyer/accountant sign-off before launch, not a dev call. **Recommendation: ship manual renewal first regardless** — it's smaller, required as the auto-renew fallback anyway, and doesn't block on SUMIT/legal answers.

**Pricing strategy — 4 proposals delivered, decision pending:**
Researched against real comps (Duda, 10Web, Unicorn Platform, Durable) and the Israeli market (freelancer-built landing pages run ₪1,200-4,000 — that's Pagey's real competitor, not Wix). Grounded in actual cost-to-serve: free-tier page ≈₪0.60 COGS (99.8% margin), Freelancer ≈88% margin, Agency ≈65% margin at full 200-creation utilization (the one loose number — no competitor meters that generously). Four structural proposals ranked, recommended pick is **"Pros Only"**: commit to positioning paid tiers explicitly as freelancer/agency reseller products (drop the pretense of solo-owner subscriptions), keep pay-per-page as the permanent honest solo-owner option, add monthly billing, unbundle white-label as its own priced step (Duda's model), and use "generate free, pay to publish" as the trial mechanism. Three changes recommended regardless of which proposal is picked: add monthly billing (biggest conversion blocker, cheapest fix), raise renewal from 99₪ to 129-149₪ (still far below market, ~₪0 cost to serve), cut Agency's 200 creations/month to ~100 (the one real margin leak). Full 4-proposal comparison with pros/cons per side in session transcript.

**Referral/sharing incentive research — 5 proposals delivered, decision pending:**
Found the referral system already exists and is already surfaced well in the UI (`ReferralCard.tsx` on the Dashboard, WhatsApp-native share) — this is a fix/extend task, not a build-from-zero. Confirmed the abuse vector already flagged in the payment audit (self-referral via throwaway magic-link signups nets +5/+5 credits with zero real usage required). Top recommendation, in order: (1) move the reward trigger from signup to a real usage milestone (first publish/payment) — prerequisite for everything else, closes the gaming hole; (2) split reward by plan — free-tier referrers get a ₪ discount (credits are worthless to them, they have no plan to spend credits in), paid-tier referrers keep credits; (3) attribute the existing "Made with Pagey" badge with the owner's referral code (currently links to `/` with zero tracking) and reward free-tier customers for keeping it visible — the only proposal that grows Pagey passively off existing WhatsApp traffic; (4) fill the marketing page's empty customer-showcase section as a non-monetary status incentive; (5) a milestone-based "founding customer" perk track for power-referrers, lowest priority.

Still not deployed (migrations 009/010 confirmed run against production; 011 still needs to run before this round's credit prices take effect).

## Pricing overhaul: subscriptions replaced with page bundles (2026-09-01, part 9)

Moshe made the call: single page stays 249₪ one-time (deliberate market differentiation), but the yearly freelancer/agency SUBSCRIPTIONS are gone entirely, replaced with one-time, non-expiring page bundles: **חבילת 5 דפים** (₪930, ₪186/page, ~25% off) and **חבילת 10 דפים** (₪1,250, exactly half price) + permanent white-label as the 10-bundle's bonus. Built end-to-end (backend + both public/dashboard UI) in one dedicated pass, merged clean, `tsc` clean.

**Model**: `user_profiles.page_credits` — a page-publish balance, +N on any purchase (single page = +1, same mechanism), -1 per publish, never expires, no "active plan" concept. `config/plans.ts` → `config/billing.ts`, `services/plan.service.ts` → `services/billing.service.ts` (renamed, since "plan" is exactly the concept removed). All the hard-won payment idempotency/replay protections from part 7 (SUMIT-PaymentID binding, atomic row-claim, CAS on credit writes) were verified preserved, not just carried over by copy-paste.

**Judgment calls made (all documented in code comments too):**
- Monthly page-*creation* cap (drafts, separate from publish balance): free tier's 5/month untouched; anyone who's ever bought page credits gets 60/month (a scripted-abuse backstop, not a real limit — paid accounts are much lower risk, but "unmetered" was exactly the hole closed for free tier a few hours earlier).
- AI credit top-up per bundle: 10 credits/page bought (5-bundle→50, 10-bundle→100), derived directly from the already-shipped `credits.ts` unit costs (CREATE_IMAGE_SET + TEXT_FULL_PAGE) — a single 249₪ page still gets 0 bonus credits, deliberately, so the untouched single-page price doesn't get silently re-priced by a side door.
- White-label: was derived live from an active subscription (lapsed with it); now a durable `white_label` boolean, set once on a 10-bundle purchase, never revoked.
- **Grandfathering existing active subscribers** (`migrations/012_page_bundles.sql`): active freelancer → +10 page credits; active agency → +40 page credits + permanent white-label. Deliberately the FULL old `maxActivePages` number, not a pro-rated remainder — generous on purpose, tiny population, "err toward the customer" (same philosophy as the earlier proration fix). `plan`/`plan_expires_at` columns kept (not dropped) as the paper trail for what was converted. Migration is idempotent (guarded on `page_credits_total = 0`) and ends with a PostgREST schema-cache reload (the exact failure mode from migration 009 back in part 4/5).
- A payment already in flight for the old `purpose:'plan'` at deploy time is still honored on identical grandfather terms (`grantLegacyPlan()`), so a real charge mid-transition still delivers value.

**Before deploy**: run `migrations/012_page_bundles.sql` in Supabase (same as 009/010/011 — all four are now pending). Run 011 first if not already done (part 8) — 012 depends on the same `credits.ts`-derived numbers being live.

**Explicitly out of scope for this round** (queued next): the renewal-lifecycle build (reminders, grace period, freeze, 12-month retention/restore) — Moshe approved the manual-renewal path (no SUMIT auto-renew for now) and the 12-month retention recommendation from part 8, not yet built. The image-persistence prerequisite flagged in part 8 (uploads on container-local disk, not a durable volume) still needs fixing before any restore promise is real.

## Renewal lifecycle: reminders, grace, freeze, retention, hard-delete (2026-09-02, part 10)

Closes the gap flagged in part 8/9: `expires_at` was already being stamped on every published page (+1 year) but nothing ever read it — no reminder, no consequence, no way to pay for another year, while the marketing page has been promising "חידוש שנתי — 99 ₪ בלבד" the whole time. Built end-to-end in one dedicated pass (backend + dashboard/viewer UI), merged clean, `tsc` clean both sides.

**Lifecycle**: T-30d/T-7d/T-0 reminder emails (page stays live) → 7-day grace period after expiry (page stays live) → **freeze** (`status:'frozen'`, page taken offline to the public, reuses the exact draft-lockdown pattern) → up to 12 months frozen, restorable any time for ₪99 flat (unchanged price, manual only — no SUMIT standing-order auto-renewal, explicitly out of scope) → **hard delete** (page + its `leads` rows) after 12 months frozen with no renewal. A plain `setInterval` sweep in `src/index.ts` runs every 6 hours (day-granular lifecycle, so hourly is wasted cost; a `node-cron` dependency wasn't needed).

**Frozen-page UX (a judgment call, not directly specified)**: the owner/admin still sees the full page; a stranger gets **410 Gone with a short, friendly Hebrew message** (not a bare 404) — reversible and honest to search engines. The pre-auth OG-preview path (`og.controller.ts`, hit by link-preview bots that can't be told owner from stranger) mirrors `draft` exactly: a generic shell, no exception. A lapsed paid page is a customer's asset, not a work-in-progress secret, so the two layers deliberately differ.

**Payment integrity preserved and extended**: new SUMIT purpose `'renew'` (₪99) added alongside `publish`/`credits`/`bundle`. `grantRenewal` re-checks ownership *and* renewability at grant time (not just at `startPayment`, since the admin force-activate tool reaches the grant directly), and its write is a compare-and-swap on both `status` and `renewal_count` — a double-fire (double-click, or a race with force-activate) can add at most one year off one charge, `false` proves nothing was written, safely retryable. `page_credits` is deliberately never touched by a renewal (99₪ flat fee, not a page-credit purchase) — and the reverse hole was closed too: a frozen page can no longer be "published" via the 249₪ flow or a spent page credit, both now redirect to the 99₪ renewal.

**New expiry = `max(now, current expires_at) + 1 year`** — renewing early (say, off the T-30 email) extends from the *old* expiry so the customer doesn't lose the days still on the clock; renewing a frozen page extends from *now* (generous, matches the "err toward the customer" precedent from parts 8/9).

**Image storage durability (the part-8/9 prerequisite) — fixed going forward**: Supabase Storage was not wired up at all before this round. New `src/services/storage.service.ts` uploads to a public bucket `page-assets` (lazily/idempotently created on first upload, using the existing service-role credentials) and `image.service.ts` now writes there instead of `public/uploads/` on container-local disk. **Per Moshe's explicit instruction, existing/current test uploads were NOT migrated** — only new uploads are fixed. Bucket auto-creation could not be verified end-to-end (no outbound network from the dev shell) — if it doesn't self-create on first real upload, the manual fallback is: Supabase dashboard → Storage → New bucket → name `page-assets`, Public checked, 10MB limit, MIME types `image/webp, image/png, image/jpeg`.

**Before deploy**: run `migrations/013_renewal_lifecycle.sql` in Supabase (adds `frozen_at`, three reminder-sent timestamps, `renewed_at`, `renewal_count`, two indexes — all additive/idempotent, no data changes) **before** deploying the code, since the sweep writes those columns ~30s after boot. Migrations 011 and 012 from parts 8/9 should already be run first if they weren't yet.

**Not done, on purpose**: `ON DELETE CASCADE` on the `leads`→`landing_pages` FK — would make the dashboard's one-click page delete silently destroy lead history as a side effect. The hard-delete sweep instead deletes a frozen page's `leads` rows explicitly, first, and treats a failed leads-delete as a hard stop (page stays frozen, retried next sweep) rather than risking an orphan.

## White-label add-on + bundle repricing (2026-09-02, part 11)

Closed the two pricing risks flagged right after part 9 shipped (5-bundle economically dominated by the 10-bundle; permanent white-label under-priced vs. recurring competitor equivalents like Duda's ~₪490/month). Decided together with Moshe, built the same session, merged clean, `tsc` clean both sides.

**New prices**: bundle5 930₪→**990₪** (198₪/page, ~20% off), bundle10 1,250₪→**1,490₪** (149₪/page, ~40% off, still includes permanent white-label). **New standalone product**: white-label add-on, **350₪**, permanent, zero pages/zero AI credits, buyable by *any* account at any time — not gated behind owning a bundle (simpler, and its own revenue line for existing single-page/5-bundle customers).

Why this shape: a customer who wants both fewer pages and white-label now pays 990+350=1,340₪ for 5 pages vs 1,490₪ for 10 — a real, coherent choice instead of the 5-bundle being strictly worse. Marketing FAQ copy (`MarketingLanding.tsx`) updated to match.

**No new backend machinery needed** — this is the cleanest possible proof the part-9 architecture was built right: `BUNDLES`/`grantBundle`/`payment.controller.ts`'s `'bundle'` purpose were already fully generic over the catalog, and `grantPageCredits` already tolerated a whiteLabel-only, zero-page grant (`pages<=0 && aiCredits<=0 && !whiteLabel` guard). The only code risk was `bundlePerPagePrice`/`bundleSavingPercent` dividing by zero for a 0-page product — guarded.

No migration needed (`white_label` column already exists from 012).

## Coupon/discount-code system + admin panel password (2026-09-06, part 12)

Two requests from Moshe, built together since they touch the same admin surface: (1) a discount-code system, manageable from the admin dashboard, and (2) an extra password gate in front of `/admin` — built with the payment-integrity discipline established in parts 7/9/10 (this is the first feature that changes a real ₪ charge amount, so it had to match, not shortcut, that discipline). Merged, `tsc` clean both sides.

**Coupons**: new `coupons` + `coupon_redemptions` tables (`migrations/014_coupons.sql`), plus `payments.coupon_id`/`discount_amount` for accounting. A coupon only ever changes the ₪ amount of a payment — it never decides what's granted, so a broken coupon can undercharge but can never mint page credits, AI credits or white-label. Percent or fixed discount, optional purpose restriction, optional global cap, optional per-user cap (defaults to 1), optional expiry, admin on/off toggle. Floor of ₪1 on any charge (SUMIT can't take ₪0, and a ₪0 "payment" would never come back verified).

**Redemption counted at checkout-open, not at payment-verified** — deliberate, and flagged loudly in both the migration and the code: counting only on `paid` would let every concurrent checkout read the same stale count, so a tightly-limited coupon's cap wouldn't actually be atomic. Claiming the use via compare-and-swap the moment checkout opens is the one real atomic point available; the accepted cost is that an abandoned checkout still burns one use (released automatically if the checkout never actually opened — DB insert or SUMIT redirect failure). New `POST /api/payments/validate-coupon` (read-only, no CAS) lets the client preview a discounted price before committing; `startPayment` re-validates everything from scratch and never trusts that preview.

**Admin CRUD**: `GET/POST /api/admin/coupons`, `PATCH /api/admin/coupons/:id` (toggle active, edit rules — code and `redemptions_count` are not editable; no DELETE, `active:false` is the "delete" since real payments reference a coupon). Coupon input added to the bundle-purchase modal, the credits modal, and the paid-publish modal (`Dashboard.tsx`/`LandingViewer.tsx`) — **not** the one-click renewal button, which has no checkout modal to put an input in; renewal coupons work on the backend today, just have no UI yet.

**Admin panel password**: a shared-secret second factor (`ADMIN_PANEL_PASSWORD` env var) in front of the *entire* `/api/admin/*` router, mounted before `requireAuth`/`requireAdmin` (a synchronous compare turns away an unauthorized caller before any Supabase round-trip runs) — additive, not a replacement for the existing real login + `is_admin` check. Fails closed: an unset env var rejects every admin request with a loud server-side warning, never a silent bypass. Constant-time compare against timing attacks. Client shows a password prompt before rendering the dashboard, stores the value in `sessionStorage` only (dies with the tab), and clears it automatically on a wrong-password rejection.

**Before deploy**: run `migrations/014_coupons.sql` in Supabase, and set `ADMIN_PANEL_PASSWORD` in the production environment (the admin panel goes dark — by design — without it).

## Israel legal/regulatory briefing (2026-09-06, part 12)

Moshe asked for a "digital marketing lawyer" pass over what legal terms/policies Pagey needs. Dispatched as a research briefing (informational only, explicitly not a substitute for a real Israeli lawyer) rather than code — no terms were drafted or published, this is findings for Moshe to act on. Full report given to Moshe directly in-conversation; summary here for the record:

- **Privacy Policy**: medium-high urgency, cheap to fix. Israel's Amendment 13 (Aug 2025) gave the Privacy Protection Authority real enforcement teeth. Pagey almost certainly doesn't hit the database-registration or DPO thresholds (both need >10,000-record scale), but operating with *zero* privacy policy while processing payments and third-party (visitor) lead data is an avoidable, live gap. The existing 12-month hard-delete retention policy (part 10) is actually a compliance asset here — needs to be disclosed, not hidden.
- **Terms of Service**: medium urgency. Pagey's one-time-purchase + manual-renewal pricing model (deliberately not an auto-charging subscription) likely avoids the heavier Israeli "ongoing transaction" consumer-protection regime — a good reason to never quietly switch to SUMIT auto-renewal without redoing this analysis. Open question worth a real lawyer's answer: whether the 14-day cooling-off/refund right applies to an instantly-delivered ₪249 generated page.
- **Accessibility (נגישות) — the sleeper issue**: Pagey's own site may currently qualify for a small-business turnover exemption, but the bigger exposure is that *Pagey's customers* are the ones legally on the hook for their own generated page's accessibility, and Pagey isn't obviously protected from reputational/contractual fallout if a customer gets sued over an inaccessible AI-generated page. Recommended a technical audit of whether the page generator hits baseline WCAG hygiene (alt text, form labels, contrast, heading structure) independent of any legal drafting.
- **Cookies**: no binding consent-banner requirement in Israel today, low urgency since Pagey runs no analytics yet — becomes relevant the moment analytics is added.
- **Refund/cancellation disclosure**: medium urgency, cheap fix — checkout currently discloses nothing either way, which is exactly the ambiguity that favors the customer in a SUMIT chargeback dispute.
- **Other flagged risks**: AI-generated images likely aren't copyrightable (human-authorship requirement), so neither Pagey nor customers can assume exclusive ownership; AI-written page copy carries a defamation/false-claim exposure if a business doesn't review it before publish (ToS should require customer approval before going live, and a page-review step should exist in the product if it doesn't already).

**Punch list given to Moshe**: (1) ship a Privacy Policy, (2) ship Terms of Service covering pricing/renewal/refund/AI-content disclaimers, (3) a technical accessibility pass on page-generation templates, (4) a cookie disclosure ready before analytics is added. Flagged three items specifically worth a paid lawyer consult rather than relying on this research: the privacy policy's legal-basis/breach language, the accessibility platform-liability question, and the refund/cooling-off classification of an instantly-delivered digital page.

## Legal pages: real Terms/Privacy/Accessibility text + no-refund policy with required acknowledgment (2026-09-06, part 13)

Moshe's follow-up to part 12's legal briefing: draft actual legal text (not just a punch list) for Terms of Service and an Accessibility Statement, applied both to Pagey's own site and to every customer-generated page, plus a definitive answer on whether a full no-refund/no-cancellation policy is legally supportable given the checkout flow (full preview before one deliberate one-time payment). Dispatched to a dedicated legal-research subagent; reviewed the actual legal reasoning and the wiring myself before merging (same discipline as every prior round — I don't trust an agent's self-report, I verify the diff).

**The refund/cancellation answer**: yes, defensible — grounded in חוק הגנת הצרכן s.14ג(ד)(3), which excludes "מידע כהגדרתו בחוק המחשבים" (information as defined in the Computers Law) from the 14-day cancellation right *unconditionally* — unlike the neighboring recorded-goods exception, there's no unopened-packaging condition to fail here. This is the load-bearing ground; a generated landing page is exactly this kind of digital information good. (Secondary, weaker ground kept in reserve: B2B buyers aren't "צרכן" under s.1 at all — not relied on alone since not every customer is a registered business.) Deliberately did **not** rely on the "service already fully performed" exception (s.14ג(ג)(2)) — its 2-day-advance-notice proviso can't be satisfied for something delivered instantly. Residual exposure is capped by s.14ה(ב)'s cancellation-fee ceiling (lower of 5% or ₪100) in case a court doesn't accept the digital-information exclusion. Critically, the law requires an **affirmative, required** acknowledgment checkbox for this exclusion to hold up as fair (not a "תנאי מקפח" under חוק החוזים האחידים) if it's just buried in a ToS paragraph nobody reads — so this is now enforced at every checkout, not just written into a document.

**What shipped**: `client/src/legal/refundPolicy.ts` carries the full legal reasoning as a comment plus the actual disclosure strings; `RefundAck.tsx` is a shared checkbox component (`variant="publish"` for the page-publish checkout, `variant="purchase"` for bundle/credits purchases) rendered — and its checked state genuinely required, not decorative — in `LandingViewer.tsx`'s publish flow and both purchase modals in `Dashboard.tsx`. Verified this by reading the actual disabled-button and early-return guards, not just the component existing: `handleBuyBundle`/`handleBuyCredits`/the publish handler all bail out if the box isn't checked, and the buy/publish buttons are visually disabled too. New `/privacy`, `/terms`, `/accessibility` pages (Hebrew, RTL) linked from the marketing site, login, and every generated page's new `PageLegalFooter` (collapsed by default, styled to match that page's own accent color, populated from the business's own contact details).

**Placeholders Moshe needs to fill before go-live** (flagged, not guessed at): a real `privacy@pagey.co.il` / `support@pagey.co.il` contact address (neither currently exists anywhere in the codebase), a named accessibility coordinator (a role placeholder is in there now — Israeli practice expects a real name), Pagey's registered legal entity name + ח.פ./ע.מ. number, and confirmation of which turnover tier the accessibility-exemption paragraph should claim.

**Worth a real lawyer's review before this is bulletproof** (flagged by the research, not resolved by it): the refund-exclusion clause's ultimate enforceability if ever tested in court despite the required checkbox; the privacy policy's data-retention/legal-basis language (interacts with the 12-month hard-delete policy from part 10); the AI-authorship IP clause (AI-generated images/copy likely aren't independently copyrightable — human-authorship requirement — so neither Pagey nor the customer can assume exclusive ownership; the ToS says this but a lawyer should confirm the phrasing).

`tsc` clean on both backend and client. Merged `feat/legal-pages` into `dev` with **zero conflicts**.

## Dashboard visual redesign: from "AI-slop SaaS" to a restrained B2B look (2026-09-06, part 13)

Moshe's own words: the Dashboard looked "ממש עיצוב ילדותי שנוצר באמצעות AI" (really childish, AI-generated-looking) and he wanted "יותר רציני ומגניב" (more serious and cool). Dispatched in parallel with the legal-pages agent above (different files, safe to run concurrently) to a dedicated design-focused subagent, with an explicit brief to look like Linear/Stripe/Vercel rather than a typical AI-generated SaaS template.

**What changed**: pulled out the generic "AI-slop" tells — `rounded-3xl` everywhere, heavy emoji used as UI chrome (not just content), bouncy spring-physics Framer Motion animations, an undisciplined multi-color palette, colored/glowing shadows — and replaced them with a neutral slate palette, one sparingly-used brand accent (`#2E63F6`), a consistent smaller radius scale (`rounded-xl`/`rounded-lg`/`rounded-md`), a single shared 200ms fade-and-rise transition everywhere instead of staggered springs, `tabular-nums` on every numeric/currency figure, and denser, more "data-like" styling for tables and billing numbers. Touched `Dashboard.tsx` plus `WalletBadge.tsx`, `ReferralCard.tsx`, `SetPasswordCard.tsx`, `CouponField.tsx`, `LeadsTable.tsx`.

**Merge conflict with the legal-pages branch, resolved by hand**: both branches touched `Dashboard.tsx` for unrelated reasons (legal added the `RefundAck`/`bundleAck`/`creditsAck` functional gating; the redesign restyled the same JSX). Resolved all 5 conflict regions by combining both intents region-by-region — the redesign's new classNames/structure kept, the legal branch's disabled-button conditions/reset calls/`<RefundAck>` insertions preserved. **Caught and fixed one real gap while reviewing the resolved file post-merge**: the bundle5/bundle10 buy button had lost its `!bundleAck` disabled condition in the reconciliation (the whitelabel_addon button next to it kept its own) — `handleBuyBundle()` already no-ops without the checkbox so no purchase could actually slip through, but the button looked clickable, which is confusing UX. Fixed in a follow-up commit before merging to `main`.

**Honest verification caveat**: `device_bash` runs a Linux VM against a `client/node_modules` installed for darwin-arm64, so `vite build`/`vite dev` can't run there — no visual/browser check of the redesign was possible from this session. Verification here was `tsc --noEmit` (clean, both branches and the merged state) plus a careful manual read of the diff and the merge resolution, not a rendered screenshot. **Moshe should open the Dashboard himself and confirm it actually looks right** before considering this final — that's the one thing I could not check.

**Judgment calls the design agent made that Moshe may want to revisit**: some playful copy was tightened to more factual/neutral phrasing; the Lando mascot was kept but shrunk rather than removed; the WhatsApp button lost its solid-green fill in favor of the new restrained palette. None of these are functional changes — easy to revert individually if Moshe prefers the original on any of them.

`tsc` clean on both backend and client, both before and after the merge conflict resolution. Merged `feat/dashboard-redesign` into `dev`, conflict resolved, then `dev` merged into `main`. Both worktrees (`.worktrees/legal`, `.worktrees/dashboard-redesign`) and branches removed after merge. Still not pushed to GitHub — `main` is now several commits ahead of `origin/main` (Moshe needs to run `git push origin main` himself; `device_bash` has no GitHub credentials). Migration 014 (part 12, coupons) still needs to run in Supabase and `ADMIN_PANEL_PASSWORD` still needs to be set in production — neither is new to this round, both still outstanding.

## Bug fix: WhatsApp/link-preview showed Pagey's own marketing copy, not the page's (2026-09-06, part 14)

Moshe reported that sharing a customer page's link on WhatsApp attached a caption for "our system" rather than the page itself. Root cause, confirmed by direct reproduction rather than guesswork: `client/index.html` (the built shell) carries Pagey's own generic marketing `og:title`/`og:description`/`og:image`/`twitter:*` tags for when the homepage is shared. `og.controller.ts`'s `servePageWithOgTags` (the route behind `/p/:slug`) only ever *appended* that page's own OG tags right before `</head>` — it never removed the generic ones already in the shell, so the served HTML ended up with two of each tag. Most link-preview crawlers, WhatsApp's included, use the *first* matching tag when a property repeats, so the generic Pagey caption always won, silently, on every shared page. Fixed by stripping the generic tags from the shell before injecting the page's real title/description/image/URL, so exactly one of each survives. Also added `og:url` (previously only present on the now-stripped generic tag) so shared links carry the correct canonical URL instead of none. Verified by direct reproduction against the real `client/index.html`, not just review. `tsc` clean. Built and merged directly (small, isolated, well-understood fix — no subagent needed).

**Separately, re: the personal-branding (white-label) purchase option not showing** — the code is correct and has been since part 11 (`/api/users/plan` returns the `whitelabel_addon` catalog entry, `Dashboard.tsx` renders its purchase card whenever the account isn't already white-labeled). The far more likely explanation: none of this session's work — the coupon system, the legal pages, the dashboard redesign, or any of parts 9–14 — has been pushed to GitHub or deployed yet, so `pagey.co.il` is still running old code. Confirm by pushing and deploying first before treating this as a separate bug.

## Bug fixes: sideways-uploaded photos + donation-page CTA defaulting to WhatsApp (2026-09-06, part 15)

Moshe found both bugs live while building a real association (עמותה) page — donation goal, own uploaded photos, own donation link. Both root-caused by direct code inspection (no guessing) and fixed directly, no subagent needed (small, well-isolated, well-understood).

**Sideways photos**: `image.service.ts`'s `processAndSave()` — the one shared function every uploaded logo and photo goes through — ran `sharp(buffer).resize(...).webp(...)` with no `.rotate()` call. Sharp does not auto-orient pixels by the source file's EXIF Orientation tag unless `.rotate()` is called explicitly, and its WebP output strips EXIF metadata by default. So a portrait phone photo (landscape sensor data + an EXIF tag saying "rotate 90°") went in looking correct and came out as a sideways WebP with no metadata left for the browser to correct it with — this is *the* classic cause of "my photo is sideways" bugs industry-wide. Fixed by adding `.rotate()` (no arguments — auto-orient from EXIF, then clear the tag) before `.resize()`, so pixels are corrected once, physically, up front; every downstream consumer (the live page, the OG-tag preview image, thumbnails) inherits the fix automatically, with no per-consumer workaround needed. **Does not retroactively fix already-uploaded sideways images** — those were re-encoded without the orientation tag already baked in wrong; they need to be re-uploaded. Could not run a live pixel-level test of this from this session (the same darwin-arm64/Linux-VM `node_modules` architecture mismatch that blocks `vite` also blocks `sharp`'s native binding here) — the fix follows `sharp`'s standard, long-documented `.rotate()` auto-orient behavior, but Moshe should verify by uploading a real portrait phone photo on his own machine.

**Moshe's broader ask — a manual rotate control in the page editor** — flagged for a product decision rather than built now: the EXIF fix above should silently resolve the overwhelming majority of "sideways image" cases at the source, which makes a manual per-image rotate button a safety net for the rare remaining case (e.g. a source file with EXIF already stripped by some other app) rather than an urgent need. It's also a real feature, not a one-line fix — needs editor UI, a rotate action, and a backend re-encode step. Left for Moshe to prioritize against everything else, now that the root cause is closed.

**Donation-page CTA silently pointing to WhatsApp**: `Wizard.tsx`'s `FormState.cta_type` is hardcoded to `'whatsapp'` at form initialization, and nothing ever changed it based on the chosen page goal. The donation/direct_sale external-link input field *does* show correctly (that's the part 6 fix), and *is* wired correctly once `cta_type==='link'` — but nothing set `cta_type` to `'link'` automatically, so unless the user separately noticed step 4's four-button CTA-target selector and manually clicked "קישור חיצוני", the page's one real action button silently kept opening WhatsApp while the donation link sat there unused. This is an easy trap: filling in "קישור לדף תרומה" reasonably feels like it should be enough. Fixed by tracking whether the user has manually touched the CTA-type selector (`ctaTypeTouchedRef`) and, whenever the page goal changes and the selector hasn't been manually touched, auto-defaulting `cta_type` to `'link'` for donation/direct_sale and back to `'whatsapp'` for goals that don't imply an external link — so the common, unattended path now produces a correctly-wired page, while a deliberate manual choice on step 4 is never overridden. `tsc` clean both sides for both fixes.

## Comprehensive audit round: design, security, UX, business + generated-page deep-dive (2026-09-06, part 16)

Moshe's ask: with the product now feeling solid, run a full audit from every angle using dedicated subagents (design, security, UX, business) plus a deep, thorough dive specifically on upgrading the generated landing page product itself. Ran 5 parallel read-only research/audit agents, then reviewed all 5 reports myself and dispatched 4 parallel build agents (in isolated worktrees off `dev`) to implement the clearly-safe, well-scoped findings — reviewing every resulting diff personally (not just the agents' self-reports) before merging each into `dev`, then `dev` into `main`. `tsc` clean at every merge step, both sides.

### What shipped (16 fixes across 4 build clusters)

**Trust & security** (`fix/trust-fixes`): removed two lines of stale dev-testing copy ("test environment, no real charge") that were live on real checkout screens (`LandingViewer.tsx`, `Dashboard.tsx`) — a genuine trust/legal liability, since customers were told they wouldn't be charged when they would be. Persisted the refund/no-refund legal acknowledgment server-side for the first time (`migrations/015_refund_ack.sql`, `payments.refund_ack`/`refund_ack_at`) — until now the required checkbox from part 13 lived only in React state and was never sent to or stored by the backend, so there was no server-side proof for a chargeback dispute that a specific customer saw and checked it for a specific payment; `startPayment` now rejects with 400 if the client omits it. Removed a hardcoded, unverifiable "hundreds of satisfied customers" fallback string that violated this codebase's own `NO_FABRICATION_RULE`. Fixed CORS to fail closed (not open) when `CORS_ORIGIN` is unset in production. Added the same atomic claim-before-grant pattern used elsewhere to the two admin payment-recovery functions, closing a theoretical double-grant race. Rate-limited two previously-unlimited public routes (`GET /p/:slug`, `GET /api/landing/:slug`).

**Generated-page quality** (`fix/page-quality`): the single biggest concrete cause of "two Pagey pages read identically" — roughly a dozen section headings (services/benefits/process/testimonials/FAQ) were hardcoded literal Hebrew strings, not AI-generated, unlike the hero and about sections. Now AI-generated per business (`ai.service.ts`'s Call A/B schemas extended, `LandingViewer.tsx` renderers updated), with the old hardcoded strings kept as a fallback for pages generated before this change. Removed `comparison_table` from the set of blocks the AI can select — its 3 rows and "vs. unnamed competitors" column were hardcoded, unverifiable claims, another `NO_FABRICATION_RULE` violation; the renderer is left in code but unreachable until it's rebuilt as genuinely personalized. Added optional real-testimonial-quote fields to the Wizard's "include testimonials" checkbox — previously checking that box always produced an invisible placeholder until the owner edited it in later.

**Design consistency** (`fix/design-polish`): restyled the legal pages' card container off `rounded-3xl` + a colored glow shadow (shipped the same day as the Dashboard redesign, but not part of it) to match the new restrained language. Wired the existing `textOnColor()` contrast helper into 3 buttons on customer-generated pages that were hardcoding white text on the business's own chosen brand color — a real accessibility bug for anyone who picked a pale/light color. Swapped `Wizard.tsx`'s stray Tailwind `indigo-500`/`indigo-600` classes for the actual brand blue (`#2E63F6`) — the wizard was visibly a different, more purple blue than every other screen. Added a "copy link" / "see your leads" nudge to the publish-success modal, which previously just said "great!" and dismissed. Bumped several 32px icon-only tap targets (mobile hamburger, modal close buttons) to 40px.

**Retention & business** (`fix/retention-fixes`): closed a real, already-flagged-but-unfixed referral abuse loop — both sides of a referral used to get +5 AI credits at signup with zero usage requirement, enabling a burner-email self-referral mint; the bonus now fires on the referee's first published page instead, via a new CAS-protected `referral.service.ts` (same idempotent-grant discipline as every other credit grant in this codebase). Added two mid-freeze renewal reminder emails (6-month, 11-month "last chance") — previously a page got exactly one "frozen" email and then total silence for up to 12 months before permanent hard-delete of the page and its leads. Added a second, low-effort entry point for the ₪350 white-label add-on (a small card in the Dashboard's Settings tab) — previously it was only reachable from inside the bundle-purchase modal, which a customer with an adequate page balance had no reason to ever open.

### What was deliberately NOT auto-built — flagged for Moshe

Several findings across all 5 audits were bigger product-shape decisions, not mechanical fixes, and were left for Moshe rather than built: adding address + business-hours fields to the Wizard and rendering a map/hours block (the single highest-leverage gap the page-quality deep-dive found, but it touches DB schema, the AI prompt shape, Wizard step count, and a new render block — a dedicated round of its own, same as how part 3's hero/services variant work was scoped); giving copy *tone* (not just color/layout) genuine per-vibe differentiation (luxury vs. playful vs. corporate currently read identically at the sentence level — a copywriting-craft decision); extending real render-time variant logic to the `about`, `testimonials`, and `process_steps` sections the way hero/services already got in part 3 (the pattern is proven, but doing all three well is a sized pass worth its own round); upgrading hero-image generation off Flux's fast/low-fidelity `schnell` tier (real quality lift, but changes per-image cost — flagged rather than silently changed); shipping basic page-view/CTA-click analytics (the audits' own top business-impact item — both a competitive table-stakes gap and the acknowledged internal blocker to ever having a credible renewal-value conversation, but a real feature, not a fix); adding a custom-domain option (same category); a manual per-image rotate control in the editor (Moshe's own idea from part 15, explicitly deferred by him — "נשמור את זה להמשך"); and running `npm audit fix` for two backend High-severity CVEs (`sharp`, `multer` — both process untrusted uploaded images/files) plus one in `react-router-dom` — flagged rather than applied blind, since `sharp`'s fix is a breaking major-version bump and this sandbox cannot actually run the app to verify a native-binding change (the same architecture limitation noted in part 15) — Moshe should run this on his own machine where he can test it.

### Honesty about verification limits

All 4 build clusters were verified with `tsc --noEmit` (clean, every merge) and a personal line-by-line review of each diff — not just trusting the agents' self-reports, per this project's standing discipline. None of it was visually/browser-verified (the same pre-existing `vite`/native-binding architecture limitation noted in parts 13 and 15 applies here too). Migrations 015, 016, and 017 (all additive, all `IF NOT EXISTS`) still need to be run in Supabase before any of this reaches production, on top of the still-outstanding 009-014 from earlier parts.

## Generated-page upgrade round 2: address/hours/map, per-vibe voice, section variants, image quality, analytics (2026-09-07, part 17)

Direct follow-up to part 16's "bigger decisions" list. Moshe reviewed the six deferred findings, deferred #6 (custom domain) to a post-launch v2 as planned, asked for fal.ai's real Flux-tier pricing and analytics scope before deciding on #4/#5, and greenlit #1-3 outright once satisfied they'd meaningfully upgrade the generated page. Researched fal.ai's actual pricing (flux/dev is ~8.3x flux/schnell per megapixel, $0.025 vs $0.003 — negligible in absolute terms against Pagey's per-page price even upgrading every image on a page) and scoped a deliberately minimal v1 for analytics (two counters, not a full dashboard) before building. Ran 4 parallel build agents in isolated worktrees off `dev`; reviewed every diff personally before merging (including catching and fixing one small cosmetic indentation slip in one branch); `tsc` clean at every merge step, both sides.

**Address, hours & map** (`feat/local-trust`): `address` already existed end-to-end in the backend/AI/render layers but the Wizard never actually collected it, so it was always empty; a new `business_hours` free-text field was added from scratch (`migrations/018_business_hours.sql`). Both are now collected in the Wizard, threaded through unchanged (verbatim, never AI-reformatted — `NO_FABRICATION_RULE`), and rendered in a new "בואו לבקר אותנו" section with an embedded Google Maps iframe (no API key needed for basic embed mode) — the section hides entirely when neither field is present, and degrades gracefully to address-only or hours-only.

**Per-vibe copywriting voice** (`feat/page-voice`): added a genuine `VIBE → VOICE` layer to both content-generation prompts in `ai.service.ts`, giving each of the 5 vibes (luxury/vibrant/minimal/warm/tech) a concretely different sentence-level register (word choice, sentence rhythm, formality — e.g. luxury bans exclamation marks and superlatives entirely, vibrant allows exactly one exclamation mark per section) — previously only color/layout differed between vibes; the copy itself read identically. Layered strictly inside the existing WORD DIET and ANTI-CLICHÉ constraints (never an excuse to exceed a cap or reuse a banned word), and composes deliberately with the pre-existing PAGE GOAL → COPY TONE block rather than replacing it (vibe governs *how*, goal governs *what emotional charge*).

**Section variant extension** (`feat/section-variants`): extended the deterministic, hash-based variant-selection pattern hero/services already had (part 3) to `about` (centered vs. side-by-side-with-image), `testimonials` (grid vs. a single large "spotlight" quote — chosen for a lone testimonial or a luxury vibe), and `process_steps` (vertical timeline vs. horizontal row, chosen by step count and vibe). Selection is stable per page (same hash/seed as hero/services, never `Math.random()`/`Date.now()`), so a given page always renders the same variant across visits.

**Image quality + minimal analytics** (`feat/infra-analytics`): upgraded `generateFalImage()` from `flux/schnell` (4 inference steps) to `flux/dev` (28 steps) for meaningfully higher-fidelity hero/service images — a deliberate cost/quality tradeoff, confirmed negligible against page pricing. Shipped a genuinely minimal v1 analytics system — NOT a dashboard, just two integer counters (`view_count`, `cta_click_count`) directly on `landing_pages` (`migrations/019_page_analytics.sql`), incremented via atomic `SECURITY DEFINER` Postgres functions (a plain read-then-write from Node would lose updates under real concurrent visitor traffic — correctly identified as a harder case than the existing "low-stakes counter" precedent elsewhere in this codebase), exposed through two new public, rate-limited, silently-no-op-on-failure endpoints, instrumented on real visitor page-loads and every one of the six CTA render sites (never counting the owner's own edit-mode views/clicks), and shown as a small `"X צפיות · Y קליקים"` line on each published page's card in the Dashboard.

**Still open**: migrations 018 and 019 need to run in Supabase (on top of 015-017, themselves still pending after 009-014); not pushed to GitHub (`main` is now 10 commits ahead of `origin/main`); a fuller v2 analytics dashboard (date ranges, charts, referrer sources) and custom-domain support remain deliberately deferred to after launch, per Moshe's own call.

## Agent log

Append one entry per work session — what you touched, what you decided, what's still open. Keep it to a few lines.

- **2026-08-31, CEO orchestration session, part 1**: ran parallel backend+frontend audit (2 agents), fixed the free-credit exploit + stack-trace leak, wrote this README.
- **2026-08-31, part 2**: on Moshe's go-ahead, ran 4 parallel feature agents in isolated `git worktree`s off a new `dev` branch (sidebar/settings, agency white-label delivery, password reset, AI content+visual polish) plus 3 parallel read-only UI/UX+security audits (marketing page, dashboard, public product page). Merged all 4 feature branches into `dev` cleanly (no conflicts), then fixed the additional concrete bugs the final audit round surfaced directly on `dev` (profile-disclosure hole, shared-browser identity confusion, lead-email HTML injection, owner-email PII leak, dead CTA links) and deleted the legacy `/portal` route per Moshe's decision. `tsc` clean on both backend and client throughout. Worktrees cleaned up after merge. Still open: `dev` not merged to `main`/not pushed (awaiting Moshe), mobile dashboard nav, and the remaining 🟡/⚪ items above.
- **2026-08-31, part 3**: user reported 4 things after part 2 shipped locally — 2 console errors (400 on Supabase token refresh — explained, not a code bug; 404 on `/api/user/plan` — real typo, fixed), a genuine payment bug (paid for a plan, SUMIT verification failed closed, no recovery path existed — hardened + built an admin recovery tool), no mobile dashboard nav (built), and the generic-template complaint (diagnosed properly — the block-composition engine already existed, the gap was one-composition-per-block-type — added real hero/services layout variants). 2 parallel worktree agents (mobile nav, template diversity) + 1 direct fix (payment hardening + admin tool, done directly rather than delegated given how much shared context the diagnosis needed). All merged into `dev`, `tsc` clean both sides. Still open: `dev` not pushed, the exact SUMIT param name (need production logs from Moshe to fully close), and the further template-depth items now logged above.
- **2026-08-31, part 5**: investigated `pages_created_period` schema-cache error — confirmed `migrations/009_plans.sql` and `plan.service.ts` are both correct; this is DB-state/PostgREST-cache, not app code. Moshe flagged that `.env` has two separate DB variables (`DATABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`); checked and confirmed `DATABASE_URL`/`src/config/db.ts` is unused dead code — the app only ever talks to the DB via the Supabase client (REST/PostgREST). Gave Moshe concrete dashboard steps to compare project refs and reload the schema cache or re-run the migration, since no DB/dashboard access is possible from this session. **Resolved same session**: Moshe confirmed the column was genuinely missing and ran the migration SQL directly — fixed live, on the real (production) Supabase project. `activatePlan()` now works for new payments; the two previously stuck `needs_review` payments are recoverable via the admin Re-verify tool (works locally too, same DB). **Follow-up bug found**: Moshe reported `/admin` only showed the pages table, no payments section — the section's outer wrapper was conditionally hidden whenever `reviewPayments` was empty (`{(loading || error || length > 0) && (...)}`), so it vanished instead of showing its own built-in empty state ("Nothing stuck — all clear."). Fixed by always rendering the wrapper; the inner loading/error/empty/table states were already correct. Confirmed `dev` branch, clean working tree, `tsc` clean.
- **2026-08-31, part 4**: Moshe provided two real local-terminal logs from an actual paid SUMIT transaction. First log disproved my initial guess (param-name mismatch) — `OG-PaymentID` was already extracted correctly by the old code, so that "fix" wasn't the real cause (kept anyway, it's a harmless robustness improvement). Second log pinpointed the real cause: SUMIT verification succeeds, but `activatePlan()`'s Supabase `.update()` fails with `Could not find the 'pages_created_period' column of 'user_profiles' in the schema cache`. Checked `migrations/009_plans.sql` and `plan.service.ts` — both correct; this is a DB-state/PostgREST-schema-cache issue on whichever Supabase project the local `.env` points to, not an app bug. No fix possible from this session (no DB/dashboard access) — logged as 🔴 above with exact steps for Moshe to check in the Supabase dashboard. Once resolved, existing `needs_review` payments recover via the admin Re-verify tool, no force-activate needed.

- **2026-08-31, part 6**: Moshe confirmed the `pages_created_period` column was genuinely missing and added it himself via the SQL Editor — plan activation is now live-fixed on production. Also fixed a real bug directly: the "primary CTA button" link-type selector in `Wizard.tsx` (page creation) let a user pick "קישור חיצוני" (external link) as the CTA, but the input field to actually enter that URL was gated only on `page_goal` (donation/direct_sale), not on the CTA choice — picking "external link" on any other goal shipped a page with a dead/empty CTA. Fixed to also show whenever `cta_type==='link'`. Then ran 2 parallel worktree agents off `dev`: (1) translated the entire admin dashboard (`AdminDashboard.tsx`) to Hebrew + `dir="rtl"`, including the Payments Needing Review section — it was the one screen left in English; (2) built the explicit plan-balance confirmation flow Moshe asked for (trust-critical): publishing now always fetches a fresh plan snapshot and shows the user exactly what will happen — "will use 1 of N active slots, M remain" — before an explicit confirm click, with clearer messaging for the limit-reached and no-active-plan cases too. That agent also verified (not just assumed) the existing plan-aware publish backend/client logic end-to-end and found it already correct — Moshe's original report was very likely just his own plan never having activated, due to the schema-cache bug above, not a separate code bug. Both branches merged into `dev` with zero conflicts, `tsc -b --noEmit` clean, `dev` merged into `main`. Still not pushed to GitHub (awaiting go-ahead) or deployed.

- **2026-09-02, part 10**: built the renewal lifecycle (reminders/grace/freeze/12-month retention/₪99 manual renewal/hard-delete) plus Supabase Storage for image uploads going forward — full detail in the section above. Dispatched to a subagent whose first attempt was interrupted mid-research by a device disconnect (no code written, worktree stayed clean); re-dispatched with the completed research folded into the prompt so it didn't have to re-derive it. Reviewed the diff directly (payment CAS logic, migration, frozen-page 410 handling) before merging — clean merge to `dev` then `main`, `tsc` clean both sides, worktree/branch cleaned up. Also resolved the earlier bundle-expiry open question from part 9 via a dedicated pricing-strategist consult: no expiry on the page-bundle balance (matches Moshe's one-time-purchase positioning, ~100% margin either way, and Israeli law's 5-year minimum-validity rule for prepaid credit vouchers makes any shorter expiry a legal-review risk not worth taking) — already built that way, no code change needed. Still open: migrations 012 and 013 need to run in Supabase before deploy; two pricing risks (permanent white-label bundled into the cheapest bundle, the 5-bundle being economically dominated by the 10-bundle) flagged to Moshe for awareness, not acted on since he set those exact numbers; still not pushed to GitHub or deployed.

- **2026-09-02, part 11**: same-session follow-up to part 10's pricing-risk flags — Moshe and I worked through the fix together (his idea to raise bundle10 and decouple white-label, I proposed the numbers and the standalone-add-on shape). Built directly (no subagent — small, well-scoped change): repriced bundles, added a `whitelabel_addon` catalog entry, wired the Dashboard purchase UI, updated marketing FAQ copy. Confirmed the part-9 architecture needed zero new plumbing — `tsc` clean both sides, merged to `dev` then `main`. Still not pushed to GitHub or deployed; migrations 012 and 013 (parts 9/10) still need to run in Supabase first.

- **2026-09-06, part 12**: Moshe asked for two new work streams, each dispatched to its own subagent while I reviewed the code myself before merging (same pattern as parts 10/11). (1) Coupon/discount-code system + an admin-panel password gate — built with the full payment-integrity discipline (CAS redemption counting, fail-closed checks, timing-safe password compare), reviewed the diff directly (coupon.service.ts's CAS logic, payment.controller.ts's coupon integration, the admin password middleware ordering), merged clean to `dev` then `main`, `tsc` clean both sides. (2) An Israel-focused legal/regulatory research briefing (privacy policy, ToS, accessibility, cookies, refund disclosure) — informational only, delivered directly to Moshe, no code/terms drafted. Still open: migration 014 needs to run in Supabase, `ADMIN_PANEL_PASSWORD` needs to be set in production before deploy, renewal-flow coupon UI not built (backend supports it), and the legal punch list is entirely unactioned pending Moshe's decisions. Still not pushed to GitHub — main is 2 commits ahead of origin.

- **2026-09-06, part 13**: Moshe asked for two things in parallel — real legal text (Terms of Service + Accessibility Statement, for both Pagey's own site and every customer-generated page) with a definitive legality answer on a full no-refund policy, and a serious visual redesign of the customer Dashboard away from its "AI-slop" look. Ran two dedicated subagents concurrently (different files, safe to parallelize). Legal branch merged into `dev` with zero conflicts. Dashboard branch conflicted with it in `Dashboard.tsx` (same file, unrelated reasons) — resolved by hand region-by-region, combining the redesign's new styling with the legal branch's functional gating; caught and fixed one real gap in my own resolution (bundle5/bundle10 buy button had silently lost its `!bundleAck` disabled guard) before merging to `main`. Full detail in the two sections above. `tsc` clean throughout. Could not visually verify the redesign (`vite` doesn't run in this Linux sandbox against a darwin-arm64 `node_modules`) — flagged clearly for Moshe to eyeball himself. Still not pushed to GitHub; migration 014 and `ADMIN_PANEL_PASSWORD` (part 12) still outstanding; legal placeholders (contact emails, accessibility coordinator name, entity/ח.פ.) still need Moshe's input before go-live.

- **2026-09-06, part 15**: Moshe found two real bugs while building a live association (donation) page — his own uploaded photos rendered sideways, and the single donation-link CTA button on the page opened WhatsApp instead. Root-caused both directly (EXIF-orientation stripping in `processAndSave()`'s sharp pipeline; `cta_type` defaulting to `'whatsapp'` regardless of page goal in `Wizard.tsx`) and fixed both directly, no subagent. Full detail above. `tsc` clean both sides. Flagged Moshe's broader "manual rotate control in the editor" idea as a product-priority discussion rather than building it now, since the EXIF fix should close the root cause for the great majority of future cases. Could not live-test the sharp fix from this session (native-binding architecture mismatch, same as the pre-existing `vite` limitation) — asked Moshe to verify with a real portrait phone photo. Still not pushed to GitHub; still-outstanding items from parts 12–14 (migration 014, `ADMIN_PANEL_PASSWORD`, legal placeholders, visual confirmation of the dashboard redesign) unchanged.

- **2026-09-06, part 16**: Moshe asked for a full comprehensive audit from every angle (design/security/UX/business, each via a dedicated subagent) plus a thorough deep-dive on upgrading the generated landing page product itself. Ran 5 parallel read-only audit/research agents (one hit a transient device disconnect mid-dispatch and was retried successfully), reviewed all 5 reports, then dispatched 4 parallel build agents in isolated worktrees to implement 16 verified, well-scoped fixes spanning trust/security, generated-page content quality, design consistency, and retention/monetization — full detail in the section above. Personally reviewed every resulting diff (not just agent self-reports) before merging each cluster into `dev`, then `dev` into `main`; `tsc` clean at every step. Bigger product-shape findings (address/hours fields, per-vibe copy tone, extending template-variant logic to more sections, image-model upgrade, analytics, custom domains) were deliberately left unbuilt and flagged for Moshe's own prioritization rather than auto-implemented. Migrations 015-017 (all additive/safe) still need to run in Supabase; a `sharp`/`multer` CVE fix was flagged rather than applied blind since it's a breaking version bump this sandbox can't test. Still not pushed to GitHub.

- **2026-09-07, part 17**: direct follow-up to part 16's deferred "bigger decisions" list — Moshe deferred custom domain (#6) to v2 as planned, asked for real fal.ai pricing and analytics scope before deciding on #4/#5, then greenlit #1-3 outright plus a minimal #4/#5 once satisfied. Researched fal.ai's actual per-megapixel pricing (flux/dev is ~8.3x flux/schnell but negligible in absolute per-page terms) before touching code. Ran 4 parallel build agents in isolated worktrees (address/hours/map, per-vibe copywriting voice, section-variant extension to about/testimonials/process, image-model upgrade + a genuinely minimal v1 analytics system — two counters, not a dashboard). Reviewed every diff personally before merging, including catching and fixing one small cosmetic indentation slip myself directly in the section-variants branch; `tsc` clean at every merge, both sides. Note: stayed on `main` throughout this round's merges instead of `dev` first (no actual divergence resulted, since `dev` was already in sync from part 16, but worth correcting back to the documented `dev`-first flow next round). Could not visually/browser-verify any of it (same pre-existing architecture limitation as prior parts) — asked Moshe to eyeball the new Visit Us section, the new about/testimonials/process variants, and the new analytics display. Still open: migrations 018 and 019 need to run in Supabase (on top of 015-017, themselves still pending); not pushed to GitHub (`main` now 10 commits ahead of `origin/main`); outstanding `sharp`/`multer`/`react-router-dom` CVE fixes from part 16 still unactioned; full v2 analytics dashboard and custom-domain support remain deliberately deferred per Moshe's own call.

- **2026-09-07, part 18**: Moshe ran `npm audit` on both backend and client himself. Backend: `npm audit fix` (no `--force`) closed 2 of 6 findings (brace-expansion, multer); `qs`/`body-parser`/`express` (moderate, blocked on an express major bump) and `sharp` (high, `--force`-only breaking change) intentionally left for Moshe to apply with manual verification, given `sharp`'s recent `.rotate()` fix (part 15) needs a real image-upload test this sandbox can't run. Client: `npm audit fix` closed all 7 findings cleanly (0 vulnerabilities) — but his own `npm run build` afterward surfaced two real, pre-existing bugs unrelated to the audit fix, caught by `tsc`: (1) `App.tsx` was missing the `Privacy`/`Terms`/`Accessibility` imports its own `<Route>`s referenced — build-breaking, likely lost during the part-13 Dashboard-redesign merge-conflict resolution; (2) `LandingViewer.tsx`'s local `AiContent` interface was never updated with the `services_heading`/`benefits_heading`/`process_heading`/`testimonials_heading`/`faq_heading` (+ `_kicker`) fields added server-side in part 16 — a real gap in that round's own `tsc` check, since the client and server each keep their own separate `AiContent` type with nothing enforcing they stay in sync. Fixed both directly (added the 3 imports; added the 10 missing optional fields; added a matching `!page` null-guard to `handleCtaClick` for the same reason other handlers in that file already have one). Backend and client `tsc` both clean; `vite build` itself still can't run from this sandbox (pre-existing architecture limitation) — Moshe needs to re-run his own `npm run build` to confirm end-to-end. Still open: backend `qs`/`sharp` CVE fixes, migrations 015-019 in Supabase, push to GitHub.

- **2026-09-07, part 19**: closed out part 16's remaining CVE findings. Added a `qs` override (`^6.16.0`) to root `package.json` to force it past `express`/`body-parser`'s pinned vulnerable range (couldn't be done directly from this session's sandbox — its Linux VM would write Linux-native binaries into the shared `node_modules`, so Moshe ran `npm install` himself on his Mac). He then ran `npm install sharp@0.35.4` himself and confirmed `npm audit` clean (0 vulnerabilities) on both backend and client. `tsc` clean. Still needs: a manual real-photo-upload check that sharp 0.35's `.rotate()` behavior (part 15's EXIF fix) still works correctly before fully trusting it in production — a breaking major-version bump this sandbox cannot browser-test. Migrations 015-019 confirmed run in Supabase by Moshe. Still not pushed to GitHub.

- **2026-09-07, part 20**: Moshe reported two real bugs from actually using the product. (1) Critical: pages loading very slowly, especially images. Root-caused directly: `generateFalImage()`'s raw fal.ai URL was stored and served as-is everywhere — never compressed, unlike user-uploaded photos which always went through `processAndSave()`'s resize+WebP-80 pipeline — and this got worse after part 17's `flux/dev` upgrade (bigger, higher-fidelity source images). Added `generateAndOptimizeFalImage()` (downloads the fal.ai result, re-encodes through the same WebP pipeline, 1600px hero / 800px service images) and swapped in all 4 call sites; AI images now also live in our own Supabase Storage instead of depending on fal.ai's CDN indefinitely. (2) Editor UX: changing only an image left "שמור שינויים" disabled with zero feedback — correct (the image is already persisted by its own API call) but confusing; `handleImageUpdated()` now shows the same "✓ נשמר!" confirmation the text/color flow shows. Separately, a successful text/color save now auto-exits edit mode instead of staying open indefinitely, per Moshe's explicit ask. `tsc` clean both sides. Could not browser-verify load-time improvement or click through both editor flows from this sandbox — Moshe needs to confirm.

- **2026-09-09, part 21**: Moshe asked for two admin dashboard upgrades: a customer (registered users) table, and a revenue overview. Built directly (small, well-scoped, single feature area — no subagent needed). New `src/controllers/adminStats.controller.ts` with two read-only endpoints on the existing admin-gated stack (`requireAuth` + `requireAdmin` + the shared password gate): `GET /api/admin/users` (every `user_profiles` row + a per-owner page count from one extra aggregate query, no N+1) and `GET /api/admin/revenue` (total/this-month/trailing-30-day revenue, a 12-month breakdown, and a breakdown by purpose — computed in Node from a single `payments WHERE status='paid'` query rather than new SQL views, since volume is small). `AdminDashboard.tsx` gained a searchable customers table and a revenue stat-card + monthly-breakdown section, styled to match the existing pages/payments/coupons sections. `tsc` clean both sides. Could not browser-verify the new UI from this sandbox — Moshe needs to open `/admin` and sanity-check the numbers.

Also this session: closed out the Supabase Security Advisor's RLS-disabled finding — verified in the codebase that all 6 tables (`landing_pages`, `user_profiles`, `leads`, `payments`, `coupons`, `coupon_redemptions`) already have `ENABLE`/`FORCE ROW LEVEL SECURITY` in migrations 007, 008, and 014; the live DB just hadn't caught up. Gave Moshe the exact idempotent SQL to re-run (safe with zero app disruption, since the backend always uses `SERVICE_ROLE_KEY` and the frontend never queries tables directly). He also flagged a stale/malformed `CORS_ORIGIN` env var pointing at an old Coolify-generated `sslip.io` address instead of `https://pagey.co.il` — explained why and recommended the fix.

- **2026-09-09, part 22**: 3 more generated-page bugs Moshe found, fixed directly. (1) Facebook/Instagram links showed a generic Globe icon — turned out lucide-react (this project's version) ships no brand/logo icons at all, same reason `WhatsAppIcon` was already hand-rolled in this file; added matching `FacebookIcon`/`InstagramIcon` SVGs. (2) The 'split' macro page layout (hero sticky on one side, rest scrolling on the other) had its right column start at y=0 with no offset for the fixed site header — its own hero-side column avoided this only because the hero block carries its own `layoutPt`; added a matching `lg:pt-16` to the right column. (3) "השירותים שלנו" showed huge near-blank gaps on pages generated with `image_source: 'none'` — root cause: `resolveServicesVariant()` never checked whether service images actually exist before picking grid/bento/rows, all of which reserve a large fixed-height image slot that `BrandPatternPlaceholder` fills at only ~5-15% opacity by design (meant to sit behind a real photo, not stand alone). The existing `iconlist` variant ("no imagery dependency at all") was never being selected for this case — added the missing check, matching the pattern `resolveAboutVariant()` already used for its own about-image check. `tsc` clean. Could not browser-verify visually from this sandbox — Moshe needs to confirm all three on a real generated page.

- **2026-09-09, part 23**: two product asks, built directly. (1) Share button: replaced the publish-success modal's plain "copy link" button with a real share action (`navigator.share` — opens the native share sheet, WhatsApp included, on mobile/supporting desktop browsers — falling back to clipboard copy), and added the same button to each published page's card in the Dashboard grid (hidden on drafts, which have no public URL yet). (2) Animation: added hover micro-interactions to the services section's numbered badges across all variants (grid/rows: scale+rotate; the no-image `iconlist` variant, now the default for image-less pages per the previous fix, gets a spring row-nudge + badge fill/scale/rotate) — scoped to the services section only, no changes to shared image components. `tsc` clean. Could not browser-verify visually or test `navigator.share` on a real device from this sandbox — Moshe needs to confirm the share sheet works on his phone and the animations read well. Note: found an unrelated pre-existing uncommitted local edit in `MarketingLanding.tsx` (a commented-out "פחות מ-60 שניות" line) that wasn't touched or committed — left as-is for Moshe.

- **2026-09-09, part 24**: two follow-ups from part 23's report. (1) The leftover "פחות מ-60 שניות" duplicate Moshe flagged in `MarketingLanding.tsx`'s hero — Moshe gave discretion to delete or replace; deleted it, and reshaped the now-textless floating badge from a pill to a clean icon-only circle so it didn't read as a half-empty leftover. `tsc` clean, committed. (2) Investigated Moshe's SUMIT test→production question by reading the full integration (`src/services/summit.service.ts`, `payment.controller.ts`, `.env`) rather than guessing: **there is no test/sandbox distinction anywhere in this codebase.** `summit.service.ts` always calls the real `https://api.sumit.co.il` endpoint — there's no separate sandbox host, no `TestMode`/`Draft` flag, nothing conditional on environment. The only thing that determines whether a payment is "real" is which `SUMIT_COMPANY_ID`/`SUMIT_API_KEY` pair is in `.env` — i.e. whether those credentials belong to a live, bank-linked SUMIT business or a demo/test company SUMIT issues during signup. That is entirely account-state inside Moshe's own SUMIT dashboard, invisible to this codebase, so no code change is possible or needed here — reported this to Moshe directly rather than in README (product/business question, not a dev task) and asked him to confirm which kind of company the current credentials belong to, since part 4's history (a real customer payment going through and being verified) suggests they may already be live.

- **2026-09-09, part 25**: urgent bug Moshe reported — on mobile, the "שחרור דף לאוויר" (publish) checkout modal opened long enough (price summary, bundle upsell, secure-payment notice, coupon field, refund acknowledgment, pay button) that after filling in a coupon and checking the required refund acknowledgment, the pay button was pushed off-screen with no way to scroll to it — publishing was completely blocked on mobile. Root cause: the modal box had `overflow-hidden` and no height cap, so on a short viewport its content simply extended past the screen with nothing scrollable. Fixed in `LandingViewer.tsx`: capped the modal at `max-h-[92vh]`, made its body (top strip + form) scroll internally, and moved the × close button out of the scrolling area into the non-scrolling outer box so it stays reachable and doesn't scroll away mid-form. `tsc` clean. Could not visually confirm on a real phone from this sandbox — Moshe needs to check the fix live on mobile before treating this as fully closed, given how launch-critical it is.

- **2026-09-14, part 26**: big pricing-model rework, following a multi-round discussion with Moshe that started from auditing the marketing page's promises against what the code actually grants (it found 2 real mismatches: the checkout modal + Terms of Service promised "20 עריכות AI כלולות" on a single-page purchase, but that purchase granted 0 AI credits — the 20 was actually STARTING_CREDITS, a one-time signup grant; and the referral Terms clause promised a "קופון מצטבר" that was never implemented or shown anywhere). Implemented all of Moshe's resulting decisions directly (no subagent — one coherent, interlocking change across pricing config, billing logic, legal text and marketing copy):
  1. **AI credits now come from buying, not just signing up.** `STARTING_CREDITS` 24→10. A single-page purchase now grants 10 AI credits (was 0). Bundles keep a per-page loyalty bonus on top of that baseline (15/page): 75 for the 5-bundle (was 50), 150 for the 10-bundle (was 100).
  2. **Monthly creation cap → lifetime creation allowance for paid accounts.** Replaced the old flat 60/month (same for every paid account regardless of what they'd bought — Moshe's complaint: "אפשר ליצור 60 דפים ברכישה של 10") with `CREATION_ALLOWANCE_MULTIPLIER = 2` × lifetime pages ever bought — the 10-bundle now means 20 total creations, ever, not a monthly quota. Reused the existing `pages_created_period` column as a pure lifetime counter for paid accounts (no migration) — free tier's 5/month cap is untouched, still resets monthly. One subtlety handled: `grantPageCredits` resets that counter to 0 at the exact moment an account's first-ever page purchase lands (free→paid transition), so free-tier usage never silently eats into the new lifetime cap. Dashboard label is now tier-aware ("יצירות כלולות בחבילה" vs "דפים שנוצרו החודש"), and the 429 error message branches by tier too.
  3. **Renewal price now discounts by lifetime pages bought** (`page_credits_total`, already tracked — no new column): 79₪ at 5+ lifetime pages, 59₪ at 10+, down from a flat 99₪. New `renewalPriceFor()` in `billing.ts`, applied to both the real SUMIT charge (`startPayment`) and the coupon-preview endpoint (`basePriceForPurpose`, now async) so the preview can never quote a price the real charge won't honour.
  4. **Referral bonus**: flat 5/5 → 10 (sharer) / 5 (referred) — `REFERRAL_BONUS` split into `REFERRER_BONUS`/`REFEREE_BONUS`.
  5. Updated `Terms.tsx` (pricing + referral sections) and `MarketingLanding.tsx` (all 3 pricing cards, the "no subscription" summary line, the FAQ) to state the real numbers, and clarified the renewal/time-scope wording Moshe flagged as misleading ("אין מנוי ואין חיוב חוזר" alone could read as "pages last forever").
  6. **Also fixed, found while auditing this path**: the admin page-delete endpoint deleted a `landing_pages` row without deleting its `leads` first — `leads_landing_page_id_fkey` has no `ON DELETE` clause, so deleting any page that had ever received a real contact-form lead would 500 instead of succeeding. Same leads-first ordering `renewal.service.ts`'s hard-delete already used.

  `tsc` clean both sides throughout (checked after each file, not just at the end, given the size of this change). Explicitly NOT done, per Moshe's own call: did not touch the permanent white-label perk (he raised removing it, but agreed after discussion to leave it — see part 24/25 chat for the reasoning: it's already sold to real accounts even pre-launch, and the marketing-value tradeoff was inconclusive) — deferred to a future "customer's own branding" feature instead.

- **2026-09-14, part 27**: extended the admin dashboard's pages table per Moshe's ask — (1) a user filter (dropdown of distinct owner emails, combinable with the existing business-name search), (2) an expiry column showing the date and a colour-coded days-remaining countdown (red at/past expiry, amber inside the 7-day grace window), (3) a renewal-reminders-sent indicator showing which of the 3 reminder emails (T-30/T-7/T-0, tracked since the renewal-lifecycle build) have actually gone out for each page, with the exact send timestamp on hover — so Moshe can confirm a specific customer really got their reminder without needing server-log access. Server-side: extended `getAllLandingPages`'s select to include `owner_email`, `expires_at`, and the 3 reminder-timestamp columns (all already existed, just weren't being returned to the admin panel). `tsc` clean.

- **2026-09-14, part 28**: self-service account deletion, added directly to the Dashboard's settings tab per Moshe's ask ("אופציה למשתמש למחיקת חשבון דרך ההגדרות"). New `DELETE /api/users/me`: deletes the account's leads (first — same FK ordering as the earlier admin-delete fix in part 26), its landing pages, its `user_profiles` row, then the Supabase Auth user itself via the Admin API (last, only once every DB row succeeded). Payments/coupon rows are deliberately left alone — they're financial/tax records with no FK to `user_profiles`, so nothing breaks by keeping them, and deleting invoices to honour a deletion request would trade a nicety for a real accounting problem. Admin accounts get a 403 — a safety rail against Moshe's own admin/test account going through this by accident, not a real product restriction. Client: a danger-zone card + typed-confirmation modal (must type the account's own email to unlock the delete button), explicit about unused balance being forfeited; signs out and returns home on success. `auth.middleware.ts` now also attaches `req.authUserId` (the Auth user id) — the first endpoint here that needed to reach the Auth Admin API directly rather than just querying by email. `tsc` clean both sides.

- **2026-09-14, part 29**: Moshe reported real end-to-end testing found the referral credit system doesn't work — his exact words: the referral code "disappears" the moment the new user clicks login/signup. Rather than taking that surface-level diagnosis at face value, traced the actual code path across 6 files (`ReferralCard.tsx`, `App.tsx`'s `SyncAuth`, `user.controller.ts`'s `authUser`, `profile.service.ts`'s `ensureUserProfile`, `WalletBadge.tsx`, `UserContext.tsx`) and found the real root cause was a **server-side race condition**, not the URL param vanishing (that part is normal, harmless SPA behavior). `POST /api/users/auth` is the only endpoint that's referral-aware — it reads the `?ref=` code and attaches it to a brand-new `user_profiles` row on first insert. But several other endpoints (most eagerly, `WalletBadge`'s `GET /api/users/credits`, fired on every dashboard/editor mount) call a self-healing helper (`ensureUserProfile()`) that creates a blank, referral-blind profile row if nothing exists yet. If that request won the race against `/api/users/auth` — very plausible, since `WalletBadge` fires immediately on mount with no dependency on the auth-sync call completing — the referral was silently and permanently lost, with no error ever surfacing to the client. Fixed in `user.controller.ts`'s `authUser()`: its existing `if (existing) {...}` branch (previously only backfilled a missing `affiliate_code`) now also backfills a missing referral attribution — if a `?ref=` code is present and the existing row has no `referred_by_code` yet, it looks up the referrer by affiliate code, guards against self-referral, and performs a CAS-guarded `UPDATE ... .is('referred_by_code', null)` to attribute the referral retroactively and set `signup_discount: true`. This closes the race regardless of which endpoint wins it. `tsc` clean. Deliberately NOT done: no client-side change to gate `WalletBadge`/`Dashboard`'s early fetches on `UserContext`'s `isAuthReady` flag (which exists for exactly this purpose but isn't consumed anywhere) — the server-side backfill is correct and sufficient on its own regardless of request ordering, so this was left as an optional future belt-and-suspenders improvement rather than added now. Could not end-to-end verify from this sandbox (no live test environment/browser) — Moshe needs to re-run his own real referral test to confirm the fix closes it in practice.

- **2026-09-14, part 30**: Moshe gave real contact details (email `tirnoer.digital@gmail.com`, WhatsApp `+16465358055`) and asked to add them with encouragement for users to reach out about any issue or question. Added directly (small, no subagent):
  1. **Dashboard settings tab**: a new contact card ("נתקלתם בבעיה? יש שאלה?") with mailto + `wa.me` buttons, placed *before* the danger-zone/account-deletion card so it doesn't read as an afterthought next to a destructive action.
  2. **Marketing landing page**: initially added as plain text links in the footer, then revised same-day per Moshe's follow-up ("too easy to miss in the footer, want it elegant and prominent with matching icons") — moved into a standalone contact card placed right after the FAQ section (the natural moment someone with an unanswered question is looking for a human), with a real hand-drawn WhatsApp brand icon (lucide-react ships no brand icons, same reason `LandingViewer.tsx` already hand-rolls one) and a Mail icon, styled to match the site's card language (soft shadow, rounded-2xl, brand-blue tint for email, WhatsApp-green fill for the WhatsApp button). The footer itself is back to exactly what it was before this part.
  3. **Fixed a real outstanding gap while here**: `Terms.tsx`'s `SUPPORT_EMAIL` and `Privacy.tsx`'s `SUPPORT_EMAIL`/`PRIVACY_EMAIL` were still placeholder addresses (`support@pagey.co.il` / `privacy@pagey.co.il`) that were never actually provisioned — flagged as an open item back in part 13 ("legal placeholders... still need Moshe's input before go-live") and never resolved since. Replaced both with the real `tirnoer.digital@gmail.com` now that Moshe has given a real address, closing that outstanding item.

  `tsc` clean. Could not visually confirm styling from this sandbox — Moshe should glance at the settings tab and the new contact section (right after the FAQ) once deployed.

- **2026-09-14, part 31**: launch-eve full audit. Ran 5 parallel independent read-only audit agents — security, UI/UX & accessibility, end-to-end QA/workflow, billing & legal-consistency, data-integrity & performance — each tracing a different slice of the codebase from scratch (not sharing findings with each other, to avoid one agent's blind spot becoming all of theirs). No critical or launch-blocking vulnerability was found; the codebase held up well overall (payments/CAS/RLS/FK-ordering all independently re-verified solid). Triaged every finding personally and fixed the real, concrete ones directly before launch:
  1. **Referral/credit display could get permanently stuck** (`App.tsx`'s `SyncAuth`, `UserContext.tsx`): a failed `POST /api/users/auth` (network blip, cold start — plausible under launch traffic) was caching a fake zero-credit profile to `localStorage` as if it were real, and unconditionally discarding the pending referral code even on failure — meaning one bad request on first login could permanently show 0 credits/blank affiliate code with no recovery, and silently lose a referral before the server-side fix (part 29) ever saw it. Fixed: `setUser()` now takes an optional `persist` flag; the failure path renders the fallback in-memory only (not cached), and `pending_ref` is now cleared only on success — so a retry (next reload) genuinely re-syncs instead of trusting the fake cache forever.
  2. **Dashboard could silently show "no pages yet" on a fetch failure**, indistinguishable from a genuinely empty account — for a customer who already has real pages, this reads as data loss. Added a proper `dataError` state (distinct from loading/empty/populated) with a "נסו שוב" retry button, instead of falling through to the empty-state illustration.
  3. **Two modals could clip content unreachably on short mobile viewports** — the exact bug class already fixed once in the checkout modal (part 25): the delete-account modal and buy-credits modal (`Dashboard.tsx`) had no `max-h`/scroll cap; added `max-h-[90vh] overflow-y-auto` to both. The plan-covered publish-confirmation modal (`LandingViewer.tsx`) had the *same* `overflow-hidden`-with-no-height-cap bug as the original checkout modal — applied the identical split header/scrolling-body fix used there.
  4. **Stale bundle per-page prices shown at/near checkout**: the checkout modal (`LandingViewer.tsx`) and Dashboard's balance-card nudge were both still quoting "186 ₪ / 125 ₪" from before the part-26 bundle price increase — corrected to the real 198 ₪ / 149 ₪ (`billing.ts` was always right; only these two display strings had drifted).
  5. **Renewal price shown to the customer never reflected their lifetime-pages discount** — always said "99 ₪" even for accounts eligible for 79/59 ₪, both on the Dashboard's per-page renew button and the server's frozen-page rejection message (`payment.controller.ts`). The real SUMIT charge was always correct (verified independently by the QA audit) — only the *quoted* price was wrong. Fixed both to compute the real price the same way `renewalPriceFor()` does.
  6. **Generated-page header could overflow with a long business name**, squeezing the CTA button off-screen on every customer's public page — added `truncate`/`min-w-0`, matching the pattern already used correctly elsewhere in the app.
  7. **Security**: the two analytics RPC functions (migration 019, `increment_page_view`/`increment_page_cta_click`) are `SECURITY DEFINER` and were never `REVOKE`d from `PUBLIC` — since Postgres defaults new functions to public-executable and Supabase's anon key is shipped in the client, anyone could call them directly against Supabase and inflate/fabricate any page's view/click analytics, bypassing Express's own rate limiting entirely. New migration `020_revoke_analytics_rpc.sql` — **needs Moshe to run this in the Supabase SQL editor before or shortly after launch** (same handoff pattern as prior migrations — this session cannot reach Supabase directly).
  8. **Ops gap**: `.env.example` was missing `SUPABASE_SERVICE_ROLE_KEY`, `CORS_ORIGIN`, `NODE_ENV`, and the SUMIT/public-URL variables the server actually requires — not a vulnerability itself (the app fails safe/closed on each), but a real risk of misconfiguring tonight's production environment by omission. Filled in.
  9. **Global error handler was leaking raw internal error messages** (e.g. driver/constraint details) straight to API clients on any unhandled 500 — now returns a generic Hebrew message; the real error is still logged server-side. (Note: ~15 individual `catch` blocks across controllers still do the same thing on their own explicit error paths — lower priority, not fixed tonight, safe to leave for a post-launch pass since none of them are on unauthenticated-by-default routes.)

  `tsc` clean both sides throughout. **Deliberately NOT fixed tonight** (flagged real, but judged non-blocking by every agent that found them, and time-boxed given launch is this evening): the ~15 remaining per-controller verbose-error-message spots (item 9's long tail); several accessibility gaps (unassociated `<label>`s across `Wizard.tsx`/`Login.tsx`/`ResetPassword.tsx`/`CouponField.tsx`, the wizard's keyboard-inaccessible image dropzone, icon-only buttons missing `aria-label`, inconsistent RTL arrow-direction semantics between "forward" and "back" actions, `WalletBadge`'s color-only low-credit signaling) — real given the published Accessibility Statement's legal relevance, but not launch-blocking per the audit's own assessment, worth a dedicated pass soon after launch; admin endpoints' lack of pagination (admin-only, fine at current scale); AI image generation being synchronous-but-parallelized in the create-page request path (a latency/timeout risk to monitor under real launch traffic, not a correctness bug); the referral WhatsApp share-message wording that implies a signup-only reward (cosmetic, could generate a "where are my credits" support message, not urgent). Full findings from all 5 agents available on request if Moshe wants the complete unfiltered lists, not just what got fixed.

- **2026-09-14, part 32**: investigated Moshe's live launch-night bug report (screenshots: "Failed to fetch" banner on the wizard's תמונות/images step, appearing regardless of which image option was selected) by actually driving the production site in a real browser (Claude in Chrome), not just reading code — first time this whole engagement that a UI bug was reproduced live instead of only statically reviewed.
  1. **Root cause of the reported error, most likely**: AI page generation is a genuinely slow request — reproduced end-to-end and it took ~30 real seconds (writing copy, then 4 parallel AI images), with the client's progress bar being a pure animation that visibly stalls at 92-93% waiting for the real network response to land. This matches the exact risk flagged in part 31's data-integrity audit ("AI image generation is synchronous in the request path... a real request-timeout risk if the host's timeout is shorter than worst-case fal.ai latency"). A single slow submission is the most likely explanation for a literal, unhandled "Failed to fetch" — a raw JS network error, not an HTTP error response — reaching `Wizard.tsx`'s `submit()` catch block and being shown verbatim (`setError(err.message)`) with no Hebrew translation. Could not force a live repro of the failure itself (my own test submission succeeded, just slowly) — recommend treating this as "confirmed real risk, needs monitoring/timeout headroom," not fully closed. Worth checking the reverse-proxy/Coolify request timeout is comfortably above ~45-60s.
  2. **New, more serious bug found and fixed while investigating**: navigating directly to `/create` (not via in-app SPA routing — a hard refresh, bookmark, or shared link) while logged out crashed the entire page to a blank white screen with React error #310 ("rendered more hooks than during the previous render"). Root cause: `Wizard.tsx` had a single `useRef` (`ctaTypeTouchedRef`) declared AFTER the component's `if (!isAuthReady || !user) return null` early return. On a fresh page load, the first render happens before auth resolves and stops at that early return (fewer hooks called); once auth resolves, the next render reaches the `useRef` too (more hooks called) — a classic conditional-hooks violation, invisible in every SPA-navigation path (where auth is already resolved by the time the component first mounts) and only reachable via a direct/hard load. This is a real top-of-funnel risk: anyone sharing or bookmarking a direct `/create` link, or simply refreshing mid-flow while logged out, would hit a dead blank page. Fixed by moving the hook above every early return so hook count/order is identical on every render. `tsc` clean. **Not yet verified against production — needs a rebuild + redeploy, then a hard refresh of `/create` while logged out to confirm.**
  3. A real test page was created during this investigation (business name "מאפיית בדיקה", slug `sfwm7h9`) — flagged for Moshe to delete via the admin dashboard if he doesn't want it lingering before launch.

## Site traffic dashboard + new-signup email alert (2026-09-15, part 33)

Two asks from Moshe after reviewing launch-night results: a real traffic-monitoring dashboard for the marketing site (he explicitly chose the full version with source breakdown over a simple counter), and a best-effort email alert to himself on every new user signup (deliberately not on purchases — he already gets those from SUMIT).

**Traffic dashboard** — genuinely new event-log table, distinct from migration 019's per-page counters (which track a generated page's own views/CTA-clicks, not the marketing site). `migrations/021_site_visits.sql` adds `site_visits` (path, referrer, utm_source/medium/campaign, visitor_id, created_at), RLS `ENABLE`+`FORCE` with zero policies, same deny-all pattern as every other table — explicitly framed as the "fuller event-level table" migration 019's own comment anticipated. New public write endpoint `POST /api/site/track` (`site.controller.ts`/`site.routes.ts`, mounted at `/api/site`), rate-limited identically to `landing.routes.ts`'s existing `trackLimiter` (40/min); every field is server-side length-clipped since the whole body is untrusted client input. Client-side: a new `SiteTracker` component in `App.tsx` fires once per route change (`useLocation`), tagging each hit with a `crypto.randomUUID()` visitor id persisted in `localStorage` (wrapped in try/catch for private-browsing) so the dashboard can approximate unique visitors — no PII, no third-party tracker. New `getSiteTraffic()` in `adminStats.controller.ts` mirrors `getRevenueStats()`'s style exactly (Node-side aggregation over a 90-day window, not a SQL view — same reasoning: volume too low to need one yet): today/7-day/30-day view counts, 30-day unique visitors, a daily breakdown, and top traffic sources (utm_source, else referrer hostname, else "ישיר"/direct). New admin route `GET /api/admin/site-traffic`, gated exactly like every other admin route (password + `requireAuth` + `requireAdmin`). `AdminDashboard.tsx` gained a "תעבורה באתר" section, inserted right after Revenue, reusing the same `StatCard` + plain-table visual pattern as every other section on that page.

**Signup alert** — `src/services/signup.mailer.ts`'s `sendNewSignupAlert()`, same Resend transport/pattern as `renewal.mailer.ts` (best-effort, logs and swallows failures, never blocks the signup it's attached to). Hooked into **both** of the two independent code paths that can create a `user_profiles` row — `user.controller.ts`'s `authUser()` new-user INSERT branch, and `profile.service.ts`'s `ensureUserProfile()` self-heal INSERT branch — for the same reason part 29's referral-attribution race needed both covered: either endpoint's request can win the race to create the very first row for a brand-new user, and only the actual INSERT branch of each (never the existing-row read) fires the alert, so there's no double-send. Recipient is a new `ADMIN_ALERT_EMAIL` env var, defaulting in code to Moshe's personal address (`mmmtirnoer@gmail.com`) rather than the support address (`tirnoer.digital@gmail.com`) used elsewhere — his own request said "יקפוץ לי" (pop up **to me**); flagged to him explicitly in case he'd rather it go to the support inbox or a different address, easily changed via the new env var without a code change.

`tsc` clean both sides throughout. **Still open**: migration 021 needs to run in Supabase (on top of 020, itself still unconfirmed as run); not yet pushed to GitHub; could not browser-verify the new admin section or confirm a real alert email actually lands — Moshe should trigger one real signup once deployed and check both the dashboard's new section and his inbox.

## Signup→publish conversion funnel (2026-09-24, part 34)

One week post-launch: real traffic (~350 views/30 days per the part-33 dashboard) but almost no signups and 0 real purchases — Moshe wanted to know WHERE people drop off, not just guess. Two-track response he asked for explicitly: I build the funnel instrumentation, he does direct outreach to a few real signups for qualitative feedback.

New `migrations/022_funnel_events.sql` — a generic `funnel_events(event_name, visitor_id, user_email, meta jsonb, created_at)` log, deliberately schema-flexible (new funnel steps need no future migration) rather than one column per event. RLS `ENABLE`+`FORCE`, zero policies, same pattern as every other table. New shared `src/services/funnel.service.ts`'s `logFunnelEvent()` is the single write path, called two ways: from a new public `POST /api/site/event` (`site.controller.ts`/`site.routes.ts`, same rate limiter as `/track`) for client-fired **intent** events, gated by a small server-side allowlist since the body is untrusted; and directly from backend code for server-fired **truth** events, which are more reliable since they only log once the real thing actually happened.

The funnel, in order: `signup_attempt` (client, Login.tsx, right before the Supabase signup call) → `signup_completed` (server, hooked into both of the two `user_profiles`-insert code paths, same dual-hook reasoning as the part-33 signup alert) → `wizard_started` (client, Wizard.tsx, once per real authenticated mount — added as a new `useRef`+`useEffect` placed above every early return, respecting the part-32 hooks-order discipline) → `wizard_step_reached` (client, in `go()`, tagged with the step index/label) → `page_created` (server, `createLandingPage`'s insert success) → `checkout_started` (client, `LandingViewer.tsx`'s `checkout()`) → `page_published` (server, `publishPageById` — the one choke point every publish passes through, balance-covered or paid, same hook site as the existing referral-bonus grant) → `purchase_completed` (server, `paymentReturn`, only when `grantPaymentValue` actually succeeds — covers every purpose: publish/renew/credits/bundle/plan).

New `GET /api/admin/funnel` (`getFunnelStats()`, same Node-aggregation style as `getRevenueStats`/`getSiteTraffic`) counts **distinct actors** per step over 30 days (visitor_id for intent events, user_email for truth events — a retrying visitor must not look like five conversions), plus a separate wizard-step-by-step breakdown from `wizard_step_reached`'s meta. New "משפך המרה" (conversion funnel) section on `AdminDashboard.tsx`, right after the traffic section: a step table with per-step drop-off percentage, and a wizard-step table underneath.

Also shipped, from the same conversation: a small `ANDROID_APP_SOURCE_LABELS` map in `getSiteTraffic()` — Android apps that open a link in their in-app browser send their own package name as the referrer (e.g. `android-app://com.google.android.gm`), which the existing hostname-based source resolution surfaced as a raw, unreadable package id; now mapped to a readable name (Gmail, WhatsApp, Instagram, etc.) for the common ones.

`tsc` clean both sides. **Not yet committed** — a stuck `.git/index.lock` on Moshe's machine blocked every git write this session (see below); code is done and verified, just needs Moshe to clear the lock so it can be committed and pushed.

## Upgrade round: wizard autosave, JSON-LD, abandoned drafts (2026-10-06, part 35)

Post-launch upgrade round agreed with Moshe. Shipped in this commit:

- **Wizard autosave** (`Wizard.tsx`) — form state + current step persisted to `localStorage` (key `pagey_wizard_draft_<email>`, debounced 600ms, 7-day TTL, files/logo excluded since they can't be serialised), restored on mount, cleared once a page is created. All hooks sit above the early return (hooks-order rule).
- **Schema.org LocalBusiness JSON-LD** (`LandingViewer.tsx`) — emitted inside `<Helmet>` for non-draft pages (name, url, description, image/logo, phone, email, address, sameAs). `<` escaped in the JSON. Note: crawlers that don't run JS get meta via `servePageWithOgTags`; JSON-LD is injected client-side (Google renders JS).
- **Abandoned-draft lifecycle** — `migrations/023_abandoned_drafts.sql` adds `draft_clock_at` (DEFAULT NOW(), so existing drafts start their clock at migration time) plus `draft_reminder_1d_at`, `draft_reminder_7d_at`, `draft_warning_30d_at`. New `draftCleanup.service.ts` runs inside the existing 6h sweep timer: reminders at day 1 and 7, final warning at day 30 ("deleted in 7 days"), delete at day 37 (leads first, then the page, CAS-guarded on `status='draft'`). Mails via new `draft.mailer.ts` (same template language as `renewal.mailer.ts`, best-effort). Sending one stage marks less-urgent stages as handled. Until migration 023 runs the stage logs query errors and does nothing (harmless).
- **Decided not to build**: mobile camera capture (the default file input already offers camera or gallery; `capture` would remove gallery).

Still open from the round: QR download in Dashboard (needs `qrcode` installed on Moshe's Mac), section-jump bug on landing pages (needs a live page to observe), customer subdomain (needs DNS provider details + wildcard cert).
`tsc` clean both sides.

### Part 35 addendum (2026-10-06): landing-page "jumping" fix + active-draft clock reset

- **Jumping sections (mobile)** — measured on the live page: document height and heading positions are stable while scrolling (no layout shift), so the cause is paint-level, not layout. Two likely culprits fixed in `LandingViewer.tsx`: (1) `transition-all` on `motion.*` cards/FAQ items made CSS transition framer-motion's inline `transform`/`opacity`, double-easing the entrance and re-triggering on every state change — replaced with `transition-[translate,box-shadow]` (Tailwind v4 hover lift uses the `translate` property, so hover still animates); (2) `backdrop-blur` on ~12 cards (benefits, process, FAQ, etc.) causes repaint flicker while scrolling on mobile GPUs — now `md:backdrop-blur-*` (desktop only; `bg-white/80` looks nearly identical without it). Not visually verifiable in the headless pane — needs Moshe's check on a real phone.
- **Active-draft clock reset** — `touchDraft(id)` in `draftCleanup.service.ts` restarts `draft_clock_at` and clears the reminder marks whenever the owner saves content edits, image uploads, AI image regeneration or AI text regeneration on a draft (no-op for published pages).

### Part 35 addendum 2 (2026-10-06): QR code for published pages

New `client/src/components/QrModal.tsx` + a "QR" button on every published page card in `Dashboard.tsx` (next to Share). Opens a modal with the page's public URL as a QR code and a "download PNG" button (1024px, margin 2, error correction M — sharp enough for print). The `qrcode` library (new dependency in `client/package.json`, installed by Moshe on his Mac) is loaded with a dynamic `import()` so it stays out of the main bundle. Pure client-side; no backend, no DB. When the subdomain feature lands, the URL passed to `QrModal` should switch to the page's subdomain URL. `tsc -b` clean; a local `vite build` could not run in the Linux VM (Mac-native rolldown binary), so the first real build is the Docker/Coolify one.

## Customer subdomains: cafe-dani.pagey.co.il (2026-10-11, part 36)

Every published page now gets a readable subdomain. `/p/<slug>` keeps working for every page forever (existing links, QR codes already printed, the owner's edit flow, drafts) — the subdomain is additive, and the page's `canonical` / JSON-LD / sitemap entry / share link / QR code point at the subdomain once it has one.

- **DB**: `migrations/024_page_subdomain.sql` — nullable `landing_pages.subdomain` (lowercase) + partial unique index (`WHERE subdomain IS NOT NULL`), which makes assignment race-safe.
- **Naming** (`src/services/subdomain.service.ts`): Claude Haiku turns the Hebrew business name into a short English label (3.5s timeout); fallback is a built-in Hebrew→Latin transliteration, then a random `page-xxxx`. Collisions → `-2…-6`, then a random suffix (retry on Postgres 23505). A reserved-word list (`www`, `api`, `admin`, `mail`, `login`, … ~110 names) can never be assigned; format `^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$`.
- **When**: `publishPageById` assigns one at publish (awaited, bounded, best-effort — failure leaves the page at `/p/<slug>`). Pages published before this feature are backfilled by the existing 6h sweep (`backfillSubdomains`, 40/pass).
- **Routing** (`app.ts`): a middleware before `/p/:slug` maps the Host header to a subdomain and, for `GET /` only, resolves the page and serves it through `servePageWithOgTags` (so link previews/SEO get real OG tags + the subdomain canonical). The slug is injected as `window.__PAGEY_SLUG__`; `App.tsx` renders `LandingViewer` at `/` when it is set (`LandingViewer` takes a `slugOverride` prop). Assets, `/api/*` and all other paths fall through to the normal handlers on the same host (same-origin, so lead forms/analytics work unchanged). Unknown subdomain → 302 to the main site. The marketing `SiteTracker` skips subdomain visits.
- **Real visitor IP**: subdomains are served through Cloudflare's proxy, so on subdomain hosts only, `req.ip` is restored from `CF-Connecting-IP` (otherwise every visitor would share a Cloudflare edge IP and trip the per-IP rate limiters). The apex is untouched.
- **Client**: new `client/src/lib/pageUrl.ts` (`publicPageUrl`, `publicPageLabel`, `subdomainPageSlug`); Dashboard card label, share button and QR now use the subdomain URL; `getMyPages` returns `subdomain`.
- **Infra (done by Moshe, not in the repo)**: DNS moved to Cloudflare (own account, nameservers alec/raquel); a proxied wildcard `*` A record → server IP; SSL/TLS mode Full; Coolify/Traefik router must accept `*.pagey.co.il`. Env var `ROOT_DOMAIN` (default `pagey.co.il`).
- Not changed: renewal/draft emails and the lead-notification email still link to `/p/<slug>` (valid); easy follow-up to switch them to the subdomain.

`tsc` clean both sides. Not verifiable end-to-end until the wildcard DNS + Traefik host rule are live.

Part 36 addendum (2026-10-11): renewal reminder emails (`renewal.mailer.ts`) now show/link the page's subdomain URL (via `publicPageUrl`); the renewal sweep queries select `subdomain` and pass it through. Draft emails link to the dashboard and need no change. Traefik wildcard routing (Cloudflare proxied `*` record, SSL mode Full, a catch-all `HostRegexp` router in Coolify) is documented in the chat hand-off, not in the repo.

### חלק 36 – תוספת: ניתוב תת-דומיינים בתשתית (אוקטובר 2026)
- DNS מנוהל ב-Cloudflare (אזור pagey.co.il; NS: alec/raquel). רשומות apex ו-www ו-TXT(SPF) במצב DNS only (ענן אפור) כדי ש-Let's Encrypt של Coolify ימשיך לעבוד; רשומת `*` A → 167.235.133.128 במצב Proxied. מצב SSL/TLS ב-Cloudflare: Full (לא strict).
- Coolify (האפליקציה lando:main): נוספו Container Labels מותאמים (Readonly labels כבוי): נתבי Traefik `http-wild-<appid>` ו-`https-wild-<appid>` עם `HostRegexp(^[a-z0-9-]+[.]pagey[.]co[.]il$) && !Host(www.pagey.co.il)`, שירות קיים בפורט 3000, TLS בלי certresolver (התעודה למבקרים מסופקת על ידי Cloudflare).
- אימות: `page-owad.pagey.co.il` מגיש את הדף; תת-דומיין לא קיים מפנה ל-pagey.co.il; ‏www אינו מנותב לאפליקציה (כך היה גם קודם).

## חלק 37 – Pagey SEO, Sprint 1 – שלב 2: דפי-בן (מיגרציה 025)
- branch: `feature/seo-sprint1` (לא ב-main). מיגרציה `025_child_pages.sql`: עמודות `parent_id` (FK עם ON DELETE CASCADE), `target_keyword`, `sub_slug`, אינדקס ייחודי (parent_id, sub_slug), CHECK שמחייב sub_slug לילד בלבד. **סדר פריסה: קודם ה-SQL ב-Supabase, אחר כך מיזוג** (הקוד מסנן `parent_id IS NULL`, ובלי העמודה השאילתות ייכשלו).
- דפי-בן לא נספרים במכסה (`countActivePages`), לא מופיעים ב-`getMyPages`, לא נכללים ב-sweep של חידושים/הקפאה/מחיקה (4 שאילתות ב-renewal.service) ולא ב-sweep של טיוטות נטושות (2 שאילתות), ולא בספירות admin (`listUsers`). `getMyLeads` לא שונה (כולל ילדים לפי owner_email).
- `checkRenewEligibility` מחזיר `not_found` לדף-בן; `startPayment` (publish) דוחה דף-בן (סטייה קטנה מהמסמך: אי אפשר לשלם פרסום על דף-בן).
- `deleteLeadsForPageTree(pageId)` (src/services/pageTree.service.ts) מוחק לידים של הדף ושל ילדיו; בשימוש ב-deleteLandingPage, deleteAbandonedDrafts ו-hardDeleteFrozenPages. אם נכשל — הדף לא נמחק. מחיקת חשבון (user.controller) לא שונתה: היא מוחקת לפי כל ה-ids של owner_email, וילדים נושאים את אותו owner_email.
- ירושת סטטוס/תפוגה מהאב נעשית בקריאה (שלב 3), בלי סנכרון.

## חלק 38 – Pagey SEO, Sprint 1 – שלב 3: SEO בשרת
- **כתובות:** `shareUrl` (שיתוף/QR/דשבורד/מיילים = תת-דומיין, או `/p/<slug>`) נפרד מ-`canonicalUrl` (אינדוקס = `pagey.co.il/b/<subdomain>`, לילד `/b/<subdomain>/<sub_slug>`, בלי תת-דומיין: `/p/<slug>`). `publicPageUrl` שונה ל-`shareUrl` (שרת: subdomain.service.ts, לקוח: lib/pageUrl.ts). השרת מחזיר `canonical_url` ב-`GET /api/landing/:slug`, והלקוח משתמש בו ב-`<link rel=canonical>`.
- **נתיבים:** `GET /b/:subdomain` ו-`/b/:subdomain/:subSlug` (og.controller `serveBPage` + `resolveBPage`; ילד נשלף לפי subdomain של האב + sub_slug). נתיב לא קיים מחזיר 404 אמיתי. ב-React Router שני נתיבים מקבילים; ה-slug מוזרק ל-`window.__PAGEY_SLUG__`. `/p/:slug` ותת-דומיין ממשיכים לעבוד; ה-canonical שלהם עכשיו `/b/`.
- **SSR קל:** `src/services/seoRender.ts` — `renderSeoBody` מזריק ל-`<div id="root">` את h1 (hero.title), h2+טקסט (about/services/benefits), FAQ וכתובת/טלפון; כל התוכן עובר escape; סעיפים מוסתרים (`hidden_sections`) לא מוזרקים. הלקוח עובד עם createRoot ומחליף את התוכן.
- **JSON-LD:** LocalBusiness + FAQPage (מתוך `ai_content.faq`) רק בשרת (`buildJsonLdScripts`); הייצור בצד הלקוח (LandingViewer) הוסר.
- **ירושה בקריאה (בלי סנכרון):** דף-בן מוצג רק אם האב published — og.controller, `getLandingPage` (draft/frozen → 404/410 לפי סטטוס האב, והתשובה מחזירה את סטטוס האב) ו-`submitLead`.
- **sitemap:** דפי-אב published עם כתובות `/b/` קנוניות, ודפי-בן של אבות published (`/b/<sub>/<sub_slug>`).

## חלק 39 – Pagey SEO, Sprint 1 – שלב 4: lead_events (מיגרציה 026)
- **מיגרציה `026_lead_events.sql`:** טבלה `lead_events` (landing_page_id → ON DELETE CASCADE, `event_type` ∈ whatsapp/call/form, source_url, referrer, created_at), אינדקס (landing_page_id, created_at DESC), RLS ENABLE + **FORCE** ללא policies (כמו site_visits/funnel_events; גישה רק דרך service-role). `form` מותר ב-CHECK אך לא בשימוש (טפסים כבר ב-`leads`, למניעת ספירה כפולה).
- **`POST /api/landing/:slug/event`** `{event_type: 'whatsapp'|'call', source_url?, referrer?}`: event_type לא תקין → 400; אחרת תמיד 204 (בלי חשיפת קיום/סטטוס). רושם שורה ב-`lead_events` **ובנוסף** מגדיל את `cta_click_count` האטומי (`trackPageCtaClick`). רק לדף published (ילד — לפי סטטוס האב). rate limit = `trackLimiter` (40/דקה), כמו שאר נקודות המעקב הציבוריות. (`src/services/leadEvents.service.ts`)
- **לקוח (LandingViewer):** לחיצה על CTA שמוביל ל-`wa.me` או `tel:` (כולל כפתור ה-WhatsApp המשני) שולחת `navigator.sendBeacon` (fallback: fetch עם keepalive) ולא חוסמת את הפתיחה; CTA של אימייל/קישור חיצוני נשארים עם `track-cta-click` הקיים (בלי ספירה כפולה). לא נספר בעריכה של הבעלים.
- **הודעת וואטסאפ:** `היי, הגעתי אליכם [דרך גוגל ](עמוד <שם העמוד>) ואשמח לפרטים.` — שם העמוד = שם העסק, ולדף-בן הכותרת (hero.title). "דרך גוגל" מופיע רק כשה-`document.referrer` הוא באמת גוגל (סטייה מהמסמך: קישור שהגיע מ-QR/וואטסאפ לא טוען שהגיע מגוגל).

## חלק 40 – Pagey SEO, Sprint 1 – שלב 5: פיד לידים מאוחד, smoke test (+ עדכוני שלב 4 לפי איציק)
- **מיגרציה 026 עודכנה (טרם הורצה לפני העדכון):** `event_type` ∈ whatsapp / call / **email / link** / form. `whatsapp|call|email` = פנייה (נספרת כליד); `link` = מעבר לקישור חיצוני (תרומה/רכישה) — לא פנייה, מוצג בכרטיס נפרד רק אם > 0. ה-CHECK מוחלף בצורה idempotent (DROP IF EXISTS + ADD), כך שהסקריפט בטוח גם אם גרסה קודמת רצה.
- **סימון smoke:** אירוע עם `source_url = 'smoke-test'` נשמר, אך (א) לא מקדם את `cta_click_count`, (ב) מסונן בשרת מהפיד ומכל ספירה (`getMyLeads`). אין שינוי סכמה.
- **כפילויות:** השרת שומר כל לחיצה (נתון גולמי). הלקוח מונע כפילויות לפי מבקר: מפתח `sessionStorage` לכל דף+סוג, 5 דקות בין אירועים זהים; כל גישה ל-storage ב-try/catch (חסום → שולחים כרגיל). כל סוגי ה-CTA (wa.me/tel:/mailto:/קישור) עוברים עכשיו דרך `/event` (השרת מקדם את המונה) — `track-cta-click` נשאר בקוד אך אינו בשימוש בלקוח.
- **`GET /api/landing/my-leads`** מחזיר עכשיו `{ items, summary }` (שינוי צורת תשובה; הצרכן היחיד הוא Dashboard): פיד ממוין של טפסים (`leads`) + וואטסאפ/שיחה/אימייל (`lead_events`), לכל דפי המשתמש כולל דפי-בן, עם שם העמוד (לדף-בן: כותרת ה-hero), עד 500 פריטים. `summary` (ספירות אמיתיות, לא מוגבלות ל-500): `month_total` = טפסים+וואטסאפ+שיחות+אימייל, לפי חודש קלנדרי בשעון ישראל (Asia/Jerusalem, בדיקת DST), בלי `link`.
- **UI:** `LeadsTable` — כרטיסי סיכום (לידים החודש, וואטסאפ, שיחות, טפסים; אימייל וקישור רק אם > 0), טקסט עזר עם ההגדרה, ופיד עם אייקון/סוג, תאריך, שעה ושם עמוד. ייצוא CSV כולל סוג ושעה. בדשבורד: כרטיס וספירת הטאב = "לידים החודש".
- **smoke-test.mjs:** דף canary `page-owad` (override: `CANARY_SUBDOMAIN`/`CANARY_SLUG`): `/b/<sub>` מחזיר 200, canonical ל-`/b/`, h1 בתוך `#root` בלי JS, JSON-LD יחיד של LocalBusiness (ו-FAQ ב-HTML כשיש FAQPage), `/b/` לא קיים → 404 אמיתי, ה-sitemap כולל את ה-URL הקנוני, ו-`POST /event` (204 לתקין, 400 ללא תקין). בדיקת האירוע כותבת שורה אחת אמיתית מסומנת `smoke-test`; לדילוג: `--no-event` או `SMOKE_SKIP_EVENT=1`.

### חלק 40 – תיקון (התאמה להחלטות איציק במסמך המשותף)
- **הערך `form` הוסר מה-CHECK של `lead_events`:** סוגי האירוע הם `whatsapp / call / email / link` בלבד (טפסים נשמרים ב-`leads`). המיגרציה הרצה-חוזרת (`DROP CONSTRAINT IF EXISTS` + `ADD`), ולכן מי שכבר הריץ 026 מריץ אותה שוב.
- **הודעת וואטסאפ:** נוסח שבעל העסק בחר לא נדרס. רק דף-בן מקבל סיומת `(עמוד: <כותרת>)`; לדף-אב אין שינוי. הוסרה הלוגיקה "דרך גוגל" לפי referrer.

## חלק 41 – תיקון build של הלקוח (TS18047)

- בעקבות סקירת איציק: `npm run build` בלקוח מריץ `tsc -b`, ושם נכשלו `shouldSendEvent`/`sendLeadEvent` ב-`LandingViewer.tsx` (`page` יכול להיות null). הבדיקה הקודמת שלי (`tsc -p .`) לא בדקה כלום ב-client.
- התיקון: ה-slug מועבר כפרמטר מ-`handleCtaClick` (שכבר בודק `page`). אימות: `cd client && npx tsc -b` נקי, ו-tsc של השרת נקי.
- מהיום בודקים לקוח רק עם `npx tsc -b`.

## חלק 42 – שלב 5.5.1: שכבת זכאות לפי מוצר (מיגרציה 027)
ענף `feature/seo-entitlements` (מ-main). **לקוחות Pagey קיימים: אין שינוי** — כל משתמש נחשב אוטומטית בעל `pagey_pages` בלי שורה בטבלה (אין backfill), ומכסות/תשלומים/חידושים לא נגעו.
- **מיגרציה `027_product_entitlements.sql`** (אידמפוטנטית, RLS ENABLE + FORCE ללא policies, כמו 026):
  - `user_products` (PK `(email, product)`; email → `user_profiles(email)` **ON DELETE CASCADE**; `product` ∈ `seo_autopilot`; `status` ∈ active/trialing/canceled/past_due; `started_at`, `current_period_end` nullable, `source`, `created_at`).
  - `seo_businesses` (`id`, `owner_email` → user_profiles CASCADE, `name`, `google_place_id` nullable (ייחודי לבעלים כשקיים), `website_url` nullable, `landing_page_id` nullable → landing_pages **ON DELETE SET NULL** — מחיקת דף לא מוחקת את העסק).
  - `lead_events`: `landing_page_id` נהיה nullable, נוסף `business_id` (→ seo_businesses CASCADE), ו-CHECK `lead_events_target_check` שמחייב **בדיוק אחד** מהשניים. השורות הקיימות כולן עם landing_page_id ולכן עוברות את ה-CHECK. כל השליפות והכתיבות הקיימות (`getMyLeads`, `recordLeadEvent`) מסננות/כותבות לפי landing_page_id ולכן לא הושפעו.
- **מחיקת חשבון:** `deleteAccount` מוחק את `user_profiles` → ה-CASCADE מנקה user_products ו-seo_businesses (ומהם lead_events לפי business_id). אין שינוי קוד.
- **שרת:** `src/services/entitlements.service.ts` (`getEntitlements`, `hasProduct`, `isEntitled`): זכאי = status `active`/`trialing` ו-`current_period_end` ריק או עתידי; `canceled`/`past_due` או תקופה שעברה = לא זכאי. **Fail-safe:** שגיאת שליפה (למשל פריסה לפני הרצת 027) מחזירה `seo_autopilot:false` בלי לזרוק, כך שזרימות Pagey לא נשברות. `getAccountStatus(email, { entitlements: true })` מוסיף `entitlements: { pagey_pages: true, seo_autopilot }`; רק `GET /api/users/plan` מבקש זאת (getAccountStatus רץ גם בעת רינדור דפים ציבוריים ובמסלולי תשלום, ואין סיבה להוסיף להם שאילתה). `src/middleware/product.middleware.ts`: `requireProduct('seo_autopilot')` (401 ללא התחברות, 403 `code: product_required`), לא מחובר לשום נתיב קיים.
- **הרשמה:** כבר היום משתמש נוצר ב-`user_profiles` (authUser / ensureUserProfile) והרשמה מובילה ל-`/dashboard` בלי לדרוש יצירת דף — לא נדרש שינוי.
- **לקוח (מינימלי):** `components/SeoProductPanel.tsx` (פאנל זמני + `ProductSwitch`). ב-Dashboard: חשבון עם `seo_autopilot` **ובלי דפים** רואה רק פאנל "קידום בגוגל" (בלי כרטיסי דפים, "דף חדש" או ניווט "הדפים שלי"/"לידים"); חשבון עם **שני** המוצרים רואה בורר "Pagey – דפי נחיתה | קידום בגוגל". הגדרות וחיוב לא השתנו. עד שה-plan נטען (או אם נכשל) הדשבורד זהה למה שהיה.
- **כדי ליצור משתמש בדיקה** (אחרי הרצת 027, ב-Supabase SQL editor; מחליפים את האימייל):
  `INSERT INTO user_products (email, product, status, source) VALUES ('<email>', 'seo_autopilot', 'active', 'manual') ON CONFLICT (email, product) DO UPDATE SET status = 'active';`


## Part 43 — Stage 5.5.2: business search + live Audit (Google Places API (New))

Env: `GOOGLE_PLACES_API_KEY` (server only; never a Build variable). Without it the
`/api/seo/places/*` routes answer 503 `places_not_configured` and the UI says the search
is coming soon. Restrict the key to "Places API (New)" in Google Cloud and set a daily
quota cap there.

- `POST /api/seo/places/autocomplete` `{ input, sessionToken? }` → `{ suggestions }`
- `GET  /api/seo/places/:placeId/audit` → `{ audit }` (score 0–100, items, tips)
- Auth required (not product-gated: the Audit is the on-ramp). Cost guards: 40 req/min/IP and
  200 calls/day/account (in-memory, single instance).
- Places returns at most 10 photos and 5 reviews, so the photo count is a lower bound
  ("10+") until the GBP API is approved. Nothing is persisted yet (Stage 6.1 saves `place_id`).
- Checks: `npx ts-node --transpile-only scripts/test-places.ts` and `scripts/test-seo-controller.ts`.

### Audit v2 (Moshe, 2026-10-23)
- Score is RELATIVE: top ~10 same-type businesses within 5 km (Places SearchNearby, POPULARITY),
  medians of rating/reviews become the targets (floors: reviews>=20, rating 4.3–4.8). Review score is
  square-root-scaled; the bar is the 3rd most-reviewed competitor (top three), not the median. Fewer than 3 usable competitors, or any benchmark failure → fixed fallback targets
  (50 reviews, 4.5 ★), and the UI says so.
- Eight parameters: rating, reviews, photos, phone, website, hours, category, status.
- Every item carries `weDo` (+ `now`/`soon`) and `youDo`; the UI renders them with RoleTag
  ("אנחנו"/"אתם"). Mark `weDoAvailability: 'now'` only for what the product really does today.
- Customers with no Google profile are target customers: the search card has an "אין לי פרופיל"
  path (NoProfileGuide) that splits the steps between the customer and the product.


### Stage 6.1 — saved businesses (2026-10-23)
- `GET/POST /api/seo/businesses`, `DELETE /api/seo/businesses/:id` — gated by `requireProduct('seo_autopilot')`,
  max 3 per account, idempotent per (owner, place). Only `place_id` and the customer-confirmed business name are stored (Places terms forbid storing other Places content); the name is read from Google on save, never taken from the client.
- UI: "העסקים שלי" list (re-run Audit / remove) and a "connect this business" button under each Audit.
- Check: `npx ts-node --transpile-only scripts/test-seo-businesses.ts`.

### Stage 6.2 — Google reviews widget + review link (2026-10-23)
- `GET /w/reviews/:businessId` — public, iframe-able HTML. Resolves a saved business by its UUID (never a raw
  place id, so it cannot be used as an open Places proxy), requires the owner to hold `seo_autopilot`, then reads
  `reviews` LIVE from Places on every view. Nothing from Places is stored or cached (Places terms: only `place_id`
  may be kept); responses are `Cache-Control: no-store`, `X-Robots-Tag: noindex` (crawlers must not trigger billable fetches).
- Policy elements rendered: author avatar + name + profile link, link to the original review (`googleMapsUri`),
  "Google Maps" text attribution (`translate="no"`) inside the same bordered container, ordering note, translation flag,
  "Google does not verify reviews" note + `flagContentUri`. No `aggregateRating` / JSON-LD. TODO: swap the text
  attribution for the official Google Maps logo asset.
- Cost guards: 60 req/min/IP; per-business daily cap `REVIEWS_WIDGET_DAILY_CAP` (default 300) and total daily cap
  `REVIEWS_WIDGET_TOTAL_DAILY_CAP` (default 2000), in-memory. Over the cap, or if Google fails, the page degrades to
  only a "write a review" button (built from the stored place_id, no Google content). `reviews` is billed at the
  Places Atmosphere tier — watch the Google bill once real sites embed it.
- Dashboard: `ReviewsCard` (SEO panel) per saved business: review link (`search.google.com/local/writereview?placeid=`),
  WhatsApp share, QR, embed snippet (iframe) and a live preview. Reviews are requested from every customer, never filtered.
- Check: `npx ts-node --transpile-only scripts/test-reviews-widget.ts`.
### Stage 8.1 / 8.2a — content plan + copy-ready kits for external sites (2026-10-23)
- **Migration 028** (run in Supabase BEFORE relying on it): `seo_businesses.business_type / service_areas[] / long_tail_phrases[] / facts`,
  and `seo_content_kits` (RLS FORCE, cascade from the business). Deploy order is not critical: the new code never selects the new
  columns from the existing 6.1 paths, and every new route answers `503 plan_not_migrated` until 028 exists.
- Routes (all auth + `requireProduct('seo_autopilot')`, owner-scoped): `POST /api/seo/phrases/suggest`,
  `GET/PUT /api/seo/businesses/:id/plan`, `POST /api/seo/businesses/:id/content-kits`, `DELETE .../content-kits/:kitId`.
- Phrases are template-built from what the CUSTOMER typed (type + up to 5 areas → up to 5 phrases, interleaved across areas); no LLM,
  no Places data. Labels are charset-restricted (Hebrew/Latin/digits/few joiners) because they reach prompts and HTML.
- Kit = inverted pyramid (direct answer → ≤3 sections → ≤4 FAQ). The model gets only type/area/phrase/business name/facts, under the
  shared NO_FABRICATION rule (exported from ai.service). Enforced in code: any sentence containing a number that was not in the
  customer's facts/phrase is dropped (`kit.dropped` is shown to the user); output is shape-validated, length-capped, and rendered
  as escaped HTML + FAQPage JSON-LD (with `<` escaped) and plain text.
- Cost guards: 10 generations/day/account (`SEO_KIT_DAILY_CAP`), 20 kits per business.
- Dashboard: `ContentPlanCard` (type, areas, phrase suggestions, facts, save, generate, copy text/HTML).
- Check: `npx ts-node --transpile-only scripts/test-seo-content.ts`.

### Stage 8.2b — SEO child pages for customers with a Pagey page (2026-10-23)
- Routes (auth + `requireProduct('seo_autopilot')`, owner-scoped): `PUT /api/seo/businesses/:id/landing-page {pageId|null}`
  (links a saved business to one of the owner's PARENT pages; `seo_businesses.landing_page_id` already existed in 027),
  `GET/POST /api/seo/businesses/:id/child-pages`, `DELETE .../child-pages/:pageId`.
- A child (`parent_id` + `sub_slug`, migration 025) is created `published`, with `target_keyword` = the phrase, `slug` = `<parent slug>-<sub_slug>`
  (sub_slug = transliterated phrase; a 4-char suffix is added on a unique-index collision). It copies the parent's look, contact and images
  and replaces only hero, about, FAQ and meta tags. It shows only while the parent is published (inherited at read time).
- Same no-fabrication guarantees as the kits: the model sees only the parent's own copy + the customer's facts; sentences with unsupported numbers
  are dropped in code. (A real bug found by the tests: the `dropped` counter was read before the fields that increment it were evaluated.)
- Limits: 5 child pages per parent, one per phrase, 10 generations/day/account (shared with kits). A child that has leads cannot be deleted
  (`leads.landing_page_id` has no ON DELETE clause, and a customer must never lose an inquiry); the parent is never deletable through these routes.
- Dashboard: the "תוכן לחיפושים ספציפיים" card gains a page section (pick the page, create/view/delete per phrase).
- Check: `npx ts-node --transpile-only scripts/test-seo-child.ts`.

## Part 46 — Stage 9: page-tree check + lead tracking for customers' own websites

- `scripts/test-page-tree.ts` (unit) and `scripts/verify-9-1.sql` (live DB, wrapped in BEGIN…ROLLBACK, prints three PASS/FAIL notices) verify that parent/child landing pages and `business_id` leads behave as designed.
- External-site tracking: one line on the customer's site — `<script src="https://pagey.co.il/w/track.js" data-b="BUSINESS_ID" async></script>`. The snippet (ES5, no cookies, no personal data) listens for clicks on `tel:`, `mailto:` and WhatsApp links and sends only: type, page URL, referrer.
- `POST /api/seo/track/:businessId` is public, always answers 204 (no information leak), has an IP limiter plus a per-business daily cap (`SEO_TRACK_DAILY_CAP`, default 2000), and only records when the business exists and its owner holds `seo_autopilot`.
- Events are stored in `lead_events` with `business_id` and appear in `GET /api/landing/my-leads` next to the Pagey-page leads. They count clicks, not actual conversations.
- Dashboard: `ExternalSiteCard` shows the snippet with a copy button per saved business.
- Tests: `scripts/test-external-leads.ts`.

## Part 47 — Stage 9.2: monthly subscription for the Google-promotion product (OFF by default)

- **Nothing is charged until** `SEO_SUBSCRIPTION_ENABLED=true` **and** `SEO_PLAN_PRICE` (₪/month, VAT incl.) are set; `SEO_PLAN_NAME` is the name the customer sees. `SEO_SUBSCRIPTION_WEBHOOK_SECRET` protects the SUMIT trigger endpoint.
- Migration `030_seo_subscriptions.sql`: `seo_subscriptions` (state, one row per account) and `seo_subscription_events` (UNIQUE `sumit_payment_id`: one SUMIT payment can move a subscription once, ever). The entitlement stays in `user_products` (`source='sumit'`); a manual grant is never overwritten. Without the migration every endpoint answers "not enabled" and the sweep is a no-op.
- State machine (`services/subscriptionState.ts`, pure and unit-tested): pending → active (charge ok, +1 month from the later of now / period end) → past_due (charge failed; access continues for the 7-day grace) → canceled. Cancelling stops the SUMIT standing order and keeps access to the end of the paid period. A 6-hour sweep applies the time-driven transitions.
- Flow: `POST /api/seo/subscription/start` opens SUMIT's hosted page (monthly item) → browser returns to `GET /api/seo/subscription/return` → the payment is re-read from SUMIT server-to-server (`getPayment`) and must cover the plan price before anything is activated. `POST /api/seo/subscription/webhook?secret=…` (SUMIT trigger) is only a pointer: the same server-side verification applies. `POST /api/seo/subscription/cancel`, `GET /api/seo/subscription` (card data, no internal ids).
- Deleting an account first cancels its standing order. If SUMIT's cancel call fails, `needs_manual_cancel` is set and a `MANUAL ACTION` line is logged: a human must stop it in the SUMIT dashboard.
- **Before switching it on:** the recurring field names in `services/sumitRecurring.ts` are marked UNVERIFIED (taken from a third-party description of SUMIT's API). Do one real, small test charge (set `SEO_PLAN_PRICE=1`), confirm the standing order appears in SUMIT and renews, and confirm a trigger can be pointed at the webhook. Israeli ongoing-transaction rules (cancellation rights, disclosure, invoices) need a lawyer/accountant sign-off before real customers.
- Tests: `scripts/test-subscription-state.ts`, `scripts/test-seo-subscription.ts`.

## Part 48 — Public Audit (`/audit`), lead capture, WhatsApp concierge (OFF by default)

- **Public page** `/audit`: anyone searches a business, gets the same Audit score as the dashboard (`autocompleteBusinesses` + `auditPlace`, no login). `?snapshot=1&placeId=…` renders just the 1080×1350 share card.
- **Switched off until** `PUBLIC_AUDIT_DAILY_CAP` (audits per UTC day, all visitors) is set; unset/0 → `503`. Search cap = cap × 8. Per-IP hourly limits: 10 audits, 30 searches, plus the lead form. `AUDIT_LEAD_DAILY_CAP` (default 300) caps stored leads. These guards exist because every audit costs Google Places calls.
- **Places policy:** only `place_id` is stored (never Places content), results are not cached, the card shows "Google Maps" attribution. Consequence: every audit is a live Places call — cost control is the daily cap + a Google Cloud budget alert/quota (Moshe, task #6).
- **Leads** (migration `031_audit_leads.sql`, run it first; without it the endpoint answers "not migrated" and nothing breaks): name, mobile, place_id, business name, score, UTM, hashed IP (`AUDIT_IP_SALT`), plus `consent_at` + the exact `consent_text` shown. The consent box is **unticked by default** and must be `true` — marketing contact is only for people who agreed. Honeypot field `website`; 24h dedupe by phone + place. Admin list: `GET /api/admin/audit-leads`, shown in AdminDashboard.
- **Concierge button:** `CONCIERGE_WHATSAPP` (digits, 9–15) → a `wa.me` link, shown on the Audit, in the SEO panel and in the external-site card; hidden when unset.
- **Events** (dataLayer): `Audit_Started`, `Audit_Lead_Captured`, `Snapshot_Downloaded`, `Concierge_Clicked {location}`.
- Tests: `scripts/test-public-audit.ts`; `smoke-test.mjs` has `checkPublicAudit`. Browser e2e was run manually (PNG 1080×1350 for low/high/no-profile).

## Part 49 — Stage 6.3 groundwork: Google Business Profile connection settings

- Google approved the Business Profile API for Cloud project 34791725092 (300 requests/minute). The customer-facing connection (OAuth, reading calls / directions / website clicks) is **not built yet**; this part fixes the configuration names and gives the operator a safe way to check them.
- Settings (Coolify, runtime variables): `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_OAUTH_CLIENT_SECRET`, `GBP_TOKEN_ENCRYPTION_KEY` (exactly 64 hex characters = 32 random bytes, e.g. `openssl rand -hex 32`; it will encrypt customers' refresh tokens — changing or losing it forces every customer to reconnect, so keep a copy in a password manager). Optional `GBP_OAUTH_REDIRECT_URI`; default is `PUBLIC_API_URL` + `/api/seo/gbp/oauth/callback`, and it must match the OAuth client in Google Cloud character for character.
- Scope: `https://www.googleapis.com/auth/business.manage` (sensitive; until Google verifies the app it works in testing mode only: up to 100 test users, connection expires after 7 days).
- `GET /api/admin/gbp-config` (and a section in the admin dashboard) reports ok / warn / missing / bad per setting and the redirect URI in full. It never returns the secret or the key. It catches the usual paste mistakes: trailing newline, quotes, wrong length, `http://`, wrong path.
- Tests: `scripts/test-gbp-config.ts`.

## Part 50 — Dashboard v2 for the Google-promotion product (behind a flag)

- **Who sees it:** admin accounts by default; anyone else with `?dash=v2` (remembered in that browser; `?dash=v1` turns it off again). Everyone else sees exactly the old dashboard. `GET /api/users/plan` now also returns `isAdmin` (read-only hint; a failed lookup means "not admin").
- **What it is:** `client/src/dashboard/*` replaces the single stack of six cards with six views — Overview / My profile / Reviews / Content & pages / Inquiries / Plan & settings. The existing cards are reused unchanged inside the views (no logic touched: no billing, auth or Audit code).
- **Overview:** one plain-language status line, one "next step" card with one button (derived from the account: no business → connect; past-due payment wins), a 6-step journey (done / your turn / we're working / waiting) with who-does-what chips, "what's included" cards with "soon" items marked honestly, and this month's inquiries by channel.
- **Cost / policy:** the overview reads only existing endpoints (`/api/seo/businesses`, `/plan`, `/child-pages`, `/api/landing/my-leads`, `/api/seo/subscription`); it never calls Google Places. The Audit score is **not stored** (Places terms), so the overview asks the customer to press "בדוק עכשיו" instead of showing a number.
- **Design:** tokens in `dashboard.css` scoped to `.dv2` (brand navy/blue/shell, Heebo), one accent colour, green/coral only for status, white cards with soft navy shadows, motion respects `prefers-reduced-motion`, 44px targets, visible focus, AA text colours, mobile-first at 375px.
- **Not in v1 of v2 (stage 2):** a single overview for accounts holding both products (the product switch stays), restyling the old cards and the "my pages" / "leads" / settings tabs, per-business switching when a customer saved several businesses (the overview uses the first).
- Tests: `scripts/test-dashboard-journey.ts` (run with `npx tsx`, it imports the client ES module).

## Part 51 — Dashboard v2.1: two stages (setup checklist → ongoing) + new look

- **Stage 1, one-time setup (`derivePhase` = `setup`):** the Overview shows a readiness score ("מוכנות העסק", X of 7, with a tier label: בתחילת הדרך / בדרך הנכונה / כמעט שם / העסק מוקם) and a checklist. Seven steps: connect business (detected), first check vs. leaders, complete Google profile details, verify the profile, send the review link to a first customer, first search content (detected), lead tracking (tick, or detected from a real inquiry). Steps that happen outside Pagey are ticked by the customer ("סימנתי כבוצע"); done steps collapse into a "הושלמו" block.
- **Transition (`welcome`):** when all 7 are done the customer sees one card ("שלב 1 הושלם… עוברים לשלב השני") and presses a button, which stores `phase2_ack`. After that the checklist is never shown on the Overview again.
- **Stage 2, ongoing (`ongoing`):** this month's inquiries by channel, the recommendation of the month (failed payment first; no inquiries → share the review link; otherwise re-check against competitors), four recurring actions, and a "coming soon" strip. A "ההקמה שלי" tab/link opens the finished checklist for reference (and lets a tick be undone, which moves the customer back to stage 1).
- **Storage:** `migrations/032_seo_setup_steps.sql` (**run it once in Supabase**; RLS enabled+forced, no policies; service role only). `GET /api/seo/setup`, `PUT /api/seo/setup/:key` `{done}` (gated like the other SEO routes; only the six known keys). Until the table exists the API answers 503 `setup_not_migrated`, the dashboard falls back to this browser's localStorage and says "הסימונים נשמרים בדפדפן הזה בלבד".
- **Policy:** nothing from Google Places is stored or cached; the audit score is still not kept.
- **Look:** "field notebook" — 2px navy outlines, hard offset shadows, dotted-paper background, segmented readiness meter, large numerals, cyan highlighter on key words, stamp-style labels, one accent colour. Scoped to `.dv2`; AA contrast, 44px targets, reduced-motion respected.
- Tests: `scripts/test-dashboard-journey.ts` (`npx tsx`), `scripts/test-seo-setup.ts` (`npx ts-node --transpile-only`).

### Update (Part 51b): v2 is now the default for everyone, calmer look
- `client/src/dashboard/flag.ts`: dashboard v2 is on for every account. Escape hatch: `?dash=v1` (remembered per browser) shows the old dashboard; `?dash=v2` returns. Part 50's "admin only / opt-in" no longer applies.
- Look softened after feedback ("too loud"): no hard shadows, thin 1px outlines, plain light surface, no highlighter or stamps, regular weights, a quiet blue meter. Same layout and logic.

## Part 52 — `/seo-plan`: where a customer starts the monthly plan
- New public route `/seo-plan` (`client/src/pages/SeoPlan.tsx`). Signed out: a sign-in/sign-up button (`/login?next=/seo-plan`; Login now honours a same-site `?next=` path, default stays `/dashboard`). Signed in: shows plan name and price from `GET /api/seo/subscription`, and "התחלת מנוי ומעבר לתשלום" calls `POST /api/seo/subscription/start` and redirects to SUMIT. Other states: plan not open yet, already subscribed, product already granted manually (no payment needed), failed payment (renew).
- It cannot charge by itself; activation still happens only after the server verifies the payment with SUMIT.
- **Testing a payment:** use an account that does NOT already hold the product by a manual grant, otherwise the server answers "already has access" by design.

## Part 53 — Stage 6.3: connect Google Business Profile, show the numbers (OFF by default)
- **What the customer gets:** in the dashboard's "הפרופיל שלי" view, "חיבור חשבון גוגל" opens Google's consent page; afterwards the card shows the last 30 days: call clicks, direction requests, website clicks, impressions (Search + Maps, desktop + mobile). The overview gets an action card instead of the "coming soon" item. Disconnect revokes the token and deletes the row.
- **Switch:** `GBP_CONNECT_ENABLED=true` AND valid `GOOGLE_OAUTH_*` / `GBP_TOKEN_ENCRYPTION_KEY` (see Part 49). Until Google verifies the app (testing mode: ≤100 listed test users, connection expires after 7 days) only the owner should enable it.
- **Migration 033** (`gbp_connections`, RLS enabled+forced, no policies). Missing table → `503 gbp_not_migrated`, the dashboard simply hides the card.
- **Security:** the refresh token is AES-256-GCM encrypted (`src/services/gbpCrypto.ts`), never returned by any API or logged. The OAuth `state` is HMAC-signed, expires in 10 minutes and carries the account's email, so the public callback can only write for the account that started the flow. Scope `business.manage` is requested but the code only reads.
- **Data policy:** metrics are fetched live and not stored (only the encrypted token and the chosen location id). No Google Places content is involved.
- **Location choice:** saved choice, else the location whose `metadata.placeId` equals a business the customer saved, else the only one; with several and no match the customer picks (`PUT /api/seo/gbp/location`, validated against their own list).
- **Endpoints** (all under `/api/seo/gbp`, gated by `seo_autopilot` except the callback): `GET status`, `GET oauth/start`, `GET oauth/callback`, `POST disconnect`, `GET stats`, `PUT location`.
- **Not verified against live Google.** The request shapes follow Google's reference pages; tests (`scripts/test-gbp.ts`, `scripts/test-gbp-controller.ts`) use a simulated Google. First real run: Moshe's own account, then check the numbers against the Business Profile app.
- **Allow-list (Part 53b):** `GBP_CONNECT_ALLOWED_EMAILS` (comma-separated Pagey account emails) limits who is offered the connection while the Google app is in testing mode; empty = everyone. It is enforced on status, start, callback (via the signed state), stats and location choice.

## Part 54 — Admin: free access for testers
- **What it is:** a panel in `/admin` ("גישה חינם לבודקים"): type an email and a number of days (empty = no end date) and the account gets the Google-promotion product. It writes the same `user_products` row as the SQL grant (`source='manual'`). "סיום גישה" ends a manual grant immediately.
- **Rules:** the person must already have a Pagey account (otherwise 404); a paying SUMIT subscriber is never changed (409); days 1..3650.
- **Endpoints** (admin only, behind the admin password): `GET /api/admin/beta-access`, `POST /api/admin/beta-access {email, days?}`, `POST /api/admin/beta-access/revoke {email}`.
- **Test:** `npx ts-node --transpile-only scripts/test-beta-access.ts`.

## Part 55 — Feedback from testers/customers (migration 034)
- **What it is:** a quiet "משהו לא עובד, או יש לכם רעיון? ספרו לנו" link at the bottom of the Google-promotion dashboard. It opens a small form (kind: not working / idea / other + free text up to 2000 chars). Admin sees the list in `/admin` ("משוב מבודקים") and can mark messages read.
- **Run once:** `migrations/034_seo_feedback.sql` (RLS enabled+forced, no policies). Before it runs the form answers 503 and the admin list says the table is missing.
- **Limits:** per-IP 10/min, per-account 10 messages per 24h. `page` is a short view label, never a URL.
- **Endpoints:** `POST /api/seo/feedback` (needs `seo_autopilot`), `GET /api/admin/feedback`, `POST /api/admin/feedback/:id/seen`.
- A new message also triggers an owner alert when alerts are on (Part 56).

## Part 56 — Owner alerts on server errors
- **What it is:** when any request ends with HTTP 500, or a tester sends feedback, the owner gets a short message. **OFF** unless `ALERTS_ENABLED=true`.
- **Channels:** `ALERT_WEBHOOK_URL` (https; JSON `{text, content}` so Slack/Discord/Make/Zapier receivers work) and/or email to `ADMIN_ALERT_EMAIL` through Resend (`RESEND_API_KEY`). A failing channel is logged and ignored.
- **Spam guard:** the same alert at most once per 15 minutes, 30 per hour in total. Messages hold method + path (no query string), status or a trimmed line. No bodies, tokens or customer data (feedback alerts include the sender's email and the first 200 chars of the message, on purpose).
- **Not covered:** a crash that kills the process (the container restarts) is not reported by this; use Coolify's own notifications for that. 502/503 are not alerted (expected cases like the Google quota).
- **Test:** `npx ts-node --transpile-only scripts/test-feedback-alerts.ts`.

## Part 57 — Google Tag Manager / Pixel hookup (OFF until `GTM_CONTAINER_ID`)
- **What it does:** the events the site already pushes to `window.dataLayer` (`Audit_Started`, `Audit_Lead_Captured`, `Snapshot_Downloaded`, `Concierge_Clicked`, wizard steps) now have somewhere to go. Set `GTM_CONTAINER_ID=GTM-XXXXXXX` in Coolify (runtime, no rebuild; Redeploy) and build the Pixel/Google tags inside the GTM container itself.
- **Consent first:** on `/` and `/audit` only, a small bar asks "אישור / לא תודה". Nothing is loaded before "אישור"; the choice is remembered in the browser (`pagey_marketing_consent`). Never loaded on `/dashboard`, `/admin`, `/seo-plan`, customer pages (`/p`, `/b`), login or legal pages.
- **No personal data in events** (existing rule in `client/src/lib/track.ts`).
- **Privacy policy:** section 11 now says measurement tools may load on the public pages after consent. **Needs a legal read before launch.**
- **Test:** `NEXT_PUBLIC_SUPABASE_URL=http://localhost:1 SUPABASE_SERVICE_ROLE_KEY=fake npx tsx scripts/test-gtm.ts`; browser behavior was checked with Playwright (banner only with an id; accept loads, decline does not, remembered choice loads, `/privacy` and `/login` never load).

## Part 58 — Stage 7: review requests (migration 035)
- **What the customer gets:** in the dashboard's "ביקורות" view, a card "בקשות ביקורת מלקוחות": add a happy customer (first name + Israeli mobile), tap "שליחה בוואטסאפ", and WhatsApp opens with a ready personal message and the Google review link. After a week the same row offers one reminder. "כתב/ה ביקורת" and delete are one tap.
- **Deliberate design:** Pagey sends nothing. Every message leaves from the owner's own WhatsApp, one person at a time. No provider, no bulk send, no consent flow needed on our side. Fully automatic sending would need a WhatsApp Business provider and proof of each customer's consent; that is a separate decision.
- **Rules (enforced on the server):** at most one request and one reminder per person, a week apart; never a third message. 200 people per business. Same phone twice → 409. Israeli mobile numbers only (`05X…`), stored as `9725XXXXXXXX`. Only the owner of the business can read or change its rows.
- **Data:** first name + phone only (migration 035, RLS enabled+forced, no policies). Deleting a person, a business or the account removes the rows. **Terms/Privacy should mention that owners may store their own customers' names and numbers here (Pagey as processor) — needs a legal read.**
- **Run once:** `migrations/035_review_requests.sql`. Before it runs the card says the tool is not enabled yet (503).
- **Endpoints** (gated by `seo_autopilot`): `GET/POST /api/seo/review-requests`, `POST /:id/sent`, `POST /:id/reviewed`, `DELETE /:id`.
- **Tests:** `npx ts-node --transpile-only scripts/test-review-requests.ts`, `npx tsx scripts/test-review-msg.ts`; browser check at 375px with a mocked API (add, bad phone error, WhatsApp URL, status change).

## Part 59 — "Powered by Pagey" under the reviews widget
- **What it is:** a small line under the embeddable reviews widget: "בדיקה חינמית לפרופיל שלכם בגוגל: Powered by Pagey", linking to `/audit?utm_source=widget&utm_medium=reviews&utm_campaign=<first 8 chars of the business id>`. The Audit lead form already stores `utm_source` / `utm_campaign`, so `/admin` → "פניות מה-Audit" shows which business's widget brought each lead.
- **Placement:** below the Google content box, never inside it (Places policy keeps our own content visually separate from Google's). Also on the fallback view, not on the "unavailable" view.
- **No referral credits** are attached: credits were already abused through self-referral (see the referral notes above), so this is attribution only.
- **Switch:** `WIDGET_CREDIT_ENABLED=false` hides it everywhere. Open decision: whether paying customers may remove it (today it is global).
- **Test:** `scripts/test-reviews-widget.ts` (utm tags, placement, fallback, off switch, sanitized id).

## Part 60 — Monthly summary email to customers (migration 036, OFF until switched on)
- **What the customer gets:** once a month a short email: inquiries last month vs. the month before, how many review requests they sent, one concrete next step, and a button to the dashboard. Sent only to accounts with an active `seo_autopilot` entitlement.
- **When:** an hourly sweep (`startDigestSweep`) sends only on days 2–7 of the month (Israel time), at most once per account per month. The `(email, month)` pair is claimed in `seo_digest_log` BEFORE sending, so a restart or overlapping run cannot double-send; a failed send releases the claim so the next hour retries.
- **Unsubscribe:** every email carries a link and a one-click header. The link is signed (HMAC with `DIGEST_SECRET`, never expires). `GET` only shows a confirm page; `POST` applies it, so mail scanners that open links cannot unsubscribe anyone.
- **Switch on:** set `DIGEST_SECRET` (long random string), `RESEND_API_KEY`/`RESEND_FROM_EMAIL`, then `MONTHLY_DIGEST_ENABLED=true` in Coolify and Redeploy. Default is off.
- **Run once:** `migrations/036_monthly_digest.sql` (RLS enabled+forced, no policies).
- **Admin:** `/admin` → "מייל חודשי ללקוחות": preview any account's email, or send a test to yourself (never to the customer). Endpoints `GET /api/admin/digest/preview?email=`, `POST /api/admin/digest/test`.
- **Legal:** Terms/Privacy should mention the monthly service email and the unsubscribe. **Needs a legal read.**
- **Test:** `npx ts-node --transpile-only scripts/test-digest.ts` (month bounds, window, token tampering, escaping, once per month, retry after failure, unsubscribe GET vs POST).

## Part 61 — Task #8: public Audit extras and review replies (migrations 037, 038)
- **AI readiness (`/audit` only):** four ✓/✗ checks on the business website that Google lists: (1) `robots.txt` does not block OAI-SearchBot, PerplexityBot, Googlebot, Bingbot (per-bot, longest-match rules, Allow wins ties); (2) real text in the HTML without JavaScript (300+ visible characters); (3) LocalBusiness JSON-LD (including sub-types); (4) prices and service areas written as visible text. Each failure says why and how to fix. An unreachable site, a missing website or a timeout never breaks the audit: the block only says it could not check. The result does not change the score. Code: `src/services/aiReadiness.ts`. Switch: `AUDIT_AI_READINESS_ENABLED=false`.
- **SSRF safety:** the website URL comes from the Google profile, so it is untrusted. `src/services/safeFetch.ts` allows only http(s) on ports 80/443, no credentials, no localhost/.local/.internal; every resolved address must be public and the check runs inside the socket's own DNS lookup (no rebinding window); redirects are followed by hand (max 3) and re-validated; 4 s timeout, 400 KB cap, no decompression; nothing is stored.
- **Category check:** one line "המתחרים מוגדרים כ-X ואתם כ-Y" (or "same"), comparing our primary category with the primary category of the 3 most-reviewed nearby businesses that list our category among their types. Only place_id-level data is used and nothing is stored (Places policy). Missing data → the line is skipped silently. **Cost:** this is one extra Nearby Search call per public audit; it requests `userRatingCount`, so it bills at the same Enterprise tier as the existing benchmark call (check the current SKU price and the free monthly cap in Google Cloud). Turn off with `AUDIT_CATEGORY_CHECK_ENABLED=false`. The dashboard audit is unchanged.
- **Review request with service (migration 037):** the owner can save up to 8 services per business (40 characters each, no links). Pressing "שליחה בוואטסאפ" shows the services as buttons (or "בלי לציין שירות"); the WhatsApp text then says "...ביקורת קצרה בגוגל על <שירות>". The customer writes and sends the review themselves; the text never suggests what to write. Stored in its own table so the businesses list keeps working before the migration runs.
- **Unanswered-review alert (migration 038, needs `ALERTS_ENABLED=true`, `DIGEST_SECRET`, `RESEND_API_KEY`):** every 12 hours, for customers with a connected Google profile and an active product, a review that has no reply and is 5–30 days old gets a draft reply (by star rating, first name only, no invented details) and one email to the owner. In the dashboard "ביקורות" view a card shows the review (fetched live from Google, never stored), the draft in an editable box, and three buttons: publish to Google, copy, skip. **Nothing is published without the owner pressing publish; the text sent is exactly what is in the box.** Idempotent: `(owner_email, review_id)` is claimed before any email, so a review is alerted once, ever; a failed email is retried for 3 days; at most 5 new drafts per account per sweep. No review text is stored (only id, stars, first name, date, our draft).
- **Not verified against live Google:** listing reviews and posting a reply use the My Business API v4, and the Business Profile API quota is 0 until Google approves access (the sweep then logs "google quota pending" and moves on; the dashboard card says the interface is pending and offers copy). Covered by tests with fake Google responses only. Verify after approval.
- **Unsubscribe:** the same signed link now stops both the monthly summary and these alerts ("סיכומים והתראות במייל").
- **Tests:** `npx ts-node --transpile-only scripts/test-ai-readiness.ts`, `scripts/test-business-services.ts`, `scripts/test-review-alerts.ts`, `scripts/test-public-audit-full.ts`, `scripts/test-gbp.ts`, `scripts/test-digest.ts`; `npx tsx scripts/test-review-msg.ts`. Browser checks at 375px with a mocked API: audit blocks (ok / unreachable / no website), service chooser and edit, draft publish and skip.

---

## Part 62 — Task #9: journey from Audit to activation (migration 039)

- **Flow:** `/audit` (public) shows the score and the **full recommendations list sorted by impact on the score** (why it matters, how to fix, and "נטפל בזה בשבילך אחרי ההרשמה" only where the product really does it) -> "פתחו חשבון וחברו את העסק" -> `/login?mode=signup&next=/start` -> `/start`: pick the business (carried from /audit as a Google place id only) -> recommendations (the audit is **rerun by place id**; no score or business data is saved) -> activation.
- **State machine (server side, `seo_journey`):** `registered -> setup -> ready_to_activate -> active_beta | active`. The last two are derived from the entitlement (`user_products`), so there is one source of truth for access. The dashboard shows a "continue setup" banner until the customer is active.
- **Payment flag, no data-model change when flipped:** `PAYMENT_GATE_ENABLED=false` (default): the button "הפעל (בטא, ללא תשלום)" activates. With `BETA_SELF_ACTIVATION=true` it grants access at once (manual grant for `BETA_ACTIVATION_DAYS`, default 90) and records `beta_activated_at`; with it `false` (default) it only records the request (`activation_requested_at`) and you grant access by hand. `PAYMENT_GATE_ENABLED=true`: the activate call answers 402 and the page goes to `/seo-plan`; the account becomes active only after the verified SUMIT webhook. Covered by `scripts/test-journey.ts`.
- **Note:** a manual grant blocks starting a SUMIT subscription until it expires or is revoked (existing, deliberate behavior).
- **Funnel log (`journey_events`):** events `audit_started, audit_completed, recs_viewed, lead_captured, signup, setup_step_completed (step_id), setup_completed, activation_viewed, activated_beta, payment_started, payment_succeeded, day7_active, day30_active`, with an anonymous random id (so an /audit visit links to the account created from it), first-touch source/UTM, and a small props allow-list (the server drops anything else). Milestones are recorded once per account (unique index). **Server-side operational collection to our own database, no third party; GTM stays behind the consent bar.** Needs legal review (anonymous id in localStorage + funnel log) before launch; deploy early so data accumulates.
- **Tests:** `npx ts-node --transpile-only scripts/test-journey.ts`; `npx tsx scripts/test-recommendations.ts`. Browser check at 375px with a mocked API.

## Part 63 — Task #10: admin dashboard in tabs, manual premium tracking, system health (migration 040)

- **Tabs (`/admin`):** סקירה, משפך, משתמשים, הכנסות, בריאות מערכת, פידבק, דפי נחיתה (Pagey). The old Pagey sections moved under their tab (landing-page revenue/traffic/pages stay in "דפי נחיתה"; payments to review and coupons in "הכנסות"; the free-access grant and all registered users in "משתמשים"; audit leads in "משפך"; digest preview and the Google config check in "בריאות מערכת"). The chosen tab is remembered per browser tab (sessionStorage).
- **Endpoints (admin only, behind the admin password):** `GET /api/admin/seo/{overview,funnel,users,revenue,health,feedback}`, `PUT /api/admin/seo/manual-premium`. All numbers are computed in `src/services/adminOps.ts` (pure, tested); the controller only loads rows.
- **Overview:** signups in the last 7 days vs the 7 before, finished setups, active customers (beta/paying), stuck accounts (registered or in setup, no progress for 48 hours), MRR toward the ₪2,500 goal, active alerts.
- **Funnel:** Audit visitors (distinct anonymous ids) → registered → setup started → setup finished → activated, with conversion from the previous stage (shown as "—" when registered exceeds Audit visitors), median time between stages, split by source/UTM, 8 weekly cohorts (week starts Sunday).
- **MRR** = active/past-due SUMIT subscriptions + manual premium rows that are **active and have a price written down**. There is **no default price** anywhere (₪500 is only a number the owner may type). Manual premium is **tracking only** (status active/paused/ended, last date the Google card was updated by hand, free monthly price, note); nothing is sent to Google or SUMIT, and there is no queue.
- **System health:** DB check, Places calls this month per SKU against the free caps (Autocomplete 10,000 / Details 1,000 / Nearby 1,000, alert at 80%), last run of each background sweep (digest, review alerts, subscriptions), SUMIT webhook result, charge failures (7 days), GBP connections needing reconnect and quota state ("pending" after Google answers 429), 5xx rate over 24 hours (in memory: resets on redeploy). The renewal/draft sweeps are Kobi's and have no heartbeat yet.
- **Owner alert by email/webhook:** `startHealthAlertSweep` (hourly, only with `ALERTS_ENABLED=true`) sends one alert per problem for Places ≥80%, a failing job, a failing SUMIT webhook, a DB failure, or 5xx ≥5% (at least 20 requests). It uses the existing `notifyOwner` limits (same alert at most once per 15 minutes).
- **Feedback tab:** the feedback inbox, Concierge WhatsApp clicks (new event `concierge_clicked`), and the biggest gap found per Audit (new prop `top` on `recs_viewed`: the key of the first recommendation).
- **Beta is single-use (follow-up to Part 62):** with `BETA_SELF_ACTIVATION=true` the account gets `BETA_ACTIVATION_DAYS` (default 90). After it ends the access simply expires; a new "activate" click now returns `409 beta_ended` instead of granting another round. No pre-expiry notice or continuation path exists yet (planned in #11).
- **Migration 040 (run once, re-runnable):** `seo_manual_premium`, `places_usage` + function `bump_places_usage` (execute revoked from public roles), `job_heartbeats`; RLS enabled+forced, no policies. Until it runs, the tabs still load and say so (Places and job panels show "not tracked", manual premium save returns an error).
- **Tests:** `npx ts-node --transpile-only scripts/test-admin-ops.ts`, `scripts/test-journey.ts`. Browser check with a mocked API: every tab loads, filters work, saving manual premium sends the right body, no horizontal scroll at 375px.

## Part 64 — Task #12: a business with no Google profile yet (migration 041)

- **Where:** `/start` step 1. The existing "אין לי פרופיל בגוגל מפות" guide (`NoProfileGuide`, also on the public `/audit`) now has, **only when signed in**, a short form: business name + "ממשיכים בלי פרופיל". The public Audit is unchanged.
- **State:** `seo_journey.profile_state = 'pending_verification'` (+ `pending_name`, `profile_pending_at`). The stage machine is unchanged: the account goes `registered -> setup`, finishes the setup (`completeSetup` accepts a pending profile in place of a `place_id`) and can be activated normally (free beta, or payment if the gate is on). Pending verification **never blocks** the rest of the setup.
- **While waiting:** a "מתכוננים בזמן שהפרופיל ממתין" screen: category, short description, hours and phone, 5-10 photos. "נכין לכם טקסטים" is marked **בקרוב** (honest: not built yet). Nothing is promised about writing to Google.
- **Connecting later:** picking the business in the search box (on that screen, or on the "החשבון פעיל" screen) calls the normal `PUT /journey/business`, which clears the marker and keeps the stage. New route: `PUT /api/seo/journey/profile-pending { name }` (2-80 characters, control characters and `<>` removed; `bad_name` / `has_business` errors).
- **Admin:** the users tab shows a "ממתין לאימות פרופיל" badge (the typed name is the tooltip).
- **Migration 041** (run once, re-runnable): only `ADD COLUMN IF NOT EXISTS` on `seo_journey`. Until it runs everything keeps working: reads fall back to the old columns and only the new path is unavailable (saving it returns an error).
- **Events:** `setup_step_completed` with `step_id=profile_pending` (once). No name in the event.
- **Tests:** `npx ts-node --transpile-only scripts/test-journey.ts`, `scripts/test-admin-ops.ts`. Browser check at 375px with a mocked API: guide → form → waiting screen → finish → activate → connect later.

---

## חלק 65 – שדרוג "וואו" לדף הלקוח (עיצוב v2, מאחורי `?design=2`)

- **מה השתנה:** `client/src/pages/LandingViewer.tsx` בלבד (כ-260 שורות). השינוי פעיל **רק** כשכתובת הדף מסתיימת ב-`?design=2`; בלי הפרמטר הדף נראה בדיוק כמו קודם. כך אפשר להשוות על דפים אמיתיים ולהחליט מתי להפוך את v2 לברירת מחדל.
- **כרטיסיות במקום מספרים:** שירותים ותהליך מוצגים כרטיסים עם אייקון (בלי מספרי 1,2,3), הרמה והצללה בריחוף, פס צבע עליון. בתהליך יש מספר "מים" חלש ברקע וחיצי חיבור בין הכרטיסים (עד 4 שלבים). נתיבי העריכה (`services.i.title` וכו') נשמרו.
- **מעברים חלקים בגלילה:** כל קטע אחרי ה-hero "עולה" מעל הקודם עם פינות מעוגלות והופעה הדרגתית; פס התקדמות דק מתחת לכותרת. מכבד `prefers-reduced-motion`.
- **Hero:** תמונת הרקע חצי שקופה (שקיפות ~32%, מיזוג luminosity עם גרדיאנט המותג) עם זום איטי, אורבים נעים, כותרת גדולה וכפתור ממוסגר. אין כרטיס זכוכית; ללא תמונה נשאר גרדיאנט נקי. לא פעיל במצב עריכה, ב-hero מסוג fullbleed (luxury) או במבני split/bento/editorial.
- **כותרת ובועת וואטסאפ:** הכותרת שקופה מעל ה-hero והופכת לזכוכית אחרי גלילה; הבועה הופכת לכפתור "דברו איתנו" שקופץ פנימה (בסמארטפון נשארת עיגול). כל ההפניות, `handleCtaClick` ומעקב הלידים ללא שינוי.
- **לא נגענו ב:** שרת, JSON-LD/SSR, דשבורד, קוד ה-autopilot.
- **בדיקה:** `tsc` נקי בקובץ (שגיאת `html-to-image` ב-`AuditSnapshot.tsx` קיימת מקודם ובאה מחבילה שחסרה ב-node_modules המקומי), build ב-vite ותמונות מסך דסקטופ+מובייל על דף דמו.

---

## חלק 66 – "וואו" סבב 2: מספרים שרצים ופרלקסה ב-hero (עדיין מאחורי `?design=2`)

- **מספרים שרצים:** בכרטיסי היתרונות, כשהכותרת מכילה מספר (למשל "ניסיון של 12 שנה"), המספר מוגדל וסופר מ-0 כשהוא נכנס למסך (`CountUp`, `parseStat` ב-`LandingViewer.tsx`). המספר נלקח רק מהטקסט שה-AI כתב. מספרים ארוכים (7 ספרות ומעלה, כמו טלפון) לא נספרים. עד כניסה למסך מוצג המספר הסופי, כך שאם הזיהוי נכשל לא רואים "0".
- **פרלקסה ב-hero:** תמונת הרקע נעה לאט מהגלילה, והטקסט דוהה ועולה כשהקטע הבא עולה מעליו (`useScroll` + `useTransform`).
- **נגישות ובטיחות:** כבוי ב-`prefers-reduced-motion`; לא פעיל במצב עריכה; בלי `?design=2` אין שינוי.
- **בדיקה:** `tsc` ו-build נקיים, צילומי מסך על דף דמו.

---

## חלק 67 – עיצוב v2 הופך לברירת מחדל לדפים חדשים

- **כלל:** דף שנוצר ב-3.11.2026 (UTC) ואילך מוצג ב-v2 אוטומטית (`DESIGN_V2_FROM` ב-`LandingViewer.tsx`, לפי `created_at` שהשרת כבר מחזיר). דפים קיימים נשארים בעיצוב הקודם.
- **דריסה ידנית:** `?design=2` מכריח v2 על כל דף; `?design=1` מכריח את העיצוב הקודם (למשל להשוואה או אם לקוח מעדיף).
- **דפי ילד (SEO/autopilot):** לעולם לא עוברים ל-v2 אוטומטית (`parent_id`), כדי לא לשנות את תוצרי ה-autopilot של איציק. עדיין אפשר לראות אותם ב-v2 עם `?design=2`.
- **שינוי בקוד:** קובץ לקוח בלבד, ללא שינוי בשרת או במיגרציות. החלפת התאריך או החלת v2 על כל הדפים = שינוי קבוע אחד.
- **בדיקה:** 5 תרחישים בדפדפן (דף ישן, חדש, חדש עם `?design=1`, ילד חדש, ישן עם `?design=2`) נתנו בדיוק את התוצאה הצפויה; `tsc` נקי בקובץ.

---

## חלק 68 – עיצוב v2 על כל הדפים הקיימים

- **החלטה (3.11.2026):** אין עדיין לקוחות משלמים, ולכן v2 הוא ברירת המחדל לכל הדפים, גם ישנים. `DESIGN_V2_FROM` הוגדר ל-1970, ודף בלי `created_at` נחשב גם הוא v2.
- **ללא שינוי:** דפי ילד (SEO/autopilot, `parent_id`) נשארים בעיצוב הקודם; `?design=1` מחזיר את העיצוב הקודם לכל דף, `?design=2` מכריח v2.
- **חזרה אחורה:** העלאת `DESIGN_V2_FROM` לתאריך (למשל 2026-11-03) מחזירה את הדפים הישנים לעיצוב הקודם. שינוי בקובץ לקוח בלבד.
## חלק 69 – ניסוחי "אחריות" שנוצרו בדפי הלקוחות (לפי הוראת אבי, 3.11)

- **סריקה:** דפי השיווק (`MarketingLanding`), `LandingViewer` והמסמכים המשפטיים נקיים מהבטחת דירוג, "עדכון אוטומטי בגוגל" או אחריות לתוצאה. כל ההופעות של "אחריות" שם הן הגבלות אחריות משפטיות תקינות.
- **נמצא ותוקן ב-`src/services/ai.service.ts`:** תוכן ברירת מחדל והדוגמאות בפרומפט כללו "100% אחריות", שאלה "האם יש אחריות? כן…", "תשלום אחרי תוצאה" ו"עשרות לקוחות מרוצים". אלה טענות שהעסק לא אמר ונכתבות בשמו. הוחלפו בניסוחים ניטרליים, ונוסף כלל בפרומפט שאוסר אחריות, החזר כספי, "תשלום אחרי תוצאה" או הבטחת תוצאה/דירוג אלא אם נכתבו בקלט.
- **לא שונה:** "נחזור תוך 24 שעות" ו"מגיבים תוך שעות" בתוכן ברירת המחדל (התחייבות זמן, לא תוצאה); אפשר לרכך בהמשך. דפים שכבר נוצרו לא מושפעים.
- **בדיקה:** `tsc` של השרת נקי. שינוי בקובץ שרת בבעלות Pagey בלבד, בלי מיגרציה ובלי משתני סביבה.
## חלק 70 – עמוד שיווק `/seo` (משימה #15, קובי)

- **מה נבנה:** `client/src/pages/SeoLanding.tsx` (קובץ חדש) לפי האפיון של דוד (marketing #14) ותיקוני אבי: פתיחה עם כפתור "בדוק את העסק שלך בחינם" ודוגמת כרטיס מסומנת "דוגמה להמחשה בלבד", מה הבדיקה נותנת, איך זה עובד (מי עושה מה), קידום הוגן, שני מסלולים בלי מחיר, מוכנות לתשובות AI, 8 שאלות נפוצות וסיום. כותרת ותיאור ב-Helmet ו-`FAQPage` בסכמה (JSON-LD). טקסט גלוי, מובייל קודם, RTL.
- **כללי תוכן שנשמרו:** בלי מחיר, עדויות, הבטחת דירוג, אחריות או "עדכון אוטומטי בגוגל"; בלי "SEO"/"פרופיל"/GBP בטקסט ללקוח; בלי לוגו גוגל; "המידע שלך נשאר שלך" בלבד (בלי הבטחת ייצוא עד שיאומת); "אנחנו מעדכנים" בפרימיום מסומן לבדיקה משפטית של משה לפני עלייה. "כמה פרמטרים בודקים" לא נכלל עד שהמספר יאומת.
- **אירועים (`dataLayer` דרך `lib/track`):** `seo_page_view` (עם UTM), `seo_scroll_50/90`, `seo_cta_audit_click {location}`, `seo_plans_view`, `seo_plan_click {plan}`, `seo_faq_open {question_id}`, ו-`Concierge_Clicked {location:'seo'}`. הכפתורים מובילים ל-`/audit?utm_source=seo_page`. כפתור הוואטסאפ של הפרימיום נעלם כשאין `CONCIERGE_WHATSAPP`.
- **עדיין לא מחובר (קבצי gate, ממתין לאישור אבי):** (1) נתיב `/seo` ב-`client/src/App.tsx`; (2) `/seo` ב-`marketingPath` ב-`client/src/lib/gtm.ts` כדי ש-GTM ייטען אחרי הסכמה. עד אז העמוד לא נגיש.
- **הערה:** האקורדיון בשאלות הנפוצות הוא `<details>` מקורי, כך שהתוכן קיים ב-DOM גם בלי JavaScript. העמוד נטען בצד הלקוח; אם רוצים HTML מוכן מהשרת (כמו בדפי הנחיתה) זה שינוי נפרד.

---

## חלק 71 – חיבור `/seo` (אושר על ידי אבי, כולל קובץ של איציק)

- `client/src/App.tsx`: נתיב ציבורי `/seo` → `SeoLanding`. `client/src/lib/gtm.ts`: `marketingPath` כולל `/seo`, כך ש-GTM נטען בעמוד רק אחרי הסכמה (`/seo-plan` נשאר מחוץ לרשימה). `scripts/test-gtm.ts` עודכן.
- אין מיגרציה ואין משתני סביבה חדשים.

## חלק 75 – ניסוח, נגישות ובדיקות (fix/copy-a11y-tests)

- **ניסוח ללקוחות:** "פרופיל" / Business Profile / GBP / SEO הוחלפו ב"כרטיס העסק שלכם בגוגל" (לשון רבים) בכרטיסי הלקוח, באימיילים ובהודעות שרת. הוסרו ניסוחים שרומזים על דירוג ("משפרות את הדירוג", "קובע באילו חיפושים תופיעו", "מהגורמים החזקים ביותר בדירוג") ונוסחו מחדש כעובדה ניטרלית. "ניטור", "ווידג'ט", "Testimonials" ו"דפי חיפוש" פושטו. "נעקוב ונתריע" הוסר או סומן "בקרוב". "בפחות מ-60 שניות" הפך ל"בדקה בערך" (כולל תגיות העמוד). פורמט מחיר אחיד `₪249` במקומות הפשוטים; המספרים לא שונו.
- **תשובות לביקורות (`ReviewDraftsCard` + `reviewDrafts.controller.ts`):** השרת מחזיר `canPublish` רק כשהחיבור לגוגל הצליח לאחרונה (פעימת `gbp_google`). כל עוד המכסה ממתינה, הכרטיס מציג רק "העתקת התשובה" והנחיה להדביק בכרטיס העסק; כפתור הפרסום מופיע רק כש-`canPublish` אמת. הודעות השגיאה ומייל ההתראה לא מבטיחים פרסום.
- **דליפה טכנית:** נוספה `client/src/lib/authErrors.ts` (תרגום שגיאות התחברות לעברית). `Login`, `ResetPassword` ו-`SetPasswordCard` לא מציגים עוד טקסט אנגלי גולמי או "Supabase"; `GbpCard` לא מציג עוד `stats.detail`.
- **תוכן ברירת מחדל של ה-AI (`getMockContent`):** תבנית ניטרלית בלי "עסק מוביל", שנות ניסיון, "תוצאות מיידיות", הבטחות זמן, תגי אמון או מספרים. מנגנון המקום-שומר לעדויות נשאר (מסונן מהמבקרים).
- **נגישות:** `htmlFor`/`id` ב-Login וב-ResetPassword, `noValidate` בטפסי Login, `role="alert"` בשגיאות (Login, CouponField, SeoSubscriptionCard), `aria-expanded` באקורדיון השאלות ובכפתור הגדרת הסיסמה, תיבת החיפוש ב-`BusinessAuditCard` כ-combobox/listbox/option עם ניווט מקלדת ואזור `aria-live`. ניגודיות: `text-slate-400` → `600` בטקסטים קטנים בקבצים שנגענו בהם, כפתור WhatsApp עם טקסט כהה על הירוק.
- **בדיקות:** `npm test` מריץ את כל `scripts/test-*.ts` עם `npx tsx` (`scripts/run-all-tests.mjs`), מספק משתני Supabase דמה רק אם חסרים, ויוצא עם קוד שגיאה בכל כשל. תוקנו: ספירת קריאות `rpc` כקריאות Places (`test-places`, `test-reviews-widget`), תאריכים קבועים (`test-external-leads` נגזר מ"עכשיו"), סדר טעינת env תחת tsx (`scripts/_env-seo-subscription.ts`), וטבלת `journey_events` חסרה במוק של `test-seo-subscription` (מקור הלוג `[JOURNEY] event crashed`; הקוד האמיתי לא קורס).
- **מיגרציה 003:** נעשתה אידמפוטנטית (בדיקה ב-`information_schema.columns` לפני שינוי שם העמודה, והסרת האילוץ לפני יצירתו). אין מיגרציות חדשות ואין משתני סביבה חדשים.
- **תלויות:** `npm audit fix` (ללא `--force`) בשרת. נשארו 2 פגיעויות בינוניות ב-`nodemon`/`minimatch` (כלי פיתוח בלבד); התיקון דורש שדרוג major ולכן לא בוצע.

## חלק 72 – תיקוני מסלול ההקמה ולוח הניהול (race ב-`/start`, חיבור העסק, יצירת קשר, "מה לעשות היום")

- **מיגרציה חדשה: `migrations/042_flow_and_admin.sql`** (אידמפוטנטית, רק `ADD COLUMN IF NOT EXISTS`): `seo_journey.business_linked_at` ו-`audit_leads.handled_at`. **אין משתני סביבה חדשים.** בלי המיגרציה הכול ממשיך לעבוד: חיבור העסק לדשבורד מדלג (לא מוסיף עסק), הסימון "טופל" לא נשמר, ומונה הפניות בלוח הניהול מציג "—".
- **Race ב-`/start`:** `start()` מוודא קודם ששורת `user_profiles` קיימת (`ensureUserProfile`, ללא דריסה של שורה קיימת) ואם הכנסת `seo_journey` נכשלה ב-FK (23503) מנסה פעם נוספת. `ensureUserProfile` ו-`POST /api/users/auth` מזהים כעת הפסד במרוץ (23505) וקוראים את השורה שנוצרה במקום להחזיר 500. ב-`StartJourney.tsx`: ניסיון חוזר אוטומטי אחד, ואחריו הודעה ידידותית וכפתור "נסו שוב".
- **חיבור העסק מ-`/start` לדשבורד:** שירות חדש `journeyBusiness.service.ts` מעתיק את `seo_journey.place_id` ל-`seo_businesses` (הטבלה שהדשבורד קורא) פעם אחת: בהפעלה, וגם בטעינת `GET /api/seo/businesses` (כך גם חשבון שהופעל ידנית על ידי מנהל מקבל עסק מחובר). רק `place_id` מגיע מהמסלול; השם נקרא מגוגל פעם אחת בלבד, בדיוק כמו בשמירת עסק רגילה (`POST /api/seo/businesses`), ושום תוכן אחר לא נשמר. לא רץ אם כבר יש ללקוח עסק משלו, ולא מוסיף מחדש עסק שהלקוח הסיר (סימון `business_linked_at`).
- **אחרי סיום הבטא (409 `beta_ended`):** מוצג קישור וואטסאפ דרך `CONCIERGE_WHATSAPP` (נחשף ב-`/api/public/config`), ובלעדיו מייל התמיכה הקיים.
- **`BETA_SELF_ACTIVATION=false`:** הטקסט כבר לא מבטיח עדכון במייל (שום קוד לא שולח אותו). הוא אומר שההפעלה ידנית ושאין הודעה אוטומטית, עם קישור ליצירת קשר. בלשונית "משתמשים" מוצג מועד בקשת ההפעלה, ובסקירה מופיעה התראה על בקשות שממתינות.
- **לוח הניהול:** בלוק "מה לעשות היום" בסקירה (תקועים, בקשות הפעלה, פניות מהבדיקה החינמית שלא טופלו ב-30 ימים, פרימיום ידני שהכרטיס לא עודכן 30 יום או לא נרשם) עם קישור ללשונית. `ready_to_activate` נספר כמועמד ל"תקוע" (בקשת הפעלה טרייה נחשבת התקדמות). בלשונית המשתמשים נוספו שם העסק ופעולת יצירת קשר (מייל, ו-וואטסאפ כשהטלפון ידוע). **הטלפון מגיע רק מפנייה בבדיקה החינמית על אותו `place_id`**, ולכן ייתכן שהוא של אדם אחר מבעל החשבון. בלשונית "משפך" נוסף סימון "טופל" לפניות. MRR של פרימיום ידני לא נספר אחרי שתוקף הגישה של החשבון (`user_products`) פג או בוטל.
- **בדיקות:** `scripts/test-journey.ts` ו-`scripts/test-admin-ops.ts` הורחבו (ריצה: `npx tsx`, עם `NEXT_PUBLIC_SUPABASE_URL` ו-`SUPABASE_SERVICE_ROLE_KEY` מזויפים בסביבה).

---

## חלק 78 – קשירת תשלום SUMIT לעסקה שלנו [דורש אישור בעלים]

- **הבעיה:** אימות התשלום (`getPayment` ב-`summit.service.ts`) בדק רק ש-`ValidPayment` אמיתי והסכום מספיק. נקודות ה-`/return` ציבוריות ולוקחות את ה-PaymentID מה-query, ולכן מי שמחזיק *כל* תשלום תקף בסכום מספיק (שלו מקודם, או של מישהו אחר) יכול להציג אותו מול תשלום/מנוי אחר שלו. הבדיקה הקיימת "PaymentID אחד לשורה אחת" חוסמת שימוש חוזר באותו מזהה, אבל לא מזהה זר שלא נוצל.
- **הקשירה** (`src/services/paymentBinding.ts`): בפתיחת התשלום אנחנו שולחים ל-SUMIT `ExternalIdentifier` = `payments.id` (למנוי: `seo_subscriptions.id`, וגם על לקוח SUMIT). `getPayment` מחזיר עכשיו את כל ה-`ExternalIdentifier` שב-`Data` (עומק עד 3), והתשלום מתקבל רק אם אחד מהם שווה למזהה שלנו (ללא רגישות לאותיות). חל על `paymentReturn`, על `reverifyPayment` (מנהל; `force-activate` נשאר כמוצא ידני לאחר בדיקה ב-SUMIT), ועל החזרת המנוי וה-webhook שלו.
  - מזהים קיימים **ואף אחד לא שלנו** = דחייה תמיד (`needs_review`, או `binding_mismatch` במנוי).
  - **אין מזהה בכלל בתשובת SUMIT:** ברירת מחדל מתקבל כמו היום עם אזהרה בלוג (כדי שהפריסה לא תשבור תשלומים אם SUMIT לא מחזיר את השדה; מבנה התשובה של `/billing/payments/get/` לא אומת מול נתונים חיים). עם `SUMIT_REQUIRE_BINDING=true` נדחה. **המלצה:** לבדוק בלוג אחרי תשלום ניסיון אמיתי שאין אזהרת `[PAYMENT BINDING]`, ואז להפעיל את הדגל. חיוב חוזר (חידוש חודשי של SUMIT) נבדק לפי ה-ExternalIdentifier של הלקוח; לוודא שגם הוא מוחזר לפני הפעלת הדגל.
- **ייחודיות גלובלית של `sumit_payment_id`** (מיגרציה `044_sumit_payment_global_unique.sql`): טבלת `sumit_payment_claims` שמפתחה הראשי הוא המזהה, וטריגרים על `payments` (סטטוס `paid`/`processing`) ו-`seo_subscription_events` שתובעים אליה אוטומטית. מזהה שתבע דבר אחד לא ניתן לתביעה שנייה (שגיאה 23505), גם בין תשלום חד-פעמי למנוי; אותה שורה יכולה לתבוע שוב את המזהה שלה (אימות מחדש). אידמפוטנטית; ה-backfill משתמש ב-`ON CONFLICT DO NOTHING` ומדווח ב-NOTICE על מזהים שכבר שימשו גם תשלום וגם מנוי, בלי למחוק או לשנות כלום. מדלגת אם הטבלאות חסרות. גם הקוד בודק מראש (`sumitPaymentIdAlreadyConsumed` בודק גם אירועי מנוי; `applyVerifiedPayment` בודק גם `payments` ומחזיר `conflict`), כך שהכישלון נקי ולא 500.
- **הגבלת קצב:** `GET /api/payments/return` ו-`GET /api/seo/subscription/return`: 30 בקשות ל-10 דקות לכל IP (במנוי בנוסף למגבלה הקיימת של 20 לדקה).
- **לא שונה:** מחירים, קופונים, סכומים נדרשים, זרימת ה-claim האטומית של השורה.
- **משתנה סביבה חדש (אופציונלי):** `SUMIT_REQUIRE_BINDING=true`. **מיגרציה:** `044_sumit_payment_global_unique.sql` (להריץ ב-Supabase SQL editor).
- **בדיקות:** `scripts/test-payment-binding.ts` (חדש: קשירה, שימוש חוזר, חציית מוצרים, התנגשות DB, אימות מנהל, מגבלות קצב) ו-`scripts/test-seo-subscription.ts` (הורחב). הרצה: `npx ts-node --transpile-only scripts/<name>.ts`. המיגרציה נבדקה על Postgres 16 מקומי (נתוני התנגשות קיימים, הרצה חוזרת, טבלאות חסרות, חסימת תביעה כפולה).

## חלק 77 – הקשחת אבטחה (10 סעיפים מביקורת האבטחה)

- **1. כתובת IP של מבקר מאחורי Cloudflare** (`src/utils/clientIp.ts`, `src/app.ts`): הכותרת `CF-Connecting-IP` נחשבת אמינה **רק** אם הבקשה הגיעה מ-Cloudflare: (א) `TRUST_CF_HEADER=true`, או (ב) חיבור ה-TCP עצמו מטווח הכתובות המפורסם של Cloudflare (קבועים `CLOUDFLARE_IPV4/IPV6`, מקור: cloudflare.com/ips), או (ג) חיבור ה-TCP מגיע מפרוקסי פנימי (Traefik: כתובת פרטית), ו-`trust proxy` פעיל, וה-X-Forwarded-For **הימני ביותר** (זה ש-Traefik הוסיף) הוא כתובת של Cloudflare. אחרת משתמשים ב-`req.ip` הרגיל. בקשה שעוקפת את Cloudflare כבר לא יכולה "לבחור" לעצמה IP ולעקוף את מגבלות הקצב. אם הטווחים של Cloudflare ישתנו והרשימה תתיישן, מבקרים מהטווח החדש יקבלו את כתובת הפרוקסי (מגבלות גסות יותר, לא פרצה): לעדכן את הקבועים או להגדיר `TRUST_CF_HEADER=true`. נרשמת אזהרה אחת בלוג כשכותרת נדחית.
- **2. מלח ל-hash של IP בלידים של הבדיקה** (`auditLeads.service.ts`): בלי `AUDIT_IP_SALT` המלח נגזר ב-HMAC מ-`SUPABASE_SERVICE_ROLE_KEY` (במקום הקבוע `pagey-audit`), עם אזהרה אחת בעליית השרת; אם גם זה חסר, מלח אקראי לתהליך. האפליקציה לא קורסת. ה-`ip_hash` של לידים חדשים לא יתאים ללידים ישנים (משמש רק לבדיקת ניצול לרעה).
- **3. לוגים:** הוסרו הדפסות `req.body`/`req.files` (יצירת דף), כל ה-query של `/api/payments/return` (נשארים שמות פרמטרים בלבד), וכתובות מייל מלוגים של לידים/יצירת דף.
- **4. קישורים:** `facebook_url`, `instagram_url`, `external_link` מאומתים בשרת (`src/utils/safeUrl.ts`): רק http/https מוחלט; `facebook.com/x` בלי סכמה הופך ל-`https://…`; אחרת 400 לפני כל עלות. הלקוח מציג קישורים רק דרך `client/src/lib/safeUrl.ts` (`LandingViewer.tsx`), וגם `sameAs` ב-JSON-LD מסונן, כך שגם ערכים ישנים במסד לא יוצרים `javascript:`.
- **5. טופס לידים** (`lead.controller.ts`, `utils/leadInput.ts`, `services/pageLeadGuard.ts`): בדיקת טיפוסים ואורכים (שם 100, טלפון 30 ו-7–15 ספרות, אימייל 254, הודעה 2000), גוף מעל 10KB נדחה ב-413, מגבלה נוספת של 5 פניות ל-10 דקות לכל IP+דף, ותקרה יומית **לדף** (`PAGE_LEAD_PER_PAGE_DAILY_CAP`, ברירת מחדל 200) ו**כללית** (`PAGE_LEAD_DAILY_CAP`, ברירת מחדל 3000), באפס UTC ובזיכרון כמו שאר התקרות. התקרה נספרת רק על ליד שעומד להישמר.
- **6. GBP OAuth CSRF** (`gbpCrypto.ts`, `gbp.controller.ts`): ב-`/oauth/start` נקבע cookie `gbp_oauth_nonce` (httpOnly, SameSite=Lax, 10 דקות, מוגבל לנתיב ה-callback, `secure` בפרודקשן) ו-SHA-256 שלו נכנס ל-`state` החתום. ה-callback דורש התאמה, מוחק את ה-cookie תמיד, וכל state מתממש פעם אחת. אופציונלי: `GBP_COOKIE_DOMAIN` אם ה-callback על דומיין שונה מהדף. הערה: ה-cookie נקבע על המארח שהגיש את הדף; אם `PUBLIC_API_URL` על מארח אחר, החיבור ייכשל עד הגדרת `GBP_COOKIE_DOMAIN` מתאים.
- **7. מחיקת חשבון** (`user.controller.ts`, `services/gbpAccount.ts`): לפני מחיקת הפרופיל מבטלים את הטוקן אצל גוגל (best effort) ומוחקים את שורת `gbp_connections`; אם המחיקה נכשלת מפסיקים לפני שנמחק משהו אחר. **מיגרציה `043_gbp_connections_fk.sql`**: מפתח זר `gbp_connections.email -> user_profiles.email ON DELETE CASCADE`, אידמפוטנטית, נוספת כ-`NOT VALID` (שורות יתומות קיימות מדולגות ולא נמחקות; אם אין יתומות היא מאומתת), מדלגת אם הטבלאות חסרות.
- **8. כותרות אבטחה:** לא היו. נוסף `helmet` (8.1.0) בהגדרה שמרנית: `nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: SAMEORIGIN`, HSTS בפרודקשן בלבד (180 יום, בלי includeSubDomains), הסרת `X-Powered-By`, ו-CSP מינימלי של `base-uri`, `object-src`, `frame-ancestors` בלבד (בלי `script-src`/`default-src`, כדי לא לשבור GTM וסקריפטים inline). כבויים CORP/COOP/COEP (היו שוברים את `/w/track.js` ותמונות). ה-CSP של ווידג'ט הביקורות נשאר כמו שהוא והוא ניתן להטמעה בכל אתר.
- **9. אזור הניהול:** מגבלת קצב של 120 בקשות לדקה ל-IP על `/api/admin/*`, ואז `requireAuth` + `requireAdmin` ורק אחריהם סיסמת הפאנל (כך שרק אדמין מאומת יכול בכלל לנחש אותה), ועוד חסימה אחרי 10 סיסמאות שגויות ב-15 דקות (429). ההתנהגות ללקוח זהה (401 עם `adminPassword:true` לסיסמה שגויה, 403 ללא-אדמין, 503 כשהסיסמה לא מוגדרת). הוסרו `requireAuth, requireAdmin` הכפולים מכל נתיב (היו מכפילים קריאות Supabase).
- **10. הודעות שגיאה:** `error.message` גולמי של מסד הנתונים כבר לא מוחזר ללקוח (`utils/httpErrors.ts`): הודעה כללית בעברית והפירוט נכתב ללוג. תוקן ב-user/landing/adminStats/coupon/payment/health, וב-`/gbp/stats` הוסר השדה `detail`.
- **משתני סביבה חדשים (כולם אופציונליים):** `TRUST_CF_HEADER`, `AUDIT_IP_SALT` (קיים, מומלץ להגדיר), `PAGE_LEAD_DAILY_CAP`, `PAGE_LEAD_PER_PAGE_DAILY_CAP`, `GBP_COOKIE_DOMAIN`. **חבילה חדשה:** `helmet`. **מיגרציה:** `043_gbp_connections_fk.sql` (להריץ ב-Supabase SQL editor; בטוחה להרצה חוזרת).
- **בדיקות:** `scripts/test-client-ip.ts`, `test-audit-salt.ts`, `test-security-hardening.ts` (שער הניהול, טופס הלידים, קישורים, תקרות, שגיאות כלליות), `test-security-headers.ts` (כולל הווידג'ט ו-HSTS בפרודקשן), ועודכן `test-gbp-controller.ts`. הרצה: `npx ts-node --transpile-only scripts/<name>.ts`. `tsc` של השרת והלקוח נקיים.

## Part 76 — GBP diagnosis tool (admin, read-only)

- **Where:** `/admin` → "בריאות מערכת" → "אבחון חיבור גוגל (Business Profile)". Enter the email of a connected account (empty = the admin's own) and press "הרצת אבחון".
- **What it does:** walks the product's own Google calls in order and shows, per step, the HTTP status and **Google's own error** (status, full message, reasons, quota metric/limit/value, consumer project number): server settings → saved connection → token refresh → accounts (Account Management API) → locations (Business Information API) → read one location → performance (Performance API) → reviews (My Business v4). A failed step does not hide the independent ones after it. A verdict line says which case it is: works / quota (0 or exhausted) / API not enabled in the project / permission / reconnect (revoked or expired token) / not connected / server settings.
- **Safe by design:** only GET requests to Google (plus the token refresh), nothing is written to Google; tokens, client secret and the Authorization header never enter the report (tested). Admin only (password + login + is_admin), at most one run per 10 seconds (it spends a few API calls). A "copy for chat" block is included.
- **Needed to run it:** `GBP_CONNECT_ENABLED=true` with valid settings (see "Google Business Profile: בדיקת הגדרות"), and the Google account that manages the business card connected from `/dashboard` (add its Pagey email to `GBP_CONNECT_ALLOWED_EMAILS` if that list is set). No migration, no new env var.
- **Test:** `npx ts-node --transpile-only scripts/test-gbp-diagnose.ts` (all steps, the 429/quota case with Google's real error shape, API disabled, permission, revoked token, not connected, no config, network failure, no secrets in the report, run guard).

## Part 73 — Task #11 (v4), PR A: guided setup, one screen at a time (no migration)

- **מה השתנה:** בזמן ההקמה הדשבורד מציג מסך אחד בכל פעם, בלי לשוניות: "צעד X מתוך 5", פס התקדמות, כפתור ראשי אחד. כל צעד מראה מה עושים, למה (בלי הבטחת תוצאה), כמה דקות, מי עושה (אנחנו/אתם) ומתי. אחרי צעד: מסך הצלחה קצר (1.8 שניות, לפני/אחרי, והציון אם יש) ומעבר אוטומטי לבא.
- **חמשת הצעדים:** חיבור העסק (מילוי מראש מה-`/start`), בדיקה ראשונה מול מתחרים (רצה לבד אחרי חיבור, בקשת Places אחת לעסק בכל טעינת עמוד), פרטי הכרטיס בגוגל (טקסטים להעתקה עם סוגריים להשלמה, וקישור ל-business.google.com), אימות הכרטיס, בקשת ביקורת ראשונה (הכרטיס הקיים של בקשות ביקורת, וצעד נסגר אחרי שליחה בוואטסאפ). "תוכן החיפוש" ו"מעקב פניות" כבר לא חלק מההקמה (יהיו משימות חודשיות ב-PR B).
- **לוגיקה:** `client/src/dashboard/guided.ts` (טהור, נבדק ב-`scripts/test-guided.ts`). `journey.ts`/`deriveSetup` מחזיר 5 צעדים. הציון של הבדיקה מוצג ולא נשמר (תנאי Places).
- **דילוג ושמירה:** "אעשה אחר כך" מדלג בלי לחסום, והצעד חוזר בסוף (דילוג חוזר שולח אותו לסוף התור). חיבור והבדיקה האוטומטית אי אפשר לדלג. סימוני "בוצע" נשמרים בטבלה הקיימת `seo_setup_steps` (032), לכן חזרה מכל מכשיר נוחתת באותו צעד. **רשימת הדילוגים נשמרת בדפדפן בלבד** (מפתח `pagey_setup_skips:<email>`), כי אילוץ ה-CHECK בטבלה 032 לא מאפשר מפתחות חדשים בלי מיגרציה. בלי דפדפן המקורי, הצעד שדולג פשוט חוזר לפי הסדר.
- **אירועים (journey_events, חשבון מחובר):** `step_viewed`, `step_completed` (`mode`: auto/manual), `step_skipped`, `auto_advanced`, עם `step_id` בלבד.
- **נגישות:** כותרת צעד מקבלת פוקוס בכל מעבר, אזור `aria-live` מכריז "צעד X מתוך 5", מסך ההצלחה `role=status`, יעדי לחיצה 44px, נבדק ב-375px בלי גלילה אופקית.
- **קישור "מעבר לתפריט המלא":** קישור קטן בתחתית ההקמה, כדי שלקוח לא ייתקע בלי גישה למנוי/הגדרות. אפשר להסיר אם משה רוצה הקמה סגורה.
- **בלי מיגרציה ובלי משתנה סביבה.** `ReviewRequestsCard` קיבל פרופ אופציונלי `onSent`.

## Part 74 — Task #11 (v4), PR B: monthly task and the short navigation (no migration)

- **מה השתנה:** אחרי ההקמה הדשבורד מציג "משימת החודש" אחת בכל פעם, באותו מבנה של צעדי ההקמה (מה/למה/דקות/מי/מתי), עם מסך הצלחה קצר, "סיימתי" באישור קצר ו"אעשה אחר כך". הניווט: **בית / ביקורות / התקדמות / עוד**. תחת "עוד": הפרופיל שלי, תוכן ודפים, פניות, מנוי והגדרות, ההקמה שלי (עם קישור "חזרה ל״עוד״"). לקוח שיצא מההקמה דרך "מעבר לתפריט המלא" רואה את ששת המסכים הישנים.
- **ארבע המשימות (מאושרות):** שלוש בקשות ביקורת בחודש; מענה לביקורות שמחכות (רק כשיש טיוטות מחכות); ביטויי חיפוש חדשים; בדיקת מעקב אחרי פניות. "תוכן החיפוש" ו"מעקב פניות" עברו לכאן מההקמה.
- **זיהוי אוטומטי:** בקשות ביקורת שנשלחו החודש (`sent_at` מ-`/api/seo/review-requests`, 3 סוגרות); ביקורות שנענו (אין עוד טיוטות ב-`/api/seo/review-drafts`); תוכן חדש מאז תחילת החודש (פריטי תוכן ודפי חיפוש גדלו מול מצב תחילת החודש); פנייה אחת החודש (`month_total`). אחרת "סיימתי".
- **שמירה:** מה שסומן או נדחה החודש נשמר בדפדפן בלבד (`pagey_month_tasks:<email>`) ומתאפס בתחילת כל חודש קלנדרי. בלי טבלה ובלי מיגרציה (בהתאם להחלטה על דילוג ב-PR A).
- **לוגיקה:** `client/src/dashboard/monthly.ts` (טהור, `scripts/test-monthly.ts`), `useMonthly.ts`, `MonthlyTask.tsx`, `AfterSetupViews.tsx` (עוד, התקדמות). `Overview.tsx` בשלב השוטף: סקירת פניות, משימת החודש, מקורות הפניות, "בדרך אליכם". "ההמלצה לחודש" ורשת הפעולות הוחלפו במשימה אחת.
- **אירועים:** אותם ארבעה (`step_viewed/step_completed/step_skipped/auto_advanced`) עם `step_id` = `month_<משימה>`. בלי שינוי בשרת. `useSeoOverview` טוען עוד שתי קריאות קיימות (בלי Places).
- **בלי מיגרציה ובלי משתנה סביבה.** `ReviewDraftsCard` קיבל פרופ אופציונלי `onChange`.

## Part 79 — Task #11 (v4), PR C: premium "בטיפול אצלנו" and the setup reminder (migration 045)

- **מיגרציה 045** (`045_premium_expected_by.sql`): עמודה `expected_by DATE` ב-`seo_manual_premium`. ניתנת להרצה חוזרת (נבדקה פעמיים ב-Postgres נקי). בלי טבלה חדשה, אז בלי שינוי RLS. לפני שהיא רצה הכול עובד בלי התאריך: האדמין והלקוח נופלים לקריאה בלי העמודה, ושמירת תאריך מחזירה 503 `not_migrated` ברור.
- **פרימיום ידני בהקמה:** לקוח עם שורת פרימיום פעילה רואה בצעד "פרטי הכרטיס שלך בגוגל" את "בטיפול אצלנו, צפוי עד 12.11" (או "התאריך הצפוי יופיע כאן" כשאין תאריך). הצעד מסומן "אנחנו", בלי טקסטים להעתקה, והלקוח רק מאשר ("אישור" + שאלת אישור קצרה). שאר הצעדים והסדר ללא שינוי. `GET /api/seo/premium` (מחובר + מוצר) מחזיר `{premium, expectedBy}` רק על החשבון של הקורא, וכל שגיאה נחשבת "לא פרימיום".
- **אדמין:** בטאב משתמשים, עורך הפרימיום קיבל "תאריך צפוי לסיום עדכון הכרטיס", ושורת הלקוח מציגה "צפוי עד".
- **תזכורת מייל אחת אחרי 48 שעות** (`setupReminder.service.ts`), **כבויה כברירת מחדל**: `SETUP_REMINDER_ENABLED=true` (וגם `DIGEST_SECRET`, בשביל קישור ההסרה). נשלחת לחשבון עם המוצר, שלא ביטל קבלת סיכומים (אותו מתג של הסיכום החודשי), שאינו פרימיום ידני, שלא סיים את חמשת הצעדים ושעברו 48 שעות עד 7 ימים בלי התקדמות (חיבור עסק, סימון צעד או הפעלה). חלון ה-7 ימים מונע הצפה של חשבונות ישנים ברגע שמדליקים. המייל מראה את הצעד הבא, כמה דקות, כמה צעדים נשארו וקישור ל-`/dashboard` (ההקמה נפתחת לבד בצעד הבא). בלי הבטחות. נשלח פעם אחת בלבד לכל חשבון: השורה `(email, 'setup-reminder')` ב-`seo_digest_log` נתפסת לפני השליחה ולא משוחררת אחריה (שליחה שנכשלה משתחררת ומנוסה שוב). הסוויפ רץ כל 6 שעות, עם דופק `setup_reminder` בטאב בריאות המערכת (מוצג רק כשהדגל דלוק).
- **לפני הדלקה:** בדיקה משפטית של מייל תזכורת. בדיקות: `scripts/test-setup-reminder.ts` (כולל השוואה לצעדים בצד הלקוח), `test-premium-status.ts`, והרחבות ב-`test-guided.ts`, `test-admin-ops.ts`.
- **נגיעות:** `index.ts` (הפעלת הסוויפ), `opsMetrics.service` (שורה ב-JOBS), `adminHealth.service` (מפת enabled), `adminOps`/`adminSeo.controller` (expected_by). בלי payment/auth/coupon/app.ts.

## חלק 80 – דף נחיתה מנתוני העסק בגוגל (משימה #16, קובי)
מה נוסף: כפתור שיוצר דף נחיתה כטיוטה ממה שכבר ידוע על העסק בגוגל. ללא מיגרציה וללא משתני סביבה חדשים.
- **שרת:** `GET /api/landing/prefill-from-google/:businessId` (`landing.routes.ts`, אחרי `requireAuth`, מוגבל ל-10 בדקה). בודק שהעסק שייך למשתמש (`listBusinesses`), שולף פעם אחת דרך `fetchPlace` הקיים (בלי לשנות את `places.service`) ומחזיר רק: שם, טלפון, כתובת, שעות כטקסט, קטגוריה, אתר. בלי תמונות, בלי ביקורות ובלי שמירה בשרת. מגבלה: 3 שליפות ליום לחשבון (בזיכרון השרת, מתאפסת באתחול). קוד שגיאה `no_place` כשאין כרטיס מחובר, `daily_limit` בחריגה.
- **לקוח:** באשף (`/create?from=google&business=ID`) הטופס מתמלא מראש, והמשתמש רואה ועורך הכול. באנר קבוע לפני ואחרי היצירה: "זו טיוטה שנוצרה מנתונים משוערים מגוגל. עבור עליה ותקן לפני פרסום." הדף נוצר כטיוטה כרגיל ולא מתפרסם אוטומטית. כרטיס `GoogleDraftCard` ב"הדפים שלי" מציג כפתור לכל עסק מחובר עם כרטיס בגוגל וללא דף מקושר.
- **נגיעות:** `landingPrefill.service.ts`, `landingPrefill.controller.ts`, `landing.routes.ts`, `Wizard.tsx`, `Dashboard.tsx`, `GoogleDraftCard.tsx`, `scripts/test-landing-prefill.ts`.
- **נבדק:** סקריפט המיפוי והמגבלה עובר; בדפדפן ב-375px (באנר, כרטיס, בלי גלילה אופקית). קישור מבית דשבורד הקידום (`client/src/dashboard` של איציק) לא נוסף, ממתין לאישור.
- **לבדיקה משפטית:** שימוש בנתוני Places: המשתמש רואה ומאשר לפני יצירה והנתונים נשמרים רק כתוכן שהוא אישר.

## Part 81 — Task #18: "מה מקדם עסק בגוגל", a collapsible explainer on the dashboard home (no migration)

- **מה זה:** בלוק קטן ובולט, מתקפל, עם הטקסט של דוד כפי שאושר (גוגל מחליטה לפי התאמה, מרחק והיכרות; מה אנחנו עושים בכל אחד; אי אפשר לשלם לגוגל על דירוג, לכן אין הבטחת מקום). מתחתיו שורת "מקור: מרכז העזרה של גוגל" עם קישור ל-https://support.google.com/business/answer/7091 בלשונית חדשה (`rel="noopener noreferrer"`). בלי לוגו של גוגל ובלי רמז לשיתוף פעולה.
- **פתוח בכניסה הראשונה, מקופל אחר כך:** דגל בדפדפן בלבד (`pagey_what_promotes:<email>`, מקבל "1" ברגע שהבלוק הוצג). בלי טבלה, בלי מיגרציה, בלי משתנה סביבה ובלי שינוי בשרת או באירועים. בתוך אותו טעינת דף המצב נשמר גם כשהבלוק נעלם וחוזר (למשל במסך ההצלחה של ההקמה), כדי שלא יתקפל לפני שמישהו קרא אותו.
- **איפה מוצג:** בית הדשבורד בשלב השוטף (מעל משימת החודש), בסקירת ההקמה בתפריט המלא, ובמסך ההקמה המונחית מתחת לצעד הנוכחי (שם רואה אותו לקוח חדש בכניסה הראשונה).
- **נגישות:** כותרת h2 עם כפתור `aria-expanded`/`aria-controls`, גובה מגע 48px, אנימציה רק בלי `prefers-reduced-motion`, קישור המקור 44px עם הערת "נפתח בלשונית חדשה" לקוראי מסך. נבדק ב-375px, בלי גלילה אופקית, ועם מקלדת (Enter ורווח).
- **לבדיקה משפטית (משה):** המשפט על כך שאי אפשר לשלם לגוגל על דירוג הוא ציטוט של גוגל, ולכן שורת המקור צמודה אליו. שינוי נוסח רק מול דוד.
- **קבצים:** `client/src/dashboard/whatPromotesData.ts` (הנוסח וההיגיון, טהור), `WhatPromotes.tsx`, חיווט קטן ב-`Overview.tsx`, `GuidedSetup.tsx` ו-`SeoDashboardV2.tsx` (פרופ `email`). בדיקה: `scripts/test-what-promotes.ts` (כולל שהנוסח נשמר כלשונו ושאין בו הבטחות או ז'רגון).

## חלק 82 – תיקוני QA קטנים (fix/qa-small-fixes)

מקור: דוח QA של 4.11.2026 על `/seo` ו-`/audit`. ללא מיגרציה וללא משתני סביבה.
- **גלישה אופקית ב-`/audit` (ממצא 1):** כרטיס התמונה להורדה כבר לא יושב בעמוד כל הזמן. הוא נטען רק בזמן יצירת התמונה (`AuditSnapshot.tsx`).
- **404 אמיתי (ממצא 2):** עמוד `NotFound` עם `noindex`, ו-`app.ts` מחזיר סטטוס 404 לכתובות שאינן נתיב ידוע של הלקוח.
- **Sitemap (ממצא 6):** `/seo` ו-`/audit` נוספו.
- **שדות ב-`/audit` (ממצא 8):** 16px (`text-base`) כדי למנוע זום ב-iOS.
- **נגישות בפוטר (ממצא 9):** קישור להצהרת נגישות ב-`/audit`.
- **יצירת קשר במסלול "אין לי כרטיס" (ממצא 11):** כפתור וואטסאפ (`ConciergeButton`) ב-`NoProfileGuide`.
- **שאלה נפוצה (ממצא 12):** "ובקרוב נכין גם טיוטת תשובה לביקורות", בהתאם לטבלת החבילות; JSON-LD נוצר מאותו מקור.
- **לא טופלו כאן:** תגיות meta לכל route (ממצא 3), code-splitting (ממצא 7), יעדי השוואה בקטגוריות (ממצא 5), פרטיות (ממצא 4, מושהה).

## Part 83 — Task #16 follow-up: a link to the Google draft wizard on the dashboard home (no migration)

- **מה זה:** שורה קטנה בבית דשבורד הקידום (השלב השוטף, מתחת למשימת החודש): "עוד אין לעסק דף נחיתה" עם כפתור "יצירת טיוטה" אל `/create?from=google&business=<id>`, האשף של #16 (קובי). הוא ממלא טיוטה מנתוני הכרטיס, הלקוח בודק ומתקן, והדף לא מתפרסם לבד.
- **תנאי הצגה:** אותו תנאי של הכרטיס ב"הדפים שלי": יש עסק מחובר עם `google_place_id` וללא `landing_page_id`. אם מצב הקישור לא ידוע, השורה מוסתרת, כדי לא להציע דף שני בטעות.
- **בלי שינוי בשרת, בלי מיגרציה ובלי משתנה סביבה.** `useSeoOverview` קורא את `landing_page_id` שכבר חוזר מ-`/api/seo/businesses` ומעביר `landingLinked` ל-`OverviewInput`. לא נוגע בקבצים של קובי.
- **קבצים:** `client/src/dashboard/googleDraft.ts` (התנאי והנתיב, טהור), `GoogleDraftLink.tsx`, חיווט ב-`Overview.tsx`, `journey.ts`, `useSeoOverview.ts`. בדיקה: `scripts/test-google-draft-link.ts`.

## חלק 86 – פיצול קוד לפי נתיב (משימה #21, קובי)
- `client/src/App.tsx`: רק דף הבית (`MarketingLanding`) ו-`NotFound` נשארו בחבילה הראשית. כל שאר המסכים (אשף, דשבורד, ניהול, `LandingViewer`, `/seo`, `/audit`, התחברות ועמודי חוק) נטענים כ-chunk נפרד דרך `React.lazy`.
- בזמן טעינת chunk מוצג רקע ריק ל-250ms ואז ספינר קטן, כך שטעינה מהירה או מהמטמון לא מהבהבת. למשתמש מחובר, הדשבורד והאשף נטענים ברקע בזמן שהדפדפן פנוי, כדי שהמעבר אליהם לא יחכה לרשת.
- מדידה (build לפני/אחרי, gzip): החבילה הראשית 324KB ל-169KB. הטעינה של `/seo`: 318KB ל-188KB; `/audit`: 318KB ל-200KB; דף הבית: 318KB ל-182KB; `/terms`: 318KB ל-190KB. התוכן המוצג בכל הדפים זהה.
- נבדק בדפדפן ב-375px: האשף (כולל `?from=google`) והדשבורד נטענים כרגיל, בלי גלישה אופקית. שרת, מיגרציה ו-env: ללא שינוי.
- שימו לב: שינוי ב-`App.tsx` של מישהו אחר (למשל הוספת נתיב) צריך להשתמש ב-`lazy` ולא ב-import רגיל, אחרת הדף חוזר לחבילה הראשית.

## חלק 85 – איחוד מספרי המחירים המוצגים בלקוח (קובי, באישור משה)
- `client/src/config/pricing.ts` הוא המקור היחיד למספרים המוצגים בלקוח: דף בודד (249), חבילות (990 / 1,490), תוסף הסרת מיתוג (350), חידוש (99 / 79 / 59), חבילות קרדיטים (49 / 399), וקרדיטים/זכות יצירה. מחיר לדף ואחוז חיסכון נגזרים בפונקציות (`perPage`, `savingPercent`), לא מוקלדים. אף ערך לא שונה.
- הוחלפו מספרים קשיחים ב-`MarketingLanding.tsx` (כרטיסים ו-FAQ), `Dashboard.tsx` (חידוש, טקסט המחיר, חבילות קרדיטים), `LandingViewer.tsx` (חלון פרסום) ו-`pages/legal/Terms.tsx`. `refundPolicy.ts` לא מכיל מחיר מוצג (רק הערת קוד, ו-100 ש"ח הוא תקרת דמי ביטול לפי חוק).
- השרת לא שונה. החיוב, הקופונים והתשלום נשארים מחושבים ב-`src/config/billing.ts` (וב-`CREDIT_PACKS` ב-`user.controller.ts`).
- `scripts/test-pricing-sync.ts` נכשל אם הקובץ סוטה מהשרת (מחירים, קרדיטים, זכות יצירה, מדרגות חידוש, חבילות קרדיטים) או אם נכתב שוב מחיר ביד באחד מארבעת העמודים.
- נבדק: הטקסט המוצג בדף הבית (כולל שאלת המחיר), בעמוד התנאים, זהה אות באות לפני ואחרי. Dashboard ו-LandingViewer נבדקו ב-tsc בלבד (דורשים נתוני חשבון).
- שינוי מחירים בעתיד: לעדכן `billing.ts` ו-`pricing.ts` יחד, והבדיקה תוודא שהם תואמים.

## חלק 84 – תגיות meta לפי נתיב ל-/seo ו-/audit (משימה #20, קובי)
בעיה: כל נתיב בצד לקוח חזר מהשרת עם ה-index.html של דף הבית, ולכן תצוגה מקדימה בוואטסאפ/פייסבוק (בלי JS) הציגה את דף הבית.
- `src/services/spaMeta.ts`: טבלה קבועה של נתיבים (`/seo`, `/audit`), והחלפת `title`, `description`, `og:title`, `og:description`, `og:url`, `twitter:*` והוספת `canonical` בקובץ ה-HTML. כל ערך עובר escape, ושום קלט מהבקשה לא נכנס ל-HTML (רק נתיב מנורמל כמפתח חיפוש). נתיב לא מוכר או קובץ שלא נקרא: התנהגות כמו קודם (`sendFile`).
- `src/app.ts`: בנתיב הנפילה ל-index.html שורה אחת קוראת ל-`serveSpaWithMeta` לנתיבים מוכרים.
- הטקסטים זהים ל-Helmet ב-`SeoLanding.tsx` ול-`PublicAudit.tsx`; בשינוי טקסט שם צריך לעדכן גם את הטבלה.
- נבדק: `scripts/test-spa-meta.ts` (נתיבים, escape, בלי כפילויות, בלי חיפוש ב-prototype) ובדיקת HTTP אמיתית של הפונקציה מול `client/dist/index.html` לנתיבים `/`, `/seo`, `/seo/`, `/audit`, `/dashboard`, `/seo?utm_source=x`. ללא מיגרציה וללא env.

## חלק 87 – תיקון רווחים בכרטיסי שירותים כשיש רק תמונה אחת (קובי)
- הבאג: כשלדף יש תמונה לחלק מהשירותים בלבד (למשל הועלו 3 תמונות: ראשית, אודות ושירות אחד), כרטיס השירות עם התמונה היה גבוה, והכרטיסים בלי תמונה נמתחו לאותו גובה ונראו כרווח ריק.
- `LandingViewer.tsx`: בעיצוב החדש תמונות מוצגות על הכרטיסים רק כשלכל השירותים יש תמונה. אחרת הכרטיסים נשארים קומפקטיים, והתמונות הקיימות מוצגות ברצועה נפרדת מתחתיהם (לא נזרקת אף תמונה). במצב עריכה מופיעה אריחית "הוסף תמונה" לשירות הבא שחסרה לו תמונה.
- `EditableImage` קיבל `collapseEmpty`: משבצת תמונה אופציונלית בלי תמונה לא תופסת מקום בצפייה ציבורית, ובעריכה היא פס דק במקום פלייסהולדר גדול. הופעל בכל מקומות תמונות השירותים (גם בעיצוב הישן), ובפריסת "שורות" העמודה נעלמת במקום להשאיר חצי ריק.
- נבדק בדפדפן עם דפי בדיקה של 1, 3 ו-5 תמונות, בצפייה ובעריכה. ללא שינוי שרת, מיגרציה או env.

## חלק 88 – החלפת לוגו ועריכת תמונות בעורך הדף (קובי)
- **לוגו:** בעריכת הדף מופיע כפתור מצלמה ליד עורך הצבעים, שפותח חלון קטן: העלאה, החלפה והסרה של הלוגו, עם תצוגה של הלוגו הנוכחי. נשמר מיד (בלי "שמור שינויים"). שרת: `POST /api/landing/:id/update-logo` (אותו עיבוד כמו בהעלאה באשף: webp עד 300px, שקיפות נשמרת) ו-`DELETE /api/landing/:id/logo`, שניהם אחרי `requireAuth` ו-`requireOwnPage`. חינם, ללא מיגרציה (העמודה `logo_url` קיימת). `scripts/test-logo-routes.ts` מוודא שהנתיבים לא ייפתחו בלי התחברות ובדיקת בעלות.
- **עריכת תמונה:** בחלון "שנה תמונה" יש אפשרות חדשה "עריכת התמונה הנוכחית" (כשיש תמונה במשבצת): סיבוב ימינה ושמאלה, היפוך, זום, הזזה בגרירה ובחירת יחס מסגרת (4:3, 16:9, ריבוע, מקורי). `client/src/components/ImageEditor.tsx` מצייר ל-canvas ומחזיר JPEG, שנשמר דרך endpoint ההעלאה הקיים (`update-image-upload`). כל העריכה בדפדפן ולכן ללא שינוי שרת וללא קרדיטים. אם הדפדפן לא מאפשר לקרוא את התמונה (CORS) מוצגת הודעה ברורה.
- נבדק בדפדפן ב-375px: פתיחת הפאנל, העלאת לוגו, פתיחת העורך, סיבוב, שינוי יחס, זום ושמירה (נשלח JPEG תקין), בלי גלישה אופקית.

## חלק 89 – גלריה נפרדת: עד 6 תמונות נוספות לדף (קובי)
- **מה השתנה לבעל הדף:** בנוסף לתמונה הראשית, לאודות ולכרטיסי השירותים, לדף יש עכשיו אזור "גלריה" (כותרת ניתנת לעריכה) עם עד 6 תמונות. מוצג בצפייה ציבורית רק כשיש לפחות תמונה אחת; במצב עריכה תמיד מוצג, עם אריח "הוסף תמונה לגלריה" וכפתור הסרה (X) על כל תמונה. אפשר להסתיר את האזור כמו כל אזור אחר.
- **עלויות:** העלאת תמונה מהמכשיר חינם. יצירת תמונת גלריה ב-AI עולה `IMAGE_SINGLE` לתמונה (כמו תמונה בודדת אחרת). בוויזארד אפשר להעלות עד 6 תמונות: שלוש הראשונות בכרטיסי השירותים, השאר בגלריה.
- **שרת:** `src/services/imageSlots.ts` (פונקציות טהורות): מיקומים `hero`, `service_0..5`, `gallery_0..5` עם גבולות. במערך (העלאה/מאגר) הגלריה מתחילה באינדקס 8, אחרי כל מקומות השירותים, כדי שתמונת שירות 4–6 לא תתנגש בתמונת גלריה; במבנה AI יש שדה חדש `gallery_urls`. דפים ישנים נשארים תקינים.
- `POST update-image-upload` ו-`regenerate-image-ai` מאמתים את שם המקום; קודם מקום לא מוכר חויב בקרדיטים ולא שינה כלום, עכשיו מחזיר 400 לפני חיוב. יצירת "סט מלא" כבר לא מוחקת תמונות גלריה שהוספת. חדש: `DELETE /api/landing/:id/image/:slot` (שירות/גלריה בלבד, אחרי `requireAuth` ו-`requireOwnPage`).
- `scripts/test-image-slots.ts` (גבולות, אי-התנגשות, חורים, חיתוך זנב, אריזת העלאות) ו-`test-logo-routes.ts` הורחב לנתיב המחיקה.
- בלוק `portfolio_grid` הישן לא מציג את תמונות הגלריה (הוא ממשיך להציג את תמונות השירותים כמו קודם).
- נבדק בדפדפן ב-375px: צפייה ציבורית ועריכה, הוספה, הסרה, בלי גלישה אופקית. ללא מיגרציה וללא env.

## חלק 91 – העברת Supabase בין אזורים: `scripts/migrate-supabase.mjs`
- סקריפט אחד עם שלבים: `check`, `reset-new`, `schema`, `data`, `storage`, `rewrite`, `verify`, `all`. מעביר ממסד ישן (קריאה בלבד) לחדש: סכמה מ-`migrations/` (001-045), כל טבלאות `public`, `auth.users` ו-`auth.identities` (עם hash הסיסמאות), אובייקטי ה-bucket לפי אותם נתיבים, ומחליף את כתובת הפרויקט הישן בחדש בכל עמודת טקסט/JSON.
- הגנות: חיבור קריאה בלבד לישן; מסרב אם בחדש כבר יש נתונים; `reset-new` דורש `CONFIRM_RESET_NEW=<host>`; מגלה טבלאות שקיימות רק בישן.
- `verify` משווה ספירות שורות, משתמשים, hash סיסמאות, RLS, פונקציות RPC, ושלא נשארה כתובת ישנה. נבדק מקצה לקצה על שני Postgres 16 מקומיים (כולל reset וחזרה). שלב התמונות נבדק בקוד בלבד, לא מול Supabase אמיתי.
- מדריך ללא טכנאי: `scripts/MIGRATE-SUPABASE.md`, תבנית הגדרות: `scripts/migrate-supabase.env.example`. אין שינוי באפליקציה, מיגרציה או env.

## חלק 92 – עיצוב חדש "פנקס" (designV3), שלב 0 (קובי)
- **מה זה:** מבנה דף חדש, פתוח ועריכתי במקום "כרטיסים בתוך גיליונות בתוך פסים": כותרת מקטע אחת (מספר + כותרת + קו דק), שירותים כמחירון שכל שורה בו פותחת וואטסאפ עם שם השירות, פס כהה אחד לתהליך, המלצה אחת גדולה והשאר כשורות, FAQ בקווים בלבד, כתובת גדולה עם Waze / Google Maps במקום iframe של מפה, וגוש צבע אחד לסגירה.
- **איך רואים:** רק ב-`?design=3` על דף אמיתי (צפייה ועריכה). דפים קיימים וחדשים ממשיכים להיראות כמו קודם (V2), ואין שינוי שרת, מיגרציה או env. ההחלטה על ברירת מחדל נשארת פתוחה למשה.
- **קבצים:** `client/src/pages/landingV3/LandingV3.tsx` (הרכיב, נטען lazy כ-chunk נפרד), `landingV3.css` (הכל תחת `.lp3`, בלי השפעה על שאר האתר), `color.ts` (גזירת דיו/נייר/גוונים קריאים מהפלטה של ה-AI). ב-`LandingViewer.tsx`: דגל `designV3`, `buildV3Ctx()` שמעביר את הנתונים והפונקציות (`EditableText`, `EditableImage`, הסתרת מקטעים, `handleCtaClick` למעקב לידים), ועטיפה שמחליפה את ה-header, `renderLayout`, אזור הביקור וה-footer. טופס הלידים, PageLegalFooter, באנר הטיוטה, ה-FAB וחלון הפרסום נשארו כמו שהם.
- **עריכה:** אותם מפתחות עריכה כמו קודם (`hero.title`, `services.N.title`, `faq.N.question` וכו'), הסתרת מקטעים, החלפת תמונת הירו ותמונות שירות, וגלריה (הוספה והסרה). במצב עריכה אין אנימציות.
- **הבדלה בין עסקים:** `DIALS` לפי `vibe` (רדיוס תמונות, צורת תמונת הירו, כפתורים, קווים מנוקדים בשירותים), גופני כותרת לפי `typography_pairing`, נייר מ-`bg_light_tint`, דיו מהצבע הראשי, וקריאות מובטחת (`ensureContrast`, נבדק ב-`scripts/test-v3-color.ts`).
- **אנימציות:** כותרת שעולה מילה אחרי מילה, קו מודגש שנצייר, מדבקה, ספירת מספרים, סרט שירותים נע, מספרי תהליך שמתמלאים, מעבר חלק ב-FAQ, הודעת וואטסאפ שמקלידה את עצמה, פס התקדמות. כבוי במצב עריכה ואצל מי שמסמן "פחות תנועה".
- **נתונים:** מספרים בשורת העובדות ובמדבקה נגזרים מ-`trust_badges` בלבד (תווית עם מספר ותיאור); אין תוכן שמומצא. אם אין, השורה והמדבקה לא מוצגות. סדר המקטעים קבוע (הירו, אודות, שירותים, גלריה, תהליך, המלצות, FAQ, ביקור), ו-`layout_composition` לא משפיע ב-V3. משפט הפתיחה של "אודות" הוא המשפט הראשון בטקסט.
- **נבדק בדפדפן:** 375px ו-1280px, בצפייה (עם ובלי תמונות) ובעריכה, בלי גלישה אופקית וללא שגיאות קונסול.
- **שלב הבא (לא בוצע):** עיצוב טופס הלידים וה-footer המשפטי לפי הנייר החדש, שדה `about.lead` ו"חתימה" מה-AI, ובדיקת קונטרסט על פלטות אמיתיות.

## חלק 93 – ממשק הקידום v3, שלב 1: ערכת רכיבים, סקירה ומסך משימה (משימה #23, קובי)
- **מה זה:** העיצוב החדש של ממשק הקידום בגוגל ("סגנון מובלט", לפי `docs/dashboard-v3-spec.md`). כל משימה, בהקמה ובניהול השוטף, מוצגת באותם שלושה חלקים: מה צריך לעשות, איך אנחנו עושים את זה, מה אתם צריכים לעשות. שלב 1 בלבד: ערכת רכיבים, סקירה (שורת סיכום, מתג "רק מה שמחכה לי", שורות משימות), מסך משימה (הקמה ושוטף), הודעת עידוד, מצב מנוחה.
- **איך מפעילים:** `?dash=v3` (נשמר בדפדפן, אותו מפתח `pagey_dash` כמו v2). `?dash=v2` או `?dash=v1` מחזירים. **ברירת המחדל נשארת v2** עד אישור משה אחרי QA. v3 נטען כ-chunk נפרד.
- **קוד:** `client/src/dashboard/v3/`: `SeoDashboardEntry` (בוחר בין v2 ל-v3), `SeoDashboardV3` (עוטף, בנוי מ-V2 בלי לשנות אותו), `Screens`, `TaskView`, `parts` (PartBand, NeedChip, TaskRail/SegmentsBar, SummaryBar, TaskRow, DoneFlash), `tasks.ts` (מודל טהור), `copy.ts` (הטקסטים של החלקים 1-3), `dashboard-v3.css` (הכול תחת `.dv3`).
- **בלי שינוי לוגיקה:** לא נגעתי ב-`journey.ts`, `guided.ts`, `monthly.ts`, `useMonthly`, `useSeoOverview`, בשרת, במיגרציות, בתשלומים, באימות ובקופונים. שינויים בקבצים קיימים: `Dashboard.tsx` (שורת import אחת), `GuidedSetup.tsx` ו-`MonthlyTask.tsx` (המילה `export` על `StepBody` ועל `Body`, כדי לעשות בהם שימוש חוזר).
- **סטיות מהמפרט, לאישור:** (1) "בדיקה ראשונה" מקבלת "אין צורך להתערב" ולא "לחיצה אחת", כי בפועל הבדיקה מתחילה לבד כשהצעד נפתח ואין כפתור. (2) "פרטי הכרטיס": במקום "רשימה של מה חסר" כתוב מה שהמסך באמת נותן, טקסטים מוכנים להעתקה. (3) צבעי תוויות החלקים כהו מעט מהמוקאפ כדי שטקסט לבן יעמוד ב-AA. (4) הוסרה מהסקירה רשימת "בדרך אליכם" (לא במפרט). (5) בהקמה, "אחר כך" שומר באותו מפתח localStorage של v2, ולכן מעבר בין הגרסאות שומר מקום.
- **בדיקות:** `scripts/test-dashboard-v3.ts` (סדר תגיות, דקות, סיכום, "אחר כך", נוסחי עידוד, אין הבטחת דירוג בטקסטים). נבדק בדפדפן ב-1280 וב-390: הקמה צעד 3, סקירה עם משימות, מצב מנוחה, מסך משימה, הודעת עידוד, מקלדת (Tab/Enter, `aria-pressed`, פוקוס לכותרת), `prefers-reduced-motion`.

## חלק 94 – ממשק הקידום v3, שלב 2: שאר התצוגות (משימה #25, קובי)
- **מה השתנה:** כל התצוגות שאינן הבית ומסך המשימה (ביקורות, הפרופיל שלי, תוכן, פניות, מנוי והגדרות, ההקמה שלי, התקדמות, עוד) קיבלו את אותה כותרת גרדיאנט של v3 ("קידום בגוגל" + שם התצוגה + שורת הסבר), וה"עור" של v3 סביב הכרטיסים: רדיוס 24, צל ומסגרת באותם tokens. מאחורי `?dash=v3` בלבד, ברירת המחדל נשארת v2.
- **הכרטיסים לא עוצבו מחדש:** `ReviewsCard`, `GbpCard`, `BusinessAuditCard`, `ContentPlanCard`, `LeadsTable`, `ExternalSiteCard`, `SeoSubscriptionCard` וכו׳ לא שונו כלל. הסגנון מגיע מ-CSS בלבד (`.dv3-skin`, קובץ `dashboard-v3.css`), שמכוון למחלקות הקיימות שלהם.
- **קוד:** `client/src/dashboard/v3/Views.tsx` (`ViewShell`, `ViewFrame`, `ProgressV3`, `MoreV3`), נוסחי השורה מתחת לכותרת ב-`copy.ts` (`VIEW_HINT`), חיבור ב-`SeoDashboardV3.tsx`. `ProgressV3` ו-`MoreV3` מחליפים את `ProgressView` ו-`MoreView` רק ב-v3 (אותם נתונים ואותן פונקציות מ-`monthly.ts`/`journey.ts`).
- **בלי שינוי לוגיקה:** אף קובץ מחוץ ל-`dashboard/v3/` לא שונה. ללא שרת, מיגרציה או env.
- נבדק בדפדפן ב-1280 וב-390: לכל תצוגה צילום לפני (v2) ואחרי (v3), ללא שגיאות קונסול.

## חלק 95 – "פנקס" (designV3), שלב 1: טופס לידים, בלוק משפטי, חתימה וקונטרסט (משימה #27, קובי)
- **תיקון חשוב:** בדף עם `?design=3` בלוק "תנאי שימוש ונגישות" של העסק (`PageLegalFooter`) וקו "נוצר באמצעות Pagey" נשארו מחוץ לעיצוב, בפס כהה ובפס לבן שלא תאמו את הדף. עכשיו הם חלק מהדף, בצבעי הנייר והדיו שלו. ההצהרה עצמה לא השתנתה (אותו טקסט, אותו רכיב עם `variant="v3"`).
- **טופס לידים:** `renderLeadForm(true)` ב-`LandingViewer.tsx`. אותו state ואותה פונקציית שליחה, אבל במראה של "פנקס": שדות עם קו תחתון, כותרת "נחזור אליכם בהקדם", תוויות אמיתיות לכל שדה (`label` + `htmlFor`, `autocomplete`), הודעת שגיאה עם `role="alert"`, הודעת הצלחה עם `role="status"`. העיצובים הישנים לא שונו.
- **חתימה:** קו הקרדיט נעלם כמו קודם אצל מי ששילם white-label, ומקבל רווח תחתון כדי שכפתור הוואטסאפ הצף לא יסתיר אותו.
- **באג קטן:** בפוטר של v3 קישור האימייל היה `cta:` ולא `mailto:`.
- **קונטרסט:** `scripts/test-v3-color.ts` הורחב לסריקה של 3000 פלטות אקראיות (כל גוון, רוויה ובהירות) שבודקת את כל הזוגות החדשים: טקסט מעומעם על הנייר, כפתור שליחה, טקסט משפטי וקרדיט על הדיו, וסימן ההצלחה. הכול עובד, היחס הצר ביותר 1.06 מהמינימום. בדפדפן נבדקו גם חמש פלטות אמיתיות (חמה, כחול-זהב, טורקיז, צהוב חיוור, סגול) ב-375, ובחמה גם ב-1280, בלי גלישה אופקית ובלי שגיאות. שליחת הטופס נבדקה מקצה לקצה מול שרת מדומה.
- **מה לא נעשה:** ההחלטה אם להפוך את `?design=3` לברירת מחדל נשארת אצל משה.

## חלק 96 – מהירות השרת: מדידה, תקרת זמן לקריאות, ומקבול (משימה perf/server-latency, איציק)

**למה:** זמן התגובה של נתיב הוא בערך (מספר הפניות ל-Supabase ברצף) כפול (ההשהיה אליו). עד עכשיו לא ראינו את שני המספרים, ושאילתה תקועה אחת יכלה לתלות בקשה לנצח (כנראה הסיבה לתקיעה של `/api/seo/businesses`).

- **מדידה (`src/services/serverTiming.ts`):** עם `SERVER_TIMING=true` כל תשובה מקבלת כותרת `Server-Timing` (סך הכול, auth, db, storage, עם מספר הקריאות), ובקשות איטיות מ-`SLOW_REQUEST_MS` (ברירת מחדל 1500) נרשמות ביומן כ-`[slow] METHOD route status ...`. רק תבנית הנתיב: בלי query string, בלי גוף הבקשה, בלי אימייל. כבוי כברירת מחדל.
- **תקרת זמן לקריאות:** `SUPABASE_READ_TIMEOUT_MS` (ברירת מחדל 15000, `0` = כבוי). חל רק על GET ל-PostgREST. כתיבות, אימות ואחסון לעולם לא נחתכים, כדי שתשלום או העלאה לא יוצגו ככישלון כשהם בעצם הצליחו.
- **מקבול (בלי שינוי בתשובות):** `getAccountStatus` (חיוב, ספירת דפים והרשאות יחד), `getPlan` (סטטוס ובדיקת מנהל יחד), `peek` במסע (שורת המסע וההרשאה יחד), `getBusinesses` (הקישור והרשימה יחד; הרשימה נקראת שוב רק אם הקישור הוסיף עסק).
- **מדידה לפני ואחרי** (`npx tsx scripts/perf-roundtrips.ts 100`, שרת Supabase מדומה עם 100ms השהיה לכל קריאה): plan 665 ← 354ms, seo/businesses 413 ← 317ms, seo/journey 313 ← 213ms. credits, my-pages ו-subscription כבר היו בקריאה אחת.
- **בדיקות:** `scripts/test-server-timing.ts`.
- **משתני סביבה חדשים (לעדכן בקובץ המרכזי):** `SERVER_TIMING`, `SUPABASE_READ_TIMEOUT_MS`, `SLOW_REQUEST_MS`. כולם אופציונליים.
- **לא נעשה (מחכה למשה, אבטחה/אימות):** מטמון קצר לאימות הטוקן ב-`requireAuth` (היום `getUser` בכל בקשה), ומחיקת `supabaseSession` שרץ בכל בקשה ולא נקרא על ידי אף אחד.

## חלק 97 – יעד ביקורות ריאלי ושורת קטגוריה זהירה בבדיקת העסק (משימה #22 א+ב, איציק)

**הבעיה:** היעד היה מספר הביקורות של המוביל השלישי באזור, ולעסק קטן באזור תחרותי זה יכול להיות אלפי ביקורות ויעד שאי אפשר להגיע אליו.

- **א. יעד לפי חציון (`placesAudit.ts`):** היעד הראשון הוא חציון הביקורות באזור (כפי שמוצג, מעוגל). אין יותר רצפה של 20. עסק שכבר בחציון או מעליו מקבל כיעד את הגבוה ביותר באזור (`maxReviews`). `benchmark.reviewsTarget` הוא היעד של העסק הזה, ו-`reviewsTargetKind` (`median`/`max`) אומר איזה מהשניים.
- **תמיד מוצג כעובדה:** "חציון באזור: X. הגבוה ביותר: Y." גם בטיפ של הביקורות וגם בשורת ההשוואה בכרטיס (`BusinessAuditCard`) ובתמונת המצב (`AuditSnapshot`, `regionFacts`).
- **דרגת הפריט (ביקורות):** מתחת לחציון: טוב אם הגיע לחציון, בינוני מ-40% ממנו. בחציון ומעלה: טוב אם נכנס לשלושת המובילים באזור, אחרת בינוני.
- **דירוג:** לא השתנה (עדיין לפי שלושת המובילים, 4.3–4.8).
- **ציון:** עסק שמעל החציון נמדד מול הגבוה ביותר, ולכן הציון שלו יכול לרדת מעט לעומת קודם. עסק מתחת לחציון נמדד מול יעד קרוב יותר.
- **ב. שורת קטגוריה:** מוצגת רק אם לפחות 2 משלושת המובילים חולקים קטגוריה ראשית אחת שונה משלכם. אחרת היא מוסתרת, וגם שורת "הקטגוריה זהה" לא מוצגת יותר (`status: 'same'` כבר לא מוחזר).
- **לא נעשה:** חלק ג (בוחר קטגוריה) בהמשך.
- **בדיקות:** `test-places.ts` (חציון, מקסימום, דרגות, הטקסט), `test-ai-readiness.ts` ו-`test-public-audit-full.ts` (שורת הקטגוריה).

## חלק 98 – עיגול מחירים לפי docs/billing-spec.md (משימה #30, שלב 1, איציק)

**אושר על ידי משה ב-8.11 ומוזג ל-main.**

- `src/config/billing.ts`: `SINGLE_PAGE_PRICE` 249 ← **250**; חבילת 5 דפים 990 ← **1,000** (200 לדף, 20% הנחה כמו קודם); חבילת 10 דפים 1,490 ← **1,500** (150 לדף, 40% הנחה). חידוש שנתי (99 / 79 / 59) ומיתוג אישי (350) ללא שינוי.
- `CREDIT_PACKS` ב-`user.controller.ts`: 10 קרדיטים 49 ← **50**, 100 קרדיטים 399 ← **400**.
- `client/src/config/pricing.ts` עודכן באותם מספרים, כדי ש-`scripts/test-pricing-sync.ts` ימשיך לעבור. שאר טקסטי המחיר בלקוח נלקחים משם, ולכן מתעדכנים לבד.
- `test-pricing-sync.ts`: מחירים ישנים (249, 990, 1,490, 198, 149, 399) נתפסים בכל מקום; המחירים העגולים החדשים נתפסים רק ליד סימן מטבע, כי 200 / 400 / 150 מופיעים גם כגדלים ב-CSS.
- הערות בקוד שהזכירו 249₪ עודכנו. לא שונתה שום לוגיקה: חיוב, זכאויות, קופונים ואימות נשארו.
- **לא כלול כאן (שלבים הבאים):** קטלוג התוכניות, מנוי שנתי, תוספת דף.

## חלק 99 – קישורי פוטר 44px ו-canonical ל-`/` ול-`/login` (משימה #28, קובי)
- **קישורי הפוטר:** בדפים הציבוריים (בית, `/seo`, `/audit`, דפי משפט, התחברות, פוטר הדשבורד) קישורי תנאי שימוש / פרטיות / נגישות / צרו דף / התחברות הם בגובה 44px לפחות (`inline-flex min-h-[44px] items-center`). נמדד בדפדפן ב-1280 וב-390: 44px בכל קישור, בלי גלישה אופקית.
- **canonical:** `/` ו-`/login` נוספו לטבלת `SPA_META` ב-`src/services/spaMeta.ts`, כך שה-HTML הגולמי כולל `<link rel="canonical">` (לדף הבית אותו title/description שכבר היו ב-`client/index.html`). `scripts/test-spa-meta.ts` הורחב.
- **בלי שינוי לוגיקה:** ללא תשלומים, אימות, קופונים או מיגרציות. שינוי ה-head בשרת בלבד.

## חלק 100 – עיצוב v3 לכל המוצר, שלב א: דפי משפט ו-404 (משימה #26, קובי)
- **דגל:** `?ui=v3` מפעיל את העיצוב החדש ונשמר בדפדפן (`pagey_ui`, `client/src/ui/flag.ts`). `?ui=v2` או `?ui=off` מכבים. **ברירת המחדל נשארת העיצוב הנוכחי** עד שמשה מאשר אחרי QA. `applyUiFlag()` מוסיף גם class `ui-v3` על `<html>` לשימוש בשלבים הבאים.
- **מה עוצב:** `LegalLayout` (תנאי שימוש, פרטיות, נגישות) ו-`NotFound`. כותרת על רקע הגרדיאנט של "סגנון מובלט", כרטיס תוכן לבן עם פינות 24, כותרות סעיף עם פס כחול, ופילס ניווט בין שלושת המסמכים (44px, `aria-current` על הנוכחי). כל הסגנון ב-`client/src/ui/ui-v3.css` תחת `.uv3`.
- **בלי שינוי טקסט משפטי:** `Privacy.tsx`, `Terms.tsx`, `Accessibility.tsx` לא שונו כלל; רק המעטפת (`LegalSection` / `LegalList` / `LegalLayout`) מתחלפת לפי הדגל.
- **נבדק בדפדפן:** 1280 ו-390, בלי גלישה אופקית, כל יעדי המגע לפחות 44px (כפתורי 404: 48px), טקסט לבן על הגרדיאנט.
- **שלבים הבאים:** התחברות ואיפוס סיסמה (עיצוב בלבד, באישור משה), "הדפים שלי" בדשבורד, אשף, StartJourney ו-PublicAudit, דפי השיווק, SeoPlan (תשלום, בנפרד), אדמין אחרון.

## חלק 101 – קטלוג תוכניות הקידום ומנוי שנתי בחיוב יחיד (משימה #30, שלב 2, איציק)

**ממתין לאישור משה לפני מיזוג (תשלומים). דורש הרצת מיגרציה 046. `SEO_SUBSCRIPTION_ENABLED` נשאר false.**

- **קטלוג (`src/config/seoCatalog.ts`):** ארבע תוכניות במקום אחד: `monthly` 250, `monthly_page` 265, `annual` 2,500, `annual_page` 2,650 (בשקלים, כולל מע"מ). `SEO_PLAN_PRICE` כבר לא נקרא. מקור האמת לחיוב הוא השרת בלבד.
- **API קריאה בלבד ללקוח:** `GET /api/seo/plans` (ציבורי, מחירים בלבד): לכל תוכנית `id`, `cycle` (`month`/`year`), `withPage`, `price`, `months`, `pricePerMonth`, `savingVsMonthly` (שנתי: 500, ועם דף: 530), וגם `terms` (שנתי = תשלום אחד, בלי חידוש אוטומטי, בלי החזר על חודשים שנותרו). `GET /api/seo/subscription` מחזיר גם `catalog` ובמנוי `planId`, `cycle`, `withPage`, `renews`.
- **התחלת מנוי:** `POST /api/seo/subscription/start` מקבל `{ plan }` (ברירת מחדל `monthly`; תוכנית לא מוכרת → 400 `bad_plan`).
- **חודשי:** הוראת קבע כמו קודם, בסכום התוכנית.
- **שנתי:** חיוב יחיד בסאמיט (`beginSinglePaymentRedirect`, בלי הוראת קבע). פריסה לתשלומים נבחרת בעמוד הסליקה של סאמיט (`MaximumPayments: 12`). **לא מאומת** עד חיוב הבדיקה של משה: שפריסה אכן מוצעת, ושהסכום שמאומת בפריסה הוא הסכום הכולל. התוקף 12 חודשים מהתשלום (או מסוף התקופה אם נרכש לפניו), `addMonths` בלי סחף של חודשים קצרים.
- **סוף שנה:** אין חיוב אוטומטי, ולכן אין `past_due` ואין תקופת חסד: התקופה פשוט נגמרת והמנוי עובר ל-`canceled`. **ביטול** מכבה חידוש בלבד, בלי קריאה לסאמיט ובלי החזר. רכישה חוזרת פותחת שנה חדשה.
- **תזכורת:** 14 יום לפני סוף שנה נשלח מייל (`seoReminder.mailer.ts`), פעם אחת לכל תקופה (`reminder_for_period_end`, נכתב רק אחרי ששליחה הצליחה, ולכן נכשלה = ננסה בסריקה הבאה). מנוי חודשי לא מקבל אותו.
- **מיגרציה 046:** עמודות `plan_id`, `cycle`, `with_page`, `reminder_for_period_end` בטבלה `seo_subscriptions` (ברירות מחדל = חודשי בלי דף, ולכן שורות קיימות נשארות נכונות). ניתן להרצה חוזרת. עד שמריצים אותה, ה-API מתדרדר כמו קודם ("המנוי עוד לא הופעל").
- **לא כלול (שלב 3):** תוספת הדף (זכאות לדף אחד כל עוד המנוי פעיל, הקפאה בביטול או בחוב).
- **בדיקות:** `test-seo-subscription.ts` (קטלוג, שנתי מקצה לקצה, ביטול, תזכורת, סוף שנה), `test-subscription-state.ts`. הבדיקות תפסו באג אמיתי בגרסה ראשונה של `addMonths` (סחף של ימים בשרשור חודשים).

## חלק 102 – דף נחיתה כלול בתוכניות "עם דף" (משימה #30, שלב 3, איציק)

**ממתין לאישור משה לפני מיזוג (תשלומים). דורש הרצת מיגרציה 047 (ועוד 046 מהשלב הקודם). בנוי על PR של שלב 2.**

- **הכלל:** תוכנית `monthly_page` / `annual_page` כוללת דף נחיתה אחד מפורסם כל עוד המנוי פעיל. הלקוח יוצר ומפרסם את הדף כרגיל, ופשוט לא נצרך לו קרדיט דף (`publishIncludedPage` ב-`landing.controller.ts`, לפני בדיקת היתרה). דף נוסף נקנה בנפרד במחיר הדף הבודד (250), כמו היום.
- **איזה דף:** טבלה חדשה `seo_addon_pages` (שורה אחת לחשבון, RLS ENABLE+FORCE). הדף נרשם לפני הפרסום, כך ששני פרסומים במקביל לא יקבלו שניהם דף חינם. אם הדף שנרשם נמחק, המקום מתפנה.
- **חיבור למנוי:** `reconcileAddonPage` (ב-`seoPageAddon.service.ts`): מנוי פעיל (כולל תקופת החסד של 7 ימים בחוב) = הדף באוויר ו-`expires_at` שלו הוא סוף התקופה ששולמה; מנוי שנגמר, בוטל, או עבר לתוכנית בלי דף = הדף **מוקפא** (יורד מהאוויר, התוכן והלידים נשמרים). רכישה חדשה מחזירה אותו. מופעל אחרי כל תשלום מאומת ובכל סריקת מנויים (פעם ב-6 שעות), גם כתיקון עצמי.
- **ממשק ללקוח:** `GET /api/seo/subscription` מחזיר במנוי `page: { included, pageId, status }`.
- **לא מחודש ב-99:** סריקות החידוש (תזכורות, הקפאה, תזכורות הקפאה, מחיקה) מדלגות על דף כלול, ובקשת חידוש ל-99 עבורו נדחית (`managed_by_subscription`, 409).
- **להחלטת משה:** דף כלול מוקפא **לא נמחק אוטומטית** אחרי 12 חודשים (בניגוד לדף רגיל), כדי לעמוד ב"הקפאה, לא מחיקה". אם רוצים תקרה, זו הגדרה של שורה אחת.
- **בטוח לפריסה לפני המיגרציה:** כל הקריאות לטבלה החדשה מתדרדרות ל"אין דף כלול" אם היא חסרה.
- **בדיקות:** `scripts/test-seo-page-addon.ts` (פרסום בלי קרדיט, דף אחד בלבד, דף של מישהו אחר, הארכה בחידוש, הקפאה בסיום, החזרה ברכישה, תקופת חסד, מחיקה, לפני מיגרציה).

## חלק 103 – הסרת `supabaseSession` (משימה #33, איציק)

אושר על ידי משה. ה-middleware רץ בכל בקשה (גם קבצים סטטיים ודפים ציבוריים) וקרא ל-`supabase.auth.getUser()` כדי לרענן עוגיות סשן של Supabase. האפליקציה עובדת עם טוקן ב-`Authorization` ו-`localStorage`, אין עוגיות סשן, ושום קוד לא קרא לתוצאה, ולכן זו הייתה פנייה לרשת בלי שימוש בכל בקשה. הוסרו `supabaseSession` מ-`app.ts` והקבצים `utils/supabase/middleware.ts` ו-`utils/supabase/server.ts` (שרק הוא השתמש בו). `requireAuth` לא שונה: אימות הטוקן בנתיבים מוגנים נשאר זהה. בדיקה ב-`test-server-timing.ts`. הערה: חבילת `@supabase/ssr` נשארת ב-`package.json` כי `utils/supabase/client.ts` (שלא בשימוש בשרת) עדיין מייבא אותה.

## חלק 105 – הסבר ליד הציון: למה נמדדים מול הגבוה ביותר (משימה #32, קובי)
- **הבעיה:** אחרי #22 עסק שנמצא בחציון או מעליו נמדד מול העסק עם הכי הרבה ביקורות באזור, ולכן הציון שלו יכול לרדת מעט (בדוגמת הבדיקות: 100→91). בלי הסבר זה נראה כאילו הכרטיס נפגע. משה אישר את השינוי בתנאי שמדגישים אותו ללקוח.
- **מה נוסף:** כרטיס הסבר (`role="note"`) מתחת לציון, בכרטיס הביקורת בדשבורד וב-`/audit` הציבורי. לעסק מעל החציון: "למה הציון נמדד מול הגבוה ביותר?", עם מספר הביקורות שלו, החציון, הגבוה ביותר והפער בביקורות, ושורה ש"זה לא אומר שהכרטיס נפגע". לעסק מתחת לחציון: "מול מה הציון נמדד?" ומה יהיה היעד הבא. בלי benchmark: לא מוצג (השורה הקיימת כבר אומרת שנמדדים מול יעדים כלליים).
- **קוד:** `scoreExplainer()` בפונקציה טהורה ב-`client/src/lib/auditShared.ts` + בלוק קטן ב-`BusinessAuditCard.tsx`. אין שינוי בשרת ובחישוב הציון. תמונת ה-Snapshot לא שונתה (אין בה מקום).
- **נוסחים:** עובדות בלבד, בלי הבטחת דירוג בגוגל. `scripts/test-score-explainer.ts` בודק את המספרים, את מצב "כבר בגבוה ביותר" ואת היעדר ניסוחי הבטחה.
- **תיקון נלווה:** ה-honeypot של טופס הלידים ב-`AuditLeadForm.tsx` היה ממוקם ב-`left:-9999px`, ובעמוד RTL זה יצר גלילה אופקית ב-`/audit` מרגע שהטופס מופיע (נמדד: רוחב מסמך 10,389px). עכשיו חבוי בלי היסט (`clip-path`), ללא שינוי בלוגיקה. נבדק: אין גלישה אופקית ב-1280 וב-390.

## חלק 104 – דשבורד הקידום v3 כברירת מחדל + תיקון טקסט "בדיקה ראשונה" (משימה #34, קובי)
- **מה השתנה:** `dashV3Enabled()` (`client/src/dashboard/v3/flag.ts`) מחזיר עכשיו `true` כברירת מחדל, לכל חשבון. מי שרוצה לחזור: `?dash=v2` או `?dash=v1` (נשמר בדפדפן באותו מפתח `pagey_dash`), ו-`?dash=v3` מחזיר. מצב אחסון חסום או שגיאת קריאה = ברירת המחדל, v3.
- **גם לא נמחק דבר:** `SeoDashboardV2` ו-`SeoProductPanel` נשארים ונגישים בדגל; `Dashboard.tsx` לא שונה.
- **טקסט:** "בדיקה ראשונה" כבר לא אומרת "שלושת המובילים". אחרי #22 הביקורות נמדדות מול חציון העסקים הדומים באזור (ועסק מעל החציון מול הגבוה ביותר), והטקסט עכשיו: "משווים את הכרטיס לעסקים דומים באזור (חציון הביקורות והעסק עם הכי הרבה ביקורות, פרטים ותמונות)". עודכנו `v3/copy.ts`, `guided.ts` ו-`journey.ts` (מחרוזות בלבד, בלי לוגיקה), לפי §5 המעודכן באפיון.
- **בדיקות:** `scripts/test-dash-flag.ts` (11 תרחישים: ברירת מחדל, opt-out, זכור, `?dash=v3` גובר, אחסון חסום).
- **להחלטת משה לפני מיזוג:** זה משנה את מה שכל לקוח קידום רואה. ה-PR ממתין לאישורו.

## חלק 108 – חיבור כרטיס כשהמשתמש מנהל ולא בעלים (סשן התיקונים, סעיף 3, איציק)

**ממצאי הקוד**
- **חיבור דרך מייל גוגל אחר:** אפשר. החשבון ב-Pagey נקבע לפי `state` החתום שנוצר בכניסה לאתר, ובקשת ההרשאה היא רק `business.manage` (בלי `email` או `openid`), כך שאף מקום לא משווה את מייל הגוגל למייל Pagey. מי שמאשר בגוגל, מכל חשבון, מקבל חיבור שנשמר על חשבון Pagey שהתחיל את התהליך.
- **מנהל מול בעלים:** `listLocations` קורא `accounts.list`, שלפי התיעוד של גוגל מחזיר את כל החשבונות שהמשתמש **בעלים שלהם וגם כאלה שיש לו בהם הרשאות ניהול**, בלי סינון תפקיד בקוד שלנו. כרטיס של מנהל מופיע ברשימה אם גוגל מחזירה אותו, ואפשר לבחור אותו (`PUT /api/seo/gbp/location`, או `needsChoice` כשיש כמה). הבחירה האוטומטית מעדיפה כרטיס שה-`placeId` שלו שווה לעסק ששמרנו.
- **מגבלות קיימות (לא שונו):** רק 5 החשבונות הראשונים, ו-100 מיקומים לחשבון בלי דפדוף. הזמנת ניהול שלא אושרה עדיין לא נראית ב-API. עד שגוגל מאשרת לפרויקט את Business Profile API, הקריאות מחזירות מכסה 0 (429) והלקוח רואה "עוד לא אושר" (`quota_pending`), גם אם החיבור עצמו תקין. זה חוסם בדיקה אמיתית של "מנהל" עד האישור.
- **באג שתוקן באבחון (`gbpDiagnose.service.ts`):** האבחון בדק רק את החשבון הראשון. כרטיס שמנוהל דרך חשבון שני (קבוצה) לא נמצא, ואם בחשבון הראשון אין מיקומים האבחון **דיווח "works"** בלי לבדוק ביצועים וביקורות. עכשיו הוא עובר על אותם חשבונות כמו המוצר, מציג לכל חשבון סוג ותפקיד (`PERSONAL/PRIMARY_OWNER`, `LOCATION_GROUP/SITE_MANAGER`) ומספר מיקומים, קורא ביקורות דרך החשבון שמחזיק את הכרטיס, ו"אין חשבונות" או "אין כרטיסים" מחזירים פסק דין חדש `no_locations` עם הסבר מה לעשות (המייל צריך להיות מנהל והזמנה מאושרת), במקום "works".
- **בדיקות:** `test-gbp-diagnose.ts` (מנהל דרך חשבון שני, אין כרטיסים, אין חשבונות).

**למשה לבדוק ב-Google Cloud Console (הקוד לא יכול לדעת)**
1. **מצב מסך ההסכמה:** Google Auth Platform ← Audience. במצב Testing רק מיילים שנרשמו כ-Test users יכולים לאשר, והטוקן פג אחרי 7 ימים. הסקופ `business.manage` רגיש, ולכן ב-Production נדרש אימות של גוגל. צריך לרשום כ-test user את **מייל הגוגל שמאשר** (מייל הפיתוח שהוא מנהל בכרטיס), לא בהכרח את Pagey. אצלנו לא ידוע אם mmmtweb2 רשום.
2. **אישור Business Profile API לפרויקט:** בלי אישור הנתונים לא יוצגו (429).
3. `GBP_CONNECT_ALLOWED_EMAILS` מסנן לפי **מייל Pagey**, לא מייל גוגל; ריק = כולם.
4. **סדר בדיקה:** בעל הכרטיס מוסיף את המייל כמנהל, המנהל מאשר את ההזמנה, מתחברים מהדשבורד, ובאדמין מריצים את אבחון GBP: הוא יראה את החשבון והכרטיס אם גוגל מחזירה אותם.

## חלק 107 – איפוס חשבון בדיקה (סשן התיקונים, סעיף 2, איציק)

קובץ `docs/test-account-reset.sql`, ש**משה מריץ בעצמו** ב-Supabase SQL editor. יוצר פונקציה זמנית (נעלמת בסוף החיבור) `pg_temp.reset_seo_account(אימייל, האם_לבצע)`. קריאה עם `false` רק סופרת מה יימחק (בדיקה), עם `true` מאפסת בפועל, והתוצאה היא טבלה של שורות שנמצאו ושנמחקו לכל טבלה. מאפסת: `is_admin` ל-false, `user_products`, `seo_subscriptions` ואירועי החיוב שלו, `seo_addon_pages`, `seo_manual_premium`, `seo_journey` ו-`journey_events`, `seo_businesses` (עם ערכות התוכן והשירותים), `seo_setup_steps`, `gbp_connections`, `seo_feedback`, `seo_email_prefs`, `seo_digest_log`. החשבון, דפי הנחיתה, הקרדיטים והלידים לא נוגעים. טבלה שלא קיימת (למשל לפני מיגרציה 047) מדולגת. נבדק על Postgres מקומי (pglite): בדיקה לא משנה כלום, איפוס משפיע על האימייל המבוקש בלבד, אימייל לא קיים נעצר בשגיאה. הוראת קבע אמיתית שנפתחה בסאמיט לא מתבטלת מכאן ויש לבטל ידנית.

## חלק 109 – תשלום אמיתי: בטיחות ותפעול (סשן התיקונים, סעיף 4, איציק)

מסמך בלבד, `docs/payment-safety.md`, בלי שינוי קוד: מה מאומת ומה לא בסאמיט, מה עושים כשחיוב הצליח אבל ההחזרה נכשלה (כתובת `return` בטוחה וחוזרת על עצמה עם `ref` ומספר תשלום), חידוש חודשי שלא נקלט, ביטול ידני של הוראת קבע, איפה רואים תשלום שלא נקלט (שאילתות ושורות יומן), ורשימת בדיקה אחרי חיוב ה-₪1.

## חלק 110 – מסלול הלקוח בפרודקשן (סשן התיקונים, סעיף 5, איציק)

מסמך בלבד, `docs/customer-path.md`, בלי שינוי קוד: סדר פריסה (מיגרציות 046 ואז 047 לפני הקוד), כל משתני הסביבה לפי חובה/בדיקה/אופציונלי, שלושה עשר צעדי הלקוח מההרשמה ועד הפעלת הקידום ומה עלול להיתקע בכל אחד, ותסריט בדיקה של משה. לב העניין: בלי `PAYMENT_GATE_ENABLED=true` ההפעלה היא בטא חינמית ולא תשלום, וחשבון אדמין או עם הרשאה ידנית לא ישלם.

## חלק 106 – מצב בדיקה לתשלום (סשן התיקונים, סעיף 1, איציק)

**ממתין לאישור משה לפני מיזוג (תשלומים). כבוי כברירת מחדל.**

- **מה זה:** שני משתני סביבה, `SEO_TEST_PRICE` (בשקלים, למשל `1`) ו-`SEO_TEST_EMAILS` (אימיילים מופרדים בפסיקים). אימייל שברשימה משלם את סכום הבדיקה בכל תוכנית, חודשית ושנתית, עם או בלי דף. כל אימייל אחר משלם תמיד את מחיר הקטלוג.
- **בטיחות:** המצב פועל רק כששני המשתנים קיימים ותקינים. מחיר חסר, ריק, אפס, שלילי, לא מספר או גדול מ-1,000 מכבה אותו, כדי שטעות הקלדה לא תגרום ללקוחות רגילים לשלם כמה אגורות. התאמת אימייל מדויקת (בלי רגישות לאותיות או לרווחים, בלי התאמה חלקית). בכל התחלת מנוי במצב בדיקה נרשמת שורת יומן בלי האימייל.
- **איך זה עובד:** `seoTestPrice` ב-`config/seoPlan.ts`, ו-`startSubscription` משתמש בו במקום מחיר הקטלוג. הסכום נשמר בשורת המנוי (`amount`), ולכן אימות התשלום בהחזרה בודק מול סכום הבדיקה, והוראת הקבע החודשית בסאמיט נפתחת באותו סכום. התוכנית עצמה (`plan_id`, ימי תוקף, דף כלול) אמיתית.
- **להפעלה לבדיקה:** `SEO_TEST_PRICE=1`, `SEO_TEST_EMAILS=<המייל של משה>`, פריסה, ואחרי הבדיקה למחוק את שני המשתנים ולפרוס שוב.
- **בדיקות:** `test-seo-subscription.ts` סעיף 12 (כבוי כברירת מחדל, ערכים לא תקינים, התאמה מדויקת, חודשי ושנתי, ומשתמש אחר משלם את מחיר הקטלוג וסכום הבדיקה לא מפעיל לו מנוי).

## חלק 111 – בורר ארבע התוכניות ב-`/seo-plan`, קישור תשלום ומסך אחרי התשלום (משימות #31 וסעיפים 3, 4, 6 בסשן התיקונים, קובי)
- **הבורר:** `/seo-plan` מציג חודשי / שנתי ועם / בלי דף נחיתה (4 תוכניות) מתוך `GET /api/seo/plans`. אף מחיר לא מוקלד בקליינט: המחיר הסופי כולל מע"מ, "חוסכים X בשנה", "בערך Y לחודש" ותוספת הדף כולם נגזרים מהקטלוג של השרת. הכפתור שולח `POST /api/seo/subscription/start` עם `{plan: <id>}`; ההחזרה מסאמיט לא שונתה. עיצוב "מובלט" (`ui/ui-v3.css`).
- **תנאי ביטול לפני התשלום:** חודשי: מתחדש כל חודש, מבטלים בכל רגע, הגישה עד סוף התקופה ששולמה. שנתי: חיוב אחד, לא מתחדש, תזכורת 14 יום לפני הסוף, ביטול = ביטול חידוש בלבד בלי החזר על חודשים שנותרו, וסימון "קראתי והבנתי" חובה לפני שהכפתור נפתח. "עם דף": דף אחד כל עוד המנוי פעיל, ביטול מקפיא (לא מוחק), דף נוסף במחיר דף בודד. לא נכתב דבר על פריסה לתשלומים, כי שדות סאמיט עוד לא אומתו.
- **קישור תשלום (סעיף 4):** כפתור "העתקת קישור לתשלום" פותח את אותו תהליך אבל רק מחזיר את הכתובת, מעתיק אותה ומציג שדה להעתקה ידנית. הקישור פותח את עמוד התשלום של התוכנית שנבחרה, והחיוב נקשר לחשבון שיצר אותו. כל לחיצה יוצרת שורת מנוי ממתינה חדשה בשרת. **לבדוק עם איציק** שהקישור נפתח ממכשיר אחר.
- **מסך אחרי התשלום (סעיף 6):** `SeoReturnBanner` בראש הדשבורד, בכל תצוגה, לפי `?seo_subscription=`. `ok`: מאשר מול `GET /api/seo/subscription` שהמנוי פעיל ואז מציג סוג תוכנית, תאריך ("תקף עד" / "החיוב הבא") וכפתור "המשך להקמה". `review`: "מאשרים את התשלום…" ובדיקה חוזרת עד 5 פעמים, ואם עדיין לא אושר: "אם חויבתם אל תשלמו שוב". `cancel`: "התשלום בוטל, לא חויבתם" וחזרה לבחירה. `error`: כנ"ל. ההודעה הישנה בתוך כרטיס המנוי הוסרה כדי שלא תוצג פעמיים.
- **כרטיס המנוי בדשבורד:** מציג סוג תוכנית, מחיר החיוב של התוכנית עצמה (לא רק הבסיס), תאריך חיוב או תפוגה, מצב הדף הכלול, וטקסט ביטול מתאים לשנתי.
- **קוד:** `client/src/lib/seoPlans.ts` (פונקציות טהורות), `SeoPlan.tsx`, `SeoReturnBanner.tsx`, `SeoSubscriptionCard.tsx`, שורה אחת ב-`Dashboard.tsx`. אין שינוי בשרת, בחיוב, באימות ובקופונים. `scripts/test-seo-plans.ts` בודק גם את התאמת התוכניות והמחירים לקטלוג השרת.
- **פתוח (לא נכלל, מחוץ להיקף הסשן):** `Terms.tsx` עדיין אומר "אין ב-Pagey מנוי ואין חיוב חוזר" וסעיף 3 אינו מזכיר את מנוי הקידום, כולל ניסוח ביטול שנתי בלי החזר. נדרש סעיף משפטי לפני חיוב לקוח אמיתי, רצוי בבדיקת איש מקצוע.

## חלק 111 – מצב בדיקה: תשלום גם לחשבון שכבר יש לו הרשאה (משימה #36, איציק)

חשבון שמופיע ב-`SEO_TEST_EMAILS` (כש-`SEO_TEST_PRICE` תקין) עוקף את `already_has_access` ב-`POST /api/seo/subscription/start`, כדי שחשבון הניהול של משה יוכל לבצע חיוב בדיקה בלי איפוס. כל חשבון אחר עם הרשאה ידנית עדיין מקבל 409. ההחזרה מסאמיט מפעילה את המנוי אבל לא דורסת הרשאה ידנית (`mirrorEntitlement` כבר שמר על זה; נוספה בדיקה שמוכיחה שהשורה ב-`user_products` זהה לפני ואחרי תשלום וביטול). `GET /api/seo/subscription` מחזיר עכשיו `testMode: boolean` בשורש התשובה: `true` רק לחשבון ברשימה כשהמצב פעיל, אחרת `false`. אין שינוי בלקוח.

## חלק 113 – שליחת בדיקה של הסיכום: הסיבה האמיתית מוצגת לאדמין (אבי)

כשכפתור "שליחת בדיקה" בטאב הסיכומים נכשל, ההודעה אמרה רק "בדקו RESEND_API_KEY ו-DIGEST_SECRET", בלי הסיבה. עכשיו התשובה כוללת `detail` (הודעת השגיאה של Resend או של השרת, עד 300 תווים) והלקוח מציג אותה, והטקסט הכללי תוקן: `DIGEST_SECRET` לא נדרש לשליחת בדיקה, אבל `RESEND_FROM_EMAIL` על דומיין מאומת כן (ברירת המחדל `onboarding@resend.dev` שולחת רק לבעל חשבון ה-Resend). נתיב אדמין בלבד, בלי שינוי בשליחה האוטומטית.

## חלק 114 – עיצוב "פנקס" כברירת מחדל לדפי לקוח, וכתובת קריאה כבר ביצירת הדף (קובי, בעקבות דף אמיתי של משה)
- **עיצוב:** דף נחיתה רגיל (לא דף-בן/SEO) נטען עכשיו בעיצוב "פנקס" (designV3) כברירת מחדל. `?design=1` (קלאסי) ו-`?design=2` (v2) הם הדרך לחזור לעיצוב הישן; `?design=3` עדיין כופה פנקס, גם על דף-בן. ההכרעה בקובץ אחד: `client/src/lib/designChoice.ts` (`isDesignV3`), בדיקה: `scripts/test-design-choice.ts`. אותו נימוק כמו v2: אין עדיין לקוחות משלמים, לכן לא נעשה "הקפאה" של דפים ישנים.
- **כתובת:** סאב-דומיין (`cafe-dani.pagey.co.il`) נקבע עד היום רק ברגע הפרסום, ולכן דף בטיוטה (וגם מסך "האתר שלך מוכן" באשף) הראה `pagey.co.il/p/<תווים אקראיים>` כמו בגרסה הראשונה. עכשיו `createLandingPage` שומר את הסאב-דומיין כבר ביצירה (מוגבל ב-3.5 שניות, נכשל בשקט ונופל לתעתיק או ל-`page-xxxx`), האשף מציג אותו (`publicPageLabel`), ו-`backfillSubdomains` משלים גם טיוטות קיימות בלי סאב-דומיין (רק דפי שורש).
- **שימו לב:** קישור "פתח את הדף שלי" ו"צפייה בדף" נשארים `/p/<slug>`, כי הצפייה בטיוטה דורשת התחברות בדומיין הראשי; הסאב-דומיין עצמו עובד לציבור מרגע הפרסום.

## חלק 115 – ליבת המוצר האוטומטי: כרטיס האמת, פוסטים שבועיים, תשובות לביקורות ויומן פעולות (שרת)

התוכנית המלאה וההחלטות: `docs/mvp-plan.md` (מחליף את `closing-session.md` כמקור האמת למה שנשאר).
שרת בלבד, בלי שינוי בלקוח, בתשלומים, באימות או בקופונים. מיגרציה `048_autopilot_core.sql`.

**מה נוסף**
- **כרטיס האמת** (`businessTruth.ts`, `businessTruth.service.ts`): פרטי העסק נקראים מכרטיס העסק בגוגל (שם, טלפון, קטגוריות, שירותים, אזורי שירות, תיאור, שעות, קישור לביקורת), הלקוח משלים ומאשר פעם אחת. בדיקת מוכנות אומרת מה מלא, מה חלש ומה חסר. בלי אישור שום דבר אוטומטי לא רץ. שם, כתובת וקטגוריה לא נערכים אצלנו (שינוי שלהם שייך לגוגל).
- **פוסט שבועי** (`gbpPosts.ts`, `gbpPosts.service.ts`): נכתב מכרטיס האמת, מחכה 48 שעות לעריכה או לעצירה, ואז מתפרסם לבד. לא מפרסמים בעצמנו בשבת (שישי 14:00 עד מוצאי שבת) או בלילה. במצב "באישור" מתפרסם רק אחרי לחיצה.
- **תשובות לביקורות** (`autoReplies.service.ts`): 4–5 כוכבים, תשובת תודה מתפרסמת לבד (אחרי שעתיים שבהן בעל העסק יכול לענות בעצמו, ולא בשבת או בלילה). תשובה שמתפרסמת בלי אדם באמצע נכתבת רק מהמשפטים שלנו, בשם הפרטי של הכותב ובשם שירות מכרטיס האמת אם הוזכר בביקורת; מודל לא כותב אותה, כי טקסט הביקורת נכתב בידי זר. 1–3 כוכבים, תמיד טיוטה שמחכה לאישור (אותה מודל רשאי לנסח). כל ביקורת מטופלת פעם אחת. לחשבון שהמוצר האוטומטי מטפל בו, סריקת ההתראות הישנה רק שולחת מייל על טיוטות שמחכות.
- **עמידות הפרסום:** פוסט שגוגל קיבלה ולא נרשם אצלנו לא נשלח שוב; יש תמיד פוסט שבועי אחד שמחכה ולא תור (פוסט חדש מחליף את הקודם שלא פורסם); פוסט שנכתב לעסק שכבר לא מחובר נזרק; עריכה של הרגע האחרון היא זו שמתפרסמת.
- **יומן פעולות והגדרות** (`automation.service.ts`): כל פעולה שלנו נרשמת בשורה שהלקוח יראה ("מה עשינו בשבילך"), ולכל מנוע שלושה מצבים: אוטומטי, באישור, כבוי.

**כללי בטיחות לטקסט שנוצר:** רק עובדות מכרטיס האמת; משפט עם מספר שלא מופיע בו נמחק; בלי קישורים, בלי טלפון שאינו של העסק, בלי "הכי טוב" או "מובטח". טקסט שלא עובר את הבדיקות מוחלף בנוסח פשוט ונכון שנכתב בלי מודל. טקסט הביקורת מגיע למודל כנתון בלבד.

**נתיבים** (כולם אחרי התחברות ומוצר פעיל): `GET/PUT /api/seo/truth`, `POST /api/seo/truth/sync`, `POST /api/seo/truth/approve`, `GET/PUT /api/seo/automation`, `GET /api/seo/posts`, `PUT /api/seo/posts/:id`, `POST /api/seo/posts/:id/publish`, `POST /api/seo/posts/:id/skip`, `GET /api/seo/activity`.

**הפעלה:** הכל כבוי עד `AUTOPILOT_ENABLED=true` (ופריסה מחדש). בלי המתג המסכים עובדים (קריאה, עריכה ואישור של הכרטיס) ושום דבר לא מתפרסם. הסדר: מיגרציה 048, אחר כך פריסה.

**לא אומת מול גוגל האמיתי:** קריאת פרטי המיקום, פרסום פוסט ותשובה לביקורת נבדקו מול תשובות מדומות בלבד, כי המכסה ל-API עדיין לא נבדקה בפרויקט. כשהמכסה סגורה (429) פוסט נשאר מתוזמן ותשובה נשארת טיוטה.

**בדיקות:** `test-business-truth.ts`, `test-gbp-posts.ts`, `test-auto-replies.ts`.

## חלק 116 – חיבור ל-Pagey: דף נחיתה בלחיצה אחת מכרטיס האמת, ודפי ביטויים לפי כלל איכות (שרת)

`docs/mvp-plan.md`, חלק ג. שרת בלבד; בלי שינוי בתשלומים, באימות או בקופונים, ובלי מיגרציה.

- **דף נחיתה בלחיצה אחת:** `POST /api/seo/truth/landing` ממלא מכרטיס האמת את אותם שדות שהאשף אוסף (שם, טלפון, תחום, שירותים, אזורים, שעות, תיאור) ויוצר טיוטה מלאה דרך אותו קוד יצירה של האשף (אותן מכסות, אותו כותב, אותן בדיקות). לא מפרסם ולא מחייב: הלקוח קורא ולוחץ פרסום בדף עצמו. לחשבון שכבר יש לו דף מוחזר הדף הקיים ולא נוצר שני. טלפון נייד מקבל כפתור וואטסאפ, קווי מקבל כפתור חיוג.
- **דפי ביטויים** (`phrasePlan.ts`): `GET/POST /api/seo/truth/phrases`. ביטוי הוא תמיד "שירות באזור" מכרטיס האמת, לא טקסט חופשי. קודם דף אחד לכל שירות באזור הראשי; אזור שני רק לשירות שיש לו תיאור משלו; אף פעם לא אזור שלישי. עד 5 דפים, ועד 10 לעסק עם 4 שירותים ושני אזורים לפחות. ביטוי שכמעט זהה לדף קיים (כולל יחיד ורבים) נדחה, עם הסבר ללקוח. הדפים עצמם נוצרים במנגנון הדפים הבנים הקיים ועולים לאוויר עם דף הנחיתה.
- הנתיבים הישנים של דפים בנים (`/businesses/:id/child-pages`) לא שונו.

**בדיקות:** `test-phrase-plan.ts`, והרחבה של `test-business-truth.ts`.

## חלק 117 – הדוח החודשי מראה מה עשינו ואיך הגיעו הפניות (שרת)

`docs/mvp-plan.md`, א6. למייל הסיכום החודשי נוספו שני חלקים, שמופיעים רק כשיש מה לומר: **"מה עשינו בשבילכם"** (פוסטים שפורסמו, ביקורות שנענו, דפים שנוצרו וטיוטות שמחכות לאישור, מתוך יומן הפעולות) ו**"איך הגיעו אליכם"** (הצגות הכרטיס, לחיצות חיוג, בקשות הגעה וכניסות לאתר ב-30 הימים האחרונים, מהמספרים של גוגל עצמה). כשגוגל לא מחוברת או לא עונה החלק פשוט לא מופיע. חשבון בלי המוצר האוטומטי מקבל את המייל הקודם בלי שינוי. המתג (`MONTHLY_DIGEST_ENABLED`) והנמענים לא שונו. בדיקות: הרחבה של `test-digest.ts`.

## חלק 112 – הוראת קבע שלא נוצרה: תיקון customerId ורישום מפורט (משימה #39, איציק)

בחיוב ה-₪1 מ-2.11 לא נוצרה הוראת קבע בסאמיט ו-`sumit_customer_id` נשאר ריק. (1) באג תוקן: בכתובת ההחזרה סאמיט שולחת `OG-CustomerID` (לא `CustomerID`); עכשיו לוקחים אותו, ואם חסר אז את `CustomerID` של התשלום המאומת. (2) `SUMIT_DIAG=true` מדפיס שורות `[SUMIT-DIAG]` עם צורת הבקשה והתשובות (שדות וסוגים; ערכים רק ללא-מזהים, בלי נתונים אישיים) — `src/services/sumitDiag.ts`. (3) ניסויים כבויים כברירת מחדל: `SUMIT_RECURRENCE`, `SUMIT_RECURRING_ITEM_ID`. (4) התראה בלוג כשמנוי חודשי מאושר בלי מזהה הוראת קבע. הסיבה לכך שלא נוצרה הוראת קבע לא אומתה; ראו `docs/payment-safety.md` סעיף 8.

## חלק 119 – הדף כלול בכל מנוי, שתי תוכניות, והוראת קבע דרך ה-API המחזורי של סאמיט (תשלומים)

החלטות משה מ-12.11.2026. נוגע בתשלומים.

- **הדף כלול בכל מנוי.** כל חשבון שמחזיק את מוצר הקידום מפרסם דף נחיתה אחד בלי תשלום ובלי קרדיט דף. הזכאות נקראת מ-`user_products`, אותו מקום שקובע גישה למוצר, ולכן היא חלה גם על לקוח שמשה הקים ידנית ומחויב מחוץ למערכת (עד היום נדרש ממנו תשלום, כי לא הייתה לו שורת מנוי "עם דף"). כשהגישה נגמרת הדף מוקפא, לא נמחק. דף שני נקנה כרגיל.
- **שתי תוכניות נמכרות:** חודשי 250 ושנתי 2,500, כולל מע"מ. תוספת הדף (15 / 150) בוטלה. המזהים `monthly_page` ו-`annual_page` נשארים רק כדי ששורות קיימות ימשיכו להיפתר לתוכנית; אי אפשר לקנות אותם, ולקוח שקנה לפני השינוי שומר על הדף. עמוד `/seo-plan` מציג בחירה אחת: חודשי או שנתי.
- **הוראת קבע** (`sumitRecurring.ts`): דף הסליקה של סאמיט גובה תשלום אחד ולא יוצר הוראת קבע. הדרך של סאמיט ליצור אותה היא `/billing/recurring/charge/`. הזרימה החדשה: החודש הראשון משולם בדף הסליקה כמו היום (סאמיט שומרת את הכרטיס אצל הלקוח), ואחרי שהתשלום אומת השרת מבקש מסאמיט הוראת קבע על הכרטיס השמור, שהחיוב הראשון שלה חודש אחר כך (`Date_Start`). פרטי כרטיס לא עוברים דרכנו.
  - **כבוי** עד `SUMIT_STANDING_ORDER=after_payment`.
  - **לא אומת מול סאמיט.** שמות השדות נלקחו משני תיאורים של הסכמה שסאמיט מפרסמת, לא מקריאה שביצענו. שני דברים לא ידועים: שהנתיב מקבל לקוח לפי מזהה ומשתמש בכרטיס השמור, וש-`Date_Start` דוחה את החיוב הראשון. אם הוא לא דוחה, סאמיט תחייב מיד; התשובה תכיל תשלום, ואנחנו רושמים `ALERT` עם הסכום.
  - **לכן ההפעלה הראשונה חייבת להיות בבדיקת השקל** (`SEO_TEST_PRICE`, `SEO_TEST_EMAILS`) עם `SUMIT_DIAG=true`, ולא על לקוח אמיתי.

**בדיקות:** `test-standing-order.ts` (חדש), ועדכון של `test-seo-page-addon.ts`, `test-seo-plans.ts`, `test-seo-subscription.ts` לכללים החדשים.

## חלק 120 – מועד הפרסום האמיתי של פוסט, ופוסט ראשון מיד אחרי האישור (שרת)

- `GET /api/seo/posts` מחזיר לכל פוסט שמחכה גם `expectedAt`: מתי הוא באמת ייצא לבד. אם 48 השעות נגמרות בשבת או בלילה, זה הבוקר הפתוח הראשון אחריהן, כדי שהמסך לא יבטיח שעה שלא נקיים.
- `POST /api/seo/truth/approve` כותב את הפוסט הראשון מיד (עד 20 שניות, במאמץ סביר), כך שהלקוח רואה אותו במסך הבא ולא מחכה לסריקה. כשהמוצר כבוי (`AUTOPILOT_ENABLED`) לא קורה כלום.

## חלק 121 – חלון הפרסום של דף שכלול במנוי לא מציג מחיר

משה לחץ "שחרר לאוויר" על הדף הכלול במנוי וקיבל את חלון התשלום במחיר הרגיל. השרת כבר פרסם דף כזה בלי תשלום (חלק 119), אבל החלון בלקוח בדק רק יתרת קרדיטים: בלי קרדיטים הוא הציג מחיר, והבדיקה בשרת קרתה רק אחרי לחיצה על "לתשלום".
- שרת: `GET /api/landing/:id/included` עונה אם פרסום הדף מכוסה על ידי מוצר הקידום. אותה פונקציה (`includedPageAccess`) מחליטה גם בפרסום עצמו, כך שהחלון והפרסום לא יכולים לסתור זה את זה.
- לקוח (`LandingViewer.tsx`): לפני כל דבר אחר החלון שואל את השרת. דף מכוסה מקבל חלון "הדף כלול במנוי שלכם" עם כפתור "פרסמו את הדף", בלי מחיר ובלי קרדיט. אם בינתיים המקום נוצל לדף אחר, מוצג ההסבר הרגיל.

## חלק 122 – כתיבת ההשלמות חזרה לכרטיס העסק בגוגל (שרת, כבוי)

`docs/mvp-plan.md`, א5. אחרי שהלקוח אישר את פרטי העסק, מה שהשלים אצלנו וחסר בגוגל נוסף לכרטיס שלו:
- **תיאור העסק**, רק כשבגוגל אין תיאור. תיאור קיים לא מוחלף אף פעם.
- **שירותים שהלקוח הוסיף**, בסוף הרשימה הקיימת. ה-API מחליף את כל הרשימה בעדכון, ולכן הפריטים הקיימים נשלחים חזרה בדיוק כפי שנקראו ברגע הכתיבה, והחדשים אחריהם. שום פריט קיים לא נמחק ולא מנוסח מחדש.
- שם, כתובת, קטגוריה, טלפון ושעות לא נכתבים אף פעם (הקוד מסרב לכל שדה אחר).

**כבוי** עד `GBP_WRITEBACK_ENABLED=true`. **לא אומת מול גוגל האמיתי**: כדאי להדליק קודם על כרטיס של עסק אחד שמשה שולט בו ולבדוק את הכרטיס אחרי האישור. כישלון לא חוסם את האישור. בדיקות: הרחבה של `test-business-truth.ts`.

## חלק 123 – תנאי השימוש: סעיף מנוי "קידום העסק בגוגל" (טיוטה לבדיקת עורך דין)

התנאים אמרו "אין ב-Pagey מנוי ואין חיוב חוזר", וזה כבר לא נכון. שני המשפטים הוגבלו לדפי נחיתה שנרכשים בנפרד, ונוסף סעיף 5א שמתאר את המנוי כפי שהוא עובד בפועל: חודשי מתחדש עם ביטול בכל רגע, שנתי בתשלום אחד בלי חידוש אוטומטי, מה כלול, פרסום בשם הלקוח רק אחרי אישורו, בלי הבטחת תוצאה, תלות בגוגל, ותשלום שנכשל. בלי מחירים בטקסט (הם בעמוד בחירת התוכנית). **הנוסח לא עבר עורך דין**; שאלת זכות הביטול הצרכנית במנוי שנתי נשארת פתוחה ומנוסחת "בכפוף לזכויות הביטול לפי דין".

## חלק 127: טקסטים משפטיים והסרה מתזכורות טיוטה (ביקורת 16.11)

**לא עבר בדיקת עורך דין.** תיקון פערים בין הטקסטים לבין מה שהקוד עושה בפועל.

- **פרטי המפעיל במקום אחד:** `client/src/config/operator.ts`. השדות `[שם העסק המלא]`, `[מספר עוסק]`, `[כתובת]`, `[טלפון]` הם placeholders שמשה ממלא פעם אחת; מדיניות הפרטיות, תנאי השימוש והצהרת הנגישות קוראים מהם.
- **מדיניות פרטיות (16.11.2026):** שני המוצרים; רשימת המיילים שנשלחים באמת; סעיף חדש על חיבור כרטיס העסק בגוגל (הרשאת `business.manage`, אסימון מוצפן שמבוטל ונמחק בניתוק ובמחיקת חשבון, טקסט ביקורת ושם פרטי שנשלחים ל-Anthropic לטיוטה ולא נשמרים, הצהרת Limited Use וקישור למדיניות של Google); כל הספקים (Supabase, Anthropic, fal.ai, Unsplash, Google כולל Places, SUMIT, Resend, אחסון); מידע על מי שאינם לקוחות (פונים, אנשי קשר לבקשת ביקורת, לידים מהבדיקה החינמית, אירועי לחיצה); העברה לחו"ל; תקופות שמירה שהקוד אוכף בפועל.
- **תנאי שימוש:** "השירות" כולל את שני המוצרים, פרטי המפעיל, תאריך עדכון, ותקופת החסד במנוי היא 7 ימים (כמו `PAST_DUE_GRACE_DAYS`).
- **טופס פניות בדפי הנחיתה:** מתחת לכפתור: הפרטים נמסרים לעסק לצורך חזרה, נשמרים ב-Pagey, ומסירתם אינה חובה.
- **הבדיקה החינמית:** ליד הטופס קישור למדיניות הפרטיות ומייל לבקשת מחיקה.
- **מיילים:** בתחתית תזכורות הטיוטה, תזכורות החידוש ותזכורת המנוי השנתי: מי שלח, למה, ואיך פונים (`src/services/mailFooter.ts`).
- **הסרה בלחיצה מתזכורות טיוטה** (הן נשלחות גם למי שלא שילם): קישור חתום (אותו מנגנון של הסיכום החודשי, `DIGEST_SECRET`, עם ייעוד נפרד) וכותרת `List-Unsubscribe`. נתיב: `/api/users/email/drafts/unsubscribe`. מי שהסיר את עצמו לא מקבל תזכורות; מחזור החיים של הטיוטה לא משתנה. בלי `DIGEST_SECRET` אין קישור.
- **מיגרציה 049** (`049_draft_reminder_optout.sql`): עמודה `draft_reminders` ב-`seo_email_prefs`. עד שמריצים אותה, ההסרה מחזירה שגיאה זמנית והתזכורות ממשיכות כרגיל.
- בדיקות: `scripts/test-draft-optout.ts`.

## חלק 129: האוטומציה לא נכשלת בשקט (ביקורת 16.11)

- **כשל נראה.** סריקה שנכשלה אצל חשבון אחד או יותר נרשמת כ"נכשלה" בלוח הבריאות (`sweepError` ב-`opsMetrics.service.ts`), לא כ"תקינה". לסריקת התשובות דופק משלה לגוגל (`gbp_google_replies`), כך שהיא כבר לא מוחקת שגיאה של הפוסטים.
- **התראות לבעלים במייל:** חיבור גוגל שדורש חיבור מחדש, ופוסט שבועי שלא פורסם בשבוע האחרון, הם עכשיו התראות ברמת `bad`, שנשלחות במייל.
- **ביומן של הלקוח:** פוסט שוויתרנו עליו נרשם ביומן כ-`post_failed`, "לא הצלחנו לפרסם את הפוסט של השבוע בגוגל".
- **מייל ללקוח כשהחיבור לגוגל נותק** (`reconnectNotice.ts`): מייל אחד לכל ניתוק, כשהחיבור עובר מפעיל ל"צריך חיבור מחדש". חיבור מחדש וניתוק נוסף שולחים מייל נוסף.
  - נשלח רק למי שיש לו את המוצר ולא הסיר את עצמו מהרשימה, עם קישור הסרה.
  - דורש `DIGEST_SECRET` ו-`RESEND_API_KEY`.
- **תשובות לביקורות:**
  - בכניסה למוצר עונים לבד רק לביקורות שנכתבו אחרי ההסכמה, ולכל היותר מ-7 הימים האחרונים. ביקורות ישנות יותר לא מקבלות תשובה אוטומטית.
  - עד 5 תשובות אוטומטיות לחשבון ביום.
  - ביקורת של כוכבים בלבד מקבלת משפט שלא מודה על "המילים".
  - ביקורת חיובית בשפה אחרת הופכת לטיוטה לבעל העסק.
- **הפוסט הראשון לא נמחק:** פוסט שעוד לא פורסם לא מוחלף בפוסט של השבוע הבא: לא בתוך 48 השעות שלו, ובמצב אוטומטי לא לפני שניסינו לפרסם אותו. דוגמה: לקוח שאישר את פרטי העסק בשבת.
- **הדף של העסק** (`businessPageId` ב-`seoPageAddon.service.ts`) הוא הדף הכלול שנתבע, או הדף שנוצר מכרטיס העסק (לפי היומן). הוא כבר לא "הדף החדש ביותר בחשבון".
  - "צרו לי דף נחיתה" ודפי הביטויים משתמשים רק בו.
  - בדשבורד מוצג דף כלול רק כשהשרת מצא אותו, או כשיש לחשבון דף אחד בלבד.
- **ניקוי טיוטות** לא שולח תזכורות ולא מוחק טיוטות של חשבון עם מוצר הקידום. אם אי אפשר לקרוא את ההרשאות, הסריקה לא עושה כלום.
- בדיקות: `scripts/test-autopilot-reliability.ts` (חדש), `test-auto-replies.ts`, `test-gbp-posts.ts` ו-`test-seo-page-addon.ts`.
## חלק 130: ניסוחים וחוויית משתמש אחרי ביקורת 16.11 (לקוח בלבד)

- **דף הבית לא מחזיר להקמה בגלל תקלה.** כשפרטי העסק לא נטענים, הבית נשאר והודעה "לא הצלחנו לטעון את הנתונים כרגע" עם ניסיון חוזר (מצב `error` ב-`mode.ts`).
- **כרטיס הפוסט כשהחיבור לגוגל נותק:** "הפוסט שמור, ויתפרסם אחרי שתחברו מחדש". פוסט שגוגל דחתה מקבל תגית אפורה "אנחנו מטפלים בזה".
- **באנר תשלום שנכשל:** כפתור "עדכון כרטיס" שפותח ישר את עמוד התשלום, ותאריך שעד אליו הקידום ממשיך (`PastDueBanner.tsx`).
- **המספר הגדול בבית:** "פניות ישירות" (שיחות, וואטסאפ, טפסים). הוראות הגעה מוצגות בנפרד. כשגוגל מחזירה חשיפות, מוצגת שורה "הכרטיס שלכם הוצג X פעמים".
- **עמוד התוכניות ועמוד המכירה:** מנוי אחד עם מחיר (₪250 / ₪2,500 כולל מע"מ, הדף כלול), בלי שאריות של תוספת הדף ובלי "(בקרוב)". "בכפוף לזכויות הביטול לפי דין" בתנאי השנתי.
- **ביקורות:** בקשת ביקורת מכל לקוח, לא רק ממי שהיה מרוצה. טיוטות מוסברות כ-1-3 כוכבים, ודירוג כתוב "X מתוך 5".
- **"חד־פעמי":** הוחלף בניסוח שלא מכחיש את חידוש הדף השנתי.
- פנייה ברבים בכל המסכים, שורת מוצר בכניסה ("דפי נחיתה וקידום העסק בגוגל"), "וואטסאפ" בעברית, וחיצי RTL בכניסה.
## חלק 124: חיוב חודשי, חידושים ועצירת חיובים (ביקורת 16.11)

ממצאי ביקורת התשלומים והאבטחה, תוקנו יחד (נוגע בתשלומים: ממתין לאישור משה לפני מיזוג).

- **חידוש בלי המזהה שלנו.** חיוב של הוראת הקבע עשוי להגיע מסאמיט בלי `ExternalIdentifier`. ה-webhook מאמת את התשלום מול סאמיט ומאתר את המנוי לפי מספר הלקוח בסאמיט (`findBySumitCustomer`). לקוח לא מוכר: לא מוחל כלום, ונכתבת שורת `ALERT` ביומן. תשלום שנושא מזהה של מנוי אחר: נדחה.
- **סוף מנוי עוצר את החיוב.** כשהסריקה מסיימת מנוי חודשי (תקופת החסד עברה או שבוטל), היא מבטלת את הוראת הקבע בסאמיט. כישלון: `needs_manual_cancel` ושורת `ALERT`. לקוח יכול לעצור בעצמו הוראת קבע שנשארה גם ממנוי שכבר הסתיים.
- **מזהה הוראת קבע שנעצרה נמחק,** כדי שהרשמה מחודשת תיצור הוראה חדשה במקום לסמוך על מזהה מת.
- **מענק ידני שפג תוקפו** (בטא שהסתיימה) כבר לא חוסם את הרישום של לקוח שמשלם. מענק פעיל עדיין לא נדרס.
- **שמירה שנכשלה משחררת את מזהה התשלום,** כך שהניסיון החוזר מפעיל את המנוי במקום לקבל "כבר טופל".
- **אבטחה: כתובת החזרה מהדפדפן לא קובעת יותר את הלקוח או את הוראת הקבע.** הלקוח נלקח מהתשלום המאומת בלבד; מזהה הוראת קבע מתקבל רק מ-webhook (סאמיט, עם הסוד) או מתשובת יצירת ההוראה. תשלום של לקוח סאמיט אחר ממנוי שכבר שייך ללקוח נדחה.
- **הכרטיס בדשבורד:** "מתחדש כל חודש" מוצג רק כשיש הוראת קבע. ביום החידוש עצמו (עד 48 שעות) כתוב "החיוב החודשי מתבצע בימים אלה" במקום "החיוב נכשל".
- ל-webhook מגביל קצב משלו (300 בדקה), כדי שפרץ חידושים לא ייחסם.
- Pagey: קישור הביטול מעמוד התשלום משנה רק תשלום במצב `pending`.
- בדיקות: `scripts/test-seo-subscription.ts` סעיף 12.
## חלק 128: אבטחה: קריאת דף ציבורי וכתובת המבקר (ביקורת 16.11)

נוגע באבטחה: ממתין לאישור משה לפני מיזוג.

- **קריאה ציבורית של דף** (`GET /api/landing/:slug`) כבר לא מחזירה למבקר את שדות הניהול של הדף: מספר צפיות וקליקים, תאריכי פרסום, תפוגה, הקפאה, חידוש ותזכורות. בעל הדף (ואדמין) ממשיך לקבל אותם. `publicPageFields` + `scripts/test-public-page-fields.ts`.
- **כתובת IP אמיתית בכל הכתובות,** לא רק בתתי-הדומיין של הלקוחות: אם הדומיין הראשי עובר דרך Cloudflare, כל מגבילי הקצב היו נספרים לפי כתובת השרת של Cloudflare, המשותפת לאנשים רבים. הכותרת `CF-Connecting-IP` נלקחת רק כשהבקשה הגיעה באמת מ-Cloudflare, ולכן בקשה ישירה לא יכולה לבחור לעצמה כתובת.

## חלק 131: דף כלול אחרי סוף מנוי, ומחיקת לידים של הבדיקה החינמית (החלטות משה 17.11)

- **דף שהיה כלול במנוי שהסתיים** נקנה בחזרה בדרך הרגילה (חידוש שנתי של דף). כל עוד המנוי פעיל, הדף ממשיך לחיות עם המנוי ולא נמכר בנפרד. אחרי החידוש הדף כבר לא קשור למנוי, ולכן סריקת המנויים לא מקפיאה אותו שוב. `checkRenewEligibility` / `grantRenewal` ב-`renewal.service.ts`.
- **לידים מהבדיקה החינמית נמחקים אחרי 30 יום,** בסריקה יומית (`purgeOldAuditLeads`). מדיניות הפרטיות עודכנה בהתאם.
- בדיקות: `scripts/test-lead-retention.ts`, סעיף חדש ב-`scripts/test-seo-page-addon.ts`.

## חלק 132: סנכרון מלא מול כרטיס העסק בגוגל, צד השרת (`docs/gbp-sync-spec.md`)

נדרשת **מיגרציה 050** (`migrations/050_gbp_sync.sql`). הכתיבה לגוגל עדיין מאחורי `GBP_WRITEBACK_ENABLED`: כשהוא כבוי, השמירה נשארת אצלנו בלבד.

- **שדות שנשלחים לגוגל:** אתר, תיאור, טלפון ראשי ועד שני נוספים, שעות פעילות, שעות בחגים ובימים מיוחדים, שירותים.
  - כל שמירה עוברת `validateOnly`, שליחה אמיתית וקריאה חוזרת. כרטיס האמת מתעדכן רק אחרי שגוגל קיבלה.
  - ערך ריק לא מוחק כלום בגוגל.
  - רשימת השירותים בגוגל לא מאבדת פריטים: מה שקיים שם נשלח בחזרה כפי שנקרא, והשירותים שלנו מתווספים אחריו.
  - שם, כתובת, קטגוריות וסטטוס פתוח/סגור לא נכתבים, כי הם עלולים לגרום לאימות מחדש או להשעיה (`WRITABLE_MASKS`).
- **סטטוס לכל שדה:**
  - `live`: זהה בגוגל.
  - `pending`: ממתין לבדיקת גוגל, לפי `pendingMask`.
  - `google_changed`: הערך בגוגל שונה משלנו. אפשר להשאיר את מה שבגוגל או להחזיר את שלנו.
  - `local_only`: הסנכרון כבוי, או שגוגל דחתה (עם הסיבה של גוגל).
- **האתר מתעדכן בפרסום הדף:** כשהדף של העסק מתפרסם (`publishPageById`) ובגוגל אין אתר, הכתובת הציבורית שלו נשלחת לגוגל. אם בגוגל יש אתר אחר, מוצגת הצעה בלבד. ההגדרה `website_mode` (`auto` / `ask` / `off`) נקבעת דרך `PUT /api/seo/automation {websiteMode}`.
- **קריאה שבועית:** סריקה יומית (`gbp_profile`, רק כש-`AUTOPILOT_ENABLED=true`) קוראת כל כרטיס פעם בשבוע.
  - שדה שהשתנה בגוגל ולא אצלנו מאומץ לכרטיס האמת, עם שורה ביומן "עדכנו מגוגל".
  - כשל של חשבון אחד לא עוצר את האחרים.
- **תמונות:** רשימה, העלאה ומחיקה.
  - כל קובץ (JPG/PNG/WEBP עד 10MB) מומר ל-JPEG של עד 5MB. לפחות 250 פיקסלים בצד הקצר; מתחת ל-720 מסומן `small`.
  - הקובץ נשמר בדלי הציבורי תחת `gbp/`, וגוגל מושכת אותו (`media.create` עם `sourceUrl`).
  - אפשר גם לבחור תמונה מדף הנחיתה. נמשכת רק כתובת שהדף עצמו מחזיק, מאחסון שלנו, מ-Unsplash או מ-fal.ai, בלי הפניות.
- **נתיבים** (כולם עם `requireAuth` + `requireProduct`):
  - `GET /gbp/profile`
  - `PUT /gbp/profile/:field {value}`: מחזיר `{ field, syncEnabled }`. כשהסנכרון כבוי, 200 עם `code: 'sync_off'` ו-`message`.
  - `POST /gbp/profile/:field/resolve {keep}`
  - `POST /gbp/profile/website-from-page`
  - `GET /gbp/photos`
  - `POST /gbp/photos` (multipart `file` + `category`, או JSON `{fromPageImage, category}`)
  - `DELETE /gbp/photos/:id`
- **שגיאות:** `invalid` (400, עם `field`), `google_rejected` (422, עם `googleMessage`), `quota` (503), `not_connected` (409), `sync_off` (409, בתמונות בלבד).
- **מכסה:** על 429 יש עד 3 ניסיונות, עם המתנה של 1 ואחר כך 2 שניות ותוספת אקראית. גוגל מתירה 10 עריכות בדקה לכרטיס.
- **לא אומת מול גוגל האמיתי.** הכול נבדק מול תשובות מדומות ב-`scripts/test-gbp-sync.ts`.
- **מקורות:**
  - [locations.patch](https://developers.google.com/my-business/reference/businessinformation/rest/v1/locations/patch)
  - [accept or reject Google updates](https://developers.google.com/my-business/content/accept-or-reject-updates)
  - [media](https://developers.google.com/my-business/reference/rest/v4/accounts.locations.media)
  - [upload photos](https://developers.google.com/my-business/content/upload-photos)
  - [limits](https://developers.google.com/my-business/content/limits)
## חלק 133: "הכרטיס שלכם בגוגל", צד הלקוח (`docs/gbp-sync-spec.md`)

אחרי אישור פרטי העסק, מסך "פרטי העסק" מציג את הכרטיס בגוגל עצמו. שלושת שלבי ההקמה (`CardSteps`) נשארים לחשבון חדש, ולאזורים ולהערות שמשמשים רק לכתיבת הפוסטים.

- **שדה לכל כרטיסייה:** אתר, טלפון (ראשי ועד שני נוספים), שעות פעילות, חגים וימים מיוחדים, תיאור ושירותים. ליד כל שדה תג מצב: מופיע בגוגל, ממתין לאישור גוגל, שונה בגוגל, או נשמר אצלנו בלבד. לכל שדה עריכה במקום.
- **שינוי שנעשה בגוגל עצמה:** מוצגים שני הערכים זה לצד זה, עם שני כפתורים: "להשאיר את מה שבגוגל" או "להחזיר את שלנו".
- **שמירה שלא הצליחה:** סירוב של גוגל מוצג במשפט שלנו ובהסבר של גוגל בשורה נפרדת. עומס בגוגל, ערך לא תקין ושמירה כשהסנכרון כבוי מקבלים כל אחד משפט משלו.
- **תמונות:** רשת תמונות עם סוג ותג "בעיבוד בגוגל", ומחיקה עם אישור. ההעלאה כוללת בחירת סוג, בדיקת קובץ (JPG/PNG/WEBP, עד 10MB, לפחות 250 פיקסלים) ופס התקדמות. אפשר גם לבחור תמונה "מדף הנחיתה".
- **הסנכרון כבוי:** פס עליון "השינויים נשמרים אצלנו. העברה אוטומטית לגוגל תופעל בקרוב."
- **דף הבית:** הצעה ב"מה מחכה לכם" להציג את דף הנחיתה כאתר בכרטיס, עם כפתור אישור.
- **"מה מתפרסם לבד":** בחירה חדשה, "קישור הדף בכרטיס בגוגל" (אוטומטי, לשאול אותי, כבוי).
- **יומן הפעולות:** תוויות וסמלים לעדכוני הכרטיס ולתמונות שנוספו או נמחקו.
- **הקבצים:** `GoogleProfile.tsx`, `profileApi.ts`, `profileTypes.ts`, `profileCopy.ts`, `useGbpProfile.ts`, `dashboard-v3-profile.css`. בתצוגה לדוגמה יש מימוש בזיכרון (`&profile=off` מציג את המסך כשהסנכרון כבוי).

## חלק 134: דף המכירה של קידום העסק בגוגל, גרסה 2 (17.11)

`client/src/pages/SeoLanding.tsx` (הכתובת `/seo`) נבנה מחדש. עכשיו הוא מוכר את המנוי, ולא רק את הבדיקה החינמית.

**מה בדף, לפי הסדר:**
- **פתיחה:**
  - כותרת על התוצאה: "הכרטיס שלכם בגוגל עובד כל שבוע, גם כשאתם עסוקים".
  - כפתור לבדיקה החינמית, וכפתור "לתוכנית ולמחיר".
  - לצדם המחשה של טלפון עם כרטיס עסק: הפוסט של השבוע, ביקורת עם התגובה שלנו, ומספר פניות.
- **מה אתם עושים, מה אנחנו עושים:** שני טורים. החלק שלכם קצר, ורובו בהתחלה.
- **שבוע רגיל איתנו:** ימים ראשון עד שבת, והשבת מסומנת "לא מפרסמים". בנייד הימים מוצגים כרשימה.
- **הכרטיס בגוגל מתעדכן מכאן:**
  - מציג את הסנכרון החדש (חלקים 132-133).
  - כולל שורה שמסבירה בכנות שגוגל לפעמים בודקת שינוי כמה ימים.
- **איך הגיעו הפניות:** המחשה של הדוח החודשי.
  - פניות ישירות.
  - בקשות מסלול, בנפרד.
  - הצגות בחיפושים.
  - מאיפה הגיעו: מהכרטיס או מדף הנחיתה.
- **קידום הוגן:** אותן התחייבויות כמו בגרסה הקודמת.
- **מנוי:** כרטיס אחד עם בחירה בין חודשי לשנתי, והבדיקה החינמית לצדו.
- **שאלות נפוצות:**
  - נוספה השאלה "אפשר לשנות בעצמנו פרטים בכרטיס?".
  - נוספה שאלה על צ'אטים, במקום הסעיף הנפרד על AI.

**כללים שנשמרו:**
- כל מספר ושם עסק בדף נמצאים בתוך אלמנט שמסומן "המחשה, לא עסק אמיתי".
- אין המלצות לקוחות, אין הבטחת דירוג, אין לוגו של גוגל ואין מונחים טכניים.
- יש אנימציה אחת בלבד: ההמחשה בפתיחה נבנית בעלייה. היא לא מוצגת למי שביקש פחות תנועה.
- כל אירועי המדידה הקיימים נשמרו, ונוסף `seo_cta_plan_click`.

## חלק 135: ניסוח ללקוח, מחירון פשוט בדף הבית וקישור למוצר הקידום (צד הלקוח בלבד)

**ניסוח:** מונחים פנימיים הוחלפו בתועלת ללקוח, בדף הבית ובאשף יצירת הדף.
- "לידים" הפך ל"פניות מלקוחות". "קרדיטי AI" הפך ל"שינויים חכמים בדף" (המספרים נשארו).
- "הסרת מיתוג" הפך ל"בלי הכיתוב 'נוצר באמצעות Pagey' בתחתית הדף". זה מה שהאפשרות מסירה בפועל: שורת הקרדיט וסיומת ` | Pagey` בכותרת הדף.
- הוסרה השורה "מופעל על ידי Claude AI". "AI" נשאר רק במקום אחד שבו הוא מסביר משהו (התגית בפתיחה).
- "דף" במקום "אתר", ופנייה ברבים: "הדף שלכם מוכן", "צרו את הדף שלי".

**מחירון בדף הבית:**
- בולט רק הדף הבודד: מחיר, מה כלול, וחידוש ב-99 ש"ח לשנה שלעולם לא אוטומטי.
- חבילות 5 ו-10 דפים, חבילות שינויים חכמים והסרת הכיתוב נמצאות מאחורי הכפתור "לבעלי כמה עסקים או סוכנויות".
- כל המחירים נקראים מ-`PRICING`. נוסף `PRICING.seoSubscription` (250 לחודש), ובדיקת `test-pricing-sync` משווה אותו לקטלוג בשרת.

**מוצר שני בדף הבית:** אזור חדש "רוצים שגם יפנו אליכם מגוגל?" עם פוסט שבועי, מענה לביקורות, כרטיס מעודכן ודוח חודשי. 250 ש"ח לחודש כולל הדף.
- הכפתורים מובילים ל-`/audit` (בדיקה חינמית, עם utm) ול-`/seo`.
- קישור ל-`/seo` נוסף לתפריט, לתפריט הנייד ולכותרת התחתונה.
- מדידה: `home_seo_click` עם `location` (nav, menu, footer, section_audit, section_more).

**שאלות נפוצות חדשות:** "אפשר לחבר דומיין משלי?" (עדיין לא, כתובת מהצורה `שם.pagey.co.il`) ו"מה קורה אחרי שנה אם לא מחדשים?" (תזכורות 30/7/0 ימים, 7 ימי חסד, אחר כך הדף יורד אך נשמר 12 חודשים וניתן לחידוש ב-99 ש"ח, ואז נמחק עם הפניות שלו).

**עוד:** כפתור הוואטסאפ בפס יצירת הקשר נקרא עכשיו מהגדרות השרת ולא ממספר קבוע, ומוצג רק אם הוגדר.

**לא שונה:** `SeoLanding`, `SeoPlan`, דפי משפט, קוד שרת, חלונות הפרסום והחידוש ב-`LandingViewer`, `Dashboard`.
## חלק 137: לקוחות מדרגים את Pagey, והדירוגים מוצגים באתר (החלטת משה 17.11)

במקום הצגת מייסד, לקוחות אמיתיים מדרגים את Pagey, ואפשר להציג את הדירוגים בדפי המכירה. מיגרציה: `migrations/052_customer_ratings.sql`.

**נתונים:**
- `customer_ratings`: דירוג אחד לכל חשבון ולכל מוצר (`pages` או `seo`). אפשר לעדכן אותו, ועדכון מחזיר אותו ל"ממתין".
- שדות: כוכבים 1-5, טקסט עד 400 תווים, שם להצגה ו-סוג עסק עד 40, הסכמה לפרסום (`consent_publish`) ונוסח ההסכמה שאושר.
- `customer_rating_prompts`: זוכר שהלקוח אמר "לא עכשיו", כדי שהבקשה לא תחזור ותטריד.
- RLS מופעל ומאולץ, בלי מדיניות. הגישה רק מהשרת. מחיקת חשבון מוחקת גם את הדירוג.

**מי יכול לדרג:**
- דפים: מי שפרסם לפחות דף אחד (סטטוס `published` או `frozen`). טיוטה לא נחשבת שימוש.
- קידום בגוגל: מי שיש או היה לו המוצר.
- הבקשה בלוח הבקרה מופיעה אחרי פרסום דף ראשון, ובקידום אחרי 30 יום של מנוי. אפשר לסגור אותה, והסגירה נשמרת בשרת.

**שרת:**
- `GET/POST /api/ratings/mine`, `POST /api/ratings/mine/dismiss`: דורשים התחברות.
- `GET /api/ratings/public?product=`: רק דירוגים שאושרו, עם ממוצע ומספר. מוגבל בקצב, עם מטמון של 5 דקות.
- `GET /api/admin/ratings` ו-`POST /api/admin/ratings/:id/approve|reject`: מאחורי אותה בדיקה כמו שאר מסלולי המנהל, כולל סיסמת הפאנל.
- טקסט מנוקה מתווים מסוכנים ומ-HTML. טקסט עם קישור, כתובת מייל או מספר טלפון נדחה (לא נערך), והלקוח מתבקש להסיר אותם.

**כנות:**
- אנחנו אף פעם לא עורכים טקסט. רק מאשרים או דוחים, לפי מדיניות: לקוח אמיתי, בלי פגיעה ובלי פרטים אישיים. לא לפי מספר הכוכבים.
- דירוג נמוך שאושר מוצג כמו כל אחד אחר, והוא נכלל בממוצע.
- כרטיס מוצג רק אם יש גם אישור וגם הסכמה לפרסום וגם שם להצגה.

**לקוח:**
- `client/src/components/ratings/`: טופס דירוג (כוכבים, טקסט, שם, סוג עסק, תיבת הסכמה), בקשה עדינה בלוח הבקרה, ורשימת דירוגים בהגדרות.
- `CustomerRatings` (ברירת מחדל, מקבל `product`): מוצג רק עם 3 דירוגים מאושרים לפחות. ממוצע, מספר, ועד 6 כרטיסים בלי תמונות, עם הערה קצרה על אופן הפרסום.
- הוכנס ל-`SeoLanding.tsx` מיד אחרי "קידום הוגן", ובכך שינה את הכלל בחלק 134 ("אין המלצות לקוחות"): ההמלצות מוצגות רק כשיש ביניהן דירוגים אמיתיים ומאושרים. הכנסה ל-`MarketingLanding.tsx` עם `product="pages"` נשארה לעובד האחר.
- לשונית "דירוגים" בלוח המנהל, עם אישור ודחייה.
- `Privacy.tsx`: שורה על מה נשמר, מתי מוצג, ומחיקה לפי בקשה או עם החשבון.

**בדיקות:** `scripts/test-customer-ratings.ts` (זכאות, הסכמה, רק מאושרים, סף 3, ניקוי טקסט, שער מנהל).
## חלק 136: החזר מלא תוך 14 יום במנוי הקידום, ו"לא לחדש את הדף" (החלטות משה 17.11)

**מיגרציה:** `migrations/051_refunds_and_renewal_optout.sql`. אפשר להריץ אותה שוב. טבלה חדשה `seo_refund_requests` (RLS מופעל ומאולץ, בלי policies, גישה רק מהשרת) ועמודה `landing_pages.renewal_opt_out_at`. לפני המיגרציה הקוד לא נשבר: לא מוצע החזר, התזכורות ממשיכות, והפאנל מציג "חסרה מיגרציה 051".

**א. מנוי קידום העסק בגוגל**
- **מי זכאי להחזר:** מי שמבטל תוך 14 יום מהתשלום הראשון במנוי (חודשי או שנתי). הגבול כלול: בדיוק 14 ימים עדיין בפנים. ההחזר הוא על התשלום הראשון בלבד, לא על חידושים, ופעם אחת בלבד לכל חשבון. הכלל נמצא ב-`src/services/seoRefund.ts`.
- **אין ממשק החזרים אמין בסאמיט, לכן השרת לא מחזיר כסף.** בביטול כזה הוא:
  1. רושם בקשה ב-`seo_refund_requests` (אינדקס ייחודי על המייל: פעם אחת לחשבון, וגם הגנה מלחיצה כפולה),
  2. עוצר את הוראת הקבע בסאמיט,
  3. מסיים את הגישה מיד (סטטוס canceled, סוף התקופה עכשיו, הדף הכלול מוקפא),
  4. שולח מייל ל-`ADMIN_ALERT_EMAIL` עם מזהה התשלום והסכום,
  5. שולח ללקוח אישור בעברית: "בימים הקרובים", בלי מספר ימים.
- **אם שמירת הביטול נכשלת,** הבקשה נמחקת והלקוח יכול לנסות שוב. אם עצירת הוראת הקבע נכשלת, הגישה עדיין מסתיימת והמנוי מסומן לטיפול ידני.
- **בפאנל הניהול** (הכנסות): רשימה "החזר ממתין" עם "סומן כהוחזר" ו"נדחה". הנתיבים `GET /api/admin/seo/refunds` ו-`POST /api/admin/seo/refunds/:id/handled` נמצאים מאחורי שער הניהול (התחברות, הרשאת מנהל וסיסמת פאנל). בקשה שטופלה לא משתנה שוב. החזר ממתין מופיע גם כהתראה בבריאות המערכת.
- **אחרי 14 יום** (או אחרי חידוש כלשהו) הביטול פועל כמו קודם. מחיקת חשבון לא יוצרת בקשת החזר.
- **הכרטיס בדשבורד** (`SeoSubscriptionCard`) אומר מה יקרה לפני האישור, עם הסכום המדויק והתאריך האחרון להחזר.

**ב. דף פייגי (₪99, חידוש ידני)**
- אין החזר על רכישה, כמו קודם.
- בדשבורד, על כל דף: "לא לחדש את הדף". הבחירה עוצרת את מיילי התזכורת של אותו דף (גם לפני הפקיעה וגם בזמן ההקפאה), ומסבירה: הדף באוויר עד הפקיעה ועוד 7 ימים, אחר כך יורד, נשמר 12 חודשים וניתן לחידוש עד אז, ואז נמחק. "לחדש בכל זאת" מחזיר את התזכורות. חידוש בתשלום מנקה את הבחירה.
- הדף לא יורד מוקדם יותר בגלל הבחירה, והחידוש לעולם לא אוטומטי. הנתיב: `POST /api/landing/:id/renewal-opt-out` עם `{ optOut: boolean }`, לבעל הדף בלבד.

**ג. נוסח:** תנאי השימוש (סעיף 4, 5, 5א), עמוד התוכנית (`SeoPlan`, כולל תיבת האישור של השנתי) ודף המכירה (`SeoLanding`: בלוק התוכנית והשאלה על המחיר). נשמר "בכפוף לזכויות הביטול לפי דין".

**בדיקות:** `scripts/test-seo-refund.ts`: גבול 14 יום, תשלום ראשון בלבד, פעם אחת לחשבון (כולל מרוץ), הוראת קבע נעצרת, גישה מסתיימת, מיילים נשלחים (וכישלון מייל לא מבטל), החזר שנתי, לפני מיגרציה, פעולת מנהל והשער שלה, וסינון התזכורות לדף שבחר לא לחדש והפיכות הבחירה.

## חלק 138 — פרטי המפעיל וכמה תמונות בבת אחת בכרטיס גוגל

- `client/src/config/operator.ts` מולא בפרטי העסק האמיתיים (שם, מספר עוסק, כתובת, טלפון). הם מופיעים בתנאי השימוש, במדיניות הפרטיות ובהצהרת הנגישות.
- בלשונית "הכרטיס בגוגל" אפשר לבחור עד 10 תמונות בבת אחת (מהמחשב, או כמה תמונות מדף הנחיתה). הן עולות אחת אחרי אחת (גוגל מגבילה ל-10 עריכות בדקה לכרטיס), עם "מעלים 2 מתוך 5". קובץ לא תקין מדולג והלקוח מקבל הסבר, ואם אחת נכשלת העלייה נעצרת והלקוח רואה כמה כבר נשלחו. אין שינוי בשרת.

## חלק 139: סנכרון הכרטיס בגוגל, שלב א': אזורי שירות, מאפיינים וחגים (`docs/gbp-sync-spec.md`)

השדות הבטוחים של הסבב הבא. אין מיגרציה: הכול נשמר ב-`business_truth.card` וב-`google_state`. כל כתיבה לגוגל נשארת מאחורי `GBP_WRITEBACK_ENABLED`, ויש בה מכסה (עד 3 ניסיונות על 429) ויומן פעולות.

- **אזורי שירות** (`serviceArea`): שדה רגיל במערכת הסטטוסים (`live`, `pending`, `google_changed`, `local_only`), עם `validateOnly`, קריאה חוזרת ובחירה "להשאיר את מה שבגוגל" או "להחזיר את שלנו".
  - גוגל מקבלת אזור רק לפי Place ID. שם חדש מחפשים ב-Places API (`GOOGLE_PLACES_API_KEY`); שם שלא זוהה עוצר את השמירה עם משפט ברור.
  - סוג העסק (כתובת מוצגת או מוסתרת) נשמר כפי שהוא בגוגל ומוצג בלבד. הכתובת עצמה לא נוגעת בבקשה. רשימה ריקה לא מנקה את גוגל.
- **מאפיינים** (`attributes`): כן/לא בלבד (`BOOL`), בשמות בעברית מ-`attributes.list` לפי הקטגוריה. enum, חוזר וקישורים מדולגים.
  - נשלחים רק המאפיינים שנבדלים מגוגל, בקריאה אחת עם `attributeMask`. אין `validateOnly` למאפיינים. ביטול סימון נשלח כ"לא", לא כמחיקה.
  - קריאה שנכשלה לא חוסמת שדות אחרים.
- **חגים**: `src/services/israeliHolidays.ts`, טבלה ל-2026 עד 2028 (ראש השנה, יום כיפור, סוכות, שמחת תורה, פסח, שביעי של פסח, יום העצמאות, שבועות; בלי חנוכה ופורים). `GET /gbp/profile` מחזיר את 120 הימים הקרובים ב-`holidays`, והמסך מציע "הוספה כסגור" שממלאת את עורך השעות המיוחדות. הצעה בלבד: לא נשמר ולא נשלח כלום בלי "שמירה".
  - **הטבלה נגמרת ב-31.12.2028.** צריך להרחיב אותה בהמשך.
- **נתיבים:** בלי חדשים. `PUT /gbp/profile/:field` ו-`POST /gbp/profile/:field/resolve` מקבלים גם `serviceArea` ו-`attributes`. `GET /gbp/profile` מוסיף `attributeItems` ו-`holidays`.
- **לקוח:** שתי כרטיסיות חדשות ("אזורי שירות", "מאפיינים") ושורת "חגים קרובים" בכרטיסיית החגים. מתגי כן/לא עם `aria-pressed`, מטרות של 44 פיקסלים. בתצוגה לדוגמה: `&area=changed`, `&attrs=changed`, `&holidays=none` (התאריך של ההצעות בדוגמה קבוע ל-22.3.2027).
- **בדיקות:** `scripts/test-gbp-sync-phase-a.ts` (הפרש, אימות והתנגשות באזורי שירות; מיפוי וסינון מאפיינים לבוליאניים; תאריכי החגים מול לוח השנה העברי; הכתיבה כבויה כשהמתג כבוי; כשל בשדה אחד לא חוסם אחרים).
- **לא אומת מול גוגל האמיתי.** ראו את הסעיף האחרון בשלב א' באפיון.

## חלק 140: תמונות בדף הנחיתה: תמונה פותחת גדולה, פריסה לפי מספר התמונות, חיתוך חכם, טעינה מהירה, טקסט חלופי והערות איכות

הרעיון: התמונה היא הדבר הראשון שהמבקר רואה, והדף צריך להיראות טוב גם כשהתמונות של הלקוח לא מושלמות. כלל אחד לכל שינוי: ברירת מחדל חכמה אחת, בלי שאלות ובלי החלטות חדשות ללקוח. אפשר לשנות, בשקט, ושום דבר לא חוסם. **אין מיגרציה.** הכול בעיצוב ברירת המחדל (V3, "פנקס"); classic ו-v2 ממשיכים לעבוד כמו קודם.

- **תמונה פותחת.** כשיש תמונה ראשית היא ממלאת את ראש הדף: בטלפון לרוחב מלא, במסך רחב תמונה רחבה, והכותרת והכפתור יושבים עליה מעל שכבת הכהיה (גרדיאנט, כדי לשמור על ניגודיות AA). תמונה לאורך (או מרובעת) במסך רחב עוברת לפריסה "מפוצלת": חצי תמונה וחצי טקסט, כי חיתוך רחב היה חותך את הנושא. בלי תמונה: הכרזה הטיפוגרפית כמו קודם (בלי חור ובלי מקום שמור ריק; בעריכה יש כפתור "הוסיפו תמונה ראשית").
- **התמונה הראשונה היא הראשית.** `packUploads` שם את ההעלאה הראשית במקום 0 והשאר בגלריה (כרטיסי השירות כבר לא מקבלים תמונות מהעלאה). בחירת הראשית (`pickHeroIndex`): ההעלאה הראשונה, אלא אם אחרת עדיפה בבירור (לרוחב, ברזולוציה גבוהה, חדה); קובץ שנראה כמו לוגו לא נבחר כל עוד יש תמונה אמיתית. עד 8 תמונות באשף (ראשית ועוד 7) ועד 12 בגלריה.
- **דפים קיימים.** `user_images` ממשיך להיות מערך או אובייקט. דף העלאה ישן (בלי ראשית, התמונות בכרטיסי השירות) מציג את התמונה הראשונה כראשית (`promoteLegacyHero`, בצד הלקוח ובצד השרת באותו כלל), רק כש-`image_source = 'upload'`. תמונות stock ו-AI לא משתנות. הערה: דף ישן מציג את התמונה שלו כפי שנשמרה (1200 פיקסלים, בלי עותק לטלפון), כלומר ברור פחות מדף חדש.
- **פריסת הגלריה לפי מספר ואוריינטציה** (`planGallery`): 0 = אין גלריה (תמונה אחת בלבד = רק הראשית); 1 = תיבה אחת לפי הכיוון; 2 = זוג; 3 ומעלה = רשת של "פסים" שלמים, עם 2 עמודות בטלפון ו-3 במסך רחב. הפסים נבנים כך שהרשת תמיד מסתיימת בשורה מלאה, בלי חורים. תמונה לאורך בראש פס מקבלת תא גבוה. הבדיקה מדמה את שיבוץ ה-CSS Grid ובודקת שאין תא ריק, ל-1 עד 12 תמונות ובחמש תבניות של אוריינטציה.
- **חיתוך שמגן על הנושא.** בהעלאה: `sharp.strategy.attention` על עותק קטן נותן נקודת מוקד (`fx`, `fy` באחוזים) שנשמרת ומשמשת כ-`object-position`; לתמונה הראשית נוצר גם חיתוך לאורך 2:3 (800 על 1200) לטלפון, חתוך סביב הנושא. אין ציפייה לזיהוי פנים אמיתי: זה אלגוריתם בולטות (צבעי עור, רוויה, קצוות).
- **טעינה מהירה.** לכל תמונה שני גדלים: ראשי (1600 לתמונה הפותחת, 1200 לשאר, כמו היום) ועותק של 640 לטלפון ולמזערים; לפותחת בטלפון החיתוך לאורך. ב-V3: `<picture>` ו-`srcset`/`sizes`, `width` ו-`height` (בלי קפיצת פריסה), הפותחת `fetchpriority="high"` בלי אנימציית כניסה, כל השאר `loading="lazy"` ו-`decoding="async"`. תמונה בלי עותק קטן (כל מה ששמור מראש, stock ו-AI) נטענת כקובץ אחד, בדיוק כמו קודם.
- **טקסט חלופי.** בהעלאה, מודל ראייה זול (`claude-haiku-4-5`, `src/services/imageAlt.ts`) כותב משפט קצר בעברית (עד 12 מילים, רק מה שרואים). בלי מפתח, בכשל או בתשובה לא שמישה (או אחרי 9 שניות): "תמונה מהעבודה של <שם העסק>". נשמר ב-`img_meta[url].alt`. תמונות AI נשארות `alt=""` (דקורטיביות).
- **איפה זה נשמר.** צורת האובייקט (`hero_image_url`, `icon_urls`, `gallery_urls`) קיבלה שני שדות אופציונליים: `about_image_url` (תמונת "עלינו" של מערך ישן, כשמסבים אותו) ו-`img_meta` (לפי כתובת התמונה: `alt`, `w`, `h`, `sm`, `smw`, `pm`, `pw`, `ph`, `fx`, `fy`, `logo`). העלאה עם `img_meta` הופכת דף מערך לאובייקט בלי לאבד דבר; קוד שלא מכיר את השדות מתעלם מהם. החלפה, מחיקה ויצירת סט AI מחדש מנקים או שומרים את ה-`img_meta` לפי מה שנשאר בדף.
- **הערות איכות, בלי חסימה.** `analyzePhoto` בודק גודל (צלע קצרה מתחת ל-800 בראשית, 500 בשאר), טשטוש (שונות לפלס בבלוקים של 32 פיקסלים בעותק של 512, אחוזון 90) ודמיון ללוגו (שקוף, או צבע שטוח דומיננטי עם מעט צבעים וקובץ קטן). הקובץ תמיד מתקבל. בהעלאה מהעורך: `warnings` בתשובה ושורה חמה וקצרה בתחתית המסך. באשף: בדיקת גודל מיידית בעת הבחירה, ו-`image_warnings` בתשובת היצירה (מוצג במסך "הדף שלכם מוכן"). **הספים נכוונו על תמונות סינתטיות בלבד** (`scripts/_landing-image-fixtures.ts`); צריך לראות אותם על תמונות אמיתיות של לקוחות ולכוון אם יש הערות מיותרות.
- **לוגו ותמונות נפרדים.** הלוגו נשאר ב-`logo_url`, אף פעם לא ראשית ולא בגלריה, ומוצג ב-`object-fit: contain` בכל גודל. קובץ שנראה כמו לוגו ונכנס לשדה התמונות מקבל את ההערה, לא נבחר כראשית, ואם הוא היחיד מוצג כמוכל בגלריה (בלי חיתוך).
- **נתיבים:** בלי חדשים. `POST /api/landing` מחזיר גם `image_warnings` כשיש, `POST /api/landing/:id/update-image-upload` מחזיר גם `warnings`.
- **בדיקות:** `scripts/test-landing-images.ts` (אריזת העלאות עם ראשית, הסבה ממערך לאובייקט וניקוי `img_meta`, בחירת ראשית, פריסת הפותחת והגלריה ללא חורים, srcset ו-alt ונקודת מוקד, טקסט חלופי עם מפתח, בלי מפתח, כשל ו-timeout, כללי איכות וטשטוש ולוגו על תמונות סינתטיות, EXIF, נקודת מוקד, וחיתוכים והעלאות מול אחסון מדומה). `scripts/test-image-slots.ts` עודכן לאריזה החדשה.
- **לא אומת:** כתיבת טקסט חלופי מול המודל האמיתי, העלאה מול Supabase Storage האמיתי, ומדידת מהירות בדפדפן אמיתי בטלפון אמיתי (נמדדו רק בתים).

## חלק 141: קטגוריות לדפי נחיתה, ותבנית הבריאות (`/p/<slug>`, `/b/<sub>`; לא מוצר ה-SEO)

מותג חזותי אחד (פנקס, `LandingV3`) עם פרמטרים לפי קטגוריה: סדר הסעיפים, כפתור הפעולה, אלמנטי האמון, הנימה ומילות המפתח לתמונות. אין שאלות חדשות ללקוח.

- **המודל:** `landing_pages.category` (`general`, `health`, `professional`, `nonprofit`, `arts_events`, `food`, `beauty`, `trades`) ו-`category_source` (`auto` או `manual`). `NULL` = דף שנוצר לפני המיגרציה = התבנית הכללית, בדיוק כמו היום. דפים קיימים לא מסווגים מחדש.
- **ממומש בסבב הזה:** `general` ו-`health`. שש האחרות הן נתוני שלד (שם, מילות מפתח): מזוהות, אבל נראות כ-`general` (`templateFor`).
- **מיגרציה 053** (`migrations/053_landing_category.sql`): שתי עמודות, אילוצי CHECK, `NOTIFY pgrst`. אפשר להריץ שוב. **הקוד עובד גם לפניה:** עמודה חסרה (`42703` או `PGRST204`) נחשבת `NULL`, יצירת הדף נעשית בלי העמודות (`withCategoryColumns`), ושינוי קטגוריה מחזיר 503 `{code:'not_migrated'}` ("זמין בקרוב").
- **זיהוי** (`src/services/pageCategory.ts`, טהור): `detectCategory({description, googleCategory})` מחזיר `{id, confidence}`. נרמול ניקוד וגרשיים (ד״ר = ד"ר), טוקניזציה וטיפול בתחיליות עבריות (ו, ש, כ, מ, ל, ב, ה). משקלי מילים 3/2/1, מכפיל מקור (קטגוריית גוגל 1.5, תיאור 1, שם העסק 0.5), שלילה לווטרינר. סף: ציון 3 לפחות, מילה אחת לפחות במשקל 2, ופער 2 מהמקום השני. אחרת `general`. הקטגוריה נקבעת רק מהתיאור וקטגוריית גוגל.
- **תצורה:** `CATEGORY_CONFIG` (שרת) ו-`client/src/config/pageCategory.ts` (מראה, ובדיקה שמשווה ביניהם). משולבת ב-prompt (`buildCategoryBlock`, מצורף בסוף ה-prompts של Call A ו-B, ריק ל-general), ברנדר (סדר סעיפים מונחה נתונים: סדר ה-DOM הוא הסדר החזותי, ומספור ה-folio לפי הסדר) ובמילות מפתח לתמונות.
- **תבנית הבריאות:** פתיחה עם העיר בכותרת וכפתורי "לקביעת תור בוואטסאפ" ו"התקשרו"; טיפולים (רק מה שהבעלים ציין); הרופא והצוות (חדש, `team`, מספר רישיון רק אם נמסר); ביקורות (ההתנהגות הקיימת, ו-`reviewsSlot` כ-hook לביקורות גוגל חיות בהמשך); ביקור ראשון ושאלות נפוצות (ברירות מחדל ניטרליות, בלי טענות על המרפאה); מידע מעשי עם שורת "מדברים עברית, צרפתית ואנגלית" (`spoken_languages`, ניתן לעריכה, ברירת מחדל `['עברית']`); לפני ואחרי (מוסתר כברירת מחדל, בשימוש חוזר בתמונות הגלריה).
- **נימה** נאכפת פעמיים: ב-prompt וב-`lintHealthCopy(text) -> violations[]` (`src/services/healthCopy.ts`) ששולף או מרכך משפטים: הבטחות, "ללא כאב", "מבצע" והזדמנות, מילות עליונות, מחירים שלא נמסרו, טענות לפני ואחרי, סימני קריאה. `softenHealthCopy` מוחק משפט, ואם לא נשאר דבר נקי חוזר לברירת המחדל.
- **בורר בעורך:** כפתור קטן בעורך (רק במצב עריכה) מציג "הדף בנוי כ…" עם "שינוי". שינוי מסדר מחדש את הסעיפים, מציע (ולא כופה) כתיבה מחדש, ומסמן `category_source='manual'`. מסך היצירה לא השתנה. נתיב חדש: `PATCH /api/landing/:id/category` עם `{category}`, לבעל הדף בלבד.
- **דפים שאינם בריאות:** ללא שינוי (נבדק במבחן: ה-prompts ומסלול `generateAiContent` זהים; הרנדר נבדק בצילומי מסך בלבד, אין מבחן אוטומטי לסדר ה-DOM).
- **בדיקות:** `scripts/test-page-category.ts` (זיהוי, תחיליות, שלילות, סף, מראה שרת-לקוח, סבילות לעמודה חסרה, חוקי ה-lint, עיגון רופא ורישיון, `applyHealthTemplate`, שמירת נתוני הבעלים בכתיבה מחדש, ה-prompts, ומסלול ה-mock של `generateAiContent`).
- **מגבלות:** מעבר ידני של דף ישן לבריאות מסדר מחדש בלבד (הטקסטים הכלליים נשארים עד כתיבה מחדש). אין העלאת תמונת רופא (שייכת לענף התמונות). איכות הטקסט של ה-AI לא נבדקה מול מודל אמיתי.


## חלק 142: שפות לדף הנחיתה: עברית, צרפתית ואנגלית, כל שפה בכתובת משלה (`/p/<slug>/fr`, `/b/<sub>/en`; לא מוצר ה-SEO)

הלקוח הראשון: מרפאת שיניים שצריכה עברית, צרפתית ואנגלית. כלל אחד: ברירת מחדל חכמה אחת, בלי שאלות. העברית היא המקור; כל שפה היא תרגום של הטקסטים שלה, בכתובת משלה. פועל רק בעיצוב ברירת המחדל (V3, "פנקס") ובדפים הראשיים: classic, v2 ודפי-בן נשארים בעברית בלבד, ושם אין בורר שפה.

- **מיגרציה 054** (`migrations/054_landing_languages.sql`): טבלה `landing_translations` (שורה לכל דף ושפה: `content` מפה של מפתח לטקסט, `source_hash` גיבוב של הטקסט העברי שממנו תורגם כל מפתח, `manual_keys` מה שהבעלים כתבו בעצמם, `status` `draft`/`published`, `approved_at`; `UNIQUE(page_id, lang)`, `ON DELETE CASCADE`, RLS ENABLE + FORCE בלי מדיניות), ועמודה `leads.lang`. אפשר להריץ שוב. **הקוד עובד גם לפניה:** אין שפות, הכפתור בעורך מוסתר, הנתיבים עונים 503 `{code:'not_migrated'}`, ליד נשמר בלי `lang`, והדפים מוגשים בדיוק כמו קודם.
- **שפות בתצורה** (`src/services/landingLanguages.ts`, ומראה בצד הלקוח `client/src/i18n/landingLanguages.ts`, בדיקה משווה ביניהם): `fr` ו-`en` פעילות. `ru` ו-`ar` (מימין לשמאל) מוכנות: מסד הנתונים כבר מקבל אותן, ולהפעלה צריך `enabled` בשני הקבצים ומילים ב-`pageStrings.ts`.
- **תרגום בלחיצה אחת.** בעורך, כפתור "שפות הדף" (אייקון שפות) ו"הוספת שפה": צרפתית או אנגלית, בלי שאלות נוספות. קריאה אחת למודל לשפה על רשימה שטוחה של כל הטקסטים בדף (כותרות, כפתורים, שירותים, שאלות נפוצות, צוות, שעות, הודעת הוואטסאפ, שפות הדיבור, טקסט חלופי לתמונות, כותרת ותיאור לגוגל). התשובה נבדקת (`validateTranslation`): אותם מפתחות, רק מחרוזות, ושמירה על טלפונים, כתובות אתר, מיילים ומחירים. מה שנכשל נשלח פעם נוספת, ומה שעדיין נכשל נשאר בעברית ומסומן "לא מעודכן". לא מתורגמים: שמות אנשים, שם העסק, מספר רישיון, טלפון, כתובת, וציטוט ממלא-המקום.
- **מרפאה (בריאות):** הנחיות זהירות בתרגום, ובדיקת נימה קצרה גם בצרפתית ובאנגלית (`lintForeignHealth`: הבטחות, "ללא כאב", מילות מכירה, סופרלטיבים, סימני קריאה). שפה חדשה נשמרת כ**טיוטה**: רק הבעלים רואים אותה, ולפני הפרסום הם רואים את כל התרגום עם הערה שטקסט רפואי בשפה אחרת כדאי שיבדוק מי שקורא אותה ("אישור ופרסום"). שאר הקטגוריות: מתפרסמות מיד אחרי התרגום, ונשארות לעריכה.
- **כתובות:** `/p/<slug>/fr`, `<sub>.pagey.co.il/fr`, `/b/<sub>/fr`. לדפים ראשיים בלבד (דף-בן נשאר בעברית; `sub_slug` הוא לפחות 3 תווים, כך שקוד שפה אף פעם לא מסתיר דף-בן). השרת מחזיר `<html lang dir>` נכונים, כותרת, תיאור ו-OG מתורגמים, `canonical` לכל שפה, `hreflang` (he, fr, en, x-default=he) רק לשפות שפורסמו, `og:locale` ו-`inLanguage` ב-JSON-LD, וגוף SEO בשפה ובכיוון שלה. שפה שלא פורסמה בכתובת שלה: ראש עברי, `canonical` לעברית ו-`noindex`.
- **בורר שפה** בראש הדף, רק כשיש שפה שפורסמה (הבעלים רואים גם טיוטות): קישורים אמיתיים עם `lang`, `hreflang` ו-`aria-current`, יעד לחיצה של 44 פיקסלים. בטלפון: קיצורים (עב, FR, EN), והכפתור שבכותרת מפנה מקום (הפעולה נשארת בפתיחה ובכפתור הצף). **ביקור ראשון** בכתובת העברית של אדם שהדפדפן שלו מעדיף צרפתית או אנגלית, כשיש שפה כזו שפורסמה: מעבר אליה, פעם אחת. בחירה בבורר נשמרת (`localStorage`, עטוף ב-try/catch) ותמיד גוברת. אף פעם לא לבוטים, לא לבעלים ולא כשהכתובת כבר כוללת שפה.
- **כיוון:** עברית מימין לשמאל, צרפתית ואנגלית משמאל לימין. V3 בנוי ברובו על מאפיינים לוגיים; מה שהיה פיזי מתהפך ב-`.lp3[dir="ltr"]` (מדבקה, שכבת ההכהיה בפתיחה, פס ההתקדמות, הסרט הנע, תנועות הכניסה, מספור, כפתורי הגלריה, ריפוד העובדות), והכפתור הצף עובר לימין. טלפונים נשארים `dir="ltr"`, וכתובת ושמות בעברית בתוך טקסט לועזי מוצגים עם `dir="auto"`/`<bdi>`.
- **הכול מתורגם:** טקסטי הדף; הטופס (תוויות, טקסט עזר, שגיאות לפי סוג הכשל, הודעת ההצלחה, הערת הפרטיות); הודעת הוואטסאפ (המתורגמת, או ברירת המחדל בשפה); המילים הקבועות של V3, של תבנית הבריאות ושל שורת הקרדיט (`client/src/i18n/pageStrings.ts`); תנאי השימוש והצהרת הנגישות בצרפתית ובאנגלית, **תרגום קבוע ונאמן של התבנית העברית, לא תרגום של מודל**.
- **עריכה:** הבעלים פותחים כל שפה ("הצגה ועריכה") ועורכים בה בדיוק כמו בעברית. השמירה הולכת לשפה הזו (`PATCH /api/landing/:id/translations/:lang`) והמפתחות נרשמים כ"כתבתם בעצמכם". כשהעברית של טקסט משתנה, השפות מציגות "X טקסטים לא מעודכנים" וכפתור אחד "עדכון התרגום" שמתרגם מחדש רק את מה שהשתנה. טקסט שהבעלים כתבו בעצמם לא נדרס בלי לשאול: מוצגת רשימה, ואפשר "לתרגם גם אותם" או "להשאיר את הנוסח שלי". כתיבה מחדש של העברית מוסתרת בתצוגת שפה אחרת.
- **פניות:** טופס מדף בצרפתית או באנגלית שומר `leads.lang`. המייל לבעלים בעברית: באיזו שפה הפונה כתב/ה, ההודעה המקורית, ותרגום לעברית (מודל זול; בכשל נשלח המקור עם הערה). ברשימת הפניות בלוח הבקרה תגית שפה, וגם עמודה בייצוא.
- **תשלום:** אין חיוב ואין שימוש בקרדיטים. פונקציה אחת בצד השרת, `canAddLanguage(page)`, מחזירה `true` עם TODO, ושם יתחבר החיוב כשיאושר.
- **נתיבים חדשים** (לבעל הדף בלבד): `GET /api/landing/:id/translations`, `POST /api/landing/:id/translations` `{lang}`, `PATCH /api/landing/:id/translations/:lang` `{changes}`, `POST /api/landing/:id/translations/:lang/refresh` `{manual?: 'overwrite'|'keep'}` (409 עם הרשימה כשצריך לשאול), `POST /api/landing/:id/translations/:lang/publish`, `DELETE /api/landing/:id/translations/:lang`. `GET /api/landing/:slug` מחזיר גם `translations` (למבקרים: מפורסמות בלבד). התרגום על אותה מגבלת שעה כמו שאר פעולות המודל.
- **בדיקות:** `scripts/test-landing-languages.ts` (שיטוח והחלה הלוך ושוב, הסכמה בין השרת ללקוח, בדיקת התשובה: מפתחות חסרים או מיותרים, לא-מחרוזת, טלפונים, כתובות ומחירים; ניסיון חוזר; נימת בריאות; זיהוי "לא מעודכן" לפי גיבוב; הגנה על מה שהבעלים כתבו; כתובות, `hreflang`; החלטת המעבר לפי שפת הדפדפן, כולל בוטים ובחירה קודמת; כיוון; טיוטה לבריאות ופרסום לשאר; גוף SEO ו-JSON-LD; מייל הליד; שלמות המילים בכל שפה; וסבילות למסד בלי 054).
- **לא אומת:** איכות התרגום מול המודל האמיתי (הבדיקות והצילומים עם תרגום כתוב ביד), השרת מול Supabase אמיתי (הטבלה, ה-upsert, `leads.lang`), ומייל אמיתי. ה-head מהשרת (`hreflang`, `canonical`, `lang`) נבדק דרך הפונקציות, לא בבקשה מלאה.

### חלק 142, עדכון 22.11: בלי שלב אישור נפרד לתרגום
החלטה של משה: את התרגום בעל העסק בוחן יחד עם הדף, לפני שהדף עולה לאוויר. לכן כל שפה חדשה נוצרת כ-`published` (גם בקטגוריית בריאות), ומוצגת למבקרים רק כשהדף עצמו מוצג. כפתור "אישור ופרסום" נשאר רק לטיוטות ישנות, אם יש.

## חלק 146: "עדכון הדף לפי פרטי העסק" (העורך, לוח הבקרה, האדמין)

הבעיה: דף שנוצר מכרטיס העסק לפני שבכרטיס היו פרטים טובים נשאר עם הטקסטים הישנים. הפרטים המעשיים כבר מגיעים מהכרטיס (חלק 143), אבל המילים של הדף עצמו (פתיחה, על העסק, שירותים, יתרונות, שלבים, שאלות נפוצות) לא השתנו אף פעם. עכשיו: לחיצה אחת כותבת אותן מחדש מהכרטיס **העדכני**, ובעל הדף בוחר חלק אחרי חלק מה להחליף. **אין מיגרציה, אין חיוב ואין שימוש בקרדיטים.**

- **מתי מופיע הכפתור:** כשיש כרטיס עסק מאחורי הדף: הדף הוא הדף של העסק (`businessPageId`, אותו חיפוש של החיבור לגוגל: הדף הכלול או הדף שנוצר מהכרטיס), ובכרטיס יש שם ותיאור או לפחות שירות אחד (`cardUsable`). החיבור לגוגל לא חייב להיות פעיל ברגע זה: כותבים מהכרטיס. בעורך: בסרגל התחתון במצב עריכה (במסך רחב), ובטלפון ככפתור עגול ליד שאר הכלים (בסרגל התחתון אין מקום); לבעל הדף בלבד ובתצוגה העברית בלבד; כשיש שינויים שלא נשמרו הכפתור מבקש לשמור קודם. בלוח הבקרה: בכרטיס הדף ("הדפים שלי"). `GET /api/landing/:slug` מחזיר `card_refresh: true` לבעלים, ו-`/my-pages` מסמן כך את הדף.
- **הכתיבה:** אותו מסלול של יצירת דף (`generateAiContent`: שתי הקריאות, `mapToAiContent`, ותבנית הבריאות עם הבדיקה והריכוך), עם `strict` (אף פעם לא נופל לטקסט הנייטרלי, שהיה מחליף טקסט אמיתי) ו-60 שניות לכל קריאה, ועוד גבול של 75 שניות לכול. הקלט מהכרטיס (`cardToGenerateInput`): השם, התחום, התיאור, השירותים **עם התיאורים שלהם**, אזורי השירות, המאפיינים שמסומנים "כן" (בשם של גוגל), השעות והערות בעל העסק, בבלוק "פרטים נוספים שסופקו" שה-prompts כבר מכירים. כתובת שהכרטיס מסתיר לא נכתבת. מטרת הדף, הסגנון ודרך הפנייה נשארים של הדף.
- **השירותים הם של הכרטיס** (`servicesFromCard`): בדיוק השירותים שבכרטיס, כל אחד פעם אחת, בשם שבכרטיס. התיאור: של הכרטיס כשיש (המילים של בעל העסק), אחרת המשפט שנכתב לאותו שירות. שירות שהכותב המציא לא נכנס. שירות שכבר היה בדף שומר את המזהה ואת מילות התמונה שלו, ונשאר במקום שלו כשאפשר (תמונה לפי מקום ממשיכה להופיע ליד אותו שירות). כרטיס בלי שירותים: הסעיף לא מוצע.
- **הקטגוריה** מזוהה מחדש מהכרטיס (תיאור, שירותים, הערות וקטגוריית גוגל) רק כש-`category_source` אינו `manual`, ונשמרת כ-`auto`. כשהתבנית משתנה (כללי לבריאות) הכותרות הקבועות שלה באות איתה, והסעיפים שהיא מסתירה כברירת מחדל נוספים ל-`hidden_sections` (מה שהוסתר נשאר מוסתר).
- **מה מוחלף** (שמונה חלקים, `REFRESH_SECTIONS`): הפתיחה (כותרת, משפט, טקסט הכפתור), על העסק, השירותים, היתרונות, שלבי העבודה, שאלות נפוצות, שורת הסיום ותגי האמון, והכותרת והתיאור בתוצאות החיפוש.
- **מה לא נוגעים בו, אף פעם:** תמונות (`user_images`, כולל מילות התמונה הראשית), לוגו, צבעים ועיצוב (`design_system`, `color_palette`, `layout_composition`, `design_tokens`), כתובת הדף, מצב הפרסום, `hidden_sections`, פרטי הקשר ודרך הפנייה, ההמלצות (`testimonials`), הצוות (`team`), השפות שבהן מדברים (`spoken_languages`), מידע מעשי (`practical_info`), והודעת הוואטסאפ. **כותרת סעיף שכבר יש בדף נשארת** (אולי בעל הדף כתב אותה): כותרת חדשה נכנסת רק במקום ריק, או כשהתבנית השתנתה. סעיף שהכותב החזיר ריק (למשל הקריאה השנייה נכשלה) לא מוחק את מה שיש.
- **סקירה לפני כל שינוי:** "עכשיו בדף" מול "אחרי העדכון" לכל חלק שבאמת משתנה, כולם מסומנים, ואפשר להוריד סימון (מה שלא מסומן נשאר כמו שהוא). "החלפה" שומרת רק את המסומנים, על הדף **כפי שהוא ברגע השמירה** (שינוי אחר שנעשה בינתיים נשמר). "ביטול", Escape או לחיצה מחוץ לחלון: שום דבר לא משתנה. ההצעה נשמרת בשרת 30 דקות ומוחלת פעם אחת (`CandidateStore`, בזיכרון; אחרי הפעלה מחדש של השרת: "ההצעה כבר לא בתוקף"). נגישות: `role="dialog"` + `aria-modal`, המיקוד בכותרת ונשאר בתוך החלון, Escape סוגר, המיקוד חוזר לכפתור, `aria-live` לטעינה ולתוצאה, תיבות סימון עם שם מלא ("להחליף את השירותים"), יעדים של 44 פיקסלים, ובטלפון החלון תופס את כל המסך. החלון ב-portal (לסרגל העורך יש backdrop-blur).
- **תרגומים:** אחרי ההחלפה, השפות האחרות מסמנות לבד כ"לא מעודכן" רק את הטקסטים שהשתנו (גיבוב המקור מחלק 142; נבדק בבדיקה). העורך קורא מחדש את רשימת השפות ומציג שורה שאפשר לעדכן אותן מ"שפות הדף".
- **מגבלות:** 3 עדכונים לדף ביום (שעון ישראל, `RefreshCounter` בזיכרון כמו מונה "שיפור הניסוח"; כישלון או timeout לא נספרים), ועוד 6 בקשות בדקה לנתיב. בלי `ANTHROPIC_API_KEY`: 503 "האפשרות הזו לא זמינה כרגע. נסו שוב מאוחר יותר.", בלי לקרוא לכותב.
- **אדמין:** בטבלת הדפים, ליד הפעולות של חלק 145: "עדכון טקסטים לפי הכרטיס" (עם אישור): כותב ומחליף מיד את כל החלקים שמשתנים, עם אותם כללים (ההמלצות והצוות של בעל הדף נשארים). מונה יומי נפרד לאדמין.
- **נתיבים חדשים:** `POST /api/landing/:id/refresh-from-card` (בעל הדף: מחזיר `{token, sections:[{id,label,before,after}], remaining}`, לא שומר כלום), `POST /api/landing/:id/refresh-from-card/apply` `{token, sections}`, `POST /api/admin/pages/:id/refresh-from-card` (מאחורי שער האדמין). שגיאות: `no_card` 409, `limit` 429, `unavailable` 503, `failed` 502, `expired` 410, `invalid` 400, `nothing` 409 (אדמין, אין מה להחליף).
- **קוד:** `src/services/pageRefresh.ts` (טהור), `src/services/pageRefresh.service.ts`, `src/controllers/pageRefresh.controller.ts`; ב-`ai.service.ts` נוספו `GenerateOptions` (`strict`, `timeoutMs`) ו-`GenerationUnavailable` (יצירת דף רגילה לא השתנתה). בלקוח: `client/src/lib/pageRefresh.ts` (מילים וקריאות), `client/src/components/PageRefreshDialog.tsx`.
- **בדיקות:** `scripts/test-page-refresh.ts`: מה נשלח לכותב מהכרטיס, השירותים מהכרטיס עם התיאורים (ובלי שירות מומצא, שמירת מקום ומזהה), מה מוחלף ומה נשמר (המלצות, צוות, שפות, תמונות, עיצוב, פרטי קשר, כותרות), בחירה לפי חלק, הסקירה, זיהוי תרגום לא מעודכן, המונה, ההצעה השמורה, והתהליך מול כותב מדומה (אין מפתח, כשל, timeout, `UNCLEAR_INPUT`, קטגוריה אוטומטית וידנית, אדמין), ושה-strict לא נופל לטקסט הנייטרלי.
- **לא אומת:** איכות הטקסט מול המודל האמיתי (הבדיקות והצילומים עם תשובה כתובה ביד), השמירה מול Supabase האמיתי, וכפתור לוח הבקרה (נבדק ב-tsc וב-build בלבד, לא צולם). הסרגל התחתון של העורך בטלפון היה צפוף כבר לפני השינוי (כפתורי הכתיבה מחדש ו"שמור שינויים" יוצאים מהמסך ב-390 פיקסלים); לא טופל כאן.

## חלק 145 — עדכון דף קיים מהאדמין

בטבלת הדפים באדמין, מתחת לשם העסק: "תבנית לפי סוג העסק" (מזהה קטגוריה מהטקסט של הדף עצמו ושומר אותה כ-auto; אם בעל הדף בחר קטגוריה בעצמו, לא משנה) ו-"+ צרפתית" / "+ אנגלית" (אותו תרגום כמו "הוספת שפה" של בעל הדף, `addTranslation`). שני הנתיבים מאחורי שער האדמין: `POST /api/admin/pages/:id/category`, `POST /api/admin/pages/:id/translations`. הטקסט של הדף לא נכתב מחדש: שינוי קטגוריה משנה את סדר הסקשנים והטון בפעם הבאה שבעל הדף מבקש ניסוח מחדש.
## חלק 144: "שיפור הניסוח" לתיאור העסק ולשירותים (לוח הבקרה, "הכרטיס שלכם בגוגל")

בעל העסק לוחץ "שיפור הניסוח" ליד התיאור או ליד השירותים ומקבל **הצעה אחת חזקה** (לא חמש), כ"לפני ואחרי". אפשר לערוך אותה במקום, לבקש "ניסוח אחר", או לבטל. שום דבר לא נשמר ולא נשלח לגוגל עד "החלפה", ואז השמירה הולכת בדיוק במסלול הרגיל (`PUT /gbp/profile/:field`: סטטוס, ממתין, גוגל). **אין מיגרציה, אין חיוב ואין שימוש בקרדיטים.**

- **נתיב חדש:** `POST /api/seo/gbp/profile/:field/polish` (`description` או `services`), גוף `{ draft?, previous? }` (הטיוטה שלא נשמרה עדיין, וההצעות הקודמות בחלון). מחזיר הצעה אחת ולא שומר כלום. `requireAuth` + `requireProduct('seo_autopilot')`, מגביל של 6 בדקה לחשבון, ו-**3 הצעות ביום לכל שדה לחשבון** (`PolishCounter`, בזיכרון כמו שאר המגבילים; ההקצאה מתחדשת בחצות שעון ישראל, וכישלון מחזיר את ההצעה למכסה). שגיאות: `limit` (429), `unavailable` (503, אין מפתח), `failed` (502), `empty` (400, אין שירותים), `not_found` (404).
- **מודל:** `claude-haiku-4-5` דרך ה-SDK של Anthropic, תשובת JSON בלבד, 20 שניות לכל ניסיון, תיקון JSON שבור (גדרות, פסיקים מיותרים, `צה"ל` בתוך מחרוזת). ביומן נרשמים רק השדה, התוצאה, מספר הניסיונות והזמן. בלי מייל ובלי טקסט.
- **הכללים נאכפים בקוד, לא רק ב-prompt** (`src/services/businessPolish.ts`, טהור):
  - `checkDescription(text, card)`: עד 750 תווים (שגיאה), יעד 250 עד 600, פחות מ-150 "קצר מדי"; בלי קישורים, דומיינים, מייל וטלפון; בלי מחירים, מבצעים והנחות ("מבצעים התקנות" כפועל מותר); בלי אותיות גדולות וסימני קריאה; בלי חזרה על אותה מילה (5 פעמים, או שם מקום 4 פעמים); אזכור האזור והשירות; המהות ב-250 התווים הראשונים.
  - **טענות שלא נמסרו:** מספר שלא מופיע בפרטים, שנות ניסיון, "עשרות/אלפי", הסמכה, רישיון, "מומחים", פרסים, אחריות והבטחות, "הכי/מוביל", "24/7" נבדקים מול מה שבעל העסק עצמו כתב (הכרטיס, התיאור, ההערות והטיוטה). "אינסטלטור מוסמך" עובר רק אם המילה כבר מופיעה אצלו.
  - **בריאות** (לפי `pageCategory.detectCategory`): `lintHealthCopy` משולב בבדיקה, ו-`softenHealthCopy` בתיקון. נימה לפי קטגוריה גם ב-prompt.
  - `fixDescription`: משמיט משפט עם שגיאה, מרכך, וחותך בגבול משפט מתחת ל-750. תשובה שנחתכה הרבה מנוסה שוב פעם אחת, עם רשימת מה שהיה לא בסדר. מה שעדיין לא עובר לא מוצג.
  - **עיגון:** `buildGrounding(card)` מכיל רק שם, תחום, עיר ואזורים, שירותים, מאפיינים שמסומנים, שעות, התיאור הנוכחי וההערות. טלפון, אתר וכתובת רחוב לא נכנסים בכלל.
- **שירותים** (`applyServicesAnswer`): כל שורה של בעל העסק מופיעה בתוצאה פעם אחת בדיוק (המודל מחזיר `from` לכל פריט), ושום שירות חדש לא נוסף. שורה שהמודל השמיט חוזרת כמו שהייתה. איחוד מתקבל רק כשזה באמת אותו שירות ("תיקון נזילות" / "תיקון נזילות מים"). שמות של 2 עד 5 מילים, תיאור עד 120 תווים, ותיאור עם טענה לא מבוססת חוזר לזה של בעל העסק. **שם שכבר מופיע בגוגל לא משתנה** ("השם נשאר כמו בגוגל"), ושני פריטים מגוגל לא מאוחדים, כי גוגל לא מוחקת פריטים ושם חדש היה יוצר שם כפול. עד 3 "שירותים שאולי שכחתם", בתיבות סימון שלא מסומנות, ולא נוספים בעצמם.
- **שינוי בסנכרון (`gbpSync.buildPatch`, `redescribe`):** תיאור חדש לשירות שכבר קיים בגוגל נשלח עכשיו לגוגל. השם, המזהה, הקטגוריה והמחיר נשארים כפי שנקראו, ותיאור ריק אצלנו לא מוחק את של גוגל. עד היום תיאור כזה נשמר אצלנו בלבד. **החלטה לאישור משה.**
- **לקוח:** `PolishDialog.tsx` (כפתור וחלון), `polishCheck.ts` (רמזים קטנים מתחת לטקסט של בעל העסק, כמו "התיאור קצר מדי" או "חסר האזור", במראה של הבדיקה בשרת), `polishCopy.ts`, `polishSample.ts`, `dashboard-v3-polish.css`. ב-`GoogleProfile.tsx` השינוי מוגבל לכרטיסי התיאור והשירותים. נגישות: `role="dialog"` + `aria-modal`, המיקוד עובר לכותרת ונשאר בתוך החלון, Escape סוגר, המיקוד חוזר לכפתור, `aria-live` לטעינה ולהצעה, ומטרות של 44 פיקסלים. בטלפון החלון תופס את כל המסך.
- **תצוגה לדוגמה:** `&services=messy` (רשימה שכדאי לסדר), `&polish=limit`, `&polish=fail`, `&polish=slow`.
- **בדיקות:** `scripts/test-ai-business-polish.ts` (כללי גוגל, טענות שלא נמסרו, בריאות, תיקון, שירותים, עיגון, מונה יומי, תיקון JSON, ניסיון חוזר מול מודל מדומה, תיאור שירות שנשלח לגוגל, והתאמה בין הלקוח לשרת).
- **לא אומת:** איכות ההצעות מול המודל האמיתי (הבדיקות והצילומים עם תשובות כתובות ביד), ושליחת תיאור לשירות קיים מול גוגל האמיתי.

## חלק 143: הדף והכרטיס בגוגל מחוברים: ביקורות, תמונות בשני הכיוונים ופרטים מעשיים (`/p/<slug>`, הכרטיס בגוגל)

כלל אחד: ברירת מחדל חכמה אחת, בלי שאלות חדשות. הכול אוטומטי, ואפשר לכבות בשקט. **הדף המחובר** הוא הדף של העסק (`businessPageId`), של חשבון שהכרטיס שלו בגוגל מחובר (`gbp_connections` פעיל), כשכרטיס האמת מתאר את אותו כרטיס בגוגל (`linkOf` ב-`src/services/pageGoogle.service.ts`). דף-בן ודף אחר של אותו חשבון לא מחוברים. הכללים הטהורים: `src/services/pageGoogle.ts`; בלקוח: `client/src/lib/pageGoogle.ts`.

- **מיגרציה 055** (`migrations/055_page_google.sql`): טבלה `gbp_page_sync` (שורה לחשבון: הביקורות שהדף מציג, מתי נקראו, החשבון בגוגל, ורשימת התמונות שעברו בין הדף לכרטיס), RLS ENABLE + FORCE בלי מדיניות, ועמודה `seo_automation.photos_mode` (`auto`/`ask`/`off`, ברירת מחדל `auto`). אפשר להריץ שוב. **הקוד עובד גם לפניה:** אין ביקורות בדף, תמונות לא נשלחות לבד (אין איפה לזכור מה כבר נשלח), הפרטים המעשיים כן מגיעים מכרטיס האמת, והלוח אומר "יופעל בקרוב".
- **ביקורות בדף (V3, כללי ובריאות).** נקראות מהכרטיס של בעל העסק עצמו ב-Business Profile API (‏v4 `reviews.list`, החיבור הקיים, אותו API של תשובות הטייס האוטומטי). מוצגים: הדירוג הכולל, מספר הביקורות, ו-3-4 ביקורות נבחרות (`selectReviews`: 4-5 כוכבים, עם טקסט של 20 תווים לפחות ועדיפות ל-60 ומעלה, ניקוד לפי פירוט ועדכניות, מהחדשה לישנה). לכל ביקורת: שם פרטי בלבד (`firstName`; בלי שם: "לקוח/ה מגוגל"), כוכבים, תאריך, והטקסט **כפי שנכתב** (כשגוגל מצרפת תרגום, מוצג רק המקור; `originalText`). כותרת "ביקורות מגוגל" עם הלוגו של גוגל, וקישור "לכל הביקורות בגוגל" לכרטיס.
  - **סף תצוגה** (החלטת משה ממתינה): `REVIEWS_MIN_COUNT = 5`, `REVIEWS_MIN_RATING = 4.3`. מתחת לסף הסעיף פשוט לא מוצג.
  - **רענון:** נשמר בשרת לכל חשבון ל-24 שעות. צפייה בדף אחרי זה מרעננת ברקע (המבקר לא מחכה לגוגל), בקשה אחת בכל פעם לחשבון, ואחרי כשל שעה בלי ניסיון. אם הקריאה נכשלת שבוע, הביקורות יורדות מהדף. בזיכרון השרת, כל דף נשמר 5 דקות (שינוי בכרטיס מגיע לדף תוך 5 דקות לכל היותר).
  - **מתג שקט:** בעורך, הסתרת הסעיף "ביקורות מגוגל" (`hidden_sections` עם `google_reviews`). מבקרים לא מקבלים את הביקורות, והבעלים רואים אותן מוסתרות כדי להחזיר.
  - **אמיתי ולא מעורבב:** כשיש ביקורות מגוגל, ההמלצות שנכתבו בדף (מה-AI או ביד) לא מוצגות. בעורך מופיעה הערה, והסתרת הביקורות מחזירה אותן.
  - **שפות:** הביקורות לא מתורגמות (`dir="auto"`). המילים סביבן ב-`pageStrings.ts` (`reviews`), בעברית, צרפתית ואנגלית.
- **תמונות מהדף לכרטיס.** תמונה חדשה שהבעלים מעלים לדף בעורך (`update-image-upload`) נשלחת לכרטיס כשההגדרה `photos_mode` היא `auto`, הדף מחובר, ו-`GBP_WRITEBACK_ENABLED` דולק (`photoAction`). ב-`ask`, או כשהסנכרון כבוי, התמונות מחכות בלוח עם כפתור "הוספת התמונות לכרטיס". ב-`off` לא קורה כלום.
  - נשלחות רק תמונות שהבעלים העלו (עברו את צינור ההעלאה ויש להן מידות שמורות), מהאחסון שלנו, לפחות 250 פיקסלים, לא הלוגו, ולא תמונה שהגיעה מגוגל (`photoEligibility`). תמונות stock ו-AI לא נשלחות, כי בגוגל הן היו מציגות את העסק בתמונה שאינה שלו.
  - WebP (התמונות שלנו) הופך ל-JPEG בתנאים של גוגל (`toGooglePhoto`, הקיים).
  - **אף פעם לא פעמיים:** הכתובת וגיבוב התוכן נרשמים לפני הקריאה לגוגל. הרישום נמחק רק כשגוגל לא קיבלה מסיבה שיכולה לעבור (עומס, תקלה, סנכרון כבוי). תמונה שנשלחה ידנית מהלוח ("מדף הנחיתה") נרשמת גם היא.
  - **קצב:** תור אחד לחשבון, תמונה כל 6.5 שניות (גוגל מתירה 10 עריכות בדקה לכרטיס), ועד 3 ניסיונות על 429 (הקיים).
  - רק התמונות של ההעלאה החדשה נשלחות לבד. מה שהיה בדף קודם מוצע בלוח, כדי ששום דבר ישן לא יידחף בהפתעה. תמונות שעלו באשף היצירה מוצעות בלוח באותה דרך.
- **תמונות מהכרטיס לדף.** בעורך, ליד "הוסף תמונה לגלריה": "תמונות מהכרטיס בגוגל" (רק בדף מחובר). נפתחת רשימת התמונות של הכרטיס (v4 `media.list`, של בעל העסק), עם סימון "כבר בדף", בחירה ו"הוספה לגלריה". שום תמונה מגוגל לא נכנסת לדף בלי לחיצה, כי בכרטיס יכולות להיות גם תמונות שלא שלו.
  - השרת מושך רק מזהים שקיימים ברשימה טרייה של הכרטיס, רק מהשרתים של גוגל (`googleusercontent.com`, `ggpht.com`), עד 15MB, ומעביר כל תמונה בצינור של הדף (`processPhoto`: גדלים, נקודת מוקד, טקסט חלופי, הערות איכות מחלק 140) למקומות פנויים בגלריה.
  - התמונה מסומנת `img_meta.from = 'google'` ו-`gid`, ונרשמת, כדי שלא תישלח חזרה לגוגל.
- **פרטים מעשיים מכרטיס האמת.** בדף מחובר: טלפון להתקשרות, כתובת, שעות פעילות, אזורי שירות ומאפייני נגישות וחניה (רק מה שמסומן "כן") נלקחים מכרטיס האמת (`pageFacts`). מה שאין לו ערך בכרטיס נשאר מהדף. שינוי בגוגל (הקריאה השבועית) או בלוח מגיע לדף.
  - עד עכשיו הדף הציג רק את הטקסטים שלו, בלי קשר לכרטיס.
  - כתובת שהכרטיס מסתיר (עסק שמגיע ללקוחות) לא מוצגת. עסק שגוגל מסמנת כסגור לא מציג שעות.
  - מספר הוואטסאפ נשאר של הדף (הטלפון בגוגל יכול להיות קווי).
  - השעות נכתבות לפי שפת הדף ("א׳-ה׳ 09:00-19:00", "Sun-Thu"). שמות המאפיינים: בעברית השמות של גוגל, ובצרפתית ובאנגלית מילים קבועות ב-`pageStrings.ts` (`attrs`), ומאפיין לא מוכר לא מוצג.
  - בתבנית הבריאות, חניה ונגישות שמגיעות מהכרטיס מוצגות בעורך עם "מהכרטיס בגוגל" ולא נערכות שם.
  - גם גוף ה-SEO וה-JSON-LD מהשרת (`og.controller.ts`, `withCardFacts`) מציגים את הטלפון, הכתובת והשעות של הכרטיס.
- **בלוח, "מחובר לדף שלכם"** (בראש "הכרטיס בגוגל", `PageLinkSection.tsx`): מה משותף. אתר (עם בחירת `website_mode`), תמונות (עם בחירת `photos_mode`, התמונות שמחכות וכפתור לשליחה), וביקורות (מוצגות / מוסתרות / מתחת לסף / נקראות). בתצוגה לדוגמה: `&link=none`, `&link=below`, `&link=ask`.
- **נתיבים חדשים:**
  - `GET /api/landing/:id/google-photos` ו-`POST /api/landing/:id/google-photos {ids}`: לבעל הדף בלבד.
  - `GET /api/seo/gbp/page-link` ו-`POST /api/seo/gbp/page-link/photos {urls?}`: עם `requireProduct`.
  - `PUT /api/seo/automation` מקבל גם `photosMode`.
  - `GET /api/landing/:slug` מחזיר `google: { facts, reviews }`. לבעלים יש גם `linked`.
- **Google:** הביקורות מגיעות מ-Business Profile API, לכרטיס של בעל העסק עצמו. הוא רשאי להציג אותן באתר שלו, ונשמר רק מה שמוצג (שמות פרטיים). **Places API לא משמש לדף:** תוכן Places אסור לשמירה, ולכן היה צריך קריאה בתשלום לכל מבקר, וגם את כללי התצוגה של Places (זה מה שהווידג'ט החיצוני עושה, `/w/reviews/:businessId`). דף בלי חיבור OAuth פשוט לא מציג ביקורות.
- **בדיקות:** `scripts/test-page-gbp-integration.ts`:
  - בחירת ביקורות, טקסט מקורי, שמות פרטיים, הסף, נתוני הייחוס, רענון וגיבוי, המתג השקט.
  - קישור דף לכרטיס.
  - מיפוי כרטיס האמת לפרטי הדף בשרת ובלקוח, בשלוש שפות.
  - כשירות תמונה, מניעת כפילות, WebP ל-JPEG (עם sharp אמיתי), החלטות `photos_mode`, רישום לפני שליחה, התור והקצב.
  - ייבוא מגוגל לגלריה.
  - המיגרציה, הנתיבים והניסוח.
- **לא אומת:** מול גוגל האמיתי (קריאת ביקורות עם `averageRating`/`totalReviewCount`, רשימת התמונות, משיכת `googleUrl`, העלאה). מול Supabase האמיתי (055, upsert). הלוח לא צולם (נבדק ב-tsc וב-build בלבד). הדף והבורר צולמו עם נתונים מדומים.

## חלק 147 — עריכת הדף מממשק הקידום, ושמות בשפות זרות

- בממשק הקידום (כרטיס "הדף שלכם"): כפתור "עריכת הדף" שפותח את `/p/<slug>?edit=1` על הדומיין שלנו (שם בעל העסק מחובר). `?edit=1` מכניס את בעל הדף (או אדמין) ישר למצב עריכה; לאחרים אין לו השפעה.
- תרגום (החלטה 23.11): שם העסק נכנס לתרגום כמפתח `business_name` (לא חלק מ-ai_content; הבקר מוסיף אותו). שם בעברית מוצג כמו שעסק מציג את עצמו בחו"ל: המילים התיאוריות מתורגמות והשמות הפרטיים מתועתקים ("מרפאת שיניים ד״ר כהן" → "Cabinet dentaire Dr Cohen"); שם שכבר כתוב באותיות לטיניות נשאר כמו שהוא. שמות הצוות (`team.N.name`) מתועתקים עם תואר מתורגם. כתובות רחוב נשארות בעברית. שמות של כותבי ביקורות לא נשלחים לתרגום.

## חלק 148 — קודי הנחה למנוי "קידום העסק בגוגל"

**מיגרציה:** `migrations/056_seo_coupons.sql`. אפשר להריץ שוב. מוסיפה ל-`coupons` עמודה `seo_duration` (`'first'` ברירת מחדל, או `'forever'`) ובדיקת CHECK רחבה ל-`applicable_purposes` (NOT VALID), ול-`seo_subscriptions` את `coupon_id` (FK עם `ON DELETE SET NULL`), `recurring_amount` ו-`discount_amount`. בסוף `NOTIFY pgrst`. **לפני המיגרציה הקוד לא נשבר:** קוד הנחה למנוי פשוט "לא תקף", תשלום רגיל עובד כמו קודם, ויצירת קופון עם "קידום בגוגל" בפאנל מחזירה "דורש את מיגרציה 056". קופונים של דפי נחיתה לא מושפעים.

**מה חדש**
- **מטרות חדשות לקופון:** `seo_monthly` ("קידום בגוגל — חודשי") ו-`seo_annual` ("קידום בגוגל — שנתי"). קופון חל על המנוי רק אם אחת מהן מסומנת במפורש. קופון בלי מטרות ("הכול") ממשיך לחול על כל רכישות הדפים, ולא על המנוי.
- **כמה זמן ההנחה חלה (`seo_duration`):** "הנחה על התשלום הראשון בלבד" (`first`): החודש הראשון מוזל, הוראת הקבע נוצרת על המחיר הרגיל. "הנחה על כל התשלומים" (`forever`): הוראת הקבע נוצרת על הסכום המוזל. במנוי השנתי יש תשלום אחד בלי חידוש, לכן שתי האפשרויות זהות שם (כתוב בפאנל).
- **בדף התוכנית (`SeoPlan`):** קישור שקט "יש לכם קוד הנחה?" שפותח את `CouponField`. אחרי החלת קוד: המחיר המוזל, המחיר הרגיל מחוק, ושורה שאומרת על מה ההנחה חלה ("מהחיוב הבא: ₪250 לחודש" ב-`first`). החלפת חודשי/שנתי מנקה את הקוד. חשבון במצב בדיקת תשלום לא רואה את השדה.
- **בכרטיס המנוי (`SeoSubscriptionCard`):** `GET /api/seo/subscription` מחזיר `pricing: { list, first, next, couponDuration }`. הכרטיס מציג מה שולם עם הקוד ומה יהיה החיוב הבא.
- **בפאנל הניהול (הכנסות → קופונים):** שתי תיבות סימון חדשות, ואם אחת מסומנת, בחירה בין שתי האפשרויות. בטבלה, בעמודת "תקף עבור", מופיע גם "קידום: תשלום ראשון בלבד / כל התשלומים". `PATCH /api/admin/coupons/:id` מקבל גם `seo_duration` (משפיע רק על תשלומים שייפתחו מעכשיו).
- **תנאי השימוש (סעיף 5א):** קוד הנחה חל כפי שמתואר בעמוד התשלום, ואם לא נכתב אחרת רק על התשלום הראשון. החזר הוא על מה ששולם בפועל.

**זרימת הכסף** (`startSubscription`, `applyVerifiedPayment` ב-`seoSubscription.service.ts`)
1. `POST /api/seo/subscription/start { plan, couponCode? }`. בדיקת הקוד (`checkCoupon`, קריאה בלבד) לפני כל שינוי, ואז ספירה ב-CAS (`redeemCoupon`) ממש לפני כתיבת המנוי. זו אותה משמעת ספירה של מיגרציה 014: השימוש נספר כשדף התשלום נפתח.
2. המחיר מחושב ב-`seoCouponPricing` (על בסיס `priceWithCoupon`, לא פחות מ-`MIN_CHARGE` = ₪1). נשמרים במנוי `amount` (התשלום הראשון), `coupon_id`, `discount_amount` ו-`recurring_amount` (`forever`: המחיר המוזל, `first`: המחיר הרגיל).
3. **אין שורת `payments` למנוי** (יש לו `seo_subscription_events` משלו). לכן הקוד נרשם במנוי וב-`coupon_redemptions` עם `payment_id = NULL`, ולא ב-`payments.coupon_id`.
4. אם דף התשלום של SUMIT לא נפתח, השימוש מוחזר והקוד יורד מהמנוי. אם הלקוח פותח שוב את התשלום של אותו מנוי שעוד לא שולם, עם אותו קוד (סגר את הלשונית או העתיק קישור), השימוש לא נספר שוב.
5. אחרי שהתשלום הראשון של מנוי חודשי מאומת, `amount` עובר ל-`recurring_amount`, והוראת הקבע נוצרת על `recurring_amount`. מכאן כל חידוש נבדק מול `amount`: ב-`first` חידוש של ₪175 נדחה ("underpaid") ו-₪250 מתקבל. ב-`forever` ₪175 מתקבל ופחות ממנו נדחה. תשלום גבוה יותר מתקבל, כמו קודם. כך גם חישוב ה-MRR בפאנל (סכום `amount`) מראה את מה שבאמת ייגבה. במנוי שנתי `amount` נשאר הסכום ששולם.
6. **החזר בתוך 14 יום:** נלקח מסכום התשלום הראשון שאומת (`seo_subscription_events.amount`). כלומר מה שחויב בפועל (₪175 ולא ₪250). זה כבר עבד כך, ועכשיו יש לזה גם בדיקה.
7. **מחיר בדיקה (`SEO_TEST_PRICE` + `SEO_TEST_EMAILS`):** גובר על הקוד. קוד שנשלח מחשבון בדיקה לא חל, לא נספר ולא נכתב, ו-`validate-coupon` מחזיר "החשבון במצב בדיקת תשלום, ולכן קוד הנחה לא חל".

**נתיבים:** `POST /api/payments/validate-coupon` מקבל גם `purpose: 'seo_monthly' | 'seo_annual'` עם `reference` = מזהה התוכנית (`monthly` / `annual`), ומחזיר גם `seoDuration` ו-`recurringAmount`.

**בדיקות:** `scripts/test-seo-coupons.ts`:
- התאמת מטרות.
- מחיר חודשי ושנתי, באחוזים ובסכום קבוע, כולל `MIN_CHARGE`.
- `recurring_amount` ב-`first` מול `forever`.
- הסכום של הוראת הקבע.
- חידוש בסכום המוזל מתקבל ובסכום אחר נדחה.
- ספירה, פתיחה חוזרת ושחרור כשהדף לא נפתח.
- מחיר בדיקה גובר.
- סכום ההחזר.
- הפאנל.
- התנהגות לפני מיגרציה 056.

**לא אומת:** מול SUMIT האמיתי, כלומר שהוראת קבע נוצרת בפועל בסכום המוזל (`/billing/recurring/charge/`, שעדיין לא אומת גם בלי קופון) ושחיוב חודשי מגיע בסכום הזה. גם מול Supabase האמיתי (056) לא אומת. הדף והפאנל צולמו עם API מדומה, וכרטיס המנוי לא צולם.

## חלק 149 — הניווט בדשבורד: הכתובת קובעת את המסך (QA של 23-24.11.2026)

כלל אחד: **`?area=` בכתובת הוא המקור היחיד למסך שמוצג**, בלחיצה בתפריט, בקישור ישיר ובטעינה מחדש. ההגדרה אף פעם לא מחליפה מסך של אזור אחר.

- **מצב הגדרה ותפריט מלא** (`client/src/dashboard/shell/setupMode.ts`, `promoScreen`). כל עוד ההגדרה פתוחה (חמשת הצעדים, או ההגדרה הקצרה של המוצר האוטומטי):
  - **מצב הגדרה:** בתפריט יש רק "בית", והבית הוא ההגדרה, צעד אחד בכל פעם.
  - **תפריט מלא:** כל הכניסות, והבית הוא הבית הרגיל.
  - **כל אזור אחר** (ביקורות, התקדמות, פניות, פרופיל, תוכן ועוד) מציג תמיד את המסך שלו, עם פס קטן "השלימו קודם את ההגדרה" (כמה צעדים הושלמו, וכפתור "להמשך ההגדרה"). כניסה לאזור כזה היא מעבר לתפריט המלא, כדי שבתפריט תהיה כניסה מסומנת.
  - **המעבר גלוי:** בתפריט, מתחת לכניסות של הקידום, שורה אחת שאומרת איפה אתם ("אתם במצב הגדרה: מוצג רק הצעד הבא." / "ההגדרה עוד לא הושלמה.") וכפתור "לתפריט המלא" / "חזרה להגדרה".
  - הבחירה נשמרת לכל חשבון בדפדפן (`pagey_dash_menu:<email>`), ולכן טעינה מחדש לא מחזירה לצעד 1. קריאה מהאחסון שנכשלת = מצב הגדרה.
  - המסך האחרון של ההגדרה הקצרה ("מכאן אנחנו עובדים") מוצג רק בבית, בלי פס ובלי מעבר.
  - **מה היה:** `SeoDashboardV3` החזיר את מסך ההגדרה לכל אזור (רק הכותרת והכתובת התחלפו). "תפריט מלא" היה state שנמחק בטעינה מחדש, ובמוצר האוטומטי ההגדרה הקצרה כיסתה כל אזור חוץ מ"מה מתפרסם לבד". גם `AnimatePresence mode="wait"` הוסר: מסך חדש מחליף את הקודם מיד.
- **נגישות:** `aria-current="page"` בכניסה הפעילה (כולל "קידום העסק בגוגל"). במעבר אזור הפוקוס עובר לכותרת המסך (`h1` של המסגרת, `screenKey`), אבל לא בטעינה הראשונה.
- **לידים ופניות:** זו אותה רשימה בשני שמות. `resolveArea`: בחשבון קידום בלבד `leads` הופך ל-`inquiries`, ובחשבון דפים בלבד `inquiries` הופך ל-`leads`. כתובת עם השם האחר מתוקנת במקום (`replace`, בלי רשומה חדשה בהיסטוריה). הקישור "צפייה בלידים" בחלון ההצלחה אחרי פרסום עבר ל-`/dashboard?area=inquiries` עם `reloadDocument`, כלומר טעינת מסמך מלאה, כך שהדף וחלון ההצלחה לא נשארים על המסך. `?leads=1` הישן ממשיך לעבוד.
- **"לבדיקה" במסך ההתקדמות:** פותח את "הפרופיל שלי", ושם הבדיקה של העסק המחובר רצה לבד (`BusinessAuditCard connectedView`), כך שהציון מופיע בלי ללחוץ "בדיקה מחדש". התוצאה נשמרת בזיכרון הדף ל-10 דקות. "בדיקה מחדש" תמיד שואלת את השרת.
- **מסך הפרופיל אחרי חיבור עסק:** במקום "הקלידו את שם העסק והעיר" מופיע "העסק שמחובר לחשבון: <שם>", ותיבת החיפוש מוסתרת מאחורי "בדיקה של עסק אחר". במסכים אחרים (`/audit`, `/start`) הכרטיס לא השתנה.
- **"קידום העסק בגוגל" בתפריט** (חשבון דפים בלבד): כבר לא קישור לעמוד הציבורי `/seo` עם חץ. זו כניסה רגילה לאזור `promote` בתוך הדשבורד (`PromoteScreen.tsx`): מה המוצר עושה, וקישורים ל-`/seo` ("לפרטים ולמחיר") ול-`/audit`. בחשבון שיש בו קידום, `promote` מוביל לבית.
- **"תוכן ודפים":** בראש המסך "הדפים שלכם" (`MyPagesCard.tsx`). מופיעים כל הדפים של החשבון, שפורסמו או טיוטות, גם דף שנוצר לפני חיבור העסק. הדף של העסק ראשון, ואחריו מהחדש לישן. לכל דף יש עריכה וצפייה. בבורר "בחרו את הדף של העסק" הדפים מהחדש לישן, וברירת המחדל היא הדף של העסק (`pageOrder.ts`, `defaultPageId`): הדף שהמנוי מציין (חלק 143), אחריו דף עם כרטיס עסק מאחוריו (`card_refresh`), ואחריו החדש ביותר. כך דף בדיקה ישן כבר לא נבחר.

**בדיקות:** `scripts/test-dashboard-nav.ts`. נבדקים:
- כינויים: `leads` ו-`inquiries` לפי סוג החשבון, ו-`promote`.
- איזה מסך מוצג לכל אזור, לכל מצב הגדרה ולכל תפריט, כולל המקרים מה-QA.
- המסך האחרון של ההגדרה הקצרה.
- הנוסחים.
- סדר הדפים והבחירה ההתחלתית בבורר.

**נבדק רק עם API מדומה:** צילומים בדפדפן (Playwright), לקוח אמיתי, שרת מדומה, Supabase מזויף:
- כניסה ישירה ל-`?area=reviews`, `inquiries` ו-`progress` במצב הגדרה ובתפריט מלא, ב-1440 וב-390.
- לחיצות בתפריט וטעינה מחדש.
- המעבר בין התפריטים.
- `?leads=1` בחשבון קידום בלבד.
- `?area=inquiries` בחשבון דפים בלבד.
- "לבדיקה" במסך ההתקדמות.
- ההגדרה הקצרה של המוצר האוטומטי.

**לא אומת:**
- חלון ההצלחה אחרי פרסום לא שוחזר. התיקון (טעינת מסמך מלאה) הוא הגנה.
- מול השרת האמיתי לא נבדק.

## חלק 150 — אשף יצירת הדף ודף שפורסם: ממצאי בדיקת ה-QA מ-23–24 בנובמבר

**בדיקת קלט באשף ובשרת (גבוה).** כל הכללים בקובץ אחד: `src/shared/pageInput.ts`. הקובץ מועתק כמו שהוא ל-`client/src/lib/pageInput.ts`, ובדיקה נכשלת אם שני העותקים שונים.
- טלפון ישראלי בלבד: נייד 05x, 07x, קווי (02/03/04/08/09), 1-700/1-800/1-801/1-599. אפשר עם +972, 972 או 00972, עם רווחים, מקפים, נקודות וסוגריים. "not-a-phone", "12345" ומספר זר נדחים.
- אימייל תקין. קישור פייסבוק חייב להיות לעמוד ב-facebook.com, fb.com או fb.me. קישור אינסטגרם חייב להיות ב-instagram.com. קישור חיצוני חייב להיות http(s) עם דומיין אמיתי.
- אורך מרבי לכל שדה: שם 120, תחום 200, כתובת 200, שעות 500, טקסט חופשי 3000, תשובה לשאלה 300, ציטוט 500, שם ממליץ 80. בשרת הטקסט המאוחד (טקסט חופשי ותשובות) מוגבל ל-5000.
- כשהכפתור הראשי מפנה ל"קישור חיצוני", צריך למלא את הקישור.
- **באשף:** השגיאה מופיעה בעברית מתחת לשדה, אחרי שיוצאים ממנו או כשלוחצים "הבא". בשדות של טקסט ארוך יש מונה תווים. "הבא" לא מתקדם כשיש שגיאה ומעביר את הסמן לשדה הראשון עם בעיה. לפני השליחה נבדק כל הטופס.
- **בשרת:** `POST /api/landing` מחזיר 400 עם `field_errors` לפני כל עלות של AI או קרדיטים, והאשף מציג את השגיאות האלה ליד השדות.
- **בעריכה:** `PATCH /api/landing/:id` ו-`PATCH .../translations/:lang` בודקים רק מה שהשתנה (`src/utils/pageEditInput.ts`). דף ישן עם טלפון לא תקין עדיין נטען ונשמר.
- **שינוי התנהגות:** דף שנוצר מכרטיס גוגל עם טלפון זר יידחה עכשיו ב-400.

**כותרת הלשונית בדף שפורסם (גבוה).** הסיבה: `<title>{a}{b}</title>` ב-Helmet מגיע ל-React 19 כמערך, ו-React מרנדר `<title>` ריק. לכן `document.title` היה ריק.
- עכשיו הכותרת היא מחרוזת אחת מ-`buildPageTitle` (`src/shared/pageText.ts`): `seo_title`, ואם אין, שם העסק ותיאור קצר (`services_heading`). אחר כך " | Pagey", חוץ מבחשבון white-label.
- השרת (`og.controller.ts`) משתמש באותו כלל, כדי שהכותרת לא תתחלף אחרי הטעינה. עד עכשיו הכותרת בעברית בשרת הייתה שם העסק בלבד.
- בכל בקשה, מאדם או מבוט, ב-`/p/<slug>`, בתת-דומיין וב-`/b/` יש עכשיו `<title>` אחד ו-`<meta name="description">` של הדף. קודם תיאור הדף לא נשלח בכלל.

**"הדף ממציא נתונים" (בינוני)** (`src/services/pageHonesty.ts`):
- **מה המערכת מבטיחה עכשיו:**
  - בפרומפטים נוסף שפרטי מוצר לא ייכתבו אם הבעלים לא כתב אותם: רכיבים, חומרים, מרקם ("קרום פריך"), תוויות כמו טבעוני או כשר, ופריטי תפריט. גם שירותים נכתבים רק בשמות שהבעלים נתן, או במילים כלליות של התחום.
  - **שאלות נפוצות:** אם הבעלים כתב פחות מ-150 תווים משלו, אין לדף שאלות נפוצות בכלל. הכלל נאכף בקוד ולא רק בפרומפט. כשיש מספיק טקסט, נכתבות רק שאלות שהטקסט עונה עליהן. בחרנו להשמיט ולא לכתוב תשובות כלליות כמו "שאלו אותנו": שאלות כאלה לא מוסיפות מידע, והן עדיין ממציאות מה הלקוחות שואלים.
  - נוספה הוראת כתיב זהירה. נוספה גם בדיקה של מילים שמערבבות אלפביתים (עברית עם לטינית בתוך מילה, או קירילית או ערבית בדף עברי). שאלה, יתרון או תג עם מילה כזו נמחקים. שדות אחרים נרשמים בלוג.
- **מה לא מובטח:** כתיב עברי נכון (כמו "טבגן") לא נבדק אוטומטית.
- הנוסח באשף שונה: במקום "לעולם לא ימציא נתונים" כתוב עכשיו מה שהמערכת מבטיחה בפועל, ושכדאי לקרוא את הדף לפני הפרסום.

**כיוון טקסט (נמוך).** שמות שהמשתמשים הקלידו מוצגים בתוך `<bdi>` (רכיב `Bidi`) לפי האותיות שלהם: אם יש אות עברית אחת, השם מוצג מימין לשמאל. כך "QA מאפיית בדיקה" לא מתהפך. בחרנו ב-`dir="auto"` רגיל כי הוא היה בוחר LTR לפי "QA". הטיפול חל בדף (V3 ובדף הקלאסי), בתצוגה המקדימה באשף ובהודעת ההצלחה. במחרוזות כמו "מוכנים להתחיל עם …?" השם עטוף בתווי isolate. בכותרת לשונית בעברית שמתחילה באות לטינית נוסף RLM.

**נגישות (נמוך).**
- פס השירותים: רק עותק אחד הוא טקסט אמיתי. שלושת העותקים שסוגרים את הלולאה נוצרים ב-CSS (`data-t` ו-`::before`), כך שקוראי טקסט וגוגל רואים כל שירות פעם אחת. הפס כולו נשאר `aria-hidden`.
- קישור "דילוג לתוכן" הוא הרכיב הראשון שמקבל פוקוס, והוא מוביל ל-`main#page-content`. התווית מתורגמת לכל שפות הדף.

**לשון מעורבת (נמוך).** בתחום הזה הוחלפו: "לקוח/ה מגוגל" ← "ביקורת מגוגל", "לקוח/ה" (ממליץ בלי שם) ← "מלקוחות העסק", "אני חושש/ת…" ← "חוששים…?", "הרופא/ה" ← "הרופא או הרופאה", "אין לך טקסט?" ← "אין לכם טקסט?". נשארו מחוץ לתחום ולא שונו: `AuditLeadForm`/`auditLeads` ("מאשר/ת"), `refundPolicy`, `ReviewRequestsCard`, `LeadsTable`, `ReviewDraftsCard` ו-`lead.controller`.

**בדיקות:** `scripts/test-input-validation.ts` בודק:
- טלפונים תקינים ולא תקינים, כולל מקרי קצה.
- אימיילים, וקישורים לפי שדה.
- אורכים, כולל המקרים מה-QA.
- שהשרת דוחה ביצירה ובעריכה, ושדף ישן עדיין נשמר.
- שהעותקים זהים.
- את הכותרת, ושבשרת יש `<title>` ו-description לאדם ולבוט.
- את כללי הפרומפט, שער השאלות הנפוצות והבדיקה של אלפביתים מעורבים.

**לא אומת:** מול מודל אמיתי, כלומר שהפרומפטים החדשים מונעים בפועל המצאה וטעויות כתיב. מול Supabase אמיתי. האשף והדף צולמו עם API מדומה.
## חלק 152 — חיפוש וחיבור עסק באונבורדינג, אמון, ומסכים ריקים (QA 24.11)

תיקונים לממצאי ה-QA החיצוני מ-23 עד 24 בנובמבר, באזור חיפוש העסק ובחירתו (אונבורדינג "חיבור כרטיס", `/start`, בדיקת הכרטיס בדשבורד, `/audit`), טופס הסיסמה, טעינת העמודים המשפטיים ועמוד הכניסה, ותבניות המייל של Supabase.

- **אישור "זה העסק שלי" לפני חיבור** (גבוה, אמון): בחירת תוצאה כבר לא משלימה את שלבים 1 עד 2 מיד. קודם מופיע כרטיס תצוגה מקדימה (שם, כתובת, קישור לגוגל מפות), עם "זה העסק שלי" ו"זה לא העסק שלי, חזרה לחיפוש". בכרטיס כתוב שמוצג רק מידע ציבורי מגוגל מפות, ושניהול הכרטיס מחייב התחברות עם חשבון הגוגל שמנהל אותו. הרכיב המשותף הוא `client/src/components/BusinessSearch.tsx`, והוא משמש את `GuidedSetup` ואת `BusinessAuditCard`. ב-`/audit` הציבורי אין שלב אישור, כי זו בדיקה פתוחה של מידע ציבורי. שם הכפתור הוא "זה העסק שלי: פתחו חשבון וחברו אותו", והעסק שנבחר שם עובר להרשמה כמו קודם.
- **התאמה בין הכרטיס המחובר בגוגל לעסק שנבחר:** `GET /api/seo/gbp/stats` מחזיר `match` (`match` / `mismatch` / `unknown`, לפי place id, ושם כגיבוי, ב-`src/services/gbpPlaceMatch.ts`). כשאין התאמה, `GbpCard` מציג בחירה ברורה: הכרטיס המחובר הוא העסק שלי (`POST /api/seo/gbp/use-connected`. ה-place id נלקח מגוגל תחת ההתחברות של הלקוח, אף פעם לא מהבקשה), כרטיס אחר מאותו חשבון, או חיבור עם חשבון גוגל אחר.
- **הגבלת בחירות:** לכל חשבון יש עד 10 עסקים **שונים** ביום (`src/services/selectionGuard.ts`), בבדיקה בחשבון, בשמירת עסק וב-`PUT /journey/business`. בחירה חוזרת של אותו עסק לא נספרת. בזיכרון, כמו שאר ה-rate limits.
- **מצבי חיפוש** (`client/src/lib/businessSearch.ts`): התוצאות נמחקות בכל הקלדה, ויש הודעה ברורה כשאין תוצאות ("לא נמצאו עסקים בשם הזה", עם טיפים והמסלול "אין לי כרטיס עסק בגוגל מפות"). שגיאה מציגה "נסו שוב". לכל תוצאה מוצגת התאמת השם (תואם, תואם בחלקו, שם אחר). כשאף תוצאה לא תואמת, כתוב שאלה כנראה עסקים אחרים. האפשרות "העסק שלי לא ברשימה" מופיעה תמיד. הרשימה בתוך הדף ולא צפה מעליו, ולכן היא לא מכסה את הכפתור "אין לי כרטיס".
- **בדיקה של כרטיס דל:** ציון 5 מתוך 100 נכון לכרטיס כמעט ריק, שבו רק "פעיל" מקבל נקודות. עכשיו יש הסבר "למה הציון נמוך כל כך?" עם הנקודות שכל פרט מוסיף. אם חסרה קטגוריה, כתוב שבגללה אין השוואה. "בקרוב" הוסר מהתצוגה ללקוח. ערכת בקשת הביקורות פעילה, ולכן דירוג וביקורות מסומנים `now`, ושורת "אנחנו" שעדיין `soon` לא מוצגת. ההשוואה למתחרים מציגה גם את **שלושת העסקים המובילים בשמם**, עם דירוג ומספר ביקורות. השמות נלקחים מ-`displayName` בחיפוש הקיים, בלי עלות נוספת (ה-SKU כבר Enterprise), מוצגים בזמן אמת ולא נשמרים.
- **קלט:** בשדה החיפוש יש עד 100 תווים, עם הודעה. שדה ריק או קצר מקבל הודעה כשלוחצים Enter או "חיפוש" (ב-`/audit` נוסף כפתור). השרת דוחה טקסט מעל 200 תווים. בסיסמה, שדה ריק מקבל "נא להזין סיסמה" (`passwordError`: בהגדרות, בכניסה ובאיפוס).
- **עמודים ריקים בטעינה:** הסיבה הייתה שהעמודים המשפטיים נטענו ב-lazy, אחרי ה-bundle הראשי ובבקשה נוספת. לפני כן היה `#root` ריק, ו-CSS הגופנים חסם את הציור הראשון. עכשיו העמודים המשפטיים נמצאים ב-bundle הראשי (בערך 12kB gzip נוספו לו), ל-`index.html` נוסף מסך טעינה סטטי בתוך `#root` (בין `<!--boot-->` ל-`<!--/boot-->`), ו-CSS הגופנים כבר לא חוסם. `RouteFallback` הוא עכשיו מסך טעינה ממותג. עמוד הכניסה נטען מראש כשהעכבר או הפוקוס מגיעים לקישור `/login`, ובזמן פנוי של הדפדפן. בדפים של לקוחות (`og.controller`) מסך הטעינה מוסר (`stripBootShell`), ו-`injectSeoBody` עובד עם שני סוגי ה-root.
- **תבניות מייל (לביצוע אצל משה):** `docs/email-templates/` כולל אישור הרשמה, קישור כניסה, איפוס סיסמה והחלפת מייל, בעברית ומימין לשמאל. `README.md` שם מסביר איפה מדביקים ב-Supabase, מה שורות הנושא, למה `{{ .Token }}` לא בשימוש, ואיך להגדיר SMTP מ-`pagey.co.il` דרך Resend. בקוד ובמסמכים לא מוגדר SMTP מותאם למיילים של Auth.

**בדיקות:** `scripts/test-qa-onboarding.ts` (התאמת שם ומצבי חיפוש, התאמת כרטיס מחובר, הגבלת בחירות, ציון של כרטיס דל, אימות קלט, מסך טעינה סטטי). עודכנו `test-places` (field mask) ו-`test-recommendations` (אין "בקרוב").
**לא אומת:** מול Google ו-Supabase האמיתיים. הצילומים נעשו עם API ו-session מדומים. את מסך אי-ההתאמה של `GbpCard` ואת `use-connected` בדקתי רק בבדיקות ובקוד, בלי צילום ובלי חשבון גוגל אמיתי.
## חלק 151 — חיוב, קודי הנחה ומנוי: תיקונים אחרי בדיקת QA (23–24.11)

**מיגרציה:** `migrations/057_coupon_starts_at.sql` (עמודה `coupons.starts_at`, אפשר להריץ שוב). לפני המיגרציה הקוד לא נשבר: אין לאף קוד תאריך התחלה, ויצירת קוד *עם* תאריך התחלה בפאנל מחזירה "דורש את מיגרציה 057".

**1. קוד לא תקף אומר למה** (`checkCoupon` / `checkCouponRetry` ב-`coupon.service.ts`)
- כל סירוב מחזיר `reason` ומשפט אחד בעברית (`couponReasonMessage`): `not_found`, `expired` (כולל קוד שכובה בפאנל, עם התאריך), `not_started` (עם התאריך), `exhausted`, `already_used_by_you`, `wrong_plan` (עם `fits`: "הקוד הזה חל רק על המסלול החודשי/השנתי"), `not_for_this_product` (קוד של דפי נחיתה על המנוי, או להפך), ובנוסף `unavailable` (לפני 056 / מכירה סגורה), `check_failed`, `test_mode`.
- `POST /api/payments/validate-coupon` מחזיר `{ valid:false, error, reason, fits? }`. `POST /api/seo/subscription/start` מחזיר `{ code:'coupon', error, reason, fits? }`. רכישת דף (`/api/payments/start`) מחזירה גם `reason`.
- **הגנה מניחוש:** הבחנה בין הסיבות מגלה שקוד קיים, ולכן `validate-coupon` מוגבל בשלוש שכבות: 60 לשעה לכתובת IP (היה), 12 לדקה לכתובת IP, ו-30 לשעה **לחשבון** (`payment.routes.ts`). `not_found` לא אומר כלום על קודים אחרים.

**2. קוד של 100% = ₪1, ובמפורש** (החלטת מוצר)
- נשאר מינימום ₪1 (`MIN_CHARGE`): בלי חיוב אין אמצעי תשלום שמור להוראת הקבע, ו-SUMIT לא מקבל ₪0.
- `validate-coupon` מחזיר `minCharge: true` כשהמחיר נעצר ברצפה (`hitsMinCharge`). בדף התוכנית במקום "₪1" ריק: "₪1 בלבד לאימות אמצעי התשלום", הסבר למה, והכפתור "מעבר לאימות אמצעי התשלום · ₪1".
- בפאנל (הכנסות ← קופונים), כשקוד מוריד מסלול מסומן ל-₪1: "המינימום לחיוב הוא ₪1 (נדרש כדי לשמור אמצעי תשלום להוראת הקבע)". נוסף שדה "פעיל מ-" (`starts_at`), גם ב-`PATCH`.

**3. החלפת מסלול בודקת את הקוד מחדש** (`CouponField`, `lib/couponRecheck.ts`)
- במקום לנקות את ההנחה ולהשאיר את הקוד בתיבה: כשהרכישה משתנה (חודשי ↔ שנתי), הקוד נבדק מחדש לבד. אם הוא תקף גם שם, הוא נשאר מוחל. אם לא, מופיע "הקוד לא הוחל" עם הסיבה ("הקוד הזה חל רק על המסלול החודשי"), והמחיר הרגיל. חזרה למסלול המקורי מחילה אותו שוב. (זה מחליף את "החלפת חודשי/שנתי מנקה את הקוד" מחלק 148.)

**4. מצב חיוב אחד, ניסוח אחד בכל מקום**
- השרת גוזר מצב אחד (`src/services/seoBillingState.ts`, שדה `access` ב-`GET /api/seo/subscription`) מ-`seo_subscriptions` ומ-`user_products`: `none` · `grant` (גישה שניתנה ידנית, עם תאריך סיום או בלי) · `monthly` · `annual` · `canceled_until` · `past_due`. מנוי בתשלום גובר על גישה ידנית.
- הלקוח מנסח אותו במקום אחד (`client/src/lib/billingState.ts`: `billingCopy`, `includedPageCopy`), ומשתמשים בו: דף התוכנית (`SeoPlan`), כרטיס ההגדרות (`SeoSubscriptionCard`, בהגדרות של `Dashboard.tsx` וב-`SeoDashboardV2`), וחלון הפרסום של הדף הכלול (`LandingViewer`).
- נמחקו המשפטים הסותרים: "המוצר כבר פעיל בחשבון שלכם, ואין צורך במנוי", "אין כרגע חיוב חודשי לנהל… להצטרפות למנוי החודשי", ו"הדף כלול במנוי שלכם" למי שאין לו מנוי. לגישה ידנית: "גישה ניסיונית עד <תאריך>" ומה קורה אחריו (הקידום נעצר, הדף מוקפא, התוכן נשמר, לא נחייב בלי הצטרפות). אין לה כפתור ביטול, כי אין מה לבטל.
- **מנוי בתשלום (חודשי, שנתי, וגם בחיוב שנכשל) תמיד רואה "ביטול המנוי" בהגדרות**, עם כללי ה-14 יום של חלק 136 (התהליך הקיים, לא שונה).
- **לא השתנה:** מי שאין לו הרשאה למוצר לא רואה את הכרטיס בהגדרות (כמו קודם). המצב `none` מוצג בדף התוכנית.

**5. "פותחים תשלום…" איטי**
- מה השרת עושה לפני ההפניה (`startSubscription`): קריאת `user_products` וקריאת המנוי (עכשיו **במקביל**, היו ברצף), בדיקת הקוד (2 קריאות), ספירת השימוש (2), כתיבת המנוי (1), ואז קריאה אחת ל-SUMIT (`/billing/payments/beginredirect/`, יוצרת לקוח ודף תשלום). הקריאות למסד הן בדרך כלל פחות משנייה בסך הכול; 5–15 השניות הן כמעט בוודאות SUMIT. כל התחלה כותבת ללוג שורה `[SUBSCRIPTION] start timings (ms)` עם זמן כל שלב, כדי לאמת בייצור.
- הקריאה ל-SUMIT מוגבלת ל-20 שניות (`SUMIT_REDIRECT_TIMEOUT_MS`, 5–60 שניות). אחרי זה: 504 "מערכת התשלומים לא ענתה בזמן. לא בוצע שום חיוב. נסו שוב בעוד רגע.", השימוש בקוד מוחזר והקוד יורד מהמנוי שלא נפתח, כמו בכל כישלון פתיחה. משמעות התשלום לא השתנתה.
- בדפדפן: "מתחברים למערכת התשלומים המאובטחת…", אחרי 6 שניות "זה לוקח קצת יותר מהרגיל…", ואחרי 30 שניות אותה הודעת "נסו שוב".

**6–7. נגישות קטנה**
- "יש לכם קוד הנחה?" הוא עכשיו כפתור מסומן (מסגרת מקווקוות, אייקון, 44px), עדיין משני לכפתור התשלום. בזמן בדיקה הכפתור אומר "בודקים…".
- בבחירת חודשי/שנתי הרדיו מוסתר בתוך התווית, כך שכל הכרטיס (גם המילה "שנתי") בוחר. נקודה נראית מראה את הבחירה.

**בדיקות:** `scripts/test-qa-billing.ts`: כל קודי הסיבה ומשפט נפרד לכל אחד, `reason`/`fits` מ-`validate-coupon` ומ-`start`, מגבלה לחשבון, לוגיקת הבדיקה מחדש בהחלפת מסלול, גזירת המצב מכל שילוב שורות, ניסוח לכל מצב (כולל חלון הפרסום ובלי המשפטים הסותרים), הודעות ה-₪1 (דף, פאנל), טקסט ההתקדמות, ו-SUMIT איטי: 504, השימוש מוחזר, ניסיון חוזר עובד. `scripts/test-seo-coupons.ts` עודכן לצורה החדשה של הסירוב.

**לא אומת:** הזמנים מול SUMIT האמיתי (צריך לקרוא את שורת ה-timings בלוג של ייצור), ומיגרציה 057 מול Supabase האמיתי. הצילומים נעשו עם API מדומה.

## חלק 153 — שבירת שורות בכותרות בעברית

תיקון 01.12 ("בת [ירידת שורה] ים" בכותרת של לקוח). `client/src/lib/keepTogether.ts`: `groupWords()` מחלק כותרת ליחידות שלא נשברות: שמות מקומות של כמה מילים (בת ים, תל אביב, ראשון לציון..., גם עם תחילית "בבת ים"), ומילה קצרה של 1–2 אותיות שנצמדת למילה שאחריה (כדי שלא תישאר לבד בסוף שורה). בתוך יחידה המילים מחוברות ברווח בלתי שביר. בשימוש בכותרת הראשית (`Words`), בכותרות הסקשנים ובשורת המשנה בעיצוב V3. רשימת הערים מורחבת בקובץ. בדיקה: `scripts/test-keep-together.ts`.

## חלק 155 — כרטיסי היכרות בכניסה הראשונה לדשבורד, ושורת הסבר בכל אזור

בקשה מלקוחות אמיתיים: בעלי עסקים קטנים נכנסים לדשבורד ולא מבינים מה יש בו. הפתרון: מעט מילים, תמונה אחת גדולה, צעד אחד בכל פעם.

**1. כרטיסי היכרות** (`client/src/dashboard/intro/`)
- נפתחים לבד פעם אחת, בכניסה הראשונה לדשבורד, אחרי שהחשבון נטען (לא בזמן טעינה ולא כשהטעינה נכשלה). אפשר לפתוח שוב מ"איך זה עובד?" בתפריט, מעל "הגדרות וחיוב" (גם בתפריט הנפתח בטלפון).
- כל כרטיס: ציור אחד גדול (SVG בתוך הקוד, בלי תמונות חיצוניות), כותרת קצרה, משפט אחד, נקודות התקדמות ו"1 מתוך 5", ו"הבא" / "הקודם" / "דלגו". בכרטיס האחרון כפתור אחד, "בואו נתחיל".
- **חשבון עם קידום** (קידום בלבד, או קידום ודפים): 5 כרטיסים: הכרטיס שלכם בגוגל, אנחנו עובדים בשבילכם (פוסט בכל שבוע ותשובות מוכנות לביקורות), ביקורות חדשות (קישור ללקוחות), פניות מלקוחות (כאן וגם במייל), דף הנחיתה שלכם (לוחצים על הטקסט וכותבים).
- **חשבון דפים בלבד:** 2 כרטיסים בלבד: דף הנחיתה ופניות מלקוחות. אין שם שום דבר על גוגל.
- סוג החשבון נקבע כמו בתפריט (`accountKind`, לפי ההרשאה `seo_autopilot`). חשבון דפים שרכש אחר כך קידום יראה פעם אחת את כרטיסי הקידום.
- "בואו נתחיל": בחשבון עם קידום, אם ההגדרה פתוחה, הוא מחזיר למצב הגדרה והבית מציג את הצעד הבא (חלק 149). אחרת הוא מוביל לבית. בחשבון דפים בלבד: ל"הדפים שלי".
- **נגישות:** `role="dialog"` עם `aria-modal`, כותרת ומשפט מקושרים (`aria-labelledby`/`aria-describedby`), הפוקוס נשאר בתוך החלון וחוזר למקום שהיה בסגירה. Escape = "דלגו". חיצים: שמאלה = הבא, ימינה = הקודם (מימין לשמאל). בטלפון: החלקה ימינה = הבא, החלקה שמאלה = הקודם. כפתורים בגובה 58px. צבעי טקסט כהים על לבן. `prefers-reduced-motion` מבטל את כל התנועה. מספר הכרטיס מוקרא (`aria-live`). טבעת הפוקוס מופיעה ברגע שמשתמשים במקלדת.
- בטלפון החלון עולה מלמטה (גיליון), כך שהכפתורים קרובים לאגודל. במחשב הוא חלון במרכז המסך.

**2. שורת הסבר בראש אזור** (`AreaHint`)
- שורה אחת עם נורה וכפתור "הבנתי", בכניסה לאזור: ביקורות, פניות/לידים, תוכן/הדפים שלי, הכרטיס שלכם בגוגל/פרטי העסק, והדף והחיפושים שלכם (רק במוצר האוטומטי). לכל שם כפול יש הסבר אחד.
- מופיעה ב-3 הכניסות הראשונות לאזור, ו"הבנתי" מסתיר אותה לתמיד. היא לא מופיעה כשכרטיסי ההיכרות פתוחים.
- בטלפון "הבנתי" הוא כפתור X מרובע (44px). השם נשאר לקוראי מסך.

**3. איפה זה נשמר:** אין בשרת מקום להעדפות של משתמש (ב-`user_profiles` אין עמודת הגדרות). לכן זה נשמר בדפדפן, לכל חשבון: `pagey_intro:<email>`, עם מה שנראה ומה שנסגר. כל קריאה וכתיבה עטופות ב-try/catch. אם האחסון חסום, הכרטיסים לא נפתחים לבד (כדי שלא יופיעו בכל כניסה), ו"איך זה עובד?" עדיין עובד. אין מיגרציה. בדפדפן אחר או במכשיר אחר הכרטיסים יופיעו פעם אחת נוספת.

**הנוסחים** (`intro.ts`, `CARD_COPY`, `HINT_COPY`): רבים, בלי מונחים טכניים, בלי "AI". כותרת של 2–5 מילים, ומשפט של עד 12 מילים.

**בדיקות:** `scripts/test-intro-cards.ts`. נבדקים:
- אילו כרטיסים לכל סוג חשבון.
- מתי הכרטיסים נפתחים לבד: פעם אחת לכל סוג, ולא כשהאחסון חסום.
- שורות ההסבר: איזה אזור, ספירת הכניסות, וסגירה לתמיד.
- קריאה בטוחה של מה שנשמר (נתונים שבורים או לא מוכרים).
- תנועה בין הכרטיסים: גבולות, חיצים והחלקה מימין לשמאל.
- הנוסחים: אורך, רבים, בלי מונחים טכניים.

**נבדק רק עם API מדומה:** צילומים (Playwright), לקוח אמיתי, שרת מדומה, Supabase מזויף:
- כל הכרטיסים, בשני סוגי החשבון, ב-1440 וב-390.
- שורת ההסבר בביקורות ובלידים.
- הקישור בתפריט.
- מקלדת: חיצים, Tab נשאר בפנים, Escape.
- החלקה בטלפון.
- שמירה: לא חוזר אחרי טעינה מחדש, "איך זה עובד?" פותח שוב, "בואו נתחיל" מוביל לבית, ו"הבנתי" נשמר.

**לא אומת:** קורא מסך אמיתי (VoiceOver/NVDA), ולקוח אמיתי בטלפון אמיתי.
## חלק 156 — רוסית בדף הנחיתה, ובורר שפה אחד קומפקטי

**רוסית (`ru`, משמאל לימין) פעילה מקצה לקצה**, באותו מנגנון של חלק 142. ערבית נשארת כבויה. אין מיגרציה (054 כבר מקבלת `ru`), אין חיוב.

- **תצורה:** `enabled: true` ל-`ru` ב-`src/services/landingLanguages.ts` וב-`client/src/i18n/landingLanguages.ts`. מכאן הכול נגזר: `isTranslationLang`, הכתובות (`/p/<slug>/ru`, `<sub>.pagey.co.il/ru`, `/b/<sub>/ru`), `hreflang` (he, fr, en, ru, x-default), `canonical`, `<html lang="ru" dir="ltr">`, `og:locale` `ru_RU`, גוף ה-SEO (כותרות ברירת מחדל ברוסית ב-`seoRender.ts`), כותרת הטאב (`pageText.ts`), המעבר לפי שפת הדפדפן (`ru-RU` עובר ל-`/ru` פעם אחת, כמו צרפתית ואנגלית), "הוספת שפה" של בעל הדף, ותגית השפה בפניות ובמייל ("הפונה כתב/ה מהדף ברוסית").
- **התרגום** (`buildTranslationSystem`): דוגמאות והנחיות לכל שפה. ברוסית: תעתיק שמות כמו שדוברי רוסית בישראל כותבים (כהן → Коэн, לוי → Леви, יצחק → Ицхак, חיפה → Хайфа), "ד״ר משה כהן" → "Д-р Моше Коэн", ושם העסק לפי כלל חלק 147 ("מרפאת שיניים ד״ר כהן" → "Стоматологическая клиника «Д-р Коэн»"; שם באותיות לטיניות נשאר כמו שהוא), בנומינטיב ובלי הטיה. כתובות רחוב נשארות בעברית. פנייה ב-"вы", מירכאות «». שמות השפות (`spoken_languages`) ביחסת המקום, כי הדף כותב "Говорим на иврите, русском и английском".
- **מרפאה:** רשימה קצרה של ביטויים אסורים ברוסית (`lintForeignHealth`/`softenForeignHealth`): гарантия, безболезненно, без боли, лучший, №1, бесплатно, скидка, акция, чудо, революционный, 100%, идеальный, וסימני קריאה. גבולות מילה בקירילית עם `(?<!\p{L})` (ה-`\b` של JS מכיר רק אותיות לטיניות). הרשימה מופיעה גם בהנחיה למודל.
- **מילים קבועות** (`client/src/i18n/pageStrings.ts`): רשומה `RU` מלאה לכל מפתח (כפתורים, הטופס עם שגיאות והצלחה, קישור הדילוג, הביקורות עם צורות רבים נכונות: 1 отзыв / 3 отзыва / 5 отзывов, הודעת הוואטסאפ, שורת הקרדיט "Создано в Pagey"). **תנאי השימוש והצהרת הנגישות: תרגום קבוע ונאמן של התבנית העברית, לא של מודל.** שם העסק לא מוטה, ולכן כל משפט בנוי כך שהשם בנומינטיב ("Эту страницу ведёт N", "N считает…", "(N)").
- **גופן:** ל-Heebo, Assistant ו-Frank Ruhl Libre אין קירילית. `--head`/`--body` ב-V3 קיבלו גיבוי `"Rubik", system-ui, sans-serif` (Rubik כבר נטען ותומך בקירילית), כך שאותיות רוסיות לא נופלות לגופן הסריף של הדפדפן. עברית ולטינית לא השתנו.
- **אדמין:** "+ רוסית" ליד "+ צרפתית" / "+ אנגלית" (חלק 145).

**בורר השפה החדש** (`LangMenu` ב-`client/src/pages/landingV3/PageLanguages.tsx`, במקום שורת הקישורים): כפתור אחד בראש הדף, אייקון גלובוס (SVG) ושם השפה הנוכחית ("עברית", "Русский"; בטלפון קוד קצר: "עב", "RU"), שפותח תפריט קטן של השפות שפורסמו, כל אחת בשמה (עברית, Français, English, Русский), והנוכחית מסומנת. במסך רחב: חלון קטן מתחת לכפתור; בטלפון (עד 599px): גיליון מלמטה עם רקע מוכהה. סדר הפריטים בפונקציה טהורה `langMenuItems` (עברית ראשונה, אחר כך לפי סדר התצורה; בלי כפולים ובלי שפות כבויות).
- **נגישות:** `aria-haspopup="menu"`, `aria-expanded`, `aria-controls`; `role="menu"` ופריטים `menuitemradio` עם `aria-checked`. מקלדת: Enter/רווח/חץ למטה פותחים על השפה הנוכחית, חץ למעלה על האחרונה, חצים/Home/End זזים, Escape סוגר ומחזיר את המיקוד לכפתור, Tab סוגר. כל פריט הוא קישור אמיתי עם `href`, `hreflang` ו-`lang`, והשם עטוף ב-`<bdi dir>` (עברית בתוך דף משמאל לימין ולהפך). יעדים של 44 פיקסלים (52 בגיליון). לחיצה מחוץ לתפריט סוגרת.
- בעל הדף (מצב עריכה) רואה גם טיוטות, עם תגית "טיוטה".

**בדיקות:** `scripts/test-landing-languages.ts` הורחב: תצורת `ru` ומראה לקוח-שרת, ערבית כבויה, `/p/<slug>/ru` ו-`/b/<sub>/ru`, `hreflang` כולל `ru` (ובלי `ar`), מעבר לפי דפדפן רוסי (כולל YandexBot, עברית קודמת, בחירה קודמת), ההנחיה לרוסית, נימת בריאות ברוסית (כולל "улучшаем" שאינו "лучший"), גוף SEO ברוסית, מייל הליד, שלמות המילון (כל מפתח בעברית, צרפתית, אנגלית ורוסית, כל ערך לא ריק), צורות רבים, טקסט משפטי, ובדיקה טהורה לסדר התפריט.

**לא אומת:** איכות התרגום לרוסית מול המודל האמיתי (הצילומים עם תרגום כתוב ביד ו-API מדומה), השרת מול Supabase אמיתי, והגופן מול Google Fonts האמיתי (בצילומים הגופנים חסומים).

## חלק 154 — שיתוף גישה לחשבון (בקשה של לקוח)

בעלי חשבון יכולים לתת לעד 5 אנשים לנהל איתם את הקידום בגוגל ולערוך את דפי הנחיתה. החיוב, המנוי, אמצעי התשלום, קודי ההנחה, מחיקת החשבון, מחיקת דפים, פרסום דף, החיבור לגוגל (חיבור, ניתוק, בחירת כרטיס) ושיתוף הגישה עצמו נשארים אצל בעלי החשבון בלבד.

**מיגרציה:** `migrations/058_account_members.sql` (אפשר להריץ שוב). `account_members`: הזמנה אחת לכל שורה, `pending` ← `active` ← `revoked`. הטוקן נשמר רק כ-hash (SHA-256), בתוקף 7 ימים מ-`invited_at`, ונמחק כשמשתמשים בו או מסירים גישה. אינדקס ייחודי חלקי מאפשר רק הזמנה חיה אחת לכל זוג (בעלים, חבר), ו-trigger מגביל ל-5 שורות חיות. `account_audit`: מי עשה מה כשחבר עובד בחשבון של מישהו אחר. RLS מופעל ו-FORCE בשתי הטבלאות, בלי policies. לפני המיגרציה אף אחד לא חבר, למסך "שיתוף גישה" כתוב שהאפשרות עוד לא זמינה, ושום דבר אחר לא משתנה.

**השרת: החלטה אחת, במקום אחד** (`src/middleware/actingAccount.ts`)
- לכל בקשה יש **actor** (מי שמחובר) ו**account** (של מי הנתונים). `requireAuth` קורא ל-`resolveActingAccount`. בלי הכותרת `X-Pagey-Account`, החשבון הוא של המחובר. עם הכותרת (מייל של בעלים), הבקשה עוברת רק אם הנתיב ברשימת הנתיבים של חברים (`EDITOR_ROUTES`) **וגם** החברות פעילה ברגע הזה. אחרת 403 (`no_account_access`).
- אחרי ההחלטה `req.authEmail` הוא החשבון, ולכן כל controller שכבר עובד לפי `req.authEmail` (דפים, עסקים, כרטיס העסק, אוטומציה, פוסטים, ביקורות, כרטיס גוגל, הרשאות למוצר) עובד על הנתונים של הבעלים בלי שינוי. `req.actorEmail` שומר את האדם עצמו.
- **ברירת מחדל: חסום.** הרשימה כתובה כ-`METHOD /mount/path` בדיוק כמו ש-Express התאים, כך שנתיב חדש לא נכנס אליה בטעות. נתיבים של בעלים בלבד מקבלים גם `requireAccountOwner` מפורש: `/api/users/plan|credits|credits/purchase|me`, `/api/payments/start|validate-coupon`, `/api/seo/subscription*`, `/api/seo/gbp/oauth/start|disconnect|location|use-connected`, `/api/landing/:id/publish|included|renewal-opt-out`, `DELETE /api/landing/:id`, וכל `/api/team/members*`.
- **עורך הדף** לא שולח כותרת: `requireOwnPage` מוצא את בעלי הדף ובודק חברות פעילה (רק בנתיבי העריכה). `GET /api/landing/:slug` מחזיר `isOwner: true` ו-`accessRole: 'editor'` לחבר, ובעורך מופיע "רק בעלי החשבון יכולים לפרסם את הדף" במקום כפתור הפרסום. בדיקת המנהל (`requireAdmin`, והגיבוי ב-`requireOwnPage`) נעשית תמיד על האדם עצמו, כך שחבר של בעלים שהם מנהלים לא מקבל הרשאות מנהל.
- **יומן:** כל שינוי מוצלח (לא GET) של חבר בחשבון של מישהו אחר נרשם ב-`account_audit` (actor, account, הנתיב, ה-id), וגם הזמנה, אישור והסרה.
- הסרת גישה מיידית: אין cache, החברות נבדקת בכל בקשה. מחיקת חשבון של חבר מוחקת את החברויות שלו (`removeMemberships`). מחיקת חשבון של בעלים מוחקת את החברים שלו (FK cascade).

**מה חבר יכול** (`EDITOR_ROUTES`): רשימת הדפים והלידים של החשבון; עריכת דף (טקסט, קטגוריה, תמונות, לוגו, AI, שפות, תמונות מגוגל, "עדכון הדף לפי פרטי העסק"); כל מסכי הקידום (כרטיס העסק וסנכרון, אוטומציה, פוסטים, יומן פעילות, עריכת הכרטיס בגוגל ותמונות, ביקורות וטיוטות תשובה, בקשות ביקורת, תוכנית תוכן, סטטוס וסטטיסטיקה של גוגל). **מה לא:** כל השאר, ובמיוחד יצירת דף (גם מכרטיס העסק ודפי ביטויים), מחיקת דף או עסק או דף ביטוי, פרסום, חידוש, חיוב, קודי הנחה, חיבור או ניתוק גוגל, הזמנת אחרים.

**ה-API** (`src/routes/team.routes.ts`, אף אחד מהם לא נתיב של חברים): `GET/POST /api/team/members`, `DELETE /api/team/members/:id` (בעלים), `POST /api/team/invite/preview`, `POST /api/team/invite/accept`, `GET /api/team/accounts`. מייל ההזמנה (`src/services/teamInvite.mailer.ts`) נשלח דרך Resend, בעברית, עם קישור `/team/accept?token=...`. "שליחה מחדש" יוצרת טוקן חדש ומבטלת את הקודם.

**הלקוח:** הגדרות ← "שיתוף גישה" (`TeamAccessCard`): הזמנה לפי מייל, רשימה עם סטטוס (פעיל / ממתין לאישור / ההזמנה פגה), "שליחה מחדש" ו"הסרת גישה". `/team/accept` (`TeamAccept`): בלי חיבור יש "כניסה" ו"הרשמה", והטוקן נשמר בדפדפן עד שחוזרים. עם חיבור מוצג מי הזמין ומה מותר, ו"אישור ההזמנה". מייל אחר מקבל הסבר וכפתור "כניסה עם כתובת אחרת". בדשבורד, מי שיש לו גישה לחשבון נוסף רואה "החשבון שמוצג" (`AccountSwitcher`, `<select>` רגיל) עם "החשבון שלי" ו"<עסק> של <בעלים>". הבחירה נשמרת ב-localStorage (`lib/actingAccount.ts`), והכותרת נשלחת רק מתוך `/dashboard` ורק ל-`/api/landing/...` ו-`/api/seo/...`. בחשבון משותף אין קרדיטים, קנייה, מחיקה, חידוש, באנרים של חיוב, ובהגדרות יש רק הסבר וחזרה לחשבון שלי.

**כפתורים של בעלים בלבד מוסתרים לחברים** (`isMemberView()` ו-`OWNER_ONLY` ב-`lib/actingAccount.ts`), עם שורה קצרה במקומם במקום תשובת 403: חיבור, בחירה וניתוק של כרטיס גוגל (`GbpCard`, `ShortSetup`), בחירת העסק (`GuidedSetup`, `BusinessAuditCard`), יצירת דף ודפי חיפוש ופרסום הדף במסך "הדף והחיפושים שלכם" (שם גם לא מוצג מה המנוי כולל), קישורי "דף חדש", ובעורך הדף כפתור הפרסום. בדשבורד אין לחברים מחיקה, חידוש, קרדיטים, מנוי ושיתוף גישה.

**בדיקות:** `scripts/test-team-access.ts` מריץ את האפליקציה האמיתית מול DB בזיכרון: hash, תוקף ושימוש חד-פעמי של הטוקן; התאמת מייל (גם באותיות גדולות); pending ו-revoked בלי גישה (גם מיד אחרי הסרה); חבר חסום מחיוב, מחיקה, הזמנה, קודי הנחה, חיבור גוגל ומנהל; עריכת דף של הבעלים כן, של צד שלישי לא; פרסום ומחיקה לא; מגבלת 5; אי אפשר להזמין את עצמכם; ברירת מחדל חסום, שנבדקת על **כל** נתיב עם `requireAuth` שלא ברשימה; כל נתיב ברשימה באמת קיים; בלי מיגרציה 058 שום דבר לא נשבר; אילו קריאות בלקוח נושאות את הכותרת.
**לא אומת:** מול Supabase ו-Resend אמיתיים. הצילומים עם API ו-session מדומים. מסכי הקידום עצמם בתוך חשבון משותף לא צולמו (ה-API שלהם לא דומה בצילום), רק שהקריאות יוצאות עם הכותרת.

## חלק 157 — כרטיסי ההיכרות, גרסה 2: כרטיס לכל מסך, "אתם / אנחנו", וסיכום

המשך לחלק 155, לבקשת משה. הכרטיסים מכסים עכשיו את כל המסכים שבתפריט, ובכל כרטיס כתוב גם מה בעלי העסק עושים שם (פעולה אחת, עם שם הכפתור) וגם מה אנחנו עושים בשבילם לבד.

**איך בונים את החפיסה** (`client/src/dashboard/intro/cards.ts`, `deckCards`)
- הכרטיסים נגזרים מהתפריט המלא של החשבון (`navFor` ב-`areas.ts`), באותו סדר. "עוד" במסכים הישנים נפתח לשלושת המסכים שלו: הכרטיס שלכם בגוגל, תוכן, פניות. בסוף בא תמיד כרטיס "סיכום". לכל היותר 8 כרטיסים (`MAX_CARDS`). כרטיס של קבוצה עומד במקום של המסך הראשון שלה.
- **קידום, המוצר האוטומטי** (7): הבית, ביקורות, הדף והחיפושים, פרטי העסק, מה מתפרסם לבד, הגדרות ושיתוף גישה, סיכום. **עם דפי נחיתה** (8): נוסף "דפי הנחיתה שלכם", שמכסה דפים, לידים וקרדיטים.
- **קידום, המסכים הישנים** (8): הבית (הצעד הבא), ביקורות, התקדמות, הכרטיס שלכם בגוגל, תוכן ודפים, פניות, הגדרות, סיכום. **עם דפי נחיתה:** הדפים והקרדיטים נכנסים ל"תוכן ודפים", והלידים ל"פניות", כך שגם כאן יש 8.
- **דפים בלבד** (4): דפי הנחיתה (עם הקרדיטים), לידים, הגדרות, סיכום. אין שם שום דבר על גוגל.
- **חבר צוות בחשבון של מישהו אחר (חלק 154):** אין כרטיס קרדיטים, וכרטיס ההגדרות מסביר שחיוב, מחיקה ושיתוף גישה נשארים אצל בעלי החשבון.
- **איזו גרסה של המוצר:** כל עוד ההגדרה פתוחה, בתפריט מופיע רק "בית". לכן מסכי הקידום מדווחים איזו גרסה יש לחשבון (`bridge.onProduct`: אוטומטי או ישן). הכרטיסים נבנים מהתפריט המלא של הגרסה הזאת, ולא נפתחים לבד לפני שהדיווח הגיע. בחשבון עם שני המוצרים, אם הכניסה הראשונה היא למסך של הדפים, הכרטיסים ייפתחו בכניסה הראשונה למסך קידום. אחרי שהחפיסה נפתחה הכרטיסים לא משתנים, גם אם התפריט משתנה מאחוריהם.

**כרטיס**
- ציור, כותרת ומשפט אחד, כמו קודם.
- "אתם" (רקע חום-זהוב) ו"אנחנו" (רקע ירוק): שתי שורות קצרות, עד 8 מילים כל אחת.
- "לפתיחת המסך": קישור קטן שסוגר את הכרטיסים ופותח את המסך.
- ציורים חדשים: צעדים, מתגים, ערימת דפים, צוות, וגרף התקדמות. הגרף עולה משמאל לימין, כמו כל גרף, גם בעברית.

**כרטיס הסיכום**
- "מה אתם עושים: 3 דברים" (ממוספרים) מול "מה אנחנו עושים: כל השאר" (עם וי), ובסוף "בואו נתחיל".
- במוצר האוטומטי:
  - אתם: מאשרים את פרטי העסק פעם אחת, שולחים ללקוחות קישור לביקורת, וחוזרים מהר לכל פנייה.
  - אנחנו: פוסט בכל שבוע, תשובות לביקורות, כרטיס גוגל מעודכן ומחובר לדף, וסיכום חודשי במייל.

**כולם רואים את החדש פעם אחת:** `INTRO_VERSION = 2`, ונשמר כ-`v` ב-`pagey_intro:<email>`. חפיסה שנראתה בגרסה קודמת (או בלי גרסה, כמו בחלק 155) לא נחשבת, ולכן גם מי שראה את הכרטיסים הישנים יראה את החדשים פעם אחת. שורות ההסבר לא קשורות לגרסה: מה שנסגר נשאר סגור.

**בדיקות:** `scripts/test-intro-cards.ts` נכתב מחדש. נבדקים:
- לכל סוג חשבון (קידום, דפים, שניהם), בשתי הגרסאות ובחשבון של חבר צוות: לכל מסך בתפריט יש כרטיס, הכרטיסים בסדר התפריט, ואין יותר מ-8.
- הסיכום אחרון, יש רק אחד, ואף כרטיס לא מופיע פעמיים.
- כל כרטיס מכסה רק מסכים שבתפריט, ו"לפתיחת המסך" פותח אחד מהם.
- רשימות מדויקות לכל חשבון.
- אורכים: כותרת של 2–5 מילים, משפט של עד 12, "אתם" ו"אנחנו" עד 8 כל אחד.
- הפעולה נותנת את שם הכפתור במירכאות.
- בסיכום יש בדיוק 3 דברים שאתם עושים.
- בלי AI ובלי מונחים טכניים, בגוף שני רבים.
- גרסה 1 נפתחת פעם אחת בגרסה 2, ושורות ההסבר נשמרות.

**נבדק רק עם API מדומה:** צילומים של כל כרטיס בכל החפיסות (אוטומטי, אוטומטי עם דפים, ישן, דפים בלבד), ב-1440 וב-390. נבדקו גם:
- משתמש מגרסה 1 רואה את החפיסה החדשה פעם אחת, ולא שוב אחרי טעינה.
- "לפתיחת המסך" סוגר ופותח את הביקורות.
- שורת הסבר שנסגרה בגרסה 1 נשארת סגורה.

**לא אומת:** הסיכום החודשי במייל כבוי כברירת מחדל (`MONTHLY_DIGEST_ENABLED`). הכרטיס מבטיח אותו, כמו שמסך ההגדרה הקצרה כבר מבטיח. צריך לוודא שהוא דלוק בייצור. לא נבדק גם עם קורא מסך אמיתי.

## חלק 158 — עיצוב מחדש, שלב 1: Pagey כעוזר AI (דפי השיווק)

בענף `redesign/pagey-assistant` (ענף ארוך-טווח, ממנו עולה אתר תצוגה). המפרט המלא ומה נעשה: `docs/redesign-pagey-assistant.md`.

**המהות, מוצגת בדף הבית:** "Pagey הוא עוזר AI שעוזר לעסקים קטנים לנצל את ה-AI כדי לקדם את העסק: ביעילות, במהירות, בקלות ובמחיר טוב." שתי יכולות: **Pagey** (דף נחיתה לעסק) ו-**Pagey SEO · קידום בגוגל** (שכולל גם דף נחיתה). ליד "SEO" תמיד כתוב "קידום בגוגל". Pagey מדבר בגוף ראשון כשהוא מתאר מה הוא עושה ("אני בונה", "אני מפרסם בשבילכם").

**הדמות:** `LandoBot` קיבל שלושה מצבים חדשים באותו סגנון: `waving` (שלום), `pointing` (מצביע על פעולה), `working` (עובד בשבילכם, עם מחשב נייד וגלגל שיניים). `badge="seo"` מוסיף זכוכית מגדלת: אותה דמות כ-Pagey SEO. כל אנימציה כבויה ב-`prefers-reduced-motion`, ולכל מצב `aria-label` משלו (`label=""` = קישוטי).

**הדפים:**
- `/` — דף בית חדש וקצר (`Home.tsx`): פתיח עם Pagey מנופף, שני כרטיסי שירות שווים (מה מקבלים, למי מתאים, מחיר מ-`PRICING`), איך זה עובד, מה אני עושה ומה אתם עושים, הוגן ושקוף + דירוגי לקוחות (רק מ-3 מאושרים), 5 שאלות, וסיום. בלי framer-motion, ולכן הוא יצא מהחבילה הראשית.
- `/pages` — התוכן של דף הבית הקודם (`MarketingLanding.tsx`), בקול החדש ועם הדמות. מחירים, שאלות ואירועי מדידה לא השתנו. נוספה שורה ש-Pagey SEO כולל דף, עם קישור.
- `/seo` — רענון: הדמות "עובדת בשבילכם", רצועה חדשה "וגם דף נחיתה לעסק, כלול במנוי", המחירים נלקחים עכשיו מ-`PRICING` (היו מוקלדים בקובץ).
- כותרת עליונה ותחתית משותפות לשלושתם (`components/marketing/SiteChrome.tsx`): דף לעסק, קידום בגוגל, בדיקה חינמית, כניסה.

**קישורים ישנים:** `/#pricing` ו-`/#examples` עוברים ל-`/pages#…`, ו-`/#google` ל-`/seo`. בשרת: `/pages` מוכר (200), עם כותרת, תיאור, OG ו-canonical משלו (`spaMeta.ts`), ונוסף למפת האתר. הכותרות של `/` ב-`index.html` וב-`spaMeta.ts` הן של דף הבית החדש.

**בדיקות:** `test-spa-meta.ts` בודק את `/pages` ואת כותרת דף הבית; `test-pricing-sync.ts` סורק גם את `Home.tsx` ו-`SeoLanding.tsx`.

**נבדק רק עם API מדומה:** צילומי מסך מלאים של `/`, `/pages`, `/seo` ב-1440 וב-390, ודף של 9 מצבי הדמות. בלי גלילה אופקית ב-390.

**לא אומת:** בדף הבית "שולח סיכום חודשי במייל" — כמו בחלק 157, צריך לוודא ש-`MONTHLY_DIGEST_ENABLED` דלוק בייצור. לא נבדק עם קורא מסך אמיתי. שלב 2 (הדשבורד) עוד לא נעשה.

## חלק 159 — עיצוב מחדש, שלב 2: Pagey בדשבורד

בענף `redesign/pagey-assistant`. הפירוט המלא: `docs/redesign-pagey-assistant.md` (שלב 2). אותו קול ואותם כללי יושר כמו בשלב 1: Pagey מדבר בגוף ראשון, ורק על מה שיש בנתונים שהדשבורד כבר טוען. בלי AI חי.

**המותג במסגרת:** בחשבון עם קידום כתוב "Pagey SEO · קידום בגוגל", והראש של הדמות עם זכוכית מגדלת (`LandoMark badge="seo"`). בחשבון דפים בלבד: "Pagey". בטלפון רק "Pagey SEO" (הפס כבר כותב "קידום בגוגל").

**"פתק מ-Pagey"** (`client/src/dashboard/pagey/note.ts`, `PageyNote.tsx`), בראש הבית:
- **מה עשיתי בשבוע האחרון:** עד 3 שורות, רק מרשומות של 7 הימים האחרונים ביומן הפעולות (פוסטים שפורסמו, תשובות לביקורות, טיוטות, עדכון הכרטיס, תמונות, דף חדש). רשומה ישנה, תאריך עתידי או שבור, או סוג לא מוכר: לא נאמר. יומן שלא נטען: "לא הצלחתי לטעון", בלי שום טענה.
- **דבר אחד שנשאר לכם,** לפי הדחיפות: חיבור מחדש לגוגל, הפעלה מחדש של הפרסום, אישור תשובות, אישור פוסט, פנייה חדשה, קישור לביקורת (אם לא נשלח החודש). בדפים בלבד: ליד חדש, או פרסום הטיוטה.
- **מצבים:** חדש (מנופף), משהו מחכה (מצביע), נעשתה עבודה (שמח), שבוע שקט (עובד), בהפסקה (שואל), שגיאה (שואל). בזמן טעינה או כשהפרטים לא נטענו אין פתק.
- **חבר צוות (חלק 154):** אף פעם לא מקבל פעולה של בעלים (חיבור לגוגל, יצירה או פרסום של דף). הפתק אומר שבעלי החשבון עושים את זה, בלי כפתור.
- "הסתרה עד השבוע הבא" (X): עד יום ראשון הבא, לכל חשבון (`pagey_note:<email>`, עטוף ב-try/catch).
- איפה: הבית של הקידום (המוצר האוטומטי, לפני האישור ואחריו), ו"הדפים שלי" בחשבון דפים בלבד. חשבון בלי דפים מקבל את המסך הריק במקום.

**כרטיסי ההיכרות:** הכרטיס הראשון בכל חפיסה הוא Pagey שאומר שלום ("היי, אני Pagey" ומשפט בגוף ראשון), עם אותן שורות "אתם / אנחנו". Pagey מחליף את הציור ב"פרטי העסק" (מצביע) וב"מה מתפרסם לבד" (עובד). `INTRO_VERSION = 3`: כולם רואים פעם אחת, ושורות הסבר שנסגרו נשארות סגורות.

**שורות ההסבר:** Pagey קטן ובועת דיבור.

**מסכים ריקים** (`PageyEmpty`: דמות, משפט, פעולה אחת): ביקורות, פניות/לידים, מה עשינו בשבילכם, הדפים שלכם, רשימת הדפים. **טעינה ושגיאה** (`PageyStatus`): הטעינה הראשונה של הדשבורד ותיבת "לא הצלחתי לטעון".

**נגישות:** כל דמות בדשבורד קישוטית (`aria-hidden`), הטקסט נושא את המשמעות. גדלים קבועים, בלי כיסוי תוכן, תנועה כבויה ב-`prefers-reduced-motion`, כפתורים של 44px לפחות. בלי תלויות חדשות, בלי מיגרציה, בלי שינוי בתשלומים או בהרשאות.

**בדיקות:** `scripts/test-pagey-note.ts` (חדש): כל מצב בשני המוצרים, סדר הדחיפות, חבר צוות, שבוע מיום ראשון, ובעיקר שאין טענה בלי רשומה. `scripts/test-intro-cards.ts`: כרטיס השלום, מצבי הדמות, גרסה 3.

**נבדק רק עם API מדומה:** צילומים ב-1440 וב-390 של הפתק (קידום: עבודה שנעשתה, משהו מחכה, בהפסקה, חדש; דפים: באוויר, ליד חדש, טיוטה), כרטיס ראשון בשתי החפיסות, שורות הסבר, ומסכים ריקים. בלי גלילה אופקית.

**החלטות מוצר (2.12):**
- כשהפתק מוצג, "מה מחכה לכם" לא חוזר על מה שהפתק כבר אומר (גם לא "אין שום דבר שמחכה לכם"). כשהפתק מוסתר, הכרטיס חוזר במלואו.
- כשבעלי העסק כיבו גם פוסטים וגם תשובות, הבאנר בבית אומר "Pagey בהפסקה: לא מתפרסם כלום עד שתפעילו מחדש", באותו עיצוב.
- גם הבית של הקידום הישן (בלי המוצר האוטומטי) מקבל פתק: בלי "מה עשיתי" (אין שם יומן פעולות), רק הדבר האחד שנשאר.

**לא אומת:** מול השרת האמיתי, וקורא מסך אמיתי.

## חלק 160 — עורך הדף בטלפון: "שמור שינויים" תמיד על המסך

**הבאג:** בעורך של דף הנחיתה (`LandingViewer.tsx`, הסרגל התחתון), בטלפון במצב עריכה הסרגל גלש, ו"שמור שינויים" נדחק אל מחוץ למסך (ב-390 הוא היה ב-‎-319px עד ‎-198px). אי אפשר היה לשמור.

**התיקון (מתחת ל-`sm`, כלומר טלפון):**
- בסרגל שלושה כפתורים בלבד: "ביטול", "עוד", ו"שמור שינויים" — הראשי, ירוק, ממלא את כל הרוחב שנשאר.
- "עוד" פותח גיליון תחתון ("עוד כלים"): כתיבה מחדש לכותרת, כתיבה מחדש של כל הדף (לא בתצוגה בשפה אחרת, כמו קודם), ולאזור אישי. Escape, X או לחיצה על הרקע סוגרים, והפוקוס חוזר ל"עוד". הגיליון נסגר כשיוצאים ממצב עריכה.
- מצב השמירה מופיע בתוך הכפתור ("שומר...", "✓ נשמר", "לא נשמר. שוב"), ויש גם הודעה לקורא מסך (`role="status"`).
- כל הכפתורים 44px לפחות, וריווח תחתון לפי `safe-area-inset-bottom` (אייפון).
- "עדכון לפי פרטי העסק" נשאר עם הכלים העגולים למעלה (חלק 146), כמו קודם.

**מחשב (`sm` ומעלה):** הסרגל כמו קודם; הכפתורים "לאזור אישי", "ביטול עריכה" ו"שמור שינויים" קיבלו גובה 44px.

**נבדק עם API מדומה:** 320, 360, 390, 430 ו-1440. בכל רוחב "שמור שינויים" כולו על המסך, אף כפתור לא בחוץ, בלי גלילה אופקית. צילומים של הסרגל ושל הגיליון.

**לא אומת:** במכשיר אמיתי ועם קורא מסך אמיתי.

## חלק 164 — עונים על ביקורות ישנות

עסק שהצטרף ל-Pagey SEO מקבל באזור הביקורות כרטיס "עונים על ביקורות ישנות", רק כשיש ביקורות שלא נענו מעבר לחלון הרגיל (7 ימים) ועד 12 חודשים אחורה. הכרטיס מראה כמה יש, ובלחיצה אחת מכין טיוטה לכל ביקורת שעוד לא טיפלנו בה. שום דבר לא עולה לגוגל בלי אישור.

- **הטיוטות:** ביקורת עם טקסט מקבלת תשובה אישית מהמודל (`CATCHUP_SYSTEM`, בשפת הביקורת), שעוברת את `cleanReply`; אם המודל נכשל, משפט שלנו. ביקורת של כוכבים בלבד (4-5) מקבלת תודה קצרה ומגוונת שלנו, בלי "מילים" ו"כתיבה". עד 30 טיוטות בלחיצה; הכרטיס נשאר עם היתר.
- **האישור:** ברשימה הקיימת (`ReviewDraftsCard`). טיוטת השלמה מקבלת "אישור" (במקום "פרסום"), אפשר לערוך ולדלג. "אישור כל התשובות החיוביות" מאשר רק 4-5 כוכבים בעברית או כוכבים בלבד (`bulk_ok`, נבדק גם בשרת). 1-3 כוכבים ושפה אחרת: רק אחת-אחת.
- **הפרסום ההדרגתי:** תשובה מאושרת נכנסת לתור (`status = 'queued'`). סריקה כל שעה מפרסמת עד 2 בכל פעם ועד 5 ביום לחשבון, תקרה אחת משותפת עם התודות האוטומטיות (`publishedByUsToday`), ולא בזמני שקט (`quietNow`: לילה, שבת, חג). כמו מסלול התשובות האוטומטי: רק עם `AUTOPILOT_ENABLED` ולחשבון משלם. ברשימה: "X ממתינות לפרסום, יעלו בהדרגה".
- **פעם אחת לכל ביקורת:** המפתח `(owner_email, review_id)` נתפס לפני הכול, אז הרצה חוזרת מגיעה רק לביקורות שלא טופלו. ריצה אחת לחשבון בכל רגע. לא נשמר טקסט של ביקורת.
- **שרת:** `src/services/reviewCatchup.service.ts`; `GET/POST /api/seo/review-catchup`, `POST /api/seo/review-drafts/:id/approve`, `POST /api/seo/review-drafts/approve-positive`. `listReviewsPaged` קורא כמה עמודים מגוגל (עד שנה אחורה).
- **מיגרציה 060** (`migrations/060_review_catchup.sql`): שלוש עמודות ב-`review_reply_drafts` (`catchup`, `bulk_ok`, `queued_at`) והסטטוס `queued`. בלי טבלה חדשה. הקוד עובד גם לפניה: הכרטיס פשוט לא מופיע.

**בדיקות:** `scripts/test-review-catchup.ts` (חדש). **נבדק רק עם API מדומה:** צילומים ב-390 וב-1440 של הכרטיס ושל רשימת האישור. **לא אומת:** מול גוגל אמיתי (הגישה ל-API עוד לא אושרה) ומול המודל האמיתי.

## חלק 163 — דף הנחיתה: רגוע וברור יותר

המשוב: "הדף נראה יפה אבל קצת עמוס ולא ברור". השינוי בתבנית (עיצוב V3, כל הדפים, כולל תבנית הבריאות), בלי לגעת בתוכן של אף דף ובלי מיגרציה.

- **הפתיחה:** מה + איפה + דרך אחת לפנות. ירדו המדבקה העגולה המסתובבת והפס הנע של השירותים (חזר על רשימת השירותים). שורת "איפה" קטנה עם סיכה (אזורי השירות או העיר מהכתובת) רק כשהכותרת והשורה שמתחתיה לא אומרות את זה כבר. מספר הטלפון ליד הכפתור רק כשהוא דרך שנייה (כשהכפתור עצמו מחייג, זה היה אותו דבר פעמיים), עם אייקון טלפון. כותרת קטנה יותר בטלפון: 2–3 שורות במקום 4–5.
- **בטלפון הכפתור בפס העליון יורד** כשיש כפתור צף (`ctaHref !== '#'`, אותו תנאי של `showFab`). במחשב הוא נשאר.
- **שירותים:** בלי מספור לכל שורה (לסעיף כבר יש מספר). בטלפון חץ שקט במקום "שאלו על זה בוואטסאפ" בכל שורה; כל השורה נשארת הקישור, כמו קודם. במחשב המילים מופיעות במעבר עכבר, כמו קודם.
- **רשימות ארוכות מתקפלות:** יותר מ-6 שירותים או שאלות: 5 מוצגים וכפתור "הצג עוד N" / "הצג פחות" (בכל שפות הדף). עד 6: הכל מוצג. במצב עריכה הכל פתוח תמיד. החוקים ב-`client/src/lib/pageCalm.ts`.
- **בריאות:** "התקשרו" על תמונה הוא כפתור מתאר, לא תאום של "קבעו תור".
- **קצב:** ריווח אחיד יותר בין הסעיפים בטלפון (גלריה והמלצות עברו ל-56px כמו השאר); הכפתורים "מצלצלים" 3 פעמים ונחים (הכפתור הצף שומר על הדופק שלו).
- **הכפתור הצף** מראה מה הוא עושה: טלפון לשיחה, מעטפה למייל, חץ קישור רק לקישור (בדף טלפון הופיע חץ קישור).

נשאר כמו שהיה: `keepTogether` / `groupWords`, בורר השפות, מצב עריכה (`?edit=1`), הסתרת סעיפים (`hidden_sections`, `hiddenByDefaultFor`), שורת המספרים (שנים, לקוחות), הטופס, הבלוק הסוגר.

**בדיקות:** `scripts/test-page-calm.ts` (חדש). **נבדק רק עם API מדומה:** צילומים ב-390 וב-1366 של דף עשיר, דף דל ודף מרפאה, לפני ואחרי; לחיצה על "הצג עוד"; בלי גלילה אופקית. **לא אומת:** מצב עריכה מול שרת אמיתי, ודף בשפה משמאל לימין.
## חלק 162 — שאריות מבדיקת האבטחה: גישה לגוגל אחרי סיום מנוי, הפרדת מפתחות, שקט בחגים

בענף `fix/security-leftovers`. נוגע באבטחה ובהרשאות, ולכן ממתין לאישור של משה לפני מיזוג.

**1. כשהקידום נגמר, גם הגישה לגוגל נגמרת** (`src/services/gbpEntitlementEnd.service.ts`). אחרי כל ריצה של סריקת המנויים (כל 6 שעות) עוברים על כל חיבורי הגוגל השמורים. חשבון שהמוצר שלו הסתיים סופית (מנוי שבוטל ותקופתו נגמרה, past_due אחרי 7 ימי החסד, מענק ידני/בטא שבוטל או שנגמר לפני יותר מ-7 ימים): מבטלים את ה-refresh token אצל גוגל (`oauth2.googleapis.com/revoke`), מוחקים את העותק המוצפן אצלנו בכל מקרה (גם כשגוגל לא עונה), ומנקים את ההסכמה לפרסום אוטומטי (אם יחזרו, יאשרו מחדש). פרטי העסק, הפוסטים, הדפים, היומן והגדרות האוטומציה נשמרים. לא נוגעים ב: מנוי פעיל, ימי חסד, בטא פעילה (גם בלי תאריך סיום), חשבון שמעולם לא היה לו המוצר, או checkout שלא שולם. שתי הטבלאות (user_products ו-seo_subscriptions) צריכות להסכים שזה נגמר. קריאה שנכשלה מבטלת את כל הסבב (אף פעם לא "אין שורה ולכן מבטלים"). כל ביטול נרשם בלוג (`[GBP] Google access ended`, בלי הטוקן). מחיקת חשבון משתמשת באותו קוד, ומבטלת עכשיו גם כשמתג החיבור לגוגל כבוי.

**2. מפתח נפרד לחתימת ה-state של OAuth** (`src/config/gbp.ts`). עד עכשיו ה-state נחתם ב-HMAC של אותו מפתח שמצפין את הטוקנים. עכשיו יש מפתח חתימה משלו: HKDF-SHA256 מ-`OAUTH_STATE_SECRET`, ואם הוא לא הוגדר (או קצר מ-32 תווים), HKDF מ-`GBP_TOKEN_ENCRYPTION_KEY` עם תווית אחרת. מפתח ה-service role של Supabase לא משמש כאן בכלל. ההצפנה של הטוקנים לא השתנתה, כך שכל החיבורים הקיימים ממשיכים לעבוד. בדף הגדרות הגוגל באדמין מופיעה אזהרה (לא חסימה) כל עוד `OAUTH_STATE_SECRET` לא הוגדר. התקינה היחידה ברגע הפריסה: מי שבאמצע חיבור לגוגל (חלון של 10 דקות) יצטרך להתחיל שוב.

**3. שקט בחגים** (`holidayQuietNow` ב-`src/services/israeliHolidays.ts`, נקרא מ-`quietNow`). פוסטים ותשובות אוטומטיים כבר לא יוצאים בשבת ובלילה. עכשיו גם ביום טוב: ראש השנה (שני הימים), יום כיפור, סוכות א', שמיני עצרת/שמחת תורה, פסח א', שביעי של פסח ושבועות. החג עצמו שקט עד 21:00, וערב החג מ-16:00. יום העצמאות וחול המועד לא. הטבלה מכסה 2026-2028; אחרי זה חלים רק כללי השבת והלילה עד שהטבלה תורחב. "מתי זה יתפרסם" שמוצג ללקוח מדלג גם על החג.

**משתני סביבה למשה (Coolify):**
- `OAUTH_STATE_SECRET` — מומלץ. ערך אקראי של לפחות 32 תווים, למשל הפלט של `openssl rand -hex 32`. בלעדיו הכול עובד עם מפתח נגזר.
- לא לשנות את `GBP_TOKEN_ENCRYPTION_KEY`: שינוי שלו מנתק את כל החיבורים הקיימים.

**בדיקות:** `scripts/test-security-leftovers.ts` (חדש): החלטת הביטול לכל מצב (כולל חסד, בטא, יום חידוש, טבלאות שלא מסונכרנות), מחיקה מקומית כשהביטול נכשל, חוסר תלות בריצה חוזרת, סבב שלא מבטל כלום כשקריאה נכשלת; שהמפתחות שונים זה מזה ומה-service role, ושטוקן שהוצפן קודם עדיין נפתח; חגים כולל ערב החג. `scripts/test-gbp-controller.ts` עודכן לחתום עם מפתח ה-state.
## חלק 161 — משפך שיווק והתראות על תקלות אצל לקוחות

בענף `feat/funnel-and-alerts`. מיגרציה חדשה: `migrations/059_signup_source.sql` (אפשר להריץ שוב; הקוד עובד גם לפניה).

**משפך שיווק** (ניהול ← "משפך", בראש הלשונית; `GET /api/admin/marketing-funnel`, מאחורי שער הניהול הקיים). 8 השבועות האחרונים, 6 שלבים עם מספר ואחוז המרה מהשלב הקודם:
התחילו בדיקה חינמית ← סיימו בדיקה ← נרשמו ← חיברו עסק בגוגל ← שילמו (קידום בגוגל או דף) ← עדיין פעילים אחרי 30 יום.
- מקורות (בלי טבלאות חדשות): `journey_events` (audit_started/audit_completed, לפי מזהה אנונימי), `user_profiles`, `gbp_connections`, `payments` ששולמו, `seo_subscriptions` + חיובי `charge_ok`, `seo_manual_premium`, `user_products`, ודפים באוויר ב-`landing_pages`.
- הבדיקות נספרות לפי שבוע הבדיקה; שאר השלבים לפי שבוע ההרשמה (קוהורט). "פעילים אחרי 30 יום" נמדד רק מול מי ששילם לפני 30 יום ויותר. אחוז מעל 100% (למשל יותר נרשמים מבדיקות) לא מוצג.
- טבלאות לפי שבוע ולפי מקור, ו-20 הנרשמים האחרונים: מייל מוסתר חלקית (`mo***@gmail.com`), מקור, והשלב הרחוק שהגיעו אליו.
- **מקור ההרשמה (first touch):** `client/src/lib/firstTouch.ts` שומר בדפדפן, בביקור הראשון, את `utm_source` (למשל `prospect`, `whatsapp`), או `referral` לקישור `?ref=`, או האתר שהפנה, או `direct`. נשלח פעם אחת עם `POST /api/users/auth` ונשמר ב-`user_profiles.signup_source` רק אם ריק ורק לחשבון בן פחות מיומיים. לפני המיגרציה, ולחשבונות ישנים: מהמסע (`seo_journey`), אחרת "לא ידוע". כינויים מאוחדים (`wa` → whatsapp, `l.facebook.com` → facebook).

**התראות על תקלות** (מודול אחד: `src/services/alerts.ts` → `reportFailure`). מייל בעברית פשוטה ל-`ADMIN_ALERT_EMAIL` (Resend): מה קרה, איזה לקוח, פרטים, מה לעשות, וקישור ל-`/admin`. לכל היותר אחד לכל (לקוח, סוג) ב-24 שעות: בזיכרון ובטבלה `admin_alerts` (כך שגם הפעלה מחדש לא שולחת שוב). מחובר ליד הלוגים הקיימים של `ALERT`:
- פוסט שבועי שנכשל סופית (`gbpPosts.service.ts`); תשובה לביקורת שלא פורסמה (פרסום ידני ב-`reviewAlerts.service.ts`, אוטומטי ב-`autoReplies.service.ts`, בלי מכסת 429).
- חיבור לגוגל שנותק / invalid_grant (`gbpStore.markNeedsReconnect`, רק במעבר מפעיל למנותק).
- תשלום: אימות שנכשל או ערך שלא ניתן (`payment.controller.ts`), חיוב חודשי שנכשל או נמוך מהמחיר, תשלום מלקוח SUMIT אחר, חיוב שלא מתאים לאף מנוי, הוראת קבע שלא נוצרה/נשמרה/נעצרה. **לוגיקת התשלום לא השתנתה**, רק נוספה קריאה ליד הלוג.
- פרסום דף שנכשל (`publishPageWithCredit`, `publishIncludedPage`).
- קפיצה בשגיאות שרת: 10 שגיאות 500 ב-10 דקות (`app.ts` → `noteServerError`).
- דלוק כברירת מחדל (צריך `RESEND_API_KEY`); `CUSTOMER_ALERTS=off` מכבה את המייל בלבד. לא תלוי ב-`ALERTS_ENABLED`, שממשיך לשלוט ב-`notifyOwner` הישן.
- לשונית ניהול חדשה "התראות" (`GET /api/admin/alerts`): 50 האחרונות, האם נשלח מייל. לפני המיגרציה: רק מאז שהשרת עלה, עם הערה.

**בדיקות:** `scripts/test-funnel-alerts.ts`: חישובי המשפך מנתוני דוגמה (שבועות, מקורות, 30 יום, רשימת נרשמים), ייחוס מקור (שרת ולקוח, כתיבה חד-פעמית, לפני מיגרציה), חלון 24 השעות (כולל "הפעלה מחדש"), עיצוב המייל, וקפיצת שגיאות.

**נבדק רק עם API מדומה:** צילומי המשפך וההתראות ב-1440 וב-390, בלי גלילה אופקית בעמוד (הטבלאות גוללות בתוך הכרטיס בטלפון).

**לא אומת:** מול מסד הנתונים האמיתי ושליחת מייל אמיתית.

## חלק 165 – דף ראשון למנוי קידום נוצר מפרטי העסק גם מ"תוכן ודפים"

במסך "תוכן ודפים", כשאין עדיין דף, הכפתור "ליצירת דף" שלח את מנוי הקידום לאשף הריק של Pagey. עכשיו הכפתור הוא "צרו לי דף נחיתה": הוא עובר למסך הדף ויוצר טיוטה מפרטי העסק שאושרו (אותה פעולה כמו במסך הדף). אם הפרטים עוד לא אושרו או חסרים, מסך הדף מסביר מה חסר. לקוחות Pagey בלבד ממשיכים לאשף הרגיל.

## חלק 166 – עריכת פרטי קשר בדף, ומספר וואטסאפ נפרד

בעורך הדף (`?edit=1`) יש עכשיו חלון **"פרטי קשר"**: בסרגל העריכה במחשב, ב"עוד" בטלפון (חלק 160), ובעיצוב החדש גם כפתור "עריכת פרטי קשר" ליד הכתובת ובתחתית הדף. השדות: טלפון לשיחות, מספר וואטסאפ (לא חובה; ריק = אותו מספר), אימייל, כתובת, שעות פעילות, ומה הכפתור הראשי עושה (וואטסאפ / שיחה / אימייל, ו"קישור" רק אם לדף כבר יש קישור).
- הכללים כמו באשף (`pageInput.ts`), שגיאות מתחת לשדה. טלפונים נשמרים בצורה קריאה (050-1234567). "עדכון בדף" מכניס לשינויים הממתינים, ו"שמור שינויים" שומר כרגיל (`PATCH /api/landing/:id`). שגיאה מהשרת פותחת את החלון שוב עם ההסבר.
- **שדה חדש `contact.whatsapp`:** הוואטסאפ נפתח למספר הזה (או לטלפון כשהוא ריק), השיחה (`tel:`) תמיד לטלפון. בשרת (`pageEditInput.ts`) הוא נבדק כמו טלפון, ו-`contact.cta_type` חייב להיות אחד מהערכים המוכרים. החישוב של הכפתור הראשי עבר ל-`client/src/lib/pageContact.ts`, עם אותו מדרג: הבחירה ← וואטסאפ ← אימייל ← שיחה ← קישור, אף פעם לא קישור מת. דף עם וואטסאפ בלבד עובד.
- **דף שמחובר לכרטיס בגוגל (חלק 143):** טלפון, כתובת ושעות מגיעים מהכרטיס ומוצגים בחלון לקריאה בלבד, עם "מגיע מהכרטיס בגוגל, משנים אותו בדשבורד" וקישור לפרטי העסק. וואטסאפ, אימייל והכפתור נשארים לעריכה. "עדכון הדף לפי פרטי העסק" לא נוגע בפרטי הקשר.
- **שפות:** פרטי הקשר נלקחים תמיד מהדף המקורי. גם כשעורכים מתוך תצוגת שפה אחרת, הם נשמרים בדף עצמו ולא בתרגום. (שעות הפעילות כטקסט חופשי עדיין מתורגמות כמו קודם.)
- הרשאות: כמו שאר העורך (בעלים ועורכי צוות).

**בדיקות:** `scripts/test-contact-edit.ts`: בדיקת `contact.whatsapp` ו-`cta_type` בשרת, קישורי wa/tel עם מספרים נפרדים, מספר מהכרטיס, דף וואטסאפ בלבד, המדרג, כללי החלון ומה שנכתב, ושפרטי הקשר לא נשלחים לתרגום.

**נבדק רק עם API מדומה:** צילומים ב-390 וב-1440 של החלון (רגיל, עם שגיאות, דף מחובר לכרטיס) ושל דף עם מספרים נפרדים.

## חלק 167 – שלט להדפסה עם קוד QR לביקורות

בכרטיס "בקשות ביקורת מלקוחות" (גם בתוך ערכת הביקורות במוצר האוטומטי) יש כפתור **"שלט להדפסה עם קוד QR"**. הוא פותח עמוד משלו, `/dashboard/review-sign?b=<עסק>`, עם שלט A4 לאורך בעברית:
- למעלה הלוגו (מדף הנחיתה של אותו עסק, אם יש) או שם העסק, כותרת "נהניתם? נשמח לביקורת קצרה בגוגל", שורה "סרקו את הקוד עם המצלמה…", כוכבים, קוד QR גדול לקישור כתיבת הביקורת בגוגל (אותו קישור של הכרטיס), והקישור עצמו בקטן מתחת. בתחתית "בתודה, {שם העסק}" וסימן Pagey קטן.
- אפשרויות לפני ההדפסה (לא נשמרות): עם הלוגו או בלי, ו-**"לדלפק"** (שלט A4 מלא) או **"כרטיסים"** (4 כרטיסי A6 על דף A4 עם קווי גזירה, למסירה ללקוחות).
- "הדפסה" ו"הורדה כ-PDF" פותחים את חלון ההדפסה של הדפדפן (שמירה כ-PDF משם, בלי ספריית PDF). בהדפסה רק השלט, דף אחד בדיוק, בצבעים כפי שהם. גם בשחור-לבן נקרא היטב. בטלפון השלט מוצג מוקטן, לא נשבר.
- הנוסח: בלי שום תמורה (הנחה, מתנה, הגרלה) ובלי "רק אם הייתם מרוצים", לפי כללי גוגל.
- עסק שלא מחובר לגוגל: הסבר קצר וקישור חזרה ללוח הבקרה. חברי צוות יכולים לפתוח ולהדפס (העמוד שולח את כותרת החשבון כמו הדשבורד). בתצוגה המקדימה עם נתוני דוגמה הכפתור לא מוצג.

**בדיקות:** `scripts/test-review-sign.ts`: הנוסח (בלי תמורה ובלי סינון), שורת התודה, נתיב העמוד, הקישור המוצג, גודל השם, ובחירת הלוגו.

**נבדק רק עם API מדומה:** צילומים של הכפתור בדשבורד, של השלט ב-1440 וב-390, של הכרטיסים ושל עסק לא מחובר, ו-PDF בהדמיית הדפסה (עמוד A4 אחד לכל גרסה, הקוד נסרק).

## חלק 168 – פוסט עם הצעה וכפתור בפוסטים השבועיים, ושמירה מיידית בפרטי הקשר

**פוסטים שבועיים בגוגל:**
- בערך פוסט אחד מכל שלושה (שבוע קבוע לכל חשבון, לפי האימייל ומספר השבוע: בדיוק שבוע אחד מכל שלושה רצופים) הוא **"פוסט עם הזמנה לפנות עכשיו"**: על שירות אחד מרשימת השירותים המאושרת, עם סיבה קונקרטית לפנות.
- הסיבה נלקחת רק מהפרטים שאושרו. אם בעל העסק כתב **"הצעה קבועה לפוסטים"** (למשל "בדיקה ראשונה ללא עלות") – רק היא מופיעה. בלי הצעה – הזמנה לפעולה ("קבעו תור", "התקשרו לייעוץ") בלי שום מבצע.
- שמירה מפני המצאה: משפט בפוסט (גם בפוסט רגיל) שיש בו הנחה, מבצע, חינם/ללא עלות, מתנה, הטבה, מחיר, אחוזים או "רק השבוע", ושהמילים האלה לא מופיעות בפרטים המאושרים – נמחק. ההצעה הקבועה מותרת רק בפוסט ההזמנה. אין שירותים או שהטקסט לא עובר – נכתב פוסט רגיל.
- לכל פוסט כפתור בגוגל: **"התקשרו"** (CALL) כשיש טלפון בכרטיס, אחרת **"מידע נוסף"** (LEARN_MORE) לאתר שבכרטיס, ואם אין – לדף הנחיתה המפורסם של העסק ב-Pagey (https בלבד).
- בדשבורד, ב"הפוסט הבא": תגית "פוסט עם הזמנה לפנות עכשיו" ושורת "הכפתור בפוסט" עם הכפתור ולאן הוא מוביל.
- השדה **"הצעה קבועה לפוסטים (לא חובה)"** בפרטי העסק (שלב "השלמת פרטים", ובכרטיס מאושר דרך "אזורי שירות, הצעה קבועה ופרטים נוספים"): עד 80 תווים, בלי קישורים, אימייל או מספרי טלפון. נשמר בכרטיס האמת (JSON), בלי מיגרציה. קריאה מחדש מגוגל לא מוחקת אותו.
- תהליך האישור, שעות השקט (שבת, חג ולילה), חלון 48 השעות ופוסט אחד בשבוע – ללא שינוי.

**פרטי קשר בעורך הדף:** הכפתור הראשי בחלונית הוא עכשיו **"שמירה"**: הוא שומר מיד (יחד עם שאר השינויים שממתינים בדף, ואז מופיעה הערה קטנה), מציג "שומרים..." / "נשמר" / "נסו לשמור שוב", ונשאר במצב עריכה. שגיאת שרת בשדה משאירה את החלונית פתוחה עם ההודעה מתחת לשדה, והשינויים נשארים ממתינים.

**בדיקות:** `scripts/test-post-offer.ts`: כלל אחד-מתוך-שלושה, שהקלט לכותב הוא רק הפרטים המאושרים, מחיקת מבצע מומצא, בחירת הכפתור, הסוויפ, ובדיקת השדה.

**נבדק רק עם API מדומה ונתוני דוגמה:** צילומים ב-390 וב-1440 של הפוסט הבא עם הכפתור (התקשרו / מידע נוסף), של השדה (תקין ועם שגיאה) ושל חלונית פרטי הקשר (שומרים, נשמר, שגיאה בשדה). לא נבדק מול גוגל.

## חלק 170 – העסק שלכם גם ב-Waze, Apple ועוד (רישום במקומות נוספים)

למנויי קידום בגוגל יש מסך חדש, `?area=listings`, שנכנסים אליו מכרטיס בתחתית "פרטי העסק". המטרה: אותם שם, כתובת, טלפון ושעות בכל מקום (NAP), כי גוגל סומכת יותר על פרטים עקביים.
- **הפרטים להעתקה:** מפרטי העסק שאושרו (`business_truth.card`), עם כפתור העתקה לכל שדה: שם, כתובת, טלפון (מקומי ובינלאומי), אתר (מהכרטיס, ואם אין, דף הנחיתה שפורסם), שעות בשורה אחת ולפי ימים, תיאור קצר עד 160 תווים (משפטים שלמים מתחילת התיאור, בלי AI), תחומים עיקריים, וקישורים ללוגו ולתמונות מדף הנחיתה.
- **איפה להירשם, לפי הסדר:** Waze, Apple Maps (Apple Business Connect), Bing Places (ייבוא מגוגל בכמה לחיצות), עמוד עסקי בפייסבוק, B144, דפי זהב. לכל אחד: למה זה חשוב, קישור, זמן משוער ומי מאשר. כל הקישורים והטקסטים בקובץ אחד: `src/config/listingsDirectories.ts`. הקישורים של B144 ודפי זהב הם לעמוד הראשי ומסומנים `TODO(Moshe)` לבדיקה.
- **מצב לכל מקום:** לא נרשם / נשלח / פעיל, וקישור לעמוד שם (לא חובה). בעלים, חברי צוות והמנהל יכולים לעדכן. בניהול יש לשונית **"רישום במקומות נוספים"**: טבלה של כל המנויים מול כל המקומות, עם הפרטים להעתקה, כדי שמשה יוכל לעשות את זה כשירות.
- **תזכורת אחרי שינוי:** כששם, טלפון, כתובת, שעות או אתר משתנים אצלנו (עריכת פרטי העסק, שמירת שדה בכרטיס בגוגל, "להשאיר את מה שבגוגל", קריאה מחדש מגוגל או הקריאה השבועית), ולפחות מקום אחד מסומן נשלח/פעיל: הודעה בבית ובמסך ("עדכנתם את גוגל. כדאי לעדכן גם ב: …") עד שלוחצים "עדכנתי, אפשר להסתיר", ומייל אחד עם הערכים החדשים והקישורים. לא נשלח מייל שני על אותם ערכים, ולכל היותר מייל אחד ביום (ההודעה בדשבורד אוספת את כל השינויים). המייל רק למי שלא ביטל מיילים, כמו הסיכום החודשי. שום דבר לא נשלח לאתרים האלה בעצמנו.
- **מיגרציה 062** (`business_listings`, `business_listings_notice`, RLS ENABLE + FORCE בלי מדיניות). לפני שהיא רצה המסך אומר שהחלק עדיין לא הופעל, ולא נשלחות תזכורות.

**בדיקות:** `scripts/test-listings-kit.ts`: פורמט טלפון ושעות, התיאור הקצר, זיהוי שינוי, אילו מקומות מקבלים תזכורת, המייל, וכללי ההודעה והמייל האחד.

**נבדק רק עם API מדומה:** צילומים ב-390 וב-1440 של המסך, של סימון מקום, של ההודעה בבית ובמסך ושל הכרטיס בפרטי העסק.
## חלק 169 – קטגוריות נוספות בגוגל (למנויי הקידום)

ב"הכרטיס שלכם בגוגל" יש כרטיס חדש, **"קטגוריות נוספות בגוגל"**: "הקטגוריות קובעות באילו חיפושים העסק מופיע. הקטגוריה הראשית לא משתנה."
- **הקטגוריה הראשית לא משתנה אף פעם.** נכתב רק `categories.additionalCategories` (קריאה ייעודית `patchAdditionalCategories`, בלי primary בגוף הבקשה). `WRITABLE_MASKS` הכללי עדיין לא מאפשר קטגוריות.
- **הצעות (עד 5, ועד 9 נוספות בסך הכול):** מפה ידנית לפי תחום (`src/services/gbpCategories.ts`: שיניים, יופי/גבות/ציפורניים, שיער, אינסטלציה, חשמל, מנעולן, מיזוג, ניקיון, הובלות, עורכי דין, רואי חשבון, כושר, טיפול רגשי, קליניקות, אוכל/קייטרינג, צילום, מוסכים), לפי הקטגוריה הראשית. בנוסף: מה שהמתחרים המובילים משתמשים בו (חיפוש Places אחד "קטגוריה + עיר", 5 התוצאות הראשונות בלי העסק עצמו). הצעה מוצגת רק אם יש לה סיבה: לפחות 2 מתחרים ובאותה משפחת עסקים, או שירות של העסק שמתאים לה, או קטגוריה נפוצה מאוד בתחום. כל מזהה נבדק מול גוגל (`categories:batchGet`, IL, עברית); מזהה שגוגל לא מכירה לא מוצג.
- לכל הצעה: שם בעברית, שורת "למה" ("2 מתוך 3 המתחרים המובילים באזור רשומים גם בקטגוריה הזו" / "מתאים לשירות X שמופיע אצלכם"), ותיבה **"אנחנו באמת עושים את זה"**. רק מה שסומן נשלח, והשרת דורש `doesIt: true` לכל קטגוריה ושהיא אחת ההצעות הנוכחיות.
- **כתיבה:** קריאה טרייה של הכרטיס, מיזוג עם מה שיש (לא נמחק כלום), יותר מ-9 = סירוב. validateOnly ואז הכתיבה. רישום ביומן הפעילות. רק עם `GBP_WRITEBACK_ENABLED` ורק למנוי `seo_autopilot`. 429 אחרי הניסיונות החוזרים = "גוגל עמוסה, נסו שוב בעוד דקה" (לא תקלה, הבחירה נשארת במסך).
- **הסרה:** רק קטגוריה שהוספנו דרך Pagey. מה שהוסר לא מוצע שוב.
- **עלות:** חיפוש Places אחד לעסק לשבוע לכל היותר (Text Search Pro: `id, primaryType, types`), נשמר בטבלה רק כספירות שלנו. ממשקי Business Profile חינמיים (מכסה בלבד).
- נתיבים: `GET/POST /api/seo/gbp/categories`, `DELETE /api/seo/gbp/categories/:id`. מיגרציה `061_gbp_categories.sql` (טבלה `gbp_category_suggestions`, RLS מופעל ומאולץ, בלי מדיניות). לפני המיגרציה הכרטיס פשוט לא מוצג.

**בדיקות:** `scripts/test-secondary-categories.ts`: הראשית לא נוגעים, רק מה שאושר נכתב, מיזוג עם הקיים, תקרת 9, סינון רלוונטיות, 429, מטמון של 7 ימים והסרה.

**נבדק רק עם API מדומה:** צילומים ב-390 וב-1440 (הצעות, סימון, אחרי הוספה, הסרה, אין הצעות, 9 מלאות, סנכרון כבוי, 429).

**לא אומת מול גוגל:** המסכה `categories.additionalCategories`, תשובות `categories:batchGet`, וחלק ממזהי ה-gcid במפה (מזהה לא קיים פשוט לא יוצג).

## חלק 174 – דשבורד חדש, שלב 1: חמישה אזורים, פניות עם "חזרתי ללקוח", ומצבים שלא נעלמים בשקט

**מה זה.** דשבורד חדש לשני המוצרים, באותו שלד: **בית · האתר שלי · גוגל · ביקורות · עוד** (פס תחתון בטלפון, תפריט בצד ימין מ-900px). לפי אב-הטיפוס המאושר ורשימות הפעולות (`design-research/actions/actions.md`, סעיפים 1, 2, 5, 6). הקוד ב-`client/src/dashboard/v4/`. ברירת המחדל: הדשבורד החדש. "לדשבורד הקודם" בעוד › הגדרות וחיוב (נשמר בדפדפן לכל חשבון), ובדשבורד הקודם בהגדרות "מעבר לדשבורד החדש". גם `?dash=v3` פותח את הקודם, ו-`?dash=v4` את החדש.

**איך זה בנוי.**
- `ia.ts`: כל שורה במקום אחד: תווית (פועל + מושא), שורת הסבר גלויה אחת, בועת "?" (אם יש), לאיזה מוצר, אם היא לבעלים בלבד, ואילו יכולות היא נושאת. כל אזור קורא ממנו.
- `routing.ts`: `?area=` נשאר הפרמטר היחיד. כל שם אזור ישן ממופה למקומו החדש (`business` → גוגל, `profile` → גוגל › החיבור, `leads`/`inquiries` → עוד › פניות, `plan` → הגדרות), וגם `?leads=1`, `?renew=`, `?bundles=1`, `?gbp=`. קישורי המיילים (`?area=reviews`, `?area=inquiries`, `?area=listings`, `?area=connection`) נוחתים במקום הנכון.
- כל שורה פותחת את **הרכיב הקיים** (עורכי שדות הכרטיס, הפוסט הבא, קטגוריות, האתר והכרטיס, רישום במקומות נוספים, השוואה לעסקים, `GbpCard`, `ExternalSiteCard`, ערכת הביקורות, הקוד לאתר אחר, מה Pagey עושה לבד, היומן, כרטיסי המנוי, הצוות והסיסמה). אין עורך שני. הקיצורים בבית פותחים את אותו גיליון כמו השורה באזור.
- גיליון: מלמטה בטלפון, מהצד במחשב, הדף מאחור `inert`, פוקוס בכותרת, Tab נשאר בפנים, Escape/X/נגיעה בחוץ סוגרים, והפוקוס חוזר. בועת "?": נגיעה בלבד, 44px, שם נגיש "הסבר על …", לכל היותר אחת בשורה.
- גדלים: טקסט 17px, יעדי לחיצה 48px לפחות. "תצוגה גדולה" (19px, 56px) בהגדרות. `prefers-reduced-motion` מכבה תנועה, גם ב-`animate-ping`/`animate-bounce` בדף העסק, באשף ובדף השיווק.

**בית.** פתק מ-Pagey (`buildPageyNote`) עם כפתור אחד, תגיות מצב (גוגל · האתר · ביקורות; בחשבון אתרים בלבד: האתר עם צפיות, ופניות החודש), "X לקוחות פנו אליכם השבוע ›" שפותח את רשימת הפניות, 6 קיצורים (בחשבון אתרים בלבד "שיתוף האתר" במקום "שלט ביקורות"), ו"השבוע עשיתי בשבילכם N דברים ›". שורות בהקשר: תשלום שנכשל, הצגת האתר בכרטיס בגוגל, עדכון במקומות נוספים, דירוג. יצאו מהבית: "רוצים לעשות עוד" ו"רענון הנתונים". כפתורי הפתק עברו לפועל + מושא ("אישור התשובות", "חזרה ללקוחות", "פרסום האתר"), והפתק של חשבון אתרים מדבר על "אתר" ולא "דף".

**באגים שתוקנו.**
- בעלים בחשבון אתרים מקבלים "עריכה ישר על האתר" ככפתור ראשי. מחיקת אתר רק ב"עוד אפשרויות" של האתר, עם גיליון אישור, ואף פעם לא ליד שיתוף או קוד לסריקה (בלי חלון אישור שני של הדפדפן).
- **פניות:** הרשימה נפתחת מהמספר בבית ומעוד. לכל פנייה: חיוג (`tel:`), וואטסאפ (שם נגיש "וואטסאפ ל…"), מייל, ו"חזרתי ללקוח" שנשמר בשרת. "רק חדשות", והורדה לאקסל. `POST /api/landing/leads/:kind/:id/contacted {contacted}` (בעלים וחבר צוות, רק לפנייה של החשבון). `GET /api/landing/my-leads` מחזיר `contacted_at` לכל פנייה.

**מיגרציה 066** (`migrations/066_lead_followups.sql`, נקראת 066 כי סוכן השרת המקביל עשוי להוסיף 065): טבלה `lead_followups` (חשבון, סוג הפנייה form/event, מזהה, מתי, מי סימן). RLS ENABLE + FORCE בלי מדיניות. אפשר להריץ שוב. לפני שהיא רצה: הרשימה מוצגת בלי סימונים, ו"חזרתי ללקוח" אומר שזה עוד לא פתוח במקום להעמיד פנים שנשמר.

**מצבים שהיו נעלמים בשקט (gaps.md).** GX-04 פתק "אשרו שוב שנפרסם בשמכם" (משדה `needsConsent` כשהשרת שולח אותו, אחרת מ-`consentAt` הריק). GX-05 באנר כשהמנוי לקידום הסתיים או עומד להסתיים (`entitlement {state, endsAt}` כשיש). GX-06 "עוד לא פורסם · יימחק ב-<תאריך> · להשאיר" (מ-`delete_at` כשיש, אחרת 37 ימים מהיצירה). GX-07 "זה האתר של העסק" מסומן "בקרוב" עד שיהיה נתיב. GX-10 סטטוס גוגל שלא נקרא = הודעה ו"ניסיון חוזר", לא נפילה לדשבורד הישן; חשבון שהחיבור לגוגל סגור בשבילו מקבל הסבר מפורש. GX-11 חזרה מגוגל באמצע ההקמה נוחתת בשלב הבא בבית. GX-12 "חשבון אחד = עסק אחד" במסך החיבור. GX-18 מספר הטקסטים שלא מעודכנים בשפות. GX-19 "צרו אתר מנתוני גוגל" רק כשאין אתר. GX-20/21/22 קטגוריות, מספרי גוגל ו"אתם מציעים גם את אלה?" אומרים למה הם ריקים. GX-23 שליחת הערה בעוד › עזרה למנויי קידום, ולשאר וואטסאפ ומייל. GX-01 כלי הביקורות כשגוגל מחובר אבל העסק לא נרשם: הסבר ו"בדיקה חוזרת". השלמת ביקורות ישנות: מצב שגיאה גלוי עם ניסיון חוזר. "מיילים שתקבלו" מופיע רק כשהשרת עונה ב-`GET /api/me/email-prefs`.

**בדיקות.** `scripts/test-dashboard-areas.ts`: כל יכולת ב-`client/src/dashboard/v4/parity.json` (69 מ-parity.csv ועוד GX-01–GX-23) רשומה על שורה באזור שלה, כל שורה של שלב 1 באמת מוצגת על המסך, עד 7 שורות ראשיות לאזור, מילים אסורות מהמילון, וכל קישור ישן נוחת. `scripts/test-lead-followups.ts`: בעלות, סימון והסרה, המצב לפני המיגרציה, RLS. עודכנו `test-pagey-note.ts` ו-`test-secondary-categories.ts` לנוסח החדש.

**נבדק רק עם API מדומה:** צילומים ב-390 וב-1440 של כל האזורים (חשבון קידום עם כרטיס ותיק, חשבון אתרים בלבד, חבר צוות), גיליונות, בועה ותצוגה גדולה. לא נבדק מול השרת והנתונים האמיתיים.

**לשלב 2–3:** "הסתרת האתר מלקוחות", "זה האתר של העסק" (נתיב בשרת), ערכות צבעים בגיליון ולא בעורך, גיליון פרטי קשר אחד לגוגל ולאתר, כלים בעורך עם שמות, קבלות וחשבוניות, שינוי מייל, הפסקה זמנית של Pagey, מיילים לחברי צוות, הסרת המסכים הישנים.

## חלק 183 – רקע האתר בצבעי המותג, ו"הוסיפו לי עוד שאלות" שלא נופל ב-500

**רקע האתר (surface).** "צבעים מהלוגו" שינה רק את הכפתורים והטקסטים, והרקעים נשארו של התבנית (לבן, אפור-כחלחל, קרם). עכשיו לצבעים יש גם רקע: `ai_content.design_system.surface_color` (בתוך ה-JSON הקיים, **בלי מיגרציה**). הדף צובע בו את הרקע, הפסים המתחלפים (רגיל = הרקע, השני = מעט כהה ממנו), הכרטיסים (מעט בהירים ממנו, דרך משתני CSS על `bg-white`/`bg-slate-50` בתוך `main`; שדות טופס נשארים לבנים), ופס הכותרת אחרי גלילה. ב"פנקס" (v3) הרקע הוא הנייר עצמו. צבעי הטקסט נבדקים מול הפס הכהה (`contrastRatio`, לפחות 4.5:1) ומוכהים כשצריך.
- **לוגו על רקע צבעוני בהיר** (Stella: סימן שחור על ורוד אבקתי `#ece5e5`): הרקע של הלוגו הוא רקע האתר (מובהר כשהוא כהה מדי לטקסט, `surfaceFromBackground`).
- **ערכות מוכנות, לוגו צבעוני ולוגו בשחור על לבן:** גוון בהיר מאוד של הצבע הראשי (או של ההדגשה כשהראשי שחור), `tintSurface`.
- **דפים קיימים לא משתנים** עד שבוחרים צבעים שוב. "צבע אחר" (בחירה חופשית) לא נוגע ברקע. בחלונית הצבעים בעורך: שורה "רקע האתר" עם "רקע רגיל" לחזרה לברירת המחדל.
- בגיליון "צבעים" בדשבורד: התצוגה המקדימה מראה את הרקע, לכל ערכה נקודה שלישית ברקע שלה, והרקע נשמר יחד עם הראשי וההדגשה (`withColors(..., { surface })`).
- `src/shared/brandColors.ts` ו-`client/src/lib/brandColors.ts` זהים (`surfaceShades`, `usableSurface`, `tintSurface`, `surfaceFromBackground`, והצעת `surface` ב-`analyzeLogo`).

**"הוסיפו לי עוד שאלות" (500).** בלוגים של השרת: `AuthenticationError: 401 invalid x-api-key` - מפתח ה-AI בשרת לא תקף, וכל כלי ה-AI משתמשים בו. הקרדיטים הוחזרו. מה השתנה:
- `handleMoreFaq` עטוף כולו (גם קריאת הדף, כרטיס העסק והחיוב), עם שורת לוג אחת: `[FAQ-MORE] <שלב>: <סוג השגיאה> <סטטוס> <הודעה>`. החזר קרדיטים פעם אחת בלבד, וכשל בהחזר נרשם ולא נזרק.
- שגיאות של Anthropic (`src/services/aiErrors.ts`, `classifyAiError`): מפתח (401/403) או יתרה שנגמרה → 503 "כתיבה אוטומטית לא זמינה כרגע. הקרדיטים לא נוצלו."; עומס (529/overloaded) → ניסיון חוזר אחד ואז 503 "שירות הכתיבה עמוס"; 429 → 503 בלי ניסיון חוזר. `max_tokens` 2000 (היה 900), והתשובה שנחתכה נרשמת בלוג. אין מספיק קרדיטים → 402 בעברית (לא "Insufficient credits").
- **התראה על מפתח שנדחה:** כל לקוח Anthropic בשרת נבנה דרך `aiClient()`, שמזהה תשובת 401/403 בכל כלי (דפים, שאלות, פוסטים, תשובות לביקורות, תרגום...) ושולח התראת "בדיקת מערכת" אחת (`notifyOwner`, או `reportFailure` מסוג חדש `ai_key_failed` כש-`ALERTS_ENABLED` כבוי), לכל היותר פעם ב-6 שעות.
- הלקוח מציג את ההודעה של השרת; כשהתשובה לא של השרת (502/504 של פרוקסי, אין חיבור) הודעה לפי הסטטוס (`faqMoreFallback`).
- חבר צוות שעובד בחשבון של בעל הדף: הקרדיטים של **בעל הדף** מחויבים ומוחזרים (הבעלים נלקח משורת הדף).
- `suggest-questions` (באשף) כבר היה עטוף ומחזיר רשימה ריקה בכל כשל, לא 500.

**בדיקות.** `scripts/test-faq-more-failures.ts` (מודל מדומה: 529 פעמיים/פעם אחת, 401, 403, 429, יתרה, באג, החזר שנכשל, תשובה שנחתכה, קריאת דף/חיוב שנכשלו, גוף ושורה משובשים, שליחת התראה פעם ב-6 שעות, 401 אמיתי מה-SDK עם fetch מדומה, אין `new Anthropic(` מחוץ ל-`aiClient`). `scripts/test-page-surface.ts` (Stella מהקובץ האמיתי, ערכות, ניגודיות בכל הגוונים, שמירה והסרה, v3). צילומים 375 ו-1280 לפני/אחרי בכל מראה ב-`lando-shots/surface/`, עם API מדומה בלבד.

**מה לעשות בשרת:** להחליף את `ANTHROPIC_API_KEY` ב-Coolify ולפרוס מחדש.

## חלק 182 – לוגו: צבעים מלוגו בשחור, והלוגו נראה בראש הדף

**הבעיה (לקוחה אמיתית, סטודיו לגבות).** הלוגו: סימן "S" ושם בשחור על ריבוע ורוד-בהיר (~`#EBE3E3`), צולם עם מסגרת לבנה מסביב.
- "צבעים מהלוגו" החזיר רק שחור (`#030202`) וצבע הדגשה אפור משעמם. הוורוד נזרק כי הוא בהיר וחיוור (l>0.9).
- "אני לא רואה את הלוגו בדף": במראה "פנקס" (v3, ברירת המחדל) הלוגו **הוסתר בטלפון** (`@media (max-width:420px){.brand img{display:none}}`). במחשב הוא הוצג בגובה 36px, אבל רוב הקובץ היה שוליים (מסגרת לבנה + ריבוע ורוד), כך שהסימן עצמו יצא נקודה של כ-14px. במראות הקודמים (v1/v2) הלוגו הוצג בריבוע קבוע 32px.

**צבעים (`src/shared/brandColors.ts`, עותק זהה ב-`client/src/lib/`).**
- `logoBackground`: הצבע האחיד שעל כל שולי התמונה (90% מהשוליים), אטום. `hasHue`: יש לו גוון (ורוד, קרם) ולא לבן או אפור.
- `analyzeLogo` מחליף את הצירוף `extractLogoColors` + `paletteFromLogo` בשרת:
  - לוגו צבעוני: בדיוק מה שהיה (נבדק).
  - לוגו בשחור/אפור על רקע עם גוון: ראשי = צבע הסימן (שחור), הדגשה = `deepenTint(רקע)`, אותו גוון, רווי מעט וכהה עד ניגודיות AA מול לבן (לסטלה: `#a76262`, ורוד עתיק).
  - לוגו בשחור בלי רקע עם גוון (שקוף או לבן): ראשי שחור, ו-3 זוגות מוכנים (`MONO_PALETTES`: שחור וזהב, שחור וורוד עתיק, שחור ומרווה). הראשון הוא ההצעה. אין יותר הדגשה אפורה.
- `POST /api/landing/:id/logo-colors` קורא את הלוגו **אחרי** חיתוך השוליים (ראו למטה), כך שגם לוגו ישן עם מסגרת לבנה נותן את הוורוד. התשובה: `colors`, `background`, `backgroundIsBrand`, `monochrome`, `suggestion` (עם `from`: `logo` / `background` / `mono`), `options`.
- **במסך** (`DesignPanel` בעורך ו-`ColorsSheet` בדשבורד, עזר משותף `client/src/lib/logoColors.ts`): "הצבעים שמצאנו בלוגו" מציג גם את צבע הרקע עם הכיתוב "רקע". ללוגו בשחור: "הלוגו שלכם בשחור, אז הצענו צבע משלים שמתאים לו", ובלי רקע צבעוני גם שלושת הזוגות לבחירה.

**חיתוך שוליים (`src/services/logoTrim.ts`).**
- `findLogoTrim` מקלף עד 3 שכבות של שוליים אחידים (מסגרת לבנה → ריבוע ורוד → הסימן), כולל שוליים שקופים. נחתך רק כששולי השכבה בצבע אחד. נקודה זרה בצד (פס גלילה בצילום מסך) לא עוצרת את החיתוך. נשאר שוליים קטנים בצבע הפנימי (4%, ו-2% לשקוף), כך שהלוגו שומר על הרקע שלו וממלא את המסגרת.
- `trimLogo` מחשב על עותק של 400px וחותך את המקור. פלט PNG (השקיפות נשמרת). אם אין מה לחתוך, הקובץ המקורי חוזר כמו שהוא.
- בהעלאה (אשף + `POST /api/landing/:id/update-logo`): `processAndSaveLogo` חותך ואז ממשיך לעיבוד הרגיל (webp, עד 300px). כשל בחיתוך לא חוסם את ההעלאה.
- **לוגואים קיימים:** `POST /api/admin/logos/trim { dryRun?: true, limit?: 50, afterId? }` (אדמין, ברירת מחדל: ריצת ניסיון שמדווחת `would_trim` / `no_margin` / `unreadable`). בריצה אמיתית נשמר קובץ חדש והדף מצביע אליו. הקובץ הישן נשאר באחסון. אפשר להריץ שוב. דפדוף עם `afterId` = ה-`lastId` מהתשובה.

**בראש הדף.**
- v3 (`landingV3.css`): הלוגו לא מוסתר יותר בטלפון. גובה 40px, רוחב לפי הפרופורציה עד 120px (96px בטלפון צר), `min-width:40px`, `flex:none`, פינות מעוגלות (לוגו עם רקע משלו נראה כאריח). שם ארוך נחתך עם "…".
- v1/v2 (`LandingViewer.tsx`): בכותרת `h-10 w-auto min-w-[2.5rem] max-w-[96px] sm:max-w-[120px] flex-shrink-0 rounded-md`. השם `min-w-0 truncate`, והכפתור מוגבל ל-60% מהרוחב כדי שלא ידחוק את הלוגו. בפתיחים (tech, editorial, split, fullbleed, center, heroV2) הריבועים הקבועים הוחלפו בגובה קבוע ורוחב לפי הלוגו (`w-auto max-w-[...]`).
- נבדק במדידה (375 ו-1280, שם ארוך "Stella מומחית לעיצוב גבות ואיפור קבוע בתל אביב"): לפני, ב-v3 בטלפון 0×0 (`display:none`). אחרי, בכל המראות 46×40.

**בדיקות.** `scripts/test-logo-fix.ts`:
- צבעים על RGBA סינתטי: שחור על ורוד, שחור על שקוף/לבן, לוגו צבעוני ללא שינוי, גרדיאנט, לבן על שקוף.
- חיתוך: שתי שכבות, שקוף, שוליים לא אחידים, פס גלילה, השקיפות נשמרת.
- הלוגו האמיתי (`scripts/fixtures/stella-logo.jpg`) דרך sharp: נחתך מ-1125×1044 ל-546×479. רקע `#ece5e5`, ראשי `#020202`, הדגשה `#a76262`.
- ריצת ניסיון מול ריצה אמיתית של הכלי לאדמין, והחיבורים (העלאות, מסלול, CSS).

## חלק 181 – חברי צוות: כל מה שבחשבון, חוץ מחיוב, מחיקת החשבון וניהול הצוות

**הבעיה.** חבר צוות (חלק 154) מקבל רק את המסלולים שב-`EDITOR_ROUTES` (`src/middleware/actingAccount.ts`, ברירת מחדל: חסום). מסלולים שנוספו אחר כך לא נכנסו לרשימה, ולכן חבר צוות קיבל 403 `no_account_access`, למשל ב-`GET /api/seo/review-catchup`, ואזור הביקורות הציג "לא הצלחנו לבדוק...".

**החלטת בעל החשבון:** חבר צוות עושה הכול בחשבון, חוץ מחיוב ותשלומים, מחיקת החשבון וניהול הצוות.

- **נוספו לחברי צוות:**
  - בדיקת ביקורות ישנות, תשובות לביקורות, הודעת בקשת הביקורת, קטגוריות בגוגל, פירוט השירותים, דפי חיפוש ופוסט מבצע.
  - פרטים ידניים (`truth/manual`) ודף מפרטי העסק (`truth/landing`).
  - כל מחזור החיים של דף: יצירה, בדיקת "כלול במנוי", פרסום, השארה, הסתרה, "זה האתר של העסק", צבעי לוגו, עוד שאלות נפוצות ומחיקת דף.
  - החיבור לגוגל: התחלה, ניתוק, בחירת כרטיס ו-use-connected.
  - journey, places/autocomplete, הוספה ומחיקה של עסקים ודפי משנה.
  - `GET /api/me/status` (מצב החשבון של בעלי החשבון; הדשבורד שולח את הכותרת).
- **החיבור לגוגל של חבר צוות.** ה-state החתום (HMAC) נושא את החשבון (`email`) ואת חבר הצוות (`act`). שינוי החשבון שבו שובר את החתימה. ה-callback שומר את החיבור על חשבון הבעלים רק אם החברות עדיין פעילה ברגע החזרה מגוגל (בוטלה בינתיים: נדחה), ורושם ביומן (`account_audit`) עם חבר הצוות כמבצע. שאר הפעולות נרשמות כמו בחלק 154 (כל פעולה שאינה GET שהצליחה).
- **נשאר לבעלים בלבד** (עם `requireAccountOwner`, ומחוץ לרשימה):
  - מנוי (start/cancel/status), קרדיטים ורכישות, קופונים ותשלומים (SUMIT).
  - ויתור על חידוש דף (`renewal-opt-out`) ומחיקת החשבון.
  - ניהול הצוות: הזמנה והסרה. חבר צוות לא מוסיף אנשים ולא מסיר את הבעלים.
  - admin.
  - הגדרות המיילים (`/api/me/email-prefs`): אלה המיילים של אדם מסוים, כולל תזכורת סוף מנוי, ולכן לא נפתחו.
  - `digest/unsubscribe`, `track` ו-callback של גוגל הם ציבוריים מטבעם.
- **במסך:**
  - בדשבורד החדש ובכרטיסים שהוא מציג (`GbpCard`, `ShortSetup`, `GuidedSetup`, `BusinessAuditCard`, `SiteScreen`) חבר צוות רואה את החיבור לגוגל, את בחירת העסק, את יצירת הדף ואת פרסומו כשהוא כלול במנוי, את ההסתרה ואת המחיקה.
  - הפתק של Pagey מציע גם לחבר צוות לחבר את הכרטיס מחדש.
  - נשארו מוסתרים: חיוב, קרדיטים, חידוש, הסרת "נוצר ב-Pagey", קבלות, אישור הפרסום בשם העסק (consent), יצירת אתר נוסף דרך `/create` (נוצר בחשבון של מי שמחובר) ופרסום דף שלא כלול במנוי (חלון הפרסום בעורך קורא את היתרה והתשלום של מי שמחובר).
  - 403 עם `no_account_access` או `owner_only` מוצג כ"הפעולה הזו זמינה רק לבעלי החשבון." (`isMemberDenied`).
- **בדיקות:**
  - `scripts/test-team-access.ts`: מה מותר ומה אסור (גם ב-HTTP), מחיקת דף של הבעלים ע"י חבר צוות עם רישום ביומן, ומסלולי החיוב/המחיקה/הצוות שנשארים עם `requireAccountOwner`.
  - בדיקת שמירה: כל כתובת `/api/landing/...` או `/api/seo/...` שהדשבורד v4 קורא לה נמצאת ב-`EDITOR_ROUTES` או ב-`OWNER_ONLY_EXPECTED` (עכשיו רק המנוי). הבדיקה לפי נתיב, לא לפי שיטה.
  - `scripts/test-gbp-controller.ts`: ה-state של חבר צוות, זיוף, חברות שבוטלה, ושמירה על חשבון הבעלים.
  - עודכנו `test-pagey-note`, `test-v4-site` ו-`test-dashboard-areas`.
  - **לא נבדק מול השרת וגוגל האמיתיים.**

## חלק 180 – "לא הצלחנו לבדוק ביקורות ישנות": פחות קריאות לגוגל, ניסיון חוזר, הסיבה בלוג

**הבעיה.** בחשבון אמיתי אזור הביקורות הציג את האזהרה על ביקורות ישנות. אזור הביקורות פותח כמה קריאות לגוגל בבת אחת, וכל אחת עברה מחדש על כל חשבונות הגוגל (Account Management API, מכסה נמוכה מאוד): כנראה 429.

- **מטמון משותף לאיתור הכרטיסים** (`src/services/gbpLocationCache.ts`): לפי אימייל, 10 דקות; קריאות במקביל חולקות הבטחה אחת. כישלון לא נשמר. נמחק ב-`saveConnection`, `setLocation`, `deleteConnection`. משתמשים בו רק מסלולי קריאה: בדיקת הביקורות הישנות והכנתן (`reviewCatchup`), תור התשובות המאושרות, `liveTexts` ו-`fetchReviews` (`reviewAlerts`), סריקת התודות (`autoReplies`) ו-`GET /api/seo/gbp/stats`. פרסום תשובה, פוסט, תמונות, בחירת עסק והמסלולים בלי אימייל ממשיכים לשאול את גוגל ישירות.
- **קריאות (GET) לגוגל מנסות שוב על 429** (`readWithRetry` ב-`getJson`): עד 2 ניסיונות, לפי `Retry-After` אם יש, ולא יותר מ-3 שניות בסך הכול.
- **`catchupStatus`** שומר את התשובה הטובה האחרונה (עד 24 שעות) ומחזיר אותה כשהבדיקה נכשלת. בלי תשובה כזו הכישלון נאמר כמו קודם (חלק 174). אחרי הכנת תשובות היא נמחקת.
- **הלוג**: `[REVIEW-CATCHUP] status failed: google reviews:http_429:RESOURCE_EXHAUSTED…` (הקוד והסיבה של גוגל).
- **במסך** (v4 `Reviews.tsx` ו-v3 `ReviewCatchupCard.tsx`, `catchupStatus.ts`): כישלון ראשון נבדק שוב בשקט אחרי כ-4 שניות; רק כישלון שני מציג: "לא הצלחנו לבדוק עכשיו אם יש ביקורות ישנות בלי תשובה. זה בדרך כלל זמני." עם "ניסיון חוזר".

בדיקה: `scripts/test-catchup-check.ts`. **לא נבדק מול גוגל אמיתי.**

## חלק 179 – ליטוש הדשבורד החדש אחרי בדיקה בחשבון אמיתי (375px)

- **"חדשה" אחת לכל המסכים:** פנייה חדשה = לא סומנה "חזרתי ללקוח" והגיעה בשבעת הימים האחרונים, כולל לחיצה על וואטסאפ/חיוג בלי פרטים. הגדרה אחת (`client/src/dashboard/v4/leads.ts`) משמשת את משימת Pagey בבית, כרטיס הפניות, השורה ב"עוד" ומסך הפניות (גם `pagey/note.ts`). בדיקה: `scripts/test-v4-leads.ts`.
- מסך הפניות: "איך לחזור אליהם"; הכפתור לא נראה כבר מסומן: "סימון: חזרתי ללקוח" (מתאר) ← "חזרתם ללקוח ✓ ביטול" (ירוק), ובלחיצה בלי פרטים "סימון כטופל"; `aria-pressed` לפי המצב.
- בית: "שלום, <שם פרטי>" כשיש שם בפרופיל, אחרת "שלום!". כשהמשימה היא הפניות, הכרטיס מתחתיה מציג רק את 2–3 האחרונות בלי לחזור על המספר.
- הגדרות וחיוב: "האתר שכלול במנוי פתוח ללקוחות" (במקום "דף הנחיתה... באוויר"), ו"מחיקת החשבון" עברה ל"עוד אפשרויות" עם אותו אישור. "ביטול המנוי" נשאר גלוי. בלי שינוי בלוגיקת החיוב.
- גוגל › פוסטים: שלוש הפעולות הן כפתורים אמיתיים (48px). "האתר שלי": תמונה ממוזערת של התמונה הראשית, אחרת הלוגו, אחרת האות.

**נבדק רק עם API מדומה** (צילומים ב-375).

## חלק 178 – עמודים לחיפושים בגוגל: שמות כמו שמחפשים, ותוכן שעומד על עובדות

**הבעיה.** השמות שהמערכת הציעה ב"עמודים לחיפושים בגוגל" והתוכן שלהם נראו כלליים: כל שירות שנזכר במילה אחת קיבל עמוד, גם בלי שום פרט עליו, והמודל מילא את העמוד ב"שירות מקצועי ואיכותי" ו"צוות מנוסה". בתוכנית התוכן הישנה הוצעו "X מומלץ ב...", "שירותי X ב..." ו"איך בוחרים X ב...". המודול החדש: `src/services/phraseQuality.ts`.

**שמות.**
- שירות ספציפי + מקום, ותוספת רק כשהפרטים מראים אותה: **מחיר** (רק כשבפרטי השירות עצמו יש ₪/ש"ח/"מחירון": "מחיר מיקרובליידינג בראשון"), **דחוף / 24 שעות** (רק כשכתוב דחוף, חירום, סביב השעון או 24/7, ורק בשירות חירום כמו פתיחת סתימות, או כשהשירות עצמו כתוב כדחוף), **לגברים/לילדים/לכלות/לנשים** (רק מהפרטים של השירות עצמו), **שבת / שעות הערב** (לפי שעות הפעילות, רק בתחומים שקובעים בהם תור: "רופא שיניים בשעות הערב ברחובות"), **שכונה** שבעל העסק כתב ("בשכונת נווה כרמית"), עמוד אחד לכל היותר. לכל שירות תוספת אחת לכל היותר. עד 10, ובדרך כלל פחות.
- "ב" נכון: "בשרון" (לא "בהשרון"), "בהרצליה". עם תוספת, השם המקוצר שמחפשים בו ("בראשון", "בתל אביב").
- **מסנן שמות** (`nameProblems`): פוסל "שירות/שירותי", "מקצועי", "איכותי", "מומלץ", "זול", "אמין", "מהיר", "הכי", "ביותר", "מוביל", "איך בוחרים", "מבצע", "חינם", "אחריות", מספרים (חוץ מ"24 שעות"), הנושא של הדף הראשי, שירות "מקובל בתחום" שלא אושר, מילה שחוזרת, צירוף מסורבל ושם ארוך מ-7 מילים.
- **אין עמוד לשירות שרק נזכר בשמו.** לשירות צריכות להיות לפחות 4 מילים עובדתיות משלו (איך עושים, חומר, משך, טיפול אחרי, למי מתאים), מעבר לשם, לעיר ולתחום. אחרת הוא מופיע תחת **"צריך עוד פרטים על השירות הזה"** עם קישור "הוספת פרטים על השירות" (לפרטי העסק). `GET /api/seo/truth/phrases` מחזיר `needDetails`, ולכל הצעה `intent` ו-`why` (שורה קצרה מתחת לשם: "כתבתם מחיר לשירות הזה").
- **תוכנית התוכן הישנה** (`POST /api/seo/phrases/suggest`): כשיש כרטיס עסק, ההצעות הספציפיות מהכרטיס; אחרת רק "<תחום> ב<אזור>". בלי התבניות הכלליות. ביטוי ישן כללי ששמור שם לא הופך לעמוד (`generic_phrase`).

**תוכן.**
- הכותב מקבל את **העובדות של העמוד הזה** (PAGE FACTS): מה בעל העסק כתב על השירות, המחיר/הזמינות/השעות כשהעמוד עליהם, שכונות, כתובת, חניה, נגישות. הפרומפט (`CHILD_SYSTEM`) מבקש: מה השירות, איך הוא נעשה (רק מהעובדות), התאמה מקומית, 3–5 שאלות על השירות הזה, כפתור משלו.
- **בדיקה אחרי הכתיבה** (`reviewPageText`): משפט עם ביטוי ריק מרשימת `BANNED_PHRASES` נחתך לחלק העובדתי שלו או נמחק (אלא אם בעל העסק כתב את הביטוי בעצמו); משפט שלא מזכיר אף עובדה של העמוד נמחק; משפט שהועתק מהדף הראשי או מעמוד חיפוש אחר נמחק; "למה לבחור בנו" ושאלה על התחום כולו נמחקות. השומרים הקודמים (מספרים, מחירים, הבטחות, תעודות) נשארים.
- נשארו פחות מ-2 משפטים עובדתיים או פחות מ-100 תווים: המודל כותב שוב פעם אחת, עם רשימת מה שנמחק. עדיין דל, או שיותר מ-35% מהעמוד כבר כתוב בדף הראשי או בעמוד אחר: **העמוד לא נוצר**, ובעל העסק מקבל 422 `needs_details`: "צריך עוד פרטים על השירות ... הוסיפו תיאור לשירות בפרטי העסק".
- עמוד חיפוש לא מקבל יותר את השאלות הנפוצות של הדף הראשי (תוכן כפול). הכפתור הוא של העמוד ("קבעו פגישת ייעוץ").
- אותו מסנן ביטויים ריקים גם ב"עוד 3 שאלות" בעורך (`faqMore`) ובערכות התוכן לאתר חיצוני (`seoContent`).

**השוואה לפני ואחרי** על שלושה עסקים (גבות בראשון לציון, מרפאת שיניים ברחובות, אינסטלטור בנס ציונה), עם מודל מזויף שכותב טקסט כללי, והפרומפטים המדויקים: `design-research/phrases/before-after.md`.

**בדיקות:** `scripts/test-phrase-quality.ts` (השמות של שלושת העסקים, התוספות רק עם ראיה, מסנן השמות, הביטויים הריקים, עובדתיות, העתקה מהדף הראשי ומעמוד אחר, כתיבה שנייה, עמוד שלא נוצר, הפרומפטים, `faqMore` וערכות התוכן). עודכנו `test-phrase-plan.ts`, `test-subservices.ts`, `test-seo-child.ts` ו-`test-seo-content.ts` להתנהגות החדשה (שירות בלי פרטים לא מקבל עמוד; בלי התבניות הכלליות).

**לא נבדק מול מודל אמיתי:** הספים (4 מילים, 2 משפטים, 100 תווים, 60%/35%) נקבעו על הדוגמאות. אם עמודים אמיתיים נדחים יותר מדי, מכווננים אותם ב-`phraseQuality.ts`.

## חלק 173 – פירוק לשירותים: הצעות ספציפיות במקום "עיצוב גבות" שוב ושוב

עד היום מעצבת גבות קיבלה הצעות לדפים, לשאלות נפוצות ולשירותים על "עיצוב גבות" (הנושא של הדף הראשי) בכמה ערים. עכשיו יש שלב משותף, **פירוק לשירותים** (`src/services/serviceBreakdown.ts`), שיורד לשירותים הספציפיים שהעסק באמת נותן.
- **מה העסק מציע:** רק מה שמופיע בפרטים שאושרו (קטגוריה, שירותים ותיאוריהם, תיאור העסק, "מה מיוחד", שירותי גוגל). לכל שירות נשמרות המילים שמראות אותו ("למינציה", "בחוט", "בשעווה", "חינה"). מפה ידנית לתחומים נפוצים (גבות, שיניים, אינסטלציה, חשמל, שיער, ציפורניים, מיזוג, קוסמטיקה), ובנוסף מעבר אחד של מודל (haiku) ברקע עם שומר בקוד: שירות נשאר רק אם הראיה שלו כתובה בפרטים וכל מילה בשמו מופיעה בהם.
- **"מקובל בתחום, לשאול את בעל העסק":** רשימה נפרדת שלא משמשת כעובדה אף פעם. מתחת לשירותים ב"הכרטיס שלכם בגוגל" יש עכשיו "מה הבנו מהפרטים שלכם" ו-**"אתם מציעים גם את אלה?"** עם תיבות סימון. מה שסומן נשמר כשירות דרך השמירה הרגילה של רשימת השירותים (ומשם לגוגל); "לא אצלנו" מסתיר לתמיד.
- **דפים לחיפושים:** הצעה לכל שירות ספציפי × עיר, אף פעם לא הנושא של הדף הראשי, ושתי הצעות באותה משמעות (יחיד/רבים, סדר מילים, אותיות שימוש) הן הצעה אחת. אם ידוע רק הנושא הכללי, הוא מוצע רק באזור השני.
- **שאלות נפוצות:** בדף הנחיתה הכותב מקבל את רשימת השירותים הספציפיים ומתבקש לשאול על שירות מסוים או על עניין מעשי (משך, טיפול אחרי, למי מתאים, תיאום), רק כשהתשובה בפרטים. בדפי החיפוש: שאלות על השירות של הדף, ובקוד נזרקות שאלות כלליות על התחום ותשובות עם הבטחה/תעודה/"הכי" שלא נאמרו.
- **שיפור הניסוח של השירותים:** שירות כללי ("עיצוב גבות") מפורק לשירותים הספציפיים שכתובים בפרטים. שירות שכבר בגוגל נשאר במקומו והפירוט בא אחריו. ב"שירותים שאולי שכחתם" קודם ההצעות של התחום.
- **מטמון:** לכל עסק, לפי hash של הפרטים; שינוי בפרטים = פירוק חדש. מודל עד 4 פעמים ביום לחשבון. נתיבים: `GET /api/seo/truth/subservices`, `POST /api/seo/truth/subservices/dismiss`. **מיגרציה 064** (`service_breakdowns`, RLS מופעל ומאולץ, בלי מדיניות). לפניה הכול עובד מהזיכרון, ו"לא אצלנו" לא נזכר.

**בדיקות:** `scripts/test-subservices.ts` (גבות, רופא שיניים, אינסטלטור): הצעות ספציפיות, בלי כפילויות במשמעות, בלי הנושא הראשי, בלי שירות שלא אושר, השומר על תשובת המודל, הפירוק בשיפור הניסוח, השאלות הנפוצות והמטמון.

**נבדק רק עם API מדומה:** צילומים ב-390 וב-1440 (`&biz=brows` בתצוגה המקדימה): השאלה, סימון, אחרי הוספה, "לא אצלנו", שיפור הניסוח עם פירוק, והצעות הדפים.

## חלק 172 – נוסח אישי להודעת בקשת ביקורת, ו"מחובר לגוגל אבל אין עסק"

**נוסח אישי:** בערכת "בקשו ביקורות" (ובכרטיס בקשות הביקורת בדשבורד הישן) יש "עריכת נוסח ההודעה": תיבה עם הנוסח שלנו, כפתורים להוספת `{קישור}`, `{שם העסק}` ו-`{שם הלקוח}`, מונה תווים, תצוגה מקדימה, "שמירה" ו"חזרה לנוסח המקורי".
- כללים (אותו קובץ בשרת ובדפדפן: `src/shared/reviewTemplate.ts`, עותק ב-`client/src/lib/reviewTemplate.ts`): עד 500 תווים; בלי `{קישור}` – מוסיפים את הקישור בסוף ואומרים את זה; בלי קישורים אחרים; בלי שום תמורה לביקורת ובלי "רק אם הייתם מרוצים"/"5 כוכבים" (אותם ביטויים שהשלט להדפסה נבדק מולם).
- הנוסח משמש בכל מקום: כפתור הוואטסאפ והעתקה בערכה, בקשה אישית ללקוח (עם שם הלקוח), ושליחה בוואטסאפ בכרטיס הביקורות הישן. בהודעה בלי שם `{שם הלקוח}` פשוט יורד. התזכורת (ההודעה השנייה) נשארת בנוסח הקבוע שלנו, ועם נוסח אישי לא שואלים איזה שירות. אין מייל או סיכום ששולחים את ההודעה הזו.
- נשמר לכל עסק בעמודה `seo_business_services.review_message` (**מיגרציה 063**). לפני המיגרציה: הנוסח הרגיל, והעורך אומר שהשמירה עוד לא הופעלה. נתיבים: `GET/PUT /api/seo/businesses/:id/review-message`.

**"מחובר לגוגל אבל אין עסק":** הסיבות שנמצאו: (1) אחרי החיבור העסק נבחר רק כשמסך הנתונים נטען, ואם לא נמצא עסק אחד ברור לא נבחר כלום – אבל הסטטוס אמר "מחובר", מסך פרטי העסק הציג רק "צריך לבחור איזה עסק לחבר" בלי אפשרות לבחור, וכרטיס הביקורות הישנות פשוט נעלם. (2) חיפוש העסקים קרא רק 20 חשבונות, רק 5 הראשונים, רק 100 מיקומים לחשבון, וחשבון ארגון אחד שמסרב הפיל את כל החיפוש.
- החיפוש (`discoverLocations`) עובר עכשיו על כל החשבונות (אישי, קבוצות מיקומים, ארגונים), כל העמודים; חשבון שמסרב נרשם ולא עוצר את השאר. טוקן שבוטל או מכסה (429) עדיין מוצגים כשגיאה. נרשם ללוג רק מספרים (חשבונות לפי סוג, מיקומים, כמה סירבו).
- אפס עסקים: הסבר ברור עם הסיבות (חשבון גוגל אחר, לא בעלים/מנהל או הזמנה שלא אושרה, כרטיס לא מאומת) וכפתורים "חיבור עם חשבון גוגל אחר" (מנתק ופותח את בחירת החשבון של גוגל, אותן הרשאות) ו"בדיקה חוזרת". כמה עסקים: בחירה. עסק שנבחר ונעלם: הסבר ובחירה מחדש. עם נתונים: "בחירת העסק מחדש" כשיש יותר מעסק אחד. במסך פרטי העסק, כשהקריאה נכשלת, מופיע כרטיס החיבור, ובחירה קוראת את הכרטיס שוב. כרטיס הביקורות הישנות אומר שצריך לבחור עסק, עם כפתור.
- בניהול: בטבלת הלקוחות כפתור "אבחון גוגל" לכל לקוח, ובאבחון סיכום: סטטוס, מספר חשבונות וסוגיהם, מיקומים שנמצאו, המיקום שנבחר (ואם הוא עדיין קיים) וההערה האחרונה (`last_error`, שנשמרת עכשיו גם כשהחיפוש מוצא 0 עסקים או לא מוצא את העסק שנבחר).

**בדיקות:** `scripts/test-review-template.ts`, `scripts/test-gbp-discovery.ts` (כמה חשבונות, עמודים, אפס מיקומים, נבחר-ונעלם, חשבון שמסרב, 429, מה הדשבורד מקבל, אבחון).

**נבדק רק עם API מדומה:** צילומים ב-390 וב-1440 של העורך ושל מצבי החיבור. לא נבדק מול גוגל אמיתי.
## חלק 171 – בעורך הדף: צבעים מהלוגו, וגם עוד שאלות נפוצות

**עיצוב וצבעים.** היה בעורך כפתור 🎨 קטן עם שני בוררי צבע בלבד, ולא היה אפשר לקחת צבעים מהלוגו (באשף ה-AI "מחלץ" צבעים מהלוגו רק ביצירת הדף). עכשיו יש חלון "עיצוב וצבעים" (`client/src/components/DesignPanel.tsx`), שנפתח מהפס התחתון במחשב, מ"עוד" בטלפון, מכפתור 🎨 ומחלון הלוגו:
- **"צבעים מהלוגו":** השרת קורא את הלוגו של הדף (רק מהאחסון שלנו או data URL, בלי להוריד כתובות זרות), מקטין עם sharp ומוצא 2–3 צבעי מותג (בלי שקיפות, רקע לבן ואפורים). מוצגת הצעה: ראשי + הדגשה, ו"החלה" מכניסה אותה כשינוי שנשמר עם "שמור שינויים". `POST /api/landing/:id/logo-colors`, חינם, עד 20 בדקה.
- **6 צבעים מוכנים**, ו"צבע משלכם" (ראשי והדגשה).
- **קריאוּת:** אם טקסט לבן על הצבע הראשי לא מגיע ל-4.5:1 (WCAG AA) מופיעה אזהרה וכפתור "התאמה אוטומטית" (מכהה את אותו גוון). צבע מהלוגו שבהיר מדי מוכהה אוטומטית (והבהיר נשאר כהדגשה). הכללים ב-`src/shared/brandColors.ts` (עותק זהה ב-`client/src/lib/brandColors.ts`).
- **תמונות:** "החלפת התמונה הראשית" (אותו חלון תמונה שבדף) ו"החלפת הלוגו", באותו מקום.

**שאלות נפוצות.** בעריכה אפשר להוסיף שאלה, למחוק ולהזיז למעלה/למטה (`client/src/components/FaqEditTools.tsx`), גם כשבדף עדיין אין שאלות. **"הוסיפו לי עוד 3 שאלות"** (`POST /api/landing/:id/faq-more`, קרדיט אחד כמו כתיבה מחדש של סעיף, מגבלת ה-AI הרגילה, החזר אם לא חזר כלום): ה-AI מקבל רק עובדות: מה שבעלי העסק כתבו, השירותים בדף, כתובת, שעות, טלפון וכרטיס העסק המאושר. לא את הכותרת, ה"עלינו" או טקסט שיווקי אחר. התשובה נבדקת בקוד: מספר שלא מופיע בעובדות, מחיר, אותיות מעורבות או שאלה שכבר קיימת = השאלה נזרקת. בלי מספיק עובדות לא נכתבות שאלות. השאלות נכנסות כשינוי שעוד לא נשמר.
- **תקרה: 12 שאלות**, בעורך ובשרת (`src/shared/faqEdit.ts`, נבדק ב-`validateContentEdit`). דף ישן עם יותר נשמר כל עוד הרשימה לא גדלה. היצירה הראשונה של הדף נשארת עד 4 שאלות.
- הכלל של חלק 163 נשמר: מעל 6 שאלות המבקרים רואים 5 ו"הצג עוד".

**בדיקות:** `scripts/test-editor-colors-faq.ts`: צבעים, ניגודיות, חילוץ מהלוגו, מקור הלוגו, הוספה/מחיקה/הזזה, תקרת 12 בשני הצדדים, והפרומפט שכולל רק עובדות.

**נבדק רק עם API מדומה:** צילומים ב-390 וב-1440 של חלון העיצוב, הצעת הצבעים מהלוגו, עריכת השאלות ו-"הצג עוד" אחרי שמירה. חילוץ הצבעים מלוגו אמיתי באחסון ותשובות ה-AI לא נבדקו מול השירותים האמיתיים.

## חלק 175 – מה שנפל בין הכיסאות: מיילים לפי סוג, הודעות על מצב החשבון, וכלי הביקורות לכל מנוי

תיקונים בשרת לממצאים GX-01 עד GX-23 (מסמך "יכולות שנופלות בין הכיסאות"). הממשק החדש של הדשבורד נבנה בנפרד; כאן השרת, המיילים, ושינוי קטן בכרטיסי ההיכרות.

**כלי הביקורות לכל מנוי (GX-01):** מי ששילם ב-`/seo-plan` והתחבר לגוגל לא קיבל אף פעם שורה ב-`seo_businesses`, ולכן בקשה אישית, עריכת הנוסח, השלט והקוד לאתר נעלמו. עכשיו השורה נוצרת מהמיקום המחובר עצמו (ה-place id מגוגל, בהרשאה של הלקוח) ברגע שבוחרים מיקום, כשמסך הנתונים מוצא מיקום, ובכל קריאה של פרטי העסק. רק כשאין לחשבון עסק שמור בכלל, ופעולה חוזרת לא יוצרת כפילות (`src/services/locationChange.ts`). ללקוחות קיימים: `POST /api/admin/seo/backfill-businesses { dryRun?: true, limit?: 50 }`. ברירת המחדל היא הרצת ניסיון שרק מדווחת. קריאה אחת לגוגל לכל חשבון.

**מיילים שתקבלו (GX-02):** במקום מתג אחד ("הפסקת קבלת סיכומים והתראות") יש מתג לכל סוג: ביקורות ופוסטים שמחכים, ניתוק החיבור לגוגל, רישום במקומות נוספים, תזכורת הקמה, סיכום חודשי, תזכורות על אתר שלא פורסם, אזהרה לפני מחיקה, סוף מנוי.
- `GET /api/me/email-prefs`, `PUT /api/me/email-prefs` (`{ review_waiting: false }` או `{ all: false }`).
- הקישור בתחתית כל מייל מכבה רק את הסוג שלו ("הפסקת המיילים האלה"), ובדף שהוא פותח יש גם "הפסקת כל המיילים" (`/api/me/email-prefs/unsubscribe?type=…&t=…`; GET רק מציג כפתורים, POST מבצע, כולל one-click).
- **העבודה לא תלויה במיילים:** סריקת הביקורות מכינה תשובות לכל חשבון מחובר עם הקידום, גם למי שכיבה מיילים.
- קישורים ממיילים ישנים (`/api/seo/digest/unsubscribe`) ממשיכים לקיים את מה שהבטיחו: מכבים את הסיכום ואת ההתראות שהיו תחתיו.
- **מיגרציה 065:** עמודות חדשות ב-`seo_email_prefs`, ו-`account_members.notify_emails`. העמודות של ההתראות הישנות ריקות (NULL) עד שהלקוח בוחר, ואז הן הולכות לפי המתג הישן, כך שמי שכבר ביטל לא מקבל מיילים. לפני המיגרציה הקריאה נופלת חזרה למתג הישן, והשמירה עונה "האפשרות תיפתח בקרוב".

**מייל "משהו מחכה לכם" (GX-03):** לא תלוי יותר ב-`ALERTS_ENABLED` (דגל ההתראות של המנהל), אלא במתג של הלקוח (ברירת מחדל: דלוק). `REVIEW_ALERTS_ENABLED=false` עוצר את כל הסריקה. המייל מספר על תשובות מוכנות, על פוסט שמחכה לאישור (במצב "באישור"), ועל פוסט שלא עלה כי לא אושר. פוסט כזה נרשם עכשיו גם ביומן ("הפוסט לא עלה כי לא אושר"). כל פוסט מוזכר פעם אחת. הכפתור: "אישור התשובות" ל-`?area=reviews`.

**חזרה אחרי סוף מנוי (GX-04):** `GET /api/seo/truth` מחזיר `needsConsent: true` כשהפרטים מאושרים אבל ההסכמה לפרסם בשמכם נמחקה כשהמנוי נגמר. נשלח מייל אחד "אשרו שוב שאפרסם בשמכם" (לכל חיבור מחדש). השרת לעולם לא מחזיר את ההסכמה לבד. רק האישור של הלקוח (`POST /api/seo/truth/approve`) מחזיר אותה.

**סוף מנוי או בטא (GX-05):** מייל 7 ימים לפני ומייל ביום שהסתיים (עד 3 ימים אחרי, כדי לא לשלוח ללקוחות ישנים): מה נעצר, מה נשמר ואיך חוזרים. כל מייל נשלח פעם אחת לכל תאריך סיום. מנוי חודשי שמתחדש לא מקבל, וגם לא מנוי בפיגור (שם מטפל תהליך התשלום). `GET /api/me/status` מחזיר `entitlement: { state: none|active|ending|ended, endsAt, kind: beta|paid }`, `needsConsent`, `connectBlocked` ו-`monthlyDigest`. אין שינוי בחיוב ובתשלום.

**טיוטות (GX-06):** אתר שלא פורסם נמחק רק 7 ימים אחרי שנשלחה אזהרה. אם האזהרה לא נשלחה (שגיאת שליחה), המחיקה מחכה. הבאג של מנוי לשעבר תוקן: עד עכשיו הוא קיבל "יימחק בעוד 7 ימים" והאתר נמחק באותה סריקה. ביטול התזכורות לפרסום כבר לא מסתיר את האזהרה, כי יש לה מתג משלה. `GET /api/landing/my-pages` מחזיר `delete_at` לכל אתר. `POST /api/landing/:id/keep` ("השארת האתר") מתחיל את הספירה מחדש.

**תזכורת הקמה (GX-09):** בנויה עכשיו על ההקמה האוטומטית: שילם ולא חיבר, חיבר ולא אישר, אישר ואין אתר. קישור ישיר לשלב (`/dashboard?area=home&step=…`). מייל אחד לכל שלב, לפי המתג של הלקוח.

**החלפת עסק בגוגל אחרי אישור (GX-13):** `PUT /api/seo/gbp/location` קורא מיד את הפרטים של העסק החדש. הפרטים מחכים לאישור מחדש, והתשובה כוללת `needsApproval`. אם הקריאה נכשלת, האישור הישן מבוטל בכל זאת.

**"החשבון פעיל" (GX-14):** מייל כשבטא מופעלת לבד וכשהמנהל נותן גישה לחשבון שלא היה לו קידום (לא בהארכה).

**הסיכום החודשי (GX-16):** `GET /api/public/config` ו-`/api/me/status` מחזירים `monthlyDigest`. כרטיסי ההיכרות לא מבטיחים סיכום חודשי כשהוא כבוי.

**חברי צוות (GX-17):** חבר צוות יכול לבקש לעצמו לקבל גם את המיילים על פניות ועל דברים שמחכים: `PUT /api/team/accounts/:owner/notify { on }`. ברירת המחדל כבויה, ו-`GET /api/team/accounts` מחזיר `notifyEmails`. העותק שלו נשלח בנפרד, בלי הקישור שמכבה את המיילים של הבעלים.

**"צרו דף מנתוני גוגל" (GX-19):** בשרת אין מה להסיר. `GET /api/landing/prefill-from-google/:businessId` עדיין משרת את האשף (`?from=google`), שאליו מגיעים מ-`GoogleDraftCard` ומ-`GoogleDraftLink`. הוא יוסר כשהממשק החדש יוריד את שתי הכניסות.

**משוב (GX-23):** `POST /api/seo/feedback` פתוח לשני המוצרים (רק התחברות). התקרה היומית לחשבון נשארת.

**הגבלת החיבור לגוגל:** כש-`GBP_CONNECT_ALLOWED_EMAILS` לא ריק, נכתבת אזהרה בהפעלת השרת ומופיעה התראה בלשונית המערכת באדמין ("חיבור לגוגל מוגבל ל-N מיילים"). לקוח שנשאר מחוץ לרשימה מקבל ב-`/api/seo/gbp/status` את `connectBlocked: true`, כדי שהמסך יגיד את זה ולא ייפול בשקט לדשבורד הישן.

**ניסוח:** כל המיילים בלשון רבים ובמילון המונחים: "האתר", "עוד לא פורסם", "הכרטיס בגוגל". Pagey מדבר בגוף ראשון כשהוא מדווח על עבודה. הכפתורים לפי הטבלה "מיילים: כפתור ← יעד".

**בדיקות:** `scripts/test-fallthrough-email-prefs.ts`, `scripts/test-fallthrough-notices.ts`, `scripts/test-fallthrough-location.ts`, `scripts/test-fallthrough-misc.ts`, ועדכון של `test-review-alerts`, `test-setup-reminder`, `test-digest`, `test-draft-optout`, `test-autopilot-reliability`, `test-gbp-discovery`, `test-admin-ops` ו-`test-public-audit`.

**לא נבדק מול שירותים אמיתיים:** שליחה ב-Resend, וקריאת מיקום מגוגל בהשלמת העסקים.

## חלק 176 – דשבורד חדש, שלב 2: "האתר שלי" ועורך האתר

**מה זה.** השלב השני של הדשבורד החדש (חלק 174), לפי אב-הטיפוס המאושר ו-`design-research/actions/actions.md` (סעיפים 1, 2.2, 5): כל מה שבאזור "האתר שלי" עובד עכשיו מתוך הדשבורד או פותח את העורך באותה לשונית, ישר בכלי הנכון. אין שינוי בחיוב, בתשלום, בקופונים או בהרשאות.

**קישורים ישירים לעורך.** `/p/<slug>?edit=1&focus=colors|hero-image|services|contact|gallery|logo|faq|texts` (ועוד `category`, `languages`, `sections`, `refresh`, `google-photos`) פותח את העורך באותה לשונית: כלי שיש לו חלונית נפתח, וחלק באתר (שירותים, שאלות, גלריה, טקסטים) נגלל אליו עם הסבר קצר איפה נוגעים. focus לא מוכר פשוט מתעלם. אחרי הפתיחה הפרמטרים יורדים מהכתובת. "חזרה לדשבורד" חוזר ל-`/dashboard?area=site&site=<id>` (עמוד לחיפוש חוזר לאתר שלו). הכללים ב-`client/src/dashboard/v4/editorLink.ts`.

**העורך: כלים עם שמות.** במקום העיגולים בלי שמות: פס תחתון עם "חזרה לדשבורד", "כלים", "ביטול" ו"שמירת השינויים", וגיליון "כלים" עם שמות ושורת הסבר: שמירת השינויים · חזרה לדשבורד · פרטי קשר · צבעים · לוגו · סוג העסק · שפות · עדכון האתר לפי פרטי העסק · ניסוח חדש לכותרת (קרדיט אחד) · ניסוח מחדש של כל האתר (6 קרדיטים). קרדיטים תמיד במילים (`lib/creditWords.ts`). כל חלונית (צבעים, לוגו, סוג העסק, שפות, שיפור ניסוח) היא גיליון מלמטה בטלפון ולוח בצד במחשב, עם X של 44px ו-Escape, והיא נעצרת מעל הפס כך ש"שמירת השינויים" נשאר נגיש. כפתור הוואטסאפ הצף מוסתר בזמן עריכה. על האתר עצמו תגיות צהובות עם שמות: "החלפת תמונה" ו"צבעים" על התמונה הראשית, "לשפר ניסוח" ליד השירותים (ניסוח מחדש של שירות אחד, קרדיט אחד, נשמר מיד). פס הטיוטה מדבר על "האתר עוד לא פורסם" ו"פרסום האתר". הקוד: `client/src/pages/editor/EditorTools.tsx`.

**צבעים מהדשבורד.** "צבעים" ב"האתר שלי" ובקיצור בבית פותח גיליון: 6 הערכות המוכנות, "מהלוגו" (אותו `POST /api/landing/:id/logo-colors`), תצוגה מקדימה קטנה של האתר שמשתנה בזמן הבחירה, אזהרת קריאוּת עם "התאמה אוטומטית", ושמירה ב-`PATCH /api/landing/:id`. "צבע אחר…" פותח את העורך ב-`focus=colors`. העורך והגיליון כותבים את הצבעים דרך אותה פונקציה (`lib/siteColors.ts`).

**גיליון פרטי קשר אחד.** `client/src/dashboard/v4/sheets/ContactSheet.tsx` (מיוצא, גם לאזור "גוגל"): טלפון, "אותו מספר לוואטסאפ" (וואטסאפ נפרד כשמורידים את הסימון), מייל, כתובת, שעות והכפתור הראשי. נפתח מ"האתר שלי", מהקיצורים "טלפון ווואטסאפ" ו"שעות פתיחה" בבית, ומכלי "פרטי קשר" בעורך (שם השמירה מצטרפת לשאר השינויים שמחכים). בחשבון שהאתר שלו מחובר לכרטיס בגוגל: הטלפון נשמר דרך פרטי העסק (הכרטיס והאתר יחד), לשעות יש בתוך הגיליון את עורך השעות של הכרטיס, והכתובת מוצגת לקריאה בלבד. הכללים ב-`sheets/contactForm.ts`, אותם כללים כמו העורך, והשרת בודק שוב.

**שירותים באתר.** גיליון "שירותים באתר": הוספה, הסרה, הזזה למעלה ולמטה, ו"שיפור הניסוח · קרדיט אחד" לשירות (הניסוח מחדש הקיים של העורך, עם "החזרת הנוסח הקודם"). עד 12 שירותים, וגם השרת בודק (`src/shared/servicesEdit.ts`, עותק זהה ב-`client/src/lib/`). בחשבון עם פרטי עסק מאושרים זו רשימה אחת עם השירותים בגוגל (עם שיפור הניסוח של הכרטיס).

**"זה האתר של העסק" (GX-07).** `POST /api/landing/:id/business-page` (בעלים בלבד): אתר קיים נהיה האתר של העסק בגוגל (ביקורות, טלפון ושעות מהכרטיס, תמונות, "עדכון האתר לפי פרטי העסק"). נשמר כשורה ביומן (`business_page_set`, `page:<id>`), ו-`businessPageId` קורא אותה לצד `page_created`, החדשה קובעת. בודק שהאתר של החשבון (אחרת "לא נמצא"), שהוא לא עמוד לחיפוש, ושיש קידום בגוגל. אם יש אתר כלול במנוי שנתבע, הוא נשאר האתר של העסק והבקשה נענית בהסבר (409), כדי לא לגעת בחיוב. פעם שנייה לא משנה כלום. בדשבורד: שורה תחת "עוד אפשרויות" עם "?" וגיליון אישור שבודק קודם אם זה כבר האתר.

**הסתרת האתר מלקוחות.** `POST /api/landing/:id/pause {paused}` (בעלים בלבד, לשני המוצרים). לא סטטוס ולא חיוב: הפרסום, החידוש והמנוי ממשיכים. מבקר מקבל "האתר בהפסקה קצרה" עם שם העסק וכפתור חיוג (410 עם `{paused, business_name, phone}` בלבד), בלי תצוגה מקדימה בוואטסאפ, בלי מפת האתר ובלי טופס פניות. עמודים לחיפושים הולכים אחרי האתר. הבעלים רואים את האתר עם פס "האתר מוסתר מלקוחות" וקישור להחזרה, ובדשבורד שורה מודגשת "החזרת האתר ללקוחות".

**מיגרציה 067** (`migrations/067_site_pause.sql`): עמודה `landing_pages.paused_at`, אינדקס חלקי, RLS ENABLE + FORCE. אפשר להריץ שוב. לפניה הכול עובד כמו קודם (אף אתר לא מוסתר), והכפתור עונה שהאפשרות תיפתח בקרוב.

```sql
ALTER TABLE public.landing_pages ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_landing_pages_paused ON public.landing_pages (id) WHERE paused_at IS NOT NULL;
ALTER TABLE public.landing_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landing_pages FORCE ROW LEVEL SECURITY;
NOTIFY pgrst, 'reload schema';
```

**עמודים לחיפושים בעיצוב של האתר (GX-15).** עמוד לחיפוש מוצג בעיצוב החדש כמו האתר, ובזמן הקריאה מקבל את הצבעים, הגופנים והלוגו הנוכחיים של האתר (`src/services/childDesign.ts`), וגם את פרטי הכרטיס והביקורות של האתר כשהוא האתר של העסק. הטקסטים שלו נשארים שלו. `?design=1` עדיין מחזיר את העיצוב הקודם. שפות נשארות באתר הראשי.

**שיתוף ומספרים.** ראש האזור מראה "X צפיות · Y פניות החודש" ו"שיתוף האתר" גם למנויי קידום.

**בדיקות.** `scripts/test-v4-site.ts`: קריאת הקישורים לעורך וחזרה, הסתרה (בעלות, עמוד לחיפוש, לפני המיגרציה, פעם שנייה), מה מבקר מקבל, "זה האתר של העסק" (בעלות, אתר של חשבון אחר, עמוד לחיפוש, בלי קידום, אתר כלול, פעם שנייה), כללי גיליון פרטי הקשר (גם המסלול דרך גוגל), שירותים, צבעים ו-GX-15. עודכנו `test-dashboard-areas.ts` (סטטוס `done` ב-`parity.json`, GX-24 חדש) ו-`test-design-choice.ts`.

**נבדק רק עם API מדומה:** צילומים ב-390 וב-1440 (`lando-shots/v4-stage2/`): האזור לשני המוצרים, גיליונות הצבעים, פרטי הקשר (גם עם גוגל), השירותים, ההסתרה ו"זה האתר של העסק", העורך עם הכלים, החלוניות והקישורים הישירים, הדף "האתר בהפסקה קצרה" ועמוד לחיפוש בעיצוב החדש. לא נבדק מול השרת והנתונים האמיתיים.
## חלק 177 – דשבורד חדש, שלב 3: גוגל, ביקורות, עוד, והפסקה זמנית של Pagey

**גוגל.** השורות של הכרטיס (שעות וחגים, טלפון, שירותים עם "שיפור הניסוח" ו"אתם מציעים גם את אלה?", אזורי שירות, תיאור, תמונות, פוסטים) נשארות שורות עם תגית מצב ("בגוגל" / "שונה בגוגל" / "להשלים") וגיליון אחד לכל שורה, עם עורכי השדות הקיימים. חדש:
- **פוסט על מבצע או חדשה:** כותבים שורה אחת, Pagey מנסח, קוראים ומשנים, "אישור הפוסט", ואפשר "פרסום הפוסט עכשיו". `POST /api/seo/posts/promo/draft {line}` (לא שומר; עד 10 בשעה), `POST /api/seo/posts/promo {text}` (מחליף את הפוסט שמחכה או מוסיף אחד, מאושר, יוצא בסבב הבא). השורה של בעל העסק היא העובדה החדשה היחידה: אותו מסנן של הפוסט השבועי (`cleanPost`) מוריד כל מבצע, מחיר, מספר או הבטחה שלא נכתבו בה.
- **החיבור לגוגל:** מסך של v4 במקום `GbpCard`: חיבור מחדש, החלפת הכרטיס, חיבור עם חשבון גוגל אחר (עם אישור), וניתוק (עם אישור ו-"?"). "חשבון אחד = עסק אחד", כרטיס שלא תואם, וחשבון בלי כרטיס.
- טלפון ושעות עדיין בעורכים הקיימים. TODO: לעבור לגיליון פרטי הקשר המשותף של שלב 2 אחרי המיזוג.

**ביקורות.** רשימה של v4 במקום `ReviewDraftsCard`: לכל ביקורת אישור · עריכה · בלי תשובה. הניסוח לפי `canPublish`: כשאי אפשר לפרסם מכאן הכפתור הוא "העתקת התשובה", שום מקום לא מבטיח פרסום, ומוצעת שורה "חיבור הכרטיס בגוגל" (`v4/replies.ts`). "אישור כל התשובות לביקורות הטובות (N)" כשורה בהקשר. "הכנת תשובות לביקורות ישנות" כשורה בהקשר, עם מצב שגיאה גלוי. **ענינו לאחרונה ›**: מסך חדש עם התשובות שעלו לגוגל ומה ענינו, `GET /api/seo/review-drafts/recent`.

**עוד.** "מה Pagey עושה לבד" במסך של v4: בחירה ברורה לכל דבר (פוסט שבועי, תשובות לביקורות, האתר בכפתור "אתר", תמונות מהאתר לכרטיס), ו**הפסקה זמנית של Pagey** (חדש): שום דבר לא עולה לגוגל לבד עד שמחזירים (פוסטים, תשובות תודה ותשובות שאושרו בתור). בזמן ההפסקה התשובות לביקורות של 1-3 כוכבים עדיין מוכנות ומחכות. "פרסום עכשיו" של בעל העסק עובד. `PUT /api/seo/automation {paused: true|false}`, ו-`GET /api/seo/automation` מחזיר `pausedAt`. כשלא ניתן לקרוא את המצב, הסריקות מתייחסות לחשבון כמושהה. בהגדרות וחיוב: "קבלות וחשבוניות" ו"שינוי המייל לכניסה" מסומנים "בקרוב" (אין עדיין קבלות במוצר, ושינוי מייל הוא התחברות). כרטיסי המנוי והחיוב לא השתנו.

**מנוי בלי כרטיס בגוגל (GX-08).** בבית, בשלב החיבור: "אין לכם כרטיס בגוגל?" (מדריך: business.google.com/create, אימות של כמה ימים) ו"כתיבת פרטי העסק ידנית" (שם, סוג מהרשימה, עיר, טלפון, וואטסאפ, שירותים, שעות, תיאור). `POST /api/seo/truth/manual` (בעלים בלבד) בודק לפי כללי האשף (`src/shared/manualBusiness.ts`, עותק זהה ב-`client/src/lib/`), שומר פרטים מאושרים עם `source: 'manual'` ובלי מיקום, כך שאפשר ליצור את האתר הכלול מיד. כשגוגל מתחבר, הפרטים מתאחדים עם של גוגל ומחכים לאישור אחד, ואז מתחילים הפוסטים. לחשבון כזה לא מוצג "אשרו שוב שנפרסם בשמכם", ולא "החיבור נותק".

**מיגרציה 068** (`migrations/068_automation_pause.sql`): עמודה `seo_automation.paused_at`. RLS ENABLE + FORCE. אפשר להריץ שוב. לפני שהיא רצה: אף חשבון לא מושהה, והשהיה עונה "תיפתח בקרוב".

**הוסרו מ-v4:** `GbpCard` ו-`ReviewDraftsCard` (המסכים הישנים profile ו-reviews). הדשבורד הקודם נשאר רק דרך "לדשבורד הקודם".

**בדיקות.** `scripts/test-v4-google-reviews.ts`: ההשהיה בשלוש הסריקות, בדיקת הפרטים הידניים ויצירתם (כולל אתר שעובר את כללי האשף), האיחוד עם גוגל, ניסוח בלי הבטחת פרסום, ומסנן פוסט המבצע. עודכן `parity.json` (GX-08 ו-V4-01 עד V4-05). צילומים ב-390 וב-1440 עם API מדומה. לא נבדק מול השרת והנתונים האמיתיים.

## חלק 184 – חתימה על תשובות לביקורות: בלי "צוות" לעסק של אדם אחד

**הבאג (לקוחה אמיתית, סטודיו לגבות של אישה אחת):** התשובות של Pagey לביקורות בגוגל נחתמו "צוות Stella" ודיברו בלשון רבים. המקורות: תשובת התודה האוטומטית (`autoReplies.service.ts`), הטיוטות (`reviewAlerts.service.ts`), השלמת ביקורות ישנות (`reviewCatchup.service.ts`), ושלוש ההנחיות למודל ("first person plural"). כשמפתח ה-AI בשרת לא היה תקף, כל התשובות היו מהתבניות, כולן עם "צוות".

**מה השתנה.** מודול אחד, `src/shared/replyVoice.ts` (עותק זהה ב-`client/src/lib/replyVoice.ts`, הבדיקה נכשלת אם הם שונים):
- **חתימה וקול לכל עסק:** `reply_signature` (טקסט חופשי, עד 40 תווים, בלי קישורים) ו-`reply_voice` (`solo` אדם אחד / `team` צוות). בחירה של הבעלים תמיד גוברת.
- **ברירת המחדל = זיהוי מהעסק:** `classifyBusiness(name, category)` מרשימות מילים: מרפאה/קליניקה/מרכז/משרד/חברת/בע"מ/רשת/מסעדה/סניף/ושות'/צוות → צוות, רשמי; גבות/ציפורניים/איפור/קוסמטיקה/מאמנת/מטפלת/מורה פרטי/צלמת, או שם קצר בלי מילה מוסדית → אדם אחד, אישי; ד"ר/עו"ד → רשמי. כשהביטחון נמוך (מתחת ל-0.7) ויש מפתח: קריאה אחת ל-`claude-haiku-4-5` על השם והקטגוריה, והתוצאה נשמרת על העסק (`reply_voice_inferred`, `reply_formality_inferred`) בנפרד מבחירת הבעלים. בלי מפתח ובלי ביטחון: ניסוח ניטרלי, בלי "אנחנו" ובלי "צוות", חתום בשם העסק.
- **הנוסח:** צוות = הנוסח הקודם, חתום "— צוות <העסק>" (או החתימה של הבעלים). אדם אחד / ניטרלי = אותם רעיונות בלי "אנחנו/נשמח" ובלי פעלים בגוף ראשון שיש להם מין ("שמחה/שמח", "מחכה", "מצטער/ת"): "כיף לשמוע", "הדלת תמיד פתוחה", "צר לי", "אשמח" (עתיד, זהה לגבר ולאישה). אישי = "דנה, תודה…", רשמי = "שלום דנה, תודה…". החתימה תמיד בסוף: ` — <חתימה או שם העסק>`.
- **המודל:** שורת `Voice:` בהנחיה (מחוץ ל-`<data>`), איסור על "צוות" אם העסק לא צוות, ו"אל תחתום". אחרי המודל: `finishModelReply` מסיר חתימה שהמודל כתב ושם את שלנו; טיוטה שעדיין מדברת על "צוות" בעסק שאינו צוות נזרקת ובמקומה התבנית שלנו.
- **"פרסם" של הבעלים** שומר עכשיו בשורה את הטקסט שעלה באמת (`draft`), כך ש"ענינו לאחרונה" מראה את מה שבגוגל.

**בדשבורד (v4 › ביקורות › עוד אפשרויות › "איך לחתום על התשובות"):** "זיהינו סגנון אישי/רשמי…", בחירה "כמו שזיהינו / אדם אחד / צוות", שדה חתימה, ותצוגה חיה של תשובה ל-5 כוכבים. `GET/PUT /api/seo/businesses/:id/reply-voice` (בעלים וחבר צוות, ב-`EDITOR_ROUTES`).

**תיקון תשובות שכבר פורסמו:** `POST /api/admin/reviews/fix-signatures {dryRun = true, businessId?, limit = 50 (עד 500)}`. התשובות נמצאות ב-`review_reply_drafts` עם `status = 'published'` (תודה אוטומטית `auto = true`, טיוטות שהבעלים אישרו, ותור ההשלמה `queued_at`). נוגעים רק בתשובה ש: העסק לא צוות; הטקסט השמור נגמר בדיוק ב-" צוות <שם העסק>" אחרי סוף משפט; התשובה בגוגל עכשיו זהה בדיוק לטקסט השמור (בעלים שערכו או ענו אחרת לא נדרסים); והמיקום הוא המחובר. משפט צוות שלנו מוחלף בתאום האישי שלו, כל גוף אחר נשאר וחתימה בלבד מתחלפת. במצב אמיתי: לא בזמן שקט (לילה/שבת/חג, 409), אחת לשנייה, עוצר ב-429, ורושם `draft` ו-`signature_fixed_at`. התשובה מחזירה ספירות ו-`items` עם before/after.

**מיגרציה 069** (`migrations/069_reply_signature.sql`): חמש עמודות ב-`seo_businesses` (`reply_signature`, `reply_voice`, `reply_voice_inferred`, `reply_formality_inferred`, `reply_inferred_at`) עם CHECK, ו-`review_reply_drafts.signature_fixed_at`. RLS ENABLE + FORCE. אפשר להריץ שוב. לפני שהיא רצה: הזיהוי ממילים בלבד, בלי שמירה, וההגדרה אומרת שהשמירה עוד לא פעילה.

**בדיקות.** `scripts/test-reply-voice.ts`: המסווג (Stella, "מרפאת שיניים ד"ר טפירו לאה", "משרד עו"ד כהן ושות'", "רונית – קוסמטיקה" ועוד), קריאת המודל רק בביטחון נמוך ותשובה פגומה/כשל, בחירת הבעלים גוברת, כל התבניות בלי "צוות" ובלי פעלים ממוגדרים, צוות שומר את הנוסח, הסרת החתימה של המודל, תיקון תשובות ישנות, המתכנן (נערך/נמחק/מיקום אחר/לא שלנו), ריצה יבשה, הגבלה, השהיה, עצירה ב-429 ושבת. עודכנו `test-auto-replies.ts`, `test-review-alerts.ts`, `test-review-catchup.ts`.

**מה לעשות בשרת:** להריץ את מיגרציה 069. אחר כך `POST /api/admin/reviews/fix-signatures` עם `{}` (ריצה יבשה), לעבור על `items`, ואז `{"dryRun": false}`.

## חלק 185 – לשונית "כלי תחזוקה" באדמין: הרצת תיקונים חד פעמיים בלי DevTools

**למה:** שלושת התיקונים החד פעמיים (חלקים 175, 182, 184) רצו רק מקונסולת הדפדפן. עכשיו יש להם לשונית בדף הניהול (`/admin` → "כלי תחזוקה", `client/src/components/admin/MaintenanceTab.tsx`). בלי שינוי בשרת: אותם endpoints, דרך `adminFetch` (התחברות + סיסמת הפאנל).

**כרטיס לכל כלי:**
- **תיקון חתימות בתשובות לביקורות** – `POST /api/admin/reviews/fix-signatures`. אפשר להגביל לעסק אחד (מזהה). הטבלה: חשבון, מה יקרה (יתוקן / לא משתנה ולמה), הטקסט לפני ואחרי.
- **חיתוך מסגרת מלוגואים קיימים** – `POST /api/admin/logos/trim`. הטבלה: הדף (קישור), מה יקרה, גודל עכשיו וגודל אחרי. "להמשיך לעוד 50" מריץ בדיקה על העמוד הבא (`afterId` = `lastId`).
- **השלמת רשומות עסקים** – `POST /api/admin/seo/backfill-businesses`. הטבלה: חשבון ומה יקרה. אין דפדוף בשרת (`limit` בלבד), אז בוחרים כמה בכל פעם (עד 200).

`POST /api/admin/seo/gbp-diagnose` לא נכנס: הוא אבחון לקריאה בלבד ויש לו כבר מסך משלו.

**הזרימה:** "בדיקה (לא משנה כלום)" שולחת `dryRun: true` ומציגה ספירות וטבלה. רק אחרי בדיקה עם משהו לשנות נדלק הכפתור האדום "לבצע את השינויים (N)", ולפניו חלון אישור שמסביר מה ישתנה ושאין ביטול אוטומטי. הביצוע שולח בדיוק את אותו גוף של הבדיקה שמוצגת עם `dryRun: false` (שינוי בהגדרות מוחק את הבדיקה). אחרי ביצוע הכפתור כבוי עד בדיקה חדשה. בדפדוף, הביצוע חל רק על העמוד שמוצג.

**שגיאות בעברית:** 409 (לילה/שבת/חג) – "עכשיו לילה, שבת או חג... הבדיקה עובדת גם עכשיו"; 429 – הודעת השרת או "נסו שוב בעוד דקה"; 400 – הודעת השרת; 500 בבדיקה – "שום דבר לא השתנה", ובביצוע – "ייתכן שחלק נשמר, להריץ בדיקה שוב". גוגל עוצר ב-429 באמצע תיקון החתימות – מוצגת הערה. כפתורים ושדות בגובה 48px לפחות.

**צילומי מסך** (API מדומה, 1280): `lando-shots/admin-maint/`.

## חלק 186 – "יצירת תמונה חדשה עם AI" בונה את ההנחיה בשרת, לפי סוג העסק (לא עוד פיצה למרפאת שיניים)

**הבאג (לקוחה אמיתית, מרפאת שיניים):** "יצירת תמונה חדשה עם AI" בעורך יצרה תמונה של פיצה. העורך מילא מראש הנחיה בעברית (`<שם העסק> - תמונה מקצועית לגלריה`, ולשירותים `<שם> - תמונה מקצועית`), והשרת שלח אותה כמעט כמו שהיא ל-Flux ב-fal.ai. Flux לא מבין עברית, אז יצא אוכל אקראי. גם בעלי עסקים שכתבו בעצמם כתבו בעברית.

**התיקון (בשרת, כך שכל לקוח וכל טקסט בטוחים):** `src/services/aiImagePrompt.ts`, פונקציה `buildRegenImagePrompt`:
- **סוג העסק:** הקטגוריה השמורה בדף (או זיהוי מהטקסט אם היא "כללי"), ובתוכה נישה מדויקת מהטקסט של העסק (שם, תיאור, טקסט בעל העסק, כותרות הדף והשירותים): שיניים, פיזיותרפיה, טיפול רגשי, מרפאה; גבות וריסים, ציפורניים, מספרה, ספא, קוסמטיקה; עורך דין, הנהלת חשבונות, נדל"ן, אדריכלות, משרד; בית קפה, מאפייה, מסעדה; אינסטלציה, חשמל, ניקיון, גינון, שיפוצים; צילום, אירועים, מוזיקה, אמנות; כושר, לימודים, חיות, עמותה; ובלי התאמה – "bright modern small business interior". נישה מדויקת גוברת על הכללית של הקטגוריה (שיניים לפני "מרפאה").
- **סוג המקום בדף:** hero = חלל רגוע ומואר של העסק הזה; gallery = פרט רלוונטי; service = השירות (בסגנון הקיים של הסט: צילום או אייקון תלת ממד בצבע הדף).
- **הטקסט של בעל העסק הוא רק רמז (לא חובה).** אנגלית – משתמשים בו כמו שהוא. שפה אחרת – קריאה אחת ל-`claude-haiku-4-5` שמתרגמת לנושא קצר באנגלית ומחויבת לסוג העסק (בלי אוכל אם העסק לא אוכל). placeholder כמו `<שם> - תמונה…` לא נשלח למודל בכלל. אם הקריאה נכשלה – מפת הסצנות הקבועה. בלי מטמון.
- **תמיד בסוף:** photorealistic, בלי טקסט, בלי לוגו, בלי סימני מים, בלי פנים בתקריב; ולעסק בריאות גם הכלל הרגוע הקיים (בהיר, אור יום, בלי אנשים).
- **בדיקת שפיות:** אם העסק לא אוכל וההנחיה הסופית מזכירה אוכל (pizza, bread, dish, plate, cake, coffee…) – נבנית מחדש ממפת הסצנות.
- **יצירת דף וסט מלא:** `buildImageSetPrompts` – אותו builder ביצירת הדף (תמונות AI ראשונות) ובסט המלא בעורך, גם ל-hero (ההנחיה שכתב ה-AI באנגלית נשמרת אם היא עוברת את בדיקת האוכל; חסרה או לא באנגלית – נבנית, כך ש-hero תמיד נוצר) וגם לשירותים (כותרת שירות בעברית לא מגיעה ל-Flux). `buildServiceImagePrompt` עבר לאותו קובץ בלי שינוי.

**בעורך:** אין יותר מילוי מראש. השדה "מה תרצו לראות בתמונה? (לא חובה)" ריק, עם הסבר שאפשר להשאיר ריק, והכפתור פעיל גם בלי טקסט. נשלחים `slot` והטקסט (אם יש); `prompt` בשרת כבר לא חובה.

**קרדיטים:** ללא שינוי – יורדים לפני היצירה, ומוחזרים אם היצירה או השמירה נכשלו.

**בדיקות:** `scripts/test-ai-image-prompt.ts` – גלריה של מרפאת שיניים עם ה-placeholder בעברית → dental/clinic ובלי אוכל (וגם כשה"מתרגם" מחזיר פיצה); סטודיו גבות; מסעדה שומרת על אוכל; רמז באנגלית שקשור לעסק נשמר; כשל AI → מפה; כותרת שירות בעברית לא מגיעה ל-Flux.

## חלק 187 – בבית: כמה פנו אליכם (באמת), "בוצע" / "תזכירו לי בעוד שבוע" במשימה, ומרווחים נוחים בטלפון

### 1. מרווחים בטלפון (375px)
**הבעיה:** כרטיסים נפרדים נדבקו זה לזה (האתר שלי: כרטיס האתר ורשימת השינויים; ביקורות: שתי רשימות צמודות; בית: הקיצורים והשורה "השבוע עשיתי"), ומרווחים שונים בכל מסך (8/10/12/14px).
**התיקון (`client/src/dashboard/v4/v4.css`):** סקאלה אחת ב-`.v4`: `--v4-gap: 20px` בין כרטיסים, `--v4-gap-sm: 12px` בתוך קבוצה, `--v4-sec: 28px` מעל כותרת קטע, `--v4-pad: 16px` ריפוד פנימי מינימלי. כלל זרימה אחד: כל כרטיס (או בלוק בגודל כרטיס) שבא אחרי כרטיס באותה עמודה מקבל `--v4-gap`, בכל המסכים; מכולות שמרווחות בעצמן (grid/flex gap) לא מקבלות תוספת. כל ה-paddings/margins הקבועים (שורות, באנרים, ביקורות, פניות, כרטיס האתר, קבוצות, "עוד אפשרויות") עברו לטוקנים. שורות ברשימות: 12px למעלה/למטה (68px לפחות).
**צילומים לפני/אחרי:** `lando-shots/home-value/before-*` ו-`after-*` (כל אזורי v4, שני סוגי החשבון).

### 2. "פניות ב-30 הימים האחרונים" בבית
`GET /api/me/value-summary` (`src/services/valueSummary.ts` – הכללים, טהור ונבדק; `valueSummary.service.ts` – קריאה ממסד הנתונים ומגוגל). ההגדרות המדויקות:
- **תקופה:** 30 הימים האחרונים לפי שעון ישראל – מ-00:00 של לפני 29 ימים ועד עכשיו.
- **האתר:** טפסים שנשלחו מדפי Pagey (טבלת `leads`, עם פרטי קשר) + לחיצות על כפתורי וואטסאפ וחיוג (`lead_events` whatsapp/call, בלי בדיקות smoke), כולל אותן לחיצות מקוד המעקב באתר החיצוני של בעל העסק. לחיצות מייל וקישורים חיצוניים לא נספרים. לחיצה נקראת "לחיצה", לא "שיחה". האתר נכלל רק אם היה דף שפורסם (או אתר חיצוני עם לחיצות).
- **גוגל:** Business Profile Performance API, ערכים יומיים. בכותרת: `CALL_CLICKS` ("לחיצות על חיוג מגוגל") ו-`BUSINESS_CONVERSATIONS` ("הודעות מגוגל"). אם גוגל דוחה את מדדי ההודעות/ההזמנות (400) – מבקשים שוב בלעדיהם, וההודעות "לא נמסרו" (לא 0). מחוץ לכותרת, בשורה "עוד מגוגל": `WEBSITE_CLICKS`, `BUSINESS_DIRECTION_REQUESTS`, `BUSINESS_BOOKINGS` (אם >0), וצפיות בכרטיס (impressions חיפוש + מפות).
- **פיגור:** "נתוני גוגל עד <תאריך>" = היום האחרון שבו גוגל שלחה ערך שאינו 0 באיזשהו מדד (לא כולל היום). חלק גוגל סופר רק עד התאריך הזה. אין הערכה או השלמה.
- **כותרת:** טפסים + לחיצות באתר + לחיצות חיוג מגוגל + הודעות מגוגל, רק מהחלקים שנכללו. כניסות לאתר מגוגל לא בכותרת (אותו אדם שנכנס ומילא טופס לא נספר פעמיים). הצ'יפים תמיד מסתכמים לכותרת.
- **גוגל חסר:** לא מחובר / נותק / לא נבחר עסק / גוגל לא ענתה / אין נתונים – מוצג רק האתר, עם משפט שגוגל לא כלול ולמה (וכפתור חיבור). לעולם לא 0 כאילו אמיתי. לקוח דפים בלבד רואה רק את האתר, בלי אזכור גוגל.
- **השוואה:** "ב-30 הימים שלפני כן" – אותם חלונות בדיוק 30 יום אחורה (אותו אורך), רק אם האתר היה חי לאורך כל החלון הקודם וגוגל שלחה נתונים עליו. אחרת – אין השוואה.
- **מטמון:** סדרות גוגל נשמרות בזיכרון 6 שעות לחשבון (כשל – 10 דקות), בקשות במקביל חולקות קריאה אחת; משתמשים במיקום השמור בחיבור (בלי סריקת חשבונות). ספירות האתר חיות.
- "?" מסביר בדיוק מה נספר בחשבון הזה. בבית של לקוח דפים הוסר הכרטיס "פניות החודש" (הגדרה אחרת – החודש הקלנדרי עם לחיצות מייל), כדי שלא יוצגו שני מספרים שונים.

### 3. "בוצע" / "תזכירו לי בעוד שבוע" במשימה של Pagey
`GET /api/me/tasks`, `PUT /api/me/tasks/:key {action: done|snooze|clear, sig}`, `POST /api/me/tasks/send_review_link/signal {via}`. הכללים במקום אחד: `client/src/dashboard/v4/taskState.ts`:
- **send_review_link** – מופיעה רק אם ב-14 הימים האחרונים: לא נשלחה בקשת ביקורת ללקוח (`review_requests.sent_at/followup_sent_at`), הקישור לא הועתק / נשלח בוואטסאפ / הוצג כקוד / השלט להדפסה לא נפתח (נרשם מ"ביקורות", מ-ReviewKit ומדף השלט), ולא נכנסה ביקורת חדשה בגוגל (`review_reply_drafts.review_created_at`). "בוצע" – שקט ל-30 יום. (קודם: הופיעה כל עוד לא נשלחה החודש בקשה דרך הרשימה האישית בלבד – ולכן הופיעה כל הזמן למי ששולח קישור בדרכים אחרות.)
- **reply_inquiry** – "בוצע" עד שמגיעה פנייה חדשה אחרי הלחיצה; פנייה חדשה שוברת גם את "תזכירו לי".
- **approve_replies / approve_post** – "בוצע" כל עוד אותו מצב (אותו מספר תשובות / אותו פוסט).
- **publish_draft / create_page** – 30 יום.
- **תזכירו לי בעוד שבוע** – 7 ימים, לכל אחת.
- **reconnect / resume / finish_setup** – בלי כפתורים ואי אפשר לדלג: זו חסימה אמיתית שנבדקת חיה ונעלמת לבד כשמתוקנת.
משימה מסומנת מפנה מקום לבאה בתור. לפני המיגרציה – אין כפתורים, והתזכורת לביקורות עדיין משתמשת בבקשות ובביקורות.

**מיגרציה 070** (`migrations/070_account_task_state.sql`): טבלה `account_task_state` (owner_email, task_key, done_at, done_sig, snoozed_until, signal_at, signal_via, updated_by, updated_at), מפתח (owner_email, task_key), CHECK על המפתחות וה-via. RLS ENABLE + FORCE, בלי policies. אפשר להריץ שוב.

**צוות:** ארבעת ה-endpoints ב-`EDITOR_ROUTES` (חבר צוות עובד על הבית של בעל החשבון), וה-header של החשבון נשלח אליהם (`client/src/lib/actingAccount.ts`). `/api/me/email-prefs` נשאר אישי.

**בדיקות:** `scripts/test-value-summary.ts` (ימים וגבולות בשעון ישראל כולל מעבר שעון, פיגור גוגל, בלי ספירה כפולה, גוגל חסר/נכשל/בלי נתונים, השוואה רק עם נתונים מלאים, ניסיון חוזר בלי מדדי ההודעות, הצ'יפים = הכותרת, מספר עם פסיק אלפים בכיוון נכון), `scripts/test-task-state.ts` (התזכורת לביקורות, מתי כל משימה חוזרת, אי אפשר לדלג על חסימה, הבדיקות בשרת, המיגרציה, ה-header). עודכן `test-team-access.ts`.

**צילומים** (375, API מדומה): `lando-shots/home-value/` – `after-seo-home` (גוגל מחובר), `after-seo-nogoogle-home` (לא מחובר), `after-pages-home` (דפים בלבד), `after-seo-home-value-help` (ה-"?"), `after-seo-task-home-task*` (לפני, אחרי "תזכירו לי", אחרי "בוצע").

**מה לעשות בשרת:** להריץ את מיגרציה 070.
