// Run: npx tsx scripts/test-fallthrough-location.ts
// README part 175: GX-01 (the saved business is made from the connected location, + admin backfill) and
// GX-13 (switching the Google location after approval re-reads the details and asks for approval again).
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'node:assert/strict';
import {
  afterLocationChosen, backfillBusinesses, ensureBusinessFromLocation, onLocationSwitched, type BackfillDeps, type LocationDeps,
} from '../src/services/locationChange';

(async () => {
  // ── GX-01 ──
  const saved: Record<string, Array<{ google_place_id: string | null; name: string }>> = { 'has@x.co': [{ google_place_id: 'ChIJold', name: 'ישן' }] };
  const bdeps = {
    businesses: async (e: string) => saved[e] ?? [],
    add: async (e: string, b: { placeId: string; name: string }) => { (saved[e] ??= []).push({ google_place_id: b.placeId, name: b.name }); },
  };
  assert.equal(await ensureBusinessFromLocation('new@x.co', { placeId: 'ChIJnew', title: 'קפה נעמי' }, bdeps), true);
  assert.deepEqual(saved['new@x.co'], [{ google_place_id: 'ChIJnew', name: 'קפה נעמי' }]);
  assert.equal(await ensureBusinessFromLocation('new@x.co', { placeId: 'ChIJnew', title: 'קפה נעמי' }, bdeps), false, 'idempotent');
  assert.equal(await ensureBusinessFromLocation('has@x.co', { placeId: 'ChIJother', title: 'x' }, bdeps), false, 'a business picked in the search is kept (placeMatch still works)');
  assert.equal(await ensureBusinessFromLocation('none@x.co', { placeId: '', title: 'x' }, bdeps), false, 'no place id from Google: nothing');
  assert.equal(await ensureBusinessFromLocation('boom@x.co', { placeId: 'p', title: 'x' }, { ...bdeps, businesses: async () => { throw new Error('db'); } }), false, 'never throws');

  // backfill: dry run by default reports, a real run creates, safe to repeat
  const made: string[] = [];
  const back: BackfillDeps = {
    candidates: async () => [{ email: 'a@x.co', location_name: 'locations/1' }, { email: 'has@x.co', location_name: 'locations/2' }, { email: 'gone@x.co', location_name: 'locations/3' }, { email: 'noid@x.co', location_name: 'locations/4' }],
    businesses: async (e) => (e === 'has@x.co' || made.includes(e) ? [{}] : []),
    location: async (e) => (e === 'gone@x.co' ? null : e === 'noid@x.co' ? { placeId: '', title: 'x' } : { placeId: 'ChIJa', title: 'עסק א' }),
    add: async (e) => { made.push(e); },
  };
  const dry = await backfillBusinesses({ dryRun: true, limit: 50 }, back);
  assert.deepEqual(dry.map((r) => r.result), ['created', 'has_business', 'not_connected', 'no_place_id']);
  assert.equal(made.length, 0, 'dry run writes nothing');
  await backfillBusinesses({ dryRun: false, limit: 50 }, back);
  assert.deepEqual(made, ['a@x.co']);
  assert.equal((await backfillBusinesses({ dryRun: false, limit: 50 }, back))[0].result, 'has_business', 'repeat is a no-op');
  assert.equal((await backfillBusinesses({ dryRun: true, limit: 1 }, back)).length, 1, 'limit');

  // ── GX-13 ──
  const calls: string[] = [];
  const mk = (approved: string | null, syncFails = false): LocationDeps => ({
    ...bdeps,
    approvedLocation: async () => approved,
    sync: async () => { calls.push('sync'); if (syncFails) throw new Error('quota'); },
    resetApproval: async () => { calls.push('reset'); },
    log: (async (_e: string, kind: string) => { calls.push(`log:${kind}`); }) as any,
  });
  assert.equal(await onLocationSwitched('a@x.co', 'locations/2', mk(null)), 'not_approved');
  assert.equal(await onLocationSwitched('a@x.co', 'locations/2', mk('locations/2')), 'same');
  assert.deepEqual(calls, []);
  assert.equal(await onLocationSwitched('a@x.co', 'locations/2', mk('locations/1')), 'synced');
  assert.deepEqual(calls.splice(0), ['sync', 'log:card_synced'], 'read the new details at once (which asks for approval again)');
  assert.equal(await onLocationSwitched('a@x.co', 'locations/2', mk('locations/1', true)), 'reset');
  assert.deepEqual(calls.splice(0), ['sync', 'reset', 'log:card_synced'], 'a failed read still takes the old approval back');
  assert.equal(await afterLocationChosen('z@x.co', { name: 'locations/9', placeId: 'ChIJz', title: 'ז' }, 'locations/8', mk('locations/8')), 'synced');
  assert.deepEqual(saved['z@x.co'], [{ google_place_id: 'ChIJz', name: 'ז' }], 'both: the business is saved and the details re-read');
  assert.equal(await afterLocationChosen('z@x.co', { name: 'locations/9', placeId: 'ChIJz', title: 'ז' }, 'locations/9', mk('locations/9')), 'same');

  console.log('fallthrough location checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
