// README part 183: "הוסיפו לי עוד שאלות" answered HTTP 500 in production. Every failure path of the handler,
// with a fake model, page loader and credit ledger: one clear log line, a Hebrew message, the right status,
// the OWNER's credits charged and refunded exactly once (also when a team member asks), never a throw.
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import {
  AI_BUSY_MESSAGE, AI_KEY_MESSAGE, FAQ_MAX_TOKENS, classifyAiError, handleMoreFaq, type MoreFaqDeps,
} from '../src/controllers/editorTools.controller';
import { AI_KEY_ALERT_MS, aiClient, noteAiAuthFailure, resetAiKeyAlert } from '../src/services/aiErrors';
import { factsFromPage } from '../src/services/faqMore';
import { faqMoreFallback } from '../src/shared/faqEdit';
import { CREDIT_COSTS } from '../src/config/credits';

let n = 0;
const t = (name: string, fn: () => void | Promise<void>) => Promise.resolve().then(fn).then(() => { n++; }, (e) => { console.error(`FAIL: ${name}`); throw e; });

const OWNER = 'owner@example.com';
const PAGE = {
  owner_email: ' Owner@Example.com ',
  business_name: 'גינות השרון',
  about_business: 'אנחנו מתכננים ומקימים גינות פרטיות באזור השרון, כולל השקיה בטפטוף, דשא סינטטי ותאורת גינה. עובדים עם הלקוח משלב התכנון ועד הסוף, ובוחרים יחד צמחים שמתאימים לשמש, לצל ולמקום. אחרי ההקמה אפשר להמשיך איתנו בתחזוקה קבועה של הגינה.',
  ai_content: { services_or_benefits: [{ title: 'תכנון גינה', description: 'תכנון גינה חדשה לפי השמש והמקום' }], contact: { business_hours: 'א-ה 8:00-16:00' } },
};
const GOOD = '{"faq":[{"question":"האם אתם מתקינים השקיה?","answer":"כן, השקיה בטפטוף."}]}';

function fakeRes() {
  const r = { statusCode: 200, body: undefined as any, headersSent: false,
    status(c: number) { r.statusCode = c; return r; },
    json(b: unknown) { r.body = b; r.headersSent = true; return r; } };
  return r;
}
const req = (body: unknown = { existing: [] }) => ({ params: { id: 'p1' }, body } as unknown as Request);

function harness(over: Partial<MoreFaqDeps> = {}) {
  const ledger = { charged: [] as string[], refunded: [] as string[], logs: [] as string[], calls: 0 };
  const deps: Partial<MoreFaqDeps> = {
    loadPage: async () => PAGE,
    cardFacts: async () => '',
    charge: async (o) => { ledger.charged.push(o); return 10; },
    refund: async (o) => { ledger.refunded.push(o); },
    retryDelayMs: 0,
    log: (l) => { ledger.logs.push(l); },
    call: async () => { ledger.calls++; return GOOD; },
    ...over,
  };
  return { deps, ledger };
}
async function run(over: Partial<MoreFaqDeps> = {}, body?: unknown) {
  const h = harness(over);
  const res = fakeRes();
  await handleMoreFaq(req(body), res as unknown as Response, h.deps);
  return { res, ...h.ledger, ledger: h.ledger };
}
/** An error shaped like the Anthropic SDK's APIError. */
function apiError(status: number, type: string, message: string): Error {
  class APIError extends Error { status = status; error = { type: 'error', error: { type, message } }; }
  return new APIError(`${status} ${JSON.stringify({ type: 'error', error: { type, message } })}`);
}

async function main() {
  await t('max_tokens is room for 3 Hebrew items', () => { assert.ok(FAQ_MAX_TOKENS >= 2000); });

  await t('happy path: the owner (trimmed, lower case) is charged, nothing refunded', async () => {
    const r = await run();
    assert.equal(r.res.statusCode, 200);
    assert.equal(r.res.body.faq.length, 1);
    assert.deepEqual(r.charged, [OWNER]);
    assert.deepEqual(r.refunded, []);
    assert.deepEqual(r.logs, []);
  });

  await t('overloaded (529) is retried once, then succeeds', async () => {
    let i = 0;
    const r = await run({ call: async () => { i++; if (i === 1) throw apiError(529, 'overloaded_error', 'Overloaded'); return GOOD; } });
    assert.equal(i, 2);
    assert.equal(r.res.statusCode, 200);
    assert.deepEqual(r.refunded, []);
    assert.match(r.logs[0], /^\[FAQ-MORE\] model \(retrying once\): APIError 529 overloaded_error/);
  });

  await t('overloaded twice: 503 + friendly message, refunded once', async () => {
    let i = 0;
    const r = await run({ call: async () => { i++; throw apiError(529, 'overloaded_error', 'Overloaded'); } });
    assert.equal(i, 2, 'one retry only');
    assert.equal(r.res.statusCode, 503);
    assert.equal(r.res.body.error, AI_BUSY_MESSAGE);
    assert.deepEqual(r.refunded, [OWNER]);
    assert.match(r.logs.at(-1)!, /^\[FAQ-MORE\] model: APIError 529 overloaded_error/);
  });

  for (const [status, type, msg, expect] of [
    [401, 'authentication_error', 'invalid x-api-key', AI_KEY_MESSAGE],
    [403, 'permission_error', 'Your API key does not have permission', AI_KEY_MESSAGE],
    [429, 'rate_limit_error', 'Number of request tokens has exceeded your per-minute rate limit', AI_BUSY_MESSAGE],
    [400, 'invalid_request_error', 'Your credit balance is too low to access the Anthropic API.', AI_KEY_MESSAGE],
  ] as const) {
    await t(`Anthropic ${status} ${type}: 503, no retry, refunded`, async () => {
      let i = 0;
      const r = await run({ call: async () => { i++; throw apiError(status, type, msg); } });
      assert.equal(i, 1);
      assert.equal(r.res.statusCode, 503);
      assert.equal(r.res.body.error, expect);
      assert.deepEqual(r.refunded, [OWNER]);
      assert.equal(r.logs.length, 1);
      assert.match(r.logs[0], new RegExp(`^\\[FAQ-MORE\\] model: APIError ${status} ${type}`));
    });
  }

  await t('a plain bug in the model step: 500 JSON that says the credits came back', async () => {
    const r = await run({ call: async () => { throw new TypeError('x is undefined'); } });
    assert.equal(r.res.statusCode, 500);
    assert.match(r.res.body.error, /הקרדיטים/);
    assert.deepEqual(r.refunded, [OWNER]);
    assert.equal(r.logs[0], '[FAQ-MORE] model: TypeError: x is undefined');
  });

  await t('a refund that throws is logged, never thrown', async () => {
    const r = await run({ call: async () => { throw apiError(401, 'authentication_error', 'bad key'); }, refund: async () => { throw new Error('db down'); } });
    assert.equal(r.res.statusCode, 503);
    assert.ok(r.logs.some((l) => l === '[FAQ-MORE] refund: Error: db down'));
  });

  await t('truncated / non-JSON answer: 422 nothing_new and refunded (not 500)', async () => {
    const r = await run({ call: async () => '{"faq":[{"question":"האם אתם מתקינים השק' });
    assert.equal(r.res.statusCode, 422);
    assert.equal(r.res.body.code, 'nothing_new');
    assert.deepEqual(r.refunded, [OWNER]);
  });

  await t('the page read failing (before the charge): 500 JSON, nothing charged or refunded', async () => {
    const r = await run({ loadPage: async () => { throw new Error('landing_pages: timeout'); } });
    assert.equal(r.res.statusCode, 500);
    assert.ok(r.res.body.error);
    assert.deepEqual(r.charged, []);
    assert.deepEqual(r.refunded, []);
    assert.equal(r.logs[0], '[FAQ-MORE] page: Error: landing_pages: timeout');
  });

  await t('the business card failing is ignored, the page facts are enough', async () => {
    const r = await run({ cardFacts: async () => { throw new Error('truth down'); } });
    assert.equal(r.res.statusCode, 200);
    assert.match(r.logs[0], /^\[FAQ-MORE\] card \(ignored\)/);
  });

  await t('not enough credits: 402 in Hebrew (never "Insufficient credits"), no refund', async () => {
    const r = await run({ charge: async () => { throw new Error('Insufficient credits'); } });
    assert.equal(r.res.statusCode, 402);
    assert.match(r.res.body.error, /קרדיטים/);
    assert.ok(!/Insufficient/.test(r.res.body.error));
    assert.deepEqual(r.refunded, []);
  });

  await t('the charge itself failing (database): 500, logged at charge, no refund', async () => {
    const r = await run({ charge: async () => { throw new Error('ensureUserProfile failed'); } });
    assert.equal(r.res.statusCode, 500);
    assert.deepEqual(r.refunded, []);
    assert.equal(r.logs[0], '[FAQ-MORE] charge: Error: ensureUserProfile failed');
  });

  await t('no body / odd body / odd stored row never throw', async () => {
    assert.equal((await run({}, undefined)).res.statusCode, 200, 'no body = empty list');
    assert.equal((await run({}, 'nonsense')).res.statusCode, 200);
    assert.equal((await run({}, { existing: [{ question: 1 }] })).res.statusCode, 400);
    assert.equal((await run({}, { existing: [], cost: CREDIT_COSTS.TEXT_SECTION + 1 })).res.statusCode, 409);
    const odd = { ...PAGE, phone_number: 541234567, ai_content: { ...PAGE.ai_content, contact: { business_hours: [{ day: 'sun' }], address: { city: 'x' } } } };
    const r = await run({ loadPage: async () => odd });
    assert.equal(r.res.statusCode, 200);
    const f = factsFromPage(odd);
    assert.equal(f.hours, ''); assert.equal(f.address, ''); assert.equal(f.phone, '541234567');
    assert.equal((await run({ loadPage: async () => null })).res.statusCode, 404);
    assert.equal((await run({ loadPage: async () => ({ ...PAGE, owner_email: null }) })).res.statusCode, 403);
  });

  await t('classifyAiError: connection errors and 5xx are 503 and retried', () => {
    const conn = new (class APIConnectionError extends Error {})('Connection error.');
    assert.deepEqual([classifyAiError(conn).status, classifyAiError(conn).retry], [503, true]);
    assert.equal(classifyAiError(apiError(500, 'api_error', 'Internal')).status, 503);
    assert.equal(classifyAiError(new Error('boom')).status, 500);
    assert.equal(classifyAiError(undefined).status, 500);
  });

  await t('a rejected key alerts the admin once per 6 hours, never throws', async () => {
    resetAiKeyAlert();
    const sent: string[] = [];
    const send = async (x: string) => { sent.push(x); };
    const t0 = 1_000_000;
    assert.equal(await noteAiAuthFailure(401, 'test', t0, send), true);
    assert.equal(await noteAiAuthFailure(401, 'test', t0 + 60_000, send), false);
    assert.equal(await noteAiAuthFailure(403, 'test', t0 + AI_KEY_ALERT_MS - 1, send), false);
    assert.equal(await noteAiAuthFailure(401, 'test', t0 + AI_KEY_ALERT_MS + 1, send), true);
    assert.equal(sent.length, 2);
    assert.match(sent[0], /ANTHROPIC_API_KEY/);
    resetAiKeyAlert();
    assert.equal(await noteAiAuthFailure(401, '', t0, async () => { throw new Error('mail down'); }), true);
    resetAiKeyAlert();
  });

  await t('aiClient: a real 401 from the API (fake fetch) is classified as the key and the SDK error kept', async () => {
    resetAiKeyAlert();
    await noteAiAuthFailure(401, 'prime', Date.now(), async () => undefined); // the throttle is armed: no real alert from this test
    let fetched = 0;
    const fakeFetch = (async () => { fetched++; return new Response(JSON.stringify({ type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } }), { status: 401, headers: { 'content-type': 'application/json' } }); }) as unknown as typeof fetch;
    const client = aiClient({ apiKey: 'bad', maxRetries: 0, fetch: fakeFetch });
    const err = await client.messages.create({ model: 'claude-sonnet-4-6', max_tokens: 10, messages: [{ role: 'user', content: 'x' }] }).then(() => null, (e) => e);
    assert.equal(fetched, 1);
    const c = classifyAiError(err);
    assert.equal(c.status, 503);
    assert.equal(c.message, AI_KEY_MESSAGE);
    assert.match(c.reason, /^AuthenticationError 401 authentication_error/);
    resetAiKeyAlert();
  });

  await t('every AI call site builds its client through aiClient', () => {
    const { readdirSync, readFileSync } = require('node:fs') as typeof import('node:fs');
    const { join } = require('node:path') as typeof import('node:path');
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]);
    const offenders = walk(join(__dirname, '../src')).filter((f) => f.endsWith('.ts') && !f.endsWith('aiErrors.ts') && /new Anthropic\(/.test(readFileSync(f, 'utf8')));
    assert.deepEqual(offenders, []);
  });

  await t('client fallback when the answer is not JSON', () => {
    assert.match(faqMoreFallback(504), /לא זמין/);
    assert.match(faqMoreFallback(401), /התחברו/);
    assert.ok(faqMoreFallback(500).length > 5);
  });

  console.log(`FAQ-more failure paths: ${n} checks passed`);
}

main().catch((e) => { console.error(e); process.exit(1); });
