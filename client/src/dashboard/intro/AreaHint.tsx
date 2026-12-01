import { X } from 'lucide-react';
import { LandoBot } from '../../components/Lando';
import { HINT_COPY, INTRO_UI, type HintId } from './intro';
import './intro.css';

/**
 * One plain line at the top of a main area, the first few times it opens (README part 155).
 * Redesign phase 2: said by Pagey — the small character and a speech bubble. The character is decorative.
 */
export default function AreaHint({ id, onClose, seo = false }: { id: HintId; onClose: () => void; seo?: boolean }) {
  return (
    <div className="area-hint" role="note" data-hint={id}>
      <span className="area-hint-bot" aria-hidden><LandoBot mood="default" size={40} label="" badge={seo ? 'seo' : undefined} /></span>
      <div className="area-hint-bubble">
        <p>{HINT_COPY[id]}</p>
        <button type="button" onClick={onClose} aria-label={`${INTRO_UI.hintClose}, ${INTRO_UI.hintCloseLabel}`}>
          <X size={16} aria-hidden /><span className="area-hint-label">{INTRO_UI.hintClose}</span>
        </button>
      </div>
    </div>
  );
}
