/* Browser checks for Import preview sorting, the top Import all bar, and a 500-contact vcf. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8772;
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
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-import');
await page.click('#dsp-cust-import');
await page.waitForSelector('#dsp-import-file');

const racePath = path.join(ROOT, 'scripts', '_import_race.vcf');
const raceCards = [];
for (let i = 1; i <= 8; i++) {
  raceCards.push('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Race ' + i + '\r\nTEL;TYPE=CELL:30655520' + String(10 + i) + '\r\nADR:;;' + i + ' Race St;;;;\r\nEND:VCARD\r\n');
}
fs.writeFileSync(racePath, raceCards.join(''));
await page.evaluate(() => { window.__store.saveDelayMs = 400; });
const raceInput = await page.$('#dsp-import-file');
await raceInput.uploadFile(racePath);
await page.waitForSelector('#dsp-import-apply');
await page.click('#dsp-import-apply');
await page.waitForSelector('#dsp-import-status', { timeout: 5000 });
await page.evaluate(async () => {
  if (window._dspHandle && window._dspHandle.pull) await window._dspHandle.pull();
});
const inFlight = await page.evaluate(() => {
  const apply = document.getElementById('dsp-import-apply');
  const clear = document.getElementById('dsp-import-clear');
  const status = document.getElementById('dsp-import-status');
  return {
    importing: !!(window._dspHandle && window._dspHandle.getState && window._dspHandle.getState().importing),
    applyDisabled: !!(apply && apply.disabled),
    applyLabel: apply ? apply.textContent.trim() : '',
    clearDisabled: !!(clear && clear.disabled),
    status: status ? status.textContent.trim() : '',
    preview: ((window._dspHandle && window._dspHandle.getState && window._dspHandle.getState().importPreview) || []).length,
  };
});
if (!inFlight.importing || !inFlight.applyDisabled || inFlight.applyLabel !== 'Importing…' || !inFlight.clearDisabled || inFlight.status !== 'Saving contacts…' || inFlight.preview !== 8) {
  fail('pull re-render keeps import locked', JSON.stringify(inFlight));
} else ok('Background pull re-render keeps Import all disabled while contacts are saving');
await page.evaluate(() => {
  const apply = document.getElementById('dsp-import-apply');
  if (apply) apply.click();
  const clear = document.getElementById('dsp-import-clear');
  if (clear) clear.click();
});
await page.waitForSelector('.dsp-cust', { timeout: 15000 });
await page.waitForFunction(() => [...document.querySelectorAll('.dsp-cust h2')].filter(el => /^Race /.test(el.textContent)).length === 8, { timeout: 15000 });
const raceSaved = await page.evaluate(() => {
  const rows = (window.__store.settings || []).filter(r => String(r.key || '').indexOf('dsp:cust:') === 0);
  const cards = rows.map(r => { try { return JSON.parse(r.value); } catch (e) { return null; } }).filter(Boolean);
  const race = cards.filter(c => /^Race /.test(c.name || ''));
  const names = [...document.querySelectorAll('.dsp-cust h2')].map(el => el.textContent).filter(n => /^Race /.test(n));
  return { rows: race.length, unique: new Set(race.map(c => c.name)).size, names: names.length, importing: !!(window._dspHandle && window._dspHandle.getState().importing) };
});
if (raceSaved.rows !== 8 || raceSaved.unique !== 8 || raceSaved.names !== 8 || raceSaved.importing) fail('second import tap duplicated contacts', JSON.stringify(raceSaved));
else ok('Re-tapping Import all during a pull re-render does not save a second batch');
fs.unlinkSync(racePath);
await page.evaluate(() => { window.__store.saveDelayMs = 0; });

await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => document.getElementById('dsp-tabs') || [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
if (await page.$('#dsp-tabs')) {
  await page.click('#homeBtn');
}
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-import');
await page.click('#dsp-cust-import');
await page.waitForSelector('#dsp-import-file');

const vcfPath = path.join(ROOT, 'scripts', '_import_500.vcf');
const cards = [];
for (let i = 500; i >= 1; i--) {
  cards.push('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Person ' + i + '\r\nTEL;TYPE=CELL:306555' + String(1000 + i).slice(-4) + '\r\nEND:VCARD\r\n');
}
cards.push('BEGIN:VCARD\r\nVERSION:3.0\r\nFN:\r\nTEL;TYPE=CELL:3065559999\r\nEND:VCARD\r\n');
fs.writeFileSync(vcfPath, cards.join(''));
const input = await page.$('#dsp-import-file');
const started = Date.now();
await input.uploadFile(vcfPath);
await page.waitForSelector('#dsp-import-apply', { timeout: 15000 });
await page.waitForFunction(() => document.querySelectorAll('.dsp-import-row').length === 501, { timeout: 15000 });
const previewMs = Date.now() - started;
const preview = await page.evaluate(() => {
  const apply = document.getElementById('dsp-import-apply');
  const bar = document.getElementById('dsp-import-bar');
  const rows = [...document.querySelectorAll('.dsp-import-row h2')].map(el => el.textContent);
  const firstRow = document.querySelector('.dsp-import-row');
  return {
    label: apply ? apply.textContent.trim() : '',
    visible: !!(apply && apply.getBoundingClientRect().top >= 0 && apply.getBoundingClientRect().bottom <= window.innerHeight),
    above: !!(bar && firstRow && bar.getBoundingClientRect().bottom <= firstRow.getBoundingClientRect().top + 1),
    sticky: bar ? getComputedStyle(bar).position : '',
    first: rows[0] || '',
    last: rows[rows.length - 1] || '',
    count: rows.length,
    summary: (document.getElementById('dsp-import-summary') || {}).textContent || '',
    natural: rows.indexOf('Person 2') < rows.indexOf('Person 10'),
  };
});
if (preview.label !== 'Import all (501)' || !preview.visible || !preview.above || preview.sticky !== 'sticky') fail('import all top bar', JSON.stringify(preview));
else ok('Import all (501) sits at the top of the preview and stays on screen');
if (preview.count !== 501 || preview.first !== 'Person 1' || preview.last !== '3065559999' || !preview.natural) fail('import preview A-Z', JSON.stringify(preview));
else ok('Import preview lists named contacts A–Z and keeps the unnamed row last');
if (previewMs > 8000) fail('500 preview too slow', String(previewMs));
else ok('500-contact preview renders without hanging');

await page.evaluate(() => { document.querySelector('main').scrollTop = 1200; });
await delay(40);
const stuck = await page.evaluate(() => {
  const apply = document.getElementById('dsp-import-apply');
  const r = apply.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, view: window.innerHeight };
});
if (stuck.top < 0 || stuck.bottom > stuck.view) fail('import all stays sticky', JSON.stringify(stuck));
else ok('Import all stays visible while the preview list scrolls');

const applyStarted = Date.now();
await page.click('#dsp-import-apply');
await page.waitForSelector('.dsp-cust', { timeout: 15000 });
await page.waitForFunction(() => document.querySelectorAll('.dsp-cust').length >= 501, { timeout: 15000 });
const applyMs = Date.now() - applyStarted;
const directory = await page.evaluate(() => {
  const names = [...document.querySelectorAll('.dsp-cust h2')].map(el => el.textContent);
  return { count: names.length, first: names[0], last: names[names.length - 1], names };
});
if (directory.count < 501) fail('500 import lost rows', String(directory.count));
else ok('Import all saves every preview row in 1 tap');
const named = directory.names.filter(n => n !== 'Customer');
const sorted = named.slice().sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
if (named.join('|') !== sorted.join('|')) fail('directory A-Z after 500 import', named.slice(0, 8).join('|'));
else ok('Contacts directory lists imported names A–Z');
if (applyMs > 8000) fail('500 apply too slow', String(applyMs));
else ok('500-contact import finishes without hanging');

fs.unlinkSync(vcfPath);
if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all import ui checks passed');
