/* Browser checks for Meet Spot priority colors, meet time edit, and countdown badges. */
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
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');

await page.evaluate(() => {
  const meet = DspContacts.coerceMeet({ id: 'sample-cafe', name: 'Sample Cafe', aliases: ['Sample Spot'], address: '100 Example Ave' });
  window._dspHandle.getState().meets.push(meet);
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
    return {
      meet: el.classList.contains('meet-spot'),
      urgent: el.classList.contains('meet-urgent'),
      badge: badge ? badge.textContent.trim() : '',
      banner: banner ? banner.textContent.trim() : '',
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
      status: (el.querySelector('button.dsp-status') || {}).textContent || '',
      statusColor: el.querySelector('button.dsp-status') ? getComputedStyle(el.querySelector('button.dsp-status')).color : '',
      statusBg: el.querySelector('button.dsp-status') ? getComputedStyle(el.querySelector('button.dsp-status')).backgroundColor : '',
      more: !!(el.querySelector('button[data-act="more"]')),
      moreColor: el.querySelector('button[data-act="more"]') ? getComputedStyle(el.querySelector('button[data-act="more"]')).color : '',
      moreBg: el.querySelector('button[data-act="more"]') ? getComputedStyle(el.querySelector('button[data-act="more"]')).backgroundColor : '',
      link: el.querySelector('.dsp-addr-link, .dsp-cust-link, .dsp-tel') ? getComputedStyle(el.querySelector('.dsp-addr-link, .dsp-cust-link, .dsp-tel')).color : '',
    };
  }, match);
}

function blueCard(info) {
  return !!(info && info.meet && !info.urgent && info.stripeWidth >= 6
    && near(info.bg, [219, 234, 254]) && near(info.border, [96, 165, 250])
    && near(info.stripe, [37, 99, 235])
    && info.banner && !info.bannerUrgent && near(info.bannerBg, [37, 99, 235])
    && near(info.bannerColor, [255, 255, 255])
    && info.bannerWidth >= info.cardWidth - 24);
}
function readableOnBlue(info) {
  return !!(info && near(info.text, [27, 27, 27], 12) && near(info.meta, [30, 58, 95], 16)
    && info.status.indexOf('Status') >= 0 && near(info.statusColor, [255, 255, 255], 8)
    && near(info.statusBg, [20, 108, 46], 12)
    && info.more && near(info.moreColor, [31, 58, 95], 16) && near(info.moreBg, [255, 255, 255], 8)
    && (!info.link || near(info.link, [11, 61, 145], 16)));
}
function redCard(info) {
  return !!(info && info.meet && info.urgent && info.stripeWidth >= 6
    && near(info.bg, [253, 236, 234]) && near(info.stripe, [198, 40, 40])
    && info.banner && info.bannerUrgent && near(info.bannerBg, [198, 40, 40])
    && /^Meet in \d+m · /.test(info.badge));
}
function plainCard(info) {
  return !!(info && !info.meet && !info.urgent && !info.badge && !info.banner && info.stripeWidth < 6);
}

const far = await hhmmFromNow(page, 180);
const soon = await hhmmFromNow(page, 25);
await post('Customer N\nSample Cafe\n$20');
await post('Customer U\nSample Cafe');
await post('Customer P\n$15');

await page.evaluate(soonTime => {
  const posts = window._dspHandle.getState().posts;
  const urgent = posts.find(p => /Customer U/.test(p.text || ''));
  if (urgent) { urgent.meet_time = soonTime; urgent.meet_time_manual = true; urgent.meet_spot_id = 'sample-cafe'; }
  window._dspHandle.softRender();
}, soon);
await delay(40);

const noTimeName = await cardInfo('Customer N');
if (!blueCard(noTimeName) || noTimeName.badge !== 'Meet Spot') fail('no-time name-match Meet Spot', JSON.stringify(noTimeName));
else ok('open Meet Spot with no time from a saved name keeps blue fill, bold side stripe, and banner');

const red = await cardInfo('Customer U');
if (!redCard(red)) fail('red Meet Spot card', JSON.stringify(red));
else ok('open Meet Spot within 60 minutes uses the red card, red side stripe, and red countdown banner');

const plain = await cardInfo('Customer P');
if (!plainCard(plain)) fail('plain post stays normal', JSON.stringify(plain));
else ok('a post without a Meet Spot keeps normal styling');

try { fs.mkdirSync(ARTIFACTS, { recursive: true }); } catch (e) { /* artifacts folder may already exist */ }
await page.setViewport({ width: 375, height: 980, isMobile: true, hasTouch: true });
await delay(40);
await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  if (feed) feed.scrollTop = 0;
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'meet_spot_feed_three_cards_mobile.png') });
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer N/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  if (el) el.scrollIntoView({ block: 'center' });
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'meet_spot_blue_card_mobile.png') });
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer U/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  if (el) el.scrollIntoView({ block: 'center' });
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'meet_spot_red_card_mobile.png') });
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
if (!afterSetCard || !afterSetCard.urgent || afterSetCard.stripeWidth < 6 || !afterSetCard.bannerUrgent) fail('saved Meet time within the hour turns red', JSON.stringify(afterSetCard));
else ok('saving a Meet time within the hour switches the card to red');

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
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer U/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button.dsp-status').click();
});
await page.waitForSelector('#dsp-close-menu .dsp-close-opt');
await page.click('#dsp-close-menu .dsp-close-opt.primary');
await delay(80);
const closed = await cardInfo('Customer U');
if (!closed || closed.meet || closed.urgent || closed.badge || closed.banner || closed.stripeWidth >= 6) fail('closed Meet Spot returns to normal', JSON.stringify(closed));
else ok('a completed Meet Spot post returns to normal styling');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all meet priority ui checks passed');
