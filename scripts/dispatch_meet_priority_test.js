/* Meet Spot time parsing and Blue / Yellow / Red priority look. Run: node scripts/dispatch_meet_priority_test.js */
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
ok('open Meet Spot more than 60m away stays blue', farLook && farLook.tone === 'blue' && !farLook.urgent && farLook.badge === 'Meet Spot · 8:30 PM');

const openSoon = { text: 'Customer A\nSample Cafe', status: 'open', meet_time: '19:30', meet_time_manual: true };
const soonLook = L.meetSpotLook(openSoon, evening, true);
ok('open Meet Spot 16-60m away turns yellow', soonLook && soonLook.tone === 'yellow' && !soonLook.urgent && soonLook.badge === 'Meet Spot · In 30 min · 7:30 PM');

const openClose = { text: 'Customer A\nSample Cafe', status: 'open', meet_time: '19:12', meet_time_manual: true };
const closeLook = L.meetSpotLook(openClose, evening, true);
ok('open Meet Spot within 15m turns red', closeLook && closeLook.tone === 'red' && closeLook.urgent && closeLook.badge === 'Meet Spot · In 12 min · 7:12 PM');

const openNow = { text: 'Customer A\nSample Cafe', status: 'open', meet_time: '19:00', meet_time_manual: true };
eq('meet now badge', L.meetSpotLook(openNow, evening, true).badge, 'Meet Spot · Now · 7:00 PM');
eq('meet now is red', L.meetSpotLook(openNow, evening, true).tone, 'red');

const overdue = { text: 'Customer A\nSample Cafe', status: 'open', meet_time: '18:00', meet_time_manual: true };
eq('overdue badge', L.meetSpotLook(overdue, evening, true).badge, 'Meet Spot · Overdue · 6:00 PM');
eq('overdue is red', L.meetSpotLook(overdue, evening, true).tone, 'red');

const noTime = { text: 'Customer A\nSample Cafe', status: 'open' };
eq('no meet time stays blue', L.meetSpotLook(noTime, afternoon, true).badge, 'Meet Spot');
eq('no meet time tone is blue', L.meetSpotLook(noTime, afternoon, true).tone, 'blue');
ok('no meet time is not urgent', L.meetSpotLook(noTime, afternoon, true) && !L.meetSpotLook(noTime, afternoon, true).urgent);

const noTimeById = { text: 'Customer A\n$20', status: 'open', meet_spot_id: 'sample-cafe' };
ok('meet_spot_id with no time is a Meet Spot', !!C.postMeetSpot(noTimeById, meets, []));
eq('meet_spot_id with no time stays blue', L.meetSpotLook(noTimeById, afternoon, true).badge, 'Meet Spot');

const noTimeByAlias = { text: 'Customer A\nSample Spot\n$20', status: 'open' };
ok('alias match with no time is a Meet Spot', !!C.postMeetSpot(noTimeByAlias, meets, []));
eq('alias match with no time stays blue', L.meetSpotLook(noTimeByAlias, afternoon, true).badge, 'Meet Spot');

const future = { text: 'Customer A\nSample Cafe', status: 'scheduled', scheduled_for: '2026-12-22', meet_time: '19:10', meet_time_manual: true };
ok('future-day Meet Spot has no priority look', L.meetSpotLook(future, evening, true) == null);
ok('future-day Meet Spot with no time has no priority look', L.meetSpotLook({ text: 'Customer A\nSample Cafe', status: 'scheduled', scheduled_for: '2026-12-22' }, evening, true) == null);
const dueTodayMeet = { text: 'Customer A\nSample Cafe', status: 'open', scheduled_for: '2026-12-21', surfaced_on: '2026-12-21', meet_time: '19:10', meet_time_manual: true };
ok('same-day Meet Spot still gets a look', L.meetSpotLook(dueTodayMeet, evening, true) && L.meetSpotLook(dueTodayMeet, evening, true).meet && L.meetSpotLook(dueTodayMeet, evening, true).tone === 'red');

ok('done Meet Spot returns to normal', L.meetSpotLook({ text: 'Customer A\nSample Cafe', status: 'done', outcome: 'Paid' }, evening, true) == null);
ok('delivered wording on an open Meet Spot still gets a look', L.meetSpotLook({ text: 'Delivered Customer A\nSample Cafe', status: 'open' }, evening, true) && L.meetSpotLook({ text: 'Delivered Customer A\nSample Cafe', status: 'open' }, evening, true).tone === 'blue');

const timedFar = { text: 'Customer B\n$15', status: 'open', meet_time: '17:00', meet_time_manual: true };
const timedFarLook = L.meetSpotLook(timedFar, afternoon, false);
ok('timed post more than 60m away stays blue', timedFarLook && timedFarLook.tone === 'blue' && !timedFarLook.meet && timedFarLook.badge === 'Meet Time · 5:00 PM');

const timedFuture = { text: 'Customer B\n$15', status: 'scheduled', scheduled_for: '2026-12-22', meet_time: '11:00', meet_time_manual: true };
ok('future-day timed post has no priority look', L.meetSpotLook(timedFuture, evening, false) == null);

const timedFutureSoonClock = { text: 'Customer B\n$15', status: 'scheduled', scheduled_for: '2026-12-22', meet_time: '19:10', meet_time_manual: true };
ok('future-day timed post has no look even when the clock time is soon', L.meetSpotLook(timedFutureSoonClock, evening, false) == null);

const timedDueToday = { text: 'Customer B\n$15', status: 'open', scheduled_for: '2026-12-21', surfaced_on: '2026-12-21', meet_time: '11:00', meet_time_manual: true };
const timedDueTodayLook = L.meetSpotLook(timedDueToday, evening, false);
ok('same-day timed post still gets Meet Time styling', timedDueTodayLook && timedDueTodayLook.timed && !timedDueTodayLook.meet && timedDueTodayLook.tone === 'red' && timedDueTodayLook.badge === 'Overdue · 11:00 AM');

const timedDueTodayFar = { text: 'Customer B\n$15', status: 'open', scheduled_for: '2026-12-21', surfaced_on: '2026-12-21', meet_time: '23:00', meet_time_manual: true };
ok('same-day timed post more than 60m away stays blue', L.meetSpotLook(timedDueTodayFar, evening, false) && L.meetSpotLook(timedDueTodayFar, evening, false).tone === 'blue' && L.meetSpotLook(timedDueTodayFar, evening, false).badge === 'Meet Time · 11:00 PM');

const timedTodaySoon = { text: 'Customer B\n$15', status: 'open', meet_time: '19:42', meet_time_manual: true };
ok('today timed post within 60m stays yellow', L.meetSpotLook(timedTodaySoon, evening, false) && L.meetSpotLook(timedTodaySoon, evening, false).tone === 'yellow');

const timedSoon = { text: 'Customer B\n$15', status: 'open', meet_time: '19:42', meet_time_manual: true };
const timedSoonLook = L.meetSpotLook(timedSoon, evening, false);
ok('timed post within 60m counts down in yellow', timedSoonLook && timedSoonLook.tone === 'yellow' && timedSoonLook.badge === 'In 42 min · 7:42 PM');

const timedClose = { text: 'Customer B\n$15', status: 'open', meet_time: '19:10', meet_time_manual: true };
const timedCloseLook = L.meetSpotLook(timedClose, evening, false);
ok('timed post within 15m turns red', timedCloseLook && timedCloseLook.tone === 'red' && timedCloseLook.urgent && timedCloseLook.badge === 'In 10 min · 7:10 PM');

ok('plain post has no look', L.meetSpotLook({ text: 'Customer B\n$15', status: 'open' }, evening, false) == null);
ok('non Meet Spot with a meet time gets a timed look', L.meetSpotLook(openSoon, evening, false) && L.meetSpotLook(openSoon, evening, false).tone === 'yellow');

const cleared = { text: 'Customer A\nSample Cafe\n7:30pm', status: 'open', meet_time: '', meet_time_manual: true };
eq('cleared meet time ignores body time', L.meetTimeOf(cleared, afternoon), null);

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all meet priority checks passed');
