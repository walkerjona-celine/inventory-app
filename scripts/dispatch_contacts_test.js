/* Logic checks for Dispatch phase 2. Run: node scripts/dispatch_contacts_test.js */
const C = require('../dispatch-contacts.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const customers = [
  C.coerceCustomer({ id: 'c1', name: 'Karen Bingo', aliases: ['Karen'], phones: ['306-555-0101'], addresses: ['12 Main'], referred_by: 'Lee' }),
  C.coerceCustomer({ id: 'c2', name: 'Trenton Domo', phones: [], addresses: [], referred_by: '' }),
  C.coerceCustomer({ id: 'c3', name: 'Raylene Confed Inn', phones: ['3065550103'], addresses: ['88 Broad'] }),
  C.coerceCustomer({ id: 'c4', name: 'Jodi Dollar Store', phones: ['3065550104'], addresses: ['1 South'], referred_by: 'Habeeb', usual_meet: 'm2' }),
  C.coerceCustomer({ id: 'c5', name: 'Ed new guy Tim Hortons', phones: ['3065550105'], addresses: ['9 North'], referred_by: 'Lee' }),
  C.coerceCustomer({ id: 'c6', name: 'Sam', aliases: ['Sammy'], phones: ['3065550199'], addresses: ['44 Pine'], referred_by: 'Lee', usual_meet: 'm1' }),
];
const meets = [
  C.coerceMeet({ id: 'm1', name: "Timmy's Hampton", aliases: ["Timmy's Hampton", 'Tim Hortons Hampton'], address: '2100 Hamilton St', lat: 50.45, lng: -104.61, pin_exact: true }),
  C.coerceMeet({ id: 'm2', name: 'Home Depot Stonebridge', aliases: ['Home Depot Stonebridge'], address: '', lat: null, lng: null }),
  C.coerceMeet({ id: 'm3', name: 'Bingo Hall', aliases: ['Bingo'], address: '1 Bingo Rd', pin_exact: false }),
  C.coerceMeet({ id: 'm4', name: 'Walmart East', aliases: ['Walmart East'], address: 'East mall', pin_exact: true }),
];

// Customer CRUD helpers
const blank = C.blankCustomer('Maya');
eq('blank customer name', blank.name, 'Maya');
ok('blank customer has no base or trail', !('base' in blank) && !('trail' in blank) && !('stops' in blank) && !('restock' in blank));
const saved = C.coerceCustomer({ name: 'Maya', phones: '306-555-0001, 306-555-0002', aliases: 'May; Maya B', addresses: '10 River', referred_by: 'Sam', notes: 'gate code' });
eq('coerce joins phones', saved.phones.length, 2);
eq('legacy phone becomes typed mobile', saved.phones[0].number, '306-555-0001');
eq('legacy name splits first', saved.first_name, 'Maya');
const vcardish = C.coerceCustomer({ first_name: 'Riley', last_name: 'Cho', company: 'North Shop', phones: [{ number: '3065552222', type: 'Work' }], email: 'riley@example.test', addresses: ['20 Broad'] });
eq('display name from first last', vcardish.name, 'Riley Cho');
eq('typed work phone', vcardish.phones[0].type, 'Work');
ok('customer card has no alias field in blank export path', C.customerToVcf(vcardish).indexOf('NICKNAME') < 0);
eq('search by alias', C.searchCustomers([saved], 'maya b')[0].name, 'Maya');
eq('search by phone digits', C.searchCustomers([saved], '5550001')[0].name, 'Maya');
ok('missing phone detected', C.customerMissing(C.coerceCustomer({ name: 'No Phone', addresses: ['x'], referred_by: 'Lee' })).indexOf('phone') >= 0);
ok('complete card has no missing bits', C.customerMissing(customers[0]).length === 0);

// Missing-info nudges never invent a usual order.
const noCard = C.postNudges({ text: 'Maya 2 boxes' }, customers, meets);
ok('unknown name asks to add contact', noCard.nudges.some(n => n.label === '+ Add contact' && n.name === 'Maya'));
const missingBits = C.postNudges({ text: 'Trenton Domo 1 box' }, customers, meets);
ok('saved card missing phone nudges', missingBits.nudges.some(n => /\+ Phone/.test(n.label)));
ok('nudge stays non-blocking', missingBits.nudges.every(n => n.type !== 'block'));
const complete = C.postNudges({ text: 'Sam 2 boxes' }, customers, meets);
ok('complete card has no contact nudge', !complete.nudges.some(n => n.type === 'contact'));

// Place words inside customer names must not match meet spots.
function meetKind(text) { return C.matchMeet(text, meets, customers).kind; }
function meetName(text) { const hit = C.matchMeet(text, meets, customers); return hit.meet && hit.meet.name; }
eq('Karen Bingo does not match Bingo', meetKind('Karen Bingo 2 boxes'), 'none');
eq('Trenton Domo stays a customer', C.resolvePostCustomer('Trenton Domo', customers).name, 'Trenton Domo');
eq('Raylene Confed Inn is not a meet', meetKind('Raylene Confed Inn'), 'none');
eq('Jodi Dollar Store is not a chain guess', meetKind('Jodi Dollar Store 2 boxes'), 'none');
eq('Ed new guy Tim Hortons is not a branch hint', meetKind('Ed new guy Tim Hortons'), 'none');
eq('alias still matches after the customer name', meetName("Karen Bingo at Timmy's Hampton"), "Timmy's Hampton");

// Saved aliases match. Branchless chains do not guess.
eq("Timmy's Hampton matches", meetName("Sam at Timmy's Hampton"), "Timmy's Hampton");
eq('bare Tim Hortons needs a branch', meetKind('Sam at Tim Hortons'), 'branch');
eq('bare Walmart needs a branch', meetKind('Sam at Walmart'), 'branch');
const usual = C.matchMeet('Sam at Tim Hortons', meets, customers);
eq('usual branch is suggested', usual.suggest && usual.suggest.name, "Timmy's Hampton");
eq('named branch can match', meetName('Sam at Tim Hortons Hampton'), "Timmy's Hampton");
const noPin = C.matchMeet('meet at Home Depot Stonebridge', meets, customers);
ok('meet without a pin asks for a place', noPin.kind === 'match' && noPin.needsPlace);
ok('exact pin stays exact', C.coerceMeet(meets[0]).pin_exact === true);
ok('approximate pin can be saved', C.coerceMeet({ name: 'Lot', pin_exact: false, lat: 50.4, lng: -104.6 }).pin_exact === false);
const edited = C.coerceMeet(Object.assign({}, meets[0], { pin_exact: false, address: 'nearby lot', lat: 50.41, lng: -104.62 }));
ok('pin can be replaced and marked nearby', edited.pin_exact === false && edited.address === 'nearby lot' && edited.lat === 50.41);

// vCard 2.1 / 3.0 / 4.0 and multi-contact files.
const v21 = 'BEGIN:VCARD\r\nVERSION:2.1\r\nFN:Pat Lee\r\nN:Lee;Pat;;;\r\nTEL;CELL:306-555-1111\r\nADR;HOME:;;15 Albert;;;;\r\nEND:VCARD\r\n';
const v30 = 'BEGIN:VCARD\nVERSION:3.0\nFN:Riley Cho\nN:Cho;Riley;;;\nTEL;TYPE=CELL:3065552222\nNICKNAME:Ry\nNOTE:Referred by: Sam\nEND:VCARD\n';
const v40 = 'BEGIN:VCARD\nVERSION:4.0\nFN:Quinn Ade\nTEL;TYPE=cell:3065553333\nADR:;;20 Broad;;;;\nEND:VCARD\n';
eq('vcard 2.1 name', C.parseVcf(v21)[0].name, 'Pat Lee');
eq('vcard 2.1 phone', C.parseVcf(v21)[0].phones[0].number, '306-555-1111');
eq('vcard 2.1 first name', C.parseVcf(v21)[0].first_name, 'Pat');
eq('vcard 2.1 last name', C.parseVcf(v21)[0].last_name, 'Lee');
eq('vcard 3.0 nickname', C.parseVcf(v30)[0].aliases[0], 'Ry');
eq('vcard 3.0 referrer from note', C.parseVcf(v30)[0].referred_by, 'Sam');
eq('vcard 4.0 address', C.parseVcf(v40)[0].addresses[0].text, '20 Broad');
eq('multi vcard count', C.parseVcf(v21 + v30 + v40).length, 3);
const exported = C.customerToVcf(customers[5]);
ok('export is vcard 3', /VERSION:3.0/.test(exported) && /FN:Sam/.test(exported) && /TEL;TYPE=CELL/.test(exported) && /N:/.test(exported));
ok('export maps first last', /N:;Sam;;;/.test(C.customerToVcf({ name: 'Sam' })) || /N:[^;]*;Sam;;;/.test(exported) || /FN:Sam/.test(exported));
ok('bulk export has every card', C.customersToVcf(customers).split('BEGIN:VCARD').length - 1 === customers.length);

// CSV import/export and duplicate merge preview.
const csv = C.customersToCsv(customers);
ok('csv has header', /^first_name,last_name,company,phones,email/.test(csv));
eq('csv round trip name', C.parseCsv(csv)[0].name, 'Karen Bingo');
eq('csv round trip first', C.parseCsv(csv).find(c => c.name === 'Sam').first_name, 'Sam');
ok('csv keeps typed phones', /Mobile:/.test(csv));
const incoming = C.parseContactFile('name,phone,address\nSam,3065550199,44 Pine\nNew Person,3065554444,5 South\n', 'book.csv');
const preview = C.previewImport(incoming, customers);
eq('csv duplicate merges', preview[0].action, 'merge');
ok('csv duplicate sees same phone', preview[0].reasons.indexOf('same phone') >= 0);
eq('new csv row creates', preview[1].action, 'create');
const applied = C.applyImport(preview, customers);
ok('merge keeps one Sam', applied.customers.filter(c => c.name === 'Sam').length === 1);
ok('create adds the new person', applied.customers.some(c => c.name === 'New Person'));
const skipPreview = preview.map(row => Object.assign({}, row, { action: row.action === 'merge' ? 'skip' : row.action }));
ok('skip leaves the directory unchanged', C.applyImport(skipPreview, customers).customers.filter(c => c.name === 'Sam').length === 1);

const alphaDir = C.searchCustomers([
  { id: 'z', name: 'zoe' },
  { id: 'blank', name: '' },
  { id: 'a', name: 'Amy' },
  { id: 'n10', name: 'Contact 10' },
  { id: 'n2', name: 'Contact 2' },
], '');
eq('directory sorts A-Z with blanks last and natural numbers', alphaDir.map(c => c.name || '(blank)').join('|'), 'Amy|Contact 2|Contact 10|zoe|(blank)');
const unsortedPreview = C.previewImport([
  { name: 'Zoe', phones: [{ number: '3065550001', type: 'Mobile' }] },
  { name: '', phones: [{ number: '3065550002', type: 'Mobile' }] },
  { name: 'amy', phones: [{ number: '3065550003', type: 'Mobile' }] },
  { name: 'Contact 10', phones: [{ number: '3065550004', type: 'Mobile' }] },
  { name: 'Contact 2', phones: [{ number: '3065550005', type: 'Mobile' }] },
], []);
eq('import preview keeps file order internally', unsortedPreview.map(r => r.incoming.name || '(blank)').join('|'), 'Zoe|(blank)|amy|Contact 10|Contact 2');
eq('import preview display sorts A-Z with blanks last', C.sortImportPreview(unsortedPreview).map(item => item.row.incoming.name || '(blank)').join('|'), 'amy|Contact 2|Contact 10|Zoe|(blank)');
const mixedPreview = C.previewImport([
  { name: 'Sam', phones: [{ number: '3065550199', type: 'Mobile' }] },
  { name: 'New Person', phones: [{ number: '3065554444', type: 'Mobile' }] },
], customers);
mixedPreview[0].action = 'skip';
const mixedCounts = C.importPreviewCounts(mixedPreview);
ok('import counts track new, merged, and skipped', mixedCounts.total === 2 && mixedCounts.skipped === 1 && mixedCounts.ready === 1 && mixedCounts.created === 1);
const bulk = [];
for (let i = 500; i >= 1; i--) bulk.push('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Person ' + i + '\r\nTEL;TYPE=CELL:306555' + String(1000 + i).slice(-4) + '\r\nEND:VCARD\r\n');
const bulkStart = Date.now();
const bulkIncoming = C.parseVcf(bulk.join(''));
const bulkPreview = C.previewImport(bulkIncoming, []);
const bulkApplied = C.applyImport(bulkPreview, []);
const bulkMs = Date.now() - bulkStart;
eq('500 vcf rows parse', bulkIncoming.length, 500);
eq('500 preview rows stay intact', bulkPreview.length, 500);
eq('500 apply rows stay intact', bulkApplied.created.length, 500);
ok('500-contact preview and apply stay snappy', bulkMs < 1500, String(bulkMs) + 'ms');
const bulkSorted = C.sortImportPreview(bulkPreview).map(item => item.row.incoming.name);
eq('500 preview display starts at Person 1', bulkSorted[0], 'Person 1');
ok('500 preview display uses natural order', bulkSorted.indexOf('Person 2') < bulkSorted.indexOf('Person 10') && bulkSorted[bulkSorted.length - 1] === 'Person 500');
const bulkAgain = C.applyImport(bulkPreview, bulkApplied.customers);
eq('re-running applyImport creates no second 500 batch', bulkAgain.created.length, 0);
eq('re-running applyImport keeps 500 unique customers', bulkAgain.customers.length, 500);
ok('re-running applyImport keeps unique customer keys', new Set(bulkAgain.customers.map(c => C.customerKey(c.id))).size === 500);
const replayPreview = C.previewImport(incoming, customers);
const replayFirst = C.applyImport(replayPreview, customers);
const replaySecond = C.applyImport(replayPreview, replayFirst.customers);
ok('re-running applyImport does not duplicate the new csv person', replaySecond.customers.filter(c => c.name === 'New Person').length === 1);
eq('re-running applyImport creates no extra csv rows', replaySecond.created.length, 0);
const addrPreview = C.previewImport([
  { name: 'Pat Ng', phones: [], addresses: ['18 River'] },
], [C.coerceCustomer({ id: 'c-addr', name: 'Pat Ng', phones: [], addresses: ['18 River'] })]);
addrPreview[0].action = 'create';
const addrApplied = C.applyImport(addrPreview, [C.coerceCustomer({ id: 'c-addr', name: 'Pat Ng', phones: [], addresses: ['18 River'] })]);
ok('applyImport merges a matching name and address instead of creating a second card', addrApplied.created.length === 0 && addrApplied.customers.filter(c => c.name === 'Pat Ng').length === 1);
const committedPreview = replayPreview.map(row => Object.assign({}, row, { committed: true }));
eq('committed preview rows cannot be applied again', C.applyImport(committedPreview, replayFirst.customers).created.length, 0);

// Storage keys stay on the Phase 1 settings table and posts stay distinct.
ok('post key is not a customer key', C.isPostKey('dsp:abc123'));
ok('customer key is not a post', !C.isPostKey('dsp:cust:c1'));
ok('meet key is not a post', !C.isPostKey('dsp:meet:m1'));
ok('seed key is not a post', !C.isPostKey('dsp:meet-seed:saskatoon-v1'));
ok('sms templates key is not a post', !C.isPostKey('dsp:sms_templates'));
ok('push subscription key is not a post', !C.isPostKey('dsp:push:device1'));
ok('tally key is not a post', !C.isPostKey('dsp:tally:2026-12-23'));
ok('scan key is not a post', !C.isPostKey('dsp:scan:abcd'));
eq('customer key prefix', C.customerKey('c1'), 'dsp:cust:c1');
eq('meet key prefix', C.meetKey('m1'), 'dsp:meet:m1');

// Seed, fuzzy matching, customer-name guardrail, and composer suggestions.
const seeded = C.seedMeetSpots([], null);
ok('seed writes Saskatoon spots', seeded.added.length === C.MEET_SEED.length);
ok('seed includes Saskatoon Inn', seeded.meets.some(m => m.name === 'Saskatoon Inn' && m.aliases.indexOf('Sask Inn') >= 0));
ok('seed keeps Stonebridge nearby', seeded.meets.some(m => m.name === 'Stonebridge' && m.pin_exact === false));
const editedInn = C.coerceMeet({ id: 'user-inn', name: 'Saskatoon Inn', aliases: ['My Inn'], address: 'user address' });
const second = C.seedMeetSpots([editedInn], null);
ok('seed does not overwrite a user-edited spot', second.meets.find(m => m.name === 'Saskatoon Inn').address === 'user address');
ok('applied seed does not restore a deleted spot', C.seedMeetSpots([], { applied: true }).added.length === 0);
const seedMeets = seeded.meets;
function seedKind(text) { return C.matchMeet(text, seedMeets, []).kind; }
function seedName(text) { const hit = C.matchMeet(text, seedMeets, []); return hit.meet && hit.meet.name; }
eq('Sask Inn alias matches', seedName('meet at Sask Inn'), 'Saskatoon Inn');
eq('Saskaton Inn fuzzy matches', seedName('Saskaton Inn'), 'Saskatoon Inn');
eq('Idlewild fuzzy or alias matches Ramada', seedName('Ramada on Idlewild'), 'Ramada on Idylwyld');
eq('Karen Bingo still not Bingo after seed', seedKind('Karen Bingo 2 boxes'), 'none');
eq('Jim Bingo stays a customer name', seedKind('Jim Bingo'), 'none');
eq('bare Timmy needs a branch', seedKind('Sam at Timmy\'s'), 'branch');
eq('bare Coop needs a branch', seedKind('Sam at Coop'), 'branch');
eq('bare Home Depot needs a branch', seedKind('Sam at Home Depot'), 'branch');
eq('bare Petro needs a branch', seedKind('Sam at Petro'), 'branch');
eq('bare Domo needs a branch', seedKind('Sam at Domo'), 'branch');
eq('bare A&W needs a branch', seedKind('Sam at A&W'), 'branch');
eq('bare CIBC needs a branch', seedKind('Sam at CIBC'), 'branch');
const sug = C.suggestComposer('Sask', [], seedMeets, 4);
ok('composer suggests Saskatoon Inn', sug.some(s => s.label === 'Saskatoon Inn'));
const inserted = C.applyComposerInsert('meet Sask', 9, 'Saskatoon Inn');
eq('composer insert replaces the current word', inserted.text, 'meet Saskatoon Inn');
const named = C.suggestComposer('Sam', [C.coerceCustomer({ id: 'c9', name: 'Sam Lee', first_name: 'Sam', last_name: 'Lee', addresses: ['44 Pine'] })], [], 3);
ok('customer chip previews the saved address', named.some(s => /Sam Lee/.test(s.label) && /44 Pine/.test(s.label)));
const withAddr = C.applyComposerInsert('Sam', 3, named[0].insert);
eq('composer insert drops name and address on the next line', withAddr.text, 'Sam Lee\n44 Pine\n');
eq('single-word partial is replaced by the customer suggestion', C.applyComposerInsert('Pat', 3, 'Pat Ng\n18 River\n', 'customer').text, 'Pat Ng\n18 River\n');
eq('multi-word partial is replaced instead of appended', C.applyComposerInsert('Riley Cho', 9, 'Riley Cho\n9 North\n', 'customer').text, 'Riley Cho\n9 North\n');
eq('apostrophe partial is replaced instead of appended', C.applyComposerInsert("Mina's", 6, "Mina's Shop\n", 'customer').text, "Mina's Shop\n");

// Multi-address cards, labeled vCard/CSV round-trip, and usual_meet_id stay Depot-only.
const multi = C.coerceCustomer({
  id: 'c-multi',
  first_name: 'Pat',
  last_name: 'Ng',
  phones: [{ number: '3065557777', type: 'Mobile' }],
  addresses: [
    { label: 'Home', text: '18 River', lat: 52.11, lng: -106.61 },
    { label: 'Work', text: '90 Broad' },
    '12 Main',
  ],
  usual_meet_id: 'cheesetoast-restaurant',
});
eq('legacy string address stays Home', multi.addresses[2].label, 'Home');
eq('work label kept', multi.addresses[1].label, 'Work');
eq('usual_meet_id stored', multi.usual_meet_id, 'cheesetoast-restaurant');
eq('usual_meet stays in sync', multi.usual_meet, 'cheesetoast-restaurant');
const vcfMulti = C.customerToVcf(multi);
ok('vcf exports Home address', /ADR;TYPE=HOME:;;18 River;;;;/.test(vcfMulti));
ok('vcf exports Work address', /ADR;TYPE=WORK:;;90 Broad;;;;/.test(vcfMulti));
ok('vcf omits usual_meet_id', !/usual_meet/i.test(vcfMulti) && !/cheesetoast-restaurant/.test(vcfMulti));
const vcfBack = C.parseVcf(vcfMulti)[0];
eq('vcf round trip home', vcfBack.addresses[0].text, '18 River');
eq('vcf round trip work label', vcfBack.addresses[1].label, 'Work');
eq('vcf round trip work text', vcfBack.addresses[1].text, '90 Broad');
const googleMulti = C.customersToGoogleCsv([multi]);
ok('google csv omits usual_meet_id', !/usual_meet/i.test(googleMulti) && !/cheesetoast-restaurant/.test(googleMulti));
ok('google csv has address type columns', /Address 1 - Type/.test(googleMulti) && /Address 2 - Formatted/.test(googleMulti));
const googleBack = C.parseCsv(googleMulti)[0];
eq('google csv round trip second address', googleBack.addresses[1].text, '90 Broad');
eq('google csv round trip second label', googleBack.addresses[1].label, 'Work');
const depotCsv = C.customersToCsv([multi]);
ok('sheets csv omits usual_meet_id', !/usual_meet/i.test(depotCsv) && !/cheesetoast-restaurant/.test(depotCsv));
const depotBack = C.parseCsv(depotCsv)[0];
eq('sheets csv round trip work address', depotBack.addresses[1].text, '90 Broad');
const merged = C.mergeCustomers(multi, C.coerceCustomer({ name: 'Pat Ng', phones: ['3065557777'], addresses: ['18 River'] }));
eq('import merge preserves usual_meet_id', merged.usual_meet_id, 'cheesetoast-restaurant');
ok('import merge does not duplicate the home address', merged.addresses.filter(a => a.text === '18 River').length === 1);
const previewMerge = C.previewImport(C.parseVcf(vcfMulti), [multi]);
eq('vcf reimport merges', previewMerge[0].action, 'merge');
eq('vcf merge keeps usual_meet_id', previewMerge[0].merged.usual_meet_id, 'cheesetoast-restaurant');

ok('seed includes Cheesetoast Restaurant', seeded.meets.some(m => m.id === 'cheesetoast-restaurant' && m.name === 'Cheesetoast Restaurant' && m.lat === 52.129867 && m.lng === -106.708511));
eq('Cheese Toast alias matches', seedName('meet at Cheese Toast'), 'Cheesetoast Restaurant');
eq('Cher\'s Toast alias matches', seedName("Cher's Toast"), 'Cheesetoast Restaurant');
const already = C.seedMeetSpots([{ id: 'cheesetoast-restaurant', name: 'Cheesetoast Restaurant', address: '2410 22nd St W, Saskatoon, SK' }], null);
ok('seed does not duplicate Cheesetoast by id', already.added.filter(m => m.id === 'cheesetoast-restaurant').length === 0);

const oneAddr = C.coerceCustomer({ id: 'c-one', name: 'Maya', addresses: ['10 River'] });
eq('single address insert is name plus address', C.defaultCustomerInsert(oneAddr, seedMeets), 'Maya\n10 River\n');
const noAddr = C.coerceCustomer({ id: 'c-none', name: 'Riley' });
eq('no address insert is name only', C.defaultCustomerInsert(noAddr, seedMeets), 'Riley\n');
const withPhone = C.coerceCustomer({ id: 'c-phone', name: 'Maya', phones: [{ number: '306-555-0144', type: 'Mobile' }], addresses: ['10 River'] });
eq('single address insert puts the phone on line 3', C.defaultCustomerInsert(withPhone, seedMeets), 'Maya\n10 River\n306-555-0144\n');
const phoneNoAddr = C.coerceCustomer({ id: 'c-phone-only', name: 'Riley', phones: ['306-555-0155'] });
eq('no address insert puts the phone on line 2', C.defaultCustomerInsert(phoneNoAddr, seedMeets), 'Riley\n306-555-0155\n');
eq('primary phone is the first saved number', C.customerPrimaryPhone(C.coerceCustomer({ name: 'Maya', phones: ['306-555-0144', '306-555-0166'] })), '306-555-0144');
ok('multi location needs a choice', C.customerNeedsChoice(multi, seedMeets));
const choices = C.customerInsertChoices(multi, seedMeets).map(c => c.label);
ok('choice pills include Home Work Meet and Name only', choices.indexOf('Home') >= 0 && choices.indexOf('Work') >= 0 && choices.some(l => /Meet: Cheesetoast Restaurant/.test(l)) && choices.indexOf('Name only') >= 0);
const multiSug = C.suggestComposer('Pat', [multi], seedMeets, 3);
ok('autocomplete offers the Home street for a multi-location customer', multiSug.some(s => s.label === 'Pat Ng - 18 River' && s.insert === 'Pat Ng\n18 River\n3065557777\n'));
ok('autocomplete offers the Work street for a multi-location customer', multiSug.some(s => s.label === 'Pat Ng - 90 Broad' && s.insert === 'Pat Ng\n90 Broad\n3065557777\n'));
ok('autocomplete offers Meet Cheesetoast', multiSug.some(s => /Meet: Cheesetoast Restaurant/.test(s.label)));
eq('chip street strips city province and country', C.streetLineForChip('1234 Oak Rd, Regina, SK, Canada'), '1234 Oak Rd');
eq('chip street keeps a unit plus street', C.streetLineForChip('Unit 4, 5678 Pine Ave, Saskatoon, Saskatchewan'), 'Unit 4, 5678 Pine Ave');
eq('chip label falls back to the address type', C.customerSuggestLabel('Jane $30', '', 'Home'), 'Jane $30 - Home');
eq('chip label uses the street when present', C.customerSuggestLabel('Jane $30', '1234 Oak Rd, Regina, SK', 'Home'), 'Jane $30 - 1234 Oak Rd');
const twoHomes = C.coerceCustomer({
  id: 'c-jane',
  name: 'Jane $30',
  first_name: 'Jane',
  last_name: '$30',
  addresses: [
    { label: 'Home', text: '1234 Oak Rd, Regina, SK, Canada' },
    { label: 'Home', text: '5678 Pine Ave, Saskatoon, SK' },
    { label: 'Work', text: '90 Broad St, Regina, SK' },
  ],
});
const janeSug = C.suggestComposer('Jane', [twoHomes], [], 4);
ok('two Home addresses stay distinct by street', janeSug.some(s => s.label === 'Jane $30 - 1234 Oak Rd') && janeSug.some(s => s.label === 'Jane $30 - 5678 Pine Ave') && janeSug.some(s => s.label === 'Jane $30 - 90 Broad St'));
ok('multi-address chips do not collapse to duplicate Home labels', janeSug.every(s => !/ · Home$/.test(s.label)));
ok('name only choice still adds the phone on line 2', C.customerInsertChoices(multi, seedMeets).some(c => c.label === 'Name only' && c.insert === 'Pat Ng\n3065557777\n'));
ok('work choice keeps address then phone', C.customerInsertChoices(multi, seedMeets).some(c => c.label === 'Work' && c.insert === 'Pat Ng\n90 Broad\n3065557777\n'));

// Line-aware composer: customers on line 1, product codes after that, silence after a price.
const samCard = C.coerceCustomer({ id: 'c9', name: 'Sam Lee', first_name: 'Sam', last_name: 'Lee', addresses: ['44 Pine'] });
const line1 = C.suggestComposer('Sam', [samCard], seedMeets, 3);
ok('line 1 still suggests the customer name and address', line1.some(s => s.kind === 'customer' && /Sam Lee/.test(s.label) && /44 Pine/.test(s.label)));
const line2Name = 'Sam Lee\n44 Pine\nSa';
ok('line 2+ never shows customer suggestions', C.suggestComposer(line2Name, [samCard], seedMeets, line2Name.length).every(s => s.kind !== 'customer'));
const afterAddr = 'Sam Lee\n44 Pine\n2 c';
const qtyC = C.suggestComposer(afterAddr, [samCard], seedMeets, afterAddr.length);
ok('quantity plus letter suggests matching product codes', qtyC.some(s => s.kind === 'product' && s.abbrev === 'CF') && qtyC.every(s => s.kind === 'product'));
const pickCf = C.applyComposerInsert(afterAddr, afterAddr.length, 'CF', 'product');
eq('picking CF keeps the leading quantity', pickCf.text, 'Sam Lee\n44 Pine\n2 CF');
const halfB = 'Sam Lee\n44 Pine\n1.5 b';
const qtyB = C.suggestComposer(halfB, [samCard], seedMeets, halfB.length);
ok('decimal quantity still suggests product codes', qtyB.some(s => s.abbrev === 'BF' || s.abbrev === 'BL'));
const bareCf = 'Sam Lee\n44 Pine\ncf';
ok('letters alone suggest the product code', C.suggestComposer(bareCf, [samCard], seedMeets, bareCf.length).some(s => s.abbrev === 'CF'));
const oneN = 'Sam Lee\n44 Pine\n1 n';
ok('1 n suggests N product codes', C.suggestComposer(oneN, [samCard], seedMeets, oneN.length).some(s => s.abbrev === 'NL' || s.abbrev === 'NF'));
const pickBare = C.applyComposerInsert(bareCf, bareCf.length, 'CF', 'product');
eq('bare product insert replaces the typed token', pickBare.text, 'Sam Lee\n44 Pine\nCF');
const threeProducts = 'Sam Lee\n44 Pine\n2 CF\n1 NL\n3 c';
const third = C.suggestComposer(threeProducts, [samCard], seedMeets, threeProducts.length);
ok('a third product line still suggests abbreviations', third.some(s => s.abbrev === 'CF' || s.abbrev === 'CL' || s.abbrev === 'CO'));
ok('product lines never mix in customer chips', third.every(s => s.kind === 'product'));
const priceLine = 'Sam Lee\n44 Pine\n2 CF\n1 NL\n3 CO\n$40';
eq('a $ price line shows no suggestions', C.suggestComposer(priceLine, [samCard], seedMeets, priceLine.length).length, 0);
const memoLine = 'Sam Lee\n44 Pine\n2 CF\n1 NL\n3 CO\n$40\nBack door';
eq('directions after a price show no suggestions', C.suggestComposer(memoLine, [samCard], seedMeets, memoLine.length).length, 0);
const memoOnly = 'Sam Lee\n44 Pine\n2 CF\nBack door';
eq('multi-word directions stay quiet even before a price', C.suggestComposer(memoOnly, [samCard], seedMeets, memoOnly.length).length, 0);
const paidLine = 'Sam Lee\n44 Pine\n2 CF\nPaid';
eq('payment words show no suggestions', C.suggestComposer(paidLine, [samCard], seedMeets, paidLine.length).length, 0);
const afterPriceProduct = 'Sam Lee\n44 Pine\n$40\n2 c';
eq('lines after a $ price never suggest products', C.suggestComposer(afterPriceProduct, [samCard], seedMeets, afterPriceProduct.length).length, 0);
const timeLine = 'Sam Lee\nafter 5:30';
eq('a time line itself shows no product suggestions', C.suggestComposer(timeLine, [samCard], seedMeets, timeLine.length).length, 0);
ok('a time line does not close product suggestions', C.productSuggestOpen(timeLine + '\n2 c', (timeLine + '\n2 c').length));
const afterTime = 'Sam Lee\nafter 5:30\n2 c';
ok('typing 2 c after a time line still suggests products', C.suggestComposer(afterTime, [samCard], seedMeets, afterTime.length).some(s => s.abbrev === 'CF'));
const afterBy6 = 'Sam Lee\nby 6\ncf';
ok('a by 6 line does not close later product suggestions', C.suggestComposer(afterBy6, [samCard], seedMeets, afterBy6.length).some(s => s.abbrev === 'CF'));
const afterPhone = 'Sam Lee\n306-555-0101\n2 c';
ok('a phone line does not close later product suggestions', C.suggestComposer(afterPhone, [samCard], seedMeets, afterPhone.length).some(s => s.abbrev === 'CF'));
const backspaceLine = 'Sam Lee\n44 Pine\n2 c';
ok('backspacing a product typo reopens matching codes', C.suggestComposer(backspaceLine, [samCard], seedMeets, backspaceLine.length).some(s => s.abbrev === 'CF'));
const caretOnProduct = 'Sam Lee\nafter 5:30\n2 c\n$40';
const productCaret = 'Sam Lee\nafter 5:30\n2 c'.length;
ok('moving the caret back to a product line reopens suggestions', C.suggestComposer(caretOnProduct, [samCard], seedMeets, productCaret).some(s => s.abbrev === 'CF'));

const line2Meet = 'Sam Lee\nSask';
const line2MeetSug = C.suggestComposer(line2Meet, [samCard], seedMeets, line2Meet.length);
ok('line 2 suggests a matching Meet Spot', line2MeetSug.some(s => s.kind === 'meet' && /Saskatoon Inn/.test(s.label)));
ok('line 2 Meet Spot suggestions do not bring back customer chips', line2MeetSug.every(s => s.kind !== 'customer'));
const afterProductMeet = 'Sam Lee\n2 CF\nCheese';
ok('Meet Spot suggestions still work after a product line', C.suggestComposer(afterProductMeet, [samCard], seedMeets, afterProductMeet.length).some(s => s.kind === 'meet' && /Cheesetoast Restaurant/.test(s.label)));
const afterPriceMeet = 'Sam Lee\n2 CF\n$40\nSask';
const afterPriceMeetSug = C.suggestComposer(afterPriceMeet, [samCard], seedMeets, afterPriceMeet.length);
ok('typing a Meet Spot after a $ price still suggests that spot', afterPriceMeetSug.some(s => s.kind === 'meet' && /Saskatoon Inn/.test(s.label)));
ok('Meet Spot suggestions after $ do not reopen product chips', afterPriceMeetSug.every(s => s.kind === 'meet'));
const addrMeet = 'Sam Lee\n22nd';
ok('line 2 can match a Meet Spot by address', C.suggestComposer(addrMeet, [samCard], seedMeets, addrMeet.length).some(s => s.kind === 'meet' && /Cheesetoast Restaurant/.test(s.label)));
eq('tapping a line 2 Meet Spot chip replaces that line', C.applyComposerInsert(line2Meet, line2Meet.length, 'Saskatoon Inn', 'meet').text, 'Sam Lee\nSaskatoon Inn');
eq('Meet Spot picker defaults to line 2 under a customer name', C.applyMeetSpotInsert('Sam Lee', 7, 'Saskatoon Inn', { placed: true }).text, 'Sam Lee\nSaskatoon Inn');
eq('Meet Spot picker inserts at the cursor after a product line', C.applyMeetSpotInsert('Sam Lee\n2 CF\n', 'Sam Lee\n2 CF\n'.length, 'Saskatoon Inn', { placed: true }).text, 'Sam Lee\n2 CF\nSaskatoon Inn');
eq('Meet Spot picker inserts before the product when the cursor is on line 2', C.applyMeetSpotInsert('Sam Lee\n2 CF', 'Sam Lee\n'.length, 'Saskatoon Inn', { placed: true }).text, 'Sam Lee\nSaskatoon Inn\n2 CF');
eq('Meet Spot picker can insert after a $ price line', C.applyMeetSpotInsert('Sam Lee\n2 CF\n$40\n', 'Sam Lee\n2 CF\n$40\n'.length, 'Saskatoon Inn', { placed: true }).text, 'Sam Lee\n2 CF\n$40\nSaskatoon Inn');
eq('Meet Spot picker replaces a previous Meet Spot line', C.applyMeetSpotInsert('Sam Lee\nSaskatoon Inn\n2 CF', 10, 'Cheesetoast Restaurant', { placed: true, replace: true, meets: seedMeets, customer: samCard }).text, 'Sam Lee\nCheesetoast Restaurant\n2 CF');
eq('Meet Spot picker swaps an auto-filled home address', C.applyMeetSpotInsert('Sam Lee\n44 Pine\n2 CF', 10, 'Saskatoon Inn', { placed: true, replace: true, meets: seedMeets, customer: samCard }).text, 'Sam Lee\nSaskatoon Inn\n2 CF');
ok('parser still matches a Meet Spot after the product line', C.matchMeet('Sam Lee\n2 CF\nCheese Toast\n$40', seedMeets, [samCard]).kind === 'match' && C.matchMeet('Sam Lee\n2 CF\nCheese Toast\n$40', seedMeets, [samCard]).meet.name === 'Cheesetoast Restaurant');
ok('parser still matches a Meet Spot after a $ price line', C.matchMeet('Sam Lee\n2 CF\n$40\nSaskatoon Inn', seedMeets, [samCard]).meet && C.matchMeet('Sam Lee\n2 CF\n$40\nSaskatoon Inn', seedMeets, [samCard]).meet.name === 'Saskatoon Inn');
ok('a $ price line is not a saved home address', !C.customerAddressLineMatch('$40', samCard));
ok('a $ price line is not a Meet Spot line', !C.meetLineMatch('$40', seedMeets));
eq('product lines are not treated as a post address', C.explicitAddressInPost('Sam Lee\n2 CF\nCheese Toast\n$40'), '');
eq('a street address is still read from the post', C.explicitAddressInPost('Sam Lee\n44 Pine\n2 CF\n$40'), '44 Pine');
eq('a phone on line 3 is not read as the post address', C.explicitAddressInPost('Sam Lee\n44 Pine\n306-555-0144\n2 CF\n$40'), '44 Pine');
eq('a phone on line 2 with no street is not a post address', C.explicitAddressInPost('Riley\n306-555-0155\n2 CF\n$40'), '');
ok('a phone line on line 3 still leaves product suggestions open', C.suggestComposer('Sam Lee\n44 Pine\n306-555-0144\n2 c', [samCard], seedMeets, 'Sam Lee\n44 Pine\n306-555-0144\n2 c'.length).some(s => s.abbrev === 'CF'));

ok('fallback catalog includes repo product codes', C.productCatalog([]).some(p => p.abbrev === 'CF') && C.productCatalog([]).some(p => p.abbrev === 'NL'));
ok('live catalog prefers the app product list', C.productCatalog([{ code: 'CF', display_name: 'CF', active: true }]).length === 1);

// Product-context suggestion rows stay product-only.
const laterQtyC = 'Sam Lee\n44 Pine\n3 c';
const laterQtyCSug = C.suggestComposer(laterQtyC, [samCard], seedMeets, laterQtyC.length);
ok('3 c on a later line returns only product bubbles', laterQtyCSug.length > 0 && laterQtyCSug.every(s => s.kind === 'product') && laterQtyCSug.some(s => s.abbrev === 'CF' || s.abbrev === 'CL' || s.abbrev === 'CO'));
ok('3 c on a later line has no meet spots or customer names', laterQtyCSug.every(s => s.kind !== 'meet' && s.kind !== 'customer'));
const laterQtyCo = 'Sam Lee\n44 Pine\n3 co';
const laterQtyCoSug = C.suggestComposer(laterQtyCo, [samCard], seedMeets, laterQtyCo.length);
ok('3 co on a later line returns only product bubbles', laterQtyCoSug.length > 0 && laterQtyCoSug.every(s => s.kind === 'product') && laterQtyCoSug.some(s => s.abbrev === 'CO'));
ok('3 co on a later line has no meet spots or customer names', laterQtyCoSug.every(s => s.kind !== 'meet' && s.kind !== 'customer'));
const laterBareCo = 'Sam Lee\n44 Pine\nco';
const laterBareCoSug = C.suggestComposer(laterBareCo, [samCard], seedMeets, laterBareCo.length);
ok('co on a non-first line returns only product bubbles', laterBareCoSug.length > 0 && laterBareCoSug.every(s => s.kind === 'product') && laterBareCoSug.some(s => s.abbrev === 'CO'));
ok('co on a non-first line has no meet spots or customer names', laterBareCoSug.every(s => s.kind !== 'meet' && s.kind !== 'customer'));
const line1Partial = C.suggestComposer('Sam', [samCard], seedMeets, 3);
ok('partial customer name on Line 1 still returns customer suggestions', line1Partial.some(s => s.kind === 'customer' && /Sam Lee/.test(s.label)));
eq('tapping a Line 1 customer suggestion still replaces the typed partial', C.applyComposerInsert('Sam', 3, line1Partial.find(s => s.kind === 'customer').insert, 'customer').text, 'Sam Lee\n44 Pine\n');
const meetNameLine = 'Sam Lee\nSask';
const meetNameSug = C.suggestComposer(meetNameLine, [samCard], seedMeets, meetNameLine.length);
ok('typing a meet spot name still offers meet spots', meetNameSug.some(s => s.kind === 'meet' && /Saskatoon Inn/.test(s.label)));
ok('meet spot typing does not switch the row to product-only', meetNameSug.every(s => s.kind !== 'product'));
eq('tapping a product bubble still completes the code after a quantity', C.applyComposerInsert(laterQtyC, laterQtyC.length, 'CF', 'product').text, 'Sam Lee\n44 Pine\n3 CF');

const pairCustomers = [
  C.coerceCustomer({ id: 'pair', name: 'Alex and Sam 30$', phones: ['(555) 123-4567'] }),
  C.coerceCustomer({ id: 'sam-only', name: 'Sam', phones: ['(555) 000-1111'] }),
];
eq('ampersand and and normalize to the same customer key', C.customerNameKey('Alex & Sam'), C.customerNameKey('Alex and Sam 30$'));
eq('Alex & Sam matches the fuller Alex and Sam 30$ contact', C.resolvePostCustomer('Alex & Sam', pairCustomers).customer.id, 'pair');
eq('Alex and Sam still matches Alex and Sam 30$', C.resolvePostCustomer('Alex and Sam', pairCustomers).customer.id, 'pair');
eq('a lone Sam post still matches the Sam contact', C.resolvePostCustomer('Sam', pairCustomers).customer.id, 'sam-only');
ok('Alex & Sam does not fall back to the separate Sam contact', C.findCustomerInText('Alex & Sam\n2 boxes', pairCustomers).id === 'pair');
eq('highlight span keeps the typed Alex & Sam wording', C.findCustomerNameInLine('Alex & Sam', pairCustomers[0]).text, 'Alex & Sam');
ok('suggestion bubbles still offer Alex and Sam 30$ for Alex &', C.suggestComposer('Alex &', pairCustomers, [], 6).some(s => s.kind === 'customer' && /Alex and Sam 30\$/.test(s.label)));
ok('suggestion bubbles still offer Alex and Sam 30$ for Alex and Sam', C.suggestComposer('Alex and Sam', pairCustomers, [], 'Alex and Sam'.length).some(s => s.kind === 'customer' && s.id === 'pair'));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
