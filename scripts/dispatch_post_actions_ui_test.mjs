/* Browser checks for Post actions order, full-width pills, and centered labels. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8776;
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
await page.waitForSelector('#dsp-text');

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}

await post('Drop 52.1200, -106.6500 call 306-555-0101');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /52\.1200/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet');

const layout = await page.evaluate(() => {
  const sheet = document.querySelector('#dsp-sheet .dsp-post-sheet');
  const sheetBox = sheet.getBoundingClientRect();
  const chips = [...sheet.querySelectorAll('a.chip, button.chip')].map(el => {
    const box = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    const range = document.createRange();
    range.selectNodeContents(el);
    const textBox = range.getBoundingClientRect();
    return {
      text: el.textContent.trim(),
      href: el.getAttribute('href') || '',
      w: box.width,
      h: box.height,
      pad: cs.paddingTop + ' ' + cs.paddingRight + ' ' + cs.paddingBottom + ' ' + cs.paddingLeft,
      radius: cs.borderRadius,
      dx: Math.abs((textBox.left + textBox.right) / 2 - (box.left + box.right) / 2),
      dy: Math.abs((textBox.top + textBox.bottom) / 2 - (box.top + box.bottom) / 2),
    };
  });
  const labels = chips.map(c => c.text);
  const hereAt = labels.indexOf('Here');
  const editAt = labels.indexOf('Edit');
  const maps = chips.find(c => c.text === 'Google Maps');
  const apple = chips.find(c => c.text === 'Apple Maps');
  const five = chips.find(c => c.text === '5 mins away');
  const eta = chips.filter(c => /mins away|^Here$|^White Pick Up$/.test(c.text));
  return {
    labels,
    sheetW: sheetBox.width,
    chips,
    eta,
    order: hereAt >= 0 && editAt > hereAt
      && labels.indexOf('Google Maps') < editAt
      && labels.indexOf('Apple Maps') < editAt
      && labels.indexOf('Call') < 0
      && labels.indexOf('Text') < 0
      && labels.indexOf('5 mins away') < editAt
      && labels.indexOf('10 mins away') < editAt
      && labels.indexOf('White Pick Up') < editAt
      && labels.indexOf('Set Meet Spot') > editAt
      && labels.indexOf('No Answer') > editAt
      && labels.indexOf('Future Post') > labels.indexOf('No Answer')
      && labels.indexOf('Claim') > labels.indexOf('Future Post')
      && labels.indexOf('New Customer') > labels.indexOf('Claim')
      && labels.indexOf('Copy') > labels.indexOf('New Customer')
      && labels.indexOf('Delete') > labels.indexOf('Copy'),
    links: !!(maps && /google\.com\/maps/.test(maps.href) && apple && /maps\.apple\.com/.test(apple.href) && five && /body=/.test(five.href)),
  };
});

if (!layout.order) fail('Post actions order', layout.labels.join('|'));
else ok('Maps, ETA chips, and Meet Spot sit above Edit, No Answer, Future Post, Claim, and New Customer');
if (!layout.links) fail('Post actions links', JSON.stringify(layout.chips.map(c => ({ text: c.text, href: c.href }))));
else ok('Post actions keep Google Maps, Apple Maps, and sms ETA links');

const etaTops = [...new Set(layout.eta.map(c => Math.round(c.h) && 1))];
const stacked = layout.chips.filter(c => !/mins away|^Here$|^White Pick Up$/.test(c.text));
const widths = stacked.map(c => c.w);
const heights = stacked.map(c => c.h);
const pads = [...new Set(stacked.map(c => c.pad))];
const radii = [...new Set(stacked.map(c => c.radius))];
const widthSpread = Math.max(...widths) - Math.min(...widths);
const heightSpread = Math.max(...heights) - Math.min(...heights);
const fullWidth = stacked.every(c => Math.abs(c.w - layout.sheetW) <= 1);
const etaRow = layout.eta.length === 4 && layout.eta.every(c => c.w < layout.sheetW * 0.55);
if (widthSpread > 0.5 || heightSpread > 0.5 || pads.length !== 1 || radii.length !== 1 || !fullWidth || !etaRow) {
  fail('uniform Post actions buttons', JSON.stringify({ sheetW: layout.sheetW, widthSpread, heightSpread, pads, radii, etaRow, chips: layout.chips.map(c => ({ text: c.text, w: Math.round(c.w), h: Math.round(c.h), pad: c.pad, radius: c.radius })) }));
} else ok('Post actions rows stay full width and the four quick-text presets share a compact 2x2 grid');

const offCenter = layout.chips.filter(c => c.dx > 2 || c.dy > 2);
if (offCenter.length) fail('centered Post actions labels', JSON.stringify(offCenter.map(c => ({ text: c.text, dx: Number(c.dx.toFixed(2)), dy: Number(c.dy.toFixed(2)) }))));
else ok('every Post actions label is centered horizontally and vertically');

await page.click('#sheet-close');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
await post('Plain Sam\n$40');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Plain Sam\n$40');
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet');
const plain = await page.evaluate(() => {
  const labels = [...document.querySelectorAll('#dsp-sheet .dsp-post-sheet a.chip, #dsp-sheet .dsp-post-sheet button.chip')].map(el => el.textContent.trim());
  return { labels, hasRoad: labels.some(t => /Google Maps|Apple Maps|Call|Text|mins away|^Here$|White Pick Up/.test(t)) };
});
if (plain.hasRoad || plain.labels[0] !== 'Edit' || !plain.labels.includes('No Answer') || !plain.labels.includes('Copy') || !plain.labels.includes('Set Meet Spot')) fail('plain post hides missing road tools', JSON.stringify(plain));
else ok('a post with no place or phone still opens Edit first and hides Maps and ETAs');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all post actions ui checks passed');
