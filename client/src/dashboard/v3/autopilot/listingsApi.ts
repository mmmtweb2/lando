// "רישום העסק במקומות נוספים" (README part 170): the calls and the shapes the server sends
// (src/services/listings.service.ts). The directories' links and texts come from the server's one
// config file (src/config/listingsDirectories.ts), so nothing here repeats them.
import { authFetch } from '../../../lib/api';
import { GENERIC_ERROR } from '../autopilotCopy';

export type ListingStatus = 'none' | 'sent' | 'active';
export type NapField = 'name' | 'phone' | 'address' | 'hours' | 'website';

export interface ListingKit {
  name: string; address: string; phone: string; phoneIntl: string; website: string;
  hoursLine: string; hoursDays: string[]; shortDescription: string; categories: string[];
  logoUrl: string | null; photoUrls: string[];
}

export interface ListingDirectory {
  id: string; name: string; why: string; url: string; time: string; verify: string; note?: string; urlToVerify?: boolean;
  status: ListingStatus; listingUrl: string | null; updatedAt: string | null;
}

export interface ListingsNotice { fields: NapField[]; changedAt: string; targets: { id: string; name: string; url: string }[] }

export interface Listings { kit: ListingKit | null; approved: boolean; directories: ListingDirectory[]; notice: ListingsNotice | null }

export class ListingsApiError extends Error {
  readonly code: string | null;
  constructor(message: string, code: string | null = null) { super(message); this.code = code; }
}

async function call<T>(url: string, method = 'GET', body?: unknown): Promise<T> {
  let r: Response;
  try {
    r = await authFetch(url, body === undefined ? { method } : { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch { throw new ListingsApiError(GENERIC_ERROR); }
  const b = (await r.json().catch(() => null)) as Record<string, unknown> | null;
  if (!r.ok || !b) throw new ListingsApiError(typeof b?.error === 'string' && b.error ? b.error : GENERIC_ERROR, typeof b?.code === 'string' ? b.code : null);
  return b as T;
}

export const listingsApi = {
  get: () => call<Listings>('/api/seo/listings'),
  set: async (id: string, status: ListingStatus, listingUrl: string) =>
    (await call<{ directory: ListingDirectory }>(`/api/seo/listings/${encodeURIComponent(id)}`, 'PUT', { status, listingUrl })).directory,
  dismiss: async () => { await call('/api/seo/listings/notice/dismiss', 'POST'); },
};
