/* Browser checks that Done lists the most recently completed post at the bottom. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8834;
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

function doneOrder() {
  return [...document.querySelectorAll('#dsp-feed article[data-band="done"]')].map(node => {
    const text = ((node.querySelector('.dsp-text') || {}).textContent || '').split('\n')[0];
    return text;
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
page.on('dialog', dialog => dialog.accept());
const errors = [];
page.on('pageerror', err => errors.push(String(err)));
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.evaluateOnNewDocument(() => {
  let frozen = Date.parse('2026-12-24T23:30:00.000Z');
  const RealDate = Date;
  const tick = () => {
    const now = frozen;
    frozen += 1000;
    return now;
  };
  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(tick());
      else super(...args);
    }
    static now() { return tick(); }
  }
  window.Date = FakeDate;
});
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-feed');

await page.evaluate(() => {
  const L = DspLogic;
  const st = window._dspHandle.getState();
  const zone = st.timeZone || 'America/Regina';
  const today = L.zoneParts(new Date(), zone).iso;
  const yday = L.addDays(today, -1);
  const stamp = (hm, day) => L.zonedIso((day || today) + 'T' + hm, zone);
  const posts = [
    { id: 'legacy-done', text: 'Riley Cho\n1 box\n$12', status: 'done', outcome: 'Paid', created_at: stamp('09:10'), updated_at: stamp('09:40'), by: 'Lee', done_via: 'tap' },
    { id: 'early-done', text: 'Mina Cole\n1 box\n$15', status: 'done', outcome: 'Paid', created_at: stamp('10:05'), updated_at: stamp('10:20'), completed_at: stamp('10:20'), by: 'Lee', done_via: 'tap' },
    { id: 'older-open', text: 'Sam Rivera\n2 boxes\n$40', status: 'open', created_at: stamp('17:58'), updated_at: stamp('17:58'), by: 'Lee' },
    { id: 'newer-open', text: 'Alex Park\n2 boxes\n$35', status: 'open', created_at: stamp('22:23'), updated_at: stamp('22:23'), by: 'Lee' },
    { id: 'still-open', text: 'Jordan Hale\n1 box\n$18', status: 'open', created_at: stamp('22:40'), updated_at: stamp('22:40'), by: 'Lee' },
    { id: 'past-late', text: 'Casey Ng\n1 box\n$11', status: 'done', outcome: 'Paid', created_at: stamp('16:00', yday), updated_at: stamp('21:00', yday), completed_at: stamp('21:00', yday), by: 'Lee', done_via: 'tap' },
    { id: 'past-early', text: 'Pat Singh\n1 box\n$9', status: 'done', outcome: 'Paid', created_at: stamp('14:00', yday), updated_at: stamp('18:00', yday), completed_at: stamp('18:00', yday), by: 'Lee', done_via: 'tap' },
  ];
  for (let i = 1; i <= 6; i++) {
    const doneStamp = stamp('11:' + String(i).padStart(2, '0'));
    posts.push({
      id: 'filler-done-' + i,
      text: 'Closed stop ' + i + '\n1 box\n$10',
      status: 'done',
      outcome: 'Paid',
      created_at: doneStamp,
      updated_at: doneStamp,
      completed_at: doneStamp,
      by: 'Lee',
      done_via: 'tap',
    });
    const openStamp = stamp('15:' + String(i).padStart(2, '0'));
    posts.push({
      id: 'filler-open-' + i,
      text: 'Open stop ' + i + '\n1 box\n$10',
      status: 'open',
      created_at: openStamp,
      updated_at: openStamp,
      by: 'Lee',
    });
  }
  posts.forEach(post => {
    st.posts.push(post);
    window.__store.settings.push({ key: 'dsp:' + post.id, value: JSON.stringify(post), updated_at: post.updated_at });
  });
  window._dspHandle.softRender();
});
await delay(80);

const seeded = await page.evaluate(doneOrder);
if (seeded[0] !== 'Riley Cho' || seeded[1] !== 'Mina Cole' || seeded.length !== 8) fail('legacy Done still renders', JSON.stringify(seeded));
else ok('legacy Done posts without completed_at still sort without errors');

async function markPaid(name) {
  await page.evaluate(label => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => new RegExp(label).test((node.querySelector('.dsp-text') || {}).textContent || ''));
    el.querySelector('button[data-act="status"]').click();
    [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid').click();
  }, name);
  await delay(80);
  await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
  await delay(80);
}

await markPaid('Alex Park');
const afterNewer = await page.evaluate(() => {
  const names = [...document.querySelectorAll('#dsp-feed article[data-band="done"]')].map(node => ((node.querySelector('.dsp-text') || {}).textContent || '').split('\n')[0]);
  const post = window._dspHandle.getState().posts.find(p => p.id === 'newer-open');
  return { names, completed: !!(post && post.completed_at), band: (document.querySelector('#dsp-feed article[data-id="newer-open"]') || {}).dataset };
});
if (afterNewer.names[afterNewer.names.length - 1] !== 'Alex Park' || afterNewer.names[0] !== 'Riley Cho' || !afterNewer.completed) fail('newer-created Paid lands at Done bottom', JSON.stringify(afterNewer));
else ok('completing the later-created post puts it at the bottom of Done');

await markPaid('Sam Rivera');
const afterOlder = await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  const box = feed.getBoundingClientRect();
  const doneCards = [...feed.querySelectorAll('article[data-band="done"]')];
  const names = doneCards.map(node => ((node.querySelector('.dsp-text') || {}).textContent || '').split('\n')[0]);
  const lastDone = doneCards[doneCards.length - 1];
  const active = document.getElementById('dsp-active');
  const lastBox = lastDone ? lastDone.getBoundingClientRect() : null;
  const activeBox = active ? active.getBoundingClientRect() : null;
  const post = window._dspHandle.getState().posts.find(p => p.id === 'older-open');
  return {
    names,
    lastName: names[names.length - 1],
    lastId: lastDone && lastDone.dataset.id,
    completed: !!(post && post.completed_at),
    visible: !!(lastBox && lastBox.bottom > box.top + 8 && lastBox.top < box.bottom - 8),
    aboveActive: !!(lastBox && activeBox && lastBox.bottom <= activeBox.top + 2),
    jumpedToTop: feed.scrollTop <= 8 && doneCards.length > 2,
    scrollTop: feed.scrollTop,
  };
});
if (afterOlder.lastName !== 'Sam Rivera' || afterOlder.names[afterOlder.names.length - 2] !== 'Alex Park' || afterOlder.lastId !== 'older-open' || !afterOlder.completed) {
  fail('older-created just-completed post at Done bottom', JSON.stringify(afterOlder));
} else ok('completing an earlier-created post after a later-created post puts it at the bottom of Done');
if (!afterOlder.visible || !afterOlder.aboveActive || afterOlder.jumpedToTop) fail('just-completed post stays visible above Active', JSON.stringify(afterOlder));
else ok('the just-completed post stays visible at the bottom of Done, right above Active');

await page.evaluate(() => {
  const el = document.querySelector('#dsp-feed article[data-id="older-open"]');
  el.querySelector('button[data-act="reopen"]').click();
});
await page.waitForSelector('#undo-confirm');
await page.click('#undo-confirm');
await delay(80);
const afterUndo = await page.evaluate(() => {
  const post = window._dspHandle.getState().posts.find(p => p.id === 'older-open');
  const names = [...document.querySelectorAll('#dsp-feed article[data-band="done"]')].map(node => ((node.querySelector('.dsp-text') || {}).textContent || '').split('\n')[0]);
  return { status: post && post.status, completed: post && post.completed_at, names };
});
if (afterUndo.status !== 'open' || afterUndo.completed || afterUndo.names[afterUndo.names.length - 1] !== 'Alex Park' || afterUndo.names.indexOf('Sam Rivera') >= 0) {
  fail('Undo clears completion and removes the post from Done', JSON.stringify(afterUndo));
} else ok('Undo clears the completion timestamp and returns the post to Active');

await delay(20);
await markPaid('Sam Rivera');
const afterRedo = await page.evaluate(() => {
  const names = [...document.querySelectorAll('#dsp-feed article[data-band="done"]')].map(node => ((node.querySelector('.dsp-text') || {}).textContent || '').split('\n')[0]);
  const post = window._dspHandle.getState().posts.find(p => p.id === 'older-open');
  const last = [...document.querySelectorAll('#dsp-feed article[data-band="done"]')].pop();
  return { names, completed: post && post.completed_at, lastId: last && last.dataset.id };
});
if (afterRedo.names[afterRedo.names.length - 1] !== 'Sam Rivera' || afterRedo.names[afterRedo.names.length - 2] !== 'Alex Park' || afterRedo.lastId !== 'older-open' || !afterRedo.completed) {
  fail('re-complete returns to Done bottom', JSON.stringify(afterRedo));
} else ok('undoing and re-completing puts the post back at the bottom of Done');

await page.evaluate(() => {
  const last = [...document.querySelectorAll('#dsp-feed article[data-band="done"]')].pop();
  const active = document.getElementById('dsp-active');
  if (last) last.scrollIntoView({ block: 'center' });
  if (active) active.scrollIntoView({ block: 'nearest' });
  if (last) last.scrollIntoView({ block: 'center' });
});
await delay(40);
await page.screenshot({ path: path.join(ARTIFACTS, 'dispatch_done_newest_at_bottom_mobile.png') });

await page.click('#dsp-past-days');
await delay(40);
const past = await page.evaluate(() => {
  const names = [...document.querySelectorAll('#dsp-past-list article')].map(node => ((node.querySelector('.dsp-text') || {}).textContent || '').split('\n')[0]);
  return names;
});
if (past.join('|') !== 'Pat Singh|Casey Ng') fail('past days Done chronological', JSON.stringify(past));
else ok('Past days Done lists earliest completed at the top and latest at the bottom');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all done sort ui checks passed');
