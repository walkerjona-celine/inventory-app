/* Browser checks for People Who Owe and equal Status width on phone cards. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8824;
const ARTIFACTS = '/opt/cursor/artifacts';
const PHONE = '306-555-0142';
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
page.on('dialog', dialog => dialog.accept());
const errors = [];
page.on('pageerror', err => errors.push(String(err)));
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => /People Who Owe/.test(b.textContent || '')));
await page.waitForFunction(() => {
  const badge = document.getElementById('home-owe-badge');
  return badge && badge.textContent.trim() === '0';
});
await page.evaluate(() => {
  window.__store.settings.push({
    key: 'dsp:cust:alex',
    value: JSON.stringify({
      id: 'alex',
      name: 'Alex Park',
      first_name: 'Alex',
      last_name: 'Park',
      phones: ['3065550142'],
    }),
  });
});

const home = await page.evaluate(() => {
  const labels = [...document.querySelectorAll('button.big')].map(b => b.textContent.trim());
  const btn = labels.find(t => /People Who Owe/.test(t));
  const badge = document.getElementById('home-owe-badge');
  return {
    hasBtn: !!btn,
    badge: badge ? badge.textContent.trim() : '',
    hidden: badge ? badge.hidden : true,
    first: labels[0] || '',
    second: labels[1] || '',
  };
});
if (home.hasBtn && home.badge === '0' && !home.hidden) ok('Home shows People Who Owe with a live count badge');
else fail('Home shows People Who Owe with a live count badge', JSON.stringify(home));
if (home.first === 'Dispatch' && home.second === 'Retail Night End') ok('Retail Night End sits directly below Dispatch on Home');
else fail('Retail Night End sits directly below Dispatch on Home', JSON.stringify(home));

await page.click('button[data-h="#/owe"]');
await page.waitForSelector('#pwo-add');
await page.click('#pwo-add');
await page.waitForSelector('#pwo-new');
await page.$eval('#pwo-new', el => {
  el.value = 'Alex Park\nDec 24, 2026\n2 boxes\n$40\nWill pay Dec 26';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#pwo-add-save');
await page.waitForFunction(() => /Alex Park/.test(document.getElementById('app').innerText));

const added = await page.evaluate(() => {
  const rows = (window.__store.settings || []).filter(r => String(r.key || '').indexOf('pwo:') === 0);
  const rec = rows[0] ? JSON.parse(rows[0].value) : null;
  return {
    count: rows.length,
    text: rec && rec.text,
    keys: rows.map(r => r.key),
    card: document.getElementById('app').innerText,
  };
});
if (added.count === 1 && /Alex Park/.test(added.text) && /\$40/.test(added.card) && /Will pay Dec 26/.test(added.card))
  ok('Add saves a pwo:<id> bulletin post');
else fail('Add saves a pwo:<id> bulletin post', JSON.stringify(added));

await page.click('[data-pwo-edit-btn]');
await page.waitForSelector('.pwo-edit');
await page.$eval('.pwo-card .pwo-edit', el => {
  el.value = 'Alex Park\nDec 24, 2026\n2 boxes\n$40\nPaid $30, Owes $10';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('[data-pwo-save]');
await page.waitForFunction(() => /Paid \$30, Owes \$10/.test(document.getElementById('app').innerText));
const edited = await page.evaluate(() => {
  const row = (window.__store.settings || []).find(r => String(r.key || '').indexOf('pwo:') === 0);
  return row ? JSON.parse(row.value).text : '';
});
if (/Paid \$30, Owes \$10/.test(edited)) ok('Edit updates the stored bulletin text');
else fail('Edit updates the stored bulletin text', edited);

await page.click('[data-pwo-del]');
await delay(80);
const deleted = await page.evaluate(() => ({
  keys: (window.__store.settings || []).filter(r => String(r.key || '').indexOf('pwo:') === 0).map(r => r.key),
  text: document.getElementById('app').innerText,
}));
if (!deleted.keys.length && /No open posts/.test(deleted.text)) ok('Delete removes the pwo:<id> key');
else fail('Delete removes the pwo:<id> key', JSON.stringify(deleted));

await page.click('#homeBtn');
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(120);
}

await post('Alex Park\n' + PHONE + '\n2 boxes\n$40\nWill pay Dec 26');
await post('Sam Rivera\n1 pack\n$25');
await delay(80);

const widths = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('#dsp-feed article.dsp-card')];
  const phone = cards.find(c => c.classList.contains('has-phone'));
  const plain = cards.find(c => !c.classList.contains('has-phone') && /Sam Rivera/.test(c.innerText || ''));
  const measure = card => {
    if (!card) return null;
    const status = card.querySelector('button.dsp-status');
    const more = card.querySelector('button.dsp-more');
    const row = card.querySelector('.dsp-actions-slim');
    const cs = getComputedStyle(card);
    return {
      status: status ? Math.round(status.getBoundingClientRect().width) : 0,
      more: more ? Math.round(more.getBoundingClientRect().width) : 0,
      row: row ? Math.round(row.getBoundingClientRect().width) : 0,
      padRight: cs.paddingRight,
      hasPhone: card.classList.contains('has-phone'),
    };
  };
  return { phone: measure(phone), plain: measure(plain) };
});
if (widths.phone && widths.plain
    && widths.phone.status === widths.plain.status
    && widths.phone.row === widths.plain.row
    && widths.phone.padRight === widths.plain.padRight)
  ok('Status and ••• stay the same width on has-phone and no-phone cards');
else fail('Status and ••• stay the same width on has-phone and no-phone cards', JSON.stringify(widths));

await page.screenshot({ path: ARTIFACTS + '/dispatch-status-width-phone-cards.png', fullPage: true });

async function markOwes(name) {
  await page.evaluate(who => {
    const card = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.innerText || '').indexOf(who) >= 0);
    const btn = card && card.querySelector('button.dsp-status');
    if (btn) btn.click();
  }, name);
  await page.waitForSelector('#dsp-close-menu');
  await page.evaluate(() => {
    const opt = document.querySelector('#dsp-close-menu [data-outcome="Delivered / Owes"]');
    if (opt) opt.click();
  });
  await delay(160);
}

await markOwes('Alex Park');
await delay(80);
const auto = await page.evaluate(() => {
  const rows = (window.__store.settings || []).filter(r => String(r.key || '').indexOf('pwo:') === 0);
  const rec = rows[0] ? JSON.parse(rows[0].value) : null;
  return { count: rows.length, rec };
});
if (auto.count === 1 && auto.rec && auto.rec.dispatch_id && /Alex Park/.test(auto.rec.text) && /Delivered \/ Owes/.test(auto.rec.text) && /\$40/.test(auto.rec.text))
  ok('Delivered / Owes auto-adds a linked People Who Owe post');
else fail('Delivered / Owes auto-adds a linked People Who Owe post', JSON.stringify(auto));

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Alex Park/.test(node.innerText || ''));
  const undo = card && card.querySelector('button[data-act="reopen"]');
  if (undo) undo.click();
});
await page.waitForSelector('#undo-confirm');
await page.evaluate(() => document.getElementById('undo-confirm').click());
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
await delay(160);
await markOwes('Alex Park');
const again = await page.evaluate(() => (window.__store.settings || []).filter(r => String(r.key || '').indexOf('pwo:') === 0).length);
if (again === 1) ok('Marking Delivered / Owes again does not duplicate the board post');
else fail('Marking Delivered / Owes again does not duplicate the board post', String(again));

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Sam Rivera/.test(node.innerText || ''));
  const btn = card && card.querySelector('button.dsp-status');
  if (btn) btn.click();
});
await page.waitForSelector('#dsp-close-menu');
await page.evaluate(() => {
  const opt = document.querySelector('#dsp-close-menu [data-outcome="Paid"]');
  if (opt) opt.click();
});
await delay(160);
const paidCount = await page.evaluate(() => (window.__store.settings || []).filter(r => String(r.key || '').indexOf('pwo:') === 0).length);
if (paidCount === 1) ok('Paid does not add a People Who Owe post');
else fail('Paid does not add a People Who Owe post', String(paidCount));

await page.evaluate(() => { location.hash = '#/owe'; });
await page.waitForFunction(() => /Alex Park/.test(document.getElementById('app').innerText));
const board = await page.evaluate(() => {
  const card = document.querySelector('.pwo-card');
  return {
    text: document.getElementById('app').innerText,
    call: !!(card && card.querySelector('[data-phone-act="call"]')),
    sms: !!(card && card.querySelector('[data-phone-act="text"]')),
    edit: !!(card && card.querySelector('[data-pwo-edit-btn]')),
    del: !!(card && card.querySelector('[data-pwo-del]')),
  };
});
if (/Alex Park/.test(board.text) && /Delivered \/ Owes/.test(board.text) && board.call && board.sms && board.edit && board.del)
  ok('Board card shows the auto-added post with Call, Text, Edit, and Delete');
else fail('Board card shows the auto-added post with Call, Text, Edit, and Delete', JSON.stringify(board));

await page.screenshot({ path: ARTIFACTS + '/people-who-owe-board.png', fullPage: true });

await page.click('#homeBtn');
await page.waitForFunction(() => {
  const badge = document.getElementById('home-owe-badge');
  return badge && badge.textContent.trim() === '1';
});
await page.screenshot({ path: ARTIFACTS + '/people-who-owe-home.png', fullPage: true });
const homeCount = await page.evaluate(() => (document.getElementById('home-owe-badge') || {}).textContent);
if (String(homeCount).trim() === '1') ok('Home badge shows the live open-post count');
else fail('Home badge shows the live open-post count', String(homeCount));

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
