// Run: npx tsx scripts/test-review-template.ts
// The owner's own review-request wording (README part 172): rules, rendering, where it is used, storage.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_TEMPLATE, GATING_RE, INCENTIVE_RE, MAX_TEMPLATE_LEN, TOKEN_LINK, checkTemplate, cleanTemplate, renderTemplate,
} from '../src/shared/reviewTemplate';
import { messageFor, openMessageFor, requestText, requestTextOpen, reviewUrl } from '../client/src/lib/reviewRequestMsg';
import { supabase } from '../src/config/supabase';
import { ReviewMessageError, getReviewMessage, setReviewMessage } from '../src/services/businessServices.service';

const root = join(__dirname, '..');

// 0) one set of rules: the client copy is the server file, byte for byte
assert.equal(readFileSync(join(root, 'client/src/lib/reviewTemplate.ts'), 'utf8'), readFileSync(join(root, 'src/shared/reviewTemplate.ts'), 'utf8'), 'client/src/lib/reviewTemplate.ts must be a byte-for-byte copy of src/shared/reviewTemplate.ts');

// 1) the default passes and, rendered, is exactly our current first request
const link = reviewUrl('ChIJabc');
const d = checkTemplate(DEFAULT_TEMPLATE);
assert.ok(d.ok && !d.appendedLink);
assert.equal(renderTemplate(DEFAULT_TEMPLATE, { link, business: 'קפה נעמי', customer: 'דנה' }), requestText('first', 'דנה', 'קפה נעמי', link));
assert.equal(renderTemplate(DEFAULT_TEMPLATE, { link, business: 'קפה נעמי', customer: null }), 'היי, תודה שבחרת בקפה נעמי! נשמח מאוד אם תכתבו לנו ביקורת קצרה בגוגל, זה לוקח דקה: ' + link, 'no name: the token goes with its space');

// 2) the link: required, or appended and said so
let c = checkTemplate('שלום! נשמח לשמוע מה חשבתם עלינו בגוגל');
assert.ok(c.ok && c.appendedLink && c.text.endsWith(` ${TOKEN_LINK}`));
c = checkTemplate(`נשמח לביקורת: ${TOKEN_LINK} תודה!`);
assert.ok(c.ok && !c.appendedLink);

// 3) refused: empty, too long, other links, unknown tokens, incentives, gating
const code = (t: unknown) => { const r = checkTemplate(t); return r.ok ? 'ok' : r.code; };
assert.equal(code(''), 'empty'); assert.equal(code('   \n '), 'empty'); assert.equal(code(42), 'empty');
assert.equal(code('א'.repeat(MAX_TEMPLATE_LEN + 1)), 'too_long');
assert.equal(code('א'.repeat(MAX_TEMPLATE_LEN - TOKEN_LINK.length - 1)), 'ok', 'the appended link fits exactly');
assert.equal(code('א'.repeat(MAX_TEMPLATE_LEN - TOKEN_LINK.length)), 'too_long', 'the appended link counts');
for (const u of ['ראו https://evil.example {קישור}', 'www.mysite.co.il {קישור}', 'כתבו ב-mysite.com', 'wa.me/972500000000 {קישור}', 'bit.ly/abc']) assert.equal(code(u), 'url', u);
assert.equal(code('היי {שם} {קישור}'), 'bad_token'); assert.equal(code('היי {קישור'), 'bad_token'); assert.equal(code('{{קישור}}'), 'bad_token');
for (const t of ['כל מי שכותב ביקורת מקבל 10% הנחה {קישור}', 'נכנסים להגרלה! {קישור}', 'מתנה קטנה בתמורה לביקורת', 'free coupon for a review', 'קופון לביקור הבא']) assert.equal(code(t), 'incentive', t);
for (const t of ['רק אם הייתם מרוצים, נשמח לביקורת {קישור}', 'נשמח ל-5 כוכבים {קישור}', 'נשמח לחמישה כוכבים', 'אם אהבתם, כתבו לנו {קישור}', '⭐⭐⭐⭐⭐ {קישור}']) assert.equal(code(t), 'gating', t);
assert.ok(INCENTIVE_RE.test('הנחה') && GATING_RE.test('רק אם'));

// 4) cleaning: control and direction characters go, line breaks stay (one empty line at most)
assert.equal(cleanTemplate('  שלום\u202e  עולם \r\n\r\n\r\n\r\nתודה  '), 'שלום עולם\n\nתודה');

// 5) rendering never re-reads what it put in (a "$&" in a name or a token in the business name stays literal)
assert.equal(renderTemplate('{שם הלקוח} {שם העסק} {קישור}', { link: 'L', business: 'עסק $& {קישור}', customer: 'דנה $1' }), 'דנה $1 עסק $& {קישור} L');

// 6) where it is used: our texts when nothing is saved, the owner's otherwise; the reminder stays ours
const mine = 'שלום {שם הלקוח}! כאן {שם העסק}. נשמח לשמוע מה חשבת: {קישור}';
assert.equal(messageFor(null, 'first', 'דנה', 'קפה', link, 'קפה הפוך'), requestText('first', 'דנה', 'קפה', link, 'קפה הפוך'));
assert.equal(messageFor(mine, 'first', 'דנה', 'קפה', link, 'קפה הפוך'), `שלום דנה! כאן קפה. נשמח לשמוע מה חשבת: ${link}`);
assert.equal(messageFor(mine, 'followup', 'דנה', 'קפה', link), requestText('followup', 'דנה', 'קפה', link));
assert.equal(openMessageFor(null, 'קפה', link), requestTextOpen('קפה', link));
assert.equal(openMessageFor(mine, 'קפה', link), `שלום! כאן קפה. נשמח לשמוע מה חשבת: ${link}`);

// 7) every place that sends or copies the message goes through these helpers
const src = (p: string) => readFileSync(join(root, p), 'utf8');
assert.ok(src('client/src/dashboard/v3/autopilot/ReviewKit.tsx').includes('openMessageFor(msg.message'), 'the kit (WhatsApp + copy)');
assert.ok(src('client/src/components/ReviewRequestsCard.tsx').includes('messageFor(msg.message'), 'the personal request');
assert.ok(src('client/src/components/ReviewsCard.tsx').includes('openMessageFor(msg.message'), 'the v2 WhatsApp share');
assert.ok(!/requestText(Open)?\(/.test(src('client/src/components/ReviewsCard.tsx') + src('client/src/dashboard/v3/autopilot/ReviewKit.tsx')), 'no direct use of the fixed texts left');

// 8) storage: owner-scoped, checked again on the server, null clears, before migration 063 = default / 503
type Res = { data: unknown; error: { message: string; code?: string } | null };
let owned = true; let stored: unknown = null; let missingColumn = false; const writes: Record<string, unknown>[] = [];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(supabase as any).from = (t: string) => {
  const q: any = {
    select: () => q, eq: () => q,
    maybeSingle: async (): Promise<Res> => {
      if (t === 'seo_businesses') return { data: owned ? { id: 'b' } : null, error: null };
      if (missingColumn) return { data: null, error: { message: 'column seo_business_services.review_message does not exist', code: '42703' } };
      return { data: stored === undefined ? null : { review_message: stored }, error: null };
    },
    upsert: async (row: Record<string, unknown>): Promise<Res> => {
      if (missingColumn) return { data: null, error: { message: "Could not find the 'review_message' column in the schema cache", code: 'PGRST204' } };
      writes.push(row); stored = row.review_message; return { data: null, error: null };
    },
  };
  return q;
};
const B = '00000000-0000-4000-8000-000000000001';
(async () => {
  assert.equal(await getReviewMessage('a@x.co', B), null, 'nothing saved = default');
  let r = await setReviewMessage('a@x.co', B, 'נשמח לביקורת קצרה');
  assert.deepEqual(r, { message: `נשמח לביקורת קצרה ${TOKEN_LINK}`, appendedLink: true });
  assert.equal(writes.at(-1)!.business_id, B); assert.ok(!('services' in writes.at(-1)!), 'saving the text never touches the services list');
  assert.equal(await getReviewMessage('a@x.co', B), `נשמח לביקורת קצרה ${TOKEN_LINK}`);
  await assert.rejects(setReviewMessage('a@x.co', B, 'מקבלים הנחה {קישור}'), (e: unknown) => e instanceof ReviewMessageError && e.code === 'invalid' && e.hebrew.includes('בתמורה'));
  r = await setReviewMessage('a@x.co', B, null);
  assert.deepEqual(r, { message: null, appendedLink: false }); assert.equal(stored, null, '"חזרה לנוסח המקורי" clears it');
  await setReviewMessage('a@x.co', B, '');
  assert.equal(stored, null);
  stored = 'קבלו מתנה {קישור}';
  assert.equal(await getReviewMessage('a@x.co', B), null, 'a stored text that breaks the rules is not used');
  owned = false;
  await assert.rejects(getReviewMessage('a@x.co', B), (e: unknown) => e instanceof ReviewMessageError && e.code === 'not_found');
  await assert.rejects(setReviewMessage('a@x.co', B, 'שלום {קישור}'), (e: unknown) => e instanceof ReviewMessageError && e.code === 'not_found');
  owned = true; missingColumn = true;
  assert.equal(await getReviewMessage('a@x.co', B), null, 'before migration 063: the default');
  await assert.rejects(setReviewMessage('a@x.co', B, 'שלום {קישור}'), (e: unknown) => e instanceof ReviewMessageError && e.code === 'not_migrated');

  // 9) the migration: idempotent, RLS enabled and forced
  const sql = src('migrations/063_review_message.sql');
  assert.ok(/ADD COLUMN IF NOT EXISTS review_message TEXT/.test(sql) && /DROP CONSTRAINT IF EXISTS/.test(sql));
  assert.ok(/ENABLE ROW LEVEL SECURITY/.test(sql) && /FORCE ROW LEVEL SECURITY/.test(sql));
  console.log('review template checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
