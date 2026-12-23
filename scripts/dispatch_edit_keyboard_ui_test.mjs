/* Edit post stays fully usable on a short iPhone keyboard viewport. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8791;
const VIEW = { width: 390, height: 380 };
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
await page.setViewport({ width: VIEW.width, height: VIEW.height, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');

const LONG_POST = [
  'Customer A',
  '$20',
  'Leave at the side door',
  'Call on arrival',
  'Ring the bell twice',
  'Gate code 12',
  'Second floor',
  'Blue bin by the stairs',
  'Text when done',
].join('\n');

await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, LONG_POST);
await page.click('#dsp-post');
await delay(80);

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('#dsp-edit-dialog textarea.dsp-edit');
const openedCaret = await page.$eval('#dsp-edit-dialog textarea.dsp-edit', el => ({
  start: el.selectionStart,
  end: el.selectionEnd,
  len: el.value.length,
  scrollTop: el.scrollTop,
  maxScroll: Math.max(0, el.scrollHeight - el.clientHeight),
}));
if (openedCaret.start !== openedCaret.len || openedCaret.end !== openedCaret.len) fail('Edit post opens with the cursor at the end', JSON.stringify(openedCaret));
else ok('Edit post opens with the cursor at the end of the text');
if (openedCaret.maxScroll > 8 && openedCaret.scrollTop < openedCaret.maxScroll - 8) fail('Edit post scrolls the textarea to the bottom', JSON.stringify(openedCaret));
else ok('Edit post scrolls a long textarea to the bottom');
await page.click('#dsp-edit-dialog textarea.dsp-edit');
await delay(40);

const probe = await page.evaluate((view) => {
  const box = el => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height, y: r.y };
  };
  const overlap = (a, b) => !!(a && b && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1);
  const inView = r => !!(r && r.y >= 0 && r.top >= -1 && r.bottom <= view.height + 1 && r.left >= -1 && r.right <= view.width + 1 && r.h >= 2 && r.w >= 2);
  const wrap = document.getElementById('dsp-edit-wrap');
  const dialog = document.getElementById('dsp-edit-dialog');
  const title = dialog && dialog.querySelector('.dsp-edit-top h2');
  const close = document.getElementById('dsp-edit-close');
  const ta = dialog && dialog.querySelector('textarea.dsp-edit');
  const save = dialog && dialog.querySelector('.dsp-actions button[data-act="save"]');
  const cancel = dialog && dialog.querySelector('.dsp-actions button[data-act="cancel"]');
  const header = document.querySelector('header#top');
  const tabs = document.querySelector('#dsp-tabs-wrap');
  const alerts = document.querySelector('#dsp-push-alerts');
  const compose = document.getElementById('dsp-compose');
  const taBox = box(ta);
  const titleBox = box(title);
  const closeBox = box(close);
  const saveBox = box(save);
  const cancelBox = box(cancel);
  const headerBox = box(header);
  const tabsBox = box(tabs);
  const alertsBox = box(alerts);
  const wrapBox = box(wrap);
  const hit = (x, y) => {
    const el = document.elementFromPoint(x, y);
    if (!el) return '';
    if (el.closest && el.closest('#dsp-edit-dialog')) return 'edit';
    if (el.id) return '#' + el.id;
    return el.tagName.toLowerCase();
  };
  const titleMid = titleBox ? { x: (titleBox.left + titleBox.right) / 2, y: (titleBox.top + titleBox.bottom) / 2 } : null;
  const taTop = taBox ? { x: (taBox.left + taBox.right) / 2, y: taBox.top + 8 } : null;
  const mid = r => r ? { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 } : null;
  const headerMid = mid(headerBox);
  const tabsMid = mid(tabsBox);
  const alertsMid = mid(alertsBox);
  const style = ta ? getComputedStyle(ta) : null;
  return {
    parent: wrap ? wrap.parentNode && wrap.parentNode.nodeName : '',
    wrapZ: wrap ? getComputedStyle(wrap).zIndex : '',
    wrap: wrapBox,
    title: title ? title.textContent.trim() : '',
    titleBox,
    closeBox,
    taBox,
    saveBox,
    cancelBox,
    headerBox,
    tabsBox,
    alertsBox,
    titleVisible: inView(titleBox),
    closeVisible: inView(closeBox),
    taVisible: inView(taBox),
    saveVisible: inView(saveBox),
    cancelVisible: inView(cancelBox),
    firstLine: ta ? String(ta.value || '').split('\n')[0] : '',
    scrollTop: ta ? ta.scrollTop : -1,
    taHeight: taBox ? taBox.h : 0,
    taScrollable: !!(ta && (ta.scrollHeight > ta.clientHeight + 1) && /(auto|scroll)/.test(style.overflowY)),
    fontSize: style ? style.fontSize : '',
    headerHit: headerMid ? hit(headerMid.x, headerMid.y) : '',
    tabsHit: tabsMid ? hit(tabsMid.x, tabsMid.y) : '',
    alertsHit: alertsMid ? hit(alertsMid.x, alertsMid.y) : '',
    titleHit: titleMid ? hit(titleMid.x, titleMid.y) : '',
    taHit: taTop ? hit(taTop.x, taTop.y) : '',
    composeHidden: !compose || compose.hidden || getComputedStyle(compose).display === 'none',
    wrapTop: wrap ? wrap.style.top : '',
    wrapHeight: wrap ? wrap.style.height : '',
  };
}, VIEW);

if (probe.parent !== 'BODY' || Number(probe.wrapZ) < 9999) fail('Edit post overlay is mounted on document.body above the page', JSON.stringify(probe));
else ok('Edit post overlay is mounted on document.body with a high stacking order');

if (probe.headerHit === 'header' || probe.tabsHit === '#dsp-tabs-wrap' || probe.alertsHit === '#dsp-push-alerts' || probe.titleHit !== 'edit' || probe.taHit !== 'edit') {
  fail('Dispatch header, tabs, and Alerts pill stay behind Edit post', JSON.stringify(probe));
} else ok('Edit post covers the Dispatch header, tabs, and Alerts pill');

if (!probe.titleVisible || probe.title !== 'Edit post' || !probe.closeVisible || !probe.taVisible || probe.firstLine !== 'Customer A') {
  fail('Edit post title and textarea stay visible', JSON.stringify(probe));
} else ok('Edit post title, close button, and textarea stay visible');

if (!probe.saveVisible || !probe.cancelVisible || probe.saveBox.y < 0 || probe.cancelBox.y < 0) {
  fail('Save and Cancel stay visible above the keyboard', JSON.stringify(probe));
} else ok('Save and Cancel stay visible in the short keyboard viewport');

if (probe.taHeight < 100 || !probe.taScrollable || probe.fontSize !== '16px') {
  fail('textarea stays tall and scrollable', JSON.stringify(probe));
} else ok('the Edit post textarea is tall enough to edit and can scroll');

if (!probe.composeHidden) fail('composer stays hidden while Edit post is open', JSON.stringify(probe));
else ok('the bottom composer stays hidden while Edit post is open');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all edit keyboard ui checks passed');
