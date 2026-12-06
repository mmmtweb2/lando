// Admin: marketing funnel + failure alerts list (README part 161). Admin-only: mounted behind the admin
// router (session + is_admin + panel password). Read-only.
import type { Request, Response } from 'express';
import { supabase } from '../config/supabase';
import {
  marketingFunnel, type AuditEventR, type ConnectionR, type JourneySrcR, type ManualPremiumR, type PageR,
  type PaymentR, type ProductR, type ProfileR, type SubChargeR, type SubscriptionR,
} from '../services/marketingFunnel';
import { listFailures } from '../services/alerts';

const LIMIT = 10000;
const WINDOW_DAYS = 8 * 7 + 7;
type Q = PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;

/** A missing table or column (a migration not run yet) is "no rows", never a broken tab. */
async function optional<T>(table: string, q: Q): Promise<T[]> {
  const { data, error } = await q;
  if (error) { console.error('[ADMIN-FUNNEL] read failed:', table, error.message.slice(0, 120)); return []; }
  return (data ?? []) as T[];
}

/** user_profiles with signup_source (migration 059), or without it before the migration. */
export async function loadProfiles(): Promise<{ rows: ProfileR[]; sourceColumn: boolean }> {
  const first = await supabase.from('user_profiles').select('email, created_at, referred_by_code, signup_source').order('created_at', { ascending: false }).limit(LIMIT);
  if (!first.error) return { rows: (first.data ?? []) as ProfileR[], sourceColumn: true };
  if (!/signup_source|42703|schema cache/i.test(first.error.message)) throw new Error(first.error.message);
  const base = await supabase.from('user_profiles').select('email, created_at, referred_by_code').order('created_at', { ascending: false }).limit(LIMIT);
  if (base.error) throw new Error(base.error.message);
  return { rows: (base.data ?? []) as ProfileR[], sourceColumn: false };
}

export async function adminMarketingFunnel(_req: Request, res: Response): Promise<void> {
  try {
    const now = new Date();
    const since = new Date(now.getTime() - WINDOW_DAYS * 86400000).toISOString();
    const [profiles, auditEvents, journeys, connections, payments, subscriptions, subCharges, products, manualPremium, pages] = await Promise.all([
      loadProfiles(),
      optional<AuditEventR>('journey_events', supabase.from('journey_events').select('event, anon_id, source, utm_source, created_at')
        .in('event', ['audit_started', 'audit_completed']).gte('created_at', since).limit(50000)),
      optional<JourneySrcR>('seo_journey', supabase.from('seo_journey').select('email, anon_id, source, utm_source').limit(LIMIT)),
      optional<ConnectionR>('gbp_connections', supabase.from('gbp_connections').select('email, connected_at').limit(LIMIT)),
      optional<PaymentR>('payments', supabase.from('payments').select('user_email, status, paid_at, created_at').eq('status', 'paid').limit(LIMIT)),
      optional<SubscriptionR>('seo_subscriptions', supabase.from('seo_subscriptions').select('id, email, status, created_at').limit(LIMIT)),
      optional<SubChargeR>('seo_subscription_events', supabase.from('seo_subscription_events').select('subscription_id, kind, created_at').eq('kind', 'charge_ok').limit(LIMIT)),
      optional<ProductR>('user_products', supabase.from('user_products').select('email, status, current_period_end, source').limit(LIMIT)),
      optional<ManualPremiumR>('seo_manual_premium', supabase.from('seo_manual_premium').select('email, status, created_at').limit(LIMIT)),
      optional<PageR>('landing_pages', supabase.from('landing_pages').select('owner_email, status, expires_at').eq('status', 'published').limit(LIMIT)),
    ]);
    res.json(marketingFunnel({
      now, auditEvents, profiles: profiles.rows, sourceColumn: profiles.sourceColumn, journeys, connections,
      payments, subscriptions, subCharges, products, manualPremium, pages,
    }));
  } catch (e) {
    console.error('[ADMIN-FUNNEL] failed:', e instanceof Error ? e.message.slice(0, 200) : e);
    res.status(500).json({ error: 'שגיאה בטעינת המשפך.' });
  }
}

export async function adminFailureAlerts(_req: Request, res: Response): Promise<void> {
  try { res.json(await listFailures(50)); } catch (e) {
    console.error('[ADMIN-ALERTS] failed:', e instanceof Error ? e.message.slice(0, 200) : e);
    res.status(500).json({ error: 'שגיאה בטעינת ההתראות.' });
  }
}
