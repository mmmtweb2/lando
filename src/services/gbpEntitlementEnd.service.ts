// When the Google-promotion product ends for good, our standing access to the customer's Google
// Business Profile ends with it (README part 162). A stored refresh token is a live grant to manage
// their listing; keeping it after the product ended is access we no longer have a reason to hold.
//
//   • decided per account from user_products (the entitlement) and seo_subscriptions (the payment):
//     ANY current access keeps the connection — a paying subscription, a past_due one inside its
//     grace window, a manual/beta grant (with or without an end date);
//   • "ended for good" = 'canceled' with its paid period over, past_due beyond the grace window, or a
//     stale 'active' whose end passed more than the grace window ago (an expired beta grant). Both
//     sources must agree (the mirror between them can lag one sweep). An account that never had the
//     product (no row, or only an unpaid 'pending' checkout) is left alone: it may connect before buying;
//   • then: revoke the token at Google (best effort), delete our encrypted copy anyway, and clear the
//     automation consent so nothing runs by itself if they come back (they agree again). Business
//     data (card, posts, pages, activity log, automation modes) is kept.
//
// Idempotent: a second run finds no connection and does nothing. A failed database read aborts the
// whole pass (never "no row, so revoke"). Account deletion uses the same core (gbpAccount.ts).

import { supabase } from '../config/supabase';
import { gbpEncryptionKey } from '../config/gbp';
import { PAST_DUE_GRACE_DAYS, isEntitled } from './entitlements.service';
import { decryptToken } from './gbpCrypto';
import { revokeTokenChecked } from './gbpGoogle';
import { GbpStoreError, deleteConnection, getConnection } from './gbpStore';
import { missingTable } from './automation.service';

const DAY = 24 * 60 * 60 * 1000;

export interface ProductRow { status: string; current_period_end: string | null; source?: string | null }
export interface SubRow { status: string; current_period_end: string | null }

export type RevokeReason = 'canceled' | 'past_due_expired' | 'grant_expired' | 'account_deleted';
export type AccessDecision =
  | { revoke: false; why: 'entitled' | 'never_had' | 'recently_ended' }
  | { revoke: true; why: RevokeReason };

/** Has this row's access ended for good (not just a renewal day or a grace window)? */
function endedForGood(r: { status: string; current_period_end: string | null }, now: Date): RevokeReason | null {
  if (isEntitled(r, now)) return null;
  const end = r.current_period_end ? new Date(r.current_period_end).getTime() : null;
  if (r.status === 'canceled') return end !== null && end > now.getTime() ? null : 'canceled';
  if (r.status === 'past_due') return 'past_due_expired';   // isEntitled already allowed the grace window
  if (r.status === 'pending') return null;                   // a checkout never paid is not an ended product
  // 'active'/'trialing' whose end passed: the sweep normally moves a subscription on; a manual grant
  // just stays 'active'. Wait out the grace window before treating it as over.
  if (end !== null && now.getTime() >= end + PAST_DUE_GRACE_DAYS * DAY) return 'grant_expired';
  return null;
}

/** Pure decision for one account. */
export function googleAccessDecision(product: ProductRow | null, sub: SubRow | null, now = new Date()): AccessDecision {
  const paid = sub && sub.status !== 'pending' ? sub : null;
  if (product && isEntitled(product, now)) return { revoke: false, why: 'entitled' };
  if (paid && isEntitled(paid, now)) return { revoke: false, why: 'entitled' };
  if (!product && !paid) return { revoke: false, why: 'never_had' };
  const p = product ? endedForGood(product, now) : null;
  const s = paid ? endedForGood(paid, now) : null;
  if ((product && !p) || (paid && !s)) return { revoke: false, why: 'recently_ended' };
  return { revoke: true, why: (p ?? s)! };
}

// ── Doing it ────────────────────────────────────────────────────────────────

export interface EndDeps {
  getConnection: (email: string) => Promise<{ refresh_token_enc: string } | null>;
  deleteConnection: (email: string) => Promise<void>;
  revoke: (token: string) => Promise<'revoked' | 'already_invalid' | 'failed'>;
  key: () => Buffer | null;
  stopAutomation: (email: string) => Promise<void>;
  log: (line: string, data: Record<string, unknown>) => void;
}

export type EndOutcome = 'none' | 'revoked' | 'already_invalid' | 'revoke_failed' | 'undecryptable' | 'no_key';

async function clearAutomationConsent(email: string): Promise<void> {
  const { error } = await supabase.from('seo_automation').update({ consent_at: null, updated_at: new Date().toISOString() }).eq('owner_email', email);
  if (error && !missingTable(error.message, error.code)) throw new Error(error.message);
}

export const realEndDeps: EndDeps = {
  getConnection, deleteConnection,
  revoke: (t) => revokeTokenChecked(t),
  // Not gbpOAuthConfig(): the token must be revoked even while the connect feature is switched off.
  key: () => gbpEncryptionKey(),
  stopAutomation: clearAutomationConsent,
  log: (line, data) => console.log(line, data),
};

/**
 * Revokes the account's Google token at Google and deletes our copy. The local delete happens even
 * when the revoke fails (the token is then unusable to us, and Google drops unused grants); only a
 * failed delete throws, so the caller can retry. Resolves 'none' when there is no connection (or no
 * gbp_connections table). Automation consent is cleared best effort for an ended product; account
 * deletion removes those rows itself.
 */
export async function endGoogleAccess(email: string, why: RevokeReason, deps: EndDeps = realEndDeps): Promise<EndOutcome> {
  let c: { refresh_token_enc: string } | null;
  try { c = await deps.getConnection(email); } catch (e) {
    if (e instanceof GbpStoreError && e.code === 'not_migrated') return 'none';
    throw e;
  }
  if (!c) return 'none';
  let outcome: EndOutcome;
  const key = deps.key();
  const token = key ? decryptToken(c.refresh_token_enc, key) : null;
  if (!key) outcome = 'no_key';
  else if (!token) outcome = 'undecryptable';
  else {
    const r = await deps.revoke(token).catch(() => 'failed' as const);
    outcome = r === 'failed' ? 'revoke_failed' : r;
  }
  await deps.deleteConnection(email);
  if (why !== 'account_deleted') {
    try { await deps.stopAutomation(email); } catch (e) {
      deps.log('[GBP] Google access ended: could not clear automation consent', { email, error: e instanceof Error ? e.message.slice(0, 120) : 'unknown' });
    }
  }
  deps.log('[GBP] Google access ended', { email, why, google: outcome });
  return outcome;
}

export interface SweepDeps {
  /** Emails with a stored Google connection. */
  connections: () => Promise<string[]>;
  /** The seo_autopilot rows and subscriptions of those emails. Must throw on a failed read. */
  rows: (emails: string[]) => Promise<{ products: Map<string, ProductRow>; subs: Map<string, SubRow> }>;
  end: (email: string, why: RevokeReason) => Promise<EndOutcome>;
}

const realSweepDeps: SweepDeps = {
  async connections() {
    const { data, error } = await supabase.from('gbp_connections').select('email').limit(5000);
    if (error) { if (missingTable(error.message, error.code)) return []; throw new Error(error.message); }
    return ((data ?? []) as { email: string }[]).map((r) => r.email);
  },
  async rows(emails) {
    const [p, s] = await Promise.all([
      supabase.from('user_products').select('email, status, current_period_end, source').eq('product', 'seo_autopilot').in('email', emails),
      supabase.from('seo_subscriptions').select('email, status, current_period_end').in('email', emails),
    ]);
    if (p.error) throw new Error(`user_products: ${p.error.message}`);
    // No seo_subscriptions table (migration 030 not run) = no subscriptions; any other error aborts.
    if (s.error && !missingTable(s.error.message, s.error.code)) throw new Error(`seo_subscriptions: ${s.error.message}`);
    const products = new Map(((p.data ?? []) as (ProductRow & { email: string })[]).map((r) => [r.email, r]));
    const subs = new Map(((s.data ?? []) as (SubRow & { email: string })[]).map((r) => [r.email, r]));
    return { products, subs };
  },
  end: (email, why) => endGoogleAccess(email, why),
};

/** One pass over every stored connection; returns how many were ended. Run after the subscription sweep. */
export async function sweepEndedGoogleAccess(now = new Date(), deps: SweepDeps = realSweepDeps): Promise<number> {
  const emails = await deps.connections();
  let ended = 0;
  // In chunks, so the `in (...)` filter stays a short URL.
  for (let i = 0; i < emails.length; i += 200) {
    const chunk = emails.slice(i, i + 200);
    const { products, subs } = await deps.rows(chunk);   // throws: nothing is revoked on a failed read
    for (const email of chunk) {
      const d = googleAccessDecision(products.get(email) ?? null, subs.get(email) ?? null, now);
      if (!d.revoke) continue;
      try { if ((await deps.end(email, d.why)) !== 'none') ended++; } catch (e) {
        console.error('[GBP] ending Google access failed (retried next sweep):', email, e instanceof Error ? e.message.slice(0, 120) : 'unknown');
      }
    }
  }
  return ended;
}
