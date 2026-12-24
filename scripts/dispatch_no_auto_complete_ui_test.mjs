/* Browser checks that typed Paid/Delivered/Done/Owes wording does not auto-complete a post. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8814;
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
await page.waitForSelector('#dsp-text');

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}

function cardState(needle) {
  return page.evaluate(text => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '').indexOf(text) >= 0);
    const stored = window._dspHandle.getState().posts.find(p => String(p.text || '').indexOf(text) >= 0);
    return {
      found: !!el,
      band: el ? el.dataset.band : '',
      status: stored ? stored.status : '',
      doneVia: stored ? stored.done_via : '',
      outcome: stored ? stored.outcome : '',
      badge: el && el.querySelector('.dsp-badge.done') ? el.querySelector('.dsp-badge.done').textContent.trim() : '',
    };
  }, needle);
}

await post('Jordan Hale\nPaid $200, owes $10.');
const posted = await cardState('Jordan Hale');
if (!posted.found || posted.band !== 'active' || posted.status !== 'open' || posted.doneVia || posted.badge) fail('paid wording stays active', JSON.stringify(posted));
else ok('posting Paid and owes wording leaves the card Active');

await post('Riley Cho\nDelivered 2 boxes');
const delivered = await cardState('Riley Cho');
if (!delivered.found || delivered.band !== 'active' || delivered.status !== 'open') fail('delivered wording stays active', JSON.stringify(delivered));
else ok('posting Delivered wording leaves the card Active');

await post('Alex Park\nDone');
const doneWord = await cardState('Alex Park');
if (!doneWord.found || doneWord.band !== 'active' || doneWord.status !== 'open') fail('done wording stays active', JSON.stringify(doneWord));
else ok('posting Done wording leaves the card Active');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Jordan Hale/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('#dsp-edit-dialog textarea.dsp-edit');
await page.$eval('#dsp-edit-dialog textarea.dsp-edit', el => {
  el.value = 'Jordan Hale\nPaid $200, owes $10.\nDelivered later';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-edit-dialog [data-act="save"]');
await delay(80);
const edited = await cardState('Jordan Hale');
if (edited.band !== 'active' || edited.status !== 'open' || edited.doneVia) fail('edit with completion words stays active', JSON.stringify(edited));
else ok('saving an edit with Paid and Delivered wording leaves the card Active');
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_paid_wording_stays_active_mobile.png') });

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Jordan Hale/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button.dsp-status').click();
});
await page.waitForSelector('#dsp-close-menu .dsp-close-opt');
await page.evaluate(() => {
  [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid').click();
});
await delay(80);
await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
await delay(80);
const tapped = await cardState('Jordan Hale');
if (tapped.band !== 'done' || tapped.status !== 'done' || tapped.outcome !== 'Paid' || tapped.doneVia !== 'tap') fail('status tap marks done', JSON.stringify(tapped));
else ok('tapping Status Paid is what moves the post to Done');
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_status_paid_marks_done_mobile.png') });

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all no-auto-complete checks passed');
