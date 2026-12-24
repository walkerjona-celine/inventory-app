/* Checks for People Who Owe helpers. Run: node scripts/people_who_owe_test.js */
const P = require('../people-who-owe.js');
const C = require('../dispatch-contacts.js');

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
ok('new posts omit sort_order until a custom order exists', rec.sort_order == null);
const parsed = P.parse(P.serialize(rec), 'owe1');
eq('round trip keeps text', parsed.text, rec.text);
eq('round trip keeps dispatch_id', parsed.dispatch_id, 'dsp1');
eq('empty text is rejected', P.parse({ id: 'x', text: '   ' }, 'x'), null);

const legacy = P.parse(JSON.stringify({
  id: 'legacy1',
  text: 'Sam Rivera\n$10',
  created_at: '2026-12-23T12:00:00.000Z',
  updated_at: '2026-12-23T12:00:00.000Z',
}), 'legacy1');
eq('legacy rows without sort_order still load', legacy.id, 'legacy1');
eq('legacy rows keep their text', legacy.text, 'Sam Rivera\n$10');
ok('legacy parse does not invent sort_order', legacy.sort_order == null);
ok('legacy serialize stays free of sort_order', P.serialize(legacy).indexOf('sort_order') < 0);

const rows = P.indexRows([
  { key: 'dsp:keep', value: '{"id":"keep"}' },
  { key: 'pwo:old', value: JSON.stringify({ id: 'old', text: 'Sam Rivera\n$10', created_at: '2026-12-23T12:00:00.000Z', updated_at: '2026-12-23T12:00:00.000Z' }) },
  { key: 'pwo:new', value: JSON.stringify({ id: 'new', text: 'Alex Park\n$40', created_at: '2026-12-24T18:00:00.000Z', updated_at: '2026-12-24T18:00:00.000Z', dispatch_id: 'dsp1' }) },
]);
eq('index ignores dispatch keys', rows.length, 2);
eq('oldest post is first', rows[0].id, 'old');
eq('newest post is last', rows[1].id, 'new');
eq('find by dispatch_id', P.findByDispatchId(rows, 'dsp1').id, 'new');
eq('missing dispatch_id is empty', P.findByDispatchId(rows, 'nope'), null);
eq('search matches a name', P.filterPosts(rows, 'alex').map(p => p.id).join(','), 'new');
eq('blank search keeps every post', P.filterPosts(rows, '').length, 2);

const movedUp = P.movePost(rows, 'new', 'up');
eq('move up puts the newer post first', movedUp.map(p => p.id).join(','), 'new,old');
eq('move up writes sort_order 0 on the moved post', movedUp[0].sort_order, 0);
eq('move up writes sort_order 1 on the other post', movedUp[1].sort_order, 1);
const movedDown = P.movePost(movedUp, 'new', 'down');
eq('move down restores oldest-first after one swap', movedDown.map(p => p.id).join(','), 'old,new');
const movedBottom = P.movePost(movedDown, 'old', 'bottom');
eq('move bottom sends a post to the newest end', movedBottom.map(p => p.id).join(','), 'new,old');
const persisted = P.indexRows(movedBottom.map(p => ({ key: P.key(p.id), value: P.serialize(p) })));
eq('custom order survives a reload', persisted.map(p => p.id).join(','), 'new,old');
eq('reloaded custom order keeps sort_order', persisted[0].sort_order, 0);

const afterReorder = P.withSortOrder(P.blankPost('later', 'Jordan Lee\n$15', {
  created_at: '2026-12-24T20:00:00.000Z',
}), persisted);
eq('a new post after reorder lands at the bottom', P.sortPosts(persisted.concat([afterReorder])).map(p => p.id).join(','), 'new,old,later');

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

const customers = [
  C.coerceCustomer({ id: 'alex', name: 'Alex Park', first_name: 'Alex', last_name: 'Park', phones: ['3065550142'] }),
  C.coerceCustomer({ id: 'sam', name: 'Sam Rivera', first_name: 'Sam', last_name: 'Rivera' }),
];
const products = [
  { code: 'BOX', display_name: 'Box', active: true },
  { code: 'PACK', display_name: 'Pack', active: true },
];
const nameHits = P.suggestComposer('Al', customers, 2, products);
ok('line 1 suggests a matching contact', nameHits.some(item => item.kind === 'customer' && item.insert === 'Alex Park'));
ok('contact bubbles insert the name only', nameHits.every(item => item.kind !== 'customer' || item.insert === item.label));
ok('line 1 does not offer meet spots', nameHits.every(item => item.kind !== 'meet'));
const productHits = P.suggestComposer('Alex Park\n2 b', customers, 'Alex Park\n2 b'.length, products);
ok('product lines suggest catalog products', productHits.some(item => item.kind === 'product' && /box/i.test(item.insert || item.label || '')));
ok('product lines stay free of contact bubbles', productHits.every(item => item.kind === 'product'));
const inserted = P.applyComposerInsert('Al', 2, 'Alex Park', 'customer');
eq('tapping a contact bubble writes the name', inserted.text, 'Alex Park');

eq('home tile is a plain People Who Owe button', P.homeTileHtml(), '<button class="big" data-h="#/owe">People Who Owe</button>');
ok('home tile has no count badge', P.homeTileHtml().indexOf('home-owe-badge') < 0 && P.homeTileHtml().indexOf('home-unread-badge') < 0);
ok('home badge refresh helper is gone', typeof P.refreshHomeBadge !== 'function');

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
