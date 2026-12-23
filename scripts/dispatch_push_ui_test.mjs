/* Browser checks for the Home Dispatch unread badge and the Alerts toggle. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8791;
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
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', err => errors.push(String(err)));
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));

const emptyBadge = await page.evaluate(() => {
  const badge = document.getElementById('home-dispatch-badge');
  return { hidden: !badge || badge.hidden, text: badge ? badge.textContent.trim() : '' };
});
if (!emptyBadge.hidden) fail('home badge stays hidden with no unread posts', JSON.stringify(emptyBadge));
else ok('home Dispatch tile starts with no unread badge');

await page.evaluate(() => {
  window.__store.settings.push({
    key: 'dsp:unread1',
    value: JSON.stringify({
      id: 'unread1',
      text: 'Stop A ready',
      status: 'open',
      created_at: '2026-12-22T18:00:00.000Z',
      updated_at: '2026-12-22T18:00:00.000Z',
    }),
  });
  localStorage.removeItem('depot.dsp.lastSeenDispatchAt');
  return viewHome();
});
await page.waitForFunction(() => {
  const badge = document.getElementById('home-dispatch-badge');
  return badge && !badge.hidden && badge.textContent.trim() === '1';
});
const shown = await page.evaluate(() => {
  const badge = document.getElementById('home-dispatch-badge');
  const tile = document.querySelector('button[data-h="#/dispatch"]');
  const style = badge ? getComputedStyle(badge) : null;
  return {
    text: badge && badge.textContent.trim(),
    hidden: !badge || badge.hidden,
    color: style && style.backgroundColor,
    tile: tile && tile.textContent.trim(),
  };
});
if (shown.hidden || shown.text !== '1' || shown.tile !== 'Dispatch') fail('home tile red badge', JSON.stringify(shown));
else ok('Home Dispatch tile shows a red unread count pill');
if (!/rgb\(\s*229,\s*57,\s*53\s*\)/.test(shown.color || '')) fail('badge is red', shown.color);
else ok('unread pill uses a crisp red background');

await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-push-alerts');
const alertsOff = await page.$eval('#dsp-push-alerts', el => ({
  text: el.textContent.trim(),
  pressed: el.getAttribute('aria-pressed'),
}));
if (alertsOff.pressed !== 'false' || !/Off/.test(alertsOff.text)) fail('alerts toggle starts off', JSON.stringify(alertsOff));
else ok('Dispatch header shows a compact Alerts bell');

await page.evaluate(() => { window.__dspForceIosSafari = true; });
await page.click('#dsp-push-alerts');
await page.waitForSelector('#dsp-push-hint');
const hint = await page.$eval('#dsp-push-hint', el => el.innerText);
if (!/On iPhone, tap Share → Add to Home Screen first, then open Depot from your Home Screen to enable alerts\./.test(hint)) {
  fail('iPhone Home Screen hint', hint);
} else ok('iPhone Safari sees the Add to Home Screen hint');
await page.click('#dsp-push-hint-ok');
await page.waitForFunction(() => !document.getElementById('dsp-push-hint'));

await page.evaluate(() => {
  window.__dspForceIosSafari = false;
  window.Notification = {
    permission: 'granted',
    requestPermission: async () => 'granted',
  };
  const fakeSub = {
    toJSON() { return { endpoint: 'https://push.example.invalid/sub', keys: { p256dh: 'abc', auth: 'def' } }; },
    unsubscribe: async () => true,
  };
  const ready = Promise.resolve({
    pushManager: {
      subscribe: async () => fakeSub,
      getSubscription: async () => fakeSub,
    },
  });
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: {
      register: async () => ready,
      ready,
      addEventListener() {},
    },
  });
});
await page.click('#dsp-push-alerts');
await page.waitForFunction(() => (document.getElementById('dsp-push-alerts') || {}).getAttribute('aria-pressed') === 'true');
const alertsOn = await page.evaluate(() => {
  const btn = document.getElementById('dsp-push-alerts');
  const row = (window.__store.settings || []).find(r => String(r.key || '').indexOf('dsp:push:') === 0);
  let rec = null;
  try { rec = row ? JSON.parse(row.value) : null; } catch (e) { rec = null; }
  return {
    text: btn && btn.textContent.trim(),
    pressed: btn && btn.getAttribute('aria-pressed'),
    stored: localStorage.getItem('depot.dsp.pushOn'),
    key: row && row.key,
    deviceId: rec && rec.deviceId,
    platform: rec && rec.platform,
    hasSub: !!(rec && rec.subscription && rec.subscription.endpoint),
  };
});
if (!/On/.test(alertsOn.text) || alertsOn.pressed !== 'true' || alertsOn.stored !== '1' || !alertsOn.hasSub) {
  fail('enabling alerts', JSON.stringify(alertsOn));
} else ok('Alerts On saves the phone subscription');

await page.click('#dsp-push-alerts');
await page.waitForFunction(() => (document.getElementById('dsp-push-alerts') || {}).getAttribute('aria-pressed') === 'false');
const alertsCleared = await page.evaluate(() => ({
  text: (document.getElementById('dsp-push-alerts') || {}).textContent.trim(),
  stored: localStorage.getItem('depot.dsp.pushOn'),
  rows: (window.__store.settings || []).filter(r => String(r.key || '').indexOf('dsp:push:') === 0).length,
}));
if (!/Off/.test(alertsCleared.text) || alertsCleared.rows !== 0) fail('disabling alerts', JSON.stringify(alertsCleared));
else ok('turning Alerts off removes the saved subscription');

await page.click('#homeBtn');
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
const cleared = await page.evaluate(() => {
  const badge = document.getElementById('home-dispatch-badge');
  return { hidden: !badge || badge.hidden, seen: localStorage.getItem('depot.dsp.lastSeenDispatchAt') };
});
if (!cleared.hidden || !cleared.seen) fail('viewing Dispatch clears the home badge', JSON.stringify(cleared));
else ok('opening Dispatch marks the feed seen and clears the Home badge');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all push ui checks passed');
