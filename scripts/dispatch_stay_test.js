/* Last-view restore, Dispatch tab hashes, and slim feed cache. Run: node scripts/dispatch_stay_test.js */
const L = require('../dispatch-logic.js');
const S = require('../dispatch-sync.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const mem = {};
global.localStorage = {
  getItem(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
  setItem(k, v) { mem[k] = String(v); },
  removeItem(k) { delete mem[k]; },
};

ok('blank hash is treated as Home', L.isBlankAppHash('') && L.isBlankAppHash('#') && L.isBlankAppHash('#/'));
ok('Dispatch hash is not blank', !L.isBlankAppHash('#/dispatch') && !L.isBlankAppHash('#/dispatch/map'));
eq('short dispatch hash normalizes', L.normalizeAppHash('#dispatch'), '#/dispatch');
eq('map tab from hash', L.dispatchTabFromHash('#/dispatch/map'), 'map');
eq('customers tab from hash', L.dispatchTabFromHash('#/dispatch/customers'), 'customers');
eq('meet spots tab from hash', L.dispatchTabFromHash('#/dispatch/meets'), 'meets');
eq('plain Dispatch hash has no tab slug', L.dispatchTabFromHash('#/dispatch'), '');
eq('feed tab stays on #/dispatch', L.hashForDispatchTab('feed'), '#/dispatch');
eq('map tab hash', L.hashForDispatchTab('map'), '#/dispatch/map');
eq('import tab saves as Customers', L.hashForDispatchTab('import'), '#/dispatch/customers');
eq('blank reopen restores saved Dispatch', L.restoreAppHash('', '#/dispatch/map'), '#/dispatch/map');
eq('Home Screen start_url restores Dispatch', L.restoreAppHash('#/', '#/dispatch'), '#/dispatch');
eq('explicit Inventory hash wins over saved Dispatch', L.restoreAppHash('#/inventory', '#/dispatch'), '#/inventory');
eq('saved Home stays Home', L.restoreAppHash('', '#/'), '#/');
eq('no saved view opens Home', L.restoreAppHash('', ''), '#/');

S.writeCache({
  posts: [{
    id: 'p1',
    text: 'Stop A 2 boxes',
    status: 'open',
    photos: [{ id: 'ph1', w: 40, h: 30, data: 'data:image/jpeg;base64,' + 'A'.repeat(400) }],
    photoData: 'data:image/jpeg;base64,' + 'B'.repeat(400),
  }],
  customers: [{ id: 'c1', name: 'Customer A' }],
  meets: [{ id: 'm1', name: 'Sample Cafe' }],
});
const cache = S.readCache();
eq('slim cache keeps the post id', cache.posts[0].id, 'p1');
eq('slim cache keeps photo refs', cache.posts[0].photos[0].id, 'ph1');
ok('slim cache drops photo base64 blobs', !cache.posts[0].photos[0].data && !cache.posts[0].photoData);
ok('slim cache stays free of trail fields', !('trail' in cache.posts[0]) && !('lat' in cache));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
