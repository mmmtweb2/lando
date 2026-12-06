// README part 162: Google access ends with the product, separate OAuth-state key, yom tov quiet hours.
// No network, no database.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'assert';
import crypto from 'crypto';
import {
  type EndDeps, endGoogleAccess, googleAccessDecision, sweepEndedGoogleAccess,
} from '../src/services/gbpEntitlementEnd.service';
import { decryptToken, encryptToken, signState, verifyState } from '../src/services/gbpCrypto';
import { gbpConfigStatus, gbpEncryptionKey, gbpOAuthConfig, gbpStateKey } from '../src/config/gbp';
import { revokeTokenChecked } from '../src/services/gbpGoogle';
import { holidayQuietNow, israelDayHour } from '../src/services/israeliHolidays';
import { nextOpenTime, quietNow } from '../src/services/gbpPosts';

const NOW = new Date('2026-12-06T10:00:00Z');
const days = (n: number) => new Date(NOW.getTime() + n * 86_400_000).toISOString();

(async () => {
  // ── 1. revoke decision ──
  const dec = (p: Parameters<typeof googleAccessDecision>[0], s: Parameters<typeof googleAccessDecision>[1] = null) => googleAccessDecision(p, s, NOW);
  assert.deepEqual(dec(null, null), { revoke: false, why: 'never_had' }, 'no product ever: may connect before buying');
  assert.deepEqual(dec(null, { status: 'pending', current_period_end: null }), { revoke: false, why: 'never_had' }, 'an unpaid checkout is not an ended product');
  assert.equal(dec({ status: 'active', current_period_end: days(10), source: 'sumit' }).revoke, false, 'paying');
  assert.equal(dec({ status: 'active', current_period_end: null, source: 'manual' }).revoke, false, 'beta grant without an end');
  assert.equal(dec({ status: 'active', current_period_end: days(3), source: 'manual' }).revoke, false, 'beta grant still running');
  assert.equal(dec({ status: 'active', current_period_end: days(-2), source: 'manual' }).revoke, false, 'beta just ended: wait the grace window');
  assert.deepEqual(dec({ status: 'active', current_period_end: days(-8), source: 'manual' }), { revoke: true, why: 'grant_expired' }, 'beta long over');
  assert.deepEqual(dec({ status: 'canceled', current_period_end: days(0), source: 'manual' }), { revoke: true, why: 'canceled' }, 'grant taken back by admin');
  assert.equal(dec({ status: 'canceled', current_period_end: days(5), source: 'sumit' }).revoke, false, 'canceled row whose paid period is still running');
  // canceled at period end: the subscription still 'active' with cancel flag until the sweep expires it
  assert.equal(dec({ status: 'active', current_period_end: days(5), source: 'sumit' }, { status: 'active', current_period_end: days(5) }).revoke, false, 'canceled_until: access lasts to the end');
  assert.deepEqual(dec({ status: 'canceled', current_period_end: days(-1), source: 'sumit' }, { status: 'canceled', current_period_end: days(-1) }), { revoke: true, why: 'canceled' }, 'canceled and period over');
  assert.equal(dec({ status: 'past_due', current_period_end: days(-3), source: 'sumit' }, { status: 'past_due', current_period_end: days(-3) }).revoke, false, 'past_due inside the grace window');
  assert.deepEqual(dec({ status: 'past_due', current_period_end: days(-8), source: 'sumit' }, { status: 'past_due', current_period_end: days(-8) }), { revoke: true, why: 'past_due_expired' }, 'past_due beyond grace');
  assert.equal(dec({ status: 'active', current_period_end: days(-1), source: 'sumit' }, { status: 'active', current_period_end: days(-1) }).revoke, false, 'renewal day: never revoke');
  assert.equal(dec({ status: 'canceled', current_period_end: days(-30), source: 'sumit' }, { status: 'active', current_period_end: days(20) }).revoke, false, 'the subscription is paying even if the mirror lags');
  assert.equal(dec({ status: 'active', current_period_end: null, source: 'manual' }, { status: 'canceled', current_period_end: days(-30) }).revoke, false, 'beta grant over an old canceled subscription');
  assert.deepEqual(dec(null, { status: 'canceled', current_period_end: days(-2) }), { revoke: true, why: 'canceled' }, 'subscription ended, no product row');
  assert.deepEqual(dec({ status: 'canceled', current_period_end: days(-2), source: 'sumit' }, { status: 'pending', current_period_end: null }), { revoke: true, why: 'canceled' }, 'a new unpaid checkout does not keep an ended product');

  // ── 1b. ending access: revoke, delete even when revoke fails, idempotent ──
  const KEY = crypto.randomBytes(32);
  function fakeDeps(over: Partial<EndDeps> = {}) {
    const conns = new Map<string, string>([['a@x.co', encryptToken('RT-A', KEY)]]);
    const calls = { revoked: [] as string[], deleted: [] as string[], stopped: [] as string[], logs: [] as string[] };
    const deps: EndDeps = {
      getConnection: async (e) => (conns.has(e) ? { refresh_token_enc: conns.get(e)! } : null),
      deleteConnection: async (e) => { calls.deleted.push(e); conns.delete(e); },
      revoke: async (t) => { calls.revoked.push(t); return 'revoked'; },
      key: () => KEY,
      stopAutomation: async (e) => { calls.stopped.push(e); },
      log: (l, d) => { calls.logs.push(`${l} ${JSON.stringify(d)}`); },
      ...over,
    };
    return { deps, conns, calls };
  }
  { const { deps, conns, calls } = fakeDeps();
    assert.equal(await endGoogleAccess('a@x.co', 'canceled', deps), 'revoked');
    assert.deepEqual(calls.revoked, ['RT-A']); assert.equal(conns.size, 0); assert.deepEqual(calls.stopped, ['a@x.co']);
    assert.ok(calls.logs.some((l) => l.includes('"why":"canceled"') && !l.includes('RT-A')), 'logged, without the token');
    assert.equal(await endGoogleAccess('a@x.co', 'canceled', deps), 'none', 'second run: nothing to do');
    assert.equal(calls.revoked.length, 1); }
  { const { deps, conns } = fakeDeps({ revoke: async () => 'failed' });
    assert.equal(await endGoogleAccess('a@x.co', 'past_due_expired', deps), 'revoke_failed');
    assert.equal(conns.size, 0, 'deleted locally although Google refused'); }
  { const { deps, conns } = fakeDeps({ revoke: async () => { throw new Error('network'); } });
    assert.equal(await endGoogleAccess('a@x.co', 'canceled', deps), 'revoke_failed');
    assert.equal(conns.size, 0, 'a throwing revoke still deletes locally'); }
  { const { deps, conns } = fakeDeps({ key: () => crypto.randomBytes(32) });
    assert.equal(await endGoogleAccess('a@x.co', 'canceled', deps), 'undecryptable'); assert.equal(conns.size, 0); }
  { const { deps, conns } = fakeDeps({ key: () => null });
    assert.equal(await endGoogleAccess('a@x.co', 'canceled', deps), 'no_key'); assert.equal(conns.size, 0); }
  { const { deps, conns } = fakeDeps({ stopAutomation: async () => { throw new Error('db'); } });
    assert.equal(await endGoogleAccess('a@x.co', 'canceled', deps), 'revoked', 'a consent hiccup does not undo the revoke'); assert.equal(conns.size, 0); }
  { const { deps, calls } = fakeDeps();
    await endGoogleAccess('a@x.co', 'account_deleted', deps);
    assert.deepEqual(calls.stopped, [], 'account deletion removes its own rows'); }
  { const { deps } = fakeDeps({ deleteConnection: async () => { throw new Error('db down'); } });
    await assert.rejects(endGoogleAccess('a@x.co', 'canceled', deps), /db down/, 'a failed local delete is reported (retried)'); }

  // the Google answer is classified; the token goes in the body only
  const R = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  assert.equal(await revokeTokenChecked('T', R(200, {})), 'revoked');
  assert.equal(await revokeTokenChecked('T', R(400, { error: 'invalid_token' })), 'already_invalid');
  assert.equal(await revokeTokenChecked('T', R(503, {})), 'failed');
  assert.equal(await revokeTokenChecked('T', (async () => { throw new Error('x'); }) as unknown as typeof fetch), 'failed');

  // ── 1c. the sweep ──
  { const ended: string[] = [];
    const n = await sweepEndedGoogleAccess(NOW, {
      connections: async () => ['pay@x.co', 'beta@x.co', 'gone@x.co', 'grace@x.co', 'free@x.co'],
      rows: async () => ({
        products: new Map([
          ['pay@x.co', { status: 'active', current_period_end: days(20), source: 'sumit' }],
          ['beta@x.co', { status: 'active', current_period_end: null, source: 'manual' }],
          ['gone@x.co', { status: 'canceled', current_period_end: days(-1), source: 'sumit' }],
          ['grace@x.co', { status: 'past_due', current_period_end: days(-2), source: 'sumit' }],
        ]),
        subs: new Map(),
      }),
      end: async (e) => { ended.push(e); return 'revoked'; },
    });
    assert.equal(n, 1); assert.deepEqual(ended, ['gone@x.co'], 'only the ended account; grace, beta and never-had are kept'); }
  { let ended = 0;
    await assert.rejects(sweepEndedGoogleAccess(NOW, {
      connections: async () => ['gone@x.co'], rows: async () => { throw new Error('read failed'); }, end: async () => { ended++; return 'revoked'; },
    }));
    assert.equal(ended, 0, 'a failed read revokes nothing'); }
  { const ended: string[] = [];
    const n = await sweepEndedGoogleAccess(NOW, {
      connections: async () => ['a@x.co', 'b@x.co'],
      rows: async () => ({ products: new Map([['a@x.co', { status: 'canceled', current_period_end: days(-9) }], ['b@x.co', { status: 'canceled', current_period_end: days(-9) }]]), subs: new Map() }),
      end: async (e) => { if (e === 'a@x.co') throw new Error('delete failed'); ended.push(e); return 'revoked'; },
    });
    assert.equal(n, 1); assert.deepEqual(ended, ['b@x.co'], 'one failure does not stop the others'); }

  // ── 2. key separation ──
  const ENC_HEX = 'ab'.repeat(32);
  const base = {
    GBP_CONNECT_ENABLED: 'true', GOOGLE_OAUTH_CLIENT_ID: 'a.apps.googleusercontent.com', GOOGLE_OAUTH_CLIENT_SECRET: 'GOCSPX-abc',
    GBP_TOKEN_ENCRYPTION_KEY: ENC_HEX, PUBLIC_API_URL: 'https://api.pagey.co.il', SUPABASE_SERVICE_ROLE_KEY: 'service-role-secret',
  };
  const encKey = gbpEncryptionKey(base)!;
  const fallback = gbpStateKey(base)!;
  const withSecret = gbpStateKey({ ...base, OAUTH_STATE_SECRET: 's'.repeat(40) })!;
  assert.equal(fallback.length, 32); assert.equal(withSecret.length, 32);
  assert.ok(!fallback.equals(encKey), 'fallback state key is not the encryption key');
  assert.ok(!withSecret.equals(encKey) && !withSecret.equals(fallback), 'the dedicated secret gives its own key');
  assert.ok(!fallback.equals(Buffer.from(crypto.createHash('sha256').update(base.SUPABASE_SERVICE_ROLE_KEY).digest())), 'never the service role key');
  assert.ok(gbpStateKey({ ...base, SUPABASE_SERVICE_ROLE_KEY: 'other' })!.equals(fallback), 'the service role key plays no part');
  assert.ok(gbpStateKey(base)!.equals(fallback), 'deterministic (states survive a restart)');
  assert.ok(gbpStateKey({ ...base, OAUTH_STATE_SECRET: 'short' })!.equals(fallback), 'a too-short secret falls back safely');
  assert.equal(gbpStateKey({}), null);
  assert.ok(gbpStateKey({ OAUTH_STATE_SECRET: 's'.repeat(40) }), 'the dedicated secret works without the encryption key');
  const cfg = gbpOAuthConfig(base)!;
  assert.ok(cfg.key.equals(encKey), 'tokens are still encrypted with the same raw key');
  assert.ok(cfg.stateKey.equals(fallback));
  // backward compatibility: a token stored before this change still decrypts
  const legacyBlob = encryptToken('RT-OLD', Buffer.from(ENC_HEX, 'hex'));
  assert.equal(decryptToken(legacyBlob, cfg.key), 'RT-OLD', 'existing encrypted tokens keep decrypting');
  assert.equal(decryptToken(legacyBlob, cfg.stateKey), null, 'the state key cannot decrypt tokens');
  // a state signed with the encryption key (the old way) is no longer accepted; one with the state key is
  const st = signState('a@x.co', cfg.stateKey);
  assert.equal(verifyState(st, cfg.stateKey)?.email, 'a@x.co');
  assert.equal(verifyState(signState('a@x.co', cfg.key), cfg.stateKey), null, 'encryption key cannot mint a state');
  assert.equal(verifyState(st, withSecret), null);
  // config status: a missing secret warns but never blocks the feature
  const chk = (env: Record<string, string>) => gbpConfigStatus(env).checks.find((c) => c.key === 'OAUTH_STATE_SECRET')!;
  assert.equal(chk(base).level, 'warn'); assert.equal(gbpConfigStatus(base).ready, true);
  assert.equal(chk({ ...base, OAUTH_STATE_SECRET: 's'.repeat(40) }).level, 'ok');
  assert.equal(chk({ ...base, OAUTH_STATE_SECRET: 'short' }).level, 'warn');
  assert.ok(!JSON.stringify(gbpConfigStatus({ ...base, OAUTH_STATE_SECRET: 'z'.repeat(40) })).includes('z'.repeat(40)), 'the secret is never echoed');

  // ── 3. yom tov quiet hours (Israel time; winter UTC+2, summer UTC+3) ──
  assert.deepEqual(israelDayHour(new Date('2026-09-11T21:30:00Z')), { day: '2026-09-12', hour: 0 });
  // Rosh Hashana 5787: Sat-Sun 12-13 Sep 2026 (eve Friday 11 Sep)
  assert.equal(holidayQuietNow(new Date('2026-09-11T12:00:00Z')), false, 'eve 15:00: not yet');
  assert.equal(holidayQuietNow(new Date('2026-09-11T13:00:00Z')), true, 'eve 16:00: quiet');
  assert.equal(holidayQuietNow(new Date('2026-09-13T09:00:00Z')), true, 'second day of Rosh Hashana');
  assert.equal(holidayQuietNow(new Date('2026-09-13T18:30:00Z')), false, 'after 21:00 the night rule takes over');
  // Yom Kippur Mon 21 Sep 2026, eve Sunday 20 Sep
  assert.equal(holidayQuietNow(new Date('2026-09-20T09:00:00Z')), false, 'eve of Yom Kippur at noon');
  assert.equal(holidayQuietNow(new Date('2026-09-20T13:30:00Z')), true, 'eve of Yom Kippur 16:30');
  assert.equal(holidayQuietNow(new Date('2026-09-21T09:00:00Z')), true, 'Yom Kippur noon');
  assert.equal(quietNow(new Date('2026-09-21T09:00:00Z')), true, 'posts/replies hold back on Yom Kippur (a Monday)');
  assert.equal(quietNow(new Date('2026-09-20T09:00:00Z')), false, 'a Sunday morning before it is open');
  // Sukkot Sat 26 Sep, Simchat Torah Sat 3 Oct 2026; Pesach Thu 2 Apr 2026, seventh day Wed 8 Apr; Shavuot Fri 22 May 2026
  assert.equal(holidayQuietNow(new Date('2027-10-16T09:00:00Z')), true, 'Sukkot 2027 (Saturday)');
  assert.equal(holidayQuietNow(new Date('2027-10-23T09:00:00Z')), true, 'Simchat Torah 2027');
  assert.equal(quietNow(new Date('2026-04-08T08:00:00Z')), true, 'seventh day of Pesach 2026 (Wednesday)');
  assert.equal(quietNow(new Date('2026-04-07T13:00:00Z')), true, 'its eve, 16:00 (UTC+3)');
  assert.equal(quietNow(new Date('2026-04-07T12:00:00Z')), false, 'its eve, 15:00');
  assert.equal(quietNow(new Date('2027-06-11T08:00:00Z')), true, 'Shavuot 2027 (Friday)');
  assert.equal(quietNow(new Date('2028-04-11T08:00:00Z')), true, 'Pesach 2028 (Tuesday)');
  assert.equal(quietNow(new Date('2028-04-12T08:00:00Z')), false, 'chol hamoed is a working day');
  assert.equal(quietNow(new Date('2026-04-22T08:00:00Z')), false, 'Independence Day is not yom tov');
  assert.equal(quietNow(new Date('2029-09-10T08:00:00Z')), false, 'outside the table: weekday rules only');
  // the date shown to the customer skips the holiday
  assert.equal(nextOpenTime(new Date('2026-09-20T14:00:00Z')).toISOString(), '2026-09-22T05:00:00.000Z', 'eve of Yom Kippur becomes Tuesday 08:00 (UTC+3)');

  console.log('security leftovers checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
