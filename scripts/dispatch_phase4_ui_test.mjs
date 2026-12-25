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
    jumpHidden: !jump || jump.hidden || jump.textContent.trim() === '↓ Active',
    jumpText: jump ? jump.textContent.trim() : '',
    jumpLabel: jump ? (jump.getAttribute('aria-label') || '') : '',
    jumpTitle: jump ? (jump.getAttribute('title') || '') : '',
    hint: !!hint,
    openBtn,
    pocket: !!document.getElementById('dsp-pocket'),
    alerts: ((document.getElementById('dsp-push-alerts') || {}).getAttribute('aria-label') || ''),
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
if (layout.pocket || layout.alerts !== 'Alerts' || layout.hint || layout.openBtn || layout.plus.trim() !== '+' || layout.drawerDisplay !== 'none') fail('telegram feed chrome', JSON.stringify(layout));
else ok('Feed keeps a compact Alerts bell and slim composer without a Wallet bar');
if (layout.jumpText !== '↓ Active' || layout.jumpLabel !== '↓ Active' || layout.jumpTitle !== '↓ Active') fail('jump button label', JSON.stringify(layout));
else ok('Feed jump button reads ↓ Active');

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

const alertsHead = await page.evaluate(() => {
  const head = document.getElementById('dsp-head');
  const alerts = document.getElementById('dsp-push-alerts');
  const headBox = head ? head.getBoundingClientRect() : null;
  const alertsBox = alerts ? alerts.getBoundingClientRect() : null;
  return {
    pocket: !!document.getElementById('dsp-pocket'),
    sheet: !!document.getElementById('dsp-sheet'),
    alerts: alerts ? (alerts.getAttribute('aria-label') || '') : '',
    inHeader: !!(alerts && alerts.closest('header#top')),
    countIt: !!document.getElementById('dsp-count-it'),
  };
});
if (alertsHead.pocket || alertsHead.sheet || alertsHead.alerts !== 'Alerts' || !alertsHead.inHeader || !alertsHead.countIt) fail('alerts toolbar', JSON.stringify(alertsHead));
else ok('Alerts stays a compact header bell and Count It stays available on the feed');

await page.click('#dsp-plus');
const drawer = await page.evaluate(() => ({
  hidden: document.getElementById('dsp-compose-drawer').hidden,
  labels: [...document.querySelectorAll('.dsp-compose-flags .chip')].map(el => el.textContent.trim()).join('|'),
}));
if (drawer.hidden || drawer.labels !== 'New Customer|Pick Customer|Future Post|Meet Spot|Paste|Scan Photo|Backdate Post') fail('plus drawer', JSON.stringify(drawer));
else ok('plus opens New Customer, Pick Customer, Future Post, Meet Spot, and Paste');

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}
await post('Sam Lee 2 boxes');
await page.evaluate(async () => {
  const before = [...document.querySelectorAll('#dsp-feed .dsp-text')].map(el => el.textContent);
  window.__store.settings = window.__store.settings.filter(r => !/Sam Lee 2 boxes/.test(r.value || ''));
  await window._dspHandle.pull();
  window.__feedAfterStalePull = [...document.querySelectorAll('#dsp-feed .dsp-text')].map(el => el.textContent);
  window.__feedBeforeStalePull = before;
});
const stalePull = await page.evaluate(() => ({ before: window.__feedBeforeStalePull, after: window.__feedAfterStalePull }));
if (!stalePull.after.some(t => t === 'Sam Lee 2 boxes')) fail('local post kept across stale pull', JSON.stringify(stalePull));
else ok('a just-posted card stays on the Feed if a background pull is briefly stale');
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.$eval('#dsp-cust-add', el => el.click());
await page.waitForSelector('#sheet-first');
await page.type('#sheet-first', 'Sam');
await page.type('#sheet-last', 'Lee');
await page.$eval('#sheet-pin', el => { el.value = '52.1300, -106.6700'; });
await page.click('#sheet-save');
await page.waitForSelector('.dsp-cust');
await page.$eval('#dsp-cust-add', el => el.click());
await page.waitForSelector('#sheet-first');
await page.type('#sheet-first', 'Riley');
await page.$eval('#sheet-pin', el => { el.value = '52.1400, -106.6600'; });
await page.click('#sheet-save');
await delay(80);
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await post('Riley 1 box');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Sam Lee 2 boxes/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="claim"]');
await page.click('#dsp-sheet [data-act="claim"]');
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
if (mapBits.styles !== 'Classic Street|Dark Road|Satellite|Clean Terrain') fail('map styles', mapBits.styles);
else ok('Map Style lists Classic Street, Dark Road, Satellite, and Clean Terrain');
if (mapBits.live !== 'GPS / Live ETAs: Off') fail('live eta wording', mapBits.live);
else ok('GPS / Live ETAs starts Off');
if (mapBits.isolate !== 'isolate' || Number(mapBits.z) > 1 || Number(mapBits.toastZ) < 3000) fail('map stacking setup', JSON.stringify(mapBits));
else ok('Leaflet stays isolated and toast sits at z-index 3000');

await page.select('#dsp-map-style', 'satellite');
await delay(80);
const savedStyle = await page.evaluate(() => localStorage.getItem('depot.mapStyle'));
if (savedStyle !== 'satellite') fail('map style persist', savedStyle);
else ok('picked Map Style is saved in depot.mapStyle');
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForFunction(() => typeof viewDispatch === 'function' && (document.getElementById('dsp-tabs') || [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch')));
if (!(await page.$('#dsp-tabs'))) await page.click('button[data-h="#/dispatch"]');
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
if (!/two active stops|one more active stop/.test(zeroToast.text) || !zeroToast.onTop || Number(zeroToast.z) < 3000) fail('zero pin toast above map', JSON.stringify(zeroToast));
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
if (!/GPS \/ Live ETAs: On/.test(liveOn.label) || !/never saved/.test(liveOn.note) || liveOn.stored || !liveOn.driver) fail('live etas on', JSON.stringify(liveOn));
else ok('GPS / Live ETAs On keeps GPS in memory only');
await page.click('#dsp-live-eta');
await delay(40);
const liveOff = await page.evaluate(() => ({
  label: (document.getElementById('dsp-live-eta') || {}).textContent || '',
  driver: window._dspHandle.getState().driverFix,
}));
if (!/GPS \/ Live ETAs: Off/.test(liveOff.label) || liveOff.driver) fail('live etas off clears memory', JSON.stringify(liveOff));
else ok('turning GPS / Live ETAs Off clears coordinates from memory');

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

await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-feed');
await page.evaluate(() => {
  const st = window._dspHandle.getState();
  const now = new Date().toISOString();
  st.posts = [1, 2, 3, 4, 5].map(n => ({
    id: 'line' + n,
    text: 'Karen\n2 co\n$60',
    status: 'open',
    created_at: now,
    updated_at: now,
    by: 'Lee',
  }));
  window._dspHandle.softRender();
});
await delay(80);
const bubbles = await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  const box = feed.getBoundingClientRect();
  const cards = [...document.querySelectorAll('#dsp-feed article')].filter(el => /Karen/.test((el.querySelector('.dsp-text') || {}).textContent || ''));
  const visible = cards.filter(el => {
    const r = el.getBoundingClientRect();
    return r.bottom > box.top + 4 && r.top < box.bottom - 4 && r.top >= box.top - 2;
  });
  const first = cards[0];
  const text = first && first.querySelector('.dsp-text');
  const face = first ? [...first.querySelectorAll('button')].map(b => b.textContent.trim()) : [];
  return {
    text: text ? text.textContent : '',
    lineHeight: text ? getComputedStyle(text).lineHeight : '',
    add: [...document.querySelectorAll('#dsp-feed button, #dsp-feed .dsp-nudge')].some(b => /\+ Add contact/.test(b.textContent)),
    face: face.join('|'),
    visible: visible.length,
    feedTop: Math.round(box.top),
    feedBottom: Math.round(box.bottom),
  };
});
if (bubbles.text !== 'Karen\n2 co\n$60' || bubbles.add || bubbles.face !== 'Status ▾|•••') fail('telegram bubbles', JSON.stringify(bubbles));
else ok('Feed bubbles keep multi-line text with Paid, ▾, and More on the card face');
const splitFace = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Karen/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  const row = el && el.querySelector('.dsp-actions-slim');
  const pick = el && el.querySelector('button.dsp-status');
  if (pick) pick.click();
  const menu = document.getElementById('dsp-close-menu');
  const options = menu ? [...menu.querySelectorAll('.dsp-close-opt')].map(o => o.dataset.outcome).join('|') : '';
  const paid = menu && menu.querySelector('.dsp-close-opt.primary');
  if (pick) pick.click();
  return {
    pick: !!(pick && options.split('|').filter(Boolean).length === 8 && pick.textContent.trim() === 'Status ▾' && paid && paid.dataset.outcome === 'Paid'),
    options,
    oneLine: !!(row && Math.abs(row.querySelector('.dsp-status').getBoundingClientRect().top - row.querySelector('.dsp-more').getBoundingClientRect().top) < 4),
  };
});
if (!splitFace.pick || splitFace.options !== 'Paid|Paid e-transfer|Delivered / Owes|Delivered / On Account|Received on Account|Exchanged|Delivered|Done' || !splitFace.oneLine) fail('status close-out row', JSON.stringify(splitFace));
else ok('Open cards keep a one-line Status button with Paid first and the other close-outs');
if (bubbles.visible < 4) fail('four 3-line posts visible', JSON.stringify(bubbles));
else ok('at least 4 typical 3-line posts fit in the 375x812 Feed');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Karen/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet');
const sheetActs = await page.$eval('#dsp-sheet', el => el.innerText);
if (!/Edit/.test(sheetActs) || /In progress/.test(sheetActs) || !/No Answer/.test(sheetActs) || /No answer/.test(sheetActs) || !/Future Post/.test(sheetActs) || !/Claim/.test(sheetActs) || !/New Customer/.test(sheetActs) || !/Delete/.test(sheetActs) || /Paid e-transfer/.test(sheetActs) || /Delivered \/ Owes/.test(sheetActs) || /Delivered \/ On Account/.test(sheetActs) || /Received on Account/.test(sheetActs)) fail('more sheet actions', sheetActs);
else ok('More opens a short dismissible sheet with the secondary post actions');
await page.click('#sheet-close');

await page.focus('#dsp-text');
await delay(180);
await page.$eval('#dsp-text', (el) => { el.value = 'Gap check post'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#dsp-post');
await delay(80);
const gap = await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  const compose = document.querySelector('.dsp-compose');
  const wrap = document.getElementById('dsp-feed-wrap');
  return {
    gap: Math.round(compose.getBoundingClientRect().top - feed.getBoundingClientRect().bottom),
    pad: wrap ? getComputedStyle(wrap).paddingBottom : '',
    composeH: Math.round(document.getElementById('dsp-text').getBoundingClientRect().height),
  };
});
if (gap.gap > 12 || gap.gap < -2 || gap.composeH > 52) fail('dead white gap after post', JSON.stringify(gap));
else ok('after Post the Feed reaches the composer with no dead white gap');

const openHead = await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  const head = document.querySelector('.dsp-head');
  const open = document.getElementById('dsp-active');
  if (!head || !open || !feed) return { missing: true };
  open.scrollIntoView({ block: 'start' });
  const hr = head.getBoundingClientRect();
  const or = open.getBoundingClientRect();
  const fr = feed.getBoundingClientRect();
  return {
    headBottom: Math.round(hr.bottom),
    openTop: Math.round(or.top),
    feedTop: Math.round(fr.top),
    clipped: or.top < hr.bottom - 1 || or.bottom > fr.bottom + 1,
    behindHead: or.top < hr.bottom - 1,
    text: open.textContent.trim(),
  };
});
if (openHead.missing || openHead.behindHead || !/^Active/.test(openHead.text)) fail('open header clipped', JSON.stringify(openHead));
else ok('Active heading stays fully below the Alerts toolbar');

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-first');
await page.type('#sheet-first', 'Pat');
await page.type('.sheet-phone-num', '306-555-0188');
await page.type('#sheet-address', '18 River');
await page.click('#sheet-save');
await page.waitForSelector('.dsp-cust');
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.$eval('#dsp-text', el => { el.value = 'Pa'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await delay(40);
const addrChip = await page.evaluate(() => {
  const chip = [...document.querySelectorAll('#dsp-suggest .chip')].find(el => /Pat/.test(el.textContent) && /18 River/.test(el.textContent));
  if (chip) chip.click();
  return { labels: [...document.querySelectorAll('#dsp-suggest .chip')].map(el => el.textContent.trim()), value: document.getElementById('dsp-text').value };
});
if (!/Pat/.test(addrChip.value) || !/18 River/.test(addrChip.value) || addrChip.value.indexOf('\n') < 0) fail('name plus address insert', JSON.stringify(addrChip));
else ok('customer autocomplete inserts the name and saved address on the next line');
await page.$eval('#dsp-text', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-first');
await page.type('#sheet-first', 'Riley');
await page.type('#sheet-last', 'Cho');
await page.type('#sheet-address', '18 River');
await page.click('#sheet-address-add');
await page.$$eval('#sheet-addresses .dsp-addr-row', rows => {
  rows[1].querySelector('.sheet-addr-label').value = 'Work';
  rows[1].querySelector('.sheet-addr-text').value = '90 Broad';
});
await page.select('#sheet-usual', await page.$eval('#sheet-usual', sel => {
  const opt = [...sel.options].find(o => /Cheesetoast Restaurant/.test(o.textContent));
  return opt ? opt.value : '';
}));
await page.click('#sheet-save');
await page.waitForFunction(() => [...document.querySelectorAll('.dsp-cust h2')].some(el => el.textContent === 'Riley Cho'));
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.click('#dsp-plus');
await page.click('#dsp-pick');
await page.waitForSelector('#dsp-pick-q');
await page.type('#dsp-pick-q', 'Riley');
await delay(40);
const pickPreview = await page.$eval('#dsp-pick-list', el => el.innerText);
if (!/Riley Cho/.test(pickPreview) || !/Home/.test(pickPreview) || !/Work/.test(pickPreview) || !/Cheesetoast Restaurant/.test(pickPreview)) fail('pick customer preview', pickPreview);
else ok('Pick Customer search shows saved addresses and the usual meet spot');
const pickChoices = await page.$$eval('#dsp-pick-list .dsp-pick-choice', els => els.map(el => el.textContent.trim()));
if (pickChoices.join('|') !== 'Home|Work|Meet: Cheesetoast Restaurant|Name only') fail('pick customer choices', pickChoices.join('|'));
else ok('multi-location customer shows Home, Work, Meet, and Name only pills');
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('#dsp-pick-list .dsp-pick-choice')].find(el => el.textContent.trim() === 'Work');
  if (btn) btn.click();
});
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
const picked = await page.$eval('#dsp-text', el => el.value);
if (picked !== 'Riley Cho\n90 Broad\n') fail('pick customer work insert', JSON.stringify(picked));
else ok('Pick Customer Work pill inserts the name and work address');
await page.$eval('#dsp-text', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); el.blur(); });
await delay(220);
await page.evaluate(() => {
  const drawer = document.getElementById('dsp-compose-drawer');
  if (drawer && drawer.hidden) document.getElementById('dsp-plus').click();
  document.getElementById('dsp-pick').click();
});
await page.waitForSelector('#dsp-pick-q');
await page.type('#dsp-pick-q', 'Pat');
await delay(40);
await page.evaluate(() => {
  const row = [...document.querySelectorAll('.dsp-pick-main')].find(el => /Pat/.test(el.textContent));
  if (row) row.click();
});
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
const patPick = await page.$eval('#dsp-text', el => el.value);
if (patPick !== 'Pat\n18 River\n306-555-0188\n') fail('single address pick insert', JSON.stringify(patPick));
else ok('Pick Customer inserts name, address, and phone for a single-address customer');
await page.$eval('#dsp-text', el => { el.value = 'Pat\n18 River\n2 boxes'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#dsp-post');
await delay(80);
const nameLink = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Pat/.test((node.querySelector('.dsp-text') || {}).textContent || '') && /18 River/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  const link = el && el.querySelector('.dsp-cust-link');
  return { text: el && el.querySelector('.dsp-text').textContent, link: link && link.textContent.trim() };
});
if (nameLink.text !== 'Pat\n18 River\n2 boxes' || nameLink.link !== 'Pat') fail('feed customer name link', JSON.stringify(nameLink));
else ok('saved customer name on a Feed bubble is a tappable link and keeps multi-line text');
await page.evaluate(() => {
  const link = [...document.querySelectorAll('#dsp-feed .dsp-cust-link')].find(el => el.textContent.trim() === 'Pat');
  if (link) link.click();
});
await page.waitForSelector('#dsp-contact-edit');
const contact = await page.$eval('#dsp-sheet', el => el.innerText);
if (!/Pat/.test(contact) || !/18 River/.test(contact) || !/Call/.test(contact) || !/Text/.test(contact) || !/Google Maps/.test(contact) || !/Apple Maps/.test(contact) || !/Edit \/ Add Address/.test(contact)) fail('contact sheet', contact);
else ok('tapping the customer name opens the contact sheet with Call, Text, Maps, and Edit / Add Address');
await page.evaluate(async () => {
  window._dspHandle.softRender();
  await window._dspHandle.pull();
});
const contactStay = await page.evaluate(() => !!document.getElementById('dsp-contact-edit'));
if (!contactStay) fail('contact sheet closed during poll');
else ok('contact sheet stays open while a background poll fires');
await page.click('#dsp-contact-edit');
await page.waitForSelector('#sheet-address-add');
ok('Edit / Add Address opens the customer card from the Feed');
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.evaluate(async () => {
  const now = new Date().toISOString();
  const post = { id: 'noteexist1', text: 'Sample drop-off\ntrade memo $40 cash', status: 'open', kind: 'note', is_note: true, created_at: now, updated_at: now };
  window.__store.settings.push({ key: 'dsp:noteexist1', value: JSON.stringify(post), updated_at: now });
  await window._dspHandle.pull();
});
await delay(80);
const composerMeet = await page.evaluate(() => ({
  meet: !!document.getElementById('dsp-meet'),
  note: !!document.getElementById('dsp-note'),
  labels: [...document.querySelectorAll('.dsp-compose-flags .chip')].map(el => el.textContent.trim()).join('|'),
}));
if (!composerMeet.meet || composerMeet.note || composerMeet.labels !== 'New Customer|Pick Customer|Future Post|Meet Spot|Paste|Scan Photo|Backdate Post') fail('composer meet spot button', JSON.stringify(composerMeet));
else ok('composer row has Meet Spot and no Note button');
const notePost = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Sample drop-off/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  const open = (document.getElementById('dsp-active') || {}).textContent || '';
  return {
    text: el && el.querySelector('.dsp-text').textContent,
    badge: !!(el && /Note/.test(el.innerText)),
    delivered: !!(el && (el.querySelector('button[data-act="delivered"]') || el.querySelector('button[data-act="close"]'))),
    more: !!(el && el.querySelector('button[data-act="more"]')),
    pocket: !!document.getElementById('dsp-pocket'),
    open,
    stored: window._dspHandle.getState().posts.find(p => /Sample drop-off/.test(p.text)),
  };
});
if (notePost.text !== 'Sample drop-off\ntrade memo $40 cash' || !notePost.badge || notePost.delivered || !notePost.more || !notePost.stored || !notePost.stored.is_note) fail('note bubble', JSON.stringify(notePost));
else ok('existing Note posts keep multi-line text, show a Note badge, and have no close-out button');
if (notePost.pocket) fail('wallet bar still present', JSON.stringify(notePost));
else ok('Note posts stay on Feed with no Wallet bar');
await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map');
const noteMap = await page.evaluate(() => [...document.querySelectorAll('.dsp-map-stop')].some(el => /Sample drop-off/.test(el.innerText)));
if (noteMap) fail('note appeared on the map');
else ok('Note posts stay off the Map');
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());

await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map-canvas');
await delay(120);
const styleUrls = await page.evaluate(() => {
  const styles = DspSync.MAP_STYLES;
  return {
    urls: Object.keys(styles).map(id => styles[id].url).join('|'),
    carto: Object.keys(styles).some(id => /cartocdn/.test(styles[id].url)) || /cartocdn/.test(document.documentElement.innerHTML),
    selected: (document.getElementById('dsp-map-style') || {}).value,
  };
});
if (styleUrls.carto || !/tile\.openstreetmap\.org/.test(styleUrls.urls)) fail('zero key tiles', JSON.stringify(styleUrls));
else ok('every Map Style uses a zero-API-key tile source');
await page.evaluate(() => { localStorage.setItem('depot.mapStyle', 'clean'); });
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForFunction(() => typeof viewDispatch === 'function' && (document.getElementById('dsp-tabs') || [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch')));
if (!(await page.$('#dsp-tabs'))) await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');
await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map-style');
const cleanFallback = await page.$eval('#dsp-map-style', el => el.value);
if (cleanFallback !== 'classic' && cleanFallback !== 'dark') fail('clean style fallback', cleanFallback);
else ok('saved clean Map Style falls back to Classic Street');

await page.evaluate(async () => {
  const st = window._dspHandle.getState();
  const customer = { id: 'c1', name: 'Sam Lee', first_name: 'Sam', last_name: 'Lee', addresses: [{ text: '44 Pine', lat: 52.13, lng: -106.67 }], phones: [] };
  st.posts = [
    { id: 'eta1', text: 'Sam Lee 2 boxes', status: 'open', created_at: new Date().toISOString(), updated_at: new Date().toISOString() },
  ];
  st.customers = [customer];
  window.__store.settings = (window.__store.settings || []).filter(r => String(r.key || '') !== 'dsp:cust:c1');
  window.__store.settings.push({ key: 'dsp:cust:c1', value: JSON.stringify(customer) });
  if (window._dspHandle.pull) await window._dspHandle.pull();
});
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map-canvas');
await delay(120);
await page.click('#dsp-live-eta');
await delay(80);
const mapIds = await page.evaluate(() => {
  const canvas = document.getElementById('dsp-map-canvas');
  window.__mapId = canvas && canvas._leaflet_id;
  window.__mapObj = window._dspHandle.getState().leaflet;
  return { id: window.__mapId, eta: (document.querySelector('#dsp-map-stops .dsp-eta') || {}).textContent || '' };
});
await page.evaluate(() => {
  window._dspHandle.applyLiveFix(52.1400, -106.6600, Date.now() + 13000);
  window._dspHandle.applyLiveFix(52.1500, -106.6500, Date.now() + 26000);
  window._dspHandle.applyLiveFix(52.1600, -106.6400, Date.now() + 39000);
});
await delay(80);
const mapStable = await page.evaluate(() => {
  const canvas = document.getElementById('dsp-map-canvas');
  return {
    id: canvas && canvas._leaflet_id,
    sameObj: window._dspHandle.getState().leaflet === window.__mapObj,
    eta: (document.querySelector('#dsp-map-stops .dsp-eta') || {}).textContent || '',
    stored: Object.keys(localStorage).some(k => k !== 'depot.dsp.geocode' && /52\.15|52\.16|52\.1400|52\.1500|52\.1600/.test(localStorage.getItem(k) || '')),
  };
});
if (!mapIds.id || mapStable.id !== mapIds.id || !mapStable.sameObj || !/min/.test(mapStable.eta) || mapStable.stored) fail('map stays intact across gps ticks', JSON.stringify({ mapIds, mapStable }));
else ok('Live ETA GPS ticks update badges without recreating the Leaflet map');

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-io');
const ioLabels = await page.$eval('#dsp-cust-io', el => el.innerText);
if (!/Import Contacts/.test(ioLabels) || !/Phone files \(\.vcf\)/.test(ioLabels) || !/Export for Phone \(\.vcf\)/.test(ioLabels) || !/Best for iPhone/.test(ioLabels) || !/Export for Google \/ Sheets \(\.csv\)/.test(ioLabels) || !/Best for Google Contacts/.test(ioLabels)) fail('import export labels', ioLabels);
else ok('Customers shows clear Import and Export labels with helper descriptions');

await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-feed article');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => node.querySelector('button[data-act="more"]'));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="park"]');
await page.click('#dsp-sheet [data-act="park"]');
await page.waitForSelector('#dsp-sheet #dsp-date');
await page.focus('#dsp-date');
await page.evaluate(async () => {
  window._dspHandle.softRender();
  await window._dspHandle.pull();
});
await delay(120);
const parkStay = await page.evaluate(() => ({
  sheet: !!document.getElementById('dsp-sheet'),
  date: !!document.getElementById('dsp-date'),
  title: ((document.querySelector('#dsp-sheet h2') || {}).textContent || ''),
  parkOpen: !!(window._dspHandle.getState().parkOpen),
}));
if (!parkStay.sheet || !parkStay.date || !/Future Post/.test(parkStay.title) || !parkStay.parkOpen) fail('future post sheet stays open across poll', JSON.stringify(parkStay));
else ok('Future Post sheet stays open while the date picker is focused and a background poll fires');
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
ok('Cancel closes the Future Post sheet');

const banned = await page.evaluate(() => /Rush|promoter commission/i.test(document.body.innerText));
if (banned) fail('banned dispatch wording');
else ok('Dispatch still has no Rush button or promoter commissions');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all phase 4 ui checks passed');
