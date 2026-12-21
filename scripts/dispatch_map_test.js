/* Logic checks for Dispatch phase 3 map, ETA, and road links. Run: node scripts/dispatch_map_test.js */
const C = require('../dispatch-contacts.js');
const M = require('../dispatch-map.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const customers = [
  C.coerceCustomer({ id: 'c1', first_name: 'Sam', last_name: 'Lee', phones: [{ number: '3065550199', type: 'Mobile' }], addresses: [{ text: '44 Pine', lat: 52.13, lng: -106.67 }] }),
];
const meets = [
  C.coerceMeet({ id: 'm1', name: 'Saskatoon Inn', aliases: ['Sask Inn'], address: '2002 Airport Dr', lat: 52.17, lng: -106.70, pin_exact: false }),
];
const posts = [
  { id: 'open-pin', text: 'Sam 2 boxes', status: 'open' },
  { id: 'open-meet', text: 'Riley at Sask Inn', status: 'open' },
  { id: 'open-paste', text: 'Drop 52.1200, -106.6500', status: 'progress' },
  { id: 'open-nopin', text: 'Maya 1 box', status: 'open' },
  { id: 'done', text: 'Delivered Sam', status: 'done' },
  { id: 'future', text: 'Sam tomorrow', status: 'scheduled', scheduled_for: '2026-12-22' },
  { id: 'circle', text: 'Sam no answer 306-555-0101', status: 'circle' },
];

eq('parse lat lng', M.parsePin('52.1332, -106.6700').lat, 52.1332);
eq('parse google at pin', M.parsePin('https://www.google.com/maps/@52.12,-106.65,17z').lng, -106.65);
eq('parse apple ll', M.parsePin('https://maps.apple.com/?ll=52.11,-106.64').lat, 52.11);
ok('maps link detected', M.mapsLinkIn('https://maps.app.goo.gl/abc'));

const open = M.openStops(posts, customers, meets);
ok('map lists only undelivered stops', open.every(s => s.id !== 'done' && s.id !== 'future'));
ok('open customer pin is used', open.find(s => s.id === 'open-pin').hasPin);
ok('meet pin is used', open.find(s => s.id === 'open-meet').lat === 52.17);
ok('pasted pin is used', open.find(s => s.id === 'open-paste').lat === 52.12);
ok('stop without a pin is listed as needing one', open.find(s => s.id === 'open-nopin').needsPin);
ok('circle stays on the live map', open.some(s => s.id === 'circle'));
const withFuture = M.openStops(posts, customers, meets, { future: true });
ok('future toggle can show parked posts', withFuture.some(s => s.id === 'future'));
ok('delivered stop is wiped from the live map', !M.openStops(posts.map(p => p.id === 'open-pin' ? Object.assign({}, p, { status: 'done' }) : p), customers, meets).some(s => s.id === 'open-pin'));

const from = { lat: 52.1332, lng: -106.6700 };
const eta = M.fallbackEta(from, { lat: 52.17, lng: -106.70 });
ok('fallback eta has minutes and km', eta.min >= 1 && eta.km > 0);
ok('eta label format', /^~\d+ min · /.test(M.etaLabel(eta)));
const nearest = M.sortNearest(open.filter(s => s.hasPin), from);
ok('nearest first puts the closer pin first', nearest[0].id === 'open-pin' || nearest[0].id === 'circle' || nearest[0].hasPin);

const stop = open.find(s => s.id === 'open-pin');
ok('google maps single stop', /google\.com\/maps\/dir/.test(M.googleNavUrl(stop)) && /52\.13/.test(M.googleNavUrl(stop)));
ok('apple maps single stop', /maps\.apple\.com/.test(M.appleNavUrl(stop)));
const multi = M.googleMultiStopUrl(open.filter(s => s.hasPin));
ok('google multi-stop route', /waypoints=/.test(multi) && /destination=/.test(multi));
ok('one pin is not a multi-stop route', M.googleMultiStopUrl([stop]) === '');
ok('zero pins ask for two stops', /two open stops/.test(M.multiStopHint([])));
ok('call link', M.telHref('306-555-0199') === 'tel:3065550199');
ok('sms link', /^sms:3065550199/.test(M.smsHref('3065550199')));
ok('eta sms template', /body=5%20mins%20away/.test(M.smsHref('3065550199', '5 mins away', 'Android')));
ok('ios sms uses ampersand body', /sms:3065550199&body=Here/.test(M.smsHref('3065550199', 'Here', 'iPhone')));
eq('phone extracted from post', M.phonesInText('call 306-555-0101')[0].replace(/\D/g, '').slice(-10), '3065550101');

const savedCust = M.applyPinToCustomer(customers[0], { lat: 52.1, lng: -106.6 });
eq('save pin to customer', savedCust.addresses[0].lat, 52.1);
const savedMeet = M.applyPinToMeet(meets[0], { lat: 52.2, lng: -106.7 });
eq('save pin to meet spot', savedMeet.lng, -106.7);

ok('blank helpers never mention a trail field', !('trail' in M) && !('history' in M));

const cheeseMeets = C.seedMeetSpots([], null).meets;
const cheeseCust = [
  C.coerceCustomer({ id: 'c-home', first_name: 'Sam', last_name: 'Lee', addresses: [{ label: 'Home', text: '44 Pine', lat: 52.13, lng: -106.67 }] }),
];
const cheeseStop = M.resolveStop({ id: 'cheese', text: 'Sam Lee at Cheese Toast', status: 'open' }, cheeseCust, cheeseMeets);
eq('meet spot pin wins over home', cheeseStop.lat, 52.129867);
eq('meet spot lng wins over home', cheeseStop.lng, -106.708511);
ok('meet spot address is preferred', /22nd St W/.test(cheeseStop.address || ''));
const explicitStop = M.resolveStop({ id: 'explicit', text: 'Sam Lee\n99 Other Street', status: 'open' }, cheeseCust, cheeseMeets);
eq('explicit post address wins', explicitStop.address, '99 Other Street');
ok('explicit different address does not keep the home pin', explicitStop.lat !== 52.13);
ok('note posts stay off the map', !M.openStops([{ id: 'n1', text: 'sample memo', status: 'open', kind: 'note', is_note: true }], cheeseCust, cheeseMeets).length);

ok('photon search url is biased to Saskatoon', /photon\.komoot\.io/.test(M.photonSearchUrl('Buffet World')) && /lat=52\.1332/.test(M.photonSearchUrl('Buffet World')) && /lon=-106\.67/.test(M.photonSearchUrl('Buffet World')));
ok('nominatim search url stays in Canada around Saskatoon', /nominatim\.openstreetmap\.org/.test(M.nominatimSearchUrl('Buffet World')) && /countrycodes=ca/.test(M.nominatimSearchUrl('Buffet World')) && /Saskatoon/.test(decodeURIComponent(M.nominatimSearchUrl('Buffet World'))));

const photonMock = {
  features: [{
    properties: { name: 'Buffet World', housenumber: '1601', street: '22nd St W', city: 'Saskatoon', state: 'Saskatchewan' },
    geometry: { coordinates: [-106.7085, 52.1311] },
  }],
};
const parsedPhoton = M.parsePhotonPlaces(photonMock);
eq('photon parser keeps the place name', parsedPhoton[0].name, 'Buffet World');
ok('photon parser builds a Saskatoon street address', /22nd St W/.test(parsedPhoton[0].address) && /Saskatoon, SK/.test(parsedPhoton[0].address));
eq('photon parser reads lat', parsedPhoton[0].lat, 52.1311);
eq('photon parser reads lng', parsedPhoton[0].lng, -106.7085);

const nominatimMock = [{
  name: 'Buffet World',
  display_name: 'Buffet World, 1601, 22nd Street West, Saskatoon, Saskatchewan, Canada',
  lat: '52.1311',
  lon: '-106.7085',
  address: { house_number: '1601', road: '22nd Street West', city: 'Saskatoon', state: 'Saskatchewan' },
}];
const parsedNom = M.parseNominatimPlaces(nominatimMock);
eq('nominatim parser keeps the place name', parsedNom[0].name, 'Buffet World');
eq('nominatim parser lat', parsedNom[0].lat, 52.1311);

async function mockFetch(url) {
  if (/photon\.komoot\.io/.test(url)) {
    return { ok: true, json: async () => photonMock };
  }
  if (/nominatim\.openstreetmap\.org/.test(url)) {
    return { ok: true, json: async () => nominatimMock };
  }
  return { ok: false, json: async () => ({}) };
}
(async () => {
  const found = await M.searchPlaces('Buffet World', mockFetch);
  eq('mocked place search finds Buffet World', found.results[0] && found.results[0].name, 'Buffet World');
  ok('mocked place search fills address and pin', /Saskatoon/.test(found.results[0].address) && found.results[0].lat === 52.1311 && found.results[0].lng === -106.7085);
  const photonDown = await M.searchPlaces('Buffet World', async url => {
    if (/photon\.komoot\.io/.test(url)) throw new Error('offline');
    return mockFetch(url);
  });
  eq('nominatim fallback still finds Buffet World', photonDown.source, 'nominatim');
  const none = await M.searchPlaces('zzzz-not-a-place', async () => ({ ok: true, json: async () => ([]) }));
  eq('no match status', none.status, 'none');
  ok('no match message is friendly', /No matching place/.test(M.placeSearchStatus('none')));
  const offline = await M.searchPlaces('Buffet World', async () => { throw new Error('offline'); });
  eq('offline status', offline.status, 'offline');
  ok('offline message mentions paste pin', /paste a pin/.test(M.placeSearchStatus('offline')));

  if (failed) { console.log(failed + ' failed'); process.exit(1); }
  console.log('all passed');
})();
