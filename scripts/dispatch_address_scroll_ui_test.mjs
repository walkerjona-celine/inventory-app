/* Address suggestions stay scrollable in Dispatch modals on a short iPhone keyboard viewport. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8797;
const VIEW = { width: 390, height: 430 };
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

async function shortenViewport(page) {
  await page.setViewport({ width: VIEW.width, height: VIEW.height, isMobile: true, hasTouch: true });
  await page.evaluate((view) => {
    window.__dspVisibleFrame = { top: 0, left: 0, width: view.width, height: view.height };
    window.dispatchEvent(new Event('resize'));
  }, VIEW);
  await delay(80);
}

async function suggestionProbe(page) {
  return page.evaluate((view) => {
    const sheet = document.querySelector('#dsp-sheet .dsp-sheet');
    const list = document.querySelector('#dsp-sheet .dsp-addr-suggest:not([hidden])');
    const hits = [...(list ? list.querySelectorAll('.dsp-place-hit') : [])];
    const last = hits[hits.length - 1];
    const sheetBox = sheet && sheet.getBoundingClientRect();
    const listBox = list && list.getBoundingClientRect();
    const lastBox = last && last.getBoundingClientRect();
    const listStyle = list ? getComputedStyle(list) : null;
    const sheetStyle = sheet ? getComputedStyle(sheet) : null;
    const wrap = document.getElementById('dsp-sheet');
    return {
      hits: hits.length,
      wrapHeight: wrap ? wrap.style.height : '',
      sheetCanScroll: !!(sheet && sheet.scrollHeight > sheet.clientHeight + 1 && /(auto|scroll)/.test(sheetStyle.overflowY)),
      listCanScroll: !!(list && list.scrollHeight > list.clientHeight + 1 && /(auto|scroll)/.test(listStyle.overflowY)),
      listInSheet: !!(listBox && sheetBox && listBox.top >= sheetBox.top - 2 && listBox.bottom <= sheetBox.bottom + 2),
      listInView: !!(listBox && listBox.top >= -1 && listBox.bottom <= view.height + 2 && listBox.height >= 80),
      lastVisible: !!(lastBox && sheetBox && lastBox.top >= sheetBox.top - 1 && lastBox.bottom <= sheetBox.bottom + 1 && lastBox.bottom <= view.height + 1),
      lastText: last ? last.innerText : '',
      listMax: listStyle ? listStyle.maxHeight : '',
      sheetOverflow: sheetStyle ? sheetStyle.overflowY : '',
      listOverflow: listStyle ? listStyle.overflowY : '',
      open: hits.length,
    };
  }, VIEW);
}

async function scrollLastSuggestionIntoView(page) {
  await page.evaluate(() => {
    const sheet = document.querySelector('#dsp-sheet .dsp-sheet');
    const list = document.querySelector('#dsp-sheet .dsp-addr-suggest:not([hidden])');
    if (list) list.scrollTop = list.scrollHeight;
    if (sheet) {
      const last = list && list.querySelector('.dsp-place-hit:last-child');
      if (last) {
        const sheetBox = sheet.getBoundingClientRect();
        const lastBox = last.getBoundingClientRect();
        if (lastBox.bottom > sheetBox.bottom) sheet.scrollTop += (lastBox.bottom - sheetBox.bottom + 8);
        if (lastBox.top < sheetBox.top) sheet.scrollTop -= (sheetBox.top - lastBox.top + 8);
      }
    }
  });
  await delay(60);
}

async function pickLastSuggestion(page) {
  await page.$eval('#dsp-sheet .dsp-addr-suggest:not([hidden]) .dsp-place-hit:last-child', el => {
    const box = el.getBoundingClientRect();
    const x = box.left + 12;
    const y = box.top + 12;
    el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'touch' }));
    el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: x + 1, clientY: y + 1, pointerId: 1, pointerType: 'touch' }));
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x + 1, clientY: y + 1 }));
  });
  await delay(40);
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
await page.evaluateOnNewDocument(() => {
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opts) => {
    const href = String(url || '');
    if (/photon\.komoot\.io|nominatim\.openstreetmap\.org/.test(href)) {
      const photon = /photon\.komoot\.io/.test(href);
      const features = [];
      for (let i = 1; i <= 8; i++) {
        features.push({
          properties: {
            name: 'Sample Street ' + i,
            street: 'Sample Street ' + i,
            city: 'Saskatoon',
            state: 'Saskatchewan',
            country: 'Canada',
            countrycode: 'CA',
          },
          geometry: { coordinates: [-106.67, 52.13 + i * 0.001] },
        });
      }
      const body = photon ? { features } : features.map((f, i) => ({
        display_name: 'Sample Street ' + (i + 1) + ', Saskatoon, Saskatchewan, Canada',
        lat: String(52.13 + (i + 1) * 0.001),
        lon: '-106.67',
        address: { road: 'Sample Street ' + (i + 1), city: 'Saskatoon', state: 'Saskatchewan', country_code: 'ca' },
      }));
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
});
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');

await page.$eval('#dsp-tabs [data-tab="meets"]', el => el.click());
await page.waitForSelector('#dsp-meet-add');
await page.click('#dsp-meet-add');
await page.waitForSelector('#sheet-meet-address');
await shortenViewport(page);
await page.click('#sheet-meet-address');
await page.type('#sheet-meet-address', 'sample');
await page.waitForSelector('#dsp-sheet .dsp-place-hit', { timeout: 4000 });
await delay(80);
const meetOpen = await suggestionProbe(page);
if (meetOpen.hits < 4) fail('meet spot suggestions render several options', JSON.stringify(meetOpen));
else ok('Add Meet Spot shows several street address suggestions');
if (!meetOpen.listCanScroll || !meetOpen.listInSheet || !meetOpen.listInView) fail('meet spot suggestion list is clipped', JSON.stringify(meetOpen));
else ok('Add Meet Spot suggestion list stays inside the visible modal and can scroll');
await page.evaluate(() => {
  const list = document.querySelector('#dsp-sheet .dsp-addr-suggest:not([hidden])');
  const hit = list && list.querySelector('.dsp-place-hit');
  if (!list || !hit) return;
  const box = hit.getBoundingClientRect();
  hit.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: box.left + 10, clientY: box.top + 10, pointerId: 1, pointerType: 'touch' }));
  list.scrollTop = 40;
  list.dispatchEvent(new Event('scroll'));
  hit.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, cancelable: true, clientX: box.left + 10, clientY: box.top + 36, pointerId: 1, pointerType: 'touch' }));
  hit.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: box.left + 10, clientY: box.top + 36, pointerId: 1, pointerType: 'touch' }));
});
await delay(60);
const meetAfterScroll = await suggestionProbe(page);
if (meetAfterScroll.open < 4) fail('scrolling meet suggestions dismissed the list', JSON.stringify(meetAfterScroll));
else ok('scrolling Add Meet Spot suggestions keeps the list open');
await scrollLastSuggestionIntoView(page);
const meetLast = await suggestionProbe(page);
if (!meetLast.lastVisible) fail('meet spot last suggestion stays hidden', JSON.stringify(meetLast));
else ok('the last Add Meet Spot suggestion can be scrolled into view');
await pickLastSuggestion(page);
const meetFilled = await page.$eval('#sheet-meet-address', el => el.value);
if (!/Sample Street/.test(meetFilled) || !/Saskatoon, SK/.test(meetFilled)) fail('meet spot last suggestion tap', meetFilled);
else ok('tapping the last Add Meet Spot suggestion fills the street address');
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-address');
await shortenViewport(page);
await page.click('#sheet-address');
await page.type('#sheet-address', 'sample');
await page.waitForSelector('#dsp-sheet .dsp-place-hit', { timeout: 4000 });
await delay(80);
const custOpen = await suggestionProbe(page);
if (custOpen.hits < 4) fail('customer suggestions render several options', JSON.stringify(custOpen));
else ok('Add Customer shows several street address suggestions');
if (!custOpen.listCanScroll || !custOpen.listInSheet || !custOpen.listInView) fail('customer suggestion list is clipped', JSON.stringify(custOpen));
else ok('Add Customer suggestion list stays inside the visible modal and can scroll');
await scrollLastSuggestionIntoView(page);
const custLast = await suggestionProbe(page);
if (!custLast.lastVisible) fail('customer last suggestion stays hidden', JSON.stringify(custLast));
else ok('the last Add Customer suggestion can be scrolled into view');
await pickLastSuggestion(page);
const custFilled = await page.$eval('#sheet-address', el => el.value);
if (!/Sample Street/.test(custFilled) || !/Saskatoon, SK/.test(custFilled)) fail('customer last suggestion tap', custFilled);
else ok('tapping the last Add Customer suggestion fills the street address');
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.evaluate(() => { delete window.__dspVisibleFrame; window.dispatchEvent(new Event('resize')); });
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
await page.$eval('#dsp-text', el => { el.value = 'Pat Ng\n2 CF'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#dsp-post');
await delay(80);
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Pat Ng/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('button[data-act="edit-meet"]');
await page.click('button[data-act="edit-meet"]');
await page.waitForSelector('#dsp-meet-pick-add');
await page.click('#dsp-meet-pick-add');
await page.waitForSelector('#sheet-meet-address');
await shortenViewport(page);
await page.click('#sheet-meet-address');
await page.type('#sheet-meet-address', 'sample');
await page.waitForSelector('#dsp-sheet .dsp-place-hit', { timeout: 4000 });
await delay(80);
const stackedOpen = await suggestionProbe(page);
const stackedChrome = await page.evaluate(() => ({
  edit: !!document.getElementById('dsp-edit-wrap'),
  sheet: !!document.getElementById('dsp-sheet'),
}));
if (!stackedChrome.edit || !stackedChrome.sheet) fail('stacked add meet stays over edit post', JSON.stringify(stackedChrome));
else ok('Add Meet Spot stays stacked over Edit post');
if (stackedOpen.hits < 4) fail('stacked meet suggestions render several options', JSON.stringify(stackedOpen));
else ok('stacked Add Meet Spot shows several street address suggestions');
if (!stackedOpen.listCanScroll || !stackedOpen.listInSheet || !stackedOpen.listInView) fail('stacked suggestion list is clipped', JSON.stringify(stackedOpen));
else ok('stacked Add Meet Spot suggestion list stays inside the visible modal and can scroll');
await scrollLastSuggestionIntoView(page);
const stackedLast = await suggestionProbe(page);
if (!stackedLast.lastVisible) fail('stacked last suggestion stays hidden', JSON.stringify(stackedLast));
else ok('the last stacked Add Meet Spot suggestion can be scrolled into view');
await pickLastSuggestion(page);
const stackedFilled = await page.$eval('#sheet-meet-address', el => el.value);
if (!/Sample Street/.test(stackedFilled) || !/Saskatoon, SK/.test(stackedFilled)) fail('stacked last suggestion tap', stackedFilled);
else ok('tapping the last stacked Add Meet Spot suggestion fills the street address');
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet') && document.querySelector('textarea.dsp-edit'));
await page.click('button[data-act="cancel"]');

await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.evaluate(() => { delete window.__dspVisibleFrame; window.dispatchEvent(new Event('resize')); });
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
await page.evaluate(async () => {
  const now = new Date().toISOString();
  for (let i = 1; i <= 8; i++) {
    const meet = { id: 'sample-river-' + i, name: 'River Hall ' + i, aliases: ['Sample River ' + i], address: i + '23 River Ave' };
    window.__store.settings.push({ key: 'dsp:meet:' + meet.id, value: JSON.stringify(meet), updated_at: now });
  }
  await window._dspHandle.pull();
});
await delay(80);
await page.click('#dsp-plus');
await page.click('#dsp-meet');
await page.waitForSelector('#dsp-meet-pick-q');
await shortenViewport(page);
await page.evaluate(() => {
  const list = document.getElementById('dsp-meet-pick-list');
  const sheet = document.querySelector('#dsp-sheet .dsp-sheet');
  if (list) list.scrollTop = list.scrollHeight;
  if (sheet) sheet.scrollTop = sheet.scrollHeight;
});
await page.click('#dsp-meet-pick-q');
await page.type('#dsp-meet-pick-q', 'River Hall');
await delay(420);
const pickOpen = await page.evaluate((view) => {
  const sheet = document.querySelector('#dsp-sheet .dsp-sheet');
  const list = document.getElementById('dsp-meet-pick-list');
  const search = document.getElementById('dsp-meet-pick-q');
  const rows = [...document.querySelectorAll('#dsp-meet-pick-list .dsp-meet-pick-row')];
  const first = rows[0];
  const sheetBox = sheet && sheet.getBoundingClientRect();
  const listBox = list && list.getBoundingClientRect();
  const searchBox = search && search.getBoundingClientRect();
  const firstBox = first && first.getBoundingClientRect();
  return {
    rows: rows.length,
    mapBox: !!document.getElementById('dsp-meet-pick-map'),
    mapText: /Map results/.test((document.getElementById('dsp-sheet') || {}).innerText || ''),
    sheetScroll: sheet ? sheet.scrollTop : -1,
    listScroll: list ? list.scrollTop : -1,
    listCanScroll: !!(list && list.scrollHeight > list.clientHeight + 1),
    listInSheet: !!(listBox && sheetBox && listBox.top >= sheetBox.top - 2 && listBox.bottom <= sheetBox.bottom + 2),
    listInView: !!(listBox && listBox.bottom <= view.height + 2 && listBox.height >= 80),
    searchVisible: !!(searchBox && searchBox.top >= -1 && searchBox.bottom <= view.height + 2),
    firstVisible: !!(firstBox && listBox && firstBox.top >= listBox.top - 1 && firstBox.top < listBox.bottom),
  };
}, VIEW);
if (pickOpen.mapBox || pickOpen.mapText) fail('picker stayed free of map results', JSON.stringify(pickOpen));
else ok('Meet Spot picker shows saved meet spots with no Map results');
if (pickOpen.rows < 4 || !pickOpen.listCanScroll || !pickOpen.listInSheet || !pickOpen.listInView) fail('picker saved list clipped', JSON.stringify(pickOpen));
else ok('Meet Spot picker saved list stays inside the visible modal and can scroll');
if (pickOpen.sheetScroll > 2 || pickOpen.listScroll > 2 || !pickOpen.searchVisible || !pickOpen.firstVisible) fail('picker typing stayed at the top', JSON.stringify(pickOpen));
else ok('typing in the Meet Spot picker keeps the search and top saved matches in view');
await page.evaluate(() => {
  const list = document.getElementById('dsp-meet-pick-list');
  if (list) list.scrollTop = list.scrollHeight;
});
await delay(40);
const pickLast = await page.evaluate((view) => {
  const sheet = document.querySelector('#dsp-sheet .dsp-sheet');
  const list = document.getElementById('dsp-meet-pick-list');
  const last = document.querySelector('#dsp-meet-pick-list .dsp-meet-pick-row:last-child');
  const sheetBox = sheet && sheet.getBoundingClientRect();
  const listBox = list && list.getBoundingClientRect();
  const lastBox = last && last.getBoundingClientRect();
  return {
    text: last ? last.innerText : '',
    visible: !!(lastBox && sheetBox && listBox && lastBox.top >= listBox.top - 1 && lastBox.bottom <= listBox.bottom + 1 && lastBox.bottom <= sheetBox.bottom + 1 && lastBox.bottom <= view.height + 1),
  };
}, VIEW);
if (!pickLast.visible) fail('picker last saved meet stays hidden', JSON.stringify(pickLast));
else ok('the last saved Meet Spot in the picker can be scrolled into view');
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.$eval('#dsp-tabs [data-tab="meets"]', el => el.click());
await page.waitForSelector('#dsp-meet-q');
await shortenViewport(page);
await page.click('#dsp-meet-q');
await page.type('#dsp-meet-q', 'sample');
await page.waitForSelector('#dsp-meet-map .dsp-place-hit', { timeout: 4000 });
await delay(80);
const tabOpen = await page.evaluate((view) => {
  const list = document.querySelector('#dsp-meet-map .dsp-addr-suggest');
  const hits = [...(list ? list.querySelectorAll('.dsp-place-hit') : [])];
  const listBox = list && list.getBoundingClientRect();
  return {
    hits: hits.length,
    listCanScroll: !!(list && list.scrollHeight > list.clientHeight + 1),
    listInView: !!(listBox && listBox.top >= -1 && listBox.bottom <= view.height + 2 && listBox.height >= 80),
  };
}, VIEW);
if (tabOpen.hits < 4 || !tabOpen.listCanScroll || !tabOpen.listInView) fail('meet tab map results clipped', JSON.stringify(tabOpen));
else ok('Meet Spots tab map results stay in the visible viewport and can scroll');
await page.evaluate(() => {
  const list = document.querySelector('#dsp-meet-map .dsp-addr-suggest');
  if (list) list.scrollTop = list.scrollHeight;
});
await delay(40);
const tabLast = await page.evaluate((view) => {
  const list = document.querySelector('#dsp-meet-map .dsp-addr-suggest');
  const last = document.querySelector('#dsp-meet-map .dsp-place-hit:last-child');
  const listBox = list && list.getBoundingClientRect();
  const lastBox = last && last.getBoundingClientRect();
  return {
    text: last ? last.innerText : '',
    visible: !!(lastBox && listBox && lastBox.top >= listBox.top - 1 && lastBox.bottom <= listBox.bottom + 1 && lastBox.bottom <= view.height + 1),
  };
}, VIEW);
if (!tabLast.visible) fail('meet tab last map result stays hidden', JSON.stringify(tabLast));
else ok('the last Meet Spots tab map result can be scrolled into view');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all address scroll ui checks passed');
