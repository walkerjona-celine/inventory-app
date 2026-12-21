/* Browser checks for line-aware composer autocomplete. */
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

async function setComposer(page, value) {
  await page.$eval('#dsp-text', (el, next) => {
    el.value = next;
    el.focus();
    el.setSelectionRange(next.length, next.length);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await delay(40);
}

async function suggestState(page) {
  return page.evaluate(() => ({
    labels: [...document.querySelectorAll('#dsp-suggest .chip')].map(el => el.textContent.trim()),
    kinds: [...document.querySelectorAll('#dsp-suggest .chip')].map(el => el.dataset.kind),
    value: document.getElementById('dsp-text').value,
    caret: document.getElementById('dsp-text').selectionStart,
  }));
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

await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.click('#dsp-cust-add');
await page.waitForSelector('#sheet-first');
await page.type('#sheet-first', 'Pat');
await page.type('.sheet-phone-num', '306-555-0188');
await page.type('#sheet-address', '18 River');
await page.click('#sheet-save');
await page.waitForSelector('.dsp-cust');
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
await page.focus('#dsp-text');

await setComposer(page, 'Pa');
const line1 = await suggestState(page);
if (!line1.labels.some(t => /Pat/.test(t) && /18 River/.test(t))) fail('line 1 customer suggestions', JSON.stringify(line1));
else ok('Line 1 shows customer suggestions with the saved address');
await page.evaluate(() => {
  const chip = [...document.querySelectorAll('#dsp-suggest .chip')].find(el => /Pat/.test(el.textContent) && /18 River/.test(el.textContent));
  if (chip) chip.click();
});
const insertedCustomer = await page.$eval('#dsp-text', el => el.value);
if (!/^Pat\n18 River\n?$/.test(insertedCustomer)) fail('customer insert', insertedCustomer);
else ok('tapping a Line 1 customer suggestion inserts the name and address');

await setComposer(page, 'Pat\n18 River\nPa');
const line2Customer = await suggestState(page);
if (line2Customer.labels.some(t => /Pat/.test(t) && /18 River/.test(t)) || line2Customer.kinds.indexOf('customer') >= 0) fail('line 2 customer suggestions', JSON.stringify(line2Customer));
else ok('Line 2+ never shows customer directory suggestions');

await setComposer(page, 'Pat\n18 River\n2 c');
const qtyC = await suggestState(page);
if (!qtyC.labels.some(t => /\bCF\b/.test(t)) || qtyC.kinds.some(k => k !== 'product')) fail('2 c product suggestions', JSON.stringify(qtyC));
else ok('typing 2 c shows matching product abbreviation choices');
await page.evaluate(() => {
  const chip = [...document.querySelectorAll('#dsp-suggest .chip')].find(el => el.dataset.insert === 'CF');
  if (chip) chip.click();
});
await delay(40);
const afterCf = await suggestState(page);
if (afterCf.value !== 'Pat\n18 River\n2 CF') fail('2 c insert', JSON.stringify(afterCf));
else ok('tapping CF keeps the leading quantity');
if (afterCf.labels.length) fail('suggestions reopened after product tap', JSON.stringify(afterCf));
else ok('tapping a product suggestion does not reopen the list');
if (afterCf.caret !== afterCf.value.length) fail('caret after product insert', JSON.stringify(afterCf));
else ok('product insert leaves the caret at the end of the line');

await setComposer(page, 'Pat\n18 River\ncf');
const bareCf = await suggestState(page);
if (!bareCf.labels.some(t => /\bCF\b/.test(t))) fail('bare cf suggestions', JSON.stringify(bareCf));
else ok('typing cf on a product line suggests CF');

await setComposer(page, 'Pat\n18 River\n1 n');
const oneN = await suggestState(page);
if (!oneN.labels.some(t => /\bNL\b/.test(t) || /\bNF\b/.test(t))) fail('1 n suggestions', JSON.stringify(oneN));
else ok('typing 1 n shows matching N product codes');

await setComposer(page, 'Pat\n18 River\n2 CF\n1 NL\n3 c');
const thirdLine = await suggestState(page);
if (!thirdLine.labels.some(t => /\bC/.test(t)) || thirdLine.kinds.some(k => k !== 'product')) fail('third product line', JSON.stringify(thirdLine));
else ok('a third consecutive product line still suggests abbreviations');

await setComposer(page, 'Pat\n18 River\n2 CF\n1 NL\n3 CO\n$40');
const price = await suggestState(page);
if (price.labels.length) fail('$40 still suggested', JSON.stringify(price));
else ok('typing $40 shows no suggestions');

await setComposer(page, 'Pat\n18 River\n2 CF\n1 NL\n3 CO\n$40\nBack door');
const memo = await suggestState(page);
if (memo.labels.length) fail('memo after price suggested', JSON.stringify(memo));
else ok('directions after a $ price line show no suggestions');

await setComposer(page, 'Pat\n18 River\n2 CF\nBack door');
const directions = await suggestState(page);
if (directions.labels.length) fail('Back door suggested', JSON.stringify(directions));
else ok('multi-word directions show no suggestions');

await setComposer(page, 'Pat\n18 River\n2 CF\n1 n');
await page.keyboard.press('Escape');
await delay(20);
const escaped = await suggestState(page);
if (escaped.labels.length) fail('Escape left suggestions', JSON.stringify(escaped));
else ok('Escape dismisses composer suggestions');

const draftText = 'Pat Ng\n18 River\n2 CF\n1 NL\n$40\nBack door';
await setComposer(page, draftText);
await page.click('#dsp-plus');
await page.click('#dsp-first');
await page.$eval('#dsp-tabs [data-tab="customers"]', el => el.click());
await page.waitForSelector('#dsp-cust-add');
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
const restoredDraft = await page.evaluate(() => ({
  value: document.getElementById('dsp-text').value,
  first: window._dspHandle.getState().composeFirst,
  stored: JSON.parse(localStorage.getItem('depot.dsp.draft') || 'null'),
}));
if (restoredDraft.value !== draftText) fail('draft lost after Contacts', JSON.stringify(restoredDraft));
else ok('Feed restores the exact unsent post after visiting Contacts');
if (!restoredDraft.first || !restoredDraft.stored || restoredDraft.stored.text !== draftText) fail('draft flags or localStorage', JSON.stringify(restoredDraft));
else ok('unsent draft stays in localStorage with the New Customer flag');

await page.$eval('#dsp-tabs [data-tab="map"]', el => el.click());
await page.waitForSelector('#dsp-map');
await page.$eval('#dsp-tabs [data-tab="feed"]', el => el.click());
await page.waitForSelector('#dsp-text');
const afterMap = await page.$eval('#dsp-text', el => el.value);
if (afterMap !== draftText) fail('draft lost after Map', afterMap);
else ok('Feed restores the unsent post after visiting Map');

await page.click('#homeBtn');
await page.waitForSelector('button[data-h="#/dispatch"]');
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');
const afterLeave = await page.$eval('#dsp-text', el => el.value);
if (afterLeave !== draftText) fail('draft lost after leaving Dispatch', afterLeave);
else ok('returning to Dispatch restores the unsent post');

await page.reload({ waitUntil: 'networkidle0' });
await page.waitForFunction(() => typeof viewDispatch === 'function' && (document.getElementById('dsp-tabs') || [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch')));
if (!(await page.$('#dsp-tabs'))) await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');
const afterReload = await page.$eval('#dsp-text', el => el.value);
if (afterReload !== draftText) fail('draft lost after reload', afterReload);
else ok('page reload restores the unsent post from localStorage');

await page.click('#dsp-post');
await delay(80);
const afterPost = await page.evaluate(() => ({
  value: document.getElementById('dsp-text').value,
  stored: localStorage.getItem('depot.dsp.draft'),
  posted: [...document.querySelectorAll('#dsp-feed .dsp-text')].some(el => el.textContent === 'Pat Ng\n18 River\n2 CF\n1 NL\n$40\nBack door'),
}));
if (afterPost.value || afterPost.stored || !afterPost.posted) fail('post did not clear draft', JSON.stringify(afterPost));
else ok('posting clears the composer draft and localStorage');

await setComposer(page, 'temporary draft');
await setComposer(page, '');
const cleared = await page.evaluate(() => localStorage.getItem('depot.dsp.draft'));
if (cleared) fail('cleared textarea kept draft', cleared);
else ok('clearing the textarea removes the saved draft');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all composer ui checks passed');
