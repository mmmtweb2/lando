// "פירוק לשירותים" (README part 173; migration 064): the cache of the service breakdown per business,
// the optional model pass, and the owner's "no, we don't do that" answers. The rules are in serviceBreakdown.ts.
//
// The breakdown is cached per business under a hash of its facts (category, services, description, notes):
// when any of them changes, the next read makes a new one. The rules' breakdown is instant and always
// available; the model pass (claude-haiku, same client and style as "שיפור הניסוח") runs in the background
// at most MODEL_DAILY times a day per account and only adds what its guard lets through. Before migration
// 064 runs, the cache lives in memory only, and dismissals are not kept.
import Anthropic from '@anthropic-ai/sdk';
import { aiClient } from './aiErrors';
import { supabase } from '../config/supabase';
import { emptyCard, type TruthCard } from './businessTruth';
import { accountKey, parseModelJson } from './businessPolish';
import { missingTable } from './automation.service';
import {
  BREAKDOWN_SYSTEM, breakdownByRules, breakdownUserPrompt, current, factsHash, mergeModelAnswer, readBreakdown,
  type ServiceBreakdown,
} from './serviceBreakdown';

export const BREAKDOWN_MODEL = 'claude-haiku-4-5';
const TIMEOUT_MS = 20_000;
/** Model passes per account per day: facts rarely change; this caps a stream of edits. */
export const MODEL_DAILY = 4;

type Client = { messages: { create: (args: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message> } };

export interface StoredBreakdown { facts_hash: string; breakdown: unknown; dismissed: string[] }

export interface BreakdownDeps {
  /** null = no model configured (rules only) */
  client: Client | null;
  card(email: string): Promise<TruthCard | null>;
  load(email: string): Promise<StoredBreakdown | null>;
  save(email: string, hash: string, b: ServiceBreakdown, now: Date): Promise<void>;
  saveDismissed(email: string, keys: string[], now: Date): Promise<void>;
  timeoutMs?: number;
}

const TABLE = 'service_breakdowns';
/** In-memory copy (and the only copy before migration 064): email -> hash + breakdown + dismissed. */
const memory = new Map<string, { hash: string; b: ServiceBreakdown; dismissed: string[] }>();
const MEMORY_MAX = 2000;
const remember = (email: string, v: { hash: string; b: ServiceBreakdown; dismissed: string[] }) => {
  if (memory.size >= MEMORY_MAX) memory.delete(memory.keys().next().value as string);
  memory.set(email, v);
};
/** For tests. */
export const resetBreakdownMemory = () => { memory.clear(); modelUse.clear(); running.clear(); };

const modelUse = new Map<string, number>();
const running = new Set<string>();
const dayKey = (email: string, now: Date) => `${now.toISOString().slice(0, 10)}|${accountKey(email)}`;
function takeModel(email: string, now: Date): boolean {
  const k = dayKey(email, now);
  const n = modelUse.get(k) ?? 0;
  if (n >= MODEL_DAILY) return false;
  if (modelUse.size > 5000) modelUse.clear();
  modelUse.set(k, n + 1);
  return true;
}

export const realBreakdownDeps = (): BreakdownDeps => {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  return {
    client: apiKey ? (aiClient({ apiKey }) as unknown as Client) : null,
    async card(email) {
      const { data, error } = await supabase.from('business_truth').select('card').eq('owner_email', email).maybeSingle();
      if (error) { if (missingTable(error.message, error.code)) return null; throw new Error(error.message); }
      const r = data as { card: TruthCard | null } | null;
      return r?.card ? { ...emptyCard(), ...r.card } : null;
    },
    async load(email) {
      const { data, error } = await supabase.from(TABLE).select('facts_hash, breakdown, dismissed').eq('owner_email', email).maybeSingle();
      if (error) { if (missingTable(error.message, error.code)) return null; throw new Error(error.message); }
      const r = data as { facts_hash?: unknown; breakdown?: unknown; dismissed?: unknown } | null;
      if (!r) return null;
      return { facts_hash: typeof r.facts_hash === 'string' ? r.facts_hash : '', breakdown: r.breakdown, dismissed: Array.isArray(r.dismissed) ? r.dismissed.filter((x): x is string => typeof x === 'string') : [] };
    },
    async save(email, hash, b, now) {
      const { error } = await supabase.from(TABLE).upsert({ owner_email: email, facts_hash: hash, breakdown: b, updated_at: now.toISOString() }, { onConflict: 'owner_email' });
      if (error && !missingTable(error.message, error.code)) throw new Error(error.message);
    },
    async saveDismissed(email, keys, now) {
      const { error } = await supabase.from(TABLE).update({ dismissed: keys, updated_at: now.toISOString() }).eq('owner_email', email);
      if (error && !missingTable(error.message, error.code)) throw new Error(error.message);
    },
  };
};

async function ask(client: Client, c: TruthCard, timeoutMs: number): Promise<string> {
  const call = client.messages.create({ model: BREAKDOWN_MODEL, max_tokens: 900, temperature: 0.2, system: BREAKDOWN_SYSTEM, messages: [{ role: 'user', content: breakdownUserPrompt(c) }] });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('breakdown timeout')), timeoutMs); });
  try {
    const r = await Promise.race([call, timeout]);
    const block = r.content.find((x) => x.type === 'text');
    return block && block.type === 'text' ? block.text : '';
  } finally {
    if (timer) clearTimeout(timer);
    call.catch(() => undefined);
  }
}

/**
 * The model pass for one facts hash: merged over the rules' breakdown and saved, only when the facts did not
 * change meanwhile. Never throws (the rules' breakdown stays). Nothing about the business is logged.
 */
export async function enrich(email: string, c: TruthCard, base: ServiceBreakdown, hash: string, deps: BreakdownDeps, now = new Date()): Promise<ServiceBreakdown> {
  if (!deps.client || running.has(email) || !takeModel(email, now)) return base;
  running.add(email);
  const started = Date.now();
  try {
    const raw = await ask(deps.client, c, deps.timeoutMs ?? TIMEOUT_MS);
    const merged = mergeModelAnswer(base, parseModelJson(raw), c);
    const mem = memory.get(email);
    if (mem && mem.hash !== hash) return base;   // the facts changed while we waited
    remember(email, { hash, b: merged, dismissed: mem?.dismissed ?? [] });
    await deps.save(email, hash, merged, now).catch(() => undefined);
    console.info(`[BREAKDOWN] model ok offered=${merged.offered.length} candidates=${merged.candidates.length} ms=${Date.now() - started}`);
    return merged;
  } catch {
    console.info(`[BREAKDOWN] model failed ms=${Date.now() - started}`);
    return base;
  } finally {
    running.delete(email);
  }
}

export interface BreakdownOptions {
  /** the card when the caller already has it */
  card?: TruthCard;
  /** wait for the model pass (tests, and callers that can afford it); default: run it in the background */
  wait?: boolean;
  now?: Date;
}

/**
 * The breakdown for this business as it is now: from the cache when the facts did not change, otherwise
 * made again (rules now, the model in the background). The owner's "no" answers are applied. null when
 * there is no card.
 */
export async function getBreakdown(email: string, opts: BreakdownOptions = {}, deps: BreakdownDeps = realBreakdownDeps()): Promise<ServiceBreakdown | null> {
  const c = opts.card ?? await deps.card(email);
  if (!c) return null;
  const now = opts.now ?? new Date();
  const hash = factsHash(c);
  const mem = memory.get(email);
  if (mem && mem.hash === hash) return current(mem.b, c, mem.dismissed);

  let stored: StoredBreakdown | null = null;
  try { stored = await deps.load(email); } catch { stored = null; }
  const dismissed = stored?.dismissed ?? mem?.dismissed ?? [];
  const cached = stored && stored.facts_hash === hash ? readBreakdown(stored.breakdown) : null;
  if (cached) { remember(email, { hash, b: cached, dismissed }); return current(cached, c, dismissed); }

  const base = breakdownByRules(c);
  remember(email, { hash, b: base, dismissed });
  await deps.save(email, hash, base, now).catch(() => undefined);
  if (opts.wait) return current(await enrich(email, c, base, hash, deps, now), c, dismissed);
  void enrich(email, c, base, hash, deps, now);
  return current(base, c, dismissed);
}

/** The owner said "we don't do this": the candidate is not asked again (kept across fact changes). */
export async function dismissCandidates(email: string, keys: unknown, deps: BreakdownDeps = realBreakdownDeps(), now = new Date()): Promise<ServiceBreakdown | null> {
  const b = await getBreakdown(email, { now }, deps);
  if (!b) return null;
  const known = new Set(b.candidates.map((k) => k.key));
  const add = (Array.isArray(keys) ? keys : []).filter((k): k is string => typeof k === 'string' && known.has(k)).slice(0, 20);
  const mem = memory.get(email);
  const all = [...new Set([...(mem?.dismissed ?? []), ...add])].slice(-100);
  if (mem) mem.dismissed = all;
  if (add.length) await deps.saveDismissed(email, all, now).catch(() => undefined);
  const c = await deps.card(email);
  return c && mem ? current(mem.b, c, all) : b;
}
