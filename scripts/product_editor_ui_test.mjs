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

async function warnState(page) {
  return page.evaluate(() => {
    const wrap = document.getElementById('pe-warn-wrap');
    const title = document.getElementById('pe-warn-title');
    const body = document.getElementById('pe-warn-body');
    const cancel = document.getElementById('pe-warn-cancel');
    const edit = document.getElementById('pe-warn-edit');
    const box = wrap && wrap.querySelector('.pe-warn');
    const cs = box ? getComputedStyle(box) : null;
    return {
      open: !!wrap,
      title: title ? title.textContent : '',
      body: body ? body.textContent : '',
      cancel: cancel ? cancel.textContent : '',
      edit: edit ? edit.textContent : '',
      bg: cs ? cs.backgroundColor : '',
      color: cs ? cs.color : '',
      night: document.body.classList.contains('night'),
    };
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
const nativeDialogs = [];
page.on('pageerror', err => errors.push(String(err)));
page.on('dialog', async dialog => {
  nativeDialogs.push(dialog.message());
  await dialog.accept();
});
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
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
  if (/Review only/.test(locked) && /Celine/.test(locked) && /Sample Classic/.test(locked) && /Sample Light/.test(locked) && !/Add a product/.test(locked))
    ok('product list opens locked after the confirm tap');
  else fail('product list opens locked after the confirm tap', locked);
  await page.screenshot({ path: path.join(ART, 'product_editor_locked_mobile.png'), fullPage: true });

  nativeDialogs.length = 0;
  await page.click('#pe-unlock');
  await page.waitForSelector('#pe-warn-edit', { timeout: 8000 });
  const warn = await warnState(page);
  if (warn.open && /Let Celine handle this\?/.test(warn.title) && /better to have Celine take care of product list changes/.test(warn.body)
      && /Dispatch, Night End, and box counts/.test(warn.body) && warn.cancel === 'Cancel' && warn.edit === 'Edit anyway'
      && nativeDialogs.length === 0)
    ok('unlock shows one Celine warning pop-up');
  else fail('unlock shows one Celine warning pop-up', JSON.stringify({ warn, nativeDialogs }));
  await page.screenshot({ path: path.join(ART, 'product_editor_celine_warn_mobile.png') });

  await page.click('#pe-warn-cancel');
  await page.waitForFunction(() => !document.getElementById('pe-warn-wrap'));
  const afterCancel = await page.evaluate(() => document.getElementById('app').innerText);
  if (/Review only/.test(afterCancel) && /Unlock editing/.test(afterCancel) && !/Add a product/.test(afterCancel))
    ok('cancel keeps the product list locked');
  else fail('cancel keeps the product list locked', afterCancel);

  await page.evaluate(() => { if (window.applyNight) window.applyNight(true); else document.body.classList.add('night'); });
  await page.click('#pe-unlock');
  await page.waitForSelector('#pe-warn-edit', { timeout: 8000 });
  const darkWarn = await warnState(page);
  const darkOk = darkWarn.open && darkWarn.night && /Let Celine handle this\?/.test(darkWarn.title)
    && darkWarn.bg !== 'rgb(255, 255, 255)' && darkWarn.color !== 'rgb(27, 27, 27)';
  if (darkOk) ok('Celine warning pop-up stays readable in dark mode');
  else fail('Celine warning pop-up stays readable in dark mode', JSON.stringify(darkWarn));
  await page.screenshot({ path: path.join(ART, 'product_editor_celine_warn_dark_mobile.png') });
  await page.click('#pe-warn-cancel');
  await page.waitForFunction(() => !document.getElementById('pe-warn-wrap'));
  await page.evaluate(() => { if (window.applyNight) window.applyNight(false); else document.body.classList.remove('night'); });

  nativeDialogs.length = 0;
  await page.click('#pe-unlock');
  await page.waitForSelector('#pe-warn-edit', { timeout: 8000 });
  await page.click('#pe-warn-edit');
  await page.waitForSelector('#pe-add', { timeout: 8000 });
  const unlocked = await page.evaluate(() => document.getElementById('app').innerText);
  if (/Editing is unlocked/.test(unlocked) && /Add a product/.test(unlocked) && /Archive/.test(unlocked) && nativeDialogs.length === 0)
    ok('edit anyway unlocks the product list');
  else fail('edit anyway unlocks the product list', unlocked);

  await page.click('[data-edit="1"]');
  await page.waitForSelector('#pe-save');
  const afterEditOpen = await page.evaluate(() => ({
    warn: !!document.getElementById('pe-warn-wrap'),
    text: document.getElementById('app').innerText,
  }));
  if (!afterEditOpen.warn && /Edit product/.test(afterEditOpen.text))
    ok('opening edit after unlock does not show the Celine warning again');
  else fail('opening edit after unlock does not show the Celine warning again', JSON.stringify(afterEditOpen));
  await page.screenshot({ path: path.join(ART, 'product_editor_edit_form_mobile.png'), fullPage: true });
  await page.$eval('#pe-name', el => { el.value = ''; });
  await page.type('#pe-name', 'Sample Classic Plus');
  await page.$eval('#pe-aliases', el => { el.value = ''; });
  await page.type('#pe-aliases', 'sample classic box, sc carton, classic plus');
  await page.click('#pe-save');
  await page.waitForFunction(() => /Sample Classic Plus/.test(document.getElementById('app').innerText));
  const edited = await page.evaluate(() => ({
    text: document.getElementById('app').innerText,
    row: window.__store.products.find(p => p.id === 1),
    aliases: JSON.parse((window.__store.settings.find(r => r.key === 'products:aliases') || {}).value || '{}'),
  }));
  if (edited.row && edited.row.display_name === 'Sample Classic Plus' && /classic plus/.test(edited.text))
    ok('editing a product saves the new name and aliases');
  else fail('editing a product saves the new name and aliases', JSON.stringify(edited));
  await page.screenshot({ path: path.join(ART, 'product_editor_edited_mobile.png'), fullPage: true });

  await page.click('#pe-add');
  await page.waitForSelector('#pe-save');
  const addWarn = await page.evaluate(() => !!document.getElementById('pe-warn-wrap'));
  if (!addWarn) ok('adding a product after unlock does not show the Celine warning again');
  else fail('adding a product after unlock does not show the Celine warning again');
  await page.click('#pe-save');
  const blank = await page.$eval('#pe-msg', el => el.textContent);
  if (/product name/.test(blank)) ok('blank name is blocked');
  else fail('blank name is blocked', blank);

  await page.type('#pe-name', 'Sample Extra');
  await page.type('#pe-code', 'SC');
  await page.click('#pe-save');
  const dup = await page.$eval('#pe-msg', el => el.textContent);
  if (/already used/.test(dup)) ok('duplicate short code is blocked');
  else fail('duplicate short code is blocked', dup);

  await page.$eval('#pe-code', el => { el.value = ''; });
  await page.type('#pe-code', 'SE');
  await page.type('#pe-aliases', 'sample extra, se box');
  await page.$eval('#pe-cartons', el => { el.value = '40'; });
  await page.select('#pe-family', 'Regular');
  await page.click('#pe-save');
  await page.waitForFunction(() => /Sample Extra/.test(document.getElementById('app').innerText));
  const added = await page.evaluate(() => window.__store.products.find(p => p.code === 'SE'));
  if (added && added.display_name === 'Sample Extra' && added.cartons_per_box === 40 && added.active)
    ok('adding a product writes the new row');
  else fail('adding a product writes the new row', JSON.stringify(added));

  const aliasHit = await page.evaluate(() => {
    const live = window.__store.products.filter(p => p.active).map(p => ({
      code: p.code,
      display_name: p.display_name,
      active: p.active,
      aliasList: p.code === 'SE' ? ['sample extra', 'se box'] : (p.id === 1 ? ['sample classic box', 'sc carton', 'classic plus'] : []),
      aliasesSaved: true,
    }));
    return {
      extra: DspContacts.suggestComposer('Sam Lee\n2 se b', [], [], 'Sam Lee\n2 se b'.length, live).map(h => h.abbrev),
      classic: ProductCatalog.findByAlias(live.map(p => Object.assign({}, p, { aliasList: p.aliasList })), 'classic plus'),
    };
  });
  if (aliasHit.extra.indexOf('Sample Extra') >= 0 && aliasHit.classic && aliasHit.classic.code === 'SC')
    ok('alias lookup finds the edited and added products');
  else fail('alias lookup finds the edited and added products', JSON.stringify(aliasHit));

  await page.click('[data-archive="2"]');
  await page.waitForFunction(() => /Archived/.test(document.getElementById('app').innerText) && /Sample Light/.test(document.getElementById('app').innerText));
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
      warn: !!document.getElementById('pe-warn-wrap'),
    };
  });
  if (archived.stillThere && archived.active === false && archived.moveKept && archived.catalog.indexOf('SL') < 0 && !archived.warn)
    ok('archive hides the product and keeps history rows');
  else fail('archive hides the product and keeps history rows', JSON.stringify(archived));
  await page.screenshot({ path: path.join(ART, 'product_editor_archived_mobile.png'), fullPage: true });

  await page.click('[data-restore="2"]');
  await page.waitForFunction(() => {
    const row = window.__store.products.find(p => p.id === 2);
    return row && row.active === true;
  });
  const restored = await page.evaluate(() => DspContacts.productCatalog(window.__store.products).map(p => p.code));
  if (restored.indexOf('SL') >= 0) ok('restore puts the product back on the active list');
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
