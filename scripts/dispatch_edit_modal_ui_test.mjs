/* Edit post hides the bottom composer and keeps Save and Cancel on screen. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8788;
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
await page.waitForSelector('#dsp-text');

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(80);
}

function composerProbe() {
  const compose = document.getElementById('dsp-compose');
  const post = document.getElementById('dsp-post');
  const plus = document.getElementById('dsp-plus');
  const field = document.getElementById('dsp-text');
  const style = compose ? getComputedStyle(compose) : null;
  const rect = el => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { w: r.width, h: r.height, top: r.top, left: r.left, right: r.right, bottom: r.bottom, rects: el.getClientRects().length };
  };
  const shown = el => {
    if (!el || el.hidden) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width >= 2 && r.height >= 2 && el.getClientRects().length > 0;
  };
  return {
    display: style ? style.display : '',
    hidden: !!(compose && compose.hidden),
    inert: !!(compose && compose.inert),
    ariaHidden: compose ? compose.getAttribute('aria-hidden') : '',
    editOpen: document.body.classList.contains('dsp-edit-open'),
    sheetOpen: document.body.classList.contains('dsp-sheet-open'),
    postShown: shown(post),
    plusShown: shown(plus),
    fieldShown: shown(field),
    post: rect(post),
    plus: rect(plus),
    field: rect(field),
  };
}

function editProbe() {
  const dialog = document.getElementById('dsp-edit-dialog');
  const backdrop = document.getElementById('dsp-edit-backdrop');
  const save = dialog && dialog.querySelector('.dsp-actions button[data-act="save"]');
  const cancel = dialog && dialog.querySelector('.dsp-actions button[data-act="cancel"]');
  const close = document.getElementById('dsp-edit-close');
  const box = el => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height };
  };
  const hit = (x, y) => {
    const el = document.elementFromPoint(x, y);
    if (!el) return '';
    if (el.id) return '#' + el.id;
    const act = el.getAttribute && el.getAttribute('data-act');
    if (act) return 'act:' + act;
    return el.tagName.toLowerCase();
  };
  const mid = r => r ? { x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 } : null;
  const saveBox = box(save);
  const cancelBox = box(cancel);
  const dialogBox = box(dialog);
  const backdropBox = box(backdrop);
  const frame = window.__dspVisibleFrame && window.__dspVisibleFrame.height
    ? { w: window.__dspVisibleFrame.width, h: window.__dspVisibleFrame.height, top: window.__dspVisibleFrame.top || 0 }
    : { w: window.innerWidth, h: window.innerHeight, top: 0 };
  const inside = (r, view) => !!(r && r.top >= view.top - 1 && r.bottom <= view.top + view.h + 1 && r.left >= -1 && r.right <= view.w + 1 && r.h >= 48 && r.w >= 48);
  const overlap = (a, b) => !!(a && b && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1);
  const saveMid = mid(saveBox);
  const cancelMid = mid(cancelBox);
  return {
    title: dialog ? (dialog.getAttribute('aria-label') || '') : '',
    modal: dialog ? dialog.getAttribute('aria-modal') : '',
    backdrop: backdropBox,
    dialog: dialogBox,
    save: saveBox,
    cancel: cancelBox,
    close: box(close),
    frame,
    saveInside: inside(saveBox, frame),
    cancelInside: inside(cancelBox, frame),
    dialogInside: !!(dialogBox && dialogBox.bottom <= frame.top + frame.h + 1 && dialogBox.top >= frame.top - 1),
    overlap: overlap(saveBox, cancelBox),
    saveHit: saveMid ? hit(saveMid.x, saveMid.y) : '',
    cancelHit: cancelMid ? hit(cancelMid.x, cancelMid.y) : '',
    cornerHit: hit(2, 2),
    postHit: hit(frame.w - 24, frame.top + frame.h - 24),
    zBackdrop: backdrop ? getComputedStyle(backdrop).zIndex : '',
    zDialog: dialog ? getComputedStyle(dialog).zIndex : '',
  };
}

async function openEdit() {
  await page.evaluate(() => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '') === 'Customer A\n$20');
    el.querySelector('button[data-act="more"]').click();
  });
  await page.waitForSelector('#dsp-sheet [data-act="edit"]');
  await page.click('#dsp-sheet [data-act="edit"]');
  await page.waitForSelector('#dsp-edit-dialog textarea.dsp-edit');
}

await post('Customer A\n$20');
const before = await page.evaluate(composerProbe);
if (before.display === 'none' || !before.postShown || before.post.h < 44) fail('composer visible before edit', JSON.stringify(before));
else ok('composer bar is visible before Edit post');

await openEdit();
const openedComposer = await page.evaluate(composerProbe);
const edit = await page.evaluate(editProbe);
if (openedComposer.display !== 'none' || !openedComposer.hidden || !openedComposer.inert || openedComposer.ariaHidden !== 'true' || openedComposer.postShown || openedComposer.plusShown || openedComposer.fieldShown || !openedComposer.editOpen) {
  fail('composer hidden while Edit post is open', JSON.stringify(openedComposer));
} else ok('Edit post hides the composer bar, plus, field, and Post button');
const backdropCovers = edit.backdrop && edit.backdrop.left <= 0 && edit.backdrop.top <= 0 && edit.backdrop.right >= 374 && edit.backdrop.bottom >= 811;
if (!backdropCovers || edit.cornerHit !== '#dsp-edit-backdrop' || Number(edit.zBackdrop) < 8 || Number(edit.zDialog) <= Number(edit.zBackdrop)) {
  fail('edit backdrop covers the viewport', JSON.stringify(edit));
} else ok('Edit post backdrop covers the viewport above the page and composer');
if (!edit.saveInside || !edit.cancelInside || edit.overlap || edit.saveHit !== 'act:save' || edit.cancelHit !== 'act:cancel' || edit.postHit === '#dsp-post' || edit.title !== 'Edit post') {
  fail('Save and Cancel stay tappable', JSON.stringify(edit));
} else ok('Save and Cancel are on screen, separated, and receive the tap');

await page.evaluate(() => {
  window.__dspVisibleFrame = { top: 0, left: 0, width: window.innerWidth, height: 360 };
  window.dispatchEvent(new Event('resize'));
});
await delay(30);
const keyboard = await page.evaluate(editProbe);
const stillHidden = await page.evaluate(composerProbe);
if (!keyboard.saveInside || !keyboard.cancelInside || !keyboard.dialogInside || keyboard.overlap || keyboard.saveHit !== 'act:save' || keyboard.cancelHit !== 'act:cancel' || stillHidden.display !== 'none' || stillHidden.postShown) {
  fail('Save and Cancel above the keyboard', JSON.stringify({ keyboard, stillHidden }));
} else ok('Save and Cancel stay inside the visible area when the keyboard is up');
await page.evaluate(() => {
  delete window.__dspVisibleFrame;
  window.dispatchEvent(new Event('resize'));
});

await page.click('#dsp-edit-dialog .dsp-actions button[data-act="cancel"]');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
const afterCancel = await page.evaluate(composerProbe);
const textAfterCancel = await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  return el ? el.querySelector('.dsp-text').textContent : '';
});
if (afterCancel.display === 'none' || afterCancel.hidden || afterCancel.inert || !afterCancel.postShown || afterCancel.post.h < 44 || afterCancel.editOpen || textAfterCancel !== 'Customer A\n$20') {
  fail('Cancel restores the composer', JSON.stringify({ afterCancel, textAfterCancel }));
} else ok('Cancel closes Edit post and brings the Post button back');

await openEdit();
await page.keyboard.press('Escape');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
const afterEsc = await page.evaluate(composerProbe);
if (afterEsc.display === 'none' || !afterEsc.postShown || afterEsc.editOpen) fail('Escape restores the composer', JSON.stringify(afterEsc));
else ok('Escape closes Edit post and restores the composer');

await openEdit();
const corner = await page.evaluate(() => {
  const el = document.elementFromPoint(2, 2);
  return el ? el.id : '';
});
if (corner !== 'dsp-edit-backdrop') fail('backdrop is the top-left hit target', corner);
else {
  await page.mouse.click(2, 2);
  await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
  const afterBackdrop = await page.evaluate(composerProbe);
  if (afterBackdrop.display === 'none' || !afterBackdrop.postShown) fail('backdrop tap restores the composer', JSON.stringify(afterBackdrop));
  else ok('tapping the backdrop closes Edit post and restores the composer');
}

await openEdit();
await page.click('#dsp-edit-close');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
const afterClose = await page.evaluate(composerProbe);
if (afterClose.display === 'none' || !afterClose.postShown || afterClose.editOpen) fail('close button restores the composer', JSON.stringify(afterClose));
else ok('the close button closes Edit post and restores the composer');

await openEdit();
await page.$eval('textarea.dsp-edit', el => { el.value = 'Customer A\n$24'; });
await page.click('#dsp-edit-dialog button[data-act="save"]');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
await delay(80);
const afterSave = {
  probe: await page.evaluate(composerProbe),
  text: await page.evaluate(() => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
    return el ? el.querySelector('.dsp-text').textContent : '';
  }),
};
if (afterSave.probe.display === 'none' || !afterSave.probe.postShown || afterSave.probe.editOpen || afterSave.text !== 'Customer A\n$24') {
  fail('Save restores the composer', JSON.stringify(afterSave));
} else ok('Save closes Edit post, keeps the new text, and restores the composer');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet');
const sheetHidden = await page.evaluate(composerProbe);
if (sheetHidden.display !== 'none' || sheetHidden.postShown || !sheetHidden.sheetOpen || !sheetHidden.hidden || !sheetHidden.inert) {
  fail('post actions sheet hides the composer', JSON.stringify(sheetHidden));
} else ok('the post actions sheet hides the composer bar');
await page.click('#sheet-close');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
const afterSheet = await page.evaluate(composerProbe);
if (afterSheet.display === 'none' || !afterSheet.postShown || afterSheet.sheetOpen) fail('closing post actions restores the composer', JSON.stringify(afterSheet));
else ok('closing the post actions sheet restores the composer');

await page.click('#dsp-plus');
await page.click('#dsp-park');
await page.waitForSelector('#dsp-sheet #sheet-close');
const parkHidden = await page.evaluate(composerProbe);
if (parkHidden.display !== 'none' || parkHidden.postShown || !parkHidden.sheetOpen) fail('future post sheet hides the composer', JSON.stringify(parkHidden));
else ok('the Future Post sheet hides the composer bar');
await page.click('#sheet-close');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
const afterPark = await page.evaluate(composerProbe);
if (afterPark.display === 'none' || !afterPark.postShown) fail('closing Future Post restores the composer', JSON.stringify(afterPark));
else ok('closing the Future Post sheet restores the composer');

await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="insert-above"]');
await page.click('#dsp-sheet [data-act="insert-above"]');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
const insertOpen = await page.evaluate(composerProbe);
if (insertOpen.display === 'none' || !insertOpen.postShown || insertOpen.hidden || !insertOpen.fieldShown) {
  fail('insert keeps the composer', JSON.stringify(insertOpen));
} else ok('Insert post above keeps the composer bar visible');

await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await delay(40);
await page.evaluate(() => {
  const el = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  el.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet [data-act="edit"]');
await page.click('#dsp-sheet [data-act="edit"]');
await page.waitForSelector('#dsp-edit-dialog textarea.dsp-edit');
const overflow = await page.evaluate(() => {
  const dialog = document.getElementById('dsp-edit-dialog');
  const body = dialog && dialog.querySelector('.dsp-edit-body');
  const tools = dialog && dialog.querySelector('.dsp-edit-tools');
  const wrap = document.getElementById('dsp-edit-wrap');
  const box = el => el ? { scroll: el.scrollWidth, client: el.clientWidth } : null;
  return {
    dialog: box(dialog),
    body: box(body),
    tools: box(tools),
    wrap: box(wrap),
    page: { scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth },
  };
});
const noSideScroll = part => part && part.scroll <= part.client + 1;
if (!noSideScroll(overflow.dialog) || !noSideScroll(overflow.body) || !noSideScroll(overflow.tools) || !noSideScroll(overflow.wrap) || !noSideScroll(overflow.page))
  fail('Edit post has no side-to-side scroll at 390px', JSON.stringify(overflow));
else ok('Edit post stays within the 390px phone width with no side-to-side scroll');

await page.$eval('textarea.dsp-edit', el => {
  el.value = 'Alex Park\n3 bl';
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await delay(40);
const editChips = await page.evaluate(() => [...document.querySelectorAll('#dsp-edit-suggest .chip')].map(el => ({
  insert: el.dataset.insert,
  label: el.textContent.trim(),
})));
if (!editChips.some(c => c.insert === 'BL')) fail('Edit post shows a BL product bubble for 3 bl', JSON.stringify(editChips));
else ok('typing 3 bl in Edit post shows the BL product bubble');

await page.evaluate(() => {
  const ta = document.querySelector('textarea.dsp-edit');
  const chip = [...document.querySelectorAll('#dsp-edit-suggest .chip')].find(el => el.dataset.insert === 'BL');
  if (ta) ta.blur();
  if (!chip) return;
  const r = chip.getBoundingClientRect();
  const x = (r.left + r.right) / 2;
  const y = (r.top + r.bottom) / 2;
  const opts = { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', clientX: x, clientY: y };
  chip.dispatchEvent(new PointerEvent('pointerdown', opts));
  chip.dispatchEvent(new PointerEvent('pointerup', opts));
});
await delay(40);
const afterTouchTap = await page.$eval('textarea.dsp-edit', el => el.value);
if (afterTouchTap !== 'Alex Park\n3 BL') fail('iPhone-style tap inserts BL in Edit post', afterTouchTap);
else ok('tapping the BL bubble in Edit post inserts BL on the first tap');

await page.$eval('textarea.dsp-edit', el => {
  el.value = 'Alex Park\n2 co';
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await delay(40);
await page.evaluate(() => {
  const chip = [...document.querySelectorAll('#dsp-edit-suggest .chip')].find(el => el.dataset.insert === 'CO');
  if (chip) chip.click();
});
await delay(40);
const afterClickTap = await page.$eval('textarea.dsp-edit', el => el.value);
if (afterClickTap !== 'Alex Park\n2 CO') fail('click tap inserts CO in Edit post', afterClickTap);
else ok('tapping the CO bubble in Edit post still works with a click');

await page.click('#dsp-edit-dialog .dsp-actions button[data-act="cancel"]');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));

await page.focus('#dsp-text');
await page.$eval('#dsp-text', el => {
  el.value = 'Alex Park\n3 bl';
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await delay(40);
await page.evaluate(() => {
  const ta = document.getElementById('dsp-text');
  const chip = [...document.querySelectorAll('#dsp-suggest .chip')].find(el => el.dataset.insert === 'BL');
  if (ta) ta.blur();
  if (!chip) return;
  const r = chip.getBoundingClientRect();
  const x = (r.left + r.right) / 2;
  const y = (r.top + r.bottom) / 2;
  const opts = { bubbles: true, cancelable: true, pointerId: 2, pointerType: 'touch', clientX: x, clientY: y };
  chip.dispatchEvent(new PointerEvent('pointerdown', opts));
  chip.dispatchEvent(new PointerEvent('pointerup', opts));
});
await delay(40);
const composerInsert = await page.$eval('#dsp-text', el => el.value);
if (composerInsert !== 'Alex Park\n3 BL') fail('iPhone-style tap inserts BL in the composer', composerInsert);
else ok('tapping the BL bubble in the composer inserts BL on the first tap');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all edit modal ui checks passed');
