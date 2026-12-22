// Team access calls (README part 154; server: src/routes/team.routes.ts). Never carry the shared-account
// header: these always belong to the signed-in person.
import { authFetch } from './api';

export interface TeamMember {
  id: string;
  email: string;
  role: 'editor';
  status: 'pending' | 'active';
  invitedAt: string;
  acceptedAt: string | null;
  expired: boolean;
}
export interface SharedAccount {
  ownerEmail: string; business: string; role: 'editor'; hasSeo: boolean;
  /** README part 175 (GX-17): this member also gets the account's inquiry and "waiting" emails */
  notifyEmails?: boolean;
}
export interface InviteInfo { ownerEmail: string; business: string; role: 'editor' }

const GENERIC = 'משהו השתבש. נסו שוב בעוד רגע.';
export class TeamApiError extends Error {
  code?: string;
  invitedEmail?: string;
  constructor(message: string, code?: string, invitedEmail?: string) { super(message); this.code = code; this.invitedEmail = invitedEmail; }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await authFetch(path, { ...init, headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) } });
  } catch { throw new TeamApiError('אין חיבור לאינטרנט. בדקו את החיבור ונסו שוב.'); }
  if (r.status === 204) return undefined as T;
  const body = await r.json().catch(() => null) as (T & { error?: string; code?: string; invitedEmail?: string }) | null;
  if (!r.ok) throw new TeamApiError(body?.error ?? GENERIC, body?.code, body?.invitedEmail);
  return body as T;
}

export const teamApi = {
  members: () => call<{ members: TeamMember[]; limit: number; ready?: boolean }>('/api/team/members'),
  invite: (email: string) => call<{ member: TeamMember; emailSent: boolean }>('/api/team/members', { method: 'POST', body: JSON.stringify({ email }) }),
  revoke: (id: string) => call<void>(`/api/team/members/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  accounts: () => call<{ accounts: SharedAccount[] }>('/api/team/accounts'),
  /** the member, for themselves: get this account's emails too (GX-17) */
  setNotify: (owner: string, on: boolean) => call<{ ok: true; notifyEmails: boolean }>(`/api/team/accounts/${encodeURIComponent(owner)}/notify`, { method: 'PUT', body: JSON.stringify({ on }) }),
  preview: (token: string) => call<InviteInfo>('/api/team/invite/preview', { method: 'POST', body: JSON.stringify({ token }) }),
  accept: (token: string) => call<InviteInfo>('/api/team/invite/accept', { method: 'POST', body: JSON.stringify({ token }) }),
};

/** "הנגרייה של owner@x.co" — the switcher's name for an account the person is a member of. */
export function accountLabel(a: Pick<SharedAccount, 'business' | 'ownerEmail'>): string {
  return a.business ? `${a.business} של ${a.ownerEmail}` : `החשבון של ${a.ownerEmail}`;
}

/** The invite link's token, kept through sign-in (the login page only returns to a plain path). */
const TOKEN_KEY = 'pagey_team_invite';
export function rememberInviteToken(t: string): void { try { window.localStorage.setItem(TOKEN_KEY, t); } catch { /* ignore */ } }
export function recallInviteToken(): string | null { try { return window.localStorage.getItem(TOKEN_KEY); } catch { return null; } }
export function forgetInviteToken(): void { try { window.localStorage.removeItem(TOKEN_KEY); } catch { /* ignore */ } }
