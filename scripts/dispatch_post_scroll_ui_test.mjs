/* Browser checks that posting a new Dispatch delivery scrolls the full card into view. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8842;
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

function cardView(name) {
  const feed = document.getElementById('dsp-feed');
  const compose = document.getElementById('dsp-compose');
  const card = [...feed.querySelectorAll('article')].find(node => (node.innerText || '').includes(name));
  if (!card) return { found: false };
  const feedBox = feed.getBoundingClientRect();
  const composeBox = compose.getBoundingClientRect();
  const limits = {
    top: feedBox.top + 4,
    bottom: Math.min(feedBox.bottom, composeBox.top) - 4,
  };
  const r = card.getBoundingClientRect();
  const nameEl = card.querySelector('.dsp-text-name, .dsp-text') || card;
  const status = card.querySelector('button[data-act="status"]') || card.querySelector('.dsp-actions button');
  const nameBox = nameEl.getBoundingClientRect();
  const statusBox = status ? status.getBoundingClientRect() : null;
  const foot = feed.querySelector('.dsp-feed-foot');
  const footBox = foot ? foot.getBoundingClientRect() : null;
  return {
    found: true,
    band: card.dataset.band,
    fullyVisible: r.top >= limits.top && r.bottom <= limits.bottom,
    nameVisible: nameBox.top >= limits.top && nameBox.bottom <= limits.bottom,
    statusVisible: !!(statusBox && statusBox.top >= limits.top && statusBox.bottom <= limits.bottom),
    aboveComposer: r.bottom < composeBox.top - 8 && !!(statusBox && statusBox.bottom < composeBox.top - 4),
    footAboveComposer: !footBox || footBox.bottom < composeBox.top,
    hiddenBelow: Math.round(r.bottom - limits.bottom),
    hiddenAbove: Math.round(limits.top - r.top),
    cardBottom: Math.round(r.bottom),
    statusBottom: statusBox ? Math.round(statusBox.bottom) : null,
    composeTop: Math.round(composeBox.top),
    scrollTop: Math.round(feed.scrollTop),
    maxScroll: Math.round(feed.scrollHeight - feed.clientHeight),
  };
}

async function openDispatch(page) {
  await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
  await page.evaluate(() => { try { localStorage.removeItem('depot.lastView'); } catch (e) {} });
  await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
  await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
  await page.click('button[data-h="#/dispatch"]');
  await page.waitForSelector('#dsp-feed');
}

async function seedActive(page, count) {
  await page.evaluate(n => {
    const L = DspLogic;
    const st = window._dspHandle.getState();
    const zone = st.timeZone || 'America/Regina';
    const today = L.zoneParts(new Date(), zone).iso;
    for (let i = 1; i <= n; i++) {
      const stamp = L.zonedIso(today + 'T14:' + String(i).padStart(2, '0'), zone);
      const post = {
        id: 'open-' + i,
        text: 'Open stop ' + i + '\n123 River Ave\n2 boxes\n$40',
        status: 'open',
        created_at: stamp,
        updated_at: stamp,
        by: 'Lee',
      };
      st.posts.push(post);
      window.__store.settings.push({ key: 'dsp:' + post.id, value: JSON.stringify(post), updated_at: post.updated_at });
    }
    window._dspHandle.softRender();
    const active = document.getElementById('dsp-active');
    if (active) active.scrollIntoView({ block: 'start' });
  }, count);
  await delay(60);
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
await page.evaluateOnNewDocument(() => {
  const frozen = Date.parse('2026-12-24T23:30:00.000Z');
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(frozen);
      else super(...args);
    }
    static now() { return frozen; }
  }
  window.Date = FakeDate;
});
await openDispatch(page);
await seedActive(page, 10);

const overflow = await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  return {
    canScroll: feed.scrollHeight > feed.clientHeight + 40,
    active: document.querySelectorAll('#dsp-feed article[data-band="active"]').length,
    scrollTop: feed.scrollTop,
  };
});
if (!overflow.canScroll || overflow.active < 10) fail('feed overflows the phone viewport', JSON.stringify(overflow));
else ok('Active posts overflow the 390px feed');

await page.$eval('#dsp-text', el => {
  el.focus();
  el.value = 'Sam Rivera\n123 River Ave\n2 boxes\n$40';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.setViewport({ width: 390, height: 460, isMobile: true, hasTouch: true });
await delay(80);
await page.click('#dsp-post');
await page.waitForFunction(() => [...document.querySelectorAll('#dsp-feed article')].some(n => /Sam Rivera/.test(n.innerText || '')));
await delay(350);
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await delay(80);
await page.evaluate(() => { window._dspHandle.softRender(); });
await delay(520);
await page.evaluate(() => { const t = document.getElementById('toast'); if (t) t.hidden = true; });
const posted = await page.evaluate(cardView, 'Sam Rivera');
if (!posted.found || posted.band !== 'active') fail('new delivery landed in Active', JSON.stringify(posted));
else ok('new delivery landed in Active');
if (!posted.fullyVisible || !posted.nameVisible || !posted.statusVisible || !posted.aboveComposer || !posted.footAboveComposer) {
  fail('posting a new delivery scrolls the full card above the composer', JSON.stringify(posted));
} else ok('posting a new delivery scrolls the full card above the composer');
await page.screenshot({ path: ARTIFACTS + '/dispatch_post_scroll_mobile.png' });

await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  feed.dispatchEvent(new Event('touchstart', { bubbles: true }));
  feed.scrollTop = Math.max(0, feed.scrollTop - 220);
  feed.dispatchEvent(new Event('scroll'));
});
await delay(80);
const afterManual = await page.evaluate(() => document.getElementById('dsp-feed').scrollTop);
if (afterManual > posted.scrollTop - 80) fail('manual scroll after posting stays put', JSON.stringify({ afterManual, posted }));
else ok('manual scrolling after a new post is not pulled back');

await openDispatch(page);
await seedActive(page, 10);
await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  const compose = document.getElementById('dsp-compose');
  feed.scrollTop = feed.scrollHeight;
  compose.style.position = 'fixed';
  compose.style.left = '0';
  compose.style.right = '0';
  compose.style.bottom = '0';
  compose.style.zIndex = '20';
});
await page.$eval('#dsp-text', el => {
  el.focus();
  el.value = 'Riley Chen\n88 Lake Rd\n1 box\n$25';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-post');
await page.waitForFunction(() => [...document.querySelectorAll('#dsp-feed article')].some(n => /Riley Chen/.test(n.innerText || '')));
await delay(350);
await page.evaluate(() => { window._dspHandle.softRender(); });
await delay(520);
const overlapped = await page.evaluate(cardView, 'Riley Chen');
if (!overlapped.found || !overlapped.fullyVisible || !overlapped.statusVisible || !overlapped.aboveComposer || !overlapped.footAboveComposer) {
  fail('overlapping composer still leaves the new card fully visible', JSON.stringify(overlapped));
} else ok('overlapping composer still leaves the new card fully visible');

await openDispatch(page);
await seedActive(page, 10);
await page.evaluate(() => {
  window.__dspVisibleFrame = { top: 384, left: 0, width: 390, height: 460 };
  window.dispatchEvent(new Event('resize'));
  if (window.visualViewport) window.visualViewport.dispatchEvent(new Event('resize'));
});
await delay(40);
await page.$eval('#dsp-text', el => {
  el.focus();
  el.value = 'Jane Cole\n1234 Oak Rd\n2 boxes\n$40\nSide door';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-post');
await page.waitForFunction(() => [...document.querySelectorAll('#dsp-feed article')].some(n => /Jane Cole/.test(n.innerText || '')));
await delay(350);
await page.evaluate(() => {
  window.__dspVisibleFrame = { top: 0, left: 0, width: 390, height: 844 };
  window.dispatchEvent(new Event('resize'));
  if (window.visualViewport) window.visualViewport.dispatchEvent(new Event('resize'));
});
await delay(80);
await page.evaluate(() => { window._dspHandle.softRender(); });
await delay(520);
const iosPosted = await page.evaluate(cardView, 'Jane Cole');
if (!iosPosted.found || !iosPosted.fullyVisible || !iosPosted.statusVisible || !iosPosted.aboveComposer) {
  fail('iPhone visualViewport keyboard dismiss still leaves the new card above the composer', JSON.stringify(iosPosted));
} else ok('iPhone visualViewport keyboard dismiss still leaves the new card above the composer');
await page.screenshot({ path: ARTIFACTS + '/dispatch_post_scroll_ios_vv.png' });

await openDispatch(page);
await seedActive(page, 10);
await page.evaluate(() => {
  window.__dspVisibleFrame = { top: 0, left: 0, width: 390, height: 500 };
  window.dispatchEvent(new Event('resize'));
});
await page.$eval('#dsp-text', el => {
  el.focus();
  el.value = 'Riley Chen\n88 Lake Rd\n1 box\n$25\nBack door';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-post');
await page.waitForFunction(() => [...document.querySelectorAll('#dsp-feed article')].some(n => /Riley Chen/.test(n.innerText || '') && /Back door/.test(n.innerText || '')));
await delay(200);
await page.evaluate(() => {
  window.__dspVisibleFrame = { top: 0, left: 0, width: 390, height: 844 };
  window.dispatchEvent(new Event('resize'));
});
await delay(950);
const lateKeyboard = await page.evaluate(cardView, 'Riley Chen');
if (!lateKeyboard.found || !lateKeyboard.fullyVisible || !lateKeyboard.statusVisible || !lateKeyboard.aboveComposer) {
  fail('late keyboard dismiss still leaves the new card fully visible', JSON.stringify(lateKeyboard));
} else ok('late keyboard dismiss still leaves the new card fully visible');

await page.setViewport({ width: 1280, height: 800, isMobile: false, hasTouch: false });
await openDispatch(page);
await seedActive(page, 10);
await page.$eval('#dsp-text', el => {
  el.focus();
  el.value = 'Alex Park\n5678 Pine Ave\n1 box\n$25';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-post');
await page.waitForFunction(() => [...document.querySelectorAll('#dsp-feed article')].some(n => /Alex Park/.test(n.innerText || '')));
await delay(420);
const desktopPosted = await page.evaluate(cardView, 'Alex Park');
if (!desktopPosted.found || !desktopPosted.fullyVisible || !desktopPosted.statusVisible || !desktopPosted.aboveComposer) {
  fail('desktop post scrolls the full card above the composer', JSON.stringify(desktopPosted));
} else ok('desktop post scrolls the full card above the composer');
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });

await openDispatch(page);
await seedActive(page, 10);
await page.evaluate(() => {
  document.getElementById('dsp-feed').scrollTop = document.getElementById('dsp-feed').scrollHeight;
});
await page.click('#dsp-plus');
await page.click('#dsp-park');
await page.waitForSelector('#dsp-parkbox button');
await page.evaluate(() => document.querySelector('#dsp-parkbox button').click());
await delay(60);
await page.$eval('#dsp-text', el => {
  el.value = 'Sam Rivera\n123 River Ave\n2 boxes\n$40';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-post');
await page.waitForFunction(() => [...document.querySelectorAll('#dsp-feed article')].some(n => /Sam Rivera/.test(n.innerText || '')));
await delay(420);
const future = await page.evaluate(cardView, 'Sam Rivera');
if (!future.found || future.band !== 'scheduled') fail('future-day post landed in Future Post', JSON.stringify(future));
else ok('future-day post landed in Future Post');
if (!future.fullyVisible || !future.nameVisible || !future.statusVisible || !future.aboveComposer) {
  fail('future-day post scrolls the full card into view', JSON.stringify(future));
} else ok('future-day post scrolls the full card into view');

await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.evaluate(() => { try { localStorage.removeItem('depot.lastView'); } catch (e) {} });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => /People Who Owe/.test(b.textContent || '')));
await page.evaluate(() => {
  for (let i = 1; i <= 12; i++) {
    window.__store.settings.push({
      key: 'pwo:old-' + i,
      value: JSON.stringify({
        id: 'old-' + i,
        text: 'Alex Park ' + i + '\n123 River Ave\n1 pack\n$25\nDelivered / Owes',
        created_at: '2026-12-23T12:' + String(i).padStart(2, '0') + ':00.000Z',
        updated_at: '2026-12-23T12:' + String(i).padStart(2, '0') + ':00.000Z',
        sort_order: i,
      }),
    });
  }
});
await page.click('button[data-h="#/owe"]');
await page.waitForSelector('#pwo-text');
await delay(80);
await page.evaluate(() => { document.getElementById('pwo-feed').scrollTop = 0; });
await page.$eval('#pwo-text', el => {
  el.focus();
  el.value = 'Sam Rivera\n123 River Ave\n2 boxes\n$40\nWill pay Friday';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.setViewport({ width: 390, height: 460, isMobile: true, hasTouch: true });
await delay(60);
await page.click('#pwo-post');
await page.waitForFunction(() => /Sam Rivera/.test((document.getElementById('pwo-feed') || {}).innerText || ''));
await delay(350);
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await delay(80);
await page.evaluate(() => {
  const feed = document.getElementById('pwo-feed');
  if (feed) feed.dispatchEvent(new Event('scroll'));
});
await delay(520);
const owe = await page.evaluate(() => {
  const feed = document.getElementById('pwo-feed');
  const compose = document.getElementById('pwo-compose');
  const card = [...feed.querySelectorAll('.pwo-card')].find(node => /Sam Rivera/.test(node.innerText || ''));
  if (!card) return { found: false };
  const feedBox = feed.getBoundingClientRect();
  const composeBox = compose.getBoundingClientRect();
  const r = card.getBoundingClientRect();
  const edit = card.querySelector('[data-pwo-edit-btn]');
  const editBox = edit ? edit.getBoundingClientRect() : null;
  return {
    found: true,
    fullyVisible: r.top >= feedBox.top + 4 && r.bottom < composeBox.top && r.bottom <= Math.min(feedBox.bottom, composeBox.top) - 4,
    actionsVisible: !!(editBox && editBox.bottom < composeBox.top && editBox.top >= feedBox.top + 2),
    hiddenBelow: Math.round(r.bottom - (composeBox.top - 4)),
    cardBottom: Math.round(r.bottom),
    composeTop: Math.round(composeBox.top),
  };
});
if (!owe.found || !owe.fullyVisible || !owe.actionsVisible) {
  fail('People Who Owe post scrolls the full card above the composer', JSON.stringify(owe));
} else ok('People Who Owe post scrolls the full card above the composer');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all ui checks passed');
