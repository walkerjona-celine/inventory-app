/* Browser checks for Dispatch phase 1. Serves the repo and drives the harness. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8765;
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
  const state = { mode: 'saskatoon' };
  window.__gps = state;
  const points = {
    saskatoon: { latitude: 52.1332, longitude: -106.6700 },
    calgary: { latitude: 51.0447, longitude: -114.0719 },
    winnipeg: { latitude: 49.8954, longitude: -97.1384 },
  };
  const fire = (ok, err) => {
    if (state.mode === 'deny') { if (err) err({ code: 1 }); return; }
    ok({ coords: points[state.mode] });
  };
  navigator.geolocation.getCurrentPosition = fire;
  navigator.geolocation.watchPosition = (ok, err) => {
    fire(ok, err);
    return setInterval(() => fire(ok, err), 250);
  };
  navigator.geolocation.clearWatch = id => clearInterval(id);
});
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch') && [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Inventory'));

const home = await page.$$eval('button.big', els => els.map(b => b.textContent.trim()));
if (home[0] !== 'Dispatch') fail('dispatch is the first home button', home.join(' | '));
else ok('dispatch is on the home screen');
for (const label of ['Inventory', 'Box Count Tiers', 'Retail Night End', 'Paid to Main', 'Wholesale Accounts', 'Retail Accounts', 'Access']) {
  if (!home.includes(label)) fail('full login shows ' + label, home.join(' | '));
}
if (failed === 0) ok('full login keeps every Depot section');

await page.click('button[data-h="#/inventory"]');
await page.waitForFunction(() => document.body.innerText.includes('New Count') && document.body.innerText.includes('Current Box Count'));
ok('inventory menu still opens');
await page.click('#homeBtn');
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));

await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-clock');
const composerFit = await page.evaluate(() => {
  const labels = [...document.querySelectorAll('#dsp-compose-flags .chip, .dsp-compose-flags .chip')].map(el => el.textContent.trim());
  const chips = [...document.querySelectorAll('.dsp-compose-flags .chip')].map(el => {
    const r = el.getBoundingClientRect();
    return { text: el.textContent.trim(), top: Math.round(r.top), height: Math.round(r.height), width: Math.round(r.width), scroll: el.scrollWidth, client: el.clientWidth };
  });
  const post = document.querySelector('.dsp-post').getBoundingClientRect();
  return { labels, chips, postH: Math.round(post.height), wrap: chips.length ? Math.max(...chips.map(c => c.top)) - Math.min(...chips.map(c => c.top)) : 99 };
});
if (composerFit.labels.join('|') !== 'New Customer|Future Post|Paste') fail('composer labels', composerFit.labels.join('|'));
else ok('composer says New Customer and Future Post');
if (composerFit.wrap > 4 || composerFit.chips.some(c => c.height < 48 || c.scroll > c.client + 1) || composerFit.postH < 48) fail('composer fit at 375px', JSON.stringify(composerFit));
else ok('composer controls stay on one row at 375px');
const composeBefore = await page.$eval('.dsp-compose', el => el.getBoundingClientRect().height);
await page.click('#dsp-park');
await page.waitForSelector('#dsp-sheet #sheet-close');
const parkSheet = await page.evaluate(() => ({
  compose: document.querySelector('.dsp-compose').getBoundingClientRect().height,
  close: !!document.getElementById('sheet-close'),
  boxInCompose: !!document.querySelector('#dsp-compose #dsp-parkbox'),
  view: window.innerHeight,
}));
if (parkSheet.boxInCompose || !parkSheet.close || parkSheet.compose > composeBefore + 8 || parkSheet.compose > parkSheet.view * 0.55) fail('park sheet keeps the composer compact', JSON.stringify({ composeBefore, parkSheet }));
else ok('park opens a sheet and the composer stays compact');
await page.click('#sheet-close');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
ok('park sheet closes from the top button');
await delay(1100);
const clock = await page.$eval('#dsp-clock', el => el.textContent.replace(/\s+/g, ' ').trim());
const expected = await page.evaluate(() => DspLogic.clockLabel(DspLogic.zoneParts(new Date(), 'America/Regina')));
const clockCore = s => s.replace(/:\d\d /, ':SS ');
const zone = await page.$eval('#dsp-clock', el => el.title);
if (clockCore(clock) !== clockCore(expected) || !/ CST$/.test(clock) || zone !== 'America/Regina') fail('Regina clock', clock + ' vs ' + expected + ' ' + zone);
else ok('live Regina CST clock');

await page.evaluate(() => { window.__gps.mode = 'calgary'; });
await page.waitForFunction(() => document.getElementById('dsp-clock') && document.getElementById('dsp-clock').title === 'America/Edmonton');
const calgaryLabel = await page.$eval('#dsp-clock', el => el.textContent);
const calgaryExpected = await page.evaluate(() => DspLogic.zoneParts(new Date(), 'America/Edmonton').zoneLabel);
if (!calgaryLabel.includes(calgaryExpected)) fail('Calgary clock uses Edmonton', calgaryLabel + ' ' + calgaryExpected);
else ok('Calgary GPS resolves America/Edmonton');

await page.evaluate(() => { window.__gps.mode = 'winnipeg'; });
await page.waitForFunction(() => document.getElementById('dsp-clock') && document.getElementById('dsp-clock').title === 'America/Winnipeg');
ok('Winnipeg GPS resolves America/Winnipeg');

await page.evaluate(() => { window.__gps.mode = 'deny'; });
const fallbackZone = await page.evaluate(() => DspLogic.resolveZone({ intlZone: Intl.DateTimeFormat().resolvedOptions().timeZone }));
await page.waitForFunction(z => document.getElementById('dsp-clock') && document.getElementById('dsp-clock').title === z, {}, fallbackZone);
ok('GPS denied falls back without a stored fix');
const leaked = await page.evaluate(() => {
  const blob = JSON.stringify(localStorage) + JSON.stringify(window.__store.settings);
  return /52\.1332|51\.0447|49\.8954|-106\.67|-114\.07|-97\.1384|latitude|longitude/.test(blob);
});
if (leaked) fail('coordinates were stored');
else ok('GPS coordinates stay out of storage');
await page.evaluate(() => { window.__gps.mode = 'saskatoon'; });
await page.waitForFunction(() => document.getElementById('dsp-clock') && document.getElementById('dsp-clock').title === 'America/Regina');

async function post(text, opts = {}) {
  if (opts.park) {
    await page.click('#dsp-park');
    await page.waitForSelector('#dsp-sheet #dsp-parkbox button');
    const buttons = await page.$$('#dsp-sheet #dsp-parkbox button[data-park]');
    await buttons[0].click();
    await page.waitForSelector('#dsp-park-chip-btn');
  }
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(50);
}
async function bands() {
  return page.$$eval('#dsp-feed [data-id]', els => els.map(el => ({ id: el.dataset.id, band: el.dataset.band, text: el.querySelector('.dsp-text') ? el.querySelector('.dsp-text').textContent : '' })));
}

await page.focus('#dsp-text');
await page.keyboard.type('hold vanish check');
await delay(4500);
await page.click('#dsp-post');
await delay(800);
const heldVisible = await page.evaluate(() => [...document.querySelectorAll('.dsp-text')].some(el => el.textContent === 'hold vanish check'));
if (!heldVisible) fail('post stayed visible after a paused poll');
else ok('a post stays on screen after typing through a poll');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'hold vanish check');
  if (el) el.querySelector('button[data-act="delivered"]').click();
});
await delay(50);
await page.$eval('#dsp-text', el => { el.value = ''; });

await post('plain one');
await post('new customer two');
await post('asap Sam');
let rows = await bands();
const active = rows.filter(r => r.band === 'active').map(r => r.text);
if (active.join('|') !== 'asap Sam|new customer two|plain one') fail('priority order', active.join('|'));
else ok('open posts sort by time, then new customer, then plain');
const rushGone = await page.evaluate(() => ({
  composer: !!document.getElementById('dsp-rush'),
  buttons: [...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Rush'),
  badges: [...document.querySelectorAll('.dsp-badge')].some(b => /rush/i.test(b.textContent)),
}));
if (rushGone.composer || rushGone.buttons || rushGone.badges) fail('rush control still present', JSON.stringify(rushGone));
else ok('rush button, toggle, and badge are gone');

const before = await page.$eval('#dsp-feed', el => el.dataset.ids);
await page.focus('#dsp-text');
await page.keyboard.type('still typing');
await page.evaluate(() => {
  const st = window._dspHandle.getState();
  const plain = st.posts.find(p => p.text === 'plain one');
  plain.first_time = true;
  window._dspHandle.softRender();
});
const during = await page.$eval('#dsp-feed', el => el.dataset.ids);
const typed = await page.$eval('#dsp-text', el => el.value);
if (during !== before) fail('sort paused while typing', before + ' -> ' + during);
else ok('sort pauses while typing');
if (typed !== 'still typing') fail('composer kept the typed text', typed);
else ok('composer stays put while sorting is paused');
await page.$eval('#dsp-text', el => el.blur());
await delay(700);
const after = await bands();
const activeAfter = after.filter(r => r.band === 'active').map(r => r.text);
if (activeAfter[0] !== 'asap Sam') fail('sort resumes after typing', activeAfter.join('|'));
else ok('sort resumes after typing');

await page.$eval('#dsp-text', el => { el.value = ''; });
await post('circle me');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'circle me');
  el.querySelector('button[data-act="circle"]').click();
});
await delay(50);
const circled = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'circle me');
  return el ? { band: el.dataset.band, banner: (el.querySelector('.dsp-banner-line') || {}).textContent || '' } : null;
});
if (!circled || circled.band !== 'circle' || !/No answer/.test(circled.banner)) fail('no answer sets the stop aside', JSON.stringify(circled));
else ok('no answer marks the stop and timestamps it');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'circle me');
  el.querySelector('button[data-act="resume"]').click();
});
await delay(50);
const resumed = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'circle me');
  return el && el.dataset.band;
});
if (resumed !== 'active') fail('resume puts the stop back', resumed);
else ok('resume returns the stop');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'circle me');
  el.querySelector('button[data-act="delivered"]').click();
});
await delay(50);
const delivered = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'circle me');
  return el && el.dataset.band;
});
if (delivered !== 'done') fail('delivered moves the post to the top band', delivered);
else ok('delivered one tap');

await post('Delivered Sam $200 cash');
await post('gas $20');
await post('Received $50 e-transfer');
const pocket = await page.$eval('#dsp-pocket', el => el.innerText.replace(/\s+/g, ' '));
if (!/Pocket\s*\$180\.00/.test(pocket) || !/E-transfer\s*\$50\.00/.test(pocket) || !/expenses\s*\$20\.00/.test(pocket)) fail('pocket tally', pocket);
else ok('pocket cash minus expenses, e-transfer separate');

await post('2 boxes for Sam tomorrow');
const parked = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /tomorrow/i.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  return el ? { band: el.dataset.band, banner: (el.querySelector('.dsp-banner-line') || {}).textContent || '' } : null;
});
if (!parked || parked.band !== 'scheduled' || !/Tomorrow/.test(parked.banner) || !/Future Post/.test(parked.banner)) fail('tomorrow parks out of the queue', JSON.stringify(parked));
else ok('tomorrow becomes a Future Post');

await post('asdf qqq ???');
const garbage = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.querySelector('.dsp-text') || {}).textContent === 'asdf qqq ???');
  return el && el.dataset.band;
});
if (garbage !== 'active') fail('unrecognized text still posts', garbage);
else ok('unrecognized shorthand still posts');

const ids = await page.$eval('#dsp-feed', el => el.dataset.ids);
const order = await page.evaluate(list => {
  const posts = window._dspHandle.getState().posts;
  const byId = Object.fromEntries(posts.map(p => [p.id, p]));
  return list.split(',').filter(Boolean).map(id => byId[id] && byId[id].status);
}, ids);
const firstOpen = order.findIndex(s => s === 'open' || s === 'progress');
const lastDone = order.lastIndexOf('done');
if (lastDone >= 0 && firstOpen >= 0 && lastDone > firstOpen) fail('done posts are above open posts', order.join(','));
else ok('finished posts stay above open posts');

const heights = await page.$$eval('.dsp-post, .dsp-actions button', els => els.map(el => el.getBoundingClientRect().height));
if (heights.some(h => h < 48)) fail('thumb targets', heights.join(','));
else ok('thumb targets are at least 48px');

const dispatchThemeGone = await page.evaluate(() => !document.getElementById('dsp-night'));
if (!dispatchThemeGone) fail('theme toggle still in Dispatch header');
else ok('Dispatch header no longer holds the theme toggle');
await page.click('#homeBtn');
await page.waitForSelector('#home-night');
const themeBefore = await page.evaluate(() => {
  const btn = document.getElementById('home-night');
  const out = document.getElementById('out');
  const foot = document.getElementById('home-foot');
  const body = getComputedStyle(document.body);
  const br = btn.getBoundingClientRect();
  const or = out.getBoundingClientRect();
  return {
    label: btn.textContent.trim(),
    aria: btn.getAttribute('aria-label'),
    stored: localStorage.getItem('depot.night'),
    night: document.body.classList.contains('night'),
    bg: body.backgroundColor,
    color: body.color,
    opposite: Math.abs(br.top - or.top) < 8 && br.left < or.left,
    foot: !!foot,
  };
});
if (themeBefore.label !== 'Dark' || /[☀🌙]/.test(themeBefore.label) || themeBefore.aria !== 'Switch to dark mode' || themeBefore.night || !themeBefore.opposite) fail('light mode theme button', JSON.stringify(themeBefore));
else ok('light mode shows a plain Dark button opposite Sign Out');
await page.click('#home-night');
const night = await page.evaluate(() => {
  const body = getComputedStyle(document.body);
  const btn = document.getElementById('home-night');
  return {
    on: document.body.classList.contains('night'),
    bg: body.backgroundColor,
    color: body.color,
    label: btn.textContent.trim(),
    aria: btn.getAttribute('aria-label'),
    stored: localStorage.getItem('depot.night'),
  };
});
if (!night.on || night.bg !== 'rgb(18, 20, 23)' || night.color !== 'rgb(236, 239, 244)') fail('tapping Dark switches to the dark screen', JSON.stringify(night));
else ok('tapping Dark switches to Charcoal Steel');
if (night.label !== 'Light' || /[☀🌙]/.test(night.label) || night.aria !== 'Switch to light mode' || night.stored !== '1') fail('dark mode theme button', JSON.stringify(night));
else ok('dark mode shows a plain Light button and keeps depot.night');
await page.click('#home-night');
const themeAfter = await page.evaluate(() => {
  const body = getComputedStyle(document.body);
  return {
    label: document.getElementById('home-night').textContent.trim(),
    stored: localStorage.getItem('depot.night'),
    night: document.body.classList.contains('night'),
    bg: body.backgroundColor,
    color: body.color,
  };
});
if (themeAfter.label !== 'Dark' || themeAfter.stored !== '0' || themeAfter.night || themeAfter.bg === 'rgb(18, 20, 23)') fail('tapping Light switches to the light screen', JSON.stringify(themeAfter));
else ok('tapping Light switches to the light screen and keeps depot.night');
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-clock');

await page.click('#homeBtn');
await page.waitForSelector('button[data-h="#/access"]');
await page.click('button[data-h="#/access"]');
await page.waitForFunction(() => document.body.innerText.includes('Full / Admin sees all of Depot'));
await page.evaluate(() => {
  const card = [...document.querySelectorAll('.access-card')].find(el => /Habeeb/.test(el.textContent));
  card.querySelector('[data-role="driver"]').click();
  card.querySelector('[data-save-email]').click();
});
await page.waitForFunction(() => document.getElementById('toast') && /Access saved/.test(document.getElementById('toast').textContent));
ok('admin can set a driver role');

await page.click('#homeBtn');
await page.waitForSelector('#out');
await page.click('#out');
await page.waitForFunction(() => document.body.innerText.includes('Sign in'));
const names = await page.$$eval('.chip[data-i]', els => els.map(el => el.textContent.trim()));
if (names[0] !== 'Lee' || names[1] !== 'Habeeb') fail('existing sign-in names', names.join(','));
else ok('Lee and Habeeb stay on the sign-in screen');
await page.click('.chip[data-i="1"]');
await page.type('#pw', 'test');
await page.click('#go');
await page.waitForFunction(() => document.getElementById('who') && /Habeeb/.test(document.getElementById('who').textContent));
const driverHome = await page.$$eval('button', els => els.map(b => b.textContent.trim()));
for (const blocked of ['Inventory', 'Box Count Tiers', 'Retail Night End', 'Paid to Main', 'Wholesale Accounts', 'Retail Accounts', 'Access']) {
  if (driverHome.includes(blocked)) fail('driver must not see ' + blocked, driverHome.join(' | '));
}
if (!driverHome.includes('Dispatch') || !driverHome.includes('Change Password') || !driverHome.includes('Sign Out')) fail('driver home is incomplete', driverHome.join(' | '));
else ok('driver sees only Dispatch');

await page.evaluate(() => { location.hash = '#/inventory'; });
await delay(400);
const afterBlock = await page.evaluate(() => ({
  text: document.body.innerText,
  hash: location.hash,
}));
if (afterBlock.hash !== '#/' || /New Count/.test(afterBlock.text) || !/Dispatch/.test(afterBlock.text)) fail('blocked route returns home', afterBlock.hash + ' ' + afterBlock.text.slice(0, 180));
else ok('a driver cannot open Inventory from the address bar');

await page.evaluate(() => { location.hash = '#/accounts/wholesale'; });
await delay(300);
const accountsBlocked = await page.evaluate(() => location.hash === '#/' && !/Wholesale/.test(document.body.innerText));
if (!accountsBlocked) fail('driver cannot open accounts');
else ok('a driver cannot open accounts');

await page.setViewport({ width: 390, height: 700, isMobile: true, hasTouch: true });
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('.dsp-post');
const box = await page.$eval('.dsp-post', el => {
  const r = el.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, width: r.width, height: r.height };
});
const view = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight }));
if (box.bottom > view.h + 2 || box.height < 48 || box.width < 200) fail('post button sits in the thumb zone', JSON.stringify({ box, view }));
else ok('post button stays on screen at phone width');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all ui checks passed');
