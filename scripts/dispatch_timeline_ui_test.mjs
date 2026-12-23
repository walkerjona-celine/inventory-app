/* Browser checks for Undo confirmation, day lock, Status, and timeline insert. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8784;
const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
let failed = 0;
const fail = (name, detail) => { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); };
const ok = name => console.log('ok  ' + name);

function waitServer() {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      fetch('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html').then(r => r.ok ? resolve() : retry()).catch(retry);
    };
    function retry() {
      if (Date.now() - start > 8000) reject(new Error('server'));
      else setTimeout(tick, 100);
    }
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
page.on('dialog', dialog => dialog.accept());
const errors = [];
page.on('pageerror', err => errors.push(String(err)));
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-feed');

const OUTCOMES = 'Paid|Paid e-transfer|Delivered / Owes|Delivered / On Account|Received on Account|Exchanged|Delivered|Done';

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}
async function openMore(text) {
  await page.evaluate(needle => {
    const pastBtn = document.getElementById('dsp-past-days');
    if (pastBtn && pastBtn.getAttribute('aria-expanded') !== 'true' && /Store C old/.test(needle)) pastBtn.click();
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === needle);
    el.querySelector('button[data-act="more"]').click();
  }, text);
  await page.waitForSelector('#dsp-sheet');
}
async function sheetAct(act) {
  await page.click('#dsp-sheet [data-act="' + act + '"]');
  await delay(40);
}

const seeded = await page.evaluate(() => {
  const L = DspLogic;
  const st = window._dspHandle.getState();
  const zone = st.timeZone;
  const today = L.zoneParts(new Date(), zone).iso;
  const mk = (id, text, hm) => {
    const iso = L.zonedIso(today + 'T' + hm, zone);
    const post = Object.assign(L.blankPost(text), {
      id: id, text: text, created_at: iso, updated_at: iso, by: 'Driver', status: 'open',
    });
    st.posts.push(post);
    window.__store.settings.push({ key: 'dsp:' + id, value: JSON.stringify(post), updated_at: iso });
  };
  mk('a', 'Customer A\n$20', '10:00');
  mk('b', 'Customer B\n$30', '11:00');
  mk('c', 'Store C\n$12', '12:00');
  window._dspHandle.softRender();
  return { zone: zone, today: today };
});

const statusFace = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Customer A\n$20');
  const status = el && el.querySelector('button.dsp-status');
  const paid = el && el.querySelector('button[data-act="close"]');
  if (status) status.click();
  const menu = document.getElementById('dsp-close-menu');
  const options = menu ? [...menu.querySelectorAll('.dsp-close-opt')].map(o => o.dataset.outcome).join('|') : '';
  const first = menu && menu.querySelector('.dsp-close-opt');
  if (status) status.click();
  return {
    label: status ? status.textContent.trim() : '',
    paidSplit: !!(paid || (el && el.querySelector('.dsp-split'))),
    options: options,
    first: first ? first.dataset.outcome : '',
    primary: !!(first && first.classList.contains('primary')),
  };
});
if (statusFace.label !== 'Status ▾' || statusFace.paidSplit || statusFace.options !== OUTCOMES || statusFace.first !== 'Paid' || !statusFace.primary) fail('Status button', JSON.stringify(statusFace));
else ok('Active posts show Status, and the menu lists Paid first with every close-out');

await openMore('Customer B\n$30');
const insertMenu = await page.$eval('#dsp-sheet', el => el.innerText);
if (!/Insert post above/.test(insertMenu) || !/Insert post below/.test(insertMenu) || !/Edit/.test(insertMenu) || !/Delete/.test(insertMenu)) fail('insert menu', insertMenu);
else ok('••• includes Insert post above and Insert post below');
await sheetAct('insert-above');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
const aboveSlot = await page.evaluate(() => {
  const L = DspLogic;
  const st = window._dspHandle.getState();
  const a = Date.parse(st.posts.find(p => p.id === 'a').created_at);
  const b = Date.parse(st.posts.find(p => p.id === 'b').created_at);
  const at = Date.parse(st.composeAt);
  const input = document.getElementById('dsp-set-time');
  return {
    between: at > a && at < b,
    chip: (document.getElementById('dsp-time-chip') || {}).textContent || '',
    value: input ? input.value : '',
    expected: L.localStampValue(st.composeAt, st.timeZone),
    drawer: document.getElementById('dsp-compose-drawer') && !document.getElementById('dsp-compose-drawer').hidden,
  };
});
if (!aboveSlot.between || !/Backdate Post/.test(aboveSlot.chip) || aboveSlot.value !== aboveSlot.expected || !aboveSlot.drawer) fail('insert above preset', JSON.stringify(aboveSlot));
else ok('Insert post above presets a time between the neighboring posts');
await post('Driver\n$15');

await openMore('Store C\n$12');
await sheetAct('insert-below');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
const belowSlot = await page.evaluate(() => {
  const st = window._dspHandle.getState();
  const c = Date.parse(st.posts.find(p => p.id === 'c').created_at);
  const at = Date.parse(st.composeAt);
  return { edge: at === c + 60000 };
});
if (!belowSlot.edge) fail('insert below edge', JSON.stringify(belowSlot));
else ok('Insert post below the last post uses one minute later');
await post('Driver late\n$5');

await page.click('#dsp-plus');
await page.$eval('#dsp-set-time', (el, value) => {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, seeded.today + 'T09:30');
await post('Customer B early\n$7');

await openMore('Store C\n$12');
await sheetAct('edit');
await page.waitForSelector('.dsp-edit-time');
await page.$eval('.dsp-edit-time', (el, value) => { el.value = value; }, seeded.today + 'T10:15');
await page.evaluate(() => {
  document.querySelector('#dsp-edit-dialog button[data-act="save"]').click();
});
await delay(80);

const order = await page.evaluate(() => {
  const texts = [...document.querySelectorAll('#dsp-feed article[data-band="active"] .dsp-text')].map(el => el.textContent);
  const st = window._dspHandle.getState();
  const saved = window.__store.settings.map(row => {
    try { return JSON.parse(row.value); } catch (e) { return null; }
  }).filter(Boolean);
  const driver = st.posts.find(p => p.text === 'Driver\n$15');
  const stored = saved.find(p => p.text === 'Driver\n$15');
  const early = st.posts.find(p => p.text === 'Customer B early\n$7');
  const moved = st.posts.find(p => p.id === 'c');
  return {
    texts: texts,
    saved: !!(stored && driver && stored.created_at === driver.created_at),
    earlyBeforeA: !!(early && Date.parse(early.created_at) < Date.parse(st.posts.find(p => p.id === 'a').created_at)),
    moved: moved && moved.time_manual && Date.parse(moved.created_at) > Date.parse(st.posts.find(p => p.id === 'a').created_at) && Date.parse(moved.created_at) < Date.parse(driver.created_at),
  };
});
const expectedOrder = ['Customer B early\n$7', 'Customer A\n$20', 'Store C\n$12', 'Driver\n$15', 'Customer B\n$30', 'Driver late\n$5'];
if (order.texts.join(' || ') !== expectedOrder.join(' || ') || !order.saved || !order.earlyBeforeA || !order.moved) fail('timeline order', JSON.stringify(order));
else ok('Inserted and backdated posts sort chronologically and the insert is saved');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Customer B early\n$7');
  el.querySelector('button[data-act="status"]').click();
  const opt = [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid');
  opt.click();
});
await delay(80);
await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
await delay(50);
const paid = await page.evaluate(() => {
  const st = window._dspHandle.getState();
  const post = st.posts.find(p => p.text === 'Customer B early\n$7');
  return {
    status: post && post.status,
    outcome: post && post.outcome,
    day: DspLogic.postDay(post, st.timeZone),
    today: DspLogic.zoneParts(new Date(), st.timeZone).iso,
  };
});
if (paid.status !== 'done' || paid.outcome !== 'Paid' || paid.day !== paid.today) fail('Status Paid', JSON.stringify(paid));
else ok('Choosing Paid completes the post for today');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Customer B early\n$7');
  el.querySelector('button[data-act="reopen"]').click();
});
await page.waitForSelector('#undo-confirm');
const undoAsk = await page.evaluate(() => ({
  text: (document.querySelector('.dsp-undo-copy') || {}).textContent || '',
  cancel: !!document.getElementById('undo-cancel'),
  confirm: ((document.getElementById('undo-confirm') || {}).textContent || '').trim(),
}));
if (undoAsk.text !== 'Are you sure you want to send this post back to Active?' || !undoAsk.cancel || undoAsk.confirm !== 'Send to Active') fail('undo dialog', JSON.stringify(undoAsk));
else ok('Undo asks before sending a Done post back to Active');
await page.click('#undo-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
const stayed = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Customer B early\n$7');
  const post = window._dspHandle.getState().posts.find(p => p.text === 'Customer B early\n$7');
  return { band: el && el.dataset.band, status: post && post.status };
});
if (stayed.band !== 'done' || stayed.status !== 'done') fail('undo cancel', JSON.stringify(stayed));
else ok('Cancel keeps the post Done');
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Customer B early\n$7');
  el.querySelector('button[data-act="reopen"]').click();
});
await page.waitForSelector('#undo-confirm');
await page.click('#undo-confirm');
await delay(80);
const reopened = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Customer B early\n$7');
  const post = window._dspHandle.getState().posts.find(p => p.text === 'Customer B early\n$7');
  return { band: el && el.dataset.band, status: post && post.status };
});
if (reopened.band !== 'active' || reopened.status !== 'open') fail('undo confirm', JSON.stringify(reopened));
else ok('Send to Active returns the post');

const yesterday = await page.evaluate(() => {
  const L = DspLogic;
  const st = window._dspHandle.getState();
  const zone = st.timeZone;
  const today = L.zoneParts(new Date(), zone).iso;
  const yday = L.addDays(today, -1);
  const iso = L.zonedIso(yday + 'T15:00', zone);
  const post = Object.assign(L.blankPost('Store C old\n$11'), {
    id: 'old', text: 'Store C old\n$11', status: 'done', outcome: 'Paid',
    created_at: iso, updated_at: iso, completed_at: iso, by: 'Driver', done_via: 'tap',
  });
  st.posts.push(post);
  window.__store.settings.push({ key: 'dsp:old', value: JSON.stringify(post), updated_at: iso });
  window._dspHandle.softRender();
  const main = [...document.querySelectorAll('#dsp-feed article')].find(node => /Store C old/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  const pastBtn = document.getElementById('dsp-past-days');
  if (pastBtn) pastBtn.click();
  const el = [...document.querySelectorAll('#dsp-past-list article')].find(node => /Store C old/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  return {
    hiddenOnMain: !main,
    undo: !!(el && el.querySelector('button[data-act="reopen"]')),
    locked: !!(el && el.querySelector('.dsp-badge.locked')),
    band: el && el.dataset.band,
  };
});
if (!yesterday.hiddenOnMain || yesterday.undo || !yesterday.locked || yesterday.band !== 'done') fail('past day lock', JSON.stringify(yesterday));
else ok('A Done post from a previous day stays off today\'s feed and shows Locked in Past days');

await openMore('Store C old\n$11');
const lockedMenu = await page.evaluate(() => {
  const labels = [...document.querySelectorAll('#dsp-sheet .dsp-sheet-act')].map(el => el.textContent.trim());
  return { labels: labels };
});
if (!lockedMenu.labels.includes('Edit') || !lockedMenu.labels.includes('Delete')) fail('locked menu', JSON.stringify(lockedMenu));
else ok('Locked Done posts still offer Edit and Delete');
await sheetAct('edit');
await page.waitForSelector('textarea.dsp-edit');
await page.$eval('textarea.dsp-edit', el => { el.value = 'Store C old\n$11\nchecked'; });
await page.evaluate(() => {
  document.querySelector('#dsp-edit-dialog button[data-act="save"]').click();
});
await delay(80);
const editedOld = await page.evaluate(() => {
  const pastBtn = document.getElementById('dsp-past-days');
  if (pastBtn && pastBtn.getAttribute('aria-expanded') !== 'true') pastBtn.click();
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Store C old/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  const post = window._dspHandle.getState().posts.find(p => p.id === 'old');
  return {
    text: el && el.querySelector('.dsp-text').textContent,
    locked: !!(el && el.querySelector('.dsp-badge.locked')),
    undo: !!(el && el.querySelector('button[data-act="reopen"]')),
    saved: !!(post && /checked/.test(post.text)),
  };
});
if (editedOld.text !== 'Store C old\n$11\nchecked' || !editedOld.locked || editedOld.undo || !editedOld.saved) fail('edit locked post', JSON.stringify(editedOld));
else ok('Edit still saves a locked Done post');
await openMore('Store C old\n$11\nchecked');
await sheetAct('del');
await delay(80);
const deletedOld = await page.evaluate(() => !window._dspHandle.getState().posts.some(p => p.id === 'old'));
if (!deletedOld) fail('delete locked post');
else ok('Delete still removes a locked Done post');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Customer A\n$20');
  el.querySelector('button[data-act="status"]').click();
  [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid').click();
});
await delay(80);
await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
await delay(50);
const beforeNight = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Customer A\n$20');
  return { undo: !!(el && el.querySelector('button[data-act="reopen"]')) };
});
if (!beforeNight.undo) fail('today done before night end', JSON.stringify(beforeNight));
else ok('A Done post from today can still be undone before Night End');
await page.evaluate(async () => {
  const today = DspLogic.zoneParts(new Date(), window._dspHandle.getState().timeZone).iso;
  window.__store.nightEnds = [today];
  await window._dspHandle.pull();
});
await delay(80);
const nightLocked = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Customer A\n$20');
  const post = window._dspHandle.getState().posts.find(p => p.text === 'Customer A\n$20');
  return {
    undo: !!(el && el.querySelector('button[data-act="reopen"]')),
    locked: !!(el && el.querySelector('.dsp-badge.locked')),
    status: post && post.status,
  };
});
if (nightLocked.undo || !nightLocked.locked || nightLocked.status !== 'done') fail('night end lock', JSON.stringify(nightLocked));
else ok('A saved Night End locks that day\'s Done posts');

await openMore('Customer A\n$20');
const nightMenu = await page.evaluate(() => [...document.querySelectorAll('#dsp-sheet .dsp-sheet-act')].map(el => el.textContent.trim()));
await page.click('#sheet-close');
if (!nightMenu.includes('Edit') || !nightMenu.includes('Delete')) fail('night end menu', nightMenu.join('|'));
else ok('Night End lock still leaves Edit and Delete available');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all timeline ui checks passed');
