/* Cha-Ching helper, cache-buster, and service-worker precache.
   Run: node scripts/cha_ching_test.js */
const fs = require('fs');
const path = require('path');
const C = require('../sounds.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

ok('approved clip is in sounds/cha-ching.mp3', fs.existsSync(path.join(ROOT, 'sounds/cha-ching.mp3')));
ok('clip is a non-empty mp3', fs.statSync(path.join(ROOT, 'sounds/cha-ching.mp3')).size > 1000);
eq('helper points at the approved clip', C.SRC, 'sounds/cha-ching.mp3');

eq('app cache-buster', read('app.js').match(/const APP_VERSION = '([^']+)'/)[1], 'v20261227b');
eq('version.json cache-buster', JSON.parse(read('version.json')).v, 'v20261227b');
eq('service worker cache-buster', read('sw.js').match(/const APP_VERSION = '([^']+)'/)[1], 'v20261227b');
ok('index.html cache-buster is v20261227b', /style\.css\?v=v20261227b/.test(read('index.html')) && /sounds\.js\?v=v20261227b/.test(read('index.html')) && /payment-alerts\.js\?v=v20261227b/.test(read('index.html')));
ok('index.html no longer uses v20261225a', read('index.html').indexOf('v20261225a') < 0);
ok('index.html no longer uses v20261225c', read('index.html').indexOf('v20261225c') < 0);
ok('index.html no longer uses v20261225d', read('index.html').indexOf('v20261225d') < 0);
ok('index.html no longer uses v20261225e', read('index.html').indexOf('v20261225e') < 0);
ok('index.html no longer uses v20261225f', read('index.html').indexOf('v20261225f') < 0);
ok('index.html no longer uses v20261227a', read('index.html').indexOf('v20261227a') < 0);

const sw = read('sw.js');
ok('service worker precaches the Cha-Ching clip', sw.indexOf("'sounds/cha-ching.mp3'") >= 0 && /cache\.add\(url\)/.test(sw));
ok('service worker precaches the warning horn', sw.indexOf("'sounds/warning-horn.mp3'") >= 0);
ok('service worker serves the cached clip', /soundPathFor/.test(sw) && /cache\.match\(soundUrl, \{ ignoreSearch: true \}\)/.test(sw));
ok('sound helper resolves the clip beside sounds.js', /sounds\\\.js/.test(read('sounds.js')) && /assetBase\(\) \+ file/.test(read('sounds.js')));
ok('Cha-Ching helper plays through Web Audio', /decodeAudioData/.test(read('sounds.js')) && /AudioContext/.test(read('sounds.js')) && /createBufferSource/.test(read('sounds.js')));
ok('sounds.js does not claim the media session', !/mediaSession\s*\.\s*(metadata|playbackState)\s*=/.test(read('sounds.js')) && !/mediaSession\.setActionHandler/.test(read('sounds.js')));
ok('HTML audio fallback is gated behind missing Web Audio', /htmlAudioAllowed/.test(read('sounds.js')) && /!hasWebAudio\(\) && !isAppleMobile\(\)/.test(read('sounds.js')));

const dispatch = read('dispatch.js');
ok('Dispatch Paid, Paid e-transfer, and Received on Account play the clip', /extra === 'Paid' \|\| extra === 'Paid e-transfer' \|\| extra === 'Received on Account'/.test(dispatch) && /ChaChing\.play\(\)/.test(dispatch));
ok('Dispatch Paid close-out is a button tap that plays Cha-Ching before save awaits', /menu\.addEventListener\('click'/.test(dispatch) && /onAct\(id, 'close', outcome\)/.test(dispatch) && /ChaChing\.play\(\)[\s\S]{0,400}await commit\(next\)/.test(dispatch));
ok('sounds.js drops a Cha-Ching play that cannot resume within the short deadline', /PLAY_DEADLINE_MS/.test(read('sounds.js')) && /cancelPendingPlayback/.test(read('sounds.js')) && /playStillWanted/.test(read('sounds.js')));
ok('payment watcher uses a 15s freshness window and catch-up baseline', /FRESH_MS = 15000/.test(read('payment-alerts.js')) && /catchUp/.test(read('payment-alerts.js')) && /pageshow/.test(read('payment-alerts.js')));
ok('other Dispatch close-outs are not named in the Cha-Ching play check', !/ChaChing\.play\(\)[\s\S]{0,80}Delivered \/ Owes/.test(dispatch));

const accounts = read('accounts.js');
ok('new Account payments play the clip', /!old && !isBal && Number\(e\.payment \|\| 0\) > 0/.test(accounts) && /ChaChing\.play\(\)/.test(accounts));
ok('local Dispatch payments announce remote alerts', /PaymentAlerts\.announceLocalDispatchPayment\(next\)/.test(dispatch));
ok('local Account payments announce remote alerts', /PaymentAlerts\.announceLocalAccountPayment\(e, a\.name\)/.test(accounts));
ok('payment watcher starts after sign-in', /PaymentAlerts\.start/.test(read('app.js')));

const pwo = read('people-who-owe.js');
ok('People Who Owe cards still have Edit and Delete only', /data-pwo-edit-btn/.test(pwo) && /data-pwo-del/.test(pwo) && !/>Paid</.test(pwo));

global.Audio = function () {
  throw new Error('no audio');
};
ok('play() stays silent when Audio cannot be constructed', (() => {
  try { C.play(); return true; } catch (e) { return false; }
})());

let playCalls = 0;
global.Audio = function () {
  this.preload = '';
  this.muted = false;
  this.volume = 1;
  this.currentTime = 0;
  this.playsInline = false;
  this.setAttribute = function () {};
  this.load = function () {};
  this.pause = function () {};
  this.play = function () {
    playCalls += 1;
    return Promise.reject(new Error('blocked'));
  };
};
ok('play() stays silent when the browser blocks audio', (() => {
  try { C.play(); return true; } catch (e) { return false; }
})());
ok('blocked play still attempted HTML audio fallback when Web Audio is missing', playCalls >= 1);

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
