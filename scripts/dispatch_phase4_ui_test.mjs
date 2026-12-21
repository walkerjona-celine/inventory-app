/* Browser checks for Dispatch phase 4 layout, map stacking, offline queue, claims, and Google Contacts. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8768;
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
await page.evaluateOnNewDocument(() => {
  const point = { latitude: 52.1332, longitude: -106.6700 };
  navigator.geolocation.getCurrentPosition = (ok) => ok({ coords: point });
  navigator.geolocation.watchPosition = (ok) => { ok({ coords: point }); return 1; };
  navigator.geolocation.clearWatch = () => {};
});
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));

const home = await page.evaluate(() => {
  const out = document.getElementById('out');
  const dark = document.getElementById('home-night');
  return {
    signLeft: out && dark && out.getBoundingClientRect().left < dark.getBoundingClientRect().left,
    dark: dark && dark.textContent.trim(),
    sign: out && out.textContent.trim(),
  };
});
if (!home.signLeft || home.dark !== 'Dark' || !/Sign Out/.test(home.sign)) fail('home footer order', JSON.stringify(home));
else ok('Home footer puts Sign Out on the left and Dark on the right');

await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-feed');
const layout = await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  const tabs = [...document.querySelectorAll('#dsp-tabs .chip')];
  const meet = tabs.find(el => el.textContent.trim() === 'Meet Spots');
  const clock = (document.getElementById('dsp-clock') || {}).textContent || '';
  const header = document.getElementById('top');
  const compose = document.querySelector('.dsp-compose-row');
  const jump = document.getElementById('dsp-jump');
  const hint = document.querySelector('.dsp-hint');
  const openBtn = [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Open stops');
  return {
    feedShare: feed ? feed.getBoundingClientRect().height / window.innerHeight : 0,
    feedH: feed ? Math.round(feed.getBoundingClientRect().height) : 0,
    viewH: window.innerHeight,
    tabs: tabs.map(el => el.textContent.trim()).join('|'),
    wrap: tabs.length ? Math.max(...tabs.map(el => el.getBoundingClientRect().top)) - Math.min(...tabs.map(el => el.getBoundingClientRect().top)) : 99,
    meetCut: !meet || meet.scrollWidth > meet.clientWidth + 1,
    clock,
    headerH: header ? Math.round(header.getBoundingClientRect().height) : 99,
    composeH: compose ? Math.round(compose.getBoundingClientRect().height) : 0,
    jumpHidden: !jump || jump.hidden || jump.textContent.trim() === '↓ Open',
    hint: !!hint,
    openBtn,
    pocket: (document.getElementById('dsp-pocket') || {}).innerText || '',
    plus: (document.getElementById('dsp-plus') || {}).textContent || '',
    drawerDisplay: getComputedStyle(document.getElementById('dsp-compose-drawer')).display,
  };
});
if (layout.feedShare < 0.60) fail('feed height on 375x812', JSON.stringify(layout));
else ok('scrollable Feed fills at least 60% of the iPhone viewport (' + Math.round(layout.feedShare * 100) + '%)');
if (layout.tabs !== 'Feed|Map|Customers|Meet Spots' || layout.wrap > 4 || layout.meetCut) fail('slim tabs', JSON.stringify(layout));
else ok('Feed, Map, Customers, and Meet Spots stay uncut on one slim row');
if (!/^\d{1,2}:\d{2} (AM|PM)$/.test(layout.clock.trim()) || layout.headerH > 56) fail('slim top bar clock', JSON.stringify(layout));
else ok('Dispatch top bar stays slim with a compact clock');
if (!/Pocket/.test(layout.pocket) || !/E-tr/.test(layout.pocket) || layout.hint || layout.openBtn || layout.plus.trim() !== '+' || layout.drawerDisplay !== 'none') fail('telegram feed chrome', JSON.stringify(layout));
else ok('Feed uses a cash strip and slim composer without the old Open stops block');

const restCompose = await page.$eval('#dsp-text', el => Math.round(el.getBoundingClientRect().height));
await page.click('#dsp-plus');
await page.focus('#dsp-text');
await delay(220);
const writeCompose = await page.evaluate(() => ({
  h: Math.round(document.getElementById('dsp-text').getBoundingClientRect().height),
  writing: document.getElementById('dsp-compose').classList.contains('dsp-compose-writing'),
  drawer: !document.getElementById('dsp-compose-drawer').hidden,
}));
if (restCompose > 52 || writeCompose.h < 100 || writeCompose.h > 168 || !writeCompose.writing) fail('composer expand on focus', JSON.stringify({ restCompose, writeCompose }));
else ok('tapping the composer expands it from the slim bar into a multi-line writing area');
await page.$eval('#dsp-text', (el) => { el.value = 'Expand post check'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#dsp-post');
await delay(220);
const afterPostCompose = await page.evaluate(() => ({
  h: Math.round(document.getElementById('dsp-text').getBoundingClientRect().height),
  writing: document.getElementById('dsp-compose').classList.contains('dsp-compose-writing'),
  drawer: document.getElementById('dsp-compose-drawer').hidden && getComputedStyle(document.getElementById('dsp-compose-drawer')).display === 'none',
  value: document.getElementById('dsp-text').value,
}));
if (afterPostCompose.h > 52 || afterPostCompose.writing || !afterPostCompose.drawer || afterPostCompose.value) fail('composer shrink on post', JSON.stringify(afterPostCompose));
else ok('Post shrinks the composer back to the slim bar and collapses the plus drawer');
await page.focus('#dsp-text');
await delay(180);
await page.$eval('#dsp-text', el => el.blur());
await delay(220);
const emptyBlur = await page.evaluate(() => ({
  h: Math.round(document.getElementById('dsp-text').getBoundingClientRect().height),
  drawer: document.getElementById('dsp-compose-drawer').hidden && getComputedStyle(document.getElementById('dsp-compose-drawer')).display === 'none',
}));
if (emptyBlur.h > 52 || !emptyBlur.drawer) fail('composer shrink on empty blur', JSON.stringify(emptyBlur));
else ok('blurring an empty composer shrinks it and collapses the plus drawer');

await page.click('#dsp-pocket');
await page.waitForSelector('#dsp-alerts-toggle');
const cash = await page.$eval('#dsp-sheet', el => el.innerText);
if (!/Pocket/.test(cash) || !/E-transfer/.test(cash) || !/Cash/.test(cash) || !/Expenses/.test(cash) || !/Alerts:/.test(cash)) fail('cash sheet', cash);
else ok('tapping the cash strip opens Pocket, E-transfer, Cash, Expenses, and Alerts');
await page.click('#dsp-alerts-toggle');
const muted = await page.evaluate(() => ({
  label: (document.getElementById('dsp-alerts-toggle') || {}).textContent.trim(),
  stored: localStorage.getItem('depot.dsp.alerts'),
}));
if (muted.label !== 'Alerts: Muted' || muted.stored !== '0') fail('alerts mute', JSON.stringify(muted));
else ok('Alerts can be muted and the choice is saved');
await page.click('#sheet-close');

await page.click('#dsp-plus');
const drawer = await page.evaluate(() => ({
  hidden: document.getElementById('dsp-compose-drawer').hidden,
  labels: [...document.querySelectorAll('.dsp-compose-flags .chip')].map(el => el.textContent.trim()).join('|'),
}));
if (drawer.hidden || drawer.labels !== 'New Customer|Future Post|Paste') fail('plus drawer', JSON.stringify(drawer));
else ok('plus opens New Customer, Future Post, and Paste');

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}
await post('Sam Lee 2 boxes');
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-first');
await page.type('#sheet-first', 'Sam');
await page.type('#sheet-last', 'Lee');
await page.$eval('#sheet-pin', el => { el.value = '52.1300, -106.6700'; });
await page.click('#sheet-save');
await page.waitForSelector('.dsp-cust');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-first');
await page.type('#sheet-first', 'Riley');
await page.$eval('#sheet-pin', el => { el.value = '52.1400, -106.6600'; });
await page.click('#sheet-save');
await delay(80);
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await post('Riley 1 box');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Sam Lee 2 boxes/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="claim"]').click();
});
await delay(80);
const claimed = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Sam Lee 2 boxes/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  return el ? el.innerText : '';
});
if (!/Claimed · Lee/.test(claimed)) fail('claim badge', claimed);
else ok('Claim stores the driver name on the open stop');

await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map');
await delay(120);
const mapBits = await page.evaluate(() => {
  const style = document.getElementById('dsp-map-style');
  const live = document.getElementById('dsp-live-eta');
  const box = document.getElementById('dsp-map-box') || document.getElementById('dsp-map-canvas');
  const toast = document.getElementById('toast');
  return {
    styles: style ? [...style.options].map(o => o.textContent.trim()).join('|') : '',
    live: live ? live.textContent.trim() : '',
    isolate: box ? getComputedStyle(box).isolation : '',
    z: box ? getComputedStyle(box).zIndex : '',
    toastZ: toast ? getComputedStyle(toast).zIndex : '',
  };
});
if (mapBits.styles !== 'Clean Road|Dark Road|Satellite|Classic Street') fail('map styles', mapBits.styles);
else ok('Map Style lists Clean Road, Dark Road, Satellite, and Classic Street');
if (mapBits.live !== 'Live ETAs: Off') fail('live eta wording', mapBits.live);
else ok('Live ETAs starts Off');
if (mapBits.isolate !== 'isolate' || Number(mapBits.z) > 1 || Number(mapBits.toastZ) < 3000) fail('map stacking setup', JSON.stringify(mapBits));
else ok('Leaflet stays isolated and toast sits at z-index 3000');

await page.select('#dsp-map-style', 'satellite');
await delay(80);
const savedStyle = await page.evaluate(() => localStorage.getItem('depot.mapStyle'));
if (savedStyle !== 'satellite') fail('map style persist', savedStyle);
else ok('picked Map Style is saved in depot.mapStyle');
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('#dsp-tabs');
if (!(await page.$('#dsp-map-style'))) {
  await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
}
await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map-style');
const restored = await page.$eval('#dsp-map-style', el => el.value);
if (restored !== 'satellite') fail('map style reload', restored);
else ok('Map Style stays put after reload');

await page.evaluate(() => {
  window.__opened = '';
  window.open = url => { window.__opened = url; return null; };
});
await page.evaluate(() => {
  window._dspHandle.getState().posts.forEach(p => { p.status = 'done'; });
  window._dspHandle.getState().customers = [];
});
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-multi-route');
await page.click('#dsp-multi-route');
await delay(50);
const zeroToast = await page.evaluate(() => {
  const toast = document.getElementById('toast');
  const map = document.getElementById('dsp-map-canvas') || document.getElementById('dsp-map-box');
  const prev = toast.style.pointerEvents;
  toast.style.pointerEvents = 'auto';
  const tr = toast.getBoundingClientRect();
  const hit = document.elementFromPoint(Math.round(tr.left + tr.width / 2), Math.round(tr.top + tr.height / 2));
  toast.style.pointerEvents = prev;
  return {
    text: toast && !toast.hidden ? toast.textContent : '',
    z: getComputedStyle(toast).zIndex,
    onTop: !!(hit && (hit === toast || toast.contains(hit))),
    mapZ: map ? getComputedStyle(map).zIndex : '',
  };
});
if (!/two open stops|one more open stop/.test(zeroToast.text) || !zeroToast.onTop || Number(zeroToast.z) < 3000) fail('zero pin toast above map', JSON.stringify(zeroToast));
else ok('Launch multi-stop route shows a readable toast on top of the map');

await page.evaluate(() => {
  const st = window._dspHandle.getState();
  st.posts = [
    { id: 'a', text: 'Sam Lee 2 boxes', status: 'open', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
    { id: 'b', text: 'Riley 1 box', status: 'open', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  ];
  st.customers = [
    { id: 'c1', name: 'Sam Lee', first_name: 'Sam', last_name: 'Lee', addresses: [{ text: '44 Pine', lat: 52.13, lng: -106.67 }], phones: [] },
    { id: 'c2', name: 'Riley', first_name: 'Riley', last_name: '', addresses: [{ text: '9 North', lat: 52.14, lng: -106.66 }], phones: [] },
  ];
});
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-multi-route');
await page.click('#dsp-multi-route');
const opened = await page.evaluate(() => window.__opened);
if (!/google\.com\/maps\/dir/.test(opened) || !/waypoints=/.test(opened)) fail('multi-stop launch', opened);
else ok('two pinned stops launch a Google Maps multi-stop route');

await page.click('#dsp-live-eta');
await delay(80);
const liveOn = await page.evaluate(() => ({
  label: (document.getElementById('dsp-live-eta') || {}).textContent || '',
  note: (document.getElementById('dsp-eta-note') || {}).textContent || '',
  stored: /52\.1332/.test(JSON.stringify(localStorage)),
  driver: !!window._dspHandle.getState().driverFix,
}));
if (!/Live ETAs: On/.test(liveOn.label) || !/never saved/.test(liveOn.note) || liveOn.stored || !liveOn.driver) fail('live etas on', JSON.stringify(liveOn));
else ok('Live ETAs On keeps GPS in memory only');
await page.click('#dsp-live-eta');
await delay(40);
const liveOff = await page.evaluate(() => ({
  label: (document.getElementById('dsp-live-eta') || {}).textContent || '',
  driver: window._dspHandle.getState().driverFix,
}));
if (!/Live ETAs: Off/.test(liveOff.label) || liveOff.driver) fail('live etas off clears memory', JSON.stringify(liveOff));
else ok('turning Live ETAs Off clears coordinates from memory');

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-google');
await page.click('#dsp-cust-google');
await page.waitForSelector('#dsp-google-export');
const googleSheet = await page.$eval('#dsp-sheet', el => el.innerText);
if (!/Export for Google Contacts/.test(googleSheet) || !/contacts.google.com|Open Google Contacts/.test(googleSheet) || !/optional/i.test(googleSheet)) fail('google sheet', googleSheet);
else ok('Google Contacts sheet offers export, import, and an optional Client ID');
const googleCsv = await page.evaluate(() => DspContacts.customersToGoogleCsv(window._dspHandle.getState().customers));
if (!/^First Name,Last Name,Organization Name,Phone 1 - Type/.test(googleCsv)) fail('google csv headers', googleCsv.slice(0, 80));
else ok('Google Contacts export uses the required CSV headers');
const csvPath = path.join(ROOT, 'scripts', '_phase4_google.csv');
fs.writeFileSync(csvPath, 'First Name,Last Name,Organization Name,Phone 1 - Type,Phone 1 - Value,Phone 2 - Type,Phone 2 - Value,E-mail 1 - Value,Address 1 - Formatted,Notes\nPat,Ng,West Shop,Mobile,3065557777,,,pat@example.test,12 Broad,ring twice\n');
const gFile = await page.$('#dsp-google-file');
await gFile.uploadFile(csvPath);
await page.waitForSelector('.dsp-import-row');
const preview = await page.$eval('#dsp-import', el => el.innerText);
if (!/Pat Ng/.test(preview)) fail('google csv import preview', preview);
else ok('Google CSV import feeds the existing duplicate preview');
fs.unlinkSync(csvPath);
await page.click('#dsp-import-back');

await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.evaluate(() => { window.__dspForceOffline = true; window.dispatchEvent(new Event('offline')); });
await post('Offline stop 1 box');
const offline = await page.evaluate(() => ({
  chip: (document.getElementById('dsp-sync-chip') || {}).textContent || '',
  hidden: document.getElementById('dsp-sync-chip').hidden,
  queued: JSON.parse(localStorage.getItem('depot.dsp.queue') || '[]').length,
  cached: /Offline stop/.test(localStorage.getItem('depot.dsp.posts') || ''),
  feed: [...document.querySelectorAll('.dsp-text')].some(el => el.textContent === 'Offline stop 1 box'),
}));
if (offline.hidden || !/Offline/.test(offline.chip) || !offline.queued || !offline.cached || !offline.feed) fail('offline queue', JSON.stringify(offline));
else ok('offline posts stay on screen and queue in depot.dsp.queue');
await page.evaluate(() => { window.__dspForceOffline = false; window.dispatchEvent(new Event('online')); });
await delay(200);
const flushed = await page.evaluate(() => ({
  queued: JSON.parse(localStorage.getItem('depot.dsp.queue') || '[]').length,
  remote: window.__store.settings.some(r => /Offline stop/.test(r.value || '')),
}));
if (flushed.queued || !flushed.remote) fail('online flush', JSON.stringify(flushed));
else ok('queued writes flush automatically when the phone comes back online');

await post('Alert stop 2 boxes');
await delay(4200);
await page.evaluate(() => {
  const rows = window.__store.settings.filter(r => String(r.key).startsWith('dsp:') && !String(r.key).startsWith('dsp:cust:') && !String(r.key).startsWith('dsp:meet'));
  const hit = rows.find(r => /Alert stop 2 boxes/.test(r.value || ''));
  if (!hit) return;
  const post = JSON.parse(hit.value);
  post.text = 'Alert stop 2 boxes edited';
  post.updated_at = new Date().toISOString();
  hit.value = JSON.stringify(post);
});
await page.waitForFunction(() => [...document.querySelectorAll('#dsp-feed article')].some(el => /Updated/.test(el.innerText) && /edited/.test(el.innerText)), { timeout: 8000 }).catch(() => {});
const alerted = await page.evaluate(() => [...document.querySelectorAll('#dsp-feed article')].some(el => /Updated/.test(el.innerText) && /edited/.test(el.innerText)));
if (!alerted) fail('live edit alert', await page.$eval('#dsp-feed', el => el.innerText));
else ok('a remote edit highlights the open stop as Updated');

const banned = await page.evaluate(() => /Rush|promoter commission/i.test(document.body.innerText));
if (banned) fail('banned dispatch wording');
else ok('Dispatch still has no Rush button or promoter commissions');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all phase 4 ui checks passed');
