/* Browser checks for Retail Night End notes. Serves the repo and drives the harness. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8767;
const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
let failed = 0;
const fail = (name, detail) => { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); };
const ok = name => console.log('ok  ' + name);

function waitServer() {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      fetch('http://127.0.0.1:' + PORT + '/scripts/nightend_notes_harness.html').then(r => r.ok ? resolve() : retry()).catch(retry);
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
const errors = [];
page.on('pageerror', err => errors.push(String(err)));
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/nightend_notes_harness.html#/retail', { waitUntil: 'networkidle0' });

try {
  await page.waitForSelector('[data-h="#/nightend/notes"]', { timeout: 8000 });
  const retail = await page.evaluate(() => document.getElementById('app').innerText);
  if (/Notes/.test(retail) && /Today's notes/.test(retail)) ok('retail menu shows Notes and today\'s notes before Night End closes');
  else fail('retail menu shows Notes and today\'s notes before Night End closes', retail);

  await page.click('[data-h="#/nightend/notes"]');
  await page.waitForFunction(() => /Last 3 days/.test(document.getElementById('app').innerText));
  const notesPage = await page.evaluate(() => document.getElementById('app').innerText);
  if (/Today/.test(notesPage) && /Yesterday/.test(notesPage) && /The day before/.test(notesPage) && /Every day with notes/.test(notesPage))
    ok('notes list shows today, yesterday, the day before, and every saved day');
  else fail('notes list shows today, yesterday, the day before, and every saved day', notesPage);
  if (/Drawer counted twice after pickup/.test(notesPage)) ok('notes list shows the saved note snippet');
  else fail('notes list shows the saved note snippet', notesPage);

  const today = await page.evaluate(() => {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  });
  await page.evaluate(d => { location.hash = '#/nightend/' + d; }, today);
  await page.waitForSelector('.ne-notes');
  const todayView = await page.evaluate(() => ({
    text: document.getElementById('app').innerText,
    post: !!document.querySelector('.ne-post'),
  }));
  if (/No Night End for this day/.test(todayView.text) && /Notes/.test(todayView.text) && !todayView.post)
    ok('today opens for notes before a Night End row exists');
  else fail('today opens for notes before a Night End row exists', todayView.text);

  await page.click('#ne-notes-edit');
  await page.waitForSelector('#ne-notes-text');
  const box = await page.$eval('#ne-notes-text', el => ({ font: getComputedStyle(el).fontSize, minH: el.getBoundingClientRect().height }));
  if (parseFloat(box.font) >= 16 && box.minH >= 120) ok('notes textarea stays iPhone friendly');
  else fail('notes textarea stays iPhone friendly', JSON.stringify(box));
  await page.type('#ne-notes-text', "Cash taken from today's drawer for an earlier amount owed.");
  await page.click('#ne-notes-save');
  await page.waitForSelector('.ne-notes-body');
  const saved = await page.evaluate(d => {
    const row = window.__store.settings.find(r => r.key === 'ne:notes:' + d);
    return { body: document.querySelector('.ne-notes-body')?.textContent || '', row, keys: window.__store.settings.map(r => r.key) };
  }, today);
  let parsed = null;
  try { parsed = JSON.parse(saved.row && saved.row.value); } catch (e) { parsed = null; }
  if (/Cash taken from today's drawer/.test(saved.body) && parsed && parsed.business_date === today && parsed.updated_by === 'Lee' && parsed.text)
    ok('saving notes writes ne:notes:YYYY-MM-DD JSON');
  else fail('saving notes writes ne:notes:YYYY-MM-DD JSON', JSON.stringify(saved));
  if (saved.keys.includes('dsp:keep') && saved.keys.some(k => k.indexOf('access:role:') === 0))
    ok('notes writes leave dsp and access keys alone');
  else fail('notes writes leave dsp and access keys alone', saved.keys.join(','));

  const yday = await page.evaluate(() => {
    const d = new Date();
    const iso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const x = new Date(iso + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() - 1); return x.toISOString().slice(0, 10);
  });
  await page.evaluate(d => { location.hash = '#/nightend/' + d; }, yday);
  await page.waitForSelector('.ne-post');
  const posted = await page.evaluate(() => document.querySelector('.ne-post').textContent);
  if (posted === 'Night End\nTotal Collected $120.50\nRetail boxes out 3.00') ok('Night End post text stays unchanged above Notes');
  else fail('Night End post text stays unchanged above Notes', posted);

  await page.click('#ne-notes-edit');
  await page.waitForSelector('#ne-notes-text');
  await page.type('#ne-notes-text', 'Pickup happened after close.');
  await page.click('#ne-notes-save');
  await page.waitForSelector('.ne-notes-body');
  await page.click('#ne-notes-edit');
  await page.waitForSelector('#ne-notes-text');
  await page.evaluate(() => { document.getElementById('ne-notes-text').value = '   '; });
  await page.click('#ne-notes-save');
  await page.waitForFunction(() => /No notes yet/.test(document.getElementById('app').innerText));
  const cleared = await page.evaluate(d => window.__store.settings.some(r => r.key === 'ne:notes:' + d), yday);
  if (!cleared) ok('clearing notes deletes the day key so no badge remains');
  else fail('clearing notes deletes the day key so no badge remains');

  await page.evaluate(() => { location.hash = '#/nightend'; });
  await page.waitForSelector('.ne-day');
  const hist = await page.evaluate(() => ({
    badges: document.querySelectorAll('.ne-notes-badge').length,
    missing: [...document.querySelectorAll('.ne-missing')].map(el => el.tagName + ':' + el.innerText),
  }));
  if (hist.badges >= 1) ok('history badges days that have notes');
  else fail('history badges days that have notes', JSON.stringify(hist));
  if (hist.missing.some(x => x.startsWith('BUTTON'))) ok('days without a Night End still open for notes');
  else fail('days without a Night End still open for notes', JSON.stringify(hist.missing));

  await page.evaluate(() => { document.body.classList.add('night'); location.hash = '#/retail'; });
  await delay(200);
  await page.evaluate(d => { location.hash = '#/nightend/' + d; }, today);
  await page.waitForSelector('.ne-notes');
  await page.click('#ne-notes-edit');
  await page.waitForSelector('#ne-notes-text');
  const night = await page.evaluate(() => {
    const ta = document.getElementById('ne-notes-text');
    const cs = getComputedStyle(ta);
    return { bg: cs.backgroundColor, color: cs.color, night: document.body.classList.contains('night') };
  });
  if (night.night && night.bg !== 'rgb(255, 255, 255)') ok('night mode keeps the notes editor readable');
  else fail('night mode keeps the notes editor readable', JSON.stringify(night));

  if (!errors.length) ok('no page errors');
  else fail('no page errors', errors.join(' | '));
} catch (e) {
  fail('notes ui flow', String(e && e.message || e));
}

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all notes ui checks passed');
