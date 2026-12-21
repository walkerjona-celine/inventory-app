/* Browser checks for 5-second toast pop-ups and tap-to-dismiss. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8771;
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
await page.waitForFunction(() => typeof toast === 'function' && typeof dspToast === 'function');

const shown = await page.evaluate(() => {
  const delays = [];
  const orig = window.setTimeout;
  window.setTimeout = (fn, ms, ...args) => {
    delays.push(ms);
    return orig(fn, ms, ...args);
  };
  toast('Saved');
  window.setTimeout = orig;
  const t = document.getElementById('toast');
  return {
    hidden: t.hidden,
    text: t.textContent,
    delay: delays.find(ms => ms === 5000) || delays[0],
    pointer: getComputedStyle(t).pointerEvents,
  };
});
if (shown.hidden || shown.text !== 'Saved' || shown.delay !== 5000 || shown.pointer !== 'auto') fail('toast default 5s', JSON.stringify(shown));
else ok('toast stays up with a 5000 ms default and can receive taps');

await delay(2800);
const stillUp = await page.evaluate(() => {
  const t = document.getElementById('toast');
  return { hidden: t.hidden, text: t.textContent };
});
if (stillUp.hidden || stillUp.text !== 'Saved') fail('toast still visible after 2.8s', JSON.stringify(stillUp));
else ok('toast is still visible after the old 2.5 s hide time');

await page.click('#toast');
const tapped = await page.evaluate(() => {
  const t = document.getElementById('toast');
  return { hidden: t.hidden, timer: t._h || 0 };
});
if (!tapped.hidden || tapped.timer) fail('tap dismisses toast', JSON.stringify(tapped));
else ok('tapping the toast hides it and clears the auto-hide timer');

await page.evaluate(() => toast('First'));
await delay(200);
await page.click('#toast');
await page.evaluate(() => toast('Second'));
await delay(4900);
const afterCancel = await page.evaluate(() => {
  const t = document.getElementById('toast');
  return { hidden: t.hidden, text: t.textContent };
});
if (afterCancel.hidden || afterCancel.text !== 'Second') fail('cancelled timer must not hide later toast', JSON.stringify(afterCancel));
else ok('a dismissed toast timer does not hide the next toast');

await page.evaluate(() => toast('Reset A'));
await delay(3000);
await page.evaluate(() => dspToast('Reset B'));
await delay(2500);
const reset = await page.evaluate(() => {
  const t = document.getElementById('toast');
  return { hidden: t.hidden, text: t.textContent };
});
if (reset.hidden || reset.text !== 'Reset B') fail('new toast resets 5s timer', JSON.stringify(reset));
else ok('a new toast resets the 5 s timer cleanly');

await delay(2700);
const resetDone = await page.evaluate(() => document.getElementById('toast').hidden);
if (!resetDone) fail('reset toast hides after 5s');
else ok('the reset toast hides after its own 5 s');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all toast ui checks passed');
