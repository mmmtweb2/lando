import type { ReactNode } from 'react';
import { LandoBot, type LandoMood } from '../../components/Lando';
import './pagey.css';

// An empty screen with Pagey (redesign phase 2): the small character, one sentence, one action.
// The character is decorative: the sentence says it all.

interface Props {
  mood?: LandoMood;
  seo?: boolean;
  title: string;
  /** one more short sentence, optional */
  text?: string;
  /** one action (a <button> or a <Link>), optional */
  action?: ReactNode;
  className?: string;
}

export default function PageyEmpty({ mood = 'default', seo = false, title, text, action, className = '' }: Props) {
  return (
    <div className={`pg-empty ${className}`.trim()}>
      <span className="pg-empty-bot" aria-hidden><LandoBot mood={mood} size={56} label="" badge={seo ? 'seo' : undefined} /></span>
      <div className="pg-empty-text">
        <p className="pg-empty-title">{title}</p>
        {text && <p className="pg-empty-sub">{text}</p>}
      </div>
      {action && <div className="pg-empty-action">{action}</div>}
    </div>
  );
}

/** A loading or failed state with the character (instead of a bare spinner). */
export function PageyStatus({ mood, text, seo = false, children }: { mood: 'loading' | 'error' | 'success'; text: string; seo?: boolean; children?: ReactNode }) {
  return (
    <div className="pg-status" data-mood={mood} role={mood === 'error' ? 'alert' : 'status'} aria-busy={mood === 'loading' || undefined}>
      <span aria-hidden><LandoBot mood={mood} size={56} label="" badge={seo ? 'seo' : undefined} /></span>
      <p>{text}</p>
      {children}
    </div>
  );
}
