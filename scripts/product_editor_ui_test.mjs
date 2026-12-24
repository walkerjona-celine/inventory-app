/* Browser checks for the Inventory product list editor. Serves the repo and drives the harness. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8771;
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
      fetch('http://127.0.0.1:' + PORT + '/scripts/product_editor_harness.html').then(r => r.ok ? resolve() : retry()).catch(retry);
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
await page.setViewport({ width: 375, height: 812, isMobile: true, hasTouch: true });
await page.goto('http://127.0.0.1:' + PORT + '/scripts/product_editor_harness.html#/inventory', { waitUntil: 'networkidle0' });

try {
  await page.waitForSelector('#prod-edit-open', { timeout: 8000 });
  const inventory = await page.evaluate(() => document.getElementById('app').innerText);
  if (/Product list/.test(inventory) && !/Change Password/.test(inventory) && !/Unlock editing/.test(inventory))
    ok('inventory tucks the product list under the other buttons');
  else fail('inventory tucks the product list under the other buttons', inventory);
  await page.screenshot({ path: path.join(ART, 'product_editor_inventory_mobile.png'), fullPage: true });

  await page.click('#prod-edit-open');
  await page.waitForSelector('#pe-unlock', { timeout: 8000 });
  const locked = await page.evaluate(() => document.getElementById('app').innerText);
  if (/Review only/.test(locked) && /Alpha Pack/.test(locked) && /River Slim/.test(locked) && !/Add a product/.test(locked))
    ok('product list opens locked after the confirm tap');
  else fail('product list opens locked after the confirm tap', locked);
  await page.screenshot({ path: path.join(ART, 'product_editor_locked_mobile.png'), fullPage: true });

  await page.click('#pe-unlock');
  await page.waitForSelector('#pe-add', { timeout: 8000 });
  const unlocked = await page.evaluate(() => document.getElementById('app').innerText);
  if (/Editing is unlocked/.test(unlocked) && /Add a product/.test(unlocked) && /Archive/.test(unlocked))
    ok('unlock tap opens edit mode');
  else fail('unlock tap opens edit mode', unlocked);

  await page.click('[data-edit="1"]');
  await page.waitForSelector('#pe-save');
  await page.screenshot({ path: path.join(ART, 'product_editor_edit_form_mobile.png'), fullPage: true });
  await page.$eval('#pe-name', el => { el.value = ''; });
  await page.type('#pe-name', 'Alpha Pack Plus');
  await page.$eval('#pe-aliases', el => { el.value = ''; });
  await page.type('#pe-aliases', 'alpha pack box, ap carton, alpha plus');
  await page.click('#pe-save');
  await page.waitForFunction(() => /Alpha Pack Plus/.test(document.getElementById('app').innerText));
  const edited = await page.evaluate(() => ({
    text: document.getElementById('app').innerText,
    row: window.__store.products.find(p => p.id === 1),
    aliases: JSON.parse((window.__store.settings.find(r => r.key === 'products:aliases') || {}).value || '{}'),
  }));
  if (edited.row && edited.row.display_name === 'Alpha Pack Plus' && /alpha plus/.test(edited.text))
    ok('editing a product saves the new name and aliases');
  else fail('editing a product saves the new name and aliases', JSON.stringify(edited));
  await page.screenshot({ path: path.join(ART, 'product_editor_edited_mobile.png'), fullPage: true });

  await page.click('#pe-add');
  await page.waitForSelector('#pe-save');
  await page.click('#pe-save');
  const blank = await page.$eval('#pe-msg', el => el.textContent);
  if (/product name/.test(blank)) ok('blank name is blocked');
  else fail('blank name is blocked', blank);

  await page.type('#pe-name', 'Lake Pack');
  await page.type('#pe-code', 'AP');
  await page.click('#pe-save');
  const dup = await page.$eval('#pe-msg', el => el.textContent);
  if (/already used/.test(dup)) ok('duplicate short code is blocked');
  else fail('duplicate short code is blocked', dup);

  await page.$eval('#pe-code', el => { el.value = ''; });
  await page.type('#pe-code', 'LP');
  await page.type('#pe-aliases', 'lake pack, lp box');
  await page.$eval('#pe-cartons', el => { el.value = '40'; });
  await page.select('#pe-family', 'Regular');
  await page.click('#pe-save');
  await page.waitForFunction(() => /Lake Pack/.test(document.getElementById('app').innerText));
  const added = await page.evaluate(() => window.__store.products.find(p => p.code === 'LP'));
  if (added && added.display_name === 'Lake Pack' && added.cartons_per_box === 40 && added.active)
    ok('adding a product writes the new row');
  else fail('adding a product writes the new row', JSON.stringify(added));

  const aliasHit = await page.evaluate(() => {
    const live = window.__store.products.filter(p => p.active).map(p => ({
      code: p.code,
      display_name: p.display_name,
      active: p.active,
      aliasList: p.code === 'LP' ? ['lake pack', 'lp box'] : (p.id === 1 ? ['alpha pack box', 'ap carton', 'alpha plus'] : []),
      aliasesSaved: true,
    }));
    return {
      lake: DspContacts.suggestComposer('Sam Lee\n2 lp b', [], [], 'Sam Lee\n2 lp b'.length, live).map(h => h.abbrev),
      alpha: ProductCatalog.findByAlias(live.map(p => Object.assign({}, p, { aliasList: p.aliasList })), 'alpha plus'),
    };
  });
  if (aliasHit.lake.indexOf('Lake Pack') >= 0 && aliasHit.alpha && aliasHit.alpha.code === 'AP')
    ok('alias lookup finds the edited and added products');
  else fail('alias lookup finds the edited and added products', JSON.stringify(aliasHit));

  await page.click('[data-archive="2"]');
  await page.waitForFunction(() => /Archived/.test(document.getElementById('app').innerText) && /River Slim/.test(document.getElementById('app').innerText));
  const archived = await page.evaluate(() => {
    const row = window.__store.products.find(p => p.id === 2);
    const move = window.__store.movements.find(m => m.product_id === 1);
    const live = window.__store.products.filter(p => p.active);
    return {
      active: row && row.active,
      stillThere: !!row,
      moveKept: !!(move && move.product_id === 1),
      catalog: DspContacts.productCatalog(window.__store.products).map(p => p.code),
      liveCount: live.length,
    };
  });
  if (archived.stillThere && archived.active === false && archived.moveKept && archived.catalog.indexOf('RS') < 0)
    ok('archive hides the product and keeps history rows');
  else fail('archive hides the product and keeps history rows', JSON.stringify(archived));
  await page.screenshot({ path: path.join(ART, 'product_editor_archived_mobile.png'), fullPage: true });

  await page.click('[data-restore="2"]');
  await page.waitForFunction(() => {
    const row = window.__store.products.find(p => p.id === 2);
    return row && row.active === true;
  });
  const restored = await page.evaluate(() => DspContacts.productCatalog(window.__store.products).map(p => p.code));
  if (restored.indexOf('RS') >= 0) ok('restore puts the product back on the active list');
  else fail('restore puts the product back on the active list', restored.join(','));

  if (errors.length) fail('page errors', errors.join(' | '));
  else ok('no page errors');
} catch (e) {
  fail('ui test crashed', e && e.stack || e);
}

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
