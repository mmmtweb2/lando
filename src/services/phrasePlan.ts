// Which search-phrase pages a business gets (docs/mvp-plan.md, C2). Pure, no I/O.
//
// A phrase page targets one "service in area" search ("תיקון נזילות ברמת גן"). The rule Moshe
// approved (10.11.2026): a page is made only for a service and an area the business really has,
// and only when it has something of its own to say. Many pages that differ by the city name alone
// are what Google calls doorway pages; they get ignored or penalised, and on a shared domain one
// customer's doorway pages hurt every other customer. So:
//   • every phrase comes from the approved business card (never free text);
//   • first one page per service, in the business's main area;
//   • a second area only for a service that has a description of its own, one extra area at most;
//   • 5 pages by default, up to 10 for a business with at least 4 services and 2 areas;
//   • a phrase too close to an existing page is refused.
//
// With the service breakdown (serviceBreakdown.ts, README part 173) the ideas go down to the concrete
// sub-services the business really offers ("הרמת גבות בראשון לציון", "מיקרובליידינג בראשון לציון"), not the
// main page's topic again ("עיצוב גבות בראשון לציון"); two ideas that mean the same are one idea. Only
// OFFERED sub-services (evidenced in the facts) ever become ideas; "commonly offered" candidates never do.

import type { TruthCard } from './businessTruth';
import { type ServiceBreakdown, sameMeaning, wordsCovered } from './serviceBreakdown';

export const DEFAULT_PAGES = 5;
export const MAX_PAGES = 10;

export interface PhraseIdea { phrase: string; service: string; area: string }

export const pageCap = (c: TruthCard, b?: ServiceBreakdown | null): number =>
  ((b && b.offered.length ? b.offered.length : c.services.length) >= 4 && c.areas.length >= 2 ? MAX_PAGES : DEFAULT_PAGES);

/** "ב" + area, the way it is written in Hebrew ("ברמת גן", "בתל אביב-יפו"). */
export const phraseOf = (service: string, area: string): string => `${service.trim()} ב${area.trim()}`.replace(/\s+/g, ' ');

// Words are compared by their first four letters, so singular and plural ("נזילה", "נזילות") count as the same word.
const tokens = (s: string): Set<string> => new Set(s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter((w) => w.length > 1).map((w) => w.slice(0, 4)));

/** 0..1: how many of the words two phrases share. */
export function similarity(a: string, b: string): number {
  const x = tokens(a), y = tokens(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

export const TOO_SIMILAR = 0.75;
export const tooSimilar = (phrase: string, existing: string[]): boolean => existing.some((e) => similarity(phrase, e) >= TOO_SIMILAR);

/** "הרמת גבות (למינציה)" -> "הרמת גבות": a search phrase has no brackets. */
const searchName = (name: string): string => name.replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim();

/** The main page's own phrase: its topic in the main area. No phrase page may repeat it. */
export function mainPhrase(c: TruthCard, b: ServiceBreakdown): string {
  const areas = c.areas.length ? c.areas : c.city ? [c.city] : [];
  return areas.length && b.mainTopic ? phraseOf(b.mainTopic, areas[0]) : '';
}

/** Same page by meaning: the same service words and the same area words (any order, singular or plural). */
export const samePage = (a: string, b: string): boolean => sameMeaning(a, b);

/** Every phrase this business may have a page for, best first. */
export function allIdeas(c: TruthCard, b?: ServiceBreakdown | null): PhraseIdea[] {
  const areas = c.areas.length ? c.areas : c.city ? [c.city] : [];
  if (!areas.length) return [];
  const idea = (service: string, area: string): PhraseIdea => ({ phrase: phraseOf(service, area), service, area });
  const fits = (i: PhraseIdea) => i.phrase.length >= 5 && i.phrase.length <= 80;
  if (!b) {
    const first = c.services.map((s) => idea(s.name, areas[0]));
    const second = areas.length > 1 ? c.services.filter((s) => s.description.length >= 20).map((s) => idea(s.name, areas[1])) : [];
    return [...first, ...second].filter(fits);
  }
  // Sub-services: each in the main area; a second area only for one the owner wrote about. Nothing
  // specific known (only the main topic is listed): the main topic in the main area IS the main page, so
  // only the second area, and only for a service the owner wrote about.
  const umbrella = (n: string) => b.umbrellas.some((u) => sameMeaning(u, n)) || (!!b.mainTopic && wordsCovered(n, b.mainTopic));
  const specific = b.offered.map((s) => ({ name: searchName(s.name), described: s.described })).filter((s) => !umbrella(s.name));
  const main = mainPhrase(c, b);
  const out: PhraseIdea[] = [];
  const push = (i: PhraseIdea) => {
    if (!fits(i)) return;
    if (main && samePage(i.phrase, main)) return;
    if (out.some((o) => o.area === i.area && sameMeaning(o.service, i.service))) return;
    out.push(i);
  };
  if (specific.length) {
    for (const s of specific) push(idea(s.name, areas[0]));
    if (areas.length > 1) for (const s of specific) if (s.described) push(idea(s.name, areas[1]));
  } else if (areas.length > 1) {
    for (const s of c.services) if (s.description.length >= 20) push(idea(searchName(s.name), areas[1]));
  }
  return out;
}

/**
 * What to offer now: ideas that are not yet pages and are not too close to one, as many as the
 * cap still allows. `existing` are the phrases of the pages the business already has.
 */
export function suggest(c: TruthCard, existing: string[], b?: ServiceBreakdown | null): { ideas: PhraseIdea[]; cap: number; left: number } {
  const cap = pageCap(c, b);
  const left = Math.max(0, cap - existing.length);
  const taken = [...existing];
  const ideas: PhraseIdea[] = [];
  for (const i of allIdeas(c, b)) {
    if (ideas.length >= left) break;
    if (taken.includes(i.phrase) || (b ? taken.some((t) => samePage(i.phrase, t)) : tooSimilar(i.phrase, taken))) continue;
    ideas.push(i); taken.push(i.phrase);
  }
  return { ideas, cap, left };
}

export type PhraseRefusal = 'not_offered' | 'exists' | 'too_similar' | 'limit';

/** May a page be created for `phrase` now? Returns the idea, or why not. */
export function admit(c: TruthCard, phrase: string, existing: string[], b?: ServiceBreakdown | null): PhraseIdea | PhraseRefusal {
  const idea = allIdeas(c, b).find((i) => i.phrase === phrase);
  if (!idea) return 'not_offered';
  if (existing.includes(phrase)) return 'exists';
  if (existing.length >= pageCap(c, b)) return 'limit';
  if (b ? existing.some((e) => samePage(phrase, e)) : tooSimilar(phrase, existing)) return 'too_similar';
  return idea;
}
