import { useCallback, useState } from 'react';
import { Check, ChevronLeft, X } from 'lucide-react';
import { LandoBot } from '../../components/Lando';
import { NOTE_DISMISS, NOTE_DONE_TITLE, NOTE_TITLE, hideNote, noteHidden, type NoteActionId, type PageyNote as Note } from './note';
import './pagey.css';

// "פתק מ-Pagey" at the top of the home (redesign phase 2). The words come from buildPageyNote (note.ts);
// this only draws them. The character is decorative (aria-hidden): the text carries the meaning.
// A button shows only when the screen gave a handler for the ask (a screen whose own card already holds the
// same action leaves it out, so there are never two buttons for one thing).

/**
 * "הסתרה עד השבוע הבא", as state a screen can hold: the promotion home needs it to know whether the note is on
 * screen (while it is, the home leaves out the line that would say the same thing).
 */
export function useNoteHidden(email: string, now: Date = new Date()): [boolean, () => void] {
  const [hidden, setHidden] = useState(() => noteHidden(email, now));
  const hide = useCallback(() => { hideNote(email, new Date()); setHidden(true); }, [email]);
  return [hidden, hide];
}

interface Props {
  /** controlled by the screen (useNoteHidden); without it the note keeps its own */
  hidden?: boolean;
  onHide?: () => void;
  note: Note | null;
  email: string;
  /** Pagey SEO: the character with the magnifier badge */
  seo?: boolean;
  actions?: Partial<Record<NoteActionId, () => void>>;
  now?: Date;
}

export default function PageyNote({ note, email, seo = false, actions = {}, now = new Date(), hidden: given, onHide }: Props) {
  const [own, hideOwn] = useNoteHidden(email, now);
  const hidden = given ?? own;
  if (!note || hidden) return null;
  const act = note.ask ? actions[note.ask.id] : undefined;
  return (
    <section className="pg-note" data-state={note.state} aria-labelledby="pg-note-title">
      <div className="pg-note-bot" aria-hidden>
        <LandoBot mood={note.mood} size={64} label="" badge={seo ? 'seo' : undefined} />
      </div>
      <div className="pg-note-body">
        <div className="pg-note-head">
          <h2 id="pg-note-title">{NOTE_TITLE}</h2>
          <button type="button" className="pg-note-x" onClick={() => (onHide ?? hideOwn)()} aria-label={NOTE_DISMISS} title={NOTE_DISMISS}>
            <X size={18} aria-hidden />
          </button>
        </div>
        <p className="pg-note-lead">{note.lead}</p>
        {note.done.length > 0 && (
          <ul className="pg-note-done" aria-label={NOTE_DONE_TITLE}>
            {note.done.map((t) => <li key={t}><span aria-hidden><Check size={13} strokeWidth={3} /></span>{t}</li>)}
          </ul>
        )}
        {note.ask && (
          <div className="pg-note-ask">
            <p><strong>{note.ask.text}</strong></p>
            {act && <button type="button" className="pg-note-cta" onClick={act}>{note.ask.cta}<ChevronLeft size={18} aria-hidden /></button>}
          </div>
        )}
        {note.tail && <p className="pg-note-tail">{note.tail}</p>}
      </div>
    </section>
  );
}
