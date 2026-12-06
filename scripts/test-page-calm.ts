// README part 163: the landing page says less, better. The rules that decide what folds and the "where" line.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LIST_CAP, LIST_SHOWN, isFolded, placeLine } from '../client/src/lib/pageCalm';
import { PAGE_STRINGS } from '../client/src/i18n/pageStrings';

// lists: up to LIST_CAP items are shown whole; a longer list shows LIST_SHOWN and folds the rest
assert.equal(LIST_CAP, 6);
assert.equal(LIST_SHOWN, 5);
for (let n = 0; n <= LIST_CAP; n++) for (let i = 0; i < n; i++) assert.equal(isFolded(n, i, false, false), false, `${n} items: all shown`);
assert.equal(isFolded(8, 4, false, false), false, 'the 5th of 8 is shown');
assert.equal(isFolded(8, 5, false, false), true, 'the 6th of 8 is folded');
assert.equal(isFolded(8, 7, true, false), false, 'expanded: all shown');
assert.equal(isFolded(8, 7, false, true), false, 'the owner in edit mode sees every item');

// where: the town of the address, unless the opening already says it
assert.equal(placeLine('רחוב בלפור 42, בת ים', '', 'מספרת גברים בבת ים'), '', 'the line under the headline already says it');
assert.equal(placeLine('הרצל 100, רחובות', '', 'מרפאת שיניים משפחתית ברחובות'), '', '"ברחובות" says "רחובות"');
assert.equal(placeLine('הרצל 5, נתניה', '', 'אינסטלטור זמין באזור השרון'), 'נתניה');
assert.equal(placeLine('הרצל 5, נתניה, ישראל', '', 'x'), 'נתניה', 'the country is not the place');
assert.equal(placeLine('Herzl 5, Netanya 4200000, Israel', '', 'x'), 'Netanya', 'a postal code is not the place');
assert.equal(placeLine('', 'חולון, בת ים, ראשון לציון, תל אביב', 'x'), 'חולון, בת ים, ראשון לציון', 'areas served win, three at most');
assert.equal(placeLine('', '', 'x'), '', 'nothing known: no line');
assert.equal(placeLine('גבעתיים', '', 'x'), 'גבעתיים', 'an address that is only a town');
assert.equal(placeLine('', 'אזור המרכז, השרון והשפלה ועוד הרבה מקומות שאנחנו מגיעים אליהם', 'x'), '', 'too long for one quiet line');

// the "show more" words exist in every page language, and Hebrew says "הצג עוד"
for (const [l, s] of Object.entries(PAGE_STRINGS)) {
  assert.ok(s && s.showMore(3).includes('3') && s.showLess.length > 0, `${l}: show more / less`);
}
assert.equal(PAGE_STRINGS.he!.showMore(3), 'הצג עוד 3');

// the opening: no rotating sticker and no moving strip of services; the per-row number is gone
const v3 = fs.readFileSync('client/src/pages/landingV3/LandingV3.tsx', 'utf8');
assert.doesNotMatch(v3, /className="sticker"/, 'no sticker on the opening');
assert.doesNotMatch(v3, /className="marqw"/, 'no moving strip of services');
assert.doesNotMatch(v3, /<span className="n">/, 'no running number per service row');
assert.match(v3, /has-fab/, 'the header hides its button on a phone only when the floating button exists');

console.log('page calm: ok');
