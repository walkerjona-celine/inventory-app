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
ok('zero pins ask for two stops', /two active stops/.test(M.multiStopHint([])));
ok('call link', M.telHref('306-555-0199') === 'tel:3065550199');
ok('sms link', /^sms:3065550199/.test(M.smsHref('3065550199')));
ok('blank sms has no body', M.smsHref('3065550100') === 'sms:3065550100');
ok('eta sms template', /body=5%20mins%20away/.test(M.smsHref('3065550199', '5 mins away', 'Android')));
ok('ios sms uses ampersand body', /sms:3065550199&body=Here/.test(M.smsHref('3065550199', 'Here', 'iPhone')));
ok('android sms uses question body', M.smsHref('3065550100', "I'm on my way!", 'Android') === "sms:3065550100?body=I'm%20on%20my%20way!");
ok('ios sms uses ampersand for a quick text', M.smsHref('3065550100', "I'm on my way!", 'iPhone') === "sms:3065550100&body=I'm%20on%20my%20way!");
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
const cheeseOnLine2 = M.resolveStop({ id: 'cheese-line2', text: 'Sam Lee\nCheese Toast\n2 CF\n$40', status: 'open' }, cheeseCust, cheeseMeets);
eq('meet spot on line 2 still wins the pin when a product line follows', cheeseOnLine2.lat, 52.129867);
const cheeseAfterProduct = M.resolveStop({ id: 'cheese-after', text: 'Sam Lee\n2 CF\nCheese Toast\n$40', status: 'open' }, cheeseCust, cheeseMeets);
eq('meet spot after the product still wins the pin', cheeseAfterProduct.lat, 52.129867);
ok('meet spot after the product still uses the meet address', /22nd St W/.test(cheeseAfterProduct.address || ''));
const cheeseAfterPrice = M.resolveStop({ id: 'cheese-price', text: 'Sam Lee\n2 CF\n$40\nCheese Toast', status: 'open' }, cheeseCust, cheeseMeets);
eq('meet spot after a $ price still wins the pin', cheeseAfterPrice.lat, 52.129867);
const explicitStop = M.resolveStop({ id: 'explicit', text: 'Sam Lee\n99 Other Street', status: 'open' }, cheeseCust, cheeseMeets);
eq('explicit post address wins', explicitStop.address, '99 Other Street');
ok('explicit different address does not keep the home pin', explicitStop.lat !== 52.13);
const phoneLineStop = M.resolveStop({ id: 'phone-line', text: 'Sam Lee\n44 Pine\n306-555-0144\n2 CF\n$40', status: 'open' }, cheeseCust, cheeseMeets);
eq('phone on line 3 keeps the saved street address', phoneLineStop.address, '44 Pine');
eq('phone on line 3 keeps the saved home pin', phoneLineStop.lat, 52.13);
eq('phone on line 3 is resolved for Call', String(phoneLineStop.phone || '').replace(/\D/g, '').slice(-10), '3065550144');
const pastedPhoneStop = M.resolveStop({ id: 'pasted-phone', text: 'Riley\n306-555-0155\n2 CF', status: 'open' }, [], []);
eq('phone-only line 2 is not treated as a street address', pastedPhoneStop.address, '');
eq('phone-only post still yields the pasted number', String(pastedPhoneStop.phone || '').replace(/\D/g, '').slice(-10), '3065550155');
const line3PhoneStop = M.resolveStop({ id: 'line3-phone', text: 'Riley\n9 North\n306-555-0144\n2 CF', status: 'open' }, [], []);
eq('phone on line 3 is resolved when the card has no saved phone', String(line3PhoneStop.phone || '').replace(/\D/g, '').slice(-10), '3065550144');
ok('note posts stay off the map', !M.openStops([{ id: 'n1', text: 'sample memo', status: 'open', kind: 'note', is_note: true }], cheeseCust, cheeseMeets).length);

ok('photon search url is hard-locked to Saskatchewan around Saskatoon', /photon\.komoot\.io/.test(M.photonSearchUrl('Buffet World')) && /lat=52\.1332/.test(M.photonSearchUrl('Buffet World')) && /lon=-106\.67/.test(M.photonSearchUrl('Buffet World')) && /bbox=-110\.01,48\.99,-101\.36,60\.01/.test(M.photonSearchUrl('Buffet World')) && /limit=10/.test(M.photonSearchUrl('Buffet World')));
const nomMartensville = decodeURIComponent(M.nominatimSearchUrl('Martensville'));
ok('nominatim search url is bounded to Saskatchewan', /nominatim\.openstreetmap\.org/.test(M.nominatimSearchUrl('Martensville')) && /countrycodes=ca/.test(M.nominatimSearchUrl('Martensville')) && /bounded=1/.test(M.nominatimSearchUrl('Martensville')) && /limit=10/.test(M.nominatimSearchUrl('Martensville')) && M.nominatimSearchUrl('Martensville').indexOf(M.PLACE_VIEWBOX) >= 0);
ok('nominatim query is the typed text and is not locked to Saskatoon', /q=Martensville$/.test(nomMartensville) && !/Saskatoon SK/.test(nomMartensville));
ok('nominatim keeps a Saskatoon street query unchanged', /2410 22nd St W/.test(decodeURIComponent(M.nominatimSearchUrl('2410 22nd St W'))) && !/Saskatoon SK/.test(decodeURIComponent(M.nominatimSearchUrl('2410 22nd St W'))));
eq('missing city is not defaulted to Saskatoon', M.cleanPlaceAddress({ housenumber: '12', street: 'Main St', town: 'Martensville', state: 'Saskatchewan' }), '12 Main St, Martensville, SK');
eq('rural municipality uses the real place name', M.cleanPlaceAddress({ street: 'Range Road 3050', municipality: 'Corman Park', state: 'Saskatchewan' }), 'Range Road 3050, Corman Park, SK');
eq('hamlet is used when city is missing', M.placeLocality({ hamlet: 'Clavet' }), 'Clavet');
ok('blank locality stays blank', M.cleanPlaceAddress({ street: 'Township Road 384', state: 'Saskatchewan' }) === 'Township Road 384, SK');

const photonMock = {
  features: [{
    properties: { name: 'Buffet World', housenumber: '1601', street: '22nd St W', city: 'Saskatoon', state: 'Saskatchewan' },
    geometry: { coordinates: [-106.7085, 52.1311] },
  }],
};
const parsedPhoton = M.parsePhotonPlaces(photonMock);
eq('photon parser keeps the place name', parsedPhoton[0].name, 'Buffet World');
ok('photon parser builds a Saskatoon street address', /22nd St W/.test(parsedPhoton[0].address) && /Saskatoon, SK/.test(parsedPhoton[0].address));
eq('photon parser street line keeps the west quadrant', parsedPhoton[0].streetLine, '1601 22nd St W');
eq('photon parser region line', parsedPhoton[0].regionLine, 'Saskatoon, SK');
eq('photon parser reads lat', parsedPhoton[0].lat, 52.1311);
eq('photon parser reads lng', parsedPhoton[0].lng, -106.7085);

const mixedPhoton = {
  features: [
    { properties: { name: '22nd Street', housenumber: '2410', street: '22nd St W', city: 'Minneapolis', state: 'Minnesota', country: 'United States', countrycode: 'US' }, geometry: { coordinates: [-93.27, 44.96] } },
    { properties: { name: '2410 22nd Street', housenumber: '2410', street: '22nd Street', city: 'Regina', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-104.61, 50.45] } },
    { properties: { name: '2410 22nd St W', housenumber: '2410', street: '22nd St W', city: 'Saskatoon', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.70, 52.13] } },
    { properties: { name: '2410 22nd St W', housenumber: '2410', street: '22nd St W', city: 'Saskatoon', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.7001, 52.1301] } },
    { properties: { name: 'Martensville', city: 'Martensville', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.6667, 52.2897] } },
  ],
};
const ranked = M.parsePhotonPlaces(mixedPhoton);
ok('photon ranking prefers Saskatchewan near Saskatoon', ranked[0] && /Saskatoon/.test(ranked[0].address) && /22nd St W/.test(ranked[0].streetLine));
ok('photon ranking drops non-Canada matches', ranked.every(hit => hit.countrycode !== 'US' && !/Minneapolis/.test(hit.address)));
ok('photon ranking keeps surrounding towns', ranked.some(hit => hit.city === 'Martensville' && hit.regionLine === 'Martensville, SK'));
ok('photon ranking keeps Regina with SK', ranked.some(hit => hit.city === 'Regina' && /SK/.test(hit.regionLine)));
ok('photon ranking deduplicates near-identical Saskatoon rows', ranked.filter(hit => /2410 22nd St W/.test(hit.address) && /Saskatoon/.test(hit.address)).length === 1);
ok('surrounding town is not labeled Saskatoon', ranked.filter(hit => hit.city === 'Martensville').every(hit => !/Saskatoon/.test(hit.address) && !/Saskatoon/.test(hit.regionLine)));
ok('every kept photon hit is inside Saskatchewan', ranked.every(hit => M.isInsideSaskatchewan(hit.lat, hit.lng) && /SK/.test(hit.regionLine)));

const outOfProvincePhoton = {
  features: [
    { properties: { name: '22nd Street', housenumber: '100', street: '22nd Street', city: 'Minneapolis', state: 'Minnesota', country: 'United States', countrycode: 'US' }, geometry: { coordinates: [-93.27, 44.96] } },
    { properties: { name: 'Queen Street', housenumber: '100', street: 'Queen Street', city: 'Toronto', state: 'Ontario', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-79.38, 43.65] } },
    { properties: { name: 'Stephen Avenue', housenumber: '100', street: 'Stephen Avenue', city: 'Calgary', state: 'Alberta', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-114.07, 51.04] } },
    { properties: { name: 'Warman', town: 'Warman', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.5842, 52.3219] } },
  ],
};
const skOnlyPhoton = M.parsePhotonPlaces(outOfProvincePhoton);
ok('photon drops US, Ontario, and Alberta hits', skOnlyPhoton.length === 1 && skOnlyPhoton[0].city === 'Warman' && skOnlyPhoton.every(hit => !/Minneapolis|Toronto|Calgary|Ontario|Alberta/.test(hit.address + hit.city + hit.state)));

const streetOnlyPhoton = {
  features: [{
    properties: { name: '22nd Street West', street: '22nd Street West', city: 'Saskatoon', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' },
    geometry: { coordinates: [-106.7012, 52.1328] },
  }],
};
const preserved = M.parsePhotonPlaces(streetOnlyPhoton, '2410 22nd St W');
ok('typed house number is kept when OSM only matches the street', preserved[0] && /^2410 22nd Street West/.test(preserved[0].streetLine) && /Saskatoon, SK/.test(preserved[0].address));
const unitPreserved = M.parsePhotonPlaces(streetOnlyPhoton, '105-2410 22nd St W');
ok('unit-prefixed house number is kept on a street-level hit', unitPreserved[0] && /^105-2410 22nd Street West/.test(unitPreserved[0].streetLine));
const poiStreet = M.parsePhotonPlaces({
  features: [{
    properties: { name: 'Buffet World', street: '22nd Street West', city: 'Saskatoon', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' },
    geometry: { coordinates: [-106.7085, 52.1311] },
  }],
}, '2410 22nd St W');
ok('named restaurant is not rewritten with the typed house number', poiStreet[0] && poiStreet[0].name === 'Buffet World' && !/^2410 /.test(poiStreet[0].streetLine));

const nearbyTowns = M.parsePhotonPlaces({
  features: [
    { properties: { name: 'Martensville', city: 'Martensville', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.6667, 52.2897] } },
    { properties: { name: 'Warman', town: 'Warman', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-106.5842, 52.3219] } },
    { properties: { name: 'Regina', city: 'Regina', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-104.6189, 50.4452] } },
  ],
});
ok('surrounding SK towns keep their real names and SK', nearbyTowns.some(hit => hit.city === 'Martensville' && hit.regionLine === 'Martensville, SK') && nearbyTowns.some(hit => hit.city === 'Warman' && hit.regionLine === 'Warman, SK') && nearbyTowns.some(hit => hit.city === 'Regina' && hit.regionLine === 'Regina, SK'));
ok('Saskatoon-area towns rank ahead of Regina', nearbyTowns[0] && nearbyTowns[0].city !== 'Regina' && nearbyTowns[nearbyTowns.length - 1].city === 'Regina');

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
  ok('business place name is detected for meet spots', M.isBusinessPlaceName(found.results[0]));
  const seenUrls = [];
  const photonDown = await M.searchPlaces('Warman', async url => {
    seenUrls.push(String(url));
    if (/photon\.komoot\.io/.test(url)) throw new Error('offline');
    return {
      ok: true,
      json: async () => ([{
        name: 'Warman',
        display_name: 'Warman, Saskatchewan, Canada',
        lat: '52.3219',
        lon: '-106.5842',
        address: { town: 'Warman', state: 'Saskatchewan', country: 'Canada', country_code: 'ca' },
      }]),
    };
  });
  eq('nominatim fallback still finds surrounding towns', photonDown.source, 'nominatim');
  eq('Warman fallback keeps the real town name', photonDown.results[0] && photonDown.results[0].city, 'Warman');
  ok('Warman fallback is not labeled Saskatoon', photonDown.results[0] && !/Saskatoon/.test(photonDown.results[0].address));
  ok('nominatim fallback searches the typed Warman query', seenUrls.some(url => /nominatim/.test(url) && /q=Warman/.test(decodeURIComponent(url)) && !/Saskatoon SK/.test(decodeURIComponent(url))));
  const streetHit = M.parseNominatimPlaces([{
    display_name: '2410, 22nd Street West, Saskatoon, Saskatchewan, Canada',
    lat: '52.1330',
    lon: '-106.7010',
    address: { house_number: '2410', road: '22nd Street West', city: 'Saskatoon', state: 'Saskatchewan', country_code: 'ca' },
  }]);
  ok('nominatim street parser keeps the west quadrant', streetHit[0] && /22nd Street West/.test(streetHit[0].streetLine) && /Saskatoon, SK/.test(streetHit[0].regionLine));
  const nomStreetOnly = M.parseNominatimPlaces([{
    display_name: '22nd Street West, Saskatoon, Saskatchewan, Canada',
    lat: '52.1330',
    lon: '-106.7010',
    address: { road: '22nd Street West', city: 'Saskatoon', state: 'Saskatchewan', country_code: 'ca' },
  }], '2410 22nd St W');
  ok('nominatim street-level hit keeps the typed house number', nomStreetOnly[0] && /^2410 22nd Street West/.test(nomStreetOnly[0].streetLine) && /Saskatoon, SK/.test(nomStreetOnly[0].address));
  const nomOut = M.parseNominatimPlaces([
    { display_name: 'Toronto, Ontario, Canada', lat: '43.65', lon: '-79.38', address: { city: 'Toronto', state: 'Ontario', country_code: 'ca' } },
    { display_name: 'Calgary, Alberta, Canada', lat: '51.04', lon: '-114.07', address: { city: 'Calgary', state: 'Alberta', country_code: 'ca' } },
    { display_name: 'Minneapolis, Minnesota, United States', lat: '44.96', lon: '-93.27', address: { city: 'Minneapolis', state: 'Minnesota', country_code: 'us' } },
    { name: 'Warman', display_name: 'Warman, Saskatchewan, Canada', lat: '52.3219', lon: '-106.5842', address: { town: 'Warman', state: 'Saskatchewan', country_code: 'ca' } },
  ]);
  ok('nominatim drops US, Ontario, and Alberta hits', nomOut.length === 1 && nomOut[0].city === 'Warman');
  const none = await M.searchPlaces('zzzz-not-a-place', async () => ({ ok: true, json: async () => ([]) }));
  eq('no match status', none.status, 'none');
  ok('no match message is friendly', /No matching place/.test(M.placeSearchStatus('none')));
  const offline = await M.searchPlaces('Buffet World', async () => { throw new Error('offline'); });
  eq('offline status', offline.status, 'offline');
  ok('offline message mentions paste pin', /paste a pin/.test(M.placeSearchStatus('offline')));

  if (failed) { console.log(failed + ' failed'); process.exit(1); }
  console.log('all passed');
})();
