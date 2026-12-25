/* Browser checks for Dispatch photo attachments, lightbox, and active links. */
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
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');

async function attachSamplePhoto(selector) {
  await page.$eval(selector, async el => {
    const canvas = document.createElement('canvas');
    canvas.width = 1600;
    canvas.height = 900;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#1f3a5f';
    ctx.fillRect(0, 0, 1600, 900);
    ctx.fillStyle = '#fff';
    ctx.font = '48px sans-serif';
    ctx.fillText('RECEIPT 42', 40, 80);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    const file = new File([blob], 'receipt.jpg', { type: 'image/jpeg' });
    const dt = new DataTransfer();
    dt.items.add(file);
    el.files = dt.files;
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await delay(250);
}

await page.$eval('#dsp-text', el => {
  el.value = 'See https://maps.app.goo.gl/abcd and geo:52.1300,-106.6700.';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-post');
await delay(120);

const links = await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(el => /maps\.app\.goo\.gl/.test(el.textContent || ''));
  const anchors = [...(card ? card.querySelectorAll('a.dsp-url-link') : [])].map(a => ({
    href: a.getAttribute('href'),
    target: a.getAttribute('target'),
    rel: a.getAttribute('rel'),
    text: a.textContent,
  }));
  return { found: !!card, anchors, sheet: !!document.getElementById('dsp-sheet') };
});
if (links.found && links.anchors.length >= 2 && links.anchors.every(a => a.target === '_blank' && /noopener/.test(a.rel) && /noreferrer/.test(a.rel))) ok('post card renders tappable maps and geo links');
else fail('post card renders tappable maps and geo links', JSON.stringify(links));

await page.evaluate(() => {
  const a = document.querySelector('#dsp-feed a.dsp-url-link');
  a.addEventListener('click', e => e.preventDefault(), { once: true });
  a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
});
await delay(80);
const sheetAfterLink = await page.evaluate(() => !!document.getElementById('dsp-sheet'));
if (!sheetAfterLink) ok('tapping a post link does not open the action sheet');
else fail('tapping a post link does not open the action sheet');

await page.$eval('#dsp-text', el => {
  el.value = 'Pat\n18 River\n306-555-0123\n2 co';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-post');
await delay(120);
const phoneLink = await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(el => /Pat/.test(el.textContent || '') && el.querySelector('[data-phone-act="text"]'));
  const a = card && card.querySelector('[data-phone-act="text"]');
  return {
    found: !!card,
    href: a && a.getAttribute('data-phone-act'),
    text: a && a.getAttribute('aria-label'),
    sheet: !!document.getElementById('dsp-sheet'),
    bodyPhone: /306-555-0123/.test((card && card.querySelector('.dsp-text') && card.querySelector('.dsp-text').textContent) || ''),
  };
});
if (phoneLink.found && phoneLink.href === 'text' && phoneLink.text === 'Text' && !phoneLink.bodyPhone) ok('post card renders compact Text and Call icons');
else fail('post card renders compact Text and Call icons', JSON.stringify(phoneLink));

await page.evaluate(() => {
  const a = document.querySelector('#dsp-feed [data-phone-act="text"]');
  a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
});
await delay(80);
const sheetAfterPhone = await page.evaluate(() => !!document.getElementById('dsp-sheet'));
const callSheetAfterPhone = await page.evaluate(() => {
  const sheet = document.getElementById('dsp-sheet');
  return {
    open: !!sheet,
    call: !!(sheet && /Call \/ Text/.test(sheet.textContent || '')),
    actions: !!(sheet && /Post actions/.test(sheet.textContent || '')),
  };
});
if (callSheetAfterPhone.open && callSheetAfterPhone.call && !callSheetAfterPhone.actions) ok('tapping a post phone link opens the Call / Text sheet');
else fail('tapping a post phone link opens the Call / Text sheet', JSON.stringify(callSheetAfterPhone));
await page.click('#dsp-sheet #sheet-close');
await delay(60);
const callSheetClosed = await page.evaluate(() => !document.getElementById('dsp-sheet'));
if (callSheetClosed) ok('Call / Text sheet closes from the top button');
else fail('Call / Text sheet closes from the top button');

await attachSamplePhoto('#dsp-photo-file');
const composeThumbs = await page.evaluate(() => document.querySelectorAll('#dsp-compose-photos .dsp-photo-thumb').length);
if (composeThumbs === 1) ok('composer shows a photo thumbnail');
else fail('composer shows a photo thumbnail', String(composeThumbs));

await page.click('#dsp-post');
await delay(200);
const photoPost = await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(el => el.querySelector('.dsp-photo-thumb') && !(el.querySelector('.dsp-text') || {}).textContent.trim());
  const img = card && card.querySelector('img[data-photo-id]');
  const keys = (window.__store.settings || []).map(r => r.key);
  const posts = (window.__store.settings || []).filter(r => String(r.key).indexOf('dsp:') === 0 && String(r.key).indexOf('dsp:cust:') !== 0 && String(r.key).indexOf('dsp:meet:') !== 0).map(r => {
    try { return JSON.parse(r.value); } catch (e) { return null; }
  }).filter(Boolean);
  const post = posts.find(p => Array.isArray(p.photos) && p.photos.length);
  return {
    card: !!card,
    src: img && String(img.getAttribute('src') || '').slice(0, 32),
    mediaKeys: keys.filter(k => String(k).indexOf('media:dsp:') === 0),
    dspLikeHitsMedia: keys.filter(k => String(k).indexOf('dsp:') === 0 && String(k).indexOf('media:') === 0),
    photoRefs: post && post.photos,
    postHasData: !!(post && JSON.stringify(post).indexOf('data:image') >= 0),
  };
});
if (photoPost.card && photoPost.mediaKeys.length && photoPost.photoRefs && photoPost.photoRefs.length && !photoPost.postHasData && !photoPost.dspLikeHitsMedia.length) {
  ok('photo-only post stores refs on the post and bytes under media:dsp');
} else fail('photo-only post stores refs on the post and bytes under media:dsp', JSON.stringify(photoPost));

await page.waitForFunction(() => {
  const img = document.querySelector('#dsp-feed img[data-photo-id]');
  return img && img.getAttribute('src') && img.getAttribute('src').indexOf('data:image') === 0;
}, { timeout: 4000 }).catch(() => {});
const thumbSrc = await page.$eval('#dsp-feed img[data-photo-id]', el => el.getAttribute('src') || '');
if (thumbSrc.indexOf('data:image') === 0) ok('feed lazy-loads the photo thumbnail');
else fail('feed lazy-loads the photo thumbnail', thumbSrc.slice(0, 40));

await page.click('#dsp-feed .dsp-photo-thumb');
await page.waitForSelector('#dsp-lightbox');
const lightbox = await page.evaluate(() => {
  const box = document.getElementById('dsp-lightbox');
  const close = box && box.querySelector('.dsp-lightbox-close');
  const img = box && box.querySelector('img');
  return {
    onBody: !!(box && box.parentNode === document.body),
    close: !!(close && close.getBoundingClientRect().width >= 44),
    src: img && img.getAttribute('src') || '',
    z: box ? Number(getComputedStyle(box).zIndex) : 0,
  };
});
if (lightbox.onBody && lightbox.close && lightbox.src.indexOf('data:image') === 0 && lightbox.z >= 10040) ok('thumbnail opens a body-mounted lightbox with a close button');
else fail('thumbnail opens a body-mounted lightbox with a close button', JSON.stringify(lightbox));

await page.click('#dsp-lightbox .dsp-lightbox-close');
await delay(60);
const closed = await page.evaluate(() => !document.getElementById('dsp-lightbox'));
if (closed) ok('lightbox close button dismisses the viewer');
else fail('lightbox close button dismisses the viewer');

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(el => el.querySelector('.dsp-photo-thumb'));
  card.querySelector('button[data-act="more"]').click();
});
await page.waitForSelector('#dsp-sheet');
await page.evaluate(() => {
  const edit = [...document.querySelectorAll('#dsp-sheet [data-act]')].find(btn => btn.dataset.act === 'edit');
  if (edit) edit.click();
});
await page.waitForSelector('#dsp-edit-dialog');
const editHasPhoto = await page.evaluate(() => !!document.querySelector('#dsp-edit-dialog .dsp-photo-thumb, #dsp-edit-wrap .dsp-photo-thumb'));
if (editHasPhoto) ok('edit post shows the attached photo');
else fail('edit post shows the attached photo');

await page.click('#dsp-edit-wrap [data-act="photo-del"]');
await delay(80);
const removed = await page.evaluate(() => !document.querySelector('#dsp-edit-wrap .dsp-photo-thumb'));
if (removed) ok('editing can remove an attached photo');
else fail('editing can remove an attached photo');

await page.click('#dsp-edit-wrap [data-act="save"]');
await delay(150);
const blockedEmpty = await page.evaluate(() => ({
  editOpen: !!document.getElementById('dsp-edit-dialog'),
  thumbs: document.querySelectorAll('#dsp-feed .dsp-photo-thumb, #dsp-edit-wrap .dsp-photo-thumb').length,
  media: (window.__store.settings || []).filter(r => String(r.key).indexOf('media:dsp:') === 0).length,
  toast: (document.getElementById('toast') || {}).textContent || '',
}));
if (blockedEmpty.editOpen && blockedEmpty.media === 1 && /text or a photo/i.test(blockedEmpty.toast)) ok('saving a photo-only post with no photo left is blocked');
else fail('saving a photo-only post with no photo left is blocked', JSON.stringify(blockedEmpty));

await page.$eval('#dsp-edit-wrap textarea.dsp-edit', el => {
  el.value = 'Receipt kept';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('#dsp-edit-wrap [data-act="save"]');
await delay(150);
const afterSave = await page.evaluate(() => {
  const keys = (window.__store.settings || []).map(r => r.key);
  const card = [...document.querySelectorAll('#dsp-feed article')].find(el => /Receipt kept/.test(el.textContent || ''));
  return {
    editOpen: !!document.getElementById('dsp-edit-dialog'),
    card: !!card,
    thumbs: document.querySelectorAll('#dsp-feed .dsp-photo-thumb').length,
    media: keys.filter(k => String(k).indexOf('media:dsp:') === 0).length,
    emptyCards: [...document.querySelectorAll('#dsp-feed article')].filter(el => {
      const text = ((el.querySelector('.dsp-text') || {}).textContent || '').trim();
      return !text && !el.querySelector('.dsp-photo-thumb');
    }).length,
  };
});
if (!afterSave.editOpen && afterSave.card && afterSave.thumbs === 0 && afterSave.media === 0 && afterSave.emptyCards === 0) ok('saving a removed photo deletes the media row');
else fail('saving a removed photo deletes the media row', JSON.stringify(afterSave));

await page.evaluate(() => document.body.classList.add('night'));
await attachSamplePhoto('#dsp-photo-file');
await page.click('#dsp-post');
await delay(200);
await page.click('#dsp-feed .dsp-photo-thumb');
await page.waitForSelector('#dsp-lightbox');
const night = await page.evaluate(() => {
  const box = document.getElementById('dsp-lightbox');
  return { night: document.body.classList.contains('night'), open: !!box };
});
if (night.night && night.open) ok('lightbox opens in night mode');
else fail('lightbox opens in night mode', JSON.stringify(night));
await page.click('#dsp-lightbox .dsp-lightbox-close');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
