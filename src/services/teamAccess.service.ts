// Team access (README part 154; migration 058): an account owner shares the business dashboard and page
// editing with up to 5 people. This file is the data side: invites, acceptance, revocation, and the ONE
// membership check every shared request goes through (isActiveMember). The request side, which decides
// which account a request acts on and which routes a member may reach, is middleware/actingAccount.ts.
//
// Rules kept here:
//   • emails are compared lowercased, always;
//   • the invite token is random (32 bytes), stored only as its SHA-256 hash, valid 7 days, usable once;
//   • the invitee must be signed in with the invited email to accept;
//   • revoking is immediate: the membership check reads the table on every request (no cache);
//   • without migration 058 nobody is a member and the owner's screens say the feature is not ready.

import { createHash, randomBytes } from 'node:crypto';
import { supabase } from '../config/supabase';

/** Migration 058 has not run (same test as automation.service's missingTable, kept local: no service imports here). */
const missingTable = (m?: string, code?: string): boolean => code === '42P01' || /does not exist|schema cache|PGRST205/i.test(m ?? '');

export const MEMBER_LIMIT = 5;
export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export type MemberStatus = 'pending' | 'active' | 'revoked';
export type MemberRole = 'editor';

export interface MemberRow {
  id: string;
  owner_email: string;
  member_email: string;
  role: MemberRole;
  status: MemberStatus;
  invite_token_hash: string | null;
  invited_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
}

export class TeamError extends Error {
  constructor(public code:
    | 'not_migrated' | 'bad_email' | 'self' | 'limit' | 'already_member' | 'not_found'
    | 'invalid_token' | 'expired' | 'email_mismatch' | 'db', message: string = code) { super(message); }
}

const EMAIL_RE = /^[^\s@<>()",;:\\[\]]{1,64}@[^\s@<>()",;:\\[\]]{1,190}\.[A-Za-z]{2,24}$/;
export const normEmail = (e: unknown): string => (typeof e === 'string' ? e.trim().toLowerCase() : '');
export const validEmail = (e: string): boolean => e.length <= 254 && EMAIL_RE.test(e);

export function newInviteToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}
export const hashToken = (token: string): string => createHash('sha256').update(token, 'utf8').digest('hex');
/** A token is 43 base64url characters; anything else is not worth a database read. */
export const tokenShape = (t: unknown): t is string => typeof t === 'string' && /^[A-Za-z0-9_-]{43}$/.test(t);

export function inviteExpired(invitedAt: string, now = Date.now()): boolean {
  const t = Date.parse(invitedAt);
  return !Number.isFinite(t) || now - t > INVITE_TTL_MS;
}

/** "m***@gmail.com": enough for the invitee to know which address to sign in with, no more. */
export function maskEmail(e: string): string {
  const [user, domain] = e.split('@');
  if (!domain) return '***';
  return `${user.slice(0, 1)}***@${domain}`;
}

const COLS = 'id, owner_email, member_email, role, status, invite_token_hash, invited_at, accepted_at, revoked_at';
function dbError(e: { code?: string; message?: string } | null): TeamError {
  if (e && missingTable(e.message, e.code)) return new TeamError('not_migrated');
  return new TeamError('db', e?.message ?? 'db');
}

// ── The check every shared request goes through ─────────────────────────────────────────────────────────

/** Is `actor` an ACTIVE member of `owner`'s account? Pending, revoked, missing table and errors: no. */
export async function isActiveMember(owner: string, actor: string): Promise<MemberRole | null> {
  const o = normEmail(owner), a = normEmail(actor);
  if (!o || !a || o === a) return null;
  const { data, error } = await supabase.from('account_members').select('role, status')
    .eq('owner_email', o).eq('member_email', a).eq('status', 'active').maybeSingle();
  if (error || !data) return null;
  const row = data as { role?: string; status?: string };
  return row.status === 'active' && row.role === 'editor' ? 'editor' : null;
}

// ── Owner side ──────────────────────────────────────────────────────────────────────────────────────────

export async function listMembers(owner: string): Promise<MemberRow[]> {
  const { data, error } = await supabase.from('account_members').select(COLS)
    .eq('owner_email', normEmail(owner)).neq('status', 'revoked').order('invited_at', { ascending: true });
  if (error) throw dbError(error);
  return (data ?? []) as MemberRow[];
}

/**
 * Invite `memberEmail` (or send a fresh link to an invite that is still pending). Returns the raw token,
 * which only ever goes into the email; the table keeps its hash.
 */
export async function createInvite(ownerRaw: string, memberRaw: unknown): Promise<{ row: MemberRow; token: string; resent: boolean }> {
  const owner = normEmail(ownerRaw);
  const member = normEmail(memberRaw);
  if (!validEmail(member)) throw new TeamError('bad_email');
  if (member === owner) throw new TeamError('self');
  const live = await listMembers(owner);
  const { token, hash } = newInviteToken();
  const now = new Date().toISOString();
  const existing = live.find((m) => m.member_email === member);
  if (existing?.status === 'active') throw new TeamError('already_member');
  if (existing) {
    const { data, error } = await supabase.from('account_members')
      .update({ invite_token_hash: hash, invited_at: now })
      .eq('id', existing.id).eq('owner_email', owner).eq('status', 'pending').select(COLS).maybeSingle();
    if (error) throw dbError(error);
    if (!data) throw new TeamError('not_found');
    return { row: data as MemberRow, token, resent: true };
  }
  if (live.length >= MEMBER_LIMIT) throw new TeamError('limit');
  const { data, error } = await supabase.from('account_members')
    .insert({ owner_email: owner, member_email: member, role: 'editor', status: 'pending', invite_token_hash: hash, invited_at: now })
    .select(COLS).single();
  if (error) {
    if (/account_members_limit/.test(error.message ?? '')) throw new TeamError('limit');
    if (error.code === '23505') throw new TeamError('already_member');
    throw dbError(error);
  }
  return { row: data as MemberRow, token, resent: false };
}

/** Remove access at once. Only the owner's own rows can be touched. */
export async function revokeMember(ownerRaw: string, id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return false;
  const { data, error } = await supabase.from('account_members')
    .update({ status: 'revoked', revoked_at: new Date().toISOString(), invite_token_hash: null })
    .eq('id', id).eq('owner_email', normEmail(ownerRaw)).neq('status', 'revoked').select('id').maybeSingle();
  if (error) throw dbError(error);
  return !!data;
}

// ── Invitee side ────────────────────────────────────────────────────────────────────────────────────────

async function rowByToken(token: unknown): Promise<MemberRow> {
  if (!tokenShape(token)) throw new TeamError('invalid_token');
  const { data, error } = await supabase.from('account_members').select(COLS)
    .eq('invite_token_hash', hashToken(token)).maybeSingle();
  if (error) throw dbError(error);
  const row = data as MemberRow | null;
  if (!row || row.status !== 'pending') throw new TeamError('invalid_token');
  return row;
}

/** What the accept screen shows before the click. Same checks as accepting, nothing changes. */
export async function previewInvite(token: unknown, actorRaw: string): Promise<MemberRow> {
  const row = await rowByToken(token);
  if (inviteExpired(row.invited_at)) throw new TeamError('expired');
  if (row.member_email !== normEmail(actorRaw)) throw new TeamError('email_mismatch', maskEmail(row.member_email));
  return row;
}

/** pending -> active, once. The update is conditional on the same hash and status, so a second use fails. */
export async function acceptInvite(token: unknown, actorRaw: string): Promise<MemberRow> {
  const row = await previewInvite(token, actorRaw);
  const { data, error } = await supabase.from('account_members')
    .update({ status: 'active', accepted_at: new Date().toISOString(), invite_token_hash: null })
    .eq('id', row.id).eq('status', 'pending').eq('invite_token_hash', hashToken(token as string))
    .select(COLS).maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw new TeamError('invalid_token');
  return data as MemberRow;
}

/** The accounts `actor` may switch to (active memberships only). */
export async function accountsFor(actorRaw: string): Promise<Array<{ ownerEmail: string; role: MemberRole }>> {
  const { data, error } = await supabase.from('account_members').select('owner_email, role, status')
    .eq('member_email', normEmail(actorRaw)).eq('status', 'active');
  if (error) return [];
  return ((data ?? []) as Array<{ owner_email: string; role: string; status: string }>)
    .filter((r) => r.status === 'active' && r.role === 'editor')
    .map((r) => ({ ownerEmail: r.owner_email, role: 'editor' as const }));
}

/**
 * GX-17 (README part 175): an active member asks, for themselves, to get this account's lead and "waiting
 * for you" emails too (default off). Returns false when they are not an active member. not_migrated before 065.
 */
export async function setMemberNotify(ownerRaw: string, actorRaw: string, on: boolean): Promise<boolean> {
  const { data, error } = await supabase.from('account_members').update({ notify_emails: on })
    .eq('owner_email', normEmail(ownerRaw)).eq('member_email', normEmail(actorRaw)).eq('status', 'active').select('id');
  if (error) throw /notify_emails/.test(error.message ?? '') ? new TeamError('not_migrated') : dbError(error);
  return ((data ?? []) as unknown[]).length > 0;
}

/** The accounts where `actor` asked for the emails (GX-17). Empty before migration 065. */
export async function notifyingAccounts(actorRaw: string): Promise<Set<string>> {
  const { data, error } = await supabase.from('account_members').select('owner_email')
    .eq('member_email', normEmail(actorRaw)).eq('status', 'active').eq('notify_emails', true);
  if (error) return new Set();
  return new Set(((data ?? []) as Array<{ owner_email: string }>).map((r) => r.owner_email));
}

/** A member deleted their own Pagey account: their memberships go with it. Best effort. */
export async function removeMemberships(actorRaw: string): Promise<void> {
  try { await supabase.from('account_members').delete().eq('member_email', normEmail(actorRaw)); } catch { /* best effort */ }
}

/** The business's name for the switcher and the invite: the business card, else the newest page, else nothing. */
export async function businessNameOf(owner: string): Promise<string> {
  try {
    const { data } = await supabase.from('business_truth').select('card').eq('owner_email', normEmail(owner)).maybeSingle();
    const n = (data as { card?: { name?: unknown } } | null)?.card?.name;
    if (typeof n === 'string' && n.trim()) return n.trim().slice(0, 80);
  } catch { /* fall through */ }
  try {
    const { data } = await supabase.from('landing_pages').select('business_name').eq('owner_email', normEmail(owner))
      .is('parent_id', null).order('created_at', { ascending: false }).limit(1);
    const n = (data as Array<{ business_name?: unknown }> | null)?.[0]?.business_name;
    if (typeof n === 'string' && n.trim()) return n.trim().slice(0, 80);
  } catch { /* none */ }
  return '';
}

// ── Audit ───────────────────────────────────────────────────────────────────────────────────────────────

/** One line in account_audit. Never throws, never blocks the request it records. */
export async function audit(account: string, actor: string, action: string, target: string | null = null): Promise<void> {
  try {
    const { error } = await supabase.from('account_audit').insert({
      account_email: normEmail(account), actor_email: normEmail(actor), action: action.slice(0, 120), target: target ? target.slice(0, 200) : null,
    });
    if (error && !missingTable(error.message, error.code)) console.error('[TEAM] audit insert failed:', error.message?.slice(0, 160));
  } catch { /* best effort */ }
}
