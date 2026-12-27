/* Web Audio playback, buffer cache, gesture unlock, and no HTML audio when Web Audio exists.
   Run: node scripts/sounds_web_audio_test.js */
const fs = require('fs');
const path = require('path');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');
const src = read('sounds.js');

ok('sounds.js fetches and decodes clips', /fetch\(soundUrl\(\)\)/.test(src) && /decodeAudioData/.test(src));
ok('sounds.js starts an AudioBufferSourceNode', /createBufferSource/.test(src) && /node\.start\(0\)/.test(src));
ok('gesture unlock listens for click as well as touch', /'click'/.test(src) && /touchstart/.test(src) && /pointerdown/.test(src) && /keydown/.test(src));
ok('gesture unlock also listens for touchend, pointerup, and change', /touchend/.test(src) && /pointerup/.test(src) && /'change'/.test(src));
ok('page load prefetches raw bytes and waits for a gesture to decode', /prefetchRaw/.test(src) && /function bind\(\) \{\s*try \{ prefetchRaw/.test(src));
ok('iPhone recovery listens for visibility, pageshow, focus, and context state', /visibilitychange/.test(src) && /pageshow/.test(src) && /'focus'/.test(src) && /onstatechange/.test(src));
ok('iPhone and iPad never take the HTML audio path', /isAppleMobile/.test(src) && /htmlAudioAllowed/.test(src));
ok('Cha-Ching stays capitalized in the sound helper comments', /Cha-Ching/.test(src));
ok('playback is cancelled if AudioContext does not resume within 1.5s', /PLAY_DEADLINE_MS = 1500/.test(src) && /cancelPendingPlayback/.test(src) && /playStillWanted/.test(src));
ok('returning to the app cancels queued Cha-Ching instead of flushing it', /cancelPendingPlayback\(\)/.test(src) && /pagehide/.test(src));

let audioConstructs = 0;
let htmlPlays = 0;
global.Audio = function () {
  audioConstructs += 1;
  this.preload = '';
  this.muted = false;
  this.volume = 1;
  this.currentTime = 0;
  this.playsInline = false;
  this.setAttribute = function () {};
  this.load = function () {};
  this.pause = function () {};
  this.play = function () {
    htmlPlays += 1;
    return Promise.resolve();
  };
};

let mediaWrites = 0;
const mediaSession = {};
Object.defineProperty(mediaSession, 'metadata', {
  configurable: true,
  get() { return null; },
  set() { mediaWrites += 1; },
});
Object.defineProperty(mediaSession, 'playbackState', {
  configurable: true,
  get() { return 'none'; },
  set() { mediaWrites += 1; },
});
mediaSession.setActionHandler = function () { mediaWrites += 1; };

Object.defineProperty(globalThis, 'navigator', {
  configurable: true,
  writable: true,
  value: {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    platform: 'iPhone',
    maxTouchPoints: 5,
    mediaSession: mediaSession,
  },
});

const docListeners = {};
const winListeners = {};
function addListener(bag, type, fn) {
  (bag[type] || (bag[type] = [])).push(fn);
}
function fire(bag, type) {
  (bag[type] || []).forEach(function (fn) { fn({ type: type }); });
}

global.document = {
  readyState: 'complete',
  visibilityState: 'visible',
  addEventListener: function (type, fn) { addListener(docListeners, type, fn); },
  getElementsByTagName: function () { return []; },
};
global.window = globalThis;
if (typeof globalThis.addEventListener !== 'function') {
  globalThis.addEventListener = function (type, fn) { addListener(winListeners, type, fn); };
}

let contextCount = 0;
let resumeCount = 0;
let closeCount = 0;
let clipStarts = 0;
let silentStarts = 0;
let lastStartedDuration = 0;
let lastCtx = null;
let resumeMode = 'ok';
let decodeCount = 0;

function FakeBuffer(duration) {
  this.duration = duration;
  this.length = Math.max(1, Math.round(duration * 44100));
  this.sampleRate = 44100;
  this.numberOfChannels = 1;
}

function FakeContext() {
  contextCount += 1;
  lastCtx = this;
  this.state = 'suspended';
  this.sampleRate = 44100;
  this.destination = {};
  this.onstatechange = null;
  this.resume = function () {
    resumeCount += 1;
    const ctx = this;
    if (resumeMode === 'reject') {
      resumeMode = 'ok';
      return Promise.reject(new Error('resume failed'));
    }
    if (resumeMode === 'stuck') {
      resumeMode = 'ok';
      ctx.state = 'interrupted';
      return Promise.resolve();
    }
    if (resumeMode === 'hang') {
      return new Promise(function (resolve) {
        ctx._hangResolve = function () {
          ctx.state = 'running';
          if (typeof ctx.onstatechange === 'function') ctx.onstatechange();
          resolve();
        };
      });
    }
    ctx.state = 'running';
    if (typeof ctx.onstatechange === 'function') ctx.onstatechange();
    return Promise.resolve();
  };
  this.close = function () {
    closeCount += 1;
    this.state = 'closed';
    if (typeof this.onstatechange === 'function') this.onstatechange();
    return Promise.resolve();
  };
  this.decodeAudioData = function (arr, success, failure) {
    decodeCount += 1;
    const buf = new FakeBuffer(0.4);
    try {
      if (typeof success === 'function') success(buf);
    } catch (e) {
      if (typeof failure === 'function') failure(e);
    }
    return Promise.resolve(buf);
  };
  this.createBuffer = function (channels, length, rate) {
    return new FakeBuffer(length / (rate || 44100));
  };
  this.createBufferSource = function () {
    const node = {
      buffer: null,
      connect: function () {},
      start: function () {
        const dur = node.buffer && node.buffer.duration || 0;
        lastStartedDuration = dur;
        if (dur > 0.05) clipStarts += 1;
        else silentStarts += 1;
      },
    };
    return node;
  };
}

global.AudioContext = FakeContext;
global.webkitAudioContext = FakeContext;

let fetchCount = 0;
const fetchUrls = [];
let fetchDelay = 0;
let fetchOk = true;
global.fetch = function (url) {
  fetchCount += 1;
  fetchUrls.push(String(url || ''));
  const wait = fetchDelay;
  const succeed = fetchOk;
  return new Promise(function (resolve) {
    setTimeout(function () {
      if (!succeed) {
        resolve({ ok: false, status: 404, arrayBuffer: function () { return Promise.resolve(new ArrayBuffer(0)); } });
        return;
      }
      resolve({
        ok: true,
        status: 200,
        arrayBuffer: function () { return Promise.resolve(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer); },
      });
    }, wait);
  });
};

function settle(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms || 20); });
}

(async function () {
  fetchOk = true;
  fetchDelay = 0;
  const sounds = require('../sounds.js');
  const ChaChing = sounds.ChaChing;
  const WarningHorn = sounds.WarningHorn;

  eq('Cha-Ching clip path is unchanged', ChaChing.SRC, 'sounds/cha-ching.mp3');
  eq('horn clip path is unchanged', WarningHorn.SRC, 'sounds/warning-horn.mp3');

  await settle(30);
  eq('DOMContentLoaded bind does not create AudioContext', contextCount, 0);
  ok('bind prefetches the Cha-Ching clip bytes', fetchUrls.some(u => /cha-ching\.mp3/.test(u)), JSON.stringify(fetchUrls));
  ok('bind prefetches the warning horn clip bytes', fetchUrls.some(u => /warning-horn\.mp3/.test(u)), JSON.stringify(fetchUrls));
  eq('bind does not decode before a gesture', decodeCount, 0);
  const fetchesAfterBind = fetchCount;

  fire(docListeners, 'touchend');
  await settle(30);
  ok('touchend unlock creates AudioContext', contextCount === 1, String(contextCount));
  ok('touchend unlock decodes the cached Cha-Ching bytes', decodeCount >= 1, String(decodeCount));
  eq('touchend unlock reuses the prefetched bytes', fetchCount, fetchesAfterBind);
  ok('touchend unlock plays a silent Web Audio buffer', silentStarts >= 1, String(silentStarts));
  eq('unlock does not construct HTML audio on iPhone', audioConstructs, 0);

  lastCtx.state = 'running';
  clipStarts = 0;
  ChaChing.play();
  eq('decoded running play starts the clip synchronously', clipStarts, 1);
  ok('decoded Cha-Ching buffer keeps a real clip duration', lastStartedDuration > 0.05, String(lastStartedDuration));
  eq('Cha-Ching play does not construct HTML audio when Web Audio exists', audioConstructs, 0);
  eq('Cha-Ching play does not call HTML audio.play', htmlPlays, 0);

  const fetchesAfterFirst = fetchCount;
  ChaChing.play();
  eq('second Cha-Ching play starts another buffer', clipStarts, 2);
  eq('second Cha-Ching play starts synchronously from the cached buffer', clipStarts, 2);
  eq('second Cha-Ching play reuses the cached buffer', fetchCount, fetchesAfterFirst);

  WarningHorn.play();
  await settle(30);
  eq('warning horn play starts a decoded buffer', clipStarts, 3);
  ok('horn fetch uses warning-horn.mp3', fetchUrls.some(u => /warning-horn\.mp3/.test(u)), JSON.stringify(fetchUrls));
  eq('warning horn play does not construct HTML audio when Web Audio exists', audioConstructs, 0);

  lastCtx.state = 'suspended';
  const resumesBefore = resumeCount;
  const startsBeforeResume = clipStarts;
  ChaChing.play();
  await settle(30);
  ok('play() resumes a suspended AudioContext', resumeCount > resumesBefore, String(resumeCount));
  eq('play() still starts the clip after resume', clipStarts, startsBeforeResume + 1);

  lastCtx.state = 'interrupted';
  resumeMode = 'ok';
  const contextsBeforeInterrupt = contextCount;
  const fetchesBeforeInterrupt = fetchCount;
  const decodeBeforeInterrupt = decodeCount;
  fire(docListeners, 'touchend');
  await settle(40);
  ok('interrupted AudioContext is replaced on the next tap', contextCount > contextsBeforeInterrupt, String(contextCount));
  ok('interrupted recovery closes the wedged context', closeCount >= 1, String(closeCount));
  ok('interrupted recovery re-decodes from cached raw bytes', decodeCount > decodeBeforeInterrupt, String(decodeCount));
  eq('interrupted recovery does not refetch the clip', fetchCount, fetchesBeforeInterrupt);
  resumeMode = 'ok';
  lastCtx.state = 'running';
  const startsAfterRecover = clipStarts;
  ChaChing.play();
  eq('play() after interrupted recovery starts synchronously', clipStarts, startsAfterRecover + 1);

  lastCtx.state = 'closed';
  const contextsBeforeClosed = contextCount;
  const fetchesBeforeClosed = fetchCount;
  fire(docListeners, 'click');
  await settle(40);
  ok('closed AudioContext is replaced on the next tap', contextCount > contextsBeforeClosed, String(contextCount));
  eq('closed recovery does not refetch the clip', fetchCount, fetchesBeforeClosed);
  lastCtx.state = 'running';
  const startsAfterClosed = clipStarts;
  ChaChing.play();
  eq('play() after closed recovery starts the clip', clipStarts, startsAfterClosed + 1);

  lastCtx.state = 'suspended';
  resumeMode = 'reject';
  const contextsBeforeReject = contextCount;
  fire(docListeners, 'pointerup');
  await settle(40);
  ok('failed resume recreates AudioContext on the next tap', contextCount > contextsBeforeReject, String(contextCount));
  resumeMode = 'ok';
  if (lastCtx) lastCtx.state = 'running';
  await settle(30);
  const startsAfterReject = clipStarts;
  ChaChing.play();
  eq('play() after failed resume starts the clip', clipStarts, startsAfterReject + 1);

  document.visibilityState = 'visible';
  lastCtx.state = 'interrupted';
  const resumesBeforeReturn = resumeCount;
  fire(docListeners, 'visibilitychange');
  fire(winListeners, 'pageshow');
  fire(winListeners, 'focus');
  await settle(20);
  ok('returning to the app resumes an interrupted AudioContext', resumeCount > resumesBeforeReturn, String(resumeCount));

  lastCtx.state = 'running';
  await settle(10);
  resumeMode = 'hang';
  lastCtx.state = 'suspended';
  const startsBeforeHang = clipStarts;
  ChaChing.play();
  await settle(40);
  eq('suspended play does not start Cha-Ching while resume is still hung', clipStarts, startsBeforeHang);
  document.visibilityState = 'hidden';
  fire(docListeners, 'visibilitychange');
  fire(winListeners, 'pagehide');
  document.visibilityState = 'visible';
  if (lastCtx && typeof lastCtx._hangResolve === 'function') lastCtx._hangResolve();
  fire(docListeners, 'visibilitychange');
  fire(winListeners, 'pageshow');
  fire(winListeners, 'focus');
  await settle(40);
  eq('hung Cha-Ching is cancelled and does not play late when the app reopens', clipStarts, startsBeforeHang);

  resumeMode = 'hang';
  lastCtx.state = 'suspended';
  const startsBeforeDeadline = clipStarts;
  ChaChing.play();
  await settle(1600);
  eq('AudioContext that stays suspended past 1.5s drops Cha-Ching', clipStarts, startsBeforeDeadline);
  if (lastCtx && typeof lastCtx._hangResolve === 'function') lastCtx._hangResolve();
  await settle(40);
  eq('late resume after the deadline still does not play the dropped Cha-Ching', clipStarts, startsBeforeDeadline);
  resumeMode = 'ok';
  if (lastCtx) lastCtx.state = 'running';

  fetchOk = false;
  let threw = false;
  try { ChaChing.play(); } catch (e) { threw = true; }
  await settle(30);
  ok('offline or missing clip never throws', !threw);

  const Ctx = global.AudioContext;
  global.AudioContext = null;
  global.webkitAudioContext = null;
  audioConstructs = 0;
  htmlPlays = 0;
  threw = false;
  try { ChaChing.play(); } catch (e) { threw = true; }
  ok('iPhone play stays silent and does not throw when AudioContext is missing', !threw);
  eq('iPhone never falls back to HTML audio', audioConstructs, 0);
  eq('iPhone never calls HTML audio.play', htmlPlays, 0);
  global.AudioContext = Ctx;
  global.webkitAudioContext = Ctx;

  eq('playback never writes navigator.mediaSession', mediaWrites, 0);

  if (failed) { console.log(failed + ' failed'); process.exit(1); }
  console.log('all passed');
})().catch(function (err) {
  console.log('FAIL web audio test crashed — ' + err);
  process.exit(1);
});
