/* Browser checks for Edit caret placement and Dispatch Paste / press-and-hold. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8795;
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
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');

const LONG_POST = ['Lee', 'Line two', 'Line three', 'Line four', 'Line five', 'Line six', 'Keep typing here'].join('\n');
await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, LONG_POST);
await page.click('#dsp-post');
await delay(80);
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Keep typing here/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('textarea.dsp-edit');
const caret = await page.$eval('textarea.dsp-edit', el => ({
  start: el.selectionStart,
  end: el.selectionEnd,
  len: el.value.length,
  value: el.value,
}));
if (caret.start === caret.len && caret.end === caret.len && /Keep typing here$/.test(caret.value)) ok('opening Edit places the cursor at the end of the post');
else fail('opening Edit places the cursor at the end of the post', JSON.stringify(caret));
await page.click('button[data-act="cancel"]');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));

await page.evaluate(() => {
  window.__pasteReads = 0;
  navigator.clipboard.readText = async () => {
    window.__pasteReads += 1;
    return 'clipboard line';
  };
});

await page.hover('#dsp-text');
await delay(80);
const hoverGrow = await page.$eval('#dsp-text', el => Math.round(el.getBoundingClientRect().height));
if (hoverGrow <= 52) ok('hovering the composer does not expand it');
else fail('hovering the composer does not expand it', String(hoverGrow));

const box = await page.$eval('#dsp-text', el => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await page.touchscreen.touchStart(box.x, box.y);
await delay(40);
const held = await page.evaluate(() => ({
  h: Math.round(document.getElementById('dsp-text').getBoundingClientRect().height),
  writing: document.getElementById('dsp-compose').classList.contains('dsp-compose-writing'),
  callout: getComputedStyle(document.getElementById('dsp-text')).webkitTouchCallout || getComputedStyle(document.getElementById('dsp-text')).getPropertyValue('-webkit-touch-callout'),
  select: getComputedStyle(document.getElementById('dsp-text')).userSelect || getComputedStyle(document.getElementById('dsp-text')).webkitUserSelect,
}));
if (held.h <= 52 && !held.writing) ok('press-and-hold on the composer does not resize the box under the finger');
else fail('press-and-hold on the composer does not resize the box under the finger', JSON.stringify(held));
if (held.select !== 'none') ok('composer textarea keeps native text selection for iOS paste');
else fail('composer textarea keeps native text selection for iOS paste', JSON.stringify(held));
await page.touchscreen.touchEnd();
await delay(80);
const released = await page.$eval('#dsp-text', el => Math.round(el.getBoundingClientRect().height));
if (released >= 100) ok('releasing the composer expands it after the finger lifts');
else fail('releasing the composer expands it after the finger lifts', String(released));

await page.click('#dsp-plus');
await page.waitForSelector('#dsp-paste');
await page.hover('#dsp-paste');
await page.$eval('#dsp-paste', el => {
  el.dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
  el.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
});
await delay(60);
const hoverPaste = await page.evaluate(() => ({ reads: window.__pasteReads, value: document.getElementById('dsp-text').value }));
if (hoverPaste.reads === 0 && hoverPaste.value.indexOf('clipboard line') < 0) ok('hovering Paste does not read the clipboard');
else fail('hovering Paste does not read the clipboard', JSON.stringify(hoverPaste));

await page.click('#dsp-paste');
await delay(80);
const tapped = await page.evaluate(() => ({ reads: window.__pasteReads, value: document.getElementById('dsp-text').value }));
if (tapped.reads === 1 && /clipboard line/.test(tapped.value)) ok('tapping Paste inserts clipboard text');
else fail('tapping Paste inserts clipboard text', JSON.stringify(tapped));

await page.$eval('#dsp-text', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
const pasteBox = await page.$eval('#dsp-paste', el => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
});
await page.mouse.move(pasteBox.x, pasteBox.y);
await page.mouse.down();
await delay(450);
await page.mouse.up();
await delay(80);
const heldPaste = await page.evaluate(() => ({ reads: window.__pasteReads, value: document.getElementById('dsp-text').value, drawer: !document.getElementById('dsp-compose-drawer').hidden }));
if (heldPaste.reads >= 2 && /clipboard line/.test(heldPaste.value) && heldPaste.drawer) ok('press-and-hold on Paste still pastes and leaves the tools open');
else fail('press-and-hold on Paste still pastes and leaves the tools open', JSON.stringify(heldPaste));

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
