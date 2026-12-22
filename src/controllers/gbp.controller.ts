import type { Request, Response } from 'express';
import { GBP_CALLBACK_PATH, gbpAllowedFor, gbpConnectEnabled, gbpOAuthConfig } from '../config/gbp';
import { decryptToken, encryptToken, newBrowserNonce, signState, stateMatchesBrowser, verifyState } from '../services/gbpCrypto';
import {
  GbpError, accessTokenFrom, authUrl, exchangeCode, fetchTotals, listLocations, pickLocation, revokeToken,
} from '../services/gbpGoogle';
import {
  GbpStoreError, deleteConnection, getConnection, markNeedsReconnect, noteDiscovery, saveConnection, setLocation,
} from '../services/gbpStore';
import { addBusiness, listBusinesses, removeBusiness } from '../services/seoBusinesses.service';
import { placeMatch } from '../services/gbpPlaceMatch';
import { afterLocationChosen, ensureBusinessFromLocation, onLocationSwitched } from '../services/locationChange';
import { PlacesError, fetchPlace } from '../services/places.service';
import { cachedDiscovery } from '../services/gbpLocationCache';
import { actingAccount } from '../middleware/actingAccount';
import { audit, isActiveMember } from '../services/teamAccess.service';

// Stage 6.3: the customer connects their own Google account so the dashboard can show the numbers
// of their Business Profile. Off unless GBP_CONNECT_ENABLED=true and the settings are valid.
// Nothing from Google is stored except the encrypted refresh token and the chosen location id.

const APP_URL = (process.env.PUBLIC_APP_URL || 'http://localhost:5173').replace(/\/$/, '');
const disabled = (res: Response) => res.status(503).json({ error: 'החיבור לגוגל עדיין לא הופעל.', code: 'gbp_disabled' });
const needAuth = (res: Response) => res.status(401).json({ error: 'נדרשת התחברות.' });

function fail(res: Response, e: unknown): void {
  if (e instanceof GbpStoreError && e.code === 'not_migrated') { res.status(503).json({ error: 'החיבור לגוגל עדיין לא הופעל.', code: 'gbp_not_migrated' }); return; }
  console.error('[GBP]', e instanceof Error ? `${e.name}: ${e.message}` : 'unknown');
  res.status(500).json({ error: 'משהו השתבש. נסו שוב.' });
}

/** GET /api/seo/gbp/status — never fails the page. */
export async function status(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { needAuth(res); return; }
  const enabled = gbpConnectEnabled() && gbpAllowedFor(email);
  // connectBlocked (README part 175): the feature is on, but GBP_CONNECT_ALLOWED_EMAILS leaves this account out.
  // The screen says so instead of quietly showing the older dashboard.
  if (!enabled) { res.json({ enabled: false, connected: false, needsReconnect: false, ...(gbpConnectEnabled() ? { connectBlocked: true } : {}) }); return; }
  try {
    const c = await getConnection(email);
    // `hasLocation` (README part 172): connected is not the same as "a business is chosen".
    res.json({ enabled: true, connected: !!c, needsReconnect: c?.status === 'needs_reconnect', hasLocation: !!c?.location_name });
  } catch { res.json({ enabled: true, connected: false, needsReconnect: false }); }
}

// OAuth login-CSRF defence. The signed `state` alone only proves WHICH ACCOUNT started the flow, not
// that the browser finishing it is the same one: an attacker could start a flow on their own
// account, then lure a logged-in victim to the resulting callback URL. So start also sets a
// short-lived httpOnly SameSite=Lax cookie holding a random nonce; the state carries its hash and
// the callback requires both to match. The cookie is scoped to the callback path, cleared on every
// callback (single use), and each state may complete only once.
export const GBP_NONCE_COOKIE = 'gbp_oauth_nonce';
const NONCE_TTL_MS = 10 * 60 * 1000;
const nonceCookieOpts = () => ({
  httpOnly: true,
  sameSite: 'lax' as const,           // Lax: the cookie must accompany Google's top-level GET redirect back to us
  secure: process.env.NODE_ENV === 'production',
  path: GBP_CALLBACK_PATH,
  ...(process.env.GBP_COOKIE_DOMAIN ? { domain: process.env.GBP_COOKIE_DOMAIN } : {}),
});

/** state `n` values already redeemed (in memory, like the rate limiter; entries expire with the state). */
const usedStates = new Map<string, number>();
function markStateUsed(n: string, now = Date.now()): boolean {
  for (const [k, exp] of usedStates) if (exp < now) usedStates.delete(k);
  if (usedStates.has(n)) return false;
  usedStates.set(n, now + NONCE_TTL_MS + 60_000);
  return true;
}

/** GET /api/seo/gbp/oauth/start — returns the Google consent URL (the page then navigates to it). */
export async function start(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { needAuth(res); return; }
  const cfg = gbpOAuthConfig();
  if (!cfg || !gbpAllowedFor(email)) { disabled(res); return; }
  const nonce = newBrowserNonce();
  res.cookie(GBP_NONCE_COOKIE, nonce, { ...nonceCookieOpts(), maxAge: NONCE_TTL_MS });
  // ?switch=1 ("חיבור עם חשבון גוגל אחר", README part 172): Google shows its account chooser first.
  // Same scope, same token handling; only the screen the customer sees at Google differs.
  // README part 181: a team member may connect the owner's listing. The signed state names the account (email)
  // and the member (act); the callback saves on the account only if that membership is still active then.
  const { actorEmail } = actingAccount(req);
  const url = authUrl(cfg, signState(email, cfg.stateKey, Date.now(), NONCE_TTL_MS, nonce, actorEmail));
  res.json({ url: req.query.switch === '1' ? url.replace('prompt=consent', 'prompt=select_account+consent') : url });
}

/** GET /api/seo/gbp/oauth/callback — the browser comes back from Google. Public by nature; trusts only the signed state bound to this browser's cookie. */
export async function callback(req: Request, res: Response): Promise<void> {
  const to = (s: string) => res.redirect(`${APP_URL}/dashboard?gbp=${s}`);
  const cookies = (req as Request & { cookies?: Record<string, unknown> }).cookies;
  const cookieNonce = cookies?.[GBP_NONCE_COOKIE];
  // Single use: whatever happens next, this browser's nonce is spent.
  res.clearCookie(GBP_NONCE_COOKIE, nonceCookieOpts());
  const cfg = gbpOAuthConfig();
  if (!cfg) { to('error'); return; }
  if (typeof req.query.error === 'string') { to('denied'); return; }
  const st = verifyState(req.query.state, cfg.stateKey);
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  if (!st || !code || code.length > 2000 || !gbpAllowedFor(st.email)) { to('error'); return; }
  // Browser binding: a missing cookie, a wrong cookie, or a state minted without a binding all fail.
  if (!stateMatchesBrowser(st, cookieNonce)) {
    console.warn('[GBP] callback refused: state is not bound to this browser (missing/mismatched nonce cookie)');
    to('error');
    return;
  }
  if (!markStateUsed(st.n)) { console.warn('[GBP] callback refused: state already used'); to('error'); return; }
  try {
    // README part 181: started by a team member: the membership must still be active NOW (revoked meanwhile = refused).
    if (st.act && !(await isActiveMember(st.email, st.act))) {
      console.warn('[GBP] callback refused: the member who started it is no longer an active member of the account');
      to('error');
      return;
    }
    const { refreshToken, scope } = await exchangeCode(code, cfg);
    await saveConnection(st.email, encryptToken(refreshToken, cfg.key), scope);
    if (st.act) void audit(st.email, st.act, 'GET /api/seo/gbp/oauth/callback', null);
    to('ok');
  } catch (e) {
    console.error('[GBP] connect failed:', e instanceof Error ? `${e.name}: ${e.message}` : 'unknown');
    to('error');
  }
}

/** POST /api/seo/gbp/disconnect */
export async function disconnect(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { needAuth(res); return; }
  const cfg = gbpOAuthConfig();
  try {
    const c = await getConnection(email);
    if (c && cfg) { const t = decryptToken(c.refresh_token_enc, cfg.key); if (t) await revokeToken(t); }
    await deleteConnection(email);
    res.json({ ok: true });
  } catch (e) { fail(res, e); }
}

/** The admin's one line about what the look for businesses found (no tokens, no emails, no account names). */
export function discoveryNote(d: { accounts: unknown[]; locations: { name: string }[]; failed: { error: string }[]; truncated: boolean }, saved: string | null, picked: string | null): string | null {
  const refused = d.failed.length ? `, refused=${d.failed.length} (${d.failed[0].error.slice(0, 60)})` : '';
  if (!d.locations.length) return `discovery: no locations (accounts=${d.accounts.length}${refused})`;
  if (saved && !d.locations.some((l) => l.name === saved)) return picked ? `discovery: chosen location gone, switched (locations=${d.locations.length})` : `discovery: chosen location not found (locations=${d.locations.length})`;
  if (!picked) return `discovery: waiting for the customer to choose (locations=${d.locations.length})`;
  if (d.failed.length || d.truncated) return `discovery: ok with gaps (accounts=${d.accounts.length}, locations=${d.locations.length}${refused}${d.truncated ? ', truncated' : ''})`;
  return null;
}

/** GET /api/seo/gbp/stats — last 30 days, fetched live. Not stored. */
export async function stats(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { needAuth(res); return; }
  const cfg = gbpOAuthConfig();
  if (!cfg || !gbpAllowedFor(email)) { disabled(res); return; }
  try {
    const c = await getConnection(email);
    if (!c) { res.status(409).json({ error: 'החשבון עדיין לא מחובר.', code: 'not_connected' }); return; }
    const refresh = decryptToken(c.refresh_token_enc, cfg.key);
    if (!refresh) { await markNeedsReconnect(email, 'undecryptable'); res.status(409).json({ error: 'צריך להתחבר מחדש.', code: 'needs_reconnect' }); return; }
    let access: string;
    try { access = await accessTokenFrom(refresh, cfg); } catch (e) {
      if (e instanceof GbpError && e.code === 'revoked') { await markNeedsReconnect(email, 'revoked'); res.status(409).json({ error: 'צריך להתחבר מחדש.', code: 'needs_reconnect' }); return; }
      throw e;
    }
    const found = await cachedDiscovery(email, access); // README part 180: shared, 10 minutes
    const locs = found.locations;
    const businesses = await listBusinesses(email);
    const placeIds = businesses.map((b) => b.google_place_id).filter((x): x is string => !!x);
    const loc = pickLocation(locs, c.location_name, placeIds);
    await noteDiscovery(email, c.last_error, discoveryNote(found, c.location_name, loc?.name ?? null));
    if (!loc) {
      // README part 172: say which "no business" this is. noLocations = the Google account reaches no card at
      // all; chosenMissing = a card was chosen before and this Google account no longer reaches it.
      const chosenMissing = !!c.location_name && !locs.some((l) => l.name === c.location_name);
      res.json({
        needsChoice: true, locations: locs.map((l) => ({ name: l.name, title: l.title })),
        noLocations: locs.length === 0, chosenMissing, accounts: found.accounts.length,
      });
      return;
    }
    if (loc.name !== c.location_name) {
      await setLocation(email, loc.name);
      // README part 175 (GX-13): the chosen business changed by itself (the old one is gone): read the new one's details.
      if (c.location_name) void onLocationSwitched(email, loc.name);
    }
    // GX-01: an account that connected without saving a business gets it now (review tools hang on it).
    if (!businesses.length && await ensureBusinessFromLocation(email, loc)) businesses.push(...(await listBusinesses(email)));
    // QA 24.11: the listing this Google account manages must be the business picked in the search.
    // A mismatch is reported with a choice (the numbers are still the connected listing's own).
    const match = placeMatch(loc, businesses);
    const { totals, days } = await fetchTotals(access, loc.name, new Date());
    res.json({
      location: { name: loc.name, title: loc.title }, days, totals, match,
      ...(match.status === 'mismatch' || locs.length > 1 ? { locations: locs.map((l) => ({ name: l.name, title: l.title })) } : {}),
    });
  } catch (e) {
    if (e instanceof GbpError && e.code === 'revoked') { await markNeedsReconnect(email, 'revoked').catch(() => undefined); res.status(409).json({ error: 'צריך להתחבר מחדש.', code: 'needs_reconnect' }); return; }
    if (e instanceof GbpError && /:http_429:/.test(e.message)) {
      // Google gives new Business Profile API projects a 0 requests/minute quota until the access request is approved.
      console.error('[GBP] quota:', e.message.slice(0, 200));
      res.status(503).json({ error: 'ממשק Business Profile של גוגל עדיין לא אושר לפרויקט. החיבור תקין, והנתונים יופיעו אחרי אישור גוגל.', code: 'quota_pending' });
      return;
    }
    if (e instanceof GbpError) { console.error('[GBP] google error:', e.message); res.status(502).json({ error: 'לא הצלחנו לקרוא את הנתונים מגוגל. נסו שוב בעוד כמה דקות.', code: 'google_error' }); return; }
    fail(res, e);
  }
}

/** PUT /api/seo/gbp/location {location} — when the account holds several locations and none matches. */
export async function chooseLocation(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { needAuth(res); return; }
  const cfg = gbpOAuthConfig();
  if (!cfg || !gbpAllowedFor(email)) { disabled(res); return; }
  const want = (req.body as { location?: unknown } | undefined)?.location;
  if (typeof want !== 'string') { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try {
    const c = await getConnection(email);
    const refresh = c ? decryptToken(c.refresh_token_enc, cfg.key) : null;
    if (!c || !refresh) { res.status(409).json({ error: 'צריך להתחבר מחדש.', code: 'needs_reconnect' }); return; }
    const locs = await listLocations(await accessTokenFrom(refresh, cfg));
    const loc = locs.find((l) => l.name === want);
    if (!loc) { res.status(400).json({ error: 'המיקום לא נמצא בחשבון.' }); return; }
    await setLocation(email, want);
    await noteDiscovery(email, c.last_error, null);
    // README part 175: the saved business is made (GX-01), and a switch after approval re-reads the details
    // and asks for approval again (GX-13). Bounded, so a slow Google read never holds the screen.
    const outcome = await Promise.race([afterLocationChosen(email, loc, c.location_name), new Promise<'slow'>((r) => setTimeout(() => r('slow'), 15_000))]);
    // needsApproval: the approved details described another business, so they wait for approval again.
    res.json({ ok: true, needsApproval: outcome === 'synced' || outcome === 'reset' || (outcome === 'slow' && c.location_name !== null && c.location_name !== want) });
  } catch (e) {
    if (e instanceof GbpError) { res.status(502).json({ error: 'לא הצלחנו לקרוא את הנתונים מגוגל.', code: 'google_error' }); return; }
    fail(res, e);
  }
}

/**
 * POST /api/seo/gbp/use-connected { replaceId? } — the customer says the listing their Google account
 * manages IS their business (the one picked in the search was not). The connected listing's place id
 * comes from Google under the customer's own sign-in, never from the request body, so this can only
 * ever save a business the account really manages. `replaceId` (one of the account's own saved
 * businesses, owner-scoped) is removed first, so the account is not left with the wrong one.
 */
export async function useConnected(req: Request, res: Response): Promise<void> {
  const email = req.authEmail;
  if (!email) { needAuth(res); return; }
  const cfg = gbpOAuthConfig();
  if (!cfg || !gbpAllowedFor(email)) { disabled(res); return; }
  const replaceId = (req.body as { replaceId?: unknown } | undefined)?.replaceId;
  if (replaceId !== undefined && (typeof replaceId !== 'string' || !/^[0-9a-f-]{36}$/i.test(replaceId))) {
    res.status(400).json({ error: 'בקשה לא תקינה.' }); return;
  }
  try {
    const c = await getConnection(email);
    const refresh = c ? decryptToken(c.refresh_token_enc, cfg.key) : null;
    if (!c || !refresh) { res.status(409).json({ error: 'צריך להתחבר מחדש.', code: 'needs_reconnect' }); return; }
    const locs = await listLocations(await accessTokenFrom(refresh, cfg));
    const businesses = await listBusinesses(email);
    const loc = pickLocation(locs, c.location_name, businesses.map((b) => b.google_place_id).filter((x): x is string => !!x));
    if (!loc?.placeId) { res.status(409).json({ error: 'גוגל לא מסרה מזהה לכרטיס המחובר, ולכן אי אפשר לחבר אותו אוטומטית. כתבו לנו ונסדר את זה.', code: 'no_place_id' }); return; }
    if (replaceId && businesses.some((b) => b.id === replaceId && b.google_place_id !== loc.placeId)) await removeBusiness(email, replaceId);
    const place = await fetchPlace(loc.placeId);
    const r = await addBusiness(email, { placeId: place.id, name: place.displayName?.text ?? loc.title ?? '', websiteUrl: null });
    if (!r.ok) { res.status(409).json({ error: 'בחשבון כבר יש את מספר העסקים המרבי. הסירו עסק אחד ונסו שוב.', code: 'business_limit' }); return; }
    await setLocation(email, loc.name);
    if (c.location_name !== loc.name) await Promise.race([onLocationSwitched(email, loc.name), new Promise((r) => setTimeout(r, 15_000))]);
    res.json({ ok: true, business: r.business });
  } catch (e) {
    if (e instanceof GbpError) { res.status(502).json({ error: 'לא הצלחנו לקרוא את הנתונים מגוגל.', code: 'google_error' }); return; }
    if (e instanceof PlacesError) { res.status(502).json({ error: 'לא הצלחנו לקרוא את פרטי העסק מגוגל. נסו שוב.', code: 'places_error' }); return; }
    fail(res, e);
  }
}
