// A short-lived, shared cache of Google location discovery (README part 180).
//
// discoverLocations walks every Google account the owner can reach through the Account Management
// API, whose quota is very low. One dashboard screen (the reviews area, the Google area) opens several
// Google-backed endpoints at once, and each of them used to walk the accounts again: a burst that ends
// in HTTP 429. Here the answer is kept per owner (email) for TTL_MS, and calls that arrive while one is
// already running share the same promise. Failures are never kept: the next call tries Google again.
// The entry is dropped when the connection or the chosen location changes (gbpStore).
// Holds location names, titles and place ids only: no tokens.

import { type Discovery, type GbpLocation, discoverLocations } from './gbpGoogle';

export const LOCATION_CACHE_TTL_MS = 10 * 60_000;
const MAX_ENTRIES = 2000;

export interface LocationCacheOpts {
  /** Replaceable for tests. */
  load?: (access: string) => Promise<Discovery>;
  now?: () => number;
}

const done = new Map<string, { at: number; value: Discovery }>();
const inflight = new Map<string, Promise<Discovery>>();
/** Bumped by forgetLocations: a discovery that started before it is not stored afterwards. */
const generation = new Map<string, number>();

const keyOf = (email: string) => email.trim().toLowerCase();

/** The owner's discovery, from the cache when it is fresh; one Google walk for concurrent callers. */
export async function cachedDiscovery(email: string, access: string, o: LocationCacheOpts = {}): Promise<Discovery> {
  const key = keyOf(email);
  const now = o.now ?? Date.now;
  const hit = done.get(key);
  if (hit && now() - hit.at < LOCATION_CACHE_TTL_MS) return hit.value;
  const running = inflight.get(key);
  if (running) return running;
  const gen = generation.get(key) ?? 0;
  const p = (o.load ?? ((a: string) => discoverLocations(a)))(access).then((value) => {
    if ((generation.get(key) ?? 0) === gen) {
      done.delete(key);
      done.set(key, { at: now(), value });
      if (done.size > MAX_ENTRIES) done.delete(done.keys().next().value as string);
    }
    return value;
  }).finally(() => { if (inflight.get(key) === p) inflight.delete(key); });
  inflight.set(key, p);
  return p;
}

/** The owner's Google locations (cachedDiscovery). For read paths only: writes look Google up fresh. */
export async function cachedLocations(email: string, access: string, o: LocationCacheOpts = {}): Promise<GbpLocation[]> {
  return (await cachedDiscovery(email, access, o)).locations;
}

/** The connection or the chosen location changed: the next read asks Google again. */
export function forgetLocations(email: string): void {
  const key = keyOf(email);
  done.delete(key);
  inflight.delete(key);
  generation.set(key, (generation.get(key) ?? 0) + 1);
}

/** Tests only. */
export function clearLocationCache(): void {
  done.clear(); inflight.clear(); generation.clear();
}
