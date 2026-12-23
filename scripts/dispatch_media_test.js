/* Photo metadata, storage keys, and post photo refs. Run: node scripts/dispatch_media_test.js */
const Media = require('../dispatch-media.js');
const L = require('../dispatch-logic.js');
const C = require('../dispatch-contacts.js');
const S = require('../dispatch-sync.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

eq('media key prefix stays off dsp:% queries', Media.mediaKey('abc'), 'media:dsp:abc');
ok('media key is not a post key', !C.isPostKey(Media.mediaKey('abc')));
ok('plain post key is still a post', C.isPostKey('dsp:abc123'));
ok('dsp:% like would miss media keys', Media.mediaKey('abc').indexOf('dsp:') !== 0);
eq('photo id from media key', Media.photoIdFromKey('media:dsp:abc'), 'abc');

const refs = Media.coercePhotos([{ id: 'p1', w: 1400.4, h: 900.6 }, { id: 'p1', w: 10, h: 10 }, 'p2', { w: 3 }, null]);
eq('coerce keeps unique photo refs', refs.map(p => p.id).join(','), 'p1,p2');
eq('coerce rounds width', refs[0].w, 1400);
eq('coerce rounds height', refs[0].h, 901);
eq('string photo id gets empty size', refs[1].w, 0);

eq('removed photo ids', Media.removedPhotoIds([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }]).join(','), 'a');
eq('no removals when photos stay', Media.removedPhotoIds([{ id: 'a' }], [{ id: 'a' }]).length, 0);

const fit = Media.fitSize(2800, 1400, 1400);
eq('long edge scales to 1400', fit.w, 1400);
eq('short edge scales with the long edge', fit.h, 700);
const small = Media.fitSize(800, 600, 1400);
eq('small photos keep their size', small.w, 800);
eq('max edge constant', Media.MAX_EDGE, 1400);
ok('jpeg quality stays readable', Media.JPEG_QUALITY >= 0.8);

const rec = Media.coerceMediaRecord({ id: 'm1', w: 1200, h: 800, data: 'data:image/jpeg;base64,/9j/abc' });
eq('media record keeps id', rec.id, 'm1');
ok('media value is json with data', /"id":"m1"/.test(Media.mediaValue(rec)) && /data:image\/jpeg/.test(Media.mediaValue(rec)));
ok('blank media is rejected', Media.coerceMediaRecord({ id: 'x' }) == null);

ok('blank post starts with no photos', Array.isArray(L.blankPost('').photos) && L.blankPost('').photos.length === 0);
const kept = L.applyText({ id: 'post1', text: 'Pat', photos: [{ id: 'ph1', w: 100, h: 80 }] }, '2026-12-22');
eq('applyText keeps photo refs', kept.photos[0].id, 'ph1');
const claimed = L.setStatus(kept, 'circle', '2026-12-22T18:00:00.000Z');
eq('status change keeps photo refs', claimed.photos[0].id, 'ph1');
const parked = L.parkPost(kept, '2026-12-23', '2026-12-22', '2026-12-22T18:00:00.000Z');
eq('future post keeps photo refs', parked.photos[0].id, 'ph1');
const finished = L.setStatus(kept, 'close', '2026-12-22T18:05:00.000Z', 'Paid');
eq('Done strips photo refs', finished.photos.length, 0);

const mem = {};
global.localStorage = {
  getItem(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
  setItem(k, v) { mem[k] = String(v); },
  removeItem(k) { delete mem[k]; },
};
S.enqueue({ kind: 'media', payload: { id: 'ph1', w: 10, h: 8 }, idKey: 'ph1' });
S.enqueue({ kind: 'media', payload: { id: 'ph1', w: 20, h: 16 }, idKey: 'ph1' });
eq('queue compact keeps the latest media write', S.readQueue().filter(r => r.kind === 'media').length, 1);
eq('queue compact keeps the new photo size', S.readQueue()[0].payload.w, 20);
S.enqueue({ kind: 'post', payload: { id: 'post1', text: '', photos: [{ id: 'ph1', w: 20, h: 16 }] } });
ok('photo-only post can sit on the write queue', S.readQueue().some(r => r.kind === 'post' && r.payload.photos[0].id === 'ph1'));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
