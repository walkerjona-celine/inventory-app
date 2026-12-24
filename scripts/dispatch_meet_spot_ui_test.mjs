/* Browser checks for Meet Spot picker and line-aware Meet Spot suggestions. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8773;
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

async function setField(page, selector, value, caret) {
  await page.$eval(selector, (el, next, pos) => {
    el.value = next;
    el.focus();
    const at = pos == null ? next.length : pos;
    el.setSelectionRange(at, at);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('select', { bubbles: true }));
    document.dispatchEvent(new Event('selectionchange'));
  }, value, caret);
  await delay(40);
}

async function openDrawer(page) {
  await page.evaluate(() => {
    const drawer = document.getElementById('dsp-compose-drawer');
    if (drawer && drawer.hidden) document.getElementById('dsp-plus').click();
  });
}

async function setMeetQuery(page, selector, value) {
  await page.$eval(selector, (el, next) => {
    el.value = next;
    el.focus();
    el.setSelectionRange(next.length, next.length);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
}

async function dismissToast(page) {
  await page.evaluate(() => {
    const t = document.getElementById('toast');
    if (t && !t.hidden) t.click();
  }).catch(() => {});
}

async function pickMeet(page, query, name) {
  await page.waitForSelector('#dsp-meet-pick-q');
  await page.$eval('#dsp-meet-pick-q', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
  if (query) await page.type('#dsp-meet-pick-q', query);
  await delay(40);
  await page.evaluate(label => {
    const btn = [...document.querySelectorAll('.dsp-meet-pick')].find(el => new RegExp(label).test(el.textContent));
    if (btn) btn.click();
  }, name);
  await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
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
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
await page.evaluateOnNewDocument(() => {
  window.__placeUrls = [];
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opts) => {
    const href = String(url || '');
    if (/photon\.komoot\.io|nominatim\.openstreetmap\.org/.test(href)) {
      window.__placeUrls.push(href);
      const q = decodeURIComponent(href);
      const photon = /photon\.komoot\.io/.test(href);
      await new Promise(r => setTimeout(r, 20));
      let body = photon ? { features: [] } : [];
      if (/North(%20|\+| )Bean/i.test(q) || /North Bean/i.test(q)) {
        body = photon
          ? { features: [{ properties: { name: 'North Bean Cafe', housenumber: '12', street: 'Sample Avenue', city: 'Saskatoon', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.6701, 52.1302] } }] }
          : [{ name: 'North Bean Cafe', display_name: 'North Bean Cafe, 12 Sample Avenue, Saskatoon, Saskatchewan, Canada', lat: '52.1302', lon: '-106.6701', address: { house_number: '12', road: 'Sample Avenue', city: 'Saskatoon', state: 'Saskatchewan', country_code: 'ca' } }];
      }
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
});
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');

await page.click('#dsp-plus');
const drawer = await page.$$eval('.dsp-compose-flags .chip', els => els.map(el => el.textContent.trim()));
if (drawer.join('|') !== 'New Customer|Pick Customer|Future Post|Meet Spot|Paste|Scan Photo|Backdate Post' || drawer.indexOf('Note') >= 0) fail('composer row', drawer.join('|'));
else ok('composer row has Meet Spot and no Note button');

await page.evaluate(async () => {
  const now = new Date().toISOString();
  const post = { id: 'noteexist1', text: 'Yard memo stays a note', status: 'open', kind: 'note', is_note: true, created_at: now, updated_at: now };
  window.__store.settings.push({ key: 'dsp:noteexist1', value: JSON.stringify(post), updated_at: now });
  await window._dspHandle.pull();
});
await delay(80);
const noteCard = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Yard memo stays a note/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  return {
    text: el && el.querySelector('.dsp-text').textContent,
    badge: !!(el && /Note/.test(el.innerText)),
    stored: window._dspHandle.getState().posts.find(p => p.id === 'noteexist1'),
  };
});
if (noteCard.text !== 'Yard memo stays a note' || !noteCard.badge || !noteCard.stored || !noteCard.stored.is_note) fail('existing note post', JSON.stringify(noteCard));
else ok('existing note posts still render safely');

await setField(page, '#dsp-text', 'Pat');
await page.click('#dsp-meet');
await pickMeet(page, 'Saskatoon', 'Saskatoon Inn');
const line2Default = await page.$eval('#dsp-text', el => el.value);
if (line2Default !== 'Pat\nSaskatoon Inn') fail('composer default line 2', line2Default);
else ok('Meet Spot picker inserts on line 2 under a customer name');

await setField(page, '#dsp-text', 'Pat\n2 CF\n$40', 'Pat\n2 CF\n'.length);
await openDrawer(page);
await page.click('#dsp-meet');
await pickMeet(page, 'Cheese', 'Cheesetoast Restaurant');
const afterProduct = await page.$eval('#dsp-text', el => el.value);
if (afterProduct !== 'Pat\n2 CF\nCheesetoast Restaurant\n$40') fail('composer insert after product', afterProduct);
else ok('Meet Spot picker inserts at the cursor after the product line');

await setField(page, '#dsp-text', 'Pat\n2 CF\n$40\n');
await openDrawer(page);
await page.click('#dsp-meet');
await pickMeet(page, 'Saskatoon', 'Saskatoon Inn');
const afterPrice = await page.$eval('#dsp-text', el => el.value);
if (afterPrice !== 'Pat\n2 CF\n$40\nSaskatoon Inn') fail('composer insert after price', afterPrice);
else ok('Meet Spot picker can insert after a $ price line');

await setField(page, '#dsp-text', 'Pat\nSask');
const line2Sug = await page.evaluate(() => ({
  labels: [...document.querySelectorAll('#dsp-suggest .chip')].map(el => el.textContent.trim()),
  kinds: [...document.querySelectorAll('#dsp-suggest .chip')].map(el => el.dataset.kind),
}));
if (!line2Sug.labels.some(t => /Saskatoon Inn/.test(t)) || line2Sug.kinds.indexOf('customer') >= 0) fail('line 2 meet suggestions', JSON.stringify(line2Sug));
else ok('typing a Meet Spot name on line 2 surfaces matching Meet Spot chips');
await page.evaluate(() => {
  const chip = [...document.querySelectorAll('#dsp-suggest .chip')].find(el => /Saskatoon Inn/.test(el.textContent));
  if (chip) chip.click();
});
await delay(40);
const line2Insert = await page.$eval('#dsp-text', el => el.value);
if (line2Insert !== 'Pat\nSaskatoon Inn') fail('line 2 meet chip insert', line2Insert);
else ok('tapping a line 2 Meet Spot chip replaces that line');

await setField(page, '#dsp-text', 'Pat\n2 CF\nCheese');
const afterProductSug = await page.evaluate(() => [...document.querySelectorAll('#dsp-suggest .chip')].map(el => el.textContent.trim()));
if (!afterProductSug.some(t => /Cheesetoast Restaurant/.test(t))) fail('meet suggestions after product', afterProductSug.join('|'));
else ok('Meet Spot suggestions still appear after a product line');

await setField(page, '#dsp-text', 'Pat\n2 c');
const productSug = await page.evaluate(() => ({
  labels: [...document.querySelectorAll('#dsp-suggest .chip')].map(el => el.textContent.trim()),
  kinds: [...document.querySelectorAll('#dsp-suggest .chip')].map(el => el.dataset.kind),
}));
if (!productSug.labels.some(t => /\bCF\b/.test(t)) || productSug.kinds.some(k => k !== 'product')) fail('product suggestions stay intact', JSON.stringify(productSug));
else ok('product abbreviation suggestions still work on a product line');

await setField(page, '#dsp-text', 'Pat\n2 CF\n$40');
const priceQuiet = await page.evaluate(() => [...document.querySelectorAll('#dsp-suggest .chip')].map(el => el.textContent.trim()));
if (priceQuiet.length) fail('$ line stayed quiet', priceQuiet.join('|'));
else ok('a $ price line stays quiet');

await setField(page, '#dsp-text', 'Pat\n2 CF\n$40\nSask');
const afterPriceSug = await page.evaluate(() => ({
  labels: [...document.querySelectorAll('#dsp-suggest .chip')].map(el => el.textContent.trim()),
  kinds: [...document.querySelectorAll('#dsp-suggest .chip')].map(el => el.dataset.kind),
}));
if (!afterPriceSug.labels.some(t => /Saskatoon Inn/.test(t)) || afterPriceSug.kinds.some(k => k === 'product')) fail('meet suggestions after price', JSON.stringify(afterPriceSug));
else ok('typing a Meet Spot after a $ price still surfaces that Meet Spot without product chips');

await setField(page, '#dsp-text', 'Pat Ng\n2 CF\nCheese Toast\n$40');
await page.click('#dsp-post');
await delay(80);
const postedMeet = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Pat Ng/.test(node.innerText || '') && /Cheesetoast Restaurant|Cheese Toast/.test(node.innerText || ''));
  const link = el && [...el.querySelectorAll('a.dsp-addr-link')].find(a => /Cheesetoast Restaurant|Cheese Toast/.test(a.textContent.trim()));
  const stop = DspMap.resolveStop({ text: 'Pat Ng\n2 CF\nCheese Toast\n$40', status: 'open' }, window._dspHandle.getState().customers, window._dspHandle.getState().meets);
  return {
    text: el && [...el.querySelectorAll('.dsp-text')].map(node => node.textContent).join('\n'),
    href: link && link.getAttribute('href'),
    lat: stop && stop.lat,
    meet: stop && stop.meet && stop.meet.name,
  };
});
if (postedMeet.text !== 'Pat Ng\n2 CF\n$40' || !/52\.129867/.test(postedMeet.href || '') || postedMeet.lat !== 52.129867 || postedMeet.meet !== 'Cheesetoast Restaurant') fail('posted meet after product', JSON.stringify(postedMeet));
else ok('a Meet Spot after the product line still maps and opens directions');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Pat Ng/.test(node.innerText || '') && /Cheesetoast Restaurant|Cheese Toast/.test(node.innerText || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('textarea.dsp-edit');
await page.waitForSelector('button[data-act="edit-meet"]');
await setField(page, 'textarea.dsp-edit', 'Pat Ng\n2 CF', 'Pat Ng\n2 CF'.length);
await page.click('button[data-act="edit-meet"]');
await pickMeet(page, 'Saskatoon', 'Saskatoon Inn');
const editInsert = await page.$eval('textarea.dsp-edit', el => el.value);
if (editInsert !== 'Pat Ng\n2 CF\nSaskatoon Inn') fail('edit meet insert', editInsert);
else ok('Edit post Meet Spot picker inserts at the cursor after the product line');

await setField(page, 'textarea.dsp-edit', 'Pat Ng\nSask');
const editSug = await page.evaluate(() => [...document.querySelectorAll('#dsp-edit-suggest .chip')].map(el => el.textContent.trim()));
if (!editSug.some(t => /Saskatoon Inn/.test(t))) fail('edit meet suggestions', editSug.join('|'));
else ok('Edit post typing on line 2 surfaces matching Meet Spot chips');

await setField(page, 'textarea.dsp-edit', 'Pat Ng\n2 CF\nunsaved note', 'Pat Ng\n2 CF\nunsaved note'.length);
await page.click('button[data-act="edit-meet"]');
await page.waitForSelector('#dsp-meet-pick-add');
const editAddBtn = await page.$eval('#dsp-meet-pick-add', el => {
  const box = el.getBoundingClientRect();
  return { text: el.textContent.trim(), height: Math.round(box.height), width: Math.round(box.width) };
});
if (editAddBtn.text !== 'Add meet spot' || editAddBtn.height < 48) fail('edit picker add button', JSON.stringify(editAddBtn));
else ok('Edit post Meet Spot picker shows a tappable Add meet spot button');
await page.$eval('#dsp-meet-pick-q', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.type('#dsp-meet-pick-q', 'North Lot');
await page.click('#dsp-meet-pick-add');
await page.waitForSelector('#sheet-meet-name');
const editPrefill = await page.$eval('#sheet-meet-name', el => el.value);
if (editPrefill !== 'North Lot') fail('edit add meet prefill', editPrefill);
else ok('Add meet spot from Edit post prefills the picker search text');
await dismissToast(page);
await page.click('#sheet-save');
await page.waitForFunction(() => !document.getElementById('dsp-sheet') && document.querySelector('textarea.dsp-edit'));
const editAfterAdd = await page.evaluate(() => ({
  editOpen: !!document.querySelector('textarea.dsp-edit'),
  text: (document.querySelector('textarea.dsp-edit') || {}).value || '',
  saved: (window._dspHandle.getState().meets || []).some(m => m.name === 'North Lot'),
}));
if (!editAfterAdd.editOpen || editAfterAdd.text !== 'Pat Ng\n2 CF\nunsaved note\nNorth Lot' || !editAfterAdd.saved) fail('edit add meet insert', JSON.stringify(editAfterAdd));
else ok('saving a new Meet Spot from Edit post inserts it and keeps the unsaved edit');
await dismissToast(page);
await page.click('button[data-act="cancel"]');

await setField(page, '#dsp-text', 'Riley');
await openDrawer(page);
await page.click('#dsp-meet');
await page.waitForSelector('#dsp-meet-pick-add');
await page.$eval('#dsp-meet-pick-q', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.type('#dsp-meet-pick-q', 'River Corner');
await page.click('#dsp-meet-pick-add');
await page.waitForSelector('#sheet-meet-name');
const composePrefill = await page.$eval('#sheet-meet-name', el => el.value);
if (composePrefill !== 'River Corner') fail('composer add meet prefill', composePrefill);
else ok('Add meet spot from the composer prefills the picker search text');
await dismissToast(page);
await page.click('#sheet-save');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
const composeAfterAdd = await page.$eval('#dsp-text', el => el.value);
if (composeAfterAdd !== 'Riley\nRiver Corner') fail('composer add meet insert', composeAfterAdd);
else ok('saving a new Meet Spot from the composer picker inserts it on the next line');

await page.evaluate(() => document.body.classList.add('night'));
await openDrawer(page);
await page.click('#dsp-meet');
await page.waitForSelector('#dsp-meet-pick-add');
const nightAdd = await page.$eval('#dsp-meet-pick-add', el => {
  const style = getComputedStyle(el);
  return { color: style.color, background: style.backgroundColor, height: Math.round(el.getBoundingClientRect().height) };
});
if (nightAdd.height < 48 || !/rgb\(255, 255, 255\)/.test(nightAdd.color || '')) fail('night add meet button', JSON.stringify(nightAdd));
else ok('Add meet spot stays tappable in night mode');
await dismissToast(page);
await page.click('#sheet-cancel');
await page.evaluate(() => document.body.classList.remove('night'));

await page.$eval('#dsp-tabs [data-tab="meets"]', el => el.click());
await page.waitForSelector('#dsp-meet-q');
await page.evaluate(() => { window.__placeUrls = []; });
await setMeetQuery(page, '#dsp-meet-q', '');
await setMeetQuery(page, '#dsp-meet-q', 'No');
await delay(360);
const shortMap = await page.evaluate(() => ({
  hidden: !document.getElementById('dsp-meet-map') || document.getElementById('dsp-meet-map').hidden,
  urls: (window.__placeUrls || []).length,
  q: (document.getElementById('dsp-meet-q') || {}).value || '',
}));
if (!shortMap.hidden || shortMap.urls) fail('short meet search skipped map lookup', JSON.stringify(shortMap));
else ok('Meet Spots search waits until 3 characters before looking up map places');
await setMeetQuery(page, '#dsp-meet-q', 'North Bean');
await delay(120);
const midType = await page.evaluate(() => (window.__placeUrls || []).length);
await page.waitForSelector('#dsp-meet-map .dsp-place-hit', { timeout: 4000 });
const tabHit = await page.$eval('#dsp-meet-map .dsp-place-hit', el => el.innerText);
const tabUrls = await page.evaluate(() => window.__placeUrls || []);
if (midType) fail('meet map lookup was not debounced', String(midType));
else ok('Meet Spots map lookup is debounced while typing');
if (!/North Bean Cafe/.test(tabHit) || !/Sample Avenue/.test(tabHit) || !/52\.1302/.test(tabHit)) fail('meet tab map result', tabHit);
else ok('Meet Spots search shows a map result with the official name, street, and pin');
if (!tabUrls.some(url => /North/.test(decodeURIComponent(url)) && /photon\.komoot\.io/.test(url))) fail('meet tab searchPlaces url', tabUrls.join(' | '));
else ok('Meet Spots search uses the existing Saskatchewan place lookup');
await page.click('#dsp-meet-map .dsp-place-hit');
await page.waitForSelector('#sheet-meet-name');
const tabPrefill = await page.evaluate(() => ({
  name: document.getElementById('sheet-meet-name').value,
  address: document.getElementById('sheet-meet-address').value,
  lat: document.getElementById('sheet-meet-lat').value,
  lng: document.getElementById('sheet-meet-lng').value,
  pin: document.getElementById('sheet-meet-pin').value,
}));
if (tabPrefill.name !== 'North Bean Cafe' || !/Sample Avenue/.test(tabPrefill.address) || tabPrefill.lat !== '52.1302' || tabPrefill.lng !== '-106.6701' || !/52\.1302/.test(tabPrefill.pin)) fail('meet tab map prefill', JSON.stringify(tabPrefill));
else ok('tapping a Meet Spots map result opens Add meet spot prefilled with name, address, and pin');
await dismissToast(page);
await page.click('#sheet-save');
await page.waitForFunction(() => [...document.querySelectorAll('.dsp-meet h2')].some(el => el.textContent === 'North Bean Cafe'));
ok('saving a map result adds the meet spot in one tap');

await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
await setField(page, '#dsp-text', 'Riley');
await openDrawer(page);
await page.click('#dsp-meet');
await page.waitForSelector('#dsp-meet-pick-q');
await setMeetQuery(page, '#dsp-meet-pick-q', 'North Bean');
await page.waitForSelector('#dsp-meet-pick-map .dsp-place-hit', { timeout: 4000 });
const pickHit = await page.$eval('#dsp-meet-pick-map', el => el.innerText);
if (!/Map results/.test(pickHit) || !/North Bean Cafe/.test(pickHit)) fail('picker map results', pickHit);
else ok('Meet Spot picker shows map results under the saved matches');
await page.click('#dsp-meet-pick-map .dsp-place-hit');
await page.waitForSelector('#sheet-meet-name');
const pickPrefill = await page.$eval('#sheet-meet-name', el => el.value);
if (pickPrefill !== 'North Bean Cafe') fail('picker map prefill', pickPrefill);
else ok('tapping a picker map result opens Add meet spot with the official name');
await dismissToast(page);
await page.click('#sheet-save');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
const pickInsert = await page.$eval('#dsp-text', el => el.value);
if (pickInsert !== 'Riley\nNorth Bean Cafe') fail('picker map insert', pickInsert);
else ok('saving a picker map result inserts the new meet spot into the composer');

await setField(page, '#dsp-text', 'Map edit stop\n2 co');
await page.click('#dsp-post');
await delay(80);
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Map edit stop/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('textarea.dsp-edit');
await setField(page, 'textarea.dsp-edit', 'Map edit stop\n2 co\nunsaved map note', 'Map edit stop\n2 co\nunsaved map note'.length);
await page.click('button[data-act="edit-meet"]');
await page.waitForSelector('#dsp-meet-pick-q');
await setMeetQuery(page, '#dsp-meet-pick-q', 'North Bean');
await page.waitForSelector('#dsp-meet-pick-map .dsp-place-hit', { timeout: 4000 });
await page.click('#dsp-meet-pick-map .dsp-place-hit');
await page.waitForSelector('#sheet-save');
await dismissToast(page);
await page.click('#sheet-save');
await page.waitForFunction(() => !document.getElementById('dsp-sheet') && document.querySelector('textarea.dsp-edit'));
const editMapInsert = await page.$eval('textarea.dsp-edit', el => el.value);
if (editMapInsert !== 'Map edit stop\n2 co\nunsaved map note\nNorth Bean Cafe') fail('edit map insert', editMapInsert);
else ok('saving a picker map result from Edit post keeps unsaved edits and inserts the meet spot');
await dismissToast(page);
await page.click('button[data-act="cancel"]');

await page.evaluate(() => document.body.classList.add('night'));
await page.$eval('#dsp-tabs [data-tab="meets"]', el => el.click());
await page.waitForSelector('#dsp-meet-q');
await setMeetQuery(page, '#dsp-meet-q', '');
await setMeetQuery(page, '#dsp-meet-q', 'North Bean');
await page.waitForSelector('#dsp-meet-map .dsp-place-hit', { timeout: 4000 });
const nightHit = await page.$eval('#dsp-meet-map .dsp-place-hit', el => {
  const s = getComputedStyle(el);
  return { color: s.color, bg: s.backgroundColor, h: Math.round(el.getBoundingClientRect().height) };
});
if (nightHit.h < 48 || !/rgb\(236, 239, 244\)/.test(nightHit.color || '')) fail('night map result style', JSON.stringify(nightHit));
else ok('map results stay readable and tappable in night mode');
await page.evaluate(() => document.body.classList.remove('night'));

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all meet spot ui checks passed');
