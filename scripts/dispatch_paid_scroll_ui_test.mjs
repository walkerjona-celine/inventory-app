/* Browser checks that Status → Paid keeps the just-completed post visible, plus the ↑ Top pill. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8831;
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

function feedView() {
  const feed = document.getElementById('dsp-feed');
  const active = document.getElementById('dsp-active');
  const done = document.getElementById('dsp-done');
  const jump = document.getElementById('dsp-jump');
  const topBtn = document.getElementById('dsp-top');
  const box = feed.getBoundingClientRect();
  const activeBox = active ? active.getBoundingClientRect() : null;
  const doneBox = done ? done.getBoundingClientRect() : null;
  const maxScroll = Math.max(0, feed.scrollHeight - feed.clientHeight);
  const activeCards = [...feed.querySelectorAll('article[data-band="active"]')];
  const visibleActive = activeCards.filter(card => {
    const r = card.getBoundingClientRect();
    return r.bottom > box.top + 8 && r.top < box.bottom - 8;
  }).length;
  return {
    scrollTop: feed.scrollTop,
    maxScroll,
    nearBottom: maxScroll - feed.scrollTop <= 40,
    canScroll: feed.scrollHeight > feed.clientHeight + 8,
    activeInView: !!(activeBox && activeBox.top <= box.bottom - 8 && activeBox.bottom >= box.top + 8) || visibleActive > 0,
    doneInView: !!(doneBox && doneBox.bottom > box.top + 8 && doneBox.top < box.bottom - 8),
    visibleActive,
    jumpHidden: !jump || jump.hidden,
    jumpText: jump ? jump.textContent.trim() : '',
    topHidden: !topBtn || topBtn.hidden,
    topText: topBtn ? topBtn.textContent.trim() : '',
    topLabel: topBtn ? (topBtn.getAttribute('aria-label') || '') : '',
    overlap: !!(jump && topBtn && !jump.hidden && !topBtn.hidden),
  };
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
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.evaluateOnNewDocument(() => {
  const frozen = Date.parse('2026-12-24T23:30:00.000Z');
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
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-feed');

await page.evaluate(() => {
  const L = DspLogic;
  const st = window._dspHandle.getState();
  const zone = st.timeZone || 'America/Regina';
  const today = L.zoneParts(new Date(), zone).iso;
  const posts = [];
  for (let i = 1; i <= 8; i++) {
    const stamp = L.zonedIso(today + 'T10:' + String(i).padStart(2, '0'), zone);
    posts.push({
      id: 'done-' + i,
      text: 'Closed stop ' + i + '\n2 boxes\n$40',
      status: 'done',
      outcome: 'Paid',
      created_at: stamp,
      updated_at: stamp,
      completed_at: stamp,
      by: 'Lee',
      done_via: 'tap',
    });
  }
  for (let i = 1; i <= 10; i++) {
    const stamp = L.zonedIso(today + 'T14:' + String(i).padStart(2, '0'), zone);
    posts.push({
      id: 'open-' + i,
      text: 'Open stop ' + i + '\n2 boxes\n$40',
      status: 'open',
      created_at: stamp,
      updated_at: stamp,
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

const overflow = await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  return {
    canScroll: feed.scrollHeight > feed.clientHeight + 40,
    done: document.querySelectorAll('#dsp-feed article[data-band="done"]').length,
    active: document.querySelectorAll('#dsp-feed article[data-band="active"]').length,
  };
});
if (!overflow.canScroll || overflow.done < 8 || overflow.active < 10) fail('feed overflows the phone viewport', JSON.stringify(overflow));
else ok('Done and Active posts overflow the 390px feed');

await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  feed.scrollTop = feed.scrollHeight;
  feed.dispatchEvent(new Event('scroll'));
});
await delay(40);
const atBottom = await page.evaluate(feedView);
if (!atBottom.nearBottom || !atBottom.activeInView || atBottom.visibleActive < 1) fail('scrolled to Active bottom', JSON.stringify(atBottom));
else ok('the feed can sit at the bottom of Active');
if (atBottom.topHidden || atBottom.topText !== '↑ Top' || atBottom.topLabel !== '↑ Top' || !atBottom.jumpHidden || atBottom.overlap) fail('↑ Top shows at Active bottom', JSON.stringify(atBottom));
else ok('↑ Top shows at the Active bottom and ↓ Active stays hidden');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article[data-band="active"]')].find(node => /Open stop 10/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="status"]').click();
  [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid').click();
});
await delay(80);
await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
await delay(80);
const afterPaid = await page.evaluate(() => {
  const view = (() => {
    const feed = document.getElementById('dsp-feed');
    const active = document.getElementById('dsp-active');
    const done = document.getElementById('dsp-done');
    const jump = document.getElementById('dsp-jump');
    const box = feed.getBoundingClientRect();
    const activeBox = active ? active.getBoundingClientRect() : null;
    const doneBox = done ? done.getBoundingClientRect() : null;
    const maxScroll = Math.max(0, feed.scrollHeight - feed.clientHeight);
    const paid = [...feed.querySelectorAll('article')].find(node => /Open stop 10/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
    const doneCards = [...feed.querySelectorAll('article[data-band="done"]')];
    const lastDone = doneCards[doneCards.length - 1];
    const activeCards = [...feed.querySelectorAll('article[data-band="active"]')];
    const visibleActive = activeCards.filter(card => {
      const r = card.getBoundingClientRect();
      return r.bottom > box.top + 8 && r.top < box.bottom - 8;
    }).length;
    const paidBox = paid ? paid.getBoundingClientRect() : null;
    return {
      scrollTop: feed.scrollTop,
      maxScroll,
      nearBottom: maxScroll - feed.scrollTop <= 40,
      activeInView: !!(activeBox && activeBox.top <= box.bottom - 8 && activeBox.bottom >= box.top + 8) || activeCards.some(card => {
        const r = card.getBoundingClientRect();
        return r.bottom > box.top + 8 && r.top < box.bottom - 8;
      }),
      doneTopInView: !!(doneBox && doneBox.top >= box.top - 4 && doneBox.top < box.bottom - 8),
      paidVisible: !!(paidBox && paidBox.bottom > box.top + 8 && paidBox.top < box.bottom - 8),
      paidIsLastDone: !!(lastDone && paid && lastDone === paid),
      jumpedToTop: feed.scrollTop <= 8,
      visibleActive,
      jumpHidden: !jump || jump.hidden,
      paidBand: paid && paid.dataset.band,
      remaining: activeCards.length,
    };
  })();
  return view;
});
if (afterPaid.paidBand !== 'done') fail('Paid post moved to Done', JSON.stringify(afterPaid));
else ok('Status Paid moves the completed post into Done');
if (!afterPaid.paidVisible || !afterPaid.paidIsLastDone || afterPaid.jumpedToTop || afterPaid.doneTopInView) {
  fail('Paid keeps the just-completed post visible', JSON.stringify(afterPaid));
} else ok('Status Paid keeps the just-completed post visible at the bottom of Done');

await page.evaluate(async () => {
  window._dspHandle.softRender();
  await window._dspHandle.pull();
});
await delay(80);
const afterRefreshPaid = await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  const box = feed.getBoundingClientRect();
  const paid = [...feed.querySelectorAll('article')].find(node => /Open stop 10/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  const paidBox = paid ? paid.getBoundingClientRect() : null;
  return {
    paidVisible: !!(paidBox && paidBox.bottom > box.top + 8 && paidBox.top < box.bottom - 8),
    jumpedToTop: feed.scrollTop <= 8,
    paidBand: paid && paid.dataset.band,
  };
});
if (!afterRefreshPaid.paidVisible || afterRefreshPaid.jumpedToTop || afterRefreshPaid.paidBand !== 'done') {
  fail('refresh keeps the just-completed post visible', JSON.stringify(afterRefreshPaid));
} else ok('a feed refresh after Paid still keeps the just-completed post visible');

await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  feed.scrollTop = feed.scrollHeight;
  feed.dispatchEvent(new Event('scroll'));
});
await delay(40);
const atActiveBottom = await page.evaluate(feedView);
if (!atActiveBottom.nearBottom || atActiveBottom.topHidden || atActiveBottom.topText !== '↑ Top') {
  fail('↑ Top shows at Active bottom after Paid', JSON.stringify(atActiveBottom));
} else ok('after Paid, scrolling to Active still shows ↑ Top');

await page.click('#dsp-top');
await page.waitForFunction(() => document.getElementById('dsp-feed').scrollTop <= 8, { timeout: 2500 }).catch(() => {});
await delay(40);
const atTop = await page.evaluate(feedView);
if (atTop.scrollTop > 8 || !atTop.doneInView || atTop.jumpHidden || atTop.jumpText !== '↓ Active' || !atTop.topHidden || atTop.overlap) {
  fail('↑ Top jumps to the feed top', JSON.stringify(atTop));
} else ok('↑ Top scrolls to Done and then ↓ Active is the only jump pill');

await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  feed.scrollTop = 0;
  feed.dispatchEvent(new Event('scroll'));
});
await delay(40);
const manualTop = await page.evaluate(feedView);
if (manualTop.scrollTop > 8 || !manualTop.doneInView) fail('manual scroll into Done', JSON.stringify(manualTop));
else ok('manual scrolling up into Done stays put');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article[data-band="done"]')].find(node => /Open stop 10/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="reopen"]').click();
});
await page.waitForSelector('#undo-confirm');
await page.click('#undo-confirm');
await delay(80);
const afterUndo = await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Open stop 10/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  return {
    band: el && el.dataset.band,
    scrollTop: feed.scrollTop,
    doneInView: !!(document.getElementById('dsp-done') && document.getElementById('dsp-done').getBoundingClientRect().bottom > feed.getBoundingClientRect().top + 8),
  };
});
if (afterUndo.band !== 'active') fail('Undo returns the post to Active', JSON.stringify(afterUndo));
else ok('Undo from Done sends the post back to Active');
if (afterUndo.scrollTop > 80) fail('Undo while viewing Done does not yank the feed', JSON.stringify(afterUndo));
else ok('Undo while scrolled in Done keeps the Done section in view');

await page.evaluate(() => {
  const feed = document.getElementById('dsp-feed');
  const before = feed.scrollTop;
  feed.scrollTop = Math.min(feed.scrollHeight, before + 180);
  feed.dispatchEvent(new Event('scroll'));
});
await delay(40);
const afterNudge = await page.evaluate(() => document.getElementById('dsp-feed').scrollTop);
if (afterNudge < 80) fail('manual scroll is not pulled back', String(afterNudge));
else ok('manual scrolling is not fought by the feed');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all ui checks passed');
