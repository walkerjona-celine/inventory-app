/* Browser checks for Deliveries & Returns and Return to Main. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8774;
const ART = '/opt/cursor/artifacts';
mkdirSync(ART, { recursive: true });
const server = spawn('python3', ['-m', 'http.server', String(PORT)], { cwd: ROOT, stdio: 'ignore' });
let failed = 0;
const fail = (name, detail) => { failed++; console.log('FAIL ' + name + (detail ? ' — ' + detail : '')); };
const ok = name => console.log('ok  ' + name);

function waitServer() {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      fetch('http://127.0.0.1:' + PORT + '/scripts/returns_harness.html').then(r => r.ok ? resolve() : retry()).catch(retry);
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
page.on('dialog', async dialog => { await dialog.accept(); });
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/returns_harness.html#/inventory', { waitUntil: 'networkidle0' });

try {
  await page.waitForSelector('[data-h="#/deliveries"]', { timeout: 8000 });
  const inventory = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('#app button.big')].map(b => (b.childNodes[0] && b.childNodes[0].textContent || b.innerText).trim());
    return { text: document.getElementById('app').innerText, buttons };
  });
  if (inventory.buttons.includes('Deliveries & Returns') && !inventory.buttons.includes('New Delivery') && !inventory.buttons.includes('Delivery History'))
    ok('inventory other menu has one Deliveries & Returns button');
  else fail('inventory other menu has one Deliveries & Returns button', JSON.stringify(inventory.buttons));

  await page.click('[data-h="#/deliveries"]');
  await page.waitForSelector('[data-h="#/deliveries/return"]', { timeout: 8000 });
  const hub = await page.evaluate(() => document.getElementById('app').innerText);
  if (/New Delivery/.test(hub) && /Return to Main/.test(hub) && /Delivery History/.test(hub) && /\+4\.00 boxes/.test(hub))
    ok('hub shows New Delivery, Return to Main, and delivery history');
  else fail('hub shows New Delivery, Return to Main, and delivery history', hub);
  await page.screenshot({ path: path.join(ART, 'deliveries_returns_hub.png'), fullPage: true });

  await page.evaluate(() => { location.hash = '#/restock'; });
  await page.waitForFunction(() => /New Delivery/.test(document.getElementById('app').innerText));
  const restock = await page.evaluate(() => document.getElementById('app').innerText);
  if (/New Delivery/.test(restock) && /Save delivery/.test(restock))
    ok('old restock route still opens New Delivery');
  else fail('old restock route still opens New Delivery', restock);

  await page.evaluate(() => { location.hash = '#/deliveries/return'; });
  await page.waitForSelector('#rt-save', { timeout: 8000 });
  const form = await page.evaluate(() => {
    const heads = [...document.querySelectorAll('.grid th')].map(th => th.textContent.trim());
    const text = document.getElementById('app').innerText;
    return {
      heads,
      text,
      hasDate: !!document.getElementById('rt-date'),
      hasNotes: !!document.getElementById('note'),
      hasStorage: /storage|place|location/i.test(text) && /Main|Garage|Minivan/.test(text),
      hasPrice: /price|cost|paid|credited|pending/i.test(text),
    };
  });
  if (form.heads.includes('Boxes') && form.heads.includes('Loose cartons') && form.hasDate && form.hasNotes)
    ok('return form uses the boxes and loose cartons grid with date and notes');
  else fail('return form uses the boxes and loose cartons grid with date and notes', JSON.stringify(form));
  if (!form.hasStorage && !form.hasPrice)
    ok('return form stays lean without storage, price, or status');
  else fail('return form stays lean without storage, price, or status', form.text);

  await page.evaluate(() => {
    const box = document.querySelector('.grid input[data-p="1"][data-k="b"]');
    const loose = document.querySelector('.grid input[data-p="1"][data-k="c"]');
    box.value = '1';
    loose.value = '10';
    box.dispatchEvent(new Event('input', { bubbles: true }));
    loose.dispatchEvent(new Event('input', { bubbles: true }));
    document.getElementById('note').value = 'Sample damaged cartons';
  });
  await page.click('#rt-save');
  await page.waitForFunction(() => location.hash === '#/deliveries' && /Delivery History/.test(document.getElementById('app').innerText) && /-1\.20 boxes/.test(document.getElementById('app').innerText), { timeout: 8000 });
  const afterSave = await page.evaluate(() => ({
    text: document.getElementById('app').innerText,
    stored: window.__store.movements.filter(m => m.source === 'return'),
  }));
  if (/Return/.test(afterSave.text) && /-1\.20 boxes/.test(afterSave.text.replace(/\s+/g, ' ')) && /\+4\.00 boxes/.test(afterSave.text))
    ok('history marks the return as -1.20 boxes beside the delivery');
  else fail('history marks the return as -1.20 boxes beside the delivery', afterSave.text);
  if (afterSave.stored.length === 1 && afterSave.stored[0].move_type === 'adjustment' && Number(afterSave.stored[0].stock_delta) === -1.2 && Number(afterSave.stored[0].loose_cartons) === 10)
    ok('saved return stores adjustment rows with partial boxes');
  else fail('saved return stores adjustment rows with partial boxes', JSON.stringify(afterSave.stored));
  await page.screenshot({ path: path.join(ART, 'deliveries_returns_history.png'), fullPage: true });

  await page.click('.return-row');
  await page.waitForFunction(() => /Return to Main/.test(document.getElementById('app').innerText) && /Edit/.test(document.getElementById('app').innerText));
  const view = await page.evaluate(() => document.getElementById('app').innerText);
  if (/Return/.test(view) && /-1\.20 boxes/.test(view) && /Sample Classic/.test(view))
    ok('return view shows the returned product and minus boxes');
  else fail('return view shows the returned product and minus boxes', view);

  await page.click('[data-h*="/deliveries/return/edit/"]');
  await page.waitForSelector('#rt-save');
  await page.evaluate(() => {
    const box = document.querySelector('.grid input[data-p="1"][data-k="b"]');
    const loose = document.querySelector('.grid input[data-p="1"][data-k="c"]');
    box.value = '2';
    loose.value = '0';
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.click('#rt-save');
  await page.waitForFunction(() => location.hash === '#/deliveries' && /-2\.00 boxes/.test(document.getElementById('app').innerText), { timeout: 8000 });
  const edited = await page.evaluate(() => window.__store.movements.filter(m => m.source === 'return'));
  if (edited.length === 1 && Number(edited[0].quantity_boxes) === 2)
    ok('editing a return replaces the stored quantity');
  else fail('editing a return replaces the stored quantity', JSON.stringify(edited));

  await page.evaluate(() => { location.hash = '#/current'; });
  await page.waitForFunction(() => /Estimated on hand/.test(document.getElementById('app').innerText), { timeout: 8000 });
  const current = await page.evaluate(() => document.getElementById('app').innerText);
  if (/14\.00 boxes/.test(current))
    ok('current box count subtracts the edited return');
  else fail('current box count subtracts the edited return', current);

  await page.evaluate(() => { location.hash = '#/value'; });
  await page.waitForFunction(() => /Total value of product on hand/.test(document.getElementById('app').innerText), { timeout: 8000 });
  const value = await page.evaluate(() => document.getElementById('app').innerText);
  if (/\$160\.00/.test(value) && /14\.00/.test(value))
    ok('current value follows the reduced box count');
  else fail('current value follows the reduced box count', value);

  await page.evaluate(() => { location.hash = '#/moved'; });
  await page.waitForFunction(() => /boxes moved so far/.test(document.getElementById('app').innerText), { timeout: 8000 });
  const moved = await page.evaluate(() => document.getElementById('app').innerText);
  if (/0\.00 boxes moved so far/.test(moved) && /returns/.test(moved))
    ok('boxes moved does not count returned boxes as sold');
  else fail('boxes moved does not count returned boxes as sold', moved);

  await page.evaluate(() => { location.hash = '#/retail'; });
  await page.waitForSelector('[data-h="#/nightend"]', { timeout: 8000 });
  const retail = await page.evaluate(() => document.getElementById('app').innerText);
  if (!/Return to Main/.test(retail) && !/-2\.00 boxes/.test(retail))
    ok('returns stay off Retail Night End');
  else fail('returns stay off Retail Night End', retail);

  await page.evaluate(() => { location.hash = '#/deliveries'; });
  await page.waitForSelector('.return-row');
  await page.click('.return-row');
  await page.waitForSelector('[data-h*="/deliveries/return/edit/"]');
  await page.click('[data-h*="/deliveries/return/edit/"]');
  await page.waitForSelector('#rt-del');
  await page.$eval('#rt-del', el => el.scrollIntoView({ block: 'center' }));
  await page.click('#rt-del');
  await page.waitForFunction(() => location.hash === '#/deliveries' && /Delivery History/.test(document.getElementById('app').innerText) && !document.querySelector('.return-row'), { timeout: 8000 });
  const deleted = await page.evaluate(() => window.__store.movements.filter(m => m.source === 'return'));
  if (!deleted.length)
    ok('deleting a return removes the stored rows');
  else fail('deleting a return removes the stored rows', JSON.stringify(deleted));

  if (errors.length) fail('page errors', errors.join(' | '));
  else ok('no page errors');
} catch (e) {
  fail('returns ui test crashed', e && e.stack ? e.stack : String(e));
}

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
