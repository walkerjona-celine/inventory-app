/* Browser checks for Meet Spot priority colors, meet time edit, and countdown badges. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8799;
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

async function hhmmFromNow(page, offsetMin) {
  return page.evaluate(offset => {
    const zone = window._dspHandle.getState().timeZone || 'America/Regina';
    const parts = DspLogic.zoneParts(new Date(), zone);
    let total = parts.hour * 60 + parts.minute + offset;
    total = ((total % 1440) + 1440) % 1440;
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }, offsetMin);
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
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');

await page.evaluate(() => {
  const meet = DspContacts.coerceMeet({ id: 'sample-cafe', name: 'Sample Cafe', aliases: ['Sample Spot'], address: '100 Example Ave' });
  window._dspHandle.getState().meets.push(meet);
});

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}

function cardInfo(match) {
  return page.evaluate(needle => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '').indexOf(needle) >= 0);
    if (!el) return null;
    const badge = el.querySelector('.dsp-badge.meet');
    const style = getComputedStyle(el);
    return {
      meet: el.classList.contains('meet-spot'),
      urgent: el.classList.contains('meet-urgent'),
      badge: badge ? badge.textContent.trim() : '',
      bg: style.backgroundColor,
      border: style.borderTopColor,
      status: (el.querySelector('button.dsp-status') || {}).textContent || '',
      more: !!(el.querySelector('button[data-act="more"]')),
    };
  }, match);
}

const far = await hhmmFromNow(page, 180);
const soon = await hhmmFromNow(page, 25);
await post('Customer A\nSample Cafe\n$' + '20');
await post('Customer B\nSample Cafe');
await post('Customer C\n$15');

await page.evaluate((farTime, soonTime) => {
  const posts = window._dspHandle.getState().posts;
  const a = posts.find(p => /Customer A/.test(p.text || ''));
  const b = posts.find(p => /Customer B/.test(p.text || ''));
  if (a) { a.meet_time = farTime; a.meet_time_manual = true; a.meet_spot_id = 'sample-cafe'; }
  if (b) { b.meet_time = soonTime; b.meet_time_manual = true; b.meet_spot_id = 'sample-cafe'; }
  window._dspHandle.softRender();
}, far, soon);
await delay(40);

const amber = await cardInfo('Customer A');
if (!amber || !amber.meet || amber.urgent || !/^Meet Spot · /.test(amber.badge)) fail('amber Meet Spot card', JSON.stringify(amber));
else ok('open Meet Spot more than 60 minutes away uses the amber card and badge');

const red = await cardInfo('Customer B');
if (!red || !red.meet || !red.urgent || !/^Meet in \d+m · /.test(red.badge)) fail('red Meet Spot card', JSON.stringify(red));
else ok('open Meet Spot within 60 minutes uses the red card and countdown badge');

const plain = await cardInfo('Customer C');
if (!plain || plain.meet || plain.badge) fail('plain post stays normal', JSON.stringify(plain));
else ok('a post without a Meet Spot keeps normal styling');

if (amber && amber.status.indexOf('Status') < 0) fail('Status stays readable on amber card', JSON.stringify(amber));
else ok('Status and menu stay on the tinted Meet Spot card');

try { fs.mkdirSync(ARTIFACTS, { recursive: true }); } catch (e) { /* artifacts folder may already exist */ }
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  if (el) el.scrollIntoView({ block: 'center' });
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'meet_spot_amber_card_mobile.png') });
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer B/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  if (el) el.scrollIntoView({ block: 'center' });
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'meet_spot_red_card_mobile.png') });

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('#dsp-edit-dialog .dsp-edit-meet-time');
const editOpen = await page.evaluate(() => {
  const input = document.querySelector('#dsp-edit-dialog .dsp-edit-meet-time');
  const clear = document.querySelector('#dsp-edit-dialog [data-act="edit-meet-time-clear"]');
  const save = document.querySelector('#dsp-edit-dialog [data-act="save"]');
  const cancel = document.querySelector('#dsp-edit-dialog [data-act="cancel"]');
  return {
    value: input ? input.value : '',
    clear: !!(clear && clear.getBoundingClientRect().height >= 36),
    save: !!(save && save.getBoundingClientRect().height >= 44),
    cancel: !!(cancel && cancel.getBoundingClientRect().height >= 44),
  };
});
if (!editOpen.value || !editOpen.clear || !editOpen.save || !editOpen.cancel) fail('Edit post Meet time control', JSON.stringify(editOpen));
else ok('Edit post shows Meet time with Clear, Save, and Cancel');

await page.$eval('#dsp-edit-dialog .dsp-edit-meet-time', (el, value) => {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, soon);
await page.click('#dsp-edit-dialog [data-act="save"]');
await delay(80);
const afterSet = await page.evaluate(() => window._dspHandle.getState().posts.find(p => /Customer A/.test(p.text || '')));
if (!afterSet || afterSet.meet_time !== soon || !afterSet.meet_time_manual) fail('setting Meet time stores HH:MM', JSON.stringify(afterSet));
else ok('Edit post can set a Meet time');
const afterSetCard = await cardInfo('Customer A');
if (!afterSetCard || !afterSetCard.urgent) fail('saved Meet time within the hour turns red', JSON.stringify(afterSetCard));
else ok('saving a Meet time within the hour switches the card to red');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('#dsp-edit-dialog [data-act="edit-meet-time-clear"]');
await page.click('#dsp-edit-dialog [data-act="edit-meet-time-clear"]');
await page.click('#dsp-edit-dialog [data-act="save"]');
await delay(80);
const afterClear = await page.evaluate(() => window._dspHandle.getState().posts.find(p => /Customer A/.test(p.text || '')));
if (!afterClear || afterClear.meet_time || !afterClear.meet_time_manual) fail('clearing Meet time', JSON.stringify(afterClear));
else ok('Edit post can clear a Meet time');
const afterClearCard = await cardInfo('Customer A');
if (!afterClearCard || !afterClearCard.meet || afterClearCard.urgent || afterClearCard.badge !== 'Meet Spot') fail('cleared Meet time returns amber', JSON.stringify(afterClearCard));
else ok('clearing Meet time leaves an open Meet Spot card amber');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer B/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button.dsp-status').click();
});
await page.waitForSelector('#dsp-close-menu .dsp-close-opt');
await page.click('#dsp-close-menu .dsp-close-opt.primary');
await delay(80);
const closed = await cardInfo('Customer B');
if (!closed || closed.meet || closed.urgent || closed.badge) fail('closed Meet Spot returns to normal', JSON.stringify(closed));
else ok('a completed Meet Spot post returns to normal styling');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all meet priority ui checks passed');
