/* Browser checks for Dispatch photo scan, match chips, and one-tap photo remove. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8798;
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
await page.waitForSelector('#dsp-text');

async function attachSamplePhoto(selector) {
  await page.$eval(selector, async el => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 900;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1f3a5f';
    ctx.fillRect(0, 0, 1600, 900);
    ctx.fillStyle = '#fff';
    ctx.font = '48px sans-serif';
    ctx.fillText('ORDER SLIP', 40, 80);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    const file = new File([blob], 'order.jpg', { type: 'image/jpeg' });
    const dt = new DataTransfer();
    dt.items.add(file);
    el.files = dt.files;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await delay(280);
}

await page.click('#dsp-plus');
const scanDrawer = await page.$('#dsp-scan-drawer');
if (scanDrawer) ok('composer shows a Scan Photo button');
else fail('composer shows a Scan Photo button');
await page.click('#dsp-plus');

await attachSamplePhoto('#dsp-photo-file');
const compose = await page.evaluate(() => ({
  thumbs: document.querySelectorAll('#dsp-compose-photos .dsp-photo-thumb').length,
  remove: !!document.querySelector('#dsp-compose-photos [data-compose-photo-del]'),
  scan: (document.getElementById('dsp-scan-photo') || {}).textContent || '',
}));
if (compose.thumbs === 1 && compose.remove && /Scan Photo/.test(compose.scan)) ok('attached photo keeps a thumbnail, remove button, and Scan Photo');
else fail('attached photo keeps a thumbnail, remove button, and Scan Photo', JSON.stringify(compose));

await page.evaluate(() => {
  window.__store.nextScan = {
    status: 'done',
    drafts: [{
      label: 'Alex Park',
      text: 'Alex Park\n412 Maple Ave\n2 red\n$80',
      matched_customer_name: 'Alex Park',
      matched_by: 'address',
      note: 'Leave at the side door',
    }],
  };
});
await page.click('#dsp-scan-photo');
await page.waitForFunction(() => /Alex Park/.test((document.getElementById('dsp-text') || {}).value || ''), { timeout: 5000 }).catch(() => {});
const drafted = await page.evaluate(() => ({
  text: (document.getElementById('dsp-text') || {}).value || '',
  match: (document.getElementById('dsp-scan-match') || {}).textContent || '',
  note: (document.getElementById('dsp-scan-note') || {}).textContent || '',
  thumbs: document.querySelectorAll('#dsp-compose-photos .dsp-photo-thumb').length,
  scanning: !(document.getElementById('dsp-scan-status') || {}).hidden,
}));
if (/412 Maple Ave/.test(drafted.text) && /Matched by address: Alex Park/.test(drafted.match) && drafted.thumbs === 1 && !drafted.scanning) {
  ok('one scan draft fills the composer and keeps the photo');
} else fail('one scan draft fills the composer and keeps the photo', JSON.stringify(drafted));

await page.evaluate(() => {
  window.__store.nextScan = {
    status: 'done',
    drafts: [{
      label: 'Riley Chen',
      text: 'Riley Chen\n55 Cedar Lane\n306-555-0142\n2 red\n$80',
      contact: { name: 'Riley Chen', phone: '306-555-0142', address: '55 Cedar Lane' },
    }],
  };
});
await page.click('#dsp-scan-photo');
await page.waitForFunction(() => /Riley Chen/.test((document.getElementById('dsp-text') || {}).value || ''), { timeout: 5000 }).catch(() => {});
const addVisible = await page.evaluate(() => {
  const btn = document.getElementById('dsp-scan-add-contact');
  return {
    hidden: !btn || btn.hidden,
    text: (document.getElementById('dsp-text') || {}).value || '',
    label: btn ? btn.textContent.trim() : '',
  };
});
if (!addVisible.hidden && addVisible.label === 'Add Contact' && /Riley Chen/.test(addVisible.text)) ok('unmatched scanned contact shows Add Contact in the composer');
else fail('unmatched scanned contact shows Add Contact in the composer', JSON.stringify(addVisible));

await page.click('#dsp-scan-add-contact');
await page.waitForSelector('#sheet-save');
const prefilled = await page.evaluate(() => ({
  first: (document.getElementById('sheet-first') || {}).value || '',
  last: (document.getElementById('sheet-last') || {}).value || '',
  phone: (document.querySelector('#sheet-phones .sheet-phone-num') || {}).value || '',
  address: (document.querySelector('#sheet-addresses .sheet-addr-text') || {}).value || '',
  title: ((document.querySelector('#dsp-sheet h2') || {}).textContent || ''),
}));
if (prefilled.title === 'Add contact' && prefilled.first === 'Riley' && prefilled.last === 'Chen' && /306-555-0142/.test(prefilled.phone) && /55 Cedar Lane/.test(prefilled.address)) {
  ok('Add Contact opens the customer form pre-filled from the scan');
} else fail('Add Contact opens the customer form pre-filled from the scan', JSON.stringify(prefilled));

await page.click('#sheet-save');
await delay(180);
const savedContact = await page.evaluate(() => {
  const customers = (window.__store.settings || []).filter(r => String(r.key).indexOf('dsp:cust:') === 0).map(r => {
    try { return JSON.parse(r.value); } catch (e) { return null; }
  }).filter(Boolean);
  const riley = customers.find(c => /Riley/.test(c.name || '') || /Riley/.test(c.first_name || ''));
  return {
    text: (document.getElementById('dsp-text') || {}).value || '',
    chip: (document.getElementById('dsp-scan-match') || {}).textContent || '',
    addHidden: !!(document.getElementById('dsp-scan-add-contact') || {}).hidden,
    saved: !!(riley && /306-555-0142/.test(JSON.stringify(riley)) && /55 Cedar Lane/.test(JSON.stringify(riley))),
    sheet: !!document.getElementById('dsp-sheet'),
  };
});
if (savedContact.saved && /Riley Chen/.test(savedContact.text) && savedContact.chip === 'Saved contact: Riley Chen' && savedContact.addHidden && !savedContact.sheet) {
  ok('saving a scanned contact keeps the composer draft and updates the chip');
} else fail('saving a scanned contact keeps the composer draft and updates the chip', JSON.stringify(savedContact));

await page.evaluate(() => {
  window.__store.nextScan = {
    status: 'done',
    drafts: [
      { label: 'Alex Park', text: 'Alex Park\n412 Maple Ave\n2 red\n$80', matched_customer_name: 'Alex Park', matched_by: 'address' },
      { label: 'Samira Cole', text: 'Samira Cole\n88 Pine St\n2 red\n$80', matched_customer_name: 'Samira Cole', matched_by: 'phone' },
      { label: 'Jordan Hale', text: 'Jordan Hale\n19 Oak Rd\n2 red\n$80' },
    ],
  };
});
await page.click('#dsp-scan-photo');
await page.waitForSelector('#dsp-sheet', { timeout: 5000 }).catch(() => {});
const picker = await page.evaluate(() => {
  const sheet = document.getElementById('dsp-sheet');
  return {
    open: !!sheet,
    title: sheet ? ((sheet.querySelector('h2') || {}).textContent || '') : '',
    labels: sheet ? [...sheet.querySelectorAll('.dsp-scan-draft-pick strong')].map(el => el.textContent.trim()) : [],
    add: sheet ? [...sheet.querySelectorAll('[data-scan-contact]')].map(btn => btn.textContent.trim()) : [],
  };
});
if (picker.open && picker.title === 'Orders found in photo' && picker.labels.join('|') === 'Alex Park|Samira Cole|Jordan Hale') {
  ok('multi-order scan opens the Orders found in photo picker');
} else fail('multi-order scan opens the Orders found in photo picker', JSON.stringify(picker));
if (picker.add.length === 3 && picker.add.every(label => label === 'Add Contact')) ok('unmatched picker cards show Add Contact');
else fail('unmatched picker cards show Add Contact', JSON.stringify(picker.add));

await page.click('[data-scan-draft="1"]');
await delay(120);
const picked = await page.evaluate(() => ({
  text: (document.getElementById('dsp-text') || {}).value || '',
  chip: (document.getElementById('dsp-scan-again') || {}).textContent || '',
  hidden: !!(document.getElementById('dsp-scan-again') || {}).hidden,
  sheet: !!document.getElementById('dsp-sheet'),
  thumbs: document.querySelectorAll('#dsp-compose-photos .dsp-photo-thumb').length,
}));
if (/Samira Cole/.test(picked.text) && picked.chip === 'Pick another (2 left)' && !picked.hidden && !picked.sheet && picked.thumbs === 1) {
  ok('picking one draft fills the composer and leaves the rest');
} else fail('picking one draft fills the composer and leaves the rest', JSON.stringify(picked));

await page.click('#dsp-compose-photos [data-compose-photo-del]');
await delay(80);
const removedCompose = await page.evaluate(() => document.querySelectorAll('#dsp-compose-photos .dsp-photo-thumb').length);
if (removedCompose === 0) ok('composer remove button deletes the attached photo in one tap');
else fail('composer remove button deletes the attached photo in one tap', String(removedCompose));

await page.$eval('#dsp-text', el => {
  el.value = 'Alex Park\n412 Maple Ave\n2 red\n$80';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await attachSamplePhoto('#dsp-photo-file');
await page.click('#dsp-post');
await delay(220);
const card = await page.evaluate(() => {
  const article = [...document.querySelectorAll('#dsp-feed article')].find(el => /Alex Park/.test(el.textContent || ''));
  return {
    found: !!article,
    scan: !!(article && [...article.querySelectorAll('button')].some(b => b.textContent.trim() === 'Scan')),
    remove: !!(article && article.querySelector('[data-act="photo-del"]')),
    thumbs: article ? article.querySelectorAll('.dsp-photo-thumb').length : 0,
  };
});
if (card.found && card.scan && card.remove && card.thumbs === 1) ok('open photo post shows Scan and a one-tap remove button');
else fail('open photo post shows Scan and a one-tap remove button', JSON.stringify(card));

await page.evaluate(() => {
  window.__store.nextScan = {
    status: 'done',
    drafts: [{
      label: 'Alex Park',
      text: 'Alex Park\n412 Maple Ave\n2 red\n$80\nCall when close',
      matched_customer_name: 'Alex Park',
      matched_by: 'address',
      note: 'Gate code 12',
    }],
  };
  const article = [...document.querySelectorAll('#dsp-feed article')].find(el => /Alex Park/.test(el.textContent || ''));
  const scan = article && [...article.querySelectorAll('button')].find(b => b.textContent.trim() === 'Scan');
  if (scan) scan.click();
});
await page.waitForSelector('#dsp-edit-dialog', { timeout: 5000 }).catch(() => {});
const edited = await page.evaluate(() => {
  const dialog = document.getElementById('dsp-edit-dialog') || document.getElementById('dsp-edit-wrap');
  const ta = dialog && dialog.querySelector('textarea.dsp-edit');
  return {
    open: !!dialog,
    text: ta ? ta.value : '',
    match: dialog ? ((dialog.querySelector('.dsp-match-chip') || {}).textContent || '') : '',
    thumbs: dialog ? dialog.querySelectorAll('.dsp-photo-thumb').length : 0,
    remove: !!(dialog && dialog.querySelector('[data-act="photo-del"]')),
  };
});
if (edited.open && /Call when close/.test(edited.text) && /Matched by address: Alex Park/.test(edited.match) && edited.thumbs === 1 && edited.remove) {
  ok('scanning an open photo post opens Edit with the draft and keeps the photo');
} else fail('scanning an open photo post opens Edit with the draft and keeps the photo', JSON.stringify(edited));

await page.click('#dsp-edit-wrap [data-act="cancel"]');
await delay(80);
await page.evaluate(() => {
  const article = [...document.querySelectorAll('#dsp-feed article')].find(el => /Alex Park/.test(el.textContent || ''));
  const del = article && article.querySelector('[data-act="photo-del"]');
  if (del) del.click();
});
await delay(180);
const afterRemove = await page.evaluate(() => {
  const article = [...document.querySelectorAll('#dsp-feed article')].find(el => /Alex Park/.test(el.textContent || ''));
  const posts = (window.__store.settings || []).filter(r => String(r.key).indexOf('dsp:') === 0 && String(r.key).indexOf('dsp:cust:') !== 0 && String(r.key).indexOf('dsp:meet:') !== 0 && String(r.key).indexOf('dsp:scan:') !== 0 && String(r.key).indexOf('dsp:tally:') !== 0).map(r => {
    try { return JSON.parse(r.value); } catch (e) { return null; }
  }).filter(p => p && /Alex Park/.test(p.text || ''));
  return {
    thumbs: article ? article.querySelectorAll('.dsp-photo-thumb').length : -1,
    photos: posts[0] && posts[0].photos ? posts[0].photos.length : -1,
  };
});
if (afterRemove.thumbs === 0 && afterRemove.photos === 0) ok('open card remove button deletes the photo in one tap');
else fail('open card remove button deletes the photo in one tap', JSON.stringify(afterRemove));

await attachSamplePhoto('#dsp-photo-file');
await page.$eval('#dsp-text', el => {
  el.value = 'Samira Cole\n88 Pine St\n2 red\n$80';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-post');
await delay(220);
await page.evaluate(() => {
  const article = [...document.querySelectorAll('#dsp-feed article')].find(el => /Samira Cole/.test(el.textContent || ''));
  const status = article && article.querySelector('[data-act="status"]');
  if (status) status.click();
});
await page.waitForSelector('#dsp-close-menu');
await page.evaluate(() => {
  const paid = [...document.querySelectorAll('#dsp-close-menu [data-outcome]')].find(btn => btn.dataset.outcome === 'Paid');
  if (paid) paid.click();
});
await delay(220);
const done = await page.evaluate(() => {
  const article = [...document.querySelectorAll('#dsp-feed article')].find(el => /Samira Cole/.test(el.textContent || ''));
  const posts = (window.__store.settings || []).map(r => {
    try { return JSON.parse(r.value); } catch (e) { return null; }
  }).filter(p => p && /Samira Cole/.test(p.text || ''));
  return {
    thumbs: article ? article.querySelectorAll('.dsp-photo-thumb').length : -1,
    photos: posts[0] && Array.isArray(posts[0].photos) ? posts[0].photos.length : -1,
    status: posts[0] && posts[0].status,
    media: (window.__store.settings || []).filter(r => String(r.key).indexOf('media:dsp:') === 0).length,
  };
});
if (done.status === 'done' && done.thumbs === 0 && done.photos === 0) ok('marking a photo post Done strips the attached photo');
else fail('marking a photo post Done strips the attached photo', JSON.stringify(done));

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
