/* Browser checks that Paid and Account payments request the cha-ching clip. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8842;
const ARTIFACTS = '/opt/cursor/artifacts';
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
fs.mkdirSync(ARTIFACTS, { recursive: true });
const clip = await fetch('http://127.0.0.1:' + PORT + '/sounds/cha-ching.mp3');
if (clip.ok && Number(clip.headers.get('content-length') || 0) > 1000) ok('harness server serves sounds/cha-ching.mp3');
else fail('harness server serves sounds/cha-ching.mp3', String(clip.status));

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
const resolved = await page.evaluate(async () => {
  const url = window.ChaChing ? ChaChing.soundUrl() : '';
  let status = 0;
  try { status = (await fetch(url)).status; } catch (e) { status = 0; }
  return { url, status };
});
if (/\/sounds\/cha-ching\.mp3/.test(resolved.url) && resolved.url.indexOf('/scripts/sounds/') < 0 && resolved.status === 200)
  ok('harness resolves cha-ching.mp3 beside sounds.js');
else fail('harness resolves cha-ching.mp3 beside sounds.js', JSON.stringify(resolved));

await page.evaluate(() => {
  window.__chaPlays = 0;
  window.__chaSrc = [];
  const orig = window.ChaChing && ChaChing.play;
  if (orig) {
    ChaChing.play = function () {
      window.__chaPlays += 1;
      window.__chaSrc.push(ChaChing.soundUrl());
      try { return orig.apply(this, arguments); } catch (e) { /* blocked audio still counts */ }
    };
  }
  const NativeAudio = window.Audio;
  window.Audio = function (src) {
    const audio = src ? new NativeAudio(src) : new NativeAudio();
    const play = audio.play.bind(audio);
    audio.play = function () {
      window.__audioPlays = (window.__audioPlays || 0) + 1;
      return play().catch(() => {});
    };
    return audio;
  };
});

await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-feed');

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}

async function closeWith(text, outcome) {
  await page.evaluate((needle) => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === needle);
    el.querySelector('button.dsp-status').click();
  }, text);
  await page.waitForSelector('#dsp-close-menu');
  await page.evaluate((chosen) => {
    const opt = [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === chosen);
    opt.click();
  }, outcome);
  await delay(80);
  await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
  await delay(80);
}

await post('Alex Park\n2 boxes\n$40');
await post('Sam Rivera\n$25 e-transfer');
await post('Pick up Cash\nJordan Lee\n$60');
await post('Morgan Blake\n$12 account payment');
await post('Riley Chen\n$15 owes');
await post('Taylor Quinn\n$18 on account');
await post('Jamie Cole\n$9 trade');
await post('Avery Shaw\n2 boxes\n$30');
await post('Drew Patel\n1 box\n$10');

const plays0 = await page.evaluate(() => window.__chaPlays);
await closeWith('Alex Park\n2 boxes\n$40', 'Paid');
const paidPlay = await page.evaluate(() => ({
  plays: window.__chaPlays,
  src: (window.__chaSrc || []).slice(-1)[0] || '',
  badge: (([...document.querySelectorAll('#dsp-feed article')].find(node => /Alex Park/.test(node.innerText || '')) || {}).innerText || ''),
}));
if (paidPlay.plays === plays0 + 1 && /cha-ching\.mp3/.test(paidPlay.src) && /Paid/.test(paidPlay.badge))
  ok('Marking a delivery Paid plays cha-ching');
else fail('Marking a delivery Paid plays cha-ching', JSON.stringify(paidPlay));
await page.screenshot({ path: ARTIFACTS + '/dispatch_paid_cha_ching.png' });

await closeWith('Sam Rivera\n$25 e-transfer', 'Paid e-transfer');
const wirePlay = await page.evaluate(() => window.__chaPlays);
if (wirePlay === paidPlay.plays + 1) ok('Paid e-transfer plays cha-ching');
else fail('Paid e-transfer plays cha-ching', String(wirePlay));

await closeWith('Pick up Cash\nJordan Lee\n$60', 'Paid');
const cashPlay = await page.evaluate(() => window.__chaPlays);
if (cashPlay === wirePlay + 1) ok('Cash pickup Paid plays cha-ching');
else fail('Cash pickup Paid plays cha-ching', String(cashPlay));

await closeWith('Morgan Blake\n$12 account payment', 'Received on Account');
const accountPlay = await page.evaluate(() => window.__chaPlays);
if (accountPlay === cashPlay + 1) ok('Received on Account plays cha-ching');
else fail('Received on Account plays cha-ching', String(accountPlay));
await page.screenshot({ path: ARTIFACTS + '/dispatch_received_on_account_cha_ching.png' });

await closeWith('Riley Chen\n$15 owes', 'Delivered / Owes');
const owesPlay = await page.evaluate(() => window.__chaPlays);
if (owesPlay === accountPlay) ok('Delivered / Owes does not play cha-ching');
else fail('Delivered / Owes does not play cha-ching', String(owesPlay));

await closeWith('Taylor Quinn\n$18 on account', 'Delivered / On Account');
await closeWith('Jamie Cole\n$9 trade', 'Exchanged');
await closeWith('Avery Shaw\n2 boxes\n$30', 'Delivered');
await closeWith('Drew Patel\n1 box\n$10', 'Done');
const silentPlay = await page.evaluate(() => window.__chaPlays);
if (silentPlay === owesPlay) ok('Delivered / On Account, Exchanged, Delivered, and Done do not play cha-ching');
else fail('Delivered / On Account, Exchanged, Delivered, and Done do not play cha-ching', String(silentPlay));

await page.evaluate(() => {
  window.ChaChing.play = function () { throw new Error('muted'); };
});
await post('Casey Ng\n1 box\n$20');
await closeWith('Casey Ng\n1 box\n$20', 'Paid');
const mutedPaid = await page.evaluate(() => {
  const stored = window._dspHandle.getState().posts.find(p => /Casey Ng/.test(p.text || ''));
  return stored && stored.status === 'done' && stored.outcome === 'Paid';
});
if (mutedPaid) ok('Paid still saves when cha-ching playback throws');
else fail('Paid still saves when cha-ching playback throws');

await page.evaluate(() => {
  window.__chaPlays = 0;
  const orig = ChaChing.play;
  ChaChing.play = function () {
    window.__chaPlays += 1;
    try { return orig.apply(this, arguments); } catch (e) {}
  };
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
});

await page.evaluate(() => { location.hash = '#/accounts/acct/alex-shop'; });
await page.waitForFunction(() => /New Payment/.test(document.getElementById('app').innerText || ''));
await page.screenshot({ path: ARTIFACTS + '/account_page_new_payment.png' });
await page.click('button[data-h="#/accounts/payment/alex-shop?back=acct"]');
await page.waitForSelector('#ae-pay');
await page.$eval('#ae-pay', el => { el.value = '25.00'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#ae-save');
await delay(120);
const payPlay = await page.evaluate(() => ({
  plays: window.__chaPlays,
  hash: location.hash,
  saved: (window.__store.settings || []).some(r => String(r.key || '').indexOf('acctentry:alex-shop:') === 0 && /"payment":25/.test(r.value || '')),
}));
if (payPlay.plays === 1 && payPlay.saved) ok('Account Payment Received plays cha-ching and saves');
else fail('Account Payment Received plays cha-ching and saves', JSON.stringify(payPlay));
await page.screenshot({ path: ARTIFACTS + '/account_payment_saved.png' });

await page.evaluate(() => { location.hash = '#/owe'; });
await page.waitForSelector('#pwo-feed, #pwo-text');
const pwoPaid = await page.evaluate(() => [...document.querySelectorAll('#app button')].some(btn => /^Paid$/i.test((btn.textContent || '').trim())));
if (!pwoPaid) ok('People Who Owe has no Paid button');
else fail('People Who Owe has no Paid button');
await page.screenshot({ path: ARTIFACTS + '/people_who_owe_no_paid.png' });

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
