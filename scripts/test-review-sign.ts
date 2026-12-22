// Run: npx tsx scripts/test-review-sign.ts
// The printable review sign (README part 167): texts, link and logo helpers.
import assert from 'node:assert/strict';
import { CARDS_PER_SHEET, SIGN, displayUrl, nameSizePt, pickLogo, signFooter, signPath } from '../client/src/lib/reviewSign';
import { reviewUrl } from '../client/src/lib/reviewRequestMsg';
import { GATING_RE, INCENTIVE_RE } from '../client/src/lib/reviewTemplate';

// Google's review policy: no incentive and no "only if happy" gating, on every text of the sign.
const all = Object.values(SIGN).join(' ');
// The same two checks the owner's own review message passes (README part 172).
assert.ok(!INCENTIVE_RE.test(all), 'no incentive wording');
assert.ok(!GATING_RE.test(all), 'no gating or star-asking wording');
assert.ok(SIGN.lead.includes('סרקו'), 'plural address');

assert.equal(signFooter('  קפה נעמי '), 'בתודה, קפה נעמי');
assert.equal(signPath('a b/1'), '/dashboard/review-sign?b=a%20b%2F1');
assert.equal(CARDS_PER_SHEET, 4);

const link = reviewUrl('ChIJ123');
assert.equal(displayUrl(link), 'search.google.com/local/writereview?placeid=ChIJ123');
assert.equal(displayUrl('http://g.page/x/'), 'g.page/x');

assert.ok(nameSizePt('קפה נעמי', 'counter') > nameSizePt('מרכז השיפוצים והאינסטלציה של אבי כהן ובניו', 'counter'), 'long names get smaller');
assert.ok(nameSizePt('קפה נעמי', 'cards') < nameSizePt('קפה נעמי', 'counter'), 'cards are smaller');

const L = 'https://cdn.example/logo.png';
assert.equal(pickLogo([], 'קפה נעמי'), null);
assert.equal(pickLogo([{ business_name: 'קפה נעמי', logo_url: null }], 'קפה נעמי'), null);
assert.equal(pickLogo([{ business_name: 'מספרה', logo_url: 'https://x/a.png' }, { business_name: 'קפה "נעמי"', logo_url: L }], 'קפה נעמי'), L, 'same business by name');
assert.equal(pickLogo([{ business_name: 'Naomi Cafe', logo_url: L }], 'קפה נעמי'), L, 'one business with a logo: that one');
assert.equal(pickLogo([{ business_name: 'א', logo_url: L }, { business_name: 'ב', logo_url: 'https://x/b.png' }], 'קפה נעמי'), null, 'two other businesses: no guess');
assert.equal(pickLogo([{ business_name: 'קפה נעמי', logo_url: 'javascript:alert(1)' }], 'קפה נעמי'), null, 'only http(s) logos');
assert.equal(pickLogo([{ business_name: 'קפה נעמי', logo_url: L, status: 'frozen' }], 'קפה נעמי'), null, 'a frozen page is skipped');

console.log('review sign checks passed');
