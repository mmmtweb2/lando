// README part 183: what an Anthropic (AI) failure means, and a dead API key never being silent again.
//
// In production the "הוסיפו לי עוד שאלות" 500 was `AuthenticationError: 401 invalid x-api-key`: the one key that
// ALL AI features share was invalid, and every feature swallowed it in its own catch (a fallback text, an
// empty list, a 500). Two things here:
//   • classifyAiError(err): the status and the owner's Hebrew message for a failed model call (503 for
//     anything on the AI provider's side: overloaded, rate limit, key, credit balance, network).
//   • aiClient(opts): `new Anthropic(opts)` whose fetch watches every answer. A 401/403 from the API sends ONE
//     system alert to the admin (the "בדיקת מערכת" channel, notifyOwner; or the always-on admin failure alert
//     when ALERTS_ENABLED is off), at most once per 6 hours, whichever feature hit it.

import Anthropic from '@anthropic-ai/sdk';
import { alertsEnabled, notifyOwner, reportFailure } from './alerts';

export interface AiFailure { status: number; reason: string; retry: boolean; message: string }
export const AI_BUSY_MESSAGE = 'שירות הכתיבה עמוס כרגע. הקרדיטים לא נוצלו. נסו שוב בעוד דקה.';
export const AI_KEY_MESSAGE = 'כתיבה אוטומטית לא זמינה כרגע. הקרדיטים לא נוצלו.';
export const AI_DOWN_MESSAGE = 'שירות הכתיבה לא זמין כרגע. הקרדיטים לא נוצלו. נסו שוב מאוחר יותר.';
export const AI_FAILED_MESSAGE = 'הכתיבה נכשלה. הקרדיטים לא נוצלו והוחזרו ליתרה.';

/** One line for the log: `<class> <status> <type>: <message>`. */
export function classifyAiError(err: unknown): AiFailure {
  const e = (err ?? {}) as { status?: unknown; name?: unknown; message?: unknown; error?: { error?: { type?: unknown } } };
  const status = typeof e.status === 'number' ? e.status : undefined;
  const type = typeof e.error?.error?.type === 'string' ? e.error.error.type : '';
  const name = err instanceof Error ? (err.constructor.name !== 'Error' ? err.constructor.name : err.name) : typeof err;
  const msg = typeof e.message === 'string' ? e.message : String(err);
  const reason = `${name}${status ? ` ${status}` : ''}${type ? ` ${type}` : ''}: ${msg.replace(/\s+/g, ' ').slice(0, 300)}`;
  if (status === 401 || status === 403 || type === 'authentication_error' || type === 'permission_error') {
    return { status: 503, reason, retry: false, message: AI_KEY_MESSAGE };
  }
  if (status === 529 || type === 'overloaded_error' || /overloaded/i.test(msg)) return { status: 503, reason, retry: true, message: AI_BUSY_MESSAGE };
  if (status === 429 || type === 'rate_limit_error') return { status: 503, reason, retry: false, message: AI_BUSY_MESSAGE };
  if (/credit balance|billing/i.test(msg)) return { status: 503, reason, retry: false, message: AI_KEY_MESSAGE };
  if (typeof status === 'number' && status >= 500) return { status: 503, reason, retry: true, message: AI_DOWN_MESSAGE };
  if (/APIConnection|Timeout|ECONNRESET|ETIMEDOUT|fetch failed/i.test(`${name} ${msg}`)) return { status: 503, reason, retry: true, message: AI_DOWN_MESSAGE };
  return { status: 500, reason, retry: false, message: AI_FAILED_MESSAGE };
}

// ── the dead-key alert ──────────────────────────────────────────────────────
export const AI_KEY_ALERT_MS = 6 * 60 * 60 * 1000;
let lastKeyAlert = 0;
export function resetAiKeyAlert(): void { lastKeyAlert = 0; }

export type AiAlertSend = (text: string) => Promise<unknown>;
const defaultSend: AiAlertSend = async (text) => {
  if (alertsEnabled()) return notifyOwner(`בדיקת מערכת: ${text}`, 'health:anthropic-key');
  return reportFailure({ kind: 'ai_key_failed', customer: null, detail: text });
};

/** Called on a 401/403 from the AI API. At most one alert per 6 hours; never throws. Returns true when it alerted. */
export async function noteAiAuthFailure(status: number, where = '', now = Date.now(), send: AiAlertSend = defaultSend): Promise<boolean> {
  console.error(`[AI-KEY] Anthropic answered ${status}${where ? ` (${where})` : ''}: ANTHROPIC_API_KEY is invalid or has no access`);
  if (lastKeyAlert && now - lastKeyAlert < AI_KEY_ALERT_MS) return false;
  lastKeyAlert = now;
  try {
    await send(`מפתח ה-AI (ANTHROPIC_API_KEY) נדחה (${status}). כל הכתיבה האוטומטית לא עובדת עד שיוחלף המפתח בשרת.`);
  } catch (e) {
    console.error('[AI-KEY] alert failed:', e instanceof Error ? e.message : e);
  }
  return true;
}

type ClientOptions = NonNullable<ConstructorParameters<typeof Anthropic>[0]>;
/** `new Anthropic(opts)` that reports a rejected key (401/403) to the admin. Use it for every AI call. */
export function aiClient(opts: ClientOptions): Anthropic {
  const inner = opts.fetch ?? globalThis.fetch;
  const watched = (async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
    const res = await inner(input as never, init as never);
    if (res.status === 401 || res.status === 403) void noteAiAuthFailure(res.status, typeof input === 'string' ? new URL(input).pathname : '');
    return res;
  }) as unknown as ClientOptions['fetch'];
  return new Anthropic({ ...opts, fetch: watched });
}
