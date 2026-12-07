import { randomBytes } from 'crypto';
import { supabase } from '../config/supabase';
import { STARTING_CREDITS } from '../config/credits';
import { sendNewSignupAlert } from './signup.mailer';
import { logFunnelEvent } from './funnel.service';
import { normalizeSource } from './marketingFunnel';

export interface MinimalProfile {
  email: string;
  credits: number;
  is_admin: boolean;
}

/**
 * Returns the user's profile, creating a default one (with the standard
 * starting credit grant, STARTING_CREDITS) if it doesn't exist yet. This makes the backend self-healing: a
 * logged-in user who somehow has no profile row gets one instead of being
 * blocked with "profile not found".
 *
 * Requires the backend to use the SERVICE-ROLE key (config/supabase.ts) so the
 * read + insert bypass RLS.
 */
export async function ensureUserProfile(email: string): Promise<MinimalProfile> {
  const normalized = email.trim().toLowerCase();

  const { data: existing } = await supabase
    .from('user_profiles')
    .select('email, credits, is_admin')
    .eq('email', normalized)
    .maybeSingle();

  if (existing) return existing as MinimalProfile;

  const { data: created, error } = await supabase
    .from('user_profiles')
    .insert({
      email: normalized,
      affiliate_code: randomBytes(3).toString('hex').toUpperCase(),
      // Written explicitly rather than leaning on the DB default so the app and
      // the schema can never drift apart on a money value. The DB default is
      // kept in sync by migrations/011_credit_repricing.sql; the derivation of
      // this number lives in src/config/credits.ts.
      credits: STARTING_CREDITS,
    })
    .select('email, credits, is_admin')
    .single();

  if (error && error.code === '23505') {
    // Lost the race with the other insert path (POST /api/users/auth creates the same row at the same moment
    // right after sign-up). The row exists now: return it instead of failing the caller with a 500.
    const { data: winner } = await supabase
      .from('user_profiles')
      .select('email, credits, is_admin')
      .eq('email', normalized)
      .maybeSingle();
    if (winner) return winner as MinimalProfile;
  }

  if (error || !created) {
    throw new Error(`Failed to create user profile: ${error?.message ?? 'unknown error'}`);
  }

  // Fire-and-forget internal alert — this is the SECOND insert path for a new
  // user_profiles row (see user.controller.ts's authUser for the first); both
  // must trigger the alert since either can win the self-heal race (same
  // reasoning as the referral-attribution fix — see README).
  sendNewSignupAlert(normalized).catch((e) => console.error('[SIGNUP MAIL] failed:', e));
  logFunnelEvent('signup_completed', { userEmail: normalized });

  return created as MinimalProfile;
}

/**
 * First-touch marketing source of a new account (README part 161, migration 059). Written once: only while
 * empty and only for an account created in the last 2 days (an old account logging in on a new device must
 * not be re-attributed). Best-effort and silent before the migration. Returns whether a value was written.
 */
export const SIGNUP_SOURCE_MAX_AGE_MS = 2 * 86400000;
export async function recordSignupSource(email: string, raw: unknown, now = new Date()): Promise<boolean> {
  const source = normalizeSource(raw);
  if (!source) return false;
  try {
    const { data, error } = await supabase.from('user_profiles')
      .update({ signup_source: source })
      .eq('email', email.trim().toLowerCase())
      .is('signup_source', null)
      .gte('created_at', new Date(now.getTime() - SIGNUP_SOURCE_MAX_AGE_MS).toISOString())
      .select('email');
    if (error) {
      if (!/signup_source|42703|schema cache/i.test(error.message)) console.error('[SIGNUP SOURCE] not saved:', error.message.slice(0, 120));
      return false;
    }
    return ((data ?? []) as unknown[]).length > 0;
  } catch (e) {
    console.error('[SIGNUP SOURCE] crashed:', e instanceof Error ? e.message : e);
    return false;
  }
}
