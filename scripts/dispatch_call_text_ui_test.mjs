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
const PHONE = '306-555-0100';
const DIGITS = '3065550100';
const DEFAULTS = [
  "I'm on my way!",
  'Be there in 5 minutes',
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

await page.$eval('#dsp-text', (el, phone) => {
  el.value = 'Sample stop\n' + phone + '\nLeave at the door';
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, PHONE);
await page.click('#dsp-post');
await delay(150);

const phoneLink = await page.evaluate((digits) => {
  const card = document.querySelector('#dsp-feed article');
  const textBtn = card && card.querySelector('[data-phone-act="text"]');
  const callBtn = card && card.querySelector('[data-phone-act="call"]');
  const bodyPhone = /306-555-0100/.test((card && card.querySelector('.dsp-text') && card.querySelector('.dsp-text').textContent) || '');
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
}));
if (back.phone === PHONE && back.presets === 7) ok('Done returns to the Call / Text sheet');
else fail('Done returns to the Call / Text sheet', JSON.stringify(back));

const backdrop = await page.$eval('#dsp-sheet', el => {
  const r = el.getBoundingClientRect();
  return { x: r.left + 8, y: r.top + 8 };
});
await page.mouse.click(backdrop.x, backdrop.y);
await delay(60);
const dismissed = await page.evaluate(() => !document.getElementById('dsp-sheet'));
if (dismissed) ok('tapping outside dismisses the Call / Text sheet');
else fail('tapping outside dismisses the Call / Text sheet');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
