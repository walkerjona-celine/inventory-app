/* Browser checks for Blue / Yellow / Red priority cards, Status colors, meet time edit, and countdown banners. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8799;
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

async function hhmmFromNow(page, offsetMin) {
  return page.evaluate(offset => {
    const zone = window._dspHandle.getState().timeZone || 'America/Regina';
    const parts = DspLogic.zoneParts(new Date(), zone);
    let total = parts.hour * 60 + parts.minute + offset;
    total = ((total % 1440) + 1440) % 1440;
    return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
  }, offsetMin);
}

function rgb(value) {
  const m = String(value || '').match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function near(actual, expected, slack) {
  const a = rgb(actual);
  if (!a) return false;
  return a.every((n, i) => Math.abs(n - expected[i]) <= (slack == null ? 8 : slack));
}
function isGreen(value) {
  const a = rgb(value);
  if (!a) return false;
  return a[1] > a[0] + 20 && a[1] > a[2] + 10;
}
function isOrange(value) {
  const a = rgb(value);
  if (!a) return false;
  return a[0] > 180 && a[1] > 80 && a[1] < 170 && a[2] < 80;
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
  const frozen = Date.parse('2026-12-23T20:00:00.000Z');
  const RealDate = Date;
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(frozen);
      else super(...args);
    }
    static now() { return frozen; }
  }
  window.Date = FakeDate;
});
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
try { fs.mkdirSync(ARTIFACTS, { recursive: true }); } catch (e) { /* artifacts folder may already exist */ }
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
const homeChrome = await page.evaluate(() => {
  const header = getComputedStyle(document.querySelector('header'));
  const tiles = [...document.querySelectorAll('button.big:not(.alt)')].map(tile => ({
    label: tile.textContent.trim(),
    bg: getComputedStyle(tile).backgroundColor,
    color: getComputedStyle(tile).color,
  }));
  return {
    headerBg: header.backgroundColor,
    headerColor: header.color,
    tiles,
    charcoal: tiles.filter(t => t.bg === 'rgb(31, 36, 44)' || t.bg === 'rgb(39, 44, 53)'),
  };
});
if (homeChrome.headerBg !== 'rgb(37, 99, 235)' || homeChrome.headerColor !== 'rgb(255, 255, 255)'
  || !homeChrome.tiles.length || homeChrome.tiles.some(t => t.bg !== 'rgb(37, 99, 235)' || t.color !== 'rgb(255, 255, 255)')
  || homeChrome.charcoal.length) {
  fail('light home blue chrome', JSON.stringify(homeChrome));
} else ok('light Home uses #2563eb header and every primary Home button with white text');
await page.screenshot({ path: path.join(ARTIFACTS, 'home_blue_light_mobile.png') });
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');

await page.evaluate(() => {
  const meet = DspContacts.coerceMeet({ id: 'sample-cafe', name: 'Sample Cafe', aliases: ['Sample Spot'], address: '100 Example Ave' });
  window._dspHandle.getState().meets.push(meet);
  window.__store.settings.push({ key: 'dsp:meet:' + meet.id, value: JSON.stringify(meet), updated_at: new Date().toISOString() });
});

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}

function cardInfo(match) {
  return page.evaluate(needle => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '').indexOf(needle) >= 0);
    if (!el) return null;
    const badge = el.querySelector('.dsp-badge.meet');
    const banner = el.querySelector('.dsp-meet-banner');
    const style = getComputedStyle(el);
    const bannerStyle = banner ? getComputedStyle(banner) : null;
    const statusBtn = el.querySelector('button.dsp-status');
    const statusStyle = statusBtn ? getComputedStyle(statusBtn) : null;
    const statusBox = statusBtn ? statusBtn.getBoundingClientRect() : null;
    const moreBtn = el.querySelector('button[data-act="more"]');
    const moreBox = moreBtn ? moreBtn.getBoundingClientRect() : null;
    return {
      meet: el.classList.contains('meet-spot'),
      timed: el.classList.contains('meet-time'),
      urgent: el.classList.contains('meet-urgent'),
      scheduled: el.classList.contains('scheduled'),
      band: el.getAttribute('data-band') || '',
      futureBadge: (el.querySelector('.dsp-badge.future') || {}).textContent || '',
      tone: el.getAttribute('data-tone') || '',
      yellow: el.classList.contains('tone-yellow'),
      blue: el.classList.contains('tone-blue') || (el.classList.contains('meet-spot') && !el.classList.contains('tone-yellow') && !el.classList.contains('tone-red')),
      red: el.classList.contains('tone-red'),
      badge: badge ? badge.textContent.trim() : '',
      banner: banner ? banner.textContent.trim() : '',
      borderWidth: parseFloat(style.borderTopWidth) || 0,
      statusWidth: statusBox ? Math.round(statusBox.width) : 0,
      statusHeight: statusBox ? Math.round(statusBox.height) : 0,
      statusBorder: statusStyle ? statusStyle.borderTopColor : '',
      statusBorderWidth: statusStyle ? parseFloat(statusStyle.borderTopWidth) || 0 : 0,
      moreWidth: moreBox ? Math.round(moreBox.width) : 0,
      moreHeight: moreBox ? Math.round(moreBox.height) : 0,
      bannerUrgent: !!(banner && banner.classList.contains('urgent')),
      bannerBg: bannerStyle ? bannerStyle.backgroundColor : '',
      bannerColor: bannerStyle ? bannerStyle.color : '',
      bannerWidth: banner ? banner.getBoundingClientRect().width : 0,
      cardWidth: el.getBoundingClientRect().width,
      bg: style.backgroundColor,
      border: style.borderTopColor,
      stripe: style.borderLeftColor,
      stripeWidth: parseFloat(style.borderLeftWidth) || 0,
      text: getComputedStyle(el.querySelector('.dsp-text') || el).color,
      meta: getComputedStyle(el.querySelector('.dsp-meta') || el).color,
      done: el.classList.contains('done'),
      doneBadge: (el.querySelector('.dsp-badge.done') || {}).textContent || '',
      doneBadgeBg: el.querySelector('.dsp-badge.done') ? getComputedStyle(el.querySelector('.dsp-badge.done')).backgroundColor : '',
      doneBadgeColor: el.querySelector('.dsp-badge.done') ? getComputedStyle(el.querySelector('.dsp-badge.done')).color : '',
      status: (statusBtn || {}).textContent || '',
      statusColor: statusBtn ? getComputedStyle(statusBtn).color : '',
      statusBg: statusBtn ? getComputedStyle(statusBtn).backgroundColor : '',
      more: !!(el.querySelector('button[data-act="more"]')),
      moreColor: el.querySelector('button[data-act="more"]') ? getComputedStyle(el.querySelector('button[data-act="more"]')).color : '',
      moreBg: el.querySelector('button[data-act="more"]') ? getComputedStyle(el.querySelector('button[data-act="more"]')).backgroundColor : '',
      link: el.querySelector('.dsp-addr-link, .dsp-cust-link, .dsp-tel') ? getComputedStyle(el.querySelector('.dsp-addr-link, .dsp-cust-link, .dsp-tel')).color : '',
    };
  }, match);
}

function blueCard(info) {
  return !!(info && info.meet && !info.urgent && info.tone === 'blue' && info.stripeWidth >= 6
    && near(info.bg, [219, 234, 254]) && near(info.border, [96, 165, 250])
    && near(info.stripe, [37, 99, 235])
    && info.banner && !info.bannerUrgent && near(info.bannerBg, [37, 99, 235])
    && near(info.bannerColor, [255, 255, 255])
    && info.bannerWidth >= info.cardWidth - 24
    && near(info.statusBg, [37, 99, 235]) && near(info.statusColor, [255, 255, 255])
    && !isGreen(info.statusBg) && !isOrange(info.bg) && !isOrange(info.bannerBg));
}
function timedBlueCard(info) {
  return !!(info && info.timed && !info.meet && !info.urgent && info.tone === 'blue' && info.stripeWidth >= 6
    && near(info.bg, [219, 234, 254]) && near(info.border, [96, 165, 250])
    && near(info.stripe, [37, 99, 235])
    && info.banner && !info.bannerUrgent && near(info.bannerBg, [37, 99, 235])
    && near(info.bannerColor, [255, 255, 255])
    && info.bannerWidth >= info.cardWidth - 24
    && near(info.statusBg, [37, 99, 235]) && near(info.statusColor, [255, 255, 255])
    && !isGreen(info.statusBg) && !isOrange(info.bg) && !isOrange(info.bannerBg));
}
function yellowCard(info) {
  return !!(info && !info.urgent && info.tone === 'yellow' && info.stripeWidth >= 6
    && near(info.bg, [254, 252, 232]) && near(info.stripe, [250, 204, 21])
    && info.banner && near(info.bannerBg, [250, 204, 21])
    && near(info.bannerColor, [17, 24, 39], 12)
    && info.bannerWidth >= info.cardWidth - 24
    && near(info.statusBg, [250, 204, 21], 12) && near(info.statusColor, [17, 24, 39], 12)
    && !isOrange(info.bg) && !isOrange(info.bannerBg) && !isOrange(info.statusBg) && !isGreen(info.statusBg));
}
function redCard(info) {
  return !!(info && info.urgent && info.tone === 'red' && info.stripeWidth >= 6
    && near(info.bg, [254, 226, 226]) && near(info.stripe, [220, 38, 38])
    && info.banner && info.bannerUrgent && near(info.bannerBg, [220, 38, 38])
    && near(info.statusBg, [220, 38, 38]) && near(info.statusColor, [255, 255, 255])
    && !isGreen(info.statusBg));
}
function plainCard(info) {
  return !!(info && !info.meet && !info.timed && !info.urgent && !info.badge && !info.banner && info.stripeWidth < 6
    && info.status.indexOf('Status') >= 0
    && near(info.statusBg, [37, 99, 235]) && near(info.statusColor, [255, 255, 255])
    && !isGreen(info.statusBg) && !isGreen(info.bg));
}
function plainFutureCard(info) {
  return !!(info && info.scheduled && info.band === 'scheduled' && /Future/.test(info.futureBadge)
    && !info.meet && !info.timed && !info.urgent && !info.tone && !info.badge && !info.banner
    && info.stripeWidth < 6 && info.borderWidth <= 2
    && info.status.indexOf('Status') >= 0
    && info.statusWidth > 0 && info.statusHeight > 0);
}
function sameStatusButton(a, b) {
  return !!(a && b
    && Math.abs(a.statusWidth - b.statusWidth) <= 1
    && Math.abs(a.statusHeight - b.statusHeight) <= 1
    && a.statusBg === b.statusBg
    && a.statusColor === b.statusColor
    && a.statusBorder === b.statusBorder
    && a.statusBorderWidth === b.statusBorderWidth
    && Math.abs(a.moreWidth - b.moreWidth) <= 1
    && Math.abs(a.moreHeight - b.moreHeight) <= 1);
}
function sameFutureLook(a, b) {
  return !!(a && b && a.bg === b.bg && a.border === b.border && a.stripeWidth === b.stripeWidth && a.borderWidth === b.borderWidth
    && Math.abs(a.cardWidth - b.cardWidth) <= 1 && sameStatusButton(a, b));
}
function readableOnBlue(info) {
  return !!(info && near(info.text, [27, 27, 27], 12) && near(info.meta, [30, 58, 95], 16)
    && info.status.indexOf('Status') >= 0 && near(info.statusColor, [255, 255, 255], 8)
    && near(info.statusBg, [37, 99, 235], 12)
    && info.more && near(info.moreColor, [37, 99, 235], 16) && near(info.moreBg, [255, 255, 255], 8)
    && (!info.link || near(info.link, [11, 61, 145], 16)));
}

const far = await hhmmFromNow(page, 180);
const soon = await hhmmFromNow(page, 25);
const imminent = await hhmmFromNow(page, 10);
await post('Customer N\nSample Cafe\n$20');
await post('Customer U\nSample Cafe');
await post('Customer P\n$15');
await post('Customer T\n$18');
await post('Customer R\nSample Cafe');

await page.evaluate(({ soonTime, farTime, imminentTime }) => {
  const posts = window._dspHandle.getState().posts;
  const by = needle => posts.find(p => new RegExp(needle).test(p.text || ''));
  const approaching = by('Customer U');
  const timed = by('Customer T');
  const urgent = by('Customer R');
  if (approaching) { approaching.meet_time = soonTime; approaching.meet_time_manual = true; approaching.meet_spot_id = 'sample-cafe'; }
  if (timed) { timed.meet_time = farTime; timed.meet_time_manual = true; }
  if (urgent) { urgent.meet_time = imminentTime; urgent.meet_time_manual = true; urgent.meet_spot_id = 'sample-cafe'; }
  window._dspHandle.softRender();
}, { soonTime: soon, farTime: far, imminentTime: imminent });
await delay(40);

const noTimeName = await cardInfo('Customer N');
if (!blueCard(noTimeName) || noTimeName.badge !== 'Meet Spot') fail('no-time name-match Meet Spot', JSON.stringify(noTimeName));
else ok('open Meet Spot with no time from a saved name keeps blue fill, bold side stripe, banner, and blue Status');

const yellowMeet = await cardInfo('Customer U');
if (!yellowCard(yellowMeet) || !yellowMeet.meet || !/^Meet Spot · In \d+ min · /.test(yellowMeet.badge)) fail('yellow approaching Meet Spot card', JSON.stringify(yellowMeet));
else ok('open Meet Spot 16-60 minutes away uses the yellow card, stripe, banner, and yellow Status');

const red = await cardInfo('Customer R');
if (!redCard(red) || !red.meet || !/^Meet Spot · In \d+ min · /.test(red.badge)) fail('red Meet Spot card', JSON.stringify(red));
else ok('open Meet Spot within 15 minutes uses the red card, red side stripe, red countdown banner, and red Status');

const plain = await cardInfo('Customer P');
if (!plainCard(plain)) fail('plain post stays normal with blue Status', JSON.stringify(plain));
else ok('a standard post keeps a cool surface and a blue Status button with no green');
await page.mouse.move(0, 0);
const lightChrome = await page.evaluate(() => {
  const header = getComputedStyle(document.querySelector('header'));
  const feed = [...document.querySelectorAll('#dsp-tabs .chip')].find(el => el.textContent.trim() === 'Feed');
  const map = [...document.querySelectorAll('#dsp-tabs .chip')].find(el => el.textContent.trim() === 'Map');
  const post = document.getElementById('dsp-post');
  return {
    headerBg: header.backgroundColor,
    feedBg: feed ? getComputedStyle(feed).backgroundColor : '',
    feedColor: feed ? getComputedStyle(feed).color : '',
    mapBorder: map ? getComputedStyle(map).borderTopColor : '',
    mapColor: map ? getComputedStyle(map).color : '',
    postBg: post ? getComputedStyle(post).backgroundColor : '',
    postColor: post ? getComputedStyle(post).color : '',
  };
});
if (lightChrome.headerBg !== 'rgb(37, 99, 235)' || lightChrome.feedBg !== 'rgb(37, 99, 235)' || lightChrome.feedColor !== 'rgb(255, 255, 255)'
  || lightChrome.mapBorder !== 'rgb(37, 99, 235)' || lightChrome.mapColor !== 'rgb(37, 99, 235)'
  || lightChrome.postBg !== 'rgb(37, 99, 235)' || lightChrome.postColor !== 'rgb(255, 255, 255)') {
  fail('light Dispatch blue chrome', JSON.stringify(lightChrome));
} else ok('light Dispatch header, Feed pill, tab borders, and Post button use #2563eb blue');

const timed = await cardInfo('Customer T');
if (!timedBlueCard(timed) || !timed.timed || timed.meet || !/^Meet Time · /.test(timed.badge)) fail('blue far timed post card', JSON.stringify(timed));
else ok('a regular post with a meet time more than 60 minutes away uses the blue thick-border banner card');

await post('Customer S\n$16');
await page.evaluate(soonTime => {
  const timedSoon = window._dspHandle.getState().posts.find(p => /Customer S/.test(p.text || ''));
  if (timedSoon) { timedSoon.meet_time = soonTime; timedSoon.meet_time_manual = true; }
  window._dspHandle.softRender();
}, soon);
await delay(40);
const timedSoonCard = await cardInfo('Customer S');
if (!yellowCard(timedSoonCard) || !timedSoonCard.timed || timedSoonCard.meet || !/^In \d+ min · /.test(timedSoonCard.badge)) fail('yellow soon timed post card', JSON.stringify(timedSoonCard));
else ok('a regular post with a meet time 16-60 minutes away today uses the yellow countdown card');

await page.evaluate(() => {
  const L = DspLogic;
  const st = window._dspHandle.getState();
  const zone = st.timeZone || 'America/Regina';
  const today = L.zoneParts(new Date(), zone).iso;
  const tomorrow = L.addDays(today, 1);
  const stamp = L.zonedIso(today + 'T10:23', zone);
  const plain = Object.assign(L.blankPost('Riley Chen\n12 Example Street\n2 boxes\n$40'), {
    id: 'future-plain',
    text: 'Riley Chen\n12 Example Street\n2 boxes\n$40',
    status: 'scheduled',
    scheduled_for: tomorrow,
    schedule_manual: true,
    created_at: stamp,
    updated_at: stamp,
    by: 'Lee',
  });
  const timed = Object.assign(L.blankPost('Morgan Blake\n88 Harbor Ave\nAt 11 am'), {
    id: 'future-timed',
    text: 'Morgan Blake\n88 Harbor Ave\nAt 11 am',
    status: 'scheduled',
    scheduled_for: tomorrow,
    schedule_manual: true,
    meet_time: '11:00',
    meet_time_manual: true,
    created_at: stamp,
    updated_at: stamp,
    by: 'Lee',
  });
  const meet = Object.assign(L.blankPost('Casey Quinn\nSample Cafe\nAt 11 am'), {
    id: 'future-meet',
    text: 'Casey Quinn\nSample Cafe\nAt 11 am',
    status: 'scheduled',
    scheduled_for: tomorrow,
    schedule_manual: true,
    meet_time: '11:00',
    meet_time_manual: true,
    meet_spot_id: 'sample-cafe',
    created_at: stamp,
    updated_at: stamp,
    by: 'Lee',
  });
  [plain, timed, meet].forEach(post => {
    st.posts.push(post);
    window.__store.settings.push({ key: 'dsp:' + post.id, value: JSON.stringify(post), updated_at: stamp });
  });
  window._dspHandle.softRender();
});
await delay(40);
const futurePlain = await cardInfo('Riley Chen');
const futureTimed = await cardInfo('Morgan Blake');
const futureMeet = await cardInfo('Casey Quinn');
if (!plainFutureCard(futurePlain)) fail('plain future-day card', JSON.stringify(futurePlain));
else ok('a future-day post with no time keeps the plain Future card look');
if (!plainFutureCard(futureTimed) || !sameFutureLook(futurePlain, futureTimed)) fail('future-day timed post stays plain', JSON.stringify({ futurePlain, futureTimed }));
else ok('a future-day timed post matches a regular Future card, including Status button size, colors, and no Meet Time banner');
if (!plainFutureCard(futureMeet) || !sameFutureLook(futurePlain, futureMeet)) fail('future-day Meet Spot stays plain', JSON.stringify({ futurePlain, futureMeet }));
else ok('a future-day Meet Spot matches a regular Future card, including Status button size and no Meet Spot banner');

await page.evaluate(() => { if (window.applyNight) window.applyNight(true); });
await delay(60);
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
await page.evaluate(() => {
  const first = [...document.querySelectorAll('#dsp-feed article')].find(node => /Riley Chen/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  if (first) first.scrollIntoView({ block: 'start' });
});
await delay(40);
const nightPlain = await cardInfo('Riley Chen');
const nightTimed = await cardInfo('Morgan Blake');
const nightMeet = await cardInfo('Casey Quinn');
if (!plainFutureCard(nightPlain) || !plainFutureCard(nightTimed) || !plainFutureCard(nightMeet) || !sameFutureLook(nightPlain, nightTimed) || !sameFutureLook(nightPlain, nightMeet)) {
  fail('night future-day cards stay plain', JSON.stringify({ nightPlain, nightTimed, nightMeet }));
} else ok('night mode keeps future-day timed and Meet Spot cards on the plain Future look, including Status button size and colors');
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_future_timed_plain_mobile.png') });
await page.evaluate(() => { if (window.applyNight) window.applyNight(false); });
await delay(40);

await page.evaluate(() => {
  const L = DspLogic;
  const st = window._dspHandle.getState();
  const zone = st.timeZone || 'America/Regina';
  const today = L.zoneParts(new Date(), zone).iso;
  const timed = st.posts.find(p => p.id === 'future-timed');
  if (timed) {
    const surfaced = L.surfaceDue(Object.assign({}, timed, { scheduled_for: today }), today);
    Object.assign(timed, surfaced);
  }
  window._dspHandle.softRender();
});
await delay(40);
const dueTodayTimed = await cardInfo('Morgan Blake');
if (!dueTodayTimed || dueTodayTimed.scheduled || !dueTodayTimed.timed || dueTodayTimed.meet || !dueTodayTimed.banner || !/11:00 AM/.test(dueTodayTimed.badge) || !dueTodayTimed.tone) {
  fail('same-day timed post gets Meet Time styling', JSON.stringify(dueTodayTimed));
} else ok('once the scheduled day arrives, a timed post uses Meet Time styling');

await post('Customer D\n$22');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer D/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button.dsp-status').click();
});
await page.waitForSelector('#dsp-close-menu .dsp-close-opt');
await page.click('#dsp-close-menu .dsp-close-opt.primary');
await delay(80);
await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
await delay(50);
const paid = await cardInfo('Customer D');
if (!paid || !paid.done || paid.doneBadge !== 'Paid' || isGreen(paid.bg) || isGreen(paid.border) || isGreen(paid.doneBadgeBg) || isGreen(paid.statusBg)) fail('Paid post has no green surface', JSON.stringify(paid));
else ok('a Paid post uses a muted slate surface with no green background, border, or Status button');

await page.setViewport({ width: 375, height: 1280, isMobile: true, hasTouch: true });
await delay(40);
await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  if (feed) feed.scrollTop = 0;
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_theme_light_mobile.png') });
await page.screenshot({ path: path.join(ARTIFACTS, 'meet_spot_feed_three_cards_mobile.png') });
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer N/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  if (el) el.scrollIntoView({ block: 'center' });
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'meet_spot_blue_card_mobile.png') });
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer R/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  if (el) el.scrollIntoView({ block: 'center' });
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'meet_spot_red_card_mobile.png') });

await page.evaluate(() => { if (window.applyNight) window.applyNight(true); });
await delay(80);
await page.setViewport({ width: 375, height: 1280, isMobile: true, hasTouch: true });
await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  if (feed) feed.scrollTop = 0;
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_theme_dark_mobile.png') });

const darkPlain = await cardInfo('Customer P');
if (!darkPlain || isGreen(darkPlain.statusBg) || isGreen(darkPlain.bg)) fail('dark standard Status stays blue', JSON.stringify(darkPlain));
else ok('dark mode standard Status button stays blue with no green');
const darkPaid = await cardInfo('Customer D');
if (!darkPaid || !darkPaid.done || isGreen(darkPaid.bg) || isGreen(darkPaid.border) || isGreen(darkPaid.doneBadgeBg)) fail('dark Paid post has no green surface', JSON.stringify(darkPaid));
else ok('dark mode Paid post uses a muted slate surface with no green background or border');
const darkCanvas = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
if (darkCanvas !== 'rgb(22, 30, 43)') fail('dark canvas is lifted charcoal-slate', darkCanvas);
else ok('dark mode canvas uses the lifted charcoal-slate background');
const darkBlue = await cardInfo('Customer N');
if (!darkBlue || darkBlue.tone !== 'blue' || darkBlue.stripeWidth < 6 || !near(darkBlue.stripe, [37, 99, 235]) || !near(darkBlue.bannerBg, [37, 99, 235]) || !near(darkBlue.statusBg, [37, 99, 235]) || isGreen(darkBlue.statusBg)) fail('dark blue Meet Spot', JSON.stringify(darkBlue));
else ok('dark mode keeps the blue Meet Spot stripe, banner, and Status');
const darkYellow = await cardInfo('Customer U');
if (!darkYellow || darkYellow.tone !== 'yellow' || darkYellow.stripeWidth < 6 || !near(darkYellow.stripe, [250, 204, 21]) || !near(darkYellow.bannerBg, [250, 204, 21]) || !near(darkYellow.bannerColor, [17, 24, 39], 12) || !near(darkYellow.statusBg, [250, 204, 21]) || !near(darkYellow.statusColor, [17, 24, 39], 12) || isOrange(darkYellow.bg) || isOrange(darkYellow.bannerBg) || isOrange(darkYellow.statusBg)) fail('dark yellow approaching card', JSON.stringify(darkYellow));
else ok('dark mode approaching Meet Spot stays bright yellow with zero orange');
const darkRed = await cardInfo('Customer R');
if (!darkRed || darkRed.tone !== 'red' || !darkRed.urgent || darkRed.stripeWidth < 6 || !near(darkRed.stripe, [220, 38, 38]) || !near(darkRed.bannerBg, [220, 38, 38]) || !near(darkRed.statusBg, [220, 38, 38])) fail('dark red urgent card', JSON.stringify(darkRed));
else ok('dark mode imminent Meet Spot stays red with the thick left stripe');

await page.evaluate(() => { if (window.applyNight) window.applyNight(false); });
await delay(40);
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });

await post('Customer I\n$18');
await post('Customer L\nSample Spot\n$16');
await post('Customer A\nSample Cafe\n$20');
await page.evaluate(farTime => {
  const posts = window._dspHandle.getState().posts;
  const by = needle => posts.find(p => new RegExp(needle).test(p.text || ''));
  const idHit = by('Customer I');
  const farHit = by('Customer A');
  if (idHit) { idHit.meet_spot_id = 'sample-cafe'; idHit.meet_time = ''; idHit.meet_time_manual = true; }
  if (farHit) { farHit.meet_time = farTime; farHit.meet_time_manual = true; farHit.meet_spot_id = 'sample-cafe'; }
  window._dspHandle.softRender();
}, far);
await delay(40);

const noTimeId = await cardInfo('Customer I');
if (!blueCard(noTimeId) || noTimeId.badge !== 'Meet Spot') fail('no-time meet_spot_id Meet Spot', JSON.stringify(noTimeId));
else ok('open Meet Spot with no time from meet_spot_id keeps blue fill, bold side stripe, and banner');

const noTimeAlias = await cardInfo('Customer L');
if (!blueCard(noTimeAlias) || noTimeAlias.badge !== 'Meet Spot') fail('no-time alias-match Meet Spot', JSON.stringify(noTimeAlias));
else ok('open Meet Spot with no time from a saved alias keeps blue fill, bold side stripe, and banner');

const blue = await cardInfo('Customer A');
if (!blueCard(blue) || !/^Meet Spot · /.test(blue.badge)) fail('blue Meet Spot card', JSON.stringify(blue));
else ok('open Meet Spot more than 60 minutes away uses the blue card, stripe, and banner');

if (!readableOnBlue(blue) || !readableOnBlue(noTimeName)) fail('Status stays readable on blue card', JSON.stringify({ blue, noTimeName }));
else ok('Status, menu, text, and timestamps stay sharp on the light-blue Meet Spot card');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('#dsp-edit-dialog .dsp-edit-meet-time');
const editOpen = await page.evaluate(() => {
  const input = document.querySelector('#dsp-edit-dialog .dsp-edit-meet-time');
  const clear = document.querySelector('#dsp-edit-dialog [data-act="edit-meet-time-clear"]');
  const save = document.querySelector('#dsp-edit-dialog [data-act="save"]');
  const cancel = document.querySelector('#dsp-edit-dialog [data-act="cancel"]');
  return {
    value: input ? input.value : '',
    clear: !!(clear && clear.getBoundingClientRect().height >= 36),
    save: !!(save && save.getBoundingClientRect().height >= 44),
    cancel: !!(cancel && cancel.getBoundingClientRect().height >= 44),
  };
});
if (!editOpen.value || !editOpen.clear || !editOpen.save || !editOpen.cancel) fail('Edit post Meet time control', JSON.stringify(editOpen));
else ok('Edit post shows Meet time with Clear, Save, and Cancel');

await page.$eval('#dsp-edit-dialog .dsp-edit-meet-time', (el, value) => {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, soon);
await page.click('#dsp-edit-dialog [data-act="save"]');
await delay(80);
const afterSet = await page.evaluate(() => window._dspHandle.getState().posts.find(p => /Customer A/.test(p.text || '')));
if (!afterSet || afterSet.meet_time !== soon || !afterSet.meet_time_manual) fail('setting Meet time stores HH:MM', JSON.stringify(afterSet));
else ok('Edit post can set a Meet time');
const afterSetCard = await cardInfo('Customer A');
if (!yellowCard(afterSetCard) || !afterSetCard.meet) fail('saved Meet time within the hour turns yellow', JSON.stringify(afterSetCard));
else ok('saving a Meet time 16-60 minutes away switches the card to yellow');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('#dsp-edit-dialog [data-act="edit-meet-time-clear"]');
await page.click('#dsp-edit-dialog [data-act="edit-meet-time-clear"]');
await page.click('#dsp-edit-dialog [data-act="save"]');
await delay(80);
const afterClear = await page.evaluate(() => window._dspHandle.getState().posts.find(p => /Customer A/.test(p.text || '')));
if (!afterClear || afterClear.meet_time || !afterClear.meet_time_manual) fail('clearing Meet time', JSON.stringify(afterClear));
else ok('Edit post can clear a Meet time');
const afterClearCard = await cardInfo('Customer A');
if (!blueCard(afterClearCard) || afterClearCard.badge !== 'Meet Spot') fail('cleared Meet time returns blue', JSON.stringify(afterClearCard));
else ok('clearing Meet time leaves an open Meet Spot card blue with stripe and banner');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer R/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  if (el) el.scrollIntoView({ block: 'center' });
  el.querySelector('button.dsp-status').click();
});
await page.waitForSelector('#dsp-close-menu .dsp-close-opt');
await page.evaluate(() => { document.querySelector('#dsp-close-menu .dsp-close-opt.primary').click(); });
await delay(80);
await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
await delay(50);
const closed = await cardInfo('Customer R');
if (!closed || closed.meet || closed.urgent || closed.badge || closed.banner || closed.stripeWidth >= 6) fail('closed Meet Spot returns to normal', JSON.stringify(closed));
else ok('a completed Meet Spot post returns to normal styling');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all meet priority ui checks passed');
