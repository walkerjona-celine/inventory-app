/* Browser checks for Dispatch phase 3 live map, drive time, and road tools. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8767;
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
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opts) => {
    const href = String(url || '');
    if (/photon\.komoot\.io|nominatim\.openstreetmap\.org/.test(href) && /Buffet(%20|\+| )World/i.test(decodeURIComponent(href))) {
      const photon = /photon\.komoot\.io/.test(href);
      const body = photon
        ? { features: [{ properties: { name: 'Buffet World', housenumber: '1601', street: '22nd St W', city: 'Saskatoon', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.7085, 52.1311] } }] }
        : [{ name: 'Buffet World', display_name: 'Buffet World, 1601, 22nd Street West, Saskatoon, Saskatchewan, Canada', lat: '52.1311', lon: '-106.7085', address: { house_number: '1601', road: '22nd Street West', city: 'Saskatoon', state: 'Saskatchewan', country_code: 'ca' } }];
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
});
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));

const homeTheme = await page.evaluate(() => {
  const dark = document.getElementById('home-night');
  const out = document.getElementById('out');
  return {
    label: dark && dark.textContent.trim(),
    sign: out && out.textContent.trim(),
    opposite: dark && out && out.getBoundingClientRect().left < dark.getBoundingClientRect().left,
  };
});
if (homeTheme.label !== 'Dark' || !/Sign Out/.test(homeTheme.sign) || !homeTheme.opposite) fail('home theme placement', JSON.stringify(homeTheme));
else ok('Home footer holds Sign Out on the left and Dark on the right');

await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');
const tabs = await page.evaluate(() => {
  const chips = [...document.querySelectorAll('#dsp-tabs .chip')].map(el => {
    const r = el.getBoundingClientRect();
    return { text: el.textContent.trim(), top: Math.round(r.top), scroll: el.scrollWidth, client: el.clientWidth, nowrap: getComputedStyle(el).whiteSpace };
  });
  return {
    labels: chips.map(c => c.text).join('|'),
    wrap: chips.length ? Math.max(...chips.map(c => c.top)) - Math.min(...chips.map(c => c.top)) : 99,
    cut: chips.some(c => c.scroll > c.client + 1 || c.nowrap !== 'nowrap'),
    dispatchToggle: !!document.getElementById('dsp-night'),
  };
});
if (tabs.labels !== 'Feed|Map|Customers|Meet Spots' || tabs.wrap > 4 || tabs.cut || tabs.dispatchToggle) fail('four tabs at 375px', JSON.stringify(tabs));
else ok('Feed, Map, Customers, and Meet Spots fit on one row at 375px');

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-first');
await page.type('#sheet-first', 'Sam');
await page.type('#sheet-last', 'Lee');
await page.type('.sheet-phone-num', '306-555-0199');
await page.select('.sheet-phone-type', 'Mobile');
await page.type('#sheet-email', 'sam@example.test');
await page.type('#sheet-address', '44 Pine');
await page.$eval('#sheet-pin', el => { el.value = '52.1300, -106.6700'; });
await page.click('#sheet-cust-here');
await delay(50);
const filledPin = await page.$eval('#sheet-pin', el => el.value);
if (!/52\.1332/.test(filledPin)) fail('use current location fills customer pin', filledPin);
else ok('Use current location fills the customer pin only after a tap');
await page.click('#sheet-save');
await page.waitForSelector('.dsp-cust');
const card = await page.$eval('.dsp-cust', el => el.innerText);
if (!/Sam Lee/.test(card) || /Also /.test(card) || /Aliases/.test(card)) fail('vcard customer card', card);
else ok('customer card shows First Last and hides aliases');

await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
await page.$eval('#dsp-text', el => { el.value = 'Sask'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await delay(40);
const suggest = await page.$$eval('#dsp-suggest .chip', els => els.map(el => el.textContent.trim()));
if (!suggest.some(t => /Saskatoon Inn/.test(t))) fail('composer autocomplete', suggest.join('|'));
else ok('composer suggests matching Meet Spots');
await page.evaluate(() => {
  const chip = [...document.querySelectorAll('#dsp-suggest .chip')].find(el => /Saskatoon Inn/.test(el.textContent));
  if (chip) chip.click();
});
const inserted = await page.$eval('#dsp-text', el => el.value);
if (!/Saskatoon Inn/.test(inserted)) fail('composer insert', inserted);
else ok('tapping a suggestion inserts the Meet Spot');

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}
await post('Sam Lee 2 boxes');
await post('Sam Lee at Cheese Toast');
await post('Riley at Saskatoon Inn');
await post('Drop 52.1200, -106.6500 call 306-555-0101');
await post('Maya 1 box');

await page.evaluate(() => {
  const sam = [...document.querySelectorAll('#dsp-feed article')].find(el => /Sam Lee 2 boxes/.test((el.querySelector('.dsp-text') || {}).textContent || ''));
  sam.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet');
const feedTools = await page.evaluate(() => {
  const sheet = document.getElementById('dsp-sheet');
  return {
    google: !!(sheet && [...sheet.querySelectorAll('a')].some(a => /Google Maps/.test(a.textContent) && /google\.com\/maps/.test(a.href))),
    apple: !!(sheet && [...sheet.querySelectorAll('a')].some(a => /Apple Maps/.test(a.textContent) && /maps\.apple\.com/.test(a.href))),
    call: !!(sheet && [...sheet.querySelectorAll('a,button')].some(a => a.textContent.trim() === 'Call')),
    text: !!(sheet && [...sheet.querySelectorAll('a,button')].some(a => a.textContent.trim() === 'Text')),
    five: !!(sheet && [...sheet.querySelectorAll('a')].some(a => a.textContent.trim() === '5 mins away' && /body=/.test(a.getAttribute('href') || ''))),
    meet: !!(sheet && [...sheet.querySelectorAll('button')].some(b => /Meet Spot/.test(b.textContent))),
    faceMaps: [...document.querySelectorAll('#dsp-feed article a')].some(a => /Google Maps/.test(a.textContent)),
  };
});
if (!feedTools.google || !feedTools.apple || feedTools.call || feedTools.text || !feedTools.five || !feedTools.meet || feedTools.faceMaps) fail('feed road tools', JSON.stringify(feedTools));
else ok('More sheet offers Maps, ETA chips, and Meet Spot without Call or Text rows');
await page.click('#sheet-close');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
await page.evaluate(() => {
  const drop = [...document.querySelectorAll('#dsp-feed article')].find(el => /52\.1200/.test((el.querySelector('.dsp-text') || {}).textContent || ''));
  drop.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet');
const savePinFace = await page.evaluate(() => {
  const sheet = document.getElementById('dsp-sheet');
  return !!(sheet && [...sheet.querySelectorAll('button')].some(b => /Save pin to Customer|Save pin to Meet Spot/.test(b.textContent)));
});
if (!savePinFace) fail('save pin in more sheet');
else ok('More sheet offers Save pin when the post has a pin');
await page.click('#sheet-close');

await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map');
const mapOpen = await page.evaluate(() => {
  const stops = [...document.querySelectorAll('.dsp-map-stop')].map(el => el.innerText);
  return {
    count: stops.length,
    sam: stops.some(t => /Sam Lee/.test(t)),
    mayaNeed: stops.some(t => /Maya/.test(t) && /Needs a pin/.test(t)),
    addPin: !!document.querySelector('[data-map-act="add-pin"]'),
    multi: !!document.getElementById('dsp-multi-route'),
    locate: (document.getElementById('dsp-live-eta') || {}).textContent || '',
  };
});
if (!mapOpen.sam || !mapOpen.mayaNeed || !mapOpen.addPin || !mapOpen.multi || !/GPS \/ Live ETAs: Off/.test(mapOpen.locate)) fail('live map open stops', JSON.stringify(mapOpen));
else ok('Map lists only open stops and flags missing pins');
const cheesePin = await page.evaluate(() => {
  const stop = DspMap.resolveStop({ text: 'Sam Lee at Cheese Toast', status: 'open' }, window._dspHandle.getState().customers, window._dspHandle.getState().meets);
  return { lat: stop.lat, lng: stop.lng, address: stop.address, meet: stop.meet && stop.meet.name };
});
if (cheesePin.lat !== 52.129867 || cheesePin.lng !== -106.708511 || !/Cheesetoast/.test(cheesePin.meet || '')) fail('cheese toast pin', JSON.stringify(cheesePin));
else ok('Map pin prefers Cheese Toast over the customer home address');

await page.click('#dsp-live-eta');
await page.waitForSelector('.dsp-map-stop .dsp-eta', { timeout: 8000 }).catch(() => {});
const eta = await page.evaluate(() => {
  const badge = document.querySelector('.dsp-map-stop .dsp-eta');
  const toggle = (document.getElementById('dsp-live-eta') || {}).textContent || '';
  return { eta: badge ? badge.textContent : '', toggle };
});
if (!/~?\d+ min/.test(eta.eta) || !/GPS \/ Live ETAs: On/.test(eta.toggle)) fail('drive time badge', JSON.stringify(eta));
else ok('GPS / Live ETAs shows drive-time badges without leaving Dispatch');

await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-feed');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Sam Lee 2 boxes/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="status"]').click();
  const opt = [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid');
  if (opt) opt.click();
});
await delay(80);
await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
await delay(50);
await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map');
const afterDone = await page.evaluate(() => [...document.querySelectorAll('.dsp-map-stop')].map(el => el.innerText).join('\n'));
if (/Sam Lee 2 boxes/.test(afterDone)) fail('delivered stop stayed on the map', afterDone);
else ok('Delivered stops leave the live map immediately');

const leaked = await page.evaluate(() => {
  const ls = JSON.stringify(localStorage);
  const blob = ls + JSON.stringify(window.__store.settings);
  return {
    trail: /gps trail|location history|breadcrumb/i.test(blob),
    driver: /"driverFix"|locate me/i.test(ls),
    storedFix: /depot\.gps|driverLat|driverLng|gpsTrail/.test(ls),
  };
});
if (leaked.trail || leaked.driver || leaked.storedFix) fail('GPS trail stored', JSON.stringify(leaked));
else ok('live GPS stays out of localStorage and app_settings');

await page.evaluate(() => {
  const drop = [...document.querySelectorAll('.dsp-map-stop')].length;
  return drop;
});
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /52\.1200/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet');
await page.evaluate(() => {
  const btn = [...document.querySelectorAll('#dsp-sheet button')].find(b => /Save pin to Meet Spot/.test(b.textContent));
  if (btn) btn.click();
});
await delay(80);
const savedPin = await page.evaluate(() => window.__store.settings.filter(r => String(r.key).startsWith('dsp:meet:')).map(r => r.value).join('\n'));
if (!/52\.12/.test(savedPin)) fail('save pin to meet spot', savedPin.slice(0, 200));
else ok('1-tap Save pin writes the pasted coordinates onto a Meet Spot');

await page.$eval('#dsp-tabs [data-tab="meets"]', el => el.click());
await page.waitForSelector('#dsp-meet-add');
await page.click('#dsp-meet-add');
await page.waitForSelector('#sheet-meet-name');
const searchUi = await page.evaluate(() => ({
  findBox: [...document.querySelectorAll('#dsp-sheet label')].some(el => el.textContent.trim() === 'Find place online'),
  searchBtn: [...document.querySelectorAll('#dsp-sheet button')].some(el => el.textContent.trim() === 'Search'),
  address: !!document.getElementById('sheet-meet-address'),
  paste: !!document.getElementById('sheet-meet-pin'),
  here: !!document.getElementById('sheet-meet-here'),
}));
if (searchUi.findBox || searchUi.searchBtn || !searchUi.address || !searchUi.paste || !searchUi.here) fail('meet place search chrome', JSON.stringify(searchUi));
else ok('Meet Spot form uses the Address field with Paste pin and Use current location');
await page.type('#sheet-meet-address', 'Buffet World');
await page.waitForSelector('#dsp-sheet .dsp-place-hit', { timeout: 4000 });
const meetHitText = await page.$eval('#dsp-sheet .dsp-place-hit', el => el.innerText);
if (!/22nd St W/.test(meetHitText) || !/Saskatoon, SK/.test(meetHitText)) fail('meet live suggestion text', meetHitText);
else ok('Meet Spot Address shows a live street suggestion with Saskatoon, SK');
await page.click('#dsp-sheet .dsp-place-hit');
const filled = await page.evaluate(() => ({
  name: (document.getElementById('sheet-meet-name') || {}).value || '',
  address: (document.getElementById('sheet-meet-address') || {}).value || '',
  lat: (document.getElementById('sheet-meet-lat') || {}).value || '',
  lng: (document.getElementById('sheet-meet-lng') || {}).value || '',
  pin: (document.getElementById('sheet-meet-pin') || {}).value || '',
  exact: !!(document.querySelector('#sheet-pin-kind [data-pin="exact"].on')),
}));
if (filled.name !== 'Buffet World' || !/22nd St W/.test(filled.address) || !/Saskatoon, SK/.test(filled.address) || filled.lat !== '52.1311' || filled.lng !== '-106.7085' || !/52\.1311/.test(filled.pin) || !filled.exact) fail('place search fill', JSON.stringify(filled));
else ok('typing Buffet World and tapping a live suggestion fills Name, Address, and lat/lng');
const meetHitsLeft = await page.$$('#dsp-sheet .dsp-place-hit');
if (meetHitsLeft.length) fail('meet search results stayed open', String(meetHitsLeft.length));
else ok('tapping a Meet Spot suggestion closes the dropdown');
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-address');
const custSearch = await page.evaluate(() => ({
  findBox: [...document.querySelectorAll('#dsp-sheet label')].some(el => el.textContent.trim() === 'Find place online'),
  street: !!document.querySelector('.dsp-addr-row .sheet-addr-text'),
}));
if (custSearch.findBox || !custSearch.street) fail('customer address place search missing', JSON.stringify(custSearch));
else ok('Customer Address rows use one Street address field');
await page.type('#sheet-address', 'Buffet World');
await page.waitForSelector('.dsp-addr-row .dsp-place-hit', { timeout: 4000 });
await page.click('.dsp-addr-row .dsp-place-hit');
const custFilled = await page.evaluate(() => ({
  address: (document.getElementById('sheet-address') || {}).value || '',
  pin: (document.getElementById('sheet-pin') || {}).value || '',
}));
if (!/22nd St W/.test(custFilled.address) || !/52\.1311/.test(custFilled.pin) || !/-106\.7085/.test(custFilled.pin)) fail('customer place search fill', JSON.stringify(custFilled));
else ok('Customer Street address lookup fills the formatted address and pin');
const custHitsLeft = await page.$$('.dsp-addr-row .dsp-place-hit');
if (custHitsLeft.length) fail('customer search results stayed open', String(custHitsLeft.length));
else ok('tapping a Customer Address suggestion closes the dropdown');
await page.click('#sheet-cancel');

await page.setViewport({ width: 390, height: 812, isMobile: true, hasTouch: true });
await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
const tabFit390 = await page.evaluate(() => {
  const chips = [...document.querySelectorAll('#dsp-tabs .chip')];
  return chips.map(el => ({ text: el.textContent.trim(), scroll: el.scrollWidth, client: el.clientWidth }));
});
if (tabFit390.some(c => c.scroll > c.client + 1) || tabFit390.map(c => c.text).join('|') !== 'Feed|Map|Customers|Meet Spots') fail('tabs at 390px', JSON.stringify(tabFit390));
else ok('all 4 tabs stay uncut at 390px');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all phase 3 ui checks passed');
