// What happens when a Google location becomes the account's chosen one (README part 175).
//
// GX-01: the review tools (personal review requests, the message wording, the printable sign, the code for
// another website) all hang on a row in seo_businesses. An account that paid in /seo-plan and connected
// Google never got one (it was made only by the search in /start, the older screens or "use-connected"),
// so those tools silently disappeared. Now the row is made from the connected location itself, the moment
// it is chosen, and the admin backfill below makes it for accounts that connected before this.
//   • Only when the account has NO saved business: an account that picked a business in the search keeps
//     it, and the "the connected card is not the business you picked" check (placeMatch) still works.
//   • The place id comes from Google under the customer's own sign-in (the location's metadata), never
//     from a request body. No Places call is made: the name is the location's own title.
//   • Idempotent: addBusiness returns the existing row for the same place.
//
// GX-13: when the chosen location CHANGES after the business details were approved, the details are read
// again at once from the new location (which resets the approval: syncFromGoogle), so the customer is
// asked to approve the new details instead of posts silently stopping until the weekly sync. If that read
// fails (quota, network), the approval is reset anyway: the approved card describes the old business.

import { supabase } from '../config/supabase';
import { addBusiness, listBusinesses } from './seoBusinesses.service';
import { logActivity, missingTable } from './automation.service';
import type { GbpLocation } from './gbpGoogle';

export interface LocationDeps {
  businesses(email: string): Promise<{ google_place_id: string | null }[]>;
  add(email: string, b: { placeId: string; name: string; websiteUrl: null }): Promise<unknown>;
  /** The approved card's location, or null when there is no approved card. */
  approvedLocation(email: string): Promise<string | null>;
  sync(email: string): Promise<void>;
  resetApproval(email: string, location: string): Promise<void>;
  log: typeof logActivity;
}

const realDeps: LocationDeps = {
  businesses: (email) => listBusinesses(email),
  add: (email, b) => addBusiness(email, b),
  async approvedLocation(email) {
    const { data, error } = await supabase.from('business_truth').select('location_name, approved_at').eq('owner_email', email).maybeSingle();
    if (error) { if (missingTable(error.message, error.code)) return null; throw new Error(error.message); }
    const r = data as { location_name: string | null; approved_at: string | null } | null;
    return r?.approved_at ? r.location_name : null;
  },
  async sync(email) { await (await import('./businessTruth.service')).syncFromGoogle(email); },
  async resetApproval(email, location) {
    const { error } = await supabase.from('business_truth').update({ approved_at: null, updated_at: new Date().toISOString() })
      .eq('owner_email', email).neq('location_name', location);
    if (error && !missingTable(error.message, error.code)) throw new Error(error.message);
  },
  log: logActivity,
};

/** GX-01: makes the account's saved business from the connected location when it has none. Never throws. Returns whether one was made. */
export async function ensureBusinessFromLocation(email: string, loc: Pick<GbpLocation, 'placeId' | 'title'> | null, deps: Pick<LocationDeps, 'businesses' | 'add'> = realDeps): Promise<boolean> {
  try {
    if (!loc?.placeId) return false;
    if ((await deps.businesses(email)).length > 0) return false;
    await deps.add(email, { placeId: loc.placeId, name: loc.title || 'העסק', websiteUrl: null });
    return true;
  } catch (e) {
    console.error('[GBP] saving the connected business failed:', e instanceof Error ? e.message.slice(0, 120) : 'unknown');
    return false;
  }
}

export type SwitchOutcome = 'same' | 'not_approved' | 'synced' | 'reset';

/** GX-13: the chosen location is now `location`. Re-reads the details when an approved card describes another one. Never throws. */
export async function onLocationSwitched(email: string, location: string, deps: LocationDeps = realDeps): Promise<SwitchOutcome> {
  try {
    const approved = await deps.approvedLocation(email);
    if (approved === null) return 'not_approved';
    if (approved === location) return 'same';
    let outcome: SwitchOutcome = 'synced';
    try { await deps.sync(email); } catch (e) {
      console.error('[GBP] reading the new location failed, approval reset anyway:', e instanceof Error ? e.message.slice(0, 120) : 'unknown');
      await deps.resetApproval(email, location);
      outcome = 'reset';
    }
    await deps.log(email, 'card_synced', 'החלפתם את העסק המחובר בגוגל', 'קראתי את הפרטים של העסק החדש. בדקו ואשרו אותם, ואז אמשיך לפרסם בשמכם.', `switch:${location}`);
    return outcome;
  } catch (e) {
    console.error('[GBP] location switch follow-up failed:', e instanceof Error ? e.message.slice(0, 120) : 'unknown');
    return 'same';
  }
}

/** Both, in order: what every place that saves a chosen location calls. */
export async function afterLocationChosen(email: string, loc: Pick<GbpLocation, 'name' | 'placeId' | 'title'>, previous: string | null, deps: LocationDeps = realDeps): Promise<SwitchOutcome> {
  await ensureBusinessFromLocation(email, loc, deps);
  return previous !== loc.name ? onLocationSwitched(email, loc.name, deps) : 'same';
}

// ── Admin: one-off backfill for accounts that connected before README part 175 ──

export interface BackfillRow { email: string; result: 'created' | 'has_business' | 'no_place_id' | 'not_connected' | 'failed' }
export interface BackfillDeps {
  candidates(): Promise<{ email: string; location_name: string }[]>;
  businesses(email: string): Promise<unknown[]>;
  location(email: string, name: string): Promise<Pick<GbpLocation, 'placeId' | 'title'> | null>;
  add(email: string, b: { placeId: string; name: string; websiteUrl: null }): Promise<unknown>;
}

/** Active connections with a chosen location, of accounts holding the product, that have no saved business. Reads Google for each (place id). */
export async function backfillBusinesses(opts: { dryRun: boolean; limit: number }, deps: BackfillDeps): Promise<BackfillRow[]> {
  const out: BackfillRow[] = [];
  for (const c of (await deps.candidates()).slice(0, opts.limit)) {
    try {
      if ((await deps.businesses(c.email)).length) { out.push({ email: c.email, result: 'has_business' }); continue; }
      const loc = await deps.location(c.email, c.location_name);
      if (!loc) { out.push({ email: c.email, result: 'not_connected' }); continue; }
      if (!loc.placeId) { out.push({ email: c.email, result: 'no_place_id' }); continue; }
      if (!opts.dryRun) await deps.add(c.email, { placeId: loc.placeId, name: loc.title || 'העסק', websiteUrl: null });
      out.push({ email: c.email, result: 'created' });
    } catch (e) {
      console.error('[GBP] backfill failed for one account:', e instanceof Error ? e.message.slice(0, 120) : 'unknown');
      out.push({ email: c.email, result: 'failed' });
    }
  }
  return out;
}
