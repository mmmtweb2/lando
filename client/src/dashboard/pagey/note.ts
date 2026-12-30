// "פתק מ-Pagey" (redesign phase 2, docs/redesign-pagey-assistant.md): one short note at the top of the dashboard
// home, in Pagey's own voice. Pure: no React, no network, no live AI. It is built ONLY from data the dashboard has
// already loaded, and every sentence about work done stands on a record in that data. No record = no claim.
//
//   - what I did in the last 7 days (at most three lines: posts published, review replies, the profile synced…)
//   - ONE thing left for the owner (reconnect Google, approve drafts, reply to an inquiry, send a review link…)
//   - the character's mood, picked by the state
//
// A team member (README part 154) never gets an owner-only action: since README part 181 that is only creating a
// page from /create and publishing one outside the subscription (credits or a payment). Connecting Google is
// theirs too. For those two the note says that the owner does it, and offers no button.

import type { Activity, Automation, GbpStatus, Post } from '../v3/autopilot/types';
import { leadCounts } from '../v4/leads';

export type NoteMood = 'working' | 'success' | 'pointing' | 'question' | 'waving';

/** What the note's one button does. The screen decides where it leads (and may leave a button out). */
export type NoteActionId =
  | 'reconnect' | 'resume' | 'approve_replies' | 'approve_post' | 'reply_inquiry' | 'send_review_link'
  | 'finish_setup' | 'create_page' | 'publish_draft';

/**
 * new       – nothing happened yet: the first hello
 * attention – there is one thing for the owner
 * done      – work was done, and nothing waits
 * quiet     – no work in the last 7 days, and nothing waits
 * paused    – publishing is off (by the owner, or not switched on yet on our side)
 * error     – what I did could not be loaded right now (nothing is claimed)
 */
export type NoteState = 'new' | 'attention' | 'done' | 'quiet' | 'paused' | 'error';

export interface NoteAsk { id: NoteActionId; text: string; cta: string }

export interface PageyNote {
  state: NoteState;
  mood: NoteMood;
  /** one opening sentence */
  lead: string;
  /** what I did, at most three short lines; every one is backed by a record */
  done: string[];
  /** the one thing left, or null */
  ask: NoteAsk | null;
  /** a closing line when nothing waits (or a plain fact a member cannot act on) */
  tail: string | null;
}

export const NOTE_TITLE = 'פתק מ-Pagey';
export const NOTE_DISMISS = 'הסתרה עד השבוע הבא';
export const NOTE_DONE_TITLE = 'מה עשיתי בשבוע האחרון';
/** The window the note speaks about: the last 7 days, so a Sunday morning is not "nothing happened". */
export const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_DONE = 3;
/** The review-link ask. True whatever rule decided it (the month's or the last 14 days'): it claims nothing about the past. */
/** Real blocks the system checks live: a click never hides them (README part 187). */
const UNSKIPPABLE = new Set<NoteActionId>(['reconnect', 'resume', 'finish_setup']);
export const REVIEW_ASK_TEXT = 'לקוח מרוצה אחד, ביקורת אחת חדשה. שלחו לו את הקישור לביקורת בוואטסאפ.';

// ── the input ─────────────────────────────────────────────────────────────────────

export interface PromoNoteInput {
  product: 'promo';
  now: Date;
  /** a team member working in someone else's account */
  member: boolean;
  /** the business details: still loading, could not load, waiting for approval, approved (ISO date) */
  details: 'loading' | 'error' | 'pending' | { approvedAt: string };
  /** null = not loaded or failed (then nothing is claimed) */
  activity: Activity[] | null;
  activityFailed: boolean;
  automation: Pick<Automation, 'live' | 'postsMode' | 'repliesMode'> | null;
  posts: Pick<Post, 'status' | 'expectedAt' | 'publishAfter'>[] | null;
  /** review reply drafts that wait for the owner; null = unknown */
  pendingReplies: number | null;
  gbp: GbpStatus | null;
  /** the inquiries list (only the dates are read); null = unknown */
  /** contacted_at: the owner's "חזרתי ללקוח" mark (v4); a marked inquiry is not new (v4/leads.ts) */
  leads: { created_at: string; contacted_at?: string | null }[] | null;
  /** review requests sent this calendar month; null = unknown */
  reviewRequestsThisMonth: number | null;
  /**
   * README part 187: the review-link nudge decided from the last 14 days (v4/taskState.ts reviewLinkDue). When
   * given, it replaces the calendar-month rule above.
   */
  reviewLinkDue?: boolean;
  /** README part 187: a task the owner marked "בוצע" or "תזכירו לי בעוד שבוע": the next one in line shows instead */
  skip?: (id: NoteActionId) => boolean;
  /**
   * The older promotion screens (no automatic product): there is no activity log and nothing is published by
   * itself, so the note claims nothing done and only names the one thing left.
   */
  legacy?: boolean;
}

export interface PagesNoteInput {
  product: 'pages';
  now: Date;
  member: boolean;
  /** the pages could not be loaded */
  failed: boolean;
  pages: { status: 'draft' | 'published' | 'frozen' | null; view_count?: number | null; cta_click_count?: number | null }[];
  leads: { created_at: string; contacted_at?: string | null }[];
  skip?: (id: NoteActionId) => boolean;
}

export type NoteInput = PromoNoteInput | PagesNoteInput;

// ── helpers ───────────────────────────────────────────────────────────────────────

const inWeek = (iso: string | null | undefined, now: Date): boolean => {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return Number.isFinite(t) && t <= now.getTime() && now.getTime() - t < WEEK_MS;
};

const count = (n: number, one: string, many: (n: number) => string) => (n === 1 ? one : many(n));

/** The lines of what I did, from the activity records of the last 7 days. Order: what matters most first. */
export function doneLines(activity: Activity[], now: Date): string[] {
  const week = activity.filter((a) => inWeek(a.createdAt, now));
  const n = (...kinds: string[]) => week.filter((a) => kinds.includes(a.kind)).length;
  const out: string[] = [];
  const posts = n('post_published');
  if (posts) out.push(count(posts, 'פרסמתי פוסט חדש בכרטיס שלכם בגוגל.', (k) => `פרסמתי ${k} פוסטים בכרטיס שלכם בגוגל.`));
  const replies = n('reply_published');
  if (replies) out.push(count(replies, 'פרסמתי בגוגל תשובה לביקורת.', (k) => `פרסמתי בגוגל ${k} תשובות לביקורות.`));
  const drafts = n('reply_drafted');
  if (drafts) out.push(count(drafts, 'הכנתי תשובה לביקורת, והיא מחכה לכם.', (k) => `הכנתי ${k} תשובות לביקורות, והן מחכות לכם.`));
  if (n('card_synced', 'card_field_synced')) out.push('עדכנתי את פרטי הכרטיס שלכם בגוגל.');
  const photos = n('photo_added', 'photo_to_page');
  if (photos) out.push(count(photos, 'הוספתי תמונה חדשה.', (k) => `הוספתי ${k} תמונות חדשות.`));
  if (n('page_created')) out.push('בניתי לכם אתר חדש.');
  if (n('post_planned') && !posts) out.push('כתבתי את הפוסט הבא, והוא מתוזמן.');
  const failed = n('post_failed');
  if (failed) out.push(count(failed, 'פוסט אחד לא עלה לגוגל. הפרטים במסך הפעולות.', (k) => `${k} פוסטים לא עלו לגוגל. הפרטים במסך הפעולות.`));
  return out.slice(0, MAX_DONE);
}

/** Does the Google connection need the owner? */
const gbpLost = (g: GbpStatus | null) => !!g && g.enabled && (g.needsReconnect || !g.connected);

/** The owner switched off both posts and review replies (publishing is on our side): Pagey is "on a break". */
export const ownerPaused = (a: Pick<Automation, 'live' | 'postsMode' | 'repliesMode'> | null | undefined): boolean =>
  !!a && a.live && a.postsMode === 'off' && a.repliesMode === 'off';

// ── the note ──────────────────────────────────────────────────────────────────────

export function buildPageyNote(input: NoteInput): PageyNote | null {
  return input.product === 'pages' ? pagesNote(input) : promoNote(input);
}

function promoNote(d: PromoNoteInput): PageyNote | null {
  // While the details load, or when they failed (the home shows its own error box), there is no note.
  if (d.details === 'loading' || d.details === 'error') return null;

  // Before the approval: the hello. Nothing was done yet, so nothing is claimed.
  if (d.details === 'pending') {
    const notConnected = !!d.gbp && d.gbp.enabled && !d.gbp.connected;
    return {
      state: 'new', mood: 'waving', lead: 'היי, אני Pagey. אני מוכן להתחיל לעבוד בשבילכם בגוגל.', done: [],
      ask: notConnected
        ? { id: 'finish_setup', text: 'חסר לי רק דבר אחד: לחבר את הכרטיס שלכם בגוגל.', cta: 'המשך ההקמה' }
        : { id: 'finish_setup', text: 'חסר לי רק דבר אחד: שתאשרו את פרטי העסק.', cta: 'אישור פרטי העסק' },
      tail: null,
    };
  }

  if (d.legacy) return legacyNote(d);

  const done = d.activity ? doneLines(d.activity, d.now) : [];
  const justStarted = inWeek(d.details.approvedAt, d.now);
  const lost = gbpLost(d.gbp);
  const a = d.automation;
  const notOpen = !!a && !a.live;
  const paused = ownerPaused(a);
  const postWaits = !!a && a.live && a.postsMode === 'approve' && (d.posts ?? []).some((p) => p.status === 'scheduled');
  const newLeads = leadCounts(d.leads, d.now).fresh;

  // The one thing left, most urgent first. A member never gets an owner-only action. A task the owner marked
  // (d.skip) gives way to the next one; a broken connection or a pause is never skippable.
  const skip = (id: NoteActionId) => !UNSKIPPABLE.has(id) && !!d.skip?.(id);
  const reviewDue = d.reviewLinkDue ?? d.reviewRequestsThisMonth === 0;
  const cands: NoteAsk[] = [];
  if (lost) {
    cands.push({ id: 'reconnect', text: 'החיבור לכרטיס שלכם בגוגל נותק, ובלי חיבור אני לא יכול לפרסם.', cta: 'חיבור הכרטיס בגוגל מחדש' });
  } else if (paused) {
    cands.push({ id: 'resume', text: 'הפוסטים והתשובות לביקורות כבויים בהגדרות.', cta: 'הפעלת הפוסטים והתשובות' });
  } else {
    if ((d.pendingReplies ?? 0) > 0) {
      const k = d.pendingReplies!;
      cands.push({ id: 'approve_replies', text: count(k, 'יש תשובה לביקורת שמחכה לאישור שלכם.', (x) => `יש ${x} תשובות לביקורות שמחכות לאישור שלכם.`), cta: 'אישור התשובות' });
    }
    if (postWaits) cands.push({ id: 'approve_post', text: 'הפוסט הבא מוכן ומחכה לאישור שלכם.', cta: 'הצצה בפוסט ואישור' });
    if (newLeads > 0) cands.push({ id: 'reply_inquiry', text: count(newLeads, 'הגיעה אליכם פנייה חדשה. כדאי לחזור ללקוח מהר.', (x) => `הגיעו אליכם ${x} פניות חדשות. כדאי לחזור אליהן מהר.`), cta: 'חזרה ללקוחות' });
    if (reviewDue && !notOpen) cands.push({ id: 'send_review_link', text: REVIEW_ASK_TEXT, cta: 'שליחת קישור לביקורת' });
  }
  const ask: NoteAsk | null = cands.find((c) => !skip(c.id)) ?? null;
  const tail: string | null = null;

  // The state, the mood and the opening sentence.
  if (notOpen) {
    return { state: 'paused', mood: 'question', lead: 'הפרסום האוטומטי עוד לא נפתח בחשבון, ולכן עוד לא פרסמתי בשבילכם. נעדכן אתכם כשזה יתחיל.', done, ask, tail };
  }
  if (paused) {
    return { state: 'paused', mood: 'question', lead: done.length ? 'זה מה שעשיתי בשבוע האחרון:' : 'אני בהפסקה כרגע, לפי הבחירה שלכם. בינתיים לא אפרסם כלום.', done, ask, tail };
  }
  if (lost) {
    return { state: 'attention', mood: d.member ? 'question' : 'pointing', lead: done.length ? 'זה מה שעשיתי בשבוע האחרון:' : 'השבוע לא יכולתי לפרסם בשבילכם.', done, ask, tail };
  }
  if (d.activityFailed && d.activity === null) {
    // Nothing is claimed: we could not read what was done.
    return { state: 'error', mood: 'question', lead: 'לא הצלחתי לטעון עכשיו את רשימת מה שעשיתי. נסו לרענן בעוד רגע.', done: [], ask, tail };
  }
  if (done.length === 0 && justStarted) {
    return { state: 'new', mood: 'working', lead: 'התחלתי לעבוד בשבילכם. הפעולות הראשונות שלי יופיעו כאן.', done, ask, tail };
  }
  if (ask) {
    return { state: 'attention', mood: 'pointing', lead: done.length ? 'זה מה שעשיתי בשבוע האחרון:' : 'בשבוע האחרון לא נרשמו פעולות שלי.', done, ask, tail };
  }
  if (done.length) {
    return { state: 'done', mood: 'success', lead: 'זה מה שעשיתי בשבוע האחרון:', done, ask: null, tail: 'אין שום דבר שמחכה לכם. המשיכו בעבודה שלכם, אני ממשיך בשלי.' };
  }
  const next = (d.posts ?? []).some((p) => p.status === 'scheduled');
  return { state: 'quiet', mood: 'working', lead: 'בשבוע האחרון לא נרשמו פעולות שלי.', done, ask: null, tail: next ? 'הפוסט הבא כבר מתוזמן. אין שום דבר שמחכה לכם.' : 'אין שום דבר שמחכה לכם.' };
}

/** The older promotion screens: no activity log, nothing published by itself. Only the one thing left. */
function legacyNote(d: PromoNoteInput): PageyNote {
  const lost = gbpLost(d.gbp);
  const newLeads = leadCounts(d.leads, d.now).fresh;
  const skip = (id: NoteActionId) => !UNSKIPPABLE.has(id) && !!d.skip?.(id);
  const cands: NoteAsk[] = [];
  if (lost) {
    cands.push({ id: 'reconnect', text: 'החיבור לכרטיס שלכם בגוגל נותק. כדאי לחבר אותו מחדש.', cta: 'חיבור הכרטיס בגוגל מחדש' });
  } else {
    if ((d.pendingReplies ?? 0) > 0) {
      const k = d.pendingReplies!;
      cands.push({ id: 'approve_replies', text: count(k, 'יש תשובה מוכנה לביקורת, שמחכה לכם.', (x) => `יש ${x} תשובות מוכנות לביקורות, שמחכות לכם.`), cta: 'אישור התשובות' });
    }
    if (newLeads > 0) cands.push({ id: 'reply_inquiry', text: count(newLeads, 'הגיעה אליכם פנייה חדשה. כדאי לחזור ללקוח מהר.', (x) => `הגיעו אליכם ${x} פניות חדשות. כדאי לחזור אליהן מהר.`), cta: 'חזרה ללקוחות' });
    if (d.reviewLinkDue ?? d.reviewRequestsThisMonth === 0) cands.push({ id: 'send_review_link', text: REVIEW_ASK_TEXT, cta: 'שליחת קישור לביקורת' });
  }
  const ask: NoteAsk | null = cands.find((c) => !skip(c.id)) ?? null;
  const tail: string | null = null;
  if (ask) return { state: 'attention', mood: 'pointing', lead: 'הנה הדבר האחד שהכי חשוב השבוע:', done: [], ask, tail };
  if (tail) return { state: 'attention', mood: 'question', lead: 'דבר אחד שכדאי לדעת השבוע:', done: [], ask: null, tail };
  return { state: 'quiet', mood: 'working', lead: 'אין שום דבר דחוף השבוע.', done: [], ask: null, tail: 'כשיהיה משהו שמחכה לכם, אכתוב אותו כאן.' };
}

function pagesNote(d: PagesNoteInput): PageyNote | null {
  // The pages could not be loaded: the screen shows its own error. Nothing is claimed.
  if (d.failed) return null;
  const published = d.pages.filter((p) => p.status === 'published');
  const drafts = d.pages.filter((p) => p.status === 'draft');
  const { week: weekLeads, fresh: newLeads } = leadCounts(d.leads, d.now);

  if (d.pages.length === 0) {
    return d.member
      ? { state: 'new', mood: 'waving', lead: 'היי, אני Pagey. עוד אין אתר בחשבון הזה.', done: [], ask: null, tail: 'יצירת אתר נשארת אצל בעלי החשבון.' }
      : { state: 'new', mood: 'waving', lead: 'היי, אני Pagey. אני בונה איתכם אתר לעסק, בכמה דקות.', done: [], ask: d.skip?.('create_page') ? null : { id: 'create_page', text: 'ספרו לי על העסק, ואני כותב ומעצב את האתר.', cta: 'יצירת האתר שלי' }, tail: null };
  }

  // What is true: the page is live, and what it brought. These are counters from the pages themselves.
  const done: string[] = [];
  if (weekLeads) done.push(count(weekLeads, 'האתר הביא לכם פנייה בשבוע האחרון.', (k) => `האתרים הביאו לכם ${k} פניות בשבוע האחרון.`));
  if (published.length) {
    const views = published.reduce((s, p) => s + (p.view_count ?? 0), 0);
    const clicks = published.reduce((s, p) => s + (p.cta_click_count ?? 0), 0);
    done.push(count(published.length, 'האתר שלכם פתוח ללקוחות.', (k) => `${k} אתרים שלכם פתוחים ללקוחות.`) + (views > 0 ? ` עד היום: ${views.toLocaleString('he-IL')} צפיות ו-${clicks.toLocaleString('he-IL')} לחיצות.` : ''));
  }

  const skip = (id: NoteActionId) => !UNSKIPPABLE.has(id) && !!d.skip?.(id);
  let ask: NoteAsk | null = null;
  let tail: string | null = null;
  if (newLeads > 0 && !skip('reply_inquiry')) {
    ask = { id: 'reply_inquiry', text: 'כדאי לחזור ללקוחות מהר, כל עוד הם זוכרים אתכם.', cta: 'חזרה ללקוחות' };
  } else if (published.length === 0 && drafts.length > 0) {
    if (d.member) tail = 'האתר מוכן ועוד לא פורסם. הפרסום נשאר אצל בעלי החשבון.';
    else if (!skip('publish_draft')) ask = { id: 'publish_draft', text: 'האתר שלכם מוכן ועוד לא פורסם. נשאר רק לפרסם אותו.', cta: 'פרסום האתר' };
  }

  if (ask) return { state: 'attention', mood: 'pointing', lead: done.length ? 'מה קורה אצלכם:' : 'כמעט שם.', done, ask, tail };
  if (published.length) return { state: 'done', mood: 'success', lead: 'מה קורה אצלכם:', done, ask: null, tail: 'אין שום דבר שמחכה לכם. שתפו את הקישור, וזה כבר יעבוד בשבילכם.' };
  return { state: 'quiet', mood: 'question', lead: 'עוד אין אתר פתוח ללקוחות.', done, ask: null, tail };
}

// ── "הסתרה עד השבוע הבא" ────────────────────────────────────────────────────────────

/** The week the note belongs to: the date of its Sunday (the Israeli week starts on Sunday), local time. */
export function weekKey(now: Date): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const KEY = (email: string) => `pagey_note:${email.toLowerCase()}`;

/** Was the note hidden this week? Storage that cannot be read = not hidden (the note shows). */
export function noteHidden(email: string, now: Date): boolean {
  try { return window.localStorage.getItem(KEY(email)) === weekKey(now); } catch { return false; }
}
export function hideNote(email: string, now: Date): void {
  try { window.localStorage.setItem(KEY(email), weekKey(now)); } catch { /* hidden for this visit only */ }
}
