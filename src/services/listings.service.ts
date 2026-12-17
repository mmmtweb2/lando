// "רישום העסק במקומות נוספים" (README part 170; migration 062): storage, the change reminder and the
// admin table. The pure rules are in listings.ts, the directories in config/listingsDirectories.ts.
//
// Nothing here touches a third-party site. The owner (or Moshe, as a service) lists the business by hand
// and marks each directory; when a detail other directories hold changes here, the owner is told where
// to update it: a notice on the dashboard (until dismissed) and one email.

import { Resend } from 'resend';
import { supabase } from '../config/supabase';
import { LISTING_DIRECTORIES, type DirectoryId, type ListingDirectory } from '../config/listingsDirectories';
import { type TruthCard, emptyCard } from './businessTruth';
import { missingTable } from './automation.service';
import { isEntitled } from './entitlements.service';
import { listRecipients, unsubUrl } from './digest.service';
import { senderFooterHtml, senderFooterText } from './mailFooter';
import {
  type ListingKit, type ListingStatus, type NapField, type StatusRow,
  buildKit, buildReminderEmail, changedNap, mergeFields, pagePhotos, reminderKey, remindTargets,
} from './listings';

export class ListingsError extends Error {
  constructor(public readonly code: 'not_migrated' | 'bad_input') { super(code); }
}

const APP_URL = (process.env.PUBLIC_APP_URL || 'https://pagey.co.il').replace(/\/$/, '');
export const LISTINGS_DASHBOARD_URL = `${APP_URL}/dashboard?area=listings`;
/** At most one reminder email a day per account; the dashboard notice collects every change meanwhile. */
export const REMINDER_EMAIL_GAP_MS = 24 * 3_600_000;

interface ListingRow { owner_email: string; directory: string; status: ListingStatus; listing_url: string | null; updated_at: string; updated_by: string | null }
interface NoticeRow { owner_email: string; fields: string[]; changed_at: string; dismissed_at: string | null; emailed_at: string | null; emailed_key: string | null }

const fail = (error: { message: string; code?: string }): never => {
  if (missingTable(error.message, error.code)) throw new ListingsError('not_migrated');
  throw new Error(error.message);
};

async function statusRows(email: string): Promise<ListingRow[]> {
  const { data, error } = await supabase.from('business_listings').select('owner_email, directory, status, listing_url, updated_at, updated_by').eq('owner_email', email);
  if (error) fail(error);
  return (data ?? []) as ListingRow[];
}

const toStatus = (rows: ListingRow[]): StatusRow[] => rows
  .filter((r) => LISTING_DIRECTORIES.some((d) => d.id === r.directory))
  .map((r) => ({ directory: r.directory as DirectoryId, status: r.status, listingUrl: r.listing_url }));

async function noticeRow(email: string): Promise<NoticeRow | null> {
  const { data, error } = await supabase.from('business_listings_notice').select('owner_email, fields, changed_at, dismissed_at, emailed_at, emailed_key').eq('owner_email', email).maybeSingle();
  if (error) fail(error);
  return (data as NoticeRow | null) ?? null;
}

/** The business's own landing page: its public URL when published, its logo and images. */
async function pageExtras(email: string): Promise<{ pageUrl: string | null; logoUrl: string | null; photoUrls: string[] }> {
  try {
    const { businessPageId } = await import('./seoPageAddon.service');
    const { shareUrl } = await import('./subdomain.service');
    const id = await businessPageId(email);
    if (!id) return { pageUrl: null, logoUrl: null, photoUrls: [] };
    const { data } = await supabase.from('landing_pages').select('slug, subdomain, status, logo_url, user_images').eq('id', id).maybeSingle();
    const p = data as { slug: string; subdomain: string | null; status: string; logo_url: string | null; user_images: unknown } | null;
    if (!p) return { pageUrl: null, logoUrl: null, photoUrls: [] };
    return { pageUrl: p.status === 'published' ? shareUrl(p.slug, p.subdomain) : null, logoUrl: p.logo_url, photoUrls: pagePhotos(p.user_images) };
  } catch { return { pageUrl: null, logoUrl: null, photoUrls: [] }; }
}

async function cardOf(email: string): Promise<{ card: TruthCard; approved: boolean } | null> {
  const { data, error } = await supabase.from('business_truth').select('card, approved_at').eq('owner_email', email).maybeSingle();
  if (error) { if (missingTable(error.message, error.code)) return null; throw new Error(error.message); }
  const r = data as { card: TruthCard | null; approved_at: string | null } | null;
  return r ? { card: { ...emptyCard(), ...(r.card ?? {}) }, approved: !!r.approved_at } : null;
}

// ── The owner's screen ───────────────────────────────────────────────────────

export interface DirectoryView extends ListingDirectory { status: ListingStatus; listingUrl: string | null; updatedAt: string | null }
export interface ListingsView {
  /** null until the business details were read from Google */
  kit: ListingKit | null;
  /** the details were approved ("הפרטים נכונים") */
  approved: boolean;
  directories: DirectoryView[];
  /** what changed since the owner last listed somewhere, while it is still to be done */
  notice: { fields: NapField[]; changedAt: string; targets: { id: DirectoryId; name: string; url: string }[] } | null;
}

function directoriesView(rows: ListingRow[]): DirectoryView[] {
  const by = new Map(rows.map((r) => [r.directory, r]));
  return LISTING_DIRECTORIES.map((d) => {
    const r = by.get(d.id);
    return { ...d, status: r?.status ?? 'none', listingUrl: r?.listing_url ?? null, updatedAt: r?.updated_at ?? null };
  });
}

function noticeView(n: NoticeRow | null, rows: ListingRow[]): ListingsView['notice'] {
  if (!n || n.dismissed_at || !n.fields?.length) return null;
  const targets = remindTargets(toStatus(rows));
  if (!targets.length) return null;
  return { fields: mergeFields(n.fields, []), changedAt: n.changed_at, targets: targets.map((t) => ({ id: t.id, name: t.name, url: t.listingUrl || t.url })) };
}

export async function getListings(email: string): Promise<ListingsView> {
  const [rows, notice, mine, extras] = await Promise.all([statusRows(email), noticeRow(email), cardOf(email), pageExtras(email)]);
  return {
    kit: mine ? buildKit(mine.card, extras) : null,
    approved: !!mine?.approved,
    directories: directoriesView(rows),
    notice: noticeView(notice, rows),
  };
}

/** Marks one directory. `by` is who did it (the owner, a team member, or "admin"). */
export async function setListing(email: string, directory: DirectoryId, status: ListingStatus, listingUrl: string, by: string, now = new Date()): Promise<DirectoryView> {
  const row = { owner_email: email, directory, status, listing_url: listingUrl || null, updated_by: by.slice(0, 200), updated_at: now.toISOString() };
  const { error } = await supabase.from('business_listings').upsert(row, { onConflict: 'owner_email,directory' });
  if (error) fail(error);
  const d = LISTING_DIRECTORIES.find((x) => x.id === directory)!;
  return { ...d, status, listingUrl: row.listing_url, updatedAt: row.updated_at };
}

/** "עדכנתי": hides the notice until the next change. */
export async function dismissNotice(email: string, now = new Date()): Promise<void> {
  const { error } = await supabase.from('business_listings_notice').update({ dismissed_at: now.toISOString() }).eq('owner_email', email);
  if (error) fail(error);
}

// ── The change reminder ──────────────────────────────────────────────────────

export interface ChangeDeps {
  statuses(email: string): Promise<StatusRow[]>;
  notice(email: string): Promise<NoticeRow | null>;
  saveNotice(row: NoticeRow): Promise<void>;
  extras(email: string): Promise<{ pageUrl: string | null; logoUrl: string | null; photoUrls: string[] }>;
  /** may we email this account (has the product, did not unsubscribe, mail is configured) */
  canEmail(email: string): Promise<boolean>;
  unsubUrl(email: string): string;
  send(to: string, mail: { subject: string; html: string; text: string; unsub: string }): Promise<void>;
}

const realChangeDeps: ChangeDeps = {
  statuses: async (email) => toStatus(await statusRows(email)),
  notice: noticeRow,
  async saveNotice(row) {
    const { error } = await supabase.from('business_listings_notice').upsert(row, { onConflict: 'owner_email' });
    if (error) fail(error);
  },
  extras: pageExtras,
  async canEmail(email) {
    if (!process.env.DIGEST_SECRET || !process.env.RESEND_API_KEY) return false;
    return (await listRecipients()).includes(email);
  },
  unsubUrl: (email) => unsubUrl(email),
  async send(to, m) {
    const r = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: `Pagey <${process.env.RESEND_FROM_EMAIL ?? 'onboarding@resend.dev'}>`, to: [to], subject: m.subject, html: m.html, text: m.text,
      headers: { 'List-Unsubscribe': `<${m.unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    });
    if (r.error) throw new Error(r.error.message);
  },
};

export type ChangeOutcome = 'no_change' | 'no_targets' | 'noticed' | 'emailed' | 'not_migrated' | 'failed';

/**
 * Called after the business card was saved (the owner's edit, a field sent to Google, "keep Google's
 * version"). When the name, phone, address, hours or website changed and at least one directory is
 * marked נשלח or פעיל: the dashboard notice shows (merged with one still showing), and one email goes
 * out, unless an email for the same values was already sent or one went out in the last 24 hours.
 * Never throws and never blocks the save.
 */
export async function onCardChanged(email: string, prev: TruthCard | null | undefined, next: TruthCard, now = new Date(), deps: ChangeDeps = realChangeDeps): Promise<ChangeOutcome> {
  try {
    const fields = changedNap(prev ? { ...emptyCard(), ...prev } : null, { ...emptyCard(), ...next });
    if (!fields.length) return 'no_change';
    const targets = remindTargets(await deps.statuses(email));
    if (!targets.length) return 'no_targets';
    const old = await deps.notice(email);
    const showing = old && !old.dismissed_at ? old.fields : [];
    const merged = mergeFields(showing, fields);
    const kit = buildKit(next, await deps.extras(email));
    const key = reminderKey(merged, kit);
    const row: NoticeRow = {
      owner_email: email, fields: merged, changed_at: now.toISOString(), dismissed_at: null,
      emailed_at: old?.emailed_at ?? null, emailed_key: old?.emailed_key ?? null,
    };
    const recent = !!old?.emailed_at && now.getTime() - Date.parse(old.emailed_at) < REMINDER_EMAIL_GAP_MS;
    let emailed = false;
    if (old?.emailed_key !== key && !recent && (await deps.canEmail(email))) {
      const unsub = deps.unsubUrl(email);
      const mail = buildReminderEmail(next.name, merged, kit, targets, LISTINGS_DASHBOARD_URL, {
        html: senderFooterHtml({ unsubUrl: unsub, reason: 'קיבלתם את המייל כי סימנתם ב-Pagey שהעסק רשום גם במקומות האלה.' }),
        text: senderFooterText(unsub),
      });
      try {
        await deps.send(email, { ...mail, unsub });
        row.emailed_at = now.toISOString(); row.emailed_key = key; emailed = true;
      } catch (e) { console.error('[LISTINGS] reminder email failed:', e instanceof Error ? e.message.slice(0, 160) : 'unknown'); }
    }
    await deps.saveNotice(row);
    return emailed ? 'emailed' : 'noticed';
  } catch (e) {
    if (e instanceof ListingsError && e.code === 'not_migrated') return 'not_migrated';
    console.error('[LISTINGS] change reminder failed:', e instanceof Error ? e.message.slice(0, 160) : 'unknown');
    return 'failed';
  }
}

// ── Admin: all subscribers × directories ─────────────────────────────────────

export interface AdminListingRow {
  email: string;
  business: string;
  phone: string;
  approved: boolean;
  kit: ListingKit | null;
  directories: Record<string, { status: ListingStatus; listingUrl: string | null; updatedAt: string | null; updatedBy: string | null }>;
  noticeFields: NapField[];
}

export async function adminListings(now = new Date()): Promise<{ rows: AdminListingRow[]; directories: ListingDirectory[] }> {
  const { data: prod, error } = await supabase.from('user_products').select('email, status, current_period_end').eq('product', 'seo_autopilot');
  if (error) throw new Error(error.message);
  const emails = ((prod ?? []) as { email: string; status: string; current_period_end: string | null }[]).filter((r) => isEntitled(r, now)).map((r) => r.email).slice(0, 1000);
  if (!emails.length) return { rows: [], directories: [...LISTING_DIRECTORIES] };
  const [truth, listings, notices] = await Promise.all([
    supabase.from('business_truth').select('owner_email, card, approved_at').in('owner_email', emails),
    supabase.from('business_listings').select('owner_email, directory, status, listing_url, updated_at, updated_by').in('owner_email', emails),
    supabase.from('business_listings_notice').select('owner_email, fields, changed_at, dismissed_at, emailed_at, emailed_key').in('owner_email', emails),
  ]);
  if (listings.error) fail(listings.error);
  if (notices.error) fail(notices.error);
  const cards = new Map(((truth.data ?? []) as { owner_email: string; card: TruthCard; approved_at: string | null }[]).map((r) => [r.owner_email, r]));
  const byOwner = new Map<string, ListingRow[]>();
  for (const r of (listings.data ?? []) as ListingRow[]) byOwner.set(r.owner_email, [...(byOwner.get(r.owner_email) ?? []), r]);
  const noticeBy = new Map(((notices.data ?? []) as NoticeRow[]).map((n) => [n.owner_email, n]));
  const rows = emails.map((email): AdminListingRow => {
    const t = cards.get(email);
    const card = t ? { ...emptyCard(), ...(t.card ?? {}) } : null;
    const mine = byOwner.get(email) ?? [];
    const directories: AdminListingRow['directories'] = {};
    for (const d of LISTING_DIRECTORIES) {
      const r = mine.find((x) => x.directory === d.id);
      directories[d.id] = { status: r?.status ?? 'none', listingUrl: r?.listing_url ?? null, updatedAt: r?.updated_at ?? null, updatedBy: r?.updated_by ?? null };
    }
    const n = noticeView(noticeBy.get(email) ?? null, mine);
    return { email, business: card?.name ?? '', phone: card?.phone ?? '', approved: !!t?.approved_at, kit: card ? buildKit(card) : null, directories, noticeFields: n?.fields ?? [] };
  });
  rows.sort((a, b) => (a.business || a.email).localeCompare(b.business || b.email, 'he'));
  return { rows, directories: [...LISTING_DIRECTORIES] };
}
