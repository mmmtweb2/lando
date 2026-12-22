// Dashboard v4, stage 3 (README part 177): the words of the reviews area that depend on what the server can do.
// Pure: no React, no network. scripts/test-v4-google-reviews.ts reads these.
//
// `canPublish` (GET /api/seo/review-drafts) is true only while the Google connection last answered. While it is
// false the dashboard NEVER promises publishing: every reply is copied and pasted in Google by the owner, and the
// way to change that (connecting the listing) is offered next to it.

export type ReplyPrimary = 'publish' | 'approve' | 'copy';
export interface ReplyActions {
  primary: ReplyPrimary;
  /** the main button (verb + object) */
  label: string;
  /** one line under the reply, or null */
  hint: string | null;
}

export const REPLY_WORDS = {
  edit: 'עריכה',
  skip: 'בלי תשובה',
  copied: 'התשובה הועתקה',
  published: 'התשובה פורסמה בגוגל.',
  approved: 'אישרתם. התשובה תעלה לגוגל בהדרגה.',
  approvedPaused: 'אישרתם. התשובה תעלה לגוגל אחרי שתחזירו את Pagey לעבודה.',
  skipped: 'סימנתי שלא עונים על הביקורת הזו.',
  empty: 'אין תשובות שמחכות לכם. כשתגיע ביקורת חדשה, Pagey יכין תשובה ויראה אותה כאן.',
  loadFailed: 'לא הצלחנו לטעון את התשובות שמחכות. זה לא אומר שהן נעלמו.',
  copyOnlyLead: 'עוד אי אפשר לפרסם תשובות ישר מכאן. Pagey מכין את התשובה, ואתם מעתיקים ומדביקים אותה כתגובה לביקורת בכרטיס בגוגל.',
  copyOnlyConnected: 'הכרטיס מחובר, אבל גוגל עוד לא פתחה לנו גישה לענות ישר מכאן. בינתיים מעתיקים ומדביקים. נעדכן כשזה ייפתח.',
} as const;

/** The main action of one waiting reply. */
export function replyActions(o: { canPublish: boolean; catchup: boolean; paused: boolean }): ReplyActions {
  if (!o.canPublish) return { primary: 'copy', label: 'העתקת התשובה', hint: 'אחרי ההעתקה, הדביקו אותה כתגובה לביקורת בכרטיס בגוגל.' };
  if (o.catchup) {
    return {
      primary: 'approve', label: 'אישור התשובה',
      hint: o.paused ? 'Pagey מושהה: תשובה שתאשרו תעלה לגוגל אחרי שתחזירו אותו לעבודה.' : 'אחרי האישור התשובה עולה לגוגל בהדרגה, עד 5 ביום, לא בלילה ובשבת.',
    };
  }
  return { primary: 'publish', label: 'אישור ופרסום בגוגל', hint: o.paused ? 'Pagey מושהה, אבל תשובה שאתם מאשרים כאן עולה לגוגל מיד.' : null };
}

/** "אישור כל התשובות לביקורות הטובות (N)": only when there is something to approve together and it can go up. */
export function bulkLabel(n: number, canPublish: boolean): string | null {
  if (!canPublish || n < 2) return null;
  return `אישור כל התשובות לביקורות הטובות (${n})`;
}

/** The line above the list: what happens to what you approve here. */
export function pendingLead(canPublish: boolean, connected: boolean): string {
  if (!canPublish) return connected ? REPLY_WORDS.copyOnlyConnected : REPLY_WORDS.copyOnlyLead;
  return 'Pagey הכין תשובה לכל ביקורת. אפשר לשנות כל מילה. שום דבר לא עולה לגוגל לפני שתאשרו.';
}

/** "הפסקה זמנית של Pagey": the status line (pausedAt from GET /api/seo/automation). */
export function pauseLine(pausedAt: string | null | undefined, now = new Date()): string | null {
  if (!pausedAt) return null;
  const t = Date.parse(pausedAt);
  if (!Number.isFinite(t)) return 'Pagey מושהה. שום דבר לא מתפרסם לבד עד שתחזירו אותו.';
  const days = Math.floor((now.getTime() - t) / 864e5);
  const since = days <= 0 ? 'מהיום' : days === 1 ? 'מאתמול' : `כבר ${days} ימים`;
  return `Pagey מושהה ${since}. שום דבר לא מתפרסם לבד עד שתחזירו אותו.`;
}
