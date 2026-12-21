/* Address normalization, fallback geocoding, and pin cache for Dispatch. Run: node scripts/dispatch_geocode_test.js */
const C = require('../dispatch-contacts.js');
global.DspContacts = C;
const M = require('../dispatch-map.js');

let failed = 0;
function ok(name, cond, detail) {
  if (cond) { console.log('ok  ' + name); return; }
  failed++;
  console.log('FAIL ' + name + (detail ? ' — ' + detail : ''));
}
function eq(name, a, b) { ok(name, a === b, JSON.stringify(a) + ' !== ' + JSON.stringify(b)); }

const store = { data: {} };
global.localStorage = {
  getItem(key) { return Object.prototype.hasOwnProperty.call(store.data, key) ? store.data[key] : null; },
  setItem(key, value) { store.data[key] = String(value); },
  removeItem(key) { delete store.data[key]; },
};

eq('lettered avenue north expands and defaults to Saskatoon', M.mapsQueryAddress('413 ave k n, Canada'), '413 Avenue K North, Saskatoon, SK');
eq('lettered avenue south expands', M.normalizeAddress('133 Avenue m s, Canada', { geocode: true, canada: true }), '133 Avenue M South, Saskatoon, SK, Canada');
eq('lettered avenue W stays the avenue letter', M.normalizeAddress('1102 Ave w north, Canada', { geocode: true, canada: true }), '1102 Avenue W North, Saskatoon, SK, Canada');
eq('spaced ordinal is repaired', M.normalizeAddress('302 6 th ave north, Canada', { geocode: true, canada: true }), '302 6th Ave North, Saskatoon, SK, Canada');
eq('wrong ordinal 33st becomes 33rd St', M.normalizeAddress('1621 -33st W, Canada', { geocode: true, canada: true }), '1621 33rd St West, Saskatoon, SK, Canada');
eq('unit glued to ordinal street is expanded', M.normalizeAddress('408-111st west, Canada', { geocode: true, canada: true }), '408-111th St West, Saskatoon, SK, Canada');
eq('stray period before Canada is removed', M.normalizeAddress('2310 17th street west., Canada', { geocode: true, canada: true }), '2310 17th street West, Saskatoon, SK, Canada');
eq('plain Canada street defaults to Saskatoon', M.mapsQueryAddress('1526 Mckercher Dr, Canada'), '1526 Mckercher Dr, Saskatoon, SK');
eq('Warman stays in Warman', M.mapsQueryAddress('12 Main St, Warman, Canada'), '12 Main St, Warman, SK');
eq('Martensville stays in Martensville', M.normalizeAddress('201 Central St, Martensville, SK', { geocode: true, canada: true }), '201 Central St, Martensville, SK, Canada');
eq('Nipawin stays in Nipawin', M.mapsQueryAddress('12 Main St, Nipawin, Canada'), '12 Main St, Nipawin, SK');
ok('Canada alone is not treated as a city', !M.hasCityOrProvince('413 ave k n, Canada'));
ok('Warman Canada still counts as a town', M.hasCityOrProvince('12 Main St, Warman, Canada'));
ok('town search is not rewritten to Saskatoon', M.mapsQueryAddress('Warman') === 'Warman' && M.geocodeQueries('Warman')[0] === 'Warman');

const q413 = M.geocodeQueries('413 ave k n, Canada');
eq('primary query for 413 ave k n', q413[0], '413 Avenue K North, Saskatoon, SK, Canada');
ok('street fallback for 413 ave k n', q413.indexOf('Avenue K North, Saskatoon, SK, Canada') >= 0);

const qUnit = M.geocodeQueries('308-1303 Richardson rd, Canada');
eq('unit prefix stays on the first Richardson query', qUnit[0], '308-1303 Richardson Rd, Saskatoon, SK, Canada');
ok('unit prefix is stripped on fallback', qUnit.indexOf('1303 Richardson Rd, Saskatoon, SK, Canada') >= 0);

const qHart = M.geocodeQueries('727 hart rd unit 104, Canada');
ok('trailing unit is stripped on fallback', qHart.indexOf('727 hart Rd, Saskatoon, SK, Canada') >= 0);

const qLetter = M.geocodeQueries('418 A 108 St West, Canada');
ok('unit letter after house number is stripped on fallback', qLetter.indexOf('418 108 St West, Saskatoon, SK, Canada') >= 0);

const qHouseLetter = M.geocodeQueries('105B Evans st, Canada');
ok('letter attached to house number is stripped on fallback', qHouseLetter.indexOf('105 Evans St, Saskatoon, SK, Canada') >= 0);

const q33 = M.geocodeQueries('1621 -33st W, Canada');
eq('house-dash-ordinal keeps the house number', q33[0], '1621 33rd St West, Saskatoon, SK, Canada');
ok('street fallback for 33rd St West', q33.some(q => /^33rd St West/.test(q)));

ok('imported lettered avenue looks like a street', M.looksLikeStreetAddress('413 ave k n, Canada'));
ok('unit prefix looks like a street', M.looksLikeStreetAddress('308-1303 Richardson rd, Canada'));
ok('ordinal street without type looks like a street', M.looksLikeStreetAddress('408-111st west, Canada'));

function photonHit(query, lat, lng, extra) {
  extra = extra || {};
  return {
    features: [{
      properties: {
        name: extra.name || query,
        housenumber: extra.housenumber || '',
        street: extra.street || '',
        city: extra.city || 'Saskatoon',
        town: extra.town || '',
        state: extra.state || 'Saskatchewan',
        country: extra.country || 'Canada',
        countrycode: extra.countrycode || 'CA',
      },
      geometry: { coordinates: [lng, lat] },
    }],
  };
}

function mockFetchFor(handler) {
  return async url => {
    const href = decodeURIComponent(String(url || ''));
    const body = handler(href);
    if (body == null) return { ok: true, json: async () => (/photon/.test(href) ? { features: [] } : []) };
    return { ok: true, json: async () => body };
  };
}

(async () => {
  M.clearGeocodeCache();
  const seen = [];
  const pin413 = await M.geocodeAddress('413 ave k n, Canada', mockFetchFor(href => {
    seen.push(href);
    if (/Avenue K North/.test(href) && /Saskatoon/.test(href)) {
      return photonHit(href, 52.1401, -106.6551, { housenumber: '413', street: 'Avenue K North', city: 'Saskatoon' });
    }
    return null;
  }));
  ok('413 ave k n geocodes after expansion', pin413 && pin413.lat === 52.1401 && pin413.lng === -106.6551);
  ok('413 query asked for Avenue K North in Saskatoon', seen.some(url => /Avenue K North/.test(url) && /Saskatoon/.test(url)));

  const customers = [
    C.coerceCustomer({ id: 'c-sam', first_name: 'Sam', last_name: 'Lee', addresses: [{ text: '413 ave k n, Canada' }] }),
  ];
  const stop = M.resolveStop({ id: 'p-413', text: 'Sam Lee\n413 ave k n, Canada\n2 boxes', status: 'open' }, customers, []);
  ok('cached geocode pins the live post on refresh', stop.hasPin && stop.lat === 52.1401);

  M.clearGeocodeCache();
  const rejected = await M.geocodeAddress('413 ave k n, Canada', mockFetchFor(href => {
    if (/photon/.test(href)) {
      return {
        features: [
          { properties: { name: 'Avenue K North', street: 'Avenue K North', city: 'Regina', state: 'Saskatchewan', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-104.61, 50.45] } },
          { properties: { name: 'Queen Street', housenumber: '413', street: 'Queen Street', city: 'Toronto', state: 'Ontario', country: 'Canada', countrycode: 'CA' }, geometry: { coordinates: [-79.38, 43.65] } },
        ],
      };
    }
    return [];
  }));
  ok('bogus Regina or Toronto hit is never pinned for a Saskatoon default', !rejected);

  M.clearGeocodeCache();
  const warman = await M.geocodeAddress('12 Main St, Warman, Canada', mockFetchFor(href => {
    if (/Warman/.test(href) && /Main/.test(href)) {
      return photonHit(href, 52.3219, -106.5842, { housenumber: '12', street: 'Main St', town: 'Warman', city: 'Warman' });
    }
    return null;
  }));
  ok('Warman address pins in Warman', warman && M.isNearSaskatoon(warman.lat, warman.lng) && Math.abs(warman.lat - 52.3219) < 0.001);
  ok('Warman query is not rewritten to Saskatoon', M.geocodeQueries('12 Main St, Warman, Canada').every(q => /Warman/.test(q) && !/Saskatoon/.test(q)));

  M.clearGeocodeCache();
  localStorage.setItem('depot.dsp.geocode', JSON.stringify({
    version: 'v-old',
    entries: { '413 ave k n, canada': { miss: true } },
  }));
  const retried = await M.geocodeAddress('413 ave k n, Canada', mockFetchFor(href => {
    if (/Avenue K North/.test(href)) {
      return photonHit(href, 52.1411, -106.6561, { housenumber: '413', street: 'Avenue K North', city: 'Saskatoon' });
    }
    return null;
  }));
  ok('old failed cache entries retry after the normalizer version changes', retried && retried.lat === 52.1411);

  M.clearGeocodeCache();
  const missFetch = mockFetchFor(() => null);
  const firstMiss = await M.geocodeAddress('999 Nowhere Rd, Canada', missFetch);
  ok('unknown address caches a miss', !firstMiss);
  let calls = 0;
  const secondMiss = await M.geocodeAddress('999 Nowhere Rd, Canada', async url => {
    calls++;
    return missFetch(url);
  });
  ok('same-version miss is not retried immediately', !secondMiss && calls === 0);

  M.clearGeocodeCache();
  const posts = [{ id: 'live-413', text: 'Sam Lee\n413 ave k n, Canada', status: 'open' }];
  const changed = await M.pinOpenStops(posts, customers, [], mockFetchFor(href => {
    if (/Avenue K North/.test(href)) {
      return photonHit(href, 52.1401, -106.6551, { housenumber: '413', street: 'Avenue K North', city: 'Saskatoon' });
    }
    return null;
  }));
  const pinned = M.resolveStop(posts[0], customers, []);
  ok('open stops pin after fallback geocoding', changed && pinned.hasPin && pinned.lat === 52.1401);

  const unitPin = await M.geocodeAddress('308-1303 Richardson rd, Canada', mockFetchFor(href => {
    if (/1303 Richardson/.test(href)) {
      return photonHit(href, 52.1502, -106.6402, { housenumber: '1303', street: 'Richardson Road', city: 'Saskatoon' });
    }
    return null;
  }));
  ok('unit-prefixed Richardson address falls back to the house number', unitPin && unitPin.lat === 52.1502);

  if (failed) { console.log(failed + ' failed'); process.exit(1); }
  console.log('all geocode checks passed');
})();
