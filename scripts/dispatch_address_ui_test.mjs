/* Browser checks for live Address autocomplete on Customer Cards and Meet Spots. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8769;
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
  window.__placeUrls = [];
  const realFetch = window.fetch.bind(window);
  window.fetch = async (url, opts) => {
    const href = String(url || '');
    if (/photon\.komoot\.io|nominatim\.openstreetmap\.org/.test(href)) {
      window.__placeUrls.push(href);
      const q = decodeURIComponent(href);
      const photon = /photon\.komoot\.io/.test(href);
      const delayMs = /SlowTown/i.test(q) ? 700 : 20;
      await new Promise(r => setTimeout(r, delayMs));
      let body = photon ? { features: [] } : [];
      if (/2410/.test(q) && /22nd/i.test(q)) {
        body = photon
          ? { features: [
              { properties: { name: '22nd St W', street: '22nd St W', city: 'Saskatoon', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.7012, 52.1328] } },
              { properties: { name: '22nd Street', housenumber: '2410', street: '22nd Street', city: 'Minneapolis', state: 'Minnesota', country: 'United States', countrycode: 'US' }, geometry: { coordinates: [-93.27, 44.96] } },
              { properties: { name: 'Queen Street', housenumber: '2410', street: 'Queen Street', city: 'Toronto', state: 'Ontario', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-79.38, 43.65] } },
              { properties: { name: 'Stephen Avenue', housenumber: '2410', street: 'Stephen Avenue', city: 'Calgary', state: 'Alberta', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-114.07, 51.04] } },
              { properties: { name: 'Martensville', city: 'Martensville', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.6667, 52.2897] } },
              { properties: { name: 'Warman', town: 'Warman', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.5842, 52.3219] } },
              { properties: { name: 'Regina', city: 'Regina', state: 'SK', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-104.6189, 50.4452] } },
            ] }
          : [{ display_name: '22nd Street West, Saskatoon, Saskatchewan, Canada', lat: '52.1328', lon: '-106.7012', address: { road: '22nd Street West', city: 'Saskatoon', state: 'Saskatchewan', country_code: 'ca' } }];
      } else if (/Martensville/i.test(q)) {
        body = photon
          ? { features: [{ properties: { name: 'Martensville', city: 'Martensville', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.6667, 52.2897] } }] }
          : [{ name: 'Martensville', display_name: 'Martensville, Saskatchewan, Canada', lat: '52.2897', lon: '-106.6667', address: { town: 'Martensville', state: 'Saskatchewan', country_code: 'ca' } }];
      } else if (/Warman/i.test(q)) {
        body = photon
          ? { features: [{ properties: { name: 'Warman Home Centre', housenumber: '201', street: 'Central St', town: 'Warman', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.5842, 52.3219] } }] }
          : [{ name: 'Warman Home Centre', display_name: 'Warman Home Centre, 201 Central Street, Warman, Saskatchewan, Canada', lat: '52.3219', lon: '-106.5842', address: { house_number: '201', road: 'Central Street', town: 'Warman', state: 'Saskatchewan', country_code: 'ca' } }];
      } else if (/SlowTown/i.test(q)) {
        body = photon
          ? { features: [{ properties: { name: 'SlowTown', city: 'Saskatoon', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.67, 52.13] } }] }
          : [];
      } else if (/Buffet(%20|\+| )World/i.test(q) || /Buffet World/i.test(q)) {
        body = photon
          ? { features: [{ properties: { name: 'Buffet World', housenumber: '1601', street: '22nd St W', city: 'Saskatoon', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.7085, 52.1311] } }] }
          : [{ name: 'Buffet World', display_name: 'Buffet World, 1601, 22nd Street West, Saskatoon, Saskatchewan, Canada', lat: '52.1311', lon: '-106.7085', address: { house_number: '1601', road: '22nd Street West', city: 'Saskatoon', state: 'Saskatchewan', country_code: 'ca' } }];
      }
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return realFetch(url, opts);
  };
});
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-address');
const chrome = await page.evaluate(() => ({
  findBox: [...document.querySelectorAll('#dsp-sheet label, #dsp-sheet button, #dsp-sheet input')].some(el => /Find place online|Search Saskatoon/.test(el.textContent || el.placeholder || '')),
  street: document.querySelectorAll('.dsp-addr-row .sheet-addr-text').length,
  here: !!document.getElementById('sheet-cust-here'),
  pin: !!document.getElementById('sheet-pin'),
}));
if (chrome.findBox || chrome.street !== 1 || !chrome.here || !chrome.pin) fail('customer address chrome', JSON.stringify(chrome));
else ok('Customer Card has one Street address field plus pin and Use current location');

await page.type('#sheet-address', '24');
await delay(360);
const shortHits = await page.$$('.dsp-addr-row .dsp-place-hit');
if (shortHits.length) fail('short query opened suggestions', String(shortHits.length));
else ok('autocomplete waits until 3 or more characters');

await page.type('#sheet-address', '10 22nd St W');
await page.waitForSelector('#sheet-address + .dsp-addr-suggest .dsp-place-hit, .dsp-addr-row .dsp-place-hit', { timeout: 4000 });
const streetSuggest = await page.$eval('.dsp-addr-row .dsp-addr-suggest', el => el.innerText);
if (!/2410 22nd St W/.test(streetSuggest) || !/Saskatoon, SK/.test(streetSuggest)) fail('saskatoon street suggestion', streetSuggest);
else ok('typing 2410 22nd St W keeps the house number on a street-level OSM hit and shows Saskatoon, SK');
if (/Minneapolis|Toronto|Calgary|Ontario|Alberta|Minnesota/.test(streetSuggest)) fail('out of province suggestion', streetSuggest);
else ok('mocked US, Ontario, and Alberta Photon hits never appear in the dropdown');
if (!/Martensville, SK/.test(streetSuggest) || !/Warman, SK/.test(streetSuggest) || !/Regina, SK/.test(streetSuggest)) fail('sk towns suggestion', streetSuggest);
else ok('surrounding SK towns appear with their real town name and SK');

await page.$eval('.dsp-addr-row .dsp-place-hit', el => {
  el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));
});
const afterDown = await page.evaluate(() => ({
  address: document.getElementById('sheet-address').value,
  pin: document.getElementById('sheet-pin').value,
  open: document.querySelectorAll('.dsp-addr-row .dsp-place-hit').length,
}));
if (afterDown.address !== '2410 22nd St W' || afterDown.pin || afterDown.open < 1) fail('pointerdown selected suggestion', JSON.stringify(afterDown));
else ok('pointerdown on a suggestion does not fill the Street address or pin');

const dragTarget = await page.$('.dsp-addr-row .dsp-place-hit');
const dragBox = await dragTarget.boundingBox();
await page.evaluate(({ x, y }) => {
  const hit = document.querySelector('.dsp-addr-row .dsp-place-hit');
  const list = document.querySelector('.dsp-addr-row .dsp-addr-suggest');
  const fire = (type, cx, cy) => {
    hit.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: cx, clientY: cy, pointerId: 1, pointerType: 'touch' }));
  };
  fire('pointerdown', x, y);
  fire('pointermove', x, y + 28);
  list.dispatchEvent(new Event('scroll'));
  fire('pointerup', x, y + 28);
  hit.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y + 28 }));
}, { x: dragBox.x + 12, y: dragBox.y + 12 });
await delay(80);
const afterDrag = await page.evaluate(() => ({
  address: document.getElementById('sheet-address').value,
  pin: document.getElementById('sheet-pin').value,
  open: document.querySelectorAll('.dsp-addr-row .dsp-place-hit').length,
}));
if (afterDrag.address !== '2410 22nd St W' || afterDrag.pin || afterDrag.open < 1) fail('drag selected suggestion', JSON.stringify(afterDrag));
else ok('pointer drag or scroll over a suggestion does not select it or close the dropdown');

await page.$eval('.dsp-addr-row .dsp-place-hit', el => {
  const box = el.getBoundingClientRect();
  const x = box.left + 12;
  const y = box.top + 12;
  el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, pointerType: 'touch' }));
  el.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, clientX: x + 2, clientY: y + 1, pointerId: 1, pointerType: 'touch' }));
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x + 2, clientY: y + 1 }));
});
const streetFilled = await page.evaluate(() => ({
  address: document.getElementById('sheet-address').value,
  pin: document.getElementById('sheet-pin').value,
  open: document.querySelectorAll('.dsp-addr-row .dsp-place-hit').length,
}));
if (!/2410 22nd St W/.test(streetFilled.address) || !/Saskatoon, SK/.test(streetFilled.address) || !/52\.1328/.test(streetFilled.pin) || !/-106\.7012/.test(streetFilled.pin) || streetFilled.open) fail('clean tap street fill', JSON.stringify(streetFilled));
else ok('a clean tap on a Street address suggestion fills the formatted address and pin');

await page.click('#sheet-address-add');
const rows = await page.$$('#sheet-addresses .dsp-addr-row');
if (rows.length < 2) fail('second address row', String(rows.length));
else ok('Add Address still creates a second Street address row');
await page.$$eval('#sheet-addresses .dsp-addr-row .sheet-addr-text', els => { els[1].focus(); });
await page.type('#sheet-addresses .dsp-addr-row:nth-child(2) .sheet-addr-text', 'Martensville');
await page.waitForSelector('#sheet-addresses .dsp-addr-row:nth-child(2) .dsp-place-hit', { timeout: 4000 });
const townSuggest = await page.$eval('#sheet-addresses .dsp-addr-row:nth-child(2) .dsp-place-hit', el => el.innerText);
if (!/Martensville/.test(townSuggest) || /Saskatoon/.test(townSuggest)) fail('martensville suggestion', townSuggest);
else ok('second address row suggests Martensville without labeling it Saskatoon');
await page.click('#sheet-addresses .dsp-addr-row:nth-child(2) .dsp-place-hit');
const townFilled = await page.evaluate(() => {
  const row = document.querySelectorAll('#sheet-addresses .dsp-addr-row')[1];
  return {
    address: row.querySelector('.sheet-addr-text').value,
    pin: row.querySelector('.sheet-addr-pin').value,
    first: document.getElementById('sheet-address').value,
  };
});
if (!/Martensville/.test(townFilled.address) || /Saskatoon/.test(townFilled.address) || !/52\.2897/.test(townFilled.pin) || !/2410 22nd St W/.test(townFilled.first)) fail('martensville fill', JSON.stringify(townFilled));
else ok('tapping Martensville fills that row only, with the town pin');

const urls = await page.evaluate(() => window.__placeUrls.slice());
if (urls.some(url => /Saskatoon(%20|\+| )SK/i.test(decodeURIComponent(url)))) fail('injected Saskatoon SK', urls.join(' | '));
else ok('live lookups search the typed query without injecting Saskatoon SK');
if (!urls.some(url => /Martensville/.test(decodeURIComponent(url)) && /countrycodes=ca|photon\.komoot\.io/.test(url))) fail('martensville request', urls.join(' | '));
else ok('Martensville lookup goes to Photon or Nominatim with the typed town');
if (!urls.some(url => /photon\.komoot\.io/.test(url) && /bbox=-110\.01,48\.99,-101\.36,60\.01/.test(url) && /limit=10/.test(url))) fail('photon saskatchewan bbox', urls.join(' | '));
else ok('Photon lookups send the Saskatchewan bbox and limit 10');

await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.$eval('#dsp-tabs [data-tab="meets"]', el => el.click());
await page.waitForSelector('#dsp-meet-add');
await page.click('#dsp-meet-add');
await page.waitForSelector('#sheet-meet-address');
const meetChrome = await page.evaluate(() => ({
  findBox: [...document.querySelectorAll('#dsp-sheet label')].some(el => el.textContent.trim() === 'Find place online'),
  search: [...document.querySelectorAll('#dsp-sheet button')].some(el => el.textContent.trim() === 'Search'),
  address: !!document.getElementById('sheet-meet-address'),
}));
if (meetChrome.findBox || meetChrome.search || !meetChrome.address) fail('meet address chrome', JSON.stringify(meetChrome));
else ok('Meet Spot sheet uses the Address field with no separate Search box');

await page.type('#sheet-meet-address', 'Warman');
await page.waitForSelector('#sheet-meet-address ~ .dsp-addr-suggest .dsp-place-hit, #dsp-sheet .dsp-place-hit', { timeout: 4000 });
const warmanSuggest = await page.$eval('#dsp-sheet .dsp-place-hit', el => el.innerText);
if (!/201 Central St/.test(warmanSuggest) || !/Warman, SK/.test(warmanSuggest) || /Saskatoon/.test(warmanSuggest)) fail('warman suggestion', warmanSuggest);
else ok('Meet Spot Address suggests the Warman street and Warman, SK');
await page.click('#dsp-sheet .dsp-place-hit');
const warmanFilled = await page.evaluate(() => ({
  name: document.getElementById('sheet-meet-name').value,
  address: document.getElementById('sheet-meet-address').value,
  pin: document.getElementById('sheet-meet-pin').value,
  lat: document.getElementById('sheet-meet-lat').value,
  lng: document.getElementById('sheet-meet-lng').value,
}));
if (warmanFilled.name !== 'Warman Home Centre' || !/Warman, SK/.test(warmanFilled.address) || /Saskatoon/.test(warmanFilled.address) || !/52\.3219/.test(warmanFilled.pin) || warmanFilled.lat !== '52.3219' || warmanFilled.lng !== '-106.5842') fail('warman fill', JSON.stringify(warmanFilled));
else ok('tapping the Warman suggestion fills Name, Address, and lat/lng');

await page.$eval('#sheet-meet-address', el => { el.value = ''; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.type('#sheet-meet-address', 'SlowTown');
await delay(360);
await page.$eval('#sheet-meet-address', el => { el.value = 'Warman'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.waitForSelector('#dsp-sheet .dsp-place-hit', { timeout: 4000 });
await delay(800);
const afterStale = await page.$eval('#dsp-sheet .dsp-place-hit', el => el.innerText);
if (/SlowTown/.test(afterStale) || !/Warman/.test(afterStale)) fail('stale suggestion', afterStale);
else ok('a slower earlier lookup does not replace the latest Address suggestions');

await page.$eval('#sheet-meet-address', el => { el.value = 'zzzz-not-a-place'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await delay(500);
const typed = await page.$eval('#sheet-meet-address', el => el.value);
if (typed !== 'zzzz-not-a-place') fail('free text blocked', typed);
else ok('no match still leaves free-text Address entry open');
await page.click('#sheet-cancel');

await page.evaluate(() => document.body.classList.add('night'));
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-address');
await page.type('#sheet-address', '2410 22nd St W');
await page.waitForSelector('.dsp-addr-row .dsp-place-hit', { timeout: 4000 });
await page.$eval('.dsp-addr-row .dsp-place-hit', el => el.scrollIntoView({ block: 'nearest' }));
const dark = await page.evaluate(() => {
  const hit = document.querySelector('.dsp-addr-row .dsp-place-hit');
  const sheet = document.querySelector('.dsp-sheet');
  const style = hit ? getComputedStyle(hit) : null;
  const box = hit ? hit.getBoundingClientRect() : null;
  const sheetBox = sheet ? sheet.getBoundingClientRect() : null;
  const mid = box ? document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2) : null;
  return {
    bg: style && style.backgroundColor,
    color: style && style.color,
    height: box && Math.round(box.height),
    inSheet: !!(box && sheetBox && box.left >= sheetBox.left - 1 && box.right <= sheetBox.right + 1),
    tappable: !!(mid && hit && (mid === hit || hit.contains(mid))),
  };
});
if (!dark.inSheet || !dark.tappable || dark.height < 48 || !/rgb\(29, 33, 39\)/.test(dark.bg || '')) fail('dark dropdown', JSON.stringify(dark));
else ok('Dark theme suggestion stays visible and tappable inside the bottom sheet');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all address ui checks passed');
