/* Meet Spot time parsing and priority look. Run: node scripts/dispatch_meet_priority_test.js */
const L = require('../dispatch-logic.js');
const C = require('../dispatch-contacts.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const afternoon = { iso: '2026-12-21', hour: 14, minute: 0, second: 0, dow: 1, month: 12, day: 21, year: 2026 };
const evening = { iso: '2026-12-21', hour: 19, minute: 0, second: 0, dow: 1, month: 12, day: 21, year: 2026 };

eq('7:30pm parses', L.parseMeetTime('meet 7:30pm', afternoon).hhmm, '19:30');
eq('7:30pm label', L.parseMeetTime('7:30pm', afternoon).label, '7:30 PM');
eq('at 8 infers evening', L.parseMeetTime('at 8', afternoon).hhmm, '20:00');
eq('6:45 infers evening', L.parseMeetTime('6:45', afternoon).hhmm, '18:45');
eq('meet at 6:30', L.parseMeetTime('meet at 6:30', afternoon).hhmm, '18:30');
eq('8:15 PM', L.parseMeetTime('8:15 PM', afternoon).hhmm, '20:15');
eq('7 pm', L.parseMeetTime('7 pm', afternoon).hhmm, '19:00');
eq('dollar amount is not a time', L.parseMeetTime('Customer A\n$30\n$750', afternoon), null);
eq('street number is not a time', L.parseMeetTime('Customer A\n1608 Main St', afternoon), null);
eq('short street number is not a time', L.parseMeetTime('115 Ave V N', afternoon), null);
eq('phone number is not a time', L.parseMeetTime('Call 306-555-0199', afternoon), null);
eq('quantity is not a time', L.parseMeetTime('3 CO\n10 NF', afternoon), null);
eq('prefixed quantity is not a time', L.parseMeetTime('at 3 CO', afternoon), null);

eq('normalize 19:30', L.normalizeMeetTime('19:30'), '19:30');
eq('blank post has meet fields', L.blankPost('').meet_time, '');

const meets = [C.coerceMeet({ id: 'sample-cafe', name: 'Sample Cafe', aliases: ['Sample Spot'], address: '100 Example Ave' })];
ok('text match finds the saved Meet Spot', C.postMeetSpot({ text: 'Customer A\nSample Cafe\n$20' }, meets, []).id === 'sample-cafe');
ok('alias match finds the saved Meet Spot', C.postMeetSpot({ text: 'Customer A\nSample Spot\n$20' }, meets, []).id === 'sample-cafe');
ok('meet_spot_id finds the saved Meet Spot', C.postMeetSpot({ text: 'Customer A\n$20', meet_spot_id: 'sample-cafe' }, meets, []).id === 'sample-cafe');
ok('plain post is not a Meet Spot', !C.postMeetSpot({ text: 'Customer A\n$20' }, meets, []));

const openFar = { text: 'Customer A\nSample Cafe\n8:30 PM', status: 'open', meet_spot_id: 'sample-cafe' };
const farLook = L.meetSpotLook(openFar, afternoon, true);
ok('open Meet Spot more than 60m away stays amber', farLook && !farLook.urgent && farLook.badge === 'Meet Spot · 8:30 PM');

const openSoon = { text: 'Customer A\nSample Cafe', status: 'open', meet_time: '19:30', meet_time_manual: true };
const soonLook = L.meetSpotLook(openSoon, evening, true);
ok('open Meet Spot within 60m turns red', soonLook && soonLook.urgent && soonLook.badge === 'Meet in 30m · 7:30 PM');

const openNow = { text: 'Customer A\nSample Cafe', status: 'open', meet_time: '19:00', meet_time_manual: true };
eq('meet now badge', L.meetSpotLook(openNow, evening, true).badge, 'Meet now · 7:00 PM');

const overdue = { text: 'Customer A\nSample Cafe', status: 'open', meet_time: '18:00', meet_time_manual: true };
eq('overdue badge', L.meetSpotLook(overdue, evening, true).badge, 'Meet overdue · 6:00 PM');

const noTime = { text: 'Customer A\nSample Cafe', status: 'open' };
eq('no meet time stays amber', L.meetSpotLook(noTime, afternoon, true).badge, 'Meet Spot');
ok('no meet time is not urgent', L.meetSpotLook(noTime, afternoon, true) && !L.meetSpotLook(noTime, afternoon, true).urgent);

const noTimeById = { text: 'Customer A\n$20', status: 'open', meet_spot_id: 'sample-cafe' };
ok('meet_spot_id with no time is a Meet Spot', !!C.postMeetSpot(noTimeById, meets, []));
eq('meet_spot_id with no time stays amber', L.meetSpotLook(noTimeById, afternoon, true).badge, 'Meet Spot');

const noTimeByAlias = { text: 'Customer A\nSample Spot\n$20', status: 'open' };
ok('alias match with no time is a Meet Spot', !!C.postMeetSpot(noTimeByAlias, meets, []));
eq('alias match with no time stays amber', L.meetSpotLook(noTimeByAlias, afternoon, true).badge, 'Meet Spot');

const future = { text: 'Customer A\nSample Cafe', status: 'scheduled', scheduled_for: '2026-12-22', meet_time: '19:10', meet_time_manual: true };
ok('future-day Meet Spot stays amber', L.meetSpotLook(future, evening, true) && !L.meetSpotLook(future, evening, true).urgent);

ok('done Meet Spot returns to normal', L.meetSpotLook({ text: 'Customer A\nSample Cafe', status: 'done', outcome: 'Paid' }, evening, true) == null);
ok('delivered text returns to normal', L.meetSpotLook({ text: 'Delivered Customer A\nSample Cafe', status: 'open' }, evening, true) == null);
ok('non Meet Spot has no look', L.meetSpotLook(openSoon, evening, false) == null);

const cleared = { text: 'Customer A\nSample Cafe\n7:30pm', status: 'open', meet_time: '', meet_time_manual: true };
eq('cleared meet time ignores body time', L.meetTimeOf(cleared, afternoon), null);

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all meet priority checks passed');
