/* Browser checks for the Dispatch Call / Text sheet and editable SMS templates. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8801;
const ARTIFACTS = '/opt/cursor/artifacts';
const PHONE = '555-010-1234';
const DIGITS = '5550101234';
const NAME = 'Jane Doe';
const DEFAULTS = [
  "I'm on my way!",
  'In 5 minutes',
  '10 minutes',
  '15 minutes',
  'Just pulled up / outside now',
  "I'm at the meet spot",
  'White Pick Up',
];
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

await page.$eval('#dsp-text', (el, payload) => {
  el.value = payload.name + '\n' + payload.phone + '\nLeave at the door';
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, { name: NAME, phone: PHONE });
await page.click('#dsp-post');
await delay(150);

const phoneLink = await page.evaluate((digits) => {
  const card = document.querySelector('#dsp-feed article');
  const textBtn = card && card.querySelector('[data-phone-act="text"]');
  const callBtn = card && card.querySelector('[data-phone-act="call"]');
  const bodyPhone = /555-010-1234/.test((card && card.querySelector('.dsp-text') && card.querySelector('.dsp-text').textContent) || '');
  return {
    textBtn: !!textBtn,
    callBtn: !!callBtn,
    bodyPhone,
    digits,
  };
}, DIGITS);
if (phoneLink.textBtn && phoneLink.callBtn && !phoneLink.bodyPhone) ok('post card shows compact Text and Call icons instead of the raw number');
else fail('post card shows compact Text and Call icons instead of the raw number', JSON.stringify(phoneLink));

const navBefore = page.url();
await page.click('#dsp-feed [data-phone-act="text"]');
await page.waitForSelector('#dsp-sheet .dsp-call-sheet');
await delay(80);
const opened = await page.evaluate((defaults) => {
  const sheet = document.getElementById('dsp-sheet');
  const phone = document.getElementById('dsp-call-phone');
  const call = document.getElementById('dsp-call-go');
  const blank = document.getElementById('dsp-blank-text');
  const blankLabel = blank && blank.textContent;
  const presets = [...document.querySelectorAll('#dsp-sms-presets .dsp-sms-preset')].map(a => ({
    text: a.textContent,
    href: a.getAttribute('href') || '',
  }));
  return {
    url: location.href,
    title: sheet && sheet.querySelector('h2') && sheet.querySelector('h2').textContent,
    phone: phone && phone.textContent,
    close: !!document.getElementById('sheet-close'),
    callHref: call && call.getAttribute('href'),
    blankHref: blank && blank.getAttribute('href'),
    blankLabel,
    presets,
    defaultsShown: defaults.every(text => presets.some(p => p.text === text)),
    edit: !!document.getElementById('dsp-sms-edit'),
    actions: !!(sheet && /Post actions/.test(sheet.textContent || '')),
  };
}, DEFAULTS);
if (page.url() === navBefore && opened.title === 'Call / Text' && opened.phone === PHONE && opened.close && !opened.actions) {
  ok('tapping a post phone opens Call / Text instead of a raw tel: jump');
} else fail('tapping a post phone opens Call / Text instead of a raw tel: jump', JSON.stringify(opened));
if (opened.callHref === 'tel:' + DIGITS) ok('Call uses a sanitized tel: link');
else fail('Call uses a sanitized tel: link', opened.callHref);
if (opened.blankHref === 'sms:' + DIGITS && opened.blankLabel === 'Custom text') ok('Custom text opens sms: with no body');
else fail('Custom text opens sms: with no body', JSON.stringify({ href: opened.blankHref, label: opened.blankLabel }));
if (opened.defaultsShown && opened.presets.length === 7) ok('sheet lists the 7 default quick-text presets');
else fail('sheet lists the 7 default quick-text presets', JSON.stringify(opened.presets));
const ua = await page.evaluate(() => navigator.userAgent);
const ios = /iPhone|iPad|iPod/i.test(ua);
const presetOk = opened.presets.every(p => {
  const body = encodeURIComponent(p.text);
  return ios ? p.href === 'sms:' + DIGITS + '&body=' + body : p.href === 'sms:' + DIGITS + '?body=' + body;
});
if (presetOk) ok('quick-text presets use a platform SMS URI with an encoded body');
else fail('quick-text presets use a platform SMS URI with an encoded body', JSON.stringify({ ua, presets: opened.presets }));

await page.screenshot({ path: ARTIFACTS + '/dispatch_call_text_sheet_mobile.png', fullPage: false });
ok('captured Call / Text sheet preview');

await page.click('#dsp-sms-edit');
await page.waitForSelector('#dsp-sms-new');
await page.$eval('#dsp-sms-new', el => { el.value = 'On the curb'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#dsp-sms-add');
await delay(80);
const added = await page.evaluate(() => ({
  rows: [...document.querySelectorAll('.dsp-sms-edit-text')].map(el => el.textContent),
  stored: (window.__store.settings || []).find(r => r.key === 'dsp:sms_templates'),
  cache: localStorage.getItem('depot.dsp.smsTemplates'),
}));
if (added.rows.indexOf('On the curb') >= 0 && added.stored && /On the curb/.test(added.stored.value) && /On the curb/.test(added.cache || '')) {
  ok('adding a template persists to app_settings and localStorage');
} else fail('adding a template persists to app_settings and localStorage', JSON.stringify(added));

await page.evaluate(() => {
  const row = [...document.querySelectorAll('.dsp-sms-edit-row')].find(el => /On the curb/.test(el.textContent || ''));
  row.querySelector('[data-sms-edit]').click();
});
await page.waitForSelector('#dsp-sms-edit-input');
await page.$eval('#dsp-sms-edit-input', el => { el.value = 'At the side door'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('[data-sms-save]');
await delay(80);
const edited = await page.evaluate(() => ({
  rows: [...document.querySelectorAll('.dsp-sms-edit-text')].map(el => el.textContent),
  stored: ((window.__store.settings || []).find(r => r.key === 'dsp:sms_templates') || {}).value || '',
}));
if (edited.rows.indexOf('At the side door') >= 0 && edited.rows.indexOf('On the curb') < 0 && /At the side door/.test(edited.stored)) {
  ok('editing a template persists the new wording');
} else fail('editing a template persists the new wording', JSON.stringify(edited));

await page.evaluate(() => {
  const row = [...document.querySelectorAll('.dsp-sms-edit-row')].find(el => /At the side door/.test(el.textContent || ''));
  row.querySelector('[data-sms-del]').click();
});
await delay(80);
const deleted = await page.evaluate(() => ({
  rows: [...document.querySelectorAll('.dsp-sms-edit-text')].map(el => el.textContent),
  stored: ((window.__store.settings || []).find(r => r.key === 'dsp:sms_templates') || {}).value || '',
}));
if (deleted.rows.indexOf('At the side door') < 0 && deleted.stored.indexOf('At the side door') < 0) ok('deleting a template persists');
else fail('deleting a template persists', JSON.stringify(deleted));

await page.evaluate(() => {
  window.__dspVisibleFrame = { top: 0, left: 0, width: 390, height: 420 };
  window.dispatchEvent(new Event('resize'));
});
await delay(80);
await page.click('#dsp-sms-new');
await delay(80);
const keyboard = await page.evaluate(() => {
  const wrap = document.getElementById('dsp-sheet');
  const sheet = wrap && wrap.querySelector('.dsp-sheet');
  const input = document.getElementById('dsp-sms-new');
  const wrapBox = wrap && wrap.getBoundingClientRect();
  const sheetStyle = sheet ? getComputedStyle(sheet) : null;
  const inputBox = input && input.getBoundingClientRect();
  return {
    wrapHeight: wrap ? wrap.style.height : '',
    canScroll: !!(sheet && /(auto|scroll)/.test(sheetStyle.overflowY)),
    inputVisible: !!(inputBox && wrapBox && inputBox.top >= wrapBox.top - 2 && inputBox.bottom <= wrapBox.bottom + 2),
  };
});
if (keyboard.wrapHeight === '420px' && keyboard.canScroll && keyboard.inputVisible) ok('template editor stays scrollable on a short keyboard viewport');
else fail('template editor stays scrollable on a short keyboard viewport', JSON.stringify(keyboard));

await page.click('#dsp-sms-reset');
await delay(80);
const reset = await page.evaluate((defaults) => ({
  rows: [...document.querySelectorAll('.dsp-sms-edit-text')].map(el => el.textContent),
  stored: ((window.__store.settings || []).find(r => r.key === 'dsp:sms_templates') || {}).value || '',
  defaultsOk: defaults.every(text => [...document.querySelectorAll('.dsp-sms-edit-text')].some(el => el.textContent === text)),
}), DEFAULTS);
if (reset.defaultsOk && DEFAULTS.every(text => reset.stored.indexOf(text) >= 0)) ok('reset restores the default templates');
else fail('reset restores the default templates', JSON.stringify(reset));

await page.click('#dsp-sms-done');
await page.waitForSelector('#dsp-sms-presets');
const back = await page.evaluate(() => ({
  phone: (document.getElementById('dsp-call-phone') || {}).textContent || '',
  presets: document.querySelectorAll('#dsp-sms-presets .dsp-sms-preset').length,
  close: !!document.getElementById('sheet-close'),
  cancel: !!document.getElementById('sheet-cancel'),
}));
if (back.phone === PHONE && back.presets === 7) ok('Done returns to the Call / Text sheet');
else fail('Done returns to the Call / Text sheet', JSON.stringify(back));

async function sheetGone() {
  await delay(120);
  return page.evaluate(() => !document.getElementById('dsp-sheet') && !document.body.classList.contains('dsp-sheet-open') && !document.body.classList.contains('dsp-modal-lock'));
}
async function openCallText() {
  if (await page.evaluate(() => !!document.getElementById('dsp-sheet'))) {
    await page.keyboard.press('Escape');
    await delay(80);
  }
  await page.click('#dsp-feed [data-phone-act="text"]');
  await page.waitForSelector('#dsp-sheet .dsp-call-sheet #sheet-close');
  await delay(100);
}
async function tapClose() {
  const box = await page.$eval('#sheet-close', el => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  await page.touchscreen.tap(box.x, box.y);
}

const touchReach = await page.evaluate(() => {
  const btn = document.getElementById('sheet-close');
  let reached = false;
  const mark = () => { reached = true; };
  document.addEventListener('touchend', mark);
  btn.dispatchEvent(new Event('touchend', { bubbles: true }));
  document.removeEventListener('touchend', mark);
  const r = btn.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return {
    reached,
    hitClose: !!(hit && (hit.id === 'sheet-close' || (hit.closest && hit.closest('#sheet-close')))),
    top: r.top,
  };
});
if (touchReach.reached && touchReach.hitClose) ok('Call / Text close control stays hittable and does not swallow touchend');
else fail('Call / Text close control stays hittable and does not swallow touchend', JSON.stringify(touchReach));

await tapClose();
if (await sheetGone()) ok('tapping × closes the Call / Text sheet');
else fail('tapping × closes the Call / Text sheet');

await openCallText();
await page.click('#sheet-cancel');
if (await sheetGone()) ok('Close button dismisses the Call / Text sheet');
else fail('Close button dismisses the Call / Text sheet');

await openCallText();
const backdrop = await page.$eval('#dsp-sheet', el => {
  const r = el.getBoundingClientRect();
  return { x: r.left + 8, y: r.top + 8 };
});
await page.touchscreen.tap(backdrop.x, backdrop.y);
if (await sheetGone()) ok('tapping outside dismisses the Call / Text sheet');
else fail('tapping outside dismisses the Call / Text sheet', JSON.stringify(await page.evaluate(() => ({
  sheet: !!document.getElementById('dsp-sheet'),
  lock: document.body.classList.contains('dsp-modal-lock'),
}))));

await openCallText();
await page.keyboard.press('Escape');
if (await sheetGone()) ok('Escape closes the Call / Text sheet');
else fail('Escape closes the Call / Text sheet', JSON.stringify(await page.evaluate(() => ({
  sheet: !!document.getElementById('dsp-sheet'),
  lock: document.body.classList.contains('dsp-modal-lock'),
}))));

await openCallText();
await page.click('#dsp-sms-edit');
await page.waitForSelector('#dsp-sms-editor, #dsp-sms-new');
await tapClose();
if (await sheetGone()) ok('tapping × closes the Edit templates sheet');
else fail('tapping × closes the Edit templates sheet');

await openCallText();
await page.$eval('#dsp-call-go', a => a.addEventListener('click', e => e.preventDefault()));
await page.tap('#dsp-call-go');
await page.evaluate(() => {
  window.__dspVisibleFrame = { top: 47, left: 0, width: 390, height: 520 };
  window.dispatchEvent(new Event('resize'));
  if (window.visualViewport) window.visualViewport.dispatchEvent(new Event('resize'));
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('pageshow'));
});
await delay(80);
const afterResume = await page.evaluate(() => {
  const btn = document.getElementById('sheet-close');
  const wrap = document.getElementById('dsp-sheet');
  if (!btn || !wrap) return { open: !!wrap, close: !!btn };
  const r = btn.getBoundingClientRect();
  const wr = wrap.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return {
    open: true,
    close: true,
    inView: r.top >= wr.top - 1 && r.bottom <= wr.bottom + 1,
    hitClose: !!(hit && (hit.id === 'sheet-close' || (hit.closest && hit.closest('#sheet-close')))),
  };
});
if (afterResume.open && afterResume.close && afterResume.inView && afterResume.hitClose) ok('Call / Text stays closable after a Call tap and PWA resume');
else fail('Call / Text stays closable after a Call tap and PWA resume', JSON.stringify(afterResume));
await tapClose();
if (await sheetGone()) ok('tapping × closes Call / Text after resume and viewport resize');
else fail('tapping × closes Call / Text after resume and viewport resize');

await openCallText();
await page.evaluate(() => {
  const btn = document.getElementById('sheet-close');
  if (!btn) return;
  btn.onclick = null;
  btn._sheetClose = null;
});
await tapClose();
if (await sheetGone()) ok('× still closes Call / Text if the button handler was lost');
else fail('× still closes Call / Text if the button handler was lost');

await page.click('#dsp-tabs [data-tab="customers"]');
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-first');
await page.type('#sheet-first', 'Jane');
await page.type('#sheet-last', 'Doe');
await page.type('.sheet-phone-num', PHONE);
await page.click('#sheet-save');
await page.waitForSelector('#dsp-customers a.dsp-tel');
await page.click('#dsp-customers a.dsp-tel');
await page.waitForSelector('#dsp-sheet .dsp-call-sheet #sheet-close');
const fromCustomers = await page.evaluate(() => ({
  title: (document.querySelector('#dsp-sheet h2') || {}).textContent || '',
  phone: (document.getElementById('dsp-call-phone') || {}).textContent || '',
}));
if (fromCustomers.title === 'Call / Text' && fromCustomers.phone === PHONE) ok('Customers phone opens the Call / Text sheet');
else fail('Customers phone opens the Call / Text sheet', JSON.stringify(fromCustomers));
await tapClose();
if (await sheetGone()) ok('tapping × closes Call / Text opened from Customers');
else fail('tapping × closes Call / Text opened from Customers');

await page.click('#dsp-tabs [data-tab="feed"]');
await page.waitForSelector('#dsp-feed [data-phone-act="text"]');
await openCallText();
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('#dsp-tabs');
const afterReload = await page.evaluate(() => ({
  sheet: !!document.getElementById('dsp-sheet'),
  lock: document.body.classList.contains('dsp-modal-lock'),
  stored: Object.keys(localStorage).filter(k => /sheet|modal|call-text/i.test(k)),
}));
if (!afterReload.sheet && !afterReload.lock && afterReload.stored.length === 0) ok('reload does not restore a stuck Call / Text modal');
else fail('reload does not restore a stuck Call / Text modal', JSON.stringify(afterReload));

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
