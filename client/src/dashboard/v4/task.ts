// The home's task card (H-01): ONE headline and ONE short line about the thing that waits. Pure: no React.
//
// buildPageyNote (pagey/note.ts) also lists what Pagey did this week (`done`). On the v4 home those lines live
// only in the "השבוע עשיתי בשבילכם N דברים" row, never in the card (review of the stage-1 screenshots).

import type { NoteAsk, PageyNote } from '../pagey/note';

export interface TaskCopy { title: string; line: string | null }

const many = <T,>(k: number, one: T, more: (k: number) => T): T => (k <= 1 ? one : more(k));

function askCopy(ask: NoteAsk, pendingReplies: number, newLeads: number): TaskCopy {
  switch (ask.id) {
    case 'approve_replies':
      return many(pendingReplies, { title: 'תשובה לביקורת מחכה לכם', line: 'הכנתי תשובה לביקורת. קראו ואשרו, ואפרסם אותה בגוגל.' },
        (k) => ({ title: `${k} תשובות לביקורות מחכות לכם`, line: 'הכנתי תשובות לביקורות. קראו ואשרו, ואפרסם אותן בגוגל.' }));
    case 'approve_post': return { title: 'הפוסט הבא מחכה לאישור', line: 'הכנתי את הפוסט הבא לגוגל. קראו ואשרו.' };
    case 'reconnect': return { title: 'החיבור לגוגל נותק', line: 'בלי חיבור אני לא יכול לפרסם. חברו את הכרטיס מחדש.' };
    case 'resume': return { title: 'הפוסטים והתשובות כבויים', line: 'הפעילו אותם, ואחזור לפרסם בשבילכם.' };
    case 'reply_inquiry':
      return many(newLeads, { title: 'לקוח חדש פנה אליכם', line: 'כדאי לחזור אליו מהר, כל עוד הוא זוכר אתכם.' },
        (k) => ({ title: `${k} לקוחות חדשים פנו אליכם`, line: 'כדאי לחזור אליהם מהר, כל עוד הם זוכרים אתכם.' }));
    case 'send_review_link': return { title: 'בקשו ביקורת מלקוח מרוצה', line: 'לקוח מרוצה אחד, ביקורת אחת חדשה. הקישור מוכן לשליחה בוואטסאפ.' };
    case 'publish_draft': return { title: 'האתר מוכן לפרסום', line: 'נשאר רק לפרסם אותו.' };
    case 'create_page': return { title: 'בואו ניצור את האתר', line: 'ספרו לי על העסק, ואני כותב ומעצב.' };
    case 'finish_setup': return { title: 'ההקמה כמעט גמורה', line: ask.text };
    default: return { title: ask.text, line: null };
  }
}

/** The card's words for this note. Nothing that waits: one sentence (the note's closing line, else its opening). */
export function taskCopy(note: PageyNote, counts: { pendingReplies?: number; newLeads?: number } = {}): TaskCopy {
  if (note.ask) return askCopy(note.ask, counts.pendingReplies ?? 0, counts.newLeads ?? 0);
  const one = note.tail ?? note.lead;
  return { title: one.replace(/:\s*$/, '.'), line: null };
}
