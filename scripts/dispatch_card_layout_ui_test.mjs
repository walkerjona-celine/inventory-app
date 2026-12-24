/* Meet Spot card order and Edit post $240 save, at a 390px phone viewport. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8812;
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

function cardProbe() {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Alex Park/.test(node.innerText || ''));
  if (!card) return null;
  const name = card.querySelector('.dsp-text-name, .dsp-text');
  const dest = card.querySelector('.dsp-dest');
  const rest = card.querySelector('.dsp-text-rest') || card.querySelector('.dsp-text');
  const icons = card.querySelector('.dsp-phone-icons');
  const nameBox = name && name.getBoundingClientRect();
  const destBox = dest && dest.getBoundingClientRect();
  const restBox = rest && rest.getBoundingClientRect();
  const iconBox = icons && icons.getBoundingClientRect();
  const text = [...card.querySelectorAll('.dsp-text')].map(el => el.textContent).join('\n');
  return {
    text,
    destText: dest ? dest.innerText : '',
    cardText: card.innerText,
    nameTop: nameBox ? nameBox.top : null,
    destTop: destBox ? destBox.top : null,
    restTop: restBox ? restBox.top : null,
    iconTop: iconBox ? iconBox.top : null,
    nameBesideIcons: !!(nameBox && iconBox && Math.abs(nameBox.top - iconBox.top) < 18),
    nameBeforeDest: !!(nameBox && destBox && nameBox.top < destBox.top),
    destBeforeRest: !!(destBox && restBox && destBox.bottom <= restBox.top + 2),
    hasName: /Alex Park/.test(text),
    hasProducts: /4 CO/.test(text) && /4 CL/.test(text),
    hasMoney: /\$240/.test(text) || /\$240/.test(card.innerText || ''),
    moneyBeforeNotes: text.indexOf('$240') >= 0 && text.indexOf('Leave at the desk') > text.indexOf('$240'),
    hasNotes: /Leave at the desk/.test(text),
    hasMeet: /Riverfront Hotel/.test((dest && dest.innerText) || ''),
    hasAddr: /200 River Rd/.test((dest && dest.innerText) || ''),
    stored: (window._dspHandle.getState().posts.find(p => /Alex Park/.test(p.text || '')) || {}).text || '',
  };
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

await page.evaluate(async () => {
  const now = new Date().toISOString();
  window.__store.settings.push({
    key: 'dsp:meet:riverfront-hotel',
    value: JSON.stringify({
      id: 'riverfront-hotel',
      name: 'Riverfront Hotel',
      aliases: ['Riverfront'],
      address: '200 River Rd',
      lat: 52.13,
      lng: -106.67,
    }),
    updated_at: now,
  });
  window.__store.settings.push({
    key: 'dsp:cust:c-alex',
    value: JSON.stringify({
      id: 'c-alex',
      name: 'Alex Park',
      first_name: 'Alex',
      last_name: 'Park',
      phones: [{ number: '3065550100', type: 'Mobile' }],
      addresses: [{ label: 'Home', text: '2401 River Rd' }],
    }),
    updated_at: now,
  });
  await window._dspHandle.pull();
});

await page.$eval('#dsp-text', el => {
  el.value = 'Alex Park\nRiverfront Hotel\n4 CO\n4 CL\nLeave at the desk';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-post');
await delay(120);

const active = await page.evaluate(cardProbe);
if (!active || !active.hasName || !active.hasMeet || !active.hasAddr || !active.hasProducts || !active.hasNotes) {
  fail('active Meet Spot card shows name, spot, address, products, and notes', JSON.stringify(active));
} else ok('active Meet Spot card shows name, Meet Spot, address, products, and notes');
if (!active || !active.nameBeforeDest || !active.destBeforeRest || !active.nameBesideIcons) {
  fail('active Meet Spot card puts the customer name first beside Call/Text', JSON.stringify(active));
} else ok('active Meet Spot card puts the customer name first beside Call/Text');

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Alex Park/.test(node.innerText || ''));
  const more = card && card.querySelector('button[data-act="more"]');
  if (more) more.click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('textarea.dsp-edit');
await page.$eval('textarea.dsp-edit', el => {
  const lines = String(el.value || '').replace(/\s+$/, '').split('\n').filter(line => line.trim() !== '$240');
  const noteAt = lines.findIndex(line => /Leave at the desk/.test(line));
  if (noteAt >= 0) lines.splice(noteAt, 0, '', '$240');
  else lines.push('', '$240');
  el.value = lines.join('\n');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-edit-wrap button[data-act="save"], button[data-act="save"]');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
await delay(80);

const savedActive = await page.evaluate(cardProbe);
if (!savedActive || !/\$240/.test(savedActive.stored) || !savedActive.hasMoney) {
  fail('Edit post on an Active Meet Spot card saves and shows $240', JSON.stringify(savedActive));
} else ok('Edit post on an Active Meet Spot card saves and shows $240');
if (!savedActive || !savedActive.nameBeforeDest || !savedActive.hasProducts || !savedActive.moneyBeforeNotes) {
  fail('saved Active Meet Spot card keeps name, Meet Spot, then products and $240', JSON.stringify(savedActive));
} else ok('saved Active Meet Spot card keeps name, Meet Spot, then products and $240');

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Alex Park/.test(node.innerText || ''));
  const status = card && card.querySelector('button.dsp-status');
  if (status) status.click();
});
await page.waitForSelector('#dsp-close-menu .dsp-close-opt');
await page.evaluate(() => {
  const paid = [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid');
  if (paid) paid.click();
});
await delay(80);
const paidAnyway = await page.$('#dsp-paid-anyway');
if (paidAnyway) await paidAnyway.click();
await delay(80);
await page.waitForFunction(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Alex Park/.test(node.innerText || ''));
  return !!(card && card.dataset.band === 'done');
});

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Alex Park/.test(node.innerText || ''));
  const more = card && card.querySelector('button[data-act="more"]');
  if (more) more.click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"], #dsp-sheet [data-act="reopen"]');
const doneEdit = await page.$('#dsp-sheet [data-act="edit"]');
if (doneEdit) await doneEdit.click();
else {
  await page.click('#dsp-sheet [data-act="reopen"]');
  await delay(40);
}
await page.waitForSelector('textarea.dsp-edit');
await page.$eval('textarea.dsp-edit', el => {
  const lines = String(el.value || '').replace(/\s+$/, '').split('\n').filter(line => line.trim() !== '$240');
  const noteAt = lines.findIndex(line => /Leave at the desk/.test(line));
  if (noteAt >= 0) lines.splice(noteAt, 0, '', '$240');
  else lines.push('', '$240');
  el.value = lines.join('\n');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-edit-wrap button[data-act="save"], button[data-act="save"]');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
await delay(80);

const savedDone = await page.evaluate(cardProbe);
if (!savedDone || !/\$240/.test(savedDone.stored) || !savedDone.hasMoney) {
  fail('Edit post on a Done Meet Spot card saves and shows $240', JSON.stringify(savedDone));
} else ok('Edit post on a Done Meet Spot card saves and shows $240');
if (!savedDone || !savedDone.nameBeforeDest || !savedDone.hasMeet || !savedDone.hasProducts || !savedDone.moneyBeforeNotes) {
  fail('Done Meet Spot card keeps name first, then Meet Spot, products, and $240', JSON.stringify(savedDone));
} else ok('Done Meet Spot card keeps name first, then Meet Spot, products, and $240');

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Alex Park/.test(node.innerText || ''));
  if (card) card.scrollIntoView({ block: 'center' });
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'meet_spot_card_name_first_390.png'), fullPage: false });

if (errors.length) fail('page errors', errors.join(' | '));
await browser.close();
server.kill();
if (failed) {
  console.log(failed + ' failed');
  process.exit(1);
}
console.log('all passed');
