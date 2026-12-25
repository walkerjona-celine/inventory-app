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
ok('iPhone and iPad never take the HTML audio path', /isAppleMobile/.test(src) && /htmlAudioAllowed/.test(src));
ok('Cha-Ching stays capitalized in the sound helper comments', /Cha-Ching/.test(src));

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

let contextCount = 0;
let resumeCount = 0;
let clipStarts = 0;
let silentStarts = 0;
let lastStartedDuration = 0;
let lastCtx = null;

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
  this.resume = function () {
    resumeCount += 1;
    this.state = 'running';
    return Promise.resolve();
  };
  this.decodeAudioData = function (arr, success, failure) {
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

const sounds = require('../sounds.js');
const ChaChing = sounds.ChaChing;
const WarningHorn = sounds.WarningHorn;

function settle(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms || 20); });
}

(async function () {
  eq('Cha-Ching clip path is unchanged', ChaChing.SRC, 'sounds/cha-ching.mp3');
  eq('horn clip path is unchanged', WarningHorn.SRC, 'sounds/warning-horn.mp3');

  fetchOk = false;
  let threw = false;
  try { ChaChing.play(); } catch (e) { threw = true; }
  await settle(30);
  ok('offline or missing clip never throws', !threw);
  eq('failed fetch does not start a clip', clipStarts, 0);
  eq('failed fetch does not construct HTML audio on iPhone', audioConstructs, 0);

  fetchOk = true;
  fetchDelay = 40;
  clipStarts = 0;
  ChaChing.play();
  await settle(10);
  eq('play() before decode does not start the clip yet', clipStarts, 0);
  await settle(80);
  eq('play() still sounds the clip after decode finishes', clipStarts, 1);
  ok('decoded Cha-Ching buffer keeps a real clip duration', lastStartedDuration > 0.05, String(lastStartedDuration));
  eq('Cha-Ching play does not construct HTML audio when Web Audio exists', audioConstructs, 0);
  eq('Cha-Ching play does not call HTML audio.play', htmlPlays, 0);

  const fetchesAfterFirst = fetchCount;
  ChaChing.play();
  await settle(30);
  eq('second Cha-Ching play starts another buffer', clipStarts, 2);
  eq('second Cha-Ching play reuses the cached buffer', fetchCount, fetchesAfterFirst);

  WarningHorn.play();
  await settle(50);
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

  const silentBefore = silentStarts;
  ChaChing.unlock();
  WarningHorn.unlock();
  await settle(30);
  ok('gesture unlock creates a shared AudioContext', contextCount === 1, String(contextCount));
  ok('gesture unlock plays a silent Web Audio buffer', silentStarts > silentBefore, String(silentStarts));
  eq('unlock does not construct HTML audio on iPhone', audioConstructs, 0);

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
