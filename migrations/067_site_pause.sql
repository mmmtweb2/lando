-- 067: "הסתרת האתר מלקוחות" / "החזרת האתר ללקוחות" (README part 176, dashboard v4 stage 2).
--
-- The owner can take a site off the air for a while without deleting it and without touching billing:
-- `paused_at` is set when the owner hides it, NULL when it is open. It is NOT a status: a paused site stays
-- 'published' (or 'draft' / 'frozen'), so publishing, renewal, the included-page reconcile and the draft sweeps
-- keep working exactly as before, and a hidden site is still renewed / still paid for. Only what a VISITOR gets
-- changes: the public read (GET /api/landing/:slug) answers 410 with { paused: true, business_name, phone } and the
-- page shows "האתר בהפסקה קצרה" with the business's phone; link previews, the sitemap and the contact form treat
-- it like an unpublished page. The owner (and team members) still see and edit the whole site.
-- Search pages under a site (parent_id) follow their parent's pause at read time, like they follow its status.
--
-- Security: landing_pages already has RLS ENABLE + FORCE (migration 007); repeated here so this file is safe on
-- its own. No policy is added (backend service role only). Safe to re-run; no existing row changes.
-- The code works before this runs: the column is read with a fallback, and the hide button answers that the
-- option opens soon instead of pretending to save.

ALTER TABLE public.landing_pages ADD COLUMN IF NOT EXISTS paused_at TIMESTAMPTZ;

-- the sitemap and the public read filter on it; most rows are NULL, so a partial index stays tiny
CREATE INDEX IF NOT EXISTS idx_landing_pages_paused ON public.landing_pages (id) WHERE paused_at IS NOT NULL;

ALTER TABLE public.landing_pages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.landing_pages FORCE ROW LEVEL SECURITY;

-- PostgREST caches the column list; ask it to reload so the column is usable right away.
NOTIFY pgrst, 'reload schema';
