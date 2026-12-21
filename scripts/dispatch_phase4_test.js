/* Logic checks for Dispatch phase 4 offline cache, claims, map styles, and Google Contacts CSV. */
const C = require('../dispatch-contacts.js');
const M = require('../dispatch-map.js');
const S = require('../dispatch-sync.js');
const L = require('../dispatch-logic.js');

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

eq('compact clock', L.clockShort({ hour: 1, minute: 56, iso: '2026-12-21' }), '1:56 AM');
ok('blank post keeps claim fields', L.blankPost('x').claimed_by === '' && L.blankPost('x').claimed_by_id === '');

S.writeCache({
  posts: [{ id: 'p1', text: 'Sam 2 boxes', status: 'open' }],
  customers: [{ id: 'c1', name: 'Sam' }],
  meets: [{ id: 'm1', name: 'Saskatoon Inn' }],
});
const cache = S.readCache();
eq('cache keeps posts', cache.posts[0].id, 'p1');
eq('cache keeps customers', cache.customers[0].name, 'Sam');
eq('cache keeps meets', cache.meets[0].name, 'Saskatoon Inn');
ok('cache helpers never mention a trail field', !('trail' in S) && !('driverFix' in cache));

S.enqueue({ kind: 'post', payload: { id: 'p1', text: 'old' } });
S.enqueue({ kind: 'post', payload: { id: 'p1', text: 'new' } });
eq('queue compact keeps the latest post write', S.readQueue().length, 1);
eq('queue compact keeps the new text', S.readQueue()[0].payload.text, 'new');
eq('offline status with queue', S.statusLabel({ offline: true, queued: 2 }), 'Offline · 2 queued');
eq('syncing status', S.statusLabel({ syncing: true }), 'Syncing...');
eq('idle status stays quiet', S.statusLabel({}), '');

const claimed = S.applyClaim({ id: 'p1', claimed_by: '', claimed_by_id: '' }, 'Lee', 'u-lee', '2026-12-21T08:00:00Z');
eq('claim stores the driver name', claimed.claimed_by, 'Lee');
const unclaimed = S.applyClaim(claimed, 'Lee', 'u-lee', '2026-12-21T08:01:00Z');
eq('tapping again unclaims', unclaimed.claimed_by, '');
const taken = S.applyClaim(claimed, 'Habeeb', 'u-habeeb', '2026-12-21T08:02:00Z');
eq('another driver can take over', taken.claimed_by, 'Habeeb');
eq('claim badge', S.claimLabel('Lee'), 'Claimed · Lee');
eq('unclaimed pin stays steel blue', S.claimColor(''), '#4F8AC9');
ok('two drivers get distinct pin colors', S.claimColor('Lee') !== S.claimColor('Habeeb'));

eq('light default map style', S.defaultMapStyle(false), 'classic');
eq('dark default map style', S.defaultMapStyle(true), 'dark');
eq('unsaved style follows night mode', S.resolveMapStyle(true), 'dark');
S.saveMapStyle('satellite');
eq('manual map style is remembered', S.resolveMapStyle(true), 'satellite');
ok('classic street uses osm', /tile\.openstreetmap\.org/.test(S.mapStyle('classic').url));
ok('dark road uses osm tiles', /tile\.openstreetmap\.org/.test(S.mapStyle('dark').url) && S.mapStyle('dark').darkTiles);
ok('satellite uses esri imagery', /World_Imagery/.test(S.mapStyle('satellite').url) && /\{z\}\/\{y\}\/\{x\}/.test(S.mapStyle('satellite').url));
ok('clean terrain uses opentopo', /opentopomap/.test(S.mapStyle('terrain').url));
ok('no carto tile urls remain', Object.keys(S.MAP_STYLES).every(id => !/cartocdn/.test(S.MAP_STYLES[id].url)));
S.saveMapStyle('classic');
localStorage.setItem('depot.mapStyle', 'clean');
eq('saved clean falls back to classic in light mode', S.resolveMapStyle(false), 'classic');
eq('saved clean falls back to dark in dark mode', S.resolveMapStyle(true), 'dark');
ok('clean style lookup uses classic osm', /openstreetmap/.test(S.mapStyle('clean').url));
ok('gps throttle ignores tiny moves', M.acceptLiveFix({ lat: 52.1332, lng: -106.67 }, { lat: 52.13321, lng: -106.67001 }, 1000, 2000) === false);
ok('gps throttle accepts a 50m move', M.acceptLiveFix({ lat: 52.1332, lng: -106.67 }, { lat: 52.1342, lng: -106.67 }, 1000, 2000) === true);

const prev = [{ id: 'a', text: 'Sam', status: 'open', updated_at: '1' }];
const edited = S.detectAlerts(prev, [{ id: 'a', text: 'Sam edited', status: 'open', updated_at: '2' }]);
eq('remote edit is an updated alert', edited[0] && edited[0].kind, 'updated');
const cancelled = S.detectAlerts(prev, []);
eq('missing open stop is a cancelled alert', cancelled[0] && cancelled[0].kind, 'cancelled');
ok('own recent write is skipped', S.detectAlerts(prev, [{ id: 'a', text: 'mine', status: 'open', updated_at: '3' }], { skipIds: new Set(['a']) }).length === 0);

const cards = [
  C.coerceCustomer({ first_name: 'Sam', last_name: 'Lee', company: 'North Shop', phones: [{ number: '3065550199', type: 'Mobile' }, { number: '3065550100', type: 'Work' }], email: 'sam@example.test', addresses: ['44 Pine'], notes: 'side door' }),
];
const google = C.customersToGoogleCsv(cards);
ok('google csv uses the required headers', google.split(/\r?\n/)[0] === C.GOOGLE_CSV_HEADERS.join(','));
const round = C.parseCsv(google);
eq('google csv round trip first name', round[0].first_name, 'Sam');
eq('google csv round trip last name', round[0].last_name, 'Lee');
eq('google csv round trip company', round[0].company, 'North Shop');
eq('google csv round trip phone', C.phoneKey(round[0].phones[0]), '3065550199');
eq('google csv round trip second phone', C.phoneKey(round[0].phones[1]), '3065550100');
eq('google csv round trip email', round[0].email, 'sam@example.test');
eq('google csv round trip address', round[0].addresses[0].text, '44 Pine');
ok('google csv omits usual meet', !/usual_meet/i.test(google));
const labeled = C.customersToGoogleCsv([
  C.coerceCustomer({ first_name: 'Pat', last_name: 'Ng', phones: [{ number: '3065557777', type: 'Mobile' }], addresses: [{ label: 'Home', text: '18 River' }, { label: 'Work', text: '90 Broad' }], usual_meet_id: 'cheesetoast-restaurant' }),
]);
ok('google csv exports a second labeled address', /Work/.test(labeled) && /90 Broad/.test(labeled));
ok('google csv still omits usual_meet_id', !/usual_meet/i.test(labeled) && !/cheesetoast-restaurant/.test(labeled));
eq('google csv parses the work address back', C.parseCsv(labeled)[0].addresses[1].text, '90 Broad');
eq('google csv round trip notes', round[0].notes, 'side door');
ok('google csv import feeds preview', C.previewImport(round, []).length === 1);

ok('multi-stop still needs two pins', M.googleMultiStopUrl([{ lat: 52.1, lng: -106.6 }]) === '');
ok('alerts mute can be saved', S.setAlertsMuted(true) === true && S.alertsMuted() === true);

S.writeDraft({ text: 'Pat\n18 River\n2 CF', first: true, park: '2026-12-22', note: false });
const draft = S.readDraft();
eq('draft keeps unsent composer text', draft.text, 'Pat\n18 River\n2 CF');
ok('draft keeps New Customer and Future Post flags', draft.first === true && draft.park === '2026-12-22' && draft.note === false);
ok('draft stays in localStorage only', localStorage.getItem('depot.dsp.draft') && !('trail' in draft) && !('lat' in draft));
S.writeDraft({ text: '   ', first: true });
eq('clearing the textarea drops the saved draft', S.readDraft().text, '');
S.writeDraft({ text: 'still unsent', note: true });
S.clearDraft();
eq('posting clears the saved draft', S.readDraft().text, '');
ok('cleared draft leaves localStorage', !localStorage.getItem('depot.dsp.draft'));

if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all passed');
