/* Remote Cha-Ching detection, local skip, and payment push payloads.
   Run: node scripts/payment_alerts_test.js */
const fs = require('fs');
const path = require('path');
const A = require('../payment-alerts.js');
const P = require('../dispatch-push.js');
const L = require('../dispatch-logic.js');

global.DspLogic = L;

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

ok('Paid is a payment outcome', A.isPaymentOutcome('Paid'));
ok('Paid e-transfer is a payment outcome', A.isPaymentOutcome('Paid e-transfer'));
ok('Received on Account is a payment outcome', A.isPaymentOutcome('Received on Account'));
ok('Delivered / Owes is not a payment outcome', !A.isPaymentOutcome('Delivered / Owes'));
ok('Delivered is not a payment outcome', !A.isPaymentOutcome('Delivered'));

ok('done Paid post is a Dispatch payment', A.isDispatchPayment({ id: 'p1', status: 'done', outcome: 'Paid' }));
ok('legacy delivered Paid e-transfer is a Dispatch payment', A.isDispatchPayment({ id: 'p2', status: 'delivered', outcome: 'Paid e-transfer' }));
ok('open post is not a Dispatch payment', !A.isDispatchPayment({ id: 'p3', status: 'open', outcome: 'Paid' }));
ok('Delivered / Owes close-out is not a Dispatch payment', !A.isDispatchPayment({ id: 'p4', status: 'done', outcome: 'Delivered / Owes' }));

ok('new Account payment with amount is a payment', A.isAccountPayment({ id: 'e1', acct: 'alex-shop', type: 'payment', payment: 25 }));
ok('zero Account payment is not a payment', !A.isAccountPayment({ id: 'e2', acct: 'alex-shop', type: 'payment', payment: 0 }));
ok('balance edit is not a payment', !A.isAccountPayment({ id: 'e3', acct: 'alex-shop', kind: 'balance_edit', payment: 25 }));
ok('delivery row is not a payment', !A.isAccountPayment({ id: 'e4', acct: 'alex-shop', type: 'delivery', payment: 25, lines: [{ boxes: 1 }] }));

const historicalPosts = [
  { id: 'old-paid', text: 'Alex Park\n$40', status: 'done', outcome: 'Paid' },
  { id: 'open-1', text: 'Sam Rivera\n$25', status: 'open', outcome: '' },
];
const historicalEntries = [
  { id: 'pay-old', acct: 'alex-shop', type: 'payment', payment: 18 },
];

eq('initial Dispatch snapshot does not replay historical Paid posts', A.detectDispatchPayments({}, historicalPosts, { primed: false }).length, 0);
eq('initial Account snapshot does not replay historical payments', A.detectAccountPayments({}, historicalEntries, { primed: false }).length, 0);
eq('combined initial load stays silent', A.detectRemotePayments(
  { dispatch: {}, accounts: {} },
  { posts: historicalPosts, entries: historicalEntries },
  { primed: false }
).length, 0);

const primedDispatch = A.snapshotDispatch(historicalPosts);
const primedAccounts = A.snapshotAccounts(historicalEntries);

const freshIso = new Date().toISOString();
const staleIso = new Date(Date.now() - 20000).toISOString();
const afterPaid = historicalPosts.concat([
  { id: 'open-1', text: 'Sam Rivera\n$25', status: 'done', outcome: 'Paid', updated_at: freshIso, completed_at: freshIso },
]);
const paidEvents = A.detectDispatchPayments(primedDispatch, afterPaid, { primed: true });
eq('remote Dispatch Paid fires once', paidEvents.length, 1);
eq('remote Dispatch Paid id', paidEvents[0].postId, 'open-1');
ok('remote Dispatch Paid summary includes Cha-Ching context', /Paid/.test(paidEvents[0].summary) && /Sam Rivera/.test(paidEvents[0].summary));

const afterWire = historicalPosts.map(p => p.id === 'open-1' ? Object.assign({}, p, { status: 'done', outcome: 'Paid e-transfer', updated_at: freshIso, completed_at: freshIso }) : p);
eq('remote Paid e-transfer fires', A.detectDispatchPayments(primedDispatch, afterWire, { primed: true })[0].outcome, 'Paid e-transfer');

const afterAccountClose = historicalPosts.map(p => p.id === 'open-1' ? Object.assign({}, p, { status: 'done', outcome: 'Received on Account', updated_at: freshIso, completed_at: freshIso }) : p);
eq('remote Received on Account fires', A.detectDispatchPayments(primedDispatch, afterAccountClose, { primed: true })[0].outcome, 'Received on Account');

const afterOwes = historicalPosts.map(p => p.id === 'open-1' ? Object.assign({}, p, { status: 'done', outcome: 'Delivered / Owes' }) : p);
eq('remote Delivered / Owes does not fire Cha-Ching', A.detectDispatchPayments(primedDispatch, afterOwes, { primed: true }).length, 0);

const stillPaid = historicalPosts.map(p => p);
eq('already Paid posts do not fire again', A.detectDispatchPayments(primedDispatch, stillPaid, { primed: true }).length, 0);

A.resetWatcherState();
A.noteLocalDispatchPayment({ id: 'open-1' });
eq('local Dispatch payment is skipped on this phone', A.detectDispatchPayments(primedDispatch, afterPaid, { primed: true }).length, 0);

A.resetWatcherState();
const afterAcct = historicalEntries.concat([
  { id: 'pay-new', acct: 'alex-shop', type: 'payment', payment: 25, at: freshIso },
]);
const acctEvents = A.detectAccountPayments(primedAccounts, afterAcct, {
  primed: true,
  accountNames: { 'alex-shop': 'Alex Shop' },
});
eq('remote Account Payment Received fires once', acctEvents.length, 1);
eq('remote Account payment id', acctEvents[0].entryId, 'pay-new');
ok('remote Account summary includes amount and name', /\$25\.00/.test(acctEvents[0].summary) && /Alex Shop/.test(acctEvents[0].summary));
eq('remote Account payment opens the account posts', acctEvents[0].url, './#/accounts/payposts/alex-shop');

const editedAcct = historicalEntries.map(e => Object.assign({}, e, { payment: 22 }));
eq('editing an existing Account payment does not fire', A.detectAccountPayments(primedAccounts, editedAcct, { primed: true }).length, 0);

A.resetWatcherState();
A.noteLocalAccountPayment({ id: 'pay-new', acct: 'alex-shop' });
eq('local Account payment is skipped on this phone', A.detectAccountPayments(primedAccounts, afterAcct, { primed: true }).length, 0);

A.resetWatcherState();
eq('watcher apply stays silent on the first Dispatch snapshot', A.applyRemoteSnapshot({ posts: historicalPosts }, { play: false }).length, 0);
eq('watcher apply stays silent on the first Account snapshot', A.applyRemoteSnapshot({ entries: historicalEntries }, { play: false }).length, 0);
const remotePaid = A.applyRemoteSnapshot({ posts: afterPaid }, { play: false });
eq('watcher apply fires after a remote Paid close-out', remotePaid.length, 1);
eq('watcher apply does not replay the same Paid close-out', A.applyRemoteSnapshot({ posts: afterPaid }, { play: false }).length, 0);
A.noteLocalAccountPayment({ id: 'pay-new', acct: 'alex-shop' });
eq('watcher apply skips the local Account payment', A.applyRemoteSnapshot({
  entries: afterAcct,
  accountNames: { 'alex-shop': 'Alex Shop' },
}, { play: false }).length, 0);
const remoteAcct = A.applyRemoteSnapshot({
  entries: afterAcct.concat([{ id: 'pay-remote', acct: 'alex-shop', type: 'payment', payment: 12, at: freshIso }]),
  accountNames: { 'alex-shop': 'Alex Shop' },
}, { play: false });
eq('watcher apply fires a later remote Account payment', remoteAcct.length, 1);
eq('later remote Account payment id', remoteAcct[0].entryId, 'pay-remote');

let plays = 0;
global.ChaChing = { play() { plays += 1; throw new Error('blocked'); } };
ok('blocked Cha-Ching playback does not throw', (() => {
  try { A.playRemoteChaChing(); return true; } catch (e) { return false; }
})());
ok('blocked Cha-Ching still attempted playback', plays === 1);

eq('freshness window is 15 seconds', A.FRESH_MS, 15000);
ok('fresh Dispatch payment is inside the window', A.isFreshPayment({ completed_at: freshIso }, Date.now()));
ok('stale Dispatch payment is outside the window', !A.isFreshPayment({ completed_at: staleIso, updated_at: staleIso }, Date.now()));

const stalePaid = historicalPosts.concat([
  { id: 'open-1', text: 'Sam Rivera\n$25', status: 'done', outcome: 'Paid', updated_at: staleIso, completed_at: staleIso },
]);
eq('stale remote Dispatch payment older than 15s never fires Cha-Ching', A.detectDispatchPayments(primedDispatch, stalePaid, { primed: true, now: Date.now() }).length, 0);

const staleAcct = historicalEntries.concat([
  { id: 'pay-stale', acct: 'alex-shop', type: 'payment', payment: 19, at: staleIso },
]);
eq('stale remote Account payment older than 15s never fires Cha-Ching', A.detectAccountPayments(primedAccounts, staleAcct, { primed: true, now: Date.now() }).length, 0);

A.resetWatcherState();
eq('catch-up prime stays silent', A.applyRemoteSnapshot({ posts: historicalPosts, entries: historicalEntries }, { play: false, catchUp: true }).length, 0);
eq('background-resume catch-up never plays a newly seen Paid post', A.applyRemoteSnapshot({ posts: afterPaid }, { play: false, catchUp: true }).length, 0);
eq('after catch-up the same Paid post does not fire on the next live apply', A.applyRemoteSnapshot({ posts: afterPaid }, { play: false }).length, 0);

A.resetWatcherState();
A.applyRemoteSnapshot({ posts: historicalPosts }, { play: false });
const liveFresh = A.applyRemoteSnapshot({ posts: afterPaid }, { play: false });
eq('fresh remote payment while the watcher is live still fires', liveFresh.length, 1);

A.resetWatcherState();
A.applyRemoteSnapshot({ posts: historicalPosts }, { play: false });
A.noteLocalDispatchPayment({ id: 'open-1', status: 'done', outcome: 'Paid', updated_at: freshIso, completed_at: freshIso });
eq('local Dispatch payment never triggers a delayed remote Cha-Ching', A.applyRemoteSnapshot({ posts: afterPaid }, { play: false }).length, 0);
eq('local Dispatch payment stays skipped after the seen snapshot is marked', A.detectDispatchPayments(A.snapshotDispatch(historicalPosts), afterPaid, { primed: true }).length, 0);

A.resetWatcherState();
A.applyRemoteSnapshot({ entries: historicalEntries }, { play: false });
A.noteLocalAccountPayment({ id: 'pay-new', acct: 'alex-shop', type: 'payment', payment: 25, at: freshIso });
eq('local Account payment never triggers a delayed remote Cha-Ching', A.applyRemoteSnapshot({
  entries: afterAcct,
  accountNames: { 'alex-shop': 'Alex Shop' },
}, { play: false }).length, 0);

const payReq = P.buildPaymentPushRequest(remotePaid[0], { senderDeviceId: 'phone-a' });
eq('Dispatch payment push title', payReq.title, 'Cha-Ching!');
ok('Dispatch payment push body includes the summary', /Paid/.test(payReq.preview) && /Sam Rivera/.test(payReq.preview));
eq('Dispatch payment push excludes by sender device field', payReq.senderDeviceId, 'phone-a');
eq('Dispatch payment push kind', payReq.kind, 'payment');

const acctPush = P.buildPaymentPushPayload(P.buildPaymentPushRequest(remoteAcct[0], { senderDeviceId: 'phone-a' }));
eq('Account payment payload title', acctPush.title, 'Cha-Ching!');
ok('Account payment payload body includes Cha-Ching summary', /Payment Received/.test(acctPush.body) && /\$12\.00/.test(acctPush.body));
eq('Account payment payload opens the account', acctPush.url, './#/accounts/payposts/alex-shop');
eq('Account payment payload tag', acctPush.tag, 'payment-acct:alex-shop:pay-remote');

const edge = read('supabase/functions/dispatch-push/index.ts');
ok('Edge Function accepts payment pushes', /kind \|\| ''\) === 'payment'/.test(edge) && /buildPaymentPayload/.test(edge));
ok('Edge Function payment title is Cha-Ching!', /title: input\.title \|\| 'Cha-Ching!'/.test(edge));
ok('Edge Function still skips the sender device', /rec\.deviceId === senderDeviceId/.test(edge));
ok('Edge Function payment pushes do not invent a Dispatch unread badge', /unreadCount: 0/.test(edge));

const sw = read('sw.js');
ok('service worker can open an Account payment notice', /depot-open-url/.test(sw) && /noticeTarget/.test(sw));

const app = read('app.js');
ok('watcher starts for a signed-in session', /PaymentAlerts\.start/.test(app));
ok('watcher stops on sign-out', /PaymentAlerts\.stop/.test(app));
ok('watcher catch-up listens for visibility, pageshow, and focus', /visibilitychange/.test(read('payment-alerts.js')) && /pageshow/.test(read('payment-alerts.js')) && /focus/.test(read('payment-alerts.js')));

function settle(ms) {
  return new Promise(resolve => setTimeout(resolve, ms || 30));
}

(async function () {
  let livePosts = historicalPosts.slice();
  global.S = { user: { id: 'u-alex' } };
  global.dspLoad = async () => livePosts.slice();
  plays = 0;
  global.ChaChing = { play() { plays += 1; } };

  A.stop();
  A.start();
  await settle(40);
  eq('initial watcher load is a silent baseline', plays, 0);

  livePosts = afterPaid.slice();
  await A.tick();
  eq('fresh remote payment while the app is actively visible plays Cha-Ching', plays, 1);

  plays = 0;
  livePosts = afterPaid.concat([
    { id: 'late-paid', text: 'Alex Park\n$40', status: 'done', outcome: 'Paid', updated_at: staleIso, completed_at: staleIso },
  ]);
  await A.tick();
  eq('stale remote payment on a live poll never plays Cha-Ching', plays, 0);

  plays = 0;
  A.requestCatchUp();
  livePosts = livePosts.concat([
    { id: 'catchup-paid', text: 'Sam Rivera\n$22', status: 'done', outcome: 'Paid', updated_at: new Date().toISOString(), completed_at: new Date().toISOString() },
  ]);
  await A.tick();
  eq('visibility-return catch-up sync never plays Cha-Ching', plays, 0);

  plays = 0;
  A.noteLocalDispatchPayment({ id: 'local-paid', status: 'done', outcome: 'Paid', updated_at: new Date().toISOString(), completed_at: new Date().toISOString() });
  livePosts = livePosts.concat([
    { id: 'local-paid', text: 'Jordan Lee\n$60', status: 'done', outcome: 'Paid', updated_at: new Date().toISOString(), completed_at: new Date().toISOString() },
  ]);
  await A.tick();
  eq('local payment never triggers a duplicate remote Cha-Ching on the next poll', plays, 0);

  A.stop();

  if (failed) { console.log(failed + ' failed'); process.exit(1); }
  console.log('all payment alert checks passed');
})().catch(function (err) {
  console.log('FAIL payment alert test crashed — ' + err);
  process.exit(1);
});
