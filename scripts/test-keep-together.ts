// Hebrew heading breaks (fix 01.12): "בת ים" and short words never split across lines.
import assert from 'node:assert/strict';
import { groupWords, keepTogether } from '../client/src/lib/keepTogether';
const NB = ' ';
assert.deepEqual(groupWords('מאפייה ביתית בבת ים'), ['מאפייה', 'ביתית', `בבת${NB}ים`]);
assert.deepEqual(groupWords('בת ים'), [`בת${NB}ים`]);
assert.deepEqual(groupWords('ייעוץ משפטי בתל אביב יפו'), ['ייעוץ', 'משפטי', `בתל${NB}אביב${NB}יפו`]);
assert.deepEqual(groupWords('הכי טעים של העיר'), ['הכי', 'טעים', `של${NB}העיר`]);
assert.deepEqual(groupWords('מספרה ברמת גן, ליד הקניון'), ['מספרה', `ברמת${NB}גן,`, 'ליד', 'הקניון']);
assert.deepEqual(groupWords('  '), []);
assert.equal(keepTogether('אינסטלטור בראשון לציון'), `אינסטלטור בראשון${NB}לציון`);
assert.equal(keepTogether('Studio Noa'), 'Studio Noa');
console.log('keep-together: ok');
