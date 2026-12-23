/* Browser checks for the fresh Dispatch day: today Done only, yesterday Active stays, date rollover. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8812;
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

const seeded = await page.evaluate(() => {
  const L = DspLogic;
  const st = window._dspHandle.getState();
  const zone = st.timeZone || 'America/Regina';
  const today = L.zoneParts(new Date(), zone).iso;
  const yday = L.addDays(today, -1);
  const todayIsoStamp = L.zonedIso(today + 'T15:10', zone);
  const ydayStamp = L.zonedIso(yday + 'T16:20', zone);
  const posts = [
    { id: 'done-today', text: 'Pat Ng\n2 boxes\n$40', status: 'done', outcome: 'Paid', created_at: todayIsoStamp, updated_at: todayIsoStamp, completed_at: todayIsoStamp, by: 'Lee', done_via: 'tap' },
    { id: 'done-yday', text: 'Riley Cho\n1 box\n$20', status: 'done', outcome: 'Paid', created_at: ydayStamp, updated_at: ydayStamp, completed_at: ydayStamp, by: 'Lee', done_via: 'tap' },
    { id: 'open-yday', text: 'Sam Lee\n2 boxes\n$30', status: 'open', created_at: ydayStamp, updated_at: ydayStamp, by: 'Lee' },
    { id: 'carry-today', text: 'Mina Cole\n1 box\n$15', status: 'done', outcome: 'Paid', created_at: ydayStamp, updated_at: todayIsoStamp, completed_at: todayIsoStamp, by: 'Lee', done_via: 'tap' },
  ];
  posts.forEach(post => {
    st.posts.push(post);
    window.__store.settings.push({ key: 'dsp:' + post.id, value: JSON.stringify(post), updated_at: post.updated_at });
  });
  window._dspHandle.softRender();
  const feedText = document.getElementById('dsp-feed').innerText;
  const doneHead = document.getElementById('dsp-done');
  return {
    today,
    doneCount: doneHead ? ((doneHead.querySelector('.dsp-count') || {}).textContent || '') : '',
    todayDone: /Pat Ng/.test(feedText) && /Mina Cole/.test(feedText),
    yesterdayDoneHidden: !/Riley Cho/.test(feedText),
    yesterdayOpen: /Sam Lee/.test(feedText),
    pastClosed: !document.getElementById('dsp-past-list'),
    pastBtn: !!(document.getElementById('dsp-past-days')),
    stored: window._dspHandle.getState().posts.some(p => p.id === 'done-yday'),
  };
});
if (seeded.doneCount !== '2' || !seeded.todayDone) fail('today Done section', JSON.stringify(seeded));
else ok('today Done shows only posts completed today, including a carry-over finished today');
if (!seeded.yesterdayDoneHidden || !seeded.pastClosed || !seeded.pastBtn || !seeded.stored) fail('yesterday Done hidden', JSON.stringify(seeded));
else ok('yesterday completed posts stay stored and off today\'s feed until Past days is opened');
if (!seeded.yesterdayOpen) fail('yesterday Active stays', JSON.stringify(seeded));
else ok('an open post from yesterday stays in Active');

await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_fresh_day_done_mobile.png') });

await page.click('#dsp-past-days');
await delay(40);
const pastOpen = await page.evaluate(() => ({
  open: !!document.getElementById('dsp-past-list'),
  yesterday: /Riley Cho/.test((document.getElementById('dsp-past-list') || {}).innerText || ''),
  locked: !!(document.querySelector('#dsp-past-list .dsp-badge.locked')),
}));
if (!pastOpen.open || !pastOpen.yesterday || !pastOpen.locked) fail('past days open', JSON.stringify(pastOpen));
else ok('Past days opens older completed posts without deleting them');

const rolled = await page.evaluate(() => {
  const L = DspLogic;
  const st = window._dspHandle.getState();
  const zone = st.timeZone || 'America/Regina';
  const today = L.zoneParts(new Date(), zone).iso;
  const tomorrow = L.addDays(today, 1);
  window.__dspNow = L.zonedIso(tomorrow + 'T09:00', zone);
  window._dspHandle.tick();
  window._dspHandle.softRender();
  const feedText = document.getElementById('dsp-feed').innerText;
  const doneHead = document.getElementById('dsp-done');
  return {
    doneHead: !!(doneHead && doneHead.querySelector('.dsp-count')),
    todayDoneGone: !/Pat Ng/.test(feedText) && !/Mina Cole/.test(feedText),
    yesterdayOpen: /Sam Lee/.test(feedText),
    pastClosed: !document.getElementById('dsp-past-list'),
    stored: window._dspHandle.getState().posts.filter(p => p.status === 'done').length,
  };
});
if (rolled.doneHead || !rolled.todayDoneGone || !rolled.yesterdayOpen || !rolled.pastClosed || rolled.stored < 3) fail('date rollover', JSON.stringify(rolled));
else ok('when the local date changes, yesterday\'s Done leaves the feed and Active stays');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all fresh day ui checks passed');
