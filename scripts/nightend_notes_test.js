/* Checks for Retail Night End notes helpers. Run: node scripts/nightend_notes_test.js */
const N = require('../nightend-notes.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

eq('key uses ne:notes prefix', N.key('2026-12-22'), 'ne:notes:2026-12-22');
eq('like pattern stays on notes keys', N.likePattern(), 'ne:notes:%');
ok('notes like pattern does not match dispatch keys', 'dsp:abc'.indexOf('ne:notes:') !== 0);
ok('notes like pattern does not match access keys', 'access:role:lee@inventory.local'.indexOf('ne:notes:') !== 0);
eq('date from a notes key', N.dateFromKey('ne:notes:2026-12-22'), '2026-12-22');
eq('dispatch key is not a notes date', N.dateFromKey('dsp:abc'), null);
eq('access key is not a notes date', N.dateFromKey('access:role:lee@inventory.local'), null);
eq('short key is not a notes date', N.dateFromKey('ne:notes:2026-12'), null);

eq('recent days are today, yesterday, and the day before', N.recentDays('2026-12-22').join(','), '2026-12-22,2026-12-21,2026-12-20');
eq('recent days cross a month boundary', N.recentDays('2026-12-01').join(','), '2026-12-01,2026-11-30,2026-11-29');

const rec = N.build('2026-12-22', '  Cash taken from today\'s drawer for an earlier amount owed.  ', '2026-12-22T21:10:00.000Z', 'Lee');
eq('build trims the note text', rec.text, 'Cash taken from today\'s drawer for an earlier amount owed.');
eq('build keeps the business date', rec.business_date, '2026-12-22');
eq('build keeps who saved it', rec.updated_by, 'Lee');

const json = N.serialize(rec);
const parsedJson = JSON.parse(json);
eq('serialize writes business_date', parsedJson.business_date, '2026-12-22');
eq('serialize writes text', parsedJson.text, rec.text);
eq('serialize writes updated_at', parsedJson.updated_at, '2026-12-22T21:10:00.000Z');
eq('serialize writes updated_by', parsedJson.updated_by, 'Lee');
eq('serialize has only the four stored fields', Object.keys(parsedJson).sort().join(','), 'business_date,text,updated_at,updated_by');

const roundTrip = N.parse(json, '2026-12-22');
eq('parse round-trips text', roundTrip.text, rec.text);
eq('parse round-trips date', roundTrip.business_date, '2026-12-22');
eq('parse round-trips updated_by', roundTrip.updated_by, 'Lee');
ok('parsed notes count as saved', N.hasNotes(roundTrip));

eq('empty JSON text is treated as no notes', N.parse('{"business_date":"2026-12-22","text":"   ","updated_at":"2026-12-22T21:10:00.000Z","updated_by":"Lee"}', '2026-12-22'), null);
eq('blank value is no notes', N.parse('', '2026-12-22'), null);
eq('null value is no notes', N.parse(null, '2026-12-22'), null);
ok('whitespace-only text is empty', N.isEmptyText('  \n  '));
ok('plain text is not empty', !N.isEmptyText('Drawer short after pickup'));

const plain = N.parse('Left a note before Night End closed.', '2026-12-21');
eq('plain stored text still parses', plain.text, 'Left a note before Night End closed.');
eq('plain stored text uses the key date', plain.business_date, '2026-12-21');

const indexed = N.indexByDate([
  { key: 'ne:notes:2026-12-22', value: json },
  { key: 'ne:notes:2026-12-21', value: '{"business_date":"2026-12-21","text":"","updated_at":"","updated_by":"Lee"}' },
  { key: 'dsp:post1', value: '{"text":"ignore"}' },
  { key: 'access:role:lee@inventory.local', value: '{"role":"full"}' },
  { key: 'ne:notes:2026-12-20', value: N.serialize(N.build('2026-12-20', 'Anomaly after close', '2026-12-20T08:00:00.000Z', 'Owner')) },
]);
ok('index keeps a day with notes', N.hasNotes(indexed['2026-12-22']));
ok('index skips empty notes so they do not badge', !indexed['2026-12-21']);
ok('index ignores dispatch keys', !indexed['dsp:post1'] && Object.keys(indexed).every(d => N.isDate(d)));
ok('index ignores access keys', Object.keys(indexed).indexOf('access:role:lee@inventory.local') < 0);
eq('index keeps the older notes day', indexed['2026-12-20'].text, 'Anomaly after close');
eq('index has two saved days', Object.keys(indexed).sort().join(','), '2026-12-20,2026-12-22');

eq('snippet keeps a short note', N.snippet('Cash left in the drawer', 80), 'Cash left in the drawer');
ok('snippet shortens a long note', N.snippet('Cash taken from today\'s drawer for an earlier amount owed, then counted again after pickup.', 40).endsWith('\u2026'));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
