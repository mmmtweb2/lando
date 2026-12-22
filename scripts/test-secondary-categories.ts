// Additional ("secondary") Google categories (README part 169). No network, no database: Google, Places
// and storage are fakes. Run: npx tsx scripts/test-secondary-categories.ts
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'assert';
import { emptyCard, type TruthCard } from '../src/services/businessTruth';
import { GbpQuota, GbpRejected, batchGetCategories, patchAdditionalCategories, patchLocation, WRITABLE_MASKS } from '../src/services/gbpGoogle';
import {
  CATEGORIES_MASK, CategoryInputError, MAX_ADDITIONAL, PLACES_TYPE_GCID, REASON, VERTICALS, additionalPatch, approvedFrom, buildSuggestions,
  matchService, mergeAdditional, readCategories, tallyCompetitors, verticalFor,
} from '../src/services/gbpCategories';
import {
  CACHE_DAYS, CategoryError, addCategories, getCategories, removeCategory, resetLookupGuard, type CacheRow, type CategoryDeps,
} from '../src/services/gbpCategories.service';

const g = (id: string) => `categories/gcid:${id}`;
const resp = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
function fakeFetch(...answers: Response[]) {
  const calls: { url: string; init?: any }[] = [];
  const f = (async (url: any, init?: any) => { calls.push({ url: String(url), init }); return answers.shift() ?? resp(200, {}); }) as typeof fetch;
  return { f, calls };
}
const noSleep = { sleep: async () => undefined, random: () => 0 };
let passed = 0;
const test = async (name: string, fn: () => void | Promise<void>) => {
  try { await fn(); passed++; } catch (e) { console.error(`FAIL: ${name}`); throw e; }
};

// Hebrew names Google "knows" in the fakes. An id missing here is an id Google does not know.
const HE: Record<string, string> = {
  [g('dentist')]: 'רופא שיניים', [g('dental_clinic')]: 'מרפאת שיניים', [g('cosmetic_dentist')]: 'רופא שיניים לאסתטיקה',
  [g('teeth_whitening_service')]: 'שירות הלבנת שיניים', [g('dental_implants_periodontist')]: 'מומחה להשתלות שיניים', [g('orthodontist')]: 'אורתודונט',
  [g('pediatric_dentist')]: 'רופא שיניים לילדים', [g('endodontist')]: 'אנדודונט', [g('emergency_dental_service')]: 'שירותי חירום לשיניים',
  [g('periodontist')]: 'פריודונט', [g('oral_surgeon')]: 'מנתח פה ולסת', [g('dental_hygienist')]: 'שיננית', [g('car_wash')]: 'שטיפת מכוניות',
  [g('doctor')]: 'רופא', [g('plumber')]: 'אינסטלטור', [g('drainage_service')]: 'שירותי ניקוז',
};

async function main() {
// ── pure rules ───────────────────────────────────────────────────────────────

await test('the map: every id is a gcid, every vertical is reachable, no Places type maps to garbage', () => {
  for (const v of VERTICALS) {
    assert.ok(v.primaries.length && v.related.length, v.key);
    for (const n of [...v.primaries, ...v.related.map((r) => r.gcid)]) assert.match(n, /^categories\/gcid:[a-z0-9_]+$/);
    for (const r of v.related) assert.ok(r.keywords.length, `${v.key} ${r.gcid} has keywords`);
  }
  for (const c of Object.values(PLACES_TYPE_GCID)) assert.match(c, /^categories\/gcid:[a-z0-9_]+$/);
  assert.ok(!('establishment' in PLACES_TYPE_GCID) && !('point_of_interest' in PLACES_TYPE_GCID) && !('store' in PLACES_TYPE_GCID));
  for (const k of ['dental', 'beauty', 'hair', 'plumbing', 'electrician', 'locksmith', 'hvac', 'cleaning', 'movers', 'legal', 'accounting', 'fitness', 'therapy', 'clinic', 'food', 'photo', 'auto']) {
    assert.ok(VERTICALS.some((v) => v.key === k), `vertical ${k}`);
  }
  assert.strictEqual(verticalFor(g('dentist'))?.key, 'dental');
  assert.strictEqual(verticalFor(g('eyebrow_bar'))?.key, 'beauty');
  assert.strictEqual(verticalFor(g('something_else')), null);
});

await test('never touches primary: merge, patch body and mask', () => {
  const P = g('dentist');
  assert.deepStrictEqual(mergeAdditional([g('dental_clinic')], P, [g('orthodontist')]), [g('dental_clinic'), g('orthodontist')]);
  assert.throws(() => mergeAdditional([], P, [P]), (e: unknown) => e instanceof CategoryInputError && e.code === 'primary');
  assert.throws(() => mergeAdditional([], P, [], [P]), (e: unknown) => e instanceof CategoryInputError && e.code === 'primary');
  assert.throws(() => mergeAdditional([], '', [g('x_y')]), (e: unknown) => e instanceof CategoryInputError && e.code === 'primary');
  // the primary in "existing" (a malformed read) is dropped, not sent as an additional one
  assert.deepStrictEqual(mergeAdditional([P, g('dental_clinic')], P, []), [g('dental_clinic')]);
  const p = additionalPatch([g('dental_clinic')]);
  assert.strictEqual(p.mask, 'categories.additionalCategories');
  assert.strictEqual(CATEGORIES_MASK, 'categories.additionalCategories');
  assert.ok(!('primaryCategory' in p.body.categories));
  // the general patch still refuses categories: only the dedicated call can write them
  assert.ok(!(WRITABLE_MASKS as readonly string[]).some((m) => m.startsWith('categories')));
});

await test('readCategories: primary, additional, duplicates and the primary dropped from additional', () => {
  const r = readCategories({ categories: { primaryCategory: { name: g('dentist'), displayName: 'Dentist' }, additionalCategories: [{ name: g('dental_clinic'), displayName: 'Dental clinic' }, { name: g('dentist') }, { name: g('dental_clinic') }, { name: 'bad' }] } });
  assert.strictEqual(r.primary, g('dentist'));
  assert.deepStrictEqual(r.additional.map((a) => a.name), [g('dental_clinic')]);
  assert.strictEqual(readCategories({}).primary, '');
});

await test('cap 9: merging past Google\'s limit is refused, nothing dropped silently', () => {
  const eight = Array.from({ length: 8 }, (_, i) => g(`c${i}x`));
  assert.strictEqual(mergeAdditional(eight, g('dentist'), [g('c9x')]).length, 9);
  assert.throws(() => mergeAdditional(eight, g('dentist'), [g('c9x'), g('c10x')]), (e: unknown) => e instanceof CategoryInputError && e.code === 'cap');
  assert.throws(() => additionalPatch(Array.from({ length: 10 }, (_, i) => g(`c${i}x`))), CategoryInputError);
  assert.strictEqual(MAX_ADDITIONAL, 9);
});

await test('only approved: every item needs doesIt: true and must be a current suggestion', () => {
  const shown = [g('orthodontist'), g('dental_clinic')];
  assert.deepStrictEqual(approvedFrom({ add: [{ name: g('orthodontist'), doesIt: true }] }, shown), [g('orthodontist')]);
  assert.throws(() => approvedFrom({ add: [{ name: g('orthodontist') }] }, shown), (e: unknown) => e instanceof CategoryInputError && e.code === 'not_confirmed');
  assert.throws(() => approvedFrom({ add: [{ name: g('orthodontist'), doesIt: 'yes' }] }, shown), (e: unknown) => e instanceof CategoryInputError && e.code === 'not_confirmed');
  assert.throws(() => approvedFrom({ add: [{ name: g('car_wash'), doesIt: true }] }, shown), (e: unknown) => e instanceof CategoryInputError && e.code === 'not_suggested');
  assert.throws(() => approvedFrom({ add: [] }, shown), (e: unknown) => e instanceof CategoryInputError && e.code === 'nothing');
  assert.throws(() => approvedFrom({ add: [{ name: 'categories/../x', doesIt: true }] }, shown), (e: unknown) => e instanceof CategoryInputError && e.code === 'invalid');
  assert.throws(() => approvedFrom(null, shown), CategoryInputError);
});

await test('competitor tally: self dropped, top 5 only, each place counted once, generic types ignored', () => {
  const t = tallyCompetitors([
    { id: 'self', types: ['dentist'] },
    { id: 'a', primaryType: 'dentist', types: ['dentist', 'dental_clinic', 'health', 'point_of_interest'] },
    { id: 'b', primaryType: 'dental_clinic', types: ['dental_clinic', 'establishment'] },
    { id: 'c', primaryType: 'dentist', types: ['car_wash'] },
    { id: 'd', types: [] }, { id: 'e', types: [] }, { id: 'f', types: ['dentist'] },
  ], 'self');
  assert.strictEqual(t.total, 5);
  assert.deepStrictEqual(t.counts, { [g('dentist')]: 2, [g('dental_clinic')]: 2, [g('car_wash')]: 1 });
});

await test('Hebrew keyword match: whole words, one-letter prefixes, no partial words', () => {
  assert.strictEqual(matchService(['שתלים'], ['טיפולים בשתלים ובכתרים']), 'טיפולים בשתלים ובכתרים');
  assert.strictEqual(matchService(['הלבנה'], ['הלבנת שיניים']), null);
  assert.strictEqual(matchService(['הלבנת שיניים'], ['הלבנת שיניים במשרד']), 'הלבנת שיניים במשרד');
  assert.strictEqual(matchService(['גז'], ['גזירה']), null);
  assert.strictEqual(matchService(['נדל"ן'], ['עסקאות נדל״ן ומקרקעין']), 'עסקאות נדל״ן ומקרקעין');
});

await test('relevance filter: only map+evidence, or competitor+same family; never random; never unknown ids', () => {
  const base = { primary: g('dentist'), existing: [g('dental_clinic')], names: HE };
  const out = buildSuggestions({ ...base, tally: { total: 3, counts: { [g('car_wash')]: 3, [g('doctor')]: 2, [g('orthodontist')]: 2, [g('dental_clinic')]: 3 } }, texts: ['השתלות שיניים', 'טיפולי שיניים לילדים'] });
  const names = out.map((s) => s.name);
  assert.ok(!names.includes(g('car_wash')), 'competitor category from another family is never suggested');
  assert.ok(!names.includes(g('dental_clinic')), 'already on the listing');
  assert.ok(!names.includes(g('dentist')), 'the primary is never suggested');
  assert.ok(!names.includes(g('doctor')), 'doctor is not in the dental family (health clinics are a different vertical map)');
  assert.strictEqual(out[0].name, g('orthodontist'));
  assert.strictEqual(out[0].reason, REASON.competitors(2, 3));
  assert.strictEqual(out[0].reason, '2 מתוך 3 המתחרים המובילים באזור רשומים גם בקטגוריה הזו');
  const kids = out.find((s) => s.name === g('pediatric_dentist'));
  assert.ok(kids && kids.reason === 'מתאים לשירות "טיפולי שיניים לילדים" שמופיע אצלכם', JSON.stringify(out));
  assert.ok(!names.includes(g('endodontist')), 'no evidence, not common: not suggested');
  // a single competitor is not a pattern
  assert.ok(!buildSuggestions({ ...base, tally: { total: 3, counts: { [g('orthodontist')]: 1 } }, texts: [] }).some((s) => s.name === g('orthodontist')));
  // an id Google did not confirm (no Hebrew name) is never shown
  assert.ok(!buildSuggestions({ ...base, names: { ...HE, [g('orthodontist')]: '' }, tally: { total: 3, counts: { [g('orthodontist')]: 3 } }, texts: [] }).some((s) => s.name === g('orthodontist')));
  // an unknown primary gives nothing, whatever competitors do
  assert.deepStrictEqual(buildSuggestions({ primary: g('zoo'), existing: [], names: HE, tally: { total: 3, counts: { [g('dentist')]: 3 } }, texts: ['שתלים'] }), []);
  // removed by the owner: not again
  assert.ok(!buildSuggestions({ ...base, removed: [g('orthodontist')], tally: { total: 3, counts: { [g('orthodontist')]: 3 } }, texts: [] }).some((s) => s.name === g('orthodontist')));
  // a common one comes without other evidence (dental clinic for a dentist)
  const common = buildSuggestions({ primary: g('dentist'), existing: [], names: HE, tally: null, texts: [] });
  assert.deepStrictEqual(common.map((s) => s.name), [g('dental_clinic')]);
  assert.strictEqual(common[0].reason, REASON.common);
});

await test('at most 5 suggestions, and never past 9 in total', () => {
  const texts = ['ציפויים והלבנה', 'שתלים', 'יישור שיניים', 'שיניים לילדים', 'טיפול שורש', 'עקירות', 'חירום', 'שיננית', 'חניכיים'];
  assert.strictEqual(buildSuggestions({ primary: g('dentist'), existing: [], names: HE, tally: null, texts }).length, 5);
  const seven = Array.from({ length: 7 }, (_, i) => g(`c${i}x`));
  assert.strictEqual(buildSuggestions({ primary: g('dentist'), existing: seven, names: HE, tally: null, texts }).length, 2);
  const nine = Array.from({ length: 9 }, (_, i) => g(`c${i}x`));
  assert.strictEqual(buildSuggestions({ primary: g('dentist'), existing: nine, names: HE, tally: null, texts }).length, 0);
});

// ── Google calls ─────────────────────────────────────────────────────────────

await test('patchAdditionalCategories: mask `categories`, primary sent back unchanged, validateOnly, refuses bad input', async () => {
  const { f, calls } = fakeFetch(resp(200), resp(200));
  await patchAdditionalCategories('tok', 'locations/1', g('dentist'), [g('dental_clinic'), g('orthodontist')], f, { validateOnly: true });
  await patchAdditionalCategories('tok', 'locations/1', g('dentist'), [], f);
  assert.match(calls[0].url, /\/v1\/locations\/1\?updateMask=categories&validateOnly=true$/);
  assert.match(calls[1].url, /updateMask=categories$/);
  assert.strictEqual(calls[0].init.method, 'PATCH');
  const body = JSON.parse(calls[0].init.body);
  assert.deepStrictEqual(body, { categories: { primaryCategory: { name: g('dentist') }, additionalCategories: [{ name: g('dental_clinic') }, { name: g('orthodontist') }] } });
  for (const bad of [Array.from({ length: 10 }, (_, i) => g(`c${i}x`)), ['categories/gcid:Bad Id'], [g('a_b'), g('a_b')], [g('dentist')]]) {
    await assert.rejects(patchAdditionalCategories('tok', 'locations/1', g('dentist'), bad, fakeFetch().f), /bad_category/);
  }
  await assert.rejects(patchAdditionalCategories('tok', 'locations/1', 'nope', [], fakeFetch().f), /bad_category/);
  await assert.rejects(patchAdditionalCategories('tok', 'bad', g('dentist'), [], fakeFetch().f), /bad_location/);
  // the general patch can still not write categories at all
  await assert.rejects(patchLocation('tok', 'locations/1', {}, ['categories.additionalCategories'], fakeFetch().f), /bad_mask/);
});

await test('429: retried, then GbpQuota; 400 = GbpRejected with Google\'s words', async () => {
  const { f, calls } = fakeFetch(resp(429), resp(429), resp(429));
  await assert.rejects(patchAdditionalCategories('tok', 'locations/1', g('dentist'), [g('dental_clinic')], f, noSleep), (e: unknown) => e instanceof GbpQuota);
  assert.strictEqual(calls.length, 3);
  const ok = fakeFetch(resp(429), resp(200));
  await patchAdditionalCategories('tok', 'locations/1', g('dentist'), [g('dental_clinic')], ok.f, noSleep);
  assert.strictEqual(ok.calls.length, 2);
  await assert.rejects(patchAdditionalCategories('tok', 'locations/1', g('dentist'), [g('dental_clinic')], fakeFetch(resp(400, { error: { message: 'Invalid category' } })).f, noSleep), (e: unknown) => e instanceof GbpRejected && e.googleMessage === 'Invalid category');
});

await test('categories:batchGet: Hebrew, IL, BASIC; unknown ids dropped one by one after a 400', async () => {
  const { f, calls } = fakeFetch(resp(200, { categories: [{ name: g('dentist'), displayName: 'רופא שיניים' }, { name: 'junk', displayName: 'x' }] }));
  const out = await batchGetCategories('tok', [g('dentist'), 'bad', g('dentist')], f);
  assert.deepStrictEqual(out, [{ name: g('dentist'), displayName: 'רופא שיניים' }]);
  const u = new URL(calls[0].url);
  assert.strictEqual(u.pathname, '/v1/categories:batchGet');
  assert.deepStrictEqual([u.searchParams.get('languageCode'), u.searchParams.get('regionCode'), u.searchParams.get('view')], ['he', 'IL', 'BASIC']);
  assert.deepStrictEqual(u.searchParams.getAll('names'), [g('dentist')]);
  const split = fakeFetch(resp(400, { error: { message: 'not found' } }), resp(200, { categories: [{ name: g('dentist'), displayName: 'רופא שיניים' }] }), resp(400, {}));
  assert.deepStrictEqual(await batchGetCategories('tok', [g('dentist'), g('nope_x')], split.f, noSleep), [{ name: g('dentist'), displayName: 'רופא שיניים' }]);
  assert.strictEqual(split.calls.length, 3);
  assert.deepStrictEqual(await batchGetCategories('tok', ['bad'], fakeFetch().f), []);
});

// ── the service, with fakes ──────────────────────────────────────────────────

interface World {
  deps: CategoryDeps; patches: { names: string[]; validateOnly: boolean }[]; logs: string[]; placesCalls: string[];
  cache: { row: CacheRow | null }; listing: { primary: string; additional: string[] }; patchFails: unknown[];
}
function world(o: { additional?: string[]; write?: boolean; card?: Partial<TruthCard>; places?: { id?: string; primaryType?: string; types?: string[] }[]; cache?: CacheRow | null } = {}): World {
  const w: World = {
    patches: [], logs: [], placesCalls: [], patchFails: [],
    cache: { row: o.cache ?? null },
    listing: { primary: g('dentist'), additional: o.additional ?? [g('dental_clinic')] },
    deps: null as unknown as CategoryDeps,
  };
  const card: TruthCard = { ...emptyCard(), name: 'מרפאת חיוך', city: 'חיפה', category: 'רופא שיניים', services: [{ name: 'השתלות שיניים', description: '', source: 'google' }, { name: 'טיפולי שיניים לילדים', description: '', source: 'customer' }], ...(o.card ?? {}) };
  w.deps = {
    writeEnabled: () => o.write ?? true,
    card: async () => ({ location: 'locations/1', card }),
    connected: async () => 'locations/1',
    access: async () => 'tok',
    revoked: async () => undefined,
    detail: async () => ({ metadata: { placeId: 'self' }, categories: { primaryCategory: { name: w.listing.primary, displayName: 'Dentist' }, additionalCategories: w.listing.additional.map((name) => ({ name })) } }),
    names: async (_a, ids) => ids.filter((n) => HE[n]).map((n) => ({ name: n, displayName: HE[n] })),
    placesOn: () => true,
    competitors: async (q) => { w.placesCalls.push(q); return o.places ?? [{ id: 'self', types: ['dentist'] }, { id: 'a', types: ['dentist'] }, { id: 'b', types: ['dentist'] }, { id: 'c', types: ['car_wash'] }]; },
    cacheGet: async () => (w.cache.row ? JSON.parse(JSON.stringify(w.cache.row)) : null),
    cacheSave: async (_e, row) => { w.cache.row = JSON.parse(JSON.stringify(row)); },
    patch: async (_a, _l, _primary, names, validateOnly) => {
      const f = w.patchFails.shift();
      if (f) throw f;
      w.patches.push({ names: [...names], validateOnly });
      if (!validateOnly) w.listing.additional = [...names];
    },
    log: async (_e, _k, title) => { w.logs.push(title); },
  };
  return w;
}
const NOW = new Date('2026-12-17T10:00:00Z');
const later = (days: number) => new Date(NOW.getTime() + days * 86_400_000);

await test('view: primary shown, suggestions with reasons, competitor query = category + city', async () => {
  resetLookupGuard();
  const w = world();
  const v = await getCategories('a@x.co', NOW, w.deps);
  assert.deepStrictEqual(v.primary, { name: g('dentist'), displayName: 'רופא שיניים' });
  assert.deepStrictEqual(v.current, [{ name: g('dental_clinic'), displayName: 'מרפאת שיניים', ours: false }]);
  assert.deepStrictEqual(w.placesCalls, ['רופא שיניים חיפה']);
  assert.ok(v.suggestions.length >= 1 && v.suggestions.length <= 5);
  assert.ok(v.suggestions.every((s) => s.name !== g('dentist') && s.name !== g('car_wash') && s.reason));
  assert.ok(v.suggestions.some((s) => s.name === g('dental_implants_periodontist') && /השתלות שיניים/.test(s.reason)));
  assert.strictEqual(v.max, 9);
  assert.strictEqual(v.checkedAt, NOW.toISOString());
  assert.deepStrictEqual(w.cache.row?.competitors, { total: 3, counts: { [g('dentist')]: 2, [g('car_wash')]: 1 } });
  assert.strictEqual(w.patches.length, 0, 'reading never writes to Google');
});

await test('cache: one Places call per 7 days; a new primary or listing looks again', async () => {
  resetLookupGuard();
  const w = world();
  await getCategories('b@x.co', NOW, w.deps);
  await getCategories('b@x.co', later(3), w.deps);
  await getCategories('b@x.co', later(CACHE_DAYS - 0.1), w.deps);
  assert.strictEqual(w.placesCalls.length, 1);
  await getCategories('b@x.co', later(CACHE_DAYS + 0.1), w.deps);
  assert.strictEqual(w.placesCalls.length, 2);
  w.listing.primary = g('orthodontist');
  await getCategories('b@x.co', later(CACHE_DAYS + 0.2), w.deps);
  assert.strictEqual(w.placesCalls.length, 3);
  // a failed lookup is not repeated on every view (one hour)
  resetLookupGuard();
  const f = world();
  f.deps.competitors = async (q) => { f.placesCalls.push(q); throw new Error('places down'); };
  await getCategories('c@x.co', NOW, f.deps);
  await getCategories('c@x.co', new Date(NOW.getTime() + 10 * 60_000), f.deps);
  assert.strictEqual(f.placesCalls.length, 1);
  assert.strictEqual(f.cache.row?.fetched_at ?? null, null);
});

await test('add: only the approved ones, merged with what the listing has now, validateOnly first, logged', async () => {
  resetLookupGuard();
  const w = world({ additional: [g('dental_clinic'), g('emergency_dental_service')] });
  const v0 = await getCategories('d@x.co', NOW, w.deps);
  const shown = v0.suggestions.map((s) => s.name);
  assert.ok(shown.length >= 2, JSON.stringify(v0.suggestions));
  // the owner ticks only the first one
  const v = await addCategories('d@x.co', { add: [{ name: shown[0], doesIt: true }] }, NOW, w.deps);
  assert.deepStrictEqual(w.patches, [
    { names: [g('dental_clinic'), g('emergency_dental_service'), shown[0]], validateOnly: true },
    { names: [g('dental_clinic'), g('emergency_dental_service'), shown[0]], validateOnly: false },
  ]);
  assert.ok(!w.patches.some((p) => p.names.includes(shown[1])), 'an unticked suggestion is never written');
  assert.ok(!w.patches.some((p) => p.names.includes(g('dentist'))), 'the primary is never sent');
  assert.strictEqual(w.listing.primary, g('dentist'));
  assert.deepStrictEqual(w.cache.row?.added.map((a) => a.name), [shown[0]]);
  assert.strictEqual(w.logs.length, 1);
  assert.match(w.logs[0], /^הוספנו לכרטיס שלכם בגוגל קטגוריה: /);
  assert.ok(v.current.find((c) => c.name === shown[0])?.ours);
  assert.ok(!v.suggestions.some((s) => s.name === shown[0]));
});

await test('add: without "we really do this", or not a current suggestion, or sync off: nothing is written', async () => {
  resetLookupGuard();
  const w = world();
  const shown = (await getCategories('e@x.co', NOW, w.deps)).suggestions.map((s) => s.name);
  await assert.rejects(addCategories('e@x.co', { add: [{ name: shown[0], doesIt: false }] }, NOW, w.deps), (e: unknown) => e instanceof CategoryError && e.code === 'not_confirmed');
  await assert.rejects(addCategories('e@x.co', { add: [{ name: g('car_wash'), doesIt: true }] }, NOW, w.deps), (e: unknown) => e instanceof CategoryError && e.code === 'not_suggested');
  await assert.rejects(addCategories('e@x.co', { add: [{ name: g('dentist'), doesIt: true }] }, NOW, w.deps), (e: unknown) => e instanceof CategoryError && e.code === 'not_suggested');
  const off = world({ write: false });
  await assert.rejects(addCategories('e@x.co', { add: [{ name: shown[0], doesIt: true }] }, NOW, off.deps), (e: unknown) => e instanceof CategoryError && e.code === 'sync_off');
  assert.strictEqual(w.patches.length + off.patches.length, 0);
  assert.strictEqual(w.logs.length, 0);
});

await test('add: cap 9 with what the listing has now', async () => {
  resetLookupGuard();
  const eight = [g('dental_clinic'), ...Array.from({ length: 7 }, (_, i) => g(`c${i}x`))];
  const w = world({ additional: eight });
  const v = await getCategories('f@x.co', NOW, w.deps);
  assert.strictEqual(v.suggestions.length, 1, 'room for one only');
  // the listing grew in Google in the meantime: the add is refused, not truncated
  const shown = v.suggestions[0].name;
  const vBefore = w.listing.additional.length;
  w.listing.additional = [...eight, g('c8x')];
  await assert.rejects(addCategories('f@x.co', { add: [{ name: shown, doesIt: true }] }, NOW, w.deps), (e: unknown) => e instanceof CategoryError && (e.code === 'not_suggested' || e.code === 'cap'));
  assert.strictEqual(w.patches.length, 0);
  assert.strictEqual(vBefore, 8);
  assert.throws(() => mergeAdditional([...eight, g('c8x')], g('dentist'), [shown]), (e: unknown) => e instanceof CategoryInputError && e.code === 'cap');
});

await test('429 handling: "try later", nothing recorded or logged, the choice can be sent again', async () => {
  resetLookupGuard();
  const w = world();
  const shown = (await getCategories('g@x.co', NOW, w.deps)).suggestions.map((s) => s.name);
  w.patchFails.push(new GbpQuota());
  await assert.rejects(addCategories('g@x.co', { add: [{ name: shown[0], doesIt: true }] }, NOW, w.deps), (e: unknown) => e instanceof CategoryError && e.code === 'quota');
  assert.deepStrictEqual(w.cache.row?.added, []);
  assert.strictEqual(w.logs.length, 0);
  assert.deepStrictEqual(w.listing.additional, [g('dental_clinic')]);
  // a minute later the same choice goes through
  await addCategories('g@x.co', { add: [{ name: shown[0], doesIt: true }] }, NOW, w.deps);
  assert.ok(w.listing.additional.includes(shown[0]));
  // Google refusing the content is reported with its words, also nothing recorded
  const r = world();
  const s2 = (await getCategories('h@x.co', NOW, r.deps)).suggestions.map((s) => s.name);
  r.patchFails.push(new GbpRejected('Category not allowed'));
  await assert.rejects(addCategories('h@x.co', { add: [{ name: s2[0], doesIt: true }] }, NOW, r.deps), (e: unknown) => e instanceof CategoryError && e.code === 'google_rejected' && e.detail === 'Category not allowed');
  assert.deepStrictEqual(r.cache.row?.added, []);
});

await test('remove: only one we added; never the primary; the rest of the list stays', async () => {
  resetLookupGuard();
  const w = world();
  const shown = (await getCategories('i@x.co', NOW, w.deps)).suggestions.map((s) => s.name);
  await addCategories('i@x.co', { add: [{ name: shown[0], doesIt: true }] }, NOW, w.deps);
  w.patches = [];
  await assert.rejects(removeCategory('i@x.co', g('dental_clinic'), NOW, w.deps), (e: unknown) => e instanceof CategoryError && e.code === 'not_ours');
  await assert.rejects(removeCategory('i@x.co', g('dentist'), NOW, w.deps), (e: unknown) => e instanceof CategoryError && e.code === 'primary');
  await assert.rejects(removeCategory('i@x.co', 'categories/../x', NOW, w.deps), (e: unknown) => e instanceof CategoryError && e.code === 'invalid');
  assert.strictEqual(w.patches.length, 0);
  const v = await removeCategory('i@x.co', shown[0], NOW, w.deps);
  assert.deepStrictEqual(w.patches.map((p) => p.names), [[g('dental_clinic')], [g('dental_clinic')]]);
  assert.deepStrictEqual(w.listing.additional, [g('dental_clinic')]);
  assert.strictEqual(w.listing.primary, g('dentist'));
  assert.deepStrictEqual(w.cache.row?.added, []);
  assert.deepStrictEqual(w.cache.row?.removed, [shown[0]]);
  assert.ok(!v.suggestions.some((s) => s.name === shown[0]), 'removed by the owner: not suggested again');
  assert.match(w.logs.at(-1) ?? '', /^הסרנו מהכרטיס שלכם בגוגל את הקטגוריה: /);
});

await test('not connected / no listing / no primary / table missing', async () => {
  resetLookupGuard();
  const w = world();
  w.deps.connected = async () => null;
  await assert.rejects(getCategories('j@x.co', NOW, w.deps), (e: unknown) => e instanceof CategoryError && e.code === 'not_connected');
  const n = world();
  n.deps.card = async () => null;
  await assert.rejects(getCategories('j@x.co', NOW, n.deps), (e: unknown) => e instanceof CategoryError && e.code === 'not_found');
  const p = world();
  p.listing.primary = '';
  await assert.rejects(getCategories('j@x.co', NOW, p.deps), (e: unknown) => e instanceof CategoryError && e.code === 'no_category');
  const m = world();
  m.deps.cacheGet = async () => { throw new CategoryError('not_migrated'); };
  await assert.rejects(getCategories('j@x.co', NOW, m.deps), (e: unknown) => e instanceof CategoryError && e.code === 'not_migrated');
});

// ── the screen's copy ────────────────────────────────────────────────────────
const copy = await import('../client/src/dashboard/v3/autopilot/categoriesCopy');
await test('screen copy: plain Hebrew, the primary does not change, the checkbox', () => {
  assert.strictEqual(copy.CATS.title, 'סוגי עסק נוספים בגוגל');   // README part 174: the glossary's "סוג העסק"
  assert.strictEqual(copy.CATS.intro, 'סוגי העסק קובעים באילו חיפושים אתם מופיעים. סוג העסק הראשי לא משתנה מכאן.');
  assert.strictEqual(copy.CATS.doesIt, 'אנחנו באמת עושים את זה');
  for (const s of Object.values(copy.CATS)) if (typeof s === 'string') assert.ok(!/—/.test(s), `no em dash: ${s}`);
});

await test('a 400 shows Google\'s field violations, not just "invalid argument"', async () => {
  const body = { error: { message: 'Request contains an invalid argument.', details: [{ '@type': 'type.googleapis.com/google.rpc.BadRequest', fieldViolations: [{ field: 'categories.additional_categories', description: 'Invalid' }] }] } };
  await assert.rejects(patchAdditionalCategories('tok', 'locations/1', g('dentist'), [g('dental_clinic')], fakeFetch(resp(400, body)).f, noSleep),
    (e: unknown) => e instanceof GbpRejected && /invalid argument\. \| categories\.additional_categories: Invalid$/.test(e.googleMessage));
});

console.log(`test-secondary-categories: ${passed} passed`);
}
main().catch((e) => { console.error(e); process.exit(1); });

