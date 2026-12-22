// Which landing-page look to render. "Pinkas" (v3) is the default for every
// page; ?design=1 (classic) and ?design=2 (v2) are the opt-outs; ?design=3 forces v3.
// GX-15 (README part 176): search pages ("עמודים לחיפושים", parent_id set) use the same look as the site they
// belong to (v3), with the site's current colours and logo (the server's read, src/services/childDesign.ts).
// They used to keep the classic look. Languages stay on the site itself (a search page is Hebrew).
export function isDesignV3(designParam: string | null, page: { parent_id?: string | null } | null | undefined): boolean {
  if (designParam === '3') return true;
  if (designParam === '1' || designParam === '2') return false;
  return !!page;
}
