// Run: npx tsx scripts/test-fallthrough-email-prefs.ts
// README part 175 (GX-02): one switch per kind of email; the link in an email turns off only its kind.
process.env.NEXT_PUBLIC_SUPABASE_URL ??= 'http://localhost:1';
process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'fake';
import assert from 'node:assert/strict';
import { supabase } from '../src/config/supabase';
import {
  EMAIL_TYPES, defaultPrefs, prefsFooter, prefsFromRow, sendOnce, signTypeUnsub, typeUnsubUrl, verifyTypeUnsub, wanting,
} from '../src/services/emailPrefs';
import { getEmailPrefs, putEmailPrefs, unsubscribeTypeApply, unsubscribeTypePage } from '../src/controllers/emailPrefs.controller';
import { signUnsub } from '../src/services/digest.service';

process.env.DIGEST_SECRET = 'test-secret-175';

type Row = Record<string, any>;
const db: { prefs: Row[]; missingCols: boolean } = { prefs: [], missingCols: false };
const upserts: Row[] = [];
(supabase as any).from = (table: string) => {
  assert.equal(table, 'seo_email_prefs');
  let cols = '';
  const q: any = {
    select: (c: string) => { cols = c; return q; },
    in: async (_k: string, emails: string[]) => {
      if (db.missingCols && /review_waiting/.test(cols)) return { data: null, error: { message: 'column seo_email_prefs.review_waiting does not exist', code: '42703' } };
      return { data: db.prefs.filter((r) => emails.includes(r.email)), error: null };
    },
    upsert: async (r: Row) => {
      if (db.missingCols && 'review_waiting' in r) return { error: { message: 'column "review_waiting" of relation "seo_email_prefs" does not exist', code: 'PGRST204' } };
      upserts.push(r);
      const i = db.prefs.findIndex((x) => x.email === r.email);
      if (i >= 0) db.prefs[i] = { ...db.prefs[i], ...r }; else db.prefs.push({ ...r });
      return { error: null };
    },
  };
  return q;
};
const res = () => {
  const r: any = { code: 200, body: undefined, headers: {} };
  r.status = (c: number) => { r.code = c; return r; };
  r.send = (b: string) => { r.body = b; return r; };
  r.json = (b: unknown) => { r.body = b; return r; };
  r.setHeader = (k: string, v: string) => { r.headers[k] = v; };
  return r;
};

(async () => {
  // 1. defaults on; the old single switch still means "no alerts" for a switch never chosen (NULL after 065)
  assert.ok(EMAIL_TYPES.every((t) => defaultPrefs()[t]));
  const legacy = prefsFromRow({ email: 'a@x.co', monthly_digest: false, review_waiting: null, draft_reminders: true });
  assert.equal(legacy.review_waiting, false, 'someone who clicked the old link keeps getting no alerts');
  assert.equal(legacy.gbp_disconnected, false);
  assert.equal(legacy.drafts_expiring, true, 'the deletion warning never followed the old switch');
  assert.equal(prefsFromRow({ email: 'a@x.co', monthly_digest: false, review_waiting: true }).review_waiting, true, 'an explicit choice wins');

  // 2. tokens are scoped to their kind (and to this feature)
  const tok = signTypeUnsub('a@x.co', 'review_waiting');
  assert.equal(verifyTypeUnsub(tok, 'review_waiting'), 'a@x.co');
  assert.equal(verifyTypeUnsub(tok, 'monthly_digest'), null, 'a review-email link cannot stop the summary');
  assert.equal(verifyTypeUnsub(signUnsub('a@x.co'), 'monthly_digest'), null, 'an old digest token is not a type token');
  assert.equal(verifyTypeUnsub(tok, 'nope'), null);
  assert.equal(typeUnsubUrl('a@x.co', 'review_waiting', ''), null, 'no secret, no link');
  assert.match(typeUnsubUrl('a@x.co', 'setup_reminder')!, /\/api\/me\/email-prefs\/unsubscribe\?type=setup_reminder&t=/);

  // 3. footer: stop THIS kind, and choose the others (actions.md section 6)
  const f = prefsFooter('סיבה.', 'https://u');
  assert.ok(f.html.includes('הפסקת המיילים האלה') && f.html.includes('בחירת המיילים שתקבלו') && f.text.includes('https://u'));
  assert.ok(!prefsFooter('סיבה.', null).html.includes('הפסקת המיילים האלה'));

  // 4. the unsubscribe page: GET changes nothing; POST turns off only that kind; "all" turns off every kind
  let r = res(); unsubscribeTypePage({ query: { type: 'review_waiting', t: tok } } as any, r);
  assert.equal(r.code, 200); assert.ok(r.body.includes('הפסקת המיילים האלה') && r.body.includes('הפסקת כל המיילים'));
  assert.ok(r.body.includes('העבודה על העסק שלכם ממשיכה'), 'says the work goes on');
  assert.equal(upserts.length, 0, 'opening the link changes nothing (mail scanners open links)');
  r = res(); unsubscribeTypePage({ query: { type: 'review_waiting', t: 'garbage' } } as any, r); assert.equal(r.code, 400);

  r = res(); await unsubscribeTypeApply({ query: { type: 'review_waiting', t: tok }, body: {} } as any, r);
  assert.equal(r.code, 200);
  const saved = db.prefs.find((x) => x.email === 'a@x.co')!;
  assert.equal(saved.review_waiting, false);
  assert.equal(saved.monthly_digest, true, 'the summary is untouched');
  assert.equal(saved.gbp_disconnected, true, 'every switch is written, so none follows another later');
  assert.deepEqual(await wanting(['a@x.co', 'b@x.co'], 'review_waiting'), ['b@x.co']);
  assert.deepEqual(await wanting(['a@x.co', 'b@x.co'], 'monthly_digest'), ['a@x.co', 'b@x.co']);

  r = res(); await unsubscribeTypeApply({ query: { type: 'review_waiting', t: tok }, body: { all: '1' } } as any, r);
  assert.ok(EMAIL_TYPES.every((t) => db.prefs.find((x) => x.email === 'a@x.co')![t] === false), '"all emails" turns every kind off');

  // 5. the dashboard switches
  r = res(); await getEmailPrefs({ authEmail: 'b@x.co' } as any, r);
  assert.equal(r.body.items.length, EMAIL_TYPES.length);
  assert.ok(r.body.items.every((i: any) => typeof i.label === 'string' && i.on === true && typeof i.available === 'boolean'));
  r = res(); await putEmailPrefs({ authEmail: 'b@x.co', body: { monthly_digest: false } } as any, r);
  assert.equal(r.body.prefs.monthly_digest, false); assert.equal(r.body.prefs.review_waiting, true, 'turning the summary off keeps the alerts');
  r = res(); await putEmailPrefs({ authEmail: 'b@x.co', body: { all: true } } as any, r);
  assert.ok(EMAIL_TYPES.every((t) => r.body.prefs[t] === true));
  r = res(); await putEmailPrefs({ authEmail: 'b@x.co', body: { hacker: true } } as any, r); assert.equal(r.code, 400);
  r = res(); await putEmailPrefs({ authEmail: 'b@x.co', body: { review_waiting: 'no' } } as any, r); assert.equal(r.code, 400);
  r = res(); await putEmailPrefs({ body: {} } as any, r); assert.equal(r.code, 401);

  // 6. before migration 065: reading falls back, saving says "soon", the link still works through the old switch
  db.missingCols = true; db.prefs = [{ email: 'c@x.co', monthly_digest: false }];
  assert.deepEqual(await wanting(['c@x.co', 'd@x.co'], 'gbp_disconnected'), ['d@x.co'], 'old opt-out still honoured');
  r = res(); await putEmailPrefs({ authEmail: 'd@x.co', body: { review_waiting: false } } as any, r);
  assert.equal(r.code, 503); assert.equal(r.body.code, 'not_migrated');
  const before = upserts.length;
  r = res(); await unsubscribeTypeApply({ query: { type: 'monthly_digest', t: signTypeUnsub('d@x.co', 'monthly_digest') }, body: {} } as any, r);
  assert.equal(r.code, 200); assert.equal(upserts.length, before + 1); assert.equal(upserts[upserts.length - 1].monthly_digest, false);

  // 7. sendOnce: claimed once, a failed send releases the claim
  const claims = new Set<string>();
  const c = { claim: async (e: string, k: string) => (claims.has(e + k) ? false : (claims.add(e + k), true)), release: async (e: string, k: string) => { claims.delete(e + k); } };
  assert.equal(await sendOnce('a@x.co', 'k1', async () => { throw new Error('down'); }, c), 'failed');
  assert.equal(await sendOnce('a@x.co', 'k1', async () => undefined, c), 'sent');
  assert.equal(await sendOnce('a@x.co', 'k1', async () => undefined, c), 'already');

  console.log('fallthrough email prefs checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
