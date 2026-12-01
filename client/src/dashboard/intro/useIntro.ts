import { useCallback, useEffect, useRef, useState } from 'react';
import type { AccountKind, AreaId, PromoMode } from '../shell/areas';
import {
  EMPTY_STATE, hintFor, hintVisible, readIntro, shouldAutoOpen, withDeckSeen, withHintClosed, withHintVisit, writeIntro,
  type HintId, type IntroState,
} from './intro';

export interface Intro {
  deckOpen: boolean;
  openDeck: () => void;
  closeDeck: () => void;
  /** the hint of the area on screen, or null */
  hint: HintId | null;
  closeHint: () => void;
}

/**
 * The first-visit cards and the one-line hints, for one account (README part 155).
 * `kind` is null while the account is loading, and `ready` is false while the promotion screens have not said
 * which version of the product the account has: nothing opens by itself before we know which cards it gets.
 */
export function useIntro(email: string, kind: AccountKind | null, area: AreaId, mode: PromoMode = 'auto', ready = true): Intro {
  const stored = useRef<{ email: string; state: IntroState; ok: boolean } | null>(null);
  if (!stored.current || stored.current.email !== email) {
    const r = email ? readIntro(email) : { state: EMPTY_STATE, ok: false };
    stored.current = { email, ...r };
  }
  const save = useCallback((next: IntroState) => {
    if (!stored.current) return;
    stored.current = { ...stored.current, state: next };
    if (stored.current.email) writeIntro(stored.current.email, next);
  }, []);

  const [deckOpen, setDeckOpen] = useState(false);
  const autoDone = useRef(false);
  useEffect(() => {
    if (!kind || !ready || autoDone.current || !stored.current) return;
    autoDone.current = true;
    if (shouldAutoOpen(stored.current.state, kind, stored.current.ok)) {
      // seen the moment it opens: a reload in the middle never brings it back by itself
      save(withDeckSeen(stored.current.state, kind));
      setDeckOpen(true);
    }
  }, [kind, ready, save]);

  const openDeck = useCallback(() => {
    if (kind && stored.current) save(withDeckSeen(stored.current.state, kind));
    setDeckOpen(true);
  }, [kind, save]);
  const closeDeck = useCallback(() => setDeckOpen(false), []);

  // One visit per entry into an area; the hint stays for that whole visit, even when this was its last one.
  const [hint, setHint] = useState<HintId | null>(null);
  const counted = useRef<string | null>(null);
  useEffect(() => {
    if (!kind || deckOpen || !stored.current) { setHint(null); counted.current = null; return; }
    const id = hintFor(area, mode);
    const visitKey = `${area}:${id ?? ''}`;
    if (counted.current === visitKey) return;
    counted.current = visitKey;
    if (!id || !hintVisible(stored.current.state, id)) { setHint(null); return; }
    save(withHintVisit(stored.current.state, id));
    setHint(id);
  }, [kind, area, mode, deckOpen, save]);

  const closeHint = useCallback(() => {
    if (hint && stored.current) save(withHintClosed(stored.current.state, hint));
    setHint(null);
  }, [hint, save]);

  return { deckOpen, openDeck, closeDeck, hint, closeHint };
}
