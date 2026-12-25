/* Browser checks for People Who Owe Dispatch-style feed. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8824;
const ARTIFACTS = '/opt/cursor/artifacts';
const PHONE = '306-555-0142';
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
  await page.$eval('#pwo-text', (el, next) => {
    el.value = next;
    el.focus();
    el.setSelectionRange(next.length, next.length);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }, value);
  await delay(40);
}

function cardView(page, match) {
  return page.evaluate(text => {
    const feed = document.getElementById('pwo-feed');
    const compose = document.getElementById('pwo-compose');
    const card = [...(feed ? feed.querySelectorAll('.pwo-card') : [])].find(node => (node.innerText || '').indexOf(text) >= 0);
    if (!feed || !card) return { found: false };
    const feedBox = feed.getBoundingClientRect();
    const composeTop = compose && !compose.hidden ? compose.getBoundingClientRect().top : feedBox.bottom;
    const topLimit = feedBox.top + 4;
    const bottomLimit = Math.min(feedBox.bottom, composeTop) - 4;
    const r = card.getBoundingClientRect();
    const action = card.querySelector('[data-pwo-edit-btn], .pwo-acts button');
    const actionBox = action ? action.getBoundingClientRect() : r;
    return {
      found: true,
      id: card.dataset.pwoId,
      fullyVisible: r.top >= topLimit - 6 && r.bottom <= bottomLimit + 6 && actionBox.bottom <= bottomLimit + 4,
      top: Math.round(r.top),
      bottom: Math.round(r.bottom),
      topLimit: Math.round(topLimit),
      bottomLimit: Math.round(bottomLimit),
    };
  }, match);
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
await page.goto('http://127.0.0.1:' + PORT + '/scripts/dispatch_harness.html', { waitUntil: 'networkidle0' });
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => /People Who Owe/.test(b.textContent || '')));
await page.evaluate(() => {
  S.products = [
    { code: 'BOX', display_name: 'Box', active: true },
    { code: 'PACK', display_name: 'Pack', active: true },
  ];
  window.__store.settings.push({
    key: 'dsp:cust:alex',
    value: JSON.stringify({
      id: 'alex',
      name: 'Alex Park',
      first_name: 'Alex',
      last_name: 'Park',
      phones: ['3065550142'],
      addresses: ['18 River'],
    }),
  });
  window.__store.settings.push({
    key: 'dsp:cust:sam',
    value: JSON.stringify({
      id: 'sam',
      name: 'Sam Rivera',
      first_name: 'Sam',
      last_name: 'Rivera',
    }),
  });
});

const home = await page.evaluate(() => {
  const labels = [...document.querySelectorAll('button.big')].map(b => b.textContent.trim());
  const btn = [...document.querySelectorAll('button.big')].find(b => /People Who Owe/.test(b.textContent || ''));
  const wrap = btn && btn.closest('.home-dispatch-wrap');
  return {
    hasBtn: !!btn,
    badge: !!document.getElementById('home-owe-badge'),
    unread: !!(wrap && wrap.querySelector('.home-unread-badge')),
    wrapped: !!wrap,
    first: labels[0] || '',
    second: labels[1] || '',
    third: labels[2] || '',
  };
});
if (home.hasBtn && !home.badge && !home.unread && !home.wrapped) ok('Home shows People Who Owe without a count badge');
else fail('Home shows People Who Owe without a count badge', JSON.stringify(home));
if (home.first === 'Dispatch' && home.second === 'Retail Night End') ok('Retail Night End sits directly below Dispatch on Home');
else fail('Retail Night End sits directly below Dispatch on Home', JSON.stringify(home));
if (home.third === 'People Who Owe') ok('People Who Owe sits directly below Retail Night End on Home');
else fail('People Who Owe sits directly below Retail Night End on Home', JSON.stringify(home));

await page.evaluate(() => {
  const posts = [
    { id: 'alex-old', text: 'Alex Park\nDec 22, 2026\n1 pack\n$20\nDelivered / Owes', created_at: '2026-12-22T09:00:00.000Z' },
    { id: 'alex-new', text: 'Alex Park\n306-555-0142\nDec 24, 2026\n2 boxes\n$40\nWill pay Dec 26', created_at: '2026-12-24T18:00:00.000Z' },
    { id: 'casey', text: 'Casey Quinn\nDec 23, 2026\n1 pack\n$12', created_at: '2026-12-23T15:00:00.000Z' },
    { id: 'drew', text: 'Drew Hale\nDec 23, 2026\n2 boxes\n$18', created_at: '2026-12-23T16:00:00.000Z' },
    { id: 'jordan', text: 'Jordan Lee\nDec 24, 2026\n3 cartons\n$15', created_at: '2026-12-24T19:30:00.000Z' },
    { id: 'riley', text: 'Riley Chen\nDec 24, 2026\n1 pack\n$22', created_at: '2026-12-24T11:00:00.000Z' },
    { id: 'sam', text: 'Sam Rivera\nDec 23, 2026\n1 pack\n$25\nDelivered / Owes', created_at: '2026-12-23T12:00:00.000Z', sort_order: 0 },
  ];
  posts.forEach(post => {
    window.__store.settings.push({
      key: 'pwo:' + post.id,
      value: JSON.stringify({
        id: post.id,
        text: post.text,
        created_at: post.created_at,
        updated_at: post.created_at,
        sort_order: post.sort_order,
      }),
    });
  });
});

await page.click('button[data-h="#/owe"]');
await page.waitForSelector('#pwo-text');
await page.evaluate(() => {
  S.products = [
    { code: 'BOX', display_name: 'Box', active: true },
    { code: 'PACK', display_name: 'Pack', active: true },
  ];
});
await page.waitForFunction(() => document.querySelectorAll('#pwo-feed .pwo-card').length >= 7);
const opened = await page.evaluate(() => {
  const feed = document.getElementById('pwo-feed');
  const cards = [...document.querySelectorAll('.pwo-card')].map(card => ({
    id: card.dataset.pwoId,
    name: ((card.querySelector('.pwo-text') || {}).textContent || '').split('\n').map(s => s.trim()).filter(Boolean)[0] || '',
    text: card.innerText,
  }));
  return {
    search: !!document.getElementById('pwo-search'),
    add: !!document.getElementById('pwo-add'),
    copy: /Copy to post/i.test(document.getElementById('app').innerText),
    placeholder: (document.getElementById('pwo-text') || {}).placeholder || '',
    post: (document.getElementById('pwo-post') || {}).textContent || '',
    ids: cards.map(c => c.id),
    names: cards.map(c => c.name),
    first: cards[0] ? cards[0].text : '',
    scrollTop: feed ? feed.scrollTop : -1,
    canScroll: feed ? feed.scrollHeight - feed.clientHeight > 24 : false,
    nearTop: feed ? feed.scrollTop <= 24 : false,
    nearBottom: feed ? feed.scrollHeight - feed.scrollTop - feed.clientHeight <= 48 : false,
    bodyFeed: document.body.classList.contains('pwo-feed'),
    move: !!document.querySelector('[data-pwo-move], [data-pwo-move-dir], [data-pwo-move-done]'),
    bottomJump: !!document.getElementById('pwo-jump') || /↓ Bottom/.test(document.getElementById('app').innerText || ''),
    topHidden: !!(document.getElementById('pwo-top') && document.getElementById('pwo-top').hidden),
  };
});
if (!opened.search && !opened.add && !opened.copy && opened.placeholder === 'Paste or type...' && opened.post === 'Post' && /Alex Park/.test(opened.first) && opened.bodyFeed)
  ok('People Who Owe opens as a feed with a bottom composer and no search bar');
else fail('People Who Owe opens as a feed with a bottom composer and no search bar', JSON.stringify(opened));
if (opened.canScroll && opened.nearTop && !opened.nearBottom) ok('Opening People Who Owe starts at the top of the A–Z list');
else fail('Opening People Who Owe starts at the top of the A–Z list', JSON.stringify(opened));
if (!opened.bottomJump && opened.topHidden) ok('People Who Owe has no ↓ Bottom jump and hides ↑ Top at the top');
else fail('People Who Owe has no ↓ Bottom jump and hides ↑ Top at the top', JSON.stringify(opened));
if (opened.ids.join(',') === 'alex-old,alex-new,casey,drew,jordan,riley,sam' && opened.names[0] === 'Alex Park' && opened.names[1] === 'Alex Park')
  ok('People Who Owe lists posts A–Z and groups the same person oldest first');
else fail('People Who Owe lists posts A–Z and groups the same person oldest first', JSON.stringify(opened));
if (!opened.move) ok('People Who Owe cards have no Move controls');
else fail('People Who Owe cards have no Move controls', JSON.stringify(opened));

await page.evaluate(() => {
  const feed = document.getElementById('pwo-feed');
  if (feed) feed.scrollTop = Math.min(180, feed.scrollHeight);
});
await delay(40);
const beforeNameTap = await page.evaluate(() => {
  const feed = document.getElementById('pwo-feed');
  const link = [...document.querySelectorAll('#pwo-feed .dsp-cust-link')].find(el => el.textContent.trim() === 'Alex Park');
  return {
    hash: location.hash,
    scrollTop: feed ? feed.scrollTop : -1,
    href: link ? link.getAttribute('href') : '',
    name: link ? link.textContent.trim() : '',
  };
});
await page.evaluate(() => {
  const link = [...document.querySelectorAll('#pwo-feed .dsp-cust-link')].find(el => el.textContent.trim() === 'Alex Park');
  if (link) link.click();
});
await page.waitForSelector('#dsp-sheet');
const nameTap = await page.evaluate(() => {
  const feed = document.getElementById('pwo-feed');
  const sheet = document.getElementById('dsp-sheet');
  return {
    hash: location.hash,
    scrollTop: feed ? feed.scrollTop : -1,
    sheet: !!(sheet && /Customer contact/.test(sheet.innerHTML || '')),
    text: sheet ? sheet.innerText : '',
    editHidden: !!(document.getElementById('dsp-contact-edit') && document.getElementById('dsp-contact-edit').hidden),
  };
});
if (beforeNameTap.name === 'Alex Park' && nameTap.sheet && /Alex Park/.test(nameTap.text) && /306-555-0142|3065550142/.test(nameTap.text) && nameTap.hash === beforeNameTap.hash && nameTap.scrollTop === beforeNameTap.scrollTop)
  ok('Tapping a People Who Owe customer name opens the contact card without jumping to the top');
else fail('Tapping a People Who Owe customer name opens the contact card without jumping to the top', JSON.stringify({ beforeNameTap, nameTap }));
await page.screenshot({ path: ARTIFACTS + '/pwo_contact_sheet.png' });
await page.click('#sheet-cancel');
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.evaluate(() => {
  const feed = document.getElementById('pwo-feed');
  if (feed) feed.scrollTop = feed.scrollHeight;
});
await delay(40);
const scrolled = await page.evaluate(() => {
  const feed = document.getElementById('pwo-feed');
  const topBtn = document.getElementById('pwo-top');
  const firstIcons = document.querySelector('.pwo-card.has-phone .dsp-phone-icons');
  const topBox = topBtn && !topBtn.hidden ? topBtn.getBoundingClientRect() : null;
  const iconBox = firstIcons ? firstIcons.getBoundingClientRect() : null;
  return {
    scrollTop: feed ? feed.scrollTop : 0,
    topHidden: !topBtn || topBtn.hidden,
    topText: topBtn ? topBtn.textContent.trim() : '',
    bottomJump: !!document.getElementById('pwo-jump'),
    overlap: !!(topBox && iconBox && topBox.left < iconBox.right && topBox.right > iconBox.left && topBox.top < iconBox.bottom && topBox.bottom > iconBox.top),
  };
});
if (scrolled.scrollTop > 24 && !scrolled.topHidden && scrolled.topText === '↑ Top' && !scrolled.bottomJump)
  ok('↑ Top appears after scrolling down and ↓ Bottom stays gone');
else fail('↑ Top appears after scrolling down and ↓ Bottom stays gone', JSON.stringify(scrolled));
await page.click('#pwo-top');
await delay(40);
const backTop = await page.evaluate(() => {
  const feed = document.getElementById('pwo-feed');
  const topBtn = document.getElementById('pwo-top');
  return {
    scrollTop: feed ? feed.scrollTop : -1,
    topHidden: !topBtn || topBtn.hidden,
    bottomJump: !!document.getElementById('pwo-jump'),
  };
});
if (backTop.scrollTop <= 24 && backTop.topHidden && !backTop.bottomJump)
  ok('↑ Top returns the A–Z list to the first card');
else fail('↑ Top returns the A–Z list to the first card', JSON.stringify(backTop));

await setComposer(page, 'Al');
await page.waitForSelector('#pwo-suggest .chip');
const contacts = await page.evaluate(() => ({
  labels: [...document.querySelectorAll('#pwo-suggest .chip')].map(el => el.textContent.trim()),
  kinds: [...document.querySelectorAll('#pwo-suggest .chip')].map(el => el.dataset.kind),
}));
if (contacts.kinds.includes('customer') && contacts.labels.some(label => /Alex Park/.test(label) && /18 River/.test(label)))
  ok('Typing a customer name shows Dispatch contact bubbles with the street');
else fail('Typing a customer name shows Dispatch contact bubbles with the street', JSON.stringify(contacts));
await page.screenshot({ path: ARTIFACTS + '/pwo_contact_bubbles.png' });
await page.click('#pwo-suggest .chip');
await delay(40);
const inserted = await page.evaluate(() => document.getElementById('pwo-text').value);
if (/^Alex Park\n18 River\n/.test(inserted) && /306-555-0142|3065550142/.test(inserted)) ok('Tapping a contact bubble copies name, address, and phone');
else fail('Tapping a contact bubble copies name, address, and phone', inserted);

await setComposer(page, 'Dec 18\nAlex');
await page.waitForSelector('#pwo-suggest .chip');
const dateContacts = await page.evaluate(() => ({
  labels: [...document.querySelectorAll('#pwo-suggest .chip')].map(el => el.textContent.trim()),
  kinds: [...document.querySelectorAll('#pwo-suggest .chip')].map(el => el.dataset.kind),
}));
if (dateContacts.kinds.includes('customer') && dateContacts.labels.some(label => /Alex Park/.test(label) && /18 River/.test(label)))
  ok('Typing a customer name under a date shows contact bubbles');
else fail('Typing a customer name under a date shows contact bubbles', JSON.stringify(dateContacts));
await page.screenshot({ path: ARTIFACTS + '/pwo_contact_bubbles_under_date.png' });
await page.evaluate(() => {
  const chip = [...document.querySelectorAll('#pwo-suggest .chip')].find(el => /Alex Park/.test(el.textContent || ''));
  if (!chip) return;
  chip.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 1, clientX: 20, clientY: 20 }));
  chip.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 1, clientX: 20, clientY: 20 }));
});
await delay(40);
const insertedUnderDate = await page.evaluate(() => document.getElementById('pwo-text').value);
if (/^Dec 18\nAlex Park\n18 River\n/.test(insertedUnderDate) && /306-555-0142|3065550142/.test(insertedUnderDate)) ok('A pointer tap on a contact bubble copies customer info under the date');
else fail('A pointer tap on a contact bubble copies customer info under the date', insertedUnderDate);

await setComposer(page, 'Alex Park\n2 b');
await page.waitForSelector('#pwo-suggest .dsp-suggest-product');
const products = await page.evaluate(() => ({
  labels: [...document.querySelectorAll('#pwo-suggest .chip')].map(el => el.textContent.trim()),
  kinds: [...document.querySelectorAll('#pwo-suggest .chip')].map(el => el.dataset.kind),
}));
if (products.kinds.length && products.kinds.every(kind => kind === 'product') && products.labels.some(label => /Box/i.test(label)))
  ok('Product lines show Dispatch product bubbles');
else fail('Product lines show Dispatch product bubbles', JSON.stringify(products));

await setComposer(page, 'Morgan Blake\nDec 24, 2026\n2 boxes\n$16');
await page.click('#pwo-post');
await page.waitForFunction(() => /Morgan Blake/.test(document.getElementById('pwo-feed').innerText));
await delay(400);

const added = await page.evaluate(() => {
  const rows = (window.__store.settings || []).filter(r => String(r.key || '').indexOf('pwo:') === 0);
  const cards = [...document.querySelectorAll('#pwo-feed .pwo-card')].map(card => ({
    id: card.dataset.pwoId,
    name: ((card.querySelector('.pwo-text') || {}).textContent || '').split('\n').map(s => s.trim()).filter(Boolean)[0] || '',
  }));
  const morgan = cards.find(c => c.name === 'Morgan Blake');
  return {
    count: rows.length,
    texts: rows.map(r => JSON.parse(r.value).text),
    names: cards.map(c => c.name),
    morganIndex: cards.findIndex(c => c.name === 'Morgan Blake'),
    morganId: morgan ? morgan.id : '',
    composer: document.getElementById('pwo-text').value,
    storedOrder: rows.map(r => JSON.parse(r.value)).some(rec => rec.sort_order != null && rec.id !== 'sam'),
  };
});
const morganView = await cardView(page, 'Morgan Blake');
if (added.count === 8 && added.texts.some(text => /Morgan Blake/.test(text) && /\$16/.test(text)) && added.names.join(',') === 'Alex Park,Alex Park,Casey Quinn,Drew Hale,Jordan Lee,Morgan Blake,Riley Chen,Sam Rivera' && !added.composer && !added.storedOrder)
  ok('Post saves a pwo:<id> entry in A–Z order');
else fail('Post saves a pwo:<id> entry in A–Z order', JSON.stringify(added));
if (morganView.found && morganView.fullyVisible) ok('Posting a new entry scrolls that card into view at its A–Z position');
else fail('Posting a new entry scrolls that card into view at its A–Z position', JSON.stringify(morganView));

await page.click('#homeBtn');
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/owe"]');
await page.waitForSelector('#pwo-text');
await page.evaluate(() => {
  S.products = [
    { code: 'BOX', display_name: 'Box', active: true },
    { code: 'PACK', display_name: 'Pack', active: true },
  ];
});
await page.waitForFunction(() => /Sam Rivera/.test(document.getElementById('pwo-feed').innerText));
const legacy = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('#pwo-feed .pwo-card')].map(card => ({
    id: card.dataset.pwoId,
    name: ((card.querySelector('.pwo-text') || {}).textContent || '').split('\n').map(s => s.trim()).filter(Boolean)[0] || '',
    text: card.innerText,
  }));
  const row = (window.__store.settings || []).find(r => r.key === 'pwo:sam');
  const rec = row ? JSON.parse(row.value) : null;
  const feed = document.getElementById('pwo-feed');
  return {
    ids: cards.map(c => c.id),
    names: cards.map(c => c.name),
    first: cards[0] && cards[0].text,
    last: cards[cards.length - 1] && cards[cards.length - 1].text,
    legacyText: rec && rec.text,
    legacyOrder: rec && rec.sort_order,
    nearTop: feed ? feed.scrollTop <= 24 : false,
  };
});
if (legacy.names[0] === 'Alex Park' && /Sam Rivera/.test(legacy.last) && /Sam Rivera/.test(legacy.legacyText) && legacy.legacyOrder === 0 && legacy.nearTop)
  ok('Existing pwo rows with legacy sort_order still load A–Z and keep their text');
else fail('Existing pwo rows with legacy sort_order still load A–Z and keep their text', JSON.stringify(legacy));

const widths = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('#pwo-feed .pwo-card')];
  const phone = cards.find(c => c.classList.contains('has-phone'));
  const plain = cards.find(c => !c.classList.contains('has-phone'));
  const measure = card => {
    if (!card) return null;
    const buttons = [...card.querySelectorAll('.pwo-acts .chip')];
    const boxes = buttons.map(btn => {
      const r = btn.getBoundingClientRect();
      return { w: Math.round(r.width), h: Math.round(r.height), label: btn.textContent.trim() };
    });
    const icons = card.querySelector('.dsp-phone-icons');
    const acts = card.querySelector('.pwo-acts');
    return {
      labels: boxes.map(b => b.label).join('|'),
      widths: boxes.map(b => b.w),
      heights: boxes.map(b => b.h),
      same: boxes.length === 2 && boxes.every(b => b.w === boxes[0].w && b.h === boxes[0].h),
      iconsTop: icons ? Math.round(icons.getBoundingClientRect().top) : 0,
      actsTop: acts ? Math.round(acts.getBoundingClientRect().top) : 0,
    };
  };
  return { phone: measure(phone), plain: measure(plain) };
});
if (widths.phone && widths.plain
    && widths.phone.same && widths.plain.same
    && widths.phone.labels === 'Edit|Delete'
    && widths.plain.labels === 'Edit|Delete'
    && widths.phone.widths[0] === widths.plain.widths[0]
    && widths.phone.heights[0] === widths.plain.heights[0]
    && widths.phone.iconsTop < widths.phone.actsTop)
  ok('Edit and Delete stay equal-sized on cards with and without Call/Text icons');
else fail('Edit and Delete stay equal-sized on cards with and without Call/Text icons', JSON.stringify(widths));

await page.evaluate(() => {
  const t = document.getElementById('toast');
  if (t) t.hidden = true;
  const feed = document.getElementById('pwo-feed');
  if (feed) feed.scrollTop = 0;
});
await delay(40);
await page.screenshot({ path: ARTIFACTS + '/pwo_az_board_mobile.png' });
await page.screenshot({ path: ARTIFACTS + '/pwo_feed_mobile.png' });

await page.click('#homeBtn');
await page.waitForSelector('button[data-h="#/owe"]');
await page.click('button[data-h="#/owe"]');
await page.waitForSelector('#pwo-feed .pwo-card');
const reloaded = await page.evaluate(() => [...document.querySelectorAll('#pwo-feed .pwo-card')].map(card => {
  return ((card.querySelector('.pwo-text') || {}).textContent || '').split('\n').map(s => s.trim()).filter(Boolean)[0] || '';
}));
if (reloaded.join(',') === 'Alex Park,Alex Park,Casey Quinn,Drew Hale,Jordan Lee,Morgan Blake,Riley Chen,Sam Rivera')
  ok('A–Z People Who Owe order survives a reload');
else fail('A–Z People Who Owe order survives a reload', JSON.stringify(reloaded));

await page.click('[data-pwo-id="alex-new"] [data-pwo-edit-btn]');
await page.waitForSelector('.pwo-edit');
await page.$eval('.pwo-card.editing .pwo-edit', el => {
  el.value = 'Dec 18\nAl';
  el.focus();
  el.setSelectionRange(el.value.length, el.value.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.waitForSelector('#pwo-edit-suggest-wrap .chip');
const editContacts = await page.evaluate(() => ({
  labels: [...document.querySelectorAll('#pwo-edit-suggest-wrap .chip')].map(el => el.textContent.trim()),
  kinds: [...document.querySelectorAll('#pwo-edit-suggest-wrap .chip')].map(el => el.dataset.kind),
}));
if (editContacts.kinds.includes('customer') && editContacts.labels.some(label => /Alex Park/.test(label) && /18 River/.test(label)))
  ok('Edit shows customer suggestion bubbles under a date');
else fail('Edit shows customer suggestion bubbles under a date', JSON.stringify(editContacts));
await page.screenshot({ path: ARTIFACTS + '/pwo_edit_contact_bubbles.png' });
await page.click('#pwo-edit-suggest-wrap .chip');
await delay(40);
const editInserted = await page.$eval('.pwo-card.editing .pwo-edit', el => el.value);
if (/^Dec 18\nAlex Park\n18 River\n/.test(editInserted) && /306-555-0142|3065550142/.test(editInserted)) ok('Tapping an Edit contact bubble copies name, address, and phone');
else fail('Tapping an Edit contact bubble copies name, address, and phone', editInserted);
await page.$eval('.pwo-card.editing .pwo-edit', el => {
  el.value = 'Alex Park\nDec 24, 2026\n2 boxes\n$40\nPaid $30, Owes $10';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('[data-pwo-save]');
await page.waitForFunction(() => /Paid \$30, Owes \$10/.test(document.getElementById('pwo-feed').innerText));
const edited = await page.evaluate(() => {
  const row = (window.__store.settings || []).find(r => r.key === 'pwo:alex-new');
  const names = [...document.querySelectorAll('#pwo-feed .pwo-card')].map(card => {
    return ((card.querySelector('.pwo-text') || {}).textContent || '').split('\n').map(s => s.trim()).filter(Boolean)[0] || '';
  });
  return { text: row ? JSON.parse(row.value).text : '', names };
});
if (/Paid \$30, Owes \$10/.test(edited.text) && edited.names[0] === 'Alex Park' && edited.names[1] === 'Alex Park')
  ok('Edit updates the stored feed text and keeps the same person grouped');
else fail('Edit updates the stored feed text and keeps the same person grouped', JSON.stringify(edited));

await page.click('[data-pwo-id="riley"] [data-pwo-edit-btn]');
await page.waitForSelector('.pwo-edit');
await page.$eval('.pwo-card.editing .pwo-edit', el => {
  el.value = 'Taylor Brooks\nDec 24, 2026\n1 pack\n$22';
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.click('[data-pwo-save]');
await page.waitForFunction(() => /Taylor Brooks/.test(document.getElementById('pwo-feed').innerText));
await delay(400);
const renamed = await page.evaluate(() => [...document.querySelectorAll('#pwo-feed .pwo-card')].map(card => {
  return ((card.querySelector('.pwo-text') || {}).textContent || '').split('\n').map(s => s.trim()).filter(Boolean)[0] || '';
}));
const taylorView = await cardView(page, 'Taylor Brooks');
if (renamed.join(',') === 'Alex Park,Alex Park,Casey Quinn,Drew Hale,Jordan Lee,Morgan Blake,Sam Rivera,Taylor Brooks')
  ok('Editing a post name moves that card to its new A–Z position');
else fail('Editing a post name moves that card to its new A–Z position', JSON.stringify(renamed));
if (taylorView.found && taylorView.fullyVisible) ok('Editing a post name scrolls the updated card into view');
else fail('Editing a post name scrolls the updated card into view', JSON.stringify(taylorView));

await page.click('[data-pwo-id="alex-new"] [data-pwo-del]');
await delay(80);
const deleted = await page.evaluate(() => ({
  keys: (window.__store.settings || []).filter(r => String(r.key || '').indexOf('pwo:') === 0).map(r => r.key),
  gone: !(window.__store.settings || []).some(r => r.key === 'pwo:alex-new'),
}));
if (deleted.gone) ok('Delete removes the pwo:<id> key');
else fail('Delete removes the pwo:<id> key', JSON.stringify(deleted));

await page.click('#homeBtn');
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => b.textContent === 'Dispatch'));
await page.click('button[data-h="#/dispatch"]');
await page.waitForSelector('#dsp-text');

async function post(text) {
  await page.$eval('#dsp-text', (el, value) => { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); }, text);
  await page.click('#dsp-post');
  await delay(120);
}

await post('Alex Park\n' + PHONE + '\n2 boxes\n$40\nWill pay Dec 26');
await post('Sam Rivera\n1 pack\n$25');
await delay(80);

const statusWidths = await page.evaluate(() => {
  const cards = [...document.querySelectorAll('#dsp-feed article.dsp-card')];
  const phone = cards.find(c => c.classList.contains('has-phone'));
  const plain = cards.find(c => !c.classList.contains('has-phone') && /Sam Rivera/.test(c.innerText || ''));
  const measure = card => {
    if (!card) return null;
    const status = card.querySelector('button.dsp-status');
    const more = card.querySelector('button.dsp-more');
    const row = card.querySelector('.dsp-actions-slim');
    const cs = getComputedStyle(card);
    return {
      status: status ? Math.round(status.getBoundingClientRect().width) : 0,
      more: more ? Math.round(more.getBoundingClientRect().width) : 0,
      row: row ? Math.round(row.getBoundingClientRect().width) : 0,
      padRight: cs.paddingRight,
      hasPhone: card.classList.contains('has-phone'),
    };
  };
  return { phone: measure(phone), plain: measure(plain) };
});
if (statusWidths.phone && statusWidths.plain
    && statusWidths.phone.status === statusWidths.plain.status
    && statusWidths.phone.row === statusWidths.plain.row
    && statusWidths.phone.padRight === statusWidths.plain.padRight)
  ok('Status and ••• stay the same width on has-phone and no-phone cards');
else fail('Status and ••• stay the same width on has-phone and no-phone cards', JSON.stringify(statusWidths));

await page.screenshot({ path: ARTIFACTS + '/dispatch-status-width-phone-cards.png', fullPage: true });

async function markOwes(name) {
  await page.evaluate(who => {
    const card = [...document.querySelectorAll('#dsp-feed article')].find(node => (node.innerText || '').indexOf(who) >= 0);
    const btn = card && card.querySelector('button.dsp-status');
    if (btn) btn.click();
  }, name);
  await page.waitForSelector('#dsp-close-menu');
  await page.evaluate(() => {
    const opt = document.querySelector('#dsp-close-menu [data-outcome="Delivered / Owes"]');
    if (opt) opt.click();
  });
  await delay(160);
}

await markOwes('Alex Park');
await delay(80);
const auto = await page.evaluate(() => {
  const rows = (window.__store.settings || []).filter(r => String(r.key || '').indexOf('pwo:') === 0);
  const recs = rows.map(r => JSON.parse(r.value));
  const rec = recs.find(item => item.dispatch_id);
  return { count: rows.length, rec };
});
if (auto.rec && auto.rec.dispatch_id && /Alex Park/.test(auto.rec.text) && /Delivered \/ Owes/.test(auto.rec.text) && /\$40/.test(auto.rec.text))
  ok('Delivered / Owes auto-adds a linked People Who Owe post');
else fail('Delivered / Owes auto-adds a linked People Who Owe post', JSON.stringify(auto));

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Alex Park/.test(node.innerText || ''));
  const undo = card && card.querySelector('button[data-act="reopen"]');
  if (undo) undo.click();
});
await page.waitForSelector('#undo-confirm');
await page.evaluate(() => document.getElementById('undo-confirm').click());
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));
await delay(160);
await markOwes('Alex Park');
const again = await page.evaluate(() => (window.__store.settings || []).filter(r => {
  if (String(r.key || '').indexOf('pwo:') !== 0) return false;
  try { return !!JSON.parse(r.value).dispatch_id; } catch (e) { return false; }
}).length);
if (again === 1) ok('Marking Delivered / Owes again does not duplicate the board post');
else fail('Marking Delivered / Owes again does not duplicate the board post', String(again));

await page.evaluate(() => {
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Sam Rivera/.test(node.innerText || ''));
  const btn = card && card.querySelector('button.dsp-status');
  if (btn) btn.click();
});
await page.waitForSelector('#dsp-close-menu');
await page.evaluate(() => {
  const opt = document.querySelector('#dsp-close-menu [data-outcome="Paid"]');
  if (opt) opt.click();
});
await delay(160);
const paidLinked = await page.evaluate(() => (window.__store.settings || []).filter(r => {
  if (String(r.key || '').indexOf('pwo:') !== 0) return false;
  try { return !!JSON.parse(r.value).dispatch_id; } catch (e) { return false; }
}).length);
if (paidLinked === 1) ok('Paid does not add a People Who Owe post');
else fail('Paid does not add a People Who Owe post', String(paidLinked));

await page.click('#homeBtn');
await page.waitForSelector('button[data-h="#/owe"]');
await page.click('button[data-h="#/owe"]');
await page.waitForFunction(() => /Alex Park/.test(document.getElementById('app').innerText) && /Delivered \/ Owes/.test(document.getElementById('app').innerText));
const board = await page.evaluate(() => {
  const card = [...document.querySelectorAll('.pwo-card')].find(node => /Alex Park/.test(node.innerText || '') && /Will pay Dec 26/.test(node.innerText || ''));
  return {
    text: document.getElementById('app').innerText,
    call: !!(card && card.querySelector('[data-phone-act="call"]')),
    sms: !!(card && card.querySelector('[data-phone-act="text"]')),
    addr: !!(card && card.querySelector('a.dsp-addr-link')),
    addrText: card && card.querySelector('a.dsp-addr-link') ? card.querySelector('a.dsp-addr-link').textContent.trim() : '',
    addrHref: card && card.querySelector('a.dsp-addr-link') ? card.querySelector('a.dsp-addr-link').getAttribute('href') : '',
    edit: !!(card && card.querySelector('[data-pwo-edit-btn]')),
    move: !!(card && card.querySelector('[data-pwo-move]')),
    del: !!(card && card.querySelector('[data-pwo-del]')),
    paid: !!(card && [...card.querySelectorAll('button')].some(btn => /^Paid$/i.test((btn.textContent || '').trim()))),
    composer: !!document.getElementById('pwo-text'),
  };
});
if (/Alex Park/.test(board.text) && /Delivered \/ Owes/.test(board.text) && board.call && board.sms && board.edit && !board.move && board.del && board.composer)
  ok('Feed card shows the auto-added post with Call, Text, Edit, and Delete');
else fail('Feed card shows the auto-added post with Call, Text, Edit, and Delete', JSON.stringify(board));
if (!board.paid) ok('People Who Owe cards have no Paid button');
else fail('People Who Owe cards have no Paid button', JSON.stringify(board));
if (board.addr && /18 River/.test(board.addrText) && /google\.com\/maps|maps\.google/.test(board.addrHref || ''))
  ok('Auto-added People Who Owe card shows a clickable Dispatch-style address');
else fail('Auto-added People Who Owe card shows a clickable Dispatch-style address', JSON.stringify(board));

await page.evaluate(() => {
  window.__store.settings.push({
    key: 'dsp:cust:pair',
    value: JSON.stringify({
      id: 'pair',
      name: 'Alex and Sam 30$',
      phones: ['(555) 123-4567'],
      addresses: ['9 Oak'],
    }),
  });
  window.__store.settings.push({
    key: 'dsp:cust:sam-only',
    value: JSON.stringify({
      id: 'sam-only',
      name: 'Sam',
      phones: ['(555) 000-1111'],
    }),
  });
  window.__store.settings.push({
    key: 'pwo:pair',
    value: JSON.stringify({
      id: 'pair',
      text: 'Alex & Sam\nDec 25, 2026\n2 boxes\n$30\nDelivered / Owes',
      created_at: '2026-12-25T12:00:00.000Z',
      updated_at: '2026-12-25T12:00:00.000Z',
    }),
  });
});
await page.click('#homeBtn');
await page.waitForSelector('button[data-h="#/owe"]');
await page.click('button[data-h="#/owe"]');
await page.waitForSelector('#pwo-feed');
await page.waitForFunction(() => /Alex & Sam/.test((document.getElementById('pwo-feed') || {}).innerText || ''));
const pairCard = await page.evaluate(() => {
  const card = [...document.querySelectorAll('#pwo-feed .pwo-card')].find(node => /Alex & Sam/.test(node.innerText || ''));
  const link = card && card.querySelector('.dsp-cust-link');
  return {
    linkText: link ? link.textContent.trim() : '',
    cust: link ? link.dataset.cust : '',
    html: card ? card.innerHTML : '',
    call: !!(card && card.querySelector('[data-phone-act="call"]')),
  };
});
if (pairCard.linkText === 'Alex & Sam' && pairCard.cust === 'pair' && pairCard.call)
  ok('People Who Owe highlights Alex & Sam against Alex and Sam 30$ instead of Sam');
else fail('People Who Owe highlights Alex & Sam against Alex and Sam 30$ instead of Sam', JSON.stringify(pairCard));
await page.evaluate(() => {
  const link = [...document.querySelectorAll('#pwo-feed .dsp-cust-link')].find(el => el.dataset.cust === 'pair');
  if (!link) return;
  link.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', pointerId: 1, clientX: 24, clientY: 24 }));
});
await page.waitForSelector('#dsp-sheet');
const pairSheet = await page.evaluate(() => {
  const sheet = document.getElementById('dsp-sheet');
  return {
    text: sheet ? sheet.innerText : '',
    hash: location.hash,
    edit: !!(sheet && sheet.querySelector('#dsp-contact-edit')),
  };
});
if (/Alex and Sam 30\$/.test(pairSheet.text) && /555\D*123\D*4567/.test(pairSheet.text) && pairSheet.hash.indexOf('owe') >= 0 && !pairSheet.edit)
  ok('A pointer tap on Alex & Sam opens the Alex and Sam 30$ contact card');
else fail('A pointer tap on Alex & Sam opens the Alex and Sam 30$ contact card', JSON.stringify(pairSheet));
await page.screenshot({ path: ARTIFACTS + '/pwo_ampersand_contact.png' });
await page.evaluate(() => {
  const close = document.getElementById('sheet-cancel') || document.getElementById('sheet-close');
  if (close) close.click();
});
await page.waitForFunction(() => !document.getElementById('dsp-sheet'));

await page.click('#homeBtn');
await page.waitForFunction(() => [...document.querySelectorAll('button.big')].some(b => /People Who Owe/.test(b.textContent || '')));
await page.screenshot({ path: ARTIFACTS + '/people-who-owe-home.png', fullPage: true });
const homeAfter = await page.evaluate(() => {
  const btn = [...document.querySelectorAll('button.big')].find(b => /People Who Owe/.test(b.textContent || ''));
  const wrap = btn && btn.closest('.home-dispatch-wrap');
  return {
    hasBtn: !!btn,
    badge: !!document.getElementById('home-owe-badge'),
    unread: !!(wrap && wrap.querySelector('.home-unread-badge')),
    wrapped: !!wrap,
    text: btn ? btn.textContent.trim() : '',
  };
});
if (homeAfter.hasBtn && homeAfter.text === 'People Who Owe' && !homeAfter.badge && !homeAfter.unread && !homeAfter.wrapped)
  ok('Home People Who Owe stays free of a count badge after opening the feed');
else fail('Home People Who Owe stays free of a count badge after opening the feed', JSON.stringify(homeAfter));

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
