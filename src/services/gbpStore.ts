import { supabase } from '../config/supabase';
import { forgetLocations } from './gbpLocationCache';

// gbp_connections (migration 033). The refresh token column holds ciphertext only.

export class GbpStoreError extends Error {
  constructor(public readonly code: 'not_migrated' | 'db', message: string) { super(message); }
}
const wrap = (e: { code?: string; message: string }) =>
  e.code === '42P01' ? new GbpStoreError('not_migrated', 'gbp_connections does not exist') : new GbpStoreError('db', e.message);

export interface Connection { email: string; refresh_token_enc: string; location_name: string | null; status: 'active' | 'needs_reconnect'; last_error?: string | null; connected_at?: string | null }
const COLS = 'email, refresh_token_enc, location_name, status, last_error, connected_at';

export async function getConnection(email: string): Promise<Connection | null> {
  const { data, error } = await supabase.from('gbp_connections').select(COLS).eq('email', email).maybeSingle();
  if (error) throw wrap(error);
  return (data as Connection | null) ?? null;
}

/** A new connection resets the chosen location (the Google account may be a different one). */
export async function saveConnection(email: string, tokenEnc: string, scope: string | null): Promise<void> {
  const { error } = await supabase.from('gbp_connections').upsert({
    email, refresh_token_enc: tokenEnc, scope, location_name: null, status: 'active', last_error: null,
    connected_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  }, { onConflict: 'email' });
  forgetLocations(email);
  if (error) throw wrap(error);
}

export async function setLocation(email: string, location: string): Promise<void> {
  forgetLocations(email);
  const { error } = await supabase.from('gbp_connections').update({ location_name: location, updated_at: new Date().toISOString() }).eq('email', email);
  if (error) throw wrap(error);
}

/**
 * The connection stopped working. Only the call that moves it from active to needs_reconnect tells
 * the customer (one email per break, reconnectNotice.ts); repeated calls just refresh the reason.
 * `notify` is replaceable for tests.
 */
export async function markNeedsReconnect(
  email: string, why: string,
  notify: (email: string) => Promise<unknown> = async (e) => (await import('./reconnectNotice')).sendReconnectNotice(e),
): Promise<boolean> {
  const now = new Date().toISOString();
  const { data, error } = await supabase.from('gbp_connections')
    .update({ status: 'needs_reconnect', last_error: why.slice(0, 200), updated_at: now }).eq('email', email).eq('status', 'active').select('email');
  if (error) throw wrap(error);
  const moved = ((data ?? []) as unknown[]).length > 0;
  if (!moved) {
    // Already marked (or no connection): keep the latest reason, no second email.
    await supabase.from('gbp_connections').update({ last_error: why.slice(0, 200), updated_at: now }).eq('email', email).eq('status', 'needs_reconnect');
    return false;
  }
  console.error('[GBP] ALERT a Google connection needs reconnecting', { email, why: why.slice(0, 60) });
  void import('./alerts').then((a) => a.reportFailure({ kind: 'google_disconnected', customer: email, detail: /invalid_grant|revoked/i.test(why) ? 'גוגל ביטלה את ההרשאה (invalid_grant)' : why.slice(0, 80) })).catch(() => undefined);
  void notify(email).catch(() => undefined);
  return true;
}

export async function deleteConnection(email: string): Promise<void> {
  forgetLocations(email);
  const { error } = await supabase.from('gbp_connections').delete().eq('email', email);
  if (error) throw wrap(error);
}

/**
 * What the last look for the customer's businesses found, when it was not simply "found the chosen one"
 * (README part 172): kept in last_error so the admin diagnosis shows it. Only on an active connection,
 * only when it changed, and never throws (the screen that asked must not fail because of this note).
 */
export async function noteDiscovery(email: string, prev: string | null | undefined, note: string | null): Promise<void> {
  if ((prev ?? null) === note) return;
  // Never overwrite a reason that is not ours (an older connection problem) with "nothing to note".
  if (note === null && prev && !prev.startsWith('discovery:')) return;
  try { await supabase.from('gbp_connections').update({ last_error: note ? note.slice(0, 200) : null }).eq('email', email).eq('status', 'active'); } catch { /* note only */ }
}
