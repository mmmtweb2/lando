// GET /api/seo/review-catchup with one quiet second try (README part 180). The reviews area opens several
// Google reads at once and Google's quota sometimes refuses one of them for a moment: the first failure is
// retried after ~4 seconds without showing anything; only a second failure is said on the screen (part 174).
// A refusal because the person is a member, not the owner (part 181), is not retried and is said as such.

import { isMemberDenied } from '../../../lib/actingAccount';

export interface CatchupStatus { available: boolean; count: number; old: number; reason?: 'no_location' | 'location_missing'; failed?: boolean; denied?: boolean }
type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

export const CATCHUP_RETRY_MS = 4000;
const FAILED: CatchupStatus = { available: false, count: 0, old: 0, failed: true };

async function once(fetcher: Fetcher): Promise<CatchupStatus> {
  try {
    const r = await fetcher('/api/seo/review-catchup');
    if (!r.ok) {
      const b = r.status === 403 ? await r.json().catch(() => null) : null;
      return isMemberDenied(r.status, b) ? { ...FAILED, denied: true } : FAILED;
    }
    return ((await r.json()) as CatchupStatus | null) ?? FAILED;
  } catch { return FAILED; }
}

/** The status, retried once after `waitMs` when it failed. `alive` stops the retry after the screen closed. */
export async function loadCatchupStatus(
  fetcher: Fetcher, alive: () => boolean = () => true, waitMs = CATCHUP_RETRY_MS,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<CatchupStatus> {
  const first = await once(fetcher);
  if (!first.failed || first.denied || !alive()) return first;
  await sleep(waitMs);
  if (!alive()) return first;
  return once(fetcher);
}
