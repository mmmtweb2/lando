// Team access endpoints (README part 154). Owner side: list, invite, remove. Invitee side: preview and accept
// an invite, list the accounts they can switch to. None of these is a member route: a request that carries
// the shared-account header is refused by requireAuth before it gets here, and the owner side also runs
// requireAccountOwner (routes/team.routes.ts).

import type { Request, Response } from 'express';
import {
  MEMBER_LIMIT, TeamError, acceptInvite, accountsFor, audit, businessNameOf, createInvite, inviteExpired,
  listMembers, notifyingAccounts, previewInvite, revokeMember, setMemberNotify, type MemberRow,
} from '../services/teamAccess.service';
import { sendInviteEmail } from '../services/teamInvite.mailer';
import { getEntitlements } from '../services/entitlements.service';
import { serverError } from '../utils/httpErrors';

const MSG: Record<TeamError['code'], { status: number; error: string }> = {
  not_migrated: { status: 503, error: 'שיתוף הגישה עוד לא זמין. נסו שוב מאוחר יותר.' },
  bad_email: { status: 400, error: 'כתובת המייל לא תקינה. בדקו אותה ונסו שוב.' },
  self: { status: 400, error: 'זו כתובת המייל שלכם. הזינו את המייל של מי שתרצו לשתף.' },
  limit: { status: 400, error: `אפשר לשתף גישה עם עד ${MEMBER_LIMIT} אנשים. הסירו גישה של מישהו כדי להזמין אחר.` },
  already_member: { status: 409, error: 'לכתובת הזו כבר יש גישה לחשבון.' },
  not_found: { status: 404, error: 'ההזמנה לא נמצאה.' },
  invalid_token: { status: 400, error: 'הקישור לא תקף או שכבר השתמשו בו. בקשו מבעלי החשבון לשלוח הזמנה חדשה.' },
  expired: { status: 410, error: 'תוקף ההזמנה פג (7 ימים). בקשו מבעלי החשבון לשלוח הזמנה חדשה.' },
  email_mismatch: { status: 403, error: 'ההזמנה נשלחה לכתובת מייל אחרת. התחברו עם הכתובת שאליה נשלחה ההזמנה.' },
  db: { status: 500, error: 'שגיאה בשרת. נסו שוב, ואם זה נמשך צרו איתנו קשר.' },
};

function fail(res: Response, e: unknown): void {
  if (e instanceof TeamError) {
    const m = MSG[e.code];
    if (e.code === 'db') { serverError(res, e, '[TEAM]'); return; }
    res.status(m.status).json({ error: m.error, code: e.code, ...(e.code === 'email_mismatch' ? { invitedEmail: e.message } : {}) });
    return;
  }
  serverError(res, e, '[TEAM]');
}

const view = (m: MemberRow) => ({
  id: m.id, email: m.member_email, role: m.role, status: m.status,
  invitedAt: m.invited_at, acceptedAt: m.accepted_at,
  expired: m.status === 'pending' && inviteExpired(m.invited_at),
});

/** GET /api/team/members (owner) */
export async function getMembers(req: Request, res: Response): Promise<void> {
  try {
    const rows = await listMembers(req.authEmail!);
    res.json({ members: rows.map(view), limit: MEMBER_LIMIT });
  } catch (e) {
    if (e instanceof TeamError && e.code === 'not_migrated') { res.json({ members: [], limit: MEMBER_LIMIT, ready: false }); return; }
    fail(res, e);
  }
}

/** POST /api/team/members { email } (owner): invite, or send a fresh link to a pending invite. */
export async function postMember(req: Request, res: Response): Promise<void> {
  const owner = req.authEmail!;
  try {
    const { row, token, resent } = await createInvite(owner, (req.body as { email?: unknown } | undefined)?.email);
    const sent = await sendInviteEmail({ ownerEmail: owner, business: await businessNameOf(owner), memberEmail: row.member_email, token });
    void audit(owner, owner, resent ? 'team.invite_resent' : 'team.invite', row.member_email);
    res.status(resent ? 200 : 201).json({ member: view(row), emailSent: sent });
  } catch (e) { fail(res, e); }
}

/** DELETE /api/team/members/:id (owner): access ends at once. */
export async function deleteMember(req: Request, res: Response): Promise<void> {
  try {
    const ok = await revokeMember(req.authEmail!, String(req.params.id ?? ''));
    if (!ok) { res.status(404).json({ error: MSG.not_found.error, code: 'not_found' }); return; }
    void audit(req.authEmail!, req.authEmail!, 'team.revoke', String(req.params.id));
    res.status(204).send();
  } catch (e) { fail(res, e); }
}

/** POST /api/team/invite/preview { token } (signed in): who invited, before accepting. */
export async function postPreview(req: Request, res: Response): Promise<void> {
  try {
    const row = await previewInvite((req.body as { token?: unknown } | undefined)?.token, req.authEmail!);
    res.json({ ownerEmail: row.owner_email, business: await businessNameOf(row.owner_email), role: row.role });
  } catch (e) { fail(res, e); }
}

/** POST /api/team/invite/accept { token } (signed in with the invited email). */
export async function postAccept(req: Request, res: Response): Promise<void> {
  try {
    const row = await acceptInvite((req.body as { token?: unknown } | undefined)?.token, req.authEmail!);
    void audit(row.owner_email, req.authEmail!, 'team.accept', row.member_email);
    res.json({ ownerEmail: row.owner_email, business: await businessNameOf(row.owner_email), role: row.role });
  } catch (e) { fail(res, e); }
}

/** GET /api/team/accounts (signed in): the owners' accounts this person may switch to, for the switcher. */
export async function getAccounts(req: Request, res: Response): Promise<void> {
  try {
    const list = await accountsFor(req.authEmail!);
    const notify = await notifyingAccounts(req.authEmail!);
    const accounts = await Promise.all(list.map(async (a) => {
      const [business, ent] = await Promise.all([businessNameOf(a.ownerEmail), getEntitlements(a.ownerEmail).catch(() => null)]);
      // notifyEmails (README part 175, GX-17): this member also gets the account's lead and "waiting" emails.
      return { ownerEmail: a.ownerEmail, business, role: a.role, hasSeo: ent?.seo_autopilot === true, notifyEmails: notify.has(a.ownerEmail) };
    }));
    res.json({ accounts });
  } catch (e) { serverError(res, e, '[TEAM]'); }
}

/** PUT /api/team/accounts/:owner/notify { on: boolean } (signed in, the member for themselves): GX-17. */
export async function putNotify(req: Request, res: Response): Promise<void> {
  const on = (req.body as { on?: unknown } | undefined)?.on;
  if (typeof on !== 'boolean') { res.status(400).json({ error: 'בקשה לא תקינה.' }); return; }
  try {
    const owner = decodeURIComponent(String(req.params.owner ?? ''));
    if (!(await setMemberNotify(owner, req.authEmail!, on))) { res.status(404).json({ error: MSG.not_found.error, code: 'not_found' }); return; }
    void audit(owner, req.authEmail!, on ? 'team.notify_on' : 'team.notify_off', req.authEmail!);
    res.json({ ok: true, notifyEmails: on });
  } catch (e) { fail(res, e); }
}
