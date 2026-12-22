// Run: npx tsx scripts/test-lead-followups.ts
// "חזרתי ללקוח" (README part 174, migration 066): ownership, toggling, and the state before the migration.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { FollowupFailure, followupKey, followupKindOf, followupsFor, isMissingFollowupsTable, markContacted, type FollowupDeps, type FollowupKind } from '../src/services/leadFollowups.service';
import { EDITOR_ROUTES } from '../src/middleware/actingAccount';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

function fake(owned: Record<string, string[]>, migrated = true) {
  const rows = new Map<string, { kind: FollowupKind; id: string; at: string; email: string; by: string }>();
  const deps: FollowupDeps = {
    list: async (email) => (migrated ? [...rows.values()].filter((r) => r.email === email).map((r) => ({ kind: r.kind, id: r.id, at: r.at })) : null),
    owns: async (email, kind, id) => (owned[email] ?? []).includes(followupKey(kind, id)),
    set: async (email, kind, id, by, at) => { if (!migrated) return false; rows.set(`${email}|${kind}|${id}`, { email, kind, id, at, by }); return true; },
    clear: async (email, kind, id) => { if (!migrated) return false; rows.delete(`${email}|${kind}|${id}`); return true; },
  };
  return { deps, rows };
}

(async () => {
  assert.equal(followupKindOf('form'), 'form');
  for (const k of ['whatsapp', 'call', 'email']) assert.equal(followupKindOf(k), 'event');

  const { deps, rows } = fake({ 'o@x.com': [`form:${A}`, `event:${B}`] });
  const now = new Date('2026-12-22T10:00:00Z');
  // mark, read back, unmark
  assert.equal(await markContacted('o@x.com', 'o@x.com', 'form', A, true, now, deps), now.toISOString());
  assert.equal((await followupsFor('o@x.com', deps)).get(`form:${A}`), now.toISOString());
  assert.equal(await markContacted('o@x.com', 'm@x.com', 'event', B, true, now, deps), now.toISOString());
  assert.equal([...rows.values()].find((r) => r.id === B)!.by, 'm@x.com', 'who pressed it is kept');
  assert.equal(await markContacted('o@x.com', 'o@x.com', 'form', A, false, now, deps), null);
  assert.equal((await followupsFor('o@x.com', deps)).has(`form:${A}`), false);

  // another account's inquiry is not found, and nothing is written
  await assert.rejects(markContacted('evil@x.com', 'evil@x.com', 'form', A, true, now, deps), (e: unknown) => e instanceof FollowupFailure && e.code === 'not_found');
  // bad input
  for (const [k, id, c] of [['lead', A, true], ['form', 'not-a-uuid', true], ['form', A, 'yes']] as const) {
    await assert.rejects(markContacted('o@x.com', 'o@x.com', k, id, c, now, deps), (e: unknown) => e instanceof FollowupFailure && e.code === 'bad_request');
  }

  // before migration 066: reads are empty, a write says so
  const old = fake({ 'o@x.com': [`form:${A}`] }, false);
  assert.equal((await followupsFor('o@x.com', old.deps)).size, 0);
  await assert.rejects(markContacted('o@x.com', 'o@x.com', 'form', A, true, now, old.deps), (e: unknown) => e instanceof FollowupFailure && e.code === 'not_migrated');
  assert.ok(isMissingFollowupsTable({ code: '42P01' }));
  assert.ok(isMissingFollowupsTable({ message: 'Could not find the table public.lead_followups in the schema cache' }));
  assert.ok(!isMissingFollowupsTable({ message: 'timeout' }));

  // a read that throws never breaks the inquiries list
  const broken: FollowupDeps = { ...deps, list: async () => { throw new Error('down'); } };
  assert.equal((await followupsFor('o@x.com', broken)).size, 0);

  // security: the owner and team members (EDITOR_ROUTES); the migration enables and forces RLS
  assert.ok(EDITOR_ROUTES.has('POST /api/landing/leads/:kind/:id/contacted'), 'a team member can mark too (they answer customers)');
  const sql = readFileSync(join(__dirname, '../migrations/066_lead_followups.sql'), 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS lead_followups/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /FORCE ROW LEVEL SECURITY/);
  assert.doesNotMatch(sql, /CREATE POLICY/);
  console.log('lead followups: ok');
})().catch((e) => { console.error(e); process.exit(1); });
