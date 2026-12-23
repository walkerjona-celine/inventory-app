/* Browser checks that Dispatch stays put across iPhone/PWA reloads and resume. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8821;
const HARNESS = 'http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html';
const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
let failed = 0;
const fail = (name, detail) => { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); };
const ok = name => console.log('ok  ' + name);

function waitServer() {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      fetch(HARNESS).then(r => r.ok ? resolve() : retry()).catch(retry);
      function retry() {
        if (Date.now() - start > 8000) reject(new Error('server'));
        else setTimeout(tick, 100);
      }
    };
    tick();
  });
}

function homeVisible(page) {
  return page.evaluate(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch' || b.textContent === 'Inventory'));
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
await page.evaluateOnNewDocument(() => {
  window.__sawHome = false;
  window.__homeFetches = 0;
  const markHome = () => {
    if ([...document.querySelectorAll('button.big')].some(b => b.textContent === 'Inventory' || b.textContent === 'Dispatch')) {
      window.__sawHome = true;
    }
  };
  const startWatch = () => {
    const app = document.getElementById('app');
    if (!app || app._stayWatch) return;
    app._stayWatch = true;
    markHome();
    new MutationObserver(markHome).observe(app, { childList: true, subtree: true });
  };
  document.addEventListener('DOMContentLoaded', startWatch);
  startWatch();
});

await page.goto(HARNESS, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
ok('first open with no saved view still lands on Home');

await page.evaluate(() => {
  window.__store.settings.push({
    key: 'dsp:stay1',
    value: JSON.stringify({
      id: 'stay1',
      text: 'Stop A ready',
      status: 'open',
      created_at: '2026-12-23T18:00:00.000Z',
      updated_at: '2026-12-23T18:00:00.000Z',
    }),
  });
});
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');
await page.waitForFunction(() => document.body.innerText.includes('Stop A ready'));
const opened = await page.evaluate(() => ({
  hash: location.hash,
  lastView: localStorage.getItem('depot.lastView'),
  tab: localStorage.getItem('depot.dsp.tab'),
  title: document.getElementById('title').textContent,
}));
if (opened.title !== 'Dispatch' || opened.lastView !== '#/dispatch' || (opened.hash !== '#/dispatch' && opened.hash !== '#/dispatch/feed')) {
  fail('opening Dispatch persists the view', JSON.stringify(opened));
} else ok('opening Dispatch persists the view and hash');

await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map, #dsp-map-style, #dsp-panel');
const mapped = await page.evaluate(() => ({
  hash: location.hash,
  lastView: localStorage.getItem('depot.lastView'),
  tab: localStorage.getItem('depot.dsp.tab'),
  onMap: !!document.querySelector('#dsp-tabs [data-tab="map"].on'),
}));
if (mapped.tab !== 'map' || mapped.lastView !== '#/dispatch/map' || mapped.hash !== '#/dispatch/map' || !mapped.onMap) {
  fail('Map sub-tab persists', JSON.stringify(mapped));
} else ok('Dispatch Map sub-tab persists to localStorage and the hash');

await page.evaluate(() => {
  localStorage.setItem('depot.dsp.posts', JSON.stringify([{
    id: 'stay1',
    text: 'Stop A ready',
    status: 'open',
    created_at: '2026-12-23T18:00:00.000Z',
    updated_at: '2026-12-23T18:00:00.000Z',
    photos: [{ id: 'ph1', w: 20, h: 20, data: 'data:image/jpeg;base64,' + 'C'.repeat(300) }],
  }]));
});

await page.goto(HARNESS, { waitUntil: 'domcontentloaded' });
await page.evaluate(() => {
  window.__store.settings.push({
    key: 'dsp:stay1',
    value: JSON.stringify({
      id: 'stay1',
      text: 'Stop A ready',
      status: 'open',
      created_at: '2026-12-23T18:00:00.000Z',
      updated_at: '2026-12-23T18:00:00.000Z',
    }),
  });
});
await page.waitForSelector('#dsp-tabs', { timeout: 8000 });
const cold = await page.evaluate(() => ({
  title: document.getElementById('title').textContent,
  hash: location.hash,
  sawHome: !!window.__sawHome,
  homeButtons: [...document.querySelectorAll('button.big')].map(b => b.textContent.trim()).filter(t => t === 'Inventory' || t === 'Dispatch' || t === 'Access'),
  onMap: !!document.querySelector('#dsp-tabs [data-tab="map"].on'),
  feedText: document.body.innerText,
  loadingHome: /Loading/.test(document.getElementById('app').innerText) && !document.getElementById('dsp-tabs'),
}));
if (cold.title !== 'Dispatch' || cold.sawHome || cold.homeButtons.length || cold.loadingHome) {
  fail('cold reopen skips Home', JSON.stringify(cold));
} else ok('cold reopen with no hash boots straight into Dispatch and never paints Home');
if (!cold.onMap || cold.hash !== '#/dispatch/map') fail('cold reopen restores Map tab', JSON.stringify(cold));
else ok('cold reopen restores the saved Dispatch sub-tab');

await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
await page.waitForFunction(() => document.body.innerText.includes('Stop A ready'));
ok('cached Dispatch feed paints the saved post after reopen');

const beforeResume = await page.evaluate(() => ({
  title: document.getElementById('title').textContent,
  hash: location.hash,
  draft: (document.getElementById('dsp-text') || {}).value || '',
}));
await page.$eval('#dsp-text', el => { el.value = 'Draft stays'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('pageshow'));
  if (typeof window.__authCb === 'function') {
    window.__authCb('TOKEN_REFRESHED', { user: window.__store.session.user });
    window.__authCb('SIGNED_IN', { user: window.__store.session.user });
  }
});
await delay(250);
const afterResume = await page.evaluate(() => ({
  title: document.getElementById('title').textContent,
  hash: location.hash,
  tabs: !!document.getElementById('dsp-tabs'),
  home: [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Inventory'),
  draft: (document.getElementById('dsp-text') || {}).value || '',
  reloads: performance.getEntriesByType('navigation').length,
}));
if (afterResume.title !== 'Dispatch' || !afterResume.tabs || afterResume.home) {
  fail('resume and token refresh stay on Dispatch', JSON.stringify({ beforeResume, afterResume }));
} else ok('token refresh and tab resume keep Dispatch on screen');
if (afterResume.draft !== 'Draft stays') fail('resume keeps composer draft', afterResume.draft);
else ok('background refresh keeps the composer draft');

await page.click('#homeBtn');
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
const home = await page.evaluate(() => ({
  lastView: localStorage.getItem('depot.lastView'),
  hash: location.hash,
  title: document.getElementById('title').textContent,
}));
if (home.lastView !== '#/' || home.title !== 'Depot') fail('Home tap updates saved view', JSON.stringify(home));
else ok('tapping Home saves Home as the last view');

await page.goto(HARNESS, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
if (await page.$('#dsp-tabs')) fail('saved Home reopen stays on Home');
else ok('reopening after Home stays on Home');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
