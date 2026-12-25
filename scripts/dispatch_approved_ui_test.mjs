/* Browser checks for the approved Dispatch strip, cards, Count It, and Map scroll. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8811;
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

await waitServer();
fs.mkdirSync(ARTIFACTS, { recursive: true });
const browser = await puppeteer.launch({
  executablePath: '/usr/bin/google-chrome',
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', err => errors.push(String(err)));
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}

const chrome = await page.evaluate(() => {
  const tabs = document.getElementById('dsp-tabs-wrap');
  const feed = document.getElementById('dsp-feed');
  const countBtn = document.getElementById('dsp-count-it');
  const head = document.getElementById('dsp-head');
  const tabsBox = tabs ? tabs.getBoundingClientRect() : null;
  const feedBox = feed ? feed.getBoundingClientRect() : null;
  return {
    countIt: (countBtn || {}).textContent || '',
    countInFeed: !!(countBtn && feed && feed.contains(countBtn)),
    pinnedGap: tabsBox && feedBox ? Math.round(feedBox.top - tabsBox.bottom) : 99,
    headHidden: !head || head.hidden || head.getBoundingClientRect().height < 2,
    stale: /\$\d/.test((head || {}).innerText || ''),
    bell: !!(document.querySelector('header#top #dsp-push-alerts')),
    bellOff: (document.getElementById('dsp-push-alerts') || {}).getAttribute('aria-pressed'),
  };
});
if (chrome.countIt.trim() !== 'Count It' || !chrome.countInFeed || chrome.pinnedGap > 8 || !chrome.headHidden || chrome.stale || !chrome.bell || chrome.bellOff !== 'false') fail('strip chrome', JSON.stringify(chrome));
else ok('Count It sits in the feed footer with no pinned strip, no stale totals, and the header bell starts off');

await page.evaluate(async () => {
  const now = new Date().toISOString();
  window.__store.settings.push({
    key: 'dsp:cust:c-pat',
    value: JSON.stringify({ id: 'c-pat', name: 'Pat Ng', first_name: 'Pat', last_name: 'Ng', phones: [{ number: '3065550188', type: 'Mobile' }], addresses: [{ label: 'Home', text: '18 River', lat: 52.12, lng: -106.65 }] }),
    updated_at: now,
  });
  await window._dspHandle.pull();
});

await post('Pat Ng\n18 River\n306-555-0188\n2 boxes\n$40');
const card = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Pat Ng/.test(node.innerText));
  const textBtn = el && el.querySelector('.dsp-phone-text');
  const callBtn = el && el.querySelector('.dsp-phone-call');
  const textCs = textBtn ? getComputedStyle(textBtn) : null;
  const callCs = callBtn ? getComputedStyle(callBtn) : null;
  return {
    text: !!(textBtn),
    call: !!(callBtn),
    bodyPhone: /306-555-0188/.test((el.querySelector('.dsp-text') || {}).textContent || ''),
    textBg: textCs && textCs.backgroundColor,
    textBorder: textCs && textCs.borderTopColor,
    callBg: callCs && callCs.backgroundColor,
  };
});
if (!card.text || !card.call || card.bodyPhone) fail('phone icons', JSON.stringify(card));
else ok('card shows Text and Call icons and hides the raw number');

await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_feed_mobile.png') });
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_card_phone_icons_mobile.png') });

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Pat Ng/.test(node.innerText));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet');
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_more_menu_mobile.png') });
const menu = await page.$eval('#dsp-sheet', el => el.innerText);
if (!/Insert post above/.test(menu) || !/Insert post below/.test(menu) || /(?:^|\n)Call(?:\n|$)/.test(menu) || /(?:^|\n)Text(?:\n|$)/.test(menu) || !/Set Meet Spot/.test(menu)) fail('more menu', menu);
else ok('••• keeps Insert post above/below, adds Set Meet Spot, and drops Call and Text');
await page.click('#sheet-close');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.click('#dsp-plus');
const backdateHidden = await page.$eval('#dsp-backdate-field', el => el.hidden);
if (!backdateHidden) fail('backdate hidden at rest');
else ok('Backdate Post keeps the date field closed until the chip is tapped');
await page.click('#dsp-backdate');
const backdateOpen = await page.evaluate(() => ({
  hidden: document.getElementById('dsp-backdate-field').hidden,
  label: document.getElementById('dsp-backdate').textContent.trim(),
}));
if (backdateOpen.hidden || backdateOpen.label !== 'Backdate Post') fail('backdate open', JSON.stringify(backdateOpen));
else ok('tapping Backdate Post opens the date and time field');
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_backdate_drawer_mobile.png') });
await page.click('#dsp-plus');

await post('Riley Cho');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Riley Cho');
  el.querySelector('button[data-act="status"]').click();
  [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid').click();
});
await page.waitForSelector('#dsp-paid-anyway');
const missing = await page.$eval('#dsp-sheet', el => el.innerText);
if (!/product/.test(missing) || !/price or total/.test(missing) || !/Edit post/.test(missing) || !/Mark Paid anyway/.test(missing)) fail('paid missing popup', missing);
else ok('Paid without a product or total names what is missing');
await page.click('#dsp-paid-anyway');
await delay(80);

const janeBare = 'Jane $30\n2 CF\n1 CM\n$';
await post(janeBare);
await page.evaluate(text => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === text);
  el.querySelector('button[data-act="status"]').click();
  [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid').click();
}, janeBare);
await page.waitForSelector('#dsp-paid-anyway');
const janeMissing = await page.$eval('#dsp-sheet', el => el.innerText);
if (!/price or total/.test(janeMissing) || /product/.test(janeMissing) || !/Edit post/.test(janeMissing) || !/Mark Paid anyway/.test(janeMissing))
  fail('Jane $30 plus bare $ missing total popup', janeMissing);
else ok('Paid on Jane $30 with a bare $ warns that the total is missing');
await page.click('#sheet-close');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

const janePaid = 'Jane $30\n2 CF\n1 CM\n$90';
await post(janePaid);
await page.evaluate(text => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === text);
  el.querySelector('button[data-act="status"]').click();
  [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid').click();
}, janePaid);
await delay(120);
const janeComplete = await page.evaluate(text => {
  const sheet = document.getElementById('dsp-sheet');
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === text);
  const stored = window._dspHandle.getState().posts.find(p => p.text === text);
  return {
    sheet: sheet ? sheet.innerText : '',
    badge: el ? ((el.querySelector('.dsp-status') || el.querySelector('button.dsp-status') || {}).textContent || '') : '',
    outcome: stored && stored.outcome,
    status: stored && stored.status,
  };
}, janePaid);
if (janeComplete.sheet || janeComplete.outcome !== 'Paid' || janeComplete.status !== 'done')
  fail('Jane $30 with $90 marks Paid without a missing popup', JSON.stringify(janeComplete));
else ok('Paid on Jane $30 with a real $90 total skips the missing-amount warning');

await page.evaluate(() => {
  window.__store.nextQuestions = [{
    id: 'q1',
    postId: window._dspHandle.getState().posts.find(p => /Pat Ng/.test(p.text)).id,
    prompt: 'The total should be $45.',
    proposedText: 'Pat Ng\n18 River\n2 boxes\n$45',
  }];
});
await page.click('#dsp-count-it');
await page.waitForFunction(() => /Counting/.test((document.getElementById('dsp-sheet') || {}).innerText || '') || /Count It/.test((document.getElementById('dsp-sheet') || {}).innerText || ''));
await page.waitForFunction(() => /\$120\.00/.test((document.getElementById('dsp-sheet') || {}).innerText || ''), { timeout: 8000 });
const tallyCard = await page.$eval('#dsp-sheet', el => el.innerText);
if (!/\$120\.00/.test(tallyCard) || !/Cash/.test(tallyCard) || !/E-transfer/.test(tallyCard) || !/Pickups/.test(tallyCard) || !/Expenses/.test(tallyCard) || !/Boxes/.test(tallyCard) || !/Celine has a question/.test(tallyCard)) fail('count card', tallyCard);
else ok('Count It opens a card with the live total, breakdown, and question button');
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_count_it_mobile.png') });
await page.click('#dsp-celine-q');
await page.waitForSelector('[data-celine-approve]');
await page.click('[data-celine-approve="0"]');
await delay(200);
await page.waitForFunction(() => /\$120\.00/.test((document.getElementById('dsp-sheet') || {}).innerText || ''), { timeout: 8000 });
const approved = await page.evaluate(() => window._dspHandle.getState().posts.find(p => /Pat Ng/.test(p.text)));
if (!approved || !/\$45/.test(approved.text)) fail('approve edit', approved && approved.text);
else ok('Approve edit updates the Dispatch post and recounts');
await page.click('#sheet-close');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.evaluate(async () => {
  const now = new Date().toISOString();
  for (let i = 0; i < 12; i++) {
    const post = { id: 'mapstop' + i, text: 'Sample stop ' + i + '\n2 boxes\n$20', status: 'open', created_at: now, updated_at: now };
    window.__store.settings.push({ key: 'dsp:' + post.id, value: JSON.stringify(post), updated_at: now });
  }
  await window._dspHandle.pull();
});
await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map-stops');
await delay(200);
const scrolled = await page.evaluate(async () => {
  const main = document.querySelector('main');
  main.scrollTop = main.scrollHeight;
  const before = main.scrollTop;
  await window._dspHandle.pull();
  await new Promise(r => setTimeout(r, 200));
  return { before, after: main.scrollTop, height: main.scrollHeight };
});
if (scrolled.before < 40 || Math.abs(scrolled.after - scrolled.before) > 24) fail('map scroll stays put', JSON.stringify(scrolled));
else ok('Map tab stays at the bottom of the stops list after a refresh');
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_map_tab_mobile.png') });

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all approved dispatch ui checks passed');
