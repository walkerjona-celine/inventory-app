/* Browser checks for Sales close-out triggers and Undo. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8771;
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
await page.waitForSelector('#dsp-feed');

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}
function cardByText(text) {
  return [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === text);
}

await post('Plain Sam\n$40');
await post('Wire Sam\n$25 e-transfer');
await post('Owes Sam\n$15 owes');
await post('Trade Sam\n$9 trade');
await post('Account Sam\n$12 on account');
await post('Pay Sam\n$12 account payment');

const faces = await page.evaluate(() => {
  const read = text => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === text);
    const btn = el && el.querySelector('button.dsp-status');
    return btn ? btn.textContent.trim() : '';
  };
  return {
    plain: read('Plain Sam\n$40'),
    wire: read('Wire Sam\n$25 e-transfer'),
    owes: read('Owes Sam\n$15 owes'),
    trade: read('Trade Sam\n$9 trade'),
    account: read('Account Sam\n$12 on account'),
    payment: read('Pay Sam\n$12 account payment'),
  };
});
const statusLabel = 'Status ▾';
if (faces.plain !== statusLabel || faces.wire !== statusLabel || faces.owes !== statusLabel || faces.trade !== statusLabel || faces.account !== statusLabel || faces.payment !== statusLabel) fail('Status button', JSON.stringify(faces));
else ok('Open cards show Status instead of a Paid split button');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Plain Sam\n$40');
  if (el) el.scrollIntoView({ block: 'center' });
});
const split = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Plain Sam\n$40');
  const row = el && el.querySelector('.dsp-actions-slim');
  const main = el && el.querySelector('button.dsp-status');
  const more = el && el.querySelector('button[data-act="more"]');
  const tops = [main, more].map(node => node ? Math.round(node.getBoundingClientRect().top) : -1);
  if (main) main.click();
  const menu = document.getElementById('dsp-close-menu');
  const options = menu ? [...menu.querySelectorAll('.dsp-close-opt')].map(o => o.dataset.outcome).join('|') : '';
  const paid = menu && menu.querySelector('.dsp-close-opt.primary');
  if (main) main.click();
  return {
    options,
    label: main ? main.textContent.trim() : 'missing',
    paidFirst: paid ? paid.dataset.outcome : '',
    closed: !document.getElementById('dsp-close-menu'),
    oneLine: tops[0] >= 0 && Math.max(...tops) - Math.min(...tops) < 4,
    fits: !!(row && row.scrollWidth <= row.clientWidth + 1),
    width: row ? Math.round(row.getBoundingClientRect().width) : 0,
  };
});
if (split.options !== 'Paid|Paid e-transfer|Delivered / Owes|Delivered / On Account|Received on Account|Exchanged|Delivered|Done' || split.label !== 'Status ▾' || split.paidFirst !== 'Paid' || !split.closed || !split.oneLine || !split.fits) fail('status menu', JSON.stringify(split));
else ok('Status ▾ opens every close-out with Paid first and stays on one line with •••');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Plain Sam\n$40');
  el.querySelector('button.dsp-status').click();
});
await page.waitForSelector('#dsp-close-menu');
await delay(1200);
await page.evaluate(async () => {
  window._dspHandle.softRender();
  await window._dspHandle.pull();
});
await delay(80);
const pickStay = await page.evaluate(() => {
  const menu = document.getElementById('dsp-close-menu');
  return {
    open: !!menu,
    options: menu ? [...menu.querySelectorAll('.dsp-close-opt')].map(o => o.dataset.outcome).join('|') : '',
    pickId: window._dspHandle.getState().closePickId,
  };
});
if (!pickStay.open || pickStay.options !== 'Paid|Paid e-transfer|Delivered / Owes|Delivered / On Account|Received on Account|Exchanged|Delivered|Done' || !pickStay.pickId) fail('close-out menu stays open', JSON.stringify(pickStay));
else ok('Close-out menu stays open across a 1s tick, soft render, and background poll');
await page.keyboard.press('Escape');
await delay(40);
const afterEsc = await page.evaluate(() => !document.getElementById('dsp-close-menu'));
if (!afterEsc) fail('Escape closes close-out menu');
else ok('Escape closes the close-out menu');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Plain Sam\n$40');
  el.querySelector('button.dsp-status').click();
});
await page.waitForSelector('#dsp-close-menu');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Plain Sam\n$40');
  el.querySelector('button.dsp-status').click();
});
await delay(40);
const afterToggle = await page.evaluate(() => !document.getElementById('dsp-close-menu'));
if (!afterToggle) fail('second ▾ tap closes close-out menu');
else ok('tapping ▾ again closes the close-out menu');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Plain Sam\n$40');
  el.querySelector('button.dsp-status').click();
});
await page.waitForSelector('#dsp-close-menu');
await page.click('#dsp-clock');
await delay(40);
const afterOutside = await page.evaluate(() => !document.getElementById('dsp-close-menu'));
if (!afterOutside) fail('outside tap closes close-out menu');
else ok('tapping outside closes the close-out menu');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Plain Sam\n$40');
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet');
const sheet = await page.$eval('#dsp-sheet', el => el.innerText);
if (/In progress/.test(sheet)) fail('In progress still in Post actions', sheet);
else ok('In progress is gone from Post actions');
if (!/No Answer/.test(sheet) || /No answer/.test(sheet) || !/Edit/.test(sheet) || !/Future Post/.test(sheet) || !/Claim/.test(sheet) || !/New Customer/.test(sheet) || !/Copy/.test(sheet) || !/Delete/.test(sheet) || !/Close/.test(sheet)) fail('remaining Post actions', sheet);
else ok('No Answer stays in Post actions with Edit, Future Post, Claim, New Customer, Copy, Delete, and Close');
if (/Paid e-transfer/.test(sheet) || /Delivered \/ Owes/.test(sheet) || /Delivered \/ On Account/.test(sheet) || /Received on Account/.test(sheet) || /Exchanged/.test(sheet)) fail('close-outs still stacked in Post actions', sheet);
else ok('Post actions stays short with no stacked Sales close-out buttons');
await delay(1200);
await page.evaluate(async () => {
  window._dspHandle.softRender();
  await window._dspHandle.pull();
});
await delay(80);
const moreStay = await page.evaluate(() => ({
  sheet: !!document.getElementById('dsp-sheet'),
  text: ((document.getElementById('dsp-sheet') || {}).innerText || ''),
}));
if (!moreStay.sheet || !/No Answer/.test(moreStay.text) || !/Edit/.test(moreStay.text)) fail('more sheet stays open', JSON.stringify(moreStay));
else ok('••• Post actions stay open across a 1s tick, soft render, and background poll');
await page.click('#sheet-close');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

async function confirmUndo(text) {
  await page.evaluate((needle) => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === needle);
    el.querySelector('button[data-act="reopen"]').click();
  }, text);
  await page.waitForSelector('#undo-confirm');
  await page.click('#undo-confirm');
  await delay(80);
}
async function closeWith(text, outcome) {
  await page.evaluate((needle) => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === needle);
    el.querySelector('button.dsp-status').click();
  }, text);
  await page.waitForSelector('#dsp-close-menu');
  await page.evaluate((chosen) => {
    const opt = [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === chosen);
    opt.click();
  }, outcome);
  await delay(80);
  await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
  await delay(50);
  return page.evaluate(needle => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === needle);
    const stored = window._dspHandle.getState().posts.find(p => p.text === needle);
    return {
      band: el && el.dataset.band,
      badge: el && ((el.querySelector('.dsp-badge.done') || {}).textContent || ''),
      undo: !!(el && el.querySelector('button[data-act="reopen"]')),
      sheet: !!document.getElementById('dsp-sheet'),
      outcome: stored && stored.outcome,
      status: stored && stored.status,
    };
  }, text);
}

const paid = await closeWith('Plain Sam\n$40', 'Paid');
if (paid.band !== 'done' || paid.badge !== 'Paid' || paid.outcome !== 'Paid' || paid.status !== 'done' || paid.sheet) fail('Paid close-out', JSON.stringify(paid));
else ok('▾ Paid marks the post Done and shows the Paid badge');

const wire = await closeWith('Wire Sam\n$25 e-transfer', 'Paid e-transfer');
if (wire.band !== 'done' || wire.badge !== 'Paid e-transfer' || wire.outcome !== 'Paid e-transfer') fail('Paid e-transfer close-out', JSON.stringify(wire));
else ok('▾ Paid e-transfer marks Done and shows the Paid e-transfer badge');

const owes = await closeWith('Owes Sam\n$15 owes', 'Delivered / Owes');
if (owes.badge !== 'Delivered / Owes' || owes.outcome !== 'Delivered / Owes') fail('Delivered / Owes close-out', JSON.stringify(owes));
else ok('▾ Delivered / Owes marks Done and shows the Delivered / Owes badge');

const account = await closeWith('Account Sam\n$12 on account', 'Delivered / On Account');
if (account.badge !== 'Delivered / On Account' || account.outcome !== 'Delivered / On Account') fail('Delivered / On Account close-out', JSON.stringify(account));
else ok('▾ Delivered / On Account marks Done and shows the Delivered / On Account badge');

const payment = await closeWith('Pay Sam\n$12 account payment', 'Received on Account');
if (payment.badge !== 'Received on Account' || payment.outcome !== 'Received on Account') fail('Received on Account close-out', JSON.stringify(payment));
else ok('▾ Received on Account marks Done and shows the Received on Account badge');

const trade = await closeWith('Trade Sam\n$9 trade', 'Exchanged');
if (trade.badge !== 'Exchanged' || trade.outcome !== 'Exchanged') fail('Exchanged close-out', JSON.stringify(trade));
else ok('▾ Exchanged marks Done and shows the Exchanged badge');

await post('Tap Sam\n$18');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Tap Sam\n$18');
  el.querySelector('button[data-act="status"]').click();
  const opt = [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid');
  opt.click();
});
await delay(80);
await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
await delay(50);
const oneTap = await page.evaluate(() => {
  const stored = window._dspHandle.getState().posts.find(p => p.text === 'Tap Sam\n$18');
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Tap Sam\n$18');
  return {
    outcome: stored && stored.outcome,
    badge: el && ((el.querySelector('.dsp-badge.done') || {}).textContent || ''),
  };
});
if (oneTap.outcome !== 'Paid' || oneTap.badge !== 'Paid') fail('Status Paid', JSON.stringify(oneTap));
else ok('Status Paid closes the Open card as Paid');
await confirmUndo('Tap Sam\n$18');

await post('Drop Sam\n$8');
const delivered = await closeWith('Drop Sam\n$8', 'Delivered');
if (delivered.badge !== 'Delivered' || delivered.outcome !== 'Delivered') fail('Delivered close-out', JSON.stringify(delivered));
else ok('▾ Delivered marks Done and shows the Delivered badge');

await post('Memo Sam\n$22 cash');
const donePick = await closeWith('Memo Sam\n$22 cash', 'Done');
if (donePick.band !== 'done' || donePick.badge !== 'Done' || donePick.outcome !== 'Done' || donePick.status !== 'done' || donePick.undo !== true) fail('Done close-out', JSON.stringify(donePick));
else ok('▾ Done marks the post Done and shows the Done badge');
await confirmUndo('Memo Sam\n$22 cash');
const undoneDone = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Memo Sam\n$22 cash');
  const stored = window._dspHandle.getState().posts.find(p => p.text === 'Memo Sam\n$22 cash');
  return {
    band: el && el.dataset.band,
    badge: !!(el && el.querySelector('.dsp-badge.done')),
    outcome: stored && stored.outcome,
    status: stored && stored.status,
  };
});
if (undoneDone.band !== 'active' || undoneDone.badge || undoneDone.outcome || undoneDone.status !== 'open') fail('Undo Done close-out', JSON.stringify(undoneDone));
else ok('Undo reverts Done back to Open');

await confirmUndo('Plain Sam\n$40');
const undone = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Plain Sam\n$40');
  const stored = window._dspHandle.getState().posts.find(p => p.text === 'Plain Sam\n$40');
  return {
    band: el && el.dataset.band,
    badge: !!(el && el.querySelector('.dsp-badge.done')),
    paid: el && ((el.querySelector('button.go-done') || {}).textContent || ''),
    outcome: stored && stored.outcome,
    status: stored && stored.status,
  };
});
if (undone.band !== 'active' || undone.badge || undone.paid !== 'Status ▾' || undone.outcome || undone.status !== 'open') fail('Undo Paid close-out', JSON.stringify(undone));
else ok('Undo reverts Paid back to Open');

await confirmUndo('Wire Sam\n$25 e-transfer');
const wireUndone = await page.evaluate(() => {
  const stored = window._dspHandle.getState().posts.find(p => p.text === 'Wire Sam\n$25 e-transfer');
  return { status: stored && stored.status, outcome: stored && stored.outcome, pocket: !!document.getElementById('dsp-pocket') };
});
if (wireUndone.status !== 'open' || wireUndone.outcome || wireUndone.pocket) fail('Undo Paid e-transfer', JSON.stringify(wireUndone));
else ok('Undo of Paid e-transfer reopens the post and Dispatch still has no Wallet bar');

await page.evaluate(() => {
  document.body.classList.add('night');
  if (typeof applyNight === 'function') applyNight(true);
});
const darkSplit = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Plain Sam\n$40');
  const row = el && el.querySelector('.dsp-actions-slim');
  const main = el && el.querySelector('button.go-done');
  const pick = el && el.querySelector('button.dsp-status');
  const more = el && el.querySelector('button[data-act="more"]');
  const tops = [main, pick, more].map(node => node ? Math.round(node.getBoundingClientRect().top) : -1);
  const pickStyle = pick ? getComputedStyle(pick) : null;
  return {
    night: document.body.classList.contains('night'),
    oneLine: tops[0] >= 0 && Math.max(...tops) - Math.min(...tops) < 4,
    fits: !!(row && row.scrollWidth <= row.clientWidth + 1),
    pickBg: pickStyle ? pickStyle.backgroundColor : '',
    pickColor: pickStyle ? pickStyle.color : '',
  };
});
if (!darkSplit.night || !darkSplit.oneLine || !darkSplit.fits) fail('dark split row', JSON.stringify(darkSplit));
else ok('Charcoal Steel keeps Status and ••• on one 375px line');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all close-out ui checks passed');
