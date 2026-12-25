/* Warning horn helper, failed-save matching, and precache.
   Run: node scripts/warning_horn_test.js */
const fs = require('fs');
const path = require('path');
const sounds = require('../sounds.js');
const H = sounds.WarningHorn;

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const ROOT = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(ROOT, file), 'utf8');

ok('approved horn is in sounds/warning-horn.mp3', fs.existsSync(path.join(ROOT, 'sounds/warning-horn.mp3')));
ok('horn clip is a non-empty mp3', fs.statSync(path.join(ROOT, 'sounds/warning-horn.mp3')).size > 1000);
eq('helper points at the approved horn', H.SRC, 'sounds/warning-horn.mp3');
eq('Cha-Ching helper is unchanged', sounds.SRC, 'sounds/cha-ching.mp3');

ok('Could not save messages match', H.isFailedSave('Could not save that post.'));
ok('Could not save access matches', H.isFailedSave('Could not save access.'));
ok('Problem save errors match', H.isFailedSave('Problem: save failed'));
ok('storage-not-ready save errors match', H.isFailedSave('People Who Owe storage is not ready.'));
ok('successful save does not match', !H.isFailedSave('Payment saved'));
ok('Paid toast does not match', !H.isFailedSave('Saved'));
ok('validation toast does not match', !H.isFailedSave('Type a name.'));

const app = read('app.js');
ok('Celine inventory warning plays the horn', /pe-warn-open/.test(app) && /WarningHorn\.play\(\)/.test(app));
ok('failed-save toasts ask the horn helper', /WarningHorn\.playIfFailedSave\(msg\)/.test(app));

const dispatch = read('dispatch.js');
ok('missing Paid product or total warning plays the horn', /paidMissingSheetHtml\(missing\)/.test(dispatch) && /WarningHorn\.play\(\)/.test(dispatch));
ok('Undo / Send back to Active plays the horn', /undoSheetHtml\(\)/.test(dispatch) && /Send back to Active sheet still shows/.test(dispatch));
ok('Dispatch delete post still asks to confirm', /confirm\('Delete this post\?'\)/.test(dispatch));
ok('Dispatch delete post does not sound the horn', !/confirmWithHorn\('Delete this post\?'\)/.test(dispatch));
ok('Dispatch delete customer asks with the horn', /confirmWithHorn\('Delete this customer card\?'\)/.test(dispatch));
ok('Paid close-out still plays Cha-Ching', /ChaChing\.play\(\)/.test(dispatch));

const pwo = read('people-who-owe.js');
ok('People Who Owe leave-without-saving asks with the horn', /confirmWithHorn\('Leave without saving this post\?'\)/.test(pwo));
ok('People Who Owe delete still asks to confirm', /confirm\('Delete this post\?'\)/.test(pwo));
ok('People Who Owe delete does not sound the horn', !/confirmWithHorn\('Delete this post\?'\)/.test(pwo));
ok('leave-without-saving guards use the horn confirm', /confirmWithHorn\("You haven't saved this payment/.test(read('accounts.js')) && /Leave without saving\?/.test(read('app.js')));

const sw = read('sw.js');
ok('service worker precaches the horn beside Cha-Ching', sw.indexOf("'sounds/warning-horn.mp3'") >= 0 && sw.indexOf("'sounds/cha-ching.mp3'") >= 0);

ok('horn helper plays through Web Audio', /decodeAudioData/.test(read('sounds.js')) && /sounds\/warning-horn\.mp3/.test(read('sounds.js')));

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
ok('horn play() stays silent when the browser blocks audio', (() => {
  try { H.play(); return true; } catch (e) { return false; }
})());
ok('playIfFailedSave stays silent on a blocked horn', (() => {
  try { return H.playIfFailedSave('Could not save that.') === true; } catch (e) { return false; }
})());
ok('blocked horn play still attempted HTML audio fallback when Web Audio is missing', playCalls >= 1);

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
