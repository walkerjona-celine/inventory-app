/* Browser checks for Dispatch phase 2 customers, meet spots, import, nudges, and night mode. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8766;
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
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');

const tabs = await page.$$eval('#dsp-tabs .chip', els => els.map(el => el.textContent.trim()));
if (tabs.join('|') !== 'Feed|Map|Customers|Meet Spots') fail('dispatch tabs', tabs.join('|'));
else ok('Feed, Map, Customers, and Meet Spots are the Dispatch tabs');
const tabFit = await page.evaluate(() => {
  const chips = [...document.querySelectorAll('#dsp-tabs .chip')].map(el => {
    const r = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    return {
      text: el.textContent.trim(),
      top: Math.round(r.top),
      height: Math.round(r.height),
      width: Math.round(r.width),
      scroll: el.scrollWidth,
      client: el.clientWidth,
      nowrap: style.whiteSpace,
      font: style.fontSize,
    };
  });
  const meet = chips.find(c => c.text === 'Meet Spots');
  return {
    chips,
    wrap: chips.length ? Math.max(...chips.map(c => c.top)) - Math.min(...chips.map(c => c.top)) : 99,
    meetFits: !!(meet && meet.scroll <= meet.client + 1 && meet.text === 'Meet Spots'),
  };
});
if (tabFit.wrap > 4 || tabFit.chips.some(c => c.height < 36 || c.nowrap !== 'nowrap' || c.scroll > c.client + 1) || !tabFit.meetFits) fail('dispatch tabs fit at 375px', JSON.stringify(tabFit));
else ok('Meet Spots stays on one line with slim tabs at 375px');

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
const ioPlace = await page.evaluate(() => {
  const dir = document.getElementById('dsp-customers');
  const io = document.getElementById('dsp-cust-io');
  const cards = [...document.querySelectorAll('.dsp-cust')];
  const lastCard = cards[cards.length - 1];
  const labels = io ? [...io.querySelectorAll('button')].map(b => b.textContent.trim()) : [];
  const help = io ? io.innerText : '';
  const ioTop = io ? io.getBoundingClientRect().top : 0;
  const afterCards = !lastCard || ioTop >= lastCard.getBoundingClientRect().bottom - 1;
  const afterList = io && dir && dir.lastElementChild === io;
  const chips = io ? [...io.querySelectorAll('button')].map(el => ({ text: el.textContent.trim(), scroll: el.scrollWidth, client: el.clientWidth, height: Math.round(el.getBoundingClientRect().height) })) : [];
  return { labels, help, afterCards, afterList, chips, hasImportTab: !!document.querySelector('#dsp-tabs [data-tab="import"]') };
});
if (ioPlace.hasImportTab || ioPlace.labels.join('|') !== 'Import Contacts|Export for Phone (.vcf)|Export for Google / Sheets (.csv)|Google Contacts' || !/Phone files \(\.vcf\)/.test(ioPlace.help) || !/Best for iPhone/.test(ioPlace.help) || !/Best for Google Contacts/.test(ioPlace.help) || !ioPlace.afterCards || !ioPlace.afterList || ioPlace.chips.some(c => c.height < 48)) fail('customers import and export sit at the bottom', JSON.stringify(ioPlace));
else ok('Import, Export, and Google Contacts sit together at the bottom of Customers');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-first');
const aliasGone = await page.evaluate(() => !document.getElementById('sheet-aliases') && !document.getElementById('sheet-name'));
if (!aliasGone) fail('customer sheet still has aliases or a single name field');
else ok('customer sheet uses First Name and Last Name with no Aliases');
await page.type('#sheet-first', 'Sam');
await page.type('#sheet-phone-num, .sheet-phone-num', '306-555-0199');
await page.type('#sheet-address', '44 Pine');
await page.type('#sheet-referred', 'Lee');
const locBtn = await page.$('#sheet-cust-here');
if (!locBtn) fail('customer sheet missing Use current location');
else ok('customer sheet has Use current location beside Paste pin');
await page.click('#sheet-save');
await page.waitForFunction(() => [...document.querySelectorAll('.dsp-cust h2')].some(el => el.textContent === 'Sam'));
ok('customer card can be added');
await page.click('.dsp-cust [data-cust-act="edit"]');
await page.waitForSelector('#sheet-address-add');
await page.click('#sheet-address-add');
const addrRows = await page.$$('#sheet-addresses .dsp-addr-row');
if (addrRows.length < 2) fail('add address row', String(addrRows.length));
else ok('+ Add Address adds a second labeled address row');
await page.$$eval('#sheet-addresses .dsp-addr-row', rows => {
  const work = rows[1];
  work.querySelector('.sheet-addr-label').value = 'Work';
  work.querySelector('.sheet-addr-text').value = '90 Broad';
});
await page.click('#sheet-save');
await page.waitForFunction(() => /90 Broad/.test(document.body.innerText) && /Work/.test(document.body.innerText));
ok('customer card saves a second labeled address');
const vcfRound = await page.evaluate(() => {
  const sam = window._dspHandle.getState().customers.find(c => c.name === 'Sam');
  const vcf = DspContacts.customerToVcf(sam);
  const google = DspContacts.customersToGoogleCsv([sam]);
  return {
    vcfHome: /ADR;TYPE=HOME:;;44 Pine;;;;/.test(vcf),
    vcfWork: /ADR;TYPE=WORK:;;90 Broad;;;;/.test(vcf),
    googleWork: /90 Broad/.test(google),
    usualGone: !/usual_meet/i.test(vcf) && !/usual_meet/i.test(google),
  };
});
if (!vcfRound.vcfHome || !vcfRound.vcfWork || !vcfRound.googleWork || !vcfRound.usualGone) fail('multi address export', JSON.stringify(vcfRound));
else ok('vcf and Google csv export labeled addresses and omit usual_meet_id');

await page.$eval('#dsp-cust-q', el => { el.value = '555-0199'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await delay(50);
const found = await page.$$eval('.dsp-cust h2', els => els.map(el => el.textContent));
if (found.join('|') !== 'Sam') fail('customer search', found.join('|'));
else ok('customer search finds a phone');

await page.click('.dsp-cust [data-cust-act="edit"]');
await page.waitForSelector('#sheet-notes');
await page.type('#sheet-notes', 'side door');
await page.click('#sheet-save');
await page.waitForFunction(() => /side door/.test(document.body.innerText));
ok('customer card can be edited');
const cardText = await page.$eval('.dsp-cust', el => el.innerText);
if (/Also /.test(cardText) || /Aliases/.test(cardText)) fail('customer card still shows aliases', cardText);
else ok('customer cards do not show aliases');

const stored = await page.evaluate(() => window.__store.settings.filter(r => String(r.key).startsWith('dsp:cust:')));
if (!stored.length) fail('customer saved in app_settings');
else ok('customer cards use dsp:cust keys');
const leakedBase = await page.evaluate(() => JSON.stringify(window.__store.settings));
if (/base location|restock location|gps trail/i.test(leakedBase)) fail('base or trail stored');
else ok('no base location or trail is stored');

await page.$eval('#dsp-tabs [data-tab="meets"]', el => el.click());
await page.waitForSelector('#dsp-meet-add');
await page.click('#dsp-meet-add');
await page.waitForSelector('#sheet-meet-name');
await page.type('#sheet-meet-name', "Timmy's Hampton");
await page.type('#sheet-meet-aliases', "Tim Hortons Hampton");
await page.click('#sheet-save');
await page.waitForFunction(() => [...document.querySelectorAll('.dsp-meet h2')].some(el => /Timmy/.test(el.textContent)));
ok('meet spot can be added without a pin');
const seededInn = await page.evaluate(() => [...document.querySelectorAll('.dsp-meet h2')].some(el => el.textContent === 'Saskatoon Inn'));
if (!seededInn) fail('Saskatoon Meet Spots were not seeded');
else ok('Saskatoon Meet Spots are pre-populated');
const seededCheese = await page.evaluate(() => [...document.querySelectorAll('.dsp-meet h2')].some(el => el.textContent === 'Cheesetoast Restaurant'));
if (!seededCheese) fail('Cheesetoast Restaurant was not seeded');
else ok('Cheesetoast Restaurant is in the default Meet Spots');

await page.evaluate(() => {
  const card = [...document.querySelectorAll('.dsp-meet')].find(el => /Timmy/.test(el.textContent));
  card.querySelector('[data-meet-act="pin"]').click();
});
await page.waitForSelector('#sheet-meet-address');
await page.type('#sheet-meet-address', '2100 Hamilton St');
await page.click('#sheet-pin-kind [data-pin="approx"]');
await page.click('#sheet-save');
await page.waitForFunction(() => /Nearby/.test(document.body.innerText) && /2100 Hamilton/.test(document.body.innerText));
ok('meet pin can be added as nearby');
await page.evaluate(() => {
  const card = [...document.querySelectorAll('.dsp-meet')].find(el => /Timmy/.test(el.textContent));
  card.querySelector('[data-meet-act="pin"]').click();
});
await page.waitForSelector('#sheet-pin-kind [data-pin="exact"]');
await page.click('#sheet-pin-kind [data-pin="exact"]');
await page.$eval('#sheet-meet-address', el => { el.value = '2100 Hamilton Street'; });
await page.click('#sheet-save');
await page.waitForFunction(() => /Exact pin/.test(document.body.innerText) && /Hamilton Street/.test(document.body.innerText));
ok('meet pin can be replaced and marked exact');

await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}
await post('Maya 2 boxes');
const addChip = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'Maya 2 boxes');
  return el && [...el.querySelectorAll('.dsp-nudge')].map(b => b.textContent);
});
if (addChip && addChip.some(t => /\+ Add contact/.test(t))) fail('feed card still shows add contact', JSON.stringify(addChip));
else ok('Feed cards do not show a + Add contact nudge');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'Maya 2 boxes');
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
const sheetClose = await page.$('#sheet-close');
if (!sheetClose) fail('post action sheet has a close button');
else ok('post action sheet has a clear close button');
await page.click('#sheet-cancel');
const stillThere = await page.evaluate(() => [...document.querySelectorAll('.dsp-text')].some(el => el.textContent === 'Maya 2 boxes'));
if (!stillThere) fail('post stayed after closing the sheet');
else ok('closing the sheet leaves the delivery post');

await post("Karen Bingo at Timmy's Hampton");
const karen = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Karen Bingo/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  return el ? [...el.querySelectorAll('.dsp-nudge')].map(b => b.textContent).join(' | ') : '';
});
if (/Bingo Hall/.test(karen) || /\+ Add contact/.test(karen)) fail('customer place word matched a meet', karen);
else ok('Karen Bingo does not trigger a Bingo meet match');
if (/\+ Add contact/.test(karen)) fail('meet alias card still has add contact', karen);
else ok('meet alias posts stay compact without Feed nudges');

await post('Sam at Tim Hortons');
const branch = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'Sam at Tim Hortons');
  return el ? el.innerText : '';
});
if (/\+ Add contact/.test(branch) || /Branch needed/.test(branch)) fail('feed card still shows branch nudge', branch);
else ok('bare Tim Hortons stays a compact Feed card');

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-import');
await page.click('#dsp-cust-import');
await page.waitForSelector('#dsp-import-file');
const importNav = await page.evaluate(() => ({
  back: (document.getElementById('dsp-import-back') || {}).textContent || '',
  customersOn: !!(document.querySelector('#dsp-tabs [data-tab="customers"].on')),
  importTab: !!document.querySelector('#dsp-tabs [data-tab="import"]'),
}));
if (!/Back to Customers/.test(importNav.back) || !importNav.customersOn || importNav.importTab) fail('import opens from Customers', JSON.stringify(importNav));
else ok('Import opens the preview view with Back to Customers');
await page.click('#dsp-import-back');
await page.waitForSelector('#dsp-cust-import');
ok('Back to Customers returns from Import');
await page.click('#dsp-cust-import');
await page.waitForSelector('#dsp-import-file');
const vcfPath = path.join(ROOT, 'scripts', '_phase2_import.vcf');
fs.writeFileSync(vcfPath, 'BEGIN:VCARD\r\nVERSION:3.0\r\nFN:Sam\r\nTEL;TYPE=CELL:306-555-0199\r\nEND:VCARD\r\nBEGIN:VCARD\r\nVERSION:4.0\r\nFN:Riley Cho\r\nTEL:3065552222\r\nEND:VCARD\r\n');
const input = await page.$('#dsp-import-file');
await input.uploadFile(vcfPath);
await page.waitForSelector('.dsp-import-row');
const previewText = await page.$eval('#dsp-import', el => el.innerText);
if (!/Looks like Sam/.test(previewText) || !/Riley Cho/.test(previewText)) fail('import preview', previewText);
else ok('vCard import preview flags the duplicate');
const previewUi = await page.evaluate(() => {
  const apply = document.getElementById('dsp-import-apply');
  const bar = document.getElementById('dsp-import-bar');
  const firstRow = document.querySelector('.dsp-import-row');
  const names = [...document.querySelectorAll('.dsp-import-row h2')].map(el => el.textContent);
  return {
    label: apply ? apply.textContent.trim() : '',
    above: !!(bar && firstRow && bar.getBoundingClientRect().bottom <= firstRow.getBoundingClientRect().top + 1),
    names: names.join('|'),
    summary: (document.getElementById('dsp-import-summary') || {}).textContent || '',
  };
});
if (previewUi.label !== 'Import all (2)' || !previewUi.above || previewUi.names !== 'Riley Cho|Sam' || !/2 contacts/.test(previewUi.summary)) fail('import all top bar', JSON.stringify(previewUi));
else ok('Import preview lists A–Z and shows Import all (2) above the rows');
await page.click('#dsp-import-apply');
await page.waitForSelector('.dsp-cust');
const names = await page.$$eval('.dsp-cust h2', els => els.map(el => el.textContent));
if (names.filter(n => n === 'Sam').length !== 1 || !names.includes('Riley Cho')) fail('import merge', names.join('|'));
else ok('import merges Sam and creates Riley Cho');
const sortedNames = names.slice().sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }));
if (names.join('|') !== sortedNames.join('|')) fail('directory A-Z', names.join('|'));
else ok('Contacts directory stays alphabetical A–Z after import');
fs.unlinkSync(vcfPath);

await page.click('#homeBtn');
await page.waitForSelector('#home-night');
const customersLight = await page.evaluate(() => ({
  label: (document.getElementById('home-night') || {}).textContent.trim(),
  night: document.body.classList.contains('night'),
  dispatchToggle: !!document.getElementById('dsp-night'),
}));
if (customersLight.label !== 'Dark' || customersLight.night || customersLight.dispatchToggle) fail('home light mode shows Dark', JSON.stringify(customersLight));
else ok('home light mode shows a plain Dark button');
await page.click('#home-night');
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('.dsp-cust');
const night = await page.evaluate(() => {
  const sheetish = getComputedStyle(document.querySelector('.dsp-cust') || document.body);
  return {
    on: document.body.classList.contains('night'),
    bg: getComputedStyle(document.body).backgroundColor,
    color: getComputedStyle(document.body).color,
    cardBg: sheetish.backgroundColor,
    cardColor: sheetish.color,
    stored: localStorage.getItem('depot.night'),
    yellow: /#ffe14a|#ffb020/i.test(getComputedStyle(document.body).backgroundColor),
  };
});
if (!night.on || night.bg !== 'rgb(22, 30, 43)' || night.color !== 'rgb(236, 239, 244)') fail('Charcoal Steel on customers', JSON.stringify(night));
else ok('Charcoal Steel dark mode reaches Customers');
if (night.cardBg !== 'rgb(31, 41, 55)' || night.stored !== '1') fail('customers dark card tokens', JSON.stringify(night));
else ok('dark customer cards use Charcoal Steel surfaces');
await page.click('#homeBtn');
await page.waitForSelector('#home-night');
await page.click('#home-night');
const customersBack = await page.evaluate(() => ({
  label: (document.getElementById('home-night') || {}).textContent.trim(),
  night: document.body.classList.contains('night'),
  bg: getComputedStyle(document.body).backgroundColor,
  stored: localStorage.getItem('depot.night'),
}));
if (customersBack.label !== 'Dark' || customersBack.night || customersBack.bg === 'rgb(22, 30, 43)' || customersBack.stored !== '0') fail('tapping Light on home switches to the light screen', JSON.stringify(customersBack));
else ok('tapping Light on home switches to the light screen');
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-tabs');

const cssMark = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--depot-css').trim());
if (cssMark !== '1') fail('stylesheet marker', cssMark);
else ok('style.css marker is present');

const heights = await page.$$eval('.dsp-cust .chip, .dsp-cust-io .chip, .big', els => els.map(el => el.getBoundingClientRect().height));
if (heights.some(h => h && h < 48)) fail('thumb targets', heights.join(','));
else ok('directory controls stay thumb sized');

await page.setViewport({ width: 390, height: 812, isMobile: true, hasTouch: true });
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-tabs');
const tabFit390 = await page.evaluate(() => {
  const meet = [...document.querySelectorAll('#dsp-tabs .chip')].find(el => el.textContent.trim() === 'Meet Spots');
  if (!meet) return null;
  return { scroll: meet.scrollWidth, client: meet.clientWidth, text: meet.textContent.trim(), height: Math.round(meet.getBoundingClientRect().height) };
});
if (!tabFit390 || tabFit390.scroll > tabFit390.client + 1 || tabFit390.height < 36) fail('Meet Spots fits at 390px', JSON.stringify(tabFit390));
else ok('Meet Spots stays on one line at 390px');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all phase 2 ui checks passed');
