/* Browser checks that Customers search clears when leaving the Customers tab. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8834;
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

async function addCustomer(page, first, last) {
  await page.click('#dsp-cust-add');
  await page.waitForSelector('#sheet-first');
  await page.type('#sheet-first', first);
  if (last) await page.type('#sheet-last', last);
  await page.click('#sheet-save');
  await page.waitForFunction((name) => [...document.querySelectorAll('.dsp-cust h2')].some(el => el.textContent === name), {}, first + (last ? ' ' + last : ''));
}

async function typeSearch(page, query) {
  await page.$eval('#dsp-cust-q', (el, value) => {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, query);
  await delay(50);
}

async function customersView(page) {
  return page.evaluate(() => ({
    query: (document.getElementById('dsp-cust-q') || {}).value || '',
    names: [...document.querySelectorAll('.dsp-cust h2')].map(el => el.textContent),
    stateQuery: window._dspHandle && window._dspHandle.getState ? String(window._dspHandle.getState().custQuery || '') : '',
  }));
}

function fullList(view) {
  return view.query === '' && view.stateQuery === '' && view.names.includes('Alex Rivera') && view.names.includes('Jordan Blake');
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
await page.goto(HARNESS, { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');

await addCustomer(page, 'Alex', 'Rivera');
await addCustomer(page, 'Jordan', 'Blake');
ok('sample customers can be added');

await typeSearch(page, 'Alex');
const filtered = await customersView(page);
if (filtered.query !== 'Alex' || filtered.names.join('|') !== 'Alex Rivera') fail('search filters while staying on Customers', JSON.stringify(filtered));
else ok('Search customers still filters while staying on the Customers tab');

await page.click('.dsp-cust [data-cust-act="edit"]');
await page.waitForSelector('#sheet-first');
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
const afterEdit = await customersView(page);
if (afterEdit.query !== 'Alex' || afterEdit.names.join('|') !== 'Alex Rivera') fail('edit modal keeps Customers search', JSON.stringify(afterEdit));
else ok('Opening and closing Edit on Customers keeps the current search');

await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-q');
const afterFeed = await customersView(page);
if (!fullList(afterFeed)) fail('Feed return clears Customers search', JSON.stringify(afterFeed));
else ok('Leaving Customers for Feed clears Search customers and shows the full list');

await typeSearch(page, 'Jordan');
await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map-canvas');
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-q');
const afterMap = await customersView(page);
if (!fullList(afterMap)) fail('Map return clears Customers search', JSON.stringify(afterMap));
else ok('Leaving Customers for Map clears Search customers and shows the full list');

await typeSearch(page, 'Alex');
await page.$eval('#dsp-tabs [data-tab="meets"]', el => el.click());
await page.waitForSelector('#dsp-meet-add');
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-q');
const afterMeets = await customersView(page);
if (!fullList(afterMeets)) fail('Meet Spots return clears Customers search', JSON.stringify(afterMeets));
else ok('Leaving Customers for Meet Spots clears Search customers and shows the full list');

await typeSearch(page, 'Jordan');
await page.click('#homeBtn');
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');
if (!(await page.$('#dsp-cust-q'))) await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-q');
const afterHome = await customersView(page);
if (!fullList(afterHome)) fail('Home return clears Customers search', JSON.stringify(afterHome));
else ok('Leaving Dispatch for Home and returning to Customers starts with an empty search');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) {
  console.log(failed + ' failed');
  process.exit(1);
}
console.log('all passed');
