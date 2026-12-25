/* Logic checks for Dispatch phase 1. Run: node scripts/dispatch_logic_test.js */
const L = require('../dispatch-logic.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const TODAY = '2026-12-21'; // Monday
const known = ['lee@inventory.local', 'habeeb@inventory.local'];

// Regina clock: UTC-6 in winter and summer, and on US daylight-saving switch days.
eq('winter noon Regina', L.clockLabel(L.reginaParts('2026-12-21T18:00:00Z')), 'Mon Dec 21 · 12:00:00 PM CST');
eq('summer noon Regina', L.clockLabel(L.reginaParts('2026-07-15T18:00:00Z')), 'Wed Jul 15 · 12:00:00 PM CST');
eq('March switch stays CST', L.reginaParts('2026-03-08T08:30:00Z').hour, 2);
eq('November switch stays CST', L.reginaParts('2026-11-01T07:30:00Z').hour, 1);
eq('Regina date rolls at 06:00 UTC', L.reginaParts('2026-12-22T05:30:00Z').iso, '2026-12-21');
eq('Regina date after 06:00 UTC', L.reginaParts('2026-12-22T06:00:00Z').iso, '2026-12-22');

// Schedule parking. Unrecognized text is not a date and does not throw.
eq('tomorrow parks', L.parseSchedule('2 boxes tomorrow for Sam', TODAY), '2026-12-22');
eq('tmrw parks', L.parseSchedule('tmrw Sam', TODAY), '2026-12-22');
eq('Tuesday on Monday', L.parseSchedule('Tuesday 2 boxes for Sam', TODAY), '2026-12-22');
eq('Tuesday on Tuesday stays today', L.parseSchedule('Tuesday 2 boxes', '2026-12-22'), null);
eq('next Tuesday on Tuesday', L.parseSchedule('next Tuesday', '2026-12-22'), '2026-12-29');
eq('last Tuesday is not future', L.parseSchedule('last Tuesday Sam', TODAY), null);
eq('ISO date', L.parseSchedule('hold until 2026-12-25', TODAY), '2026-12-25');
eq('month name', L.parseSchedule('Dec 25 Sam', TODAY), '2026-12-25');
eq('slash month/day', L.parseSchedule('12/25 Sam', TODAY), '2026-12-25');
eq('day/month when first number is a day', L.parseSchedule('25/12 Sam', TODAY), '2026-12-25');
eq('past date rolls to next year', L.parseSchedule('1/5 Sam', TODAY), '2027-01-05');
eq('gibberish is not scheduled', L.parseSchedule('asdf qqq ??? 2 boxes', TODAY), null);
eq('today word is not future', L.parseSchedule('today 2 boxes', TODAY), null);

// Completion-word detector, including the Recieved spelling. Orders are not completions.
ok('Delivered is a completion word', L.looksCompleted('Delivered Sam $40 cash'));
ok('Done is a completion word', L.looksCompleted('Done'));
ok('Paid is a completion word', L.looksCompleted('Paid $80 cash'));
ok('Received is a completion word', L.looksCompleted('Received 2 boxes'));
ok('Recieved is a completion word', L.looksCompleted('Recieved 2 boxes'));
ok('Exchanged is a completion word', L.looksCompleted('Exchanged the return'));
ok('Traded is a completion word', L.looksCompleted('Traded 1 box'));
ok('Completed is a completion word', L.looksCompleted('Completed the stop'));
ok('not delivered stays open', !L.looksCompleted('not delivered yet'));
ok('to be delivered stays open', !L.looksCompleted('to be delivered tomorrow'));
ok('will be delivered stays open', !L.looksCompleted('will be delivered Tuesday'));
ok('pay on delivery stays open', !L.looksCompleted('Order for Sam, pay on delivery'));
ok('deliver to stays open', !L.looksCompleted('Deliver to Sam, 2 boxes'));
ok('shorthand order stays open', !L.looksCompleted('sam 2 r maybe later idk'));

// First-time and time commitment. There is no separate rush flag.
ok('new customer detected', L.looksFirstTime('new customer Sam, 2 boxes'));
ok('first-time detected', L.looksFirstTime('first-time order'));
ok('plain order is not new', !L.looksFirstTime('Sam 2 boxes'));

const afternoon = { iso: TODAY, hour: 14, minute: 0, second: 0, dow: 1, month: 12, day: 21, year: 2026 };
const morning = { iso: TODAY, hour: 8, minute: 0, second: 0, dow: 1, month: 12, day: 21, year: 2026 };
eq('by 3 is 3pm', L.commitmentOf('2 boxes by 3', afternoon).min, 15 * 60);
eq('quantity is not a time', L.commitmentOf('2 boxes for Sam', afternoon), null);
eq('3:30pm', L.commitmentOf('at 3:30pm', afternoon).min, 15 * 60 + 30);
eq('morning by 9 stays 9am', L.commitmentOf('by 9', morning).min, 9 * 60);
eq('afternoon by 9 becomes 9pm', L.commitmentOf('by 9', afternoon).min, 21 * 60);
ok('asap commitment', L.commitmentOf('asap please', afternoon).asap);

const plain = { text: 'Sam 2 boxes', status: 'open', first_time: false, created_at: '2026-12-21T15:00:00Z' };
const fresh = { text: 'new customer Maya', status: 'open', first_time: true, created_at: '2026-12-21T15:10:00Z' };
const leftoverRush = { text: 'Sam 2 boxes', status: 'open', rush: true, first_time: false, created_at: '2026-12-21T15:20:00Z' };
const soon = { text: 'Sam by 3', status: 'open', first_time: false, created_at: '2026-12-21T15:00:00Z' };
const later = { text: 'Sam by 6', status: 'open', first_time: false, created_at: '2026-12-21T15:00:00Z' };
ok('new customer outranks a plain stop', L.priorityScore(fresh, afternoon) > L.priorityScore(plain, afternoon));
ok('a leftover rush flag does not change priority', L.priorityScore(leftoverRush, afternoon) === L.priorityScore(plain, afternoon));
ok('sooner time outranks later time', L.priorityScore(soon, afternoon) > L.priorityScore(later, afternoon));
ok('past due outranks a later stop', L.priorityScore({ text: 'Sam by 1pm', status: 'open' }, afternoon) > L.priorityScore(later, afternoon));
ok('asap outranks a new customer', L.priorityScore({ text: 'asap Sam', status: 'open' }, afternoon) > L.priorityScore(fresh, afternoon));
ok('untimed Meet Spot outranks a plain stop', L.priorityScore({ text: 'Sam 2 boxes', status: 'open', meet_spot_id: 'sample-cafe' }, afternoon) > L.priorityScore(plain, afternoon));
ok('meet_time feeds time-based ordering', L.priorityScore({ text: 'Sam 2 boxes', status: 'open', meet_spot_id: 'sample-cafe', meet_time: '15:00', meet_time_manual: true }, afternoon) > L.priorityScore({ text: 'Sam 2 boxes', status: 'open', meet_spot_id: 'sample-cafe', meet_time: '18:00', meet_time_manual: true }, afternoon));
ok('Paid missing product and total', L.paidMissing('Sam').join(',') === 'product,price or total');
ok('Pick up Cash skips the Paid missing check', L.paidMissing('Pick up Cash').length === 0);
ok('complete Paid post has nothing missing', L.paidMissing('Sam\n2 boxes\n$40').length === 0);
ok('bare $ with no digits is a missing total', L.paidMissing('Jane\n2 CF\n1 CM\n$').join(',') === 'price or total');
ok('customer-name $XX reminder is not the order total', L.paidMissing('Jane $30\n2 CF\n1 CM').join(',') === 'price or total');
ok('Jane $30 plus a bare $ still misses the total', L.paidMissing('Jane $30\n2 CF\n1 CM\n$').join(',') === 'price or total');
ok('real total $90 needs no Paid warning', L.paidMissing('Jane $30\n2 CF\n1 CM\n$90').length === 0);
ok('real total $150 needs no Paid warning', L.paidMissing('Sam\n2 boxes\n$150').length === 0);
ok('real total $625 needs no Paid warning', L.paidMissing('Sam\n2 boxes\n$625').length === 0);

// Feed order: done, scheduled, no-answer, then open by priority.
const feed = [
  { id: 'open-plain', text: 'Sam 2 boxes', status: 'open', first_time: false, created_at: '2026-12-21T16:00:00Z' },
  { id: 'done', text: 'Delivered', status: 'done', completed_at: '2026-12-21T17:00:00Z', created_at: '2026-12-21T15:00:00Z' },
  { id: 'sched', text: 'Tuesday', status: 'scheduled', scheduled_for: '2026-12-22', created_at: '2026-12-21T15:30:00Z' },
  { id: 'circle', text: 'no answer', status: 'circle', circle_at: '2026-12-21T16:10:00Z', created_at: '2026-12-21T15:40:00Z' },
  { id: 'open-new', text: 'new customer Maya', status: 'open', first_time: true, created_at: '2026-12-21T16:05:00Z' },
  { id: 'open-soon', text: 'asap Sam', status: 'open', first_time: false, created_at: '2026-12-21T16:06:00Z' },
];
eq('feed order', L.orderPosts(feed, afternoon).map(p => p.id).join(','), 'done,sched,circle,open-soon,open-new,open-plain');

// Pause keeps the on-screen order even after a first-time flag changes, and appends a new post in its band.
const frozen = ['done', 'sched', 'circle', 'open-plain', 'open-new', 'open-soon'];
const afterFirst = feed.map(p => p.id === 'open-plain' ? Object.assign({}, p, { first_time: true }) : p);
eq('frozen order holds', L.orderPosts(afterFirst, afternoon, frozen).map(p => p.id).join(','), frozen.join(','));
const withNew = afterFirst.concat([{ id: 'fresh', text: 'pasted note', status: 'open', created_at: '2026-12-21T18:00:00Z' }]);
eq('new post appends while paused', L.orderPosts(withNew, afternoon, frozen).map(p => p.id).join(','), frozen.join(',') + ',fresh');
eq('live sort after pause', L.orderPosts(afterFirst, afternoon).map(p => p.id).join(','), 'done,sched,circle,open-soon,open-plain,open-new');

// Scheduled posts surface when the Regina date arrives, and stay parked the day before.
const parked = { id: 'p', text: 'Tuesday', status: 'scheduled', scheduled_for: '2026-12-22', schedule_manual: false };
eq('still parked Monday', L.surfaceDue(parked, '2026-12-21').status, 'scheduled');
const surfaced = L.surfaceDue(parked, '2026-12-22');
eq('surfaces Tuesday', surfaced.status, 'open');
eq('surface keeps the date', surfaced.scheduled_for, '2026-12-22');
eq('surface remembers the day', surfaced.surfaced_on, '2026-12-22');
eq('earlier zone date parks it again', L.resyncForToday(surfaced, '2026-12-21').status, 'scheduled');

// applyText never blocks a post. Typed completion words stay open until Status is tapped.
eq('garbage stays open', L.applyText({ text: 'asdf qqq ???' }, TODAY).status, 'open');
eq('tomorrow order parks', L.applyText({ text: '2 boxes for Sam tomorrow' }, TODAY).status, 'scheduled');
eq('delivered wording stays open', L.applyText({ text: 'Delivered Sam $40 cash' }, TODAY).status, 'open');
eq('paid wording stays open', L.applyText({ text: 'Paid $80 cash' }, TODAY).status, 'open');
eq('paid and owes wording stays open', L.applyText({ text: 'Customer A\nPaid $200, owes $10.' }, TODAY).status, 'open');
eq('done wording stays open', L.applyText({ text: 'Done' }, TODAY).status, 'open');
eq('owes wording stays open', L.applyText({ text: 'Customer A\nowes $10' }, TODAY).status, 'open');
eq('editing paid wording stays open', L.applyText({ text: 'Customer A\nPaid $200, owes $10.', status: 'open' }, TODAY).status, 'open');
eq('status tap still marks done', L.setStatus({ text: 'Customer A\nPaid $200, owes $10.', status: 'open' }, 'close', '2026-12-21T22:10:00Z', 'Paid').status, 'done');
eq('done post stays done when text is edited', L.applyText({ text: 'Customer A\nPaid $200', status: 'done', done_via: 'tap', outcome: 'Paid' }, TODAY).status, 'done');
eq('future completion word parks', L.applyText({ text: 'will be delivered Tuesday' }, TODAY).status, 'scheduled');
eq('new customer flag from text', L.applyText({ text: 'new customer Sam' }, TODAY).first_time, true);
ok('blank post has no rush flag', !('rush' in L.blankPost('paste')) && !('rush_manual' in L.blankPost('paste')));
ok('rush wording does not create a rush flag', !L.applyText({ text: 'rush Sam' }, TODAY).rush);

// Circle back timestamps and resume.
const circled = L.setStatus({ text: 'Sam', status: 'open', circle_count: 0 }, 'circle', '2026-12-21T21:42:00Z');
eq('circle status', circled.status, 'circle');
eq('circle time', circled.circle_at, '2026-12-21T21:42:00Z');
eq('circle count', circled.circle_count, 1);
eq('resume', L.setStatus(circled, 'resume', '2026-12-21T22:00:00Z').status, 'open');
eq('delivered from circle', L.setStatus(circled, 'delivered', '2026-12-21T22:05:00Z').status, 'done');
eq('legacy in_progress reads as open', L.applyText({ text: 'Sam 2 boxes', status: 'in_progress' }, TODAY).status, 'open');
eq('legacy progress reads as open', L.applyText({ text: 'Sam 2 boxes', status: 'progress' }, TODAY).status, 'open');
eq('plain open smart default is Paid', L.smartCloseOutcome('Sam 2 boxes $40'), 'Paid');
eq('e-transfer smart default', L.smartCloseOutcome('Sam $40 e-transfer'), 'Paid e-transfer');
eq('etransfer smart default', L.smartCloseOutcome('Sam etransfer $40'), 'Paid e-transfer');
eq('e-tr smart default', L.smartCloseOutcome('Sam e-tr $40'), 'Paid e-transfer');
eq('emt smart default', L.smartCloseOutcome('Sam emt $40'), 'Paid e-transfer');
eq('owes smart default', L.smartCloseOutcome('Sam owes $40'), 'Delivered / Owes');
eq('will pay smart default', L.smartCloseOutcome('Sam will pay $40'), 'Delivered / Owes');
eq('trade smart default', L.smartCloseOutcome('Sam trade 1 box'), 'Exchanged');
eq('exchange smart default', L.smartCloseOutcome('Sam exchange 1 box'), 'Exchanged');
eq('on account smart default', L.smartCloseOutcome('Sam on account $40'), 'Delivered / On Account');
eq('received on account smart default', L.smartCloseOutcome('Sam received on account $40'), 'Received on Account');
eq('account payment smart default', L.smartCloseOutcome('Sam account payment $40'), 'Received on Account');
eq('on account with paid stays off delivery match', L.smartCloseOutcome('Sam paid on account $40'), 'Paid');
eq('close-out list has Sales triggers plus Done', L.CLOSE_OUTCOMES.join('|'), 'Paid|Paid e-transfer|Delivered / Owes|Delivered / On Account|Received on Account|Exchanged|Delivered|Done');
eq('Delivered / On Account is a close outcome', L.isCloseOutcome('Delivered / On Account'), true);
eq('Done is a close outcome', L.isCloseOutcome('Done'), true);
eq('Delivered / On Account badge', L.doneOutcomeLabel({ status: 'done', outcome: 'Delivered / On Account' }), 'Delivered / On Account');
eq('Done badge', L.doneOutcomeLabel({ status: 'done', outcome: 'Done' }), 'Done');
const paidTap = L.setStatus({ text: 'Sam\n$40', status: 'open' }, 'close', '2026-12-21T22:10:00Z', 'Paid');
eq('Paid tap stores outcome', paidTap.outcome, 'Paid');
eq('sheet Delivered overrides smart Paid', L.setStatus({ text: 'Drop Sam\n$8', status: 'open' }, 'close', '2026-12-21T22:10:00Z', 'Delivered').outcome, 'Delivered');
eq('Paid tap marks done', paidTap.status, 'done');
const doneTap = L.setStatus({ text: 'Memo for Sam', status: 'open' }, 'close', '2026-12-21T22:10:30Z', 'Done');
eq('Done tap stores outcome', doneTap.outcome, 'Done');
eq('Done tap marks done', doneTap.status, 'done');
eq('Done tap keeps the original text', doneTap.text, 'Memo for Sam');
eq('older done badge falls back to Delivered', L.doneOutcomeLabel({ status: 'done' }), 'Delivered');
eq('undo clears outcome', L.setStatus(paidTap, 'reopen', '2026-12-21T22:11:00Z').outcome, '');
eq('undo reopens', L.setStatus(paidTap, 'reopen', '2026-12-21T22:11:00Z').status, 'open');
eq('undo clears Done outcome', L.setStatus(doneTap, 'reopen', '2026-12-21T22:11:30Z').outcome, '');
eq('undo reopens a Done post', L.setStatus(doneTap, 'reopen', '2026-12-21T22:11:30Z').status, 'open');
eq('Paid tap stores completed_at', paidTap.completed_at, '2026-12-21T22:10:00Z');
eq('undo clears completed_at', L.setStatus(paidTap, 'reopen', '2026-12-21T22:11:00Z').completed_at, '');

// Money parsing: cash, expenses, e-transfer, comma amounts, equations, deductions, unit rates, and partial pays.
const money = L.parseMoney('Delivered $200 cash, gas $20, e-transfer $50');
eq('cash parsed', money.cash, 200);
eq('expense parsed', money.expense, 20);
eq('etransfer parsed', money.etransfer, 50);
eq('unlabeled amount ignored', L.parseMoney('Delivered Sam $200').cash, 0);
eq('phone on line 3 does not become cash', L.parseMoney('Maya\n10 River\n306-555-0144\n2 CF\n$40').cash, 0);
eq('labeled cash still parses with a phone on line 3', L.parseMoney('Maya\n10 River\n306-555-0144\n2 CF\n$40 cash').cash, 40);
eq('phone on line 3 is not a schedule date', L.parseSchedule('Maya\n10 River\n306-555-0144\n2 boxes', TODAY), null);
ok('phone on line 3 does not look completed', !L.looksCompleted('Maya\n10 River\n306-555-0144\n2 boxes'));
eq('comma amount stays whole', L.amountsIn('$1,460.00')[0], 1460);
eq('comma thousands stay whole', L.amountsIn('$7,500')[0], 7500);
eq('comma cents stay whole', L.amountsIn('$12,345.50')[0], 12345.5);
eq('plain dollar still parses', L.amountsIn('$80')[0], 80);
eq('plain thousands still parse', L.amountsIn('$1500')[0], 1500);
eq('plain cents still parse', L.amountsIn('$40.50')[0], 40.5);
eq('line 1 price reminder is ignored', L.saleAmount('Customer A $30\n$80'), 80);
eq('equation with comma result', L.saleAmount('$1500 - $40 = $1,460.00'), 1460);
eq('equation with bare result', L.saleAmount('$1500 - $40 = 1460'), 1460);
eq('equation with bare operands', L.saleAmount('1500 - 40 = $1,460'), 1460);
eq('subtraction without equals', L.saleAmount('$1500 - $40'), 1460);
eq('minus wording subtracts', L.saleAmount('$1500 minus $40'), 1460);
eq('commission plus equation uses net once', L.saleAmount("Customer A\nRep A's $40 commission\n$1500 - $40 = $1,460.00"), 1460);
eq('gross plus commission subtracts once', L.saleAmount("Customer B\n$1500\nRep A's $40 commission"), 1460);
eq('already-net line is not reduced again', L.saleAmount("Customer B\n$1500\n$40 commission\n$1460"), 1460);
eq('total line wins over commission', L.saleAmount('Customer B\n$1500\ncommission $40\ntotal $1,460.00'), 1460);
eq('leading minus is a deduction', L.saleAmount('Customer A\n$80\n-$40'), 40);
eq('spaced leading minus is a deduction', L.saleAmount('Customer A\n$80\n- $40'), 40);
eq('unit rate is ignored when total exists', L.saleAmount('Customer A\n2 item @ $40\n$80'), 80);
eq('at-rate without space is ignored', L.saleAmount('Customer A\n2 item @$30\n$80'), 80);
eq('each rate is ignored', L.saleAmount('Customer A\n$30 each\n$80'), 80);
eq('ea rate is ignored', L.saleAmount('Customer A\n$30 ea\n$80'), 80);
eq('per-carton rate is ignored', L.saleAmount('Customer A\n$30 per carton\n$80'), 80);
eq('slash-box rate is ignored', L.saleAmount('Customer B\n$750/box\n$1,500'), 1500);
eq('paid and owes counts paid only', L.saleAmount('Customer A\nPaid $100, Owes $50'), 100);
eq('order paid owes counts paid only', L.saleAmount('Customer A\n$150\nPaid $100\nOwes $50'), 100);
eq('owes from before does not hide paid', L.saleAmount('Customer A\nOwes from before\nPaid $100'), 100);
eq('standalone gas is an expense', L.parseMoney('Gas $40').expense, 40);
eq('standalone gas is not a sale', L.saleAmount('Gas $40'), 0);
eq('comma cash label parses', L.parseMoney('Customer A\n$1,460.00 cash').cash, 1460);
eq('split labeled cash', L.parseMoney('Customer A\n$100 cash\n$50 e-transfer').cash, 100);
eq('split labeled e-transfer', L.parseMoney('Customer A\n$100 cash\n$50 e-transfer').etransfer, 50);

ok('note posts are detected', L.isNote({ kind: 'note', text: 'memo' }) && L.isNote({ is_note: true, text: 'memo' }));
eq('note text with delivered stays a note', L.applyText({ text: 'Delivered sample', kind: 'note', is_note: true }, TODAY).status, 'open');

// Roles. Lee and Habeeb default to Full / Admin. Anyone else defaults to Dispatch only.
eq('Lee default full', L.effectiveAccess(null, 'lee@inventory.local', known).role, 'full');
eq('Habeeb default full', L.effectiveAccess(null, 'Habeeb@inventory.local', known).role, 'full');
eq('unknown default driver', L.effectiveAccess(null, 'sam@inventory.local', known).role, 'driver');
const driver = L.effectiveAccess({ role: 'driver' }, 'lee@inventory.local', known);
ok('driver sees dispatch', L.canSeeSection(driver, 'dispatch'));
ok('driver cannot see inventory', !L.canSeeSection(driver, 'inventory'));
ok('driver cannot see accounts', !L.canSeeSection(driver, 'accounts-any'));
ok('driver cannot see night ends', !L.canSeeSection(driver, 'retail'));
ok('driver cannot see paid to main', !L.canSeeSection(driver, 'mainpay'));
ok('driver cannot see access admin', !L.canSeeSection(driver, 'access'));
ok('driver can change password', L.canSeeSection(driver, 'password'));
eq('driver home buttons', L.homeButtons(driver).map(b => b.section).join(','), 'dispatch');
const full = L.effectiveAccess(null, 'lee@inventory.local', known);
eq('full home includes dispatch', L.homeButtons(full).map(b => b.section).join(','), 'dispatch,retail,inventory,boxtiers,mainpay,wholesale,retailacct');
eq('retail night end sits directly below dispatch', L.homeButtons(full).map(b => b.label).slice(0, 2).join(','), 'Dispatch,Retail Night End');
ok('full can open access', L.canSeeSection(full, 'access'));
const custom = L.effectiveAccess({ role: 'custom', sections: ['dispatch', 'mainpay'] }, 'sam@inventory.local', known);
ok('custom sees paid to main', L.canSeeSection(custom, 'mainpay'));
ok('custom hides retail accounts', !L.canSeeSection(custom, 'retailacct'));

eq('account retail route', L.pageSection('accounts', 'retail'), 'retailacct');
eq('account detail route', L.pageSection('accounts', 'acct'), 'accounts-any');
eq('count route is inventory', L.pageSection('count', '3'), 'inventory');
eq('night end route', L.pageSection('nightend', ''), 'retail');
eq('home route', L.pageSection('', ''), 'home');
eq('dispatch route', L.pageSection('dispatch', ''), 'dispatch');
eq('people who owe route uses dispatch access', L.pageSection('owe', ''), 'dispatch');

eq('two full admins by default', L.fullCount({}, known), 2);
eq('one full admin left', L.fullCount({ 'lee@inventory.local': { role: 'driver' } }, known), 1);
eq('no full admin left', L.fullCount({ 'lee@inventory.local': { role: 'driver' }, 'habeeb@inventory.local': { role: 'dispatcher' } }, known), 0);

// Posts are free text. No location trail fields are part of the blank record.
const blank = L.blankPost('paste');
ok('blank post has no location fields', !('lat' in blank) && !('lng' in blank) && !('base' in blank) && !('trail' in blank) && !('stops' in blank));

// GPS zone lookup. Coordinates stay in the test call; nothing is written anywhere.
eq('Saskatoon is Regina', L.zoneFromCoords(52.1332, -106.6700), 'America/Regina');
eq('Calgary is Edmonton', L.zoneFromCoords(51.0447, -114.0719), 'America/Edmonton');
eq('Winnipeg is Winnipeg', L.zoneFromCoords(49.8954, -97.1384), 'America/Winnipeg');
eq('Saskatoon summer is still CST', L.zoneParts('2026-07-15T18:00:00Z', L.zoneFromCoords(52.1332, -106.6700)).zoneLabel, 'CST');
eq('Saskatoon winter is CST', L.zoneParts('2026-12-21T18:00:00Z', 'America/Regina').zoneLabel, 'CST');
eq('Saskatoon summer hour', L.zoneParts('2026-07-15T18:00:00Z', 'America/Regina').hour, 12);
eq('Calgary July is MDT', L.zoneParts('2026-07-15T18:00:00Z', 'America/Edmonton').zoneLabel, 'MDT');
eq('Winnipeg July is CDT', L.zoneParts('2026-07-15T18:00:00Z', 'America/Winnipeg').zoneLabel, 'CDT');
eq('GPS wins over the browser zone', L.resolveZone({ lat: 51.0447, lon: -114.0719, intlZone: 'America/Regina' }), 'America/Edmonton');
eq('no GPS uses the browser zone', L.resolveZone({ intlZone: 'America/Toronto' }), 'America/Toronto');
eq('no GPS and no browser zone falls back to Regina', L.resolveZone({}), 'America/Regina');
eq('bad browser zone falls back to Regina', L.resolveZone({ intlZone: 'Not/AZone' }), 'America/Regina');
eq('lookup miss uses the browser zone', L.resolveZone({ lat: 0, lon: 0, intlZone: 'America/Toronto' }), 'America/Toronto');
// At 05:30 UTC on July 16, Regina is still July 15 and Winnipeg is already July 16.
const late = '2026-07-16T05:30:00Z';
eq('Regina date at 05:30 UTC in July', L.zoneParts(late, 'America/Regina').iso, '2026-07-15');
eq('Winnipeg date at 05:30 UTC in July', L.zoneParts(late, 'America/Winnipeg').iso, '2026-07-16');
const parkedTomorrow = { id: 'z', status: 'scheduled', scheduled_for: '2026-07-16' };
eq('stays parked on the Regina date', L.surfaceDue(parkedTomorrow, L.zoneParts(late, 'America/Regina').iso).status, 'scheduled');
eq('opens on the Winnipeg date', L.surfaceDue(parkedTomorrow, L.zoneParts(late, 'America/Winnipeg').iso).status, 'open');

const ZONE = 'America/Regina';
const doneToday = { text: 'Customer A\n$40', status: 'done', outcome: 'Paid', created_at: '2026-12-21T18:00:00.000Z', completed_at: '2026-12-21T18:30:00.000Z' };
const doneYesterday = { text: 'Customer B\n$20', status: 'done', outcome: 'Paid', created_at: '2026-12-20T18:00:00.000Z', completed_at: '2026-12-20T19:00:00.000Z' };
const doneBeforeRollover = { text: 'Store C\n$10', status: 'done', outcome: 'Paid', created_at: '2026-12-21T05:30:00.000Z', completed_at: '2026-12-21T05:30:00.000Z' };
ok('today Done can be undone', !L.undoLocked(doneToday, TODAY, ZONE, []));
ok('previous-day Done is locked', L.undoLocked(doneYesterday, TODAY, ZONE, []));
ok('Done before the local date rolls is locked', L.undoLocked(doneBeforeRollover, TODAY, ZONE, []));
ok('open posts are not locked', !L.undoLocked({ text: 'Customer A', status: 'open', created_at: '2026-12-20T18:00:00.000Z' }, TODAY, ZONE, []));
ok('saved Night End locks that day', L.undoLocked(doneToday, TODAY, ZONE, [TODAY]));
ok('Night End records can be objects', L.undoLocked(doneToday, TODAY, ZONE, [{ business_date: TODAY }]));
ok('yesterday Done stays off today feed', L.todayFeedPosts([doneYesterday, doneToday], TODAY, ZONE).every(p => p !== doneYesterday) && L.pastDonePosts([doneYesterday, doneToday], TODAY, ZONE)[0] === doneYesterday);
ok('today Done stays on today feed', L.isTodayDone(doneToday, TODAY, ZONE) && L.todayFeedPosts([doneToday], TODAY, ZONE).length === 1);
ok('yesterday open post stays on today feed', L.todayFeedPosts([{ text: 'Sam open', status: 'open', created_at: '2026-12-20T18:00:00.000Z' }], TODAY, ZONE).length === 1);
ok('carried-over post completed today counts as today Done', L.isTodayDone({ text: 'Sam', status: 'done', created_at: '2026-12-20T18:00:00.000Z', completed_at: '2026-12-21T18:30:00.000Z' }, TODAY, ZONE));
ok('missing completed_at falls back to updated_at', L.postDay({ status: 'done', updated_at: '2026-12-21T18:30:00.000Z', created_at: '2026-12-20T18:00:00.000Z' }, ZONE) === TODAY);
ok('feed rolls to the next local day', L.todayFeedPosts([doneToday], '2026-12-22', ZONE).length === 0 && L.pastDonePosts([doneToday], '2026-12-22', ZONE).length === 1);
eq('local stamp in the dispatch zone', L.localStampValue('2026-12-21T18:05:00.000Z', ZONE), '2026-12-21T12:05');
eq('set time converts back to UTC', L.zonedIso('2026-12-21T12:05', ZONE), '2026-12-21T18:05:00.000Z');

const line = [
  { id: 'a', text: 'Customer A', status: 'open', created_at: '2026-12-21T16:00:00.000Z' },
  { id: 'b', text: 'Customer B', status: 'open', created_at: '2026-12-21T16:10:00.000Z' },
  { id: 'c', text: 'Store C', status: 'open', created_at: '2026-12-21T16:20:00.000Z' },
];
const aboveB = L.insertCreatedAt(line, 'b', 'above');
const belowB = L.insertCreatedAt(line, 'b', 'below');
const aboveA = L.insertCreatedAt(line, 'a', 'above');
const belowC = L.insertCreatedAt(line, 'c', 'below');
ok('insert above sits between the earlier neighbor and the target', Date.parse(aboveB) > Date.parse(line[0].created_at) && Date.parse(aboveB) < Date.parse(line[1].created_at));
ok('insert below sits between the target and the later neighbor', Date.parse(belowB) > Date.parse(line[1].created_at) && Date.parse(belowB) < Date.parse(line[2].created_at));
eq('insert above the first post is one minute earlier', Date.parse(aboveA), Date.parse(line[0].created_at) - 60000);
eq('insert below the last post is one minute later', Date.parse(belowC), Date.parse(line[2].created_at) + 60000);
const inserted = { id: 'n', text: 'Driver', status: 'open', created_at: aboveB };
eq('inserted post sorts into the timeline', L.orderPosts(line.concat([inserted]), afternoon).map(p => p.id).join(','), 'a,n,b,c');

const backdated = L.setStatus({
  text: 'Customer A\n$40', status: 'open', outcome: '', time_manual: true, created_at: '2026-12-20T18:00:00.000Z',
}, 'close', '2026-12-21T18:00:00.000Z', 'Paid');
eq('backdated completion keeps the chosen time', backdated.completed_at, '2026-12-20T18:00:00.000Z');
const untouched = L.setStatus({
  text: 'Store C\n$8', status: 'open', created_at: '2026-12-20T18:00:00.000Z',
}, 'close', '2026-12-21T18:00:00.000Z', 'Paid');
eq('completion without a set time uses now', untouched.completed_at, '2026-12-21T18:00:00.000Z');

const newerCreated = {
  id: 'newer-created', text: 'Alex Park\n2 boxes\n$40', status: 'open',
  created_at: '2026-12-21T22:23:00.000Z', updated_at: '2026-12-21T22:23:00.000Z',
};
const olderCreated = {
  id: 'older-created', text: 'Sam Rivera\n1 box\n$20', status: 'open',
  created_at: '2026-12-21T17:58:00.000Z', updated_at: '2026-12-21T17:58:00.000Z',
};
const newerDone = L.setStatus(newerCreated, 'close', '2026-12-21T22:40:00.000Z', 'Paid');
const olderDone = L.setStatus(olderCreated, 'close', '2026-12-21T22:45:00.000Z', 'Paid');
const stillOpen = { id: 'still-open', text: 'Mina Cole\n1 box\n$15', status: 'open', created_at: '2026-12-21T22:50:00.000Z' };
eq('later completion of an earlier-created post lands at the bottom of Done', L.orderPosts([olderDone, newerDone, stillOpen], afternoon).map(p => p.id).join(','), 'newer-created,older-created,still-open');
eq('Done sorts by completion time ascending', L.orderPosts([
  { id: 'done-late', status: 'done', completed_at: '2026-12-21T21:00:00.000Z', created_at: '2026-12-21T16:00:00.000Z' },
  { id: 'done-early', status: 'done', completed_at: '2026-12-21T18:00:00.000Z', created_at: '2026-12-21T17:00:00.000Z' },
], afternoon).map(p => p.id).join(','), 'done-early,done-late');
const undoneOlder = L.setStatus(olderDone, 'reopen', '2026-12-21T22:46:00.000Z');
eq('undo clears the earlier completion stamp', undoneOlder.completed_at, '');
const redoneOlder = L.setStatus(undoneOlder, 'close', '2026-12-21T22:50:00.000Z', 'Paid');
eq('re-completing updates completion order to the bottom', L.orderPosts([redoneOlder, newerDone], afternoon).map(p => p.id).join(','), 'newer-created,older-created');
eq('re-complete stores the new completed_at', redoneOlder.completed_at, '2026-12-21T22:50:00.000Z');
const legacyEarly = { id: 'legacy-early', status: 'done', updated_at: '2026-12-21T18:10:00.000Z', created_at: '2026-12-21T17:00:00.000Z' };
const legacyLate = { id: 'legacy-late', status: 'done', created_at: '2026-12-21T19:10:00.000Z' };
const stampedDone = { id: 'stamped-done', status: 'done', completed_at: '2026-12-21T20:00:00.000Z', created_at: '2026-12-21T16:30:00.000Z' };
eq('legacy Done posts without completed_at still sort', L.orderPosts([stampedDone, legacyLate, legacyEarly], afternoon).map(p => p.id).join(','), 'legacy-early,legacy-late,stamped-done');
eq('legacy completion stamp falls back to updated_at then created_at', L.completionStamp(legacyEarly) + '|' + L.completionStamp(legacyLate), '2026-12-21T18:10:00.000Z|2026-12-21T19:10:00.000Z');
const pastEarly = { id: 'past-early', status: 'done', completed_at: '2026-12-20T18:00:00.000Z', created_at: '2026-12-20T17:00:00.000Z' };
const pastLate = { id: 'past-late', status: 'done', completed_at: '2026-12-20T21:00:00.000Z', created_at: '2026-12-20T16:00:00.000Z' };
const pastLegacy = { id: 'past-legacy', status: 'done', updated_at: '2026-12-20T19:30:00.000Z', created_at: '2026-12-20T15:00:00.000Z' };
eq('past days Done sorts by completion time ascending', L.pastDonePosts([pastLate, pastLegacy, pastEarly], TODAY, ZONE).map(p => p.id).join(','), 'past-early,past-legacy,past-late');

// Edit post save uses the same parkPost rules as the Future Post sheet.
const openStop = { id: 'edit-park', text: 'Customer A\n$20', status: 'open', created_at: '2026-12-21T18:00:00.000Z' };
const parkedFromEdit = L.parkPost(L.applyText(openStop, TODAY), '2026-12-22', TODAY, '2026-12-21T18:05:00.000Z');
eq('edit park to tomorrow sets scheduled', parkedFromEdit.status, 'scheduled');
eq('edit park to tomorrow keeps the date', parkedFromEdit.scheduled_for, '2026-12-22');
ok('edit park to tomorrow is manual', parkedFromEdit.schedule_manual === true);
const laterDay = L.parkPost(parkedFromEdit, '2026-12-24', TODAY, '2026-12-21T18:06:00.000Z');
eq('edit reschedule keeps scheduled', laterDay.status, 'scheduled');
eq('edit reschedule moves the date', laterDay.scheduled_for, '2026-12-24');
const keptManual = L.applyText(Object.assign({}, laterDay, { text: 'Customer A\n$24' }), TODAY);
eq('saving text keeps a manual future date', keptManual.status, 'scheduled');
eq('saving text keeps the chosen date', keptManual.scheduled_for, '2026-12-24');
const backToday = L.parkPost(L.applyText(Object.assign({}, laterDay, { text: 'Customer A tomorrow' }), TODAY), '', TODAY, '2026-12-21T18:07:00.000Z');
eq('moving back to today opens the post', backToday.status, 'open');
eq('moving back to today clears the date', backToday.scheduled_for, '');
ok('moving back to today clears the manual flag', backToday.schedule_manual === false);
const todayWins = L.parkPost(L.applyText({ text: 'Customer A tomorrow', status: 'scheduled', scheduled_for: '2026-12-22' }, TODAY), '', TODAY, '2026-12-21T18:08:00.000Z');
eq('explicit Today after save stays open', todayWins.status, 'open');
const sameSheetPark = L.parkPost(openStop, '2026-12-22', TODAY, '2026-12-21T18:09:00.000Z');
eq('sheet park and edit park share status', sameSheetPark.status, parkedFromEdit.status);
eq('sheet park and edit park share the date', sameSheetPark.scheduled_for, parkedFromEdit.scheduled_for);
ok('sheet park and edit park share the manual flag', sameSheetPark.schedule_manual === parkedFromEdit.schedule_manual);

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
