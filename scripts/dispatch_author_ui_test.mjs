/* Browser checks that every Dispatch post records and shows who wrote it. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8794;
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

function cardMeta(page, needle) {
  return page.evaluate(text => {
    const card = [...document.querySelectorAll('#dsp-feed article')].find(el => (el.innerText || '').includes(text));
    const meta = card && card.querySelector('.dsp-meta');
    return meta ? meta.textContent.replace(/\s+/g, ' ').trim() : '';
  }, needle);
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
await page.$eval('#dsp-text', el => { el.value = 'Alex Park\n2 boxes\n$40'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#dsp-post');
await page.waitForFunction(() => [...document.querySelectorAll('#dsp-feed article')].some(el => /Alex Park/.test(el.innerText || '')));
const homeFirst = await cardMeta(page, 'Alex Park');
if (!/^Lee · /.test(homeFirst)) fail('Home then Dispatch still shows the author', homeFirst);
else ok('Home then Dispatch still shows the author');

await page.evaluate(() => {
  localStorage.setItem('depot.lastView', '#/dispatch');
  localStorage.setItem('depot.who', 'Lee');
  localStorage.setItem('depot.whoId', 'u-lee');
});
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForSelector('#dsp-text');
await page.waitForFunction(() => typeof S !== 'undefined' && S.name === 'Lee');
const resumed = await page.evaluate(() => ({
  me: window._dspHandle && window._dspHandle.getState().me,
  name: S.name,
}));
if (resumed.me !== 'Lee' || resumed.name !== 'Lee') fail('Dispatch resume refreshes the signed-in author', JSON.stringify(resumed));
else ok('Dispatch resume refreshes the signed-in author');

await page.$eval('#dsp-text', el => { el.value = 'Sam Rivera\n1 box\n$20'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('#dsp-post');
await page.waitForFunction(() => [...document.querySelectorAll('#dsp-feed article')].some(el => /Sam Rivera/.test(el.innerText || '')));
const resumeMeta = await cardMeta(page, 'Sam Rivera');
const resumeSaved = await page.evaluate(() => {
  const row = window.__store.settings.find(r => {
    try { return /Sam Rivera/.test(JSON.parse(r.value).text || ''); } catch (e) { return false; }
  });
  return row ? JSON.parse(row.value) : null;
});
if (!/^Lee · /.test(resumeMeta)) fail('a post made after opening Dispatch directly still shows the author', resumeMeta);
else ok('a post made after opening Dispatch directly still shows the author');
if (!resumeSaved || resumeSaved.by !== 'Lee' || resumeSaved.by_id !== 'u-lee') fail('Dispatch resume records the author on the saved post', JSON.stringify(resumeSaved));
else ok('Dispatch resume records the author on the saved post');

await page.evaluate(() => {
  const st = window._dspHandle.getState();
  const stamp = new Date().toISOString();
  const post = {
    id: 'nameless-lee',
    text: 'Jordan Hale\n1 box\n$18',
    status: 'open',
    created_at: stamp,
    updated_at: stamp,
    by: '',
    by_id: 'u-lee',
  };
  st.posts.push(post);
  window.__store.settings.push({ key: 'dsp:' + post.id, value: JSON.stringify(post), updated_at: stamp });
  window._dspHandle.refreshAuthor();
});
await page.waitForFunction(() => [...document.querySelectorAll('#dsp-feed article')].some(el => /Jordan Hale/.test(el.innerText || '')));
const recovered = await cardMeta(page, 'Jordan Hale');
if (!/^Lee · /.test(recovered)) fail('a saved post with only the author id still shows the name', recovered);
else ok('a saved post with only the author id still shows the name');

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(el => /Jordan Hale/.test(el.innerText || ''));
  card.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('textarea.dsp-edit');
await page.$eval('textarea.dsp-edit', el => { el.value = 'Jordan Hale\n1 box\n$22'; el.dispatchEvent(new Event('input', { bubbles: true })); });
await page.click('button[data-act="save"]');
await page.waitForFunction(() => [...document.querySelectorAll('#dsp-feed article')].some(el => /Jordan Hale/.test(el.innerText || '') && /\$22/.test(el.innerText || '')));
const edited = await cardMeta(page, 'Jordan Hale');
if (!/^Lee · /.test(edited)) fail('editing a post keeps the author beside the time', edited);
else ok('editing a post keeps the author beside the time');

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(el => /Sam Rivera/.test(el.innerText || ''));
  card.querySelector('button[data-act="status"]').click();
  [...document.querySelectorAll('#dsp-close-menu .dsp-close-opt')].find(btn => btn.dataset.outcome === 'Paid').click();
});
await delay(80);
await page.evaluate(() => { const anyway = document.getElementById('dsp-paid-anyway'); if (anyway) anyway.click(); });
await page.waitForFunction(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(el => /Sam Rivera/.test(el.innerText || ''));
  return card && card.dataset.band === 'done';
});
const paidMeta = await cardMeta(page, 'Sam Rivera');
if (!/^Lee · /.test(paidMeta)) fail('marking Paid keeps the author beside the time', paidMeta);
else ok('marking Paid keeps the author beside the time');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
