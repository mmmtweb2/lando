// README part 176: the numbers in the head of "האתר שלי". Pure.

/** This calendar month's inquiries of one site (Israel time is close enough for a count on the dashboard). */
export function monthInquiries(leads: { landing_page_id: string; created_at: string }[] | null, siteId: string, now = new Date()): number {
  if (!leads) return 0;
  const start = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return leads.filter((l) => l.landing_page_id === siteId && Date.parse(l.created_at) >= start).length;
}
