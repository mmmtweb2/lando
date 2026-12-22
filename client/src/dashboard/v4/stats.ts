import { useEffect, useMemo, useState } from 'react';
import { samplePageLinkApi, serverPageLinkApi } from '../v3/autopilot/PageLinkSection';
import type { SeoData } from './types';

/**
 * The Google rating and the number of reviews, as the site's reviews block knows them (GET /api/seo/gbp/page-link).
 * null when unknown (no site yet, below the threshold, or the read failed): the screens then show no number at all.
 */
export function useReviewStats(seo: SeoData | null): { rating: number; count: number } | null {
  const api = useMemo(() => (seo?.preview ? samplePageLinkApi() : serverPageLinkApi), [seo?.preview]);
  const [v, setV] = useState<{ rating: number; count: number } | null>(null);
  const on = !!seo && seo.hmode === 'approved';
  useEffect(() => {
    if (!on) return;
    let live = true;
    api.get().then((d) => {
      if (live && d.reviews.rating != null && d.reviews.count != null) setV({ rating: d.reviews.rating, count: d.reviews.count });
    }, () => undefined);
    return () => { live = false; };
  }, [api, on]);
  return v;
}
