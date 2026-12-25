/* Browser checks that warning popups and failed saves sound the Ahooga horn. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8843;
const ARTIFACTS = '/opt/cursor/artifacts';
const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
let failed = 0;
const fail = (name, detail) => { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); };
const ok = name => console.log('ok  ' + name);

function waitServer(pagePath) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      fetch('http://127.0.0.1:' + PORT + pagePath).then(r => r.ok ? resolve() : retry()).catch(retry);
      function retry() {
        if (Date.now() - start > 8000) reject(new Error('server'));
        else setTimeout(tick, 100);
      }
    };
    tick();
  });
}

await waitServer('/scripts/dispatch_harness.html');
fs.mkdirSync(ARTIFACTS, { recursive: true });
const clip = await fetch('http://127.0.0.1:' + PORT + '/sounds/warning-horn.mp3');
if (clip.ok && Number(clip.headers.get('content-length') || 0) > 1000) ok('server serves sounds/warning-horn.mp3');
else fail('server serves sounds/warning-horn.mp3', String(clip.status));

const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--autoplay-policy=no-user-gesture-required'],
});

async function spySounds(page) {
  await page.evaluate(() => {
    window.__hornPlays = 0;
    window.__chaPlays = 0;
    window.__hornSrc = [];
    window.__htmlAudioConstructs = 0;
    window.__htmlAudioPlays = 0;
    window.__clipStarts = 0;
    const horn = window.WarningHorn && WarningHorn.play;
    if (horn) {
      WarningHorn.play = function () {
        window.__hornPlays += 1;
        window.__hornSrc.push(WarningHorn.soundUrl());
        try { return horn.apply(this, arguments); } catch (e) {}
      };
    }
    const cha = window.ChaChing && ChaChing.play;
    if (cha) {
      ChaChing.play = function () {
        window.__chaPlays += 1;
        try { return cha.apply(this, arguments); } catch (e) {}
      };
    }
    const NativeAudio = window.Audio;
    window.Audio = function (src) {
      window.__htmlAudioConstructs += 1;
      const audio = src ? new NativeAudio(src) : new NativeAudio();
      const play = audio.play.bind(audio);
      audio.play = function () {
        window.__htmlAudioPlays += 1;
        return play().catch(() => {});
      };
      return audio;
    };
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC && AC.prototype && AC.prototype.createBufferSource && !AC.prototype.__depotHornSpy) {
      const origSource = AC.prototype.createBufferSource;
      AC.prototype.createBufferSource = function () {
        const node = origSource.call(this);
        const start = node.start.bind(node);
        node.start = function () {
          const dur = node.buffer && node.buffer.duration || 0;
          if (dur > 0.05) window.__clipStarts += 1;
          return start.apply(this, arguments);
        };
        return node;
      };
      AC.prototype.__depotHornSpy = true;
    }
  });
}

const page = await browser.newPage();
const errors = [];
page.on('pageerror', err => errors.push(String(err)));
page.on('dialog', async dialog => { await dialog.accept(); });
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
const resolved = await page.evaluate(async () => {
  const url = window.WarningHorn ? WarningHorn.soundUrl() : '';
  let status = 0;
  try { status = (await fetch(url)).status; } catch (e) { status = 0; }
  return { url, status, cha: window.ChaChing ? ChaChing.soundUrl() : '' };
});
if (/\/sounds\/warning-horn\.mp3/.test(resolved.url) && resolved.url.indexOf('/scripts/sounds/') < 0 && resolved.status === 200)
  ok('harness resolves warning-horn.mp3 beside sounds.js');
else fail('harness resolves warning-horn.mp3 beside sounds.js', JSON.stringify(resolved));
await spySounds(page);

await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-feed');
await page.$eval('#dsp-text', (el) => { el.value = 'Alex Park'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#dsp-post');
await delay(80);
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Alex Park/.test(node.innerText || ''));
  el.querySelector('button.dsp-status').click();
});
await page.waitForSelector('#dsp-close-menu', { timeout: 8000 });
await page.evaluate(() => {
  const opt = [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid');
  opt.click();
});
await page.waitForSelector('#dsp-paid-anyway');
const missing = await page.evaluate(() => ({
  horn: window.__hornPlays,
  cha: window.__chaPlays,
  sheet: (document.getElementById('dsp-sheet') || {}).innerText || '',
  src: (window.__hornSrc || []).slice(-1)[0] || '',
}));
if (missing.horn === 1 && missing.cha === 0 && /missing the product and price or total/.test(missing.sheet) && /warning-horn\.mp3/.test(missing.src))
  ok('Paid missing product and total shows the warning and sounds the horn');
else fail('Paid missing product and total shows the warning and sounds the horn', JSON.stringify(missing));
await delay(150);
const hornAudio = await page.evaluate(() => ({
  htmlConstructs: window.__htmlAudioConstructs || 0,
  htmlPlays: window.__htmlAudioPlays || 0,
  clipStarts: window.__clipStarts || 0,
  media: navigator.mediaSession ? { metadata: navigator.mediaSession.metadata, state: navigator.mediaSession.playbackState } : null,
}));
if (hornAudio.htmlConstructs === 0 && hornAudio.htmlPlays === 0 && hornAudio.clipStarts >= 1)
  ok('warning horn uses Web Audio and never starts HTML audio');
else fail('warning horn uses Web Audio and never starts HTML audio', JSON.stringify(hornAudio));
if (!hornAudio.media || (!hornAudio.media.metadata && (hornAudio.media.state === 'none' || hornAudio.media.state === undefined)))
  ok('warning horn does not claim the media session');
else fail('warning horn does not claim the media session', JSON.stringify(hornAudio.media));
await page.screenshot({ path: ARTIFACTS + '/dispatch_missing_paid_horn.png' });
await page.click('#dsp-paid-anyway');
await delay(80);
const afterAnyway = await page.evaluate(() => ({ horn: window.__hornPlays, cha: window.__chaPlays }));
if (afterAnyway.cha === 1) ok('Mark Paid anyway still plays Cha-Ching');
else fail('Mark Paid anyway still plays Cha-Ching', JSON.stringify(afterAnyway));

await page.evaluate(() => { window.__store.failUpsert = true; window.__hornPlays = 0; });
await page.click('#homeBtn');
await page.waitForSelector('button[data-h="#/owe"]');
await page.click('button[data-h="#/owe"]');
await page.waitForSelector('#pwo-text');
await page.$eval('#pwo-text', (el) => { el.value = 'Riley Chen\n$15 owes'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#pwo-post');
await delay(120);
const pwoFail = await page.evaluate(() => ({
  horn: window.__hornPlays,
  toast: (document.getElementById('toast') || {}).textContent || '',
}));
if (pwoFail.horn >= 1 && /Could not save that post/.test(pwoFail.toast))
  ok('People Who Owe failed save shows the error and sounds the horn');
else fail('People Who Owe failed save shows the error and sounds the horn', JSON.stringify(pwoFail));
await page.screenshot({ path: ARTIFACTS + '/pwo_failed_save_horn.png' });

await page.evaluate(() => {
  window.__store.failUpsert = false;
  window.__hornPlays = 0;
  window.__store.settings.push({
    key: 'acct:alex-shop',
    value: JSON.stringify({
      id: 'alex-shop',
      name: 'Alex Shop',
      type: 'wholesale',
      mode: 'normal',
      start_balance: 80,
      start_date: '2026-12-01',
    }),
  });
});
await page.evaluate(() => { location.hash = '#/accounts/payment/alex-shop?back=acct'; });
await page.waitForSelector('#ae-pay');
await page.evaluate(() => { window.__store.failUpsert = true; window.__hornPlays = 0; window.__chaPlays = 0; });
await page.$eval('#ae-pay', el => { el.value = '25.00'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#ae-save');
await delay(150);
const acctFail = await page.evaluate(() => ({
  horn: window.__hornPlays,
  toast: (document.getElementById('toast') || {}).textContent || '',
}));
if (acctFail.horn >= 1 && /Problem:/.test(acctFail.toast))
  ok('Account failed payment save shows the error and sounds the horn');
else fail('Account failed payment save shows the error and sounds the horn', JSON.stringify(acctFail));

const editor = await browser.newPage();
editor.on('pageerror', err => errors.push(String(err)));
editor.on('dialog', async dialog => { await dialog.accept(); });
await editor.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await editor.goto('http://127.0.0.1:' + PORT + '/scripts/product_editor_harness.html#/inventory', { waitUntil: 'domcontentloaded', timeout: 15000 });
await editor.waitForSelector('#prod-edit-open', { timeout: 8000 });
await spySounds(editor);
await editor.click('#prod-edit-open');
await editor.waitForSelector('#pe-unlock', { timeout: 8000 });
await editor.click('#pe-unlock');
await editor.waitForSelector('#pe-warn-wrap', { timeout: 8000 });
const warn = await editor.evaluate(() => ({
  horn: window.__hornPlays,
  title: (document.getElementById('pe-warn-title') || {}).textContent || '',
  body: (document.getElementById('pe-warn-body') || {}).textContent || '',
  src: (window.__hornSrc || []).slice(-1)[0] || '',
}));
if (warn.horn === 1 && /Let Celine handle this/.test(warn.title) && /Celine/.test(warn.body) && /warning-horn\.mp3/.test(warn.src))
  ok('Inventory edit warning shows the Celine popup and sounds the horn');
else fail('Inventory edit warning shows the Celine popup and sounds the horn', JSON.stringify(warn));
await editor.screenshot({ path: ARTIFACTS + '/inventory_celine_warn_horn.png' });
await editor.click('#pe-warn-cancel');
await editor.waitForFunction(() => !document.getElementById('pe-warn-wrap'));
const afterCancel = await editor.evaluate(() => window.__hornPlays);
if (afterCancel === 1) ok('Canceling the Celine warning does not replay the horn');
else fail('Canceling the Celine warning does not replay the horn', String(afterCancel));

await page.evaluate(() => { window.__store.failUpsert = false; window.__hornPlays = 0; leaveGuard = null; });
await page.evaluate(() => { location.hash = '#/owe'; });
await page.waitForSelector('#pwo-text', { timeout: 8000 });
await page.$eval('#pwo-text', (el) => { el.value = 'Jordan Lee unsaved'; el.dispatchEvent(new Event('input', { bubbles: true })); });
const leaveDialogs = [];
page.removeAllListeners('dialog');
page.on('dialog', async dialog => {
  leaveDialogs.push(dialog.message());
  await dialog.dismiss();
});
await page.evaluate(() => {
  const t = document.getElementById('toast');
  if (t && !t.hidden) t.click();
});
await page.evaluate(() => document.getElementById('homeBtn').click());
await delay(80);
const leave = await page.evaluate(() => ({
  horn: window.__hornPlays,
  hash: location.hash,
}));
if (leave.horn >= 1 && leaveDialogs.some(msg => /Leave without saving this post/.test(msg)) && /owe/.test(leave.hash))
  ok('Leaving an unsaved People Who Owe post sounds the horn and keeps the confirm');
else fail('Leaving an unsaved People Who Owe post sounds the horn and keeps the confirm', JSON.stringify({ leave, leaveDialogs }));
await page.screenshot({ path: ARTIFACTS + '/pwo_leave_without_saving_horn.png' });

await page.evaluate(() => {
  const ta = document.getElementById('pwo-text');
  if (ta) { ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); }
});
page.removeAllListeners('dialog');
page.on('dialog', async dialog => { await dialog.dismiss(); });
await page.evaluate(() => { window.__hornPlays = 0; leaveGuard = null; location.hash = '#/dispatch'; });
await page.waitForSelector('#dsp-feed', { timeout: 8000 });
await page.waitForSelector('#dsp-text', { timeout: 8000 });
await page.$eval('#dsp-text', (el) => { el.value = 'Casey Ng\n1 box\n$20'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.evaluate(() => document.getElementById('dsp-post').click());
await delay(80);
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Casey Ng/.test(node.innerText || ''));
  el.querySelector('button.dsp-status').click();
});
await page.waitForSelector('#dsp-close-menu', { timeout: 8000 });
await page.evaluate(() => {
  const opt = [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid');
  opt.click();
});
await delay(80);
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Casey Ng/.test(node.innerText || ''));
  const undo = el && el.querySelector('button[data-act="reopen"]');
  if (undo) undo.click();
});
await page.waitForSelector('#undo-confirm', { timeout: 8000 });
const undo = await page.evaluate(() => ({
  horn: window.__hornPlays,
  sheet: (document.getElementById('dsp-sheet') || {}).innerText || '',
}));
if (undo.horn >= 1 && /Send back to Active/.test(undo.sheet))
  ok('Unlocking a closed Dispatch post shows Send back to Active and sounds the horn');
else fail('Unlocking a closed Dispatch post shows Send back to Active and sounds the horn', JSON.stringify(undo));
await page.screenshot({ path: ARTIFACTS + '/dispatch_undo_unlock_horn.png' });
await page.evaluate(() => document.getElementById('undo-cancel').click());
await page.waitForFunction(() => !document.getElementById('dsp-sheet'), { timeout: 8000 });

const deleteDialogs = [];
page.removeAllListeners('dialog');
page.on('dialog', async dialog => {
  deleteDialogs.push(dialog.message());
  await dialog.dismiss();
});
await page.evaluate(() => { window.__hornPlays = 0; });
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Casey Ng/.test(node.innerText || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="del"]', { timeout: 8000 });
await page.evaluate(() => document.querySelector('#dsp-sheet [data-act="del"]').click());
await delay(80);
const delPost = await page.evaluate(() => window.__hornPlays);
if (delPost === 0 && deleteDialogs.some(msg => /Delete this post/.test(msg)))
  ok('Dispatch Delete post still asks to confirm without sounding the horn');
else fail('Dispatch Delete post still asks to confirm without sounding the horn', JSON.stringify({ delPost, deleteDialogs }));
await page.screenshot({ path: ARTIFACTS + '/dispatch_delete_horn.png' });

await page.evaluate(async () => {
  window.__hornPlays = 0;
  window.__store.settings.push({
    key: 'dsp:cust:alex-park',
    value: JSON.stringify({ id: 'alex-park', name: 'Alex Park', phones: ['306-555-0142'] }),
  });
  if (window._dspHandle && window._dspHandle.pull) await window._dspHandle.pull();
});
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('[data-cust-act="del"]', { timeout: 8000 });
await page.evaluate(() => document.querySelector('[data-cust-act="del"]').click());
await delay(80);
const customerHorn = await page.evaluate(() => window.__hornPlays);
if (customerHorn >= 1 && deleteDialogs.some(msg => /Delete this customer card/.test(msg)))
  ok('Customers Delete sounds the horn and still asks to confirm');
else fail('Customers Delete sounds the horn and still asks to confirm', JSON.stringify({ customerHorn, deleteDialogs }));

await page.evaluate(() => { window.__hornPlays = 0; leaveGuard = null; location.hash = '#/owe'; });
await page.waitForSelector('#pwo-text', { timeout: 8000 });
await page.$eval('#pwo-text', (el) => { el.value = 'Riley Chen\n$15 owes'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.evaluate(() => document.getElementById('pwo-post').click());
await delay(120);
await page.waitForSelector('[data-pwo-del]', { timeout: 8000 });
await page.evaluate(() => document.querySelector('[data-pwo-del]').click());
await delay(80);
const pwoDel = await page.evaluate(() => window.__hornPlays);
if (pwoDel === 0 && deleteDialogs.some(msg => /Delete this post/.test(msg)))
  ok('People Who Owe Delete still asks to confirm without sounding the horn');
else fail('People Who Owe Delete still asks to confirm without sounding the horn', JSON.stringify({ pwoDel, deleteDialogs }));

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
