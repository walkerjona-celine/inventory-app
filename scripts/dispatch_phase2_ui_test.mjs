/* Browser checks for Dispatch phase 2 customers, meet spots, import, nudges, and night mode. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8766;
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
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');

const tabs = await page.$$eval('#dsp-tabs .chip', els => els.map(el => el.textContent.trim()));
if (tabs.join('|') !== 'Feed|Customers|Meet Spots|Import') fail('dispatch tabs', tabs.join('|'));
else ok('Customers, Meet Spots, and Import sit inside Dispatch');

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-name');
await page.type('#sheet-name', 'Sam');
await page.type('#sheet-phones', '306-555-0199');
await page.type('#sheet-address', '44 Pine');
await page.type('#sheet-referred', 'Lee');
await page.click('#sheet-save');
await page.waitForFunction(() => [...document.querySelectorAll('.dsp-cust h2')].some(el => el.textContent === 'Sam'));
ok('customer card can be added');

await page.$eval('#dsp-cust-q', el => { el.value = '555-0199'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await delay(50);
const found = await page.$$eval('.dsp-cust h2', els => els.map(el => el.textContent));
if (found.join('|') !== 'Sam') fail('customer search', found.join('|'));
else ok('customer search finds a phone');

await page.click('.dsp-cust [data-cust-act="edit"]');
await page.waitForSelector('#sheet-notes');
await page.type('#sheet-notes', 'side door');
await page.click('#sheet-save');
await page.waitForFunction(() => /side door/.test(document.body.innerText));
ok('customer card can be edited');

const stored = await page.evaluate(() => window.__store.settings.filter(r => String(r.key).startsWith('dsp:cust:')));
if (!stored.length) fail('customer saved in app_settings');
else ok('customer cards use dsp:cust keys');
const leakedBase = await page.evaluate(() => JSON.stringify(window.__store.settings));
if (/base location|restock location|gps trail/i.test(leakedBase)) fail('base or trail stored');
else ok('no base location or trail is stored');

await page.$eval('#dsp-tabs [data-tab="meets"]', el => el.click());
await page.waitForSelector('#dsp-meet-add');
await page.click('#dsp-meet-add');
await page.waitForSelector('#sheet-meet-name');
await page.type('#sheet-meet-name', "Timmy's Hampton");
await page.type('#sheet-meet-aliases', "Tim Hortons Hampton");
await page.click('#sheet-save');
await page.waitForFunction(() => [...document.querySelectorAll('.dsp-meet h2')].some(el => /Timmy/.test(el.textContent)));
ok('meet spot can be added without a pin');

await page.click('.dsp-meet [data-meet-act="pin"]');
await page.waitForSelector('#sheet-meet-address');
await page.type('#sheet-meet-address', '2100 Hamilton St');
await page.click('#sheet-pin-kind [data-pin="approx"]');
await page.click('#sheet-save');
await page.waitForFunction(() => /Nearby/.test(document.body.innerText) && /2100 Hamilton/.test(document.body.innerText));
ok('meet pin can be added as nearby');
await page.click('.dsp-meet [data-meet-act="pin"]');
await page.waitForSelector('#sheet-pin-kind [data-pin="exact"]');
await page.click('#sheet-pin-kind [data-pin="exact"]');
await page.$eval('#sheet-meet-address', el => { el.value = '2100 Hamilton Street'; });
await page.click('#sheet-save');
await page.waitForFunction(() => /Exact pin/.test(document.body.innerText) && /Hamilton Street/.test(document.body.innerText));
ok('meet pin can be replaced and marked exact');

await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}
await post('Maya 2 boxes');
const addChip = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'Maya 2 boxes');
  return el && [...el.querySelectorAll('.dsp-nudge')].map(b => b.textContent);
});
if (!addChip || !addChip.some(t => /\+ Add contact/.test(t))) fail('missing card nudge', JSON.stringify(addChip));
else ok('unknown customer shows a non-blocking add chip');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'Maya 2 boxes');
  el.querySelector('[data-act="nudge-contact"]').click();
});
await page.waitForSelector('#sheet-name');
const sheetClose = await page.$('#sheet-close');
if (!sheetClose) fail('contact sheet has a close button');
else ok('contact sheet has a clear close button');
const prefill = await page.$eval('#sheet-name', el => el.value);
if (prefill !== 'Maya') fail('quick sheet prefilled', prefill);
else ok('quick sheet is prefilled and does not block the post');
await page.click('#sheet-cancel');
const stillThere = await page.evaluate(() => [...document.querySelectorAll('.dsp-text')].some(el => el.textContent === 'Maya 2 boxes'));
if (!stillThere) fail('post stayed after skipping the sheet');
else ok('skipping the sheet leaves the delivery post');

await post("Karen Bingo at Timmy's Hampton");
const karen = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Karen Bingo/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  return el ? [...el.querySelectorAll('.dsp-nudge')].map(b => b.textContent).join(' | ') : '';
});
if (/Bingo Hall/.test(karen)) fail('customer place word matched a meet', karen);
else ok('Karen Bingo does not trigger a Bingo meet match');
if (!/Timmy/.test(karen)) fail('meet alias after customer name', karen);
else ok('meet alias still matches after the customer name');

await post('Sam at Tim Hortons');
const branch = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'Sam at Tim Hortons');
  return el ? el.innerText : '';
});
if (!/Branch needed/.test(branch)) fail('branchless chain hint', branch);
else ok('bare Tim Hortons asks for a branch');

await page.$eval('#dsp-tabs [data-tab="import"]', el => el.click());
await page.waitForSelector('#dsp-import-file');
const vcfPath = path.join(ROOT, 'scripts', '_phase2_import.vcf');
fs.writeFileSync(vcfPath, 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Sam\r\nTEL;TYPE=CELL:306-555-0199\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:4.0\r\nFN:Riley Cho\r\nTEL:3065552222\r\nEND:VCARD\r\n');
const input = await page.$('#dsp-import-file');
await input.uploadFile(vcfPath);
await page.waitForSelector('.dsp-import-row');
const previewText = await page.$eval('#dsp-import', el => el.innerText);
if (!/Looks like Sam/.test(previewText) || !/Riley Cho/.test(previewText)) fail('import preview', previewText);
else ok('vCard import preview flags the duplicate');
await page.click('#dsp-import-apply');
await page.waitForSelector('.dsp-cust');
const names = await page.$$eval('.dsp-cust h2', els => els.map(el => el.textContent));
if (names.filter(n => n === 'Sam').length !== 1 || !names.includes('Riley Cho')) fail('import merge', names.join('|'));
else ok('import merges Sam and creates Riley Cho');
fs.unlinkSync(vcfPath);

await page.click('#dsp-night');
const night = await page.evaluate(() => {
  const sheetish = getComputedStyle(document.querySelector('.dsp-cust') || document.body);
  return {
    on: document.body.classList.contains('night'),
    bg: getComputedStyle(document.body).backgroundColor,
    color: getComputedStyle(document.body).color,
    cardBg: sheetish.backgroundColor,
    cardColor: sheetish.color,
  };
});
if (!night.on || night.bg !== 'rgb(0, 0, 0)' || night.color !== 'rgb(255, 255, 255)') fail('night mode on customers', JSON.stringify(night));
else ok('night mode stays high contrast on customer cards');

const cssMark = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--depot-css').trim());
if (cssMark !== '1') fail('stylesheet marker', cssMark);
else ok('style.css marker is present');

const heights = await page.$$eval('#dsp-tabs .chip, .dsp-cust .chip, .big', els => els.map(el => el.getBoundingClientRect().height));
if (heights.some(h => h && h < 48)) fail('thumb targets', heights.join(','));
else ok('directory controls stay thumb sized');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all phase 2 ui checks passed');
