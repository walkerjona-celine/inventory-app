/* Browser checks for Count It at the feed footer, next to Past days. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8813;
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

function layoutSnapshot() {
  const tabs = document.getElementById('dsp-tabs-wrap');
  const feed = document.getElementById('dsp-feed');
  const head = document.getElementById('dsp-head');
  const countBtn = document.getElementById('dsp-count-it');
  const pastBtn = document.getElementById('dsp-past-days');
  const row = document.querySelector('.dsp-feed-foot-row');
  const tabsBox = tabs ? tabs.getBoundingClientRect() : null;
  const feedBox = feed ? feed.getBoundingClientRect() : null;
  const countBox = countBtn ? countBtn.getBoundingClientRect() : null;
  const pastBox = pastBtn ? pastBtn.getBoundingClientRect() : null;
  const rowBox = row ? row.getBoundingClientRect() : null;
  return {
    countIt: (countBtn || {}).textContent || '',
    countInFeed: !!(countBtn && feed && feed.contains(countBtn)),
    countInHead: !!(countBtn && head && head.contains(countBtn)),
    pinnedGap: tabsBox && feedBox ? Math.round(feedBox.top - tabsBox.bottom) : 99,
    headHidden: !head || head.hidden || head.getBoundingClientRect().height < 2,
    countH: countBox ? Math.round(countBox.height) : 0,
    pastH: pastBox ? Math.round(pastBox.height) : 0,
    sameRow: !!(countBox && pastBox && Math.abs(countBox.top - pastBox.top) <= 4),
    pastLeft: !!(countBox && pastBox && pastBox.right <= countBox.left + 1),
    countRight: !!(countBox && rowBox && countBox.right >= rowBox.right - 4),
    pastOpen: !!document.getElementById('dsp-past-list'),
    emptyActive: /Nothing active right now/.test((document.getElementById('dsp-feed') || {}).innerText || ''),
  };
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
await page.waitForSelector('#dsp-count-it');

const empty = await page.evaluate(layoutSnapshot);
if (empty.countIt.trim() !== 'Count It' || !empty.countInFeed || empty.countInHead || empty.pinnedGap > 8 || !empty.headHidden || empty.countH < 36 || !empty.emptyActive) {
  fail('empty feed Count It', JSON.stringify(empty));
} else ok('an empty feed keeps Count It reachable at the bottom with no pinned strip');
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_count_it_empty_feed_mobile.png') });

await page.evaluate(() => {
  const L = DspLogic;
  const st = window._dspHandle.getState();
  const zone = st.timeZone || 'America/Regina';
  const today = L.zoneParts(new Date(), zone).iso;
  const yday = L.addDays(today, -1);
  const stamp = L.zonedIso(today + 'T15:10', zone);
  const ystamp = L.zonedIso(yday + 'T16:20', zone);
  const posts = [
    { id: 'open-today', text: 'Alex Park\n2 boxes\n$20', status: 'open', created_at: stamp, updated_at: stamp, by: 'Lee' },
    { id: 'done-yday', text: 'Riley Cho\n1 box\n$12', status: 'done', outcome: 'Paid', created_at: ystamp, updated_at: ystamp, completed_at: ystamp, by: 'Lee', done_via: 'tap' },
  ];
  posts.forEach(post => {
    st.posts.push(post);
    window.__store.settings.push({ key: 'dsp:' + post.id, value: JSON.stringify(post), updated_at: post.updated_at });
  });
  window._dspHandle.softRender();
});
await delay(40);
await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  if (feed) feed.scrollTop = feed.scrollHeight;
});
const withActive = await page.evaluate(layoutSnapshot);
if (withActive.countIt.trim() !== 'Count It' || !withActive.countInFeed || !withActive.sameRow || !withActive.pastLeft || !withActive.countRight || withActive.countH < 36 || withActive.pastH < 36 || withActive.pastOpen) {
  fail('active feed Count It row', JSON.stringify(withActive));
} else ok('with active posts, Past days sits left and Count It sits right on the same footer row');
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_count_it_past_days_row_mobile.png') });

await page.click('#dsp-past-days');
await delay(40);
await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  if (feed) feed.scrollTop = feed.scrollHeight;
});
const pastOpen = await page.evaluate(layoutSnapshot);
if (!pastOpen.pastOpen || pastOpen.countIt.trim() !== 'Count It' || !pastOpen.sameRow || !pastOpen.pastLeft || !pastOpen.countInFeed) {
  fail('past days open Count It', JSON.stringify(pastOpen));
} else ok('opening Past days keeps Count It on the same footer row');
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_count_it_past_days_open_mobile.png') });

await page.click('#dsp-count-it');
await page.waitForFunction(() => /Counting/.test((document.getElementById('dsp-sheet') || {}).innerText || '') || /Count It/.test((document.getElementById('dsp-sheet') || {}).innerText || ''));
await page.waitForFunction(() => /\$120\.00/.test((document.getElementById('dsp-sheet') || {}).innerText || ''), { timeout: 8000 });
const tallyCard = await page.$eval('#dsp-sheet', el => el.innerText);
if (!/\$120\.00/.test(tallyCard) || !/Cash/.test(tallyCard)) fail('count card from footer', tallyCard);
else ok('footer Count It opens the same Count It card');
await page.click('#sheet-close');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.evaluate(() => {
  const L = DspLogic;
  const st = window._dspHandle.getState();
  const zone = st.timeZone || 'America/Regina';
  const today = L.zoneParts(new Date(), zone).iso;
  const tomorrow = L.addDays(today, 1);
  const stamp = L.zonedIso(today + 'T10:23', zone);
  const plain = Object.assign(L.blankPost('Riley Chen\n12 Example Street\n2 boxes\n$40'), {
    id: 'future-plain-preview',
    text: 'Riley Chen\n12 Example Street\n2 boxes\n$40',
    status: 'scheduled',
    scheduled_for: tomorrow,
    schedule_manual: true,
    created_at: stamp,
    updated_at: stamp,
    by: 'Lee',
  });
  const post = Object.assign(L.blankPost('Jordan Hale\n40 River Road\nAt 11 am'), {
    id: 'future-timed-preview',
    text: 'Jordan Hale\n40 River Road\nAt 11 am',
    status: 'scheduled',
    scheduled_for: tomorrow,
    schedule_manual: true,
    meet_time: '11:00',
    meet_time_manual: true,
    created_at: stamp,
    updated_at: stamp,
    by: 'Lee',
  });
  st.posts.push(plain);
  st.posts.push(post);
  window.__store.settings.push({ key: 'dsp:' + plain.id, value: JSON.stringify(plain), updated_at: stamp });
  window.__store.settings.push({ key: 'dsp:' + post.id, value: JSON.stringify(post), updated_at: stamp });
  if (window.applyNight) window.applyNight(true);
  window._dspHandle.softRender();
});
await delay(60);
const preview = await page.evaluate(() => {
  function cardLook(needle) {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '').indexOf(needle) >= 0);
    if (!el) return null;
    const statusBtn = el.querySelector('button.dsp-status');
    const statusBox = statusBtn ? statusBtn.getBoundingClientRect() : null;
    const statusStyle = statusBtn ? getComputedStyle(statusBtn) : null;
    const style = getComputedStyle(el);
    return {
      tone: el.getAttribute('data-tone') || '',
      yellow: el.classList.contains('tone-yellow'),
      timed: el.classList.contains('meet-time'),
      scheduled: el.classList.contains('scheduled'),
      banner: el.querySelector('.dsp-meet-banner') ? el.querySelector('.dsp-meet-banner').textContent.trim() : '',
      bg: style.backgroundColor,
      border: style.borderTopColor,
      statusWidth: statusBox ? Math.round(statusBox.width) : 0,
      statusHeight: statusBox ? Math.round(statusBox.height) : 0,
      statusBg: statusStyle ? statusStyle.backgroundColor : '',
      statusColor: statusStyle ? statusStyle.color : '',
      statusBorder: statusStyle ? statusStyle.borderTopColor : '',
    };
  }
  return {
    plain: cardLook('Riley Chen'),
    timed: cardLook('Jordan Hale'),
    countInFeed: !!(document.getElementById('dsp-count-it') && document.getElementById('dsp-feed').contains(document.getElementById('dsp-count-it'))),
  };
});
const timedPreview = preview.timed || {};
const plainPreview = preview.plain || {};
const sameStatus = preview.plain && preview.timed
  && Math.abs(plainPreview.statusWidth - timedPreview.statusWidth) <= 1
  && Math.abs(plainPreview.statusHeight - timedPreview.statusHeight) <= 1
  && plainPreview.statusBg === timedPreview.statusBg
  && plainPreview.statusColor === timedPreview.statusColor
  && plainPreview.statusBorder === timedPreview.statusBorder
  && plainPreview.bg === timedPreview.bg
  && plainPreview.border === timedPreview.border;
if (timedPreview.tone || timedPreview.yellow || timedPreview.timed || timedPreview.banner || !timedPreview.scheduled || !preview.countInFeed || !sameStatus) fail('night preview future timed card', JSON.stringify(preview));
else ok('night preview keeps a future-day timed post on the plain Future look, including Status button size, and Count It in the feed');
await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  if (feed) feed.scrollTop = 0;
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_future_timed_count_it_night_mobile.png') });

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all Count It layout checks passed');
