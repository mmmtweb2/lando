// The account's own state, as the server tells it (README part 175). Pure: no React, no network.
//   GET /api/me/status       → { entitlement: {state, endsAt, kind}, needsConsent, connectBlocked, monthlyDigest }
//   GET /api/me/email-prefs  → { prefs, items: [{type, label, on, available}], monthlyDigest }
//   PUT /api/me/email-prefs  { <type>: bool } | { all: bool }  → the same shape as GET

export type EntitlementState = 'none' | 'active' | 'ending' | 'ended';
export interface Entitlement { state: EntitlementState; endsAt: string | null; kind: 'beta' | 'paid' | null }
export interface MeStatus {
  entitlement: Entitlement;
  /** approved details, but the consent to publish was cleared when the product ended (GX-04) */
  needsConsent: boolean;
  /** Google connect is on, but closed for this account on purpose (GBP_CONNECT_ALLOWED_EMAILS) */
  connectBlocked: boolean;
  /** the monthly summary email is sent at all: promise it only then (GX-16) */
  monthlyDigest: boolean;
}

const STATES: readonly EntitlementState[] = ['none', 'active', 'ending', 'ended'];
const isoOrNull = (v: unknown): string | null => (typeof v === 'string' && Number.isFinite(Date.parse(v)) ? v : null);

/** The body of GET /api/me/status, or null when it is not that shape. */
export function parseMeStatus(b: unknown): MeStatus | null {
  if (!b || typeof b !== 'object') return null;
  const o = b as Record<string, unknown>;
  const e = o.entitlement as Record<string, unknown> | null | undefined;
  if (!e || typeof e !== 'object' || !STATES.includes(e.state as EntitlementState)) return null;
  return {
    entitlement: { state: e.state as EntitlementState, endsAt: isoOrNull(e.endsAt), kind: e.kind === 'beta' || e.kind === 'paid' ? e.kind : null },
    needsConsent: o.needsConsent === true,
    connectBlocked: o.connectBlocked === true,
    monthlyDigest: o.monthlyDigest === true,
  };
}

/** How long before the end the home says it is coming (the server emails 7 days before). */
export const ENDING_NOTICE_DAYS = 30;

export interface EndNotice { ended: boolean; at: string | null; beta: boolean }

/**
 * GX-05: what the home says about the end of the promotion product. `ended`: it ended (the date when known);
 * `ending`: it ends within ENDING_NOTICE_DAYS (a renewing paid plan is `active`, never `ending`). Otherwise nothing.
 */
export function endNotice(e: Entitlement | null | undefined, now = new Date()): EndNotice | null {
  if (!e) return null;
  const beta = e.kind === 'beta';
  if (e.state === 'ended') return { ended: true, at: e.endsAt, beta };
  if (e.state !== 'ending' || !e.endsAt) return null;
  const ms = Date.parse(e.endsAt) - now.getTime();
  if (ms <= 0) return { ended: true, at: e.endsAt, beta };
  return ms <= ENDING_NOTICE_DAYS * 86400e3 ? { ended: false, at: e.endsAt, beta } : null;
}

export interface EmailPrefItem { type: string; label: string; on: boolean; available: boolean }

/** The switches of GET/PUT /api/me/email-prefs in the server's order and words, or null when the endpoint did not answer with them. */
export function parseEmailPrefs(b: unknown): EmailPrefItem[] | null {
  if (!b || typeof b !== 'object') return null;
  const items = (b as { items?: unknown }).items;
  if (!Array.isArray(items)) return null;
  const out: EmailPrefItem[] = [];
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    const x = it as Record<string, unknown>;
    if (typeof x.type !== 'string' || typeof x.label !== 'string' || typeof x.on !== 'boolean') continue;
    out.push({ type: x.type, label: x.label, on: x.on, available: x.available !== false });
  }
  return out.length ? out : null;
}

/** "בלי מיילים בכלל" is on when every switch that is sent at all is off. */
export const allEmailsOff = (items: readonly EmailPrefItem[]): boolean => {
  const live = items.filter((i) => i.available);
  return live.length > 0 && live.every((i) => !i.on);
};
