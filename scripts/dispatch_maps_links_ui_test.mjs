/* Browser checks for tappable Google Maps driving-direction links across Dispatch. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8770;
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

function mapsHref(href) {
  return /google\.com\/maps\/dir\/\?api=1/.test(href || '') && /travelmode=driving/.test(href || '');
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

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-first');
await page.type('#sheet-first', 'Riley');
await page.type('#sheet-last', 'Cho');
await page.type('.sheet-phone-num', '306-555-0199');
await page.type('#sheet-address', '18 River');
await page.$eval('#sheet-pin', el => { el.value = '52.1300, -106.6700'; });
await page.click('#sheet-address-add');
await page.$$eval('#sheet-addresses .dsp-addr-row', rows => {
  rows[1].querySelector('.sheet-addr-label').value = 'Work';
  rows[1].querySelector('.sheet-addr-text').value = '101 Centennial Dr';
});
await page.select('#sheet-usual', await page.$eval('#sheet-usual', sel => {
  const opt = [...sel.options].find(o => /Cheesetoast Restaurant/.test(o.textContent));
  return opt ? opt.value : '';
}));
await page.click('#sheet-save');
await page.waitForFunction(() => [...document.querySelectorAll('.dsp-cust h2')].some(el => el.textContent === 'Riley Cho'));

const cardLinks = await page.evaluate(() => {
  const card = [...document.querySelectorAll('.dsp-cust')].find(el => /Riley Cho/.test(el.innerText));
  const links = [...(card ? card.querySelectorAll('a.dsp-addr-link') : [])].map(a => ({
    text: a.textContent.trim(),
    href: a.getAttribute('href'),
    target: a.getAttribute('target'),
    rel: a.getAttribute('rel'),
  }));
  return { text: card && card.innerText, links };
});
const home = cardLinks.links.find(l => l.text === '18 River');
const work = cardLinks.links.find(l => l.text === '101 Centennial Dr');
const usual = cardLinks.links.find(l => l.text === 'Cheesetoast Restaurant');
if (!home || !mapsHref(home.href) || !/52\.13/.test(home.href) || home.target !== '_blank' || home.rel !== 'noopener') fail('customer home maps link', JSON.stringify(cardLinks));
else ok('Customer Card Home address opens Google Maps driving directions to the saved pin');
if (!work || !mapsHref(work.href) || !/101%20Centennial%20Dr/.test(work.href) || !/Saskatoon/.test(decodeURIComponent(work.href))) fail('customer work maps link', JSON.stringify(work));
else ok('Customer Card Work address without a pin opens driving directions from the street text');
if (!usual || !mapsHref(usual.href) || !/52\.129867/.test(usual.href)) fail('usual meet maps link', JSON.stringify(usual));
else ok('Usual Meet Spot name on the Customer Card opens driving directions to that Meet Spot');
if (!/Home/.test(cardLinks.text) || !/Work/.test(cardLinks.text) || !/Usual Meet Spot/.test(cardLinks.text)) fail('customer card labels', cardLinks.text);
else ok('Customer Card keeps Home, Work, and Usual Meet Spot labels beside the links');

await page.evaluate(() => document.body.classList.add('night'));
const darkStyle = await page.evaluate(() => {
  const link = document.querySelector('.dsp-cust a.dsp-addr-link');
  const style = link ? getComputedStyle(link) : null;
  return { color: style && style.color, weight: style && style.fontWeight };
});
if (!/rgb\(156, 196, 236\)/.test(darkStyle.color || '') || Number(darkStyle.weight) < 700) fail('dark address link style', JSON.stringify(darkStyle));
else ok('Charcoal Steel address links stay clearly tappable');
await page.evaluate(() => document.body.classList.remove('night'));
const lightStyle = await page.evaluate(() => {
  const link = document.querySelector('.dsp-cust a.dsp-addr-link');
  const style = link ? getComputedStyle(link) : null;
  return { color: style && style.color, weight: style && style.fontWeight };
});
if (!/rgb\(31, 58, 95\)/.test(lightStyle.color || '') || Number(lightStyle.weight) < 700) fail('light address link style', JSON.stringify(lightStyle));
else ok('Light mode address links stay clearly tappable');

await page.$eval('#dsp-tabs [data-tab="meets"]', el => el.click());
await page.waitForSelector('.dsp-meet');
const meetLinks = await page.evaluate(() => {
  const cheese = [...document.querySelectorAll('.dsp-meet')].find(el => /Cheesetoast Restaurant/.test((el.querySelector('h2') || {}).textContent || ''));
  const empty = [...document.querySelectorAll('.dsp-meet')].find(el => /Club West Bingo/.test((el.querySelector('h2') || {}).textContent || ''));
  const cheeseLink = cheese && cheese.querySelector('a.dsp-addr-link');
  return {
    cheeseHref: cheeseLink && cheeseLink.getAttribute('href'),
    cheeseText: cheeseLink && cheeseLink.textContent.trim(),
    cheeseTarget: cheeseLink && cheeseLink.getAttribute('target'),
    emptyText: empty && empty.innerText,
    emptyLink: !!(empty && empty.querySelector('a.dsp-addr-link')),
  };
});
if (!mapsHref(meetLinks.cheeseHref) || !/52\.129867/.test(meetLinks.cheeseHref || '') || meetLinks.cheeseTarget !== '_blank') fail('meet card maps link', JSON.stringify(meetLinks));
else ok('Meet Spot Card address opens Google Maps driving directions to the saved pin');
if (!/No pin or address yet/.test(meetLinks.emptyText || '') || meetLinks.emptyLink) fail('empty meet stays plain', JSON.stringify(meetLinks));
else ok('Meet Spot Card leaves No pin or address yet as plain muted text');

await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
await page.$eval('#dsp-text', el => { el.value = 'Riley Cho\n101 Centennial Dr\n2 co\n$60'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#dsp-post');
await delay(80);
await page.$eval('#dsp-text', el => { el.value = 'Riley Cho\nCheese Toast\n1 r\n$120'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#dsp-post');
await delay(80);

const feed = await page.evaluate(() => {
  const street = [...document.querySelectorAll('#dsp-feed article')].find(node => /101 Centennial Dr/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  const meet = [...document.querySelectorAll('#dsp-feed article')].find(node => /Cheesetoast Restaurant|Cheese Toast/.test(node.innerText || ''));
  const streetText = street && street.querySelector('.dsp-text');
  const meetTexts = meet ? [...meet.querySelectorAll('.dsp-text')] : [];
  const meetText = meetTexts[0];
  const streetAddr = streetText && [...streetText.querySelectorAll('a.dsp-addr-link')].find(a => a.textContent.trim() === '101 Centennial Dr');
  const meetAddr = meet && [...meet.querySelectorAll('.dsp-dest a.dsp-addr-link, a.dsp-addr-link')].find(a => /Cheesetoast Restaurant|Cheese Toast/.test(a.textContent.trim()));
  const meetName = meet && meet.querySelector('.dsp-text-name');
  const meetDest = meet && meet.querySelector('.dsp-dest');
  return {
    streetRaw: streetText && streetText.textContent,
    meetRaw: meetTexts.map(el => el.textContent).join('\n'),
    meetNameFirst: !!(meetName && meetDest && (meetName.compareDocumentPosition(meetDest) & Node.DOCUMENT_POSITION_FOLLOWING)),
    name: streetText && streetText.querySelector('.dsp-cust-link') && streetText.querySelector('.dsp-cust-link').textContent.trim(),
    streetHref: streetAddr && streetAddr.getAttribute('href'),
    meetHref: meetAddr && meetAddr.getAttribute('href'),
    productPlain: streetText && ![...streetText.querySelectorAll('a')].some(a => /^(2 co|1 r|3 cf|\$60|\$120)$/.test(a.textContent.trim())),
    pricePlain: meet && ![...meet.querySelectorAll('.dsp-text a')].some(a => /^\$/.test(a.textContent.trim()) || /^(2 co|1 r|3 cf)$/.test(a.textContent.trim())),
  };
});
if (feed.streetRaw !== 'Riley Cho\n101 Centennial Dr\n2 co\n$60') fail('street post stayed multi-line', JSON.stringify(feed.streetRaw));
else ok('Feed street-address post keeps each line verbatim');
if (feed.meetRaw !== 'Riley Cho\n1 r\n$120') fail('meet post stayed multi-line', JSON.stringify(feed.meetRaw));
else ok('Feed Meet Spot post keeps the remaining lines and shows the spot in the address slot');
if (!feed.meetNameFirst) fail('meet card puts the customer name above the Meet Spot', JSON.stringify(feed));
else ok('Feed Meet Spot card keeps the customer name above the Meet Spot');
if (feed.name !== 'Riley Cho') fail('feed customer name link', JSON.stringify(feed));
else ok('saved customer name on the Feed stays tappable');
if (!mapsHref(feed.streetHref) || !/101%20Centennial%20Dr/.test(feed.streetHref || '')) fail('feed street maps link', feed.streetHref);
else ok('Feed street address line opens Google Maps driving directions');
if (!mapsHref(feed.meetHref) || !/52\.129867/.test(feed.meetHref || '')) fail('feed meet maps link', JSON.stringify(feed));
else ok('Feed Meet Spot line opens Google Maps driving directions to that spot');
if (!feed.productPlain || !feed.pricePlain) fail('product or price became a map link', JSON.stringify(feed));
else ok('product and price lines stay plain text');

await page.evaluate(() => {
  const link = [...document.querySelectorAll('#dsp-feed .dsp-cust-link')].find(el => el.textContent.trim() === 'Riley Cho');
  if (link) link.click();
});
await page.waitForSelector('#dsp-contact-edit');
const contact = await page.evaluate(() => {
  const sheet = document.getElementById('dsp-sheet');
  const links = [...sheet.querySelectorAll('a.dsp-addr-link')].map(a => ({ text: a.textContent.trim(), href: a.getAttribute('href'), target: a.getAttribute('target') }));
  return { text: sheet.innerText, links };
});
if (!/Call/.test(contact.text) || !/Text/.test(contact.text) || !/Google Maps/.test(contact.text) || !/Apple Maps/.test(contact.text)) fail('contact sheet buttons', contact.text);
else ok('Contact Sheet still shows Call, Text, Google Maps, and Apple Maps');
if (!contact.links.some(l => l.text === '18 River' && mapsHref(l.href) && /52\.13/.test(l.href) && l.target === '_blank')) fail('contact home link', JSON.stringify(contact.links));
else ok('Contact Sheet Home address opens driving directions to the saved pin');
if (!contact.links.some(l => l.text === '101 Centennial Dr' && mapsHref(l.href))) fail('contact work link', JSON.stringify(contact.links));
else ok('Contact Sheet Work address opens driving directions');
if (!contact.links.some(l => l.text === 'Cheesetoast Restaurant' && mapsHref(l.href) && /52\.129867/.test(l.href))) fail('contact usual meet link', JSON.stringify(contact.links));
else ok('Contact Sheet Usual Meet Spot opens driving directions');
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /101 Centennial Dr/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  const btn = card && card.querySelector('button[data-act="status"]');
  if (btn) btn.click();
  const opt = [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(node => node.dataset.outcome === 'Paid');
  if (opt) opt.click();
});
await delay(80);
await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
await delay(50);
const delivered = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /101 Centennial Dr/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  const link = el && el.querySelector('.dsp-text a.dsp-addr-link');
  return { band: el && el.dataset.band, href: link && link.getAttribute('href'), text: el && el.querySelector('.dsp-text').textContent };
});
if (delivered.band !== 'done' || !mapsHref(delivered.href) || delivered.text !== 'Riley Cho\n101 Centennial Dr\n2 co\n$60') fail('delivered bubble maps link', JSON.stringify(delivered));
else ok('Delivered Feed bubbles keep the tappable address line');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all maps link ui checks passed');
