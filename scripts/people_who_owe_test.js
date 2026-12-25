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
ok('new posts omit sort_order', rec.sort_order == null);
const parsed = P.parse(P.serialize(rec), 'owe1');
eq('round trip keeps text', parsed.text, rec.text);
eq('round trip keeps dispatch_id', parsed.dispatch_id, 'dsp1');
eq('empty text is rejected', P.parse({ id: 'x', text: '   ' }, 'x'), null);

const legacy = P.parse(JSON.stringify({
  id: 'legacy1',
  text: 'Sam Rivera\n$10',
  created_at: '2026-12-23T12:00:00.000Z',
  updated_at: '2026-12-23T12:00:00.000Z',
  sort_order: 0,
}), 'legacy1');
eq('legacy rows with sort_order still load', legacy.id, 'legacy1');
eq('legacy rows keep their text', legacy.text, 'Sam Rivera\n$10');
ok('legacy parse ignores sort_order', legacy.sort_order == null);
ok('legacy serialize stays free of sort_order', P.serialize(legacy).indexOf('sort_order') < 0);

eq('sort name uses the first non-empty line', P.sortName({ text: '\n  Riley Chen  \n$12' }), 'Riley Chen');
eq('blank leading lines are skipped', P.firstNonEmptyLine('\n\nJordan Lee\n$15'), 'Jordan Lee');

const rows = P.indexRows([
  { key: 'dsp:keep', value: '{"id":"keep"}' },
  { key: 'pwo:sam', value: JSON.stringify({ id: 'sam', text: 'Sam Rivera\n$10', created_at: '2026-12-23T12:00:00.000Z', updated_at: '2026-12-23T12:00:00.000Z', sort_order: 0 }) },
  { key: 'pwo:alex-new', value: JSON.stringify({ id: 'alex-new', text: 'Alex Park\n$40', created_at: '2026-12-24T18:00:00.000Z', updated_at: '2026-12-24T18:00:00.000Z', dispatch_id: 'dsp1', sort_order: 9 }) },
  { key: 'pwo:alex-old', value: JSON.stringify({ id: 'alex-old', text: '  alex park\n$20', created_at: '2026-12-22T09:00:00.000Z', updated_at: '2026-12-22T09:00:00.000Z' }) },
  { key: 'pwo:jordan', value: JSON.stringify({ id: 'jordan', text: 'Jordan Lee\n$15', created_at: '2026-12-24T19:00:00.000Z', updated_at: '2026-12-24T19:00:00.000Z' }) },
]);
eq('index ignores dispatch keys', rows.length, 4);
eq('A-Z puts Alex first even with a later created_at', rows[0].id, 'alex-old');
eq('same person stays grouped oldest first', rows[1].id, 'alex-new');
eq('Jordan follows Alex', rows[2].id, 'jordan');
eq('Sam is last in A-Z despite a legacy sort_order of 0', rows[3].id, 'sam');
eq('find by dispatch_id', P.findByDispatchId(rows, 'dsp1').id, 'alex-new');
eq('missing dispatch_id is empty', P.findByDispatchId(rows, 'nope'), null);
eq('search matches a name', P.filterPosts(rows, 'alex').map(p => p.id).join(','), 'alex-old,alex-new');
eq('blank search keeps every post', P.filterPosts(rows, '').length, 4);

const natural = P.sortPosts([
  P.blankPost('ten', 'Riley 10\n$10', { created_at: '2026-12-24T10:00:00.000Z' }),
  P.blankPost('two', 'Riley 2\n$10', { created_at: '2026-12-24T11:00:00.000Z' }),
]);
eq('natural compare puts Riley 2 before Riley 10', natural.map(p => p.id).join(','), 'two,ten');

const tied = P.sortPosts([
  P.blankPost('b', 'Casey Quinn\n$8', { created_at: '2026-12-24T12:00:00.000Z' }),
  P.blankPost('a', 'Casey Quinn\n$9', { created_at: '2026-12-24T12:00:00.000Z' }),
]);
eq('same name and created_at uses the id tie-breaker', tied.map(p => p.id).join(','), 'a,b');

const persisted = P.indexRows(rows.map(p => ({ key: P.key(p.id), value: P.serialize(p) })));
eq('A-Z order survives a reload without sort_order', persisted.map(p => p.id).join(','), 'alex-old,alex-new,jordan,sam');
ok('reloaded rows stay free of sort_order', persisted.every(p => p.sort_order == null));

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
ok('auto-add keeps a raw phone line from the Dispatch post', /306-555-0142/.test(formatted));
ok('auto-add includes a date', /Dec 2[34], 2026/.test(formatted));

const built = P.buildFromDispatch({
  id: 'dsp9',
  text: 'Jordan Lee\n3 cartons\n$25',
  completed_at: '2026-12-24T19:00:00.000Z',
  outcome: 'Delivered / Owes',
}, []);
eq('auto-add record links dispatch_id', built.dispatch_id, 'dsp9');
ok('auto-add record stores formatted text', /Jordan Lee/.test(built.text) && /Delivered \/ Owes/.test(built.text));
ok('auto-add record omits sort_order', built.sort_order == null);

const customers = [
  C.coerceCustomer({ id: 'alex', name: 'Alex Park', first_name: 'Alex', last_name: 'Park', phones: ['3065550142'], addresses: ['18 River'] }),
  C.coerceCustomer({ id: 'sam', name: 'Sam Rivera', first_name: 'Sam', last_name: 'Rivera' }),
];
const filled = P.formatFromDispatch({
  id: 'dsp2',
  text: 'Alex Park\n2 boxes\n$40',
  completed_at: '2026-12-24T18:00:00.000Z',
  outcome: 'Delivered / Owes',
}, customers, '2026-12-24T18:00:00.000Z');
ok('auto-add copies the saved address when the Dispatch post omitted it', /18 River/.test(filled));
ok('auto-add copies the saved phone when the Dispatch post omitted it', /306-555-0142|3065550142/.test(filled));
const partial = P.formatFromDispatch({
  id: 'dsp3',
  text: 'Sam Rivera\n1 pack\n$12',
  completed_at: '2026-12-24T18:00:00.000Z',
  outcome: 'Delivered / Owes',
}, customers, '2026-12-24T18:00:00.000Z');
ok('auto-add copies only the customer fields that are on file', /^Sam Rivera\n/.test(partial) && !/18 River/.test(partial) && !/306-555/.test(partial));
const products = [
  { code: 'BOX', display_name: 'Box', active: true },
  { code: 'PACK', display_name: 'Pack', active: true },
];
const nameHits = P.suggestComposer('Al', customers, 2, products);
ok('line 1 suggests a matching contact', nameHits.some(item => item.kind === 'customer' && /^Alex Park\n/.test(item.insert)));
ok('contact bubbles keep the street on the label', nameHits.some(item => item.kind === 'customer' && /Alex Park/.test(item.label) && /18 River/.test(item.label)));
ok('contact bubbles copy name, address, and phone', nameHits.some(item => item.insert === 'Alex Park\n18 River\n306-555-0142' || item.insert === 'Alex Park\n18 River\n3065550142'));
ok('line 1 does not offer meet spots', nameHits.every(item => item.kind !== 'meet'));
const dateHits = P.suggestComposer('Dec 18\nAlex', customers, 'Dec 18\nAlex'.length, products);
ok('line 2 under a date suggests a matching contact', dateHits.some(item => item.kind === 'customer' && /Alex Park/.test(item.insert) && /18 River/.test(item.insert) && /18 River/.test(item.label)));
const datedYearHits = P.suggestComposer('Dec 18, 2026\nAl', customers, 'Dec 18, 2026\nAl'.length, products);
ok('line 2 under a dated line still suggests contacts', datedYearHits.some(item => item.kind === 'customer' && /Alex Park/.test(item.insert)));
const namedSecond = P.suggestComposer('Sam Rivera\nAlex', customers, 'Sam Rivera\nAlex'.length, products);
ok('line 2 under a customer name stays free of contact bubbles', namedSecond.every(item => item.kind !== 'customer'));
const productHits = P.suggestComposer('Alex Park\n2 b', customers, 'Alex Park\n2 b'.length, products);
ok('product lines suggest catalog products', productHits.some(item => item.kind === 'product' && /box/i.test(item.insert || item.label || '')));
ok('product lines stay free of contact bubbles', productHits.every(item => item.kind === 'product'));
const alexInsert = nameHits.find(item => item.kind === 'customer' && /Alex Park/.test(item.insert));
const inserted = P.applyComposerInsert('Al', 2, alexInsert.insert, 'customer');
eq('tapping a contact bubble writes the available customer info', inserted.text, alexInsert.insert);
const insertedUnderDate = P.applyComposerInsert('Dec 18\nAl', 'Dec 18\nAl'.length, alexInsert.insert, 'customer');
eq('tapping a contact bubble under a date writes the available customer info', insertedUnderDate.text, 'Dec 18\n' + alexInsert.insert);

const pairCustomers = [
  C.coerceCustomer({ id: 'pair', name: 'Alex and Sam 30$', phones: ['(555) 123-4567'], addresses: ['9 Oak'] }),
  C.coerceCustomer({ id: 'sam-only', name: 'Sam', phones: ['(555) 000-1111'] }),
];
eq('People Who Owe resolves Alex & Sam to Alex and Sam 30$', C.resolvePostCustomer('Alex & Sam\n$20', pairCustomers).customer.id, 'pair');
ok('People Who Owe contact bubbles still find Alex and Sam 30$ from Alex &', P.suggestComposer('Alex &', pairCustomers, 6, products).some(item => item.kind === 'customer' && /Alex and Sam 30\$/.test(item.label || item.insert || '')));

eq('home tile is a plain People Who Owe button', P.homeTileHtml(), '<button class="big" data-h="#/owe">People Who Owe</button>');
ok('home tile has no count badge', P.homeTileHtml().indexOf('home-owe-badge') < 0 && P.homeTileHtml().indexOf('home-unread-badge') < 0);
ok('home badge refresh helper is gone', typeof P.refreshHomeBadge !== 'function');
ok('move helpers are gone', typeof P.movePost !== 'function' && typeof P.withSortOrder !== 'function');

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
