// Google Places API (New) client (Stage 5.5.2).
//
//   • SERVER ONLY. The API key lives in GOOGLE_PLACES_API_KEY and is never sent to the
//     browser; the client calls our /api/seo/places/* routes instead.
//   • Field masks are explicit and minimal: Places bills by the fields requested.
//   • Never logs the key or full upstream bodies.

import { countPlacesCall } from './opsMetrics.service';
import {
  buildAudit, buildBenchmark, compareCategory, type Benchmark, type BusinessAudit, type CategoryComparison,
  type CategoryPeer, type CompetitorSnapshot, type PlaceSnapshot,
} from './placesAudit';

const BASE = 'https://places.googleapis.com/v1';
const TIMEOUT_MS = 8000;

/** Fields we read for the Audit. Keep in sync with PlaceSnapshot. */
export const PLACE_FIELD_MASK = [
  'id', 'displayName', 'formattedAddress', 'rating', 'userRatingCount',
  'nationalPhoneNumber', 'websiteUri', 'googleMapsUri', 'businessStatus',
  'primaryType', 'primaryTypeDisplayName', 'regularOpeningHours', 'location', 'photos',
].join(',');

/**
 * Fields for the live reviews widget (Stage 6.2). `reviews` is billed at the Atmosphere
 * tier, which is why this is a separate, narrow call and never part of the Audit.
 */
export const REVIEWS_FIELD_MASK = [
  'id', 'displayName', 'rating', 'userRatingCount', 'googleMapsUri', 'reviews',
].join(',');

/** Competitor search radius and size (SearchNearby returns up to 20; we ask for 10). */
const COMPETITOR_RADIUS_M = 5000;
const COMPETITOR_COUNT = 10;

export class PlacesError extends Error {
  constructor(public readonly code: 'not_configured' | 'bad_request' | 'not_found' | 'upstream', message: string) {
    super(message);
  }
}

export interface PlaceSuggestion {
  placeId: string;
  /** Main line, e.g. the business name. */
  name: string;
  /** Secondary line, e.g. the address. */
  details: string;
}

function apiKey(): string {
  const key = process.env.GOOGLE_PLACES_API_KEY?.trim();
  if (!key) throw new PlacesError('not_configured', 'GOOGLE_PLACES_API_KEY is not set');
  return key;
}

export function placesConfigured(): boolean {
  return !!process.env.GOOGLE_PLACES_API_KEY?.trim();
}

/** Place IDs are URL-safe tokens. Rejecting anything else keeps user input out of the URL path. */
export function isValidPlaceId(id: unknown): id is string {
  return typeof id === 'string' && /^[A-Za-z0-9_-]{10,300}$/.test(id);
}

async function call(url: string, init: RequestInit): Promise<unknown> {
  countPlacesCall(url); // billed per request, so counted before it is sent
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    if (res.status === 404) throw new PlacesError('not_found', 'place not found');
    if (res.status === 400) throw new PlacesError('bad_request', 'places rejected the request');
    if (!res.ok) {
      // Status only — the body may echo request details.
      console.error('[PLACES] upstream status', res.status);
      throw new PlacesError('upstream', `places upstream ${res.status}`);
    }
    return await res.json();
  } catch (e) {
    if (e instanceof PlacesError) throw e;
    console.error('[PLACES] request failed:', (e as Error).name);
    throw new PlacesError('upstream', 'places request failed');
  } finally {
    clearTimeout(timer);
  }
}

/** Business-name search ("type the business name and city"). */
export async function autocompleteBusinesses(input: string, sessionToken?: string): Promise<PlaceSuggestion[]> {
  const q = input.trim().slice(0, 120);
  if (q.length < 2) return [];
  const body: Record<string, unknown> = {
    input: q,
    languageCode: 'he',
    regionCode: 'IL',
  };
  if (sessionToken && /^[A-Za-z0-9_-]{8,100}$/.test(sessionToken)) body.sessionToken = sessionToken;

  const json = (await call(`${BASE}/places:autocomplete`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey(),
      'X-Goog-FieldMask':
        'suggestions.placePrediction.placeId,suggestions.placePrediction.structuredFormat',
    },
    body: JSON.stringify(body),
  })) as {
    suggestions?: Array<{
      placePrediction?: {
        placeId?: string;
        structuredFormat?: { mainText?: { text?: string }; secondaryText?: { text?: string } };
      };
    }>;
  };

  const out: PlaceSuggestion[] = [];
  for (const s of json.suggestions ?? []) {
    const p = s.placePrediction;
    if (!p?.placeId) continue;
    out.push({
      placeId: p.placeId,
      name: p.structuredFormat?.mainText?.text ?? '',
      details: p.structuredFormat?.secondaryText?.text ?? '',
    });
  }
  return out.slice(0, 8);
}

export async function fetchPlace(placeId: string): Promise<PlaceSnapshot> {
  if (!isValidPlaceId(placeId)) throw new PlacesError('bad_request', 'invalid place id');
  const json = await call(`${BASE}/places/${encodeURIComponent(placeId)}?languageCode=he&regionCode=IL`, {
    method: 'GET',
    headers: { 'X-Goog-Api-Key': apiKey(), 'X-Goog-FieldMask': PLACE_FIELD_MASK },
  });
  return json as PlaceSnapshot;
}

/**
 * Top same-type businesses around this place, for the relative score. Best effort: any
 * failure (or too little data) returns null and the Audit falls back to fixed targets.
 */
export async function fetchCompetitors(place: PlaceSnapshot): Promise<CompetitorSnapshot[]> {
  const lat = place.location?.latitude;
  const lng = place.location?.longitude;
  if (!place.primaryType || typeof lat !== 'number' || typeof lng !== 'number') return [];
  const json = (await call(`${BASE}/places:searchNearby`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey(),
      // displayName names the leading competitors on the card. userRatingCount already bills this
      // call at the Enterprise tier, so the name adds no cost. Shown live, never stored.
      'X-Goog-FieldMask': 'places.id,places.displayName,places.rating,places.userRatingCount',
    },
    body: JSON.stringify({
      includedPrimaryTypes: [place.primaryType],
      maxResultCount: COMPETITOR_COUNT,
      rankPreference: 'POPULARITY',
      languageCode: 'he',
      regionCode: 'IL',
      locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius: COMPETITOR_RADIUS_M } },
    }),
  })) as { places?: CompetitorSnapshot[] };
  return json.places ?? [];
}

/** Category check on/off. On by default; AUDIT_CATEGORY_CHECK_ENABLED=false removes its Places call. */
export function categoryCheckEnabled(): boolean {
  return (process.env.AUDIT_CATEGORY_CHECK_ENABLED ?? '').trim().toLowerCase() !== 'false';
}

/**
 * Most popular nearby businesses that carry our category among their types (not only as primary),
 * so their PRIMARY category can differ from ours. The mask asks for userRatingCount (to find the most
 * reviewed ones), which bills at the same Enterprise tier as the benchmark search: each public audit
 * now makes TWO Nearby Search calls. AUDIT_CATEGORY_CHECK_ENABLED=false removes this one.
 * Best effort: callers treat any failure as "no category line".
 */
export async function fetchCategoryPeers(place: PlaceSnapshot): Promise<CategoryPeer[]> {
  const lat = place.location?.latitude;
  const lng = place.location?.longitude;
  if (!place.primaryType || typeof lat !== 'number' || typeof lng !== 'number') return [];
  const json = (await call(`${BASE}/places:searchNearby`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey(),
      'X-Goog-FieldMask': 'places.id,places.primaryType,places.primaryTypeDisplayName,places.userRatingCount',
    },
    body: JSON.stringify({
      includedTypes: [place.primaryType],
      maxResultCount: 8,
      rankPreference: 'POPULARITY',
      languageCode: 'he',
      regionCode: 'IL',
      locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius: COMPETITOR_RADIUS_M } },
    }),
  })) as { places?: CategoryPeer[] };
  return json.places ?? [];
}

/**
 * The top results for "<category> <city>" (Text Search), with only their types: the secondary
 * categories suggestion (README part 169) counts which categories the leading competitors carry.
 * Mask id + primaryType + types = Text Search Pro SKU (no rating/reviews fields, so not Enterprise).
 * Called at most once a week per business (the result is cached as counts only, never as Places content).
 */
export async function fetchTopCompetitorTypes(textQuery: string, includedType?: string): Promise<Array<{ id?: string; primaryType?: string; types?: string[] }>> {
  const q = textQuery.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (q.length < 3) return [];
  const body: Record<string, unknown> = { textQuery: q, languageCode: 'he', regionCode: 'IL', pageSize: 6 };
  if (includedType && /^[a-z_]{3,60}$/.test(includedType)) body.includedType = includedType;
  const json = (await call(`${BASE}/places:searchText`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey(), 'X-Goog-FieldMask': 'places.id,places.primaryType,places.types' },
    body: JSON.stringify(body),
  })) as { places?: Array<{ id?: string; primaryType?: string; types?: string[] }> };
  return Array.isArray(json.places) ? json.places : [];
}

export interface FullAudit { audit: BusinessAudit; website: string | null; category: CategoryComparison | null }

/**
 * The public Audit: the same audit the dashboard computes, plus the pieces only the public page
 * shows (website for the AI-readiness check, category comparison). The nearby searches run in parallel.
 */
export async function auditPlaceFull(placeId: string): Promise<FullAudit> {
  const place = await fetchPlace(placeId);
  const [benchmark, category] = await Promise.all([
    fetchCompetitors(place).then(c => buildBenchmark(place.id, c)).catch((e): Benchmark | null => {
      if (e instanceof PlacesError && e.code === 'not_configured') throw e;
      console.error('[PLACES] benchmark unavailable, using fixed targets');
      return null;
    }),
    (categoryCheckEnabled() ? fetchCategoryPeers(place).then(p => compareCategory(place, p)) : Promise.resolve(null))
      .catch((e): CategoryComparison | null => {
        if (e instanceof PlacesError && e.code === 'not_configured') throw e;
        console.error('[PLACES] category check unavailable');
        return null;
      }),
  ]);
  return { audit: buildAudit(place, benchmark), website: place.websiteUri ?? null, category };
}

export async function auditPlace(placeId: string): Promise<BusinessAudit> {
  const place = await fetchPlace(placeId);
  let benchmark: Benchmark | null = null;
  try {
    benchmark = buildBenchmark(place.id, await fetchCompetitors(place));
  } catch (e) {
    if (e instanceof PlacesError && e.code === 'not_configured') throw e;
    console.error('[PLACES] benchmark unavailable, using fixed targets');
  }
  return buildAudit(place, benchmark);
}

/** Raw review as returned by Places (New). Everything optional: Google omits fields freely. */
export interface RawReview {
  rating?: number;
  relativePublishTimeDescription?: string;
  text?: { text?: string; languageCode?: string };
  originalText?: { text?: string; languageCode?: string };
  authorAttribution?: { displayName?: string; uri?: string; photoUri?: string };
  googleMapsUri?: string;
  flagContentUri?: string;
}

export interface PlaceReviewsSnapshot {
  id: string;
  displayName?: { text?: string };
  rating?: number;
  userRatingCount?: number;
  googleMapsUri?: string;
  reviews?: RawReview[];
}

/**
 * LIVE reviews for one place. Places terms forbid storing or caching anything but the
 * place_id, so callers must not keep this result: it is fetched per view and rendered.
 */
export async function fetchPlaceReviews(placeId: string): Promise<PlaceReviewsSnapshot> {
  if (!isValidPlaceId(placeId)) throw new PlacesError('bad_request', 'invalid place id');
  const json = await call(`${BASE}/places/${encodeURIComponent(placeId)}?languageCode=he&regionCode=IL`, {
    method: 'GET',
    headers: { 'X-Goog-Api-Key': apiKey(), 'X-Goog-FieldMask': REVIEWS_FIELD_MASK },
  });
  return json as PlaceReviewsSnapshot;
}
