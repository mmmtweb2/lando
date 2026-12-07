// Marketing funnel for the admin panel (README part 161). Pure: the controller loads the rows, this counts.
//
// Steps, in order:
//   audit_started   free audit started      (journey_events 'audit_started', distinct anonymous visitors)
//   audit_completed free audit completed    (journey_events 'audit_completed', distinct anonymous visitors)
//   signed_up       account created         (user_profiles.created_at)
//   connected       Google business linked  (gbp_connections row, any status)
//   paid            paid anything           (payments 'paid', Pagey SEO subscription charge, or manual premium)
//   active30        still active 30 days after the first payment (active SEO access or a live published page)
//
// The two audit steps are anonymous and counted by the week the event happened; the account steps are a
// cohort by sign-up week (an account that signed up in week W and paid later still counts in week W).
// Source = the first-touch source: user_profiles.signup_source (migration 059), else the journey's
// utm_source/source, else "referral" for a ?ref= signup, else "לא ידוע". Audits: the event's attribution,
// "direct" when it carried none.

export const UNKNOWN_SOURCE = 'לא ידוע';
export const STEP_KEYS = ['audit_started', 'audit_completed', 'signed_up', 'connected', 'paid', 'active30'] as const;
export type StepKey = (typeof STEP_KEYS)[number];
export const STEP_LABELS: Record<StepKey, string> = {
  audit_started: 'התחילו בדיקה חינמית',
  audit_completed: 'סיימו בדיקה',
  signed_up: 'נרשמו',
  connected: 'חיברו עסק בגוגל',
  paid: 'שילמו (קידום בגוגל / דף)',
  active30: 'עדיין פעילים אחרי 30 יום',
};
type Counts = Record<StepKey, number>;
const zero = (): Counts => ({ audit_started: 0, audit_completed: 0, signed_up: 0, connected: 0, paid: 0, active30: 0 });

export interface AuditEventR { event: string; anon_id: string | null; source: string | null; utm_source: string | null; created_at: string }
export interface ProfileR { email: string; created_at: string | null; signup_source?: string | null; referred_by_code?: string | null }
export interface JourneySrcR { email: string; anon_id?: string | null; source: string | null; utm_source: string | null }
export interface ConnectionR { email: string; connected_at: string | null }
export interface PaymentR { user_email: string; status: string; paid_at: string | null; created_at: string }
export interface SubscriptionR { id: string; email: string; status: string; created_at: string }
export interface SubChargeR { subscription_id: string; kind: string; created_at: string }
export interface ProductR { email: string; status: string; current_period_end: string | null; source: string }
export interface ManualPremiumR { email: string; status: string; created_at?: string | null }
export interface PageR { owner_email: string | null; status: string | null; expires_at: string | null }

export interface FunnelInput {
  now: Date;
  auditEvents: AuditEventR[];
  profiles: ProfileR[];
  journeys: JourneySrcR[];
  connections: ConnectionR[];
  payments: PaymentR[];
  subscriptions: SubscriptionR[];
  subCharges: SubChargeR[];
  products: ProductR[];
  manualPremium: ManualPremiumR[];
  pages: PageR[];
  weeks?: number;
  /** false before migration 059 (no user_profiles.signup_source yet). */
  sourceColumn?: boolean;
}

const DAY = 86400000;
const ts = (s: string | null | undefined): number | null => { if (!s) return null; const t = Date.parse(s); return Number.isFinite(t) ? t : null; };
const lc = (e: string | null | undefined) => (e ?? '').trim().toLowerCase();
export const pct = (n: number, d: number): number | null => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

/** Sunday (Israeli week start) of the UTC day of `d`, as YYYY-MM-DD. */
export function weekStart(d: Date): string {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - x.getUTCDay());
  return x.toISOString().slice(0, 10);
}
/** The last `n` week starts, newest first (the current, partial week included). */
export function lastWeeks(now: Date, n: number): string[] {
  const first = Date.parse(weekStart(now));
  return Array.from({ length: n }, (_, i) => new Date(first - i * 7 * DAY).toISOString().slice(0, 10));
}

const ALIASES: [RegExp, string][] = [
  [/^(wa|whats_?app|whatsapp\.com|api\.whatsapp\.com|web\.whatsapp\.com|chat\.whatsapp\.com)$/, 'whatsapp'],
  [/^(fb|facebook|(?:[lm]|www|m)\.facebook\.com|facebook\.com)$/, 'facebook'],
  [/^(ig|instagram|(?:l|www)\.instagram\.com|instagram\.com)$/, 'instagram'],
  [/^(?:www\.)?google\.[a-z.]+$/, 'google'],
  [/^(?:www\.)?(?:bing\.com|duckduckgo\.com)$/, 'search'],
];
/** One spelling per source: lower case, known aliases folded ("wa" -> "whatsapp"), 40 chars. null = none. */
export function normalizeSource(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '').slice(0, 60);
  if (!v || !/^[\p{L}\p{N} ._+\-%]{1,60}$/u.test(v)) return null;
  for (const [re, name] of ALIASES) if (re.test(v)) return name;
  return v.replace(/^www\./, '').slice(0, 40);
}

/** First-touch source of an account; see the header. */
export function accountSource(p: ProfileR, j?: JourneySrcR): string {
  return normalizeSource(p.signup_source) ?? normalizeSource(j?.utm_source) ?? normalizeSource(j?.source)
    ?? (p.referred_by_code ? 'referral' : null) ?? UNKNOWN_SOURCE;
}
const auditSource = (e: AuditEventR): string => normalizeSource(e.utm_source) ?? normalizeSource(e.source) ?? 'direct';

/** "moshe@gmail.com" -> "mo***@gmail.com". Never more than the first two characters of the name. */
export function maskEmail(email: string): string {
  const [name, domain] = lc(email).split('@');
  if (!domain) return '***';
  return `${name.slice(0, Math.min(2, Math.max(1, name.length - 1)))}***@${domain}`;
}

export interface AccountFacts { email: string; signedUpAt: number; source: string; connected: boolean; firstPaidAt: number | null; activeNow: boolean; didAudit: boolean }

/** Per-account facts: the shared base of the totals, the breakdowns and the latest-signups list. */
export function accountFacts(i: FunnelInput): AccountFacts[] {
  const now = i.now.getTime();
  const journeyBy = new Map(i.journeys.map((j) => [lc(j.email), j]));
  const connected = new Set(i.connections.map((c) => lc(c.email)));
  const completedAnon = new Set(i.auditEvents.filter((e) => e.event === 'audit_completed' && e.anon_id).map((e) => e.anon_id as string));

  const firstPaid = new Map<string, number>();
  const paidAt = (email: string, t: number | null) => { if (t === null) return; const k = lc(email); const cur = firstPaid.get(k); if (cur === undefined || t < cur) firstPaid.set(k, t); };
  for (const p of i.payments) if (p.status === 'paid') paidAt(p.user_email, ts(p.paid_at) ?? ts(p.created_at));
  const subById = new Map(i.subscriptions.map((s) => [s.id, s]));
  for (const c of i.subCharges) if (c.kind === 'charge_ok') { const s = subById.get(c.subscription_id); if (s) paidAt(s.email, ts(c.created_at)); }
  // A subscription that is active without a recorded charge event (older rows) still paid once.
  for (const s of i.subscriptions) if ((s.status === 'active' || s.status === 'past_due') && !firstPaid.has(lc(s.email))) paidAt(s.email, ts(s.created_at));
  for (const m of i.manualPremium) paidAt(m.email, ts(m.created_at ?? null));   // set up by hand = a paying customer

  const active = new Set<string>();
  for (const s of i.subscriptions) if (s.status === 'active') active.add(lc(s.email));
  for (const p of i.products) {
    const end = ts(p.current_period_end);
    if ((p.status === 'active' || p.status === 'trialing') && p.source !== 'beta' && (end === null || end > now)) active.add(lc(p.email));
  }
  for (const m of i.manualPremium) if (m.status === 'active') active.add(lc(m.email));
  for (const pg of i.pages) {
    const end = ts(pg.expires_at);
    if (pg.owner_email && pg.status === 'published' && (end === null || end > now)) active.add(lc(pg.owner_email));
  }

  const out: AccountFacts[] = [];
  for (const p of i.profiles) {
    const signedUpAt = ts(p.created_at);
    if (signedUpAt === null) continue;
    const email = lc(p.email);
    const j = journeyBy.get(email);
    out.push({
      email, signedUpAt, source: accountSource(p, j), connected: connected.has(email),
      firstPaidAt: firstPaid.get(email) ?? null, activeNow: active.has(email),
      didAudit: !!(j?.anon_id && completedAnon.has(j.anon_id)),
    });
  }
  return out;
}

/** Furthest step an account reached (for the signups list). */
export function stepReached(a: AccountFacts, now: Date): StepKey {
  if (a.firstPaidAt !== null && now.getTime() - a.firstPaidAt >= 30 * DAY && a.activeNow) return 'active30';
  if (a.firstPaidAt !== null) return 'paid';
  if (a.connected) return 'connected';
  return 'signed_up';
}

export interface FunnelStep { key: StepKey; label: string; n: number; conv: number | null; note?: string }
export interface FunnelRow extends Counts { key: string }
export interface SignupItem { email: string; signedUpAt: string; source: string; step: StepKey; stepLabel: string; didAudit: boolean }
export interface MarketingFunnel {
  weeks: string[]; since: string; steps: FunnelStep[]; byWeek: FunnelRow[]; bySource: FunnelRow[]; latest: SignupItem[];
  sourceCaptured: boolean;
}

export function marketingFunnel(i: FunnelInput): MarketingFunnel {
  const now = i.now.getTime();
  const weeks = lastWeeks(i.now, i.weeks ?? 8);
  const since = Date.parse(weeks[weeks.length - 1]);
  const inWindow = (t: number) => t >= since && t <= now + DAY;

  const byWeek = new Map<string, Counts>(weeks.map((w) => [w, zero()]));
  const bySource = new Map<string, Counts>();
  const src = (k: string) => { let c = bySource.get(k); if (!c) { c = zero(); bySource.set(k, c); } return c; };
  const total = zero();
  let paidEligible30 = 0;

  // Audits: distinct visitor per step, counted once in its first week and its first source.
  for (const step of ['audit_started', 'audit_completed'] as const) {
    const firstBy = new Map<string, AuditEventR>();
    for (const e of i.auditEvents) {
      if (e.event !== step || !e.anon_id) continue;
      const t = ts(e.created_at); if (t === null || !inWindow(t)) continue;
      const cur = firstBy.get(e.anon_id);
      if (!cur || t < (ts(cur.created_at) ?? Infinity)) firstBy.set(e.anon_id, e);
    }
    for (const e of firstBy.values()) {
      total[step]++;
      const w = byWeek.get(weekStart(new Date(e.created_at))); if (w) w[step]++;
      src(auditSource(e))[step]++;
    }
  }

  const facts = accountFacts(i);
  for (const a of facts) {
    if (!inWindow(a.signedUpAt)) continue;
    const rows = [total, byWeek.get(weekStart(new Date(a.signedUpAt))), src(a.source)].filter((x): x is Counts => !!x);
    const paid = a.firstPaidAt !== null;
    const old30 = paid && now - (a.firstPaidAt as number) >= 30 * DAY;
    if (old30) paidEligible30++;
    for (const r of rows) {
      r.signed_up++;
      if (a.connected) r.connected++;
      if (paid) r.paid++;
      if (old30 && a.activeNow) r.active30++;
    }
  }

  const steps: FunnelStep[] = STEP_KEYS.map((key, idx) => {
    const prev = idx === 0 ? null : STEP_KEYS[idx - 1];
    let conv: number | null = null;
    if (key === 'active30') conv = pct(total.active30, paidEligible30);
    else if (prev) {
      // Not every account came through the audit: a conversion above 100% means nothing, so none is shown.
      conv = total[key] <= total[prev] ? pct(total[key], total[prev]) : null;
    }
    const step: FunnelStep = { key, label: STEP_LABELS[key], n: total[key], conv };
    if (key === 'active30') step.note = `מתוך ${paidEligible30} ששילמו לפני 30 יום ויותר`;
    if (key === 'signed_up' && conv === null && total.signed_up > 0) step.note = 'חלק מהנרשמים לא עברו בבדיקה';
    return step;
  });

  const latest = facts.slice().sort((a, b) => b.signedUpAt - a.signedUpAt).slice(0, 20).map((a) => {
    const step = stepReached(a, i.now);
    return { email: maskEmail(a.email), signedUpAt: new Date(a.signedUpAt).toISOString(), source: a.source, step, stepLabel: STEP_LABELS[step], didAudit: a.didAudit };
  });

  return {
    weeks, since: weeks[weeks.length - 1], steps,
    byWeek: weeks.map((w) => ({ key: w, ...(byWeek.get(w) as Counts) })),
    bySource: [...bySource].map(([key, c]) => ({ key, ...c })).sort((a, b) => (b.signed_up - a.signed_up) || (b.audit_started - a.audit_started) || a.key.localeCompare(b.key)),
    latest,
    sourceCaptured: i.sourceColumn !== false,
  };
}
