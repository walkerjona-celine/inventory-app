/* Browser checks that remote payments sound Cha-Ching after the watcher is primed. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8844;
const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
let failed = 0;
const fail = (name, detail) => { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); };
const ok = name => console.log('ok  ' + name);

function waitServer() {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      fetch('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html').then(r => r.ok ? resolve() : retry()).catch(retry);
      function retry() {
        if (Date.now() - start > 8000) reject(new Error('server'));
        else setTimeout(tick, 100);
      }
    };
    tick();
  });
}

await waitServer();
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', err => errors.push(String(err)));
page.on('dialog', async dialog => { await dialog.accept(); });
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.waitForFunction(() => window.PaymentAlerts && PaymentAlerts.watcherState().primedDispatch && PaymentAlerts.watcherState().primedAccounts);

await page.evaluate(() => {
  window.__chaPlays = 0;
  const orig = window.ChaChing && ChaChing.play;
  if (orig) {
    ChaChing.play = function () {
      window.__chaPlays += 1;
      try { return orig.apply(this, arguments); } catch (e) { /* blocked audio still counts */ }
    };
  }
});

const primedPlays = await page.evaluate(async () => {
  await PaymentAlerts.tick();
  return window.__chaPlays;
});
if (primedPlays === 0) ok('primed watcher stays silent on the current snapshot');
else fail('primed watcher stays silent on the current snapshot', String(primedPlays));

await page.evaluate(async () => {
  window.__store.settings.push({
    key: 'dsp:remote-paid',
    value: JSON.stringify({
      id: 'remote-paid',
      text: 'Alex Park\n2 boxes\n$40',
      status: 'done',
      outcome: 'Paid',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
  });
  await PaymentAlerts.tick();
});
const remotePaid = await page.evaluate(() => window.__chaPlays);
if (remotePaid === 1) ok('remote Dispatch Paid sounds Cha-Ching on Home');
else fail('remote Dispatch Paid sounds Cha-Ching on Home', String(remotePaid));

await page.evaluate(async () => { await PaymentAlerts.tick(); });
const replayPaid = await page.evaluate(() => window.__chaPlays);
if (replayPaid === 1) ok('the same remote Paid post does not replay Cha-Ching');
else fail('the same remote Paid post does not replay Cha-Ching', String(replayPaid));

await page.evaluate(() => { location.hash = '#/owe'; });
await page.waitForSelector('#pwo-feed, #pwo-text');
await page.evaluate(async () => {
  window.__store.settings.push({
    key: 'dsp:remote-wire',
    value: JSON.stringify({
      id: 'remote-wire',
      text: 'Sam Rivera\n$25 e-transfer',
      status: 'done',
      outcome: 'Paid e-transfer',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
  });
  await PaymentAlerts.tick();
});
const remoteWire = await page.evaluate(() => window.__chaPlays);
if (remoteWire === 2) ok('remote Paid e-transfer sounds Cha-Ching on People Who Owe');
else fail('remote Paid e-transfer sounds Cha-Ching on People Who Owe', String(remoteWire));

await page.evaluate(async () => {
  window.__store.settings.push({
    key: 'acct:alex-shop',
    value: JSON.stringify({
      id: 'alex-shop',
      name: 'Alex Shop',
      type: 'wholesale',
      mode: 'normal',
      start_balance: 80,
      start_date: '2026-12-01',
    }),
  });
  window.__store.settings.push({
    key: 'acctentry:alex-shop:pay-remote',
    value: JSON.stringify({
      id: 'pay-remote',
      acct: 'alex-shop',
      type: 'payment',
      date: '2026-12-25',
      lines: [],
      payment: 25,
      at: new Date().toISOString(),
    }),
  });
  await PaymentAlerts.tick();
});
const remoteAcct = await page.evaluate(() => window.__chaPlays);
if (remoteAcct === 3) ok('remote Account Payment Received sounds Cha-Ching off the Accounts page');
else fail('remote Account Payment Received sounds Cha-Ching off the Accounts page', String(remoteAcct));

await page.evaluate(() => { location.hash = '#/dispatch'; });
await page.waitForSelector('#dsp-feed');
await page.evaluate(() => {
  window.__chaPlays = 0;
  PaymentAlerts.noteLocalDispatchPayment({ id: 'local-paid' });
  window.__store.settings.push({
    key: 'dsp:local-paid',
    value: JSON.stringify({
      id: 'local-paid',
      text: 'Jordan Lee\n$60',
      status: 'done',
      outcome: 'Paid',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }),
  });
});
await page.evaluate(async () => { await PaymentAlerts.tick(); });
const localSkip = await page.evaluate(() => window.__chaPlays);
if (localSkip === 0) ok('the posting phone does not replay Cha-Ching for its own Dispatch payment');
else fail('the posting phone does not replay Cha-Ching for its own Dispatch payment', String(localSkip));

await page.evaluate(async () => {
  window.__chaPlays = 0;
  PaymentAlerts.stop();
  PaymentAlerts.start();
});
await page.waitForFunction(() => window.PaymentAlerts && PaymentAlerts.watcherState().primedDispatch && PaymentAlerts.watcherState().primedAccounts);
await page.evaluate(async () => { await PaymentAlerts.tick(); });
const reloadPlays = await page.evaluate(() => window.__chaPlays);
if (reloadPlays === 0) ok('reinitializing the watcher does not replay Cha-Ching for payments already on file');
else fail('reinitializing the watcher does not replay Cha-Ching for payments already on file', String(reloadPlays));

await page.evaluate(async () => {
  window.__chaPlays = 0;
  window.__store.settings.push({
    key: 'dsp:stale-paid',
    value: JSON.stringify({
      id: 'stale-paid',
      text: 'Alex Park\n$40',
      status: 'done',
      outcome: 'Paid',
      created_at: new Date(Date.now() - 60000).toISOString(),
      updated_at: new Date(Date.now() - 60000).toISOString(),
      completed_at: new Date(Date.now() - 60000).toISOString(),
    }),
  });
  await PaymentAlerts.tick();
});
const stalePlays = await page.evaluate(() => window.__chaPlays);
if (stalePlays === 0) ok('stale remote Paid older than 15s does not sound Cha-Ching');
else fail('stale remote Paid older than 15s does not sound Cha-Ching', String(stalePlays));

await page.evaluate(async () => {
  window.__chaPlays = 0;
  PaymentAlerts.requestCatchUp();
  window.__store.settings.push({
    key: 'dsp:catchup-paid',
    value: JSON.stringify({
      id: 'catchup-paid',
      text: 'Sam Rivera\n$25',
      status: 'done',
      outcome: 'Paid',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
    }),
  });
  await PaymentAlerts.tick();
});
const catchUpPlays = await page.evaluate(() => window.__chaPlays);
if (catchUpPlays === 0) ok('background-resume catch-up sync does not sound Cha-Ching');
else fail('background-resume catch-up sync does not sound Cha-Ching', String(catchUpPlays));

await page.evaluate(async () => {
  window.__chaPlays = 0;
  window.__store.settings.push({
    key: 'dsp:fresh-paid',
    value: JSON.stringify({
      id: 'fresh-paid',
      text: 'Jordan Lee\n$18',
      status: 'done',
      outcome: 'Paid',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      completed_at: new Date().toISOString(),
    }),
  });
  await PaymentAlerts.tick();
});
const freshLivePlays = await page.evaluate(() => window.__chaPlays);
if (freshLivePlays === 1) ok('fresh remote Paid while the app is visible sounds Cha-Ching');
else fail('fresh remote Paid while the app is visible sounds Cha-Ching', String(freshLivePlays));

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
