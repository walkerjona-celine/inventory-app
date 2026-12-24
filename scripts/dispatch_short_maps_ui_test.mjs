/* Browser checks for pasting short Maps links onto Customer Cards and Meet Spots. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8814;
const SHORT = 'https://maps.app.goo.gl/sampleRiverPin';
const FULL = 'https://www.google.com/maps/@50.123456,-104.654321,17z';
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

async function pasteValue(page, selector, value) {
  await page.$eval(selector, (el, next) => {
    el.focus();
    el.value = next;
    el.dispatchEvent(new Event('paste', { bubbles: true }));
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

await waitServer();
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
const nativeClick = page.click.bind(page);
page.click = async (selector, options) => {
  if (selector !== '#toast') {
    await page.evaluate(() => {
      const t = document.getElementById('toast');
      if (t && !t.hidden) t.click();
    }).catch(() => {});
  }
  return nativeClick(selector, options);
};
const errors = [];
page.on('pageerror', err => errors.push(String(err)));
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');

await page.evaluate(() => {
  window.__mapsCalls = 0;
  window.__store.nextMapsResolve = {
    ok: true,
    lat: 50.123456,
    lng: -104.654321,
    address: '123 River Ave, Sample Town, SK',
    resolved_url: 'https://www.google.com/maps/@50.123456,-104.654321,17z',
  };
  const real = window.__dspResolveMapsLink;
  window.__dspResolveMapsLink = async (url) => {
    window.__mapsCalls += 1;
    window.__store.lastMapsUrl = url;
    await new Promise(r => setTimeout(r, 40));
    return real(url);
  };
});

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-address');
await page.type('#sheet-first', 'Sam');
await page.type('#sheet-last', 'Rivera');
await pasteValue(page, '#sheet-address', SHORT);
await page.waitForFunction(() => /Resolving maps link/.test((document.querySelector('.dsp-maps-status') || {}).textContent || '') || /123 River Ave/.test((document.getElementById('sheet-address') || {}).value || ''));
await page.waitForFunction(() => /123 River Ave, Sample Town, SK/.test((document.getElementById('sheet-address') || {}).value || ''));
const streetPaste = await page.evaluate(() => ({
  address: document.getElementById('sheet-address').value,
  pin: document.getElementById('sheet-pin').value,
  status: (document.querySelector('.dsp-maps-status') || {}).textContent || '',
  calls: window.__mapsCalls,
  url: window.__store.lastMapsUrl,
}));
if (streetPaste.address !== '123 River Ave, Sample Town, SK' || !/50\.123456/.test(streetPaste.pin) || !/-104\.654321/.test(streetPaste.pin) || streetPaste.calls < 1 || streetPaste.url !== SHORT) {
  fail('street short maps paste', JSON.stringify(streetPaste));
} else ok('Pasting a short Maps link into Customer Street address fills the readable address and pin');

await page.click('#sheet-save');
await page.waitForFunction(() => [...document.querySelectorAll('.dsp-cust h2')].some(el => el.textContent === 'Sam Rivera'));
const savedStreet = await page.evaluate(() => {
  const row = window.__store.settings.find(r => String(r.key).startsWith('dsp:cust:') && /Sam Rivera/.test(r.value));
  return row ? row.value : '';
});
if (!/123 River Ave, Sample Town, SK/.test(savedStreet) || !/50\.123456/.test(savedStreet) || !/-104\.654321/.test(savedStreet) || /maps\.app\.goo\.gl/.test(savedStreet)) {
  fail('saved customer after street paste', savedStreet.slice(0, 240));
} else ok('Saving the Customer Card keeps the resolved street address and coordinates');

await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-pin');
await page.type('#sheet-first', 'Sam');
await page.type('#sheet-last', 'Rivera');
await pasteValue(page, '#sheet-pin', SHORT);
await page.waitForFunction(() => /50\.123456/.test((document.getElementById('sheet-pin') || {}).value || '') && /123 River Ave/.test((document.getElementById('sheet-address') || {}).value || ''));
const pinPaste = await page.evaluate(() => ({
  address: document.getElementById('sheet-address').value,
  pin: document.getElementById('sheet-pin').value,
}));
if (pinPaste.address !== '123 River Ave, Sample Town, SK' || !/50\.123456/.test(pinPaste.pin) || !/-104\.654321/.test(pinPaste.pin)) {
  fail('pin short maps paste', JSON.stringify(pinPaste));
} else ok('Pasting a short Maps link into Customer Paste pin fills the blank street address and coordinates');
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-pin');
await page.evaluate(() => { window.__mapsCalls = 0; });
await pasteValue(page, '#sheet-pin', '50.123456, -104.654321');
await delay(80);
const offlinePin = await page.evaluate(() => ({
  pin: document.getElementById('sheet-pin').value,
  calls: window.__mapsCalls,
}));
if (!/50\.123456/.test(offlinePin.pin) || offlinePin.calls !== 0) fail('offline lat lng paste', JSON.stringify(offlinePin));
else ok('Pasting lat, lng into Paste pin stays offline with no resolve call');

await pasteValue(page, '#sheet-address', FULL);
await page.waitForFunction(() => /50\.123456/.test((document.getElementById('sheet-pin') || {}).value || ''));
const fullPaste = await page.evaluate(() => ({
  address: document.getElementById('sheet-address').value,
  pin: document.getElementById('sheet-pin').value,
  calls: window.__mapsCalls,
}));
if (/google\.com\/maps/.test(fullPaste.address) || !/50\.123456/.test(fullPaste.pin) || fullPaste.calls !== 0) {
  fail('full maps url street paste', JSON.stringify(fullPaste));
} else ok('Pasting a full Google Maps URL into Street address fills the pin offline and replaces the raw URL');
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-address');
await page.evaluate(() => {
  window.__store.nextMapsResolveError = 'offline';
});
await pasteValue(page, '#sheet-address', SHORT);
await page.waitForFunction(() => /Could not resolve that maps link/.test((document.querySelector('.dsp-maps-status') || {}).textContent || ''));
const failedPaste = await page.evaluate(() => ({
  address: document.getElementById('sheet-address').value,
  pin: document.getElementById('sheet-pin').value,
  first: document.getElementById('sheet-first').value,
  status: (document.querySelector('.dsp-maps-status') || {}).textContent || '',
}));
if (failedPaste.address !== SHORT || failedPaste.pin || !/Could not resolve that maps link/.test(failedPaste.status)) {
  fail('failed resolve keeps form state', JSON.stringify(failedPaste));
} else ok('A failed maps resolve shows a clean hint and leaves the pasted link in place');
await page.evaluate(() => { window.__store.nextMapsResolveError = ''; });
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.$eval('#dsp-tabs [data-tab="meets"]', el => el.click());
await page.waitForSelector('#dsp-meet-add');
await page.click('#dsp-meet-add');
await page.waitForSelector('#sheet-meet-address');
await page.type('#sheet-meet-name', 'River Sample Stop');
await pasteValue(page, '#sheet-meet-address', SHORT);
await page.waitForFunction(() => /123 River Ave/.test((document.getElementById('sheet-meet-address') || {}).value || '') && /50\.123456/.test((document.getElementById('sheet-meet-pin') || {}).value || ''));
const meetPaste = await page.evaluate(() => ({
  address: document.getElementById('sheet-meet-address').value,
  pin: document.getElementById('sheet-meet-pin').value,
  lat: document.getElementById('sheet-meet-lat').value,
  lng: document.getElementById('sheet-meet-lng').value,
}));
if (meetPaste.address !== '123 River Ave, Sample Town, SK' || !/50\.123456/.test(meetPaste.pin) || meetPaste.lat !== '50.123456' || meetPaste.lng !== '-104.654321') {
  fail('meet street short maps paste', JSON.stringify(meetPaste));
} else ok('Pasting a short Maps link into Meet Spot Street address fills the address and pin');
await page.click('#sheet-save');
await page.waitForFunction(() => [...document.querySelectorAll('.dsp-meet h2')].some(el => el.textContent === 'River Sample Stop'));
const savedMeet = await page.evaluate(() => {
  const row = window.__store.settings.find(r => String(r.key).startsWith('dsp:meet:') && /River Sample Stop/.test(r.value));
  return row ? row.value : '';
});
if (!/123 River Ave, Sample Town, SK/.test(savedMeet) || !/50\.123456/.test(savedMeet)) fail('saved meet after short maps paste', savedMeet.slice(0, 240));
else ok('Saving the Meet Spot keeps the resolved address and coordinates');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all short maps link ui checks passed');
