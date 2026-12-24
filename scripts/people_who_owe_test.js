/* Checks for People Who Owe helpers. Run: node scripts/people_who_owe_test.js */
const P = require('../people-who-owe.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

eq('key uses pwo prefix', P.key('abc123'), 'pwo:abc123');
eq('like pattern stays on owe keys', P.likePattern(), 'pwo:%');
ok('owe key is a post key', P.isPostKey('pwo:abc123'));
ok('dispatch key is not an owe key', !P.isPostKey('dsp:abc123'));
ok('customer key is not an owe key', !P.isPostKey('dsp:cust:c1'));
eq('id from owe key', P.idFromKey('pwo:abc123'), 'abc123');

const rec = P.blankPost('owe1', '  Alex Park\n2 boxes\n$40\nDelivered / Owes  ', {
  created_at: '2026-12-24T18:00:00.000Z',
  dispatch_id: 'dsp1',
});
eq('build trims the post text', rec.text, 'Alex Park\n2 boxes\n$40\nDelivered / Owes');
eq('build keeps dispatch_id', rec.dispatch_id, 'dsp1');
const parsed = P.parse(P.serialize(rec), 'owe1');
eq('round trip keeps text', parsed.text, rec.text);
eq('round trip keeps dispatch_id', parsed.dispatch_id, 'dsp1');
eq('empty text is rejected', P.parse({ id: 'x', text: '   ' }, 'x'), null);

const rows = P.indexRows([
  { key: 'dsp:keep', value: '{"id":"keep"}' },
  { key: 'pwo:old', value: JSON.stringify({ id: 'old', text: 'Sam Rivera\n$10', created_at: '2026-12-23T12:00:00.000Z', updated_at: '2026-12-23T12:00:00.000Z' }) },
  { key: 'pwo:new', value: JSON.stringify({ id: 'new', text: 'Alex Park\n$40', created_at: '2026-12-24T18:00:00.000Z', updated_at: '2026-12-24T18:00:00.000Z', dispatch_id: 'dsp1' }) },
]);
eq('index ignores dispatch keys', rows.length, 2);
eq('newest post is first', rows[0].id, 'new');
eq('find by dispatch_id', P.findByDispatchId(rows, 'dsp1').id, 'new');
eq('missing dispatch_id is empty', P.findByDispatchId(rows, 'nope'), null);
eq('search matches a name', P.filterPosts(rows, 'alex').map(p => p.id).join(','), 'new');
eq('blank search keeps every post', P.filterPosts(rows, '').length, 2);

ok('phone-only line is detected', P.isPhoneOnlyLine('306-555-0142'));
ok('product line is not a phone', !P.isPhoneOnlyLine('2 boxes'));

const formatted = P.formatFromDispatch({
  id: 'dsp1',
  text: 'Alex Park\n306-555-0142\n2 boxes\n1 pack\n$40\nWill pay Dec 26',
  completed_at: '2026-12-24T18:00:00.000Z',
  outcome: 'Delivered / Owes',
}, [], '2026-12-24T18:00:00.000Z');
ok('auto-add keeps the customer name', formatted.indexOf('Alex Park') === 0);
ok('auto-add keeps product lines', /2 boxes/.test(formatted) && /1 pack/.test(formatted));
ok('auto-add keeps the dollar amount and note', /\$40/.test(formatted) && /Will pay Dec 26/.test(formatted));
ok('auto-add writes Delivered / Owes', /Delivered \/ Owes/.test(formatted));
ok('auto-add drops a raw phone line', !/306-555-0142/.test(formatted));
ok('auto-add includes a date', /Dec 2[34], 2026/.test(formatted));

const built = P.buildFromDispatch({
  id: 'dsp9',
  text: 'Jordan Lee\n3 cartons\n$25',
  completed_at: '2026-12-24T19:00:00.000Z',
  outcome: 'Delivered / Owes',
}, []);
eq('auto-add record links dispatch_id', built.dispatch_id, 'dsp9');
ok('auto-add record stores formatted text', /Jordan Lee/.test(built.text) && /Delivered \/ Owes/.test(built.text));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
