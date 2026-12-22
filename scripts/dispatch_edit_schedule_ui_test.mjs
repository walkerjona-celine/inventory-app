/* Edit post can schedule, reschedule, or return a post to Today. */
import puppeteer from '/tmp/pw/node_modules/puppeteer-core/lib/esm/puppeteer/puppeteer-core.js';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 8796;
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

async function openEdit(match) {
  await page.evaluate(text => {
    const el = [...document.querySelectorAll('#dsp-feed article')].find(node => ((node.querySelector('.dsp-text') || {}).textContent || '').indexOf(text) >= 0);
    el.querySelector('button[data-act="more"]').click();
  }, match);
  await page.waitForSelector('#dsp-sheet [data-act="edit"]');
  await page.click('#dsp-sheet [data-act="edit"]');
  await page.waitForSelector('#dsp-edit-dialog textarea.dsp-edit');
}

await post('Customer A\n$20');
await openEdit('Customer A');
const opened = await page.evaluate(() => {
  const dialog = document.getElementById('dsp-edit-dialog');
  const tools = dialog && dialog.querySelector('.dsp-edit-tools');
  const labels = tools ? [...tools.querySelectorAll('.chip')].map(btn => btn.textContent.trim()) : [];
  const meet = tools && tools.querySelector('[data-act="edit-meet"]');
  const photo = tools && tools.querySelector('[data-act="edit-photo"]');
  const schedule = tools && tools.querySelector('[data-act="edit-park"]');
  const now = dialog && dialog.querySelector('#dsp-edit-park-now');
  const box = dialog && dialog.querySelector('#dsp-edit-parkbox');
  const chipBox = el => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { h: r.height, w: r.width, top: r.top };
  };
  return {
    labels,
    meet: !!meet,
    photo: !!photo,
    schedule: !!schedule,
    scheduleLabel: schedule ? schedule.textContent.trim() : '',
    now: now ? now.textContent.trim() : '',
    boxHidden: !!(box && box.hidden),
    meetBox: chipBox(meet),
    photoBox: chipBox(photo),
    scheduleBox: chipBox(schedule),
  };
});
if (!opened.meet || !opened.photo || !opened.schedule || opened.labels.indexOf('Meet Spot') < 0 || opened.labels.indexOf('Photo') < 0 || opened.scheduleLabel !== 'Schedule') {
  fail('Edit post shows a Schedule control beside Meet Spot and Photo', JSON.stringify(opened));
} else ok('Edit post shows a Schedule control beside Meet Spot and Photo');
if (opened.now !== "Today's queue" || !opened.boxHidden) fail('unscheduled Edit post shows Today', JSON.stringify(opened));
else ok('Edit post shows Today\'s queue before a date is chosen');
if (!opened.scheduleBox || opened.scheduleBox.h < 40 || opened.scheduleBox.w < 44) fail('Schedule chip is easy to tap', JSON.stringify(opened.scheduleBox));
else ok('the Schedule chip is large enough to tap');

await page.click('#dsp-edit-dialog [data-act="edit-park"]');
await page.waitForSelector('#dsp-edit-parkbox:not([hidden])');
const picker = await page.evaluate(() => {
  const box = document.querySelector('#dsp-edit-dialog #dsp-edit-parkbox');
  const tomorrow = box && box.querySelector('[data-act="edit-park-day"]');
  const date = box && box.querySelector('.dsp-edit-park-date');
  const today = box && box.querySelector('[data-act="edit-unpark"]');
  return {
    hidden: !box || box.hidden,
    tomorrow: tomorrow ? tomorrow.textContent.trim() : '',
    tomorrowIso: tomorrow ? tomorrow.dataset.iso : '',
    date: !!date,
    today: today ? today.textContent.trim() : '',
    min: date ? date.min : '',
  };
});
if (picker.hidden || picker.tomorrow !== 'Tomorrow' || !picker.date || picker.today !== 'Today' || picker.min !== picker.tomorrowIso) {
  fail('Schedule opens Tomorrow, a date field, and Today', JSON.stringify(picker));
} else ok('Schedule opens Tomorrow, any date, and Today');

await page.$eval('#dsp-edit-dialog textarea.dsp-edit', el => { el.value = 'Customer A\n$24'; });
await page.click('#dsp-edit-dialog [data-act="edit-park-day"]');
const drafted = await page.evaluate(() => ({
  chip: (document.querySelector('#dsp-edit-dialog [data-act="edit-park"]') || {}).textContent || '',
  now: (document.querySelector('#dsp-edit-park-now') || {}).textContent || '',
  date: (document.querySelector('#dsp-edit-dialog .dsp-edit-park-date') || {}).value || '',
  text: (document.querySelector('#dsp-edit-dialog textarea.dsp-edit') || {}).value || '',
  post: window._dspHandle.getState().posts.find(p => /Customer A/.test(p.text || '')) || null,
}));
if (drafted.chip.trim() !== 'Tomorrow' || drafted.now.trim() !== 'Future Post · Tomorrow' || drafted.date !== picker.tomorrowIso || drafted.text !== 'Customer A\n$24') {
  fail('choosing Tomorrow shows the date before Save', JSON.stringify(drafted));
} else ok('choosing Tomorrow shows the scheduled date before Save');
if (!drafted.post || drafted.post.status !== 'open' || drafted.post.scheduled_for) {
  fail('schedule stays a draft until Save', JSON.stringify(drafted.post));
} else ok('the scheduled date stays a draft until Save');

await page.click('#dsp-edit-dialog button[data-act="cancel"]');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
const afterCancel = await page.evaluate(() => window._dspHandle.getState().posts.find(p => /Customer A/.test(p.text || '')) || null);
if (!afterCancel || afterCancel.status !== 'open' || afterCancel.text !== 'Customer A\n$20' || afterCancel.scheduled_for) {
  fail('Cancel discards the Edit post schedule', JSON.stringify(afterCancel));
} else ok('Cancel discards the scheduled date and text edits');

await openEdit('Customer A');
await page.$eval('#dsp-edit-dialog textarea.dsp-edit', el => { el.value = 'Customer A\n$24'; });
await page.click('#dsp-edit-dialog [data-act="edit-park"]');
await page.waitForSelector('#dsp-edit-parkbox:not([hidden])');
await page.click('#dsp-edit-dialog [data-act="edit-park-day"]');
await page.click('#dsp-edit-dialog button[data-act="save"]');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
await delay(80);
const afterSave = await page.evaluate(() => {
  const post = window._dspHandle.getState().posts.find(p => /Customer A/.test(p.text || '')) || null;
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  return { post, band: card ? card.dataset.band : '', badge: card ? card.innerText : '' };
});
if (!afterSave.post || afterSave.post.status !== 'scheduled' || afterSave.post.scheduled_for !== picker.tomorrowIso || afterSave.post.schedule_manual !== true || afterSave.post.text !== 'Customer A\n$24' || afterSave.band !== 'scheduled' || !/Future/.test(afterSave.badge) || !/Tomorrow/.test(afterSave.badge)) {
  fail('Save parks the post for Tomorrow with the text edit', JSON.stringify(afterSave));
} else ok('Save parks the post for Tomorrow with the same rules as Future Post');

await openEdit('Customer A');
const scheduledOpen = await page.evaluate(() => ({
  chip: (document.querySelector('#dsp-edit-dialog [data-act="edit-park"]') || {}).textContent || '',
  now: (document.querySelector('#dsp-edit-park-now') || {}).textContent || '',
  on: !!(document.querySelector('#dsp-edit-dialog [data-act="edit-park"]') || {}).classList.contains('on'),
}));
if (scheduledOpen.chip.trim() !== 'Tomorrow' || scheduledOpen.now.trim() !== 'Future Post · Tomorrow' || !scheduledOpen.on) {
  fail('Edit post shows the current Future Post date', JSON.stringify(scheduledOpen));
} else ok('Edit post shows the current scheduled date before saving');

const laterIso = await page.evaluate(iso => DspLogic.addDays(iso, 2), picker.tomorrowIso);
await page.click('#dsp-edit-dialog [data-act="edit-park"]');
await page.waitForSelector('#dsp-edit-parkbox:not([hidden])');
await page.$eval('#dsp-edit-dialog .dsp-edit-park-date', (el, value) => {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}, laterIso);
await delay(400);
const laterDraft = await page.evaluate(() => ({
  chip: (document.querySelector('#dsp-edit-dialog [data-act="edit-park"]') || {}).textContent || '',
  now: (document.querySelector('#dsp-edit-park-now') || {}).textContent || '',
  date: (document.querySelector('#dsp-edit-dialog .dsp-edit-park-date') || {}).value || '',
}));
if (laterDraft.date !== laterIso || laterDraft.now.indexOf('Future Post · ') !== 0 || laterDraft.chip.trim() === 'Tomorrow' || laterDraft.chip.trim() === 'Schedule') {
  fail('a chosen date shows in Edit post', JSON.stringify({ laterIso, laterDraft }));
} else ok('Edit post shows a chosen future date before Save');
await page.click('#dsp-edit-dialog button[data-act="save"]');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
await delay(80);
const afterLater = await page.evaluate(() => window._dspHandle.getState().posts.find(p => /Customer A/.test(p.text || '')) || null);
if (!afterLater || afterLater.status !== 'scheduled' || afterLater.scheduled_for !== laterIso || afterLater.schedule_manual !== true) {
  fail('Save reschedules to the chosen date', JSON.stringify(afterLater));
} else ok('Save reschedules the post to the chosen date');

await openEdit('Customer A');
await page.click('#dsp-edit-dialog [data-act="edit-park"]');
await page.waitForSelector('#dsp-edit-parkbox:not([hidden])');
await page.click('#dsp-edit-dialog [data-act="edit-unpark"]');
const todayDraft = await page.evaluate(() => ({
  chip: (document.querySelector('#dsp-edit-dialog [data-act="edit-park"]') || {}).textContent || '',
  now: (document.querySelector('#dsp-edit-park-now') || {}).textContent || '',
}));
if (todayDraft.chip.trim() !== 'Schedule' || todayDraft.now.trim() !== "Today's queue") {
  fail('Today shows in Edit post before Save', JSON.stringify(todayDraft));
} else ok('Today shows in Edit post before Save');
await page.click('#dsp-edit-dialog button[data-act="save"]');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
await delay(80);
const afterToday = await page.evaluate(() => {
  const post = window._dspHandle.getState().posts.find(p => /Customer A/.test(p.text || '')) || null;
  const card = [...document.querySelectorAll('#dsp-feed article')].find(node => /Customer A/.test((node.querySelector('.dsp-text') || {}).textContent || ''));
  return { post, band: card ? card.dataset.band : '' };
});
if (!afterToday.post || afterToday.post.status !== 'open' || afterToday.post.scheduled_for || afterToday.post.schedule_manual || afterToday.band !== 'active') {
  fail('Save moves the post back to Today', JSON.stringify(afterToday));
} else ok('Save moves a scheduled post back to Today');

await openEdit('Customer A');
await page.click('#dsp-edit-dialog [data-act="edit-park"]');
await page.evaluate(() => {
  window.__dspVisibleFrame = { top: 0, left: 0, width: window.innerWidth, height: 360 };
  window.dispatchEvent(new Event('resize'));
});
await delay(30);
const keyboard = await page.evaluate(() => {
  const dialog = document.getElementById('dsp-edit-dialog');
  const save = dialog && dialog.querySelector('.dsp-actions button[data-act="save"]');
  const cancel = dialog && dialog.querySelector('.dsp-actions button[data-act="cancel"]');
  const schedule = dialog && dialog.querySelector('[data-act="edit-park"]');
  const frame = window.__dspVisibleFrame;
  const box = el => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, h: r.height };
  };
  const inside = r => !!(r && r.top >= frame.top - 1 && r.bottom <= frame.top + frame.height + 1 && r.h >= 40);
  return { save: box(save), cancel: box(cancel), schedule: box(schedule), saveIn: inside(box(save)), cancelIn: inside(box(cancel)), scheduleIn: inside(box(schedule)) };
});
if (!keyboard.saveIn || !keyboard.cancelIn || !keyboard.scheduleIn) fail('Schedule, Save, and Cancel stay tappable with the keyboard up', JSON.stringify(keyboard));
else ok('Schedule, Save, and Cancel stay on screen when the keyboard is up');
await page.click('#dsp-edit-dialog button[data-act="cancel"]');
await page.waitForFunction(() => !document.getElementById('dsp-edit-dialog'));
await page.evaluate(() => {
  delete window.__dspVisibleFrame;
  window.dispatchEvent(new Event('resize'));
});

await page.evaluate(() => { if (window.applyNight) window.applyNight(true); });
await openEdit('Customer A');
const night = await page.evaluate(() => {
  const chip = document.querySelector('#dsp-edit-dialog [data-act="edit-park"]');
  const now = document.querySelector('#dsp-edit-park-now');
  const cs = chip ? getComputedStyle(chip) : null;
  const ns = now ? getComputedStyle(now) : null;
  return {
    night: document.body.classList.contains('night'),
    chip: chip ? chip.textContent.trim() : '',
    now: now ? now.textContent.trim() : '',
    chipColor: cs ? cs.color : '',
    chipBg: cs ? cs.backgroundColor : '',
    nowColor: ns ? ns.color : '',
  };
});
if (!night.night || night.chip !== 'Schedule' || night.now !== "Today's queue" || !night.chipColor || night.chipColor === night.chipBg) {
  fail('night mode keeps the Edit post schedule control readable', JSON.stringify(night));
} else ok('night mode keeps the Edit post schedule control readable');
await page.click('#dsp-edit-dialog button[data-act="cancel"]');

if (errors.length) fail('page errors', errors.join(' | '));
else ok('no page errors');

await browser.close();
server.kill();
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all edit schedule ui checks passed');
