/* Logic checks for Dispatch Web Push helpers, unread counts, and payload builder.
   Run: node scripts/dispatch_push_test.js */
const P = require('../dispatch-push.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const mem = {};
global.localStorage = {
  getItem(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
  setItem(k, v) { mem[k] = String(v); },
  removeItem(k) { delete mem[k]; },
};
global.atob = s => Buffer.from(s, 'base64').toString('binary');

eq('frontend keeps the given VAPID public key', P.VAPID_PUBLIC_KEY, 'BHrRIbYUUtRxAdqQjUUy4UBf6Rc8-XfcT7xGp7vw0kGJvn_FM4nCGDZ-yLwRyMfp6dUSChS7pz5PZfGJlL8vTt4');
ok('repo helper does not export a private key', !('VAPID_PRIVATE_KEY' in P) && JSON.stringify(P).indexOf('VAPID_PRIVATE') < 0);

const keyBytes = P.urlBase64ToUint8Array(P.VAPID_PUBLIC_KEY);
ok('VAPID key converts to a byte array', keyBytes instanceof Uint8Array);
eq('uncompressed P-256 public key is 65 bytes', keyBytes.length, 65);
eq('VAPID key starts with the uncompressed point marker', keyBytes[0], 4);

const padded = P.urlBase64ToUint8Array('AQ');
eq('short base64url still converts', padded.length, 1);
eq('short base64url value', padded[0], 1);

eq('preview uses the first non-empty line', P.previewSnippet('  \nStop ready\nsecond line'), 'Stop ready');
eq('empty preview falls back', P.previewSnippet(''), 'New Dispatch post');
ok('long preview is shortened', P.previewSnippet('A'.repeat(90)).length <= 80);

const posts = [
  { id: 'a', text: 'Stop A', status: 'open', created_at: '2026-12-22T18:00:00.000Z' },
  { id: 'b', text: 'Stop B', status: 'circle', created_at: '2026-12-22T18:05:00.000Z' },
  { id: 'c', text: 'Stop C', status: 'done', created_at: '2026-12-22T18:10:00.000Z' },
  { id: 'd', text: 'Stop D', status: 'scheduled', created_at: '2026-12-22T18:15:00.000Z' },
  { id: 'e', text: 'Stop E', status: 'open', created_at: '2026-12-22T17:00:00.000Z' },
];
eq('unread count includes newer active posts only', P.unreadDispatchCount(posts, '2026-12-22T17:30:00.000Z'), 2);
eq('unread count is zero after the feed was seen', P.unreadDispatchCount(posts, '2026-12-22T19:00:00.000Z'), 0);
eq('missing last seen counts every active post', P.unreadDispatchCount(posts, ''), 3);
ok('done posts are not active', !P.isActiveDispatchPost(posts[2]));
ok('open posts are active', P.isActiveDispatchPost(posts[0]));

P.markDispatchSeen('2026-12-22T19:00:00.000Z');
eq('last seen is stored on this phone', P.lastSeenDispatchAt(), '2026-12-22T19:00:00.000Z');

const req = P.buildDispatchPushRequest({ id: 'p1', text: 'Stop ready\nmore' }, { senderDeviceId: 'device-a' });
eq('push request title', req.title, 'New Dispatch Post');
eq('push request preview is the first line', req.preview, 'Stop ready');
eq('push request keeps the post id', req.postId, 'p1');
eq('push request keeps the sender device', req.senderDeviceId, 'device-a');

const payload = P.buildDispatchPushPayload({ postId: 'p1', title: 'New Dispatch Post', preview: 'Stop ready', unreadCount: 3 });
eq('payload title', payload.title, 'New Dispatch Post');
eq('payload body', payload.body, 'Stop ready');
eq('payload url opens Dispatch', payload.url, './#/dispatch');
eq('payload unread count', payload.unreadCount, 3);
eq('payload tag uses the post id', payload.tag, 'dispatch-p1');

eq('payment preview keeps the summary', P.paymentPreview('Paid · $40.00 · Alex Park'), 'Paid · $40.00 · Alex Park');
eq('empty payment preview falls back', P.paymentPreview(''), 'Cha-Ching! Payment received');
ok('long payment preview is shortened', P.paymentPreview('A'.repeat(90)).length <= 80);

const payReq = P.buildPaymentPushRequest({
  id: 'dsp:p9',
  summary: 'Paid e-transfer · $25.00 · Sam Rivera',
  url: './#/dispatch',
}, { senderDeviceId: 'device-a' });
eq('payment push request kind', payReq.kind, 'payment');
eq('payment push request title', payReq.title, 'Cha-Ching!');
eq('payment push request preview', payReq.preview, 'Paid e-transfer · $25.00 · Sam Rivera');
eq('payment push request keeps the payment id', payReq.paymentId, 'dsp:p9');
eq('payment push request keeps the sender device', payReq.senderDeviceId, 'device-a');
eq('payment push request opens Dispatch', payReq.url, './#/dispatch');

const acctReq = P.buildPaymentPushRequest({
  id: 'acct:alex-shop:p1',
  summary: 'Payment Received · $25.00 · Alex Shop',
  url: './#/accounts/payposts/alex-shop',
}, { senderDeviceId: 'device-b' });
eq('account payment push opens the account posts', acctReq.url, './#/accounts/payposts/alex-shop');
eq('account payment push title', acctReq.title, 'Cha-Ching!');

const payPayload = P.buildPaymentPushPayload({
  paymentId: 'dsp:p9',
  title: 'Cha-Ching!',
  preview: 'Paid · $40.00 · Alex Park',
  url: './#/dispatch',
});
eq('payment payload title', payPayload.title, 'Cha-Ching!');
eq('payment payload body', payPayload.body, 'Paid · $40.00 · Alex Park');
eq('payment payload url opens Dispatch', payPayload.url, './#/dispatch');
eq('payment payload does not bump the Dispatch unread badge', payPayload.unreadCount, 0);
eq('payment payload tag uses the payment id', payPayload.tag, 'payment-dsp:p9');

eq('push storage key', P.pushKey('device-a'), 'dsp:push:device-a');
ok('push key helper matches the prefix', P.isPushKey('dsp:push:device-a'));
ok('a post key is not a push key', !P.isPushKey('dsp:abc123'));

eq('iPhone user agent is ios', P.detectPlatform({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' }), 'ios');
eq('Android user agent is android', P.detectPlatform({ userAgent: 'Mozilla/5.0 (Linux; Android 14)' }), 'android');
ok('iPhone Safari outside the Home Screen needs the hint', P.needsIosHomeScreen({
  navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', standalone: false },
  matchMedia: () => ({ matches: false }),
}));
ok('Home Screen iPhone does not need the hint', !P.needsIosHomeScreen({
  navigator: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)', standalone: true },
  matchMedia: () => ({ matches: true }),
}));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all push checks passed');
