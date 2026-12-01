import { Lightbulb, X } from 'lucide-react';
import { HINT_COPY, INTRO_UI, type HintId } from './intro';
import './intro.css';

/** One plain line at the top of a main area, the first few times it opens (README part 155). */
export default function AreaHint({ id, onClose }: { id: HintId; onClose: () => void }) {
  return (
    <div className="area-hint" role="note" data-hint={id}>
      <span className="area-hint-icon" aria-hidden><Lightbulb size={20} /></span>
      <p>{HINT_COPY[id]}</p>
      <button type="button" onClick={onClose} aria-label={`${INTRO_UI.hintClose}, ${INTRO_UI.hintCloseLabel}`}>
        <X size={16} aria-hidden /><span className="area-hint-label">{INTRO_UI.hintClose}</span>
      </button>
    </div>
  );
}
