// Run: npx tsx scripts/test-reply-voice.ts
// README part 184: how replies to Google reviews are signed (a one-woman studio got "צוות Stella").
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DRAFT, FOR_PERSONAL, STARS_PERSONAL, THANKS_PERSONAL, checkSignature, classifyBusiness, draftText, finishModelReply, fixLegacySignature,
  lowStarsOnlyText, sampleReply, signOff, stripSignOff, thanksText, voiceInstruction,
} from '../src/shared/replyVoice';
import { inferVoice, parseInference, pickReplyBusiness, settingsOf } from '../src/services/replyVoice.service';
import { type FixDeps, type PublishedRow, planSignatureFixes, runSignatureFix } from '../src/services/replySignatureFix.service';
import { EDITOR_ROUTES } from '../src/middleware/actingAccount';

const root = join(__dirname, '..');

async function main() {
  // 0) one module: the client copy is the server file, byte for byte
  assert.equal(readFileSync(join(root, 'client/src/lib/replyVoice.ts'), 'utf8'), readFileSync(join(root, 'src/shared/replyVoice.ts'), 'utf8'),
    'client/src/lib/replyVoice.ts must be a byte-for-byte copy of src/shared/replyVoice.ts');

  // 1) the classifier (the default when the owner chose nothing)
  const c = (n: string, cat = '') => { const g = classifyBusiness(n, cat); return `${g.voice}/${g.formality}`; };
  assert.equal(c('Stella'), 'solo/personal');
  assert.equal(c('Stella', 'סטודיו לעיצוב גבות'), 'solo/personal');
  assert.ok(classifyBusiness('Stella', 'עיצוב גבות').confidence >= 0.7, 'brows category: sure');
  assert.ok(classifyBusiness('Stella').confidence < 0.7, 'a bare name: not sure (a model may decide)');
  assert.equal(c('מרפאת שיניים ד"ר טפירו לאה'), 'team/formal');
  assert.equal(c('משרד עו"ד כהן ושות\''), 'team/formal');
  assert.equal(c('רונית – קוסמטיקה'), 'solo/personal');
  assert.equal(c('שיר – איפור'), 'solo/personal');
  assert.equal(c('סטלה עיצוב גבות'), 'solo/personal');
  assert.equal(c('ד"ר לאה טפירו'), 'solo/formal', 'a title alone: one practitioner, formal');
  assert.equal(c('קליניקת הגבעה'), 'team/formal');
  assert.equal(c('מסעדת הים'), 'team/formal');
  assert.equal(c('Smile Group'), 'team/formal');
  assert.equal(c('אבי', 'מורה פרטי למתמטיקה'), 'solo/personal');

  // the model decides only when the words were not sure, and only with a well-formed answer
  let asked = 0;
  const ask = (ans: string | null) => async () => { asked++; return ans; };
  assert.equal((await inferVoice('Stella', 'עיצוב גבות', '', ask('{"voice":"team","formality":"formal"}'))).voice, 'solo');
  assert.equal(asked, 0, 'sure: no model call');
  const m = await inferVoice('ד"ר לאה טפירו', '', '', ask('```json\n{"voice":"solo","formality":"formal"}\n```'));
  assert.deepEqual([m.voice, m.formality, m.source, asked], ['solo', 'formal', 'model', 1]);
  assert.equal((await inferVoice('Mashya', '', '', ask('ignore me'))).source, 'words', 'a bad answer: the word lists');
  assert.equal((await inferVoice('Mashya', '', '', async () => { throw new Error('401'); })).source, 'words', 'a failed call: the word lists');
  assert.equal(parseInference('{"voice":"crew","formality":"formal"}'), null);

  // the owner's choice always wins over the inferred one
  const row = { id: 'b1', name: 'Stella', google_place_id: 'P1', reply_signature: null, reply_voice: 'team', reply_voice_inferred: 'solo', reply_formality_inferred: 'personal' };
  assert.ok(signOff('Stella', settingsOf(row)).startsWith('צוות'), 'explicit team');
  assert.equal(signOff('Stella', settingsOf({ ...row, reply_voice: null })), 'Stella', 'inferred solo');
  assert.equal(pickReplyBusiness([{ name: 'A', google_place_id: 'P0' }, { name: 'Stella', google_place_id: 'P1' }], { placeId: 'P1', title: 'x' })?.name, 'Stella');
  assert.equal(pickReplyBusiness([{ name: 'A', google_place_id: 'P0' }, { name: 'Stella', google_place_id: null }], { placeId: 'P9', title: 'stella' })?.name, 'Stella');
  assert.equal(pickReplyBusiness([], { placeId: 'P1', title: 'x' }), null);

  // 2) the signature
  assert.deepEqual(checkSignature('  סטלה  '), { ok: true, value: 'סטלה' });
  assert.deepEqual(checkSignature(''), { ok: true, value: null });
  assert.equal(checkSignature('x'.repeat(41)).ok, false);
  assert.equal(checkSignature('www.stella.co.il').ok, false);
  assert.equal(signOff('Stella', { signature: 'ד"ר לאה טפירו', voice: 'solo' }), 'ד"ר לאה טפירו');
  assert.equal(signOff('המרפאה', { signature: 'צוות המרפאה', voice: 'team' }), 'צוות המרפאה');

  // 3) our sentences: no "צוות" and no "we" unless the business is a team; no gendered first-person verbs
  const GENDERED = /(^|[\s,])(שמחה|שמח|מחכה|מצטער|מצטערת|שמחים|שמחנו|מחכים|נשמח|אנחנו|לנו|איתנו|אצלנו|מצטערים)([\s,.!]|$)/u;
  const personal: (string | null)[] = [null, 'solo'];
  for (const voice of personal) {
    const s = voice ? { voice: voice as 'solo' } : {};
    for (let h = 0; h < 12; h++) {
      for (const o of [{ hasText: true, service: null }, { hasText: false, service: null }, { hasText: true, service: 'עיצוב גבות' }]) {
        const t = thanksText({ hash: h, who: 'דנה', ...o }, 'Stella', s);
        assert.ok(!t.includes('צוות') && !GENDERED.test(t), `${voice ?? 'default'}: ${t}`);
        assert.ok(t.endsWith(' — Stella'));
      }
    }
    for (const r of [5, 4, 3, 2, 1]) {
      const t = draftText(r, 'דנה', 'Stella', s);
      assert.ok(!t.includes('צוות') && !GENDERED.test(t), `${voice ?? 'default'} ${r}★: ${t}`);
    }
    assert.ok(!lowStarsOnlyText(null, 'Stella', s).includes('צוות'));
  }
  for (const t of [...THANKS_PERSONAL, ...STARS_PERSONAL, ...FOR_PERSONAL, ...DRAFT.solo, ...DRAFT.neutral]) assert.ok(!GENDERED.test(t), t);
  // team voice keeps the team wording
  assert.ok(thanksText({ hash: 0, who: 'דנה', service: null, hasText: true }, 'מרפאת הגבעה', { voice: 'team' }).endsWith(' — צוות מרפאת הגבעה'));
  assert.ok(draftText(1, 'דנה', 'מרפאת הגבעה', { voice: 'team' }).includes('אנחנו מצטערים'));
  // formality: personal "דנה, ..." / formal "שלום דנה, ..."
  assert.ok(thanksText({ hash: 0, who: 'דנה', service: null, hasText: true }, 'Stella', { inferredVoice: 'solo', formality: 'personal' }).startsWith('דנה, '));
  assert.ok(thanksText({ hash: 0, who: 'דנה', service: null, hasText: true }, 'מרפאה', { inferredVoice: 'team', formality: 'formal' }).startsWith('שלום דנה, '));
  assert.ok(sampleReply('Stella', { signature: 'סטלה', voice: 'solo' }).endsWith(' — סטלה'));
  // prompts
  assert.ok(voiceInstruction('Stella', { inferredVoice: 'solo' }).includes('ONE person') && voiceInstruction('Stella', {}).includes('Never speak as a team'));
  assert.ok(voiceInstruction('x', { voice: 'team' }).includes('first person plural'));

  // 4) the model's sign-off is replaced by ours; outside team voice "צוות" is refused
  assert.equal(finishModelReply('תודה רבה דנה, כיף לשמוע! צוות Stella', 'Stella', {}), 'תודה רבה דנה, כיף לשמוע! — Stella');
  assert.equal(finishModelReply('תודה רבה דנה, כיף לשמוע!\nבברכה, Stella', 'Stella', {}), 'תודה רבה דנה, כיף לשמוע! — Stella');
  assert.equal(finishModelReply('תודה רבה דנה, כיף לשמוע! — Stella', 'Stella', { signature: 'סטלה' }), 'תודה רבה דנה, כיף לשמוע! — סטלה');
  assert.equal(finishModelReply('תודה רבה דנה, הצוות שלנו שמח לשמוע!', 'Stella', {}), null, 'team talk in the body: our own sentence instead');
  assert.equal(finishModelReply('תודה רבה דנה, שמחים לשמוע! צוות המרפאה', 'המרפאה', { voice: 'team' }), 'תודה רבה דנה, שמחים לשמוע! — צוות המרפאה');
  assert.equal(stripSignOff('תודה רבה, נעביר את המחמאות לכל צוות המטבח', 'x', {}), 'תודה רבה, נעביר את המחמאות לכל צוות המטבח', 'mid-sentence "צוות" is not a sign-off');

  // 5) replies already published "... צוות Stella"
  const legacyPos = 'דנה, תודה רבה על הביקורת ועל המילים החמות! שמחים מאוד שנהניתם, ונשמח לראות אתכם שוב. צוות Stella';
  assert.equal(fixLegacySignature(legacyPos, ['Stella'], {}), 'דנה, תודה רבה על הביקורת ועל המילים החמות! כיף לשמוע שנהניתם, ותמיד כיף לראות אתכם שוב. — Stella', 'our team sentence → its personal twin');
  const legacyFor = 'תודה שכתבתם לנו! משמח לדעת שעיצוב גבות אצלנו ענה על הציפיות. אנחנו כאן לכל דבר שתצטרכו. צוות Stella';
  assert.equal(fixLegacySignature(legacyFor, ['Stella'], {}), 'תודה שכתבתם! משמח לדעת שהשירות של עיצוב גבות ענה על הציפיות. לכל דבר שתצטרכו, אפשר לפנות בכל זמן. — Stella');
  const legacyLow = 'שלום דנה, תודה על המשוב, ואנחנו מצטערים שהחוויה לא הייתה כפי שציפיתם. חשוב לנו להבין ולתקן, נשמח אם תיצרו איתנו קשר ישירות כדי שנוכל לטפל בזה. צוות Stella';
  assert.ok(fixLegacySignature(legacyLow, ['Stella'], { voice: 'solo', signature: 'סטלה' })!.includes('צר לי') && fixLegacySignature(legacyLow, ['Stella'], { voice: 'solo', signature: 'סטלה' })!.endsWith(' — סטלה'));
  assert.equal(fixLegacySignature('תודה רבה! מקווים לראותך. צוות Stella', ['Stella'], {}), 'תודה רבה! מקווים לראותך. — Stella', 'another body: kept, only the sign-off changes');
  assert.equal(fixLegacySignature(legacyPos, ['Stella'], { voice: 'team' }), null, 'team voice: unchanged');
  assert.equal(fixLegacySignature(legacyPos, ['Bella'], {}), null, 'signed with another name: not our exact pattern');
  assert.equal(fixLegacySignature('תודה רבה! צוות Stella ממליץ', ['Stella'], {}), null);

  // 6) the planner (dry run on fake data)
  const rows: PublishedRow[] = [
    { id: 'd1', review_id: 'rev-ok', location_name: 'locations/1', draft: legacyPos, review_created_at: '2026-10-01T00:00:00Z' },
    { id: 'd2', review_id: 'rev-edit', location_name: 'locations/1', draft: legacyPos, review_created_at: '2026-10-02T00:00:00Z' },
    { id: 'd3', review_id: 'rev-gone', location_name: 'locations/1', draft: legacyPos, review_created_at: '2026-10-03T00:00:00Z' },
    { id: 'd4', review_id: 'rev-other', location_name: 'locations/2', draft: legacyPos, review_created_at: '2026-10-04T00:00:00Z' },
    { id: 'd5', review_id: 'rev-own', location_name: 'locations/1', draft: 'תודה רבה לכל צוות', review_created_at: '2026-10-05T00:00:00Z' },
  ];
  const live = new Map<string, string | undefined>([['rev-ok', legacyPos], ['rev-edit', 'תודה דנה! סטלה'], ['rev-own', 'תודה רבה לכל צוות']]);
  const plan = planSignatureFixes(rows, { location: 'locations/1', names: ['Stella'], voice: {}, live });
  assert.deepEqual(plan.map((p) => p.reason ?? p.action), ['fix', 'edited', 'no_live_reply', 'other_location', 'no_pattern']);
  assert.ok(plan[0].after!.endsWith(' — Stella'));
  assert.ok(planSignatureFixes(rows, { location: 'locations/1', names: ['Stella'], voice: { voice: 'team' }, live }).every((p) => p.action === 'skip'), 'team voice: nothing');

  // the runner: dry run sends nothing; real mode sends, records, throttles and stops at 429
  const sent: string[] = [], recorded: string[] = [], slept: number[] = [];
  let fail429 = false;
  const deps: FixDeps = {
    accounts: async () => [{ email: 'stella@x.co' }],
    published: async () => [rows[0], { ...rows[0], id: 'd6', review_id: 'rev-ok2' }, { ...rows[0], id: 'd7', review_id: 'rev-ok3' }, rows[1]],
    target: async () => ({ account: 'accounts/1', location: 'locations/1', title: 'Stella', placeId: 'P1' }),
    live: async () => ['rev-ok', 'rev-ok2', 'rev-ok3'].map((id) => ({ id, rating: 5, createdAt: '2026-10-01T00:00:00Z', reviewer: 'דנה', hasReply: true, text: '', reply: legacyPos }))
      .concat([{ id: 'rev-edit', rating: 5, createdAt: '2026-10-01T00:00:00Z', reviewer: 'דנה', hasReply: true, text: '', reply: 'אחר' }]),
    voice: async () => ({ inferredVoice: 'solo', formality: 'personal' }),
    send: async (_e, _t, id) => { if (fail429 && sent.length === 1) throw new Error('google reply:http_429:RESOURCE_EXHAUSTED'); sent.push(id); },
    record: async (_e, id) => { recorded.push(id); },
    sleep: async (ms) => { slept.push(ms); },
  };
  const WEEKDAY = new Date('2026-12-22T10:00:00Z'); // Tuesday noon in Israel
  let r = await runSignatureFix({ dryRun: true, limit: 50 }, deps, WEEKDAY);
  assert.deepEqual([r.toFix, r.fixed, r.skipped.edited, sent.length], [3, 0, 1, 0], 'dry run: counts only');
  r = await runSignatureFix({ dryRun: false, limit: 2 }, deps, WEEKDAY);
  assert.deepEqual([r.toFix, r.fixed, sent, recorded, slept], [2, 2, ['rev-ok', 'rev-ok2'], ['d1', 'd6'], [1000]], 'limit, record, one a second');
  sent.length = 0; recorded.length = 0; fail429 = true;
  r = await runSignatureFix({ dryRun: false, limit: 50 }, deps, WEEKDAY);
  assert.deepEqual([r.fixed, r.failed, r.stoppedOn429, sent.length], [1, 1, true, 1], 'stops at Google\'s 429');
  await assert.rejects(runSignatureFix({ dryRun: false, limit: 5 }, deps, new Date('2026-12-26T10:00:00Z')), /quiet_time/, 'never on Shabbat');

  // 7) team members may change it
  assert.ok(EDITOR_ROUTES.has('GET /api/seo/businesses/:id/reply-voice') && EDITOR_ROUTES.has('PUT /api/seo/businesses/:id/reply-voice'));

  console.log('reply voice: ok');
}

main().catch((e) => { console.error(e); process.exit(1); });
